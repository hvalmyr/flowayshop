# F-03 — runnable scaffold candidate
Node 24.24.0 LTS; Medusa 2.23.2; SvelteKit 3.5.3, Svelte 5.61.1, Vite 8.4.4, adapter-node 6.0.7; PostgreSQL 17.12 / Redis 8.2.6 local Compose. Exact direct versions pinned, transitive lock generation must be verified before completion. Versions selected from official upstream release/npm sources 2026-12-16; Medusa package metadata at v2.23.2, starter pattern at 9565d9d5487e470137c63824fe58c59a2098bde8. Use npm for both apps; no starter sample secrets copied.
Local runner has Node 22.16.0 and registry.npmjs.org DNS EAI_AGAIN. GitHub Actions bootstrap job is isolated and uses no production credentials. Generate and review lockfiles, commit exact resolved contents, then switch CI to npm ci only. Do not treat lock generation as acceptance.
Local after lockfiles: use Node version in .nvmrc; copy root .env.example to .env and populate only disposable local credentials; generate unique JWT/cookie secrets (>=32 chars) and DB password, set DATABASE_URL to local Compose instance, keep PAYMENT_MODE=disabled and telemetry off. Run docker compose up -d (only loopback bindings), then npm ci in each app. Run npm run check/build in storefront and npm run build in commerce with its environment exported; for local smoke run npm run migrate, then npm run dev; never expose publicly. No real PII or merchant data. Production runtime explicitly disallowed. Verify exact health response and fresh migration. Redis is provisioned for M1 but not used by M0 backend; object storage/mail and durable workflow/role configuration are M1 scope.
Current candidate remains PARTIAL until committed lockfiles and exact-head smoke tests pass. Security gate includes review of dependency advisories and upstream workflow defects; https://github.com/advisories/GHSA-pjx3-gxx7-wrgj fixed in 2.23.2; open upstream issues on refund over-limit and interrupted draft conversion must be evaluated by M1/M4 tests (https://github.com/medusajs/medusa/issues/18245 and https://github.com/medusajs/medusa/issues/18258). No production readiness claim.

Lockfile recovery: run 49860025993 completed. Storefront 45236 bytes SHA256 06b8b899aacca24cdc2fca1398eb4df02a092f94d71dce564ae3b4fc3a85f808; commerce 574785 bytes SHA256 fca35ea1e4d6ee5d7a5eee654f02eaec02fa40f4ebd0eafd4d982e474e09749c. Locked foundation CI verifies byte integrity and clean installation. M0 is still partial until exact-head runtime results. Medusa 2.24.0 release notes: https://github.com/medusajs/medusa/releases/tag/v2.24.0; assess before production.

