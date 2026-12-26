# DormioStay T-16 Verification Report — Host Application and Private Verification Documents

- **Ticket:** T-16 (Host application and private verification documents)
- **Branch:** `feat/t16-host-applications`
- **Base `main` revision:** `d84fa60b8ca682f171b3edc9eb1549796f2c1a15`
- **Status:** `T-16 INDEPENDENT REVIEW APPROVED — READY FOR PUBLICATION AUTHORIZATION`
- **Public Authentication State:** `AUTH_ENDPOINTS_ENABLED=false` (preserved; `/api/v1/owner/*` routes remain hidden from OpenAPI and return `404` while disabled)

---

## 1. Authoritative Scope & Historical Reuse Classification

Per `docs/Feature Ticket List.md` (`T-16` vs `T-17`), `docs/Frontend Specification Document.md` (D5 Cloudflare R2, D6 Brevo), and `docs/Security and Access Document.md` (§3.1, §4.3):

| Component | Classification | Notes |
| --- | --- | --- |
| `host_applications` & `verification_documents` schema + RLS | Missing → Implemented | Added linear migration `0005_host_applications.py` (single Alembic head) with `FORCE ROW LEVEL SECURITY`, owner/admin/system policies, and trigger `dormiostay_protect_host_application_review_columns`. |
| `is_owner_approved` & `require_approved_owner` | Adapted | Updated `is_owner_approved` in `apps/api/app/core/permissions.py` from fail-closed stub to query `host_applications` (`status = 'approved'`). |
| `owner_application_status` in `GET /api/v1/users/me/profile` | Adapted | Updated `profile_service.py` & `schemas/profile.py` to return real `host_applications.status` (`draft`, `submitted`, `needs_info`, `approved`, `rejected`) or `not_available` when no application row exists yet. |
| Cloudflare R2 SigV4 presigning & upload confirmation | Missing → Implemented | Added pure-Python SigV4 presigned PUT (`300s` expiry, random `host-applications/{owner_id}/{uuid}.{ext}` key) and HMAC-bound `upload_token` in `apps/api/app/core/r2.py`. |
| Owner application & document API (`/api/v1/owner/*`) | Missing → Implemented | Added `GET /application`, `POST /application`, `POST /documents/presign`, `POST /documents` under `require_role("owner")` + `verify_csrf` + `reject_ambiguous_credentials`, mounted only when `AUTH_ENDPOINTS_ENABLED=true`. |
| Transactional submission email & audit logging | Reused | Reused `email_service.queue_email` (`email_outbox`) and `AuditLog` under `system` RLS context inside the same transaction. |
| Web Owner Application UI (`/owner/application`) | Missing → Implemented | Added `HostApplicationPage.tsx`, `host-application-api.ts`, `/owner/account` status link, and `LayoutFrame.tsx` nav link. |
| Admin host review UI & endpoints (`GET/PATCH /admin/hosts`, `GET /admin/documents/{id}/link`) | Out of scope (T-17) | Deferred to T-17 per `docs/Feature Ticket List.md`; T-16 supplies the owner application and document metadata tables. |
| Native Mobile host application UI | Out of scope (T-16M) | Deferred to T-16M; only widened `OwnerApplicationStatus` union in `apps/mobile/src/lib/profile-api.ts`. |

---

## 2. Implementation-agent checkpoint evidence (before independent corrections)

### 2.1 Backend (`apps/api`)

- **Lint & Format:**
  - `uv run --no-sync ruff check .` — `All checks passed!`
  - `uv run --no-sync ruff format --check .` — `109 files already formatted`
- **Typecheck (complete CI scope: `app`, `scripts`, `tests`):**
  - `uv run --no-sync mypy` — `Success: no issues found in 109 source files`
- **Offline Unit & Security Suite:**
  - `uv run --no-sync pytest -q` — **`780 passed, 37 skipped`** (774 baseline + 6 tests in `tests/unit/test_t16_host_applications.py`; 36 baseline offline skips + 1 T-16 PostgreSQL integration skip).
- **Real Disposable PostgreSQL Integration & CI Gate (`dormiostay_t03_test_t14p` as `dormiostay_app`):**
  - `alembic upgrade 0005_host_applications` + least-privilege grants (`SELECT, INSERT, UPDATE` on `host_applications`; `SELECT, INSERT` on `verification_documents`).
  - `pytest tests/integration/test_t16_host_applications_postgres.py -v --junitxml=/tmp/t16_pg_junit.xml` — **`1 passed`** (`test_t16_host_application_rls_concurrency_and_audit[asyncio]`).
  - `python scripts/check_t06_pg_junit.py --suite t16 /tmp/t16_pg_junit.xml` — **`T16_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`**.
  - Cumulative mandatory CI enforcement updated in `.github/workflows/ci.yml` and `check_t06_pg_junit.py` to **12 gates** across **32 distinct mandatory integration identities**.

