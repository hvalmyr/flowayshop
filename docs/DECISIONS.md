# Decisions
D01: Cyrillic Фловей, light Swiss palette and winter optional; approved specification precedence over demo CSS.
D02: self-hosted Medusa + SvelteKit selected, M1 feasibility gate (ADR-001).
D03: money integer minor units, Moscow business timezone, versioned settings and delivery quote.
D04: outside MKAD manager quote before payment; proposed safe adaptation to existing post-order agreement, confirm owner.
D05: stock reservation before payment, reconciliation for ambiguous/late callbacks; guest checkout supported.
D06: session-only active-time logo, separate accessible reset control, idle 60s proposed.
D07: P0 is launch floor, P1 remains 1.0 scope; no silent cuts. No production in 24h promise.
Open: M1 dependency pinning, RBAC/locking proof, exact logo SVG/font license, six-screen visual review; merchant/fiscalization, Russian hosting, legal review, export/photo rights, contacts/decor URL, promo scope, pickup/slot/zone/refund/stock rules, budget and rollout approval. All launch questions tracked Q-03/M-01/C-02; none authorize paid resources.
D08 (preflight): retain Medusa v2; candidate upgrade 2.23.2 → 2.24.0 before auth because upstream release adds MFA/security hardening. OSS Medusa user vs customer actor separation is not equivalent to Enterprise granular RBAC. No paid license acquired. M1 must prove buyer/admin isolation and deny direct bypass; granular restricted staff gate remains open until explicit server-side policy boundary verified. All external app money stays integer minor units; at Medusa boundary convert to exact major-unit decimal/BigNumber per upstream contract, never use binary floating-point money arithmetic.

D09 (owner approved): Tochka Bank is sole provider for 1.0; supersedes prior candidate. ADR-002. F-04 isolated contract/mock only; C-04 full sandbox integration; no live transactions or alternative providers without approval.
