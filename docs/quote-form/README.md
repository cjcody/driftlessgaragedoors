# Secure quote form

The React form posts to the same-origin Netlify Function. The function verifies Turnstile through Cloudflare, then calls a secured Apps Script web app. Apps Script sends one business notification after accepting a new quote. The customer gets an on-screen confirmation and a copyable quote reference. The validated customer email is used as Reply-To so staff can respond directly. Cloudflare only provides Turnstile. The site stays on Netlify with its existing DNS and nameservers.

## Local setup

Use Node.js 22.12 or later and the Netlify CLI. From the repository root, run `npm ci` and copy `.env.example` to `.env`. Replace its contents with the following local configuration.

```dotenv
VITE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
GOOGLE_SCRIPT_URL=http://127.0.0.1:8788/exec
FORM_SHARED_SECRET=local-quote-mock-only
TURNSTILE_ALLOWED_HOSTNAMES=localhost
```

In one terminal start the mock. In a second terminal start Netlify Dev. The offline flag keeps the CLI disconnected from the Netlify account. The browser and function still need Internet access to Cloudflare.

```sh
node --env-file=.env scripts/mock-quote-script.mjs
```

```sh
npm run build
npx netlify-cli dev --offline
```

Netlify Dev serves the built site so local routing and security headers match a deploy. Rebuild after changing frontend code or the public site key. Open [the local contact page](http://localhost:8888/contact). Use fictional details with a customer address such as `sample@example.test`. A confirmed mock response should replace the form with the success panel and a copyable reference. **Submit another quote** should clear the fields and start fresh verification. The mock listens on loopback and sends zero emails.

To exercise the error paths:

- Keep the passing site key and replace the local secret with `2x0000000000000000000000000000000AA` for rejected verification or `3x0000000000000000000000000000000AA` for an already-used token. Restart Netlify Dev after each edit. The form should display an error and keep the data.
- Restart the mock with `QUOTE_MOCK_MODE=failure`, `malformed`, `mail-unavailable`, or `timeout` before the same Node command. The form should retain the data and allow a fresh verification. Switch back to the default to retry.
- Run `npm run test:quote` for automated request, honeypot, field, token, hostname, action, environment, redirect, and upstream error checks. Run `npm run build` for the Vite production build. The repository has no general lint or test command.

Cloudflare's passing test secret returns `example.com` without an action. It also omits the custom data field. The function accepts that response only in Netlify Dev with an official test secret and the exact loopback mock URL. Hosted environments reject the official test secrets and require real verification of the exact hostname, action, and request ID. Use the documented failing key to exercise rejection because the passing dummy key is designed to return a successful response. [Cloudflare Turnstile test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) · [Netlify Dev](https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/)

## Account access and Apps Script integration

- **Cloudflare** needs a client-owned account with access to create and manage Managed Turnstile widgets. Use separate preview and production widgets and register their respective hostnames. The widget action is `quote_request`.
- **Google** needs the script owner or a delegate who can review the current code, authorize MailApp, and deploy web apps that Netlify can reach without a Google sign-in. A Workspace admin may need to enable that deployment access. Use separate Apps Script projects for preview and secured production. Deployments of the same project share Script Properties, including execution mode, secrets, recipients, and delivery state. Separate deployment URLs within one project therefore share that state. [Google Properties Service](https://developers.google.com/apps-script/guides/properties)
- **Netlify and GitHub** need maintainers who can set environment variables per deploy context, review Deploy Previews, and approve the production release. Keep the feature branch local until push approval.

[Code.gs](Code.gs) is a **reference implementation**. Reconcile its mail subjects, templates, recipients, reply behavior, and any client-owned side effects with the actual script before deployment. Put the shared-secret check ahead of any side effect. Use plain text for interpolated form fields or safely escape them if retaining the client's HTML templates.

Generate separate high-entropy shared secrets for preview and production, for example with `openssl rand -hex 32`. Configure each secured project's Script Properties.

| Property | Preview project | Secured production project |
| --- | --- | --- |
| `FORM_SHARED_SECRET` | Preview secret | Production secret |
| `QUOTE_EXECUTION_MODE` | `preview` | `production` |
| `PREVIEW_RECIPIENT` | Required controlled test inbox for the business notification | Unused |
| `ADMIN_EMAIL` | Unused | Required client inbox for the business notification |
| `QUOTE_DUPLICATE_WINDOW_MINUTES` | Optional, defaults to 10. Range 1–60. | Optional, defaults to 10. Range 1–60. |

Deploy each web app to execute as its owning account, with access that lets Netlify POST to its secured `/exec` URL. Install a daily time-driven trigger for `pruneQuoteDeliveryState` in each project. The preview script fails before sending if its mode or controlled inbox is missing or invalid. Use a dedicated test inbox and fictional quotes. [Google web apps](https://developers.google.com/apps-script/guides/web) · [Google Content Service](https://developers.google.com/apps-script/guides/content)

### Request and response contract

The function sends `application/x-www-form-urlencoded` with the approved normalized form fields, `requestId`, `mode`, and `sharedSecret`. The script reads them from `e.parameter` and requires the mode to match its Script Properties. Successful JSON has `ok: true`, the incoming `requestId`, and the original `quoteReference`, confirmed after MailApp accepts the business notification. The function returns `ok: true` and `quoteReference` to the browser. The reference uses `DGD-XXXX-XXXX-XXXX`, with 12 uppercase hexadecimal characters from the first 48 random bits of the original UUIDv4. It contains no customer data and appears in the email subject, email body, and on-screen confirmation. Duplicates display the original reference. An authenticated failure returns `ok: false`, the incoming `requestId`, and a code of `busy`, `mail_unavailable`, `invalid_request`, `config_unavailable`, or `delivery_unknown`. An uncertain delivery response also includes the original `quoteReference`. An authentication failure returns `{"ok":false,"code":"unauthorized"}`. Content Service sends its JSON through a one-time Google redirect, which the function retrieves with GET.

### Duplicate delivery and operator recovery

A script lock protects the request records, the short-lived duplicate index, and delivery transitions. Matching normalized fields within the duplicate window resolve to the original record, even if the browser opens a new tab. The window begins with the original attempt. When it elapses, new request IDs can place a new quote. The original ID and previously linked IDs still resolve to the original delivery while their records are retained. Only HMAC digests, full opaque request IDs, timestamps and delivery states are stored. The display reference is for lookup. Turnstile, delivery records, and alias resolution retain the full request UUID, and matching quote detection still uses the keyed digest of normalized fields. With 48 random bits, 10,000 independently generated quotes have about a 1 in 5.6 million chance of any display-reference collision. Even if two references match, unrelated quotes keep separate records and notifications. The scheduled cleanup removes expired index entries and clears delivery and alias records after seven days. Each successful new quote uses one Apps Script mail recipient from the account quota. Confirmed duplicates use none. Preview mail also consumes quota for the account running its script. Review the project's storage, property operation and mail quotas. The property store has a 500 KB limit, and aliases can add entries during repeated attempts. Monitor quota and cleanup health if volume grows. [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas)

- **Retryable failure.** A brief script lock conflict or a known quota shortage can be retried manually with unchanged details. A recorded `complete` notification returns success with the original reference without sending again.
- **Uncertain delivery.** Ask for the displayed reference and search the business inbox and available mail records for it. To look up ledger candidates, remove `DGD-`, join the first two groups, and lowercase all groups. For example, `DGD-A1B2-C3D4-E5F6` maps to the property-key prefix `quote:a1b2c3d4-e5f6-`. If a matching record has an `originalId`, follow that full ID to the canonical record. If there are multiple matches, use the submission time and the details in the business email or available mail records to verify the correct quote before taking action. A `sending` record means the notification may have been accepted. Verify whether it was sent before making a manual resend, and record any manual recovery. A timeout without a ledger record can occur before the script stores the request. MailApp success means the service accepted the notification for sending. Inbox delivery can still fail.
- **Turnstile binding.** The widget attaches the opaque request ID as `cData`. Hosted verification requires the same value from Siteverify. An unchanged retry keeps that ID and gets a fresh token. Editing the form after an attempt starts a new ID and widget challenge. Cloudflare can accept closely spaced redemptions before its state propagates. The binding and delivery record prevent repeat mail for the same ID while the record exists. The function does not store tokens or forward them to Apps Script. [Cloudflare replay behavior](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/#token-reuse-and-network-convergence)

### Netlify environment variables

Configure variables in the Netlify UI, CLI or API after rollout approval. Use Builds scope for the public site key and Functions scope for the other variables when Netlify offers custom scopes. On plans with only all scopes, keep function values unprefixed so Vite leaves them out of the browser bundle. In either case, set explicit values for each deploy context and leave the shared or all-context fallback unset. [Netlify variable scopes](https://docs.netlify.com/build/environment-variables/overview/)

| Variable | Scope where available | Deploy Previews | Production | Value source |
| --- | --- | --- | --- | --- |
| `VITE_TURNSTILE_SITE_KEY` | Builds | Preview widget site key | Production widget site key | Site key shown for each Managed widget in Cloudflare Turnstile |
| `TURNSTILE_SECRET_KEY` | Functions | Preview widget secret | Production widget secret | Secret key shown for the same widget in Cloudflare Turnstile |
| `TURNSTILE_ALLOWED_HOSTNAMES` | Functions | Exact registered preview hostname | Comma-separated exact registered form-serving hostnames | Netlify Deploy Preview URL or production site addresses, matched to Cloudflare widget settings |
| `GOOGLE_SCRIPT_URL` | Functions | Secured preview `/exec` URL | Secured production `/exec` URL | Web app URL from Deploy → Manage deployments in the respective Apps Script project |
| `FORM_SHARED_SECRET` | Functions | Preview project secret | Production project secret | Generate separately for each environment and put the same value in that project's Script Properties |
| `QUOTE_PREVIEW_SCRIPT_ID` | Functions | Approved preview deployment ID | Leave unset | Independently verify the deployment ID in the preview Apps Script project's Manage deployments screen |
| `QUOTE_PRODUCTION_SCRIPT_ID` | Functions | Leave unset | Approved secured production deployment ID | Independently verify the deployment ID in the production Apps Script project's Manage deployments screen |

Record the approved IDs from the respective Apps Script projects before entering the endpoint URLs. The function checks the URL against the separately approved ID for Netlify's trusted deploy context before contacting either upstream. It rejects the legacy deployment even if that ID is accidentally approved. Other hosted contexts, including branch deploys, cannot submit quotes. Hosted Netlify builds fail if the public site key is missing, is the template placeholder, or is an official dummy key. Local Netlify Dev continues to use dummy keys. [Netlify function context](https://docs.netlify.com/build/functions/api/#deploy) · [Netlify function variables](https://docs.netlify.com/build/functions/environment-variables/)

## Coordinated cutover

1. Keep the original client deployment available for the currently published frontend. Create the separate secured Apps Script projects and deploy the preview version first.
2. After approval to push, configure the **Deploy Previews** context using the table above. Use separate credentials and confirm that the preview deployment only delivers to the controlled test inbox.
3. Verify the Deploy Preview in a browser with fictional details. Confirm a real preview widget passes hostname, action and `cData` verification under the CSP. Confirm exactly one notification reaches the controlled preview inbox. Check that the subject, body and on-screen panel show the same reference and that Reply-To is the validated fictional customer email. Confirm matching duplicates return the original reference without another email, and errors preserve the form fields. Confirm the Netlify rule described below. Check mail quotas, privacy notice coverage for Turnstile, and the email templates before approving the release.
4. With production approval, provision the separate secured production Apps Script deployment and production widget. Set the equivalent variables in Netlify's **Production** context. Publish the frontend and function in the same deploy, then verify one controlled production quote, one business notification and a matching on-screen reference.
5. Keep the original endpoint during an agreed rollback window. If needed, republish the previous Netlify deploy while its endpoint is still available. Retire the original endpoint only after confirming the new integration and closing that window.

### Native rate limit

The function declares a Netlify limit of **10 requests per 60 seconds per IP and domain** for `/.netlify/functions/submit-quote`. Check the project's available code-based rule slots. Netlify documents two for Free projects and applies rules during deploy post-processing. Once an isolated preview is authorized, confirm the rule in the deploy log. Verify that a sustained burst of invalid test requests from one IP returns HTTP 429 after the rule has had time to take effect. Use submissions with no usable token so the burst sends no mail. Confirm that a platform 429 preserves the fields in the browser and displays the wait message. Netlify Dev does not verify hosted enforcement. Enforcement can lag by up to 10 seconds, and shared IPs share a limit. [Netlify rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/)

## Remaining security considerations

- The live legacy endpoint retains its previous protections until retirement. The new function blocks that destination. The secured endpoint relies on a private shared secret. Coordinate rotation in both locations, as it changes the HMAC used for new duplicate lookups and for verifying previously recorded payloads.
- The native limit reduces abusive traffic from individual IPs. It does not provide a site-wide cap against distributed requests. Review volume and quotas after launch.
- Changed details, a new request ID after the duplicate window, or an expired delivery record can result in a new business notification. An uncertain send interrupted near its checkpoint still requires operator reconciliation. The function and reference avoid logging customer data, secrets, and verification tokens.