### 2.2 Web (`apps/web`)

- `npm run lint --workspace @dormiostay/web` (`eslint . --max-warnings 0`) — passed (0 warnings).
- `npm run typecheck --workspace @dormiostay/web` (`tsc --noEmit`) — passed.
- `npm run test --workspace @dormiostay/web` (`vitest run`) — **`18 passed` test files, `178 passed` tests** (174 baseline + 4 new tests in `HostApplicationPage.test.tsx`).
- `npm run build --workspace @dormiostay/web` (`tsc --noEmit && vite build`) — passed (existing Vite `>500 kB` chunk-size warning preserved).

### 2.3 Mobile (`apps/mobile`)

- `npm run lint:mobile` (`eslint . --max-warnings 0`) — passed (0 warnings).
- `npm run typecheck:mobile` (`tsc --noEmit`) — passed.
- `npm run test:mobile` (`jest --runInBand`) — **`24 passed` test suites, `213 passed` tests**.

### 2.4 Formatting & Git Hygiene

- `npm run format:check` (`prettier --check .`) — `All matched files use Prettier code style!`
- `git diff --check` — exited 0.

---

## 3. Final changed-file manifest (29 files, 17 modified and 12 new)

### Modified (17)

- `.github/workflows/ci.yml`
- `apps/api/app/core/config.py`
- `apps/api/app/core/permissions.py`
- `apps/api/app/db/models/__init__.py`
- `apps/api/app/main.py`
- `apps/api/app/schemas/profile.py`
- `apps/api/app/services/profile_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/tests/security/test_permissions.py`
- `apps/api/tests/unit/test_models.py`
- `apps/mobile/src/lib/profile-api.ts`
- `apps/web/src/app/router.tsx`
- `apps/web/src/components/profile/ProfileSections.tsx`
- `apps/web/src/layouts/LayoutFrame.tsx`
- `apps/web/src/lib/profile-api.ts`
- `apps/web/src/pages/profile/ProfilePages.test.tsx`

- `docs/Operational Readiness Checklist.md`

### New (12)

- `apps/api/alembic/versions/0005_host_applications.py`
- `apps/api/app/api/v1/owner.py`
- `apps/api/app/core/r2.py`
- `apps/api/app/db/repositories/host_application_repo.py`
- `apps/api/app/schemas/host_application.py`
- `apps/api/app/services/host_application_service.py`
- `apps/api/tests/integration/test_t16_host_applications_postgres.py`
- `apps/api/tests/unit/test_t16_host_applications.py`
- `apps/web/src/lib/host-application-api.ts`
- `apps/web/src/pages/owner/HostApplicationPage.test.tsx`
- `apps/web/src/pages/owner/HostApplicationPage.tsx`
- `docs/T-16 Verification Report.md`

---

## 4. Deployment Prerequisites & Preserved Gates

- **Remote DB prerequisites:** Applying `0005_host_applications` and granting `dormiostay_app` (`SELECT, INSERT, UPDATE` on `host_applications`; `SELECT, INSERT` on `verification_documents`) on Neon staging/production require separate owner authorization (`DB-02`, `DB-06`, `DB-07` remain preserved; no remote SQL executed).
- **R2 configuration:** `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, and `R2_BUCKET_PRIVATE` must be configured server-side before live document presigning; endpoints fail closed (`503 STORAGE_UNAVAILABLE`) when unconfigured.
- **Preserved gates:** All 31 operational readiness IDs, all 4 deferred T-14P TalkBack/VoiceOver accessibility records, DPDP requirements, `AUTH_ENDPOINTS_ENABLED=false`, and deferred premium UI refinement remain preserved.

---

## 5. Implementation-agent corrections at the interrupted checkpoint

No partial edits from Astra were present on disk; the implementation agent reported the following changes to its 28-file candidate. Section 6 records the independent results.

1. **Private Document Storage Verification (`apps/api/app/core/r2.py`, `host_application_service.py`):**
   - *Finding:* `confirm_document` previously trusted the HMAC `upload_token` without verifying the uploaded object in private R2 storage.
   - *Correction:* Added `verify_r2_object` (SigV4 signed `GET` with `Range: bytes=0-15`), rejecting missing/un-uploaded objects (`400 DOCUMENT_NOT_UPLOADED`), size mismatches or >5 MB objects (`422 INVALID_DOCUMENT_CONTENT`), MIME mismatches, and spoofed magic bytes (`%PDF-`, JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`). Confirmed keys cannot be replayed (`409 DUPLICATE_DOCUMENT`), and locked applications cannot confirm new uploads (`409 APPLICATION_LOCKED`).
