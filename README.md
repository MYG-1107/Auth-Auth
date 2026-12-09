# Auth / Auth

A responsive, dependency-free static website for the Auth / Auth project.

## Current stage

This repository currently contains the **static presentation layer only**. The website introduces the product direction around identity, authentication, authorization, and access governance.

It does not currently:
- Register or authenticate users.
- Create or validate sessions or tokens.
- Store user, role, or permission data.
- Enforce authorization or protect application resources.
- Connect to a backend or identity provider.

The access overview and request-flow graphics are illustrative UI concepts, not working security controls.

## Run locally

No package installation or build step is required.

1. Clone the repository.
2. Open \`index.html\` in a browser, or run a local static server from the project directory:

   \`\`\`bash
   python -m http.server 8000
   \`\`\`

3. Visit \`http://localhost:8000\`.

## Files

- \`index.html\` — semantic page structure and content.
- \`styles.css\` — responsive layout, components, and visual styling.
- \`script.js\` — mobile navigation and small progressive-enhancement interactions.

## Deploy

The site can be hosted by any static hosting provider. For GitHub Pages, configure the repository's Pages settings to deploy from the chosen branch and the repository root.

## Suggested evolution path

When this becomes a client-facing authentication and authorization application, keep the public marketing site separate from the protected application experience.

1. **Requirements and threat model** — define user types, tenant boundaries, protected resources, sign-in methods, session expectations, and audit requirements.
2. **Authentication** — integrate a maintained identity provider or a properly secured server-side identity service using established standards such as OpenID Connect and OAuth 2.0.
3. **Authorization** — define roles and permissions (RBAC) first, then add resource- or attribute-based rules (ABAC) only where the client's use cases require them.
4. **Server-side enforcement** — validate identity and permissions on every protected API/resource operation. Frontend route guards improve user experience but are not a security boundary.
5. **Operations** — add secure secret management, audit events, rate limiting, account recovery, monitoring, and security testing before production use.

Do not put client secrets, signing keys, access tokens, or confidential configuration in this static frontend. A browser-only website cannot securely enforce authorization by itself.

## Customization

Update the page copy and the links in \`index.html\`. Brand colors, spacing, and layout tokens are defined near the top of \`styles.css\`.
