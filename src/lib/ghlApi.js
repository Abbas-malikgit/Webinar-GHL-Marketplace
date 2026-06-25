import { config } from '../config.js';
import { getValidLocationToken } from './ghlAuth.js';
import { FIELD_DEFINITIONS, buildCustomFields, bareKey } from './fields.js';

const BASE = config.ghl.apiBase;

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

function authHeaders(token) {
  return {
    'Authorization': `Bearer ${token}`,
    'Version': config.ghl.apiVersion,
    'Accept': 'application/json',
    'Content-Type': 'application/json',
  };
}

// ─── Core: token-aware fetch with retry/backoff ──────────────
// Retries on 429 and 5xx. Honors Retry-After. Caps at maxRetries.
// GHL burst limit is 100 req / 10s per app per resource.
async function apiFetch(locationId, path, { method = 'GET', body, query, maxRetries = 4 } = {}) {
  const token = await getValidLocationToken(locationId);

  let url = `${BASE}${path}`;
  if (query) {
    const qs = new URLSearchParams(query).toString();
    url += (path.includes('?') ? '&' : '?') + qs;
  }

  let attempt = 0;
  // eslint-disable-next-line no-constant-condition
  while (true) {
    const res = await fetch(url, {
      method,
      headers: authHeaders(token),
      body: body ? JSON.stringify(body) : undefined,
    });

    if (res.ok) {
      const text = await res.text();
      if (!text) return {};
      try { return JSON.parse(text); } catch { return { raw: text }; }
    }

    const retryable = res.status === 429 || res.status >= 500;
    if (retryable && attempt < maxRetries) {
      const retryAfter = parseFloat(res.headers.get('retry-after'));
      const backoff = Number.isFinite(retryAfter)
        ? retryAfter * 1000
        : Math.min(8000, 2 ** attempt * 500) + Math.random() * 300; // jitter
      console.warn(`   ⏳ ${res.status} on ${method} ${path} — retry ${attempt + 1}/${maxRetries} in ${Math.round(backoff)}ms`);
      await sleep(backoff);
      attempt++;
      continue;
    }

    const errText = await res.text();
    let parsed;
    try { parsed = JSON.parse(errText); } catch { parsed = { raw: errText }; }
    const msg = parsed?.message || parsed?.error || parsed?.raw || `status ${res.status}`;
    const e = new Error(`GHL ${method} ${path} failed (${res.status}): ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
    e.status = res.status;
    e.response = parsed;
    throw e;
  }
}

// ═══════════════════════════════════════════════════════════
//  Introspection (used by the settings page)
// ═══════════════════════════════════════════════════════════

export async function getLocationDetails(locationId) {
  const data = await apiFetch(locationId, `/locations/${locationId}`);
  return data.location || null;
}

export async function listWorkflows(locationId) {
  const data = await apiFetch(locationId, `/workflows/`, { query: { locationId } });
  return (data.workflows || []).map(w => ({ id: w.id, name: w.name, status: w.status }));
}

export async function listPipelines(locationId) {
  const data = await apiFetch(locationId, `/opportunities/pipelines`, { query: { locationId } });
  return (data.pipelines || []).map(p => ({
    id: p.id,
    name: p.name,
    stages: (p.stages || []).map(s => ({ id: s.id, name: s.name })),
  }));
}

// ═══════════════════════════════════════════════════════════
//  Custom field provisioning
// ═══════════════════════════════════════════════════════════

export async function getCustomFields(locationId) {
  const data = await apiFetch(locationId, `/locations/${locationId}/customFields`, {
    query: { model: 'contact' },
  });
  return data.customFields || [];
}

async function createCustomField(locationId, def) {
  const body = { name: def.name, dataType: def.dataType, model: 'contact' };
  // SINGLE_OPTIONS / MULTIPLE_OPTIONS need their choices supplied.
  if (def.options && def.options.length) body.options = def.options;
  return apiFetch(locationId, `/locations/${locationId}/customFields`, {
    method: 'POST',
    body,
  });
}

// Create any of our webinar fields that don't already exist.
// Idempotent and tolerant — a single field failing won't abort install.
export async function ensureCustomFields(locationId) {
  let existing = [];
  try {
    existing = await getCustomFields(locationId);
  } catch (e) {
    console.warn(`   ⚠️  Could not list custom fields for ${locationId}: ${e.message}`);
  }

  const haveKeys = new Set(existing.map(f => bareKey(f.fieldKey)));
  const haveNames = new Set(existing.map(f => (f.name || '').toLowerCase()));

  const result = { created: [], existing: [], failed: [] };

  for (const def of FIELD_DEFINITIONS) {
    if (haveKeys.has(def.key) || haveNames.has(def.name.toLowerCase())) {
      result.existing.push(def.key);
      continue;
    }
    try {
      await createCustomField(locationId, def);
      result.created.push(def.key);
    } catch (e) {
      // A 422 usually means it already exists under a slightly different key.
      console.warn(`   ⚠️  Field "${def.name}" not created: ${e.message}`);
      result.failed.push(def.key);
    }
  }

  console.log(`   🧩 Custom fields — created: ${result.created.length}, existing: ${result.existing.length}, failed: ${result.failed.length}`);
  return result;
}

// ═══════════════════════════════════════════════════════════
//  Contacts
// ═══════════════════════════════════════════════════════════

export async function findContactByEmail(locationId, email) {
  if (!email) return null;
  const data = await apiFetch(locationId, `/contacts/`, {
    query: { locationId, query: email },
  });
  const contacts = data?.contacts || [];
  return contacts.find(c => c.email?.toLowerCase() === email.toLowerCase()) || null;
}

export async function findContactByPhone(locationId, phone) {
  if (!phone) return null;
  const data = await apiFetch(locationId, `/contacts/`, {
    query: { locationId, query: phone },
  });
  const target = phone.replace(/\D/g, '');
  const contacts = data?.contacts || [];
  return contacts.find(c => (c.phone || '').replace(/\D/g, '') === target) || null;
}

// More reliable than search query for fresh contacts — hits the dedicated
// lookup endpoint which reads the contacts table directly (not the search
// index, which lags 30–90s). Returns null on any failure.
export async function lookupContactDirect(locationId, { email, phone }) {
  if (!email && !phone) return null;
  const query = { locationId };
  if (email) query.email = email;
  if (phone) query.phone = phone;
  try {
    const data = await apiFetch(locationId, `/contacts/lookup`, { query });
    const contacts = data?.contacts || [];
    return contacts[0] || null;
  } catch {
    return null;
  }
}

export async function createContact(locationId, contactData) {
  const body = {
    locationId,
    firstName: contactData.firstName,
    lastName:  contactData.lastName,
    email:     contactData.email,
    phone:     contactData.phone || undefined,
    source:    contactData.source || 'WebinarJam',
    customFields: buildCustomFields(contactData),
  };
  const data = await apiFetch(locationId, `/contacts/`, { method: 'POST', body });
  console.log(`   ✅ Contact created: ${data.contact?.id} (${contactData.email})`);
  return data.contact;
}

export async function updateContact(locationId, contactId, contactData) {
  const body = { customFields: buildCustomFields(contactData) };
  if (contactData.firstName) body.firstName = contactData.firstName;
  if (contactData.lastName)  body.lastName  = contactData.lastName;
  if (contactData.phone)     body.phone     = contactData.phone;
  if (contactData.email)     body.email     = contactData.email;

  const data = await apiFetch(locationId, `/contacts/${contactId}`, { method: 'PUT', body });
  console.log(`   ✅ Contact updated: ${contactId}`);
  return data.contact;
}

// Tries every reasonable way to find an existing contact before giving up:
//   1. direct lookup endpoint (no index lag) — email/phone
//   2. phone search   3. email search
//   4. wait retryDelayMs and retry the lookup (covers the index-lag race
//      right after registration). Returns the contact, or null.
async function findContactExhaustive(locationId, data, { retryDelayMs = 8000 } = {}) {
  const direct = await lookupContactDirect(locationId, { email: data.email, phone: data.phone });
  if (direct) { console.log(`   🔁 Found by lookup endpoint: ${direct.id}`); return direct; }

  if (data.phone) {
    const byPhone = await findContactByPhone(locationId, data.phone);
    if (byPhone) { console.log(`   🔁 Found by phone search: ${byPhone.id}`); return byPhone; }
  }
  if (data.email) {
    const byEmail = await findContactByEmail(locationId, data.email);
    if (byEmail) { console.log(`   🔁 Found by email search: ${byEmail.id}`); return byEmail; }
  }
  if ((data.email || data.phone) && retryDelayMs > 0) {
    console.log(`   ⏳ Not found on first pass — waiting ${Math.round(retryDelayMs/1000)}s before retry`);
    await sleep(retryDelayMs);
    const retry = await lookupContactDirect(locationId, { email: data.email, phone: data.phone });
    if (retry) { console.log(`   🔁 Found on retry: ${retry.id}`); return retry; }
  }
  return null;
}

// Find-or-create with duplicate recovery. Used by every handler.
// Returns { contact, action: 'updated' | 'created' | 'recovered' }.
export async function findOrCreateContact(locationId, data) {
  const found = await findContactExhaustive(locationId, data);
  if (found) {
    await updateContact(locationId, found.id, data);
    return { contact: found, action: 'updated' };
  }

  console.log(`   📝 No contact found — creating from webhook data`);
  try {
    const created = await createContact(locationId, data);
    return { contact: created, action: 'created' };
  } catch (err) {
    // GHL hands us the matching contactId when it rejects a duplicate.
    const meta = err?.response?.meta;
    const isDup = err?.response?.message?.toLowerCase?.().includes('duplicat');
    if (isDup && meta?.contactId) {
      console.log(`   🔁 Recovered duplicate (matched on ${meta.matchingField}): ${meta.contactId}`);
      await updateContact(locationId, meta.contactId, data);
      return { contact: { id: meta.contactId, email: data.email, phone: data.phone }, action: 'recovered' };
    }
    throw err;
  }
}

// Smart upsert used by the registration handler.
export async function upsertContact(locationId, contactData) {
  const { contact } = await findOrCreateContact(locationId, contactData);
  return contact;
}

// ═══════════════════════════════════════════════════════════
//  Workflows & Opportunities
// ═══════════════════════════════════════════════════════════

function nowIsoWithOffset() {
  // GHL's workflow enroll endpoint rejects "Z"; wants an explicit offset.
  return new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00');
}

export async function enrollInWorkflow(locationId, contactId, workflowId) {
  if (!workflowId) return null;
  await apiFetch(locationId, `/contacts/${contactId}/workflow/${workflowId}`, {
    method: 'POST',
    body: { eventStartTime: nowIsoWithOffset() },
  });
  console.log(`   ✅ Enrolled ${contactId} in workflow ${workflowId}`);
  return true;
}

// Optional: create an opportunity in the configured "Registered" stage.
// Only used if the location has pipelineId + stageRegisteredId set.
export async function createOpportunity(locationId, { pipelineId, stageId, contactId, name }) {
  if (!pipelineId || !stageId || !contactId) return null;
  const data = await apiFetch(locationId, `/opportunities/`, {
    method: 'POST',
    body: {
      pipelineId,
      locationId,
      contactId,
      pipelineStageId: stageId,
      name: name || 'Webinar Registrant',
      status: 'open',
    },
  });
  console.log(`   ✅ Opportunity created: ${data.opportunity?.id || '(unknown)'}`);
  return data.opportunity || null;
}