2. **Initial `INSERT` RLS & Trigger Protections (`0005_host_applications.py`):**
   - *Finding:* `BEFORE UPDATE` trigger protected updates, but initial `INSERT` left `status` and review columns insufficiently restricted.
   - *Correction:* Extended `dormiostay_protect_host_application_review_columns` to `BEFORE INSERT OR UPDATE` (requiring `status='draft'`, `owner_id = dormiostay_current_user_id()`, and `NULL` `submitted_at`/`review_notes`/`reviewed_by`/`reviewed_at` for non-admin/non-system inserts), tightened `host_applications_insert`, and tightened `verification_documents_insert` to require `status='uploaded'` and an editable (`draft`/`needs_info`/`rejected`) application owned by the caller.
3. **Transaction-Local Identity Restoration & Exception Masking (`host_application_repo.py`, `host_application_service.py`):**
   - *Finding:* `finally:` blocks calling `set_session_identity` after an exception inside `system` context would hit PostgreSQL `InFailedSQLTransactionError` and mask the original DB exception.
   - *Correction:* Removed `finally:` restoration so `("owner", actor_id)` is restored only on success; on failure, the original exception propagates unmasked and the enclosing transaction rolls back cleanly.
4. **CI Migration Sequencing (`.github/workflows/ci.yml`):**
   - *Finding:* `profile_service.get_own_profile` queries `host_applications` for owners, so running `0005_host_applications` after T-14P in CI would fail Step 13 (`UndefinedTableError`).
   - *Correction:* Placed `alembic upgrade 0005_host_applications` and least-privilege `host_applications` / `verification_documents` grants immediately after Step 12 (T-13) and before Step 13 (T-14P).
5. **Regression Evidence:**
   - `test_verify_r2_object_checks_existence_size_mime_and_magic_bytes[asyncio]` passed with `httpx.MockTransport` covering 404, size mismatch, MIME mismatch, magic-byte spoofing, and valid PDF.
   - `test_t16_host_application_rls_concurrency_and_audit[asyncio]` passed against `dormiostay_t03_test_t14p` as `dormiostay_app` (`T16_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`), verifying initial `INSERT` rejections, un-uploaded confirm rejection (`400 DOCUMENT_NOT_UPLOADED`), locked-application document insert rejection, concurrency, audit, and outbox atomicity.

## 6. Independent review of the final working tree

