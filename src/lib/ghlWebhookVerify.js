import crypto from 'crypto';
import { config } from '../config.js';

// Verify a GHL lifecycle webhook (INSTALL/UNINSTALL) against the raw body.
// Ed25519 (x-ghl-signature) is preferred; RSA (x-wh-signature) is the legacy
// fallback retiring 2026-07-01. Keys are GHL's published public keys, set via
// env. Returns { ok, reason, verified } — verified=false means we couldn't
// check (no key configured), distinct from a failed check (ok=false).

function verifyEd25519(rawBody, sigB64, pem) {
  try {
    const ok = crypto.verify(null, Buffer.from(rawBody), pem, Buffer.from(sigB64, 'base64'));
    return { ok, reason: ok ? null : 'ed25519 verify failed', verified: true };
  } catch (e) {
    return { ok: false, reason: `ed25519 error: ${e.message}`, verified: true };
  }
}

function verifyRsa(rawBody, sigB64, pem) {
  try {
    const ok = crypto.verify('sha256', Buffer.from(rawBody), pem, Buffer.from(sigB64, 'base64'));
    return { ok, reason: ok ? null : 'rsa verify failed', verified: true };
  } catch (e) {
    return { ok: false, reason: `rsa error: ${e.message}`, verified: true };
  }
}

export function verifyGhlWebhook(rawBody, headers) {
  const edSig  = headers['x-ghl-signature'];
  const rsaSig = headers['x-wh-signature'];

  if (edSig && config.ghl.webhookEd25519Key) {
    return verifyEd25519(rawBody, edSig, config.ghl.webhookEd25519Key);
  }
  if (rsaSig && config.ghl.webhookRsaKey) {
    return verifyRsa(rawBody, rsaSig, config.ghl.webhookRsaKey);
  }

  // A signature arrived but we have no matching key configured.
  if ((edSig || rsaSig)) {
    return { ok: false, reason: 'signature present but no public key configured', verified: false };
  }
  return { ok: false, reason: 'no signature header', verified: false };
}
