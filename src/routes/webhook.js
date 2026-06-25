import express from 'express';
import * as store from '../db/store.js';

export const webhookRouter = express.Router();

// Map a raw WebinarJam/EverWebinar trigger to our internal kind.
function kindFor(trigger) {
  switch (trigger) {
    case 'register': case 'registration': case 'registrant':
      return 'registration';
    case 'attendlive': case 'attended': case 'attended_live': case 'attendedlive':
      return 'attended';
    case 'misswebinar': case 'misslive': case 'no_show': case 'noshow':
    case 'missed': case 'not_attended':
      return 'no_show';
    case 'attendreplay': case 'replay': case 'attended_replay': case 'replay_watched':
      return 'replay';
    default:
      return 'unhandled';
  }
}

// POST /webhook/:locationId/:token — WebinarJam/EverWebinar events.
// Auth is the secret token in the URL. We ACK 200 immediately, enqueue a
// durable job, and let the worker process it (with retries).
webhookRouter.post('/webhook/:locationId/:token', async (req, res) => {
  const { locationId, token } = req.params;

  let loc;
  try {
    loc = await store.getLocationByToken(locationId, token);
  } catch (e) {
    console.error(`💥 Webhook lookup failed (${locationId}): ${e.message}`);
    return res.status(503).send('temporarily unavailable');
  }

  if (!loc || !loc.installed) {
    console.warn(`❌ Webhook rejected — bad slug/token: ${locationId}/${String(token).slice(0, 6)}…`);
    return res.status(404).send('Not found');
  }

  res.sendStatus(200);

  const payload = req.body || {};
  const rawTrigger = payload.trigger || payload.event || payload.type || '';
  const trigger = String(rawTrigger).toLowerCase();
  const email = payload?.lead?.email || payload?.email || 'unknown';
  const name = `${payload?.lead?.first_name || ''} ${payload?.lead?.last_name || ''}`.trim() || 'unknown';
  const webinarName = payload?.webinar?.name || null;
  const webinarId = payload?.webinar?.id || null;
  const kind = kindFor(trigger);

  try {
    if (kind === 'unhandled') {
      await store.logEvent({
        locationId: loc.locationId, kind, trigger: rawTrigger, email, name,
        webinarName, webinarId, status: 'warn',
        message: `Unhandled trigger: "${rawTrigger}"`, payload,
      });
      console.warn(`⚠️  [${loc.locationId}] unhandled trigger "${rawTrigger}"`);
      return;
    }

    await store.enqueueJob({
      locationId: loc.locationId, kind, trigger: rawTrigger,
      email, name, webinarName, webinarId, payload,
    });
  } catch (e) {
    console.error(`💥 [${loc.locationId}] failed to enqueue webhook: ${e.message}`);
  }
});
