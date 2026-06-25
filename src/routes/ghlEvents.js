import express from 'express';
import * as store from '../db/store.js';
import { verifyGhlWebhook } from '../lib/ghlWebhookVerify.js';

export const ghlEventsRouter = express.Router();

// POST /webhooks/ghl — GHL sends INSTALL / UNINSTALL here (the app's
// "Default Webhook URL" in the Marketplace dashboard). Signature-verified
// against GHL's published public key.
ghlEventsRouter.post('/ghl', async (req, res) => {
  const raw = req.rawBody || JSON.stringify(req.body || {});
  const check = verifyGhlWebhook(raw, req.headers);

  if (check.verified && !check.ok) {
    // We had a key and the signature failed — reject.
    console.warn(`❌ GHL webhook signature rejected: ${check.reason}`);
    return res.status(401).send('bad signature');
  }
  if (!check.verified) {
    // No key configured — process but warn loudly. Set GHL_WEBHOOK_PUBLIC_KEY
    // in production so uninstall events can't be spoofed.
    console.warn(`⚠️  GHL webhook NOT verified (${check.reason}). Set GHL_WEBHOOK_PUBLIC_KEY.`);
  }

  // ACK fast.
  res.sendStatus(200);

  const evt = req.body || {};
  const type = evt.type || evt.event || '';
  const locationId = evt.locationId || evt.location_id || null;
  const companyId = evt.companyId || evt.company_id || null;

  try {
    if (type === 'UNINSTALL' || type === 'Uninstall') {
      if (locationId) {
        await store.markUninstalled(locationId);
        console.log(`🗑️  Uninstalled location ${locationId} — tokens wiped`);
      } else if (companyId) {
        await store.deleteInstallation(companyId);
        console.log(`🗑️  Uninstalled agency ${companyId}`);
      }
    } else if (type === 'INSTALL' || type === 'Install') {
      // Primary install path is the OAuth callback; log for visibility.
      console.log(`📦 INSTALL event — location=${locationId || '-'} company=${companyId || '-'}`);
    } else {
      console.log(`ℹ️  GHL event "${type}" received (no action).`);
    }
  } catch (e) {
    console.error('❌ GHL event handling error:', e.message);
  }
});
