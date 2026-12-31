# DormioStay — Launch checklist

**Ticket:** T-46 · **Last updated:** 2026-12-24 · **Decision:** NOT READY FOR PUBLIC LAUNCH

This list mirrors the launch gates in section 8.4 of the Product Requirements Document. **Every gate must be `PASSED` before public launch. A name or a date does not waive a gate.** Gate IDs such as `DB-09` point to the [Operational Readiness Checklist](Operational%20Readiness%20Checklist.md), which holds the details.

- **Status** is `OPEN`, `PASSED`, or `PARTLY` (some evidence exists, named in the row).
- **Owner** and **Due** are for the project owner to fill in. `_____` means nobody is assigned yet. Every blank owner and date is an outstanding launch gate (T-46 `D8`), to be filled in with the live evidence in the second T-46 pull request.
- **Evidence** is a run number, revision, date or time. Never a credential, address or personal detail.

## 1. PRD readiness gates

| # | PRD §8.4 gate | Owner | Due | Status | Evidence, or what is missing |
| --- | --- | --- | --- | --- | --- |
| 1 | At least 25 to 30 real, moderated listings near ICFAI, in 4 or more areas | _____ | _____ | OPEN | None. Seed the real locations first, then use the [Owner onboarding guide](owner-onboarding-guide.md) |
| 2 | Always-on paid backend, database backups and error monitoring | _____ | _____ | OPEN | The API is on the free plan. Backups are not enabled. No timed hosted restore. Sentry delivery is untested on any hosted service |
| 3 | Verified email sender, and honest delivery status | _____ | _____ | PARTLY | The code reports "accepted" and "delivered" separately. `EMAIL-01`–`05` are open |
| 4 | Role, session and cross-owner access tests pass | _____ | _____ | PARTLY | Automated: T-45, 10/10 on PostgreSQL in CI `51336247402` (`93d177c`). Physical-device checks are open |
| 5 | Privacy policy, terms and document data-handling review | _____ | _____ | OPEN | Placeholder texts are published with a pending notice. `LEGAL-01` |
| 6 | Web, Android and iOS core journeys, with keyboard, VoiceOver, TalkBack, safe areas, large text, back navigation and network failure | _____ | _____ | PARTLY | Local runs on 2026-12-23 with stand-in providers: Playwright 14/14; Maestro `N1`–`N7` pass on an Android emulator and an iOS simulator. `N8` (large text) was checked again on 2026-12-26: the blocked actions are fixed, but it stays open for the screens not yet checked (section 22). Missing: physical devices, VoiceOver and TalkBack (T-45 `D7`). See the [T-45 report](T-45%20Verification%20Report.md), sections 15 to 17 and 22 |
| 7 | Cookie/CSRF and SecureStore/bearer expiry and revocation against the same API; no secrets in bundles or telemetry | _____ | _____ | PARTLY | Automated API tests pass. A signed build and a real device are missing (`AUTH-07`, `AUTH-09`) |
| 8 | Signing, distribution accounts, privacy disclosures, app-link domains and store release steps owned and tested | _____ | _____ | OPEN | No signed release build, store account evidence or hosted association files (`AUTH-04`) |
| 9 | In-app notifications work with push permission denied | _____ | _____ | PARTLY | The inbox works on an emulator and a simulator (`N7`). Push is not shipped, so the app asks for no permission. Not yet seen on a physical device |
| 10 | 10 owners onboarded in person, and 10 students who completed a real search-to-visit test | _____ | _____ | OPEN | None |

## 2. Before public sign-in is switched on (`AUTH-02`)

`AUTH_ENDPOINTS_ENABLED` stays `false` until every row here has passed and the owner decides separately. Property search and details are switched on by the same setting.

| Order | Gate | Owner | Due | Status | Pass when |
| --- | --- | --- | --- | --- | --- |
| 1 | `DB-07`, then the hosted migrations one at a time up to `DB-09` (`0014`), `DB-10` (`0015`), `DB-11` (`0016`), `DB-12` (`0017`), `DB-13` (`0018`), each with its grants | _____ | _____ | OPEN | Hosted head is `0018_property_reviews`. Without `0016` every signup fails, and without `0018` every listing detail page fails. Staging: verified at `0018` with all grants 2026-12-31. Production: none applied |
| 2 | `NET-01` Redis | _____ | _____ | OPEN | `REDIS_URL` is set with TLS, and limits are counted there |
| 3 | **`NET-02` trusted proxy addresses — hard gate** | _____ | _____ | OPEN | `TRUSTED_PROXIES` is set from observed addresses, and two real clients on the website have **separate** allowances |
| 4 | `EMAIL-01`–`EMAIL-05` sender, key, webhook, worker, real inbox test | _____ | _____ | OPEN | A real message moves from queued to accepted to delivered |
| 5 | `LEGAL-01` | _____ | _____ | OPEN | See section 3 |
| 6 | `OPS-04` alerts | _____ | _____ | OPEN | See section 4 |
| 7 | Seed the real locations and institutions (`T-15`) | _____ | _____ | OPEN | Search shows the real areas |
| 8 | `AUTH-08`, `AUTH-09` controlled staging test on all clients | _____ | _____ | OPEN | Recorded against one API revision |

> **Why `NET-02` blocks everything after it.** Until it is set, the API sees every website visitor as the same Render proxy address. All of them would then share one allowance **for the whole site** on the three limits that count by address. One busy visitor or one attacker could lock everyone out. Never set a wildcard to get past this: anyone could then choose their own address and avoid the limits.

