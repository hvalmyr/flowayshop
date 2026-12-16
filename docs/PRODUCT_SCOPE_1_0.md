# Product scope 1.0 — payment amendment
Owner-approved 2026-12-16. This document records the payment portion of release scope; other product decisions remain in their canonical documents and require separate reconciliation.
- Sole approved payment provider: Tochka Bank official internet acquiring API, RUB, bank cards and SBP, individual order payment links, server-verified status, secure webhooks, idempotent operations, full and partial refunds, fiscalization under 54-FZ.
- No card data at Floway; secrets only on server; isolated test and production environments.
- M1/F-04: documentation feasibility, Medusa 2.24.0 adapter contract and isolated test implementation; local mock if sandbox not available. No live operations, no checkout integration, PAYMENT_MODE=disabled.
- M4/C-04: real API integration in sandbox, checkout, refunds, fiscalization and reconciliation; live operation only after Q-03 and explicit owner approval.
- No alternative payment providers without separate owner approval.
- See ADR-002, REQUIREMENTS, BACKLOG and ACCEPTANCE.
