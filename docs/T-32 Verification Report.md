# T-32 Verification Report — Reports and moderation workflow

**Ticket:** T-32 · Reports and moderation workflow

**Branch:** `feat/t32-reports-moderation` from `main` (`c49d3e513fa35ac721cabcf2c35f71f99f8d5355`)

**Status (2026-12-22):** Implemented and tested locally. The first independent review returned HOLD; its findings were fixed (section 7), and the focused re-review returned `CLEAR TO PUBLISH` with no blockers. Merged to `main` through PR #65, with CI and both Render deployments successful (section 6). `DB-09`, `DB-10` and live/visual checks are pending.

This branch also carries the T-31M post-merge documentation reconciliation (PR #64).

## 1. Approved decisions as implemented

| Decision | Implementation |
| --- | --- |
| **D1** Who can report | Active Tenants and Owners, verified or not. Guests are asked to sign in. Admins get `403 FORBIDDEN_ROLE`, and the database policy also refuses an Admin insert. Suspended users are refused by the session layer. |
| **D2** Targets | `listing` and `user`; `review` and `message` return `422` until T-39/T-40. A user report sends only `visit_id`. The database function `dormiostay_visit_counterparty` returns the other participant, and only to a participant. A missing visit and another person's visit give the same `404 VISIT_NOT_FOUND`. Reporting one's own listing returns `403 SELF_REPORT_FORBIDDEN`. |
| **D3** Reasons and details | The approved lists, checked against the target type in the API and by a database constraint. Details are trimmed and hold 10–1,000 characters. |
| **D4** Duplicates and limit | Partial unique index `uq_reports_open_reporter_target`; `409 REPORT_ALREADY_OPEN`; a new report is allowed after closure. 10 reports per user per window, or 5 when Redis is unavailable. **Exact window:** a fixed 24 hours that starts with the first counted report, not a rolling one. The same kind of window applies in both cases. The order is validation, target, self-report, open duplicate, insert, limit. The insert is rolled back on a `429`, so only a report that passes every check uses quota (section 7, B1 and B2). |
| **D5** No automatic sanctions | Only an explicit Admin action hides a listing or suspends a user. It resolves that report in the same transaction; other open reports on the target stay open. |
| **D6** Sanctions scope | Suspend and reactivate cover Tenants and Owners; there are no bans. Suspension revokes every Web and native session in the same transaction and blocks login. `restore` moves a suspended listing to `changes_requested`, with a version check, audit row and Owner notice. |
| **D7** Privacy and notes | See section 3. |
| **D8** Audit IP | Six route modules read `request.state.client_ip`, which is never set, so their audit rows had no IP. All now use `get_audit_client_ip`, which reads `resolved_client_ip`. A peer that is not an IP address is stored as NULL. |

## 2. Implemented surfaces

### Routes (all under `AUTH_ENDPOINTS_ENABLED`; otherwise `404` and absent from OpenAPI)

| Route | Access |
| --- | --- |
| `POST /api/v1/reports` | Tenant, Owner |
| `GET /api/v1/reports` | Tenant, Owner (own reports) |
| `GET /api/v1/admin/reports` | Admin |
| `GET /api/v1/admin/reports/{report_id}` | Admin |
| `PATCH /api/v1/admin/reports/{report_id}` | Admin: `investigate`, `require_action`, `resolve`, `dismiss`, `hide_listing`, `suspend_user` |
| `PATCH /api/v1/admin/users/{user_id}/status` | Admin: `suspend`, `reactivate` |
| `PATCH /api/v1/admin/properties/{property_id}/moderation` (extended) | Admin: adds `restore` and an optional `internal_note` |

The T-17 Owner status route keeps its contract and now uses the same service function.

### Audit actions

`report.investigating`, `report.action_required`, `report.resolved`, `report.dismissed`, `property.suspend`, `property.restore`, `owner.suspended`, `owner.reactivated`, `tenant.suspended`, `tenant.reactivated`.

### Status changes

| From | To |
| --- | --- |
| `pending` | `under_investigation`, `action_required`, `resolved`, `dismissed` |
| `under_investigation` | `action_required`, `resolved`, `dismissed` |
| `action_required` | `resolved`, `dismissed` |
| `resolved`, `dismissed` | none |

The service and a database trigger both enforce this. A stale report or listing version returns `409` (`STALE_REPORT_STATE`, `STALE_PROPERTY_STATE`). Every report decision needs an internal note.

### Database (`0015_reports_moderation`)

- `reports` and `moderation_actions`, both with forced RLS and no DELETE policy or grant.
- `protect_report_columns` allows only status changes and advances the version by one.
- `moderation_actions_append_only` rejects UPDATE and DELETE for every role, including the table owner.
- `dormiostay_visit_counterparty(uuid)` runs with definer rights; only the runtime role may execute it.
- The chain, the inventory and the `reports_moderation` grant delta are registered for DB-07.

### Web

`ReportDialog`, `/tenant/reports`, `/owner/reports`, `/admin/reports`, navigation links, "Report this listing" on the property page, "Report this user" on visit cards, and restore on the Admin listings page. No change under `apps/mobile/`; no new dependency or environment variable.

## 3. Privacy and the email deferral

- **The reporter gets an in-app notice only, with no email,** when a report is resolved or dismissed. It carries no sanction, internal note or Admin identity. This narrows T-31, whose event list mentions a report outcome among the emailed events.
- Links are `/tenant/reports` and `/owner/reports`. Mobile ignored these routes safely until T-32M, which adds the native screens (`docs/T-32M Verification Report.md`).
- `internal_note` is stored only in `moderation_actions`. `user_facing_reason` goes to the reported Owner or Tenant and is also the `reason` on the sanction's audit row. The Owner's in-app listing notice is general and leaves the reason out; the reason is on their listing. The in-app account notice includes it, but a suspended user can read it only after reactivation. The Admin dialog states this and warns against naming the reporter.
- The reported person is never told that a report exists.
- `GET /reports` returns `id`, `target_type`, `target_label`, `property_name`, `reason`, `status`, `created_at` and `updated_at`. For a listing that is no longer public, `property_name` is null and the label is generic.
- Sanction and restore emails are queued in a savepoint. A failure there keeps the decision and restores the Admin database context. Delivery also depends on the email configuration (`EMAIL-01`–`05`), so the Admin page does not promise it.

## 4. Acceptance criteria

| Criterion | Evidence |
| --- | --- |
| Duplicate reports are merged or blocked | PostgreSQL `test_t32_03`, `test_t32_04` and `test_t32_10` (concurrent) |
| Every moderation action creates an audit entry | `test_t32_05`, `test_t32_06` (a failed step rolls back everything), `test_t32_08` |
| A suspended user's sessions stop working immediately | `test_t32_07` (Tenant and Owner, Web cookie and native Bearer) |
| The reporter sees only their own report status | `test_t32_02`, `test_t32_03`, `ReportsPage.test.tsx` |

## 5. Local test results

All commands below exited `0`. PostgreSQL and Redis ran in disposable containers.

| Check | Result |
| --- | --- |
| `ruff check`, `ruff format --check`, `mypy` | Passed; 194 files |
| API suite (`pytest`, four parallel shards) | 1,157 passed, 216 skipped (tests that need a service; run separately below) |
| DB-07 guard, PostgreSQL 16, 17 and 18 | 112/112 on each. Run before the review fixes, which changed no migration, inventory or grant file |
| `ci.yml` PostgreSQL and Redis steps in literal order, PostgreSQL 16 and Redis 7 | Every step passed |
| — PostgreSQL gates at `0015` | T-23 13, T-17 1, T-22 3, T-29 10, T-31 3, T-32 11 |
| — Redis gates | T-08 4, T-19 1, T-27 4, T-29 1, T-32 3 |
| T-17, T-31 and T-32 with a migration owner that is not a superuser (PostgreSQL 17, Neon-like attributes) | 1, 3 and 9 passed. Run before the review fixes, so without `test_t32_10` and `test_t32_11` |
| Web `lint`, `typecheck`, `build` | Passed |
| Web tests | 889 passed in 53 files |
| `npm run format:check`, `git diff --check`, `npm run env:check` | Passed |

### Points for the reviewer

1. **T-18 and T-20 use a stub.** CI runs them at `0008`/`0009`, before the notification and moderation tables exist. An autouse fixture replaces only `report_repo.insert_moderation_action` and `notification_service.notify_account_status`. Status, session revocation and audit remain real, and T-17, T-22, T-23 and T-32 run the real writes at `0015`. The alternative was to move both suites later in CI.
2. **Suspension now depends on `0015`.** Listing and Owner suspension write `moderation_actions`, so a hosted database without `DB-10` would reject them. The routes stay off until `AUTH-02`.
3. **Append-only test and table owner.** With an owner that has neither superuser nor `BYPASSRLS`, RLS hides the rows, so a DELETE affects none and the trigger does not fire. `test_t32_01` expects the trigger's error, so it fails under such an owner. It passes with a superuser and with Neon-like owner attributes.
4. **Local environment.** An early replay ran a bare `uv run`, which created `apps/api/uv.lock` and reinstalled four packages in the local virtual environment. The lock file was removed; the installed versions match `requirements.txt`.

## 6. Pending / deferred

- **Independent review (Step 5):** cleared for PR publication.
- **PR and merge:** PR #65, head `16eb5072f6cf19217afd734f54919c79008c63d7`, merged at `81b354874591504c86440eac558bc0a445edc1e2` on `2026-12-22T12:56:01Z`.
- **PR CI `51058145361`:** 6/6 jobs passed on attempt 2. Attempt 1 failed only at `test_t27_redis_01`. The likely cause is a second boundary passing while the test used a token with one second left. The failed job was rerun with no code change, and the test clock is fixed on the T-32M branch.
- **Post-merge CI `51062952348`:** 6/6 jobs passed on attempt 1.
- **Render:** API `dep-dcl76ojbc2fs73au4ttg` (GitHub deployment `8758632462`) and Web `dep-dcl76ojbc2fs73au4trg` (GitHub deployment `8758632447`) succeeded. The routes stay off, because `AUTH_ENDPOINTS_ENABLED` is unchanged.
- **`DB-09`** (hosted `0014` and grants) and **`DB-10`** (hosted `0015` and grants): pending, and both required before `AUTH-02`.
- **`EMAIL-01`–`05`, `AUTH-02`** and **T-31M push delivery:** pending/deferred. No hosted database was touched.
- **Live/visual Web, iOS and Android checks and screenshots:** deferred until after project completion. None were run.
- **T-32M** (native reporting, see its own report), **T-39/T-40** (review and message reports) and account bans: outside this ticket.

## 7. Independent review fixes (HOLD, 2026-12-22)

| Finding | Fix | Test |
| --- | --- | --- |
| **B1** Outage fallback used a sliding window | A `fallback_fixed_window` option on the rate-limit rule, set only for reports. All slots return together 24 hours after the first counted report. Other limiters keep the sliding fallback. A full fallback store still refuses new reporters. | Reports at hours 0, 4, 8, 12 and 16; the sixth is refused; at hour 24 all five slots are back (unit, and in `test_t32_redis_03` through a real connection failure) |
| **B2** A listing hidden between the check and the insert used quota | The insert now runs before the limit is charged, in the same transaction. The insert policy refuses the hidden listing first, and a `429` rolls the insert back. No compensation step, grant or schema change was needed. | `test_t32_10`: six such `404`s leave the full allowance of five, and a `429` leaves no row |
| **S1** Admin copy promised email and in-app delivery | The copy now matches `notification_service.py` (section 3). | `AdminReportsPage.test.tsx` |
| **S2** Stale warning cleared after a failed refresh | Only a successful refetch clears it. Actions are also off whenever the last refresh failed, including after a completed decision. | Two new tests in `AdminReportsPage.test.tsx` |
| **S3** Race tests could hang | `_race` limits the whole race to 30 seconds, then cancels and awaits every request. | `test_t32_04`, `test_t32_05`, `test_t32_10` |
| **S4** Missing coverage | Suspending another Admin returns `404 USER_NOT_FOUND`; restoring a `draft`, `pending_review` or `approved` listing returns `409`. Neither changes anything. Audit IP: see below. | `test_t32_07`, `test_t32_08`, `test_t32_11` |
| **S5** Cache headers | The Frontend specification lists the real headers of both route groups. | — |

Reverting B1, B2 and S2 one at a time made the matching tests fail; the files were then restored.

**Changed behaviour for simultaneous duplicates.** A request that loses the race now fails on the unique index before the limit is charged, so it no longer uses a slot. The earlier version of this report said that it did.

**What still uses quota without a report.** If the transaction fails after the limit was charged (for example, the database connection drops at commit), that slot stays used until the window ends.

**Cost of the new order.** A reporter over the limit causes one insert that is rolled back, and a simultaneous duplicate waits for the first request's limit check.

**The outage fallback is local to each API process.** It does not know how many reports Redis has already counted, and Redis does not learn about reports made during an outage. With several processes the allowance is 5 for each, and a restart clears it.

### Audit IP evidence (D8)

- **Persisted:** `test_t32_11` calls all 19 routes that pass a client IP to an audit row and reads `audit_logs.ip` back from PostgreSQL. Only the document storage provider is stubbed.
- **Mocked service:** the unit test covers four routes. It checks trusted-proxy resolution, an untrusted `X-Forwarded-For` and a peer without an IP address. It shows what the service receives, not what is stored.
- **Not covered:** no test stores a proxied address in PostgreSQL; the persisted test uses a direct peer.

## Reports page redesign (`feat/admin-hosts-ui`, 2026-12-28)

Local evidence only. Independent review, PR, CI, merge and deployment are pending.

- **Scope.** `/admin/reports` on Web: status cards and tabs with counts, a target filter in the URL, a page filter, a review panel or drawer, decisions and history. API: `reporter_name` was added to the list and the detail, and `owner_name` to the listing target; deploy the API before or with Web. No migration, grant, environment variable or dependency change.
- **Data.** Counts come from the `total` of the existing list route, one request per status, so they are not one snapshot. The API has no submission trend, so the line on the first card runs through the statuses, not through days. It returns no locality, text search or other order, and the text filter of the page covers the loaded page only.
- **Names.** Both fields come from an outer join on the profile and are `null` without a name, or when the name looks like contact details, by the rule of the audit log. `test_t32_05` covers a name, no profile and a name with a phone number on PostgreSQL. The reported user's own `full_name` has the same check in the detail. Without a name that can be shown, `target_label` is the account's email, in the queue and in the detail. A unit test covers seven names in both routes, and `test_t32_07` covers a shown and a withheld name on PostgreSQL. Reporters still see only the generic label.
- **Behaviour kept.** Every decision and sanction, the separate internal note and user-facing reason, the warning about the reporter's identity, both version checks, and the block on every action after a `409` until the report was loaded again.
- **Changed behaviour.** Closing a review no longer hides the result of a decision that was already sent; it is shown above the list. Sanctions moved to a tab of their own.
- **Limits.** The Listings and Hosts pages have no link to one entry, so the links open the list: Listings with the listing's status, Hosts with every status. Tenants have no page in the console.
- **Local results.** API unit and security tests 1,540 passed, 8 skipped (they need a database), before the check of the reported user's name was added; after it, the suites that use reports, listings, the overview or Admin routes 270 passed, 3 skipped; PostgreSQL T-32 11 and T-45 10 passed; ruff and mypy passed. Web unit tests 1,295 passed; Playwright W1–W5 14 of 14 passed, with the report selectors changed in the admin spec; lint, typecheck, formatting, environment tests and build passed. No sideways scrolling at 1440×900, 1366×768 or 390×844, empty and with a review open.
