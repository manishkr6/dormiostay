# DormioStay T-15 Verification Report — Locations, Institutions, Amenities, and Property Categories

- **Ticket:** T-15 (Locations, Institutions, Amenities, and Property Categories)
- **Branch:** `feat/t15-master-data`
- **Base `main` revision:** `fc8928de04ce9e09bfd4ed104433c05386566cb1`
- **Status:** `T-15 INDEPENDENT REVIEW APPROVED — READY FOR PUBLICATION AUTHORIZATION`
- **Public Authentication State:** `AUTH_ENDPOINTS_ENABLED=false` (preserved; public catalog reads remain active while `/api/v1/admin/*` routes stay hidden from OpenAPI until authentication is enabled)

---

## 1. Scope & Historical Reuse Classification

| Requirement | Classification | Notes |
| --- | --- | --- |
| Database schema (`locations`, `institutions`, `amenities`, `property_categories`) & RLS policies | Complete (reused) | Already defined in `0001_foundation.py` and `0003_row_level_security.py`; single Alembic head `0004_admin_mfa` preserved with no migration in this candidate. |
| SQLAlchemy models & `audit_logs` model | Complete (reused) | Reused `Location`, `Institution`, `Amenity`, `PropertyCategory`, and `AuditLog` in `apps/api/app/db/models/__init__.py`. |
| Admin MFA + CSRF + Web-only enforcement | Complete (reused) | Reused `reject_ambiguous_credentials`, `verify_csrf`, and `require_admin` from `apps/api/app/api/deps.py` and `apps/api/app/core/permissions.py`. |
| Public read endpoints (`/api/v1/locations`, `/institutions`, `/amenities`, `/property-categories`) | Implemented (new) | Added `public_router` in `apps/api/app/api/v1/master_data.py` mounted on `api_router`. |
| Web-only Admin CRUD endpoints (`/api/v1/admin/*`) with soft deactivation & atomic audit logging | Implemented (new) | Added `admin_router` in `apps/api/app/api/v1/master_data.py` mounted under `if resolved_settings.auth_endpoints_enabled:` in `apps/api/app/main.py`. |
| Idempotent CLI seed (`apps/api/scripts/seed_locations.py`) | Implemented (new) | Seeds India → Sikkim → East Sikkim → Gangtok → 7 neighbourhoods, ICFAI University Sikkim, 8 amenities, and 4 categories with local-only host guard. |
| Web Admin Master Data UI (`/admin/locations`) | Implemented (new) | Added `AdminMasterDataPage.tsx`, route `/admin/locations`, and sidebar navigation link in `LayoutFrame.tsx`. |
| Web & Mobile public pickers consuming live API | Adapted (reused components) | Updated `SearchBar.tsx`, `SearchFilterSheet.tsx`, `StayCategoriesSection.tsx` (Web) and `search-filter-sheet.tsx`, `search-modal.tsx` (Mobile) to use `usePublicMasterData()`. |
| Native Admin UI | Out of scope | Admin access is Web-only per `AGENTS.md` and `Security and Access Document.md`. |

---

## 2. Schema & Migration Rationale

- No new Alembic migration was added.
- `0001_foundation.py` already creates `locations`, `institutions`, `amenities`, `property_categories`, case-sensitive name uniqueness for amenities and categories, parent/location foreign keys, and a location alias index.
- `0003_row_level_security.py` already enables row-level security on all four catalog tables (`SELECT` active public records and all records for Admin; write `admin`) and `audit_logs` (`INSERT` `system`).
- `master_data_repo.append_master_data_audit` records audit snapshots atomically inside the same transaction by temporarily switching `set_session_identity(session, role="system", user_id=None)` for the inline `AuditLog` insert and restoring Admin after success. The enclosing transaction rolls back on failure and clears the transaction-local identity.

---

## 3. Original implementation-agent verification evidence

### 3.1 Backend (`apps/api`)

- **Lint & Typecheck:**
  - `.venv/bin/ruff check .` — `All checks passed!`
  - `.venv/bin/mypy app scripts` — `Success: no issues found in 60 source files`
- **Unit & Offline Security Suite:**
  - `.venv/bin/pytest -q` — **`774 passed, 36 skipped`** (767 baseline + 7 new T-15 tests in `tests/unit/test_t15_master_data.py`; 35 baseline offline skips + 1 T-15 PostgreSQL integration skip when `T06_POSTGRES_TEST` is unset).
