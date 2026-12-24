# DormioStay — Operations runbooks

**Ticket:** T-46 · **Audience:** the operator on call · **Related:** [Launch checklist](launch-checklist.md), [Deployment guide](deployment-and-environments.md), [Environment configuration](Environment%20Configuration.md)

**Rules for every procedure**

- Each hosted step needs the owner's explicit approval first: a restore, a change to a secret, SQL on a hosted database, a deployment or a paid plan.
- Never paste a connection URL, key, code or personal detail into a ticket, chat, screenshot or report. Record times, revisions, counts and results only.
- Nothing here has been run on a hosted service. Section 7 lists what was rehearsed locally.

## 1. Back up and restore the database

**Before launch.** Neon's free plan is not enough. Enable the backup-capable plan (listed at $19 a month, see section 10 of the deployment guide), write down its restore window, and do one timed drill.

**Drill, and also the first half of a real recovery**

1. Note the start time and choose the restore point.
2. In Neon, restore that point **into a new branch**. Never restore over the running branch.
3. Copy the new branch's **direct** owner URL (the host has no `-pooler`), with `sslmode=verify-full`.
4. From `apps/api`, check the copy. The command asks for the URL without showing it:

   ```bash
   .venv/bin/python scripts/verify_restore.py --host HOST --database NAME \
     --min-rows users=1 --min-rows properties=1 --min-rows audit_logs=1
   ```

   Choose minimums close to the counts you expect. Without them a copy that has the right structure but no data passes.
5. Read the result. Any `RESTORE_CHECK_FAILED` line means: do not use the copy. `RESTORE_CHECK_PASSED` proves only what the first column says:

   | Checked | Not checked |
   | --- | --- |
   | The migration head, and the names of all 29 tables, their columns, constraints, indexes, triggers, policies and functions | The exact definition of an index or a constraint, and column types and defaults |
   | Flags: forced RLS on every table, valid indexes and constraints, enabled triggers, and each policy's command, type and role | The text of a policy's `USING` and `WITH CHECK` expressions |
   | Function bodies, by checksum | Whether the stored rows are right or complete. It only counts them |
   | Every application object belongs to the connected owner | Whether sessions, passwords, bans and tokens are still current. See "Real recovery" |
   | `dormiostay_app` can sign in, connect and use the schema. It has no elevated attribute, membership, ownership or `CREATE`, and its privileges match the allowlist | |

6. Note the end time, and record both times, the restore point, the row counts and the result in the launch checklist.
7. After a drill, delete the drill branch with the owner's approval.

The script only reads. It opens a read-only session, refuses a pooled host, the runtime role and a remote URL without `verify-full`, and never uses a configured `DATABASE_URL`. It prints table names and counts, never a row.

**Real recovery, after a passing check**

A restore brings back old access as well as old data. A session that was signed out, a password that was replaced, a used recovery code or a banned account from after the restore point **works again**. Public traffic therefore stays off until step 9 is signed.

*Stop*

1. Suspend the API service and the email worker in Render. Set `AUTH_ENDPOINTS_ENABLED=false` on the API before it is ever resumed. With that setting there is no sign-in, account, listing or Admin route.
2. Tell people what is lost. Everything written after the restore point is gone, including signups, visits, approvals and audit entries.
3. **Keep the old branch.** It is the record of what changed after the restore point. Only read from it, and do not delete it before step 12.

*Reconcile the restored branch, with public traffic off*

