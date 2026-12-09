# ExpenseDesk Authentication API

NestJS API for the existing static ExpenseDesk frontend. This first backend increment implements account registration, email verification, login sessions, logout, session refresh, forgot-password and password-reset workflows.

## Runtime

- Node.js 22.12 or newer
- NestJS 12
- MongoDB with a dedicated application database/user
- Resend account with a verified sending domain
- HTTPS in production

The API currently persists users, one-time tokens and sessions in MongoDB. Token/session collections have TTL indexes; the application also checks expiry in every relevant query. Valkey/Redis is not required for this first increment.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `MONGODB_URI`.
3. Set `RESEND_API_KEY` to a server-side Resend Sending Access key.
4. Set `RESEND_FROM_EMAIL` to an address on a verified Resend domain.
5. Set `FRONTEND_BASE_URL` and `FRONTEND_ALLOWED_ORIGINS` to your actual frontend origin(s).
6. Run:

```bash
npm install
npm run build
npm run start:dev
```

The API is available at `http://localhost:3000/api/v1`. Health check: `GET /api/v1/health`.

## Frontend connection

Update the public `apiBaseUrl` in the repository-root `auth-config.js` to the deployed API origin. The URL is public configuration; the Resend API key must never be added there.

The login endpoint sets an HttpOnly session cookie. The frontend must use `credentials: 'include'`. The `/auth/me` response issues a CSRF token that must be sent as `X-CSRF-Token` for authenticated state-changing requests such as logout.

## Session-cookie deployment requirement

The existing frontend is hosted on `myg-1107.github.io`. A separately hosted API is a cross-site origin. Even with `SameSite=None; Secure`, browsers or privacy settings can block third-party cookies. For reliable production authentication, use a custom frontend domain and API subdomain under the same registrable domain (for example, `app.example.com` and `api.example.com`) or route the API through a same-origin reverse proxy. Configure exact origins; do not use wildcard CORS with credentials.

When frontend and API are on related subdomains, configure `AUTH_COOKIE_SAME_SITE=lax`, `AUTH_COOKIE_SECURE=true`, and, only if needed, `AUTH_COOKIE_DOMAIN=.example.com`.

## Email behavior

- Verification links expire after 24 hours and are single-use.
- Password-reset links expire after 30 minutes and are single-use.
- Raw tokens are sent by email but only SHA-256 token hashes are stored.
- Passwords are hashed with Argon2id.
- Password reset revokes all existing sessions.
- Forgot-password and resend-verification endpoints return generic responses to reduce account enumeration.
- The backend sends verification, welcome and reset emails through Resend's Node.js SDK.

## API routes

| Method | Route | Purpose |
|---|---|---|
| POST | `/auth/register` | Create a pending account and send verification |
| POST | `/auth/verify-email` | Consume a verification token |
| POST | `/auth/resend-verification` | Request a new verification email |
| POST | `/auth/login` | Verify credentials and set session cookie |
| POST | `/auth/refresh` | Rotate the session cookie |
| GET | `/auth/me` | Return the current user and a CSRF token |
| POST | `/auth/logout` | Validate CSRF token and revoke the session |
| POST | `/auth/forgot-password` | Request password reset |
| POST | `/auth/reset-password` | Consume reset token and change password |

All routes are prefixed with `/api/v1`.

## Security and operational notes

- Do not commit `.env` or paste API keys into issues, pull requests or chat.
- Configure a Resend Sending Access key restricted to the verified sender domain.
- Use HTTPS, exact CORS origins and secure cookies in production.
- The default in-memory rate-limit storage is suitable only for a single API instance. Use a shared throttler storage adapter or gateway-level rate limiting before horizontal scaling.
- Create/confirm MongoDB TTL indexes during deployment and retain backups according to your data policy.
- Configure Resend webhooks and delivery monitoring as a follow-up increment.
- Role is server-assigned to `employee` during public registration. Never accept a role from the public registration form.
- The dashboard still contains prototype/sample expense UI. Do not enter real employee or financial information until expense CRUD, tenant scoping, authorization and audit logging are implemented and reviewed.
