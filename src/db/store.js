import { query, withTransaction } from './pool.js';
import crypto from 'crypto';
import { encrypt, decrypt, randomToken } from '../lib/crypto.js';

// Sanitize webinarOverrides input — drop empty rows, ensure required fields,
// give each row a stable id so the UI can track edits. [ported from commit]
function normalizeOverrides(input) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const o of input) {
    if (!o || typeof o !== 'object') continue;
    const matchValue = (o.matchValue || '').trim();
    if (!matchValue) continue; // empty match = drop
    const matchType = o.matchType === 'name' ? 'name' : 'id';
    const scheduleId = (o.scheduleId !== undefined && o.scheduleId !== null && String(o.scheduleId).trim() !== '')
      ? String(o.scheduleId).trim()
      : '';
    out.push({
      id:                   o.id || crypto.randomBytes(8).toString('hex'),
      label:                (o.label || '').trim() || matchValue,
      matchType,
      matchValue,
      scheduleId,                                           // empty = any schedule
      scheduleLabel:        (o.scheduleLabel || '').trim(), // display only
      workflowRegistration: o.workflowRegistration || null,
      workflowAttended:     o.workflowAttended     || null,
      workflowNoShow:       o.workflowNoShow       || null,
      workflowReplay:       o.workflowReplay       || null,
    });
  }
  return out;
}

// ─── Row mappers ─────────────────────────────────────────────
// Decrypt secrets on read; the rest of the app sees plaintext.

function mapLocation(row) {
  if (!row) return null;
  return {
    locationId:              row.location_id,
    companyId:               row.company_id,
    installed:               row.installed,
    accessToken:             decrypt(row.access_token_enc),
    refreshToken:            decrypt(row.refresh_token_enc),
    expiresAt:               row.expires_at,
    scopes:                  row.scopes,
    userType:                row.user_type,
    name:                    row.name,
    webinarJamApiKey:        decrypt(row.webinarjam_api_key_enc),
    pipelineId:              row.pipeline_id,
    stageRegisteredId:       row.stage_registered_id,
    workflowRegistration:    row.workflow_registration,
    workflowAttended:        row.workflow_attended,
    workflowNoShow:          row.workflow_no_show,
    workflowReplay:          row.workflow_replay,
    webhookToken:            row.webhook_token,
    customFieldsProvisioned: row.custom_fields_provisioned,
    webinarOverrides:        row.webinar_overrides || [],
    createdAt:               row.created_at,
    updatedAt:               row.updated_at,
  };
}

function mapInstallation(row) {
  if (!row) return null;
  return {
    companyId:    row.company_id,
    accessToken:  decrypt(row.access_token_enc),
    refreshToken: decrypt(row.refresh_token_enc),
    expiresAt:    row.expires_at,
    scopes:       row.scopes,
    userType:     row.user_type,
  };
}

// ─── Agency installs ─────────────────────────────────────────

export async function upsertInstallation({ companyId, accessToken, refreshToken, expiresAt, scopes, userType }) {
  const { rows } = await query(
    `INSERT INTO installations (company_id, access_token_enc, refresh_token_enc, expires_at, scopes, user_type, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6, now())
     ON CONFLICT (company_id) DO UPDATE SET
       access_token_enc = EXCLUDED.access_token_enc,
       refresh_token_enc = EXCLUDED.refresh_token_enc,
       expires_at = EXCLUDED.expires_at,
       scopes = EXCLUDED.scopes,
       user_type = EXCLUDED.user_type,
       updated_at = now()
     RETURNING *`,
    [companyId, encrypt(accessToken), encrypt(refreshToken), expiresAt, scopes, userType],
  );
  return mapInstallation(rows[0]);
}

export async function getInstallation(companyId) {
  const { rows } = await query(`SELECT * FROM installations WHERE company_id = $1`, [companyId]);
  return mapInstallation(rows[0]);
}