4. **Cancel all old access.** Connect with `psql` to the restored branch's direct URL. Set `reference` with `\set` to a reference such as `INC-2027-01`, then run this block. It signs everyone out, cancels every open verification link, reset link, Admin challenge and recovery code, and stops unsent emails, because their links no longer work and some may have been sent already.

   ```sql
   BEGIN;
   SELECT set_config('app.role', 'system', true), set_config('app.user_id', '', true);

   UPDATE public.user_sessions
   SET revoked_at = now(), revocation_reason = 'database_restore', updated_at = now()
   WHERE revoked_at IS NULL;

   UPDATE public.email_verification_tokens SET used_at = now(), updated_at = now()
   WHERE used_at IS NULL;
   UPDATE public.password_reset_tokens SET used_at = now(), updated_at = now()
   WHERE used_at IS NULL;

   UPDATE public.admin_mfa_challenges SET consumed_at = now(), updated_at = now()
   WHERE consumed_at IS NULL;
   UPDATE public.admin_recovery_codes SET used_at = now(), updated_at = now()
   WHERE used_at IS NULL;

   INSERT INTO public.audit_logs (action, target_type, reason)
   VALUES ('database_restore_access_cancelled', 'database', :'reference');

   -- Only the worker role may change the outbox.
   SELECT set_config('app.role', 'worker', true);
   UPDATE public.email_outbox
   SET status = 'failed', failed_at = now(), last_error = 'database_restore', updated_at = now()
   WHERE status IN ('queued', 'sending');
   COMMIT;
   ```

5. **List what changed after the restore point.** Run this on the **old** branch, with `restore_point` set to the time and its time zone. Run the first and the last query on the restored branch too, and compare. The lists hold IDs and states only; keep them out of tickets and chats.

   ```sql
   BEGIN READ ONLY;
   SELECT set_config('app.role', 'system', true), set_config('app.user_id', '', true);

   -- Bans, suspensions and roles.
   SELECT id, role, status FROM public.users WHERE status <> 'active' OR role = 'admin' ORDER BY id;

   -- Accounts whose password may have been replaced.
   SELECT DISTINCT user_id FROM public.password_reset_tokens
   WHERE used_at > :'restore_point' ORDER BY user_id;

   -- Admins whose authenticator was replaced or removed.
   SELECT user_id FROM public.admin_mfa
   WHERE enabled_at IS NULL OR enabled_at > :'restore_point' ORDER BY user_id;

   -- Listings that are live or have the badge. What is missing here was hidden or lost the badge.
   SELECT id, status, verification_status FROM public.properties
   WHERE status = 'approved' OR verification_status = 'verified' ORDER BY id;
   COMMIT;
   ```

6. **Apply it to the restored branch,** in one transaction that starts with the same `set_config` line as step 4. Check each row count before `COMMIT;`.

   | Found in step 5 | Do this for each ID |
   | --- | --- |
   | Account is banned or suspended on the old branch only | `UPDATE public.users SET status = 'banned', updated_at = now() WHERE id = …;` (or `'suspended'`) |
   | Role differs | Stop. No feature changes a role. The owner decides before you continue |
   | Password may have been replaced | `UPDATE public.users SET password_hash = '!reset-required', updated_at = now() WHERE id = …;` No password matches this value, so the person must use "Forgot password" |
   | Admin's authenticator was replaced or removed | Set that Admin to `suspended`. After step 11, two people set the account to `active` and complete section 3 in the same sitting |
   | Listing is `approved` on the restored branch only | `UPDATE public.properties SET status = 'suspended', suspension_reason = 'Hidden after review. Contact DormioStay.', updated_at = now() WHERE id = …;` |
   | Listing is `verified` on the restored branch only | `UPDATE public.properties SET verification_status = 'unverified', verified_by = NULL, verified_at = NULL, updated_at = now() WHERE id = …;` |

   **If the old branch cannot be read,** assume the worst: apply the password row to **every** account, and take bans, suspensions and hidden listings from the Admins' own records. The owner approves this in writing.

7. **Check the database password.** If the password of `dormiostay_app` was replaced after the restore point, the restored branch has the old one again. Set a new one.

*Point both services to the restored branch, with public traffic still off*

8. Set `DATABASE_URL` to the restored branch's **pooled** URL for `dormiostay_app` on the API **and** on the email worker. Do not assume that one service copies the other.
   - Open the Environment page of each service. Confirm that the host and database name are those of the restored branch, and that `AUTH_ENDPOINTS_ENABLED` is still `false`.
   - Resume the API. `/readyz` must answer `ready`, and `/api/v1/auth/csrf` must answer `404`.
   - Resume the worker. Its next run must finish without an error in the log.
   - On each branch, run `SELECT usename, count(*) FROM pg_stat_activity WHERE datname = current_database() GROUP BY usename;`. `dormiostay_app` must appear on the restored branch and must **not** appear on the old one. If it does, a service still uses the old branch: suspend both and repeat this step.
   - If no worker is provisioned, write that down instead.
