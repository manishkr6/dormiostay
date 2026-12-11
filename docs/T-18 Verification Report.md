# T-18 independent acceptance review

**T-18 INDEPENDENT ACCEPTANCE APPROVED — READY FOR PUBLICATION AUTHORIZATION**

## Baseline and scope

Reviewed the working candidate on `feat/t18-property-api`. HEAD, the local origin/main reference and the remote main reference returned by `git ls-remote origin refs/heads/main` all matched `bab6e16cdb1e89de6cf9e24a7b02059f85ca4a34`. The GitHub Actions push workflow for that SHA succeeded. T-18 is unpublished. [Base CI run](https://github.com/manishkr6/dormiostay/actions/runs/48748425339)

The Feature Ticket List Global Context and T-18 specify five tables and a shared Owner API, with T-15 catalog and T-16 Owner approval dependencies. Security §§3–4, PRD location and moderation rules, Architecture §5.3, Frontend Part D and the T-17 verification report supply the privacy, status and inherited visibility requirements. Retained the existing request authentication, transaction-local identity, runtime-role verification, Owner approval query and T-17 advisory lock. The five models are defined in the existing models package initializer imported by Alembic. The new property schema module contains Pydantic models. Git shows no separate database model file.

## Acceptance evidence

| Requirement | Source and observed behavior |
| --- | --- |
| Approved Owner manages only their property | The Owner router uses shared authentication and approval dependencies. A real Web session created a draft with exact Origin and CSRF. An HTTPS native Bearer created another. Wrong Origin, mixed credentials, invalid credentials, Tenant and unapproved Owner requests were rejected. Owner B received 404 for Owner A's detail and mutation. Restricted SQL denied unauthorized inserts, child updates and amenity removal. |
| Private address stays private | The location base table exposes private rows only to the owning Owner, Admin and internal system contexts, plus the migration owner used by the fixed public projection. Guest, Tenant and another Owner each saw zero private rows for an approved, eligible listing while retrieving its public address. The service returned the permitted coordinates and omitted the private address value. Malformed reader identities produced no public location or eligible-owner result. |
| Editing while under review | The service locks the Owner and parent before updating and returns 409 for pending review. Direct parent update was denied, child update and relationship delete affected zero rows, and child insert was denied. The original rent and amenity persisted in independent transactions. |
| Steps, rooms, location and master data | POST creates a draft. PATCH dispatches basic, rules, location and amenities. Dedicated PUT routes use the same payloads, locking and apply functions. The room routes add, edit and soft-delete configurations. The database enforces integer rent/deposit, bed bounds, coordinate ranges and relationships. Tests exercised invalid stored-plus-partial bed totals, inactive category/location/amenities, missing amenity references, preserved relationships, omitted landmark and explicit rule clearing. Deleted rooms retained their owner record and disappeared from public reads. |
| Slug allocation and suspension | Two different Owners competed for the same slug. PostgreSQL confirmed the second insert waited for the first transaction. Independent reads found exactly the two returned slugs. A forced retry exhaustion used the initial attempt and five suffix attempts, returned a controlled conflict and left the outer transaction usable. During an open T-17 suspension, PostgreSQL confirmed a property writer waited on the suspending transaction. After commit the writer failed the fresh approval check and an independent transaction found zero new listings. Both races used a ten-second deadline and a task group for cleanup. |
| Reactivation | An approved eligible listing was visible before suspension, hidden during suspension and visible after reactivation. Suspended Owner writes were denied with both an old session and an explicit Owner database context. The suspension revoked two sessions. A pre-suspension credential remained unusable after reactivation. Draft, rejected, archived, pending-review and independently suspended rows stayed nonpublic. |

The Owner detail/list GETs return owner-scoped draft data for wizard resumption and management. Frontend Part D groups the shared create/update endpoints and does not prescribe separate client-specific contracts. The dedicated rules/location/amenities responses and step response all return the refreshed Owner detail. Room mutations return the affected room. The location step takes the complete required address and coordinate fields. Nullable rule/description/landmark fields can be cleared. Omitting optional location settings preserves them when applicable and changing the exact point recalculates its public pin. Existing moderation decisions stay intact. This draft editor locks approved listings against direct material edits. The availability editor, revision flow, image uploads, listing submission and public HTTP routes belong to their later tickets.

## Findings and corrections

| Severity | Finding and correction |
| --- | --- |
| High | Forced RLS originally made the whole location row readable for an approved listing. The corrected base-table policy restricts access and a fixed, caller-context-checked SQL function returns five public fields. Inactive rooms and photos are excluded from public child reads. Function search paths are pinned to pg_catalog. The migration revokes PUBLIC execution on its routines. CI grants only the two public-facing predicates/projections, with the internal lookup executable by the migration owner. The restricted role cannot write images at T-18. |
| High | Approved rows and their children permitted important edits to become immediately public. The T-18 editor and database now protect live listings while later revision handling is pending. Parent INSERT and UPDATE protect owner, moderation and verification metadata. Relationship ownership derives from the parent. No property DELETE privilege is granted and the amenity relationship has no UPDATE grant. |
| High | Approximation could return the exact point at a clamped boundary. Exact mode also accepted a conflicting public pair. The service honors the exact opt-in, checks angular separation for owner-chosen public pins, and uses a coarse fallback even at poles and grid intersections. Schema and database checks cover copying the private address into public location text and exposing a coincident pin without opt-in. |
| Medium | Omitted optional location fields could clear a landmark or change disclosure settings. The locked update retains omitted values. Explicit nulls on required basic/room fields are rejected. |
| Medium | The slug error classifier could match arbitrary exception text. Retry now requires SQLSTATE 23505 and the specific driver constraint name. Nested transactions preserve the outer write. ORM foreign-key delete actions now match migration definitions. |
| Medium | T-18 omitted the JUnit structural enforcement used by T-17. T-18 now runs the same nested/contradictory structure checks in addition to strict identity, opt-in, target, skip, failure, error and duplicate checks. The checker paths for previous suites are preserved. New regression assertions extend the existing mandatory T-18 identity. |

The database trusts identity set by the backend. The API derives role and user from validated sessions and forbids extra request fields. The restricted runtime connection has neither ownership nor bypass privileges. The eligibility lookup performs a fixed boolean read of live account role, active status and approved host application. Its internal system context is scoped to that function. The public location function independently checks caller context, property status and current Owner eligibility before returning columns. Neither helper consults a property policy recursively. Property and child API writes serialize through the same Owner advisory lock as T-17, then the parent row, then the child. Public search, homepage, maps, detail, SEO and preview consumers must use the shared visibility predicate and public projection.

## Independent verification

Commands below ran from `apps/api` except root formatting and Git commands. Local uv cache and JUnit files were kept in ignored workspace caches. PostgreSQL runs used opt-in `T06_POSTGRES_TEST=1`, an explicitly named loopback disposable database and the existing restricted credential. Credentials are omitted.

| Command or check | Result |
| --- | --- |
| `uv run --no-sync pytest -q --disable-warnings` | 794 passed, 39 offline skips, 77 warnings. The final changes after this pass extended PostgreSQL assertions and were verified in the focused run. |
| `uv run --no-sync pytest --collect-only -q` | 833 unique node IDs. An AST scan found no duplicate test definitions in a module or class. All 34 mandatory full identities occur in collection. |
| `uv run --no-sync mypy` | Success in 119 source files. |
| `uv run --no-sync ruff check .` and `uv run --no-sync ruff format --check .` | Lint passed and 119 files already formatted. |
| `uv run --no-sync alembic heads` | Single head 0006_properties, parent 0005_host_applications. |
| `uv run --no-sync alembic upgrade 0006_properties`, `uv run --no-sync alembic downgrade 0005_host_applications`, then the same upgrade | Passed on local PostgreSQL, after verifying all five new tables were empty before downgrade. Earlier migrations are unchanged. |
| SQLAlchemy inspection and Alembic compare_metadata scoped to the five tables | No column, index, foreign key action or unique constraint differences. The sets of named CHECK constraints matched. |
| `uv run --no-sync pytest -qx --tb=short tests/integration/test_t18_properties_postgres.py --junitxml=.pytest_cache/t18-acceptance.xml` | 1 passed using dormiostay_app. The fixture checked the effective local target, role, forced RLS on five tables, restricted image privileges and denial of internal lookup EXECUTE. |
| `uv run --no-sync python scripts/check_t06_pg_junit.py --suite t18 .pytest_cache/t18-acceptance.xml` | T18_PG_CI_ENFORCEMENT_PASSED, total 1 and mandatory 1. |
| Same pytest and checker commands using `tests/integration/test_t17_admin_hosts_postgres.py`, suite `t17` and `.pytest_cache/t17-acceptance.xml` | 1 passed. T17_PG_CI_ENFORCEMENT_PASSED, total 1 and mandatory 1. |
| App startup and disabled OpenAPI via TestClient, and CI/Render dependency comparison | Owner property routes returned 404 and were absent from disabled OpenAPI. All 12 runtime dependency pins matched. |
| `npm run format:check`, `git diff --check`, candidate whitespace and index inspection | Passed. Index empty. |

Gemini reported the same baseline API, mypy, Ruff, migration and two focused PostgreSQL totals. The independent runs above cover the corrected candidate. Unchanged client evidence is retained from main: Web 184 across 19 files and Mobile 228 across 25 suites. Neither client was rebuilt or rerun.

## CI and release gates

CI contains 13 PostgreSQL checker invocations and one Redis invocation, enforcing 34 distinct full identities. The selected pytest modules match the checkers, including the T-12/T-13 security modules. The T-18 migration/grant step precedes the T-18 test and checker. T-18 changes neither Redis behavior nor its test or checker. The existing Redis container publishes 127.0.0.1:6380, and the disposable guard requires loopback port 6379 and database 15. No matching local listener was found. Local Redis execution remains pending. Successful Redis and all mandatory GitHub checks on the final PR revision are required before merge.

DB-02, DB-06 and DB-07 cover hosted Neon migration, recovery, object grants and restricted-role checks. OPS-04/06, AUTH-02/06 and EMAIL-05 remain applicable. Hosted authentication and live email remain disabled. Preserve the T-15 hosted catalog HTTP 500 blocker, T-31 recipient-scoped notifications, six spoken accessibility blockers, hosted private R2 and signed URL verification, document safety including Aadhaar exclusion, retention/orphan cleanup, DPDP review and deferred premium UI refinement. No readiness status was promoted by this review. Local disposable fixtures remain available for inspection. Hosted operations, publication, final PR CI, merge and post-merge verification remain outstanding.

## Complete candidate manifest

| Git state | Path |
| --- | --- |
| Modified | `.github/workflows/ci.yml` |
| Modified | `apps/api/app/db/models/__init__.py` |
| Modified | `apps/api/app/main.py` |
| Modified | `apps/api/scripts/check_t06_pg_junit.py` |
| Modified | `apps/api/tests/unit/test_models.py` |
| Modified | `docs/Operational Readiness Checklist.md` |
| Added | `apps/api/alembic/versions/0006_properties.py` |
| Added | `apps/api/app/api/v1/owner_properties.py` |
| Added | `apps/api/app/db/repositories/property_repo.py` |
| Added | `apps/api/app/schemas/property.py` |
| Added | `apps/api/app/services/property_service.py` |
| Added | `apps/api/tests/integration/test_t18_properties_postgres.py` |
| Added | `apps/api/tests/unit/test_t18_properties.py` |
| Added | `docs/T-18 Verification Report.md` |

Six tracked modifications and eight untracked candidate files. The unrelated untracked `Icon\r` artifact is preserved outside the manifest. The independent decision applies to local acceptance for publication authorization. Formal ticket closure awaits the repository workflow.