- **Real Disposable PostgreSQL Integration & CI Gate (`dormiostay_t03_test_t14p` as `dormiostay_app`):**
  - `pytest apps/api/tests/integration/test_t15_master_data_postgres.py -v --junitxml=/tmp/t15_pg_junit.xml` — **`1 passed`** (`test_t15_master_data_crud_rls_audit_and_seed[asyncio]`).
  - `python apps/api/scripts/check_t06_pg_junit.py --suite t15 /tmp/t15_pg_junit.xml` — **`T15_PG_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`**.
  - CI pipeline (`.github/workflows/ci.yml` + `apps/api/scripts/check_t06_pg_junit.py`) updated to enforce 11 gates across 31 mandatory integration identities.
- **Seed Idempotency (`apps/api/scripts/seed_locations.py` against `dormiostay_t03_test_t14p`):**
  - Run 1: `T-15 seed complete: {'locations': 0, 'institutions': 0, 'amenities': 0, 'categories': 0}` (records already seeded by integration test).
  - Run 2: `T-15 seed complete: {'locations': 0, 'institutions': 0, 'amenities': 0, 'categories': 0}` (zero duplicates inserted; intentionally deactivated records are not reactivated).

### 3.2 Web (`apps/web`)

- `npm run lint --workspace @dormiostay/web` (`eslint . --max-warnings 0`) — passed (0 warnings).
- `npm run typecheck --workspace @dormiostay/web` (`tsc --noEmit`) — passed.
- `npm run test --workspace @dormiostay/web` (`vitest run`) — **`17 passed` test files, `172 passed` tests** (169 baseline + 3 new tests in `AdminMasterDataPage.test.tsx`).
- `npm run build --workspace @dormiostay/web` (`tsc --noEmit && vite build`) — passed.

### 3.3 Mobile (`apps/mobile`)

- `npm run lint:mobile` (`eslint . --max-warnings 0`) — passed (0 warnings).
- `npm run typecheck:mobile` (`tsc --noEmit`) — passed.
- `npm run test:mobile` (`jest --runInBand`) — **`24 passed` test suites, `212 passed` tests**.

### 3.4 Formatting & Git Hygiene

- `npm run format:check` (`prettier --check .`) — `All matched files use Prettier code style!`
- `git diff --check` — exited 0.

---

## 4. Changed-file manifest (37 files)

### Modified (24)

- `.github/workflows/ci.yml`
- `apps/api/app/api/v1/router.py`
- `apps/api/app/main.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/mobile/app/index.tsx`
- `apps/mobile/src/__tests__/guest-navigation-and-hero.test.tsx`
- `apps/mobile/src/__tests__/search-filter-sheet.test.tsx`
- `apps/mobile/src/__tests__/showcase.test.tsx`
- `apps/mobile/src/components/search-filter-sheet.tsx`
- `apps/mobile/src/components/search-modal.tsx`
- `apps/mobile/src/components/stay-categories-section.tsx`
- `apps/mobile/src/fixtures/mock-listings.ts`
- `apps/web/src/app/router.tsx`
- `apps/web/src/components/home/HomepageHero.tsx`
- `apps/web/src/components/home/StayCategoriesSection.tsx`
- `apps/web/src/components/search/SearchBar.test.tsx`
- `apps/web/src/components/search/SearchBar.tsx`
- `apps/web/src/components/search/SearchFilterSheet.tsx`
- `apps/web/src/components/search/filter-types.ts`
- `apps/web/src/fixtures/mock-listings.ts`
- `apps/web/src/layouts/LayoutFrame.tsx`
- `apps/web/src/pages/public/PrototypeShowcase.test.tsx`
- `apps/web/src/pages/public/PrototypeShowcase.tsx`
- `docs/Operational Readiness Checklist.md`

### New (13)

- `apps/api/app/api/v1/master_data.py`
- `apps/api/app/db/repositories/master_data_repo.py`
- `apps/api/app/schemas/master_data.py`
- `apps/api/app/services/master_data_service.py`
- `apps/api/scripts/seed_locations.py`
- `apps/api/tests/integration/test_t15_master_data_postgres.py`
- `apps/api/tests/unit/test_t15_master_data.py`
- `apps/catalog-filters.ts`
- `apps/mobile/src/lib/master-data-api.ts`
- `apps/web/src/lib/master-data-api.ts`
- `apps/web/src/pages/admin/AdminMasterDataPage.test.tsx`
- `apps/web/src/pages/admin/AdminMasterDataPage.tsx`
- `docs/T-15 Verification Report.md`

## 5. Known Limitations & Preserved Gates

- `ICFAI University Sikkim` coordinates in `seed_locations.py` remain `None` (`NULL`) rather than fabricating unverified coordinates.
- `AUTH_ENDPOINTS_ENABLED` remains `false`; `/api/v1/admin/*` master-data routes are hidden from OpenAPI until public authentication is explicitly enabled.
- All 31 operational readiness IDs, DPDP requirements, and the 4 deferred T-14P TalkBack/VoiceOver pre-production-release accessibility gates remain preserved.

