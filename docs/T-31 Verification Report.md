# T-31 Verification Report — In-app notifications and event emails

**Ticket:** T-31 · In-app notifications and event emails

**Branch:** `feat/t31-notifications` (from `main` at `4fbc0d4`)

**Status:** Merged and closed on `main` via PR #63 (`8d9624083ffb09bd0c622e29c37936b9cbd2ff78`, head `7aada28`). Final PR CI `50990781827` (`7aada28`, `6/6` jobs) and post-merge `main` CI `50992972346` (`6/6` jobs) passed; Render automatic deployments succeeded (`dep-dcl1o0rbc2fs73alnn40` for `dormiostay-api`, `dep-dcl1o0rbc2fs73alnn20` for `dormiostay-web`). **Pending / Deferred:** Authenticated Web fixture screenshots for `/tenant/notifications` and `/admin/email-status`, hosted `DB-09` (`0014_notifications` migration and `dormiostay_app` grants), `EMAIL-01`–`05`, and `AUTH-02` activation.

---

### CI Timeline (`50986624157` → `50988590931`)

- **Initial local PG 16 run:** Upgraded all disposable databases to `0014_notifications` before running `T-23`, which masked the `ci.yml` ordering.
- **CI run `50986624157` (`5/6` jobs passed):** Web, Mobile, and DB-07 (PG 16, 17, 18) passed; API baseline (including `OPS-07` Linux run #3), `T-18`, and `T-20` passed. `T-23` (`test_t23_05_moderation_and_owner_suspension_races`, 12 passed / 1 failed) ran on `0012_owner_availability` before `0014_notifications` and failed with `relation "notifications" does not exist` because `property_service.moderate_admin_property` now writes to `public.notifications`. `T-17`, `T-22`, `T-29`, and `T-31` were not reached.
- **Correction & CI run `50988590931` (`6/6` jobs passed on `fab9933`):** Moved `T-23` verification after `Upgrade to T-31 notifications schema and apply grants` (`0014_notifications` + `0014` grants) in `.github/workflows/ci.yml`. The literal `ci.yml` order passed locally and on CI run `50988590931`: PG 16/17/18 `DB-07` `112/112`, `T-16` `1/1`, `T-18` `1/1`, `T-20` `1/1`, `T-24` `4/4`, `T-27` `6/6`, `T-28` `9/9`, `T-23` `13/13`, `T-17` `1/1`, `T-22` `3/3`, `T-29` `10/10`, `T-31` `3/3`, and `OPS-07` Linux run #4 clean (`1105 passed, 202 skipped`).

---

## 1. Approved Design Decisions (§6)

1. **Atomicity:** Same-transaction service writes in `app/services/notification_service.py` (no SQL triggers). Outbox email queueing runs inside a `session.begin_nested()` savepoint so an email failure never blocks the triggering action.
2. **Extra visit events (`confirm_new_time`, `tenant_confirm_completed`, `mark_no_show`):** In-app notification only, no email queued (`email_outbox_id = NULL`).
3. **Email verification event:** No in-app notification; existing verification email (`T-10`) unchanged.
4. **Admin email status:** Status-only endpoint `GET /api/v1/admin/email-status` reading `public.admin_email_outbox_summary` (`WITH (security_barrier=true)`) plus compact Web Admin view (`/admin/email-status`) showing `id`, `status`, `created_at` (IST), and `event_category` only — no recipient, subject, body, or raw SMTP/provider error strings.
   - **Enqueue vs. delivery failure visibility (S1):** When outbox queueing fails inside the savepoint, the savepoint rolls back (`email_outbox_id = NULL`), a privacy-safe structured warning (`error_type` + `tags`, no PII/stack trace) is logged, and no durable `email_outbox` row is written — so `/admin/email-status` tracks **delivery** failures on durable rows and cannot distinguish a failed enqueue from an email-free notification.
5. **Property names in-app:** Resolved at read time via `LEFT JOIN public.properties` under the recipient's RLS (no snapshot). Hidden/suspended listings keep the notification visible with `property_name: null`.
6. **Web refresh:** Refreshes on window `focus`, `visibilitychange` (visible), and a 60-second poll while the tab is visible (no WebSockets).
7. **Spec additions:** "As implemented" notes added in `docs/Frontend Specification Document.md` (Part D), `docs/Technical Architecture Document.md` (§5.5, §7.1), and `docs/Security and Access Document.md` (§4.4) inside this branch.

---

## 2. Implemented Files

- **Database & Migration:**
  - `apps/api/alembic/versions/0014_notifications.py` — `public.notifications`, `ix_notifications_user_created`, `ix_notifications_user_unread`, `uq_notifications_dedupe_key`, `ck_notifications_link_relative`, `dormiostay_protect_notification_columns()`, forced RLS policies, and `public.admin_email_outbox_summary`. Migration `0014` itself grants nothing to `dormiostay_app`.
  - `apps/api/app/db/models/__init__.py` — `Notification` ORM model.
  - `apps/api/app/db/grant_allowlist.py`, `apps/api/app/db/migration_inventory.py`, `apps/api/app/db/migration_inventory.json` — `0014_notifications` allowlist, revision chain entry, and replayed inventory delta.
- **Backend Services, Templates & Routes:**
  - `apps/api/app/schemas/notification.py` — `NotificationResponse`, `NotificationListResponse`, `NotificationUnreadCountResponse`, `AdminEmailStatusItem`, `AdminEmailStatusListResponse`, `validate_relative_link`.
  - `apps/api/app/db/repositories/notification_repo.py` — `insert_notification_as_system` (restoring `app.role`/`app.user_id` after insert), `list_notifications_for_caller`, `get_unread_count_for_caller`, `get_notification_read_state`, `mark_notification_read`, `mark_all_notifications_read`, `list_admin_email_outbox_summary`.
  - `apps/api/app/db/repositories/host_application_repo.py` — `queue_email_as_system` returns `UUID` after restoring `app.role`/`app.user_id`.
  - `apps/api/app/services/email_service.py` — `build_visit_notification_email` with PR #55 tenant-visibility redaction (`is_tenant_visible`) and IST formatting.
  - `apps/api/app/services/notification_service.py` — same-transaction notification + outbox linking (`email_outbox_id`) and deterministic `dedupe_key`s (`listing:{property_id}:{decision}:{review_version}` for listing moderation — monotonic `review_version` per decision under optimistic concurrency, noting divergence from audit-ID derivation). All SQL lives in `notification_repo.py`.
  - `apps/api/app/services/host_application_service.py`, `apps/api/app/services/property_service.py`, `apps/api/app/services/visit_service.py` — wired T-17, T-22, and T-29 events (single outbox enqueue per decision).
  - `apps/api/app/api/v1/notifications.py` & `apps/api/app/main.py` — `/api/v1/notifications`, `/api/v1/notifications/unread-count`, `/api/v1/notifications/read-all`, `/api/v1/notifications/{id}/read` (Tenant/Owner only), `/api/v1/admin/email-status` (Web Admin MFA).
- **Web UI:**
  - `apps/web/src/lib/notifications-api.ts` & `apps/web/src/lib/notifications-context.tsx` — API client, strict relative-path `sanitizeNotificationLink`, focus + 60s visible-tab polling.
  - `apps/web/src/components/navigation/NotificationBell.tsx` — unread bell badge in `LayoutFrame.tsx` and `PublicDiscoveryHeader.tsx` (Tenant/Owner only).
  - `apps/web/src/pages/notifications/NotificationsPage.tsx` — `/tenant/notifications` and `/owner/notifications`.
  - `apps/web/src/pages/admin/AdminEmailStatusPage.tsx` — `/admin/email-status`.
- **Tests & CI:**
  - `apps/api/tests/unit/test_t31_notifications.py`
  - `apps/api/tests/integration/test_t31_notifications_postgres.py`
  - `apps/api/scripts/check_t06_pg_junit.py` (`--suite t31`) & `.github/workflows/ci.yml`
  - `apps/web/src/pages/notifications/NotificationsPage.test.tsx`
  - `apps/web/src/pages/admin/AdminEmailStatusPage.test.tsx`

---

## 3. Observed Verification Results

The literal `.github/workflows/ci.yml` order (with `T-16` at `0005`, `T-18`/`T-20` at `0008`/`0009`, `T-28` at `0010`, `0012_owner_availability` upgraded before `0014`, then `T-23`, `T-17`, `T-22`, `T-29`, and `T-31` after the `0014` grants) passed both locally on PG 16 and on CI run `50988590931` (`fab9933`). T-31 includes the regression for an enqueue failure inside the repository savepoint.

| Check | Scope | Result |
| --- | --- | --- |
| Full API unit suite | `pytest tests/unit -q` | **1,092 passed**, 1 skipped (`test_gate4_grant_guard.py` offline fixture) |
| API `ruff` & `mypy` | `ruff check .`, `ruff format --check .`, `mypy app scripts tests` (170 files) | **Passed** (0 errors) |
| `DB-07` inventory & PG replay | `test_incremental_migration.py` (170 passed) + `test_db07_incremental_migration_postgres.py` (PG 16 disposable `dormiostay_t03_test_db07`) | **112 passed** |
| `T-31` PostgreSQL gate | `test_t31_notifications_postgres.py` + `check_t06_pg_junit.py --suite t31` | **3 passed** (`T31_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`) |
| `T-29` PostgreSQL gate (at `0014`) | `test_t29_visits_postgres.py` + `check_t06_pg_junit.py --suite t29` (incl. PR #55 hidden-listing / suspended-owner checks) | **10 passed** (`T29_PG_CI_ENFORCEMENT_PASSED: total=10, mandatory=10`) |
| `T-22` PostgreSQL gate (at `0014`) | `test_t22_property_moderation_postgres.py` + `check_t06_pg_junit.py --suite t22` | **3 passed** (`T22_PG_CI_ENFORCEMENT_PASSED: total=3, mandatory=3`) |
| `T-17` & `T-16` PostgreSQL gates (at `0014`) | `test_t17_admin_hosts_postgres.py` + `test_t16_host_applications_postgres.py` | **2 passed** |
| `T-23` PostgreSQL gate (at `0014`) | `test_t23_owner_availability_postgres.py` + `check_t06_pg_junit.py --suite t23` | **13 passed** (`T23_PG_CI_ENFORCEMENT_PASSED: total=13, mandatory=13`) |
| `T-28` PostgreSQL gate (at `0014`) | `test_t28_saved_properties_postgres.py` + `check_t06_pg_junit.py --suite t28` | **9 passed** (`T28_PG_CI_ENFORCEMENT_PASSED: total=9, mandatory=9`) |
| Web typecheck, lint & Vitest | `tsc --noEmit`, `eslint . --max-warnings 0`, `npm test -- --run` (50 files) | **862 passed** (0 errors, 0 warnings) |
| Mobile Jest suite | `npm run test:mobile` (43 suites) | **1,092 passed** |
| Repo formatting & env | `npm run format:check`, `git diff --check`, `npm run env:check` | **Passed** (0 errors, 0 warnings) |

---

## 4. Pending Gates

- **Web fixture screenshots:** Authenticated `/tenant/notifications` and `/admin/email-status` browser captures remain pending (the headless Chrome capture hit `/login` / `/admin/mfa` session routing on the local Vite proxy).
- **PR #63 CI, merge, and automatic Render deployment:** Completed (`50990781827` on `7aada28` `6/6` passed; merged at `8d9624083ffb09bd0c622e29c37936b9cbd2ff78`; post-merge CI `50992972346` `6/6` passed; Render deployments `dep-dcl1o0rbc2fs73alnn40` and `dep-dcl1o0rbc2fs73alnn20` succeeded).
- **Hosted pre-release gates:** `DB-09` (`0014_notifications` hosted migration and `dormiostay_app` grants), `EMAIL-01`–`05`, and `AUTH-02` activation remain pending/deferred. (`OPS-07` was closed separately in `docs/Operational Readiness Checklist.md` during T-31M.)

## Email status page redesign (`feat/admin-hosts-ui`, 2026-12-28)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Scope.** `/admin/email-status` on Web: four cards, status tabs with counts, search, category filter, table, and a delivery inspector beside the list or in a drawer. No API, migration, grant, environment variable or dependency change.
- **Data.** Everything comes from `GET /admin/email-status`. The bars of the Accepted card are its `hourly_sends`. The ring of the Delivered card covers the whole outbox, because the API does not say how many emails of one day were confirmed.
- **Not offered.** Oldest first, because the API has one fixed order, and a number of pending retries, because the API does not count them.
- **Kept.** Recipient rules, fixed error codes, simulated sends named as such, no search text in the URL, and rows removed when access is refused.
- **Local results.** Web unit tests 1,295 passed; Playwright W1–W5 14 of 14 passed; lint, typecheck, formatting, environment tests and build passed. No sideways scrolling at 1440×900, 1366×768 or 390×844, and no cut-off tooltip or list.
