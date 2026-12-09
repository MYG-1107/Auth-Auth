# Resend email integration

The repository now contains a NestJS backend under `backend/` that sends transactional emails through the official Resend Node.js SDK. The frontend remains static and only calls the backend's public API.

## Resend dashboard setup

1. Open [Resend API Keys](https://resend.com/api-keys).
2. Create a key named `ExpenseDesk-Production` (and a separate development key if needed).
3. Select **Sending access**, restricting the key to the verified sender domain.
4. Copy the generated key once and store it only in the backend host's secret/environment settings.
5. Open [Resend Domains](https://resend.com/domains), add a domain/subdomain you own, and publish the exact SPF/DKIM DNS records shown by Resend.
6. Verify the domain and set an appropriate DMARC policy after checking existing mail DNS configuration.
7. Configure `RESEND_FROM_EMAIL` to an address on that verified domain, for example `ExpenseDesk <no-reply@auth.example.com>`.

Do not use `onboarding@resend.dev` as a production sender. Resend's test sender has recipient restrictions. Use a verified domain for real account emails.

## Backend environment

Copy `backend/.env.example` to `backend/.env` for local development. Set:

- `MONGODB_URI` — MongoDB database connection string.
- `RESEND_API_KEY` — Resend Sending Access key.
- `RESEND_FROM_EMAIL` — verified sending identity.
- `FRONTEND_BASE_URL` — base URL used to construct verification/reset links.
- `FRONTEND_ALLOWED_ORIGINS` — comma-separated, exact browser origins allowed to call the API.
- Cookie/session settings appropriate to local development or production.

The `.gitignore` already excludes `.env` and `.env.*`, except `.env.example`. Never commit a real key, MongoDB credential, signing secret or token.

## Implemented email flows

| Flow | Backend action | Expiry |
|---|---|---|
| Signup | Store unverified user; send verification message | 24 hours |
| Verification | Hash and validate token; mark account verified; send welcome email | Single use |
| Forgot password | Return generic response; send reset message for an eligible account | 30 minutes |
| Password reset | Hash new password; consume token; revoke sessions | Single use |

The API persists token hashes rather than raw tokens. Passwords are hashed with Argon2id. Forgot-password and resend-verification responses are generic so callers cannot use the endpoint to enumerate registered accounts.

## API routes

All routes use the `/api/v1` prefix:

- `POST /auth/register`
- `POST /auth/verify-email`
- `POST /auth/resend-verification`
- `POST /auth/login`
- `POST /auth/refresh`
- `GET /auth/me`
- `POST /auth/logout`
- `POST /auth/forgot-password`
- `POST /auth/reset-password`
- `GET /health`

## Frontend setup

Set `apiBaseUrl` in the root `auth-config.js` to the deployed API origin. It is safe for this URL to be public. The Resend key must never appear in HTML, CSS, browser JavaScript or the GitHub Pages repository.

The frontend uses `credentials: 'include'` for session-cookie requests. The backend issues an HttpOnly cookie and returns a CSRF token from `GET /auth/me`; logout sends that token in the `X-CSRF-Token` header.

## Domain and cookie warning

The current frontend is hosted on `myg-1107.github.io`. A separately hosted API is cross-site. Setting `SameSite=None; Secure` is necessary for cross-site cookies, but some browser privacy settings block third-party cookies entirely. For production, use an app domain and API subdomain under the same registrable domain (for example `app.example.com` and `api.example.com`) or use a same-origin reverse proxy.

For related subdomains over HTTPS, typically set `AUTH_COOKIE_SAME_SITE=lax`, `AUTH_COOKIE_SECURE=true`, and optionally `AUTH_COOKIE_DOMAIN=.example.com`. Do not set a broad cookie domain unless it is required and controlled by the application.

## Validation and next steps

The backend CI workflow installs dependencies and builds the API on pull requests. After deployment, test with an approved recipient and verify Resend logs, message delivery, expired/reused tokens, session cookies and password-reset revocation.

This increment does not yet implement expense CRUD, organization/tenant scoping, permission checks on expense records, manager approval-limit enforcement, audit logs or Resend webhooks. Those remain required before using real employee or financial data.
