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
