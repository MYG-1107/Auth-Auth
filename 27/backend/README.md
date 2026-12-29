# ExpenseDesk Authentication API

NestJS API for the static ExpenseDesk frontend. It implements account registration, email verification, login sessions, employee expense claims and receipts, and assigned-manager approval workflows with spending limits and audit history.

## Runtime

- Node.js 22.12 or newer
- NestJS 12
- MongoDB with a dedicated application database/user
- Resend account with a verified sending domain
- HTTPS in production

The API currently persists users, one-time tokens and sessions in MongoDB. Token/session collections have TTL indexes; the application also checks expiry in every relevant query. Valkey/Redis is not required for this first increment.

## Deploy to Render

The root-level `render.yaml` Blueprint tracks `main` (the repository's default branch), uses `backend/` as its root directory, builds with `npm install --no-audit --no-fund && npm run build`, starts with `npm start`, and checks `/api/v1/health`.

PR [#3](https://github.com/MYG-1107/Auth-Auth/pull/3), which added the backend, was merged into `main` on December 9, 2026. Do not create or deploy a new Blueprint from the obsolete `feature/resend-auth-backend` branch.

Deployment checklist:

1. In Render, open the existing ExpenseDesk authentication Web Service (the PR deployment notes identify it as `expensedesk-auth-api-ddsb`).
2. Confirm its connected repository is `MYG-1107/Auth-Auth` and its deploy branch is `main`. If it still tracks `feature/resend-auth-backend`, change the service's branch to `main`.
3. Confirm the service root directory is `backend`, the build command is `npm install --no-audit --no-fund && npm run build`, the start command is `npm start`, and the health-check path is `/api/v1/health`.
4. In the Render Environment page, set the following values directly. Do not commit them to Git:
   - `MONGODB_URI`: MongoDB connection string for the application database.
   - `RESEND_API_KEY`: Resend Sending Access key restricted to the verified sending domain.
   - `RESEND_FROM_EMAIL`: sender such as `ExpenseDesk <no-reply@auth.example.com>` on the verified domain.
5. Confirm the Blueprint-provided non-secret values: `NODE_ENV=production`, `PORT=10000`, `FRONTEND_BASE_URL=https://myg-1107.github.io/Auth-Auth`, `FRONTEND_ALLOWED_ORIGINS=https://myg-1107.github.io`, `SESSION_COOKIE_NAME=expensedesk.sid`, `SESSION_TTL_DAYS=7`, `AUTH_COOKIE_SAME_SITE=none` and `AUTH_COOKIE_SECURE=true`.
6. Save the environment, trigger a deploy if Render does not deploy automatically, and inspect Events/Logs for successful startup and database connection.
7. Open the service URL shown in the Render dashboard. The current repository frontend configuration points to `https://expensedesk-auth-api-ddsb.onrender.com`, so its health endpoint is `https://expensedesk-auth-api-ddsb.onrender.com/api/v1/health`. Verify the exact hostname against the service dashboard before changing `auth-config.js`.
8. The health route must return HTTP 200 and `{"status":"ok","service":"expensedesk-auth-api"}`. It performs a MongoDB ping; a failed or disconnected database returns HTTP 503.
9. Test actual signup/verification, login, `/auth/me`, refresh, logout, forgot-password and reset-password flows with a dedicated test account. Check Resend's Logs/Emails for accepted/sent/delivered events and confirm receipt in the test mailbox.

The PR #3 deployment notes recorded a successful Render build, followed by a runtime startup failure because `MONGODB_URI`, `RESEND_API_KEY` and `RESEND_FROM_EMAIL` were not configured at that time. The repository does not expose Render's current environment values. Re-check them in the dashboard; do not infer they are set merely because a deployment exists.

Render Free services spin down after 15 minutes without inbound traffic and the next request can take around one minute to wake. Use a paid plan for always-on production behavior.

If Render reports a missing GitHub repository, check the Render GitHub App installation permissions and grant access to this repository. Do not share your Render account password or API token.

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

### Manager approval setup and tests

Managers default to an INR 10,000 approval limit. After configuring `MONGODB_URI`, migrate existing manager records once:

```bash
npm run migrate:manager-limits
```

Run the API build and expense-form plus manager-approval service tests with:

```bash
npm test
```

The tests cover approval below and exactly at the limit, blocking above-limit and self-approval attempts, required rejection/correction notes, escalation routing and approval/audit history persistence.

## Frontend connection

Update the public `apiBaseUrl` in the repository-root `auth-config.js` to the deployed API origin. It is currently set to `https://expensedesk-auth-api-ddsb.onrender.com`. Confirm this exactly matches the Render service's public URL before changing it. The URL is public configuration; the Resend API key must never be added there.

The login endpoint sets an HttpOnly session cookie. The frontend must use `credentials: 'include'`. The `/auth/me` response issues a CSRF token that must be sent as `X-CSRF-Token` for authenticated state-changing requests such as logout.

## GitHub Pages cookie caveat

The frontend is hosted at `myg-1107.github.io`, while the API is hosted at `*.onrender.com`. These are different sites. The Render Blueprint uses `SameSite=None; Secure` so the browser may send the session cookie cross-site, but browsers or user privacy settings that block third-party cookies may still prevent login persistence.

Test in each supported browser with its normal privacy settings. Verify that login sets the cookie, `/auth/me` succeeds after navigation/reload, refresh rotates the cookie, and logout clears it. For reliable production authentication, move the frontend to a custom domain with an API subdomain under the same registrable domain (for example, `app.example.com` and `api.example.com`) or use a same-origin reverse proxy. Do not claim cross-browser persistence until those tests pass.

## Email behavior

- Verification links expire after 24 hours and are single-use.
- Password-reset links expire after 30 minutes and are single-use.
- Raw tokens are sent by email but only SHA-256 token hashes are stored.
- Passwords are hashed with Argon2id.
- Password reset revokes all existing sessions.
- Forgot-password and resend-verification endpoints return generic responses to reduce account enumeration.
- The backend sends verification, welcome and reset emails through the Resend Node.js SDK.

A configured sender address is not proof of email delivery. Verify the domain and sender in Resend, use a Sending Access key for that domain, and test real messages while checking the Resend logs and recipient mailbox.

## API routes

| Method | Route | Purpose |
|---|---|---|
| GET | `/health` | API/MongoDB readiness check |
| POST | `/auth/register` | Create a pending account and send verification |
| POST | `/auth/verify-email` | Consume an email-verification token |
| POST | `/auth/resend-verification` | Request a new verification email |
| POST | `/auth/login` | Verify credentials and set session cookie |
| POST | `/auth/refresh` | Rotate the session cookie |
| GET | `/auth/me` | Return the current user and a CSRF token |
| POST | `/auth/logout` | Validate CSRF token and revoke the session |
| POST | `/auth/forgot-password` | Request password reset |
| POST | `/auth/reset-password` | Consume reset token and change password |
| POST | `/expenses` | Create an authenticated user's expense |
| GET | `/expenses/my` | List the authenticated user's expenses |
| GET | `/expenses/lookups` | Get expense categories and user-scoped supplier, quote and project values |
| GET | `/expenses/approvals` | List the manager's assigned queue or elevated approver's escalation queue |
| GET | `/expenses/approvals/history` | List the signed-in approver's decision history; accepts `?action=` filter |
| POST | `/expenses/:id/approve` | Approve an eligible assigned/escalated expense |
| POST | `/expenses/:id/reject` | Reject with a required `reason` |
| POST | `/expenses/:id/request-correction` | Request changes with a required `note` |
| POST | `/expenses/:id/escalate` | Escalate a manager-assigned expense with an optional `note` |
| GET | `/expenses/:id` | Get expense details |
| GET | `/expenses/:id/receipt` | Get an authorized expense receipt |
| PATCH | `/expenses/:id` | Update and resubmit an expense |

All routes use the `/api/v1` prefix.

### Expense creation and editing

The dashboard submits `POST /expenses` for new claims and `PATCH /expenses/:id` for drafts or expenses marked `CORRECTION_REQUESTED`. Both requests use multipart form data; receipt files are optional and limited to JPEG, PNG, WebP or PDF up to 10 MB. The API validates file contents, keeps receipts in private storage, and allows edits only to the owning employee while the expense is a draft or awaiting correction.

Expenses store their type, reference, supplier/vendor, quote, project and up to 30 validated custom fields. No database migration is required for these optional Mongoose fields. The lookup route returns categories and values from that employee's prior expenses; separate supplier, quote and project catalog models are not currently implemented.

## Security and operational notes

- Do not commit `.env` or paste API keys into issues, pull requests or chat.
- Configure a Resend Sending Access key restricted to the verified sender domain.
- Use HTTPS, exact CORS origins and secure cookies in production.
- Receipt uploads are stored outside the static frontend root and served only through the authenticated, ownership-checked receipt route. The default local filesystem is not durable across ephemeral production deployments; configure private persistent/object storage before production use.
- The default in-memory rate-limit storage is suitable only for a single API instance. Use shared throttler storage or gateway-level rate limiting before horizontal scaling.
- MongoDB TTL indexes clean up expired records asynchronously; application queries also check expiry.
- Configure Resend webhooks and delivery monitoring as a follow-up increment.
- Role is server-assigned to `employee` during public registration. Never accept a role from the public registration form.
- Employee claims and approval decisions are persisted. Manager queue and decision routes enforce assignment, prevent self-approval, enforce the manager's database-backed limit and record decision/audit history. Elevated approvers can only act on escalated expenses routed to them or left unassigned.
- Organization-specific tenant assignment and organization-wide finance reporting are not implemented. Receipt files use private local storage, which is not durable across ephemeral deployments; configure private persistent/object storage before production use.
