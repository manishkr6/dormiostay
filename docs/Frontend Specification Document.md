# DormioStay — Frontend Specification Document

_Version 1.1 | November 2026 | Design system + API and integration specification_

**Scope:** PART A — Shared design system; PART B — Web UX (the existing React/Vite specification); PART C — Native mobile UX (Android/iOS with Expo/React Native); PART D — API/integration behaviour. Tenant and Owner use both clients; Admin stays Web-only for v1. Companion documents: PRD, Technical Architecture, Security and Access. T-04 is the completed Web foundation; native requirements are planned for T-04M and later companion tickets, not changes to its acceptance history.

**Verify before coding:** third-party endpoint details below are accurate to the best of current knowledge but providers change them. Check each provider's current documentation when you implement.

---

# PART A — Shared design system

## A1. Design principles

1. **Trust first.** Calm, clean, photography-led. Verification and real information are visually prominent; promotional content is always labelled.
2. **Mobile first.** Most students and many owners use phones. Design the phone layout first, then enlarge.
3. **Premium but approachable.** Warm ivory backgrounds, deep indigo structure, one confident violet for actions, coral as a sparing accent.
4. **One visual system across clients.** Public/Tenant and Owner experiences on Web and Native Mobile share brand and status semantics; the Web-only Admin console keeps its denser controls. Each platform owns its components.
5. **Honest states.** Every screen has designed loading, empty, error and 'offline/waking up' states.

## A2. Colour palette

### Brand colours

| Token                 | Name          | Hex       | Use                                                   |
| --------------------- | ------------- | --------- | ----------------------------------------------------- |
| `--color-primary-900` | Deep Indigo   | `#312E81` | Headers, footer, strong headings, selected navigation |
| `--color-primary-600` | Royal Violet  | `#6D4AFF` | Primary buttons, links, focus accents, active filters |
| `--color-primary-100` | Soft Lavender | `#EDE9FE` | Soft backgrounds, selected chips, hover tints         |
| `--color-bg`          | Warm Ivory    | `#FAF9F6` | Main page background                                  |
| `--color-text`        | Charcoal      | `#171923` | Primary text                                          |
| `--color-text-muted`  | Slate         | `#64748B` | Secondary text, captions, placeholders                |
| `--color-accent`      | Coral         | `#F97360` | Small accents, promos, 'new' tags                     |
| `--color-highlight`   | Amber         | `#F59E0B` | Star ratings, highlights, warning backgrounds         |

### Supporting colours

| Token                   | Hex       | Use                                                        |
| ----------------------- | --------- | ---------------------------------------------------------- |
| `--color-surface`       | `#FFFFFF` | Cards, inputs, modals                                      |
| `--color-surface-muted` | `#F3F1EC` | Table headers, subtle panels                               |
| `--color-border`        | `#E5E2DA` | Dividers, card and input borders                           |
| `--color-border-strong` | `#CFCABD` | Input hover, stronger outlines                             |
| `--color-card-border`   | `#F1F5F9` | Approved subtle card border (slate-100)                    |
| `--color-primary-700`   | `#5538D6` | Primary button pressed state                               |
| `--color-primary-800`   | `#43309F` | Dark violet text on lavender                               |
| `--color-purple`        | `#7C3AED` | Approved vibrant purple accent & "home." headline text     |
| `--color-purple-light`  | `#8B5CF6` | Secondary purple icon/indicator tint                       |
| `--color-pastel-purple` | `#F3F0FF` | Quick filter: Near Campus background                       |
| `--color-pastel-peach`  | `#FFF7ED` | Quick filter: Under ₹8,000 background                      |
| `--color-pastel-pink`   | `#FDF2F8` | Quick filter: Girls PG background                          |
| `--color-pastel-blue`   | `#EFF6FF` | Quick filter: Boys PG background                           |
| `--color-verified`      | `#059669` | Approved Emerald green verified text and badge checkmark   |
| `--color-verified-bg`   | `#ECFDF5` | Approved Emerald mint badge background                     |
| `--color-success`       | `#16865B` | General verified, accepted, saved                          |
| `--color-success-bg`    | `#E4F5EC` | Success banners                                            |
| `--color-warning-text`  | `#92400E` | Warning text (amber is too light for text)                 |
| `--color-warning-bg`    | `#FEF3C7` | Warning banners                                            |
| `--color-error`         | `#DC2626` | Errors, destructive buttons                                |
| `--color-error-bg`      | `#FEE2E2` | Error banners                                              |
| `--color-info`          | `#2563EB` | Information                                                |
| `--color-info-bg`       | `#DBEAFE` | Info banners                                               |

### Brand wordmark & identity standard

- **Official brand name:** `DormioStay` — one continuous word with original capitalization (never split with a space).
- **Two-colour wordmark:** Visually divided into `Dormio` and `Stay` using Playfair Display (`--font-heading` on Web; `PlayfairDisplay_600SemiBold` on Mobile):
  - **Light background variant** (White, Warm Ivory `#FAF9F6`, light headers, light auth panels, light dashboards): `Dormio` in Navy `#1E1B4B` on Web, `Stay` in Royal Violet `#6D4AFF`. Native Mobile keeps `Dormio` in Deep Indigo `#312E81` until its redesign pass.
  - **Dark and photographic background variant** (Deep Indigo `#312E81`, dark footers, dark mobile headers, scenic photographic panels): `Dormio` in White `#FFFFFF`, `Stay` in Light Lavender `#C4B5FD`.
- **Centralized semantic tokens:**
  - Web (`apps/web/src/styles/tokens.css` and `apps/web/tailwind.config.ts`): `--brand-wordmark-dormio-light` (`#1E1B4B`), `--brand-wordmark-stay-light` (`var(--color-primary-600)` / `#6D4AFF`), `--brand-wordmark-dormio-dark` (`var(--color-surface)` / `#FFFFFF`), `--brand-wordmark-stay-dark` (`#C4B5FD`).
  - Native Mobile (`apps/mobile/src/theme/tokens.json` and `apps/mobile/tailwind.config.cjs`): `brandWordmarkDormioLight` (`#312e81`), `brandWordmarkStayLight` (`#6d4aff`), `brandWordmarkDormioDark` (`#ffffff`), `brandWordmarkStayDark` (`#c4b5fd`).
- **Reusable components & accessibility:** Use `BrandWordmark` (`apps/web/src/components/brand/BrandWordmark.tsx` on Web; `apps/mobile/src/components/brand-wordmark.tsx` on Mobile) with `variant="light" | "dark"`. Assistive technologies must read the complete name as `DormioStay`, with sufficient contrast against the surface and without hardcoded alternative colours.
- **Original logo preservation:** Retain `/assets/dormiostay-logo.png` (Web) and `apps/mobile/assets/dormiostay-logo.png` (Mobile); do not redesign or replace the logo image.
- **Applicable placements & plain-text exceptions:** Apply the two-colour wordmark to visible brand wordmarks and branded headings (headers, navigation, welcome screens, auth panels/pages, dashboards, footers). Preserve plain-text `DormioStay` in ordinary sentences/body copy, uniform-contrast button labels, accessibility labels, API contracts, emails, URLs, metadata, repository/database identifiers, logs, and legal text.

### Colour rules

- **Body text** is Charcoal on Ivory or White. **White text** is allowed on Deep Indigo and Royal Violet.
- **Do not put white text on Coral or Amber** (contrast is too low); use Charcoal text on those.
- Amber and Coral are never used for small body text.
- Status is never conveyed by colour alone: always include an icon or label.
- Verify all pairs with a contrast checker; target at least 4.5:1 for normal text and 3:1 for large text and UI borders.
- Dark mode is **out of scope for v1**.

### Web CSS variable and Tailwind setup (existing contract)

```css
:root {
  --color-primary-900: #312e81;
  --color-primary-800: #43309f;
  --color-primary-700: #5538d6;
  --color-primary-600: #6d4aff;
  --color-primary-100: #ede9fe;
  --color-bg: #faf9f6;
  --color-surface: #ffffff;
  --color-surface-muted: #f3f1ec;
  --color-text: #171923;
  --color-text-muted: #64748b;
  --color-border: #e5e2da;
  --color-border-strong: #cfcabd;
  --color-accent: #f97360;
  --color-highlight: #f59e0b;
  --color-success: #16865b;
  --color-error: #dc2626;
  --color-info: #2563eb;
  --radius-sm: 8px;
  --radius-md: 12px;
  --radius-lg: 16px;
  --radius-full: 9999px;
  --shadow-card: 0 1px 2px rgba(23, 25, 35, 0.06), 0 4px 12px rgba(23, 25, 35, 0.06);
  --shadow-pop: 0 8px 30px rgba(23, 25, 35, 0.14);
}
```

Web maps these tokens into `tailwind.config.ts` (`colors.primary`, `colors.ink`, `colors.accent`, etc.). Native Mobile maps the same semantic values into NativeWind/native style tokens. No hard-coded hex values in either platform's components. The completed T-04 `apps/web/src/styles/tokens.css` remains the implementation baseline, including its accessible text-on-tint variants: success `#116644`, error `#B91C1C`, info `#1E40AF`. Preserve the brand/status swatches and test actual foreground/background pairs.

Only token values and other platform-neutral types/schemas/constants/formatters/query keys may gradually move to `packages/shared` when actual reuse exists. Web CSS shadows and native elevation/shadows require platform mappings; Web DOM/Radix/shadcn components are never reused directly in React Native. Do not extract or rewrite completed components just to create a shared package.

## A3. Typography

| Role              | Font                                                                  | Notes                                                                         |
| ----------------- | --------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Headings          | **Playfair Display** (alternative: DM Serif Display), weights 600–700 | Gives the premium editorial feel. Use for page titles, hero, section headings |
| Body and UI       | **Inter**, weights 400, 500, 600                                      | Buttons, forms, tables, navigation, body copy                                 |
| Numbers in tables | Inter with tabular numbers                                            | Prices line up                                                                |

On Web, load via Google Fonts or self-hosted `@font-face` (in `public/fonts/` or `<link>` in `index.html`), with `font-display: swap` to avoid layout shift, and a fallback stack (Georgia, serif / system-ui, sans-serif).

| Style          | Mobile size / line height | Desktop size / line height | Font              |
| -------------- | ------------------------- | -------------------------- | ----------------- |
| Display (hero) | 34 / 40                   | 56 / 64                    | Playfair 700      |
| H1             | 28 / 36                   | 40 / 48                    | Playfair 700      |
| H2             | 24 / 32                   | 30 / 38                    | Playfair 600      |
| H3             | 20 / 28                   | 22 / 30                    | Inter 600         |
| H4             | 18 / 26                   | 18 / 26                    | Inter 600         |
| Body           | 16 / 24                   | 16 / 26                    | Inter 400         |
| Small          | 14 / 20                   | 14 / 20                    | Inter 400/500     |
| Caption        | 12 / 16                   | 12 / 16                    | Inter 500, slate  |
| Button         | 15 / 20                   | 15 / 20                    | Inter 600         |
| Price          | 20 / 28                   | 24 / 32                    | Inter 700, indigo |

On Web, body text is never smaller than 16px on phone inputs (prevents browser zoom). Native Mobile loads licensed Playfair Display and Inter assets through Expo font handling with a system fallback, uses equivalent hierarchy in native logical units and permits OS text scaling; do not assume a Google Fonts CSS link works natively. Maximum reading line length about 70 characters. Admin tables may use 14px.

## A4. Spacing, layout and responsiveness

