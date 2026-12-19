# DOTS — sales-page measurement coverage and historical baseline

Date: 2026-11-03; scope extension: 2026-12-16. The original five-page metrics below remain a historical five-page baseline; the additional pages are not backfilled into that baseline. Draft measurement fix only; no production deployment.

## Scope extension — 16 December 2026

The contact-transition tracking cohort is extended from the original five pages to eight:
- Original five: /smart-home-villa/, /knx-smart-home/, /smart-home-system-upgrade/, /structure-control/, /bms-retrofit/.
- Added: /smart-home/, /smart-home-price/, /siemens-desigo-bms/.

The three added pages already use BaseLayout and expose existing internal contact routes: /smart-home/ links to /contactus/; /smart-home-price/ links to /contactus/?intent=quote#contact-form-wrapper; /siemens-desigo-bms/ links to /contactus/?intent=bms#contact-form-wrapper. Existing phone and WhatsApp links remain owned by the shared BaseLayout tracker. No new visible CTA, form, lead event, tracking ID, consent change, UTM/gclid handling, CRM route, schema, canonical or sitemap change is included.

The scoped fallback emits one path-only cta_click only for untagged same-origin links inside BaseLayout's <main> content to /contactus/. Header and footer navigation are excluded. It skips links or descendants already owned by data-ga-event, so the shared tracker remains the sole owner of explicitly tagged CTAs. It sends no query, fragment, link text, form content, email, phone or other PII. A click remains a contact transition, not a lead.

The historic GSC/GA4 tables below cover only the original five pages and must not be re-labelled as eight-page data. The three added pages start a new measurement cohort after an approved deployment; compare only complete, equivalent windows and keep missing rows as Unknown rather than zero.

## Verification update — 2026-12-01

For the five priority pages, Israel Web Search Console (canonical non-www) reported 8 clicks and 1,251 impressions for 2–29 November; 23–29 November vs 16–22 November reported 0 vs 3 clicks and 399 vs 309 impressions. The connector cannot return the preceding 28-day window. GA4 property `440660138`, stream `8141821132`, hostname `i-feel.co.il` reported 44 organic landings and one AI Assistant landing in the same 28 days. The five-page landing/event extract returned a WhatsApp click and a phone click, but no `cta_click` row. On 30 November, ten site-wide `form_start` events were visible; a start does not show successful submission, creation of a Monday item, or human lead qualification.

Treat this change as restoring observability of ordinary clicks, independently of lead attribution. In a hosted preview, inspect outgoing events on the five pages: click a plain same-origin contact anchor (expect one `cta_click` named `sales_page_contact`), an already tagged nested contact CTA (one event from the existing owner), and a phone or WhatsApp link (its dedicated event only). Verify the page path and absence of query parameters or contact data in the fallback payload. Do not open or submit a live form for this click test. In the first completed window after an approved deploy, reconcile a real eligible inquiry to its owning Monday record via an authorized read, then verify first landing, qualification and duplicate status independently. Keep both reporting gates separate if either source is unavailable.

## Verified update — 2026-11-06

The access statements below describe the historical 3 November investigation, not current connectivity. Windsor now confirms canonical non-www Search Console and GA4 property 440660138, stream 8141821132, hostname i-feel.co.il. The current paired windows are 7 Oct–3 Nov versus 9 Sep–6 Oct, web/all countries/all devices. Across the five pages: 16 versus 15 clicks, 1,453 versus 1,458 impressions, 21 versus 18 organic landing sessions, and 5 versus 3 AI Assistant sessions. Original-landing-page to Monday-confirmed leads remains Unknown; four contactus generate_lead events are not proof of delivered leads. CTR must be computed from clicks/impressions.

This draft was integrated with main 78f2ddc2828cef949e89905a5f51aa2d62dbdeca, preserving later site work. Source-page paths now normalize a single trailing slash, with regression coverage for all five slashless variants. Explicitly tagged links remain owned by the existing shared tracker. No duplicate form/phone/WhatsApp listener was added. PR #572 is separately approved and deployed; neither this #566 nor #569 is approved for production.

Soro's 6 November reply says Brand DNA changes apply to future content, its lead attribution is not built in, and existing pipeline review is self-service. These are vendor statements, not independently verified ranking results. No live Soro account changes or messages were made by this run.

## Original five-page measurement baseline

- /smart-home-villa/
- /knx-smart-home/
- /smart-home-system-upgrade/
- /structure-control/
- /bms-retrofit/

