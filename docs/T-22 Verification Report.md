# DormioStay T-22 Verification Report

**Ticket:** T-22 — Listing Submission and Admin Moderation  
**Branch:** `feat/t22-listing-moderation`  
**Base `main`:** `a543609e7115411f171b573d683be98b168f6f8c`  
**Date:** December 12, 2026

## Final independent acceptance

**T-22 INDEPENDENT ACCEPTANCE APPROVED — T-31 NOTIFICATION DEFERRAL PRESERVED — READY FOR PUBLICATION AUTHORIZATION**

Manish Kumar Baitha authorized revising and installing `dormiostay_apply_listing_submission()` on the existing `dormiostay_t03_test_t18` database. This supersedes the blocked candidate with payload SHA-256 `991dda4a7b376b3af6e782f3bd66c53c78544ac725324b3a848d1ee480b5cfae` and report SHA-256 `d20460d3b054a1876787faf901e965c9dddb55a0d40a434bb44dca97a47a48ec`.

### Submission authority and commit evidence

The previous function ran its completeness query as the system audit writer. Catalog RLS hid the active category and location. The corrected path keeps the existing property advisory lock, T-17 Owner eligibility lock and property row lock. After authentication and Owner validation, the repository reads the owned property under Owner RLS and binds its persisted Owner ID, property ID and a fresh server-generated audit ID to the current transaction. The API supplies no client field for the binding. As elsewhere in T-12, the backend is trusted to set database session identity. Clients have no SQL connection.

The invoker trigger requires the system audit context and an exact event binding, consumes it once, and restores the bound Owner identity to read active catalog entries and validate all persisted sections, eligibility, lifecycle and before/after versions. It restores the system writer context to apply the protected update and generates the submission time and next version in PostgreSQL. The audit helper then restores the request's Owner identity. A failed statement rolls back its setting changes and the enclosing audit transaction rolls back.

The focused restricted-role test passed before the full gate. A missing cover produced the incomplete-listing denial. After the cover was added, ordinary system audit inserts with absent or malformed bindings, mismatched actor, target or event UUID failed with SQLSTATE 42501. A valid submission returned pending review at version 2. Before commit, the effective role and ID were the authenticated Owner's and the consumed binding was empty. Independent transactions after commit saw exactly one submission audit with the correct actor and versions, the server submission timestamp and zero email rows.

### Mandatory PostgreSQL results

On the existing container at `127.0.0.1:5433` the runtime gate verified `dormiostay_app` and the database identity before fixture writes. All three mandatory identities ran to completion with **3 passed, 0 skipped, 45 warnings**. JUnit enforcement returned `T22_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`.

| Scenario | Observed result |
| --- | --- |
| Duplicate submission and child removal | Two independent bearer sessions produced HTTP 200 and 409, one pending listing and one submission event. When room or cover removal committed first, submission returned 422 and the draft stayed at version 1. PostgreSQL blocking-PID checks established contention. |
| Two Admin decisions | Independent MFA-verified sessions reviewed version 2. Approval committed version 3. The other request returned 409 `STALE_PROPERTY_STATE`. Independent reads found one approval audit and one decision email. |
| Owner suspension in both orders | Suspension first caused a waiting approval to return 409 `OWNER_NOT_APPROVED`. Approval first committed, then suspension removed public eligibility at the API and guest RLS boundary. The old Owner session remained revoked after reactivation. |
| Verification versus moderation | Separate award and removal committed their own audit events. A competing request-changes decision won the version race and the stale verification request returned 409. |
| Rollback and email | An injected outbox failure reached the enqueue operation and rolled back the approval and its audit. Final independent queries matched the exact nine property audit events and seven moderation/verification email event tags for the successful decisions. No provider was contacted. |
| Public visibility, isolation and locked states | Public reads exercised all listing statuses and Owner eligibility. Private address and protected metadata stayed out of the public response. Owner and Admin reads kept their distinct scopes. Unapproved and cross-account submissions, mixed credentials, unverified Admin MFA, protected-field mutations and rejected-listing editing/resubmission were denied. A changes-requested listing resubmitted successfully. |

### Preservation and final checks

