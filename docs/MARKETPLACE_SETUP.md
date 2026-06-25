# GoHighLevel Marketplace Setup

Everything you configure inside the **GHL Developer Marketplace** to make this app installable. The code is already built; this is the portal side. Do it once.

> Throughout, replace `https://your-app.up.railway.app` with your real deployed URL (no trailing slash). It must be **HTTPS** — GHL will not install against `http://` or `localhost`.

---

## 1. Create the app

1. Go to <https://marketplace.gohighlevel.com> and sign up for a **developer account**.
2. **My Apps → Create App.**
3. Fill in:
   - **App Name** — e.g. `Webinar Sync`
   - **App Type** — start with **Private**. Develop and test against your own agency first; switch to **Public** only when you're ready for review (step 8).
   - **Target User** — **Sub-Account (Location)**. This matches `GHL_USER_TYPE=Location`. (If you instead pick Agency/Company, set `GHL_USER_TYPE=Company`.)

---

## 2. OAuth / redirect

In the app's settings, find the **OAuth / Auth** section.

- **Redirect URI:**
  ```
  https://your-app.up.railway.app/oauth/callback
  ```
  This must match `redirectUri` exactly (the app derives it from `APP_BASE_URL`).
- **Client ID** and **Client Secret** — copy these into your deployment env as `GHL_CLIENT_ID` and `GHL_CLIENT_SECRET`.

---

## 3. Scopes

Add exactly the scopes the app uses (see `docs/SCOPES.md` for why each is needed):

```
contacts.write
contacts.readonly
locations.readonly
workflows.readonly
opportunities.write
locations/customFields.write
locations/customFields.readonly
oauth.write
oauth.readonly
```

Keep your `GHL_SCOPES` env var in sync with whatever you enable here.

---

## 4. Shared Secret (for the in-app settings page)

The settings page loads inside GHL as an iframe and identifies the location via an encrypted blob you decrypt server-side.

1. **Advanced Settings → Auth → Shared Secret → Generate.**
2. Copy the value into env as `GHL_SSO_KEY`.

Without this, the settings page will load but show "Open this inside GoHighLevel" because it can't establish a session.

---

## 5. Custom Page (the settings UI)

Add a **Custom Page** / **Custom Menu Link** so users can open the app inside their sub-account.

- **Page URL:**
  ```
  https://your-app.up.railway.app/
  ```
- Give it a name like `Webinar Sync` and a sub-account-level menu placement.

GHL loads this URL in an iframe; the page does the SSO handshake automatically.

---

## 6. Default Webhook URL (install / uninstall events)

GHL sends **INSTALL** and **UNINSTALL** lifecycle events to your app's Default Webhook URL.

- **Default Webhook URL:**
  ```
  https://your-app.up.railway.app/webhooks/ghl
  ```
- Subscribe to the **INSTALL** and **UNINSTALL** events.

### Verify the signature (do this for production)

GHL signs these requests. Copy GHL's published **Ed25519 public key** (from the Marketplace *Webhook Integration Guide*) into env as `GHL_WEBHOOK_PUBLIC_KEY`. With it set, the app rejects any unsigned or tampered lifecycle webhook. Without it, the app still works but logs a warning and can't tell a real uninstall from a spoofed one.

> The legacy RSA header (`x-wh-signature`) is being retired on **2026-07-01**; you only need the Ed25519 key going forward. The legacy `GHL_WEBHOOK_PUBLIC_KEY_LEGACY` slot exists if you need a transitional fallback.

---

## 7. Test the install (while still Private)

1. Deploy the app (see `docs/DEPLOY.md`) with all env vars set.
2. Open the install URL in your browser:
   ```
   https://your-app.up.railway.app/oauth/install
   ```
   (or use the install link shown in the Marketplace app's Auth pane).
3. Pick one of your own sub-accounts and authorize.
4. You should see the **Installed 🎉** page, and in your GHL sub-account the webinar custom fields should now exist.
5. Open the app from the sub-account menu — the settings page should load your location, list your workflows/pipelines, and show a webhook URL.
6. Paste the webhook URL into a test WebinarJam webinar and run a registration to see an event land in **Recent activity**.

---

## 8. Go Public (submit for review)

When it's stable:

1. Complete the **listing**: description, logo, screenshots, category, and the required URLs — **Privacy Policy** and **Terms** (host `docs/PRIVACY.md` and `docs/TERMS.md` somewhere public, or paste their contents into your site), plus a **Support** email/URL.
2. Add a short **demo video** (a Loom of install → configure → event landing goes a long way).
3. Switch **App Type** to **Public** and submit for review.
4. Expect review feedback — common asks are minimal scopes (you're already lean), a working uninstall, and clear setup instructions. You have all three.

---

## Quick reference — what goes where

| Marketplace field        | Value                                               | Env var                       |
|--------------------------|-----------------------------------------------------|-------------------------------|
| Redirect URI             | `…/oauth/callback`                                  | derived from `APP_BASE_URL`   |
| Client ID                | (generated)                                         | `GHL_CLIENT_ID`               |
| Client Secret            | (generated)                                         | `GHL_CLIENT_SECRET`           |
| Shared Secret            | (generated)                                         | `GHL_SSO_KEY`                 |
| Custom Page URL          | `…/`                                                | —                             |
| Default Webhook URL      | `…/webhooks/ghl`                                    | —                             |
| Ed25519 public key       | (GHL's published key)                               | `GHL_WEBHOOK_PUBLIC_KEY`      |
| Scopes                   | see step 3                                          | `GHL_SCOPES`                  |
| Target User              | Sub-Account                                         | `GHL_USER_TYPE=Location`      |