The existing KPI workbook now has Sales Page KPI, one dated row per page. No existing rows were overwritten. Unknown metrics stay Unknown, not zero. Current live checks: all five HTTP 200, self canonical, GA4 G-6MHSG7Z8DV and first entry-page capture present. No explicit data-ga-event="cta_click" links were found on those five pages. This is not proof that GA4 automatic measurement is absent, nor a diagnosis of historical conversion loss.

## Verified historical sources (not a current page-level organic baseline)

Google Analytics official email, 29 Oct 2026, period 2–29 Oct 2026, property 440660138. The BMS page title matches the live /structure-control/ title: 718 views, 655 active users, 71.01% bounce rate. These are page-title aggregated, all-channel values, not organic landing sessions or leads. Property-to-live-stream mapping still needs confirmation in GA4. Source: Gmail message 1a18797095055a32. Workbook row records source and period.

Google Search Console September email, received 6 Oct Israel time: 393 web clicks and rounded 17.5K web impressions sitewide. Top three queries i-feel/ifeel/i feel have 38/38/30 clicks respectively (106 in total); this is not a complete branded-query share. /knx-smart-home/ grew by 9 clicks versus August, but its total was not given. These sitewide/monthly values must not be copied into the five page rows or compared directly to the October GA4 all-channel report. Source: Gmail message 1a10ffb414c2471d.

GSC video alert from 27 Oct says missing uploadDate. Current affected URLs and remediation status are Unknown. Do not confuse this video-rich-result alert with a sitewide ranking penalty. Source: Gmail message 1a17c47d3638f865.

## Narrow code change

A shared component, active only on the eight fixed pages, records an internal click to /contactus/ as cta_click with cta_id=sales_page_contact, sales_page/page_path and destination_path. It ignores links already owned by the existing data-ga-event handler to prevent double counting. It sends no link text, query, fragment, names or form content, and leaves phone/WhatsApp tracking to the existing handler. No navigation or form behavior changes. A click is not a lead.

Existing first entry-page evidence is kept in sessionStorage and forwarded into lead submissions. The backend creates conversion eligibility only after Monday item creation. These are code observations, not proof of GA4 ingestion or a successful real lead. No synthetic customer submission was sent.

## Access and next steps

No direct GSC/GA4 connector is installed. Plugin discovery found Windsor.ai supports both but is not connected/installed. Gmail gives partial historical evidence only. Need an authorized data connection or exports for GSC page/query/date/country/device, and GA4 landing page/session channel/referrer/events. Verify property 440660138 and stream G-6MHSG7Z8DV refer to the same site before combining.

After exact PR approval and deploy: inspect GA4 DebugView/Realtime and a controlled non-lead click; then verify page-level reporting and property timezone. Check GA4 enhanced-measurement form_start separately; do not install another form-start listener until duplicates are ruled out. Reconcile real delivered lead evidence to original entry page without sending PII to Analytics.

Compare latest complete available 28 days with previous equivalent 28 days. Preserve source timestamp, filters and actual publication date. No ranking or conversion lift is claimed.


## Review refinement — 17 December 2026

Second-pass inspection found that tracking every /contactus/ anchor would also count header/footer navigation. The fallback and regression tests were tightened to require the clicked link to be inside BaseLayout's <main>. In-content phone and WhatsApp links remain excluded from this fallback and are still recorded only by the existing shared handler. This refinement changes no public content or form behaviour.


## Security review — 17 December 2026

A repository-wide offline security audit reviewed 1,613 tracked files at revision `2771b80e27de4b59ef2ce774e03bf00c31a0e624` and reported 13 pre-existing repository findings (3 high, 10 medium). Those findings concern unrelated PHP/portal/CRM/storage/authentication paths and were not introduced by this measurement-only PR. They are recorded separately in the internal security backlog; this PR does not modify those paths.

A scoped independent security audit reviewed the four runtime/test files changed by this PR at revision `9d613c1753f0524bec308dd137fe1320c30495bf`: `package.json`, `src/components/SalesPageCtaTracking.astro`, `src/layouts/BaseLayout.astro`, and `tests/sales-page-cta.test.mjs`. Result: **0 reportable findings**. The scan was offline source review; no live application or external service was executed.

The scoped scan confirms that the fallback is restricted to the eight named sales pages, same-origin `/contactus/` navigation inside `<main>`, path-only analytics fields, and exclusion of already-tagged links. Existing phone/WhatsApp tracking remains in the shared layout. The PR must still pass current-base CI and the separate release/production verification gates.


## Production sitemap release gate — 17 December 2026

