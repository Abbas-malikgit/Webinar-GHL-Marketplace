import { normalizePayload, fetchRegistrantData, resolveWorkflows } from '../lib/webinarjam.js';
import { findOrCreateContact, enrollInWorkflow } from '../lib/ghlApi.js';

export async function handleRegistration(loc, raw) {
  console.log(`\n📋 REGISTRATION — ${loc.name || loc.locationId}`);

  const pipeline = { kind: 'registration', steps: [], apiEnrichment: null, contact: null, workflow: null, override: null };

  const data = normalizePayload(raw);
  pipeline.steps.push({
    name: 'normalize_webhook', ok: true,
    output: {
      firstName: data.firstName, lastName: data.lastName, email: data.email, phone: data.phone,
      webinarId: data.webinarId, webinarName: data.webinarName,
      liveRoomLink: data.liveRoomLink, replayRoomLink: data.replayRoomLink,
    },
  });

  console.log('📡 Fetching registrant from API...');
  const reg = await fetchRegistrantData(loc.webinarJamApiKey, { id: data.webinarId, name: data.webinarName }, data.email);

  if (reg) {
    if (reg.platform)       data.webinarType   = reg.platform;
    if (reg.scheduledDate)  data.scheduledDate = reg.scheduledDate;
    if (reg.scheduledTime)  data.scheduledTime = reg.scheduledTime;
    const sourceTimezone = reg.registrantTimezone || data.registrantTimezone;
    if (sourceTimezone)     data.webinarTimezone = sourceTimezone;
    if (reg.registeredAt)   data.registeredAt   = reg.registeredAt;
    if (reg.liveRoomLink)   data.liveRoomLink   = reg.liveRoomLink;
    if (reg.replayRoomLink) data.replayRoomLink = reg.replayRoomLink;

    pipeline.apiEnrichment = reg;
    pipeline.steps.push({
      name: 'api_enrichment', ok: true,
      output: { platform: reg.platform, scheduledDate: reg.scheduledDate, scheduledTime: reg.scheduledTime, registeredAt: reg.registeredAt },
    });
  } else {
    // No fake fallback — leave date/time blank rather than write misleading data.
    data.scheduledDate = '';
    data.scheduledTime = '';
    data.webinarType   = 'Unknown';
    pipeline.steps.push({
      name: 'api_enrichment', ok: false,
      message: loc.webinarJamApiKey
        ? 'Registrant not found in WJ/EW API — webinar date/time fields will be left blank'
        : 'No WebinarJam API key configured',
    });
    console.warn('⚠️  API enrichment failed — leaving webinar date/time fields blank (no fake fallback)');
  }

  const workflows = resolveWorkflows(loc, raw, reg);
  pipeline.override = workflows.override
    ? { label: workflows.override.label, matchType: workflows.override.matchType, matchValue: workflows.override.matchValue }
    : null;
  pipeline.steps.push({
    name: 'resolve_workflows', ok: true,
    output: { override: pipeline.override, registration: workflows.registration, attended: workflows.attended, noShow: workflows.noShow, replay: workflows.replay },
  });

  console.log(`   ${data.firstName} ${data.lastName} <${data.email}>`);
  console.log(`   Session : ${data.scheduledDate || '(blank)'} ${data.scheduledTime || ''}`);
  if (workflows.override) console.log(`   Override: ${workflows.override.label}`);

  const { contact, action } = await findOrCreateContact(loc.locationId, data);
  pipeline.contact = { id: contact.id, action };
  pipeline.steps.push({ name: 'ghl_contact', ok: true, output: { contactId: contact.id, action } });

  if (workflows.registration) {
    console.log(`🔀 Enrolling in registration workflow: ${workflows.registration}`);
    await enrollInWorkflow(loc.locationId, contact.id, workflows.registration);
    pipeline.workflow = workflows.registration;
    pipeline.steps.push({ name: 'ghl_workflow', ok: true, output: { workflowId: workflows.registration } });
  } else {
    pipeline.steps.push({ name: 'ghl_workflow', skipped: true, message: 'No registration workflow configured' });
    console.log('ℹ️  No registration workflow configured — skipping enrollment');
  }

  console.log(`✅ Done — ${data.email}`);
  return pipeline;
}
