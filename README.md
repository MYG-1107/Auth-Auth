# ExpenseDesk — Expense Approval System

Responsive static website prototype for employee expense claims, manager approval workflows and finance visibility.

## Pages

- `/` — public product overview and expense workflow.
- `/signup/` — create-account form UI.
- `/login/` — login form UI and clearly labelled dashboard demo entry.
- `/forgot-password/` — password recovery form UI.
- `/verify-email/` — email verification status page.
- `/dashboard/` — the existing expense workspace, moved to a dedicated route.

## Static preview behaviour and limitations

The account forms do not send credentials to a server. They show integration messages instead. The Login page includes a separate **Open the dashboard demo preview** action. It sets a temporary `sessionStorage` flag so the existing dashboard can be inspected in the same browser tab.

This flag is **not authentication** and can be bypassed by anyone who can inspect or edit browser state. The dashboard preview must not contain real employee or financial data. Production authentication and authorization must be implemented and enforced by a backend before client use.

## Run locally

From the repository root:

    python -m http.server 8000

Open http://localhost:8000/. The folder-based routes resolve to their `index.html` files on a static server.

## Image API

The public home page searches Wikimedia Commons at runtime using its MediaWiki Action API. Image results are required to include a publicly available HTTPS thumbnail and a license label; the page displays attribution and links to the original file description. Images use descriptive alt text, lazy loading and async decoding. If the API is temporarily unavailable, a fallback placeholder is displayed.

## SEO and deployment

- `sitemap.xml` and `robots.txt` are included.
- Each page has a unique title, description, canonical URL and Open Graph metadata.
- `assets/og-expensedesk.svg` is the social sharing graphic (SVG social-card support varies; a PNG/JPEG may be more widely supported by some crawlers).
- Page routes use clean directory slugs.
- See [docs/SEO_CHECKLIST.md](docs/SEO_CHECKLIST.md) for the fifteen requested checks and manual post-deployment items.
- GitHub Pages HTTPS enforcement must be enabled manually in repository Settings → Pages. Run Lighthouse/PageSpeed and a broken-link crawl after deployment; source review cannot certify live metrics.

## Resend email integration

See [docs/RESEND_EMAIL_INTEGRATION.md](docs/RESEND_EMAIL_INTEGRATION.md). Resend can deliver verification and password-reset emails, but the backend must own account creation, token generation/validation, password hashing, sessions and authorization. Never add SMTP passwords or Resend API keys to static HTML or browser JavaScript.

`auth-config.js` contains only a public API base URL placeholder and proposed endpoint paths. No secrets belong there.

## Production architecture direction

The uploaded team architecture plan proposes Angular + TypeScript for the frontend, NestJS + TypeScript for the API, MongoDB/Mongoose for persistent records and Valkey or Redis for temporary state. Confirm the approved stack and versions with the team before introducing backend packages.

The backend must validate identity, role, named permissions, record ownership/scope and the manager approval limit for every protected operation. Apply deny-by-default and least privilege, and audit sensitive actions.