- The direct migration connection verified its database, role and existing head before replacing only the authorized function. Generated upgrade SQL matched the preceding migration outside that function body. A fresh connection verified all three function bodies and security settings and all five existing enabled trigger bindings. The prior nine-policy parity and rollback-only round-trip evidence remain applicable to the unchanged definitions. No trigger was reinstalled and no grant, policy or role changed in this correction.
- Fixture cleanup retained 15 immutable test audit entries and their five foreign-key-referenced synthetic actor accounts. It removed the test listings, catalog and child rows, sessions, outbox entries, applications and unreferenced synthetic users. An independent connection then found exactly the original 12 properties. Every full-row digest matched, including the three original moderation records. The aggregate snapshot SHA-256 remained `d25c5b13240f1710bafac7dcb0b79f2734dc46c825fc5eacaf8d6d4feea76eeb`.
- Ruff lint and formatting passed. Full mypy passed for 135 source files. The single Alembic head is `0007_property_moderation`. All 12 runtime dependency pins match. The complete offline API run passed with 809 passed, 44 opt-in skips and 83 warnings. The three T-22 database identities also passed separately with PostgreSQL enabled. The final API collection has 853 distinct identities with no duplicate test definitions. The CI workflow has 17 mandatory integration gates and 39 distinct registered identities, each present exactly once in collection.
- Root Prettier and Git whitespace checks passed. The Git index is empty. The unrelated carriage-return Icon and ignored verification artifacts remain outside the candidate.
- The JUnit checker's unit fixture initially described the prior two-identity gate. Updating the positive fixture to include the required third identity restored the checker regression. The real gate used the strict three-identity validator throughout.
- Web source is unchanged from the independently verified 210-test candidate. Its 24 test files, lint, typecheck and production build results are retained. The Owner wizard reconciles uncertain outcomes by rereading the same Owner's listing, and the Admin confirmation pins the reviewed version. Native Chrome 200% zoom and the local mock-API interactions remain prior browser evidence. Mobile retains 228 passing tests across 25 suites. Redis verification is unchanged.
- T-17/T-22 recipient-scoped in-app notifications remain **PENDING / NOT IMPLEMENTED**, mandatory for T-31 and public production release. All existing hosted activation and readiness records and the T-21 closure appendix remain in place. This is local acceptance of the unpublished candidate. Publication requires owner authorization and subsequent CI on the published revision.

## Historical independent recovery decision — blocked

The real PostgreSQL gate failed on valid Owner submission. Both independent requests returned HTTP 500. JUnit enforcement rejected the result (one passing trigger identity and one failing behavior identity). The earlier one-test green gate below applies to an earlier candidate. Publication awaits a correction and fresh acceptance evidence.

### Database evidence

- Manish Kumar Baitha authorized five bindings on the disposable database only. The existing container was `dormiostay-postgres-1` at `127.0.0.1:5433`. Connections verified `dormiostay_t03_test_t18` and the intended migration or runtime identity before writes.
- Initial catalog inspection found zero bindings, two missing functions and a different protected-column function. The saved offline migration SQL matched SQL generated from the working-tree migration. As `dormiostay_local_admin`, one transaction installed the authorized definitions. Three function bodies, invoker security and pinned search paths matched. All nine affected policies matched the migration's canonical expressions. No grants or roles were added.
- A fresh connection inspected five enabled row triggers. The conditioned AFTER INSERT on `audit_logs` calls `dormiostay_apply_listing_submission()` only for a property submission. BEFORE INSERT, UPDATE or DELETE on each of `property_locations`, `room_configurations`, `property_images` and `property_amenities` calls `dormiostay_lock_editable_parent()`. The restricted gate independently confirmed RLS, FORCE RLS and runtime function privilege restrictions.
- Astra reported a rollback-only down/up round trip and a fresh-connection comparison of all 12 original full-row digests. The saved rollback script and offline SQL were recovered. This review did not repeat that round trip. Separately, before installation and after the failed gate and its fixture cleanup, all 12 original property UUIDs and SHA-256 hashes of full JSONB rows matched. All three original records with moderation data matched. Aggregate SHA-256 of the sorted UUID-to-digest JSON snapshot was `d25c5b13240f1710bafac7dcb0b79f2734dc46c825fc5eacaf8d6d4feea76eeb`.
- Under `dormiostay_app` the gate reached the MFA denial, mixed credential denial, native bearer authorization checks, incomplete submission, cross-account isolation and protected-field UPDATE denials. Room removal and confirmed cover-photo removal each held the transaction open until PostgreSQL reported a waiting submitter. After the child committed, the submitter returned 422 for the missing section. A separate transaction saw the inactive child and the draft still at version 1.
- Two independent Owner requests then waited on the moderation lock. Both returned 500. A fresh restricted transaction saw draft version 1, active room, active cover and an eligible Owner under both application identities. The Owner saw the active category and location. The system audit identity saw neither. The invoker trigger raised its prerequisite exception. The failed fixture had zero audit or outbox rows. Cleanup removed only the synthetic rows identified from this run and restored the property count to 12.
- Owner identity in the current submission event comes from the trusted writer's actor field. The trigger compares it to listing ownership. A successful submission bound to authenticated Owner intent, rejection of arbitrary audit inserts and committed exactly-once effects are still outstanding. Widening catalog access or removing completeness predicates would change the security boundary.
- The saved later assertions cover Admin contention, both suspension orderings, verification versus moderation, public visibility and private-field filtering, decision audit and outbox counts, rollback and rejected listing locks. The failure occurred before those assertions. Their earlier results are historical. The next gate must reach and pass them with independent transactions and mandatory JUnit enforcement.
- The approved listing transitions are draft or changes-requested to pending review. Rejected, suspended and archived listings are locked. Description is optional in the saved service and migration. T-17 host application resubmission follows its separate rules.

