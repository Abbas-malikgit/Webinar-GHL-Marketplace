import crypto from 'crypto';
import { config } from '../config.js';

// Small stateless session token: base64url(payload).base64url(hmac).
// Signed with a key derived from ENCRYPTION_KEY so we don't need another
// secret. Carries the location/company context resolved at SSO time.

const TTL_MS = 8 * 60 * 60 * 1000; // 8h

function signingKey() {
  // Derive a distinct key so it's not literally the encryption key.
  return crypto.createHmac('sha256', Buffer.from(config.encryptionKey, 'hex'))
    .update('session-v1').digest();
}

function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}

export function signSession({ locationId, companyId, type, userId }) {
  const payload = {
    lid: locationId || null,
    cid: companyId || null,
    typ: type || null,
    uid: userId || null,
    exp: Date.now() + TTL_MS,
  };
  const body = b64url(JSON.stringify(payload));
  const mac = b64url(crypto.createHmac('sha256', signingKey()).update(body).digest());
  return `${body}.${mac}`;
}

export function verifySession(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [body, mac] = token.split('.');
  const expected = b64url(crypto.createHmac('sha256', signingKey()).update(body).digest());
  // Constant-time compare.
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  let payload;
  try { payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')); }
  catch { return null; }

  if (!payload.exp || payload.exp < Date.now()) return null;
  return {
    locationId: payload.lid,
    companyId:  payload.cid,
    type:       payload.typ,
    userId:     payload.uid,
  };
}