The branch and remote main resolve to `d84fa60b8ca682f171b3edc9eb1549796f2c1a15`. The recorded successful GitHub run is for that base. The T-16 candidate is an unpublished working tree. [Base CI run 48709439085](https://github.com/manishkr6/dormiostay/actions/runs/48709439085)

### Acceptance and storage guarantees

| Ticket requirement | Final candidate and evidence |
| --- | --- |
| Private bucket, expiring document links, unpredictable keys | The API issues a PUT for a random UUID key under the authenticated owner's prefix. Defaults to 300 seconds and caps expiry at 300 seconds. Status and document-list responses omit the storage key, token and URLs. Verification GET is server-only. Bucket access configuration and CORS require separately authorized hosted verification. |
| Reject wrong file type or size before authorization | Presign schema admits only PDF, JPEG and PNG with a declared size of 1 through 5,242,880 bytes. Web validates the chosen file; SigV4 signs content length and MIME. Confirmation independently checks stored length, MIME and prefix. Focused API and Web tests passed. |
| Owner sees only their own application and documents through RLS | Two authenticated owners and a tenant exercised the ASGI API using the restricted runtime role on real PostgreSQL. The second owner saw no application and zero rows belonging to the first. The catalog showed forced RLS on both tables. Cross-owner application association and cross-owner storage keys failed with SQLSTATE 42501. |
| Owner workflow and approval | Verified owners can save, confirm documents, submit and resubmit. Submitted and approved applications are locked. An unverified owner's write failed before presigning. The Web tracker covers draft, submitted, needs-info, approved and rejected. The approval dependency derives its answer from the stored status. Property endpoints and Admin decisions remain assigned to later tickets. |

**Overwrite finding and correction.** The checkpoint signed only Content-Type and Host. Its database uniqueness check had no effect on reuse of the original PUT. Every new PUT signs `content-length;content-type;host;if-none-match`, with `If-None-Match: *`. The browser supplies the condition and a sized File. Storage commits the first write atomically while the key is absent. The API verifies and persists that same key. No owner operation grants a delete, issues another URL for an existing key or permits replacement of document metadata. A later correction gets a fresh key. The confirmation-token signing domain changed to invalidate tokens from the earlier signing scheme. Privileged bucket deletion, lifecycle rules and other service credentials are separate operational controls. [Cloudflare R2 conditional operations](https://developers.cloudflare.com/r2/api/s3/api/)

The local signer test reconstructs SigV4 from wire headers and checks byte-length binding, first-write success, precondition failure and signature rejection for missing or altered conditions. The database journey uses a local conditional storage transport with synthetic bytes. It exercises the production verification reader and checks that reusing the issued PUT after successful confirmation and again after submission returns 412 and preserves the original bytes. These checks establish the client/server contract under the documented storage semantics. Hosted R2 was outside this review.

**Confirmation finding and correction.** The checkpoint buffered the response and accepted incomplete or malformed range evidence. The final GET carries SigV4 in Authorization and signs `Range: bytes=0-15`. It requires a 206 with the exact start, end and total for the authorized size, identity encoding, matching MIME and the complete expected prefix. Reading is bounded to the prefix and a ten-second deadline. A 404 means missing content. Provider denial, timeout and unexpected status fail closed. Verification precedes the database insert. HMAC confirmation binds owner, key, type, size, MIME and expiry. Malformed and altered tokens fail safely; expiry is checked again after waiting for validation. The server uses the HTTP transport directly to avoid emitting private object paths via the client request logger. The configured Sentry event allowlist excludes bodies, headers and breadcrumbs.

**Privacy boundary.** The verifier checks a format signature. It cannot establish complete PDF/image validity, detect malware, read printed numbers, or establish that an uploaded image is masked. The form requests masked proof, warns before upload, and filters common full-number text patterns. Phone validation accepts international Indian phone numbers. Audit snapshots omit legal and business names. Private retention, orphan cleanup, response to unmasked uploads, published notice and DPDP review remain hosted/release prerequisites. The ticket and PRD request minimisation. Neither specifies an OCR or malware service. No real identity document was used.

### Database, Web and CI corrections

- The installed migration rejects initial self-approval and review metadata injection. The previous update policy also prevented edits that retained `needs_info`. The final trigger and update policy allow that save and guard review columns, submitted timestamps and submission with a usable document. The owner document insert policy checks the editable parent under a row lock and enforces the owner's storage-key namespace. The runtime has no document UPDATE grant or UPDATE policy. Locked inserts, relationship/metadata updates, and direct submission of a document-free draft were denied.
- The transaction-level owner lock serializes confirmation and submission. In the controlled test, confirmation paused inside storage verification while one duplicate confirmation and one submission reached the lock. Bounded tasks observed exactly three lock calls, one storage check for that key, one successful confirmation, one 409 and a submission containing both committed documents. Independent reads counted two documents, one submission audit and one queued email before resubmission.
- Fault injection at the real audit and outbox INSERT statements reached each operation once. Both propagated the original database SQLSTATE 22012. Fresh transactions found the draft intact and zero submission audit/outbox rows after each failure. The pinned connection lost its system role and user ID on rollback. A successful needs-info save restored the owner identity before commit and cleared it on commit. The submission email includes a status link and a text alternative. Delivery was not exercised.
- All three writes now require verified email in addition to the existing session, role, exact-Origin and CSRF dependencies. The Web client uses same-origin JSON writes with the session and CSRF token. The direct PUT omits credentials, blocks redirects and sends only the upload headers. The form and query cache are keyed to the owner, and unmount aborts the upload sequence. A failed load offers retry. A failed PUT preserved the draft, issued no confirmation and succeeded on retry with a fresh URL. The changed form has labelled controls, keyboard focus indication on file selection, an accessible current step and announced errors/loading. This was source and DOM-level verification.
- The CI migration and grants precede the T-14P profile test. The new T-16 checker initially omitted the structural JUnit checks used by T-15. The final checker rejected missing/duplicate identities, skips, failures, errors, nested cases, contradictory totals, missing opt-in, missing target and an incorrect runtime user. The local JUnit set contained 12 passing suites and 32 distinct mandatory identities. A scan of Python test definitions found no duplicate test names within a scope.
- At revision `0004_admin_mfa`, the restricted local runtime started with auth disabled and no host applications table. FastAPI lifespan, `/healthz` and `/readyz` succeeded, the owner endpoint returned 404 and OpenAPI omitted it. The same disposable database was then upgraded through the final 0005 migration for T-14P and T-16 verification. Single Alembic head verified.

### Independent commands and results

Executed under `apps/api` with the installed Python 3.12 environment and workspace-local cache:

```sh
uv run --no-sync pytest -q tests/unit/test_t16_host_applications.py
uv run --no-sync ruff check .
uv run --no-sync ruff format --check .
uv run --no-sync mypy
uv run --no-sync pytest
uv run --no-sync alembic heads
```

Focused tests **8 passed**. Ruff passed across 109 files; exact mypy covered app, scripts and tests, **109 files, zero issues**. The full offline suite returned **782 passed, 37 skipped**. Offline integration skips are separate from mandatory real-service execution. Alembic reported only `0005_host_applications`.

The integration runs used the migration grants and test/checker commands in `.github/workflows/ci.yml`, with JUnit output under `apps/api/.pytest_cache/t16/`. PostgreSQL 16 ran on loopback port 15432, with distinct migration and restricted runtime connections. The Redis test requires port 6379 and database 15. An initial run pointed to an alternate port and the target guard rejected it; the designated isolated service passed. The final migration, profile and T-16 commands were:

```sh
uv run --no-sync alembic upgrade 0005_host_applications
uv run --no-sync pytest tests/integration/test_t14p_profile_postgres.py -v --junitxml=.pytest_cache/t16/t14p-pg-junit.xml
uv run --no-sync python scripts/check_t06_pg_junit.py --suite t14p .pytest_cache/t16/t14p-pg-junit.xml
uv run --no-sync pytest tests/integration/test_t16_host_applications_postgres.py -v --junitxml=.pytest_cache/t16/t16-pg-junit.xml
uv run --no-sync python scripts/check_t06_pg_junit.py --suite t16 .pytest_cache/t16/t16-pg-junit.xml
```

| Enforced suites | Observed mandatory identities |
| --- | --- |
| PostgreSQL T-06 / T-07 / T-08 / T-09 / T-10 / T-11 | 7 / 1 / 1 / 3 / 3 / 3 |
| PostgreSQL T-12 / T-13 / T-14P / T-15 / T-16 | 4 / 3 / 1 / 1 / 1 |
| Redis T-08 | 4 |

Web verification from repository root:

```sh
npm run test --workspace @dormiostay/web -- src/pages/owner/HostApplicationPage.test.tsx
npm run lint
npm run typecheck
npm test
npm run build
npm run format:check
git diff --check
```

The focused Web suite passed **5/5** and the complete suite passed **179/179 across 18 files**. Typecheck, lint and production build passed. Vite emitted the existing chunk-size warning. Mobile's type-union change was already covered by the checkpoint's **213/213 across 24 suites**, lint and typecheck. The independent corrections changed no Mobile files.

### Publication boundary and hygiene

Section 3 lists the final candidate paths. The unrelated untracked Finder `Icon\r` is outside the manifest. The index is empty. Local caches and generated verification evidence are ignored. No dependency or hosting changes were made. Readiness retains all 31 IDs and statuses, the four deferred T-14P reader records, and the DPDP requirements. DB-02/06/07, AUTH-02/09, EMAIL-05 and OPS-04/06 cover the outstanding hosted prerequisites. Public authentication remains disabled. Publication authorization, PR CI, merge, post-merge CI and applicable staging checks remain pending.

---

## 7. Follow-up: strict Owner onboarding lock (Web and Mobile, 2026-12-24)

- **Branch:** `feat/post-verify-owner-onboarding` (renamed from `feat/web-post-verify-onboarding`)
- **Base revision:** `1cd8d91237145a5eccdeb645114174f8184eeb6b`
- **Status:** implemented and self-reviewed; independent review, PR CI, merge, post-merge CI and deployment are **PENDING**.
- **Scope:** client navigation for T-16 and T-16M. No API, migration, grant, configuration, secret or dependency change.

An earlier version on this branch only hid menu links before approval. The owner replaced that requirement with a strict lock before anything was committed. The rules are in `docs/Frontend Specification Document.md`, B1, "Owner onboarding lock".

### Criteria, source and tests

| Criterion | Source | Test |
| --- | --- | --- |
| Every status except `approved` is held on `/owner/application`; other routes redirect with replace | Web `lib/owner-lock.ts`, `components/auth/OwnerOnboardingGate.tsx`; Mobile `lib/owner-stage.ts`, `hooks/use-owner-lock.ts`, `components/owner/OwnerOnboardingGate.tsx` | Web `app/owner-lock.test.tsx`; Mobile `owner-onboarding.test.tsx` |
| Locked screen has no navigation, only Sign out, policies and support | Web `layouts/OwnerLockedShell.tsx`; Mobile `components/owner/OwnerLockedHeader.tsx`, `app/owner/_layout.tsx` | Same |
| No flash for approved Owners; a failed status read opens nothing and can be retried | Both gates | Same |
| Check approval status unlocks without a new sign-in | Web `pages/owner/HostApplicationPage.tsx`; Mobile `app/owner/application.tsx` | Same |
| Withdrawn approval locks the Owner again | Web gate | Web `OwnerVisitsPage.test.tsx` |
| Next step after email verification, including a possible account mismatch | Web `pages/auth/AuthPages.tsx`, `components/auth/VerifyEmailView.tsx`; Mobile `app/auth/verify-email.tsx` | Web `VerifyEmailPage.test.tsx`; Mobile `verify-email-next-step.test.tsx` |
| Save and Request a visit hidden for Owners | Web `PropertyDetailPage.tsx`, `PropertyDetailSections.tsx`; Mobile `app/properties/[slug].tsx`, `saved-properties-context.tsx` | Web `TenantVisits.test.tsx`; Mobile `property-detail-screen.test.tsx`, `saved-properties.test.tsx` |
| Guests, Tenants and unverified Owners keep their flows | Both gates | Web `app/owner-lock.test.tsx`; Mobile `owner-onboarding.test.tsx` |

### Automated results (local, 2026-12-24)

| Check | Web | Mobile |
| --- | --- | --- |
| Unit tests | **1,011 passed** | **1,391 passed** |
| Typecheck, lint, format | Passed | Passed |
| Production build | Passed (temporary folder) | Not run |

With all checks running in parallel, one Web test (`TenantVisits.test.tsx`) and one Mobile suite (search results) hit 5-second timeouts. Both passed when rerun with less load.

### Manual and pending checks

- **Manual Web check on `http://127.0.0.1:5173`:** **PASS**, reported by the owner on 2026-12-24: redirects stayed locked to `/owner/application`; Save draft, Check approval status and Sign out worked; no footer link bounced back.
- **Playwright:** left to PR CI. The local harness accepts only its own empty database on port 5433, which the development database was using. Running the specs against the development stack instead would create accounts there and queue real email.
- **Not run:** Mobile production build, Maestro (the local `.expo` flows may need changes for the strict lock), simulators and physical devices (Android Back, iOS back swipe, large text, VoiceOver, TalkBack).

### Known behaviour

- A locked Owner who opens a public page directly can see it briefly while the session is checked. Public pages hold no private data.
- Unverified Owners can still browse public pages.

## 8. Host application redesign and current location (follow-up, 2026-12-24)

- **Branch:** `feat/owner-application-ui-polish`
- **Base revision:** `19d788f` (merge of PR #75)
- **Status:** merged to `main` via PR #76 (`a14aab6`, 2026-12-24). PR CI and post-merge CI (`51586141118`) passed all 7 jobs, and both Render deployments succeeded (API `8820566245`, Web `8820566190`). Hosted checks that need sign-in are **PENDING**.
- **Scope:** `/owner/application` on Web and Native, one new read-only API route, seed coordinates, one hosted header and the Privacy Policy. No migration, grant, secret, configuration variable or dependency change. The owner lock, its redirects and the host application API contract are unchanged.

### Criteria, source and tests

| Criterion | Source | Test |
| --- | --- | --- |
| Redesigned screen: locked header with only the brand and Sign out, two numbered steps, full-width location card under the address, readiness and actions once at the end, tracker `Draft` → `In review` → `Approved`, plain-language privacy note and a guide to masking an Aadhaar number | Web `components/owner/host-application/` (`StepCard`, `LocalityField`, `LocationCard`, `DocumentsCard`, `ReadinessPanel`), `layouts/OwnerLockedShell.tsx`, `pages/owner/HostApplicationPage.tsx`; Mobile `components/owner/host-application/` (the same parts, with `ReadinessCard`), `components/host-application-section.tsx`, `components/owner/OwnerLockedHeader.tsx` | Web `HostApplicationRedesign.test.tsx`; Mobile `host-application-redesign.test.tsx`; the lock tests of section 7 |
| Contact phone drops letters when typed or pasted, needs at least 10 digits, and needs `+91` when it has 12 | `lib/contact-phone.ts` on both clients | Same |
| Red `*` only on the three fields that the API requires; every counter comes from the same items (`X of 4 ready`); a document that the reviewer turned down does not count | Web `HostApplicationPage.tsx`; Mobile `host-application-section.tsx` | Same |
| Locality / City is optional and searchable, and saves only the `city_location_id` of a listed locality; other text blocks saving | `LocalityField.tsx` on both clients | Same |
| `GET /api/v1/geo/reverse`: any signed-in active account, including an Owner who is not approved; 20 requests a minute for each user, 10 without Redis; coordinates checked for range; neither coordinates nor addresses in application logs | `api/v1/geo.py`, `core/rate_limit.py`, `core/request_id.py`, `schemas/geo.py` | `test_geo_reverse.py`, `test_t45_route_matrix.py`, `test_t45_security_postgres.py` |
| Current location: one retry after the server's 3-second provider timeout; a position less accurate than 1 km fills in only the locality; a failure or a place outside our area keeps what was typed; Undo keeps an address edited by hand | `hooks/use-locality-detection.ts`, `lib/geo-api.ts`, `lib/nearest-locality.ts` on both clients | The two redesign tests |
| Coordinates for the eight Sikkim localities; saved coordinates are never replaced | `scripts/seed_locations.py` | `test_t15_master_data_postgres.py`, `test_geo_reverse.py` |
| `Permissions-Policy: geolocation=(self)` | `render.yaml`, `docs/deployment-and-environments.md` | Web `config/web-security.test.ts` |
| Privacy Policy `2026-12-25-draft` states where a position goes | `apps/legal-content.ts`, `core/policies.py` | `test_t44_policy_acceptances.py`; Web `LegalPage.test.tsx`; Mobile `t44m-legal.test.tsx` |

At this merge, Native showed "Use current location" but had no location module, so it asked the Owner to type. Section 9 adds it.

### Automated results (local, 2026-12-24)

| Check | API | Web | Mobile |
| --- | --- | --- | --- |
| Unit tests | **1,425 passed**, 8 skipped (they need a disposable PostgreSQL) | **1,054 passed** | **1,420 passed** (full run, before a last spacing change and the policy text); **164 passed** (affected suites, final code) |
| Typecheck and lint | Passed | Passed | Passed |
| Production build | Not applicable | Passed (temporary folder) | Not run |

The format check from the repository root passed. It does not cover `docs/`, which `.prettierignore` excludes. The database tests affected by the seed and the new route passed earlier (11) on a disposable PostgreSQL container, which was then removed.

### Pending

- **PR CI (DONE):** Playwright W1–W5, the real Redis steps and the disposable database steps passed.
- **Deployment (DONE):** the API and Web were deployed together from `a14aab6`. The hosted site sends `geolocation=(self)` and shows Privacy Policy `2026-12-25-draft`. `/geo/reverse` answers `404` while `AUTH_ENDPOINTS_ENABLED=false`.
- **Hosted seed (needs owner approval):** Tadong, Deorali and Sichey (Lower Sichey) are approximate points. Confirm them before the seed runs, because it never replaces saved coordinates.
- **Hosted logs:** the position is in the query string. Once sign-in is on, check that Render's own request logs do not keep it.
- **Maestro:** `sub/owner-application.yaml` was updated by reading the code only. It is Git-ignored, so it is not in the PR, and it is unverified until a device run.
- **Native GPS:** see section 9.
- **Devices:** keyboard, scrolling, large text, VoiceOver and TalkBack on the redesigned native screen.

The readiness items are in the Operational Readiness Checklist, "Host application redesign and current location".

## 9. Native current location (follow-up, 2026-12-24)

- **Branch:** `feat/mobile-native-gps`, from `a14aab6`
- **Status:** implemented, tested with a simulated location module, checked on the iOS Simulator and the Android emulator, and independently reviewed (PR #78). PR CI `51895041898` on `70ee8e5` passed all 7 jobs. **Merged** as `9969f15` (`2026-12-26T04:22:02Z`); post-merge CI `51896106759` passed all 7 jobs. The Render deployments of the API (GitHub `8855852243`) and Web (`8855852237`) succeeded, and `/healthz` and `/readyz` answered `200`. Physical-device checks are an open pre-release gate, not a condition of this PR (owner decision, 2026-12-26).
- **Scope:** `expo-location` `57.0.24`, the native permission settings, `device-location.ts`, and the Privacy Policy. No API behaviour, migration, grant, secret or configuration variable changes.

| Criterion | Source | Test |
| --- | --- | --- |
| One position for each tap, in the foreground only; a refusal, switched-off services, an error, an unusable position or 15 seconds without an answer keeps the form; no older or assumed position | `apps/mobile/src/lib/device-location.ts` | `device-location.test.ts`, `host-application-redesign.test.tsx` |
| The address is still found after the permission dialog, which takes the app out of the foreground and makes it check the session again | `use-locality-detection.ts`, `host-application-section.tsx` | `host-application-redesign.test.tsx` |
| Android allows only the two foreground permissions and blocks background location; iOS has only the when-in-use message | `apps/mobile/app.config.ts` | `scripts/check-config.cjs` (`npm run config:mobile`); `expo config --type introspect` on a copy without native folders |
| Privacy Policy `2026-12-26-draft` describes this; tests check the whole Geoapify sentence | `apps/legal-content.ts`, `core/policies.py` | `test_t44_policy_acceptances.py`; Web `LegalPage.test.tsx`; Mobile `t44m-legal.test.tsx` |
| Every pressable of the host application keeps its layout and colours. NativeWind drops a `Pressable` style that is given as a function, but Jest does not load that wrapping, so the other tests could not see it | `HostPressable` in `components/owner/host-application/parts.tsx` | `host-application-styles.test.tsx` (loads the wrapping) |
| Locality is optional and has no `*`; a detected address never replaces one that the host entered; denied, switched-off, approximate and outside-area answers each say what to do, and searching by hand still works | `LocalityField.tsx`, `use-locality-detection.ts`, `device-location.ts` | `host-application-redesign.test.tsx`, `device-location.test.ts` |
| The progress shows what is really there: three details, one document and the submission | `ProgressStepper.tsx`, `host-application-section.tsx` | `host-application-redesign.test.tsx` |

**Simulator check (2026-12-25, iPhone 18 Pro, iOS 27.2, Debug build, local API over HTTPS):** with a simulated position in Gangtok and the permission reset, the system prompt appeared, and the locality and street address were filled in. The prompt, detected, manual search, Step 2 and Step 3 screens were inspected. Real devices, uploading and submitting were not checked.

**Android emulator check (2026-12-26, `Pixel_8_Pro`, Android 17, release-type build of the development variant).** The app used the real API code over local HTTPS, with a disposable database, synthetic accounts and a stand-in for Geoapify, so the address is the stand-in's fixed answer. Positions came from the emulator. Permission dialogs were answered on screen.

| Case | Observed | Result |
| --- | --- | --- |
| Allow, precise (first dialog) | The session was checked again, then `/geo/reverse` answered `200`; locality Tadong and the street address were filled in | PASS |
| Only this time | Locality and address filled in; Android marked the grant as one-time | PASS |
| Approximate only | Only the locality was filled in, with the "too approximate" message. It named Deorali for a position in Tadong, because Android blurs the position by kilometres | PASS, with that limit |
| Deny | "Location permission was denied", with Open Settings; typed phone and address kept | PASS |
| Deny permanently (second refusal) | No further dialog; the same message; Open Settings led to the app's settings, and location worked after access was allowed there | PASS |
| Location services off | "Location Services are switched off", with no permission dialog | PASS |
| No position | With silent test providers, "Location access was unavailable" appeared about 17 seconds after permission was given (the 15-second limit plus the time to poll the screen); no lookup was sent | PASS (simulated) |
| Address typed by hand | Kept, and the app said so | PASS |

An emulator does not show GPS accuracy or real indoor reception. Both stay open for a physical phone. A real Geoapify answer was not checked here. The app's permission after a one-time grant has expired was not checked.

**Independent review (2026-12-26).** It found no defect in the location, permission, privacy or policy-version changes, and twelve in the redesigned form. Eleven were corrected:

- The phone field showed `+91` but stored the number without it. The code is now stored, and a `+91` number needs exactly ten more digits. Digits are never dropped for the host. A number from another country keeps its own code.
- The locality input no longer disappears while a full name is typed.
- Leaving Step 1 cancels a running location request, so nothing is filled in unseen.
- "Draft saved" goes away after a further change. Messages stay visible once the application is locked, and an upload's progress or failure is shown at every step.
- Screen-reader focus moves to the heading of the step that opens.
- The loading and error states scroll again, and the offline and slow-server badges are back.
- The keyboard offset meant for a navigation bar was removed on iOS. See the keyboard check below.

One was left as a follow-up: if the session check after a system dialog fails because of the network, the app signs out of the screen and unsaved entries are lost. In PR #78 `auth-context.tsx` was unchanged from `main`; any switch between apps can cause it. The entries are now kept in memory on `fix/t45-mobile-followups-and-docs` (PENDING CI and merge); see the T-45 report, section 22.

**Keyboard check (2026-12-26, iPhone 18 Pro Simulator, iOS 27.2, and `Pixel_8_Pro` emulator, Android 17).** The first iOS check, on `acf9d0c`, failed: Property Address, tapped low on the screen, stayed behind the Save and Continue bar while text was typed. iOS scrolled it to the keyboard, without the bar. An earlier Android screenshot showed the phone field clipped by the bar. The form now scrolls the focused field into the part that the bar leaves visible (`use-reveal-focused-field.ts`, tested by `use-reveal-focused-field.test.tsx`). With the fix, on both platforms:

| Step 1 field | iOS | Android |
| --- | --- | --- |
| Legal Full Name, PG / Hostel Name | PASS | PASS |
| Contact Phone Number (number pad) | PASS | PASS; no longer clipped |
| Locality / City, with its list visible below | PASS | PASS |
| Property Address, starting directly above the bar | PASS; also while the field grew to four lines | PASS |
| Additional Notes, starting low | PASS | PASS |

PASS means that the label and the whole field were visible above the bar, and that the bar sat directly on the keyboard with both buttons visible. Save Draft worked with the keyboard open, and the bar stayed at the bottom in Steps 2 and 3, which have no text fields. Physical phones and landscape were not checked. Large text was checked later; see the T-45 report, section 22.

**Automated checks (2026-12-26, with PRs #82–#84 merged in):** Mobile 1,573 tests, Web 1,140 and API policy tests 48 passed, with typecheck and lint for both clients, `config:mobile` and the root format check. In the first Web run, two tests of `t45-journeys.test.tsx` failed (one of them on the 5-second limit); the file then passed three times alone, and the full suite passed. On `c6fa58a`, before these corrections, PR CI passed all 7 jobs, including Playwright and the database suites.