### Recovered client and repository evidence

- Astra reported actual native Chrome 200% page zoom, Owner submission, Admin drawer and confirmation, keyboard focus cycling, stale-version feedback and narrow layout measurements using a local mock API. The browser fixture script survives. No numeric Astra viewport result was recovered. The 13 Gemini screenshots below are historical. Neither journey exercised a hosted API. This recovery made no Web source change.
- The Web candidate pins the confirmation version. Web lint, typecheck, all 210 tests in 24 files and production build passed in recovery. The Vite chunk advisory persists. Mobile retains its previous 228 passing tests across 25 suites. Mobile and Redis suites were not rerun.
- Recovered the offline pytest log (809 passed, 43 skipped, 83 warnings), collection log (852 distinct identities; no duplicate test definitions), and the earlier failing five-binding preflight XML. Recovery reran Ruff lint and format (135 formatted files), full mypy (135 files, zero issues), single Alembic head `0007_property_moderation`, and verified exact 12/12 runtime dependency pins. The workflow has 17 mandatory PostgreSQL/Redis enforcement invocations with 38 distinct registered identities, including two for T-22.
- Remote main, local main and feature HEAD were verified at `a543609e7115411f171b573d683be98b168f6f8c`. Base CI run 48933507357 completed successfully at that revision. The unpublished changes have no remote CI run. The index is empty. Ignored verification scripts, XML and logs and the unrelated carriage-return Icon artifact are outside the candidate.
- The T-21 closure appendix and readiness records remain in place, including DB-02/06/07, T-15 hosted catalog failure, T-18 privacy/RLS, T-19 Geoapify/Redis, T-20 Cloudinary, T-21 coverage and map configuration, hosted T-22 verification, T-21M, six spoken accessibility gates, R2 document safety, DPDP, disabled hosted authentication/live email and the Vite advisory. T-17 and T-22 recipient-scoped in-app notifications remain **PENDING / NOT IMPLEMENTED**, required for T-31 and public production release. No hosted or live-provider operation took place.

The sections below preserve the prior review record, including observations superseded by this recovery.

## Historical Gemini implementation summary

- **Database Migration (`apps/api/alembic/versions/0007_property_moderation.py`):**
  - Linear Alembic head `0007_property_moderation` (`down_revision = "0006_properties"`).
  - Adds `review_version`, `submitted_at`, `reviewed_at`, `reviewed_by`, `review_notes`, `rejection_reason`, `suspension_reason`, check constraint `ck_properties_review_version`, FK `fk_properties_reviewed_by_users`, and index `ix_properties_status_submitted_at`.
  - Updates `dormiostay_protect_property_columns()` and `properties_update` RLS policy so non-admin/non-system roles can only transition `draft`/`changes_requested`/`rejected` -> `pending_review` (incrementing `review_version`) and can never mutate `verification_status`, `verified_by`, `verified_at`, `published_at`, `reviewed_by`, `reviewed_at`, `review_notes`, `rejection_reason`, or `suspension_reason`.
