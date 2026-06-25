# Privacy Policy — Webinar Sync

> **Template — review before publishing.** This is a starting point that reflects what the app actually does, not legal advice. Have it reviewed and fill in the bracketed fields. Host it at a public URL and link it in your Marketplace listing.

**Effective date:** [DATE]
**Provider:** [YOUR COMPANY], [CONTACT EMAIL]

## What this app does

Webinar Sync connects WebinarJam/EverWebinar to your GoHighLevel (HighLevel) sub-account. When someone registers for, attends, misses, or watches the replay of your webinar, the app records that in GoHighLevel as a contact update and (optionally) a workflow enrollment or pipeline opportunity.

## Data we process

- **GoHighLevel access tokens** issued to the app when you install it, used solely to write the data above to your account. Stored encrypted at rest.
- **Your WebinarJam API key** (optional), if you provide it, used only to enrich events with attendance details. Stored encrypted at rest.
- **Webinar attendee data** passing through from WebinarJam — name, email, phone, and webinar participation — which the app writes into your GoHighLevel account. GoHighLevel is the system of record; the app does not build its own marketing database from it.
- **Event logs** — a record of each sync (type, email, status, timestamp) so you can troubleshoot in the settings page.

## How we use it

Only to provide the sync you configured. We do not sell data, use it for advertising, or share it except with the infrastructure providers needed to run the service (hosting and database).

## Retention

Configuration and event logs persist while the app is installed. On **uninstall**, access tokens are deleted. [State your retention period for residual configuration and logs, e.g. "remaining records are purged within 30 days."]

## Security

Tokens and API keys are encrypted at rest (AES-256-GCM). All traffic is over HTTPS. Lifecycle webhooks are signature-verified.

## Your choices

You can rotate the webhook token, replace or remove your WebinarJam key, or uninstall the app at any time from GoHighLevel.

## Contact

[YOUR COMPANY] — [CONTACT EMAIL]
