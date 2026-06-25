# Deploying to Railway

One deployment serves all installs. The Hobby plan is plenty to start.

## 1. Push to GitHub

```bash
git init && git add . && git commit -m "Webinar → GHL marketplace app"
git remote add origin <your-repo-url>
git push -u origin main
```

## 2. Create the Railway project

1. **New Project → Deploy from GitHub repo** → pick this repo.
2. Add a **PostgreSQL** plugin (New → Database → PostgreSQL). Railway exposes it as `DATABASE_URL`.

## 3. Environment variables

In the service's **Variables** tab, set (see `.env.example` for the full annotated list):

| Variable | Value |
|---|---|
| `APP_BASE_URL` | your service's public URL, e.g. `https://webinar-sync.up.railway.app` (no trailing slash) |
| `DATABASE_URL` | reference the Postgres plugin's variable |
| `DATABASE_SSL` | `true` |
| `ENCRYPTION_KEY` | 64 hex chars — generate with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GHL_CLIENT_ID` / `GHL_CLIENT_SECRET` | from the Marketplace app |
| `GHL_SSO_KEY` | the Shared Secret from the Marketplace app |
| `GHL_WEBHOOK_PUBLIC_KEY` | GHL's Ed25519 public key (for uninstall verification) |
| `GHL_SCOPES` | the scope list (matches the app) |
| `GHL_USER_TYPE` | `Location` |

`PORT` is provided by Railway automatically.

## 4. Run migrations

The schema must exist before first use. Either:

- add a **deploy/release command** `npm run migrate` in Railway, **or**
- run it once from your machine pointed at the Railway `DATABASE_URL`:
  ```bash
  DATABASE_URL=<railway-url> DATABASE_SSL=true ENCRYPTION_KEY=<key> \
  GHL_CLIENT_ID=x GHL_CLIENT_SECRET=x npm run migrate
  ```

The migration is idempotent — safe to run on every deploy.

## 5. Deploy & verify

1. Railway builds and starts via `npm start`.
2. Hit `https://your-app.up.railway.app/api/health` → `{"status":"ok",...}`.
3. Finish the Marketplace wiring in `docs/MARKETPLACE_SETUP.md`, then install into a test sub-account.

## Notes

- **No volume needed.** Unlike the old file-based version, state lives in Postgres, so redeploys don't wipe anything.
- **Rotating `ENCRYPTION_KEY`** invalidates all stored tokens and WebinarJam keys — users would have to reinstall. Treat it as permanent.
- **Scaling:** the app ACKs webhooks immediately and processes async, and retries GHL calls on rate limits. For very high volume, run more than one instance behind Railway's load balancer — the Postgres-backed design is safe to scale horizontally.
