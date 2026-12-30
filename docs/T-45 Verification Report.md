# T-45 Verification Report — Security and end-to-end test suite

**Ticket:** T-45 · Security and end-to-end test suite

**Branches:** `feat/t45-security-e2e` from `main` (`44750d74328285cd8721a872be75587d87fcae7c`), sections 1 to 11; `feat/t45-live-verification` from `main` (`93d177c4e43bf761bb8a67c96984eece24a5a93f`), sections 12 to 20; `feat/v1-prelaunch-polish`, section 21

**Status (2026-12-24):** The automated layer was merged to `main` through PR #70 (`a5b066c4578918d0a19f929e8aeb016fe2a1f224`, `2026-12-23T08:17:44Z`), and both Render deployments succeeded (section 11). The live verification was merged through PR #73 (`9001b632cfe3d4da7b3e49aeeef6f036fc974e9f`, `2026-12-24T03:12:48Z`), and both Render deployments succeeded (section 20). Playwright passes 14/14, and Maestro `N1`–`N7` pass on both platforms. `N8` (large text) did not pass; it was checked again on 2026-12-26 and stays open for the screens not yet checked (section 22). **The ticket is not closed:** the physical-device checks, VoiceOver and TalkBack included, have not been run and must pass before T-46 launch (section 17).

PR #70 added or changed no migration, grant, dependency, environment variable or GitHub setting, and touched no hosted service. Section 12 says what the second part adds.

## 1. Approved decisions as implemented

| Decision | Implementation |
| --- | --- |
| **D1** Journeys without a browser or simulator | API journeys on PostgreSQL, Web journeys in JSDOM and Mobile journeys in Jest. Section 4 says what each one cannot show |
| **D2** Small flaws fixed in Commit 1 (Hardening) | One found and fixed: section 5. Nothing found needs a migration, a grant or a larger change |
| **D3** API hardening | `/docs` and `/redoc` return `404` outside development. `/openapi.json` stays. Every response carries the security headers. Web CSP is left to T-46 |
| **D4** `requestClose` notice | Fixed in `t44m-legal.test.tsx` only. The test now sends the event to the modal itself, as Android does |
| **D5** Stricter permissions are correct | Tested, and the permission table in the Security and Access Document now matches (section 6) |
| **D6** Branch protection | Not changed. Recorded as an owner action |
| **D7** Build order | T-34 to T-43 and T-54 now come after T-46 in the Feature Ticket List |
| **D8** Missing IP limits | No new limit. Recorded under T-46, public search first |

## 2. Gap matrix

| Ticket item | Before T-45 | Added by T-45 |
| --- | --- | --- |
| (1) Role matrix for every protected endpoint | Per-feature tests; no proof that every route was covered | `test_t45_route_matrix.py` classifies all 93 mounted method and path pairs. A new route fails the suite until it is classified. The matrix proves permission **dependencies**: endpoints are stubbed, so checks inside an endpoint need their own tests (section 6). 68 protected routes are called as 13 kinds of account over both transports |
| (2) RLS for every table | Per-feature suites | `test_t45_01` checks forced RLS on all 29 tables (30 since `0017_listing_daily_views`), and that the runtime role holds no privileges exceeding the allowlist. `DB-07` checks the exact grants at `0016`. `test_t45_02` proves with the table owner that a private row exists, then that no other account sees it |
| (3) Expiry, revocation and ban | T-06, T-11, T-12 on selected routes | `test_t45_03` gives each transport its own session and tries it revoked, idle-expired, absolutely expired, suspended and banned, on every protected route open to its role. The first refusal of an expired session must be `SESSION_EXPIRED`, stored with its reason and without new activity; every later one must be `SESSION_REVOKED` |
| (4) Rate limits, Redis down included | Covered by the T-08, T-19, T-27, T-29 and T-32 Redis gates and unit tests | Nothing new needed; all were run again |
| (5) Upload validation | T-16, T-20 | `test_t45_07`: wrong type, size and content, altered upload tokens, another account's upload, and forged photo results |
| (6) Journeys | None crossed a feature | API `test_t45_08` to `10`, Web `t45-journeys.test.tsx`, Mobile `t45-journeys.test.tsx` |
| Mixed credentials, anonymous CSRF, invalid Bearer | T-07 on selected routes | Matrix: all 53 browser writes against missing, foreign and look-alike Origins and wrong tokens; mixed credentials on all 68 protected routes. `test_t45_04` repeats this with real sessions |
| Hostile input | Per feature | `test_t45_06`: SQL and wildcard text, slugs, map areas, coordinates, geocoder address changes and stored markup |
| Strict input and paging | Not checked as a whole | Matrix: every write body that a client sends refuses unknown fields. The one exception is the external Brevo webhook, which must accept fields that Brevo adds; every paging value is bounded; every unpaged list is named with its reason |

## 3. Pre-launch security checklist (Security and Access Document, section 7)

| # | Item | Automated evidence | Still open |
| --- | --- | --- | --- |
| 1 | Wrong-role refusal on every endpoint | **Complete.** Route matrix, `test_t45_05` | — |
| 2 | Cross-owner and cross-tenant access, every table | **Complete.** `test_t45_01`, `02`, `05` | — |
| 3 | Revoked and banned sessions stop at once | **Complete.** `test_t45_03`, `10` | — |
| 4 | Admin MFA on, recovery codes stored | MFA is required on every Admin route (matrix, T-13 gate) | T-46: real Admin enrolment and stored recovery codes |
| 5 | Verification documents private | `test_t45_07`, T-16 gate | Hosted storage check |
| 6 | CSRF, Origin, CORS, cookies, HTTPS, transports | Matrix, `test_t45_04`, `test_t45_security_hardening.py`, T-07 gate | Hosted HTTPS and proxy (`NET-02`, `AUTH-01`) |
| 7 | SecureStore, account switching, no leakage | Mobile journeys; `secure-auth-store`, `session-store`, `native-auth-lifecycle` and `telemetry` tests | Real keychain, reinstall and restore on both platforms |
| 8 | Deep links, private previews, notification privacy | `linking`, `auth-guards`, `property-links` and `t31m-notifications` tests; private screens hide in the background (Mobile journey) | Verified app links (`AUTH-04`) and the system app switcher. Push is not shipped |
| 9 | Only public config in bundles | `config:check`, `env:check` | T-46: signed release bundles |
| 10 | Rate limits, Redis off included | T-08, T-19, T-27, T-29 and T-32 Redis gates | Hosted Redis (`NET-01`) and the limits listed under D8 |
| 11 | Uploads checked by real type and size | `test_t45_07`, T-16 and T-20 gates | — |
| 12 | Error pages and Sentry alerts | `500` and `404` bodies carry a code only; telemetry keeps an allowlist | T-46: live Sentry alerts (`OPS-04`) |
| 13 | Daily backups and a practised restore | None possible | T-46: timed restore (`DB-07`, `OPS-05`) |
| 14 | Secrets only in server settings | `env:check`, `config:check` | T-46: hosted settings and key rotation |
| 15 | Privacy, terms and data-handling plan published | Draft texts and version checks (T-44) | `LEGAL-01` |
| 16 | An outsider tried to break the app | None possible | T-46 |

The boxes in that document stay unticked, because each one also describes the launch environment.

## 4. Journeys

| Flow | API (PostgreSQL, real services) | Web (JSDOM) | Mobile (Jest) |
| --- | --- | --- | --- |
| Student: search → sign in → save → visit | `test_t45_08`, both transports | Yes, then a second student on the same browser | Yes, then a second student on the same phone |
| Owner: application → listing → availability → visit answer | `test_t45_09`, from signup to a live listing | Yes, with the Admin approval between | Yes, with the approval made by the test server |
| Admin: approval and report | `test_t45_09`, `10` | Yes, and the area closes when MFA is no longer valid | None, by design: Admin is Web-only |