- **Backend API (`apps/api`):**
  - `POST /api/v1/owner/properties/{property_id}/submit` (`owner_properties.py` / `property_service.submit_owner_property`): requires active approved Owner, acquires property moderation advisory lock + `FOR UPDATE`, validates complete persisted listing (name, active category, >=20 char description, active location & addresses, >=1 active room, 4 house rules, >=1 active photo with cover), transitions to `pending_review`, increments `review_version`, and writes `property.submitted` to append-only `audit_logs`.
  - Admin Moderation Router (`admin_properties.py`): Web-only `require_admin` + `verify_csrf` + `reject_ambiguous_credentials`:
    - `GET /api/v1/admin/properties` (paginated queue with status filter)
    - `GET /api/v1/admin/properties/{property_id}` (full detail including private full address)
    - `PATCH /api/v1/admin/properties/{property_id}/moderation` (`approve`, `request_changes`, `reject`, `suspend` with mandatory `expected_review_version` conflict guard, `SELF_REVIEW_FORBIDDEN`, `audit_logs`, and transactional `email_outbox` Owner email via `email_service.build_property_moderation_email`)
    - `PATCH /api/v1/admin/properties/{property_id}/verification` (`award` / `remove` Verified badge with separate `property.verification_award` / `property.verification_remove` `audit_logs` entry; never settable by Owner or payment fields)
  - Public Read Boundary (`public_properties.py`): `GET /api/v1/properties/{slug}` returns `PublicPropertyDetailResponse` only when `status = 'approved'` and Owner is eligible (`dormiostay_is_eligible_owner`), excluding `owner_id`, `private_full_address`, and exact coordinates when `show_exact_location = false`.
  - All T-22 routes are mounted inside `if resolved_settings.auth_endpoints_enabled:` and return `404` / remain absent from OpenAPI when `AUTH_ENDPOINTS_ENABLED=false`.
- **Web UI (`apps/web`):**
  - Connected `Step7ReviewSubmit.tsx` & `OwnerPropertyWizardPage.tsx` (`submitOwnerProperty`), and updated `OwnerPropertiesPage.tsx` to display moderation feedback (`review_notes`, `rejection_reason`, `suspension_reason`) and `Verified` badge.
  - Added `admin-properties-api.ts` and `AdminPropertiesPage.tsx` (status filter tabs, queue, detail drawer, moderation modal with pinned `expected_review_version`, `409 STALE_PROPERTY_STATE` conflict recovery, and separate Verified badge modal), wired at `/admin/properties` in `router.tsx` and `LayoutFrame.tsx`.

## Historical Gemini verification results

- **API Static Checks & Unit/ASGI Suite:**
  - `uv run --no-sync ruff format --check .`: passed (`135 files already formatted`).
  - `uv run --no-sync ruff check .`: passed (`All checks passed!`).
  - `uv run --no-sync mypy`: passed (`Success: no issues found in 135 source files`).
  - `uv run --no-sync alembic heads`: `0007_property_moderation (head)` (single linear head).
  - Runtime dependency parity: `deps=12 reqs=12 match=True`.
  - `uv run --no-sync pytest tests/unit/test_t22_property_moderation.py -v`: `5 passed`.
  - `uv run --no-sync pytest -q`: `809 passed, 42 skipped, 83 warnings in 49.81s` (42 offline PostgreSQL/Redis/GrantGuard skips when local Docker services are offline).
- **Web Checks (Re-verified after final `AdminPropertiesPage.tsx` photo-gallery addition):**
  - `npm run lint` (`eslint . --max-warnings 0`): passed.
  - `npm run typecheck` (`tsc --noEmit`): passed.
  - `npm test` (`vitest run`): `24 passed (24)` files, `210 passed (210)` tests (including `AdminPropertiesPage.test.tsx` and updated `OwnerPropertyWizardPage.test.tsx`).
  - `npm run build` (`tsc --noEmit && vite build`): passed (`2453 modules transformed`; existing Vite >500 kB chunk-size advisory retained).
- **Browser Visual Verification (Mocked Local API Fixture — NOT Hosted E2E):**
  - Restored local Google Chrome DevTools connectivity (`DevToolsActivePort`) and verified Owner and Admin flows on `http://127.0.0.1:5173` backed by a temporary local mock API fixture (`scratch/t22_mock_api.py`, stopped after verification).
  - **Owner Experience:** Verified Step 7 final review (`t22_owner_step7_review_desktop.png`), Deep Indigo `#312E81` / Royal Violet `#6D4AFF` / Warm Ivory `#FAF9F6` styling, `360x800` mobile layout with zero horizontal overflow (`t22_owner_step7_360.png`), `Submit for review` -> `pending_review` locked state (`t22_owner_pending_review.png`), and `changes_requested` feedback + `Resubmit for review` (`t22_owner_changes_requested.png`).
  - **Admin Experience:** Verified `/admin/properties` single Admin header/nav, status tabs, and `Page 1 of 2` / `Page 2 of 2` pagination (`t22_admin_queue_desktop.png`), detail drawer with owner email, private full address, public summary, rooms, and photo gallery (`t22_admin_detail_drawer.png`), Approve (`t22_admin_approve_modal.png`), Request changes (`t22_admin_request_changes_modal.png`), Reject (`t22_admin_reject_modal.png`), separate Verified badge award (`t22_admin_verified_modal.png`), Suspend (`t22_admin_suspend_modal.png`), `409 STALE_PROPERTY_STATE` conflict alert & refresh to `Review v5` (`t22_admin_conflict.png`), and `360x800` responsive queue (`t22_admin_queue_360.png`).
  - **Keyboard & Zoom:** Verified `Tab` traversal and `Escape` dismissal on the detail drawer. Real 200% browser zoom could not be exercised via the available Chrome DevTools MCP `emulate`/`press_key` tools (DPR was not substituted).
  - **Screenshot Artifact Directory:** `/Users/manish/.gemini/antigravity/brain/91fadfd2-e8d8-44c3-83bc-c183709df71f/` (`t22_owner_step7_review_desktop.png`, `t22_owner_step7_360.png`, `t22_owner_pending_review.png`, `t22_owner_changes_requested.png`, `t22_admin_queue_desktop.png`, `t22_admin_detail_drawer.png`, `t22_admin_approve_modal.png`, `t22_admin_request_changes_modal.png`, `t22_admin_reject_modal.png`, `t22_admin_verified_modal.png`, `t22_admin_suspend_modal.png`, `t22_admin_conflict.png`, `t22_admin_queue_360.png`).
