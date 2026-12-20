# T-23M Verification Report: Native Owner Overview, Properties and Availability

**Date:** 2026-12-19, updated 2026-12-20
**Branch:** merged into `main` by PR #57 as `948c49ee44beb0b1050247664ff040a8873597ea`. Published from `feat/t23m-final-publication` and developed on `feat/t23m-owner-dashboard`; the earlier history is in §17
**Base before the merge:** `d9be14e5fe0d4ff0b752035651d5eec8eecfc0db`. §17 to §19 were verified on this base. The results in §4 and §9 to §16 were recorded on `22c9d3e80af6a69c3b45e26c22174811c6f5d91e` and are historical
**Status:** Merged and closed on 2026-12-20 (§20); post-merge CI passed. Corrections: B1–B4 (§9), M1–M3 (§10), M3.1/M3.2 (§11), M3.3 (§12), photo confirmation (§13), photo identity (§14), provider identity (§15), listing UUID (§16), R1–R4 (§17), F1–F4 (§18), and F2-A and F2-B (§19). The release gates in §20 remain open.

Verification is by automated tests only. No simulator, emulator or device was used for this ticket (§6).

---

## 1. Implemented behaviour

| Area | Behaviour |
| --- | --- |
| Navigation (D1) | Overview, Properties, Availability and Account tabs. Visits is hidden, and its route still redirects. Host application stays reachable from Account. Wizard routes are unchanged. |
| Overview | Listing total and all seven status subtotals, the pending visit count, and enquiries as "Not available yet" with no number. |
| Needs attention | Requested changes open the wizard. Outdated availability opens that listing in Availability. Visits show a count with no action. A list at the server's cap of 25 is described as incomplete. |
| Properties | The T-21M list, plus pull-to-refresh, rejection and suspension reasons, and "Update beds". |
| Availability | 20 listings per page. A linked listing on another page loads through `property_id`. Each room has a stepper from 0 to its total, "Mark full", "Save", and "Confirm still accurate" for an unchanged count. |
| Locked listings | Pending review, rejected, suspended and archived listings are read-only. |
| States | Loading, empty, error, stale-after-failed-refresh, unapproved and refused. Offline, the approval check now fails visibly; before, the Properties screen could wrongly ask for approval. |
| Accessibility | 48-point controls, wrapping rows, labels that name the listing and room, and announcements for save, failure and refresh. |

### Authorization refusal (D2)

- The refusal lives in the existing T-21M session store, keyed by Owner and session generation. All four Owner surfaces (Overview, Properties, Availability and the wizard) read it.
- A refusal hides every surface, removes cached listings and dashboards, and makes outstanding reads and writes obsolete.
- One automatic recheck runs, however many screens are mounted. "Check access again" starts another and allows one more automatic recheck.
- Access returns only after the profile, the dashboard and the property list have all been read successfully. Those results are not cached; each screen then loads its own data.
- A late response or late refusal from before a recovery is ignored. The previous T-21M pattern would have refused access again.
- A repeated `401` is handed to the existing `AuthProvider.refreshSession`, which signs out if the session has ended.
- The recheck takes the credential anew after each wait and stops if the session ended. If the session is only being checked, the recheck runs again afterwards.
- Wizard creation and room locks survive a recovery. Photos interrupted by the refusal become retryable instead of staying "uploading".
- `EMAIL_NOT_VERIFIED` and `ADMIN_NATIVE_ACCESS_DISALLOWED` are now account-wide refusals.

### Availability session (D3)

This is the T-23 Web session adapted to native. It lives outside React.

- One request in flight per room; rooms are independent. Concurrency tokens stay exact strings, including microseconds.
- Nothing is sent or queued offline, and nothing is replayed.
- After a timeout, network error, `5xx`, or unreadable or malformed success, the room locks. Only a read that started after the write settled unlocks it; a failed read keeps the lock.
- A missing credential is reported as "nothing sent", never as an unknown outcome.
- Unsaved counts and locks survive tab changes, remounts and a temporary session check.
- Sign-out or a new session discards them, and late answers are ignored, whichever screens are mounted. `AuthProvider` reports the end of a session where it already cleared the query cache; its own behaviour is unchanged.
- A save answered after a refusal is not trusted: the room stays locked until a fresh read.

### Cache agreement

- A saved bed count updates the dashboard, the T-21M property list and the wizard's copy. Older reads of all three are discarded first.
- Wizard writes, including uncertain ones, mark the dashboard and the property list as outdated.
- Each screen re-reads when its tab is opened again.

## 2. Reuse inventory

| Source | Use |
| --- | --- |
| T-23 backend endpoints | Reused unchanged |
| T-23 Web `OwnerAvailabilitySession` | Adapted: native credentials, shared refusal state, stored drafts |
| T-21M session store, wizard, photo step and list | Extended (§1) |
| `AuthProvider` | One import and three one-line session-end notifications |
| `strictApiTimestamp` (shared with Web) | Reused unchanged to check room versions |
| API client, `Screen`, theme tokens, `describeFreshness` | Reused unchanged |
| `Button` | One optional `accessibilityLabel` property added |
| Approval query, previously written twice | Replaced by one hook, `useOwnerAccess` |

## 3. Wizard availability limitation

The wizard's `PATCH /owner/properties/{id}/rooms/{room_id}` takes no concurrency token. The existing contract keeps the stored value of an omitted field, so the native client now:

- leaves out `available_beds` when the Owner did not change it;
- re-reads the listing when the wizard is opened or shown again, without resetting a step that holds unsaved input;
- blocks saving a room form that the latest read shows is out of date, until the Owner loads the latest details.

**What remains:** these steps narrow the window but do not close it. If an Owner edits the bed count in the wizard while another client saves the same room, the later write wins. Other room fields have the same exposure. Closing it needs an expected-version check in `update_room_configuration` and its request schema. That is a backend change needing separate authorization; none was made, and it does not block this ticket.

## 4. Verification results

These are the historical results after the B1–B4 corrections, for payload `d65398e7…`. They were not all repeated for the current candidate; **§19 has the current results.** All commands exited with code 0, naturally and without `--forceExit`.

| Check | Command | Result |
| --- | --- | --- |
| T-23M suite | `jest --runInBand t23m-owner-dashboard` | 120/120 |
| Accepted T-21M suites, unmodified | `jest --runInBand src/__tests__/t21m` | 29/29 in 4 suites |
| Auth and navigation regressions | `jest --runInBand auth- native-auth secure-auth session-store linking guest-navigation host-application native-profile` | 126/126 in 10 suites |
| Full Mobile suite, run once after the corrections | `npm run test:mobile -- src/__tests__` | 628/628 in 41 suites |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Types | `npm run typecheck:mobile` | 0 errors |
| Formatting | `npm run format:check` | Passed |
| Expo config | `npm run config:mobile` | Passed |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Environment tests | `node --test scripts/env-check.test.mjs` | 54/54 |
| Whitespace | `git diff --check` | Clean |

The 628 tests are the 507 on `main`, 120 T-23M tests and one route-guard test. The full command limits discovery to `src/__tests__`, as in T-21M. The full run logged one React `act` warning, the previously observed one from `OwnerForm` in `host-application.test.tsx`, which this ticket does not change. The T-23M and T-21M suites logged none. Backend and Web suites were not run, because neither was changed. CI has not run.

### How the T-23M suite works

It runs the real router, Owner layout, `AuthProvider`, API client and query client. Only `fetch`, secure storage, app state, network state, master data and the map component are controlled. `standard-navigation` is stubbed because it ships untransformed modules; no screen uses it.

### Mutation checks

Before the corrections, twenty-three protections were removed one at a time. §9 covers the new ones.

- Eighteen were caught by the suite as first written.
- Three more (obsolete read result, obsolete refusal, session end at sign-out) were caught after tests were added for them.
- Two survive because another mechanism gives the same protection: cancelling older dashboard reads (React Query also cancels them on invalidation) and aborting an overtaken focus read (an update-count check also rejects it).

### Defect found by the tests

When approval was withdrawn, protected data was first removed while screens could still read, so they loaded it again. The cleanup now runs after they stop reading.

## 5. Criteria

| Acceptance criterion | Evidence |
| --- | --- |
| Counts reflect the backend | Suite: "Overview" |
| Updates agree with Web after refetch and show stale and conflict states | Suite: "Saving availability", "Unknown outcomes and ordering" (synthetic responses; not run against a live Web client) |
| Only own properties are managed; review and suspension rules hold | Server-enforced by T-23; suite covers foreign listings and read-only statuses |
| Refresh, empty, offline, error, retry, enlarged text and navigation are tested | Suite: "Navigation", "Loading, empty and error states". Enlarged text is checked only as control size and wrapping, not rendered |

## 6. Known limitations and open gates

- **Not run:** simulator and emulator journeys (all tabs, attention links, conflict and failure recovery, background and resume, small screen, landscape, largest text), physical devices, and spoken VoiceOver/TalkBack.
- **Accepted (D3):** if the app resumes without a connection, `AuthProvider` signs the user out, and unsaved counts and locks are lost. The server token still rejects an outdated save from the availability editor.
- **Late commit:** after a timeout, the server may apply a change after the refresh. The old count then shows until the next read, and a save with the old token is rejected.
- **Wizard writes:** see §3.
- **Unconfirmed save, then wizard:** if a save's outcome is unknown and the wizard cannot refresh, its room form may be older than the server, and the app cannot tell. Saving a changed bed count there can overwrite the newer one. This is the §3 limitation within one client.
- **Wizard save during its own background read:** by code reading, an older listing read still running when a wizard step is saved could briefly show the earlier step values. It cannot undo a saved bed count. It was outside B1–B4 and is unchanged and untested.
- **Unchanged release gates:** hosted migrations including `0012_owner_availability`, runtime grants, hosted configuration, live provider checks, the fresh iOS `Info.plist` check, orphaned-asset cleanup, AUTH-02 activation, and every other open T-21M and T-23 gate.