export async function deleteInstallation(companyId) {
  await query(`DELETE FROM installations WHERE company_id = $1`, [companyId]);
}

// ─── Locations ───────────────────────────────────────────────

// Create or refresh the OAuth side of a location row on (re)install.
// Preserves existing config fields (pipeline, workflows, WJ key, etc.).
export async function upsertLocationTokens({ locationId, companyId, accessToken, refreshToken, expiresAt, scopes, userType, name }) {
  const { rows } = await query(
    `INSERT INTO locations (
        location_id, company_id, installed,
        access_token_enc, refresh_token_enc, expires_at, scopes, user_type,
        name, webhook_token, updated_at)
     VALUES ($1,$2,TRUE,$3,$4,$5,$6,$7,$8,$9, now())
     ON CONFLICT (location_id) DO UPDATE SET
        company_id        = COALESCE(EXCLUDED.company_id, locations.company_id),
        installed         = TRUE,
        access_token_enc  = EXCLUDED.access_token_enc,
        refresh_token_enc = EXCLUDED.refresh_token_enc,
        expires_at        = EXCLUDED.expires_at,
        scopes            = EXCLUDED.scopes,
        user_type         = EXCLUDED.user_type,
        name              = COALESCE(EXCLUDED.name, locations.name),
        updated_at        = now()
     RETURNING *`,
    [locationId, companyId || null, encrypt(accessToken), encrypt(refreshToken),
     expiresAt, scopes, userType, name || null, randomToken()],
  );
  return mapLocation(rows[0]);
}

// Persist freshly-refreshed/minted tokens without touching config.
export async function saveLocationTokens(locationId, { accessToken, refreshToken, expiresAt, scopes, userType, companyId }) {
  const { rows } = await query(
    `UPDATE locations SET
        access_token_enc  = $2,
        refresh_token_enc = COALESCE($3, refresh_token_enc),
        expires_at        = $4,
        scopes            = COALESCE($5, scopes),
        user_type         = COALESCE($6, user_type),
        company_id        = COALESCE($7, company_id),
        updated_at        = now()
     WHERE location_id = $1
     RETURNING *`,
    [locationId, encrypt(accessToken), refreshToken ? encrypt(refreshToken) : null,
     expiresAt, scopes || null, userType || null, companyId || null],
  );
  return mapLocation(rows[0]);
}

export async function getLocation(locationId) {
  const { rows } = await query(`SELECT * FROM locations WHERE location_id = $1`, [locationId]);
  return mapLocation(rows[0]);
}

export async function getLocationByToken(locationId, token) {
  const loc = await getLocation(locationId);
  if (!loc || loc.webhookToken !== token) return null;
  return loc;
}

export async function listLocationsForCompany(companyId) {
  const { rows } = await query(
    `SELECT * FROM locations WHERE company_id = $1 ORDER BY name NULLS LAST, location_id`,
    [companyId],
  );
  return rows.map(mapLocation);
}

// Update the user-editable config. `patch` uses camelCase keys.
const CONFIG_COLUMNS = {
  name:                 'name',
  pipelineId:           'pipeline_id',
  stageRegisteredId:    'stage_registered_id',
  workflowRegistration: 'workflow_registration',
  workflowAttended:     'workflow_attended',
  workflowNoShow:       'workflow_no_show',
  workflowReplay:       'workflow_replay',
};