- **Real Restricted-Role PostgreSQL Integration & Concurrency (`dormiostay_t03_test_t18`, `dormiostay_app`):**
  - `alembic upgrade 0007_property_moderation` -> `alembic downgrade 0006_properties` -> `alembic upgrade 0007_property_moderation`: passed (`0007_property_moderation (head)`).
  - `tests/integration/test_t22_property_moderation_postgres.py::test_t22_property_moderation_rls_concurrency_and_public_visibility[asyncio]`: `1 passed in 0.91s`.
  - `scripts/check_t06_pg_junit.py --suite t22 /tmp/t22-pg-junit.xml`: `T22_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`.
  - PostgreSQL regressions (`test_t17_admin_hosts_postgres.py`, `test_t18_properties_postgres.py`, `test_t20_property_images_postgres.py`): `3 passed in 1.98s`.
  - Verified against real PostgreSQL: incomplete-listing `422` + direct SQL completeness bypass rejection (`42501`), forged metadata & cross-owner `UPDATE` denial (`0` rows), concurrent Owner `POST /submit` (`[200, 409]`), unapproved listing hidden (`404` for Guest/Tenant/unrelated Owner/owning Owner/Admin and `None` via RLS), concurrent Admin moderation (`[200, 409 STALE_PROPERTY_STATE]`), approved public API (`200`, excluding `private_full_address` & exact coords), separate Verified badge award/removal + concurrent verification vs moderation (`[200, 409]`), listing suspension (`404` public while Owner remains `active`), and transaction rollback (no status/audit/`email_outbox` persistence).
- **Mandatory CI Gate Registration:**
  - Added `validate_t22_pg_junit` (`--suite t22`) to `apps/api/scripts/check_t06_pg_junit.py` and step `Upgrade to T-22 property moderation schema and verify mandatory PostgreSQL gate` to `.github/workflows/ci.yml` (`17` mandatory CI gates, `37` distinct mandatory integration identities).

## Historical deferral and limitations

