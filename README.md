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

The public frontend remains deployable as a static site. Set the public API origin in `auth-config.js` after deploying the backend. No private credentials belong in that file.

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
- DTO validation, exact-origin CORS, security headers and request throttling.

See [backend/README.md](backend/README.md) for local setup, Render deployment, environment variables, routes, cookie requirements and security notes. The root [render.yaml](render.yaml) defines the Render Blueprint. See [docs/RESEND_EMAIL_INTEGRATION.md](docs/RESEND_EMAIL_INTEGRATION.md) for the Resend account checklist.

## Render deployment\n\nA Render Blueprint is provided at the repository root. The first test deployment uses the PR branch `feature/resend-auth-backend` because the backend is not yet merged into `main`. Connect the GitHub repository in Render and create a Blueprint from that branch. After PR #3 is merged, switch the Blueprint/service branch to `main`. Render prompts for the MongoDB URI, Resend API key and verified sender address. See [backend/README.md](backend/README.md) for the exact setup sequence.\n\nThe initial Blueprint uses Render's free plan for testing. Free web services sleep after 15 minutes without inbound traffic and may take around a minute to wake. Choose a paid plan for always-on production behavior.\n\n## Important configuration still required

The source code does not contain a Resend API key, MongoDB credentials or a deployed API URL. Before live email/authentication can work:

1. Verify a sender domain in Resend and create a Sending Access API key restricted to that domain.
2. Create a MongoDB database/user and configure `MONGODB_URI`.
3. Deploy `backend/` to an HTTPS Node.js host and add the backend environment variables there.
4. Configure the frontend's `apiBaseUrl` in `auth-config.js` to the deployed API origin.
5. Configure the exact frontend origin in `FRONTEND_ALLOWED_ORIGINS`.

The current GitHub Pages origin and a separately hosted API are cross-site. Browser privacy settings may block cross-site session cookies, even with `SameSite=None; Secure`. For reliable production login, use a custom frontend domain and API subdomain under the same registrable domain (or a same-origin reverse proxy). Do not treat a successful build as proof that live email delivery or browser cookie behavior has been verified.

## Static preview limitations

The login page includes a separate **Open the dashboard demo preview** action. It sets a temporary `sessionStorage` flag so the existing dashboard can be inspected in the same browser tab. This is not authentication and must never protect real data.

The dashboard currently contains prototype/sample expense UI. Production expense CRUD, organization/tenant scoping, manager approval-limit enforcement, finance permissions and audit logging remain separate implementation work. No real employee or financial data should be entered until those controls are implemented and tested.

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

## SEO and deployment

- `sitemap.xml` and `robots.txt` are included.
- Each public page has a unique title, description, canonical URL and Open Graph metadata.
- Page routes use clean directory slugs.
- See [docs/SEO_CHECKLIST.md](docs/SEO_CHECKLIST.md) for the fifteen requested checks and manual post-deployment items.
- Run Lighthouse/PageSpeed and a broken-link crawl after deployment; source review cannot certify live metrics.