export async function updateLocationConfig(locationId, patch) {
  const sets = [];
  const vals = [locationId];
  let i = 2;

  for (const [key, col] of Object.entries(CONFIG_COLUMNS)) {
    if (key in patch) {
      sets.push(`${col} = $${i++}`);
      vals.push(patch[key] === '' ? null : patch[key]);
    }
  }

  // WebinarJam API key is encrypted; only update if a real (non-masked) value provided.
  if ('webinarJamApiKey' in patch && patch.webinarJamApiKey && !/•/.test(patch.webinarJamApiKey)) {
    sets.push(`webinarjam_api_key_enc = $${i++}`);
    vals.push(encrypt(patch.webinarJamApiKey));
  }

  // Per-webinar / per-schedule overrides (normalized, stored as JSONB).
  if ('webinarOverrides' in patch) {
    sets.push(`webinar_overrides = $${i++}`);
    vals.push(JSON.stringify(normalizeOverrides(patch.webinarOverrides)));
  }

  if (!sets.length) return getLocation(locationId);

  sets.push(`updated_at = now()`);
  const { rows } = await query(
    `UPDATE locations SET ${sets.join(', ')} WHERE location_id = $1 RETURNING *`,
    vals,
  );
  return mapLocation(rows[0]);
}

export async function markCustomFieldsProvisioned(locationId) {
  await query(
    `UPDATE locations SET custom_fields_provisioned = TRUE, updated_at = now() WHERE location_id = $1`,
    [locationId],
  );
}

export async function rotateWebhookToken(locationId) {
  const { rows } = await query(
    `UPDATE locations SET webhook_token = $2, updated_at = now() WHERE location_id = $1 RETURNING *`,
    [locationId, randomToken()],
  );
  return mapLocation(rows[0]);
}

// On uninstall: wipe tokens, mark uninstalled. Keep config so a
// reinstall restores their setup. (Hard-delete option below.)
export async function markUninstalled(locationId) {
  await query(
    `UPDATE locations SET installed = FALSE,
        access_token_enc = NULL, refresh_token_enc = NULL, expires_at = NULL,
        updated_at = now()
     WHERE location_id = $1`,
    [locationId],
  );
}

export async function deleteLocation(locationId) {
  await query(`DELETE FROM locations WHERE location_id = $1`, [locationId]);
}

// ─── Events ──────────────────────────────────────────────────

export async function logEvent(evt) {
  await query(
    `INSERT INTO events (location_id, kind, trigger, email, name, webinar_name, webinar_id, status, message, payload, pipeline)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [evt.locationId, evt.kind, evt.trigger, evt.email, evt.name,
     evt.webinarName, evt.webinarId, evt.status, evt.message,
     evt.payload ? JSON.stringify(evt.payload) : null,
     evt.pipeline ? JSON.stringify(evt.pipeline) : null],
  );
}

export async function listEvents(locationId, { kind, limit = 50 } = {}) {
  const lim = Math.min(parseInt(limit, 10) || 50, 200);
  const params = [locationId];
  let where = `location_id = $1`;
  if (kind && kind !== 'all') {
    params.push(kind);
    where += ` AND kind = $2`;
  }
  const { rows } = await query(
    `SELECT * FROM events WHERE ${where} ORDER BY created_at DESC LIMIT ${lim}`,
    params,
  );
  return rows;
}

export async function eventStats(locationId) {
  const { rows } = await query(
    `SELECT kind, status, count(*)::int AS n FROM events WHERE location_id = $1 GROUP BY kind, status`,
    [locationId],
  );
  const stats = { registrations: 0, attended: 0, noShows: 0, replays: 0, unhandled: 0, errors: 0 };
  for (const r of rows) {
    if (r.status === 'error') stats.errors += r.n;
    if (r.kind === 'registration') stats.registrations += r.n;
    else if (r.kind === 'attended') stats.attended += r.n;
    else if (r.kind === 'no_show') stats.noShows += r.n;
    else if (r.kind === 'replay') stats.replays += r.n;
    else if (r.kind === 'unhandled') stats.unhandled += r.n;
  }
  return stats;
}

// ─── Queue: enqueue a webhook job (+ its 'queued' event) ─────
const BACKOFF_MS = [30_000, 120_000, 600_000]; // 30s, 2m, 10m

export async function enqueueJob({ locationId, kind, trigger, email, name, webinarName, webinarId, payload, maxAttempts = 3 }) {
  return withTransaction(async (client) => {
    const ev = await client.query(
      `INSERT INTO events (location_id, kind, trigger, email, name, webinar_name, webinar_id, status, attempts, payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'queued',0,$8) RETURNING id`,
      [locationId, kind, trigger, email, name, webinarName, webinarId,
       payload ? JSON.stringify(payload) : null],
    );
    const eventId = ev.rows[0].id;
    const jobId = crypto.randomUUID();
    await client.query(
      `INSERT INTO jobs (id, event_id, location_id, kind, trigger, email, name, webinar_name, webinar_id, payload, max_attempts)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [jobId, eventId, locationId, kind, trigger, email, name, webinarName, webinarId,
       payload ? JSON.stringify(payload) : null, maxAttempts],
    );
    return { jobId, eventId };
  });
}

