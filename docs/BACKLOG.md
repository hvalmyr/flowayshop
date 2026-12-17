# Backlog
Canonical IDs. P0 launch mandatory; P1 post-1.0; P2 later. Milestones in ROADMAP. DONE means documented technical evidence; F-01–F-06 independently accepted within M0/M1 technical scope as recorded below. Other DONE tasks require their own acceptance evidence. Closure-record CI is a separate gate.

| ID | Priority | Milestone | Dependencies | Task | Acceptance | Status |
|---|---|---|---|---|---|---|
| F-01 | P0 | M0 | - | Source and preflight | Both sites reviewed, source rules separated, initial files preserved | DONE |
| F-02 | P0 | M0 | F-01 | Design, product, ADR, model and backlog | Docs cover scope, risks, flows and DAG | DONE |
| F-03 | P0 | M0 | F-02 | Runnable scaffold and baseline CI | Pinned lockfile, clean install/check/build, exact commit CI green | DONE |
| F-04 | P0 | M1 | F-03 | Core feasibility and environment | Fresh DB migration/health, policy isolation, manual availability enforcement and adapter feasibility proven | DONE |
| F-05 | P0 | M1 | F-04 | Auth, roles, sessions and audit | Staff/customer isolation, customer magic-link feasibility and replay/expiry protection, staff recovery, rate limits, denied cross-role calls, audited mutations | DONE |
| F-06 | P0 | M1 | F-04 | Storage, jobs, settings | Private storage, durable retries, versioned settings, synthetic fixtures | DONE |
| D-01 | P0 | M2 | F-04 | Swiss design system | Tokens/layout/components light, Cyrillic, keyboard/contrast at 320px+ | PARTIAL |
| S-01 | P0 | M2 | D-01,F-06 | Home/catalog/categories/product gallery | Enabled category tree and products, initial New Year only, 2:3 hover/swipe/keyboard gallery, fields per product scope, empty/error states | PARTIAL |
| S-04 | P0 | M2 | S-01 | Catalog search (split from S-02) | Accurate effectively visible-only results, persistent query URL, empty/error states | PARTIAL |
| S-02 | P1 | M2 | S-04 | Filter/sort/favourites | Filter/sort and URL persist, results accurate, guest favourites survive reload | OPEN |
| S-03 | P0 | M2 | S-01 | Delivery/payment, contacts and SEO | Separate editable pages, verified links, metadata, canonical/sitemap/robots | PARTIAL |
| A-01 | P0 | M3 | F-05,F-06 | Admin catalog and manual visibility | Role-gated category/subcategory CRUD and ordering, main/additional photos, price/description/composition, visibility/drafts/duplicate; no quantity/SKU input | OPEN |
| A-02 | P0 | M3 | A-01 | Bulk photo workflow | Bulk photos and mass edits, main/order, safe drafts/retry/publish/mobile; detailed UX pending owner discussion (50 images working target) | OPEN |
| A-03 | P1 | M3 | A-02 | CSV/XLSX import/export | Roundtrip valid rows, rejected formulas/invalid rows, no duplicates | OPEN |
| A-04 | P0 | M3 | A-01 | Order/customer/settings admin | Role-limited order/customer views, transitions, delivery/promo/season/banner/collection config and audit; admin-controlled winter mode, schedule and off switch | OPEN |
| A-05 | P1 | M3 | A-04 | Statistics | Basic order/sales metrics match source and exclude unauthorized PII | OPEN |
| C-01 | P0 | M4 | S-01,A-01 | Persistent cart and pricing | Server recalculates quantity/discount/minimum; persistence and effective visibility checks | OPEN |
| C-02 | P0 | M4 | C-01,A-04 | Guest checkout and delivery | Buyer/recipient, slot/pickup, quote acceptance, cutoff, card/secateur/consent; no unapproved charge | OPEN |
| C-03 | P0 | M4 | C-02 | Checkout intent and order lifecycle | Atomic idempotent intent, visibility revalidation before payable intent, expiry, cancellation and immutable snapshots | OPEN |
| C-04 | P0 | M4 | C-03 | Sandbox payment, refunds and reconciliation | Authenticated canonical verification, idempotency, late events, fiscal sandbox and refunds | OPEN |
| C-05 | P0 | M4 | C-04 | Notifications and order status | Durable deduplicated notices, guest scoped status, no PII leaks | OPEN |
| U-01 | P0 | M4 | F-05,C-05 | Customer account | Email magic link single-use/expiry, register name/phone/email, logout, own profile/history/status, IDOR tests | OPEN |
| U-02 | P1 | M4 | U-01,S-02 | Address/favourites/reorder | Own address CRUD, favourites sync, current price/visibility on reorder | OPEN |
| W-01 | P0 | M5 | D-01,A-04 | Swiss Winter theme | Seasonal storefront/collection/typography/banner flakes/edges, admin schedule/on/off, auto-end, no global overlay | OPEN |
| W-02 | P0 | M5 | W-01 | Snow logo | Active time persistence, interactive snow accumulation and removal/reset, contour snow, readable, keyboard/mobile/reduced motion/off | OPEN |
| M-01 | P0 | M6 | F-02 | Verified source export and content rights | Owner-approved product export, contact/terms/photo rights and map | OPEN |
| M-02 | P0 | M6 | M-01,A-02,Q-01 | Staging migration | Draft import/reconcile source IDs, category visibility and product data, image/URL QA, rollback tested | OPEN |
| Q-01 | P0 | M6 | C-04,C-05,S-03,S-04,U-01,W-02 | Security and end-to-end gates | All mandatory negative and positive P0 tests pass, actual CI and audit evidence | OPEN |
| Q-02 | P0 | M6 | M-02,Q-01 | Deployment and restore rehearsal | Clean deployment, TLS, backup/restore and rollback verified, monitor/reconcile | OPEN |
| Q-03 | P0 | M6 | Q-02 | Commercial approval | Owner/legal/merchant/hosting approval, fiscal checks, no live launch without explicit permission | OPEN |
| Q-04 | P1 | M6 | Q-02,U-02,W-02,A-03,A-05 | Post-1.0 enhancement acceptance | Post-release P1 plus P0 evidence, accessibility/performance/visual review and signed release scope | OPEN |
| A-06 | P2 | M6 | A-02 | Optional AI descriptions | Opt-in, human review and no PII/provider cost without consent | OPEN |

