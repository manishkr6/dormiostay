# DormioStay T-14 Verification Report — Owner-Supplied Design & Web Auth Integration

**Ticket:** T-14 — Web Authentication Integration  
**Branch:** `feat/t14-web-auth-integration`  
**Base Revision (`origin/main`):** `ed45ae6bb8764d95110a12f7de92e7311781536c`  
**Live Staging Baseline:** `3b16acd5748b99f90245792e1f9328d63f1c0292` (unchanged; no deployment or remote mutation performed)  
**Status:** `T-14 APPROVED — COMPLETE`

**Merged Implementation PR & SHA:** PR #28 (`fdda18aee311493c6e6b89bd22cc972208490ee8`) merged to `main` at `7852111e00a194dda09ba4cb20fe9ce0a14146d9`

**PR CI / Post-Merge CI:** `47274879034` (`success`) / `47275933261` (`success` — API `739` passed / `34` skipped + 9 enforcement markers / 29 executions; Web `163/163`; Mobile `136/136`)

**Render Staging Deployment:** `dormiostay-web` (`8277902290` at `7852111e00a194dda09ba4cb20fe9ce0a14146d9`) + `dormiostay-api` (`3b16acd5748b99f90245792e1f9328d63f1c0292`, unchanged backend)

---

## 1. Executive Summary

T-14 connects the DormioStay Web frontend (`apps/web`, React 19 + Vite 8 + TypeScript + TanStack Query + React Router 7) to the approved backend authentication contracts (T-06 through T-13) and implements the owner-supplied visual design using both owner-attached images (`Image 1` full-page reference and `Image 2` clean Sikkim mountain background) plus the real DormioStay website logo (`/assets/dormiostay-logo.png`).

Gemini recorded the following results before independent review. Section 7 records the final local run.

- `npx tsc --noEmit`: passed (0 errors)
- `npx eslint . --max-warnings 0`: passed (0 errors, 0 warnings)
- `npx vitest run`: passed (**15 test files, 142/142 tests passed** with mocked `fetch`)
- `npm run build` (`tsc --noEmit && vite build`): passed (`dist/index.html` 0.89 kB, `dist/assets/index-CAlFFECR.css` 83.83 kB, main JS `dist/assets/index-udjaJl6J.js` 585.04 kB / 181.02 kB gzip; lazy chunks `AdminMfaPage` 32.69 kB, `PrototypeShowcase` 74.36 kB, `Welcome` 7.09 kB)
- Mobile (`apps/mobile`): `npm run typecheck` (0 errors), `npm run lint` (0 errors/warnings), `npm test` (**17 suites, 136/136 tests passed**)

Mobile source changes cover branding. The backend and deployment configuration match the base revision. The staging SHA is owner-supplied historical evidence.

---

## 2. Owner-Supplied Assets & Optimization

- **Image 1 (Full-Page Visual Reference):** Used strictly as the design blueprint for the 50/50 split layout, typography, spacing, input styling, and hierarchy; never rendered as a flat image.
- **Image 2 (Clean Sikkim Mountain Background):**
  - Source: `758 × 1024` JPEG (`279,792` bytes), portrait-oriented with snow-covered peaks, sunrise sky, misty hills, hillside buildings, purple flowering trees, and lower dark-indigo fade.
  - Optimized Asset: `apps/web/public/assets/sikkim-auth-bg.webp` via `cwebp -q 90` (`758 × 1024` WebP, `89,996` bytes / ~88 KB, 67.8% size reduction, 46.96 dB PSNR).
  - Production Bundle Verification: Included in `apps/web/dist/assets/sikkim-auth-bg.webp` (`88K`).
  - Replaced temporary `/assets/welcome-hero.png` in `AuthSplitLayout.tsx` without altering `Welcome.tsx` or `welcome-hero.png`.
- **Real Website Logo:** Replaced placeholder house SVG with `/assets/dormiostay-logo.png` in both the upper-left split-panel brand lockup and the centered soft-lavender rounded-square container on the right panel.

---

## 3. Visual Comparison & Intentional Differences

