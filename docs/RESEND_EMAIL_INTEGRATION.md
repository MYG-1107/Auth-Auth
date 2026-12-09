# Resend email integration and Render deployment

The repository now contains a NestJS backend under `backend/` that sends transactional emails through the official Resend Node.js SDK. The static frontend calls the backend's public API.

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

A root-level `render.yaml` Blueprint is included. PR #3 is currently open, so the Blueprint initially points to `feature/resend-auth-backend`. This allows a first test deployment without deploying incomplete code from `main`. After the PR is merged, switch the Blueprint/service source branch to `main`.

1. Open [Render Dashboard](https://dashboard.render.com/).
2. Connect the GitHub account that can access `MYG-1107/Auth-Auth`.
3. Select **New → Blueprint** and choose this repository's `feature/resend-auth-backend` branch.
4. Render reads `render.yaml` and proposes a Web Service named `expensedesk-auth-api` in Singapore. It uses `backend/` as root directory.
5. Review the free plan selection. This is for testing only: Render's free services spin down after 15 minutes of inactivity and the next request may take about one minute to wake.
6. When prompted for the variables marked `sync: false`, enter these directly in Render:
   - `MONGODB_URI`: MongoDB connection string.
   - `RESEND_API_KEY`: Resend Sending Access key.
   - `RESEND_FROM_EMAIL`: verified sender, e.g. `ExpenseDesk <no-reply@auth.example.com>`.
7. Confirm the remaining Blueprint variables, including `FRONTEND_BASE_URL=https://myg-1107.github.io/Auth-Auth`, `FRONTEND_ALLOWED_ORIGINS=https://myg-1107.github.io`, `AUTH_COOKIE_SAME_SITE=none` and `AUTH_COOKIE_SECURE=true`.
8. Create the Blueprint and follow the initial deployment logs.
9. After a successful deployment, open `https://expensedesk-auth-api.onrender.com/api/v1/health`. A healthy response is JSON containing `"status":"ok"`; the endpoint also pings MongoDB.
10. Copy the real Render URL from the service dashboard and set it as `apiBaseUrl` in the root `auth-config.js`.
11. Push the frontend config update and run the full signup, verification, login, current-user, logout, forgot-password and reset-password tests.

The expected service name generally produces `https://expensedesk-auth-api.onrender.com`, but use the exact URL shown by Render because names can be unavailable or changed.

### MongoDB network access

If using MongoDB Atlas, create a dedicated database user with only the permissions this application needs and enable TLS. Render Free does not provide static outbound IP addresses for an Atlas IP allowlist. Do not open Atlas network access broadly without understanding the exposure; for a production setup, choose a connectivity plan and network policy that supports a restricted allowlist or private networking. Never put database credentials in GitHub.

### Cross-site GitHub Pages cookie limitation

The current frontend is hosted at `myg-1107.github.io` and the API will be hosted at `*.onrender.com`. These are different sites. The Blueprint sets `SameSite=None; Secure` and exact credentialed CORS so browsers may send the HttpOnly session cookie cross-site. However, browsers or user privacy settings that block third-party cookies can still prevent the session from persisting. Test the browsers you need to support. For reliable production authentication, move the frontend to a custom domain with an API subdomain under the same registrable domain (for example, `app.example.com` and `api.example.com`) or put the API behind a same-origin reverse proxy.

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

Set `apiBaseUrl` in the root `auth-config.js` to the deployed API origin. This URL is public. The Resend API key must never appear in HTML, CSS, browser JavaScript or the GitHub Pages repository.

The frontend uses `credentials: 'include'` for session-cookie requests. The backend issues an HttpOnly cookie and returns a CSRF token from `GET /auth/me`; logout sends that token in the `X-CSRF-Token` header.

## 7. Operational/security follow-up

- Use a Resend Sending Access key restricted to the verified domain.
- Configure HTTPS, exact CORS origins and secure cookies.
- The current in-memory rate limiter is suitable for one backend instance only; use shared throttler storage or a gateway-level rate limiter before horizontal scaling.
- MongoDB TTL cleanup is asynchronous; application queries also check token expiry.
- Configure Resend webhooks and delivery monitoring as a later increment.
- Public registration always assigns the `employee` role. Never accept an admin/manager/finance role from the public form.
- Expense CRUD, tenant/organization scoping, approval-limit enforcement, audit logs and authorization checks on each financial record are not part of this increment. Do not use real employee/financial data until those controls are implemented and independently tested.
