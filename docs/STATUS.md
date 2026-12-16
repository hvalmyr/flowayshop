# Status
2026-12-16 — M0 runtime acceptance PASS on b485e507e0e083010a838d66f8f5eb7bb2cf7b7b; F-03 DONE. Draft PR #1 remains unmerged. M1 active in core/m1; F-04/F-05/F-06 OPEN. No automatic M2 transition.

## F-03 evidence
- Exact candidate push: Locked foundation 49863615260, Foundation 49863615273; PR: Locked foundation 49863625167, Foundation 49863624984. All four runs completed successfully (queried by candidate SHA and event).
- Locked jobs: push commerce 153654744955, storefront 153654745649; PR commerce 153654783451, storefront 153654782869. Both apps passed SHA-256 lock verification, npm ci, typecheck, build and local HTTP smoke; commerce also passed two consecutive PostgreSQL migrations on each run.
- Commerce lock SHA-256 e72197f40e5f5ba566d706e484bb268a908dda4f370bebecb5a96e719bea3f9a; storefront 06b8b899aacca24cdc2fca1398eb4df02a092f94d71dce564ae3b4fc3a85f808.
- Commerce lock recovered from contiguous job 153646417716 log chunks; 580968 bytes, root dependencies match manifest; npm registry integrity checked (six bundled packages inherit verified parent archive), as recorded in prior STATUS.
- Closure commit 487154bcf5ba697b784dc236ff938086978e79e4: Foundation push 49864170376, Locked push 49864170570, Foundation PR 49864190421, Locked PR 49864190405 all completed successfully. M0 gate satisfied.

## Core
Owner provisionally accepts Medusa 2.24.0, Medusa + SvelteKit, canonical backlog 32 tasks (26 P0 / 5 P1 / 1 P2). Original 88-item source is unavailable; restore traceability when supplied, without blocking M1 solely on that gap. Redis, server role isolation (no enterprise license assumed), inventory concurrency, RUB, payment adapter, durable storage/jobs/settings and admin bulk extensibility remain unproven. No live payments, production, real customer data or paid resources.

## F-04 implementation candidate
Redis locking provider explicitly configured; two-worker real API probe with synthetic data; native customer/staff actor denial checks; exact RUB conversion and threshold tests; fixed-origin SvelteKit Store API health; disabled custom payment provider registration. CI evidence for this new candidate is pending, not inherited. Granular restricted-staff policy and admin extension feasibility still open; native email/password used only as disposable technical fixture, not the approved customer-facing magic-link flow. No F-04 acceptance or F-05/F-06 acceptance until actual criteria pass.

## Owner payment decision (2026-12-16)
Tochka Bank approved; ADR-002 and PRODUCT_SCOPE_1_0 record scope. Documentation mapping and isolated mock candidate prepared; exact CI and actual sandbox compatibility not yet proven. F-04 remains OPEN; runtime provider stays disabled. C-04 owns full integration in M4.