The values below preserve the Web layout specification. Native Mobile applies the same spacing/radius hierarchy in logical units, with device safe areas and adaptive widths as specified in Part C; Web breakpoints and DOM effects are not a native implementation.

- **Spacing scale (4px base):** 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80. Page sections use 48 (mobile) to 80 (desktop) vertical spacing; card padding 16 (mobile) to 20 (desktop).
- **Breakpoints:** mobile up to 639px; tablet 640–1023px; desktop 1024–1439px; wide 1440px and up.
- **Containers:** public site max width 1200px, centred, side padding 16 (mobile) / 24 (tablet) / 32 (desktop). Admin console is fluid with a fixed sidebar (260px).
- **Grid:** 4 columns on mobile, 8 on tablet, 12 on desktop, 24px gutters on desktop and 16px on mobile.
- **Property grid:** 1 column mobile, 2 tablet, 3 desktop (4 on wide with filters collapsed).
- **Touch targets:** at least 44 × 44px for all tappable items; 8px minimum gap between them.
- **Corner radius:** inputs and buttons 12px, cards 16px, chips and avatars full-round, modals 20px top corners on mobile.
- **Elevation:** cards use `--shadow-card`; popovers and modals use `--shadow-pop`; avoid heavy shadows.
- **Motion:** 150–250ms ease-out for hover, expand and sheet transitions. Respect `prefers-reduced-motion` by removing movement.
- **Icons:** Lucide icons, 20px default, 1.75px stroke, always paired with text for important actions.
- **Imagery:** property cards use 4:3 photos; hero and gallery 16:9; always include alt text and a blurred placeholder while loading.

# PART B — Web UX

This part retains the existing responsive React 19 + Vite + TypeScript + Tailwind CSS UI, React Router layouts, Radix/shadcn conventions and T-04 API client. “Mobile” within Part B means a small-screen Web layout, not React Native. No native Admin counterpart is planned.

## B1. Component specifications

### Buttons

| Variant              | Look                                                                                           | Use                                         |
| -------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------- |
| **Primary**          | Royal Violet fill, white text, 48px tall (mobile), radius 12, hover Violet 700, pressed darker | One per view: Search, Request Visit, Submit |
| **Secondary**        | White fill, 1px Indigo border, indigo text                                                     | Alternative actions                         |
| **Tertiary / ghost** | No border, violet text, lavender hover                                                         | Low-emphasis, 'Cancel'                      |
| **Destructive**      | Red fill, white text                                                                           | Suspend, Reject (always with confirmation)  |
| **Accent**           | Coral fill, Charcoal text                                                                      | Rare promos only                            |
| **Icon button**      | 44px square, transparent, lavender hover                                                       | Save (heart), close                         |

States for all: default, hover, pressed, focus (2px violet outline with 2px offset), disabled (50% opacity, no hover), loading (spinner replaces label, width unchanged, disabled). Sizes: small visual height 36px (admin tables only, retaining the completed T-04 minimum 44px interactive area), medium 44px, large 52px (hero CTA).

### Inputs and form controls

- Height 48px, radius 12, 1px border `--color-border`, white fill, 16px text, slate placeholder.
- Always a visible label above the field (never placeholder-only). Optional helper text below in slate; error text in red with an alert icon beneath the field.
- States: default, hover (stronger border), focus (2px violet ring), error (red border and message), disabled (muted fill), success (subtle green check where useful).
- Variants: text, email, password (show/hide toggle), phone (+91 prefix), number/currency (₹ prefix), textarea (min 4 rows, character counter), select, multi-select chips (amenities), checkbox, radio cards (room sharing type), switch, date and time picker, slider (budget with min/max thumbs), file upload dropzone (drag area, preview, remove, progress bar).
- Validate on blur and on submit; summarise errors at the top of long forms and move focus to the first error.

### Cards

| Card                          | Structure                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **PropertyCard**              | 4:3 cover image with heart (save) top right; badges top left (Verified, Featured/Sponsored if applicable); below: name (H4, 1 line), area and distance ('1.2 km from ICFAI, straight-line'), amenity icons (max 4 + '+3'), room line ('From ₹4,500 / month'), availability tag ('3 beds left' / 'Currently full'), 'Updated 2 days ago' in caption. Whole card is a link. |
| **StatCard** (dashboards)     | Label, big number, small trend note, icon in lavender circle                                                                                                                                                                                                                                                                                                              |
| **RoomConfigCard**            | Sharing type, rent (INTEGER rupees, not NUMERIC), deposit (INTEGER rupees, not NUMERIC), beds available, extra charges, select/request button                                                                                                                                                                                                                             |
| **VisitCard**                 | Property thumbnail, date/time in IST, status badge, actions by status and role (see "Visit screens on the Web client (T-30)"). On Web the thumbnail is a branded placeholder, because visit answers carry no photo |
| **ListingStatusCard** (owner) | Status badge, last updated, next required action                                                                                                                                                                                                                                                                                                                          |

Cards: white, radius 16, 1px border, `--shadow-card`; hover lifts slightly on desktop. Skeleton card matches the final layout.

### Badges and chips

- **Verified** (green check icon + text, success colours): only for listings that passed admin verification; tooltip explains the standard. Never appears on unverified listings.
- **Featured / Sponsored** (amber outline with label): always visible when paid or promoted.
- Status badges: Pending (amber), Approved/Accepted/Confirmed (green), Rejected/Cancelled (red), Changes requested (blue), Draft (grey).
- Filter chips: visual height 36–40px with at least 44px interactive area, radius full, lavender fill when selected with check icon.

### Modal, drawer and bottom sheet

- **Modal (desktop):** centred, max width 520px (forms 640px), radius 20, dim overlay, focus trapped, Esc and close button dismiss. Title, body, footer actions (primary right).
- **Bottom sheet (mobile):** slides from bottom, grab handle, max height 90vh, scrolls inside, sticky action bar. Used for filters, visit request, sort, confirmations.
- **Detail drawer (admin):** right side, 480–640px, for reviewing a host or listing without leaving the table.
- **Confirmation dialog:** required for destructive actions; states exactly what will happen; destructive button names the action ('Suspend listing'). Admin actions that need a reason include a required reason box.

### Navigation

- **Public header:** logo, Explore PGs, Locations, How it works, For owners, Help; right side Login / Sign up (or avatar menu). Collapses to a hamburger drawer on mobile. Sticky with subtle shadow on scroll.
- **Mobile bottom bar (logged-in tenants):** Explore, Saved, Visits, Messages, Profile.
- **Owner dashboard (approved Owners):** left sidebar on desktop, bottom bar on mobile (Overview, Properties, Visits, Availability, Account).
- **Owner before approval:** no navigation. See "Owner onboarding lock" below.
- **Admin console:** fixed left sidebar (Dashboard, Hosts, Listings, Reports, Locations, Content, Settings, Audit log), top bar with search and profile. **As implemented (T-33):** Dashboard, Hosts, Listings, Reports, Locations, Email status and Audit log, with the Admin's email and Sign out in the top bar. Content, Settings and search are added when they exist.
- Policy and help pages (T-44): `/terms`, `/privacy`, `/guidelines`, `/verification`, `/faq`, `/contact` and `/about`. All text comes from the shared `apps/legal-content.ts`, and drafts show "pending legal review".
- Footer: indigo background, links to About, Contact, Help, Terms, Privacy, Community and Listing guidelines, dormiostay@gmail.com, map attribution note where relevant.

### Owner onboarding lock (Web and native Mobile)

An Owner whose email is verified and whose account is active stays on the host application (`/owner/application`) until `owner_application_status` is `approved`. This is client navigation only: it grants nothing, and every screen and API route keeps its own approval check.

| State | What the Owner sees |
| --- | --- |
| `null` or `not_available` | Locked; the form shows "Not started" |
| `draft` | Locked; "Draft" |
| `submitted` | Locked; "Submitted for review", form read-only |
| `needs_info`, `rejected` | Locked; status and reviewer feedback, form editable for resubmission |
| `approved` | Full Owner workspace and public pages |
| Status still loading | "Checking your host approval"; no redirect yet, so an approved Owner never sees the form flash |
| Status cannot be loaded | Error with Retry and Sign out; nothing opens on a guess |

- **Locked screen.** Only the DormioStay logo, Sign out, the application, **Check approval status**, policy links and the support email. There is no sidebar, tab bar, Home, Search or notification bell. On Web the logo leads to the application; on Mobile it is not a link.
- **Redirects.** Every other route, public pages included, is replaced by the application. Policy and help pages (T-44), email verification and password recovery stay reachable, as does native sign-in.
- **Unlocking.** Check approval status reads the status again and opens the workspace without a new sign-in. If approval is withdrawn, the lock returns when the client next reads the status.
- **Android Back** on the locked screen leaves the app without confirmation.
- **Not covered.** Guests, Tenants and Admins are never locked. An unverified Owner is sent from Owner pages to email verification and can still browse public pages.

**After email verification.** Confirming the link always needs a button press and never signs anyone in. The next step depends on the session on that device:

| Session | Next step |
| --- | --- |
| The signed-in account became verified | Owner: "Continue to host application". Tenant: "Find a stay" (Web `/search`, Mobile `/tenant`) |
| Another account, or one already verified, is signed in | "This link may belong to another account", the signed-in email and Sign out |
| Nobody is signed in | "Continue to Sign In" |

### Other components

- **Toast:** bottom centre (mobile) / top right (desktop), auto-dismiss after 5 seconds, icon + message, success/info/error, errors with a retry action when applicable. Never used as the only error feedback for forms.
- **Tabs and segmented control:** list/map toggle, dashboard tabs.
- **Data table (admin):** sticky header, sortable columns, row selection, pagination (25 rows default), filter bar, status badges, row actions menu, responsive collapse to cards on small screens.
- **Stepper (owner wizard):** 7 steps, progress bar on mobile ('Step 3 of 7'), save draft automatically on each step, back and next buttons sticky at the bottom.
- **Map components:** MapLibre canvas with property price pins (public discovery: white pill, Deep Indigo price, hairline border; hovered pin outlined in indigo; selected pin Royal Violet with white price, raised above nearby pins; violet focus ring), Deep Indigo cluster circles with actual counts, compact popup mini-card, one attribution area bottom right, 'Search this area' button (white pill), draggable pin for owners.
- **Photo gallery:** one large image with a 4-photo grid on desktop; swipeable carousel with count on mobile; full-screen lightbox.
- **Skeletons, empty and error states:** every list has a skeleton while loading, an illustrated empty state with a next action ('No PGs match. Try a nearby area.'), and an error state with a Retry button.
- **Waking-up banner:** shown when the API takes more than 4 seconds: 'Waking things up… this can take up to a minute.'

## B2. Key screen layouts

