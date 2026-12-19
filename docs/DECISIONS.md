# Decisions
D01: Cyrillic Фловей, light Swiss palette and winter optional; approved specification precedence over demo CSS.
D02: self-hosted Medusa + SvelteKit selected, M1 feasibility gate (ADR-001).
D03: money integer minor units, Moscow business timezone, versioned settings and delivery quote.
D04: outside MKAD manager quote before payment; proposed safe adaptation to existing post-order agreement, confirm owner.
D05 (superseded by D09): original stock reservation decision; reconciliation for ambiguous/late callbacks and guest checkout remain.
D06: session-only active-time logo, separate accessible reset control, idle 60s proposed.
D07 (revised by D09): P0 is 1.0 launch floor, P1 post-1.0 by explicit owner scope decision; no silent cuts. No production in 24h promise.
Open: M1 dependency pinning, RBAC/locking proof, exact logo SVG/font license, six-screen visual review; merchant/provider/fiscalization, Russian hosting, legal review, export/photo rights, contacts/decor URL, promo scope, pickup/slot/zone/refund/manual availability rules, budget and rollout approval. All launch questions tracked Q-03/M-01/C-02; none authorize paid resources.
D08 (preflight): retain Medusa v2; candidate upgrade 2.23.2 → 2.24.0 before auth because upstream release adds MFA/security hardening. OSS Medusa user vs customer actor separation is not equivalent to Enterprise granular RBAC. No paid license acquired. M1 must prove buyer/admin isolation and deny direct bypass; granular restricted staff gate remains open until explicit server-side policy boundary verified. All external app money stays integer minor units; at Medusa boundary convert to exact major-unit decimal/BigNumber per upstream contract, never use binary floating-point money arithmetic.

D09 (owner, 2026-12-16): PRODUCT_SCOPE_1_0.md is the revised product baseline. No quantitative inventory or reservations; manual product/category visibility; email magic-link customer account with required name/phone/email; separate delivery/payment and contacts pages; initial New Year-only visibility, editable two-level categories; description/composition and hover/swipe gallery; 22 product P0 functions, deferred extras post-1.0. Retain payment/security guarantees and Medusa architecture. Detailed bulk UX pending. No new milestone authorization.

D10 (owner, 2026-12-16): Tochka Bank internet acquiring is the approved provider for 1.0.0, superseding YooKassa. Hosted links, RUB, cards and SBP, verified statuses/webhooks, idempotency, full/partial refunds and fiscal integration. M1 validates contract feasibility only; no live payment or production call. C-04 implements tested payment lifecycle; Q-03 commercial approval remains separate.

D11 (owner, 2026-12-18): A-01 Swiss Winter admin prototype approved, with exact brand forest #2A3125 and dusty pink #E2C6D6, white/grey surfaces; six-section responsive sidebar, only A-01 sections enabled, six-column product table plus grid, confirmed inline visibility, grouped single-page editor and ordered private gallery, two-level expandable categories. Owner authorizes implementation in Draft PR #4, not A-02/A-04/M4/M5 or merge. Runtime retains separate explicit card and gallery saves, native publication validation and actor-scoped recovery. Actual implemented visual and CI verification remain required.


D-M3-AUTH (owner, 2026-12-19): staff login is email-only Magic Link, explicitly replacing mandatory password/TOTP. Keep existing role allowlist, native identity checks, independent buyer session; 10-minute link and 15-minute staff session. Fixture mail only; production delivery/security gates unchanged.