**Web** uses the production providers, routes and API client; only `fetch` is a stand-in. It checks that every write carries the CSRF token, that no request carries a native credential, that uploads go to storage without the session, and that nothing secret is in browser storage, the address or readable cookies.

**Mobile** loads every real screen file through Expo Router with the real providers, API client and session store. Only native modules and `fetch` are stand-ins. It also covers a failed SecureStore write (nobody is signed in, and the new session is ended on the server), network loss on resume, public reads without the session, restart with a stored session, revocation elsewhere, and telemetry that contains a token.

**What these tests cannot show:** layout, real cookies and redirects, a real keychain, gestures, the on-screen keyboard, safe areas, permission dialogs, the system app switcher, and what a screen reader says. The Web and Mobile journeys use a small stand-in server, so they do not prove that a client and the API agree; the API journeys and contract tests cover the API side only. The listing wizard is driven up to its first saved draft on both clients; its later steps have their own T-21 and T-21M tests. Both Owner client journeys then switch the stand-in server to an approved listing to test the dashboard, so they do not show the draft being published; `test_t45_09` covers draft to publication. Neither client journey signs up a new account: the existing signup tests remain the client-side evidence, and `test_t45_09` covers signup in the API.

## 5. Security changes (Commit 1)

- **Response headers.** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer` on every response, including CORS preflight, `404`, `405` and `500`. Outside development also `Strict-Transport-Security: max-age=31536000`, for this host only. A header that a route sets itself is kept, so public cache headers are unchanged.
- **Interactive docs.** `/docs` and `/redoc` are off in staging and production, and still work in development.
- **Unknown fields (D2).** `PATCH /owner/rooms/{room_id}/availability` was the only write from a client that silently ignored unknown fields. It now returns `422`, as the others do. The Brevo webhook still ignores them on purpose: Brevo controls that body, and the route requires a shared secret. Web and Mobile send exactly the two permitted fields.

**Effect of deployment.** The API redeploys on merge. No migration runs.

## 6. Permission table (D5)

| Action | Table before | Actual and now documented |
| --- | --- | --- |
| Owner without approval creates or edits listings | Drafts only | Refused |
| Admin edits a listing's content | Any, logged | Refused; Admins moderate only |
| Admin updates availability | Allowed | Refused |
| Admin answers visit requests | Allowed | Refused |

The PRD (section 6.2: pending hosts cannot publish; the journey's "Approved owner opens the property wizard") and T-18, which depends on T-16, agree with the first row.

**For the owner to note:** PRD section 5.1 gives the Admin "full operational control of listings". The app reads that as moderation: approve, request changes, reject, suspend and restore. If the owner meant editing an owner's listing, that is a new feature with its own ticket.

**Where these are enforced.** Most rules are permission dependencies, which the route matrix covers. `PATCH /visits/{visit_id}` checks the Owner's approval inside the endpoint, which the matrix cannot see. `test_t45_05` therefore withdraws an Owner's approval while a visit to their own listing is waiting. Both transports get `403 OWNER_APPROVAL_REQUIRED`, and the visit and its history are unchanged. Once approved again, the same Owner can accept it.

## 7. Verification

All runs were local on 2026-12-23, on disposable PostgreSQL 16 and Redis 7 containers. PostgreSQL 17 and 18 ran in PR CI (section 11). The rows marked † were run before the review corrections and not repeated: no migration, application file or other suite has changed since, and the T-45 suite and its checker were run again.

| Check | Result |
| --- | --- |
| `ruff check`, `ruff format --check` | Exit `0`; 211 files |
| `mypy` | Exit `0`; no issues in 211 files |
| `tests/unit/test_t45_ci_gate.py` | Exit `0`; 2 passed |
| API baseline `pytest` | Exit `0`; 1,291 passed, 242 skipped (the opt-in database and Redis suites) |
| T-45 suite on a fresh PostgreSQL 16 at `0016`, after the workflow's own migration and grant steps | Exit `0`; 10/10 in 10.13 s; `T45_PG_CI_ENFORCEMENT_PASSED: total=10, mandatory=10` |
| All `api` job database and Redis steps, replayed in order on fresh containers † | Exit `0`; every enforcement marker passed |
| — T-33 step † | 8/8 in 9.90 s |
| — T-44 step † | 8/8 in 0.92 s |
| `DB-07` on PostgreSQL 16 † | Exit `0`; 112/112 in 61.80 s |
| Web lint, typecheck, tests, build | Exit `0` each; 955 tests, 60 files |
| Mobile lint, typecheck | Exit `0` each |
| `config:mobile` | Exit `0` |
| Mobile tests | Exit `0`; 1,334 tests, 47 suites, **0** console errors, **0** `requestClose` notices |
| `format:check`, `env:check`, `git diff --check` | Exit `0` each |
| `apps/api/uv.lock` | Absent |

**CI gate.** The new step runs directly after T-44 and is mandatory: `check_t06_pg_junit.py --suite t45` fails on a missing, skipped, duplicated or failed test, or a missing owner connection. It also rejects root totals that contradict the suites, a stray `failure`, `error` or `skipped` element, and nested suites or cases, even when all ten tests appear to pass. The matrix and the two unit files run in the baseline. The whole step takes about 11 s, so the `api` job limit stays at 15 minutes (the last run on `main` took 374 s).

### Mutation proof

| Temporary change | Result | Restored |
| --- | --- | --- |
| `GET /admin/reports/{report_id}` accepts any signed-in user (`require_admin` → `require_user`) | 13 matrix tests failed: every Student and Owner account over both transports, and the Admin without MFA | SHA-256 of `admin_reports.py` is `85907bab…cf6e7` before and after; no diff |
| Policy `saved_properties_select` set to `USING (true)` on the disposable database | `test_t45_02` failed: `('saved_properties', 'guest')`, 1 row visible instead of 0 | SHA-256 of all policies is `273e1d7d…eb21c` before and after |
| Policy `platform_settings_select` set to `USING (true)` on the disposable database | `test_t45_02` failed: a visitor saw the control row | MD5 of all policies is `c9c61c63…d52fa0` before and after; then 10/10 |

After each restore of the first two, all 45 tests of the two suites passed. With the weakened guard, the 10 database tests still passed: only the matrix detects that change.

### Audit list query plan

`test_t33_08` now prints the plan of the two queries behind `/admin/audit`. No query changed. From the replay, with 50,177 rows:

```text
T33_AUDIT_PLAN total
  Aggregate (actual time=110.103..110.103 rows=1 loops=1)
    ->  Seq Scan on audit_logs (actual time=0.013..107.511 rows=50177 loops=1)
          Filter: ((current_setting('app.role'::text, true) = 'admin'::text) AND (dormiostay_current_user_id() IS NOT NULL))
          Buffers: shared hit=1678
  Execution Time: 110.108 ms
T33_AUDIT_PLAN page
  Nested Loop Left Join (actual time=0.053..0.311 rows=25 loops=1)
          ->  Limit (actual time=0.026..0.202 rows=25 loops=1)
                ->  Index Scan using ix_audit_logs_created_at_id on audit_logs (actual time=0.026..0.201 rows=25 loops=1)
  Execution Time: 0.339 ms