Up to §17, no migration, grant, environment variable, dependency, backend, Web or CI change was made. §18 changes one backend model and adds one test to the T-23 CI gate; it adds no migration, grant, variable or dependency.

## 7. Carried-forward T-21M closure edits

These three documents were already modified and unstaged when this work began. Their SHA-256 hashes at that point:

| Document | Hash at start | Changed by T-23M |
| --- | --- | --- |
| `docs/Feature Ticket List.md` | `a42ff620dcd9b0351cd3bb7cb1f3504fc15583eab1a021f605fe903bb817944c` | Yes: T-23M status only |
| `docs/Operational Readiness Checklist.md` | `9cb9ccb7a8714f4ef151ef36a87cc1b0798476ab327ae94a8017defe4d77e6a1` | Yes: T-23M section appended |
| `docs/T-21M Verification Report.md` | `18dcd4c1acf7d1508112cf9c0751e449c7efba9eb56f8d339a5659c56020ee68` | No: hash unchanged |

The T-21M edits are kept for the next publication and are not T-23M work. The original patch is preserved at the ignored path `.agents/t23m-evidence/carried-forward-t21m-closure.patch`.

## 8. Candidate inventory and fingerprints

The T-23M candidate is 34 whole files, one section of the Operational Readiness Checklist, and this report.

The checklist is shared. Its entry `docs/Operational Readiness Checklist.md#T-23M` covers only the bytes from the `## T-23M` heading up to the next `## ` heading or the end of the file. The other edits in that file are not T-23M work and no longer affect the fingerprint: the DB-03, DB-04, DB-05, DB-07 and DB-08 rows and the T-21M closure text. They still have to be published or held back deliberately. The carried-forward `docs/T-21M Verification Report.md` and the local `Icon` artifact are also outside the candidate.

| File | Change from `main` | SHA-256 |
| --- | --- | --- |
| `apps/api/app/db/models/__init__.py` | Modified | `3780a7fc92623975a7b88c7088f7951cf9f3cea162cfd36e57a5ba9c59731bae` |
| `apps/api/scripts/check_t06_pg_junit.py` | Modified | `759c3e19c59a34aaa2d3d2d26862d2c578c98ee2caed4bfb303f2af8dee9300f` |
| `apps/api/tests/integration/test_t23_owner_availability_postgres.py` | Modified | `8c4643a7ed763b992df4676359f96891a3151f92b4eff2e36e5604b7258dc59e` |
| `apps/api/tests/unit/test_t23_owner_dashboard.py` | Modified | `dc5f078c13a593e0a32ba3d3f61e1edb5afe71429be3f7a0dc5d5a6baf102a03` |
| `apps/mobile/app/owner/_layout.tsx` | Modified | `63769f529e886084fa8dac2a584fbc760b7b76753f976215e94966e0b0d475c7` |
| `apps/mobile/app/owner/availability.tsx` | Modified | `63023fec0886190d2c28973ae21f2c9cfb981604d52bbfd4e304023cc50dbb8b` |
| `apps/mobile/app/owner/index.tsx` | Modified | `ed49ad697430da9cc3ad26c4fb7a4b9d2fbee043f52800ea460c6736b10b6012` |
| `apps/mobile/app/owner/properties/index.tsx` | Modified | `e7f84e8a751008ccb8f0a5709279671d6b11694deb6c96129f98911022898c4b` |
| `apps/mobile/src/__tests__/auth-guards.test.tsx` | Modified | `63820fd44441714cb6c65e05b66822d1e73f814008557a9a87dee86daa51d6ee` |
| `apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx` | Modified | `2c1bf22e596e1020f414c41cf82ec3a12ea43a0daa234d026ce29a0dc8ea9634` |
| `apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx` | Modified | `83baf4cceff07417847bcf144bc080b11bc815b125abc3a464ab2bb53ba17079` |
| `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx` | Modified | `287d9a574c63cd6d23aaa999d4f008d4e28b8d014344efdcf297b362f543a3e5` |
| `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx` | New | `b0619bc98aef5c30bd21afe85c9bd3c33cbd70cb6a14e15a32da85f24fbdb09b` |
| `apps/mobile/src/components/owner/OwnerAccessNotice.tsx` | New | `19e490afe1fc9d320fef7898f4d00ed105b1bdcb06ed968633d2997324bc8937` |
| `apps/mobile/src/components/owner/OwnerAvailabilityCard.tsx` | New | `737e1e54e9863132bb5665e37a6a4da099eee8dbdd5ee3b6b49c4f48e88cf19a` |
| `apps/mobile/src/components/owner/RoomAvailabilityEditor.tsx` | New | `6509ef9cd3709f9cbeec75097bc07d3b4a03676fbb20d525b5c83524beddbb26` |
| `apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx` | Modified | `8a002904c0c5baa72f808803ce17c50d520ecc06adc5a6c12c175f262af72f01` |
| `apps/mobile/src/components/owner/wizard/Step3RoomsPricing.tsx` | Modified | `4841cf807b4345263d5f930b6c4ea8e1b678729b75c374caf477611be06122e5` |
| `apps/mobile/src/components/owner/wizard/Step6Photos.tsx` | Modified | `fe6711b7be10e09d968140347688dcf6ff3e60970532d5d5e66ce93a6c2a3785` |
| `apps/mobile/src/components/ui.tsx` | Modified | `33bb76d41ad900b6b34ae1443347db6748238cceb57b4267d0252a68ca3929ac` |
| `apps/mobile/src/hooks/use-owner-access.ts` | New | `ab358fc3d98645de9920a0240355256f25f142cab87f3d132f9c4a3f4833bae5` |
| `apps/mobile/src/hooks/use-screen-focus.ts` | New | `d91b7f2f162b63086eb6d3b5a8697aed44211349cbdb97ddb96a04964fea1351` |
| `apps/mobile/src/lib/known-rooms.ts` | New | `cc775a0fac1f2f4974f422781a720097c504e07f3c8c489e60e499c1a3ac1804` |
| `apps/mobile/src/lib/owner-access.ts` | New | `790b909b39835386ce0c4d936eac8935952d118771158bca6ffb85572d7e6bb7` |
| `apps/mobile/src/lib/owner-availability-session.ts` | New | `421a8c8c776b521ea40e323273d761116f0034e15cb618b37da9573073d96c99` |
| `apps/mobile/src/lib/owner-dashboard-api.ts` | New | `935cb0ad77888d238251f6ec9cd859576d836ffb879f44df6df0f4e027abc6fc` |
| `apps/mobile/src/lib/owner-properties-api.ts` | Modified | `2c9eebdd9126cbc0d4af263f00891d8ba7125e4a2e49372fcf30bc36f3a03874` |
| `apps/mobile/src/lib/owner-wizard-session.ts` | Modified | `66f517201bb7e3223d276ec961dc0996f9408788bfd4619c3a54370c3158f38e` |
| `apps/mobile/src/lib/property-images-api.ts` | Modified | `4a88c4d7ccb38464df1290c369bb651792184c97d6e44e62c09be58e9f2b50a6` |
| `apps/mobile/src/lib/response-validation.ts` | New | `d517ea298400acc93bb034a80977c5155e432ed45909d0e16e06048057dee3c4` |
| `apps/mobile/src/lib/session-end.ts` | New | `a006043f1570692998b9a02332a8a48e9c2be5fbe5477d2b5b937f9ea4747ab3` |
| `apps/mobile/src/providers/auth-context.tsx` | Modified | `4984621b8046700876bebb78867511f613e76770706228b8c7374e298692a727` |
| `docs/Feature Ticket List.md` | Modified | `c492e40a2de637d782f8e4c006c97f6fe7112d53f70acdd16e56228c38d23cf4` |
| `docs/Frontend Specification Document.md` | Modified | `7e154a62b35a979902fcafb02cfb2d910f5fa72cbe2bf49fa4292f51db36493d` |
| `docs/Operational Readiness Checklist.md#T-23M` | Modified | `fedb01ff631b8d956fb472ef4ca4899257fb9aaf92d52dd2a1727b3e0012205c` |

**Payload fingerprint (SHA-256):** `2f48c906acb0f5c6b0a1e2b66b2159a545e8d2315f67f33df6f66fefd5ea98f5`

It is the SHA-256 of the `<sha256>  <path>` lines of the 35 entries above, sorted by path, each ending in a newline. This report cannot contain its own hash, so that hash and the full fingerprint are given in the handoff.

Earlier payloads covered the whole checklist, so unrelated edits to it changed them. Two documentation edits on 2026-12-20 did so without any source or test change:

| Payload | Reason |
| --- | --- |
| `d19242112e3c5bf5a6a2630c73f111b24218bcd52532343184656acb46b3ab5e` | The candidate described in §16 |
| `01507d469c47523d0b75a7bd8b91b0ce053f6d47823748597109b71228830ba8` | DB-04 and DB-07 rows of the checklist |
| `46cc308f7605891fcfce825210957d31f1b97d42fe5a05873e4309672fa79793` | Dependencies of DB-03, DB-04, DB-05 and DB-08 in the checklist, and the T-23M branch and base in the ticket list |
| `fa4c9f9f937aa0f99037b8af43232b17607d5e45dcd0b19de43a7f3eb36e4db2` | R1–R4 (§17): source, tests, T-23M status text and the narrower checklist entry |
| `7bab9c1731c9debc1ae8b10c2e8cbadaf0a614c8f20df787506af59f06e80d8d` | F1–F4 (§18): source, tests and T-23M status text |
| `2f48c906acb0f5c6b0a1e2b66b2159a545e8d2315f67f33df6f66fefd5ea98f5` | F2-A and F2-B (§19): source, tests and T-23M status text. Accepted and merged; the table above describes it |
| In §20 | Closure: T-23M status text only |

## 9. B1–B4 corrections

Independent review withheld acceptance of payload `9d6a3dd073f9575fda7837e8d44b7f655b5e533cf47331878ec1310af6b6b461`. That checkpoint was verified and archived at the ignored path `.agents/t23m-evidence/checkpoint-1/` before editing.

