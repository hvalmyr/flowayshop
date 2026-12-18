# M3 A-01 — implementation work in progress
2026-12-18. Not an independent review or completion claim.
Base: e881a48f11e956a43b9d51f51164391280275804, stacked on frozen M2 technical ACCEPT. Draft PR #4. M2 owner visual gate remains open.
## Increment
- Existing native category POST guard now checks proposed parent with a bounded complete native snapshot under the same durable catalog mutation marker. Rejects missing/non-root/self parents and moving a node with children below another root. Pre-entry rejection is a proven no-op through the existing audit transition. No native table writes.
- Explicit GET routes: /floway/staff/assets/:id/preview (owner's own ready upload only), /floway/staff/assets/product/:id (owner and catalog_reader, ordered ready gallery IDs and epoch), /floway/staff/assets/product/:id/:assetId/preview (owner and catalog_reader, linked ready derivative only). Existing MFA bearer and RBAC middleware; no public permission changes, no original object keys in response. Linked reads use existing read fence.
- Added pure policy tests and actual native HTTP assertions to existing core probe; exact execution pending. No new dependencies, lockfile changes, storefront edits, migrations or new storage.
## Remaining gates
Admin UI, native admin extension feasibility and browser evidence, product CRUD/draft/duplicate/publish policy, exact RUB form, optimistic mutation conflicts and idempotency, category ordering/deletion behavior, gallery editing UX, full negative cases and all end-to-end gates remain open.
Important contract tension: existing accepted core-probe creates a published visible fixture without description or ready gallery, asserts its Store availability and an empty gallery. A-01 requires description and ready primary photo for publication. Do not silently drop either assertion or exempt production endpoints. Resolve explicitly with a reviewed test fixture migration/contract clarification before declaring publication enforced.
No local repository clone/runtime in this environment (GitHub DNS failure; no installed commerce dependencies or container runtime). New CI, logs, artifacts and acceptance matrix still pending. No A-02/A-04/M4, merge or deployment. Counts: 10/26 P0 implemented, 6/26 accepted.

## First candidate CI and correction
79aacee6738ae36612a3cc1c773ec7566ff83e5a: exact 3/5 workflows, 5/7 jobs successful. Commerce jobs 154810896584 and 154810930470 failed during unit tests. Push log shows ERR_INVALID_TYPESCRIPT_SYNTAX in staff-policy.ts:17, caused by replacement-string expansion duplicating the tail of the file inside two regex expressions. Reconstructed policy from original base with anchored literal regexes; preserves existing grants and intended preview routes. New exact CI required, not a PASS claim.
