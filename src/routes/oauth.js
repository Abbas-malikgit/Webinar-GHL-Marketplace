import express from 'express';
import { config } from '../config.js';
import * as auth from '../lib/ghlAuth.js';
import * as store from '../db/store.js';
import { ensureCustomFields, getLocationDetails } from '../lib/ghlApi.js';

export const oauthRouter = express.Router();

// Convenience: GET /oauth/install → bounce to the GHL consent screen.
// Handy for testing; production installs start from the Marketplace listing.
oauthRouter.get('/install', (req, res) => {
  res.redirect(auth.buildInstallUrl());
});

// GET /oauth/callback?code=... — GHL redirects here after the user consents.
oauthRouter.get('/callback', async (req, res) => {
  const code = req.query.code;
  if (!code) return res.status(400).send(page('Install failed', 'No authorization code was provided by GoHighLevel.'));

  try {
    const tokens = await auth.exchangeCode(code, config.ghl.userType);

    if (tokens.locationId) {
      // Sub-account install — store tokens, then provision custom fields.
      let name = null;
      const loc = await store.upsertLocationTokens({
        locationId:   tokens.locationId,
        companyId:    tokens.companyId,
        accessToken:  tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt:    tokens.expiresAt,
        scopes:       tokens.scopes,
        userType:     tokens.userType || 'Location',
        name,
      });

      // Best-effort enrichment + provisioning; never fail the install on these.
      try {
        const details = await getLocationDetails(tokens.locationId);
        if (details?.name) await store.updateLocationConfig(tokens.locationId, { name: details.name });
      } catch { /* non-fatal */ }

      try {
        await ensureCustomFields(tokens.locationId);
      } catch (e) {
        console.warn(`   ⚠️  Custom field provisioning incomplete: ${e.message}`);
      }

      console.log(`✅ Installed location ${tokens.locationId} (webhook token issued)`);
      return res.send(page(
        'Installed 🎉',
        'Open <b>Webinar Sync</b> from your sub-account’s left-hand menu to finish setup — connect WebinarJam and choose your workflows.',
      ));
    }

    if (tokens.companyId) {
      // Agency install — store the company token; per-location tokens are
      // minted on demand when a sub-account opens the app or a webhook fires.
      await store.upsertInstallation({
        companyId:    tokens.companyId,
        accessToken:  tokens.accessToken,
        refreshToken: tokens.refreshToken,
        expiresAt:    tokens.expiresAt,
        scopes:       tokens.scopes,
        userType:     'Company',
      });
      console.log(`✅ Installed agency ${tokens.companyId}`);
      return res.send(page(
        'Installed for your agency 🎉',
        'Open <b>Webinar Sync</b> inside any sub-account to configure it for that location.',
      ));
    }

    return res.status(400).send(page('Install failed', 'GoHighLevel did not return a location or company id.'));
  } catch (e) {
    console.error('❌ OAuth callback error:', e.message);
    return res.status(400).send(page('Install failed', escapeHtml(e.message)));
  }
});

// Minimal styled response page (shown in the popup/redirect after install).
function page(title, body) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  body{font-family:'Inter',-apple-system,Segoe UI,Roboto,sans-serif;background:#f6f7f9;color:#1a1d24;display:grid;place-items:center;min-height:100vh;margin:0}
  .card{background:#fff;border:1px solid #e6e8ec;border-radius:14px;padding:36px 40px;max-width:440px;text-align:center;box-shadow:0 1px 3px rgba(0,0,0,.05)}
  h1{font-size:20px;margin:0 0 10px} p{color:#6b7280;font-size:14px;line-height:1.6;margin:0}
  .mark{width:44px;height:44px;border-radius:11px;background:#4f46e5;margin:0 auto 18px}
</style></head><body><div class="card"><div class="mark"></div><h1>${escapeHtml(title)}</h1><p>${body}</p></div></body></html>`;
}

function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
