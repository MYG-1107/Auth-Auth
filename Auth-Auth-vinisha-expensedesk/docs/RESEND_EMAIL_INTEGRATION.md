# Resend email integration and Render deployment

The repository contains a NestJS backend under `backend/` that sends transactional emails through the official Resend Node.js SDK. The static frontend calls the backend's public API.

## 1. Resend dashboard setup

1. Open [Resend API Keys](https://resend.com/api-keys).
2. Create a key named `ExpenseDesk-Production` (and a separate development key if needed).
3. Select **Sending access**, restricting the key to the verified sender domain.
4. Copy the generated key once and store it only in Render's service environment settings.
5. Open [Resend Domains](https://resend.com/domains), add a domain/subdomain you own, and publish the exact SPF/DKIM DNS records shown by Resend.
6. Verify the domain and set an appropriate DMARC policy after checking existing mail DNS configuration.
7. Configure `RESEND_FROM_EMAIL` to an address on that verified domain, for example `ExpenseDesk <no-reply@auth.example.com>`.

Do not use `onboarding@resend.dev` as a production sender. Resend's test sender has recipient restrictions. Use a verified domain for real account emails.

## 2. Render deployment

The root-level `render.yaml` Blueprint tracks `main`. PR [#3](https://github.com/MYG-1107/Auth-Auth/pull/3), which merged the NestJS authentication backend, was merged into `main` on December 9, 2026. The former `feature/resend-auth-backend` branch is no longer the deployment source.

1. Open [Render Dashboard](https://dashboard.render.com/).
2. Open the existing ExpenseDesk authentication Web Service. The PR deployment notes identify the provisioned service as `expensedesk-auth-api-ddsb`; verify the exact service URL in the dashboard.
3. Confirm the connected repository is `MYG-1107/Auth-Auth` and the deploy branch is `main`.
4. Confirm the service uses `backend/` as its root directory, the build command `npm install --no-audit --no-fund && npm run build`, the start command `npm start`, and health check path `/api/v1/health`.
5. In the Render Environment page, set the following values directly. Never commit them to Git:
   - `MONGODB_URI`: MongoDB connection string.
   - `RESEND_API_KEY`: Resend Sending Access key restricted to the verified sending domain.
   - `RESEND_FROM_EMAIL`: verified sender, e.g. `ExpenseDesk <no-reply@auth.example.com>`.
6. Confirm the remaining Blueprint variables, including `NODE_ENV=production`, `PORT=10000`, `FRONTEND_BASE_URL=https://myg-1107.github.io/Auth-Auth`, `FRONTEND_ALLOWED_ORIGINS=https://myg-1107.github.io`, `AUTH_COOKIE_SAME_SITE=none` and `AUTH_COOKIE_SECURE=true`.
7. Save the environment and deploy. Follow the deployment logs and confirm the API starts without environment-validation or MongoDB connection errors.
8. Open the health URL using the exact Render hostname. The current frontend `auth-config.js` points to `https://expensedesk-auth-api-ddsb.onrender.com`, so the configured check URL is `https://expensedesk-auth-api-ddsb.onrender.com/api/v1/health`. A healthy API returns HTTP 200 and `{"status":"ok","service":"expensedesk-auth-api"}`; the endpoint pings MongoDB and returns HTTP 503 when the database is unavailable.
9. Test signup and email verification with a dedicated test mailbox. Test forgot-password and password reset as well. Check Resend's logs and the recipient mailbox; a successful build or a configured sender address does not prove real delivery.
10. Test login, `GET /api/v1/auth/me`, refresh and logout in each supported browser.

The PR #3 deployment notes recorded a successful Render build, but the service then failed startup because `MONGODB_URI`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL` were missing at that time. The repository cannot read current Render environment settings, so confirm those values in the dashboard rather than assuming the earlier issue has been resolved.

Render Free services spin down after 15 minutes without inbound traffic and the next request may take about one minute to wake.

### MongoDB network access

If using MongoDB Atlas, create a dedicated database user with only the permissions this application needs and enable TLS. Render Free does not provide static outbound IP addresses for an Atlas IP allowlist. Do not open Atlas network access broadly without understanding the exposure; for a production setup, choose a connectivity plan and network policy that supports a restricted allowlist or private networking. Never put database credentials in GitHub.

### Cross-site GitHub Pages cookie limitation

The current frontend is hosted at `myg-1107.github.io` and the API is hosted at `*.onrender.com`. These are different sites. The Blueprint sets `SameSite=None; Secure` and exact credentialed CORS so browsers may send the HttpOnly session cookie cross-site. However, browsers or user privacy settings that block third-party cookies can still prevent the session from persisting.

Test the full login → page navigation/reload → `/auth/me` → refresh → logout flow under the normal privacy settings of each browser you intend to support. For reliable production authentication, move the frontend to a custom domain with an API subdomain under the same registrable domain (for example, `app.example.com` and `api.example.com`) or put the API behind a same-origin reverse proxy.

## 3. Local backend environment

Copy `backend/.env.example` to `backend/.env`. Set:

- `MONGODB_URI` — database connection string.
- `RESEND_API_KEY` — Resend Sending Access key.
- `RESEND_FROM_EMAIL` — verified sender identity.
- `FRONTEND_BASE_URL` — frontend URL used for email links.
- `FRONTEND_ALLOWED_ORIGINS` — comma-separated exact browser origins.
- Session cookie settings appropriate to the selected environment.

The `.gitignore` excludes `.env` and `.env.*`, except `.env.example`. Never commit a real key, MongoDB credential, session secret or token.

## 4. Implemented email/authentication flows

| Flow | Backend action | Expiry |
|---|---|---|
| Signup | Create pending user and send verification email | 24 hours |
| Verification | Validate hashed token, verify account and send welcome email | Single use |
| Forgot password | Generic public response; send reset link for eligible account | 30 minutes |
| Reset password | Hash new password, consume token and revoke sessions | Single use |

Raw tokens are sent to users but only SHA-256 token hashes are stored. Passwords are hashed using Argon2id.

## 5. API routes

All routes use the `/api/v1` prefix:

- `GET /health`
- `POST /auth/register`
- `POST /auth/verify-email`
- `POST /auth/resend-verification`
- `POST /auth/login`
- `POST /auth/refresh`
- `GET /auth/me`
- `POST /auth/logout`
- `POST /auth/forgot-password`
- `POST /auth/reset-password`

## 6. Frontend setup

Set `apiBaseUrl` in the root `auth-config.js` to the deployed API origin. It is currently `https://expensedesk-auth-api-ddsb.onrender.com`; verify that against the Render dashboard before changing it. This URL is public. The Resend API key must never appear in HTML, CSS, browser JavaScript or the GitHub Pages repository.

The frontend uses `credentials: 'include'` for session-cookie requests. The backend issues an HttpOnly cookie and returns a CSRF token from `GET /auth/me`; logout sends that token in the `X-CSRF-Token` header.

## 7. Operational/security follow-up

- Use a Resend Sending Access key restricted to the verified domain.
- Configure HTTPS, exact CORS origins and secure cookies.
- The current in-memory rate limiter is suitable for one backend instance only; use shared throttler storage or a gateway-level rate limiter before horizontal scaling.
- MongoDB TTL cleanup is asynchronous; application queries also check token expiry.
- Configure Resend webhooks and delivery monitoring as a later increment.
- Public registration always assigns the `employee` role. Never accept an admin/manager/finance role from the public form.
- Expense CRUD, tenant/organization scoping, approval-limit enforcement, audit logs and authorization checks on each financial record are not part of this increment. Do not use real employee/financial data until those controls are implemented and independently tested.
