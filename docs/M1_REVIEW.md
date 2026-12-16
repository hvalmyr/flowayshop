# M1 Core — independent HIGH-review handoff

## Current remediation candidate
Review [6379199231](https://github.com/hvalmyr/flowayshop/pull/2#pullrequestreview-6379199231): REJECT. Candidate implements a shared catalog version/active read fence, gallery version updates, native error fail-closed retention, manual inventory validation, staff revocation and buyer rotation regressions. Added a disposable PostgreSQL table-lock interleaving test exercising actual two-worker HTTP product detail, gallery and derivative reads; asserts mixed-version success bodies are discarded, and a product created under a hidden category remains inaccessible. Exact candidate CI and repeat independent review are pending. Prior evidence below is historical; no new PASS claimed.


Date: 2026-12-16. Repository hvalmyr/flowayshop, Draft PR #2, core/m1 based on accepted Foundation 04d1088e1859af60d8654ad7f73a3d30db2e43a2. PRs #1 and #2 remain unmerged. This is implementation readiness, not independent ACCEPT. M2 remains gated.

## Exact runtime candidate and evidence

- Runtime commit: `4835e82083b4e7d7e3f3b17716b775a92bd42af2`
- Runtime tree: `60933571f6b55d21d44bbdb8462d3d8f8ded8139`
- Closure commit contains documentation only; independently verify its exact push/PR and bank shape CI. Its self SHA is recorded externally in the PR and development page.
- Push Foundation [49887133800](https://github.com/hvalmyr/flowayshop/actions/runs/49887133800), Push Core [49887133163](https://github.com/hvalmyr/flowayshop/actions/runs/49887133163), PR Foundation [49887150654](https://github.com/hvalmyr/flowayshop/actions/runs/49887150654), PR Core [49887150567](https://github.com/hvalmyr/flowayshop/actions/runs/49887150567), external static Tochka sandbox [49887133238](https://github.com/hvalmyr/flowayshop/actions/runs/49887133238): all completed success, checked by exact head SHA and event.
- Commerce jobs 153737996034 and 153738053071: 29/29 unit tests; both applications clean locked install/typecheck/build/smoke; native DB migration twice; Floway schema versions 1–5 twice; actual Redis two-process exclusion; two-worker HTTP and S3 fixture probes. Bank job 153737996051: official root and intermediate verified, create/info response shapes passed.
- Commerce lock SHA256 77ac17e46c8423b58a3c09432bf49427adfff64b11a87bd1fb9bc086ae344393; Storefront lock SHA256 06b8b899aacca24cdc2fca1398eb4df02a092f94d71dce564ae3b4fc3a85f808. No new dependencies in final auth/payment work.
- Prior integrated candidate 1895cf7c57ec184bcf8892cd260fa3abbff6e4d1: all four main CI passed (49886781289, 49886781321, 49886791953, 49886791954); commerce 153736751644 proved cross-worker MFA and direct credential-revocation check against a catalog-reader's previously permitted route.

## Gate matrix

| Task | Implementation verdict | Evidence |
|---|---|---|
| F-04 | DONE (M1 feasibility, independent review pending) | Clean PostgreSQL/Redis runtime; published/manual/category ancestry policy and fail-closed route allowlist; persisted initial categories and validated composition/unit; exact RUB; immutable availability proof and concurrent native writer gate; native Medusa payment session with fixture adapter, pending authorization and denied settlement; actual bank static create/info shapes via verified TLS. |
| F-05 | DONE (M1 feasibility, independent review pending) | Customer magic-link expiry/replay/rotation/revocation/CSRF/rate-limit; unique native customer association, collision denial, separate buyer sessions; native customer password disabled; staff TOTP enforced without CI exception, shared Redis challenge and attempts, actual single-use reset/expiry, recovery code replay rejection, credential freshness, distributed login limit, three staff roles and denied cross-role calls; redacted mutation audit. |
| F-06 | DONE (M1 infrastructure, independent review pending) | Private S3 anonymous denial; bounded JPEG/PNG/WebP re-encode, invalid/oversize input rejection and metadata stripping; deterministic upload dedup; queue leases, fencing, real process crash/restart and exhausted retry; continuous worker; ordered gallery and native URL isolation; eight typed versioned settings with conflict/authorization/audit; synthetic data only. |

## Reviewer checklist (independent HIGH)

1. Verify base, exact closure SHA/tree and four required main CI plus bank shape CI; do not infer from ancestor checks. Review the closure diff against runtime candidate (documentation only).
2. Inspect medusa-config.ts, lockfiles, explicit Redis caching and locking, env-only secrets, disabled runtime payments and production guard. Confirm no dependency, credential, license or permission surprises.
3. Inspect catalog-gate.ts, availability.ts, product-details-write.ts, staff-policy.ts and catalog-boundary.ts: deny all unfinished/batch routes, hidden ancestry and metadata, transaction lock lifetime, pending crash behavior, write/intent ordering and no stale paid-order semantics.
4. Inspect tochka-contract.ts, tochka-feasibility/index.ts, probe-tochka-adapter.ts, sandbox workflow: exact amounts, identity validation, signature trust, no settlement from webhook, no live transport, static sandbox limitations, CA obtained from official HTTPS only.
5. Inspect customer-auth.ts, customer-http.ts, customer-link.ts and native-auth-gate.ts: atomic expiry/consumption, hashed sessions, origin/CSRF, rate limits, no cross-account/actor bypass, native marker and unique association with recovery on interrupted creation. No automatic adoption by email.
6. Inspect staff-http.ts, native auth gate and actual native auth tests: MFA mandatory, role assignment/live enrollment/credential freshness, no native password-registration or session/refresh bypass. Check recovery code single-use, native reset expiry/concurrency, distributed limit, redacted audit. Regression-test nuance: the final recovery fixture was changed from catalog_reader to settings_manager; its old-token assertion still calls /admin/products, which the role cannot access even before reset. Direct credential revocation on a previously permitted route was proven on 1895cf7, with same staffBoundary implementation. Independently confirm the final settings_manager's old token is rejected on /floway/staff/settings/season. An attempted refinement of this test was blocked by the tool safety check; no change was applied.
7. Inspect core-assets.ts, asset-store.ts, image-codec.ts, asset-worker.ts and HTTP tests: no original access, safe MIME/pixel limits, state publication fencing, retries, worker death, gallery order, no arbitrary native URL.
8. Inspect floway-db.ts, core-jobs.ts, core-settings.ts: transactional migrations, parameterization, lease expiry and bounded failures, settings CAS, audit without PII/secret values. Review failure cases and data ownership.
9. Confirm no M2–M6 implementation was activated; release requirements unchanged. Independent verdict ACCEPT or REJECT with severity, precise file/line evidence, and explicit gate status. Do not merge or authorize M2.

## Explicit scope limits and residual release work

M1 proves feasibility in disposable local/CI environments. No live merchant, payment, checkout, order, refund, fiscalization, real email transport, production hosting, real customer data or paid resources. C-03/C-04/C-05/U-01 implement actual order/payment/account flows; Q-02/Q-03 cover deployment, storage IAM/retention/backup, trusted production certificates, legal and commercial approval. Native customer mapping uses Floway session as authority; native customer password routes remain closed. Staff roles and mail delivery use synthetic fixtures, production provisioning/recovery delivery remains a deployment task. Catalog pending mutation recovery requires verified reconciliation, never timeout auto-clear. Promotion/collection configuration references are typed; operational existence validation and downstream UI/checkout semantics belong to later milestones. S3 adapter is local-only, final UI and bulk UX remain M2/M3. The 88-item original source traceability gap remains documented. Local Git/npm execution unavailable in prior tool environment; evidence is GitHub CI, not a local run.

The bank sandbox is static by provider design and cannot demonstrate payment settlement or correlation. The fixture provider intentionally cannot settle. No criterion has been reclassified from P0 to P1. No merge or M2 permission.