- **Left Visual Panel (`AuthSplitLayout.tsx`):**
  - 50% width on desktop (`lg:grid-cols-2`), full-bleed `/assets/sikkim-auth-bg.webp` with minimal edge scrim (`from-[#1E1B4B]/45 via-transparent to-[#1E1B4B]/20`) so the supplied landscape and lower fade remain crisp.
  - Upper-left `DormioStay.` + `PGs · Hostels · Co-living` with `/assets/dormiostay-logo.png`.
  - Lower-left `STUDENT ACCOMMODATION IN SIKKIM` (`text-xs`), Playfair Display `Find your place. Feel at home.` (`48px`–`54px` on `lg:`/`xl:`, `home.` in `#A78BFA` with curved SVG underline), `Verified PGs, hostels and co-living spaces for students and young professionals.` (`15px`–`17px`), and three translucent feature cards (`border-white/10`, `bg-white/[0.08]`, `18px` icons, two-line labels: `Verified / Properties`, `Prime / Locations`, `Students / & Owners`).
- **Right Authentication Panel:**
  - Warm Ivory `#FAF9F6` (`bg-canvas`), upper-right `← Back to Home`, tightened top spacing (`pt-4 lg:pt-2`) so the centered lavender-container logo, `Welcome to DormioStay.` (`DormioStay.` in `#6D4AFF`), `Sign in to your account`, `max-w-[540px]` form, `54px` tall `rounded-xl` inputs (`Mail`/`Lock` left icons and `Eye`/`EyeOff` password toggle), right-aligned `Forgot password?`, `56px` `Sign in to DormioStay →` button, and centered `New to DormioStay? Create an account` link sit with balanced vertical proportions.
- **Intentional Differences:**
  - **Remember me checkbox omitted:** `apps/api/app/schemas/auth.py` (`LoginRequest`, `extra="forbid"`) does not support `remember_me`; no fake UI checkbox or client-side credential persistence was added.
  - **Carousel dots omitted:** No functional image carousel exists, so decorative dots were omitted.

---

## 4. Earlier responsive and browser evidence

- **Desktop / Tablet / Mobile Architecture:** `AuthSplitLayout.tsx` renders the 50/50 split on `lg:` (`>= 1024px`) and a compact scenic `/assets/sikkim-auth-bg.webp` header above the scrollable Warm Ivory form below `1024px`.
- **Browser Verification Limitation:** Chrome DevTools MCP (`DevToolsActivePort` inactive) was unavailable in an earlier check and no local Chromium/Playwright binary is installed, so live rendered screenshots (`375px`–`1920px`) were pending manual owner inspection at that checkpoint at `http://127.0.0.1:5173/login` (or `npm run dev` inside `apps/web`).

---

## 5. Exact candidate publication allowlist

Paths are relative to repository root. M denotes a tracked modification against the approved main SHA. A denotes a new, unstaged file. This inventory excludes the pre-existing macOS Icon artifact and generated output. Publication is on hold.

```text
M  AGENTS.md
M  apps/mobile/app/welcome.tsx
M  apps/mobile/jest.config.cjs
M  apps/mobile/package.json
A  apps/mobile/src/__tests__/brand-wordmark.test.tsx
M  apps/mobile/src/__tests__/tokens.test.ts
A  apps/mobile/src/components/brand-wordmark.tsx
M  apps/mobile/src/components/home-hero.tsx
M  apps/mobile/src/theme/tokens.json
M  apps/web/package.json
A  apps/web/public/assets/sikkim-auth-bg.webp
M  apps/web/src/app/App.test.tsx
M  apps/web/src/app/providers.tsx
M  apps/web/src/app/router.tsx
A  apps/web/src/components/auth/AdminAuthLayout.tsx
A  apps/web/src/components/auth/AdminMfaFlow.tsx
M  apps/web/src/components/auth/AuthForms.test.tsx
M  apps/web/src/components/auth/AuthPageShell.tsx
A  apps/web/src/components/auth/AuthSplitLayout.tsx
M  apps/web/src/components/auth/ForgotPasswordForm.tsx
M  apps/web/src/components/auth/LoginForm.tsx
M  apps/web/src/components/auth/ResetPasswordForm.tsx
A  apps/web/src/components/auth/RouteGuards.tsx
M  apps/web/src/components/auth/SignupForm.tsx
M  apps/web/src/components/auth/VerifyEmailView.tsx
A  apps/web/src/components/brand/BrandWordmark.test.tsx
A  apps/web/src/components/brand/BrandWordmark.tsx
M  apps/web/src/components/navigation/PublicSiteHeader.tsx
M  apps/web/src/components/ui/checkbox.tsx
M  apps/web/src/components/ui/input.tsx
M  apps/web/src/layouts/LayoutFrame.tsx
M  apps/web/src/lib/api-client.ts
A  apps/web/src/lib/auth-api.ts
A  apps/web/src/lib/auth-context.tsx
A  apps/web/src/lib/auth-integration.test.tsx
A  apps/web/src/lib/auth-store.ts
A  apps/web/src/pages/auth/AdminMfaPage.tsx
A  apps/web/src/pages/auth/AuthPages.tsx
M  apps/web/src/pages/public/Welcome.test.tsx
M  apps/web/src/pages/public/Welcome.tsx
M  apps/web/src/styles/globals.css
M  apps/web/src/styles/tokens.css
M  apps/web/tailwind.config.ts
M  docs/Frontend Specification Document.md
M  docs/Operational Readiness Checklist.md
A  docs/T-14 Verification Report.md
M  package-lock.json
```