| Finding | Root cause | Correction |
| --- | --- | --- |
| **B1** Old wizard read undoes a saved bed count | A save cancelled older dashboard and list reads, but not the listing read used by the wizard | The save also cancels that read before updating the wizard's copy, then restarts it if the wizard was waiting. Wizard answers and room refreshes that a save overtook can no longer bring back old rooms. A photo check uses the replacement read, not the cancelled one |
| **B2** Operations outlive the session | Only the Owner layout ended the availability session, and the access check kept one credential across its waits | `AuthProvider` reports every genuine session end. The availability session and all Owner operations end at once, mounted or not. The access check tests ownership and takes the credential again after each wait |
| **B3** Malformed answers trusted | Only a few fields were checked, and an empty version counted as a string | Dashboard and save responses are checked for structure, identities, room and listing association, bed limits and real, timezone-aware versions. The original string is used unchanged. A malformed save is unconfirmed; a malformed refresh keeps the lock and the loaded data |
| **B4** Malformed list restores access | The property list was only typed, never checked | The list is checked wherever it is read. Recovery also requires every listing to belong to this Owner, with valid identities and associations. An empty list is accepted |

### Regressions

The six probes are permanent tests in `t23m-owner-dashboard.test.tsx`. All six failed on the unmodified checkpoint (6 failed, exit 1) and pass after the corrections.

| Test | Before | After |
| --- | --- | --- |
| B1: obsolete wizard read, failed focus refresh, then room Save | Failed: the old count was restored | Passed: no room request is sent, and the typed value is kept |
| B2a: save answered after leaving the Owner area and signing out | Failed: success was announced | Passed |
| B2b: access check answered after sign-out | Failed: protected requests were sent | Passed: none are sent |
| B3: successful save with an empty version | Failed: accepted as saved | Passed: the room stays locked |
| B3: refresh with an empty version | Failed: the room unlocked | Passed: locked until a valid refresh |
| B4: malformed property list | Failed: access was restored | Passed: access stays refused, without a loop |

Another 55 tests cover neighbouring cases: discarded first loads, overtaken wizard answers, a new room or photo check during a save, late failures after sign-out, an access check interrupted by a session check, and response shapes. Two shared fixtures were corrected, because they placed a room under the wrong listing. No assertion was weakened, and the four T-21M suites are unmodified.

### Mutation checks

Twenty-two of the new protections were removed one at a time. Sixteen were caught at once, and one more after a photo test was added. Five survive:

- Three are covered by a second mechanism: the availability-session listener and the operation counter cover each other at sign-out, and the withheld credential covers the access check's ownership test. Removing the session-end signal itself is caught.
- The check after the protected reads is backed up by the ownership test that ends the recovery, except during a temporary session check, which is not tested.
- Rejecting a listing read that was cancelled twice in a row was not tested. This and the temporary session check above are now tested (§10).

### Deliberate limits

- The property list accepts any non-empty identity format outside recovery, because accepted T-21M fixtures do not use the server's format. Recovery applies the strict check. Since M3 (§10), the Owner, the listing and the room association must match everywhere.
- The wizard's single-listing read was not checked at this point. M3 (§10) added that check.

### Paths changed since the previous checkpoint

- `apps/mobile/app/owner/_layout.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx`
- `apps/mobile/src/lib/owner-access.ts`
- `apps/mobile/src/lib/owner-availability-session.ts`
- `apps/mobile/src/lib/owner-dashboard-api.ts`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `apps/mobile/src/lib/owner-wizard-session.ts`
- `apps/mobile/src/lib/response-validation.ts` (new to the candidate)
- `apps/mobile/src/lib/session-end.ts` (new to the candidate)
- `apps/mobile/src/providers/auth-context.tsx` (new to the candidate)
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 10. M1–M3 corrections

Independent re-verification withheld acceptance of payload `d65398e7e67885c0a4aefd8974406eb555b7a0635d0dbcecd9abafb783bf9caa` (full candidate `8d4622f85393a6e5f0e6e257e96e020c586acb756ce59d43c50fed767d88b127`). Payload, report and full fingerprints were reproduced before editing, and that checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-m1m3/`.

| Finding | Root cause | Correction |
| --- | --- | --- |
| **M1** Another account's approval accepted | The approval checks read only `owner_application_status` and never compared `account.id` | One function, `readOwnerProfile`, requires `account.id` to equal the signed-in Owner. The shared approval check, automatic recovery and "Check access again" all use it. A mismatch ends a recovery before any protected request, so an empty list cannot stand in for it |
| **M2** Contradictory availability answers accepted | Answers were checked for shape and room identity, but not against the request | A save is confirmed only if it returns the requested count, an active room, and a version strictly later than the one sent. An inactive room makes a dashboard answer unusable, so it cannot settle an uncertain save. Both use the existing `INVALID_RESPONSE` handling: the room stays locked, nothing is announced or cached, and nothing is resent |
| **M3** Foreign listings accepted in normal reads | Ownership was checked only during recovery, and the wizard's listing read was not checked at all | `listOwnerProperties` and `getOwnerProperty` now take the Owner and require it on every listing, with every room belonging to its listing. The single read must also return the requested listing. One bad listing rejects the whole list |

Versions are compared as instants: whole seconds with the timezone applied, then the fraction to the nanosecond. The server always advances a version by at least one microsecond (`0012_owner_availability`), and its dashboard query returns active rooms only, so valid answers are unaffected. The version is still sent exactly as received.

**Beyond the six reported cases:** the wizard also caches the listing returned by its own saves and by submission. Those answers now pass the same ownership check. A mismatch shows the existing error and keeps the step and its input.

### Requirement, source and test

Tests are in "Independent review findings (M1–M3)" in `t23m-owner-dashboard.test.tsx`. Sources are under `apps/mobile/`.

| Requirement | Source | Tests |
| --- | --- | --- |
| M1 shared approval check | `src/hooks/use-owner-access.ts`, `src/lib/owner-access.ts` | Approval check on four routes; three profiles without an identity |
| M1 automatic recovery and explicit recheck, empty list | `src/lib/owner-access.ts` | Recovery with another account's profile |
| M2 count, version, active room | `src/lib/owner-dashboard-api.ts`, `src/lib/response-validation.ts` | Two contradictory saves; inactive saved room; ten version comparisons |
| M2 inactive reconciliation | `src/lib/owner-dashboard-api.ts` | Inactive room after an uncertain save |
| M3 list | `src/lib/owner-properties-api.ts`, `app/owner/properties/index.tsx` | Foreign listing and misplaced room in Properties; uncertain-draft check |
| M3 wizard detail | `src/lib/owner-properties-api.ts`, `src/components/owner/wizard/OwnerWizardWorkspace.tsx` | Five unusable listings; later foreign read; three foreign save answers |

`owner-availability-session.ts` needed no change: it already treats an unusable answer as unconfirmed and an unusable refresh as failed.

### The six required regressions

The final tests were run against the checkpoint source, then against the corrected source.

| Case | Before | After |
| --- | --- | --- |
| 1. Recovery returns another account's approved profile | Failed | Passed |
| 2. Save returns the original unchanged version | Failed | Passed |
| 3. Save returns a different bed count | Failed | Passed |
| 4. Uncertain save, then an inactive room in the refresh | Failed | Passed |
| 5. Properties list returns a foreign listing | Failed | Passed |
| 6. Wizard detail returns a foreign listing | Failed | Passed |

Of the 39 new tests, 29 failed on the checkpoint. The other 10 passed there, as intended: seven positive controls (five later versions, a save advanced by one microsecond, an Owner without listings) and three tests of accepted race behaviour. Most negative tests also end with a valid answer that restores access, editing or saving.

Version cases rejected: the same instant in another timezone, the same instant with trailing zeros, one microsecond earlier, a later clock time that is an earlier instant, and a missing fraction. Accepted: one microsecond later, the same in another timezone, a shorter but later fraction, the next second, and the next year.

The accepted race behaviours now have permanent tests: two listing reads discarded in a row, and a session check during recovery with either answer first.

### Changes to existing tests

No existing assertion was changed and no test was removed.

- **T-21M fixtures.** In three accepted T-21M suites, fixture rooms named a listing other than their parent, or the mocked server returned a listing other than the one requested. M3 must reject both, so five fixture lines were corrected: `t21m-owner-wizard` (3), `t21m-remaining-lifecycle` (1) and `t21m-residual-lifecycle` (1). The statement in §9 that the T-21M suites are unmodified applies to that checkpoint only.
- **T-23M fixture.** The account-switch test now serves the second account's own profile.
- **Duplicate names.** Two tests were both named "rejects a saved room with null as unconfirmed". One now says "null as its version" and the other "null as the whole answer". The other version cases in that group gained the same suffix.

### Verification

Historical results for payload `63aa0779…`; §19 has the current ones. All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/m1m3/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | `jest --runInBand t23m-owner-dashboard t21m auth- native-auth secure-auth session-store linking guest-navigation host-application native-profile` | 314/314 in 15 suites; no skips, no duplicate names |
| of which T-23M | same run | 159 |
| of which T-21M | same run | 29 in 4 suites |
| of which authentication, navigation, host application, profile | same run | 126 in 10 suites |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Formatting | `npm run format:check` | Passed |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Whitespace | `git diff --check` | Clean |

The same group was 275 tests on the checkpoint, re-run before editing. The difference is the 39 new T-23M tests (120 to 159). `OwnerForm` in `host-application.test.tsx` intermittently logs its previously recorded React `act` warning; this work does not change it.

**Mutation checks.** Nineteen protections were removed or weakened one at a time, including comparing versions with `Date` or as text. All nineteen were caught.

**Not repeated:** the full Mobile suite. Its 628/628 result (§4) is historical evidence for the previous checkpoint. Backend and Web suites were not run, because neither was changed. CI has not run.

### Remaining limitations

- Ownership checks on the wizard's address save and on submission had no test of their own at this point. §11 adds them.
- The dashboard response carries no Owner identity, so its ownership still rests on the server.
- If a later refresh is rejected, the Owner's previously loaded data stays visible with the error, as for any failed refresh.
- The tokenless wizard room update (§3) and all open gates in §6 are unchanged.

### Outstanding release gates

- iOS Simulator and Android Emulator journeys.
- Physical-device verification.
- Spoken VoiceOver and TalkBack.
- Largest text, landscape and small-screen verification.
- Hosted migration `0012_owner_availability`.
- DB-06 and DB-07 runtime privilege verification.
- Applicable T-21M and T-23 hosted prerequisites.
- AUTH-02 activation.
- Publication, CI, merge and post-merge verification.

### Paths changed since the previous checkpoint

- `apps/mobile/app/owner/properties/index.tsx`
- `apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx` (new to the candidate)
- `apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx` (new to the candidate)
- `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx` (new to the candidate)
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx`
- `apps/mobile/src/hooks/use-owner-access.ts`
- `apps/mobile/src/lib/owner-access.ts`
- `apps/mobile/src/lib/owner-dashboard-api.ts`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `apps/mobile/src/lib/response-validation.ts`
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 11. M3.1 and M3.2 corrections