2026-12-16 repair: exact e3d1240 push commerce job failed at migrate: CLI could not load ts-node; storefront passed. Added explicit ts-node 10.9.2 and tsconfig-paths 4.2.0 (CLI v2.24.0 loads both), enabled SWC as in official starter. Upgraded all four Medusa packages in lockstep to 2.24.0 (same v2 architecture; security/MFA hardening and caching changes, see https://github.com/medusajs/medusa/releases/tag/v2.24.0). Peer requirements inspected at upstream tag. Candidate lock generated in CI; existing commerce lock remains stale until recovered, reviewed, and committed. Do not use npm ci for commerce until the matching new lock is committed. Old lock hash is historical only. SvelteKit configuration, lock and design unchanged. No F-03 acceptance before fresh locked green CI.


2026-12-16 strict candidate: Medusa 2.24.0 (supersedes historical 2.23.2 above). Repair run 49861271525 passed both jobs; commerce log 153646417716 yielded 580968 bytes SHA256 e72197f40e5f5ba566d706e484bb268a908dda4f370bebecb5a96e719bea3f9a; complete chunks and independent digest verified, manifest matches, all external packages use registry.npmjs.org with integrity (six inBundle entries verified through parent archive). Committed exact lock; CI no longer resolves dependencies before install, and explicitly checks commerce TypeScript. F-03 stays OPEN until strict CI passes on the new exact head. Local commerce typecheck: ./node_modules/.bin/tsc --noEmit --pretty false after npm ci. Redis integration is M1, not proven by this PostgreSQL smoke.

## Current M1 local bootstrap (2026-12-16)
Medusa 2.24.0 and exact lockfiles; accepted Foundation 04d1088e1859af60d8654ad7f73a3d30db2e43a2. Earlier version/lock notes above are historical. Run migrations twice, then from apps/commerce execute `npm exec -- medusa exec ./src/scripts/seed-categories.ts` with local-only environment (PAYMENT_MODE=disabled). This explicit seed creates missing initial handles; it does not reset existing visibility or order. Run serially, never on a production database. Then start the apps separately. Native public product and category routes are restricted to effective visibility; unimplemented public routes are denied during M1. CI must verify the exact candidate before these are treated as working guarantees.

## Floway-owned M1 tables (candidate)
After native migrations, run `npm exec -- medusa exec ./src/scripts/migrate-floway.ts` twice before starting Commerce. The migration is transactional and versioned, uses Medusa's registered PostgreSQL connection and writes only the dedicated `floway_core` schema. No dependency or native schema changes. The test-only email transport requires CI=true, non-production environment, and FLOWAY_TEST_MAIL_DIR pointing to a private disposable directory. Outside that setup the request route returns 503; no real SMTP configuration or email is authorized. The synthetic consent version is not a launch legal text. The account routes are backend-only scaffolding; no storefront or native customer association yet. Settings and job services are internal; no public administrative settings route until RBAC is enforced. Run the exact CI before accepting any new component.

## Image fixture candidate
Current commerce lock SHA256 77ac17e46c8423b58a3c09432bf49427adfff64b11a87bd1fb9bc086ae344393; earlier lock hashes are historical. Run explicit Floway migration before Commerce. For local storage only, provision a private S3-compatible bucket floway-m1 on loopback 127.0.0.1:8333, export FLOWAY_S3_ENDPOINT=http://127.0.0.1:8333, FLOWAY_S3_ACCESS_KEY, FLOWAY_S3_SECRET_KEY and FLOWAY_S3_BUCKET=floway-m1. CI uses disposable SeaweedFS 4.58; no public binding. Run `npm exec -- medusa exec ./src/scripts/asset-worker.ts` to process one queued image. No production transport is authorized. Future continuous worker and cleanup/backup policy are not implemented. Gallery endpoints are technical M1, not final bulk UX.

### M1 settings and payment probe
Staff settings support season, contacts, delivery_payment_page, delivery, pickup, promotions, banners and collections. The latter promotion/collection settings reference native entity IDs, not alternative discount or catalog engines. No live defaults are seeded. Text is plain data; downstream display must escape it. A separate CI workflow runs the static Tochka sandbox shape probe with PAYMENT_MODE=disabled and synthetic fixture identifiers only. It cannot demonstrate real settlement, identity matching or refund lifecycle.

Local asset processing: run `npm exec -- medusa exec ./src/scripts/asset-worker.ts` to process at most one claim or set FLOWAY_ASSET_WORKER_MODE=continuous for a polling worker (SIGINT/SIGTERM stop after current claim). Owner-only asset status exposes safe queue state/attempts, and POST /floway/staff/assets/:id/retry requeues exhausted transient work with the same dedup identity. Invalid file contents are terminal. This is a local M1 worker, not a production deployment or retention policy.

Native catalog writes are audited with a durable pending record and completion. The M1 catalog boundary is intentionally fail-closed if a worker crashes or disconnects before completion; never manually clear it based on time alone. Investigate actual native mutation outcome, reconcile audit and visibility before resuming; a production recovery procedure is not yet implemented. CI-only probes exercise the transaction protocol without creating orders, carts or payment links.

## Native staff and customer identity candidate
Set independent MFA_ENCRYPTION_KEY (32+ characters), MEDUSA_FF_CACHING=true and REDIS_URL before Commerce. Native MFA uses shared Redis caching provider (no in-memory fallback) and native Redis locking. Staff password reset event uses the private disposable CI mail spool only; no real delivery configured. Customer accounts use server-owned unique mapping to Medusa customers and reject unrelated native registered identities with the same email. Native customer password and staff public registration paths remain denied. No real data or production.


## Staff Magic Link preview (M3 auth delta)
Run Floway migrations twice before starting. Existing native staff provisioning and role assignments are retained; password login is closed. Disposable CI mail requires CI=true, PAYMENT_MODE=disabled, NODE_ENV!=production and a private FLOWAY_TEST_MAIL_DIR. Open the link field in the staff-link-*.json fixture in the browser, then confirm. Never enable CI fixture mode in production or with real data. Real email provider not configured.

## Real staff mail — Yandex SMTP (local preview only)
Owner selected Yandex. The sender mailbox and owner recipient can differ.
Set FLOWAY_STAFF_SMTP_ENABLED=1, FLOWAY_STAFF_SMTP_USER (full sender address),
FLOWAY_STAFF_SMTP_PORT=587 (mandatory STARTTLS; 465 implicit TLS also supported),
FLOWAY_STAFF_LINK_ORIGIN=http://localhost:9000 and FLOWAY_STAFF_SMTP_PASSWORD_FILE
to a private mode-0600 mounted secret file (absolute path). Use a new Yandex
mail app password, not the existing school's SMTP secret or main account password.
Do not place it in Git, CLI arguments, compose YAML, logs, or chat. curl must
be installed at /usr/bin/curl. Mail uses verified TLS to smtp.yandex.ru only.
Keep NODE_ENV=development, PAYMENT_MODE=disabled and CI unset. Do not expose
port 9000 publicly. Mail links must be opened on the same host as the preview.

After a fresh exact candidate is verified, migrate Floway schema before startup.
Create a native user for the explicitly authorized mailbox using the supported
Medusa user CLI with a randomly generated, unused local provisioning password.
Run the operator-only script with FLOWAY_STAFF_PROVISION_EMAIL and
FLOWAY_STAFF_PROVISION_ROLE=owner (or catalog_reader/settings_manager as approved):
`npm exec -- medusa exec ./src/scripts/provision-staff-preview.ts`.
It verifies an existing native identity association and does not change an
existing role or activate a disabled account. No public registration is added.
Real SMTP delivery is not proved by synthetic CI. Verify one actual email and
one-time login manually on the configured preview. Production remains forbidden.