9. **Written sign-off.** Fill in one line for each item in the incident record: the count or result, the time and the name of the person who checked it. A second person reads it and signs. **An empty line means that public traffic stays off.**

   - Restore check passed; restore point and row counts
   - Open sessions, verification tokens, reset tokens, Admin challenges, recovery codes and queued emails: all zero. To check, run the step 4 block again with `ROLLBACK;` in place of `COMMIT;`. Every `UPDATE` must report 0
   - Bans, suspensions and roles compared and applied
   - Passwords replaced after the restore point: blocked
   - Admins with a replaced authenticator: suspended
   - Hidden listings and withdrawn badges applied
   - API points to the restored branch
   - Email worker points to the restored branch, or is not provisioned
   - No `dormiostay_app` connection on the old branch

*Reopen*

10. Only after step 9, set `AUTH_ENDPOINTS_ENABLED=true` on the API. Do this only if it was `true` before the incident: a restore is never the reason to open sign-in for the first time (`AUTH-02`).
11. At once, sign in with a test account on each client, and confirm that a session from before the restore is refused. If anything is wrong, set the value back to `false`. Each Admin then signs in with the authenticator and generates new recovery codes. An Admin who cannot needs section 3.
12. Uploaded files are not in the database. R2 and Cloudinary keep files added after the restore point; list them for clean-up. Delete the old branch only with the owner's approval.

## 2. Replace `TOTP_ENCRYPTION_KEY`

> **Replacing the key makes every stored Admin authenticator unreadable.** The API holds one key and cannot try an old one. After the change, a six-digit authenticator code fails for every Admin. The Admin sees the general "Something went wrong" message, and Sentry receives an `Application error`.

> **Planned rotation is blocked.** Do not replace a working key until the Web app has a screen on which a signed-in Admin can replace the authenticator. The API supports it (`POST /api/v1/auth/admin/mfa/setup` with the current password, then `/enable`), but the Admin page only offers new recovery codes once an Admin is signed in. Do not call the API by hand instead: the password, the session cookie, the new authenticator secret and the recovery codes would pass through a shell or browser console, its history and its scrollback.

**What still works after a key change.** Recovery codes are normalized and stored as SHA-256 hashes. They do not depend on the key, so an unused code still signs an Admin in.

**When the block can be lifted.** All three are needed: the Web screen is released, the full rotation was rehearsed on staging, and the owner approved the date. The procedure is then written here. Until then, keep the key backed up in the password manager. That backup is what prevents the emergency below.

**Emergency only: the key was lost, or it leaked**

A leaked key is not enough to sign in: an attacker also needs the database and the Admin's password. Replacing it takes every authenticator out of use until the Web screen exists. The owner decides in writing whether to do it.

1. **If the key is lost, look for the backup first.** Restoring the same key fixes everything, and the steps below are not needed.
2. If the key leaked and the old one still works, every Admin first signs in, opens `/admin/mfa` and generates new recovery codes, then stores them offline. This also ends that Admin's other sessions.
3. Generate a new key as described in the environment reference, set it on Render and let the API restart. Keep the old key, if there is one, in the password manager.
4. Each Admin signs in with their password and one unused **recovery code**, in the same field as the authenticator code.
5. Each Admin opens `/admin/mfa` and generates ten new recovery codes **at once**. This works without an authenticator. The old codes stop working, so store the new ones offline before leaving the page.
6. Until the Web screen exists, every sign-in uses up one recovery code. Generate new ones while at least two are left.
7. An Admin with no recovery code left needs section 3. Do not use section 3 as a shortcut for rotation.

**To go back,** set the old key again: the old authenticators work again. This does not apply to an Admin who enrolled again through section 3 under the new key.

A key that can be replaced without signing Admins out of their authenticators needs support for two keys at once. That is a code change and is not planned for launch.

## 3. An Admin who lost the authenticator and all recovery codes

There is deliberately no reset button or script. A tool that removes a second factor is the first thing an attacker would look for. Recovery takes **two people** and leaves an audit entry.

