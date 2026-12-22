# T-29 Verification Report — Visit Request API and Status Machine

**Date:** 2026-12-19<br>
**Branch:** `feat/t29-visit-requests`, based on `origin/main` `a5e1a79bd133205808b15ca40a97d8b8b5a5a1fb` (PR #51 merge).<br>
**Correction (2026-12-19):** visits with an unavailable listing, on `fix/t29-unavailable-property-visits`; see §16 and, for Owner phone privacy and the current results, §17. It awaits focused independent re-verification.<br>
**Status:** FINAL INDEPENDENT TECHNICAL ACCEPTANCE COMPLETE. Merged to `main` on 2026-12-19 by PR #52 (head `e2bd613df592f468956791c9850b1e1e47ea3384`, merge `3c4873be8c2d3eb351ef285eebe9cb5c685fbc93`, post-merge CI `50435045277` passed). The corrections in §16 and §17 were merged the same day by PR #55 (head `bf7c6f11c0c816e09d5070cc80066676982cf10a`, merge `9509bbbf74dc4fbc12a4e37f756f1b1d5a8cc49d`, post-merge CI `50500251589` passed). Not production-ready: hosted migration/grants, `AUTH-02` activation and T-31 remain open. Later sections are dated evidence and keep their original wording.

> Sections 3–8 record the first integration verification round (before D6/D7). Section 12 records the D6/D7 corrections. Section 13 records the final room-policy and concurrency-evidence corrections and the verification of the current candidate, which supersedes earlier figures where they differ.

---

## 1. Candidate Scope

This ticket is a shared, Backend-only Visit Request API and status machine. It is mounted only when `AUTH_ENDPOINTS_ENABLED` is set (`AUTH-02`).

- **Migration `0011_visits`** ([`0011_visits.py`](../apps/api/alembic/versions/0011_visits.py)). It becomes the single Alembic head after `0010_saved_properties`.
  - It creates `visits` and the append-only, database-generated `visit_events` (D7).
  - The partial unique index `uq_visits_active_tenant_property` allows at most one active visit (`pending`, `accepted`, `reschedule_requested`, `confirmed`) per `(tenant_id, property_id)` (D2).
  - The trigger `protect_visit_columns` (`dormiostay_protect_visit_columns()`) enforces immutable columns, the actor-specific state machine, and the D1 no-show and D6 completion timing rules, measured against database time.
  - The trigger `record_visit_event` (`dormiostay_record_visit_event()`, `SECURITY DEFINER`, `PUBLIC` revoked, trigger-only) is the only writer of `visit_events` (D7).
  - The contact helper `dormiostay_visit_participants(uuid)` is `SECURITY DEFINER` with `PUBLIC` execution revoked. It is backed by `dormiostay_lookup_visit_participants(uuid, text, uuid)`, which is `SECURITY INVOKER`, `PUBLIC` revoked and not granted to the runtime role.
  - Both tables have forced RLS.
- **Models:** `Visit` and `VisitEvent` in [`models/__init__.py`](../apps/api/app/db/models/__init__.py).
- **Schemas, repository, service and router:** [`schemas/visit.py`](../apps/api/app/schemas/visit.py), [`visit_repo.py`](../apps/api/app/db/repositories/visit_repo.py), [`visit_service.py`](../apps/api/app/services/visit_service.py), and [`v1/visits.py`](../apps/api/app/api/v1/visits.py) (mounted in [`main.py`](../apps/api/app/main.py)).
- **Shared response privacy:** [`request_id.py`](../apps/api/app/core/request_id.py) applies `Cache-Control: private, no-store` to every `/api/v1/visits` response. This path was added during verification (see §5).
- **Tests and gates:**
  - [`test_t29_visits.py`](../apps/api/tests/unit/test_t29_visits.py) (14 unit tests, including permanent checker regressions)
  - [`test_t29_visits_postgres.py`](../apps/api/tests/integration/test_t29_visits_postgres.py) (7 mandatory identities)
  - [`test_t29_visits_redis.py`](../apps/api/tests/integration/test_t29_visits_redis.py) (1 mandatory identity)
  - [`check_t06_pg_junit.py`](../apps/api/scripts/check_t06_pg_junit.py) and [`check_t08_redis_junit.py`](../apps/api/scripts/check_t08_redis_junit.py) (`--suite t29`)
  - [`ci.yml`](../.github/workflows/ci.yml)
- **Updated tests and documents:** `test_models.py`, `test_t28_saved_properties.py`, `Feature Ticket List.md`, `Security and Access Document.md`, `Operational Readiness Checklist.md`.

## 2. Approved Business Decisions

- **D1 (`mark-no-show`).** Only the authorised property owner may mark a no-show. The visit must be `accepted` or `confirmed`, and the effective scheduled time `COALESCE(proposed_datetime, requested_datetime)` must have passed. Otherwise the API returns `409 VISIT_NOT_YET_DUE`. The service and the database trigger both enforce this.
- **D2 (duplicates).** A tenant may have at most one active visit per property (`409 VISIT_ALREADY_ACTIVE`). A new request is allowed once the previous visit reaches a terminal status.
- **D3 (cancellation).** A tenant may cancel `pending`, `reschedule_requested`, `accepted` and `confirmed` visits. An owner may cancel `accepted` and `confirmed` visits.
- **D4 (Admin).** Admin has read-only `SELECT` through RLS. There are no Admin endpoints or UI.
- **D5 (contact privacy).** `owner_phone` is shown only to the requesting tenant, and only in `accepted`, `confirmed` or `completed`. `tenant_name` is shown only to the property owner.
- **D6 (completion timing).** A tenant may confirm an `accepted` or `confirmed` visit as completed only at or after its effective scheduled time: the original time for accepted visits, the confirmed rescheduled time for confirmed visits. Premature completion returns `409 VISIT_NOT_YET_DUE`. The service and the database both enforce the rule, using timezone-aware UTC.
- **D7 (visit event integrity).** Visit history is created only by the database, coupled to each legitimate creation and permitted status change: exactly one event per change, no standalone insertion by the runtime role, no fabricated actor, action or status history, and no UPDATE or DELETE.

## 3. Local Integration Environment

| Item | Evidence |
| --- | --- |
| Candidate preserved | Branch `feat/t29-visit-requests`; `HEAD` = merge-base = `origin/main` = `a5e1a79b…`. The index was empty at the start and end. A recoverable checkpoint (tracked patch, tar of all 19 initial candidate paths, initial SHA-256 list) is under `.agents/t29-evidence/checkpoint/` (git-ignored). |
| Preserved items | Historical branches untouched. `Icon\r` untouched (0 bytes). The worktree metadata for `/Users/manish/Desktop/dormiostay-frontend` (`feature/frontend-v6-welcome`, `2d1dbaf`) is untouched. Its directory was already absent on disk at the start (git reports it as `prunable`); it was **not** pruned. |
| Docker | Docker Desktop was **stopped** at the start. It was started, the existing containers `dormiostay-postgres-1` (127.0.0.1:5433, PostgreSQL 16.15) and `dormiostay-redis-1` (127.0.0.1:6380) came up under their restart policy, and neither was recreated. Docker Desktop was stopped again at the end. |
| PostgreSQL target | A dedicated disposable database `dormiostay_t03_test_t29`. It is the target the T-29 test guard approves for port 5433, and it did not exist beforehand. The tests ran as the restricted runtime role `dormiostay_app`, which is `NOSUPERUSER NOBYPASSRLS` and was verified by `verify_runtime_role`. Migrations ran as the local migration owner. |
| Migration chain | Replayed in CI order: `create → 0002 → 0003 → 0004 → 0005 → 0007 → t20 grant → 0008 → 0009 → 0010 → 0011_visits`, applying each stage's CI runtime grants. The final evidence run used a database rebuilt from the final files. |
| Redis target | The isolated DB 15, reached through a temporary loopback forwarder (127.0.0.1:6379 → container 6380) because the Redis test guard only accepts port 6379. DB 15 held **0** keys before the run. |
| Initial cluster inventory | 11 databases (`dormiostay`, `dormiostay_t03_test_20261117`, `…_t04_ede6bef69966`, `…_t14p`, `…_t18`, `…_t18_acceptance`, `…_t18_review`, `…_t24`, `postgres`, `template0`, `template1`) and 2 roles (`dormiostay_app`, `dormiostay_local_admin`). No shared development data was read or written. |
| External calls | None. There were no provider calls and no hosted changes. |

### Migration and runtime grant evidence

The proposed grants (identical to `ci.yml`) were applied exactly:

- `GRANT SELECT ON TABLE public.visits TO dormiostay_app;`
- `GRANT INSERT (id, property_id, room_configuration_id, tenant_id, requested_datetime, message) ON TABLE public.visits TO dormiostay_app;`
- `GRANT UPDATE (status, proposed_datetime, owner_response_note, tenant_confirmed_completed_at, updated_at) ON TABLE public.visits TO dormiostay_app;`
- `GRANT SELECT ON TABLE public.visit_events TO dormiostay_app;`
- `GRANT INSERT (id, visit_id, actor_id, actor_role, action, from_status, to_status, note, scheduled_datetime) ON TABLE public.visit_events TO dormiostay_app;` (**removed by D7**; the final grant set is in §12.2)
- `GRANT EXECUTE ON FUNCTION public.dormiostay_visit_participants(uuid) TO dormiostay_app;`

The catalog inspection (`grant-evidence-final.txt`) showed the following, and was identical before and after the trigger amendment:

- Both tables have `relrowsecurity` and `relforcerowsecurity` set to `true`.
- On both tables the runtime role has table-level `SELECT` only. It has no table-level `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES` or `TRIGGER`.
- Column `INSERT` and `UPDATE` privileges are exactly the granted lists. `visit_events` has no column `UPDATE`.
- The policies are `visits_select`, `visits_insert`, `visits_update`, `visit_events_select` and `visit_events_insert`. There are no DELETE policies.
- The trigger `protect_visit_columns` is enabled.
- The runtime role can execute `dormiostay_visit_participants`, but **not** `dormiostay_lookup_visit_participants`.

## 4. Mandatory Gate Results (final files)

| Gate | Command | Result |
| --- | --- | --- |
| T-29 PostgreSQL | `pytest tests/integration/test_t29_visits_postgres.py --junitxml=…` | **7 passed**; JUnit `tests=7 failures=0 errors=0 skipped=0` |
| PG enforcement | `check_t06_pg_junit.py --suite t29` | `T29_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7` (exit 0) |
| T-29 Redis | `pytest tests/integration/test_t29_visits_redis.py --junitxml=…` | **1 passed**; JUnit `tests=1 failures=0 errors=0 skipped=0` |
| Redis enforcement | `check_t08_redis_junit.py --suite t29` | `T29_REDIS_CI_ENFORCEMENT_PASSED: total=1, mandatory=1` (exit 0) |

**Mandatory identities verified:**

- `test_t29_01_schema_rls_triggers_and_least_privilege_grants`
- `test_t29_02_direct_rls_cross_account_and_ineligible_isolation`
- `test_t29_03_lifecycle_reschedule_completion_and_contact_privacy`
- `test_t29_04_roles_verification_csrf_bearer_and_room_validation`
- `test_t29_05_concurrent_duplicate_creation_and_terminal_recreation`
- `test_t29_06_concurrent_transitions_serialization_and_conflicts`
- `test_t29_07_atomic_rollback_on_event_failure_and_no_show_timing`
- `test_t29_redis_01_daily_visit_limit_and_outage_fallback`

All carry the `[asyncio]` suffix. The AST check found each identity defined once, with no duplicates.

**Checker rejection behaviour** was tested with the T-27/T-28 checker-test convention, as a retained evidence test that is not added to the candidate. Both T-29 suites **accept** valid evidence and **reject** each of the following:

- disabled opt-in, a missing or empty URL or name, a non-runtime login, a remote host, and the wrong Redis DB;
- missing, duplicate or renamed identities, and the wrong module;
- `skipped`, `error` and `failure` records;
- malformed XML, contradictory totals, and an extra empty suite.

On the real failing JUnit files retained from this run, the checker exited 1 (`failures=7`, then `failures=1`). It passed only the final 7/7 file.

## 5. Defects Found and Corrected

The first execution failed **7/7**: the PostgreSQL gate had never been run before. Every correction below is the smallest available one within T-29. Each was reproduced first, and each product defect has a regression that fails on the original code and passes after the fix.

| # | Defect (reproduction) | Correction | Regression |
| --- | --- | --- | --- |
| 1 | **Visit creation could never succeed under the approved least-privilege grant.** The ORM `add()` sent `status` and `NULL` for every unset nullable column (`proposed_datetime`, `owner_response_note`, `tenant_confirmed_completed_at`). None of these is in the INSERT grant, so PostgreSQL raised `42501` and the service mapped it to a misleading `404 PROPERTY_NOT_FOUND` for **every** `POST /visits`. | `visit_repo.create_visit_with_event` now uses an ORM-enabled `INSERT … RETURNING` that names only the six granted columns. The server default supplies `pending`. The grant is unchanged. | Unit `test_create_insert_names_only_the_granted_visit_columns`. It compiles the actual statement and pins it to the `ci.yml` grant. All PG identities create visits through the API. |
| 2 | **Responses were not private on errors raised by shared dependencies.** On `/api/v1/visits`, the `400 AMBIGUOUS_CREDENTIALS`, `401`, CSRF/Origin `403`, `422` validation and `429` rate-limit responses had no `Cache-Control: private, no-store`. Only success responses and the service's own errors had it. | The established T-28 mechanism in `RequestIdMiddleware` now also covers `/api/v1/visits` and `/api/v1/visits/…`, as an exact path match. | Unit `test_every_visit_response_is_private_no_store_including_shared_errors`. It also checks that `/api/v1/visitsx` is not affected. PG test 04 asserts `no-store` on the mixed-credential rejection. |
| 3 | **D1 was not enforced by the database, contrary to the Security document.** A direct owner-context `UPDATE … SET status='no_show'` on a future accepted visit succeeded (`rows=1`). | The trigger's owner branch now rejects `no_show` while `COALESCE(OLD.proposed_datetime, OLD.requested_datetime) > clock_timestamp()`, raising `42501`. If application/database clock skew triggers that rejection at the boundary, the service maps it to the same `409 VISIT_NOT_YET_DUE` instead of a 500. | Added to PG identity 07: (a) a direct early `no_show` raises `42501`; (b) the boundary mapping returns `VISIT_NOT_YET_DUE`; (c) the status remains `accepted`; (d) the positive path after the effective time returns `200 no_show`, conceals the phone and records the exact `create → accept → mark_no_show` chain. |
| 4 | **CI formatting gate.** `ruff format --check .` (`ci.yml:55`) would fail on 5 candidate files. They were already unformatted in the original candidate, and the prior report did not run the format check. | Ran `ruff format` on exactly those 5 files: `0011_visits.py`, `visit_repo.py`, `visit_service.py`, `test_models.py` and `test_t29_visits.py`. Only line wrapping changed. | `ruff format --check .` reports 165 files already formatted. |

**Test-only defects in the never-executed PG module** were corrected to the conventions T-28 already establishes. None of them changes product behaviour.

- `create_engine` was passed a `Settings` object; it now receives the URL. `verify_runtime_role` was given a connection; it now receives a session, and a schema-presence guard was added.
- Two seeding helpers used model fields that don't exist:
  - `UserSession` now uses `last_activity_at` and `absolute_expires_at`.
  - `HostApplication` now supplies `legal_name`, `contact_phone` and `property_address`.
  - Catalog rows are written through an `admin` context, as required by the 0003 RLS.
- The CSRF token is now bound to the session **hash**.
- Mixed credentials now expect the established `400 AMBIGUOUS_CREDENTIALS`, not 401.
- The Admin UPDATE check now asserts 0 affected rows and an unchanged status. Under forced RLS, a policy that never matches does not raise an error.

## 6. Coverage Confirmation

The seven PG identities cover the main paths. Several listed guarantees were **not** asserted by them, so the independent probe `probe_coverage.py` (**76/76 passed**) exercised each one against the real stack through `dormiostay_app`. Every outcome was read back from an independent transaction. `probe_redis.py` (**8/8 passed**) covered the Redis items.

| Guarantee | Evidence |
| --- | --- |
| Forced RLS, cross-account isolation, least privilege | PG 01 and 02. Grant catalog (§3). Probes: tenant B and owner B can't target the visit and get uniform `404 VISIT_NOT_FOUND` from the API. Their lists exclude other accounts' visits. A guest, or an empty or malformed `app.user_id` under the tenant or owner role, sees 0 rows. |
| Direct runtime bypass of actor-specific transitions and protected columns | All rejected with `42501`, or 0 rows: a tenant self-accepting, setting `proposed_datetime` or `owner_response_note`, completing from `pending`, or rewriting `requested_datetime`/`tenant_id`; an owner setting tenant completion, cancelling `pending` (D3), confirming directly, accepting with a proposed time, or marking `no_show` early (D1); Admin UPDATE; DELETE on `visits`; UPDATE and DELETE on `visit_events`. The probe re-read the visit and its event log afterwards and found both unchanged. |
| Participant functions cannot be spoofed | The runtime role cannot execute `dormiostay_lookup_visit_participants` (`42501`), so caller role and id cannot be supplied as arguments. `dormiostay_visit_participants` derives identity only from the transaction context. It returned no row for tenant B, owner B, Admin, a guest, the owner's id under the tenant role, or the tenant's id under the owner role. |
| D5 disclosure | The tenant receives no phone in `pending`, `reschedule_requested`, `cancelled` or `no_show`. The phone is disclosed in `accepted`, `confirmed` and `completed`. The owner never receives `owner_phone` and does receive `tenant_name`. The tenant never receives `tenant_name`. No other profile fields are returned. |
| Append-only, accurate events | No UPDATE or DELETE privilege or policy. Spoofed `actor_id`, spoofed `actor_role`, a `to_status` that doesn't match the parent, and an event on another tenant's visit are all rejected. The reschedule, no-show and completion flows record exact `(action, from_status, to_status, actor)` chains with the effective `scheduled_datetime`. |
| No partial writes on failure | PG 07 (transition rollback). The probe also forced a failure after the create insert and after the transition flush: no visit and no event remained in either case. |
| Concurrent duplicates | PG 05 (`[201, 409]`, `VISIT_ALREADY_ACTIVE`). The probe sent 4 simultaneous creates and got `[201, 409, 409, 409]`, with exactly 1 visit and 1 event persisted. |
| Serialized concurrent transitions | PG 06. In the probe, simultaneous accept, reject and propose-new-time produced exactly one winner and two `409`s. The event chain is linear (each `from_status` equals the previous `to_status`) and ends at the final status. |
| Redis rate limit and fallback | The Redis gate covers 10/day, then `429`, and the stricter 5/day in-memory fallback during an actual Redis outage. The probe confirmed that the DB 15 key exists, has a TTL within 24 h, and contains no raw identifier, and that other tenants are unaffected. On the real `POST /visits` path, 10 requests return `201` and the 11th returns `429` with `private, no-store` and `Retry-After`. |
| No-store, including authorization errors | Unit regression for defect 2. Probes against the real stack: anonymous PATCH (403, because CSRF/Origin is checked before authentication), invalid Bearer 401, missing CSRF 403, wrong Origin 403, owner create 403, `FORBIDDEN_ACTION` 403, foreign and malformed ids 404, unknown action 422, illegal transition 409, schedule 422, rate limit 429, and list/status filter 200. All responses carry `private, no-store`. |
| Scheduling, effective time, no-show, completion | Past times, times more than 30 days ahead and naive datetimes return `422`. A rescheduled visit whose requested time has passed but whose proposed time is still in the future is refused no-show (`VISIT_NOT_YET_DUE`). The positive no-show path is covered after the effective time. A tenant can't complete a `pending` visit (409), an owner can't confirm completion (403), and a tenant completing an `accepted` visit sets `tenant_confirmed_completed_at` without overwriting the owner's note. A `completed` visit can't be cancelled. D3 owner cancellation is covered. |

**Unit tests (7/7).** The transition-matrix test runs every one of the 3 roles × 7 actions × 8 statuses (168 combinations) through `transition_visit`. It asserts the exact outcome for each combination: `403 FORBIDDEN_ACTION`, `409 INVALID_VISIT_TRANSITION`, or the exact target status. It is therefore a meaningful check of actor/action/status legality. It does **not** check side effects (event arguments, `proposed_datetime`, the completion timestamp, note ownership); the integration probes above cover those. The other tests cover IST→UTC normalisation, the 30-day window, early no-show and the AUTH-02 gate. Two regressions were added (defects 1 and 2).

## 7. Regression Scope

| Check | Result |
| --- | --- |
| Static impact of 0011 | `upgrade()` adds new objects only. Its `ALTER` and `REVOKE` statements target only `visits`, `visit_events` and the new functions, so no existing table, policy, function or grant changes. In CI, every earlier PG gate runs at its own earlier head. Only the T-29 gates run after `0011`. |
| T-28 PG gate at head `0011` | **9/9 passed**; `T28_PG_CI_ENFORCEMENT_PASSED: total=9, mandatory=9`. This ran on a second temporary disposable database `dormiostay_t03_test_t28`, the only name T-28's guard accepts locally. It was absent beforehand and dropped afterwards. |
| `0011` downgrade and re-upgrade | On the same temporary database: the downgrade removed `visits` and all 3 T-29 functions and kept T-28 data. The re-upgrade restored them. `alembic heads` shows `0011_visits (head)`. |
| T-18, T-20, T-22 PG at head `0011` | 1/1, 1/1, 3/3 passed. |
| T-06 PG at head `0011` | 6 of 7 failed with `new row violates row-level security policy for table "users"`. The failure is identical at head `0010` with no 0011 present, so **0011 does not cause it**. T-06 is written for head 0002, which is where CI runs it; `users` RLS arrives in 0003. This is not a T-29 regression. |
| T-08, T-19, T-27 Redis | 4/4, 1/1, 4/4 passed. |
| Full backend (default offline) | **906 passed, 75 skipped**, versus the earlier 904/75. The extra 2 are the new regressions; the skips are the same env-gated DB/Redis cases. This was rerun because the shared `request_id.py` middleware changed. After formatting, the affected unit subset was rerun: 42 passed. |
| Static | `ruff check .` clean, `ruff format --check .` clean (165 files), `mypy app` (82 files) clean, `git diff --check` clean. |
| Not rerun | Web and Mobile suites (unchanged and out of scope). T-24 and T-27 PG gates: their guards accept only the existing shared `dormiostay_t03_test_t24`, which was deliberately not modified, and 0011 changes none of their objects. |

## 8. Cleanup

- Both disposable databases created for this run (`dormiostay_t03_test_t29`, `dormiostay_t03_test_t28`) were dropped. The database and role inventory was **identical** to the initial snapshot (`cluster-before.txt` equals `cluster-after.txt`).
- Redis DB 15 had 8 test keys before cleanup. `FLUSHDB` was run on DB 15 only, leaving **0** keys, the recorded initial state. The loopback forwarder was stopped and nothing listens on port 6379.
- Docker Desktop was quit and restored to its initial **stopped** state. One orphaned `docker-agent` helper spawned by this session's launch was terminated by PID. The containers were not recreated.

## 9. Limitations and Open Items

- **Resolved: tenant completion timing.** Previously completion was allowed before the scheduled time. The owner approved D6, which is now implemented (§12).
- **Resolved: event forging through direct runtime SQL.** Previously a participant connected as `dormiostay_app` could append an extra event. The owner approved D7, which is now implemented (§12).
- **Event note binding.** The only caller-supplied part of an event is its optional note. It is passed through the transaction-local `app.visit_event_note` setting, and the trigger consumes and clears it. A participant can therefore annotate only their own legitimate status change, never create an event.
- **`system` context.** As on every table, a runtime session that sets `app.role='system'` passes the protection trigger's actor-specific branches. Under D7, however, a `system`-context **status change** is refused (it would have no participant actor), so it cannot produce unrecorded history. Other `system` updates of mutable columns remain the existing trust model.
- **Clock source.** The database D1/D6 checks use `clock_timestamp()` and the service uses application time. Skew at the boundary is mapped to `409`, not a 500.
- **T-06 historical-schema assumption.** The T-06 PostgreSQL suite seeds users without an RLS context and is designed for the 0002 head, where CI runs it. Run at head 0003 or later (including 0010 without 0011), 6 of its 7 tests fail identically. This is a property of that historical gate, not a 0011 regression, and it was deliberately not altered.
- **Local owner role.** Locally, the migration owner `dormiostay_local_admin` is a superuser. CI uses `neondb_owner`. The participant function filters explicitly by caller, so its correctness does not depend on the owner's RLS bypass. CI will confirm this under `neondb_owner`.
- **Resolved: checker unit tests.** T-29 now has permanent checker unit regressions in `test_t29_visits.py`, following the T-27/T-28 convention (§12).

## 10. Release Gates (unchanged, open)

- CI on the final PR revision (all `ci.yml` jobs, including the T-29 PG and Redis gates and `ruff format --check`).
- Hosted `0011_visits` migration and runtime grants (`DB-02`, `DB-06`, `DB-07`), each requiring separate owner authorization.
- Public authentication activation (`AUTH-02`, `AUTH_ENDPOINTS_ENABLED=false`) and every existing Web, Mobile, OPS and accessibility pre-release gate.
- Deferred: T-30, T-30M, T-31 (notifications and emails), T-31M, reviews, and Admin visit endpoints and UI.

## 11. Final Candidate Inventory (SHA-256)

There are 20 candidate paths, the same set as in every earlier round. The index is empty and nothing is staged. `Icon\r` is excluded and preserved. "(§13)" marks paths changed by the room-policy and concurrency corrections since the `pre-room` checkpoint.

**Aggregate fingerprints.** Each is the SHA-256 of the per-file `sha256sum` manifest (`<digest>  <path>` lines) sorted by path.

- **Payload** (the 19 paths other than this report): `3dfeae9564fd86367c00d185f1200f4edffc3116667b67b5f99896601f32ed3c`.
- **Report** and **Full** (all 20 paths) depend on this file's own bytes. They are recorded in `.agents/t29-evidence/checkpoint/sha256-room-final.txt` and in the hand-off message.

| State | Path | SHA-256 |
| --- | --- | --- |
| modified | `.github/workflows/ci.yml` | `4900fecf2a151a9c6877479a4595c2716cc53a93467943a6216110c09ab3d110` |
| modified | `apps/api/app/core/request_id.py` | `4c9530028f2a42425ca9e6ddf40416d93678fee5266352b786050c725ee6cb77` |
| modified | `apps/api/app/db/models/__init__.py` | `b7501c8e2173b6ea0855199f90342035a8066e0d3a38fd9e77ef98cd05929f31` |
| modified | `apps/api/app/main.py` | `fc148fb10fea30c9ad2236f03adcf17c8723f908c02271a8abf90d61de311e0f` |
| modified | `apps/api/scripts/check_t06_pg_junit.py` | `04a9069220203fa9af7064e3581574676a49c8036582cfaa403088e00f528a47` |
| modified | `apps/api/scripts/check_t08_redis_junit.py` | `df73bf0cab50f77b4b22ec0612cb9d05eac09e3a3e57c6c9cb7b4f2ee35fc6ae` |
| modified | `apps/api/tests/unit/test_models.py` | `6f4e7503432667b5bafcc020e9d6496a45cbd45aae0e301f41062b7a2387ba27` |
| modified | `apps/api/tests/unit/test_t28_saved_properties.py` | `f7901e2b9e8bb591c2c2d5229040f6066972853c094d8333c7f489c9582540ac` |
| modified | `docs/Feature Ticket List.md` | `624877f8311c80d631d0a20f6209657f17f822da5575c3c6ed1afe45721f8438` |
| modified (§13) | `docs/Operational Readiness Checklist.md` | `5e67634c0e928f81deab2cc064fae460d960cd3c68da5ce89e273fb44473ed8c` |
| modified | `docs/Security and Access Document.md` | `bbaec32a51c500c073aad96e68076508ddec80edf9f4219154f435355219b78a` |
| new (§13) | `apps/api/alembic/versions/0011_visits.py` | `80355102b23dc004300c37e5651d9a5d60a65747896bf7ca8f8d789f372b8878` |
| new | `apps/api/app/api/v1/visits.py` | `0eb77614d7044d89de562fee9f7fdc3fa61276214f68e9202ea11b1e98c7ff76` |
| new | `apps/api/app/db/repositories/visit_repo.py` | `ccb6c566bc0ad776725f199e639e70b0722bfc094cccf85d7d099e8011f46b58` |
| new | `apps/api/app/schemas/visit.py` | `e1effb0022b42f031b741341b1e65023846da769a0746e0acf8d9846977facd8` |
| new | `apps/api/app/services/visit_service.py` | `e2f56c588819500efc57332834a0e630c0e2404a4b8f652cb7d253832077d48a` |
| new (§13) | `apps/api/tests/integration/test_t29_visits_postgres.py` | `1860ffe94d3490f065eb11d10a7df31061cbafaa5168a75aa5fc6fe4ff9fe893` |
| new | `apps/api/tests/integration/test_t29_visits_redis.py` | `9a4d89cbf2aac4b0abb7a0edcc71d820edb8e2d23915690de4fa61ec819c9b6c` |
| new (§13) | `apps/api/tests/unit/test_t29_visits.py` | `1aefc676884e823ffa359315a4bd0b5ad7b894667d7d4de272062001a2c0760e` |
| new (§13) | `docs/T-29 Verification Report.md` | Recorded in `.agents/t29-evidence/checkpoint/sha256-room-final.txt` (a file cannot contain its own digest). |

Retained evidence (JUnit XML, probe, checker, grant, policy and mypy outputs, cluster and Redis snapshots, harness and probe scripts) is under `.agents/t29-evidence/`, with the D6/D7 round in `d6d7/` and this round in `room/`. That directory is git-ignored and contains no credentials or session tokens.

## 12. D6/D7 Corrections and Final Verification

### 12.1 Implementation

**D6 (completion timing).**

- **Service** (`visit_service.transition_visit`): for `tenant-confirm-completed`, as for `mark-no-show`, `COALESCE(proposed_datetime, requested_datetime)` must be at or before the timezone-aware UTC request time, otherwise `409 VISIT_NOT_YET_DUE` ("Cannot confirm the visit as completed before its scheduled time."). This check runs before anything is mutated or bound.
- **Database** (`dormiostay_protect_visit_columns`, tenant branch): a completion is rejected with `42501` if the effective time is later than `clock_timestamp()`, or if `tenant_confirmed_completed_at` precedes the effective time.
- **Boundary skew:** if the database rejects a completion or no-show that the service accepted, the service maps it to the same 409.
- **Unchanged:** tenant-only completion and all existing authorization and transition rules.

**D7 (event integrity).** This follows the repository's existing trusted-writer pattern (0007 `dormiostay_apply_listing_submission`: an AFTER trigger, a transaction-local binding, and a `system` writer context).

- **Writer:** a new AFTER INSERT/UPDATE trigger `record_visit_event` on `visits`, using `dormiostay_record_visit_event()` (`SECURITY DEFINER`, `SET search_path = pg_catalog`, `PUBLIC` revoked). It writes exactly one event per creation and per status change.
- **Derived fields:** actor, actor role, action, `from_status`, `to_status` and `scheduled_datetime` come from the row change and the transaction identity.
  - Creation is attributed to the requesting tenant, with the visit message as the note.
  - A transition's action follows from its target status. The BEFORE trigger has already validated legality.
- **Refusals:** an update that leaves the status unchanged records nothing. A status change without a tenant or owner actor (for example in `system` context) is refused.
- **Write mechanics:** the writer switches to the `system` context only for its own insert, then restores the caller's role and user id, so the rest of the request keeps its identity. A failure anywhere in the statement or transaction rolls back the change and its event together.
- **Note:** this is the only caller-supplied value. The service binds it through `app.visit_event_note` before mutating the visit (avoiding autoflush ordering problems); the trigger consumes and clears it.
- **Service:** the service no longer writes events. `visit_repo.append_visit_event` was removed, `create_visit_with_event` became `insert_visit`, and `bind_visit_event_note` was added. Service and database therefore cannot both write an event.
- **Policy:** the `visit_events` INSERT policy now admits only the internal `system` writer context.

### 12.2 Final runtime grants (applied exactly, identical to `ci.yml`)

- `GRANT SELECT ON TABLE public.visits TO dormiostay_app;`
- `GRANT INSERT (id, property_id, room_configuration_id, tenant_id, requested_datetime, message) ON TABLE public.visits TO dormiostay_app;`
- `GRANT UPDATE (status, proposed_datetime, owner_response_note, tenant_confirmed_completed_at, updated_at) ON TABLE public.visits TO dormiostay_app;`
- `GRANT SELECT ON TABLE public.visit_events TO dormiostay_app;`
- `GRANT EXECUTE ON FUNCTION public.dormiostay_visit_participants(uuid) TO dormiostay_app;`

The `visit_events` INSERT grant was **removed**, a narrowing of least privilege. The catalog (`d6d7/grant-evidence.txt`) confirms the following on the rebuilt database:

- On `visit_events` the runtime role has SELECT only, with no table or column INSERT/UPDATE/DELETE.
- The `visits` column grants are unchanged.
- Both triggers are enabled.
- The runtime role cannot execute the event writer or the participant lookup.

### 12.3 Fail-before / pass-after

I temporarily swapped in the pre-D6/D7 migration, service and repository from the checkpoint (restoring them afterwards, verified identical by byte comparison), and built the disposable database with the pre-change grants:

| Regression | Before D6/D7 | After D6/D7 |
| --- | --- | --- |
| PG 01: runtime role has no INSERT on `visit_events`; forged events denied | **Failed** (`assert not True`: privilege present). Demonstration: a tenant appended a fabricated `accept` event, and it was accepted (`d6d7/forgery-before.txt`) | Passed. The forgery is rejected with `42501` (`d6d7/forgery-after.txt`) |
| PG 03: premature completion (API 409, database 42501); completion through the rescheduled time | **Failed** (`assert 200 == 409`) | Passed |
| PG 07: a direct creation records its `create` event; failure after flush leaves no partial event | **Failed** (no `create` event recorded) | Passed |
| Unit: 4 D6 tests; matrix (note bound once, no event written by the app); insert issues only a visits statement | **6 failed** | 14/14 passed |

### 12.4 New and amended regressions (no new checker identities)

- **PG 01 (D7):**
  - no table or column INSERT privilege on history;
  - direct creation records exactly one `create` event;
  - forged `cancel`, `accept` and `create` events by the tenant, and a forged event in `system` context, are all denied (`42501`);
  - a `system`-context status change is refused;
  - the writer is `SECURITY DEFINER` and not executable by the runtime role;
  - a direct legal transition is recorded once, attributed to the actor, with the bound note consumed and cleared, and the caller's role restored afterwards;
  - UPDATE and DELETE on history are denied, and the history is unchanged afterwards.
- **PG 03 (D6):**
  - a confirmed visit whose rescheduled time is still ahead gets `409 VISIT_NOT_YET_DUE` (no-store), and the direct database update is denied (`42501`);
  - no event is recorded for either attempt;
  - a confirmed visit whose original time is still ahead but whose rescheduled time has passed completes successfully, with the exact chain `create → propose_new_time → confirm_new_time → tenant_confirm_completed`, each step's actor, and the tenant's note.
- **PG 06 (D7, concurrency):** exactly one event for the single winning transition, none for the loser. The accept/cancel race leaves a linear chain whose length matches the successful operations.
- **PG 07 (D7, rollback):**
  - a failure after the flush has written the transition and its trigger-generated event leaves the visit `pending` with only its `create` event;
  - the no-show chain carries the correct actors.
- **Unit (`test_t29_visits.py`, now 14):**
  - **D6 tests:**
    - premature completion is a no-store conflict that leaves the visit unchanged;
    - exact boundary: refused 1 µs before the effective time, allowed exactly at it (given with a non-UTC offset), and the completion time is stored as UTC;
    - confirmed visits use the rescheduled time in both directions;
    - a boundary rejection by the database maps to the conflict.
  - **D7 checks:** the matrix test asserts that a successful transition binds the note once and a refused one binds nothing; the insert regression asserts the application never adds an event.
  - **CI contract:** `test_ci_applies_0011_after_the_t28_gate_without_event_insert_grant` checks the step order and that no history INSERT, UPDATE or DELETE grant exists.
  - **Permanent checker regressions:** `test_t29_junit_enforcement_checkers`, parametrised for PG (7) and Redis (1) using the T-27 convention.
    - Accepts valid evidence.
    - Rejects unsafe or missing configuration.
    - Rejects missing, duplicate and wrong-module identities.
    - Rejects skipped, error and failure records.
    - Rejects malformed XML, contradictory totals and an extra suite.
    - Checks that the identities match the integration module's definitions, with no duplicates.

### 12.5 Final results (disposable database rebuilt from the final files)

| Check | Result |
| --- | --- |
| Migration chain | `create → 0002 → 0003 → 0004 → 0005 → 0007 → t20 → 0008 → 0009 → 0010 → 0011_visits` with the final grants (§12.2); single head `0011_visits` |
| T-29 PostgreSQL gate | **7 passed**; JUnit `tests=7 failures=0 errors=0 skipped=0`; `T29_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7` |
| T-29 Redis gate | **1 passed**; `T29_REDIS_CI_ENFORCEMENT_PASSED: total=1, mandatory=1` |
| Independent probes | `probe_coverage.py` **91/91** (the earlier 76 updated for D6/D7, plus D6/D7 additions: Admin read-only and participant-only history visibility, no forgery by tenant, owner or `system`, exact chains with bound notes); `probe_redis.py` **8/8** |
| T-28 compatibility at `0011` | **9/9**; `T28_PG_CI_ENFORCEMENT_PASSED: total=9, mandatory=9`, on a temporary `dormiostay_t03_test_t28` (dropped) |
| `0011` downgrade and re-upgrade | Downgrade removes `visits` and all 4 T-29 functions (including the event writer) and keeps T-28 data. Re-upgrade restores them; single head |
| T-29 unit tests | **14/14** |
| Full backend (once, final revision) | **913 passed, 75 skipped**: the previous 906 plus 7 new unit tests (4 D6, 1 CI grant contract, 2 checker parametrisations); skips unchanged (env-gated DB/Redis cases) |
| Static | `ruff check .` clean; `ruff format --check .` 165 files formatted; `mypy app` 82 files clean (scope: `app` only — CI runs full `mypy`, which this round did not run; corrected in §13.4); `git diff --check` and untracked-file whitespace clean |
| Reused (unchanged files) | T-18/T-20/T-22 PG and T-08/T-19/T-27 Redis results from §7. 0011 still alters no existing object, and those gates run before 0011 in CI. The T-06 limitation is recorded in §9. |
| Not run | Web, Mobile and native tooling; T-24/T-27 PG gates (guard-locked to the shared `dormiostay_t03_test_t24`, which was not modified) |

### 12.6 Cleanup (this round)

- Docker Desktop was **stopped** at the start of this round and was started to run the gates; the existing containers were reused, not recreated.
- `dormiostay_t03_test_t29` and the temporary `dormiostay_t03_test_t28` were dropped. The database and role inventory is **identical** to this round's initial snapshot, which also equals the first round's baseline.
- Redis DB 15 held 4 test keys and was flushed (DB 15 only) back to its recorded initial **0** keys. The loopback forwarder was stopped and nothing listens on port 6379.
- Docker Desktop was quit and is again fully **stopped**: no Docker processes remain and the engine is down.
- Both worktree records, historical branches and `Icon\r` are preserved.
- No provider calls and no hosted changes.

## 13. Room Policy and Concurrency Evidence Corrections (final)

Independent technical review accepted D1–D7 and raised two findings. Both are corrected here; runtime grants are unchanged. Migration `0011_visits` is still unreleased and was amended in place; no released migration was touched. The pre-correction candidate (the 20 paths matching payload `af1bb961…d5bb4`, report `5a0b97b2…c0db`, full `0bdb058e…c1ae`) was verified file by file and saved recoverably in `.agents/t29-evidence/checkpoint/pre-room/`.

### 13.1 Finding 1: room ownership correlation in `visits_insert`

**Defect.** The policy's room check was written as `rc.id = room_configuration_id AND rc.property_id = property_id`. Inside the subquery over `room_configurations rc`, the unqualified `property_id` resolves to the inner table's own column. PostgreSQL stored the expression as `rc.property_id = rc.property_id`, which is always true (`room/policy-before.txt`).

**Reproduced before editing** (`tools/demo_room_mismatch.py`, `room/room-mismatch-before.txt`). The setup was an active, verified tenant; two visible approved listings A and B; and an active room of B. A direct runtime-role INSERT of a visit for A with B's room returned `MISMATCHED_ROOM_INSERT_ACCEPTED persisted_visits=1 persisted_events=1`. The API path was not affected, because the service validates the room first; only the database guarantee was broken.

**Correction.** Every outer reference in the T-29 policy fragments is now table-qualified:

- `visits.tenant_id`, `visits.property_id` and `visits.room_configuration_id` in `visits_select`, `visits_insert` and `visits_update`;
- `visit_events.visit_id` in `visit_events_select`.

A comment in the migration records why.

**Other policies inspected.** No other T-29 policy had an accidental inner correlation. None of the other subquery tables has a column named like the outer reference: `users` has no `tenant_id`, `properties` has no `property_id` or `visit_id`, `room_configurations` has no `room_configuration_id`, and `visits` has no `visit_id`. Only `room_configurations.property_id` collided. The deparsed policies before the change already showed every other reference bound to `visits.`/`visit_events.`.

**After the correction.**

- PostgreSQL stores `rc.id = visits.room_configuration_id` and `rc.property_id = visits.property_id` (`room/policy-after.txt`).
- The reproduction now returns `MISMATCHED_ROOM_INSERT_REJECTED sqlstate=42501 persisted_visits=0 persisted_events=0` (`room/room-mismatch-after.txt`).
- The catalog grants are byte-identical to the accepted D6/D7 set (`room/grant-evidence.txt`).

**Regression (PG 04, extended; no new identity).** Using direct runtime-role INSERTs that bypass service validation:

- The test first confirms the tenant can see both listings and the foreign room as active. Only the correlation can therefore refuse the insert.
- A foreign active room and an inactive room of the visit's own property are each refused with `42501`. An independent transaction confirms that neither the visit nor any visit event persisted.
- A correctly matched active room and an optional (`NULL`) room both succeed, each with exactly one `create` event attributed to the tenant.

### 13.2 Finding 2: deterministic concurrency evidence (PG 05 and PG 06, rewritten)

Both tests now drive real PostgreSQL contention instead of `asyncio.gather`. Shared helpers in the test module:

- `_await_lock_wait_on` waits, with a bound, until `pg_stat_activity` shows a backend whose `pg_blocking_pids` contains the holder's backend PID with `wait_event_type = 'Lock'`. It probes in a fresh transaction each time and asserts the competing request is still pending.
- `_settle` completes the competing request within a bound and cancels it on failure.
- The 10 s bound applies to both waits. Every holder transaction rolls back on any failure, so the waiter is always released.

**PG 05 (duplicate creation).**

1. The tenant's first creation runs through `visit_service.create_visit` inside a transaction the test keeps open. This holds the uncommitted `uq_visits_active_tenant_property` entry.
2. The competing API `POST` is started and observed waiting on the holder.
3. The holder commits. The waiter then fails on the unique index and returns `409 VISIT_ALREADY_ACTIVE` with no-store.
4. An independent transaction confirms exactly one visit for the pair, which is the holder's `pending` visit. There is exactly one visit event for the pair: its `create` event, attributed to the tenant.
5. Terminal recreation is unchanged.

**PG 06 (conflicting transitions).** The holder is the owner's `accept`, run through `visit_service.transition_visit` with its row lock (`SELECT … FOR UPDATE`, then the update) held open. The competing API `PATCH` is observed blocked on that lock, then the holder commits first.

- **Mutually exclusive (`accept` vs `reject`):** the waiter re-reads `accepted` and returns `409 INVALID_VISIT_TRANSITION` (no-store). The final status is `accepted`. The exact history is `create (tenant) → accept (owner, pending→accepted)`.
- **D3, sequentially legal (`accept` then tenant `cancel`):** the waiter succeeds from `accepted` with `200`. The final status is `cancelled`. The exact history is `create → accept (owner) → cancel (tenant, accepted→cancelled)`. The legal sequence is never rejected, and the earlier `{200, 409}` ambiguity is gone.

**Observed contention** (printed by the tests; `room/fail-before.txt`, `room/pass-after.txt`):

| Run | PG 05 | PG 06 accept→reject | PG 06 accept→cancel |
| --- | --- | --- | --- |
| Pre-fix schema | waiter 499 blocked by 497, `Lock/transactionid` | waiter 502 blocked by 500, `Lock/transactionid` | waiter 502 blocked by 501, `Lock/transactionid` |
| Final schema | waiter 574 blocked by 572, `Lock/transactionid` | waiter 577 blocked by 575, `Lock/transactionid` | waiter 577 blocked by 576, `Lock/transactionid` |

PG 05 and PG 06 were repeated five more times on the final schema: `2 passed` each time (`room/concurrency-repeat.txt`).

### 13.3 Fail-before / pass-after

| Run | Schema | Result |
| --- | --- | --- |
| Before | Unfixed `0011` (candidate as accepted), final test file | `1 failed, 6 passed`, pytest exit 1. PG 04: `Failed: DID NOT RAISE DBAPIError` on the foreign-room insert (`room/t29-pg-junit-fail-before.xml`) |
| After | Disposable database rebuilt from the final files and exact grants | `7 passed`, pytest exit 0 |

PG 05 and PG 06 strengthen the evidence; they did not fix a product defect, so they pass on both schemas.

### 13.4 Static-check correction: full CI `mypy`

CI runs `uv run --no-sync mypy`, which with the project configuration checks `app`, `tests`, `alembic` and `scripts`. Earlier rounds ran only `mypy app`. On the accepted candidate the full run reported **20 errors, all in the two T-29 test files** (`room/mypy-full-before.txt`), so the CI `mypy` step would have failed.

The errors were corrected in the test files only, following the T-28 unit-test conventions:

- The tests patch the `visit_repo` module directly instead of `visit_service.visit_repo`. It is the same module object, so the patched behaviour is identical.
- `VisitPatchRequest` is imported from the schema module.
- Fake actors are typed `Any`.
- `# type: ignore[call-arg]` is used for alias-keyword `Settings`, matching T-28.
- Two narrow ignore codes were corrected.

No application code changed for this. The full `mypy` now reports `Success: no issues found in 165 source files`.

### 13.5 Final results

| Check | Result |
| --- | --- |
| Migration chain | `create → … → 0010 → 0011_visits` with the exact §12.2 grants (unchanged); single head `0011_visits` |
| T-29 PostgreSQL gate | **7 passed**, pytest exit 0; JUnit `tests=7 failures=0 errors=0 skipped=0`, all seven identities `test_t29_01` … `test_t29_07`; `T29_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`, checker exit 0 (`room/t29-pg-junit-final.xml`, `room/checker-final.txt`) |
| Room and concurrency regressions | PG 04, 05 and 06 within the gate; PG 05/06 also passed 5 repeats |
| T-28 compatibility at `0011` | **9 passed**; `T28_PG_CI_ENFORCEMENT_PASSED: total=9, mandatory=9`, checker exit 0, on a temporary `dormiostay_t03_test_t28` (dropped) |
| `0011` downgrade and re-upgrade | Clean; T-28 data kept; single head (`room/downgrade-cycle.txt`) |
| T-29 unit tests | **14 passed** (including the permanent checker regressions) |
| Full backend (once, final revision) | **913 passed, 75 skipped**, exit 0; skips are the unchanged env-gated DB/Redis cases |
| Static | `ruff check .` clean; `ruff format --check .` 165 files formatted; full `mypy` 165 files clean; `git diff --check` and untracked-file whitespace clean |
| Reused (implementation unchanged) | T-29 Redis gate `1/1` and Redis probes (§12.5): the rate-limit path is untouched. Web and Mobile: not affected. Historical T-18/T-20/T-22/T-27 evidence as recorded earlier |
| Not run | Web, Mobile and native tooling; Redis; providers; the independent D1–D7 probes (accepted, behaviour unchanged) |

### 13.6 Cleanup (this round)

- Docker Desktop was stopped at the start of this round and was started to run the gates; the existing containers were reused, not recreated. No Redis forwarder was needed.
- `dormiostay_t03_test_t29` and the temporary `dormiostay_t03_test_t28` were dropped. The database and role inventory is **identical** to this round's initial snapshot, which also equals the earlier baseline.
- Redis DB 15 remained at **0** keys.
- Docker Desktop was quit again (state recorded in the final message).
- Both worktree records, historical branches and `Icon\r` are preserved.
- No staging, commits, pushes, PR, merges, provider calls, hosted changes or T-30 work.

---

## 14. Concurrency Test-Lifecycle Correction (Focused Re-Verification)

**Correction (`test_t29_visits_postgres.py` only; no production, migration, grant, or business-rule changes):**

- Added shared helper `_cancel_and_drain(competitor)` and wired it into `_settle`, `test_t29_05_concurrent_duplicate_creation_and_terminal_recreation`, and `_held_transition_race`.
- Whenever a pending competitor task is cancelled on failure or timeout, `_cancel_and_drain` cancels the task if not done, awaits `asyncio.wait_for(competitor, _CONTENTION_TIMEOUT_S)`, handles expected `asyncio.CancelledError`, retrieves any task exception, and avoids masking an in-flight test failure (`sys.exc_info()[0] is not None`) while surfacing unexpected cleanup errors on normal paths.
- Because the `finally` blocks sit outside `async with verified_transaction(...)`, the holder transaction is rolled back and released before `_cancel_and_drain` runs, and the competitor task finishes before `httpx.AsyncClient` and `engine.dispose()`.

### Failure-injection evidence

- Deliberately injected `raise AssertionError("deliberate failure after contention")` after `_await_lock_wait_on` in `test_t29_05` and printed `T29_05_CLEANUP_DONE={competitor.done()}` in `finally`.
- Observed output: `T29_05 contention: waiter=109 blocked_by=107 wait=Lock/transactionid`, `T29_05_CLEANUP_DONE=True`, and `AssertionError: deliberate failure after contention` (pytest exit `1`).
- Removed the temporary failure injection immediately afterward.

### Targeted verification results

| Check | Command / Scope | Result |
| --- | --- | --- |
| **T-29 PostgreSQL gate** | `uv run --no-sync pytest tests/integration/test_t29_visits_postgres.py -v -s --junitxml=/tmp/t29-pg-junit.xml` | **7 passed**, pytest exit `0` |
| **PG enforcement** | `uv run --no-sync python scripts/check_t06_pg_junit.py --suite t29 /tmp/t29-pg-junit.xml` | `T29_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`, exit `0` |
| **Deterministic contention** | PG 05; PG 06 `accept->reject`; PG 06 `accept->cancel` | `waiter=156 blocked_by=146`; `waiter=159 blocked_by=157`; `waiter=159 blocked_by=158` (all `Lock/transactionid`) |
| **Static checks** | `ruff check .`, `ruff format --check .` (165 files), `mypy` (165 files), `git diff --check` | All passed, exit `0` |
| **Reused evidence** | All previously accepted backend, Redis (`1/1`), Web, Mobile, migration, and security evidence | Unchanged; not repeated |

### Cleanup confirmation

- Dropped `dormiostay_t03_test_t29`; PostgreSQL cluster database inventory restored to the exact 11-database baseline.
- Removed `/tmp/t29-pg-junit.xml` and quit Docker Desktop (`DOCKER_STOPPED`).
- Preserved the 20-path candidate, `Icon\r`, worktree registrations, and historical branches without staging, committing, pushing, or modifying hosted infrastructure.

---

## 15. Final Independent Technical Acceptance & Publication Authorization

- **Independent acceptance:** All D1–D7, `visits_insert` room-ownership correlation, deterministic PostgreSQL concurrency, full CI `mypy` (165 files), and `_cancel_and_drain` cancellation-cleanup findings are closed.
- **Independently executed cancellation-helper checks:** `4/4` passed, exit `0`.
- **Consolidated accepted evidence:**
  - Backend full suite: `913 passed, 75 skipped` (exit `0`).
  - T-29 unit tests: `14/14` passed.
  - T-29 PostgreSQL mandatory gate: `7/7` (`T29_PG_CI_ENFORCEMENT_PASSED: total=7, mandatory=7`).
  - T-29 Redis mandatory gate: `1/1` (`T29_REDIS_CI_ENFORCEMENT_PASSED: total=1, mandatory=1`).
  - T-28 compatibility at `0011_visits`: `9/9` (`T28_PG_CI_ENFORCEMENT_PASSED: total=9, mandatory=9`).
  - Migration downgrade and re-upgrade cycle verified clean (`0011_visits`).
  - Full `mypy` (`165 files`), `ruff check .`, `ruff format --check .` (`165 files`), and `git diff --check` clean.
- **Evidence boundary:** The latest PostgreSQL failure-injection evidence (§14) was reviewed from this implementation report and was not independently rerun; separate raw injection logs were not located.
- **Owner authorization:** Controlled commit, push of `feat/t29-visit-requests`, and PR creation targeting `main` are authorized. Merge, hosted migration/grants, `AUTH-02` activation, notifications (T-31), and T-30/T-30M remain **not authorized** and deferred.

---

## 16. Visits with an Unavailable Listing (Correction)

**Branch:** `fix/t29-unavailable-property-visits`, from `origin/main` `22c9d3e80af6a69c3b45e26c22174811c6f5d91e`. Nothing is staged, committed or pushed.

### Defect

A tenant keeps their visit when its listing stops being visible to them, because `visits_select` depends only on the tenant. `fetch_visit_details_by_ids` used an inner join on `properties`, whose RLS hides the listing. So the visit had no details row:

- **List:** `total` counted the visit, and `items` silently dropped it.
- **Transitions:** `details[visit.id]` raised `KeyError` after the flush. The transaction rolled back, so the tenant got a 500 and could not cancel.

A probe on the unmodified source showed `total 1, items 0`, then `KeyError`, with the stored visit still `pending` and one event.

### Correction

| File | Change |
| --- | --- |
| `app/db/repositories/visit_repo.py` | `LEFT JOIN` on `properties`, so every readable visit has one details row |
| `app/services/visit_service.py` | The list no longer drops visits without details |
| `app/schemas/visit.py` | `property_name` and `property_slug` may be null |

**API behaviour.** The contract did not define this case for visits. The correction follows owner decision D3 of T-28 for unavailable listings: null, with no snapshot. No client uses `/visits` yet (T-30 and T-30M are not built).

| Field, when the tenant cannot see the listing | Value |
| --- | --- |
| `property_name`, `property_slug`, `room_sharing_type` | `null` |
| `property_id`, `room_configuration_id`, times, message, status, notes | Unchanged; they belong to the visit |
| `owner_phone` | At this point the D5 rule alone; §17 makes it `null` |
| `events` | `[]`; see the decision below |

No reason or listing status is returned. `GET /visits` totals, items and pages agree. Every tenant action in the state machine still works. A new request for the listing is still refused with `404 PROPERTY_NOT_FOUND`. The Owner's view is unchanged.

### Owner decision: history of a hidden listing

The `0011` policy `visit_events_select` joins `properties`, so the same RLS hides a visit's **history** from its tenant while the listing is hidden. Events are still written and stored, and the Owner still reads them, but the tenant receives `events: []`, including in the answer to their own cancellation. It returns if the listing becomes visible again. This predates the correction.

The owner has accepted `events: []` for hidden listings, with no migration or tenant event-history policy. T-30 clients should treat an empty `events` list as "history not available", since every visit has at least one event.

### Regressions

Two mandatory identities were added to the PostgreSQL gate (7 to 9). Both use real disposable PostgreSQL through `dormiostay_app`, and both failed on the unmodified source.

- **`test_t29_08`** suspends a listing through the real Admin moderation service. It checks total, items, filter and pages; that no name, slug, description, reason, Owner ID or phone appears; an unrelated visit and the Owner's list, compared in full; five refused transitions and a refused new request, with no write; cancellation with exactly one new event; a refused repeat; and the stored row and timestamps in a new transaction.
- **`test_t29_09`** suspends the Owner's account, which hides listings that stay `approved`. It checks every tenant transition (cancel from `pending` and `accepted`, confirm a new time, confirm completion), each with exactly one event. It also injects a failure after the flush and checks that status and event roll back together.

### Verification

Logs are at the ignored path `.agents/t29-evidence/unavailable/`.

| Check | Result |
| --- | --- |
| T-29 PostgreSQL gate at `0011_visits` | 9/9, `T29_PG_CI_ENFORCEMENT_PASSED` |
| T-29 PostgreSQL gate at `0012_owner_availability` | 9/9, checker passed |
| T-29 Redis gate (rate limit) | 1/1, `T29_REDIS_CI_ENFORCEMENT_PASSED` |
| Neighbouring PostgreSQL gates | T-28 at `0011` 9/9; T-23 at `0012` 12/12; T-22 at `0012` 3/3 |
| T-29 unit tests | 14/14 |
| Backend suite without database opt-in | 920 passed, 89 skipped (integration tests, which need the opt-in) |
| `ruff check`, `ruff format --check`, `mypy` | Passed (172 files) |

The disposable database was dropped, Redis database 15 was flushed, and the cluster snapshot matches the one taken before. Web and Mobile suites, CI and hosted systems were not exercised.

### Impact and gates

- **Migrations, grants, RLS, configuration and CI workflow:** no change. The expected identities in `check_t06_pg_junit.py` grew from 7 to 9.
- **Shared documents still to update:** the Feature Ticket List, Frontend Specification and Operational Readiness Checklist hold uncommitted T-23M changes, so they were left untouched. After T-23M is committed, add the null fields to the API contract, and the 9-identity gate and the history decision to the checklist.
- **Publication:** this working tree also holds the uncommitted T-23M candidate. A T-29 commit must stage only the paths below.
- All release gates in §10 remain open.

### Changed paths

- `apps/api/app/db/repositories/visit_repo.py`
- `apps/api/app/schemas/visit.py`
- `apps/api/app/services/visit_service.py`
- `apps/api/scripts/check_t06_pg_junit.py`
- `apps/api/tests/integration/test_t29_visits_postgres.py`
- `apps/api/tests/unit/test_t29_visits.py`
- `docs/T-29 Verification Report.md`
- `docs/Technical Architecture Document.md`

---

## 17. Owner Phone Privacy for Hidden Listings

**Owner decision.** A tenant may see the Owner's phone only when the visit's status reveals it (D5) **and** the tenant can still see the listing. This replaces the D5-only rule that §16 kept. Branch and base are as in §16.

**Cause.** `dormiostay_visit_participants` checks the caller and the visit status, not the listing, so the phone outlived the listing.

**Correction.** `fetch_visit_details_by_ids` in `visit_repo.py` returns the phone only when the joined `properties` row is present. That row is read under the tenant's own RLS, so one rule covers every way a listing can be hidden. The check and the phone come from the same statement. `0011_visits.py`, RLS and grants are unchanged.

| Tenant response | Pending | Accepted | Confirmed | Completed |
| --- | --- | --- | --- | --- |
| Listing visible, before and after | null | phone | phone | phone |
| Listing suspended, before | null | phone | phone | phone |
| Changes requested, before | null | phone | phone | phone |
| Owner suspended, before | null | phone | phone | phone |
| Host application not approved, before | null | phone | phone | phone |
| Any of the four, after | null | null | null | null |

The phone is returned again if the listing becomes visible again.

### Regressions

- **`test_t29_10`** (new) creates one visit per status for each of the four causes in the table. It checks the phone before hiding, as the D5 positive control, and after. It also checks that name, slug and room type are null, `events` is `[]`, and that no phone, Owner ID or moderation reason appears anywhere in the response. For the two reversible Owner causes it then checks that the D5 rule applies again.
- **`test_t29_08`**: the assertion that allowed the phone after suspension now requires null. This is the only expectation that changed.
- **`test_t29_09`** now gives the Owner a phone, and requires null in the list and in the answer to every tenant transition, including those that end in `confirmed` and `completed`.

All three failed on the source as it was after §16. The cancellation, event and rollback checks are unchanged.

### Verification

Logs are at the ignored path `.agents/t29-evidence/phone/`.

| Check | Result |
| --- | --- |
| T-29 PostgreSQL gate at `0011_visits` | 10/10, `T29_PG_CI_ENFORCEMENT_PASSED` |
| T-29 PostgreSQL gate at `0012_owner_availability` | 10/10, checker passed |
| Neighbouring PostgreSQL gates | T-28 at `0011` 9/9; T-23 at `0012` 12/12; T-22 at `0012` 3/3 |
| T-29 unit tests | 14/14 |
| `npm run env:check`, `ruff check`, `ruff format --check`, `mypy` (172 files), `git diff --check` | Passed |

The disposable database was dropped and the cluster snapshot matches the one taken before. The Redis gate and the backend suite in §16 were not repeated. CI, hosted systems and devices were not exercised.

### Remaining limitations and gates

- The database function still returns the phone by status alone. Only the API service role can execute it, and the visit query is its only caller in the application. Any new caller must apply the same visibility rule.
- The mandatory T-29 PostgreSQL gate now has 10 identities; this replaces the 9 in §16, including in the pending checklist update.
- This section adds `docs/Security and Access Document.md` to the changed paths in §16. All other gates in §10 and §16 remain open.
