# Requirements
Canonical execution and acceptance IDs in BACKLOG. Full 1.0 scope retained; P1 staging is not silent deletion.
- Store: home, dynamic categories, collections, cards/gallery, search/filter/sort, favourites, about, contacts, delivery/payment, links to school/decor, canonical/meta/sitemap/robots, responsive mobile.
- Commerce: persistent cart, guest checkout, buyer/recipient, Moscow date/time preference, pickup, delivery quote, minimum after discounts excluding delivery, promotions, card, secateur choice, payments/status/notifications, stock reservations, duplicate payment/oversell prevention, cancellation/retry/refunds.
- Account: register/login/recovery/logout, personal details, address book, history/status, favourites, reorder with repricing/availability checks.
- Admin: secure auth/RBAC, catalog/category/photo/price/stock/visibility/drafts, bulk publish/import/export, order/status/customer access, settings/delivery/promos/season, audit, basic statistics.
- Bulk: multiple images, group into SKU, main photo, grid edits, bulk categories/prices, duplicate, CSV/XLSX, optimization, persistent drafts/progress/retry/validation, mobile-friendly, no incomplete publication.
- Winter: geometric snowflakes, seasonal collection/banner/type, snowy edges, localized snow, restrained animation, admin scheduling/off switch, accessible interactive logo.
- NFR: server authority, privacy, accessibility WCAG 2.2 AA target, 320px+ layouts, keyboard/focus, no global snowfall, responsive media, backup/restore, repeatable build and CI, no customer PII in tests. Proposed performance budgets: LCP <=2.5s, CLS <=0.1, INP <=200ms at representative mobile conditions; measure before launch.

## Approved payment requirements — Tochka Bank
See PRODUCT_SCOPE_1_0 and ADR-002. RUB, hosted card/SBP payment links per order, canonical server status, verified webhooks, operation-level idempotency, full/partial refunds, 54-FZ fiscalization. No card data stored; server-only secrets; isolated sandbox/production; production disabled until Q-03 and separate approval. F-04 contract and isolated mock, C-04 full sandbox checkout/payment/refund/fiscal integration. No alternate provider without owner approval.