| Person | Does |
| --- | --- |
| **Approver** — the owner, or another Admin. Never the person who is locked out | Confirms identity, watches each step, reads the affected row counts aloud before the commit |
| **Operator** — holds the direct database owner credential | Runs the SQL. Never the person who is locked out |

If one person fills both roles, do not continue. Name a second person before launch: this is a launch gate.

1. **Confirm identity** in person, or on a video call that the Approver starts using a number or address known beforehand. An email or a message asking for a reset is not proof.
2. Write down the date, both names, the reason and a reference such as `INC-2027-01`.
3. If a phone or password may be stolen, the Admin resets the password first through the normal emailed flow.
4. Take the Admin's user ID from an earlier audit entry or the account record. Both people check that it belongs to an active Admin.
5. The Operator connects with `psql` to the direct URL and runs the block below. Set `admin_id` and `reference` first with `\set`. Use the reference only, never a name or an address.

   ```sql
   BEGIN;
   SELECT set_config('app.role', 'system', true), set_config('app.user_id', '', true);

   -- Must return exactly one row. If not, ROLLBACK.
   SELECT id, role, status FROM public.users
   WHERE id = :'admin_id' AND role = 'admin' AND status = 'active' FOR UPDATE;

   -- Must update exactly one row. If not, ROLLBACK.
   UPDATE public.admin_mfa
   SET encrypted_totp_secret = NULL, pending_encrypted_totp_secret = NULL,
       pending_token_hash = NULL, enabled_at = NULL, last_used_step = NULL, updated_at = now()
   WHERE user_id = :'admin_id';

   UPDATE public.admin_recovery_codes SET used_at = now(), updated_at = now()
   WHERE user_id = :'admin_id' AND used_at IS NULL;

   UPDATE public.admin_mfa_challenges SET consumed_at = now(), updated_at = now()
   WHERE user_id = :'admin_id' AND consumed_at IS NULL;

   UPDATE public.user_sessions
   SET revoked_at = now(), revocation_reason = 'admin_mfa_manual_recovery', updated_at = now()
   WHERE user_id = :'admin_id' AND revoked_at IS NULL;

   INSERT INTO public.audit_logs (action, target_type, target_id, reason)
   VALUES ('admin_mfa_manual_recovery', 'user', :'admin_id', :'reference');
   ```

6. The Approver reads the counts. Only when the first two are exactly one does the Operator type `COMMIT;`. Otherwise type `ROLLBACK;`.
7. The Admin signs in with their password **at once, while both people wait.** Until this is done, the password alone is enough to enrol a new authenticator. The Admin enrols, stores the ten new recovery codes offline and confirms.
8. The Approver finds the entry "Admin mfa manual recovery" in the Admin audit log, and closes the written record. The entry shows "System" as its actor, because no signed-in account made the change. The action is not in the page's filter list; find it by target ID or date.

## 4. Alerts and incidents

### 4.1 What reaches Sentry

The API and the email worker send fixed text only. No address, name, token, code, link, request or stack trace leaves the service. Look up the matching log lines on Render by `code` or `request_id`.

| Sentry message | Meaning | First step |
| --- | --- | --- |
| `Application error` | An unexpected API error; carries a `request_id` | Find the request ID in the Render log |
| `Redis is unavailable; stricter in-memory rate limits are active` | Section 4.2 | Check Upstash |
| `The email worker could not process a batch` | The worker reached neither its database nor its work | Check Neon and the worker log |
| `The email provider rejected the worker's credentials` | Brevo refused the key. Messages stay queued and lose no attempt | Check the Brevo key and account |

- Each process repeats the same alert at most once an hour. An alert that comes back every hour is still happening.
- A one-shot worker run is a new process each time, so a failing cron job alerts on every run.
- Without `SENTRY_DSN` nothing is sent. **Send a test event from each environment after setting it** (`OPS-04`). Before T-46 the API could not deliver any event at all, so an empty Sentry project proves nothing.

### 4.2 Redis is unavailable

The API keeps working. Each API process counts requests in its own memory with the stricter limits in the Security and Access Document. Counts restart with the process and are not shared between instances.

