# T-45 Verification Report — Security and end-to-end test suite

**Ticket:** T-45 · Security and end-to-end test suite

**Branch:** `feat/t45-security-e2e` from `main` (`44750d74328285cd8721a872be75587d87fcae7c`)

**Status (2026-12-23):** The automated layer is complete and passes locally. It was merged to `main` through PR #70 (`a5b066c4578918d0a19f929e8aeb016fe2a1f224`, `2026-12-23T08:17:44Z`), and both Render deployments succeeded (section 11). **The ticket is not closed.** The live Playwright (Web) and Maestro (Android and iOS) journeys, VoiceOver and TalkBack, and the keyboard and safe-area checks have not been run. They must pass before T-46 launch (section 9).

No migration, grant, dependency, environment variable or GitHub setting was added or changed, and no hosted service was touched.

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
| (2) RLS for every table | Per-feature suites | `test_t45_01` checks forced RLS on all 29 tables, and that the runtime role holds no privileges exceeding the allowlist. `DB-07` checks the exact grants at `0016`. `test_t45_02` proves with the table owner that a private row exists, then that no other account sees it |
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