Independent re-verification approved M1, M2 and the M3 checks in §10, and reproduced two more association defects in payload `63aa0779526dd1ac352585330003a84156bd20cc92a72545319bdb378b2bcd18`. The payload was reproduced before editing, and that checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-m3-1-2/`.

| Finding | Root cause | Correction |
| --- | --- | --- |
| **M3.1** A draft is created with another listing's room | The creation answer had its own check in the wizard, covering only the listing and Owner identity | `createOwnerProperty` now applies the shared listing check, plus the server's identity format, before the wizard sees the answer. An unusable answer leaves the creation unconfirmed: nothing is cached or opened, and "Reconcile listings" is offered. The separate wizard check was removed as redundant |
| **M3.2** Another listing's location is accepted | The shared listing check never compared `location.property_id` | The check now requires a location to belong to its listing. Every full listing the Owner screens read uses it: the property list, wizard detail, recovery, draft creation, the four wizard saves and submission |

The address step is `Step2AddressMap.tsx`; there is no `Step2Location.tsx`. It needed no change, because it only receives a checked listing.

The API contract always sends `location`, as an object or `null`, and `rooms` as a list. A draft with a `null` location or no rooms stays valid. An omitted `location` field is outside the contract and was already rejected.

With its separate check gone, a draft with an unusable identity now shows the general "outcome could not be confirmed" message instead of "inconsistent draft identity". The lock and the recovery are the same.

### Regressions

Tests are in "M3.1/M3.2" in `t23m-owner-dashboard.test.tsx`. The final tests were run against the checkpoint source, then against the corrected source.

| Case | Before | After |
| --- | --- | --- |
| 1. Draft created with another listing's room | Failed | Passed |
| 2. Draft created with its own room; also with no rooms and no location | Passed | Passed |
| 3. Wizard detail with another listing's location | Failed | Passed |
| 4. Basic Info and address answers with another listing's location | Failed | Passed |
| 5. Matching location: detail, list and every save | Passed as data; the tests fail earlier on case 3 or 4 | Passed |
| 6. `null` location in the wizard and, with a matching one, in Properties | Wizard passed; Properties test fails earlier on the foreign location | Passed |
| Also: draft creation, Properties, Amenities, House Rules and submission with another listing's location | Failed | Passed |

Of the 12 new tests, nine failed on the checkpoint and three positive controls passed. All 159 earlier T-23M tests are kept with their assertions unchanged.

**Mutation checks.** Six protections were removed one at a time (location parent, room parent, creation answer, creation identity, address answer, submission answer). All six were caught.

### Changes to existing fixtures

- Four more T-21M fixture lines placed a location under the wrong listing and were corrected: `t21m-owner-wizard` (2), `t21m-remaining-lifecycle` (1) and `t21m-residual-lifecycle` (1). No assertion changed.
- The T-23M listing fixture now gives its location the listing's own identity, and its location catalogue can be filled, which submission needs.

### Verification

All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/m3-1-2/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | as in §10 | 326/326 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | same run | 171 / 29 in 4 suites / 126 in 10 suites |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Formatting of affected files | `prettier --check` on the two sources and all T-21M and T-23M tests | Passed |
| Whitespace | `git diff --check` | Clean |

The pre-correction baseline was 314/314 (§10). The difference is the 12 new T-23M tests (159 to 171). The previously recorded intermittent `OwnerForm` `act` warning appeared once. The full Mobile, Web and Backend suites were not run, and CI has not run.

### Remaining limitations and gates

- A listing's photos also carry a `property_id`, which was not compared with the listing at this point. §12 adds that check.
- The other limitations in §10 and every outstanding release gate listed there remain open: native runtime, devices and accessibility, hosted migration and privileges, T-21M, T-23 and T-29 hosted prerequisites, AUTH-02, and publication, CI, merge and post-merge verification.

### Paths changed since the previous checkpoint

- `apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx`
- `apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 12. M3.3 photo association correction

**Root cause.** The shared listing check validated a photo's shape but not its `property_id`, so another listing's photo could enter the cache and the wizard. The gap was recorded in §11 and corrected under a separate authorization. Payload `c733a40f6eb26e316797a09236df78f5870fe8495bc166a62ddb95e1a36d098d` was reproduced before editing and is archived at the ignored path `.agents/t23m-evidence/checkpoint-m3-3/`.

**Correction.** In `apps/mobile/src/lib/owner-properties-api.ts`, the check that covers rooms and the location now also requires every photo, active or not, to belong to the listing. It applies wherever the Owner screens read a full listing: the property list, wizard detail, recovery, draft creation, the four wizard saves and submission. One foreign photo rejects the whole answer, through the existing `INVALID_RESPONSE` handling. An empty photo list stays valid. No write is retried.

Answers from the photo endpoints themselves (confirm, reorder, edit, delete) are not cached or shown; the wizard re-reads the listing after them, and that read is checked. Confirming a photo could still clear the upload queue wrongly; §13 corrects that.

### Regressions

Tests are in "M3.3" in `t23m-owner-dashboard.test.tsx`. They were run before and after the source change.

| Case | Before | After |
| --- | --- | --- |
| 1. Foreign photo in wizard detail; in Properties | Failed | Passed |
| 2. Foreign photo in a draft creation answer | Failed | Passed |
| 3. Foreign photo in the Basic Info, address, Amenities, House Rules and submission answers | Failed (all five) | Passed |
| 4. Matching photo accepted in a created draft | Passed | Passed |
| 5. Empty photo list accepted in a created draft | Passed | Passed |
| Also: a foreign photo does not settle an uncertain upload | Failed | Passed |

The negative tests mix a foreign photo with the listing's own, except draft creation, which returns only a foreign one. Those for reads, saves, submission and the uncertain upload also end by accepting matching photos.

**Mutation checks.** Three changes were tried: removing the check, accepting any list with at least one own photo, and refusing empty lists. All three were caught.

**Fixture.** One more T-21M fixture line, in `t21m-residual-lifecycle`, placed a photo under the wrong listing and was corrected. No assertion changed, and all 171 earlier T-23M tests are untouched.

### Verification

All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/m3-3/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | as in §10 | 337/337 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | same run | 182 / 29 in 4 suites / 126 in 10 suites |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Formatting | `npm run format:check` | Passed |
| Whitespace | `git diff --check` | Clean |

The baseline was 326/326 (§11). The difference is the 11 new T-23M tests (171 to 182). The full Mobile, Web and Backend suites were not run, and CI has not run.

### Remaining limitations and gates

Rooms, photos and the location are the only nested records of a listing that name their parent, and all three are now checked. The other limitations in §10 and every release gate listed in §10 and §11 remain open.

### Paths changed since the previous checkpoint

- `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 13. Photo-confirmation correction

**Root cause.** The first confirmation of an upload and the confirmation-only retry each removed the upload from the queue after any successful answer and any successful listing read. Neither looked at the answer, or at whether the listing showed the photo. Payload `2e0625c4b6c70094a9111b1faf59b44d9022ddd72d0054a625027383dfb5a0bd` was reproduced before editing and is archived at the ignored path `.agents/t23m-evidence/checkpoint-photo-confirm/`.

**Correction.** Both flows in `Step6Photos.tsx` now share one step, which replaces their two copies. After a confirmation, an upload leaves the queue only when both of these hold:

1. The answer is a complete, active photo of this listing, made from the submitted upload.
2. A fresh read of this listing shows that photo as active.

- **Unusable answer:** the upload becomes unconfirmed, the listing is not read, and nothing is cached or shown.
- **Good answer, but the listing does not show the photo:** the upload stays unconfirmed, with a message that says so.
- **"Refresh listing to verify":** still clears an unconfirmed upload, but only on the second kind of evidence. This is the existing recovery for lost answers.
- No write is retried. The Owner can still cancel or dismiss an upload.

An upload is matched by its provider identity. The server stores the full identity and also accepts an upload named by its last part alone, so both are recognised. A longer path that merely ends the same way is not. That rule was still too loose; §14 replaces it.

The existing photo error handling now treats any unusable answer as uncertain. Before, it offered "Retry confirm", although the server may already have saved the photo.

| Source (under `apps/mobile/src/`) | Change |
| --- | --- |
| `components/owner/wizard/Step6Photos.tsx` | Shared confirmation step; listing evidence required |
| `lib/property-images-api.ts` (new to the candidate) | Photo matching, confirmation check, uncertain classification |
| `lib/owner-properties-api.ts` | The photo shape is shared, and now also requires the provider identity |

### Regressions

Tests are in "Photo confirmation" in `t23m-owner-dashboard.test.tsx`. The final tests were run against the archived source, then against the corrected source. Except where noted, each case covers both flows.

| Case | Before | After |
| --- | --- | --- |
| 1–2. Another listing's photo in the first confirmation; in the retry | Failed | Passed |
| 3. The same, then a refresh of the right listing without the photo | Failed | Passed |
| 4–5. Matching confirmation, then the listing shows the photo | Passed | Passed |
| 6. Missing or malformed answer: nothing, an empty object, or no listing, identity, order or description; blank address | Failed | Passed |
| Also: a different, similarly named or inactive photo | Failed | Passed |
| Also: a foreign answer while the listing already shows the photo | Failed | Passed |
| Also: matching confirmation, but the listing does not show the photo | Failed | Passed |
| Also: two uploads, one answered with a foreign photo (first confirmation only) | Failed | Passed |
| Also: an upload named by its last part (retry only) | Passed | Passed |

Of 32 new tests, 29 failed on the archived source and three positive controls passed.

**Concurrent edit.** Ten of the 32 tests ("rejects … even if a read would match") were added to the shared working tree by another process while this correction was in progress. They were kept, apart from formatting. Eight of them failed on the first version of this correction and led to the stricter identity match and the order, description and address checks.

**Mutation checks.** Nine protections were removed or weakened one at a time, and all nine were caught.

**Existing tests.** All M1, M2 and M3.1–M3.3 tests and the T-21M suites are unchanged in this correction. One accepted race test, on listing reads discarded twice, used an empty confirmation answer, which is now rejected. Its mocked answer is now a valid photo; its assertions are unchanged. That test no longer detects removal of the older guard against twice-discarded reads, because an old listing copy can no longer settle an upload anyway. The guard is kept, and §14 adds a test that detects its removal.

### Verification

All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/photo-confirm/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | as in §10 | 369/369 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | same run | 214 / 29 in 4 suites / 126 in 10 suites |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Formatting of affected files | `prettier --check` | Passed |
| Whitespace | `git diff --check` | Clean |

The pre-correction baseline was 337/337 (§12). The difference is the 32 new T-23M tests (182 to 214). The full Mobile, Web and Backend suites were not run, and CI has not run. The picker and the provider upload are mocked; no live upload was made.

### Remaining limitations and gates

The limitations in §10 and every release gate listed in §10 and §11 remain open, including the T-21M live photo upload check.

### Paths changed since the previous checkpoint

- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/components/owner/wizard/Step6Photos.tsx`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `apps/mobile/src/lib/property-images-api.ts` (new to the candidate)
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 14. Photo-identity corrections

