import crypto from 'crypto';
import { config } from '../config.js';

// AES-256-GCM. Key is 32 bytes (from ENCRYPTION_KEY hex).
// Stored format: base64( iv[12] || authTag[16] || ciphertext )
const ALGO = 'aes-256-gcm';
const IV_LEN = 12;

function key() {
  return Buffer.from(config.encryptionKey, 'hex');
}

export function encrypt(plain) {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(IV_LEN);
  const cipher = crypto.createCipheriv(ALGO, key(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, enc]).toString('base64');
}

export function decrypt(blob) {
  if (blob === null || blob === undefined || blob === '') return null;
  const buf = Buffer.from(blob, 'base64');
  const iv = buf.subarray(0, IV_LEN);
  const tag = buf.subarray(IV_LEN, IV_LEN + 16);
  const enc = buf.subarray(IV_LEN + 16);
  const decipher = crypto.createDecipheriv(ALGO, key(), iv);
  decipher.setAuthTag(tag);
  const dec = Buffer.concat([decipher.update(enc), decipher.final()]);
  return dec.toString('utf8');
}

// Random URL-safe token for per-location webhook URLs.
export function randomToken(bytes = 24) {
  return crypto.randomBytes(bytes).toString('base64url');
}