## 6. Independent review of the corrected working tree

Remote main, local HEAD and the expected base all resolved to fc8928de04ce9e09bfd4ed104433c05386566cb1. T-12's verified transaction helpers and catalog policies are reused from that revision. No separate historical T-15 implementation branch was identified locally. The index is empty. The existing Finder icon is outside the manifest.

| Acceptance item | Independent result |
| --- | --- |
| Add catalog data without a deployment | Admin tables and drawers exist for all four resources. Fixed all eight Web writes sending double-encoded JSON. A fetch-boundary regression covers all eight. New cities appear in public picker data. The first review found that same-named locations shared one filter value and only four fixture category IDs produced an action. The owner authorized the shared contract correction. Section 7 records passing selection-to-results verification on both clients. |
| Preserve references and remove inactive choices | Deactivation updates the flag in place. Verified the institution-to-location FK survived deactivation and the public location disappeared. The schema at this revision has no listing table for a literal historical-listing test. The public policy evaluates each record's active flag; the specifications do not prescribe cascading deactivation. Mobile categories now use the active response. Both Near Campus shortcuts now lead to the choice of location instead of forcing a specific neighbourhood. |
| Every non-Admin write forbidden | Real Tenant session and valid CSRF received 403 FORBIDDEN_ROLE on every POST/PATCH. All eight share require_admin, including native denial, live Web session and MFA. Auth-disabled public and protected OpenAPI registration are covered. Previously approved auth policies and deployment defaults are preserved. |
| Hierarchy, seed and audits | All named seed rows and associations are present. Both coordinates may be absent; verified coordinates can be entered in Admin. T-15 specifies no numeric seed coordinates. All eight mutations and the seed take the same transaction-scoped advisory lock before checks. Parent type edits check existing children. Stable UUID tie-breaks order equal labels. Seed inserts now audit with a null human actor and verify the restricted runtime role before writes. |
| Failure and concurrency evidence | On local disposable PostgreSQL under dormiostay_app, a competing create was observed waiting on the first writer. It then returned DUPLICATE_LOCATION. An independent read found one row and one correctly attributed audit. An audit FK failure preserved SQLSTATE 23503 and rolled back the catalog insert. Verified type-change rejection, seed non-reactivation on an actual seed key, and an audited replacement seed insert within a rolled-back savepoint. Section 7 records the additional opposing-parent regression. |

Other corrections include drawer return focus, confirmation on deactivation through the drawer, toggle error feedback, session revalidation after access denial, smaller public query subscriptions and catalog fetch-error feedback. Public editorial copy and listing examples are distinct from selectable master data.

Independent runs before the filter-contract correction: API **774 passed, 36 offline skips**, Ruff and mypy passed; Alembic reported **0004_admin_mfa** as its only head. The separate real PostgreSQL T-15 test passed and its exact asyncio JUnit identity was accepted. The checker rejected missing, duplicate, skipped, failed, errored, nested, contradictory-total and missing-opt-in evidence. The workflow adds one enforced PostgreSQL identity to the previous 10 gates and 30 identities: **11 gates, 31 identities**. Hosted CI is pending publication. Web **173/173** across 17 files, build/typecheck and lint passed. Mobile **212/212** across 24 suites, typecheck and lint passed. Vite reported a bundle-size warning and some Mobile tests reported asynchronous React act warnings.

## 7. Final local acceptance

Both location and category selection now carry catalog UUIDs from the public response through the filter state to the results. Web and Mobile share the nullable `locationId` and `categoryId` fields and the match predicate in `apps/catalog-filters.ts`. Each populated field must match its listing reference. Clearing a field removes that constraint. Duplicate location names display their parent context. A refreshed catalog supplies the new display label after a rename while preserving the selected ID. The existing discovery routes use local filter state and had no filter URL or deep-link parameters. Search, navigation and reset retain their existing entry points.

The six example result rows per platform carry explicit location and category references. The seed uses stable UUIDs for three referenced neighbourhoods and four starter categories on fresh inserts. These UUIDs match the existing local reference dataset. Seeding preserves existing rows with alternate UUIDs. Such rows can produce an empty fixture result because the sample listings reference specific records. Admin-created categories and cities become selectable through the public API without another client release. A category gains sample results only when a listing actually references its ID. Persisted listing search is outside T-15.