Independent review found two remaining ways to settle an upload wrongly in payload `80f161a4cf7c0dd2197a26da188b663cfbef613bf4295a9f557d7071091e3fbb`. All three fingerprints were reproduced before editing, and no file in the repository changed during a 45-second check for other writers. The checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-photo-identity/`.

| Blocker | Root cause | Correction |
| --- | --- | --- |
| **1.** A foreign provider path was accepted | An upload named by its last part matched any stored path with the same last part. A foreign path that was itself submitted also matched | `isUploadedPhoto` (`lib/property-images-api.ts`) accepts a photo only if its stored path is exactly `dormiostay/properties/{this listing}/{leaf}`, the format in the backend's `core/cloudinary.py`. The submitted name may be that path or its leaf |
| **2.** A malformed photo ID was accepted | The photo ID only had to be a non-empty string, so `' '` passed | The shared photo shape (`lib/owner-properties-api.ts`) requires a UUID, as the API contract does. It applies to confirmation answers and to the photos in every full listing |

The first confirmation, the retry and "Refresh listing to verify" all use the same match. A rejected answer leaves the upload unconfirmed and recoverable, is never cached or shown, and is never resent.

### Regressions

Tests are in "Photo identity" in `t23m-owner-dashboard.test.tsx`. The final tests were run against the archived source, then against the corrected source.

| Case | Before | After |
| --- | --- | --- |
| 1. Foreign path in the first confirmation; also in the retry | Failed | Passed |
| 2. Foreign path in a refreshed listing | Failed | Passed |
| 3 and 6. Valid UUID and this listing's path, submitted as path or leaf, in both flows | Passed | Passed |
| 4. Whitespace-only photo ID in the first confirmation | Failed | Passed |
| 5. Whitespace-only photo ID in the retry | Failed | Passed |
| 7. Three uploads, one answered and listed with a foreign path | Failed | Passed |
| Also: bare leaf, other folder, nested path, padded or non-UUID ID, in both flows | Failed | Passed |
| Also: whitespace-only or malformed photo ID in a refreshed listing | Failed | Passed |
| Also: missing photo ID in a refreshed listing | Passed | Passed |
| Also: an old listing copy cannot settle an upload when its fresh reads are discarded twice | Passed | Passed |

Of 29 new tests, 23 failed on the archived source. The six others are four positive controls, the missing ID (already rejected), and the race test, which restores the coverage noted in §13.

**Mutation checks.** Seven protections were removed or weakened one at a time, including the guard against twice-discarded reads. All seven were caught.

### Fixture data in earlier tests

No assertion or step in an earlier test changed. Some mocked photos had identities the server cannot produce, such as `img-1` or `pub-new`, which these corrections must reject. Only those values were replaced:

- T-21M: photo IDs in `t21m-owner-wizard` (3); photo IDs and provider paths in `t21m-remaining-lifecycle` (11) and `t21m-residual-lifecycle` (3).
- T-23M: seven provider paths in three tests: the B1 photo check, the twice-discarded-read race, and the M3.3 uncertain upload.

### Verification

All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/photo-identity/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | as in §10 | 398/398 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | same run | 243 / 29 in 4 suites / 126 in 10 suites |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Formatting of the manifest's source and test files | `prettier --check` | Passed |
| Whitespace | `git diff --check` | Clean |

The baseline was 369/369 (§13). The difference is the 29 new T-23M tests (214 to 243). The previously recorded `OwnerForm` `act` warning appeared twice. The full Mobile, Web and Backend suites, CI, hosted systems and devices were not exercised.

### Remaining limitations and gates

- At this point listings were not rejected for an unexpected provider path, and the leaf format was not checked. §15 corrects both.
- The limitations in §10 and every release gate listed in §10, §11 and §13 remain open.

### Paths changed since the previous checkpoint

- `apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx`
- `apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `apps/mobile/src/lib/property-images-api.ts`
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 15. Provider-identity contract correction

**Root cause.** In payload `ef5eafc4a8e69ca3f80d04a0443bfb443714cf7d506a01222d29fd07f5b50d4b`, the full-listing check required a photo's provider identity only to be non-empty, so a foreign or malformed path could be cached and shown. Upload matching required this listing's folder, but accepted any leaf. All three fingerprints were reproduced before editing, and no file in the repository changed during a 45-second check for other writers. The checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-provider-identity/`.

**Correction.** One helper, `listingPhotoPath` in `lib/owner-properties-api.ts`, holds the backend's format: `dormiostay/properties/{this listing}/{32 lowercase hexadecimal characters}`.

- **Full listings:** every photo's stored path must be exactly that path for the returned listing. One invalid photo rejects the whole answer. This covers list, detail, draft creation, draft recovery, wizard saves and submission, which already share one check.
- **Uploads:** `isUploadedPhoto` in `lib/property-images-api.ts` uses the same helper for the submitted name, whether a full path or a leaf. An invalid name or stored path never settles an upload. The first confirmation, the retry and "Refresh listing to verify" all use it.
- Uncertain-upload recovery is unchanged, and no write is retried.

### Regressions

Tests are named "Contract: …" in `t23m-owner-dashboard.test.tsx`. The final tests were run against the archived source, then against the corrected source.

| Case | Tests | Before | After |
| --- | --- | --- | --- |
| Confirmation by full path or basename with an invalid leaf, in both flows | 20 | Failed | Passed |
| Refreshed listing with an invalid leaf, for an upload named either way | 10 | Failed | Passed |
| Wizard detail with an invalid path | 9 | Failed | Passed |
| Properties list with an invalid path | 9 | Failed | Passed |
| Draft creation, then recovery, with an invalid path | 9 | Failed | Passed |
| Draft recovery alone with an invalid path | 9 | Failed | Passed |
| Four wizard saves and submission with an invalid path | 45 | Failed | Passed |
| Positive control: three valid uploads, by full path and by basename | 1 | Passed | Passed |

Invalid leaves: 31 characters, 33 characters, uppercase, `pub-new`, and a trailing line break. Invalid paths add a foreign folder, a foreign listing, a bare leaf and a nested path. The listing tests for detail, list and draft recovery then accept the same listing with a valid path, as a positive control.

**Mutation checks.** Ten protections were removed or weakened one at a time, and all ten were caught.

### Fixture data in earlier tests

No assertion, expected outcome or step in an earlier test changed. Mocked provider paths that the server cannot produce were replaced with valid ones: 4 in `t21m-owner-wizard`, 11 in `t21m-remaining-lifecycle`, 6 in `t21m-residual-lifecycle` and 15 in `t23m-owner-dashboard`. In addition, the §14 test of three independent uploads no longer puts a foreign-path photo inside its mocked listing, because such a listing is now rejected as a whole. Its foreign confirmation answer remains. `t21m-photo-upload` is unchanged: its short paths never reach these checks, and one is part of an assertion.

### Verification

All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/provider-identity/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | as in §10 | 510/510 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | same run | 355 / 29 in 4 suites / 126 in 10 suites |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Formatting of the manifest's source and test files | `prettier --check` | Passed |
| Whitespace | `git diff --check` | Clean |

The baseline was 398/398 (§14). The difference is the 112 new T-23M tests (243 to 355). The previously recorded `OwnerForm` `act` warning appeared once. The full Mobile, Web and Backend suites, CI, hosted systems and devices were not exercised.

### Remaining limitations and gates

- One stored photo with an invalid path makes its listing, and the Owner's whole list, unreadable in the app. The server writes only valid paths, but rows added any other way must be checked in the hosted database before release.
- The path must name the returned listing's own ID. At this point that ID was required to be a UUID on draft creation only. §16 corrects this.
- The limitations in §10 and every release gate listed in §10, §11 and §13 remain open.

### Paths changed since the previous checkpoint

- `apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx`
- `apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `apps/mobile/src/lib/property-images-api.ts`
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 16. Listing-UUID correction