Review fingerprint for the 44 allowlisted files other than this report is `54131abfe61ec06ee38cdbeec56dff4e83409f45d30b96ed666f069da63cc0ed`. To reproduce it, concatenate each UTF-8 path, one NUL byte and the raw SHA-256 digest of its file bytes in lexical path order, then SHA-256 that stream.

Root `package.json` matches main. `apps/web/src/pages/auth/AuthPages.tsx` is new. The WebP is 89,996 bytes. Both original logo files match main.

---

## 6. Permanent Two-Colour Brand Identity Amendment

- **Wordmark Standard:** `DormioStay` (one continuous word, Playfair Display) split visually into `Dormio` and `Stay`:
  - **Light variant:** `Dormio` `#312E81` (Deep Indigo), `Stay` `#6D4AFF` (Royal Violet).
  - **Dark / photographic variant:** `Dormio` `#FFFFFF` (White), `Stay` `#C4B5FD` (Light Lavender).
- **Authoritative Docs Updated:** `docs/Frontend Specification Document.md` (Section A2 + Welcome row) and `AGENTS.md` (`Brand identity and UI standards`).
- **Centralized Tokens:** `apps/web/src/styles/tokens.css`, `apps/web/tailwind.config.ts`, and `apps/mobile/src/theme/tokens.json` (`apps/mobile/tailwind.config.cjs` consumes `tokens.json`).
- **Reusable Components & Updated Placements:**
  - Web (`apps/web/src/components/brand/BrandWordmark.tsx`): `AuthSplitLayout.tsx` (left scenic dark + right light welcome heading), `PublicSiteHeader.tsx`, `Welcome.tsx`, `AuthPageShell.tsx`, `LayoutFrame.tsx` (light header + dark footer).
  - Mobile (`apps/mobile/src/components/brand-wordmark.tsx`): `home-hero.tsx` (light header) and `welcome.tsx` (light welcome screen).
- **Logo Preserved:** `/assets/dormiostay-logo.png` (Web) and `apps/mobile/assets/dormiostay-logo.png` (Mobile) unchanged.

## 7. Independent approval checkpoint

Remote `git ls-remote origin refs/heads/main`, local HEAD and the cached main ref agreed on `ed45ae6bb8764d95110a12f7de92e7311781536c`. The checkout was on `feat/t14-web-auth-integration` with an empty index. The owner-supplied staging revision is an ancestor. No remote staging check or CI run was requested for this uncommitted revision.

### Original T-14 acceptance

| Criterion                                       | Implementation and observed evidence                                                                                                                                                                                                                                                                                                                                              | Local assessment                                                                                         |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Loading, error, success and rate-limited states | Dedicated React Router pages, React Hook Form/Zod, field errors, password visibility, disabled submit controls, server error mapping and Retry-After. AuthForms and auth-integration exercised validation, success, 401, 403, disabled 404, 429 and unavailable logout.                                                                                                           | Passed for reviewed Web flows using mocks                                                                |
| Fully usable at 360px and by keyboard alone     | Chrome 158 rendered the built SPA with a loopback mock API. Tab reached all visible controls on login (8), signup (14), forgot (5), reset (7), verification (6) and Admin primary (5). No document overflow at 360 CSS pixels. Primary sign-in and TOTP enrollment submitted by keyboard. The local QR and ten recovery codes rendered at 360px. Desktop login checked at 1440px. | Passed for Chromium checks; screen-reader, physical-device and wider visual comparison remain unobserved |
| Navigation changes by role after login          | Real router and provider with mocked fetch. Tenant/owner use distinct guarded preview routes, unverified users go to verification, Admin access requires a matching live Admin check. Welcome actions resolve to signup/login. Role-specific drawer focus tested.                                                                                                                 | Passed locally                                                                                           |

