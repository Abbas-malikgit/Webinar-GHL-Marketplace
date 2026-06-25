# Webinar Sync — WebinarJam/EverWebinar → GoHighLevel

A GoHighLevel **Marketplace app** that syncs webinar events into any sub-account that installs it. When an attendee registers, shows up, no-shows, or watches the replay, the app updates their GoHighLevel contact, sets webinar custom fields, and (optionally) enrolls them in a workflow or drops them into a pipeline stage.

Multi-tenant by OAuth: each GHL location installs the app, and the app holds that location's tokens — no API keys to copy around.

---

## How it works

```
WebinarJam/EverWebinar          This app (Railway)              GoHighLevel
─────────────────────           ──────────────────              ───────────
 registration ─┐
 attended live ─┼─ webhook ──▶  /webhook/:loc/:token  ──▶  upsert contact + custom fields
 missed live  ─┤                (token-authed)              enroll in workflow (your choice)
 replay       ─┘                                            create opportunity (optional)

 GHL install ──── OAuth ──────▶ /oauth/callback ──▶ store tokens + provision custom fields
 GHL uninstall ── signed ─────▶ /webhooks/ghl   ──▶ wipe tokens
 user opens app ─ iframe SSO ─▶ /  (settings page)
```

- **Auth:** OAuth 2.0. Access tokens auto-refresh; refresh-token rotation is handled and serialized per location so a burst of webhooks can't burn a single-use token.
- **Custom fields:** auto-created on install — users don't hand-build them.
- **Settings page:** loads inside GHL, authenticated by GHL's SSO handshake (no passwords).
- **Resilience:** webhooks are ACKed immediately and processed async; GHL calls retry with backoff on rate limits; DB hiccups return 503 instead of crashing.

Pipeline movement past "Registered" is intended to be driven by GoHighLevel workflows that branch on the custom fields (`webinar_attended`, `webinar_no_show`, `replay_watched`, …), not by this app.

---

## Quick start (local)

```bash
npm install
cp .env.example .env        # then fill it in (see below)
npm run migrate             # create the Postgres schema
npm start                   # or: npm run dev
```

You need a reachable **Postgres** and the **Marketplace app credentials**. For a real install you also need a public HTTPS URL — see `docs/DEPLOY.md`.

### Required environment

The annotated list is in `.env.example`. The essentials:

- `APP_BASE_URL` — public HTTPS base URL (no trailing slash)
- `DATABASE_URL` (+ `DATABASE_SSL=true` for managed Postgres)
- `ENCRYPTION_KEY` — 64 hex chars; encrypts tokens + WebinarJam keys at rest
- `GHL_CLIENT_ID`, `GHL_CLIENT_SECRET`, `GHL_SSO_KEY` — from the Marketplace app
- `GHL_WEBHOOK_PUBLIC_KEY` — GHL's Ed25519 key, for uninstall verification
- `GHL_SCOPES`, `GHL_USER_TYPE`

---

## Setup checklist

1. **Build the Marketplace app** and wire its URLs/keys → `docs/MARKETPLACE_SETUP.md`
2. **Deploy** to Railway with env + migrations → `docs/DEPLOY.md`
3. **Scopes** reference → `docs/SCOPES.md`
4. **Privacy / Terms** for the listing → `docs/PRIVACY.md`, `docs/TERMS.md`

---

## Using it (the sub-account's experience)

1. Install the app from the Marketplace into a sub-account.
2. Open **Webinar Sync** from the sub-account menu.
3. (Optional) Paste a **WebinarJam API key** to enrich events with attendance minutes and session times.
4. Choose which **workflow** fires on each event; optionally pick a pipeline + "Registered" stage.
5. Copy the **webhook URL** and paste it into all four WebinarJam integration rules for each webinar:
   - They register
   - They attend the live webinar
   - They miss the live webinar
   - They attend the replay
6. Watch events arrive in **Recent activity**.

If a webhook URL ever leaks, hit **Rotate token** — the old URL stops working instantly.

---

## Project structure

```
src/
  server.js              entry point — mounts routes, raw-body capture, crash guards
  config.js              env parsing + fail-fast validation
  db/
    schema.sql           installations, locations, events
    pool.js              Postgres pool + transaction helper
    store.js             data access (transparent encrypt/decrypt of secrets)
    migrate.js           idempotent schema runner
  lib/
    crypto.js            AES-256-GCM for secrets at rest
    ghlAuth.js           OAuth: exchange, refresh, agency→location mint, getValidLocationToken
    ghlApi.js            token-aware API client w/ retry + custom-field provisioning
    fields.js            custom field keys, definitions, contact field builders
    webinarjam.js        WebinarJam/EverWebinar enrichment + payload normalization
    sso.js               decrypt the GHL custom-page user blob
    session.js           HMAC-signed settings-page sessions
    ghlWebhookVerify.js  Ed25519/RSA lifecycle-webhook signature verification
    asyncHandler.js      forwards async route errors to the error handler
  middleware/
    ssoAuth.js           gates the settings API
  routes/
    oauth.js             /oauth/callback, /oauth/install
    webhook.js           /webhook/:locationId/:token (WebinarJam)
    ghlEvents.js         /webhooks/ghl (INSTALL/UNINSTALL)
    api.js               settings API (session, config, introspect, events, rotate)
public/
  index.html             the in-GHL settings page
docs/                    setup, deploy, scopes, privacy, terms
```

---

## Notes

- **WebinarJam vs EverWebinar:** payloads are identical; enrichment tries EverWebinar's API first, then WebinarJam. Works with either.
- **Custom actions** are intentionally not included — the app works with OAuth + webhooks alone. They can be added later as an enhancement.
- **GoHighLevel is the source of truth** for contact data; the event log is for troubleshooting.