**Root cause.** In payload `86603cfb7a5af902ddead7857a60650a74bfb59caae4e9c48c0676414729eb46`, a listing ID had to be a UUID on draft creation only. Elsewhere any non-empty ID passed, and the photo path was built from whatever ID was supplied. A listing called `prop-1` with matching paths could therefore be cached, shown and used to settle an upload. All three fingerprints were reproduced before editing, and no file in the repository changed during a 45-second check for other writers. The checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-listing-uuid/`.

**Correction.** Only `lib/owner-properties-api.ts` changed:

- The shared listing check requires a UUID listing ID. It covers list, recovery, detail, draft creation, wizard saves and submission. Rooms, photos and location must already name the same ID.
- `listingPhotoPath` returns no path for a listing ID that is not a UUID. `isUploadedPhoto` in `lib/property-images-api.ts` relies on it, so the first confirmation, the retry and "Refresh listing to verify" cannot settle an upload for such a listing. That file needed no edit.

Uncertain-upload recovery is unchanged, and no write is retried.

### Regressions

Tests are named "Listing id: …" in `t23m-owner-dashboard.test.tsx`. Every room, photo, path and location in them agrees with the listing ID, so only the ID is wrong. The final tests were run against the archived source, then against the corrected source.

| Case | Tests | Before | After |
| --- | --- | --- | --- |
| 1–2. Properties list with `prop-1`, a nested ID and five other invalid IDs, with and without a photo | 14 | Failed | Passed |
| Draft recovery with the same seven IDs | 7 | Failed | Passed |
| 3. Wizard detail with an invalid ID | 4 | Failed | Passed |
| The check shared by detail, save and submission answers, seven IDs | 7 | Failed | Passed |
| 4. First confirmation, by full path and basename, five IDs | 10 | Failed | Passed |
| 5. Confirmation-only retry, by full path and basename, five IDs | 10 | Failed | Passed |
| 6. Refreshed listing, by full path and basename, seven IDs | 14 | Failed | Passed |
| 7. Valid UUID in the list, wizard and a save; and in both confirmation flows | 5 | Passed | Passed |

The seven IDs are `prop-1`, `prop-array-1`, a nested ID, a blank, a UUID that is too short, a UUID with an invalid letter, and a padded UUID. The blank and padded IDs are left out of the confirmation flows because the API client already refuses a path with a space. The confirmation and refresh tests render the photo step directly, because the wizard no longer opens such a listing. Draft creation already required a UUID and has an earlier test. Foreign listing IDs and malformed paths are covered by the earlier tests in §12 to §15.

**Mutation checks.** Six protections were removed or weakened one at a time, and five were caught. The sixth, requiring a UUID for a photo's own `property_id`, is redundant: that ID must equal the listing ID, which is already checked.

### Fixture data in earlier tests

The T-21M fixtures used listing IDs that the server cannot produce, so the corrected check rejects them. They were replaced with UUIDs, together with the matching parents, paths, mocked routes, wizard props and cache or queue keys:

| File | IDs replaced |
| --- | --- |
| `t21m-owner-wizard` | `prop-1`, `prop-array-1`, `existing-unrelated`, `new-1`, `new-2` |
| `t21m-residual-lifecycle` | `prop-1`, `prop-wrong`, `unrelated-1`, `prop-delayed` |
| `t21m-remaining-lifecycle` | `owner1-secret`, and one upload folder that named `prop-1` |

Three assertions in `t21m-residual-lifecycle` look up a queue or cache entry by listing ID, so that key changed with the fixture. What they expect is unchanged. `prop-wrong` and `owner1-secret` were replaced so that those listings are still refused for their original reasons, not for their ID. The intentional `not-a-uuid` case is unchanged, and so is `t21m-photo-upload`, whose `prop-1` never reaches these checks and is part of its assertions. No earlier T-23M test changed.

### Verification

All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/listing-uuid/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | as in §10 | 581/581 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | same run | 426 / 29 in 4 suites / 126 in 10 suites |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Formatting of the manifest's source and test files | `prettier --check` | Passed |
| Whitespace | `git diff --check` | Clean |

The baseline was 510/510 (§15). The difference is the 71 new T-23M tests (355 to 426). The previously recorded `OwnerForm` `act` warning appeared once. The 628/628 full Mobile result (§4) remains historical. The full Mobile, Web and Backend suites, CI, hosted systems, devices and the live provider were not exercised.

### Remaining limitations and gates

- The check for stored photo paths in the hosted database (§15) is still required before release.
- The limitations in §10 and every release gate listed in §10, §11 and §13 remain open.

### Paths changed since the previous checkpoint

- `apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx`
- `apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `docs/Feature Ticket List.md`
- `docs/Operational Readiness Checklist.md`
- `docs/T-23M Verification Report.md`

## 17. R1–R3 corrections and provenance (R4)

Independent re-verification of payload `46cc308f7605891fcfce825210957d31f1b97d42fe5a05873e4309672fa79793` (report `1f74e1e4f956213a2a8f00774d14e26d65e9fc726aa0d4deb1b581a7197735db`, full candidate `80205b88bc771f4ca31871987e3edd0611ab0b81d103e02e3604460f5dc3c1ad`) returned four findings. All three fingerprints were reproduced before editing. The checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-r1r4/`.

| Finding | Root cause | Correction |
| --- | --- | --- |
| **R1** Contradictory dashboards reconciled | Answers were checked room by room. Totals, repeated rooms and earlier known state were never compared, and any readable answer unlocked a room | A listing's totals must equal the sum of its rooms, and no listing or room may appear twice. The availability session remembers the newest accepted state of each room. An answer with an older version, other counts for the same version, or the room in another listing is unusable as a whole |
| **R2** Selected listing not verified | A filtered answer's first listing was shown, whichever it was. Locks and unsaved counts were keyed by room ID alone | A filtered answer must hold no listing or exactly the requested one, checked before caching or reconciliation. Writes, unsaved counts, notices and refreshes are keyed by listing ID and room ID |
| **R3** Contradictory successes accepted | The freshness fields of a save were checked for type only. The three room changes in the wizard returned their answer unchecked | See the rules below |

An unusable answer uses the existing `INVALID_RESPONSE` handling. The write stays unconfirmed, cached values and input stay, and nothing is resent. Only a valid read that starts afterwards unlocks the room.

### R3 rules

Each follows what the server does, read from `0012_owner_availability`, `owner_dashboard_service.py` and `property_service.py`.

| Answer | Must hold |
| --- | --- |
| Availability save | `is_availability_stale` is false; `last_availability_update_at` is the same instant as the room version, because one statement block writes one timestamp to both; the room total is unchanged |
| Room creation | An active room of this listing that the listing did not already show, holding every submitted value |
| Room update | The requested room of this listing, holding every submitted value. A bed count that was not sent is not compared |
| Room deactivation | The requested room of this listing, inactive and with no available beds |

Every room now needs a UUID for itself and its listing, and a known sharing type, in the listing list, draft recovery, the wizard's reads and all three room changes. A listing that repeats a room is rejected.

### Related changes

- A save answered with an older version than one already loaded, for example after another device saved, stays unconfirmed. Before, it replaced the newer count in the cache.
- A link with an upper-case listing ID is matched in lower case, which is how the server writes IDs.

### Regressions

Tests are in "Independent re-verification findings (R1–R3)" in `t23m-owner-dashboard.test.tsx`. The final tests were run against the archived source, then against the corrected source.

| Group | Tests | Before | After |
| --- | --- | --- | --- |
| R1 rejected: total of 99 for 4 beds, older version, same version with another bed count, and ten more refreshes; an older read after a save; an overtaken save | 15 | Failed | Passed |
| R1 accepted: valid unchanged version; valid newer version | 2 | Passed | Passed |
| R2 rejected: another listing (three forms); identity check; wrong listing after an uncertain save; locks and counts of two listings | 6 | Failed | Passed |
| R2 kept: property switch with remount; late answer for the previous selection (two forms); upper-case link | 4 | Passed | Passed |
| R3 save: outdated flag, earlier and later freshness time, other total | 4 | Failed | Passed |
| R3 room changes: seven unusable answers for each of creation, update and deactivation, including empty and foreign-listing ones; fourteen that contradict the request | 35 | Failed | Passed |
| R3 room IDs: three invalid IDs in the list and the wizard | 3 | Failed | Passed |
| R3 accepted: same instant in another timezone; a matching answer for each room change; a bed count that was not sent | 5 | Passed | Passed |

In total 63 of the 74 failed before, and all 74 pass now. The other 11 passed before, as intended: they show that valid answers and the existing isolation still work. Each rejected room change is also followed by a failed refresh, a refresh with an invalid room ID and one with a repeated room. None permits a retry; a valid refresh does.

**Mutation checks.** Thirty-one protections were removed or weakened one at a time. Thirty were caught without further tests. Dropping the repeated-listing check survived, because that test also repeated a room. A separate test was added, and all thirty-one are now caught.

### Fixture data in earlier tests

No existing assertion about behaviour was changed and no test was removed. These fixtures described answers the server cannot give:

| File | Change |
| --- | --- |
| `t21m-owner-wizard`, `t21m-remaining-lifecycle`, `t21m-residual-lifecycle` | Room IDs `r1` and `room-1` replaced with UUIDs |
| `t23m-owner-dashboard` | Two mocked room changes return what was submitted; the second page's listing has its own room; one save's freshness time matches its room version; the mocked room carries its total; one lookup uses the new listing-and-room key |

### Verification

Run on 2026-12-20 on `main` `d9be14e5fe0d4ff0b752035651d5eec8eecfc0db` with the T-23M changes uncommitted. All commands exited with code 0, without `--forceExit`. Logs are at the ignored path `.agents/t23m-evidence/checkpoint-r1r4/logs/`.

| Check | Command | Result |
| --- | --- | --- |
| Combined regression group | as in §10 | 655/655 in 15 suites; no skips |
| of which T-23M / T-21M / other suites | same run | 500 / 29 in 4 suites / 126 in 10 suites; no duplicate names in T-23M or T-21M |
| Types | `npm run typecheck:mobile` | 0 errors |
| Lint | `npm run lint:mobile` | 0 errors, 0 warnings |
| Environment | `npm run env:check` | 0 errors, 0 warnings |
| Formatting of the changed and new Mobile files | `prettier --check` | Passed |
| Whitespace | `git diff --check` | Clean |

The baseline was 581/581 (§16). The difference is the 74 new tests (426 to 500). The previously recorded `OwnerForm` `act` warning still appears. The full Mobile, Web and Backend suites, CI, hosted systems and the live provider were not exercised. **No simulator, emulator, physical device or screen reader was used.**

### Provenance (R4)

| Evidence | Recorded on |
| --- | --- |
| §4 and §9 to §16 | `main` `22c9d3e80af6a69c3b45e26c22174811c6f5d91e`. Historical |
| §17 | `main` `d9be14e5fe0d4ff0b752035651d5eec8eecfc0db`. Superseded by §18 |
| §18 | `main` `d9be14e5fe0d4ff0b752035651d5eec8eecfc0db`. F1, F3 and F4 current; F2 extended by §19 |
| §19 | `main` `d9be14e5fe0d4ff0b752035651d5eec8eecfc0db`. Current |

- `main` moved from `22c9d3e8…` to `9509bbbf74dc4fbc12a4e37f756f1b1d5a8cc49d` (PR #55, T-29) and then to `d9be14e5…` (PR #56, DB-07). Neither changed a Mobile file.
- The uncommitted T-23M work was developed on `feat/t23m-owner-dashboard` and was later in the working tree of `feat/db07-incremental-staging-guard` beside DB-07. DB-07 was committed as `597523866fd22022921702f726680ee2df95119d` and merged separately. It contains no T-23M Mobile file, and at this checkpoint T-23M changed no DB-07 file. §18 adds one line to a script that DB-07 also changed.
- `docs/DB-07 Neon Migration Compatibility Decision Report.md` (A6) calls the T-23M fingerprints of that time current. It is a DB-07 record and was not edited; §8 here is authoritative for T-23M.

### Remaining limitations and gates

- **A version that moves backwards (corrected in §18).** By code reading, a wizard room update stores the start time of its transaction as the room version. If it waits for a lock while an availability save commits, the stored version can be older than the one the app already accepted. Availability and Overview would then refuse every answer that lists the room, until it changes again or the Owner signs in again. This needs two overlapping changes to one room within moments. Closing it needs a backend change, which was not authorized here.
- **Wizard reads are not compared with earlier versions (corrected in §18).** R1 covers the dashboard. The wizard's "Refresh rooms from server" requires a valid listing of this Owner, but does not compare room versions with the copy it replaces.
- The limitations in §3, §6 and §10, the stored photo path check (§15) and every open release gate are unchanged.

### Paths changed since the previous checkpoint

- `apps/mobile/app/owner/availability.tsx`
- `apps/mobile/src/__tests__/t21m-owner-wizard.test.tsx`
- `apps/mobile/src/__tests__/t21m-remaining-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t21m-residual-lifecycle.test.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/components/owner/RoomAvailabilityEditor.tsx`
- `apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx`
- `apps/mobile/src/lib/owner-availability-session.ts`
- `apps/mobile/src/lib/owner-dashboard-api.ts`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `apps/mobile/src/lib/response-validation.ts`
- `docs/Feature Ticket List.md` (T-23M status only)
- `docs/Operational Readiness Checklist.md` (T-23M status only)
- `docs/T-23M Verification Report.md`

## 18. F1–F4 corrections

Independent review of payload `fa4c9f9f937aa0f99037b8af43232b17607d5e45dcd0b19de43a7f3eb36e4db2` (report `bd8aa938a2a42fd518b6101054c5a25c0dac88cd7d09c4644f7c6c73ec328281`, full candidate `1e11f569f3cf677221026c4b31ed97306eece31e99bf19e8e5a44666a8fb3524`) returned four findings. All three fingerprints were reproduced before editing. The checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-f1f4/`.

