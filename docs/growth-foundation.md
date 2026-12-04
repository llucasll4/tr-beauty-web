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
