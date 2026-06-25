import express from 'express';
import { config } from '../config.js';
import * as store from '../db/store.js';
import { decryptUserData } from '../lib/sso.js';
import { signSession } from '../lib/session.js';
import { requireSession } from '../middleware/ssoAuth.js';
import { listWorkflows, listPipelines } from '../lib/ghlApi.js';
import { listWebinars, getWebinarDetails } from '../lib/webinarjam.js';
import { ah } from '../lib/asyncHandler.js';

export const apiRouter = express.Router();

function webhookUrl(loc) {
  return `${config.appBaseUrl}/webhook/${loc.locationId}/${loc.webhookToken}`;
}

// ─── Exchange SSO blob for a session token ───────────────────
apiRouter.post('/session', ah(async (req, res) => {
  const { encryptedData } = req.body || {};
  if (!encryptedData) return res.status(400).json({ error: 'encryptedData is required' });

  let ctx;
  try {
    ctx = decryptUserData(encryptedData);
  } catch (e) {
    return res.status(401).json({ error: e.message });
  }

  if (!ctx.locationId) {
    return res.status(400).json({
      error: 'Open this app from inside a sub-account (location), not the agency view.',
    });
  }

  const loc = await store.getLocation(ctx.locationId);
  if (!loc || !loc.installed) {
    return res.status(409).json({
      error: 'not_installed',
      message: 'This location has not finished installing the app. Reinstall from the Marketplace.',
    });
  }

  const token = signSession({
    locationId: ctx.locationId,
    companyId:  ctx.companyId,
    type:       ctx.type,
    userId:     ctx.userId,
  });

  res.json({
    token,
    context: { userName: ctx.userName, email: ctx.email, type: ctx.type, locationId: ctx.locationId },
    location: store.redactLocation(loc),
    webhookUrl: webhookUrl(loc),
    stats: await store.eventStats(ctx.locationId),
  });
}));

// ─── Config read/write ───────────────────────────────────────
apiRouter.get('/config', requireSession, ah(async (req, res) => {
  const loc = await store.getLocation(req.ghl.locationId);
  if (!loc) return res.status(404).json({ error: 'not found' });
  res.json({
    location: store.redactLocation(loc),
    webhookUrl: webhookUrl(loc),
    stats: await store.eventStats(loc.locationId),
  });
}));

apiRouter.put('/config', requireSession, ah(async (req, res) => {
  const allowed = [
    'name', 'webinarJamApiKey', 'pipelineId', 'stageRegisteredId',
    'workflowRegistration', 'workflowAttended', 'workflowNoShow', 'workflowReplay',
    'webinarOverrides',
  ];
  const patch = {};
  for (const k of allowed) if (k in req.body) patch[k] = req.body[k];

  const updated = await store.updateLocationConfig(req.ghl.locationId, patch);
  res.json({ location: store.redactLocation(updated), webhookUrl: webhookUrl(updated) });
}));

// ─── Live introspection for the dropdowns ────────────────────
apiRouter.get('/introspect', requireSession, ah(async (req, res) => {
  const [workflows, pipelines] = await Promise.all([
    listWorkflows(req.ghl.locationId).catch(() => []),
    listPipelines(req.ghl.locationId).catch(() => []),
  ]);
  res.json({ workflows, pipelines });
}));

// ─── WebinarJam: list webinars (for the override picker) ─────
// Uses the location's stored WJ key — the raw key never leaves the server.
apiRouter.get('/wj/list', requireSession, ah(async (req, res) => {
  const loc = await store.getLocation(req.ghl.locationId);
  if (!loc?.webinarJamApiKey) {
    return res.status(400).json({ error: 'no_key', message: 'Add a WebinarJam API key first.' });
  }
  const webinars = await listWebinars(loc.webinarJamApiKey);
  res.json({ webinars });
}));

// ─── WebinarJam: one webinar's schedules (for the schedule picker) ─
apiRouter.post('/wj/webinar', requireSession, ah(async (req, res) => {
  const { webinarId } = req.body || {};
  if (!webinarId) return res.status(400).json({ error: 'webinarId required' });
  const loc = await store.getLocation(req.ghl.locationId);
  if (!loc?.webinarJamApiKey) {
    return res.status(400).json({ error: 'no_key', message: 'Add a WebinarJam API key first.' });
  }
  const details = await getWebinarDetails(loc.webinarJamApiKey, webinarId);
  if (!details) return res.status(404).json({ error: 'webinar not found' });
  res.json(details);
}));

// ─── Rotate the webhook token ────────────────────────────────
apiRouter.post('/rotate-webhook', requireSession, ah(async (req, res) => {
  const updated = await store.rotateWebhookToken(req.ghl.locationId);
  res.json({ webhookUrl: webhookUrl(updated) });
}));

// ─── Events ──────────────────────────────────────────────────
apiRouter.get('/events', requireSession, ah(async (req, res) => {
  const { kind, limit } = req.query;
  const events = await store.listEvents(req.ghl.locationId, { kind, limit });
  res.json({ events, stats: await store.eventStats(req.ghl.locationId), queueDepth: await store.queueDepth(req.ghl.locationId) });
}));

apiRouter.get('/events/export', requireSession, ah(async (req, res) => {
  const csv = await store.exportCsv(req.ghl.locationId);
  const stamp = new Date().toISOString().split('T')[0];
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="webinar-events-${stamp}.csv"`);
  res.send(csv);
}));

apiRouter.get('/events/:id', requireSession, ah(async (req, res) => {
  const evt = await store.getEvent(req.ghl.locationId, req.params.id);
  if (!evt) return res.status(404).json({ error: 'not found' });
  res.json({ event: evt });
}));

apiRouter.post('/events/:id/retry', requireSession, ah(async (req, res) => {
  const result = await store.requeueEvent(req.ghl.locationId, req.params.id);
  if (!result.ok) return res.status(400).json(result);
  res.json(result);
}));