// Claim up to `limit` due jobs atomically (safe across multiple instances).
// Reclaims jobs whose lock is older than 5 minutes (crashed worker).
export async function claimJobs(limit = 10) {
  const { rows } = await query(
    `UPDATE jobs SET locked_at = now()
     WHERE id IN (
       SELECT id FROM jobs
       WHERE next_attempt <= now()
         AND (locked_at IS NULL OR locked_at < now() - interval '5 minutes')
       ORDER BY next_attempt
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     RETURNING *`,
    [limit],
  );
  return rows;
}

export async function completeJob(jobId) {
  await query(`DELETE FROM jobs WHERE id = $1`, [jobId]);
}

export async function rescheduleJob(jobId, { attempts, lastError }) {
  const delay = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)];
  await query(
    `UPDATE jobs SET attempts = $2, last_error = $3, next_attempt = now() + ($4::int * interval '1 millisecond'), locked_at = NULL
     WHERE id = $1`,
    [jobId, attempts, lastError, delay],
  );
  return delay;
}

export async function updateEvent(eventId, patch) {
  const cols = { status: 'status', message: 'message', attempts: 'attempts' };
  const sets = [];
  const vals = [eventId];
  let i = 2;
  for (const [k, col] of Object.entries(cols)) {
    if (k in patch) { sets.push(`${col} = $${i++}`); vals.push(patch[k]); }
  }
  if ('pipeline' in patch) { sets.push(`pipeline = $${i++}`); vals.push(patch.pipeline ? JSON.stringify(patch.pipeline) : null); }
  if (!sets.length) return;
  sets.push(`updated_at = now()`);
  await query(`UPDATE events SET ${sets.join(', ')} WHERE id = $1`, vals);
}

export async function getEvent(locationId, eventId) {
  const { rows } = await query(
    `SELECT * FROM events WHERE id = $1 AND location_id = $2`, [eventId, locationId]);
  return rows[0] || null;
}

