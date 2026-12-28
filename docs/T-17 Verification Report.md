# DormioStay T-17 Verification Report — Admin Host Application Review and Approval

- **Ticket:** T-17 (Admin host review)
- **Branch:** `feat/t17-admin-host-review`
- **Base `main` revision:** `c56291c47d8a607d2b6ccb8485403e304c6d6b0b` (T-16M closed, PR #36 merged, post-merge CI #146 passed)
- **Status:** `T-17 INDEPENDENT ACCEPTANCE APPROVED — T-31 NOTIFICATION REQUIREMENT EXPLICITLY DEFERRED — READY FOR PUBLICATION AUTHORIZATION`
- **Public Authentication State:** `AUTH_ENDPOINTS_ENABLED=false` (preserved; `/api/v1/admin/hosts*` and `/api/v1/admin/documents*` remain hidden from OpenAPI and return `404` while disabled)

---

## 1. Authoritative Scope & Historical Reuse Classification

Per `docs/Feature Ticket List.md` (`T-17` vs `T-18`), `docs/Frontend Specification Document.md` (D1, D5, D6), `docs/Security and Access Document.md`, and `docs/Technical Architecture Document.md`:

| Component | Classification | Notes |
| --- | --- | --- |
| `0005_host_applications` schema, RLS & review trigger | Complete — reused unchanged | `host_applications` and `verification_documents` already enforce `FORCE ROW LEVEL SECURITY` with `_ADMIN` policies and `dormiostay_protect_host_application_review_columns`; single Alembic head `0005_host_applications` preserved with zero new migrations. |
| `users` & `user_sessions` RLS + `revoke_all_user_sessions` | Complete — reused unchanged | `0003_row_level_security.py` allows `_ADMIN` to update `users.status`; `revoke_all_user_sessions` in `session_repo.py` revokes active owner sessions under `system` RLS context. |
| `require_admin` (Web-only + MFA), `verify_csrf`, `reject_ambiguous_credentials` | Complete — reused unchanged | Mounted on `admin_hosts_router` at `/api/v1/admin` only when `AUTH_ENDPOINTS_ENABLED=true`. |
| `is_owner_approved` & `require_approved_owner` | Corrected in review | Approval requires an active Owner account and approved application. |
| Cloudflare R2 SigV4 signing (`apps/api/app/core/r2.py`) | Adapted | Added `create_presigned_get` (`PresignedGetResult`) reusing `_signing_key` and `r2_presign_expiry_seconds` (`300s`) with safe `response-cache-control`, `response-content-disposition=attachment`, and `response-content-type`. |
| Transactional email outbox & audit logging | Adapted | Added `build_host_application_decision_email` and `build_owner_account_status_email` in `email_service.py`, plus `queue_email_as_system`, `revoke_sessions_as_system`, and `restore_role` on `insert_audit_as_system` in `host_application_repo.py`. |
| Admin host review API (`/api/v1/admin/hosts*`, `/api/v1/admin/documents/{id}/link`) | Missing → Implemented | Added `admin_hosts.py`, Admin schemas in `schemas/host_application.py`, and repository/service operations. |
| Web Admin host review UI (`/admin/hosts`) | Missing → Implemented | Added `AdminHostsPage.tsx`, `admin-hosts-api.ts`, `AdminHostsPage.test.tsx`, `/admin/hosts` route in `router.tsx`, and nav link in `LayoutFrame.tsx`. |
| Owner Web & Mobile status trackers | Complete — reused unchanged | T-16 Web (`/owner/application`, `/owner/account`) and T-16M Mobile already consume `draft`, `submitted`, `needs_info`, `approved`, `rejected`, `review_notes`, and locked states without changes. |
| Property listings (`T-18`) & in-app notifications inbox (`T-31`) | Tracked dependencies | T-18 owns listing hiding on suspension. The owner-authorized T-31 notification deferral is recorded in Section 6. |

---

## 2. Admin Review API, Private Document Viewing & Lifecycle Security

- **Endpoints (`apps/api/app/api/v1/admin_hosts.py`):**
  - `GET /api/v1/admin/hosts?status=&page=&page_size=` — deterministic ordering (`updated_at DESC, id ASC`), bounded pagination (`page_size <= 50`), no `storage_key` or raw document exposure in list summaries.
  - `GET /api/v1/admin/hosts/{application_id}` — application detail and verification document metadata (`Cache-Control: no-store`).
  - `PATCH /api/v1/admin/hosts/{application_id}` — `approve`, `needs_info`, `reject` with `AdminHostApplicationDecisionRequest` (`extra="forbid"`, `review_notes >= 5` trimmed characters required for each decision, required `expected_updated_at` optimistic concurrency check returning `409 STALE_APPLICATION_STATE`).
  - `PATCH /api/v1/admin/hosts/owners/{owner_id}/status` — `suspend` (with required `reason >= 5` chars; revokes all active owner sessions via `revoke_sessions_as_system`) and `reactivate` (from `suspended` -> `active`).
  - `GET /api/v1/admin/documents/{document_id}/link` — requires a submitted or needs-info application, derives `storage_key` and `content_type` strictly from the authoritative record, signs a `300s` SigV4 GET URL (`response-cache-control=private, no-store, max-age=0`, `response-content-disposition=attachment`), and atomically writes `AuditLog` (`admin.verification_document.link_issued`) without logging the presigned URL or `storage_key`.
- **Presigned GET Limitation:** Per S3/R2 SigV4 semantics, an issued presigned GET URL remains valid until `expires_in` (`300s`) elapses and cannot be individually revoked once issued; short expiry and `no-store` headers bound exposure.
- **Concurrency & Atomicity:** `review_host_application` reads scalar `owner_id`, acquires `pg_advisory_xact_lock` on `host_application:{owner_id}` (matching Owner write lock order), and reloads `(HostApplication, User)` with `FOR UPDATE` + `execution_options(populate_existing=True)` so concurrent conflicting Admin decisions cannot both succeed (`[200, 409]` verified on real PostgreSQL). Application updates, `AuditLog` writes, session revocation, and `EmailOutbox` inserts execute in one transaction and roll back atomically on failure.

---

## 3. Incoming candidate evidence (Gemini)

Section 6 records the independent verification after corrections.

### 3.1 API (`apps/api`)

- `uv run --no-sync ruff check .` — `All checks passed!`
- `uv run --no-sync ruff format --check .` — `112 files already formatted`
- `uv run --no-sync mypy` (full scope: `app`, `scripts`, `tests`) — `Success: no issues found in 112 source files`
- `uv run --no-sync pytest -q` — **`788 passed, 38 skipped`** (782 baseline + 6 new unit/ASGI security tests in `tests/unit/test_t17_admin_hosts.py`; 37 baseline offline skips + 1 T-17 offline PostgreSQL skip).
- **Mandatory Disposable PostgreSQL Integration & CI Gate (`dormiostay_t03_test_t14p` as `dormiostay_app`):**
  - `uv run --no-sync pytest tests/integration/test_t17_admin_hosts_postgres.py -v --junitxml=/tmp/t17-pg-junit.xml` — **`1 passed`** (`test_t17_admin_review_rls_concurrency_and_lifecycle[asyncio]`).
  - `uv run --no-sync python scripts/check_t06_pg_junit.py --suite t17 /tmp/t17-pg-junit.xml` — **`T17_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`**.
  - Cumulative mandatory CI enforcement updated in `.github/workflows/ci.yml` and `apps/api/scripts/check_t06_pg_junit.py` to **13 gates** across **33 distinct mandatory integration identities**.

### 3.2 Web (`apps/web`)

- `npm run lint --workspace @dormiostay/web` (`eslint . --max-warnings 0`) — **PASS** (0 warnings)
- `npm run typecheck --workspace @dormiostay/web` (`tsc --noEmit`) — **PASS** (0 errors)
- `npm run test --workspace @dormiostay/web` (`vitest run`) — **`19 passed` test files, `182 passed` tests** (179 baseline + 3 new tests in `AdminHostsPage.test.tsx`)
- `npm run build --workspace @dormiostay/web` (`tsc --noEmit && vite build`) — **PASS** (existing Vite `>500 kB` chunk-size warning preserved)

### 3.3 Mobile & Repository Hygiene

- Mobile unchanged (`228/228` across `25` suites preserved from T-16M).
- `npm run format:check` (`prettier --check .`) and `git diff --check` — **PASS**.

---

## 4. Changed-File Manifest (19 Files)

### Modified (12)

- `.github/workflows/ci.yml`
- `apps/api/app/core/permissions.py`
- `apps/api/app/core/r2.py`
- `apps/api/app/db/repositories/host_application_repo.py`
- `apps/api/app/main.py`
- `apps/api/app/schemas/host_application.py`
- `apps/api/app/services/email_service.py`
- `apps/api/app/services/host_application_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/web/src/app/router.tsx`
- `apps/web/src/layouts/LayoutFrame.tsx`
- `docs/Operational Readiness Checklist.md`

### Added (7)

- `apps/api/app/api/v1/admin_hosts.py`
- `apps/api/tests/integration/test_t17_admin_hosts_postgres.py`
- `apps/api/tests/unit/test_t17_admin_hosts.py`
- `apps/web/src/lib/admin-hosts-api.ts`
- `apps/web/src/pages/admin/AdminHostsPage.tsx`
- `apps/web/src/pages/admin/AdminHostsPage.test.tsx`
- `docs/T-17 Verification Report.md`

The December 11 authorization updates the two documents already listed above. The final candidate contains 12 modified and 7 added files. The pre-existing untracked `Icon\r` Finder artifact is excluded.

---

## 5. Preserved Pre-Release Requirements & Known Limitations

- All 31 operational readiness IDs and statuses preserved (`DB-02`, `DB-06`, `DB-07`, `OPS-04`, `OPS-06`, `EMAIL-05`, `AUTH-02`).
- All 6 deferred spoken accessibility records (4 T-14P + 2 T-16M) remain pending and release-blocking.
- Hosted Neon `0005_host_applications` migration/grants, hosted Cloudflare R2 bucket privacy/CORS/presigned-GET/PUT verification, DPDP review, `AUTH_ENDPOINTS_ENABLED=false`, and disabled live email delivery remain preserved.
- No hosted R2 access, remote SQL, or live email delivery was performed.


## 6. Independent findings, corrections and acceptance

Remote main and the candidate branch base matched `c56291c47d8a607d2b6ccb8485403e304c6d6b0b`. The final manifest is in Section 4. The dated owner authorization below resolves the sole outstanding T-17 acceptance decision. Publication requires separate owner authorization. Final-revision remote CI remains pending.

- **Private documents.** All five routes use the shared live Admin dependency, Web cookie transport and session-bound MFA. Both PATCH actions use the session CSRF dependency. Disabled auth omits the entire router. Inspection of the Admin transaction dependency confirmed that it locks and revalidates the Admin session and account before setting transaction-local Admin identity. The original document lookup allowed access outside review. The corrected lookup joins and share-locks the application in submitted or needs-info state. The API accepts only the document UUID and derives the key and type from the record. The bucket and account come from server settings.
- **Issuance and signing.** The original audit described a file view; the recorded event now describes link issuance. Request-scoped transaction teardown could occur after response transmission. Function-scoped DB dependencies now commit before any success response is sent. A simulated commit failure returns HTTP 500 with no signed URL. The signer includes sorted, encoded response overrides for private no-store caching, attachment and the recorded content type in the canonical SigV4 GET, with region `auto`, service `s3`, signed host and a configured lifetime of 1–300 seconds. The link response is no-store. Audit metadata excludes the key, URL and contents. The browser keeps the link in memory for explicit user-initiated download through a no-referrer, isolated link. Hosted R2 behavior remains pending. A previously issued capability can remain usable until expiry even if the application closes or the Admin signs out.
- **Approval and reasons.** The documented machine-checkable prerequisites are a submitted application from an active Owner and at least one non-rejected confirmation from the T-16 upload flow. The Admin reviews its adequacy. No specified prerequisite calls for a particular pair of document types, a separate verified flag or proof of an actual file open. The UI now applies the same document condition. The candidate allowed a stale client to omit the version and an approval to omit the audit reason. All decisions now require the version reviewed and a trimmed reason. The server supplies the actor and review timestamp, rejects extra fields and self-review, and applies the existing text-field Aadhaar exclusion to review and account reasons before they enter audit or email. A resubmission rejected the earlier version with HTTP 409.
- **Concurrency and lifecycle.** Suspension and review previously took different locks. Both now take the same Owner application lock before changing state; the user row lock serializes suspension and login. Locked reads refresh ORM state. The approval helper now joins the current active Owner account. A restricted PostgreSQL regression preloaded the active Owner in another transaction, observed its approval attempt waiting in PostgreSQL, then saw `OWNER_NOT_ACTIVE` after suspension committed. The application remained submitted. Competing approve/reject requests yielded one success and one conflict. Suspension revoked the live session, disabled approval capability and rejected its credential. Reactivation left revoked sessions unusable; duplicate reactivation conflicted. The existing T-06 PostgreSQL login tests cover both user-lock orderings with suspension. The Admin target query accepts only Owners, with active → suspended and suspended → active transitions.
- **Atomicity and RLS.** State changes, revocation, audit and outbox use one transaction. Failure paths roll back before propagating the original operation error, avoiding a restoration query on an aborted transaction. On success the helper restores the authenticated transaction-local identity. The restricted test verified rolled-back suspension and outbox state independently and matched committed moderation outbox counts to audited decisions, excluding the separate T-16 submission receipts. Existing forced RLS and protected-column trigger from 0005 remain in force. No migration or new grant was needed on the disposable fixture.
- **Web.** The original page could navigate to a late signed URL, report success after a blocked popup, or repopulate a private cache after unmount. Requests now consume cancellation signals, query keys include the Admin identity, and closing the drawer or replacing the page invalidates the outstanding action. The UI suppresses stale detail after query failure, pins the confirmed decision to the version presented, guards duplicate writes synchronously, and refreshes detail and queue after conflicts. Consequential actions use a keyboard-accessible confirmation dialog. A regression closed the drawer with Escape during issuance, checked focus recovery and discarded the late URL. A transport test exercised the real same-origin API client for both PATCH operations and inspected serialized JSON and CSRF headers. Existing Owner Web and Mobile trackers consume the same statuses and review notes.
- **CI and release dependencies.** T-17 initially omitted T-16’s checks for nested or contradictory JUnit structures. The corrected checker rejects malformed, missing, duplicate, skipped, failed, errored and unexpected execution records. CI applies the existing migration and grants before the new test and checker. The final test uses the actual application engine and verifies the effective disposable database and restricted runtime role before writes. No public startup migration or grant runs. T-15 hosted catalog HTTP 500, hosted Neon 0005/grants, R2, content safety, private retention and orphan cleanup, DPDP, disabled hosted auth/live email, and all six accessibility records remain open as applicable. The property visibility effect belongs to T-18; recipient-scoped inbox delivery belongs to T-31. Only application status/feedback and transactional email enqueue are implemented here.

### Independent verification

- Local restricted PostgreSQL on `dormiostay_t03_test_t14p` as `dormiostay_app`: 1 passed; `T17_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`. Aggregate CI configuration has 13 gates and 33 distinct identities. Other mandatory suites retain their prior evidence.
- Focused API: 7 passed. Full API: 789 passed, 38 offline skips and 74 warnings. Ruff lint and format passed; complete configured `uv run --no-sync mypy` covered 112 files.
- Focused Web: 5 passed. Full Web: 184 passed in 19 files; lint, typecheck and production build passed. Vite reported the existing chunk-size warning. Root Prettier passed.
- Mobile was unchanged; retained T-16M evidence is 228 passed in 25 suites. Alembic reported one head, `0005_host_applications`. The index remained empty.

### Owner-authorized T-31 notification deferral

On December 11, 2026, project owner Manish Kumar Baitha explicitly authorized deferring T-17’s recipient-scoped in-app Owner notification to **T-31**, which owns the shared notification service and host decision events. Status: **PENDING / NOT IMPLEMENTED**. Delivery remains mandatory for T-31 completion and before public production release. T-17 schedules transactional email through the outbox and displays application status and review notes. The in-app notification remains a separate outstanding acceptance requirement.

- For each committed approval (`approved`), rejection (`rejected`), or request for more information (`needs_info`), deliver one notification to the Owner of the reviewed application. Create it atomically with the decision or reliably process a durable event after commit. Verify rollback produces no notification and retries produce neither duplicate notifications nor duplicate decision emails.
- Verify recipient isolation through RLS and the shared list, unread-count and mark-read APIs. Only the intended Owner may see, count or mark the notification as read.
- T-31 provides the Web notification bell, unread count, notifications page and mark-read action. T-31M integrates the same APIs into the Android and iOS Owner inbox from Overview or Account. Verify consistent read state across Web and Mobile, including when push is unavailable or permission is denied.

The completed independent review and recorded verification support T-17 acceptance with this deferral. Publication authorization and final-revision CI remain pending.

## 7. Host applications redesign (`feat/admin-hosts-ui`, 2026-12-28)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Scope.** `/admin/hosts` only: status cards and tabs with counts, a page filter, a review panel or drawer, document previews with zoom, decisions and account status. No API, migration, grant, environment variable or dependency change.
- **Data.** Counts come from the `total` of the existing list route, one request per status, so they are not one snapshot. The submission line counts `host_application.submitted` audit entries per IST day, so an application that was sent again counts again. The list returns only a document count, and the API returns no count per city, photo, linked listing, review deadline, separate internal note or search, so the page shows none of them.
- **Security.** Links are still accepted only from the private storage host, held in memory and dropped at expiry or on closing. Image previews need the storage origin in the report-only `img-src` (`render.yaml`). The phone is masked on screen.
- **Changed behaviour.** Closing a review no longer cancels a decision that was already sent; its result is shown above the list. Full Aadhaar numbers in a reason are refused before sending, with the same rule as the API.
- **Defects found in the browser and fixed.** Keyboard focus was lost after closing the zoom and after pressing View document.
- **Local results.** Web unit tests 1,295 passed; Playwright W1–W5 14 of 14 passed, with one button name changed in the owner spec (`View document` is now `View file`); lint, typecheck, formatting, environment tests and build passed. No sideways scrolling at 1440×900, 1366×768, 1024×768 or 390×844, empty and with a review open.