| Finding | Root cause | Correction |
| --- | --- | --- |
| **F1** A room version could move backwards | `updated_at` was written with `now()`, the time the transaction began. A wizard change that waited for an availability update committed an older version than that update | The room model now writes the later of `clock_timestamp()` and the stored version plus one microsecond. Both run while the row is locked |
| **F2** Wizard reads could replace newer rooms | Only the availability session remembered the newest rooms. The wizard accepted any valid-shaped listing | Both now share one record of known rooms per signed-in session, in `lib/known-rooms.ts` |
| **F3** UUIDs compared as written | Keys and comparisons were case-sensitive | `canonicalId` and `isSameId` are the one form for comparisons, room and listing keys, locks, photo queues and cached listings |
| **F4** A failed refresh marked every locked room | The failure was not tied to what was requested | It marks only the selected listing, or the listings its page last showed. A page that never loaded marks none |

### F1: every writer of a room version

| Writer | Version it stores |
| --- | --- |
| Availability update: trigger in `0012_owner_availability` | Later of `clock_timestamp()` and the stored version plus one microsecond. Already monotonic, unchanged |
| Wizard update and deactivation: ORM in `property_service.py` | Same rule, through the model. **Corrected** |
| Room creation: column default `now()` | First version of a new room, so nothing can precede it |

No other code writes the table. **No migration was needed or added:** an `onupdate` value is part of the ORM statement, not of the schema. `0012` is unchanged. `base.py` is unchanged too, because the defect concerns room versions only and a change there would affect every table. `property_service.py` needed no edit.

`test_t23_13` reproduces the reported order on PostgreSQL for an update and for a deactivation. The wizard transaction begins, an availability update commits a newer version while PostgreSQL reports the wizard as waiting on it, and the wizard then completes. The test checks the stored version, the wizard's answer, that the wizard listing and the dashboard then return the same version, and that the next availability update accepts it.

Before the correction the stored version went from `07:41:47.965773` back to `07:41:47.934382`.

### F2: where known rooms are checked

| Read or answer | If it is older or contradictory |
| --- | --- |
| Wizard listing read, including the photo step's reread | Rejected. The loaded copy stays |
| Refresh when the wizard is shown again | Dropped. The copy and the form stay |
| "Refresh rooms from server" | Rejected with an error. The lock, the copy and the input stay |
| Answer to a room creation, update or deactivation | The change stays unconfirmed |
| Answer to another wizard step or to submission | The step is saved. The rooms already loaded stay |
| Dashboard reads and availability saves | As in §17, now also against rooms the wizard has read |

A consistent answer with the unchanged version still unlocks the room. The record is dropped when the session ends.

### Regressions

Mobile tests are in "Independent review findings (F2–F4)" in `t23m-owner-dashboard.test.tsx`. The final tests were run against the archived source, then against the corrected source.

| Group | Tests | Failed before | Pass now |
| --- | --- | --- | --- |
| F1 PostgreSQL | 1 | 1 | 1 |
| F2 | 14 | 12 | 14 |
| F3 | 6 | 6 | 6 |
| F4 | 8 | 7 | 8 |

The three Mobile tests that passed before are controls: a newer version is accepted, a later session starts empty, and a read that began before the save settled marks nothing.

**Mutation checks.** Twenty-four protections were removed or weakened. Twenty-one were caught at once. One, marking a selected listing that had never loaded, needed a new test. Two survive alone because either is enough: keying known rooms by session, and dropping them when a session ends. Removing both is caught.

One earlier fixture was corrected. The mocked server gave a new room a different bed total in the listing than in the creation answer, with the same version.

### Verification

Run on 2026-12-20 on `main` `d9be14e5fe0d4ff0b752035651d5eec8eecfc0db` with the changes uncommitted. Logs are at the ignored path `.agents/t23m-evidence/checkpoint-f1f4/logs/`.

| Check | Result |
| --- | --- |
| T-23 PostgreSQL suite and its CI gate, on 16.15 and 18.7 | 13/13 on each, `T23_PG_CI_ENFORCEMENT_PASSED: total=13, mandatory=13` |
| T-18 and T-22 PostgreSQL suites, which use the same room writers, on both versions | 1/1 and 3/3 on each |
| API unit tests for T-23, T-18, the models and the incremental migration guard | Passed |
| Mobile regression group, as in §10 | 683/683 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | 528 / 29 / 126 |
| `ruff check`, `ruff format --check`, `mypy` | Clean |
| `npm run typecheck:mobile`, `npm run lint:mobile`, `npm run env:check` | 0 errors, 0 warnings |
| `prettier --check` on the changed Mobile files, `git diff --check` | Clean |

The PostgreSQL runs used throwaway local containers with every migration and grant applied as in CI, through the restricted `dormiostay_app` role. The full API, Mobile and Web suites, CI, hosted systems and the live provider were not exercised. **No simulator, emulator, physical device or screen reader was used.**

### Shared file

`apps/api/scripts/check_t06_pg_junit.py` gained one line: the T-23 gate lists its tests by name, so a new test must be added there. DB-07 also changed this file, in its own list, which is untouched. No DB-07 source, test, document, migration or grant was changed.

### Remaining limitations and gates

- **Release order.** The app now rejects a room version that moves backwards, so the API correction must be deployed before a native build that contains these checks. Against an older API, the overlap in F1 would stop Overview, Availability and the wizard from refreshing that room until it changes again or the Owner signs in again.
- **The Properties list is not checked against known rooms.** It only displays counts. It unlocks nothing, and the wizard reads its listing again when it is opened.
- A listing that omits a known room is not treated as older. (Corrected in §19 for listing details.)
- The wizard's room update still takes no expected version (§3). Versions now stay in order, but a later write still wins.
- The limitations in §6 and §10, the stored photo path check (§15) and every open device, accessibility and hosted gate are unchanged.

### Paths changed since the previous checkpoint