Dependencies remain T-04, T-06, T-07, T-08, T-10, T-11, T-12 and T-13. The owner route exposes a static layout preview. No listing management actions, owner approval assertion or future dashboard was added. T-16 owns approved-owner operations.

### Mandatory findings and disposition

| Severity          | File and symbol                                                    | Evidence and consequence                                                                                                                                                                                                                                                                                                                                                                                                                          | Correction and result                                                                                                                                                                                                                                                                                                         |
| ----------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| High, resolved    | `package-lock.json`, `apps/mobile/package.json`, `apps/mobile/jest.config.cjs` | Main's Mobile manifest pinned 19.3.1 while its lock recorded 19.2.3. The prior candidate removed the workspace-specific 19.2.3 packages and resolved both to root 19.3.1, conflicting with Expo 57.0.33 (`bundledNativeModules.json` expects 19.2.3) and React Native 0.86.3 (`peerDependencies.react: ^19.2.3`). | Owner authorized aligning `apps/mobile/package.json` `react` and `react-dom` to `19.2.3`, updating `apps/mobile/jest.config.cjs` to resolve `react`/`react-dom` via `require.resolve(...)` from the Mobile workspace, and regenerating `package-lock.json` (`+318/-8` lines). Clean `npm ci --fetch-retries=5 --fetch-timeout=60000` succeeded (`added 1177 packages, audited 1186 packages`, exit 0, no `--force`/`--legacy-peer-deps`), resolving `apps/web` to `19.3.1` and `apps/mobile` to `19.2.3`. |
| High, corrected   | `auth-context.tsx`, AuthProvider; `auth-api.ts`, post              | The old identity stayed visible while cookie writes settled. A second tab could submit an overlapping write against shared cookies. A cross-tab refresh with the same user ID could retain a CSRF token from before rotation.                                                                                                                                                                                                                     | Hide previous identity during transition, clear private data, refresh from the server, invalidate on notification, and use a non-queued Web Lock where supported. Controlled delayed-read tests verify account switch, confirmed logout, cache isolation and rejection of the competing write before dispatch.                |
| High, corrected   | `AdminMfaFlow.tsx`, AdminMfaFlow/AdminMfaSteps                     | Recovery codes were hidden by an ID check but retained in component memory across account changes. Returning to the original identity could redisplay them. An external challenge replacement could leave old enrollment material mounted.                                                                                                                                                                                                        | Discard form instances on departure from an authenticated account and on an external transition. Bound display to a confirmed Admin, unregister inactive fields and clear codes on acknowledgement. A regression changes identities twice after regeneration and verifies that password and codes stay cleared.               |
| Medium, corrected | `auth-context.tsx`, loadSession and logout observer                | A first restore with an explicitly expired/revoked session looked like an ordinary guest. Failed logout could suppress the expiration notice.                                                                                                                                                                                                                                                                                                     | Honor explicit server expiry/revocation; suppress the notice for a confirmed logout. Failed logout regression verifies one write, retained workspace and a visible failure. A separate rejected-cookie regression verifies that a successful login response followed by a guest restore shows an unconfirmed sign-in message. |
| Medium, corrected | `Welcome.tsx`, handleGetStarted/handleSignIn                       | Both entry points opened the static /auth preview.                                                                                                                                                                                                                                                                                                                                                                                                | Route to /signup and /login respectively. Two Welcome tests assert distinct destinations.                                                                                                                                                                                                                                     |
| Medium, corrected | `auth-api.ts`, form and user email schemas                         | The generic email validator excluded backend-valid addresses and the public login schema lacked the server's 255-character maximum.                                                                                                                                                                                                                                                                                                               | Reuse the backend field boundary across forms and response validation. The Web login regression also submits a short existing password and checks the precise Web request body, credentials, redirect setting and CSRF header.                                                                                                |
| Medium, corrected | `router.tsx`, action pages; `SignupForm.tsx`, onSubmit             | Same-route navigation could reuse a previous action token. Late signup completion could navigate away from a newer screen.                                                                                                                                                                                                                                                                                                                        | Scope action components to the navigation entry and guard successful signup navigation after unmount. StrictMode regression verifies history scrubbing, zero automatic posts, one explicit token submission and no confirmation after remount.                                                                                |
| Medium, corrected | SignupForm, Checkbox, AuthSplitLayout and email views              | The terms field lacked a registered focus target and error association. Adjacent logo and wordmark repeated the brand name. Verification and recovery copy could imply confirmed mail delivery.                                                                                                                                                                                                                                                   | Associate error and checkbox, hide decorative image text, and qualify email instructions. Browser traversal reached all signup controls; existing validation and generic response tests passed.                                                                                                                               |
| Low, corrected    | Frontend specification, homepage row; report and readiness records | Homepage logotype wording conflicted with A2. Earlier records included an unchanged root manifest and stale test counts.                                                                                                                                                                                                                                                                                                                          | Corrected the branding row and replaced the publication inventory and readiness evidence with the actual paths and results.                                                                                                                                                                                                   |

