# OAuth Scopes

Request only what the app uses — reviewers and users both prefer a lean list, and this app is deliberately minimal.

| Scope | Why the app needs it |
|---|---|
| `contacts.readonly` | Find a contact by email before deciding to create vs. update. |
| `contacts.write` | Create/update contacts and set the webinar custom fields on registration, attendance, no-show, and replay. |
| `locations.readonly` | Read the sub-account's name (shown in the settings page) during install. |
| `locations/customFields.readonly` | List existing custom fields so provisioning doesn't create duplicates. |
| `locations/customFields.write` | Auto-create the webinar custom fields on install. |
| `workflows.readonly` | Populate the workflow dropdowns and enroll contacts into the workflow you choose per event. |
| `opportunities.write` | (Optional feature) Create an opportunity in your "Registered" pipeline stage when configured. |
| `oauth.readonly` / `oauth.write` | Token lifecycle — required for the OAuth flow and for minting location tokens from an agency token. |

## Notes

- The exact scope strings must match what you enable on the Marketplace app. Keep the `GHL_SCOPES` env var identical to the enabled set.
- If you decide to drop the optional opportunity feature, you can remove `opportunities.write`.
- Workflow **enrollment** uses the contacts endpoint, but listing workflows for the dropdowns needs `workflows.readonly`.
