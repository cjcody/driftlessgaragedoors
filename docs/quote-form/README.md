# Secure quote form

The React form posts to the same-origin Netlify Function. The function verifies Turnstile through Cloudflare, then calls a secured Apps Script web app. Apps Script sends the admin notification and customer confirmation. Cloudflare only provides Turnstile. The site stays on Netlify with its existing DNS and nameservers.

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

Netlify Dev serves the built site so local routing and security headers match a deploy. Rebuild after changing frontend code or the public site key. Open [the local contact page](http://localhost:8888/contact). Use fictional details with a customer address such as `sample@example.test`. A confirmed mock response should show success and clear the form. The mock listens on loopback and sends zero emails.

To exercise the error paths:

- Keep the passing site key and replace the local secret with `2x0000000000000000000000000000000AA` for rejected verification or `3x0000000000000000000000000000000AA` for an already-used token. Restart Netlify Dev after each edit. The form should display an error and keep the data.
- Restart the mock with `QUOTE_MOCK_MODE=failure`, `malformed`, `mail-unavailable`, or `timeout` before the same Node command. The form should retain the data and allow a fresh verification. Switch back to the default to retry.
- Run `npm run test:quote` for automated request, honeypot, field, token, hostname, action, environment, redirect, and upstream error checks. Run `npm run build` for the Vite production build. The repository has no general lint or test command.

Cloudflare's passing test secret returns `example.com` without an action. The function accepts that response only in Netlify Dev with an official test secret and the loopback mock origin. Hosted environments reject the official test secrets and require real, exact host and action verification. Use the documented failing key to exercise rejection because the passing dummy key is designed to return a successful response. [Cloudflare Turnstile test keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) · [Netlify Dev](https://docs.netlify.com/api-and-cli-guides/cli-guides/local-development/)

## Account access and Apps Script integration

- **Cloudflare** needs a client-owned account with access to create and manage Managed Turnstile widgets. Use separate preview and production widgets and register their respective hostnames. The widget action is `quote_request`.
- **Google** needs the script owner or a delegate who can review the current code, authorize MailApp, and deploy web apps that Netlify can reach without a Google sign-in. A Workspace admin may need to enable that deployment access. Use separate Apps Script projects for preview and the new secured production deployment so their properties and delivery state stay independent.
- **Netlify and GitHub** need maintainers who can set environment variables per deploy context, review Deploy Previews, and approve the production release. Keep the feature branch local until push approval.

[Code.gs](Code.gs) is a **reference implementation**. Reconcile its mail subjects, templates, recipients, reply behavior, and any client-owned side effects with the actual script before deployment. Put the shared-secret check ahead of any side effect. Use plain text for interpolated form fields or safely escape them if retaining the client's HTML templates.

Generate separate high-entropy shared secrets for preview and production, for example with `openssl rand -hex 32`. In each secured project, set `FORM_SHARED_SECRET` in Script Properties. Set `PREVIEW_RECIPIENT` to a controlled test inbox in the preview project to route both messages there. Set `ADMIN_EMAIL` to the client's inbox in the secured production project. Deploy the web app to execute as the owning account, with access that lets Netlify POST to its `/exec` URL. Install a daily time-driven trigger for `pruneQuoteDeliveryState`. [Google web apps](https://developers.google.com/apps-script/guides/web) · [Google Content Service](https://developers.google.com/apps-script/guides/content)

### Request and response contract

The function sends `application/x-www-form-urlencoded` with the approved form fields, `requestId`, and `sharedSecret`. Apps Script reads them from `e.parameter`. The response must be JSON. A successful response is `{"ok":true,"requestId":"<same UUID>"}` after both send calls return. An authenticated failure uses `{"ok":false,"requestId":"<same UUID>","code":"mail_unavailable"}`, or the code `busy`, `invalid_request`, or `delivery_unknown`. An authentication failure returns `{"ok":false,"code":"unauthorized"}`. Content Service sends its JSON through a one-time Google redirect. The function fetches that redirect with GET.

The reference uses a script lock and a seven-day delivery record keyed by request ID. Records contain a keyed payload digest and delivery stage. When the admin send is recorded and customer delivery is still pending, an unchanged retry resumes with the customer email. If a send was started but its completion could not be recorded, the script holds that stage for manual reconciliation. Check the controlled inbox or available mail records using the quote reference before resending manually. A successful MailApp call indicates acceptance by the mail service. Inbox delivery can still fail.

## Coordinated cutover

1. Keep the original client deployment available for the currently published frontend. Create the separate secured Apps Script projects and deploy the preview version first.
2. After approval to push, configure the Netlify **Deploy Previews** context with the preview widget's `VITE_TURNSTILE_SITE_KEY` (build scope). Set `TURNSTILE_SECRET_KEY`, `GOOGLE_SCRIPT_URL`, `FORM_SHARED_SECRET`, and `TURNSTILE_ALLOWED_HOSTNAMES` for the preview function (Functions scope where available). Use the exact preview hostname in both the widget settings and the function allowlist. Ensure preview variables resolve to preview values and its script sends both messages only to the controlled inbox. Keep private values unprefixed and out of Git and Vite builds.
3. Verify the Deploy Preview in a browser. Confirm the widget loads under the CSP, a valid submit produces both controlled emails, and a retry with unchanged data resumes safely when applicable. Check that missing or rejected verification preserves the fields. Confirm provider access, email quotas, privacy notice coverage for Turnstile, and the expected email templates before approving the release. [Cloudflare CSP requirements](https://developers.cloudflare.com/turnstile/reference/content-security-policy/)
4. With production approval, provision the separate secured production Apps Script deployment and production widget. Set the equivalent variables in Netlify's **Production** context. Use the actual form-serving hostnames as a comma-separated list without schemes, ports, or wildcards. Publish the frontend and function in the same Netlify deploy, then verify one controlled production quote and both messages.
5. Keep the original endpoint during an agreed rollback window. If needed, republish the previous Netlify deploy while its endpoint is still available. Retire the original endpoint only after confirming the new integration and closing that rollback window.

## Remaining security considerations

- The function rejects replays identified by Siteverify. Cloudflare documents that closely spaced redemptions can both succeed before its replay state propagates. The Apps Script record suppresses repeated sends for the same request ID. Strict cross-request replay protection would require an atomic, shared token-redemption store with short retention. [Cloudflare replay behavior](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/#token-reuse-and-network-convergence)

- The legacy endpoint retains its previous protections until retirement. The secured endpoint depends on a private shared secret. Rotate it in both locations if exposed and plan rotation around in-flight retries because the reference uses it to bind the payload to its request ID.
- Turnstile reduces automated abuse. Review submission volume, mail quotas and Netlify limits before rollout and decide whether a persistent endpoint limit is warranted. Netlify documents code-based limits by IP and domain on all plans. Check the project’s available rule slots, then consider a conservative rule for this function in Deploy Preview. Test shared-IP users and the HTTP 429 response before rollout. Netlify can take up to 10 seconds to enforce a threshold, and a per-IP rule leaves distributed traffic possible. Defer extra infrastructure until abuse or quota pressure justifies it. [Netlify rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/)
- Same-page retries with unchanged details reuse the request ID. A reload, different tab, edited submission, expired delivery record, or distinct request ID can lead to duplicate emails. Before rollout, confirm whether the same-page protection meets the client's needs. Durable browser retry IDs and a longer-lived server ledger can be evaluated if duplicate incidents warrant them. Apps Script storage and email quotas still apply, and a send interrupted between acceptance and its checkpoint requires manual reconciliation.
