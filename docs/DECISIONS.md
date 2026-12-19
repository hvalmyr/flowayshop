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


## Owner closure — 2026-12-19
2026-12-19 owner closure: M2 independent [ACCEPT 6401865153](https://github.com/hvalmyr/flowayshop/pull/3#pullrequestreview-6401865153) at 5f2494acaabb9a3c3f209ff1fa1acc4b0671366e; A-01 independent [ACCEPT 6422110936](https://github.com/hvalmyr/flowayshop/pull/4#pullrequestreview-6422110936) at 58c62c5d32b28557755a1fd105c0643a157822c7, tree f97a5faebc9ba1bfc6d835861202ef4aeec4452d, exact 5/5 workflows, 7/7 jobs and 336 original PNG per review. Owner explicitly approved both implemented visual gates in conversation, deferring design polish; authorized A-02 implementation. D-01/S-01/S-04/S-03/A-01 DONE, 11/26 P0 accepted and implemented (42.3%). A-02 authorized, not yet implemented or accepted. M3 remains in progress. Frozen M2 storefront tree b49693f52eac7fbe5f1e1d1c03e8dde7fdc778f7 unchanged. Production SMTP delivery/TLS and operations remain separate release gate; no merge, A-04, M4, real payment or production. Closure commit requires own exact CI; historical runtime PASS not inherited.

## Owner-approved A-02 workflow (2026-12-19)
1. Two stages: upload/group photos, then bulk edit; back navigation without loss.
2. Real compact adjustable thumbnails, 1–4 photos per new product; mouse rectangle selection, Ctrl-click and touch/keyboard equivalents. Click main photo after selection to form group immediately; single selected photo Enter; move group out of unassigned zone into collapsible, resizable sidebar open by default; mobile tabs.
3. Reversible grouping, Ctrl+Z, group dissolution, main/order editing; confirm all groups before stage 2, not per group.
4. Table one row per product, individual title and bulk category, exact RUB price, description, composition, visibility. Global panel plus explicit apply-from-cell to selected rows; only explicitly chosen fields overwritten. New items hidden by default; explicit final confirmation and publication validation, no automatic publication.
5. Universal editor existing products: bulk edit, append/replace galleries, main/order; retain previous assets until confirmed, enforce final gallery bounds and native publication constraints.
6. One owner-scoped active server session recoverable after reload/relogin; upload and autosave durable, failure/retry without duplicates, no published writes before explicit confirmation, cancel with confirmation. 50 real photos working target. Preserve all A-01 role/asset/native workflow/catalog fence/audit guarantees. No P1 import/export, A-04 or M4.
7. Implementation must test native HTTP and real Chromium, including 50 photos, partial failure, concurrent version conflict, role denial, reload/relogin/restart, interrupted apply/retry and no duplicate mutation; 320/390/768/1440. No new public asset access.