- `apps/api/app/db/models/__init__.py` (new to the candidate)
- `apps/api/scripts/check_t06_pg_junit.py` (new to the candidate)
- `apps/api/tests/integration/test_t23_owner_availability_postgres.py` (new to the candidate)
- `apps/api/tests/unit/test_t23_owner_dashboard.py` (new to the candidate)
- `apps/mobile/app/owner/availability.tsx`
- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx`
- `apps/mobile/src/components/owner/wizard/Step3RoomsPricing.tsx`
- `apps/mobile/src/components/owner/wizard/Step6Photos.tsx`
- `apps/mobile/src/hooks/use-owner-access.ts`
- `apps/mobile/src/lib/known-rooms.ts` (new file)
- `apps/mobile/src/lib/owner-availability-session.ts`
- `apps/mobile/src/lib/owner-dashboard-api.ts`
- `apps/mobile/src/lib/owner-properties-api.ts`
- `apps/mobile/src/lib/owner-wizard-session.ts`
- `apps/mobile/src/lib/property-images-api.ts`
- `apps/mobile/src/lib/response-validation.ts`
- `docs/Feature Ticket List.md` (T-23M status only)
- `docs/Operational Readiness Checklist.md` (T-23M section only)
- `docs/T-23M Verification Report.md`

## 19. F2-A and F2-B corrections

Independent re-verification of payload `7bab9c1731c9debc1ae8b10c2e8cbadaf0a614c8f20df787506af59f06e80d8d` (report `95f154fb0fb3ce03c77ec9327415f6f5b27e6a69ae5d3ecc8d117a7f8c0850e0`, full candidate `6c088cef9fcbef051322ca51a805df82ffca661dfaf31861f3428b8d5a0e02d2`) left two findings on F2. All three fingerprints were reproduced before editing. The checkpoint is archived at the ignored path `.agents/t23m-evidence/checkpoint-f2ab/`.

| Finding | Root cause | Correction |
| --- | --- | --- |
| **F2-A** A listing detail that left out a known room was accepted | Only the rooms in an answer were compared with the known rooms, so an omission went unnoticed | A complete listing detail must contain every known room of that listing |
| **F2-B** A room could change activation without a new version | Known rooms did not record `is_active` | `is_active` is recorded and compared. At the same version it must be equal |

### The contract for inactive rooms

By code reading, the API deactivates rooms and never deletes them. The wizard's listing detail, and every answer built from it, returns all rooms, inactive ones included. The dashboard returns active rooms only. So a known room, active or not, may be missing from a dashboard answer, but never from a listing detail.

### F2-A: behaviour

| Answer without a known room | Result |
| --- | --- |
| Listing read, also when the wizard is shown again or the photo step rereads it | Rejected. The loaded copy and the form stay |
| "Refresh rooms from server" | Rejected with an error. The lock, the copy and the input stay |
| Answer to another wizard step or to submission | The step is saved. The rooms already loaded stay |

After any of these the listing is marked incomplete for the session. Until a complete detail is accepted, rooms cannot be added, saved or deactivated and the listing cannot be submitted for review. The rooms step says why and offers "Refresh rooms from server". The draft stays in the form. The rooms form also never saves a room that its listing does not show.

Dashboard answers and the Properties list are outside this rule. The list neither blocks nor unblocks a room.

### Regressions

Tests are in "Independent review findings (F2-A, F2-B)" in `t23m-owner-dashboard.test.tsx`. The final tests were run against the archived source, then against the corrected source.

| Group | Tests | Failed before | Pass now |
| --- | --- | --- | --- |
| F2-A | 20 | 17 | 20 |
| F2-B | 8 | 6 | 8 |

The five tests that passed before are controls: a further room is accepted, a room of another listing is not expected, the dashboard may leave out a deactivated room, and an activation change in either direction is accepted with a newer version.

**Mutation checks.** Seventeen protections were removed or weakened, and 16 were caught. The survivor is the check inside the three room handlers: the disabled buttons already prevent the same action, so it is a second layer.

One earlier R3 fixture was corrected. Its mocked server confirmed a new room and then never listed it, which F2-A now rejects.

### Verification

Run on 2026-12-20 on `main` `d9be14e5fe0d4ff0b752035651d5eec8eecfc0db` with the changes uncommitted.

| Check | Result |
| --- | --- |
| Mobile regression group, as in §10 | 711/711 in 15 suites; no skips, no duplicate names |
| of which T-23M / T-21M / other suites | 556 / 29 / 126 |
| API unit tests for T-23, T-18, the models and the incremental migration guard | 181 passed |
| `ruff check`, `ruff format --check`, `mypy` | Clean |
| `npm run typecheck:mobile`, `npm run lint:mobile`, `npm run env:check` | 0 errors, 0 warnings |
| `prettier --check` on the changed Mobile files, `git diff --check` | Clean |

**F1, F3 and F4 are unchanged.** No backend file differs from the previous checkpoint, so the PostgreSQL results in §18 still apply and were not repeated. The 14 F3 and F4 tests are unedited and pass. `owner-availability-session.ts` and `use-owner-access.ts`, which hold F4, are byte-identical.

The full API, Mobile and Web suites, CI, hosted systems and the live provider were not exercised. **No simulator, emulator, physical device or screen reader was used.**

### Remaining limitations and gates

- A room is expected only if this session has already accepted it. The first detail of a session can be checked only against rooms that the dashboard showed.
- If the API ever deletes rooms, or leaves inactive ones out of the listing detail, this rule must change first. Otherwise the wizard would stay blocked for such a listing until the next sign-in.
- The other limitations in §18, including its release order, and every open device, accessibility and hosted gate are unchanged.

### Paths changed since the previous checkpoint

- `apps/mobile/src/__tests__/t23m-owner-dashboard.test.tsx`
- `apps/mobile/src/components/owner/wizard/OwnerWizardWorkspace.tsx`
- `apps/mobile/src/components/owner/wizard/Step3RoomsPricing.tsx`
- `apps/mobile/src/lib/known-rooms.ts`
- `apps/mobile/src/lib/response-validation.ts`
- `docs/Feature Ticket List.md` (T-23M status only)
- `docs/Operational Readiness Checklist.md` (T-23M section only)
- `docs/T-23M Verification Report.md`

---

**T-23M F2-A AND F2-B CORRECTIONS COMPLETE — READY FOR FOCUSED INDEPENDENT RE-VERIFICATION**

---

## 20. Publication and closure

Recorded on 2026-12-20. This section changes documentation only. §1 to §19 stay as dated evidence, so statements there such as "uncommitted" or "CI has not run" describe their own checkpoint.

| Item | Value |
| --- | --- |
| Pull request | #57, from `feat/t23m-final-publication` |
| Commit | `d58f779abcb8732e8f26972e3c8ef52a1ec8de57`, 36 files: the 35 entries in §8 and this report |
| Merge | `948c49ee44beb0b1050247664ff040a8873597ea`, 2026-12-20 08:55 UTC. Its tree is identical to that of the commit |
| Local `main` | Equal to `origin/main` at the merge |

### CI

| Run | Revision | Result |
| --- | --- | --- |
| Push `50602241578` | `d58f779` | Passed on attempt 2. One API unit test failed on attempt 1, and only that job was run again |
| Pull request `50602246832` | `d58f779` | Passed |
| Post-merge `50604431558` | `948c49e` | Passed on attempt 1 |

Post-merge results: API unit tests 1,092 passed and 199 skipped, Mobile 1,064 passed, Web 565 passed, the T-23 PostgreSQL gate 13/13 on PostgreSQL 16, every other mandatory PostgreSQL and Redis gate passed, and the DB-07 guard 112/112 on each of PostgreSQL 16, 17 and 18.

The test that failed on attempt 1 is `test_astra_sigint_blocker_single_sigint_blocked_worker_reports_critical_uncertainty`. It exceeded its own 3-second limit. It also failed in runs `48966576007` and `47103288074`, and T-23M changes neither the test nor the script it runs. The cause is not known, and it needs a separate fix.

### Deployment

Render deployed the API and Web automatically from the merge, and both deployments reported success. **The hosted services were not live-checked:** no hosted endpoint was called and no live setting was read. `AUTH_ENDPOINTS_ENABLED` remains `false` in `render.yaml`. No hosted migration or grant was applied as part of T-23M.

### Open release gates

The ticket is closed for implementation, merge and CI. It is not released. These remain pending:

- hosted migrations, including `0012_owner_availability` (DB-02), and runtime grants (DB-06, DB-07);
- a live check of the hosted services, and confirmation that the deployed API contains the §18 room-version correction before any native build is released;
- simulator, emulator and physical-device journeys (§6);
- spoken VoiceOver and TalkBack, largest text size and landscape;
- the stored photo path check in the hosted database (§15) and live photo uploads;
- AUTH-02 activation, and every other open T-21M and T-23 gate.

### Fingerprints

The accepted candidate is historical and unchanged. It is what commit `d58f779` contains:

| Accepted candidate | SHA-256 |
| --- | --- |
| Payload | `2f48c906acb0f5c6b0a1e2b66b2159a545e8d2315f67f33df6f66fefd5ea98f5` |
| Verification report | `e8061fae4ab6485a6ab8f6edd4c34eedb5957f945c9c9087d8b55318f9996664` |
| Full candidate | `4086cf54ac64c2e63f791ec7b26f0f752778634214fb1bab3be9a9ef25e548fd` |

This closure update changes two of the 35 entries in §8, in their T-23M status text only. The other 33 are unchanged.

| Closure state | SHA-256 |
| --- | --- |
| `docs/Feature Ticket List.md` | `1f0b5644ab8f5c02dc63667f10d977b1fc36fdf2927674fe5539250e05a6ec23` |
| `docs/Operational Readiness Checklist.md#T-23M` | `c09b88b7e9170df6949d8948b1959cc2944e901e3ee85c05410a367a7e615324` |
| Payload, computed as in §8 | `f876a186201d756cc68e2df7250da86eed7e9df59d0989ed260573a1c6b46bb4` |

The closure hashes of this report and of the full set are given in the handoff, because a report cannot contain its own hash.

---

**T-23M MERGED AND CLOSED ON `main` — RELEASE GATES REMAIN OPEN**
