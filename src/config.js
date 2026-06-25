import 'dotenv/config';

function req(name, { fallback = undefined } = {}) {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') return null;
  return v;
}

function normalizeScopes(raw) {
  if (!raw) return [];
  return raw
    .split(/[\s,]+/)
    .map(s => s.trim())
    .filter(Boolean);
}

const appBaseUrl = (req('APP_BASE_URL') || `http://localhost:${process.env.PORT || 3000}`)
  .replace(/\/+$/, '');

export const config = {
  appBaseUrl,
  port: parseInt(process.env.PORT || '3000', 10),

  // OAuth redirect URI registered in the Marketplace app must match this exactly.
  redirectUri: `${appBaseUrl}/oauth/callback`,

  ghl: {
    clientId:     req('GHL_CLIENT_ID'),
    clientSecret: req('GHL_CLIENT_SECRET'),
    ssoKey:       req('GHL_SSO_KEY'),
    scopes:       normalizeScopes(req('GHL_SCOPES')),
    apiBase:      req('GHL_API_BASE', { fallback: 'https://services.leadconnectorhq.com' }),
    apiVersion:   req('GHL_API_VERSION', { fallback: '2021-07-28' }),
    // Install target set on the Marketplace app: 'Location' (sub-account) or 'Company' (agency).
    userType:     req('GHL_USER_TYPE', { fallback: 'Location' }),
    // PEM public keys GHL publishes for verifying lifecycle webhooks.
    webhookEd25519Key: req('GHL_WEBHOOK_PUBLIC_KEY'),        // x-ghl-signature (preferred)
    webhookRsaKey:     req('GHL_WEBHOOK_PUBLIC_KEY_LEGACY'), // x-wh-signature (legacy, retiring 2026-07-01)
  },

  db: {
    url: req('DATABASE_URL'),
    ssl: String(process.env.DATABASE_SSL || '').toLowerCase() === 'true',
  },

  encryptionKey: req('ENCRYPTION_KEY'),
};

// ─── Fail-fast validation ────────────────────────────────────
// Collect every problem so the operator sees them all at once.
export function validateConfig() {
  const problems = [];

  if (!config.ghl.clientId)     problems.push('GHL_CLIENT_ID is required');
  if (!config.ghl.clientSecret) problems.push('GHL_CLIENT_SECRET is required');
  if (!config.db.url)           problems.push('DATABASE_URL is required');

  if (!config.encryptionKey) {
    problems.push('ENCRYPTION_KEY is required (64 hex chars)');
  } else if (!/^[0-9a-fA-F]{64}$/.test(config.encryptionKey)) {
    problems.push('ENCRYPTION_KEY must be 64 hex characters (32 bytes)');
  }

  if (!config.ghl.ssoKey) {
    // Not fatal at boot — the settings iframe just won't authenticate
    // until it's set. Warn rather than throw.
    console.warn('⚠️  GHL_SSO_KEY not set — the in-GHL settings page will not authenticate until it is.');
  }

  if (config.appBaseUrl.startsWith('http://localhost')) {
    console.warn('⚠️  APP_BASE_URL is localhost — fine for local dev, but OAuth installs from GHL need a public HTTPS URL.');
  }

  if (problems.length) {
    console.error('❌ Configuration errors:\n   - ' + problems.join('\n   - '));
    process.exit(1);
  }
}
