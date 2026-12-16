# Backlog
Canonical IDs. P0 launch mandatory; P1 full 1.0; P2 later. Milestones in ROADMAP. DONE means documented evidence only; F-03 accepted on exact runtime candidate; closure commit CI is a separate gate.

| ID | Priority | Milestone | Dependencies | Task | Acceptance | Status |
|---|---|---|---|---|---|---|
| F-01 | P0 | M0 | - | Source and preflight | Both sites reviewed, source rules separated, initial files preserved | DONE |
| F-02 | P0 | M0 | F-01 | Design, product, ADR, model and backlog | Docs cover scope, risks, flows and DAG | DONE |
| F-03 | P0 | M0 | F-02 | Runnable scaffold and baseline CI | Pinned lockfile, clean install/check/build, exact commit CI green | DONE |
| F-04 | P0 | M1 | F-03 | Core feasibility and environment | Fresh DB migration/health, policy isolation, inventory concurrency and Tochka/Medusa 2.24.0 contract and isolated mock feasibility proven | OPEN |
| F-05 | P0 | M1 | F-04 | Auth, roles, sessions and audit | Staff/customer isolation, recovery, rate limits, denied cross-role calls, audited mutations | OPEN |
| F-06 | P0 | M1 | F-04 | Storage, jobs, settings | Private storage, durable retries, versioned settings, synthetic fixtures | OPEN |
| D-01 | P0 | M2 | F-04 | Swiss design system | Tokens/layout/components light, Cyrillic, keyboard/contrast at 320px+ | OPEN |
| S-01 | P0 | M2 | D-01,F-06 | Home/catalog/categories/product gallery | Dynamic published-only content, responsive 2:3 images, empty/error states | OPEN |
| S-04 | P0 | M2 | S-01 | Catalog search (split from S-02) | Accurate published-only results, persistent query URL, empty/error states | OPEN |
| S-02 | P1 | M2 | S-04 | Filter/sort/favourites | Filter/sort and URL persist, results accurate, guest favourites survive reload | OPEN |
| S-03 | P0 | M2 | S-01 | Info/contacts/SEO | Verified pages, links, metadata, canonical/sitemap/robots | OPEN |
| A-01 | P0 | M3 | F-05,F-06 | Admin catalog and inventory | Role-gated CRUD categories, photos, price, stock, visibility/drafts/duplicate; no negative stock | OPEN |
| A-02 | P0 | M3 | A-01 | Bulk photo workflow | 50-image staged batch, group/main, edits, mass category/price, retry, draft, safe publish, mobile | OPEN |
| A-03 | P1 | M3 | A-02 | CSV/XLSX import/export | Roundtrip valid rows, rejected formulas/invalid rows, no duplicates | OPEN |
| A-04 | P0 | M3 | A-01 | Order/customer/settings admin | Role-limited order/customer views, transitions, delivery/promo/season config and audit; admin-controlled winter mode, schedule and off switch | OPEN |
| A-05 | P1 | M3 | A-04 | Statistics | Basic order/sales metrics match source and exclude unauthorized PII | OPEN |
| C-01 | P0 | M4 | S-01,A-01 | Persistent cart and pricing | Server recalculates quantity/discount/minimum; persistence and stock checks | OPEN |
| C-02 | P0 | M4 | C-01,A-04 | Guest checkout and delivery | Buyer/recipient, slot/pickup, quote acceptance, cutoff, card/secateur/consent; no unapproved charge | OPEN |
| C-03 | P0 | M4 | C-02 | Reservation and order lifecycle | Atomic last-unit race, expiry, cancellation and immutable snapshots | OPEN |
| C-04 | P0 | M4 | C-03 | Tochka sandbox checkout, payment links, refunds, fiscalization and reconciliation | RUB/card/SBP, signed webhook + canonical verification, idempotency, late events, full/partial refunds, fiscal sandbox and reconciliation | OPEN |
| C-05 | P0 | M4 | C-04 | Notifications and order status | Durable deduplicated notices, guest scoped status, no PII leaks | OPEN |
| U-01 | P0 | M4 | F-05,C-05 | Customer account | Login/register/reset/logout, own profile/history/status, IDOR tests | OPEN |
| U-02 | P1 | M4 | U-01,S-02 | Address/favourites/reorder | Own address CRUD, favourites sync, current price/stock on reorder | OPEN |
| W-01 | P0 | M5 | D-01,A-04 | Swiss Winter theme | Seasonal storefront/collection/typography/banner flakes/edges, admin schedule/on/off, auto-end, no global overlay | OPEN |
| W-02 | P0 | M5 | W-01 | Snow logo | Active time persistence, interactive snow accumulation and removal/reset, contour snow, readable, keyboard/mobile/reduced motion/off | OPEN |
| M-01 | P0 | M6 | F-02 | Verified source export and content rights | Owner-approved SKU export, contact/terms/photo rights and map | OPEN |
| M-02 | P0 | M6 | M-01,A-02,Q-01 | Staging migration | Draft import/reconcile SKU stock, image/URL QA, rollback tested | OPEN |
| Q-01 | P0 | M6 | C-04,C-05,S-03,S-04,U-01,W-02 | Security and end-to-end gates | All mandatory negative and positive P0 tests pass, actual CI and audit evidence | OPEN |
| Q-02 | P0 | M6 | M-02,Q-01 | Deployment and restore rehearsal | Clean deployment, TLS, backup/restore and rollback verified, monitor/reconcile | OPEN |
| Q-03 | P0 | M6 | Q-02 | Commercial approval | Owner/legal/merchant/hosting approval, fiscal checks, no live launch without explicit permission | OPEN |
| Q-04 | P1 | M6 | Q-02,U-02,W-02,A-03,A-05 | Full 1.0 acceptance | All P1 plus P0 evidence, accessibility/performance/visual review and signed release scope | OPEN |
| A-06 | P2 | M6 | A-02 | Optional AI descriptions | Opt-in, human review and no PII/provider cost without consent | OPEN |

## Owner priority correction (2026-12-16)
S-04 retains the search requirement originally grouped under S-02; filter/sort/favourites remain in S-02, with U-02 retaining account extras. U-01 covers basic account including own order history/status; W-01 covers Swiss Winter and seasonal showcase; W-02 covers snow accumulation and removal through interaction; A-04 and W-01 cover admin scheduling/toggle. No requirement removed; docs/REQUIREMENTS.md and docs/ACCEPTANCE.md remain applicable. Q-01 depends explicitly on these launch gates. Original pre-consolidation 88 individual IDs are not present in the current Git tree; this is traceability to retained canonical cards and requirements, not a claim of a verified 88-to-32 mapping.

## F-03 evidence (2026-12-16)
Runtime candidate `b485e507e0e083010a838d66f8f5eb7bb2cf7b7b`: push 49863615260 and PR 49863625167 locked jobs all green; Foundation runs 49863615273 and 49863624984 green. See STATUS for step and lock hashes. Closure commit must pass exact CI before M1. Owner authorized F-04 → F-05 → F-06; no merge or M2.

Owner payment amendment 2026-12-16: existing F-04 and C-04 IDs retained; no new task IDs or status changes. ADR-002 governs provider selection. Real payments forbidden in M1.