The production workflow runs `scripts/deploy/verify-sitemap.mjs` before FTPS upload against the current live site with `--allow-duplicates`, then runs it again from `verify-live.ps1` after deployment in strict mode. Both passes read every `Sitemap:` directive in live `robots.txt`, fetch each declared sitemap (including sitemap indexes), reject empty/off-origin/query/fragment URLs and cross-origin redirects, then check every unique listed page with a GET request and require the final HTTP status to be exactly 200. The preflight records duplicate URL entries as warnings because this PR removes four known cross-file duplicates; it still checks every unique URL and blocks on any HTTP failure. The post-deploy pass rejects all within-file and cross-file duplicates. The check uses bounded concurrency (8), no-store requests and a 45-second timeout per request. Any failed URL blocks the production deploy job.

The source declares two sitemaps: `sitemap.xml` (241 URLs) and `sitemap-siemens-knx.xml` (12 URLs). Four duplicate landing-page URLs were removed from the Siemens-specific sitemap because they already appear in the main sitemap. The resulting source set contains 253 unique canonical URLs, including all eight sales pages. `scripts/validate-seo.mjs` now rejects duplicates across sitemap files during build. The pre-deploy verifier permits only these four known legacy URLs to appear exactly twice while replacing the live files; any other duplicate or third occurrence fails. The post-deploy verifier permits no duplicates. This is source-level evidence only; both live sitemap files and all 253 live routes must still pass preflight and post-deploy verification.


## Redirect validation hardening — 17 December 2026

A scoped independent security review identified a medium-confidence/high-confidence SSRF primitive in the production verifier: the self-hosted office runner followed redirects from the public production origin before validating the next destination. The issue was found in both curl `--location` in `verify-live.ps1` and Node fetch `redirect: 'follow'` in `verify-sitemap.mjs`.

The remediation is fail-closed:
- The PowerShell smoke verifier no longer follows redirects automatically. It accepts only 2xx responses; any 3xx response fails the deployment verification instead of causing another request.
- The Node sitemap verifier uses `redirect: 'manual'`. Before each subsequent request it validates the `Location` target as HTTPS, exact same-origin, and without URL credentials. It allows at most five validated same-origin hops. Cross-origin, HTTP, credential-bearing, malformed, and excessive redirects are rejected before the next request is sent.
- Regression tests prove that redirects to an external host and `127.0.0.1` are rejected without requesting those destinations, same-origin HTTPS redirects still work, redirect loops are bounded, and the PowerShell verifier contains no automatic-follow flag and rejects 3xx.

The finding remains open until an independent scoped rescan of the exact final commit confirms that the unsafe redirect-follow path is removed. Do not merge or deploy before that result is reviewed.


## Expanded security review and hardening — 17 December 2026

A scoped independent review of the release-gate implementation at revision `a3f15f97bbc9c63ba23dc3629283da029327401e` reported four findings. They are distinct from the 13 repository-wide baseline findings:

1. **High — manual dispatch could deploy a non-main ref on the self-hosted production runner with FTPS secrets.** The deploy and report jobs are now restricted to `refs/heads/main` and the `push` / `workflow_dispatch` events; the deploy checkout is pinned to the event's immutable `github.sha`. A feature-branch dispatch can still run hosted validation but cannot schedule the production runner.
2. **High — blind SSRF through redirects.** The Node verifier now uses manual redirect handling and validates every redirect target before sending a request: HTTPS, exact same-origin, no credentials, maximum five hops. The PowerShell smoke verifier no longer follows redirects, disables curl's user config with `--disable` for both GET and POST checks (so a local curlrc cannot re-enable redirect following), and fails on 3xx.
3. **Medium — unbounded sitemap input and work.** The verifier now enforces 256 KiB for robots.txt, 5 MiB per sitemap, at most 10 sitemap files, depth 3, 1,000 page URLs, 1,200 network requests, a five-minute total deadline, 15-second request timeout, concurrency capped at 16, and at most 20 retained failure details.
4. **Low — regex XML parsing could misread comments or namespace-smuggled loc entries.** Both the live verifier and build-time SEO validator now share the namespace-aware `@xmldom/xmldom@0.9.12` parser, with strict parse errors, standard sitemap namespace/root/entry checks, exactly one standard `loc` per entry, text-only loc content, and DTD/entity declarations rejected before parsing. The dependency has no runtime dependencies and is locked with its registry integrity.

Regression tests now cover non-main deployment gating, same-origin versus cross-origin/loopback redirects, redirect bounds, malformed/namespace-smuggled XML, DTD rejection, response and sitemap count limits, cross-file duplicates, and the checked-in sitemap files. The first CI run exposed two test-fixture issues (duplicate child-page fixtures and an outdated expected error code); both fixtures/assertions were corrected. The latest final-head CI and a fresh independent scoped security scan must pass before release. The earlier four-finding scan is not evidence that these fixes are complete.
