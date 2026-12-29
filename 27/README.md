# ExpenseDesk — Expense Approval System

Responsive frontend prototype plus a NestJS authentication API foundation for employee expense claims, manager approval workflows and finance visibility.

## Frontend pages

- `/` — public product overview and expense workflow.
- `/signup/` — account registration form connected to the authentication API.
- `/login/` — login form and clearly labelled dashboard demo entry.
- `/forgot-password/` — password recovery request.
- `/reset-password/` — password reset form opened from a one-time email link.
- `/verify-email/` — consumes an email-verification token.
- `/dashboard/` — prototype expense workspace.

The public frontend remains deployable as a static site. The public API origin is configured in `auth-config.js`. No private credentials belong in that file.

## Backend

The `backend/` folder contains a NestJS 12 API with MongoDB persistence and Resend transactional email integration.

Implemented API workflows:

- Account registration with Argon2id password hashing.
- Single-use email verification tokens (24-hour expiry).
- Login with HttpOnly session cookies.
- Session refresh and logout with CSRF validation.
- Forgot-password requests with generic anti-enumeration responses.
- Single-use password reset tokens (30-minute expiry) and session revocation.
- Welcome, verification and password-reset email templates sent using the Resend Node.js SDK.
- Employee expense submission, private receipt retrieval and correction/resubmission.
- Full-screen expense creation/editing with draft saves, receipt previews, category/look-up values and dynamic custom fields; successful submissions return to Dashboard.
- Role-gated manager approval workspace with assigned-only queues, self-approval prevention, spending limits, escalation, decision notes and approval history.
- DTO validation, exact-origin CORS, security headers and request throttling.

See [backend/README.md](backend/README.md) for local setup, Render deployment, environment variables, routes, cookie requirements and security notes. The root [render.yaml](render.yaml) defines the Render Blueprint. See [docs/RESEND_EMAIL_INTEGRATION.md](docs/RESEND_EMAIL_INTEGRATION.md) for the Resend account checklist.

## Render deployment

PR [#3](https://github.com/MYG-1107/Auth-Auth/pull/3) was merged into `main` on December 9, 2026. The Render Blueprint now tracks `main`; do not deploy the old `feature/resend-auth-backend` branch.

The frontend's current public API configuration points to:

`https://expensedesk-auth-api-ddsb.onrender.com`

The corresponding readiness endpoint is:

`https://expensedesk-auth-api-ddsb.onrender.com/api/v1/health`

The repository configuration and PR deployment notes identify this as the provisioned Render service URL. The URL must still be checked in the Render dashboard and the live health endpoint before treating the deployment as healthy. A healthy response is JSON containing `"status":"ok"`; the endpoint also pings MongoDB.

The Render service must have these secret/configuration values set in its Environment page:

- `MONGODB_URI` — MongoDB connection string for the application database.
- `RESEND_API_KEY` — Resend Sending Access key restricted to the verified sender domain.
- `RESEND_FROM_EMAIL` — sender identity on that verified domain, for example `ExpenseDesk <no-reply@auth.example.com>`.

The Blueprint already supplies the non-secret runtime settings, including the GitHub Pages frontend URL/origin, HTTPS-only cookies and `SameSite=None`. Render Free services sleep after 15 minutes without inbound traffic and may take around a minute to wake. Choose a paid plan for always-on production behavior.

## Deployment verification status

A successful source build is not proof of a working production deployment. The PR #3 deployment notes recorded a successful Render build but a runtime startup failure because the three values above were missing at that time. Confirm that they have since been added, then verify:

1. `GET /api/v1/health` returns HTTP 200 with `{"status":"ok"}`.
2. Render logs show MongoDB connected and no environment-validation/startup errors.
3. Signup sends a real verification email from the verified Resend sender; the link verifies the account.
4. Forgot-password sends a real reset email; the one-time reset link changes the password.
5. Login sets the session cookie, `GET /api/v1/auth/me` returns the user on a subsequent request, refresh rotates the session, and logout revokes it.

Do not paste Render secrets, MongoDB credentials, Resend keys or raw authentication tokens into GitHub or chat.

## GitHub Pages and session-cookie limitation

The current frontend is hosted at `myg-1107.github.io`, while the API is hosted at `*.onrender.com`. These are different sites. The API uses `SameSite=None; Secure` and credentialed CORS, and frontend requests use `credentials: "include"`. This permits cross-site cookies where browser policy allows them, but browsers or user privacy settings that block third-party cookies may still prevent login persistence.

Test the login/refresh/`/auth/me` flow in every browser version you intend to support, including its third-party-cookie/privacy settings. For reliable production authentication, use a custom frontend domain and API subdomain under the same registrable domain (for example, `app.example.com` and `api.example.com`) or a same-origin reverse proxy. Until those browser tests pass, do not claim session persistence is verified.

## Static preview limitations

The login page includes a separate **Open the dashboard demo preview** action. It sets a temporary `sessionStorage` flag so the existing dashboard can be inspected in the same browser tab. This is not authentication and must never protect real data.

Employee claims and manager decisions are persisted, with server-side assignment, self-approval and spending-limit checks. Finance/admin accounts can review escalated expenses routed to them. Organization-specific tenant assignment and organization-wide finance reporting are not implemented. Local receipt files are private and access-controlled but require durable private storage before production deployment. Continue using test data until those deployment and tenant controls are reviewed.

## Run the static frontend locally

From the repository root:

```bash
python -m http.server 8000
```

Open `http://localhost:8000/`.

## Run the backend locally

From `backend/`:

```bash
cp .env.example .env
npm install
npm run build
npm run start:dev
```

Configure the environment variables in `backend/.env` before starting the API. Never commit the real `.env` file.

Existing manager accounts receive the default INR 10,000 approval limit through the migration. From `backend/`, run `npm run migrate:manager-limits` once after configuring `MONGODB_URI`. Run `npm test` to build the API and execute the expense-form and approval-service tests.

## SEO and deployment

- `sitemap.xml` and `robots.txt` are included.
- Each public page has a unique title, description, canonical URL and Open Graph metadata.
- Page routes use clean directory slugs.
- See [docs/SEO_CHECKLIST.md](docs/SEO_CHECKLIST.md) for the fifteen requested checks and manual post-deployment items.
- Run Lighthouse/PageSpeed and a broken-link crawl after deployment; source review cannot certify live metrics.