The four limits added by T-46. The authoritative table is in the [Security and Access Document](Security%20and%20Access%20Document.md), under "Additional limits (T-46)".

| Limit | Counted per | Normal | While Redis is down |
| --- | --- | --- | --- |
| Public search | IP address | 300 per minute | 120 per minute |
| Document upload link (presign) | Owner account | 30 per hour | 10 per hour |
| `verify-email` | IP address | 30 per 15 minutes | 10 per 15 minutes |
| `reset-password` | IP address | 20 per 15 minutes | 10 per 15 minutes |

## 3. Legal (`LEGAL-01`)

- [ ] A professional has reviewed the Terms, Privacy Policy, guidelines and help pages.
- [ ] Retention periods for verification documents and account data are decided.
- [ ] A contact for privacy requests is published.
- [ ] It is decided whether counting listing views needs consent (website cookie and native in-memory identifier).
- [ ] The meaning of the "Verified" badge is exact. The home and welcome headline "Discover verified PGs…" is reviewed with it.
- [ ] **Final policy versions are set before the first store build.** There are no over-the-air updates. After a later change, an installed app must be updated from the store before it can sign anyone up.
- [ ] Placeholder text and pending-review notices are gone on all clients.

## 4. Operations

- [ ] API on an always-on plan, and `render.yaml` changed to match by an approved change.
- [ ] Neon backup-capable plan active; restore window recorded.
- [ ] **One hosted backup restored, checked with `verify_restore.py` and timed.** Start ____ End ____ Rows checked ____ Result ____
- [ ] `OPS-04`: a Sentry test event received from the API, from the worker, and for a Redis outage. Three alerts, each seen by a person.
- [ ] Usage alerts at 70% and 90%: Geoapify ☐ Cloudinary ☐ Brevo ☐ Neon ☐ Sentry ☐. Gemini is not used at launch.
- [ ] **Upstash command usage watched daily.** The free tier lists 10,000 commands a day. Each public search uses at least one, so an average of seven searches a minute uses it all. Decide on a paid plan before launch.
- [ ] Two named people for Admin recovery. Approver ____ Operator ____ (they must be different people, and neither may be the locked-out Admin).
- [ ] Every Admin has recovery codes stored offline.
- [ ] `TOTP_ENCRYPTION_KEY` backed up in the password manager. Planned rotation is **blocked** until a Web screen for it exists and one rotation is rehearsed on staging ([runbook](operations-runbooks.md), section 2).
- [ ] One Render rollback rehearsed on staging.
- [x] **Branch protection (T-45 `D6`):** all **seven** CI jobs are required on `main`: `api`, `web`, `mobile`, the three PostgreSQL migration-guard jobs and `Browser tests (Playwright W1-W5)`. The ruleset [`30392155`](https://github.com/manishkr6/dormiostay/rules/30392155) (`Protect main`) is active, and its seven check names match the CI jobs (checked through the API on 2026-12-26). PR #78 passed all seven.
- [ ] Web security headers confirmed on the hosted site (deployment guide, section 9.3; on staging they matched `render.yaml` on 2026-12-23, after PR #71 and PR #72), then the full Content Security Policy moved from report-only to enforced.

## 5. Live checks carried over from T-45

The first two items passed locally on 2026-12-23 ([T-45 report](T-45%20Verification%20Report.md)). The browser tests also passed in CI on 2026-12-24 (`51498328131`). The first item is therefore ready for the owner to tick; the second stays unticked until the Mobile journeys pass on the release candidate.

- [ ] Playwright journeys on Web: student search to visit request; owner signup to live listing; Admin approval and report handling.
- [ ] Maestro journeys on Android and on iOS for Student and Owner.
- [ ] Browser keyboard use; VoiceOver on iOS; TalkBack on Android; large text; safe areas; back navigation; network loss.
- [ ] Physical devices: secure storage, reinstall, restore, logout, ban and account switching.
- [ ] Rest of T-45 `D7`, on physical devices: real keyboard, notch, app-switcher privacy, the real Android camera and gallery prompt, and the owner's approval of the screenshots.
- [ ] T-45 `D5`: one supervised photo upload from the native app to a real Cloudinary test account.
- [ ] Inbox works on Android and iOS **with push permission denied**. Push itself is not part of launch.
- [ ] An afternoon of testing by someone who did not build DormioStay. Tester ____ Date ____

## 6. Store release

- [ ] **`decode-uri-component` (also required before `AUTH-02`):** both advisories are resolved in the shipped app, **and** normal and malformed links pass again, cold and warm, on Android and iOS ([triage](dependency-audit-triage.md)). The local `N3` runs do not clear this. They came before the `M4` fix changed the screen that malformed links open, so `N3` needs a new run on the release candidate.
- [ ] Apple Developer and Google Play accounts owned by the business, with a second person who has access.
- [ ] Signing keys created and backed up. The Android upload key and the iOS certificate have a named owner.
- [ ] Build numbers and store submission settings added to `eas.json`.
- [ ] `https://api.dormiostay.com` answers. The production build points to it, and it does not exist yet.
- [ ] `AUTH-04`: `assetlinks.json` and `apple-app-site-association` hosted, and links open the signed apps.
- [ ] Privacy disclosures and data-safety forms match the final Privacy Policy.
- [ ] Supported operating-system versions and a support contact published.
- [ ] Signed Android and iOS release candidates installed and tested on physical devices.
- [ ] The signed bundles contain no secret.

## 7. Launch decision

| Item | Value |
| --- | --- |
| Release revision | |
| CI run (seven of seven) | |
| Open gates | Must be none |
| Rollback plan read by | |
| Decided by, and date | |