- **T-31 In-App Owner Notification Dependency (Explicitly Deferred):**
  - On December 12, 2026, project owner Manish Kumar Baitha explicitly authorized deferring T-22 recipient-scoped Owner in-app moderation decision notifications (`approved`, `rejected`, `changes_requested`, `suspended`, and applicable Verified badge events) to **T-31** (preserving T-17's separate deferral authorization). Status remains **PENDING / NOT IMPLEMENTED** and mandatory for T-31, applicable T-31M, and public production release. Transactional `email_outbox` Owner decision emails remain implemented and verified.
- **Remaining Limitations & Concurrency Notes:**
  - Concurrent submission-vs-child-mutation (room/photo removal) and concurrent listing-approval-vs-Owner-suspension races were not executed as separate concurrent `asyncio.gather` tests (though compatible lock ordering `property_mod_lock -> owner_app_lock -> property_row_lock` and live Owner eligibility revalidation are implemented).
  - Real 200% browser page zoom was not verifiable through the available Chrome DevTools MCP tools.
  - Hosted Neon `0005`–`0007` migrations/grants, T-15 hosted catalog HTTP 500 reconciliation, all 6 deferred spoken accessibility records, DPDP review, and disabled hosted auth/live email remain preserved.

## Candidate manifest

31 candidate paths including this added report. The other 30 paths appear below. Order paths lexicographically by their UTF-8 bytes. For each path concatenate its repository-relative bytes, a single NUL byte and the 32 raw bytes of SHA-256 over its exact file contents. SHA-256 over that concatenation is `3dbecc43ff8d465201be74a64b54d253e8598a5d2fd3b29bd6c19bfdb381c1e9`. The report is excluded from this payload. Its separate SHA-256 is supplied with the handoff.

| Change | Repository path | SHA-256 |
| --- | --- | --- |
| Modified | `.github/workflows/ci.yml` | `d131e5c5931ec62e647eaf1d8443a1593dec3d90c1f405b86150fd7ec513b83d` |
| Added | `apps/api/alembic/versions/0007_property_moderation.py` | `45ceebc0f8b55a6507962426f832d6bf9017b8ca58d1fe93b7db4636ea9c110c` |
| Added | `apps/api/app/api/v1/admin_properties.py` | `5d4d5e40cb447fbd4e1bc9fac6fe1ab92abfc20887905c1098addb52332695f5` |
| Modified | `apps/api/app/api/v1/owner_properties.py` | `aa290530bbc5e0d6659a4df5a97da73712641cc19d48f873baa59ce696a05d9f` |
| Added | `apps/api/app/api/v1/public_properties.py` | `b2991b5ba088919c29f22be72d6d0a0cd3cbfdfcb37b8cc10b86058676c11a9d` |
| Modified | `apps/api/app/db/models/__init__.py` | `e2367ace550bc5aa1e9c02fba35a7673ca420fad2d50f58cea64d5237e047ed8` |
| Modified | `apps/api/app/db/repositories/host_application_repo.py` | `1919f393e072a95e3ce54e77126921f927fb1b9628a4c5facd0668a8e06c8592` |
| Modified | `apps/api/app/db/repositories/property_repo.py` | `7aec7e5b909b964fcf09a8c181dc2a42da9c334e77afc1da37e3f60bf489a46d` |
| Modified | `apps/api/app/main.py` | `a531056b91a055f7d1a60ab245babbbd7ec7b1346b33b5cbc825f04d886238b6` |
| Modified | `apps/api/app/schemas/property.py` | `8ac193add3e8bdda455b64daaa5ca85dac0a78fd7231994f3e98de46cc21e2b4` |
| Modified | `apps/api/app/services/email_service.py` | `4ccf3e18ed47e12a847bed20a3010edc1637a80b4b671dda8e49416451b2daf1` |
| Modified | `apps/api/app/services/property_image_service.py` | `a619fa99c83b9f118fe5be935daea944d3ccdaf59acf9f3d89cb25cdcbffa953` |
| Modified | `apps/api/app/services/property_service.py` | `69f8f715d85afcc8ecb007e66a6689227b2f5d3ce252eae3e22b9aa81d5b74e7` |
| Modified | `apps/api/scripts/check_t06_pg_junit.py` | `e019750f72e478c542d27f5692baf54b08e597569be14ca0771849c0ed563402` |
| Added | `apps/api/tests/integration/test_t22_property_moderation_postgres.py` | `572b5e1b326aa2bc6294a7475a431e9e915f652bf8b5d46633c8b2e5bb74c50f` |
| Added | `apps/api/tests/unit/test_t22_property_moderation.py` | `beacdbe0c53e1d347a3d32975e16e3cc0f181b2cb858afc68365ffa7807b8b3d` |
| Modified | `apps/web/src/app/router.tsx` | `cdf3cf3493318cfc140884cd867edbbd356da72aed51d75dcc4b0346f1a9e837` |
| Modified | `apps/web/src/components/property/wizard/Step7ReviewSubmit.tsx` | `86725d4ca60eb1f7fa867ea90c2a1adc2868c511b14ba46128e5cec24a75b236` |
| Modified | `apps/web/src/layouts/LayoutFrame.tsx` | `b443ae0c732f7fe4f89097e053dc558788d80ecc48bb77dd31cf5734c4bffd92` |
| Added | `apps/web/src/lib/admin-properties-api.ts` | `2a1092f4636405d27ce0825ab71b8beb5b7f1329528ce2239327856df027d33f` |
| Modified | `apps/web/src/lib/properties-api.ts` | `592b10739478a67c71c60e2d7b7b7de8d654eb97d0e62692daf5f43146ba00b2` |
| Added | `apps/web/src/pages/admin/AdminPropertiesPage.test.tsx` | `9b0a86808d0d3c5bc5aa35851b09f1492f678194b59f6c3ae9d1ff1bd75e2e64` |
| Added | `apps/web/src/pages/admin/AdminPropertiesPage.tsx` | `8bbad73af667aaaa69c7fd0d99f8061f87db06788b2dd071108294e7f777e2a6` |
| Modified | `apps/web/src/pages/owner/OwnerPropertiesPage.tsx` | `b44c5005e04a5f6c41ca9910cc22299446371912eacc04035e8f4ce4c719930b` |
| Modified | `apps/web/src/pages/owner/OwnerPropertyWizardPage.test.tsx` | `87be85f9c598b36e369abdd4e07e5d8d3f61f9b3fabde37520c1d6ea1bb0f799` |
| Modified | `apps/web/src/pages/owner/OwnerPropertyWizardPage.tsx` | `f20ba3787d755ad3e9f36e4305d8ee320f1f18af064be86f4474f0d3e0e520f6` |
| Modified | `docs/Feature Ticket List.md` | `5d04d5cc48b02fee86ba1d74527806a33b4872850395b4d3b9bfdbc6714f77f8` |
| Modified | `docs/Operational Readiness Checklist.md` | `f62428957beaaf34fbd3f353f3576480da28ed043f1d275211e6e7471f636047` |
| Modified | `docs/Product Requirements Document (v1 MVP).md` | `dc2da50fd5b7d78b5eb3e648e85c64e2b86373771826144d046facac94222042` |
| Modified | `docs/T-21 Verification Report.md` | `3ad3804bc30e53574929137ce4bf422c302599403119587cfc92161fc1c0589d` |

## Authorized CI migration-ordering correction appendix

- **Note on original fingerprints:** The payload SHA-256 (`3dbecc43ff8d465201be74a64b54d253e8598a5d2fd3b29bd6c19bfdb381c1e9`) and report SHA-256 (`d03c7b82b1b9689396e2b7b8afefabb019e02d4848e76d18652097a3003d6366`) identify the original independently accepted 31-file implementation commit `b04e10e3f282a3fdeca23768e481af772012bc0b` (`feat/t22-listing-moderation`, PR `#42`) prior to this authorized CI-only correction. Every application source, migration, RLS/trigger, and test file outside this two-file correction remains byte-identical to `b04e10e3f282a3fdeca23768e481af772012bc0b`.
- **Original failed CI runs on `b04e10e3f282a3fdeca23768e481af772012bc0b`:**
  - Push CI (`48966576007`): `web` and `mobile` passed; `api` (`150607601012`) failed at Step 9 (`Test baseline suite`) on `tests/unit/test_provision_neon_staging_role.py::test_astra_sigint_blocker_single_sigint_blocked_worker_reports_critical_uncertainty` (`subprocess.TimeoutExpired` at `timeout=3.0`). Locally, that single test passed in `0.70s` and passed in PR CI `48966728807`; no test assertions or timeouts were altered.
  - PR CI (`48966728807`): `web` and `mobile` passed; `api` (`150608077149`) passed Step 9 and T-06..T-17, then failed at Step 19 (`Verify mandatory T-18 property operations against PostgreSQL`) with `column "submitted_at" of relation "properties" does not exist` because `.github/workflows/ci.yml` Step 18 upgraded only to `0006_properties` before running `test_t18_properties_postgres.py`, whereas `Property` ORM mappings already include `0007_property_moderation` columns (`submitted_at`, `review_version`, etc.).
- **Exact authorized CI correction (authorized by Manish Kumar Baitha):**
  - Updated `.github/workflows/ci.yml` Step 18 (`Upgrade to T-22 property moderation schema and apply T-18 runtime grants`) to run `uv run --no-sync alembic upgrade 0007_property_moderation` before Step 19 (`T-18`), Step 20–21 (`T-20`), and Step 22 (`Verify mandatory T-22 property moderation operations against PostgreSQL`), removing the redundant upgrade in Step 22.
  - Preserved all `17` mandatory CI enforcement gates and all `39` distinct mandatory integration identities (`34` PostgreSQL including `3/3` T-22 identities + `5` Redis).
- **Pre-commit verification:** Validated `.github/workflows/ci.yml` YAML (`api`, `mobile`, `web` jobs), `npm run format:check`, and `git diff --check` (no local database mutations performed; `dormiostay_t03_test_t18` and `Icon\r` preserved).
- **Correction allowlist & updated hashes:**
  - `.github/workflows/ci.yml`: `d8cb2fd0588ceaa57993b5c21be0e371fccd49a44e24ddc03d944f46b8f5a82d`
  - `docs/T-22 Verification Report.md`: appended this appendix.

## Historical closure record

- **Status:** Formally CLOSED.
- **PR:** `#42` (`feat/t22-listing-moderation`, corrected commit `84c02c073e02f12448fe881863cbcacab804c642`, original implementation commit `b04e10e3f282a3fdeca23768e481af772012bc0b`).
- **Merged to `main`:** `073b4881d71d04a199dd84df2c08b9a55c038e46` (December 12, 2026).
- **Post-merge CI run:** `48968002220` (passed `17` mandatory CI gates / `39` distinct mandatory integration identities: `34` PostgreSQL + `5` Redis; API `809 passed, 44 skipped, 83 warnings`; Web `210 passed` across `24` files; Mobile `228 passed` across `25` suites; runtime dependency parity `12/12`; Alembic head `0007_property_moderation`).
- **Preserved deferrals & release gates:** T-17 and T-22 recipient-scoped in-app Owner notifications remain deferred to **T-31** (`PENDING / NOT IMPLEMENTED`, release-blocking), along with all recorded hosted Neon migrations/grants (`DB-02`/`DB-06`/`DB-07`), T-15 hosted catalog reconciliation, six deferred spoken accessibility records (`T-14P` + `T-16M`), R2/Cloudinary/Geoapify/Brevo activation gates, DPDP review, and `AUTH_ENDPOINTS_ENABLED=false`.

## Listing moderation redesign (`feat/admin-hosts-ui`, 2026-12-28)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Scope.** `/admin/properties` on Web: status cards and tabs with counts, page filters, a review panel or drawer, photos, moderation and the Verified badge. `/admin/listings` redirects there. The generic parts of the Hosts page moved to shared files; its look and behaviour did not change. API: `owner_name` was added to the list and the detail (see below). No migration, grant, environment variable or dependency change.
- **Data.** Counts come from the `total` of the existing list route, one request per status, so they are not one snapshot. The submission line counts `property.submitted` audit entries per IST day, so a listing that was sent again counts again. The badge card covers only listings that students can see.
- **Limits.** The list route returns no photo, rent or locality, and filters by status only. Rows on the screen read the detail route for them, and the text and badge filters cover the loaded page only.
- **Owner name (deploy the API before or with Web).** `GET /admin/properties`, its detail and the moderation responses return `owner_name` through an outer join on the profile. It is `null` without a name, or when the name looks like contact details, by the rule of the audit log (Security and Access Document, 4.7). Web shows the name above a one-line email with a copy button; an older API without the field still works, with the email only.
- **Behaviour kept.** Every moderation and badge action, required notes, the version check, the conflict message, the separate internal note and the student preview. Closing a review does not cancel a decision that was already sent.
- **Local results.** API unit and security tests 1,540 passed, 8 skipped (they need a database); PostgreSQL T-22 3 and T-33 8 passed; ruff and mypy passed. Web unit tests 1,295 passed; Playwright W1–W5 14 of 14 passed, with the listing selectors changed in the owner and admin specs; lint, typecheck, formatting, environment tests and build passed. No sideways scrolling at 1440×900, 1366×768 or 390×844, empty and with a review open.

## Full Aadhaar numbers in listing decisions (`fix/listing-reason-id-guard`, 2026-12-29)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Problem.** The reason of a listing decision is stored in the append-only audit log and sent to the owner, but could hold a full 12-digit Aadhaar number. Host reviews and report decisions already refuse one.
- **API.** `notes`, `internal_note` and the badge `reason` now use the check of the host review, with the same `422 VALIDATION_ERROR`. The message never repeats the number. The host review itself did not change.
- **Web.** The review panel shows the warning of the Hosts page before it asks for a confirmation. The API check stays authoritative.
- **Limits.** The rule matches 12 digits, with a space or hyphen between the groups of four. A phone number written as `919832012345` is therefore refused too, as in a host review. Entries that are already stored do not change.
- **Follow-up.** Report decisions are guarded in the API, but the Reports page has no warning before sending.
- **Scope.** No migration, grant, audit action, environment variable or dependency change, so no new readiness prerequisite.
- **Local results.** API unit and security tests 1,662 passed, 8 skipped; ruff passed. `a0bb8a3` passed `mypy app` only: the full strict `mypy` of CI failed on three imports in its new test. The follow-up commit imports the services directly, and full strict `mypy` passes. Web `src/pages/admin` and `src/lib` 765 passed; typecheck, lint and formatting passed. Without the fix, the 9 new API refusal cases and the 3 new Web cases fail. PostgreSQL integration tests, the full Web suite, the build and Playwright were not run locally.