1. Check the Upstash status and the day's command count. The free tier lists 10,000 commands a day, and running out looks like an outage.
2. If the count is used up, upgrade the plan with the owner's approval.
3. If the credential changed, set the new `REDIS_URL` on Render.
4. The API reconnects on its own. Confirm that the hourly alert stops.

Do not switch rate limiting off to end the alert.

### 4.3 Personal data may be exposed

1. Write down the time and what was seen. Do not copy the data.
2. Contain it: suspend the affected service, revoke sessions or replace the leaked credential.
3. Tell the owner at once. The owner decides, with legal advice, whom to notify and by when (`LEGAL-01`).
4. Preserve logs and audit entries. Do not delete anything.

## 5. Release and roll back

**API and Web**

1. Merge only a pull request with every CI job green. **All seven jobs are required on the T-45 live-verification pull request itself and on every later one**; six was the number for earlier pull requests. The seventh job (Playwright) first passed on `main` on 2026-12-24. Since 2026-12-24 the ruleset [`30392155`](https://github.com/manishkr6/dormiostay/rules/30392155) (`Protect main`) enforces a pull request and seven checks on `main`. **Four of its check names do not match our jobs, so it blocks every merge until they are corrected:** replace `Browser tests (Playwright)`, `DB-07 PG 16`, `DB-07 PG 17` and `DB-07 PG 18` with `Browser tests (Playwright W1-W5)` and `DB-07 migration guard (PostgreSQL 16)`, `(PostgreSQL 17)` and `(PostgreSQL 18)`. The merge to `main` deploys both services.
2. If the release has a migration, apply it first by the DB-07 procedure, after a recoverable snapshot. The code must work with both the old and the new schema.
3. Check `/healthz`, `/readyz`, the Web home page and the response headers.
4. Changes to `headers`, `routes` or services in `render.yaml` may need a **Blueprint sync** in Render. A normal deployment may not apply them. Confirm with `curl` (deployment guide, section 9.3).
5. To roll back, use Render → the service → Events → *Rollback to this deploy*. Roll back Web and API separately, the newer one first. Render then stops deploying automatically until it is switched on again.
6. Never roll back the database schema on a hosted service. Correct it with a new migration.

**Android and iOS**

1. Installed apps cannot be rolled back, and there are no over-the-air updates. Every fix is a new store release.
2. Release in stages where the store allows it, and stop the rollout at the first serious report.
3. Keep the API compatible with every version still installed.
4. **Finalize the policy versions before the first store build.** After a later change, every installed app must be updated before it can sign anyone up.

## 6. Usage alerts

Set provider alerts at **70%** (plan an upgrade) and **90%** (act today). Where a provider has no such alert, check the count each week and write the date in the launch checklist.

| Provider | Watch | At the limit |
| --- | --- | --- |
| Upstash | Commands per day | Stricter in-memory limits (section 4.2) |
| Neon | Storage and compute | Writes or connections can fail |
| Brevo | Emails per day | Messages stay queued and are retried |
| Cloudinary | Monthly credits | Uploads and photos can fail |
| Geoapify | Credits per day | Maps and address search fail; the pin can still be placed by hand |
| Sentry | Events per month | New errors are not reported |
| Gemini | Not used at launch | T-34 to T-43 come after launch |

## 7. What has been rehearsed

Local only, on 2026-12-23, with a disposable PostgreSQL 16 database. Results are in the [T-46 Verification Report](T-46%20Verification%20Report.md).

| Procedure | Rehearsed locally | Still required |
| --- | --- | --- |
| 1. Restore | Dump, restore and check of a local copy; damaged copies are refused. The SQL of steps 4 to 6, run as written on a local copy by an owner without superuser rights | One timed restore of a Neon backup. Steps 7 to 12 need hosted services |
| 2. Key rotation | In the API services only: the old code fails, a recovery code works, and enrolment under the new key works. There is no Web screen for the last part | **Blocked** until the Web screen is built; then one rehearsal on staging |
| 3. Admin recovery | The SQL block above, then sign-in and re-enrolment | Two named people |
| 4. Alerts | The real Sentry client with a recording transport | A test event from each hosted environment |
| 5. Rollback | Not rehearsed | One Render rollback on staging |