```

| Request | Times at 50,177 rows |
| --- | --- |
| `/admin/overview` | 66 to 88 ms |
| `/admin/audit` | 129 to 158 ms |
| `/admin/audit?actor_role=admin&offset=10000` | 301 to 555 ms |

An earlier run with 100,223 rows took 219 ms for the total and 0.42 ms for the page. The cost is the total: it reads every row and evaluates the row policy for each. The page uses the index from `0016`. GitHub's runners are slower and vary: `/admin/audit` took from 205 to 1,185 ms within one run (`51263456758`). T-46 limits the count instead, without a migration (see the T-46 report).

## 8. Commits (`4 + 9 + 1 + 6 = 20` files)

**Commit 1 (`7cedfc0`) — Security hardening (4 files: 2 modified, 2 new)**

- New: `apps/api/app/core/security_headers.py`, `apps/api/tests/unit/test_t45_security_hardening.py`
- Modified: `apps/api/app/main.py`, `apps/api/app/schemas/owner_dashboard.py`

**Commit 2 (`1019469`) — T-45 suite, CI gate and report (9 files: 3 modified, 6 new)**

- New: `apps/api/tests/security/test_t45_route_matrix.py`, `apps/api/tests/integration/test_t45_security_postgres.py`, `apps/api/tests/unit/test_t45_ci_gate.py`, `apps/web/src/app/t45-journeys.test.tsx`, `apps/mobile/src/__tests__/t45-journeys.test.tsx`, `docs/T-45 Verification Report.md`
- Modified: `.github/workflows/ci.yml`, `apps/api/scripts/check_t06_pg_junit.py`, `apps/api/tests/integration/test_t33_admin_overview_postgres.py`

**Commit 3 (`a191c43`) — `requestClose` test fix (1 file)**

- `apps/mobile/src/__tests__/t44m-legal.test.tsx`

**Commit 4 (`886dc90`) — Reconciliation and specifications (6 files)**

- `docs/T-44M Verification Report.md`, `docs/Feature Ticket List.md`, `docs/Operational Readiness Checklist.md`, `docs/Frontend Specification Document.md`, `docs/T-44 Verification Report.md`, `docs/Security and Access Document.md`

No file is in two commits. Hardening comes first because the T-45 suite depends on it in two places: the matrix needs the stricter availability schema in `owner_dashboard.py`, and `test_t45_06` needs the `nosniff` header. **The intermediate commits have not been run on their own;** only the full branch tree was tested. Untracked `Icon\r` is unrelated and excluded.

## 9. Pending or deferred

- **Update (2026-12-24):** sections 12 to 17 replace the first two items below.
- **T-45 live checks, required before T-46 launch:** Playwright on Web; Maestro on Android and iOS (`maestro 2.14.0` is installed locally from T-28M); VoiceOver and TalkBack; keyboard and safe areas; a real keychain, reinstall and restore. The repository has no Playwright or Maestro flow yet, so these must also be written.
- **D6, owner action:** require all six CI jobs on `main` in the GitHub settings. Until then a failed permission test turns CI red but does not block a merge.
- **T-46:** the IP limits (D8), Web CSP and the audit total are implemented on `feat/t46-launch-hardening`. The operational checklist items in section 3 stay open.
- `DB-09`, `DB-10`, `DB-11`, `LEGAL-01`, `EMAIL-01`–`05` and `AUTH-02`.
- T-31M push delivery (its D1).
- Live and visual checks with screenshots.

## 10. Corrections after the first independent review

| Finding | Correction |
| --- | --- |
| **B1** Invalid JUnit evidence could pass | `T-45` added to both structural checks in `check_t06_pg_junit.py`. `test_t45_ci_gate.py` covers contradictory root totals, stray non-passing elements, and nested suites and cases, each refused for the stated reason |
| **B2** One transport could hide the other's first refusal | `test_t45_03` uses one session for each transport and checks its first refusal, stored reason and unchanged activity, then sweeps the remaining routes |
| **S1** Commit order | Section 8: Hardening first |
| **S2** Client fixtures | Web and Mobile answer with the real `STALE_AVAILABILITY_STATE` code, and the Web room and report queue have every contract field. Mobile checks the exact two-field availability body. Public reads must carry no session; a listing view may carry one the server issued (T-27M). No Mobile journey sends a view while signed in, so that permission is not exercised here |
| **S3** Claims and evidence | Wording narrowed in sections 2, 4, 5 and 6. `test_t45_05` covers an unapproved Owner's own visit |

**`platform_settings`.** No route writes this table and the runtime role has no privilege on it, so `test_t45_02` checks two things separately. Visitors, Students and Owners are refused for lack of privilege (`42501`). Then, in one table-owner transaction that is always rolled back, a control row and a temporary `SELECT` privilege are added: an Admin sees the row and the others see nothing. Afterwards the test confirms that neither the row nor the privilege remains.

**Scope.** Only the six files named by the review changed. The SHA-256 digests of the other 14 files are identical before and after.

## 11. Publication, merge and deployment (PR #70)

- **Pull request.** PR #70 was merged on `2026-12-23T08:17:44Z` by `manishkr6` as `a5b066c4578918d0a19f929e8aeb016fe2a1f224` (parents `44750d7` and `886dc90`; 20 files, `+3,937 / −28`). The remote branch was kept.
- **Review.** No GitHub review or comment is recorded on PR #70. Off GitHub, Astra returned `HOLD` (section 10) and then `CLEAR TO PUBLISH`. The final `CLEAR TO MERGE` after CI was also off GitHub and was relayed by the owner.

| CI run | Revision | Result | `api` job | `web` job | `mobile` job | DB-07 on PostgreSQL 16 / 17 / 18 |
| --- | --- | --- | --- | --- | --- | --- |
| `51281428774` (PR) | `886dc90` | 6/6 | 478 s | 143 s, 955 tests, 60 files | 212 s, 1,334 tests, 47 suites | 177 / 115 / 118 s |
| `51284821179` (post-merge) | `a5b066c` | 6/6 | 522 s of 900 s | 103 s, 955 tests, 60 files | 201 s, 1,334 tests, 47 suites | 132 / 144 / 119 s, 112/112 each |

- **Post-merge API steps.** Baseline 238.71 s; T-33 8/8 in 23.25 s; T-44 8/8 in 2.07 s; T-45 10/10 in 19.98 s.
- **Post-merge mobile.** Jest took 139.997 s, with no `console.error` and no `requestClose` notice.
- **Audit timings on the runner.** `/admin/overview` median 198.1 ms; `/admin/audit` median 319.5 ms; filtered page at offset 10,000 median 776.5 ms. `T33_AUDIT_PLAN`: 297.688 ms for the total and 0.960 ms for the page.
- **Deployments.** `dormiostay-api` `dep-dclo7agu01pc73e7rr4g` (GitHub `8784942124`, `08:18:56Z`) and `dormiostay-web` `dep-dclo7agu01pc73e7rra0` (GitHub `8784942121`, `08:18:48Z`) succeeded.
- **Staging checks.** Read-only `curl` from `08:19:09Z` to `08:19:21Z`. The four API security headers are present directly and through the Web proxy. `/docs`, `/redoc` and `/docs/oauth2-redirect` return `404`. `/openapi.json` returns `200` with 9 paths and no auth or Admin path. Five auth and Admin routes return `404` directly and through the proxy. The Web site sends `strict-origin-when-cross-origin` and `max-age=315360000; includeSubdomains; preload`.

## 12. Live verification: scope and decisions (2026-12-23)

Sections 12 to 19 cover the second T-45 pull request: branch `feat/t45-live-verification` from `main` (`93d177c4e43bf761bb8a67c96984eece24a5a93f`). The runs were made on 2026-12-23 and written up on 2026-12-24. Sections 12 to 19 were written before publication; section 20 records the merge.

The owner approved a new set of decisions for this work. **They are a separate list from D1–D8 in section 1.** In sections 12 to 19, `D` numbers mean this table.

| Decision | Outcome |
| --- | --- |
| **D1** Playwright | `@playwright/test` `1.66.1`, exact version, Web development dependency, with its own Chromium |
| **D2** CI | Playwright is a mandatory seventh job. Maestro stays local |
| **D3** Providers | Local stand-ins only; no live provider |
| **D4** Hosted CSP check | Later, on staging. Not done here |
| **D5** Native photo upload | The app's Cloudinary address check is unchanged. One supervised real upload stays open |
| **D6** App changes | Bugs were reported first, then fixed only where the owner approved |
| **D7** Physical devices | **PENDING** (section 17) |
| **D8** Evidence | Raw logs and screenshots stay git-ignored; this report is the summary |
| **D9** Dependency triage | Done separately in PR #72 |
| **D10** One pull request | Includes the PR #71 and PR #72 records (section 13) |

No migration, grant, application environment variable or hosted setting was added or changed, and `render.yaml` is unchanged. The new packages are `@playwright/test`, `playwright` and `playwright-core`, all for development only.

**Where the figures come from.** GitHub facts were read again on 2026-12-24. The Maestro logs and screenshots are on disk in the git-ignored `apps/mobile/.expo/t45m-runtime`. The API, Web and Jest results, the Maestro exit codes and the durations come from the recorded output of the 2026-12-23 work session; the separate log files of the API, Web and Jest runs were temporary and no longer exist. After the first independent review the test harness changed, and the browser tests, the API checks and Web lint and typecheck were run again on 2026-12-24 (section 19). No Mobile or Web application file has changed since its last recorded passing run.

## 13. Merge records: PR #71 and PR #72 (D10)

| | PR #71 (T-46 code layer) | PR #72 (dependency triage) |
| --- | --- | --- |
| Head | `ffa9222aac1103e5b6442de3a490a4636fa35b96` | `bb613a2e062b06113f75e98132c5a7643cc6e8dd` |
| Merge commit | `7d8a51143723d12b76845b5f817c4e184beec94c` | `93d177c4e43bf761bb8a67c96984eece24a5a93f` |
| Merged (by `manishkr6`) | `2026-12-23T11:23:58Z` | `2026-12-23T12:49:11Z` |
| Size | 41 files, `+2,547 / −57` | 4 files, `+71 / −4` |
| API deployment | `dep-dclqujp42hec7398m7eg` (GitHub `8789261819`), success `11:25:01Z` | None: `apps/api` did not change, so the API stays on `7d8a511` |
| Web deployment | `dep-dclqujp42hec7398m7k0` (GitHub `8789261879`), success `11:25:01Z` | `dep-dcls6i3ncjis73bf00ag` (GitHub `8791246536`), success `12:50:10Z` |

GitHub records no review on either pull request.

| CI run | Revision | Result | `api` | `web` | `mobile` | DB-07 on PostgreSQL 16 / 17 / 18 |
| --- | --- | --- | --- | --- | --- | --- |
| [`51317869503`](https://github.com/manishkr6/dormiostay/actions/runs/51317869503) (PR #71) | `ffa9222` | 6/6 | 592 s | 147 s | 212 s | 149 / 146 / 130 s |
| [`51320160040`](https://github.com/manishkr6/dormiostay/actions/runs/51320160040) (post-merge) | `7d8a511` | 6/6 | 538 s | 139 s | 212 s | 147 / 155 / 187 s |
| [`51329047662`](https://github.com/manishkr6/dormiostay/actions/runs/51329047662) attempt 1 (PR #72) | `bb613a2` | **5/6** | **failed**, 472 s | 140 s | 198 s | 151 / 140 / 176 s |
| `51329047662` attempt 2 | `bb613a2` | 6/6 | 601 s | not run again | not run again | not run again |
| [`51336247402`](https://github.com/manishkr6/dormiostay/actions/runs/51336247402) (post-merge) | `93d177c` | 6/6 | 612 s of 900 s | 133 s | 216 s | 171 / 117 / 169 s |

- **Attempt 1 of PR #72** failed only in `test_t45_06`, a random collision in the test (section 15). Only the `api` job was run again, with no code change.
- **Post-merge totals, both merges:** API baseline 1,378 passed, 266 skipped; Web 962 tests in 61 files; Mobile 1,334 tests in 47 suites with no `console.error` and no `requestClose` notice; DB-07 112/112 on each version; T-46 Redis gate 3/3.
- **`npm audit`** went from 28 entries to 27 with PR #72: 0 low, 3 moderate, 24 high, and none in Web. This branch still had 27 on 2026-12-23. **On 2026-12-24 the count is 13** (3 moderate, 10 high) with the same packages, because GitHub narrowed the `plist` advisory to versions that we do not use. `decode-uri-component` is still flagged.
- **Staging, after PR #71** (`11:25:09Z` to `11:25:14Z`): `/healthz` and `/readyz` return `200`, both Web policy headers are live without a Blueprint sync, and `/docs` and `/api/v1/auth/csrf` return `404`.
- **Staging, after PR #72** (`12:50:21Z` to `12:50:58Z`): health is `200`, all six Web headers match `render.yaml`, and auth and Admin routes return `404`.

## 14. Test harness and safety (D3, D5)

- **Services.** Node 24.21.0, disposable PostgreSQL 16 on port `5433` and disposable Redis 7 on `6379`. The real API runs with a closed environment: nothing is inherited from the shell except a few harmless names, and no `.env` file is read.
- **Refused targets.** The launcher stops if the database or Redis is not on this computer, if the port is `5432`, or if the database name differs. Trials with a remote database, port `5432` and a remote Redis were each refused with exit `1`. An accepted target is only checked: the harness always uses its own synthetic addresses, so no credential from the caller is kept. A Redis server that holds any key is refused, and nothing in it is deleted. `test_t45_e2e_environment.py` covers these rules (30 tests). The API process also refuses every connection that leaves the computer.
- **Containers.** `start.sh` stops if either container name is taken. `stop.sh` removes only the containers that its own run recorded and labelled.
- **Providers.** Email goes to a local capture server through `BREVO_API_URL`. Map, photo, storage and font services are local stand-ins. No live provider was configured, and no call to one was observed.
- **Mobile traffic.** Every sampled app connection went to `127.0.0.1`. This is sampling, not a full capture: in the first round, the iPhone was sampled only in the later runs.
- **`apps/api/uv.lock`** is absent.

**Local certificates left behind**

- **Android.** For `N5` and `N2`, a local server stood in for `api.cloudinary.com` with a throwaway certificate that only this git-ignored test build trusts. Its private keys are deleted and the setting is gone from the generated project. **The APK still on the emulator and in the build folder trusts that certificate until it is rebuilt.** It must not be distributed.
- **iOS.** The `iPhone 18 Pro` simulator still trusts the local test certificate authority. Resetting that simulator's keychain removes it.

## 15. API and Web results

### `test_t45_06`

The CI failure was in the test, not in the search. Place search tolerates typing errors and ignores punctuation, so it read `{{7*7}}${7*7}` as `7`. That matched an area which another suite had left in the shared CI database with the random suffix `7bb39bde`. `..%2f..%2fadmin` had the same weakness.

Both payloads now contain enough other letters. The test also lists homes in areas whose suffixes start with `7` and `2fad`, and first checks that search does find them. Proof: with the `7` area present, the old payload failed 3 of 3 runs and the corrected test passed 5 of 5. The T-45 suite passes 10/10.

### Browser journeys

`scripts/e2e/run.sh` makes a production build of the Web app in an ignored directory of its own, serves it with the headers from `render.yaml`, and runs 14 tests. `apps/web/dist` is not written. The last run (2026-12-24) took 38.4 s: **14/14, none skipped or retried.**

| ID | Tests | What they show |
| --- | --- | --- |
| `W1` | 1 | A Student signs up, verifies the email address, searches, saves and requests a visit; a second Student sees none of it |
| `W2` | 1 | An Owner applies, is approved, publishes a listing with photos, updates beds and answers a visit |
| `W3` | 2 | Admin MFA enrolment, refusal of a used code, approval, a report, and loss of access when the session ends |
| `W4` | 4 | Six exact headers, a deliberate violation, and the map, font, photo and document flows |
| `W5` | 6 | Cookie flags, route guards, keyboard-only use and page width, each at 320 px and on a desktop |

**Content Security Policy.** There were 0 unexpected violations. A deliberate violation was caught (`object-src` enforced; `img-src` and `object-src` reported), so a silent run is meaningful.

**CI.** `Browser tests (Playwright W1-W5)` is the seventh job in `ci.yml`. `check-report.mjs` rejects a skipped, missing, renamed, duplicated or retried test, and `check-report.test.mjs` tests it (8 tests, run locally with `node --test`). The job first ran on GitHub with PR #73 (section 20).

### Web fixes

| Problem | Fix |
| --- | --- |
| **Zod broke the script policy.** It tests `Function("")` while building schemas. The policy only reports today, so users saw nothing, but 13 of 14 tests failed | `src/lib/zod-config.ts` sets `config({ jitless: true })`. Importing it first was not enough, because shared schemas run in earlier chunks, so a rule in `vite.config.ts` keeps it in the Zod chunk. 2 unit tests |
| **House-rule groups had no name** for screen readers | In `Step5HouseRules.tsx` each `<legend>` is now a direct child of its `<fieldset>`. The workaround in `W2` is removed |
| **`App.test.tsx` failed now and then.** Its mock had no `/admin/audit` answer | Mock corrected, and the test now waits for the data. The old mock then fails every time; the corrected file passed 5 of 5 |

### Checks

| Check | Result |
| --- | --- |
| API `ruff check`, `ruff format --check`, `mypy` | Clean; 222 files |
| API baseline `pytest` | 1,408 passed, 266 skipped (1,378 before, plus the 30 harness tests) |
| Web lint, typecheck, build, `format:check` | Exit `0` each; no circular-chunk warning |
| Web unit tests | Exit `0`; 964 tests in 62 files |

**Limits.** The map, photo, storage, email and font services were stand-ins, so what the real providers send is untested. The 320 px check used fallback fonts, not Playfair Display. The hosted policy check (D4) is still needed before the full policy is enforced.

## 16. Mobile results

Both apps were built again after the D9 update, as release builds for the `Pixel_8_Pro` emulator and the `iPhone 18 Pro` simulator, and once more after the fixes. The bundles contain the loopback API address, 0 `onrender.com` addresses and 0 synthetic keys. `Podfile.lock` is unchanged. These are virtual devices; nothing here was run on a phone.

### Maestro `N1`–`N8`

"First" is the last run before the fixes. "After fixes" is the last run on the corrected build; a dash means **not run again**.

| Flow | `Pixel_8_Pro`, first | `Pixel_8_Pro`, after fixes | `iPhone 18 Pro`, first | `iPhone 18 Pro`, after fixes |
| --- | --- | --- | --- | --- |
| `N1` Discover, sign in, save, request a visit | Pass, 78 s | Pass, 78 s | Pass, 49 s, dialog tapped by position (M1) | **Pass, 89 s, by label** |
| `N2` Application and document | Pass, 92 s | — | Pass, 101 s | — |
| `N2` Wizard, beds, visit answer | Pass, 85 s | Pass, 102 s, with a photo added | Pass, 56 s | — |
| `N3` Normal links, cold / warm | 7/7, 24 s / 7/7, 20 s | — | 7/7, 78 s / 7/7, 71 s | — |
| `N3` Malformed links, cold / warm | 10/10, 30 s / 10/10, 30 s | — | 10/10, 107 s / 10/10, 177 s | — |
| `N4` Network loss and recovery | Pass, 48 s | — | Pass, 67 s | — |
| `N5` Permissions and photo choice | **Fail (M7)**, 56 s | **Pass, 57 s** | Pass, 39 s | Pass, 40 s, photo access denied |
| `N6` Resume, restart, switch, revoke | Pass, 79 + 6 s (M4 seen) | **Pass, 78 + 6 s** | Pass, 78 + 10 s (M4 seen) | **Pass, 83 + 10 s** |
| `N7` Inbox without push | Pass, 43 s | — | Pass, 37 s | — |
| `N8` Large text and keyboard | **Not passed (M6)**, 19 s: slight clipping | — | **Not passed (M6)**, 62 s: layout fails | — |
| Extra: session revoked while picking a photo | — | Pass, 52 + 6 s | — | — |

- **`N8` is an open defect.** Its flow finishes in Maestro, but the screenshots show clipped text and, on iOS, an overflowing tab bar. The first Android `N5` also finished in Maestro; the screenshots and server log showed the missing photo.
- **`N3` was not run again after the M7, M1 and M4 fixes.** The earlier results stand for the earlier build. M4 changed `app/index.tsx`, the screen that opens after a malformed link, so the release candidate needs a new run. **`N3` does not waive or clear the `decode-uri-component` gate** (section 17).
- **`N5` and uploads.** On Android the photo reached only the local stand-in. On iOS the test blocked the upload, so that run shows only that the photo is kept.
- **Restart.** Twelve quick screenshots of a signed-in restart on each platform show no Welcome screen.
- **Failed attempts.** In the first round, several flows failed until test scripts and seed data were corrected. After the fixes, Android `N5` and `N6` each failed once because of the test setup. The table gives the final runs.
- **Crashes.** None were recorded.

### Mobile fixes

| Bug | Cause | Fix |
| --- | --- | --- |
| **M7** Chosen photos vanished on Android (3 of 3 tries) | The picker puts the app in the background. The photo came back while `/auth/me` was being checked again, and the session guard dropped it | `Step6Photos.tsx` and `OwnerWizardWorkspace.tsx` hold the photo and its slots until the check ends; then the **unchanged** guard runs |
| **M1** iOS exposed the sign-in dialog as one element | The backdrop wrapped the whole dialog | In `auth-gate-modal.tsx` the backdrop is behind the dialog, the title is a heading, and focus stays inside |
| **M4** Signed-in users saw Welcome after each restart | Home redirected before the stored session was restored | `app/index.tsx` shows "Checking session" until the check ends. Guests still get Welcome on every launch |

**M7 and other sessions.** If the session was revoked or signed out, or belongs to another user, the photo is dropped and its slots are freed. A revoked user sees "Your session has expired. Please sign in again." The photo does not come back after a new sign-in.

M1 was checked in the accessibility tree, not by listening to VoiceOver.

**Checks.** Mobile lint, typecheck and `config:mobile` exit `0`. Jest passes with 1,340 tests in 47 suites: 0 `console.error`, 0 `requestClose` notices, and no open-handle or crash warning. Of the 6 new tests (three for M7, one for M1, two for M4), four fail on the old code. The other two protect behaviour that was already right.

## 17. Still open

**The local browser, emulator and simulator runs are complete, with `N8` recorded as an open defect. T-45 is not closed:** the physical-device checks and CI are outstanding. T-46 also stays open. **Public authentication and Mobile distribution remain blocked.**

### Launch gates: not waived and not cleared by this work

- **D7, physical devices (PENDING):** VoiceOver and TalkBack by ear, the real keyboard, safe areas and notch, app-switcher privacy, the keychain after reinstall and restore, the real Android camera and gallery prompt, and the owner's approval of the screenshots.
- **`decode-uri-component`:** both advisories must be resolved in the shipped app, **and** normal and malformed links verified again, cold and warm, on Android and iOS. This is required before public Mobile distribution or `AUTH-02`. See [`dependency-audit-triage.md`](dependency-audit-triage.md).
- **D5:** one supervised upload from the native app to a real Cloudinary test account.
- **`EMAIL-01`–`05`:** live Brevo checks.
- **`AUTH-04`:** verified HTTPS links. `N3` used the app's own link scheme only.
- **T-46:** the timed hosted restore and the other live evidence in the T-46 report.
- **Branch protection (`D6` in section 1; owner action):** require **all seven** CI jobs. DONE: the names were corrected, and PR #78 passed all seven (section 22).

### Deferred to a separate pre-launch pull request

This list is the state on 2026-12-24 before the fixes in section 21.

**Mobile**

| | Problem |
| --- | --- |
| **M2** | "Next" on the sign-in email field does nothing (`login.tsx:130`) |
| **M3** | On iOS the keyboard covers the visit message and most of "Send visit request" |
| **M5** | "Maximum 12 photos reached" shows while the picker is open |
| **M6** | At accessibility text sizes, text is clipped and the tab bar overflows, mainly on iOS |
| Welcome | Guests see Welcome on every launch, under a "temporary development policy" (`session-context.tsx:91`) |

**Web scaffold.** Developer navigation is live on staging at `/showcase`, `/auth` and every "Page not found" page, though not on `/` or `/search`. Nothing in it is limited to development builds.

- `LayoutFrame.tsx`: the links `UI kit`, `Auth`, `Tenant`, `Owner` and `Admin`; "Layout previews", "Shared layout preview" and "DormioStay foundation"; and "Frontend foundation" in the footer. Signed-in Students and Owners see them too.
- `src/app/router.tsx`: the public routes `/showcase` (line 212) and `/auth` (215–216), and the placeholder "Tenant workspace" (226), which is the Students' home page after sign-in.
- `NotFound.tsx:14`: "Back to the UI kit →".
- Tests that will change: `App.test.tsx`, `auth-integration.test.tsx` and `LegalPage.test.tsx`.

## 18. Proposed commits (`6 + 27 + 6 + 6 = 45` files)

| Commit | Files | Content |
| --- | --- | --- |
| 1. API test fix and closed test environment | 6: 1 modified, 5 new | `test_t45_security_postgres.py`; `apps/api/tests/e2e/` (4); `test_t45_e2e_environment.py` |
| 2. Browser journeys, Web fixes and the seventh CI job | 27: 9 modified, 18 new | `ci.yml`, `package-lock.json`; in `apps/web`: `eslint.config.js`, `package.json`, `tsconfig.json`, `vite.config.ts`, `main.tsx`, `App.test.tsx`, `Step5HouseRules.tsx`. New: `apps/web/e2e/` (9), `playwright.config.ts`, `zod-config.ts` and its test, `scripts/e2e/` (6) |
| 3. Mobile fixes M7, M1 and M4 | 6 modified | `app/index.tsx`, `auth-gate-modal.tsx`, `OwnerWizardWorkspace.tsx`, `Step6Photos.tsx`, `guest-navigation-and-hero.test.tsx`, `t45-journeys.test.tsx` |
| 4. Documents | 6 modified | This report, `Operational Readiness Checklist.md`, `Feature Ticket List.md`, `launch-checklist.md`, `T-46 Verification Report.md`, `operations-runbooks.md` |

No file is in two commits. Commit 2 needs the test environment from Commit 1. The commits have not been tested one by one. Untracked `Icon\r` is unrelated and excluded.

## 19. Corrections after the first independent review (2026-12-24)

The review returned HOLD with three blocking and two other findings. The re-review is pending.

| Finding | Correction |
| --- | --- |
| **1** (blocking) Containers were removed by name | `start.sh` refuses a taken name before it creates anything, records each container ID and labels it with the run. `stop.sh` removes only a container that is both recorded and labelled, with its own volumes |
| **2** (blocking) Caller credentials survived, and Redis was cleared unchecked | Targets are checked and then replaced with the fixed synthetic ones, which match `start.sh` and `ci.yml`. `FLUSHDB` is gone: `prepare` refuses a Redis server that holds any key, before it touches the database. 7 new test cases |
| **3** (blocking) The report check joined the results of separate registrations | Each test must have one registration, one attempt, `retry: 0` and consistent status fields and totals. All seven review cases are tested, plus one test for contradictory fields |
| **4** The browser tests wrote `apps/web/dist` | The build goes to `apps/web/node_modules/.cache/e2e-dist`, which is already ignored |
| **5** Runbook wording | All seven CI jobs are required on this pull request and every later one |

**Container trials.** With a container of either name present, `start.sh` exited `1` and the container was unchanged. A forged state file did not make `stop.sh` remove it. When port `6379` was taken after both containers had been created, `stop.sh` removed those two and left the other one. `prepare` refused a real Redis with one key, and the key remained.

**Full run (2026-12-24, `02:56Z`).** `scripts/e2e/run.sh`, run directly, exited `0`: 14/14 in 38.1 s, 0 unexpected policy violations, the deliberate violation caught, and the report accepted. This replaces the 38.4 s run in section 15. Its containers and volumes were gone afterwards, and `apps/web/dist` was unchanged with no synthetic key.

**Earlier run, superseded.** A stopped, half-deleted `dormiostay-e2e-redis` container was left from the Mobile runs of 2026-12-23, and the new check correctly refused to start beside it. The 38.4 s run, the Redis name trial and the port trial therefore used the same scripts with a temporary `docker` wrapper, outside the repository, that changed only the prefix of the container names. With the owner's approval, that container and its own volume were then removed, and the direct run followed without the wrapper.

## 20. Publication, merge and deployment (PR #73)

- **Pull request.** [PR #73](https://github.com/manishkr6/dormiostay/pull/73) was merged on `2026-12-24T03:12:48Z` by `manishkr6` as `9001b632cfe3d4da7b3e49aeeef6f036fc974e9f` (parents `93d177c` and `8efb726`; 45 files, `+2,969 / −127`). The remote branch was kept.
- **Commits.** `bf0ed3a` (API), `df36a3f` (Web and CI), `e88a49f` (Mobile) and `8efb726` (documents): 6, 27, 6 and 6 files.
- **Review.** GitHub records no review. Off GitHub, Astra cleared the corrections in section 19 and then returned `CLEAR TO MERGE`; both were relayed by the owner.

| CI run (first attempt) | Revision | Result | `api` | Playwright | `web` | `mobile` | DB-07 on PostgreSQL 16 / 17 / 18 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [`51496826563`](https://github.com/manishkr6/dormiostay/actions/runs/51496826563) (PR) | `8efb726` | 7/7 | 457 s | 141 s, 14/14 | 151 s | 179 s | 142 / 145 / 159 s |
| [`51498328131`](https://github.com/manishkr6/dormiostay/actions/runs/51498328131) (post-merge) | `9001b63` | 7/7 | 516 s | 143 s, 14/14 | 124 s | 193 s | 154 / 146 / 111 s |

- **Totals, both runs.** API baseline 1,408 passed, 266 skipped; T-45 10/10; T-46 Redis 3/3; Web 964 tests in 62 files; Mobile 1,340 tests in 47 suites with no `console.error` and no `requestClose` notice; DB-07 112/112 on each version. The `api` and Playwright jobs are each limited to 900 s.
- **Deployments.** API `dep-dcm8rcnb9u1s73ci9trg` (GitHub `8810380637`, `03:13:53Z`) and Web `dep-dcm8rcfb9u1s73ci9tpg` (GitHub `8810380608`, `03:13:42Z`) succeeded.
- **Staging checks.** Read-only `curl` from `03:14:03Z` to `03:14:10Z`: `/healthz` and `/readyz` return `200`, all six Web headers match `render.yaml`, and `/docs`, `/api/v1/auth/csrf` and `/api/v1/admin/overview` return `404`.
- **Follow-up.** The Playwright job now also runs `check-report.test.mjs`. That step is pending its first PR CI run.

**Nothing in section 17 is closed by this merge.** The physical-device checks, `N8` and every launch gate stay open.

## 21. Pre-launch fixes and branch protection (`feat/v1-prelaunch-polish`)

These fixes start from `main` (`9001b63`). They are tested with Jest, Vitest and Playwright only. **Review, publication and PR CI are pending, and nothing here was run on a simulator, an emulator or a phone.**

| Item | Change | Still needed |
| --- | --- | --- |
| **M2** | "Next" on the sign-in email field moves the focus to the password | A run with the real keyboard |
| **M3** | The visit form counts the gap above the iOS sheet, so the keyboard no longer covers "Send visit request", and it scrolls to the message | A run on iOS |
| **M5** | "Choosing photos…" shows while the picker is open. "Maximum 12 photos reached" shows only when the listing is full | — |
| **M6** | Tab labels grow up to 1.3 times; five tabs then fit. "Notifications" is no longer cut off in the signed-in bar. The wordmark stays whole and the header buttons stay on the screen. On iOS, holding a tab shows its label enlarged | `N8` again on both platforms |
| Welcome | Shows on the first launch only. Leaving it, or signing in, is remembered on the device. M4 is unchanged | — |
| Web scaffold | The developer links are gone. `/showcase` and `/prototype` exist only in development builds; `/auth` is removed. "Page not found" links to the home page. `/tenant` opens `/search` | — |

- **Local results (2026-12-24).** Web 967 tests, Mobile 1,352 tests in 48 suites, and the browser tests `W1`–`W5` 14 of 14. The browser run used a copy of the scripts with other container names, because a stopped container of an earlier run held the usual name.
- **Known flaky warning, not caused by these changes.** In a slow run, `guest-navigation-and-hero.test.tsx` can log "An update to VirtualizedList inside a test was not wrapped in act". It passes, and the same happens with the code of `9001b63`.
- **Side effects of removing the "Tenant workspace" page.** Students see "My profile" instead of "My workspace" in the site header. A failed sign-out now also shows on the public pages.
- **`N8` stays an open defect** until it passes on both platforms. `VisitActionDialog.tsx` and `ReportSheet.tsx` use the same iOS sheet as M3 and were not changed; check them in the same run.
- **`N3`** must also run again, because `app/index.tsx` changed. The `decode-uri-component` gate stays open.
- **Branch protection (`D6`): active, but not correct yet.** Checked through the API on 2026-12-24: ruleset [`30392155`](https://github.com/manishkr6/dormiostay/rules/30392155) (`Protect main`) requires a pull request with 0 approvals and seven checks from GitHub Actions on the default branch, with no bypass. `Browser tests (Playwright)`, `DB-07 PG 16`, `DB-07 PG 17` and `DB-07 PG 18` match no CI job, so GitHub waits for them for ever and **no pull request can be merged**. Replace them with `Browser tests (Playwright W1-W5)` and `DB-07 migration guard (PostgreSQL 16)`, `(PostgreSQL 17)` and `(PostgreSQL 18)`. `D6` stays open until a pull request passes all seven. **Resolved on 2026-12-26; see section 22.**

## 22. Mobile follow-ups and `N8` again (`fix/t45-mobile-followups-and-docs`, 2026-12-26)

- **Status:** implemented from `9969f15`, with local checks and an independent review done. **Merged** in PR #85 as `4a17ec7` (`2026-12-26T05:54:37Z`). PR CI `51904856602` and post-merge CI `51905722550` passed all 7 jobs, and the Render deployment of Web (GitHub `8856923569`) succeeded. The API was not redeployed, because nothing in `apps/api` changed.
- **Scope:** Mobile and Web clients and documents. No API, migration, grant, secret, variable or dependency changes.

| Item | Change | Test |
| --- | --- | --- |
| `Pressable` styles | NativeWind drops a style given as a function. Six files still did this (PR #78 said eight): `property-card`, `legal-document`, `auth-gate-modal`, `ui`, `RoomAvailabilityEditor` and `saved`. All use `StyledPressable` now | `pressable-styles.test.tsx`, with a scan of all `.tsx` files |
| Unsaved host application entries | Kept in memory for the same user when a session check fails because of the network. The screen stays hidden meanwhile. Sign-out, an ended session, another user, or a successful save or submission erases them. Closing the app loses them | `host-application-offline.test.tsx` (10 tests; two fail without the kept entries, and one without the review fix below) |
| Large text | Above 1.5 times, Save Draft and Continue sit at the end of the page, and the keyboard closes on saving, so the answer stays in view. The sign-in dialog scrolls and its close button stays in reach. Signed-in tab titles grow up to 1.5 times and step labels up to 1.3 times. The step header, "Use Current Location" and the sign-up link wrap | `large-text.test.tsx` |
| Web wording | "Sikkim’s Student Stay Standard" is now "Student stays across Sikkim"; "Fewer mismatched visits" is now "Clear room details upfront" | `MarketingPages.test.tsx` |

**`N8`, checked by script and by eye** on the `Pixel_8_Pro` emulator (text scale 2.0) and the iPhone 18 Pro Simulator (largest accessibility size). The app used local services and synthetic accounts. The Maestro `N8` flow itself was not run again.

| Screen | Android | iOS |
| --- | --- | --- |
| Host application, Steps 1 and 2 | First run: the progress badge and a step label were clipped. PASS after the fix | First run: **blocked**, the fixed buttons covered the form. PASS after the fix |
| Save Draft | Error shown above the buttons: PASS. A successful save was not run | Error and successful save: PASS (three fields were typed at normal size, and the size was changed before saving) |
| Sign-in dialog | PASS | First run: **blocked**, the close button was off the screen. PASS after the fix |
| Sign-in page | First run: the sign-up link was clipped. PASS after the fix | Sign-in worked |
| Availability buttons, amenity checkboxes | PASS | PASS |
| Policy links | Not checked at large text | PASS |
| Saved stays | PASS | Not checked at large text |
| Signed-in tab titles | PASS | First run: clipped. After the fix, the longest title fits in the same kind of header on a temporary test screen; the signed-in screens were not opened again |

- **Remaining limits, none blocking:** on iOS, long words break in the middle, and placeholders and the area name on Home are shortened. If the text size is changed while the app is open, some iOS text stays clipped until the app is restarted. On Android, the locality placeholder is cut off at its end.
- **`N8` and `M6` stay open** for the visit dialogs and the report sheet (`VisitActionDialog.tsx`, `ReportSheet.tsx`), which were not checked, and for the gaps in the table. `M3` was not checked either. `M2` worked on both platforms: "Next" on the email field moved to the password.
- **At normal text size,** the saved list and the policy links were viewed on both platforms; the availability buttons, amenity checkboxes and sign-in dialog on Android only. All were correct.
- **Network drop in the real app: PASS on both platforms.** With entries typed and the connection cut, returning to the app showed the sign-in page with "Unable to reach DormioStay right now", and no entry was visible. After reconnecting and returning again, the entries were back.
- **Independent review (2026-12-26):** one important finding, now corrected. If the answer to a submission was lost, the kept entries stayed in memory and could later cover newer data from the server. They are now erased as soon as the app loads the application as submitted or approved. One narrow case stays: if a reviewer returns the application before the app has loaded it as submitted, the old entries are still shown. This fix was tested with unit tests only, not in the running app.
- **Branch protection (`D6`): DONE.** Ruleset `30392155`, read through the API on 2026-12-26, requires seven checks whose names all match our CI jobs. PR #78 passed all seven and was merged without a bypass.
- **Local results:** Mobile 1,595 tests in 62 suites and Web 1,140 tests in 71 files passed, with typecheck and lint for both clients, `config:mobile`, the Web production build and the root format check.

## 23. Web session re-check keeps unsaved input (`fix/web-session-recheck-keeps-forms`, 2026-12-29)

- **Status:** implemented from `6927e68` and checked locally. Self-review completed (caught and fixed the `ProfileSections.tsx` flag bug and the `TenantVisits.test.tsx` gap). All four code commits are now independently reviewed and approved to push (no blockers or majors): `b81fec8` and `be080ac` were independently reviewed in the first pass (M1, M2, and m1–m3 resolved in `df35681` and `4e0d58e`); `df35681` and `4e0d58e` were independently reviewed in a fresh session and approved to push after this docs-only edit (1,411 tests in 82 files [681 + 730], TypeScript, lint on `src/lib`, `src/pages/owner`, and `src/components/profile`, Chromium ID-hint layout at 320/360/768/1024/1440px with 0 and 300 chars, and 7 scratch mutations passed: M1 profile error gate [4 fail], M2 refresh on focus [17 fail], M2 cancel on save [1 fail], m2 messages dropped on refresh [1 fail], m2 messages kept after save [1 fail], R1 refusal check [4 fail], R2 `refreshSession()` refreshes pages [1 fail]; the reviewer did not repeat the production build or the M1 mutation checks for the host application and two wizard gates, which were covered in the earlier pass). PR, CI, merge and deployment are PENDING.
- **Problem:** closing the file picker, or returning to the window, focuses the page and re-checks the session. The Web app then showed "Verifying your session…", which unmounted the page and lost unsaved input for Tenants, Owners and Admins.
- **Scope:** Web client and documents only. No API, migration, grant, secret, variable or dependency changes, so no new readiness prerequisite.

| Item | Change | Test |
| --- | --- | --- |
| Session check on focus | Runs in the background. No connection, `429` and `5xx` keep the page of a confirmed session. `401`, a refused Admin session, another account, a sign-in or sign-out, and a change in another tab still remove it | `session-recheck.test.tsx` and the existing session tests |
| Data on return to the window | After a check confirms the same account, active queries older than their `staleTime` are read again, host approval first. Nothing is read after a failed, refused or overtaken check, or once the approval read is refused | `session-recheck.test.tsx`, "returning to the window"; `OwnerVisitsPage.test.tsx`, F4 |
| Host application, listing wizard (approval and listing reads) and profile pages | A failed background refresh keeps a page that has already loaded | `session-recheck.test.tsx`, "a failed refresh of …" (5 tests) |
| Profile form (Tenant and Owner) | A new copy of the profile fills only the fields that were not edited. A save clears only the fields that still hold what was sent; anything typed during the save stays as an unsaved edit | `session-recheck.test.tsx`, "saving …" |
| Visit request dialog | No code change. Tests now cover both loading states: no Send button before the first session check has finished, and Send disabled in an open dialog while a replaced session loads | `TenantVisits.test.tsx` |

**Self-review findings, both corrected.** (1) A "saving" flag let a background refresh replace typed words after a save that changed nothing, or during a save that then failed. The flag is gone. With the form of `6927e68` put back, 11 of the profile tests in `session-recheck.test.tsx` as of `be080ac` fail. (2) After the focus check stopped disabling Send, no test covered Send while the session is loading.

**Tests changed because focus no longer remounts a page:** `OwnerDashboardPage.test.tsx`, `OwnerVisitsPage.test.tsx`, `TenantVisits.test.tsx` and `visit-harness.tsx` now leave the page and return, or use a message from another tab.

**Independent review findings, corrected in the third commit:**

- **M1, tests that could not fail.** The test of a failed host application refresh looked at the page before React had shown the error, so it passed with the old code too. The profile pages and the listing wizard had no such test. All five tests now wait and assert that the query is in `error`.
- **M2, out-of-date data.** Keeping the pages mounted had also removed the refresh that the remount gave. A confirmed focus check now reads stale active queries again. Because such a read can overlap a save, the wizard cancels a listing read that is in flight before it stores what was saved.
- **m1:** four comments no longer say that a focus check remounts pages. **m2:** a background refresh keeps the profile form's validation messages and visited fields; a save or another account starts without them. **m3:** the hint "Never enter full ID numbers here." is back, under the property address. The 12-digit Aadhaar check is unchanged.

**Mutation check (scratch copies outside the repository, `session-recheck.test.tsx` and `OwnerVisitsPage.test.tsx`).** The unchanged copy passed 107 of 107. Each change below was made alone, and made the intended tests fail:

| Change put in | Tests that failed |
| --- | --- |
| Old error gate of the host application, the profile pages, the wizard's approval read or the wizard's listing read | 2, 4, 2 and 2 |
| No refresh on focus | 13 |
| Refresh ignores `staleTime`; refresh restarts reads in flight | 1 each |
| Refresh also after a check that got no answer; or after one that a newer check overtook | 2 and 1 |
| Host approval not read first | 2 |
| Wizard does not cancel the read in flight on save | 1 |
| `refreshSession` changes on every check, which makes refused reads loop | 1 |
| Validation messages dropped, visited fields dropped, or messages kept past a save | 1 each |

**Author's check of `df35681`, corrected in the fourth commit:**

- **R1, refused approval read.** When the approval read of an Owner was itself refused, the other stale queries were still read once. The refresh now stops if `profileAccessDenied` recognises the refusal: any `401`, or a `403` with `ACCOUNT_DISABLED` or `FORBIDDEN_ROLE`. Four tests cover `/owner/account` and `/owner/application`, which stay open.
- **R2, a test that could not fail.** "does not reload pages when a page itself asks for a check" looked only at the profile, which the save had just made recent. It now also requires that the saved list, which is still out of date, is not read.

| Change put in (scratch copies; the unchanged copy passed 111 of 111) | Tests that failed |
| --- | --- |
| The check for a refused approval read is removed | 4, the new R1 tests |
| `refreshSession()` also refreshes pages (only the R2 test was run, because this change makes refused reads loop) | 1, in under 3 seconds |

**Follow-ups, not changed here:**

- **N1, refused approval read in the gap between session check and approval read (`session-recheck.test.tsx:404-431`).** If host approval is refused in the brief gap between the session check and the approval read, both `/owner/account` and `/owner/application` stay open until the next focus check gets an answer. The API still refuses every new request, and only the owner's own already-loaded data remains visible. On `/owner/account`, this is a silent version introduced by the R1 fix in `4e0d58e` (previously the profile read ran, got refused, and showed the "Refresh session" card); a refused save on this page does trigger a session check (`ProfilePages.tsx:90-92`). On `/owner/application`, a refused save displays the API error without triggering a session check (`HostApplicationPage.tsx:312-314`). Note that the comment at `auth-context.tsx:40-41` (`"A refusal is for the page to handle"`) is inaccurate for `/owner/account`, and `session-recheck.test.tsx:404-431` partly locks in N1 (closing the page directly on refusal would break it, while calling `refreshSession()` alone would likely still pass against the mocked check).
- **Profile form, budget message (R3, minor).** If the minimum is above the maximum and a background refresh then raises the maximum, the message stays on the valid field until it is visited or saved. Saving works.
- **Profile form, message during a save (minor).** If a field is made invalid while a save is in flight, its message goes when the save succeeds, and returns at the next save. Nothing invalid is sent.
- **Listing wizard, cancelled read (minor).** `updateCachedProperty` does not wait for `cancelQueries`. A read that has ended but is not stored yet, a gap of a few microtasks, could still replace a save.
- **M2 save-race test scope.** The M2 save-race test checks the cached listing rather than the rendered screen (fails if `cancelQueries` is removed).
- **`refreshSession()` vs. in-flight focus refresh.** Calling `refreshSession()` while a focus check or approval read is running drops that focus refresh (`auth-context.tsx:69-72`, `:41`); stale data waits until the next focus.
- **Non-JSON `200` replies.** A captive Wi-Fi portal can answer the session check with a page of its own. That is not treated as a missing answer, so it still closes the page.
- **`notifications-context.tsx`.** The list stays in memory when one Tenant or Owner account replaces another, until the next successful refresh. This was so before this branch.

**Local results (in `apps/web`, 2026-12-29), for the branch with all four commits, unless a row says otherwise:**

| Command | Result |
| --- | --- |
| `npx tsc --noEmit -p .` | PASS |
| `npm run lint` | PASS, zero warnings |
| `npm run build` | PASS |
| `npx vitest run --shard=1/2` and `--shard=2/2` | PASS: 1,411 tests in 82 files (681 and 730). It was 1,407 as of `df35681` and 1,383 as of `be080ac` |
| Chromium through Playwright, `/owner/application` at 320, 360, 768, 1024 and 1440 px, with a **mocked API**, run as of `df35681` | PASS: no sideways scroll; the ID number hint shares the line of the character count from 768 px, and stands above it at 320 and 360 px |
| The same at 360, 1024, 1280 and 1440 px, run as of `be080ac` | PASS: no sideways scroll; the seven footer links share one row from 1024 px, with the email beside them from 1280 px; Card 01, Card 02, Readiness in that order at 360 px; submitting an incomplete form shows the missing fields |

**Live browser checks (PENDING; they run after the deployment on Render):** choosing a file with the macOS file picker without losing typed input, an upload to the staging Backblaze B2 bucket and its preview in Admin, and `GET /api/v1/geo/reverse`. The mocked checks above do not count towards these.