## Owner priority correction (2026-12-16)
S-04 retains the search requirement originally grouped under S-02; filter/sort/favourites remain in S-02, with U-02 retaining account extras. U-01 covers basic account including own order history/status; W-01 covers Swiss Winter and seasonal showcase; W-02 covers snow accumulation and removal through interaction; A-04 and W-01 cover admin scheduling/toggle. Historical correction superseded where inconsistent by the owner-approved 1.0 scope below; current REQUIREMENTS and ACCEPTANCE apply. Q-01 depends explicitly on these launch gates. Original pre-consolidation 88 individual IDs are not present in the current Git tree; this is traceability to retained canonical cards and requirements, not a claim of a verified 88-to-32 mapping.

## F-03 evidence (2026-12-16)
Runtime candidate `b485e507e0e083010a838d66f8f5eb7bb2cf7b7b`: push 49863615260 and PR 49863625167 locked jobs all green; Foundation runs 49863615273 and 49863624984 green. See STATUS for step and lock hashes. Closure commit must pass exact CI before M1. Owner authorized F-04 → F-05 → F-06; no merge or M2.

## Owner-approved product scope revision (2026-12-16)
See PRODUCT_SCOPE_1_0.md. All 32 canonical IDs retained (26 P0 / 5 P1 / 1 P2); P1/P2 now post-1.0. A-02 remains P0, detailed workflow pending. No quantitative inventory/stock reservation. F-04/F-05 must prove manual availability and passwordless customer auth with the existing architecture; C-03 preserves order/payment lifecycle and idempotency. Q-03 remains commercial gate; Q-04 tracks post-release improvements. Reviews/recommendations/Telegram notices are deferred ideas, not new implementation cards. Historical evidence above unchanged.