### Authentication contracts and security evidence

- All paths below use the same-origin `/api/v1` prefix. `GET /auth/csrf` supplies the write header. The existing T-07 client keeps shared bootstrap waiters, generation checks, abort propagation, a 65-second deadline and redirect rejection. No unsafe write is automatically replayed. Seven parameterized tests verify invalidation before JSON parsing on successful login, logout, reset, Admin primary, enable, verify and regeneration. T-07 transport tests are unchanged.
- `POST /auth/signup` submits email, password, public role, full_name and optional phone. A 201 user response advances to email verification. `POST /auth/login` sends email, password and client_type=web. `GET /auth/me` establishes the active identity. Reads bypass browser caches. `POST /auth/logout` is followed by an authoritative read on either outcome. Suspended, malformed and mismatched-role responses fail closed. No remember-me, social login, public Admin signup or Web bearer storage is present.
- `POST /auth/verify-email` sends token and rechecks verification. Resend and forgot each POST an email to their respective routes. `POST /auth/reset-password` sends token and new_password. The page reads the fragment, removes it via replaceState and requires explicit submission. No query fallback or persistent token store. Revalidation preserves a valid unrelated identity and removes a revoked one. Backend action errors are mapped to safe messages. Browser refresh and mocks did not exercise actual mail delivery.
- `POST /auth/admin/login` accepts email/password and receives an expiring enrollment/verification challenge. Setup uses `POST /auth/admin/mfa/setup` with an empty challenge-bound payload or current_password for active-session setup. Enable sends a TOTP code and receives a user plus ten codes. Verify sends a TOTP or recovery code. Regeneration sends current_password and rotates the session. The setup URI is rendered locally with qrcode. Privileged state requires both /me and the same active Admin from `GET /auth/admin/session`. Primary credentials and router state alone grant no Admin access.
- The epoch and aborted-read checks prevent delayed results from restoring the previous identity. Web Locks coordinate cooperating tabs where available, with a per-tab in-flight guard as fallback. BroadcastChannel sends change notifications only. Client-side cancellation cannot retract a server commit or a Set-Cookie header. Backend validation remains authoritative. The local tests do not establish cross-process cookie ordering or backend revocation.
- GuestOnly and RequireAuth withhold protected content during restore. Internal return paths are restricted to concrete application routes, excluding auth loops, backslashes and encoded path variants. The prototype uses a separate context and simulated submissions. Ordinary authentication flows use the real adapter with mocked fetch in tests.
- Branding uses the shared semantic tokens on both platforms. Chrome computed the four approved colours on visible Web wordmarks. Both original logos are intact. Native component tests verify the complete accessible name and both colour variants. Orange in the Welcome marketing headline remains separate from the brand name.

### Verification and remaining gates

Web typecheck and zero-warning ESLint passed after `npm ci`. Vitest passed **163/163 across 15 files**, with 163 distinct file/fully-qualified test identities and zero skips. The production build passed at **594.75 kB / 183.87 kB gzip** for the main JS chunk. Vite retained its size advisory. Admin MFA, Welcome and the prototype remain lazy chunks. The pre-review 142-test run and its build sizes are retained in section 1.

