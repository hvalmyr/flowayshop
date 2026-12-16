# Tochka Bank — M1 payment contract feasibility
Owner-selected provider, 2026-12-16. M1 technical compatibility verified: native Medusa synthetic adapter and actual official static sandbox shapes. No live requests, merchant credentials, or completed payment integration. Historical proposed mapping and candidate notes below are superseded by the verified result at the end.
## Medusa 2.24.0 mapping (proposed)
| Medusa contract | Tochka operation / local rule |
|---|---|
| initiatePayment | Create Payment Operation (POST /acquiring/v1.0/payments) or With Receipt (POST /acquiring/v1.0/payments_with_receipt) after fiscal decision. Persist local intent before network; return hosted URL and operationId. |
| retrievePayment / getPaymentStatus | Get Payment Operation Info (GET /acquiring/v1.0/payments/{operationId}); authenticated canonical server check. |
| authorizePayment / capturePayment | For ordinary one-stage card/SBP, APPROVED is final provider payment; do not capture twice. AUTHORIZED and Capture Payment belong only to optional two-stage cards, not SBP. |
| refundPayment | Refund Payment Operation for APPROVED payment, full or partial up to verified remaining amount. Track refund intent and reconcile ambiguous results. |
| cancelPayment / deletePayment | Never imply cancellation or remote deletion unless bank contract proves it; expire local intent, reject new local checkout, reconcile/refund late payment. |
| updatePayment | Do not silently change amount on an existing link; version checkout intent, create distinct link only after safe reconciliation. |
| getWebhookActionAndData | acquiringInternetPayment, text/plain signed JWT. Validate RS256 using bank public key; verify canonical GET and merchant/order/amount/currency before updating. Persist replay evidence. |
## Requirements and limits
- Store integer RUB minor units; transform at boundary without floating-point arithmetic; confirm exact provider amount schema with sandbox fixtures. No card data in Floway.
- Use unique paymentLinkId per immutable local intent. It is not a guarantee of safe duplicate POST/refund retries. Resolve ambiguous operations with Get Payment Operation List/Info and reconciliation. Persist a unique local idempotency key before issuing calls.
- Signed JWT is not sufficient proof of settlement: require canonical status and exact merchant/operation/amount/currency match. Restrict key retrieval to configured trusted bank endpoint, rotate safely, do not accept keys from webhook.
- Official sandbox base https://enter.tochka.com/sandbox/v2 and documented public test credential. Responses are static; hosted payment link cannot be used to complete payment. Contract checks may validate shapes only, not payment transitions or refunds. Use deterministic synthetic simulations for lifecycle negatives; actual controlled production acceptance requires separate explicit authorization.
- Provider choice for 54-FZ receipt service, VAT/receipt items, refund fiscalization, settlement, merchant setup, TLS trust and legal terms remain open. No disabling TLS verification.
- Existing floway-disabled Medusa adapter remains the only configured provider during M1. No outgoing bank call in runtime/CI. Real API schema probe and provider-specific adapter tests still required for F-04; full integration is C-04.
## Official references
- https://developers.tochka.com/docs/tochka-api/internet-acquiring-integration
- https://developers.tochka.com/docs/tochka-api/pesochnica
- https://developers.tochka.com/docs/tochka-api/opisanie-metodov/platyozhnye-ssylki
- https://developers.tochka.com/docs/tochka-api/api/rabota-s-platyozhnymi-ssylkami
- https://developers.tochka.com/docs/tochka-api/opisanie-metodov/vebhuki
- https://developers.tochka.com/docs/tochka-api/changelog
- https://github.com/medusajs/medusa/tree/v2.24.0

## Executable contract candidate
`src/lib/tochka-contract.ts` and `tests/tochka-contract.test.mjs` cover one-stage link creation shape, decimal amounts, canonical operation identity/merchant/customer/order matching and conservative approval classification. The result is not a settlement authorization; currency/account verification, exact raw numeric parsing, webhook signatures, refunds, durable idempotency, fiscalization and lifecycle remain open. The canonical GET schema does not expose a currency field; confirm RUB account/merchant configuration rather than inventing a field. To run a shape-only network probe in an authorized test environment: `PAYMENT_MODE=disabled FLOWAY_TOCHKA_SANDBOX_PROBE=1 node tests/tochka-sandbox-probe.mjs`. Fixed official sandbox URL and public test credentials only, no redirect, no real data, no response body logs. Static responses do not prove request correlation or settlement. Not executed yet; offline CI does not contact the bank.

RS256 notice candidate: `src/lib/tochka-contract.ts` (re-exported by `tochka-webhook.ts`) checks compact JWT with independently trusted RSA public key, exact merchant/customer/link/operation and amount, allows only card/SBP statuses, drops PII/card metadata, yields redacted semantic dedup key. No webhook endpoint, no durable provider event/reconciliation, no settlement claim. Bank documents plain-text signed JWT and acquiringInternetPayment payload: https://developers.tochka.com/docs/tochka-api/opisanie-metodov/vebhuki and https://developers.tochka.com/docs/tochka-api/opisanie-metodov/vebhuki/acquiringInternetPayment .

## Runtime adapter feasibility candidate
`tochka-feasibility` implements the Medusa AbstractPaymentProvider contract and is registered only during an explicit isolated CI exec. A native payment collection/session uses a synthetic create/info transport, exact RUB and the same bank contract parsers; pending authorization creates no Payment. Capture, cancel, delete, update, refund and webhook settlement are denied. No real bank request from the adapter; this is M1 compatibility evidence, not C-04. The separate static sandbox workflow now obtains the Russian Trusted root/intermediate only from the official links documented at https://developers.tochka.com/docs/tochka-api/certificate and scopes additional trust to the disposable test process; no system CA changes or TLS bypass. Exact CI required. Static sandbox cannot prove actual payment or refund transitions. Live merchant configuration, fiscalization, refund and reconciliation are C-04/Q-03 gates.

## Verified M1 result
Exact runtime 4835e82083b4e7d7e3f3b17716b775a92bd42af2: synthetic native adapter passed Push/PR Core 49887133163 / 49887150567. Actual static bank sandbox 49887133238 (job 153737996051) passed verified root/intermediate and create/info response shapes. Earlier TLS failures were resolved with official CA chain and normalized PEM, scoped to test process; no insecure flag or system trust change. F-04 feasibility satisfied. Full C-04 and Q-03 requirements remain open. Independent HIGH-review pending.