| Screen               | Layout notes                                                                                                                                                                                                                                                                                                                                                                                                      |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Welcome Screen (Approved V7 Design)** | **Brand Emblem & Wordmark:** Centered circular mountain-house logo emblem (`dormiostay-logo.png`), permanent two-colour `DormioStay` wordmark (`Dormio` in Navy `#1E1B4B` on Web and Deep Indigo `#312E81` on native Mobile until its redesign pass, `Stay` in Royal Violet `#6D4AFF` on light surfaces), hairline divider with "PGs • Hostels • Co-living". <br>**Ambient Waves:** Layered organic SVG lavender wave (`#EDE9FE`, `#DDD6FE`) flowing from the top-left behind the logo header, and layered lavender waves spanning across the bottom behind the Sign-In link. <br>**Hero Typography:** *"Find your perfect stay."* with warm orange `stay.`, curved orange SVG smile underline, and 3 radiant sparks. Centered supporting copy. <br>**Scenic Hero Section:** High-resolution Himalayan Sikkim artwork (`welcome-hero.png`, MD5: `99cc8ac7fbd2e5df7d909e209f4944ca`) featuring Kanchenjunga snow peaks, colorful prayer flags, green hills, Gangtok accommodation building with "PG • Hostel • Co-living" sign, and cozy terrace with student character (preserving user's recognizable facial appearance from reference photo), coffee mug, phone, and `📍 Gangtok, Sikkim` location pill. Rendered **full-bleed edge-to-edge (100% viewport width, zero card borders or horizontal padding)** with soft top sky feathering into the lavender header and organic curved transparent wave cutout at the bottom blending into the action container. <br>**Actions & Navigation:** Vibrant royal purple "Get Started →" pill button (routes to signup), white "🔍 Explore Stays" pill button with purple border (persists `hasSeenWelcome=true` session state and routes to Explore homepage `/` on both mobile and web), and "Already have an account? Sign In" link. <br>**Launch & Guest Behavior:** Shown on every fresh/cold application launch via `hasSeenWelcome` and `isWelcomeReady`; tapping "Explore Stays" allows uninterrupted guest browsing for that active session across all tabs (`Saved`, `Visits`, `Notifications`, `Profile`) without redirect loops. Unauthenticated guests freely explore listings; protected actions trigger an accessible `AuthGateModal`. <br>**Platform Adaptation & Web Routes:** Responsive two-column split on desktop (lg:grid), centered vertical mobile-first card flow on mobile web, and native React Native implementation on Android & iOS. On web, registered as `/welcome`, with Explore Stays opening the public homepage (`/`), while preserving the dedicated responsive `/prototype` developer showcase. <br>**Development Auth Limitations:** Backend authentication endpoints remain disabled (`auth_endpoints_enabled=False`) on the FastAPI service; auth links route to simulated/placeholder authentication for layout verification. |
| **Homepage (Approved V6 Design)** | **PublicSiteHeader:** two-colour DormioStay wordmark per section A2, purple house logo, "PGs • Hostels • Co-living" subtitle, `📍 Gangtok, Sikkim ⌄` location selector, and auth/action buttons. <br>**Split Hero (`HomepageHero`):** Left-side typography *"Find a place that feels like **home.**"* with `#7C3AED` purple highlight & curved SVG smile underline, subtitle, rounded search bar, and 4 pastel quick filter shortcut cards (*Near Campus*, *Under ₹8,000*, *Girls PG*, *Boys PG*). Right-side blended Himalayan mountain photography with soft gradient mask. <br>**Featured Stay Showcase (`FeaturedStaySection`):** High-impact card (`Mountain View Residency`, `₹8,500 / month`, `✓ Verified`, `★ Editor's Pick`, white circular heart & arrow buttons). <br>**Stay Categories (`StayCategoriesSection`):** *"Explore your kind of stay"* 4 photo cards with pastel footers (*Boys PG*, *Girls PG*, *Co-living*, *Hostels*). <br>**Handpicked Properties (`HandpickedSection`):** *"Handpicked for you"* grid of verified student stays (`Alpine Nest PG`). <br>**The DormioStay Promise (`TrustSafetySection`):** 3-pillar trust and safety guarantee. |
| **Search results**   | Desktop: filters left or top, list left, map right (60/40). Mobile: list first, floating 'Map' button, filters in a bottom sheet, active filters as removable chips.                                                                                                                                                                                                                                              |
| **Property page**    | Client-side rendered via React Router with dynamic document title and JSON-LD structured data. Gallery, title and badges, sticky booking card on desktop (rent range, Request visit, Save); sticky bottom 'Request visit' bar on mobile. Sections: rooms and pricing, amenities, house rules, location map, how far from selected institution, report this listing, share button (copies the share-preview link). <br>**T-27 Web implementation:** canonical route `/property/:slug` (legacy `/properties/:slug` redirects and keeps its query). Desktop: featured photo with a vertical rail of up to four thumbnails (selected state, `+N` overflow), a **View photos** pill with the real photo count, and a floating info card (badges, name, locality, monthly rent or range, availability and freshness, Request a visit, Share) that overlaps the gallery's lower right without covering its controls and then stays sticky under the header; section tabs (Overview, Rooms, Amenities, House rules, Location) stay sticky and move focus to the section heading. Mobile: edge-to-edge scroll-snap carousel with a position counter, a summary under the photos (not a shrunken card), room cards instead of the table below 640 px, and a sticky bottom bar (rent and Request a visit) that respects the safe area and ends before the footer. Full-screen lightbox on the shared `Modal` (`variant="lightbox"`): previous/next, arrow keys, swipe, Escape, image descriptions, position and count, focus returned to the opening control. No booking, payment, offers, ratings, reviews, urgency or Save control on the page; Request a visit and Report are auth-gated for guests; T-30 and T-32 replaced their original "coming soon" notices with the visit and report dialogs. Share copies the canonical `/property/:slug` URL (or uses `navigator.share`) with a manual-copy fallback; the rich share-preview route remains T-54. Missing photos, rooms, amenities, rules or location are stated honestly; the location map (T-26 canvas, lazy) shows only public coordinates with an exact/approximate indicator and a text alternative; distance is the API's straight-line value for a campus the visitor chooses (no default). <br>**Owners** see neither Save nor Request a visit, on Web or Mobile, because both are for Tenants; the rent and Share stay. |
| **Tenant dashboard** | Overview cards, saved list, visits timeline, notifications.                                                                                                                                                                                                                                                                                                                                                       |
| **Owner wizard**     | One step per screen, large touch inputs, auto-saved draft, preview step mirrors the public property page.                                                                                                                                                                                                                                                                                                         |
| **Owner dashboard**  | Stat cards, 'needs attention' list (pending visit requests, outdated availability, changes requested), property status cards. <br>**T-23 Web implementation:** `/owner` (`OwnerDashboardPage`) and `/owner/availability` share `GET /api/v1/owner/dashboard` and `PATCH /api/v1/owner/rooms/{room_id}/availability` with `expected_updated_at` concurrency tokens, two-tap room bed stepper + Save / Confirm still accurate, "Currently full" badge at 0 beds, 14-day/never-updated stale reminders, honest `Enquiries (coming in T-40)` unavailable card, and subtotals for all seven listing statuses. Writes are never queued: offline they are refused with the draft kept, and after an uncertain response or conflict the editor stays locked until an explicit refresh has loaded server state. Outstanding writes, that lock and saved feedback outlive page remounts (for example the focus check of an unchanged session); only a read started after the write settled may unlock the room. Saved feedback is announced through one persistent live region. A 401/403 on either the page read or the selected-listing read hides all listings and controls at once, drops the cached reads, and re-checks approval or the session once, without automatic retries of the refused read; transient errors keep the last loaded listings. Attention links open the listing with `?property=<id>`, on the current page or through `property_id` when it is paginated elsewhere. Late responses are ignored once the authorization generation that started them has ended (sign-out, approval or account-status change, an access refusal, another tab's session change, or re-login to the same account). |
| **Admin dashboard**  | Counts of pending hosts, pending listings, open reports; queues first, charts second. <br>**T-33 Web implementation:** `/admin` shows six live counts and the 10 latest audit entries. Each queue card links to its filtered queue. Live listings links to the Approved queue and says that the queue can be longer. Visits this week is labelled Mon–Sun (IST) and has no link, because there is no Admin visit queue. There are no charts. |

## B3. Accessibility and quality rules

- Keyboard reachable everywhere; visible focus ring; logical tab order; skip-to-content link.
- Modals and drawers trap focus and return it on close. Menus and tabs follow standard arrow-key behaviour (Radix provides this).
- Every image has meaningful alt text; decorative icons are hidden from screen readers.
- Form errors are announced; colour is never the only cue.
- Text can be enlarged to 200% without breaking layouts.
- Performance targets: Largest Contentful Paint under 2.5s on a mid-range phone over 4G for search and property pages; lazy-load images and the map; paginate results at 12 per page.
- Copy tone: plain, friendly, specific. Rupee amounts as '₹6,000 / month'; dates as '14 Nov, 6:00 pm IST'.

---

# PART C — Native mobile UX

## C1. Platform and navigation model

Native Mobile is a separate React Native + Expo + TypeScript app using Expo Router, NativeWind, TanStack Query, React Hook Form, Zod, Expo SecureStore, Lucide React Native, Expo Image and Sentry React Native. Add Expo Notifications with notification features and use EAS Build for Android/iOS builds when required. Preserve the shared brand, typography, spacing, radii, success/warning/error/info meanings and business rules; do not introduce a second visual brand or a WebView wrapper.

| Audience / shell | Navigation                                                           | Scope                                                                                                                                                    |
| ---------------- | -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Public           | Native stack: Explore/discovery → results → property details         | Browse, filter and share without login; guest gated actions offer sign-in and a safe return destination                                                  |
| Auth             | Native stack for Tenant/Owner signup, login, verification and reset  | No native Admin login/MFA or role escalation                                                                                                             |
| Tenant           | Bottom tabs: **Explore, Saved, Visits, Notifications, Profile**      | Search/detail and visit subflows push onto the relevant stack; badge counts are announced accessibly                                                     |
| Owner            | Bottom tabs: **Overview, Properties, Visits, Availability, Account** | Locked to the host application, without tabs, until approved (B1, "Owner onboarding lock"); then property wizard/management and uploads after applicable permission checks; inbox reachable from Overview and Account |
| Admin            | **Web-only control centre**                                          | Host review, listing moderation, reports investigation, content management, audit log and platform settings have no native screens                       |

Use labelled bottom tabs, one stack per journey and a clear header/back affordance. Preserve scroll/filter state on returning from details; do not put credentials, private messages or full documents in route parameters. Tabs and headers respect safe-area insets. T-04M builds navigation shells and a development component showcase with mock state; real screens and access guards belong to feature tickets. Hiding tabs never replaces backend permissions.

## C2. Layout, input and platform behaviour

- **Safe areas:** use an Expo-compatible safe-area provider; account for notches, status/navigation bars and the home indicator. Sticky CTAs, tab bars, toast and sheet footers include bottom insets; scroll padding keeps the final row visible.
- **Adaptive layout:** phone-first single-column content with shared 16-unit gutters, wider constrained content on tablets and landscape. Use measured available width rather than copying Web media queries. Scalable text can expand cards, labels and buttons without clipping.
- **Android back:** hardware/software/system Back dismisses the keyboard or active sheet/dialog first, then pops the current route; at the root, respect platform exit/background behaviour. Unsaved work gets a save/discard/cancel choice, not an accidental loss or a trapped navigation loop.
- **iOS swipe-back:** preserve native edge-swipe and header-back behaviour. Gallery/sheet gestures must not steal the screen-edge gesture. Guard unsaved work consistently with explicit back actions and provide a visible button alternative.
- **Keyboard avoidance:** forms scroll the focused field and error into view; use appropriate email/phone/numeric keyboard and next/done actions. Do not obscure inputs or submit controls with sticky UI. Password managers and paste work; show/hide keeps the cursor and accessible label correct. No sensitive input logging.
- **Bottom sheets:** snap/scroll within safe bounds, keep keyboard-aware action areas, label the sheet and provide a close button plus a non-gesture alternative. Move accessibility focus inside and restore it to the trigger or destination after dismissal; route navigation must not restore focus to a stale trigger.
- **Refresh/loading/network:** pull-to-refresh on lists with an accessible Refresh action; distinguish initial skeleton, refresh indicator, empty result and error. Preserve filter state on failure. Network status is advisory; show offline/retry messaging after actual failures, cancel irrelevant reads, avoid duplicate mutations, and never queue offline writes or silently report an unsaved draft as saved.
- **Touch feedback:** native pressed opacity/ripple or token-based background changes without shifting layout. Expose disabled/loading semantics and prevent duplicate submissions. Hover is optional for pointer devices; no action depends on hover.
- **Images and uploads:** Expo Image placeholders and appropriate public image sizes; accessible photo descriptions, pagination/virtualized lists and lazy maps. Use the system photo/document picker at the moment of upload with a clear purpose explanation and per-file progress/retry. Signed URLs come from FastAPI; private document previews are short-lived and never part of a persistent image cache.

## C3. Base native UI kit

All controls use shared tokens, native primitives and appropriate accessibility roles/states. Common states: default, pressed, focus where supported, disabled, loading, error and success where applicable. Form controls keep visible labels, helper/error/success descriptions and the user's input after errors. There are no DOM inputs, CSS-only focus traps or Radix primitives inside the native kit.

| Component       | Native specification                                                                                                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Button**      | Primary, secondary, ghost, destructive, accent and icon variants matching Web semantics; stable width while loading, named action and native pressed feedback. Destructive actions require confirmation. |
| **Input**       | Labelled TextInput, suitable input mode/autofill, helper text, error/success text, secure password entry with show/hide; no placeholder-only labels.                                                     |
| **Textarea**    | Multiline TextInput, comfortable minimum height, character counter, keyboard-aware scrolling; default/error/disabled/success examples in the showcase.                                                   |
| **Select**      | Accessible native picker or selection sheet with selected value, search where useful, cancel/confirm and visible error/success descriptions; no HTML select.                                             |
| **Checkbox**    | Pressable labelled row with checkbox role/checked state and a large combined hit area; clear checked, unchecked and disabled states.                                                                     |
| **Switch**      | Native switch with label, current value and disabled state exposed; reserve for immediate binary settings, not final form submission.                                                                    |
| **Card**        | Property/room/visit/status/stat structures match Web data hierarchy; native layout and press semantics, separate save action without nested gesture conflicts.                                           |
| **Badge**       | Same status labels, icons and colours; never colour alone; static badges are not announced as buttons.                                                                                                   |
| **Modal**       | Native accessible dialog with title, safe-area/keyboard handling, contained screen-reader focus and explicit close/cancel; Android Back and focus restoration tested.                                    |
| **BottomSheet** | Filters, sort and confirmations; safe-area action bar, accessible title/close, scrollable content and non-swipe alternatives.                                                                            |
| **Toast**       | Nonblocking success/info/error feedback above keyboard/tab bar as appropriate; polite announcement, dismiss/retry action; never the only form error feedback.                                            |
| **Skeleton**    | Stable final-content geometry, hidden decorative placeholders and one loading announcement; disable shimmer with reduced motion.                                                                         |
| **EmptyState**  | Specific reason and useful next action, such as widening filters or exploring listings; no fake results.                                                                                                 |
| **ErrorState**  | Safe message, retry where safe and request reference when available; distinguish offline, unavailable, forbidden and session expiry without leaking hidden data.                                         |
| **Tabs**        | Accessible selected state and labelled touch targets; horizontal content tabs/segmented List–Map control, separate from bottom navigation.                                                               |

### C3.1 Approved Native Mobile Homepage Component Hierarchy (V6 Design)

The native mobile home experience (`apps/mobile/app/index.tsx`) implements the approved design standard with strict one-screen density above the fold:

1. **HomeHero (`apps/mobile/src/components/home-hero.tsx`):**
   - Brand Top Bar: Purple house logo, bold "DormioStay", subtitle "PGs • Hostels • Co-living", unread notifications bell with red badge dot, and user profile icon.
   - Location Selector Pill: Interactive chip (`📍 Gangtok, Sikkim ⌄`) with ChevronDown.
   - Headline: *"Find a place that feels like **home.**"* with "home." in vibrant purple (`#7C3AED`) and curved SVG smile underline.
   - Subtitle: *"Discover verified PGs, hostels and student stays near your campus."*
   - Blended Himalayan mountain landscape photography with soft gradient mask.
   - Rounded Search Bar: `Where do you want to stay?` with Search icon and filter sliders button.
2. **QuickFilterCards (`apps/mobile/src/components/quick-filter-cards.tsx`):**
   - 4 pastel cards with centered white icon circles:
     - *Near Campus* (`#F3F0FF`, graduation cap)
     - *Under ₹8,000* (`#FFF7ED`, wallet)
     - *Girls PG* (`#FDF2F8`, woman avatar)
     - *Boys PG* (`#EFF6FF`, man avatar)
3. **FeaturedStayCard (`apps/mobile/src/components/featured-stay-card.tsx`):**
   - Section header *"Featured Stay"* with *"See all →"* link.
   - Image-led card (`Mountain View Residency`, `📍 Tadong, Gangtok`, `₹8,500 / month`).
   - Badges: `★ Editor's Pick` (purple) and `✓ Verified` (mint pill).
   - Floating white circular heart button (save) and white circular right-arrow button (view details).
   - 3-dot pagination indicator with active elongated purple pill.
4. **StayCategoriesSection (`apps/mobile/src/components/stay-categories-section.tsx`):**
   - Section header *"Explore your kind of stay"*.
   - 4 cards with photography and pastel footer labels (*Boys PG*, *Girls PG*, *Co-living*, *Hostels*).
5. **HandpickedSection (`apps/mobile/src/components/handpicked-section.tsx`):**
   - Section header *"Handpicked for you"* with *"See all →"* link.
   - Horizontal compact cards (`Alpine Nest PG`, `₹7,500 / month`, `✓ Verified`, Wi-Fi, Furnished, Meals chips).
6. **BottomTabBar (`apps/mobile/src/components/bottom-tab-bar.tsx`):**
   - Persistent 5-tab bar: `Explore`, `Saved`, `Visits`, `Notifications`, `Profile`.
   - Safe-area bottom insets (`Math.max(insets.bottom, 12)`).
   - Accessible roles, active purple highlight, and unread notification badge dot.

## C4. Native accessibility and quality

Minimum targets are **44 × 44pt on iOS and 48 × 48dp on Android**, satisfying the 44-or-greater baseline in native logical units; expand the hit area of small icons without overlapping neighbours. Retain the shared 8-unit target gap where practical. Support external keyboards with visible focus where the platform provides it; screen-reader semantics do not depend on a Web focus ring.

Test VoiceOver and TalkBack names, roles, values, selected/disabled states, sensible reading order, focus after navigation and announcements of validation errors. Hide decorative icons, describe meaningful photos, and pair status colours with text/icons. Move to an error summary/first invalid field on submit. Labels may wrap under large system text; do not clamp accessibility font scaling to fit a design. Maintain 4.5:1 normal text and 3:1 large text/meaningful UI contrast, using T-04 accessible text variants as needed.

Respect native reduced-motion preferences: remove nonessential movement/shimmer, retain immediate state feedback and do not make content depend on animation. Verify small phones, tablets/landscape, safe areas, keyboard open/closed, text enlargement, slow/offline/resumed connections and denied permissions on Android/iOS. Native responsiveness is evaluated on development/release builds and real journeys, not a Web Lighthouse score. Keep private app-switcher previews obscured as specified in Security section 2.2.2.

## C5. Sharing, links and notification permission UX

Share a property's canonical HTTPS link through the native share sheet; use the rich share-preview route when T-54 is available, without making Should-have previews a dependency for basic sharing. Verified Android App Links / iOS Universal Links open approved route patterns; Web remains the fallback when the app is absent. Unknown/unavailable listings show a safe not-found state. Validate route parameters, return destinations and session/role access; a link never confers permission. Verification/reset action tokens are single-use and never become session tokens or telemetry. See [Expo linking](https://docs.expo.dev/linking/overview/).

**T-27M property links and sharing.** Native details live at the internal route `/properties/:slug`. Incoming canonical `https://<approved host>/property/:slug` links, legacy `/properties/:slug` links and the variant's custom scheme are accepted only with a strictly valid slug (lowercase letters, digits and inner hyphens, at most 120 characters) and at most one canonical `institution_id` UUID. Any other, repeated or encoded parameter, a fragment, port, credentials, a foreign host or `preview=true` sends the user to the safe home route. Share uses the React Native share sheet with the canonical URL `https://<first approved host for the build variant>/property/:slug`, the per-variant allowlist that also registers app links, so no separate origin setting exists. It is offered only while the listing is publicly visible. Guests who start a gated action (Request a visit, Report) return after sign-in to the validated property route; the screen re-fetches visibility for the new viewer and never resumes the action. The mock `/property-preview` route is retired.

Notifications use the shared FastAPI inbox. Ask for push permission contextually after explaining its benefit, such as after a visit request, rather than blocking first launch. Provide “Not now”; denial keeps the inbox and email usable and exposes an OS-settings link without repeated prompts. If optional push delivery is enabled in a future release, use Expo Notifications for permission requests and delivery registration. Neither T-04M nor T-31M registers push tokens or sends push notifications. Use generic lock-screen text, remove registrations on account change/logout, and refetch authorised details after a notification tap. Provider acceptance is not delivery or reading. [Expo push overview](https://docs.expo.dev/push-notifications/overview/)

**T-31M native notification inbox (as implemented).** Native Mobile reuses the shared `/api/v1/notifications`, `/notifications/unread-count`, `/notifications/{id}/read`, and `/notifications/read-all` contract (`X-Client-Type: native` + `Authorization: Bearer`) for active `tenant` and `owner` accounts (guest and admin accounts fire zero notification requests; active unverified tenants may access `/tenant/notifications` per D2, matching `/tenant/saved` and `/tenant/visits`). `NotificationsProvider` syncs on mount, `AppState` `'active'` transitions, and a 60-second foreground-only poll, clearing state synchronously on logout/account switch/role change/auth denial. Optional `expo-notifications` push permission and remote delivery registration remain deferred/disabled/not shipped per D1 while preserving the contextual permission and token-cleanup requirements above for future activation.

**T-32M native reporting (as implemented; merged in PR #66, `753edf2`).** Native Mobile reuses `POST /reports` and `GET /reports` (`X-Client-Type: native` + `Authorization: Bearer`) with the reasons, labels and status names of the Web client. "Report this listing" on the property screen and "Report this user" on every visit card, whatever its status, open one sheet. Guests are asked to sign in, and Admins send no report requests. The sheet counts trimmed characters (10–1,000). It keeps its text while the same session is rechecked, and clears it on logout, account switch, role change, or an authorization denial. After a timeout or lost response it says the outcome is unconfirmed and that sending again is safe. "My reports" (`/tenant/reports`, `/owner/reports`) shows only the caller's target label, reason, status and dates. It opens from the Tenant profile, Owner account, Owner Overview access notice, the sheet and report-outcome notifications. Any active Tenant or Owner may open their own route, verified or not and approved or not; every other Owner route keeps its checks. Deep links and notification links accept only the exact path for the signed-in role.

**T-44M native policy and help pages (as implemented).** All text comes from `apps/legal-content.ts`, which Web shows too, so one version always means one text.

- Signup opens each policy, and a list of all seven documents, in a modal. The Close and "Done reading" buttons and Android's back button return to the form with everything still filled in.
- Everywhere else a document is the screen `/legal/[id]`, reached from Welcome, Sign in, Help, the Tenant profile and the Owner account. An unknown id shows "Page not found" with links to all seven. Policy links from outside the app do not open it: Web links stay in the browser.
- The Privacy Policy has one section for the website and one for the mobile app, and both clients show both.
- Contact shows the support address as selectable text and a button that opens the mail app. If none opens, the page says so.
- Policy text has no fixed height or line limit, so it grows with the system font size. Section titles are headings, and links and buttons have names for screen readers.

---

# PART D — API/integration behaviour

## D1. Internal API conventions (Web and Native Mobile to FastAPI)

| Item         | Rule                                                                                                                                                                                                                                                                                                        |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Base path    | Web: same-origin `/api/v1/...` through the existing Vite proxy / Render rewrite. Native Mobile: configured HTTPS API origin plus `/api/v1/...`, using the same endpoints and response shapes.                                                                                                               |
| Format       | JSON, UTF-8, ISO 8601 UTC timestamps (display in IST)                                                                                                                                                                                                                                                       |
| Auth         | Web: opaque session cookie (`credentials: 'include'`), HttpOnly, Secure in production, SameSite=Lax. Native Mobile: opaque token persisted only in Expo SecureStore, explicitly sent as `Authorization: Bearer <session_token>`; no cookie auth. PostgreSQL stores SHA-256 hashes only.                     |
| CSRF         | Web writes send `X-CSRF-Token` from `/auth/csrf` and pass Origin checks, including the T-07 anonymous bootstrap. Validated cookie-free native bearer writes do not require browser CSRF; pre-auth native requests follow the explicit JSON/header policy in Security section 2.2. Reject mixed credentials. |
| Pagination   | `?page=1&page_size=12`; response `{items, total, page, page_size}`                                                                                                                                                                                                                                          |
| Success      | 200 / 201 with the object, 204 for no content                                                                                                                                                                                                                                                               |
| Error body   | `{ "error": { "code": "VALIDATION_ERROR", "message": "...", "fields": {"email": "..."}, "request_id": "abc123" } }`                                                                                                                                                                                         |
| Status codes | 400 bad request, 401 not signed in, 403 not allowed, 404 not found or hidden, 409 conflict, 422 validation, 429 rate-limited (with `Retry-After`), 500/503 server                                                                                                                                           |

Both clients preserve the standard `ApiError` shape, field validation, request ID and `Retry-After`, 204 handling, cancellation (including body reading), 65-second default request deadline and four-second waking-up notice from T-04. Do not automatically retry writes; read retry is disabled by default and may be enabled only deliberately with bounds. On 401 clear private state, return to sign-in and preserve only a safe intended route; on 403 explain the role/verification constraint. Never infer a successful mutation from a timeout.

The native API adapter takes relative resource paths against an allowlisted HTTPS base, forbids arbitrary host overrides and rejects cross-origin credential redirects. Signed upload/download URLs use a separate request path with no DormioStay Cookie or Authorization header. Query cache is memory-only for private data and cleared on logout/account change. SecureStore failures fail closed. T-04M tests adapters against mocks only; T-06/T-07 implement real auth and T-14M wires native login/logout.

**Main endpoint groups the clients use:**

| Group   | Examples                                                                                                                                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Auth    | `POST /auth/signup`, `/auth/login`, `/auth/logout`, `/auth/verify-email`, `/auth/forgot-password`, `/auth/reset-password`, `GET /auth/me`                                                                           |
| Profile | Shared own-profile read/update contract defined in T-14P; no role/status/verification changes accepted from clients                                                                                                 |
| Public  | `GET /locations`, `/institutions`, `/amenities`, `/properties` (search), `/properties/{slug}`, `/homepage`                                                                                                          |
| Search  | `GET /properties?location=&institution=&max_rent=&sharing=&gender=&amenities=&sort=&page=`, `POST /search/ai` (body `{query}` → `{filters_applied, results}`)                                                       |
| Tenant  | `GET /saved`, `POST/DELETE /saved/{property_id}`, `POST /visits`, `PATCH /visits/{id}`, `GET /visits`, `GET /notifications`                                                                                                       |
| Owner   | `GET /owner/dashboard`, `POST /owner/application`, `POST /owner/documents/presign`, `POST/PATCH /owner/properties`, `POST /owner/properties/{id}/images/sign`, `POST /owner/properties/{id}/submit`, `PATCH /owner/rooms/{id}/availability` |
| Admin   | `GET/PATCH /admin/hosts`, `/admin/listings`, `/admin/reports`, `/admin/locations`, `/admin/content`, `/admin/settings`, `GET /admin/audit`                                                                          |

**Owner dashboard and availability (T-23).** `GET /owner/dashboard?limit=&offset=` returns counts, attention items and one page of the Owner's listings. The optional `property_id=<uuid>` narrows `properties` and `total_properties` to that one own listing (`offset` is ignored); a foreign or unknown id returns none, and `listing_counts` and attention items always cover every listing. `PATCH /owner/rooms/{id}/availability` takes the JSON object `{available_beds, expected_updated_at}`. An unknown, foreign or inactive room is always `404 ROOM_NOT_FOUND`, whatever the listing status. Clients must send `expected_updated_at` back exactly as received, must not queue the write offline, and must refetch before retrying after an uncertain response.

**Native Owner dashboard (T-23M) and visits (T-30M).** The app uses the same two endpoints with Bearer credentials. Owner-approved navigation is Overview, Properties, Visits, Availability and Account (T-30M enables the Visits 5th tab). Enquiries read "Not available yet", with no count and no ticket numbers. `/owner/availability?property=<uuid>` opens one listing, loading it through `property_id` when it is not on the current page. An account-wide refusal on any Owner screen hides all of them. One automatic recheck or an explicit "Check access again" restores them, and only after the listings and the dashboard have both been read again. When the wizard edits a room, it omits `available_beds` if the Owner left it unchanged.

**Map-area search (T-26 owner-authorized amendment).** `GET /properties` accepts an optional `bbox=west,south,east,north` (WGS84 decimal degrees, GeoJSON/OGC order, at most 10 decimals each). The API requires four finite numbers, `-180 ≤ west < east ≤ 180`, `-90 ≤ south < north ≤ 90`, and a span of at most 5° on each axis. It rejects areas crossing the antimeridian (`west > east`) and zero-area boxes with `422 VALIDATION_ERROR` on field `bbox`, and never falls back to an unrestricted search. Matching is inclusive and uses only the public listing coordinates (`public_latitude`/`public_longitude`), never private ones. Listings without public coordinates cannot match an area. The area intersects every other filter before `total` and pagination are computed, and `page_size` stays 12. Requests without `bbox` behave exactly as before. Span and range checks use exact decimal arithmetic on the submitted values, so an exactly 5° span such as `3.05,20,8.05,21` is accepted. Web sends `bbox` only from an explicit "Search this area" action or a shared URL; native clients may omit it.

**Area confirmation (`applied_bbox`, backward-compatible response extension).** When, and only when, the API validated and applied a `bbox`, the `200` response also carries `applied_bbox`: the canonical text of that area. The canonical form is four comma-separated plain decimals in `west,south,east,north` order, each the shortest representation of the submitted value with at most 10 fraction digits: no exponent, no trailing zeros, no spaces, and `-0` written as `0`. For example, `88.60,27.30,88.70,27.40` is confirmed as `88.6,27.3,88.7,27.4`. Responses to requests without `bbox` omit the field entirely, so their shape is unchanged. Clients that do not send `bbox` (native, older Web) and clients that ignore unknown fields are unaffected. A Web area search must treat a response as area-constrained only if `applied_bbox` is present, well formed and equal to the canonical area it sent. This applies equally to initial requests, pagination, refresh, cached pages and retries. Otherwise (for example from an API revision that ignores `bbox`), Web shows no rows, counts, markers, pagination or empty-result message for that response. Instead it shows a compatibility state with **Retry** and **Remove map area**, and it never falls back to an unrestricted search. Web keeps the full 10-decimal precision in URLs, query keys and requests, and rounds to 5 decimals only when capturing a map gesture. It rounds outward, so a viewport can never collapse. A malformed URL `bbox` stays in the URL through every unrelated change and keeps blocking the search. Only **Remove map area**, **Clear all** or a valid **Search this area** replaces it.

**Saved properties (T-28).** Tenant-only, mounted with the other authenticated routes (`AUTH_ENDPOINTS_ENABLED`; otherwise `404` and absent from OpenAPI). Every response, including errors, carries `Cache-Control: private, no-store`.

- `POST /saved/{property_id}` and `DELETE /saved/{property_id}` answer `204` and are idempotent. They are Web writes (exact Origin and `X-CSRF-Token`) or native HTTPS Bearer requests; mixed credentials are rejected with `400 AMBIGUOUS_CREDENTIALS`. A new save requires the listing to be public now (the same predicate as search and details). An unknown, hidden, non-public or malformed id returns the uniform `404 PROPERTY_NOT_FOUND`, even if it was saved earlier. Saving an already-saved property succeeds. `DELETE` always succeeds for the caller's own row, including entries that are no longer public.
- Limit: at most 200 saved properties per tenant, enforced atomically by the server. A new save beyond it returns `409 SAVED_LIMIT_REACHED` with the message "You can save up to 200 properties. Remove a saved property to save another." The list is never truncated.
- `GET /saved` returns `{items, total, limit}` from one consistent snapshot, newest first (`saved_at` descending, then `property_id`). Each item is `{property_id, saved_at, available, property}`. An available entry carries the public search card (`PublicPropertySearchItem`). An unavailable entry carries `available: false` and `property: null`, with no name, slug, photo, address or other snapshot.
- Roles: only an active `tenant` may use these routes. Owners and Admins get `403 FORBIDDEN_ROLE`, and suspended or banned accounts are refused by the session layer. Email verification is not required (owner decision D1). Every verification-gated action (requesting a visit, owner applications, contacting owners) keeps its existing requirement.

**Unverified email on the Web client.** One rule covers the tenant pages: any active tenant may open Saved, Visits, Reports, Profile and Notifications, verified or not. Verification is required per action, by the API; "Request a visit" explains it and offers a resend. This replaces the earlier rule that only some of these pages were open (T-28, T-30, T-32). Owner workspace pages, except My reports, still send an unverified Owner to `/verify-email`.

- **Banner.** While a signed-in tenant or owner is unverified, public, tenant and owner pages show a slim banner below the header: "Verify your email to unlock all features.", a link to `/verify-email` and a resend button.
- **Leaving `/verify-email`.** `/login` sends signed-in accounts to their home, so for an unverified session both "Sign out & use a different email" and "Back to login" sign out first and then open `/login`. If signing out fails, the page stays and says so. Guests go straight to `/login`.
- **Native Mobile** already opens Saved, Visits, Notifications and Reports to unverified tenants, but still sends them from Profile to email verification.

**Saved properties on the Web client (T-28).** One provider shares saved state across property cards (home, search, similar listings), the details page and the Saved page (`/tenant/saved`). The heart has an accessible name ("Save {property}"), `aria-pressed` for saved state and `aria-busy` while a change is pending. It is disabled until the saved list is known, and hidden for Owners, Admins and when sign-in is disabled. Changes are optimistic. Requests for one property are serialized, so rapid taps end in the last requested state. A failure rolls back only that property, to what the server last confirmed, and shows an honest message. Writes are never retried automatically. A list fetched before a change settled never overrides it. State is scoped to the signed-in session: logout, an account switch, a session-changing write in this tab (for example sign-in or sign-out, as it begins) or a session change reported by another tab discards local intents, so late responses, rollbacks and queued requests from the old session change and send nothing, even when the same account signs back in. A same-session check (for example on window focus) keeps in-flight changes. A guest who taps Save sees the sign-in prompt, which returns them to the same page (`/search` with its query and `/tenant/saved` are allowed return destinations); the tap is not replayed after sign-in. Map-preview Save controls are deferred (D5). **Native saved properties (T-28M)** reuse the same `/saved` Bearer endpoints, 200-property limit, D1 unverified active tenant access, D3 unavailable-entry privacy, per-property serialized optimistic mutations without automatic write retries, and `AuthProvider` `sessionGeneration` isolation across Cards, Details, and `/tenant/saved`.

**Visit screens on the Web client (T-30).** "Request a visit" on the property page opens a modal (a bottom sheet below 768 px) with date and time in IST, an optional room and a message of up to 500 characters. `/tenant/visits` lists upcoming and past visits; `/owner/visits` lists every pending request first and loads the others in pages of 50. Both use the T-29 endpoints unchanged.

- **Times.** Entered and shown in India Standard Time whatever the device's zone. Any future time up to 30 days ahead is allowed, at any hour. The server decides.
- **Actions.** They follow the T-29 state machine. Tenants cancel, confirm a suggested time, or confirm that they visited once the time has passed; they cannot suggest times. Owners accept with one tap. Reject, Suggest another time, Cancel and Mark no-show open a dialog with one tap and are confirmed there. An optional note goes with an owner's reply.
- **Access.** Request a visit is hidden for Owners. Guests are asked to sign in and return to the same stay; nothing opens or is sent afterwards by itself. Unverified students see why verification is needed and can resend the email. `/tenant/visits` and `/owner/visits` are allowed return destinations.
- **Request again** is a link to the stay. It appears only on a finished visit whose listing is public and only if the student has no other active visit there.
- **Writes** are sent once and never queued or replayed. A change is shown at once and labelled as unconfirmed; a definite failure restores the previous state and keeps the input. After a lost or unusable answer the visit or request stays locked until an explicit check has read the server's state. A visit missing from one page is never taken as proof that it does not exist.
- **Answers** are used only if they fit the contract and everything already accepted about the visit. A visible visit has its whole history: one creation, then one event for each status change, up to the current status. An empty history is valid only for a student whose stay is hidden. Times are compared to the microsecond.
- **Privacy.** The owner's phone appears only in `accepted`, `confirmed` and `completed`, and never while a change is unconfirmed, after a failed refresh or for a listing that is not public. Such a listing also has no name, link, room or history for the student.
- **Owner approval** is confirmed from the profile each time the Owner page opens and before Refresh, Load more and status checks; a successful `GET /visits` does not establish it. Lost approval hides and clears all visits. If the check itself fails, visits are hidden but input is kept.
- **Incomplete lists.** If the pending list changes while its pages are read, the page says that some visits could not be listed and shows no count.
- **Session.** Drafts and outstanding writes survive a same-session check. They are dropped on sign-out, account change, a new sign-in or refused access.

**In-app notifications and status-only email view (T-31, as implemented).**

- `GET /notifications` (`?unread_only=&limit=20&offset=0`), `GET /notifications/unread-count`, `POST /notifications/{id}/read`, and `POST /notifications/read-all` are mounted under `AUTH_ENDPOINTS_ENABLED` and scoped to active `tenant` and `owner` accounts (`403 FORBIDDEN_ROLE` for `admin`; `Cache-Control: private, no-store`).
- Read state: `POST /notifications/{id}/read` and `read-all` are idempotent (`204 No Content`), filtering `WHERE read_at IS NULL` so already-read rows do not hit the database immutability trigger. Unknown or foreign notification IDs return a uniform `404 NOTIFICATION_NOT_FOUND`.
- Property names: `property_name` is resolved at read time via `LEFT JOIN public.properties` under the recipient's RLS; when a listing is hidden/suspended, the notification remains visible with `property_name: null`.
- Link allowlist: `link` is validated on both API and Web to allow only single-leading-slash relative paths (no `//`, `\`, schemes, or whitespace).
- Web client: `NotificationBell` in `LayoutFrame` and `PublicDiscoveryHeader` shows the unread count for Tenant/Owner; `/tenant/notifications` and `/owner/notifications` display the inbox with All/Unread filters, Mark read, and Mark all as read. Web refreshes on window focus, tab visibility change, and a 60-second poll while the tab is visible (no WebSockets).
- Web-only Admin email status: `GET /admin/email-status` (`require_admin` with verified MFA, `no-store`) and the page `/admin/email-status`. The rules on what it may show are in the Security and Access Document, section 4.4.
  - Query: `?status=&category=&q=&limit=20&offset=0`. `category` is `auth`, `host_application`, `property`, `visit`, `account` or `other`. `q` (at most 100 characters) matches the recipient's name or email, or the event name. All filtering is in PostgreSQL.
  - Response: `{items, total, limit, offset, summary, generated_at}`. An item is `{id, recipient: {email, full_name, role, avatar_url}, event_type, event_label, category, status, attempts, max_attempts, error_code, created_at, send_after, sent_at, delivered_at, failed_at}`. `summary` covers the whole outbox: `counts` for each status, `delivered_24h`, `failed_24h`, `oldest_queued_at`, `stale_queued` (queued for more than 30 minutes) and 24 `hourly_sends`.
  - It never returns a subject, body, link, token, raw tag, metadata or raw provider error.
  - Page: a delivery health card, a toolbar (status in `?status=`; category and search stay out of the page address), the list, and a delivery inspector that is a panel from 1024 px and a drawer below. The timeline shows only stored times. A send that the worker only simulated is labelled as such.

**Reports and moderation (T-32, as implemented; merged in PR #65, `81b3548`).** All routes are mounted under `AUTH_ENDPOINTS_ENABLED`. `/reports` answers with `Cache-Control: private, no-store`; `/admin/reports*` and `/admin/users/{id}/status` answer with `no-store, no-cache, must-revalidate` and `Pragma: no-cache`. Both prevent caching.

- `POST /reports` takes `{target_type: "listing", property_id, reason, details}` or `{target_type: "user", visit_id, reason, details}` and returns `201`. `GET /reports?limit=20&offset=0` lists the caller's own reports. Both are for active `tenant` and `owner` accounts, verified or not; Admins get `403 FORBIDDEN_ROLE`.
- Listing reasons: `inaccurate_details`, `fake_or_scam`, `wrong_price_or_availability`, `unsafe`, `inappropriate_content`, `other`. User reasons: `harassment`, `fraud`, `no_show_or_misconduct`, `other`. Details are trimmed and hold 10–1,000 characters. Other targets, a reason of the wrong type or an extra field return `422`.
- Errors: `404 PROPERTY_NOT_FOUND`, `404 VISIT_NOT_FOUND`, `403 SELF_REPORT_FORBIDDEN`, `409 REPORT_ALREADY_OPEN`, and `429` with `Retry-After`. The limit is 10 reports per user in a fixed 24-hour window that starts with the first counted report, or 5 in the same kind of window when Redis is unavailable. Only a report that is filed counts, with one exception: if the database transaction fails after the limit was charged, that slot stays used until the window resets. Requests rejected for validation, target, self-report or an open duplicate do not count, even when the target is hidden or a duplicate is filed at the same moment.
- Admin (Web only, MFA): `GET /admin/reports?status=&target_type=`, `GET /admin/reports/{id}`, `PATCH /admin/reports/{id}` with action `investigate`, `require_action`, `resolve`, `dismiss`, `hide_listing` or `suspend_user`, `PATCH /admin/users/{id}/status`, and `restore` on `PATCH /admin/properties/{id}/moderation` (suspended → `changes_requested`). A stale version returns `409`, and the page asks the Admin to reload.
- Web client: "Report this listing" on the property page and "Report this user" on visit cards open one dialog; guests are asked to sign in. Own reports are at `/tenant/reports` and `/owner/reports`, and the Admin queue is at `/admin/reports`. `internal_note` and `user_facing_reason` are separate fields, and the second warns the Admin not to include the reporter's identity. After a conflict or a failed refresh, actions stay off until the latest report has loaded. The page states what the affected user sees: a listing notice in the app is general and the reason appears on the Owner's listing; an account notice contains the reason; the email with the reason is queued separately and may not be delivered. All report text is rendered as plain text.
- Privacy: the reporter gets an in-app notice when the report is resolved or dismissed, with no email, sanction, internal note or Admin identity. Hidden listings show generic copy. The native screens are described in Part C (T-32M).

**Signup consent (T-44, merged in PR #68, `cf5b18e`; native client in T-44M).** `POST /auth/signup` requires `terms_version` and `privacy_version` from every client.

- A missing, blank or malformed version returns `422`. A well-formed version that is not current returns `409 POLICY_VERSION_OUTDATED`, before the email address is looked up. The server records the time; a client cannot send one.
- Current versions live in `apps/legal-content.ts` (clients) and `apps/api/app/core/policies.py` (server). A test fails if they differ.
- Web client: two separate, unticked checkboxes for the Terms of Use and the Privacy Policy, each with a link that opens in a new tab. Either one unticked blocks the submit with an inline error. After `409`, both boxes are cleared and the form asks the person to reload the page, because the versions are part of the loaded page.
- Native client (T-44M): the same two unticked boxes and the same shared versions. After `409`, both boxes are cleared and the form asks the person to update the app, because the versions are part of the build and there are no over-the-air updates. The rest of the form is kept. See Part C.

**Admin overview and audit log (T-33, merged in PR #67).** Both routes are `GET` only, need a Web Admin with MFA, are mounted under `AUTH_ENDPOINTS_ENABLED`, and answer with `no-store, no-cache, must-revalidate`.

- `GET /admin/overview` returns `counts` (`pending_hosts`, `pending_listings`, `open_reports`, `visits_this_week`, `live_listings`, `failed_emails`), `week_start` and `week_end` (the Monday and Sunday of the counted week, in IST), and `recent_activity` (the 10 latest audit entries).
- `GET /admin/audit?actor_role=&actor_id=&action=&target_type=&target_id=&date_from=&date_to=&limit=25&offset=0` returns `{items, total, total_capped, limit, offset}`, newest first. Each item has `id`, `created_at`, `actor` (`id`, `role`, `display_name`, `email`, `avatar_url`, `phone`; `null` for an automated entry), `action`, `target_type`, `target_id`, `reason`, `before`, `after` and `target_user` (the actor's fields without `phone`; `null` unless the target is a user). `actor_role` is `tenant`, `owner`, `admin` or `system` (no actor). Dates are whole days in IST, and both ends are included. `limit` is 1–50 and `offset` 0–10,000. An unknown value or parameter, a malformed ID, or `date_to` before `date_from` returns `422`. There is no search by email.
- `GET /admin/reports?status=open` returns every report that is `pending`, `under_investigation` or `action_required`.
- Web client, `/admin/audit`: a read-only ledger grouped by IST day, one white container per day; counts are for the current page only. Role tabs, the target ID search and the `Filters` panel (action, target type, from, to; collapsed by default) all filter on the server, and each active filter is a removable chip. A row shows a readable title and changes, the target, the actor and the time. Pressing it opens a drawer with the exact IST and UTC times, every approved field, the full account details and the full IDs; Escape closes it and returns the focus to the row. The phone number is masked on screen until Reveal is pressed; this is visual only (see the follow-up in the Security and Access Document, section 4.7). Rows stay on screen when a refresh fails, except after `401` or `403`.
- Web client, `/admin` pages: the Hosts, Listings, Reports and Email status pages keep their filter in `?status=`, so links, Back and Forward work; an unknown value uses the page's default. The redaction rules are in the Security and Access Document, section 4.7.

**Property details (T-27 backward-compatible extension).** `GET /properties/{slug}` keeps every existing field and adds: `category_name`; `amenities` (`[{id, name, icon}]`, active catalog entries only; `amenity_ids` is unchanged); `location.location_name` and `location.is_exact_location`; `updated_at`; and, with the optional `institution_id` query parameter, `distance_km`, `distance_is_approximate` and `distance_label` (the same straight-line Haversine label format as search, computed only from public coordinates; `null` when either side lacks coordinates). An unknown, inactive or malformed `institution_id` returns `422` (`INVALID_INSTITUTION` / `VALIDATION_ERROR`) before any listing lookup. Only active rooms and active photos are returned, rents and deposits stay integer rupees, and the projection is read in one `REPEATABLE READ, READ ONLY` snapshot. Unknown, hidden, non-approved and unauthorized slugs all return the same `404 PROPERTY_NOT_FOUND` body with `Cache-Control: private, no-store`; public `200`s carry `Cache-Control: no-cache`. Clients must treat only `PROPERTY_NOT_FOUND` as "not found" — a bare `404` (routes not mounted), timeout or network failure is "details unavailable" with Retry.

**Owner/Admin preview (T-27).** `GET /properties/{slug}?preview=true` returns the same public-safe projection with `is_preview: true` only to the listing's live-approved Owner (own listings) or an MFA-verified Web Admin; everyone else gets the uniform `404`. A plain request without `preview=true` never previews, even for the owner. Preview responses carry `Cache-Control: private, no-store` and `Vary: Cookie, Authorization`. Web keys the preview query by viewer identity with no cache retention, shows a "Preview — not public" banner, marks the page `noindex`, emits no JSON-LD or canonical link, offers no Share and never records a view.

**View counting (T-27).** `POST /properties/{slug}/views` takes no body and always answers `204` with `Cache-Control: private, no-store`, whether or not the listing exists or the view was counted, so it never discloses listing existence. From Web it is a Web write: Origin and `X-CSRF-Token` are required as for every anonymous Web write. Native clients use the T-27M path below. The server sets a host-only, HttpOnly, `SameSite=Lax` session cookie `dormiostay_property_view` (Path `/api/v1/properties`, Secure outside development, no Max-Age) holding `v3.<issued_at>.<32 random bytes>.<tag>`, where the tag is a server-side HMAC-SHA-256 over the issue time and identity (the key never reaches the client); Redis stores only a SHA-256 digest. Owner-approved visitor-session definition (2026-12-16): "A visitor session ends when the browser discards the anonymous view cookie or 24 hours after it was issued, whichever comes first. A view counts at most once per listing per visitor session." Repeats, other tabs, concurrent first loads and retries in the same visitor session are not counted; an expired, altered or malformed value is treated as absent and replaced through the shared first-contact adoption. A request whose visitor identity cannot be established (for example Redis unavailable) is not counted and sets no cookie. Web sends one request per page visit and ignores every failure; previews are never counted.

**Native view counting (T-27M, backward-compatible extension).** Native clients call the same `POST /properties/{slug}/views`. They send `Content-Type: application/json`, `X-Client-Type: native` and an empty JSON body over HTTPS, with no Origin and no cookie. Guests send no `Authorization`; signed-in users send their native `Authorization: Bearer` session, so Owner and Admin exclusion is unchanged. Instead of the cookie, native requests carry `X-Property-View-Nonce` (a lowercase UUIDv4 from the platform CSPRNG) and, once known, `X-Property-View-Visitor` (the same signed `v3.` value as the Web cookie). The server returns a newly issued identity in the `X-Property-View-Visitor` response header, sets no cookie on native responses and never reads native headers on Web requests. Concurrent, retried or lost first-contact requests with one nonce adopt one identity within 60 seconds, through a key derived from a hash of the nonce. Headers are accepted only when they are single, ASCII, bounded (identity 128, nonce 36) and in the exact format; anything else is treated as absent before any Redis or HMAC work. The identity lives only in the app process's memory, never in SecureStore, files, logs or telemetry. Owner-approved native visitor-session definition (2026-12-17): "A native visitor session ends when the app process discards the in-memory view identity or 24 hours after it was issued, whichever comes first. A view counts at most once per listing per visitor session." The client sends at most one request per screen visit, and only from fresh, publicly visible details. Requests are single-flight while no identity is known. The client never retries automatically and keeps the same nonce for at most 45 seconds while the identity is unknown. A listing whose outcome stays uncertain past that window is skipped for the rest of the process rather than risking a second count.

## D2. Third-party services (summary)

| Service                            | Called from                                              | Purpose                                                                                             |
| ---------------------------------- | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Geoapify                           | Backend (geocoding) and browser (map tiles)              | Address autocomplete, geocoding, map style and tiles                                                |
| MapLibre GL JS                     | Browser (library)                                        | Draws the map; not an API                                                                           |
| Cloudinary                         | Backend signs; Web or Native Mobile uploads              | Public property photos                                                                              |
| Cloudflare R2                      | Backend presigns; Web or Native Mobile uploads/downloads | Private verification documents                                                                      |
| Brevo                              | Backend worker                                           | Transactional emails and delivery events                                                            |
| Upstash Redis                      | Backend                                                  | Rate limits and short cache                                                                         |
| Gemini API                         | Backend only                                             | Turn search sentences into filters; draft descriptions                                              |
| Neon PostgreSQL                    | Backend only                                             | Primary database (connection, not an HTTP API)                                                      |
| Render                             | Platform                                                 | Hosting, health checks, deploy hooks                                                                |
| Sentry                             | Backend, Web and Sentry React Native                     | Redacted error reports; never credentials or private payloads                                       |
| Native map library/provider        | Native Mobile                                            | T-26M: MapLibre React Native 11.5.2 (MIT) with Geoapify OSM Bright Smooth (`osm-bright-smooth`); shares backend geocoding and public coordinates, never imports MapLibre GL JS |
| Expo Notifications / push delivery | Native permission/registration; backend dispatch         | Optional delivery over the shared inbox/event pipeline; provider credentials stay server/build-side |

## D3. Geoapify

**What it does:** turns text into addresses and coordinates and supplies the map style. **Key handling:** Web uses two keys: a server key (kept secret) and a browser map key restricted to your domains. Native Mobile (T-26M) uses a third, native-only public map key (`EXPO_PUBLIC_GEOAPIFY_MAP_KEY`) for the OSM Bright Smooth style; it never reuses the server or Web key. A native key cannot be origin-restricted, so its restriction (quota cap and usage monitoring) is an open release requirement (OPS-06).

| Call                                                | Request                                                                            | Data sent                                                                                                                                                   | Expected response                                                                                                                                                           |
| --------------------------------------------------- | ---------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Autocomplete** (owner wizard)                     | `GET https://api.geoapify.com/v1/geocode/autocomplete`                             | Query: `text` (what the owner typed), `filter=countrycode:in`, `bias=proximity:88.61,27.33` (near Gangtok; longitude first), `limit=5`, `lang=en`, `apiKey` | GeoJSON FeatureCollection. Each feature has `properties` (`formatted`, `address_line1`, `suburb`, `city`, `lat`, `lon`, `place_id`) and `geometry.coordinates` \[lon, lat\] |
| **Forward geocode** (admin locations, institutions) | `GET https://api.geoapify.com/v1/geocode/search`                                   | `text`, `filter`, `limit=1`, `apiKey`                                                                                                                       | Same GeoJSON shape; take the best feature                                                                                                                                   |
| **Reverse geocode** (backend only; host application, "Use current location") | `GET https://api.geoapify.com/v1/geocode/reverse`                                  | `lat`, `lon`, `apiKey`                                                                                                                                      | GeoJSON with the nearest address in `properties.formatted`                                                                                                                  |
| **Map style** (browser)                             | `GET https://maps.geoapify.com/v1/styles/osm-bright-smooth/style.json?apiKey=BROWSER_KEY` (public discovery map, OSM Bright Smooth, the same style as Native Mobile; the owner wizard keeps `osm-bright`) | Browser key                                                                                                                                                 | MapLibre style JSON; MapLibre then requests tiles itself                                                                                                                    |

**Frontend behaviour:** debounce autocomplete by 300ms, require at least 3 characters, cancel in-flight requests, cache results for the session. Both clients must call autocomplete through the backend (`GET /api/v1/geo/autocomplete?text=`) so the server key stays secret and results can be cached and rate-limited. **Errors:** 401 invalid key; 429 quota or rate limit; on any failure show the manual-pin fallback. **Attribution:** Web Geoapify maps show 'Powered by Geoapify' with OpenMapTiles and OpenStreetMap contributors credit, each with its source link. The public discovery map shows them in one attribution area: the style's own source credits, plus only the required credits the style does not already carry with their link (no duplicates). Native maps show the chosen provider/data attribution, including Geoapify where applicable. **Distance:** compute Haversine on the server; label it 'straight-line'.

**`GET /api/v1/geo/reverse` (host application, "Use current location").** Returns the address nearest to a position. Clients never send a position to Geoapify themselves.

- **Auth.** Any signed-in, active account (Web session cookie or native Bearer), including an Owner who is not approved yet. Without a session `401`; a disabled account `403 ACCOUNT_DISABLED`. It is a read, so no CSRF token is needed.
- **Query.** `lat` (−90 to 90) and `lon` (−180 to 180), both required and finite; otherwise `422 VALIDATION_ERROR`. Clients round to five decimals (about one metre).
- **Rate limit.** 20 requests a minute for each user, counted apart from autocomplete; 10 a minute while Redis is unavailable. Beyond that `429 RATE_LIMIT_EXCEEDED` with `Retry-After`.
- **Response `200`.** `{ "result": { "formatted", "attribution", "address_line1", "suburb", "city", "lat", "lon", "place_id", "country_code" } }`. `formatted`, `lat` and `lon` are always present; the others may be `null`. `lat` and `lon` are those of the address found, not the position sent. When there is no address nearby the answer is `{ "result": null }`, which is not an error.
- **Unavailable.** `503 GEO_UNAVAILABLE` when `GEOAPIFY_API_KEY` is missing or rate limiting is switched off (the provider is then not called), `503 GEO_QUOTA_EXCEEDED` when the Geoapify quota is used up, and `503 GEO_PROVIDER_AUTH_FAILED` when Geoapify refuses the key. Other provider failures give `504 GEO_TIMEOUT` or `502` (`GEO_NETWORK_ERROR`, `GEO_PROVIDER_ERROR`, `GEO_INVALID_RESPONSE`).
- **Client behaviour.** Retry once, and only after `GEO_TIMEOUT`. On any failure keep the address as it is, fill in only the locality (chosen on the device from the listed coordinates) and say why. The position is sent when it is within 40 km of a listed locality, or when any active locality has no coordinates, because the address may still name that one. It is not sent when every active locality has coordinates and none is within 40 km, or when its accuracy is worse than 25 km. A locality is chosen by distance alone only within 25 km. Show "Powered by Geoapify" beside the result, never inside the saved address.
- **Privacy.** The response is `Cache-Control: no-store`. Neither the position nor the address may be written to application logs or telemetry. The result is cached in Redis for 24 hours under a SHA-256 key, without the user. The Privacy Policy describes this; change both together.
- **Native Mobile.** The app reads one position for each tap with `expo-location`, in the foreground only, and gives up 15 seconds after permission is given. A refusal, switched-off location services or no usable position keeps the form as it is and asks the Owner to type. An older or an assumed position is never used.

## D4. Cloudinary (public property photos)

**Flow (signed direct upload):** Web or Native Mobile asks FastAPI for a signature; the backend checks ownership and image limits; the client uploads straight to Cloudinary without the DormioStay credential; FastAPI validates the returned reference against the authorised upload before saving it. Native uses a system picker rather than browser drag-and-drop.

| Step             | Request                                                                                | Data sent                                                                                                         | Expected response                                                                     |
| ---------------- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| 1. Get signature | `POST /api/v1/owner/properties/{id}/images/sign` (our API)                             | Property id, file type, file size                                                                                 | `{cloud_name, api_key, timestamp, signature, folder, allowed_formats, max_file_size}` |
| 2. Upload        | `POST https://api.cloudinary.com/v1_1/{cloud_name}/image/upload` (multipart)           | `file`, `api_key`, `timestamp`, `signature`, `folder=dormiostay/properties/{property_id}`, same signed parameters | JSON with `public_id`, `secure_url`, `width`, `height`, `format`, `bytes`             |
| 3. Save          | `POST /api/v1/owner/properties/{id}/images` (our API)                                  | `public_id`, `secure_url`, alt text, order                                                                        | Saved image object                                                                    |
| 4. Delete        | Backend only: signed `POST https://api.cloudinary.com/v1_1/{cloud_name}/image/destroy` | `public_id`, timestamp, signature, api\_key                                                                       | `{ "result": "ok" }`                                                                  |

**Display URLs** use transformations: `https://res.cloudinary.com/{cloud_name}/image/upload/f_auto,q_auto,w_800,c_fill,ar_4:3/{public_id}`. Use thumbnails for cards (w\_400), 1200 for gallery. **Rules:** only JPG, PNG, WebP; maximum 8 MB; minimum 800px on the long side; at most 12 photos per property. **Errors:** show 'That file couldn't be uploaded' per file and let the owner retry that photo only.

## D5. Cloudflare R2 (private verification documents)

**Flow (presigned URLs):** nothing is public. The backend generates short-lived signed links using the S3-compatible API (endpoint `https://{account_id}.r2.cloudflarestorage.com`, region `auto`, bucket private).

| Step                | Request                                          | Data sent                                   | Expected response                                                            |
| ------------------- | ------------------------------------------------ | ------------------------------------------- | ---------------------------------------------------------------------------- |
| Request upload link | `POST /api/v1/owner/documents/presign` (our API) | `doc_type`, `content_type`, `size`          | `{upload_url, storage_key, expires_in}` (expiry about 300 seconds)           |
| Upload              | `PUT {upload_url}` (direct to R2)                | Raw file bytes with the same `Content-Type` | `200 OK` (empty body)                                                        |
| Confirm             | `POST /api/v1/owner/documents` (our API)         | `storage_key`, `doc_type`                   | Saved document record (status 'uploaded')                                    |
| Admin view          | `GET /api/v1/admin/documents/{id}/link`          | Document id                                 | `{url, expires_in}` signed GET link; the request is written to the audit log |

**Rules:** allowed types PDF, JPG, PNG; maximum 5 MB; storage key is random (never the user's filename); CORS on the bucket allows only your website origin for browser PUT; native signed uploads do not require opening browser CORS to wildcard origins; no public bucket access; links expire in minutes; log every admin view.

## D6. Brevo (transactional email)

**Where used:** only the backend email worker reads `email_outbox` and sends.

| Call                                                             | Request                                                                                                            | Data sent                                                                                                                  | Expected response                                                                  |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Send email**                                                   | `POST https://api.brevo.com/v3/smtp/email` with headers `api-key: BREVO_API_KEY`, `Content-Type: application/json` | `sender` {name, email} (verified sender), `to` \[{email, name}\], `subject`, `htmlContent`, `textContent`, optional `tags` | `201` with `{ "messageId": "..." }` → outbox status becomes `accepted_by_provider` |
| **Delivery events** (webhook into `POST /api/v1/webhooks/brevo`) | Brevo calls us                                                                                                     | Event type (for example delivered, bounce, blocked, spam), recipient email, message id, timestamp                          | We return `200` quickly and update the outbox row to `delivered` or `failed`       |

**Emails to build:** verify email, reset password, host application submitted/approved/rejected, listing submitted/approved/rejected/changes requested, visit requested/accepted/rejected/rescheduled, new message. Keep each short, with one clear button, plain-text fallback, and the contact address in the footer. **Errors:** 400 invalid payload (do not retry), 401 bad key (alert you), 429 or 5xx (retry with increasing delays, up to 5 attempts, then mark `failed`). Secure the webhook with a secret token in the URL or header and check it.

## D7. Upstash Redis

**Where used:** backend rate limiting and small caches (geocoding results, homepage data). Connect through the standard TLS Redis URL from the backend, or Upstash's REST API (`POST https://{endpoint}` with header `Authorization: Bearer {token}` and a JSON command array).

| Purpose          | Commands                                       | Key pattern                                 | Expected result                                                                 |
| ---------------- | ---------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------- |
| Count attempts   | `INCR key`, then `EXPIRE key 900` on first hit | `rl:login:ip:{ip}`, `rl:login:email:{hash}` | Integer count; block when it exceeds the limit; return `429` with `Retry-After` |
| Cache geocode    | `SET key value EX 86400` / `GET key`           | `geo:ac:{normalized_text}`                  | Cached JSON or null                                                             |
| Cache homepage   | `SET key value EX 300`                         | `home:v1`                                   | Cached JSON; invalidate on admin publish                                        |
| AI daily counter | `INCR` + `EXPIRE` to end of day                | `ai:user:{id}:{date}`                       | Integer                                                                         |

**Failure behaviour:** if Redis is unreachable, stricter in-process limits apply to login, signup, reset and AI endpoints; public browsing carries on; the incident is logged.

## D8. Gemini API (AI)

**Where used:** backend only, through a provider-agnostic wrapper. Model name comes from configuration.

| Feature               | Request                                                                                                                | Data sent                                                                                                                                                                                                                                                                                                  | Expected response                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| **Search parsing**    | `POST https://generativelanguage.googleapis.com/v1beta/models/{AI_MODEL}:generateContent` with header `x-goog-api-key` | `systemInstruction` (rules: return only filters), `contents` with the user's sentence, `generationConfig` {`temperature: 0`, `responseMimeType: "application/json"`, `responseSchema` (accommodation type, gender, location text, institution text, max rent, sharing type, amenities), `maxOutputTokens`} | `candidates[0].content.parts[0].text` containing JSON filters; `usageMetadata` token counts (stored in `ai_usage_records`) |
| **Description draft** | Same endpoint                                                                                                          | System rules ('use only the facts provided; never invent'), then the owner's structured property data                                                                                                                                                                                                      | Draft text shown in an editable box labelled 'AI draft — review before publishing'                                         |

**Safety rules:** never send private data (phone numbers, private address, documents, other users' messages); validate every returned filter against real locations, amenities and sane ranges; treat user text and listing text as data, never as instructions; hard timeout of about 8 seconds; on any failure, return the normal filter form. **Errors:** 400 (bad request), 403 (key problem), 429 (quota), 503 (overloaded): all fall back to non-AI behaviour and are logged with cost data.

## D9. Neon, Render and Sentry

- **Neon PostgreSQL:** no HTTP calls. Backend connects with `DATABASE_URL` (pooled) via an async driver over TLS; migrations use the direct URL. Handle connection errors with a short retry then a friendly 503.
- **Render:** API health check `GET /healthz` returns `{ "status": "ok" }` (no database call) and `GET /readyz` checks database connectivity. The web app is a Render Static Site (build with npm run build, publish dist/) with rewrite rules sending /api/\* to the FastAPI service and all other paths to /index.html. Deploys run from GitHub; optional deploy hook URL triggers redeploys. Cron job runs `scripts/worker.py` every minute to send queued emails.
- **Sentry:** Web, React Native and backend SDKs initialised with DSN; attach the `request_id` and role (never emails or message text) to events; alert on error spikes.

## D10. Integration build checklist

- [ ] All keys are in environment variables; browser exposes only VITE\_GEOAPIFY\_MAP\_KEY (restricted to your domains) and VITE\_CLOUDINARY\_CLOUD\_NAME, plus VITE\_SITE\_URL and VITE\_SENTRY\_DSN.
- [ ] Native bundles expose only the public HTTPS API base, public Sentry DSN and approved public configuration. No database, Redis, Brevo, Cloudinary secret, R2 secret, Gemini or migration credentials; Expo/EAS injection does not make a bundled value private.
- [ ] Web cookie/CSRF and native SecureStore/bearer transports are tested for the same expiry, logout, ban and RLS rules.
- [ ] Every external call has a timeout, a retry rule where safe, and a designed fallback in the UI.
- [ ] Usage alerts at 70% and 90% for Geoapify, Cloudinary, Brevo and Gemini.
- [ ] Contract tests use mocked responses for each provider so tests never spend real quota.
- [ ] Required provider/data attributions are present on every map: preserve Geoapify/OpenStreetMap attribution on Web and satisfy the selected native provider terms.

## D11. Share-preview route (FastAPI, for WhatsApp and social links)

**What it does:** the property details page is client-side rendered via React Router with dynamic document title and JSON-LD structured data, so link previews need a small server route. It gives WhatsApp, Telegram, Facebook and X the title, description and cover photo as page tags, and sends real visitors on to the property page.

| Item           | Spec                                                                                                                                                                                                                                                                                                                                     |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Request        | `GET /api/v1/share/property/{slug}` (public, no login, through the existing `/api/*` rewrite)                                                                                                                                                                                                                                            |
| Success        | `200 text/html` with `<title>`, meta description, `og:title`, `og:description`, `og:type`, `og:url` (the canonical `/property/{slug}` address), `og:image` (cover photo, Cloudinary transformation 1200 × 630), `twitter:card`, a canonical link, and an instant redirect (`meta refresh` plus `location.replace`) to the canonical page |
| Not found      | `404 text/html` generic DormioStay preview, identical for unknown, draft, pending and suspended listings                                                                                                                                                                                                                                 |
| Headers        | `Cache-Control: public, max-age=300`; `X-Robots-Tag: noindex`, so Google indexes only the canonical page                                                                                                                                                                                                                                 |
| Never included | Phone number, private address, exact coordinates or owner details. Every value is HTML-escaped                                                                                                                                                                                                                                           |
| Rate limit     | Per IP, using the shared limiter                                                                                                                                                                                                                                                                                                         |
| Client use     | Web copies the link (`https://<site>/api/v1/share/property/{slug}`) and uses browser share where available; Native Mobile uses its native share sheet. Verified app links open the property route with a Web fallback; basic canonical-link sharing works before T-54.                                                                   |
| Sitemap        | `GET /api/v1/seo/sitemap.xml` lists approved properties and public pages; a Render rewrite exposes it at `/sitemap.xml`                                                                                                                                                                                                                  |

**Note:** WhatsApp caches previews, so a changed cover photo can take a while to show for links that were already shared.
