import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';

import { config, validateConfig } from './config.js';
import { oauthRouter } from './routes/oauth.js';
import { webhookRouter } from './routes/webhook.js';
import { ghlEventsRouter } from './routes/ghlEvents.js';
import { apiRouter } from './routes/api.js';
import { startWorker } from './lib/queue.js';

validateConfig();

// Last-resort guards: a stray rejection or exception should be logged,
// never silently kill the service handling everyone's webhooks.
process.on('unhandledRejection', (reason) => {
  console.error('💥 Unhandled promise rejection:', reason?.message || reason);
});
process.on('uncaughtException', (err) => {
  console.error('💥 Uncaught exception:', err?.message || err);
});

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverStart = Date.now();

const app = express();
app.disable('x-powered-by');

// Parse JSON but keep the raw bytes — signature verification needs the exact body.
app.use(express.json({
  limit: '2mb',
  verify: (req, _res, buf) => { req.rawBody = buf.toString('utf8'); },
}));
app.use(express.urlencoded({ extended: true }));

// ─── Public endpoints (no session) ───────────────────────────
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', uptimeMs: Date.now() - serverStart });
});

app.use('/oauth', oauthRouter);       // /oauth/callback, /oauth/install
app.use('/webhooks', ghlEventsRouter); // /webhooks/ghl  (INSTALL/UNINSTALL)
app.use('/', webhookRouter);           // /webhook/:locationId/:token (WebinarJam)

// ─── Settings API ────────────────────────────────────────────
// /api/session is public inside the router; everything else is session-gated.
app.use('/api', apiRouter);

// ─── Settings page (the in-GHL iframe) ───────────────────────
app.use(express.static(path.join(__dirname, '..', 'public')));
app.get('/', (_req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'index.html'));
});

// ─── Errors ──────────────────────────────────────────────────
app.use((err, _req, res, _next) => {
  console.error('💥 Unhandled error:', err.message);
  res.status(500).json({ error: 'internal error' });
});

app.listen(config.port, () => {
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log('🚀 Webinar → GHL Marketplace app');
  console.log(`   Base URL  : ${config.appBaseUrl}`);
  console.log(`   Redirect  : ${config.redirectUri}`);
  console.log(`   Port      : ${config.port}`);
  console.log(`   Install   : ${config.appBaseUrl}/oauth/install`);
  console.log(`   SSO key   : ${config.ghl.ssoKey ? 'set' : '⚠️  missing'}`);
  console.log(`   WH verify : ${config.ghl.webhookEd25519Key || config.ghl.webhookRsaKey ? 'enabled' : '⚠️  off (set GHL_WEBHOOK_PUBLIC_KEY)'}`);
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  startWorker();
});