| Final evidence | Observed result |
| --- | --- |
| Web selection to results | Focused tests **9/9**. Both same-named locations returned different fixture listings. Renaming the selected location retained its UUID and result. A starter category and an arbitrary new category selected matching rows. A second new category showed the empty state, and reset restored the listing grid. Full suite **174/174** across **17 files**. ESLint, TypeScript and Vite build passed. Vite emitted its bundle-size warning. |
| Mobile selection to results | Focused tests **23/23**. Native search suggestions selected distinct same-named locations. Opening the filter sheet after a rename showed the selected chip with its new name. The listing result survived apply. Starter, new, empty and cleared category selections passed on the Explore screen. Full suite **213/213** across **24 suites**. ESLint and TypeScript passed. The affected tests use controlled catalog responses and await interactions. The final Jest run emitted no React act warnings. |
| Opposing parent updates | The case is reachable because a single PATCH may change type and parent together. Starting with two root cities, either city alone may become a neighbourhood of the other. In the mandatory PostgreSQL test the first transaction applied A under B. PostgreSQL reported the reverse writer waiting on the first backend. After commit it rejected B under A with INVALID_LOCATION_HIERARCHY. An independent transaction found A under B, B still a root city, and exactly one location.update audit, for A. |
| API and enforcement | Full offline API suite **774 passed, 36 skipped**. Ruff and mypy passed. The separate real PostgreSQL regression ran as dormiostay_app on the approved disposable target. Its JUnit checker accepted exactly test_t15_master_data_crud_rls_audit_and_seed[asyncio]. One Alembic head, 0004_admin_mfa. Enforcement remains 11 gates and 31 distinct identities. |

All mandatory local acceptance checks pass. The previous audit, privilege, transaction, seed and Admin transport corrections are included in this candidate. DB-06 and OPS-06 retain the hosted grants and catalog availability prerequisites. All 31 readiness rows and their statuses, the four pending T-14P reader observations, DPDP requirements and the disabled public authentication setting are preserved. Publication awaits owner authorization. Hosted CI, merge, post-merge CI and applicable staging evidence remain pending.

---

## 8. CI Typing Correction & Verification Lesson

- **Failed CI run on `59eeb0a7e91910f981069d1afaf94515109d9f8b`:** Push CI `#136` (`48708468336`) and PR CI `#137` (`48708604023`) passed `web` and `mobile`, while `api` failed at `Check types` (`uv run --no-sync mypy`).
- **Root cause:** `fake_get_loc` in `apps/api/tests/unit/test_t15_master_data.py` typed `lid: object` and used `# type: ignore[arg-type]` on `nodes.get(lid)`, causing `mypy` (`unused-ignore` + `call-overload`) to fail when `tests/` was included.
- **Minimum correction:** Imported `UUID`, changed `lid: UUID`, and removed `# type: ignore[arg-type]` in `apps/api/tests/unit/test_t15_master_data.py` (test typing only; zero runtime or security changes).
- **Verified results:**
  - `uv run --no-sync mypy` — `Success: no issues found in 101 source files` (covers `app`, `scripts`, and `tests`).
  - `uv run --no-sync ruff check tests/unit/test_t15_master_data.py` and `ruff format --check` — passed.
  - `uv run --no-sync pytest tests/unit/test_t15_master_data.py -v` — `7 passed`.
- **Verification lesson:** Future local type-checking must match the complete CI scope (`uv run --no-sync mypy`), including `tests/`, rather than checking `app` and `scripts` alone.

## Master data page redesign (`feat/admin-hosts-ui`, 2026-12-28)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Scope.** `/admin/locations` on Web: four cards and tabs with counts, search, filters, sort, a table or tree, and a panel or drawer that creates and edits. No API, migration, grant, environment variable or dependency change.
- **Data.** The four existing list routes return every entry with `created_at`, so counts, search, sort and pages are exact. Only locations have a type, a parent and a display order. The amenities line shows how many entries were added in each of the last six months.
- **Deactivation.** The API neither blocks nor cascades it. The question before it states the effect per catalogue, read from the search, listing and submission code, and counts the active locations directly below and the active institutions. It cannot count the listings that use an entry, because no route returns that.
- **Behaviour kept.** Fields, limits, the coordinate pair rule, CSRF transport and audit events. Validation, duplicate and hierarchy errors of the API are shown in the panel, and the form stays.
- **Changed behaviour.** An edit sends only the changed fields. The browser's own confirmation box is replaced by a question in the panel. Unsaved changes are protected inside the page, not when the Admin leaves it.
- **Real API check (disposable database).** Create `201`, edit `200`, deactivate `200`, reactivate `200`, a duplicate `409`, and a type that conflicts with an existing child `422`. Each successful change wrote one audit entry; the refused ones wrote none.
- **Local results.** Web unit tests 1,295 passed; Playwright W1–W5 14 of 14 passed; lint, typecheck, formatting, environment tests and build passed. No sideways scrolling at 1440×900, 1366×768 or 390×844, and no cut-off list or tooltip.
