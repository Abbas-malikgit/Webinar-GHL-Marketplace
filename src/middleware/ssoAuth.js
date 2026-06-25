import { verifySession } from '../lib/session.js';

// Protects the settings API. Expects: Authorization: Bearer <our-session-token>
// (minted by POST /api/session after SSO decryption).
export function requireSession(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const sess = verifySession(token);

  if (!sess || !sess.locationId) {
    return res.status(401).json({ error: 'Session expired or invalid. Reload the page inside GoHighLevel.' });
  }
  req.ghl = sess;
  next();
}