Mobile `config:check` (`development`, `preview`, `production` variants + EAS profiles), typecheck, and zero-warning ESLint passed after `npm ci`. Jest passed **136/136 across 17 suites**, all distinct file/test identities, now resolving `react` and `react-dom` `19.2.3` from `apps/mobile/node_modules` via `require.resolve`. Native iOS simulator smoke test passed on booted `iPhone 18 Pro` (`CF719833-9C7C-4FAB-A04F-357335100CF1`, iOS `27.2`) with `app.dormiostay.mobile.development` and Metro (`4538` modules bundled in `1099ms`): the Welcome screen rendered cleanly with `dormiostay-logo.png` and the two-colour `DormioStay` wordmark (`Dormio` `#312E81`, `Stay` `#6D4AFF`) with zero React-version, invalid-hook-call, or Fabric renderer errors (interactive button/navigation taps on the simulator were not exercised; covered by Jest navigation tests). Physical device and VoiceOver/TalkBack checks remain pending.

React Hook Form, its resolver, Zod and local QR generation are Web runtime dependencies; QR types are development-only. Workspace manifest declarations match the regenerated `package-lock.json`, and clean `npm ci --fetch-retries=5 --fetch-timeout=60000` passed without `--force` or `--legacy-peer-deps` (`apps/web`: React/React DOM `19.3.1`; `apps/mobile`: React/React DOM `19.2.3`). Fresh CI installation on the final PR revision remains pending. No backend suite was rerun.

Browser observations used synthetic requests against a production build during review. The final build also includes the subsequent session-feedback correction. Keyboard automation initially missed the Enter character event. The corrected driver reached both enrollment and the recovery display. No live account, email, MFA secret or session was used. The earlier owner desktop screenshot remains the only owner visual sign-off.

The repository format check and explicit Prettier checks on the report and readiness checklist passed. The full frontend specification already differs from Prettier on main; only the authorized brand section and two amended table cells were edited.

All **31 readiness IDs** are preserved. AUTH-04 and AUTH-09 retain deferred status. AUTH-01/02, AUTH-06/07/08, EMAIL-05 and OPS-02/04/05/06 retain their operational gates. No new migration, grant, infrastructure change, secret or activation is required by the Web code. Public auth and the live email worker remain disabled. The nine unchanged CI enforcers still require 29 unique service identities (T06 PG 7, T07 PG 1, T08 PG 1, T08 Redis 4, T09 PG 3, T10 PG 3, T11 PG 3, T12 PG 4, T13 PG 3). Earlier backend evidence remains 739 passes and 34 expected offline skips. No remote requirement was promoted.

### Post-merge CI, Render deployment, and closure

- **PR #28 Merged:** `fdda18aee311493c6e6b89bd22cc972208490ee8` merged into `main` at **`7852111e00a194dda09ba4cb20fe9ce0a14146d9`** (`feat/t14-web-auth-integration` preserved).
- **Post-Merge CI (`47275933261` on `7852111e00a194dda09ba4cb20fe9ce0a14146d9`):** `api` (`739` passed, `34` expected skips, all 9 enforcement markers / 29 executions passed), `web` (`15/15` files, `163/163` passed), `mobile` (`17/17` suites, `136/136` passed).
- **Render Staging Deployment & Smoke Tests:** `dormiostay-web` (`8277902290` at `7852111e00a194dda09ba4cb20fe9ce0a14146d9`) deployed cleanly. Non-mutating smoke tests verified: `https://dormiostay-web.onrender.com/` `200` + security headers (`X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=()`); dedicated routes (`/login`, `/signup`, `/verify-email`, `/forgot-password`, `/reset-password`, `/admin/mfa`) + `/assets/sikkim-auth-bg.webp` + `/assets/dormiostay-logo.png` all `200`; direct & proxied `/healthz` & `/readyz` `200`; unknown API route `404` JSON `NOT_FOUND`; trusted Origin `200` (`Access-Control-Allow-Origin`) vs untrusted Origin `400`; disabled auth endpoints (`/api/v1/auth/csrf`, `login`, `signup`, `admin/login`) all `404`; 5-path `/openapi.json` (`auth_or_admin_paths=[]`). No remote migration, DB grant, public auth activation, or email-worker activation occurred.

**T-14 APPROVED — COMPLETE**
