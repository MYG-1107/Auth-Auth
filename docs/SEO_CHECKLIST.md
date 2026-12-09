# SEO and website quality checklist

Target deployment: https://myg-1107.github.io/Auth-Auth/

| # | Requirement | Status | Notes |
|---|---|---|---|
| 1 | sitemap.xml | [x] Added | Lists home, signup, login, password recovery, verification and dashboard routes. |
| 2 | robots.txt | [x] Added | Allows crawling and declares the sitemap URL. |
| 3 | Remove noindex tags | [x] Checked | No noindex directive has been added to these pages. |
| 4 | Canonical tags | [x] Added | Each route uses its clean HTTPS GitHub Pages canonical URL. |
| 5 | Meta titles | [x] Added | Each route has a distinct title. |
| 6 | Meta descriptions | [x] Added | Each route has a route-specific description. |
| 7 | Header hierarchy | [x] Reviewed | One primary H1 per page and lower-level section headings. |
| 8 | Image alt text | [x] Added | API-loaded images receive authored descriptive alt text. |
| 9 | Internal links | [x] Added | Navigation connects home, signup, login, recovery, verification and dashboard. |
| 10 | Broken links | [ ] Verify after deploy | Crawl the published Pages site after GitHub Pages has deployed this branch through the default branch. |
| 11 | Core Web Vitals | [x] Source improvements | Deferred scripts, lazy/async API images, fixed image dimensions and responsive CSS. Actual metrics still need Lighthouse/PageSpeed measurement. |
| 12 | Enforce HTTPS | [ ] Manual GitHub setting | Turn on Settings → Pages → Enforce HTTPS after deployment. Source files cannot enable this repository setting. |
| 13 | Clean URL slugs | [x] Added | Directory URLs: /signup/, /login/, /forgot-password/, /verify-email/, /dashboard/. |
| 14 | OG image | [x] Added | assets/og-expensedesk.svg is a 1200×630 social preview graphic. PNG/JPEG may be more widely supported by some social preview crawlers. |
| 15 | Images from an API | [x] Added | Public home requests relevant travel, receipt and finance images from Wikimedia Commons and displays attribution/license details. |

## Post-deployment checks

- Run a link crawler against the live GitHub Pages deployment.
- Run Lighthouse or PageSpeed Insights on home, login and dashboard; record mobile Core Web Vitals rather than assuming scores.
- Verify the OG image with social sharing debuggers.
- Confirm the GitHub Pages HTTPS enforcement setting is enabled.
- Keep the dashboard demo gate labelled as a prototype. It is not authentication or authorization.