## M1 implementation closure (2026-12-16)
F-04/F-05/F-06 DONE on runtime 4835e82083b4e7d7e3f3b17716b775a92bd42af2 with four main CI and actual static sandbox green; exact evidence and independent review checklist in [M1_REVIEW.md](M1_REVIEW.md). DONE here records implemented technical acceptance, not independent project ACCEPT. M2 remains gated pending HIGH-review and explicit owner authorization. No C-03/C-04/U-01 or other later task closed. Closure commit must itself pass exact CI.

## Independent review remediation
Review 6379199231 rejected M1 on 29d18b7. All four findings remediated on runtime 48cb5675e14a79fec3785e8b1a0c7dbb0cf7562b, exact 5/5 CI green; technical DONE, independent repeat HIGH-review pending. Closure commit must itself pass exact CI; no M2 authorization.

Revision 3: HIGH-02 / MEDIUM-03 from review 6379468207 remediated, exact runtime 1e715fdf478b3b0a664ca373f63128aef08fcb08 verified 5/5 CI; technical DONE, closure CI and independent review still required. No M2.

## Accepted M0/M1 — current disposition (supersedes historical pending records)
F-01/F-02/F-03 accepted at 04d1088e1859af60d8654ad7f73a3d30db2e43a2. F-04/F-05/F-06 accepted by [HIGH-review 6379803005](https://github.com/hvalmyr/flowayshop/pull/2#pullrequestreview-6379803005) at 02b31f20da67033a69bdfbe2473fc9bf3c9abf42 (tree 3aca4796045b43b7f784bcf622abeffcd3144997), 5/5 exact CI and 29/29 unit tests. No backlog ID, priority or dependency changed. 6/26 P0 independently accepted (23.1%); 20 P0 remain. D-01/S-01/S-04/S-03 OPEN but execution gated by explicit owner authorization; S-02 P1 deferred. See [M2_PLAN.md](M2_PLAN.md). No M2 task closed or started; no merge.

## M2 authorized 2026-12-17
D-01/S-01/S-04/S-03 implementation candidate on storefront/m2; PARTIAL until exact CI and independent/visual acceptance evidence. S-02 remains OPEN/deferred; no M3 or merge. Prior M0/M1 acceptance unchanged.

## M2 exact runtime evidence — 2026-12-17
Candidate 2e34665e1b2055027e8e7adb1a53f10c00293ebd, tree 2465534639be7485a98054356752d91cf24c2eb2, stacked Draft PR #3 against accepted M1 closure dffacdd9422436b4ed66b63810d10a923f14bfab. Exact Foundation push 49945102667, PR 49945109727, static sandbox 49945102663 passed. Push Core 49945102571 initially failed Docker registry quota before tests; retry Commerce job 153943120872 passed M2 actual SSR/search/category/pagination/warm-hide/sitemap/derivative/price/read-only info/SEO and Chromium 320/390/768/1440, pointer reset, keyboard, dialog Escape/focus, touch swipe, search history and XSS. It then failed with an HTTP socket closure before the later M1 pending-catalog recovery sequence completed. PR Core 49945109711 initially passed M2 HTTP and failed Chromium startup; retry job 153944330633 still executing at inspection. Storefront jobs passed. Visual artifact 17065199499 belongs to exact push run; synthetic data, not owner visual approval. Suspected test-harness issue: synchronous Chromium subprocess can stall parent HTTP event loop; attempted asynchronous correction not committed because the repository tool rejected the change. Do not retry native mutations blindly or weaken tests. Exact CI not fully green; D-01/S-01/S-04/S-03 remain PARTIAL. No independent HIGH-review acceptance, merge, or M3 authorization. Next: finish/recheck retry, repair harness if needed, require all exact CI and visual approval. This documentation-only record does not inherit green CI from its parent.

## M2 test-harness remediation — 2026-12-17
- Prior documentation head 44b193ca8f2c50b865dc9f04c0e5cde93e25013e: exact Foundation push/PR 49946093258/49946098509 and sandbox 49946093434 PASS; both Core 49946093221/49946098747 failed after actual HTTP and Chromium M2 PASS, with SocketError before completion of M1 recovery regressions.
- 50f17a7a96fc077af768c4ee0feba71cd406c956 (tree fdfeeb705d0aa3daa1617d185e4352e68b06ab6c): replace only the blocking Chromium invocation with awaited asynchronous spawn, retain 120s timeout and require exit code zero; no retry of native mutations, no assertion removed. Local isolated Node 22 process test confirms nonblocked event loop and timeout failure handling, not a substitute for CI. Foundation push/PR 49947320422/49947332056 and bank 49947320442 PASS; both Storefront jobs PASS. Core 49947320440 first attempt and 49947332045 failed at Chromium startup (8s limit), before reaching socket regression. Push retry in progress at inspection.
- 6bb85336f67cbf2e2085b23ccd61a543bdc369a1 (tree 3ff7806f28f6110eb3d0a5e63d86a61d090e84c8): 30s bounded Chromium DevTools readiness with early process exit/error detection, all actual browser assertions and overall 120s timeout unchanged. Git branch ref verified; PR head synchronization and exact Actions runs not yet visible at inspection. No runtime, lockfile, workflow permissions or product scope changes since 44b193ca.
- D-01/S-01/S-04/S-03 remain PARTIAL pending completed exact 5/5 CI including offline M1 recovery and independent HIGH-review/owner visual approval. No merge or M3. This record supersedes prior pending/blocked correction descriptions; exact documentation-head CI must be checked separately.

## M2 technical CI closure / review candidate — 2026-12-17
Verified exact candidate `977c4421322bd3428ccc0fed857ac76ac0f43a79`, tree `6c4f244e790a862135759877998da71a7df019ed`, stacked Draft PR #3 against accepted M1 closure `dffacdd9422436b4ed66b63810d10a923f14bfab`. All five workflows completed success, verified by head SHA and event:
- [Push Foundation 49948378561](https://github.com/hvalmyr/flowayshop/actions/runs/49948378561)
- [Push Core 49948378460](https://github.com/hvalmyr/flowayshop/actions/runs/49948378460) — Commerce 153953747256, Storefront 153953746672.
- [PR Foundation 49948389043](https://github.com/hvalmyr/flowayshop/actions/runs/49948389043)
- [PR Core 49948388973](https://github.com/hvalmyr/flowayshop/actions/runs/49948388973) — Commerce 153953783871, Storefront 153953784318.
- [Tochka static sandbox 49948378447](https://github.com/hvalmyr/flowayshop/actions/runs/49948378447).
Both Commerce logs explicitly report 29/29 unit tests, real M2 SSR/visible-only Cyrillic search/category/pagination/warm-hide/sitemap/derivative/price/read-only info/SEO; Chromium 320/390/768/1440, pointer reset, keyboard, dialog Escape/focus, touch swipe, search history and XSS; fail-closed pending catalog/detail/sitemap/derivative; actual native workflow failure retained across both workers; staff reset/revocation/MFA recovery, two-worker magic-link and native account isolation; offline recovery rejects live client/wrong fingerprint/replay, audit/version commit and successful two-worker HTTP/write after restart. Both Storefront jobs passed locked install, 4 unit tests, check/build/smoke. Prior successful push retry 49947320440 job 153951799334 also completed the entire sequence after the async correction. SocketError no longer reproduced in these successful runs; blocking event loop is the supported explanation, not a separately instrumented causal proof.
Visual artifacts: [push 17069061346](https://github.com/hvalmyr/flowayshop/actions/runs/49948378460/artifacts/17069061346), [PR 17068737279](https://github.com/hvalmyr/flowayshop/actions/runs/49948388973/artifacts/17068737279), both exact candidate, synthetic data; not visually approved by owner. No change to product runtime or lockfiles during harness remediation. No skipped tests or automatic mutation retries. Scope D-01/S-01/S-04/S-03 code complete and technical CI gate PASS. Backlog PARTIAL is retained for independent HIGH-review and owner visual acceptance (not an unresolved SocketError). 10/26 P0 implemented (38.5%), 6/26 independently accepted (23.1%). Remaining visual/design assets, copy/rights and any unmeasured performance/accessibility criteria are not certified. No M3, merge, live payments or production. This new documentation-only commit must itself pass exact CI; PR/development will identify its exact results without a circular self-SHA claim.


## M2 independent HIGH-review remediation — 2026-12-17
Independent [REJECT on bcc62f3](https://github.com/hvalmyr/flowayshop/pull/3#pullrequestreview-6383500542), 0 CRITICAL/HIGH and 4 MEDIUM; previous exact 5/5 remains historical, not evidence for the new runtime tree. MEDIUM-01: no implicit default pricing; explicit invalid-data/nonexistent region fallback only, no price without configured context; price authority and minor conversion retained. MEDIUM-02: stable detail dialog/opener and per-asset error placeholder/retry, hero fallback; reserved card controls space. MEDIUM-03: literal case-insensitive public-title search over bounded authoritative snapshot before native category/sales-channel filters and pagination; no SKU match; added punctuation/negative HTTP cases. MEDIUM-04: unique category description; mandatory evidence still incomplete (actual region configurations, failure/slow images, browser history and zoom, cross-read fences, >24 paging, production SEO). New runtime and new tests require exact fresh CI; no new PASS or closure claimed. D-01/S-01/S-04/S-03 remain PARTIAL; owner visual approval separate. M0/M1 previously accepted scope unchanged, regressions must rerun; no merge or M3.


## Remediation follow-up
On d8ce7c37: both Storefront unit suites 4/4 passed; both svelte-check jobs failed on three Element.dataset type errors; Commerce typecheck passed. Replaced with typed getAttribute; expanded browser failure/modal, empty gallery, history and reflow coverage and added built SSR real Medusa region and deterministic test-only HTTP boundary probes. No original assertion removed. Synthetic upstream explicitly distinguished from real Medusa; real dual RUB/default-region fixture, one/slow hero image and comprehensive interactive contrast still require evidence. Exact new CI pending; independent REJECT and owner approval remain gates.


## Expanded acceptance evidence (pending exact execution)
Prior d8ce7c37 Commerce push/PR jobs 154096900286/154096923114 completed success, including preserved M1 regression and original Chromium; Storefront checks failed solely on three image-event types. Follow-up 5841dee5 fixed typecheck; both Storefront jobs completed success. Added real native 25-product pagination, alternate default/two RUB contexts and missing price fixtures, one-image gallery, slow and hero error browser cases, real intervening catalog mutation and fail-closed composed BFF reads plus explicit contrast assertions. Default region fixture only changes disposable CI DB and restores in finally; no staff or production write permission expanded. Existing M1/M2 assertions retained; all new tests require exact fresh execution, owner visual approval and independent review. No merge/M3.


## Browser error-path follow-up
5841dee5 push Core reached real SSR but the added dialog error assertion timed out. Earlier image happy-path tests did pass on d8ce7c37; the new failure evidence remains unresolved. Added per-image retry URL to bypass renderer's failed response cache, check already-failed images during hydration, fresh documents with cache disabled before actual CDP 404/503/slow interception, explicit interception receipts and failure diagnostics. No assertion removed in intent; still need exact CI. M2 remains PARTIAL.