// Manual retry: re-enqueue a failed event (reuses the same event row).
export async function requeueEvent(locationId, eventId) {
  const evt = await getEvent(locationId, eventId);
  if (!evt) return { ok: false, error: 'event not found' };
  if (evt.status !== 'error') return { ok: false, error: 'only failed events can be retried' };

  const existing = await query(`SELECT 1 FROM jobs WHERE event_id = $1`, [eventId]);
  if (existing.rowCount) return { ok: false, error: 'retry already in progress' };

  const jobId = crypto.randomUUID();
  await withTransaction(async (client) => {
    await client.query(
      `INSERT INTO jobs (id, event_id, location_id, kind, trigger, email, name, webinar_name, webinar_id, payload, attempts, max_attempts)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [jobId, eventId, locationId, evt.kind, evt.trigger, evt.email, evt.name,
       evt.webinar_name, evt.webinar_id, evt.payload ? JSON.stringify(evt.payload) : null,
       evt.attempts || 0, (evt.attempts || 0) + 3],
    );
    await client.query(`UPDATE events SET status='queued', message='Manual retry requested', updated_at=now() WHERE id=$1`, [eventId]);
  });
  return { ok: true, jobId };
}

export async function queueDepth(locationId) {
  const { rows } = await query(`SELECT count(*)::int AS n FROM jobs WHERE location_id = $1`, [locationId]);
  return rows[0].n;
}

// ─── CSV export ──────────────────────────────────────────────
function csvEscape(v) {
  if (v === null || v === undefined) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function pull(payload, path) {
  if (!payload) return '';
  let cur = payload;
  for (const p of path.split('.')) {
    if (cur && typeof cur === 'object' && p in cur) cur = cur[p];
    else return '';
  }
  return cur ?? '';
}

export async function exportCsv(locationId) {
  const { rows } = await query(
    `SELECT * FROM events WHERE location_id = $1 ORDER BY created_at DESC LIMIT 1000000`,
    [locationId],
  );

  const headers = [
    'timestamp', 'kind', 'trigger', 'status', 'attempts', 'message',
    'first_name', 'last_name', 'email', 'phone_country_code', 'phone_number',
    'ip_address', 'country', 'timezone', 'language',
    'webinar_id', 'webinar_name', 'schedule_id',
    'source', 'utm_source', 'utm_medium', 'utm_campaign',
    'api_platform', 'api_attended_live', 'api_time_watched_mins',
    'api_attended_replay', 'api_time_replay_mins', 'api_date_live', 'api_date_replay',
  ];
  const lines = [headers.join(',')];

  for (const e of rows) {
    const p = e.payload || {};
    const reg = e.pipeline?.apiEnrichment || {};
    const row = {
      timestamp: e.created_at?.toISOString?.() || e.created_at,
      kind: e.kind, trigger: e.trigger, status: e.status, attempts: e.attempts, message: e.message,
      first_name: pull(p, 'lead.first_name') || pull(p, 'first_name'),
      last_name:  pull(p, 'lead.last_name')  || pull(p, 'last_name'),
      email:      pull(p, 'lead.email')       || e.email,
      phone_country_code: pull(p, 'lead.phone_country_code'),
      phone_number:       pull(p, 'lead.phone_number') || pull(p, 'phone'),
      ip_address: pull(p, 'lead.ip_address') || pull(p, 'lead.ip'),
      country:    pull(p, 'lead.country'),
      timezone:   pull(p, 'lead.timezone') || pull(p, 'lead.time_zone'),
      language:   pull(p, 'lead.language'),
      webinar_id: pull(p, 'webinar.id') || e.webinar_id,
      webinar_name: pull(p, 'webinar.name') || e.webinar_name,
      schedule_id: reg.scheduleId || pull(p, 'webinar.schedule_id'),
      source: pull(p, 'source') || 'WebinarJam',
      utm_source:   reg.utmSource   || pull(p, 'lead.utm_source'),
      utm_medium:   reg.utmMedium   || pull(p, 'lead.utm_medium'),
      utm_campaign: reg.utmCampaign || pull(p, 'lead.utm_campaign'),
      api_platform: reg.platform,
      api_attended_live: reg.attendedLive === 1 ? 'Yes' : reg.attendedLive === 2 ? 'No' : '',
      api_time_watched_mins: reg.timeWatchedMins ?? '',
      api_attended_replay: reg.attendedReplay === 1 ? 'Yes' : '',
      api_time_replay_mins: reg.timeReplayMins ?? '',
      api_date_live: reg.dateLive || '',
      api_date_replay: reg.dateReplay || '',
    };
    lines.push(headers.map(h => csvEscape(row[h])).join(','));
  }
  return lines.join('\n') + '\n';
}

// Redact secrets for any location object sent to the browser.
export function redactLocation(loc) {
  if (!loc) return null;
  const mask = s => {
    if (!s) return null;
    const str = String(s);
    return str.length < 8 ? '•'.repeat(str.length) : '•'.repeat(str.length - 4) + str.slice(-4);
  };
  const { accessToken, refreshToken, ...rest } = loc;
  return {
    ...rest,
    webinarJamApiKey: loc.webinarJamApiKey ? mask(loc.webinarJamApiKey) : null,
  };
}
