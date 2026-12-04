# Growth Foundation — 1A: instrumented baseline and first conversion improvement

Scope: PR only; no deployment or database mutation before explicit approval.
Original nude/cream design remains; no changes to booking constraints, TR Points, user data, gallery filter, or existing authentication. The hero explicitly states login is still required to choose a slot, until the public availability endpoint is implemented.

## Verified pre-change baseline
Production commit 9cbce189f323d42b4ef7a8d9fda973547f2683f4, Vercel build: single 1.68 MB web JS bundle (raw, rounded), 19 emitted assets. Six original portfolio objects total 7,263,171 bytes, maximum 3,047,517 bytes. These are stored sizes, not page transfers. No field LCP, INP, CLS, conversion rate or organic traffic baseline was available during the audit. Do not infer them.

## Measurement
- `node scripts/check-web-budget.cjs` after Expo export: raw, gzip and Brotli sizes for emitted web JS; fails above 1,800,000 raw / 600,000 gzip bytes. These conservative initial budgets prevent regressions and are not the target of 200 KB first-load gzip.
- Independent GitHub workflow `growth-lighthouse.yml` audits the **public production** homepage on a fresh mobile lab run. It does not use customer sessions. No score gate on first baseline; record run/date/version and repeat with equivalent settings after release. Lighthouse lab LCP/CLS/TBT are not CrUX field LCP/CLS/INP.
- Browser regression tests validate guest CTA, login return, booking and gallery behavior. New test prevents idle availability RPC on Home.
- Follow-up: obtain Search Console and field metrics with authorized access; run desktop/mobile audits after publication.

## Conversion analytics (1B, intentionally not collecting data yet)
Use first-party, purpose-limited optional measurement; no raw URL/referrer/query strings, free text, account identifiers, phone, email, token, or appointment IDs in public client telemetry. Opt-in and withdrawal mechanism must be reviewed with privacy notice. Never mix public and private caches. Proposed allowlisted stages: home_view, service_view, booking_started, availability_view, slot_selected, auth_started, auth_completed, booking_submitted. Separate authenticated server-derived counts of confirmed/completed appointments, distinguish manual vs digital origin only once reliable attribution exists. Deduplicate by short-lived random visit key and event; rate limit the ingestion endpoint; no direct anonymous SELECT on events. Aggregated admin reports only; define retention and deletion before enabling. Do not treat a click as a confirmed booking or infer conversion using all appointments as numerator. Instrumentation is not yet active.

## Remaining work
- Generate versioned 320/768/1600 px variants from the six public originals; visual quality verification, retain originals and rollback paths. Do not overwrite or delete existing photos.
- Prepare opt-in funnel endpoint and regression tests in isolation before deploying; no analytics vendor configured in this PR.
- Set maintenance intervals only with professional-confirmed service-specific cadence. Existing settings remain unchanged.
- Collect authentic, consented testimonials; do not publish private reviews.
- Validate local SEO and Search Console access; no claims about indexation without measurement.

## 1B — image variants (migration applied)
- Additive `image_variants` JSONB on portfolio rows; public select and existing admin-only write RLS are unchanged. Migration `20261204141307_growth_portfolio_image_variants.sql` was applied and verified on 2026-12-04 after CI passed. Six original covers preserved, no new security advisor findings. Deploy frontend only after schema verification.
- Admin > Portfólio > Otimizar fotos antigas processes at most six posts sequentially. Existing source paths remain unchanged, new WebP variants are written to unique paths. Browser fallback to original on missing variant, no upscaling. New uploads keep the existing master optimization and attempt derivatives; unsupported encoders do not block publication.
- Thumb 320 px / target 50 KB; feed 768 px / target 180 KB; detail 1600 px / target 400 KB. Targets are best effort; smaller master reused, and full visual review required. No production originals processed yet; use an authorized studio admin session after publication. Actual aggregate transfer savings to be measured, not assumed.
- Replacing/deleting a post cleans up associated variants using current metadata. Ambiguous network/database failures during legacy backfill can leave unreferenced derived files; do not delete potentially referenced files automatically. Audit orphan variants separately after retry. The 250-row catalog cap and cursor pagination remain later work.
- Analytics ingestion and consent UI remain a distinct 1C increment. No visitor tracking enabled.

## 1C — optional funnel (migration applied)
- Consent is explicit, equal accept/decline actions, browser-local and revocable on the Home. No measurement before opt-in. Existing authentication, booking and loyalty rules are unchanged. Browser session identifiers are random and expire after 30 minutes; only guest Home cohorts are counted, each stage once per visit. Signed-in visitors can continue a previously consented guest visit. Admin navigation is excluded. OAuth redirect continuity is best-effort within the same browser tab; not cross-device attribution.
- Only visit_id, allowlisted stage, server timestamp stored; no URLs, service/appointment IDs, customer IDs, amounts or contacts. Supabase may maintain ordinary infrastructure request logs, and authenticated requests can carry session credentials as usual; events themselves do not store those. Privacy notice updated. Retention 30 days with daily pg_cron purge. Existing pg_cron verified in hosted project. Admin report only aggregated 7/30-day cohorts, no raw API reads for any client/admin. Security-invoker public wrapper calls private admin-authorized report. Daily global cap 5000 successful inserts, unique per stage and visit, restrictive column grants; malicious clients can still fabricate anonymous events or exhaust the daily budget. This is directional analytics, not audited accounting or bot-proof attribution.
- No automatic messages or third-party analytics service. Migration `20261204142431_growth_funnel_analytics.sql` applied and verified on 2026-12-04 after user approval and CI. Zero events before release, active retention schedule, raw reads denied. One expected informational advisor finding for the inaccessible private quota table. Production collection requires the deployed frontend and explicit visitor opt-in. No confirmed/completed conversion attribution yet: submitted counts are browser-reported after successful booking RPC; business metrics remain server-derived separately. No raw data from real customers used in tests.
