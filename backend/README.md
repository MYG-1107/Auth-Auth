# ExpenseDesk Authentication API

NestJS API for the existing static ExpenseDesk frontend. This first backend increment implements account registration, email verification, login sessions, logout, session refresh, forgot-password and password-reset workflows.

## Runtime

- Node.js 22.12 or newer
- NestJS 12
- MongoDB with a dedicated application database/user
- Resend account with a verified sending domain
- HTTPS in production

The API currently persists users, one-time tokens and sessions in MongoDB. Token/session collections have TTL indexes; the application also checks expiry in every relevant query. Valkey/Redis is not required for this first increment.

## Deploy to Render

A root-level `render.yaml` Blueprint is included. It defines a Node.js Web Service named `expensedesk-auth-api` in Singapore, uses `backend/` as its root directory, builds with `npm install --no-audit --no-fund && npm run build`, starts with `npm start`, and checks `/api/v1/health`.

Deployment steps:

1. The current Blueprint points at the PR branch `feature/resend-auth-backend` because the backend has not yet been merged into `main`.
2. Sign in to Render and connect the GitHub account that has access to `MYG-1107/Auth-Auth`.
3. Create the Blueprint using this repository and the `feature/resend-auth-backend` branch. Render detects the root `render.yaml`.
4. Review the service settings. The initial plan is `free` for testing only; it spins down after 15 minutes without inbound traffic and the next request can take around one minute to wake it.
5. Render will prompt for the three variables marked `sync: false`. Enter their values directly in Render:
   - `MONGODB_URI`: MongoDB connection string for the application database.
   - `RESEND_API_KEY`: Resend Sending Access key restricted to the verified sending domain.
   - `RESEND_FROM_EMAIL`: sender such as `ExpenseDesk <no-reply@auth.example.com>` on the verified domain.
6. Confirm the remaining variables in the Blueprint: production mode, GitHub Pages frontend URL/origin, HTTPS-only cookie and `SameSite=None`.
7. Create the Blueprint and watch the first deploy in Render's Events/Logs.
8. When deployment succeeds, open `https://expensedesk-auth-api.onrender.com/api/v1/health`. A healthy result is JSON with `status: ok`; the health check also pings MongoDB.
9. Copy the actual `onrender.com` API origin from Render and update `apiBaseUrl` in the repository-root `auth-config.js`. The URL is public configuration; the Resend key is not.
10. Push the frontend configuration change and test signup, verification, login, `/auth/me`, logout, forgot-password and reset-password.
11. After PR #3 is merged, change the Blueprint/service branch to `main` so production deployment tracks the protected default branch.

If Render reports a missing GitHub repository, check the Render GitHub App installation permissions and grant access to this repository. Do not share your Render account password or API token in chat.

## Local setup

1. Copy `.env.example` to `.env`.
2. Set `MONGODB_URI`.
3. Set `RESEND_API_KEY` to a server-side Resend Sending Access key.
4. Set `RESEND_FROM_EMAIL` to an address on a verified Resend domain.
5. Set `FRONTEND_BASE_URL` and `FRONTEND_ALLOWED_ORIGINS` to your actual frontend URL/origin.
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

## GitHub Pages cookie caveat

The current frontend is hosted at `myg-1107.github.io`, while the API is hosted at `*.onrender.com`. These are different sites. The Render Blueprint uses `SameSite=None; Secure` so the browser is allowed to send the session cookie cross-site, but browsers or user privacy settings that block third-party cookies may still prevent login persistence. Test in the actual browsers you need to support. For reliable production authentication, move the frontend to a custom domain with an API subdomain under the same registrable domain (for example, `app.example.com` and `api.example.com`) or use a same-origin reverse proxy.

## Email behavior

- Verification links expire after 24 hours and are single-use.
- Password-reset links expire after 30 minutes and are single-use.
- Raw tokens are sent by email but only SHA-256 token hashes are stored.
- Passwords are hashed with Argon2id.
- Password reset revokes all existing sessions.
- Forgot-password and resend-verification endpoints return generic responses to reduce account enumeration.
- The backend sends verification, welcome and reset emails through the Resend Node.js SDK.

## API routes

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | API/MongoDB readiness check |
| POST | `/auth/register` | Create a pending account and send verification |
| POST | `/auth/verify-email` | Consume a verification token |
| POST | `/auth/resend-verification` | Request a new verification email |
| POST | `/auth/login` | Verify credentials and set session cookie |
| POST | `/auth/refresh` | Rotate the session cookie |
| GET | `/auth/me` | Return the current user and a CSRF token |
| POST | `/auth/logout` | Validate CSRF token and revoke the session |
| POST | `/auth/forgot-password` | Request password reset |
| POST | `/auth/reset-password` | Consume reset token and change password |

All routes use the `/api/v1` prefix.

## Security and operational notes

- Do not commit `.env` or paste API keys into issues, pull requests or chat.
- Configure a Resend Sending Access key restricted to the verified sender domain.
- Use HTTPS, exact CORS origins and secure cookies in production.
- The default in-memory rate-limit storage is suitable only for a single API instance. Use shared throttler storage or gateway-level rate limiting before horizontal scaling.
- MongoDB TTL indexes clean up expired records asynchronously; application queries also check expiry.
- Configure Resend webhooks and delivery monitoring as a follow-up increment.
- Role is server-assigned to `employee` during public registration. Never accept a role from the public registration form.
- The dashboard still contains prototype/sample expense UI. Do not enter real employee or financial data until expense CRUD, tenant scoping, authorization and audit logging are implemented and reviewed.
