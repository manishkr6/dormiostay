import { useId, useState } from 'react';
import { Link } from 'react-router';
import {
  ArrowRight,
  BadgeCheck,
  CalendarCheck,
  Check,
  ChevronDown,
  GraduationCap,
  Lock,
  MapPin,
  Phone,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { formatRupees } from '../../../lib/properties-api';
import { useLocalityHref } from '../../../lib/use-locality-href';
import { cn } from '../../../lib/utils';
import {
  FOCUS_RING,
  MUTED,
  SegmentTabs,
  TrustCard,
  type Audience,
  type AudienceCopy,
} from './parts';

interface CardProps {
  audience: Audience;
}

/* ---------------------------------------------------------------- 1. Listing review */

const REVIEW_COPY: AudienceCopy = {
  students:
    'Our team reviews every host and every listing before it goes live. Open each point to see what that covers.',
  owners:
    'Our team reviews your host application and each listing before it goes live. Open each point to see what to prepare.',
};

/** What the platform really asks for. Nothing here is tested or inspected on site. */
const CHECKS: readonly { title: string; text: AudienceCopy }[] = [
  {
    title: 'Room details and photos',
    text: {
      students:
        'A listing needs at least one room type with its rent, house rules and a cover photo before the owner can send it for review.',
      owners:
        'Add at least one room type with its rent, your house rules and a cover photo. You can then send the listing for review.',
    },
  },
  {
    title: 'Geyser, Wi-Fi and utilities',
    text: {
      students:
        'Owners state the amenities they offer and any extra charges. We do not test them on site, so try them when you visit.',
      owners:
        'Select the amenities you really offer and write down any extra charges. We do not test them on site, but students will.',
    },
  },
  {
    title: 'Area and landmark',
    text: {
      students:
        'Every listing names its area, and the owner can add a nearby landmark. Check the approach road on your visit.',
      owners:
        'Choose your area and write a short public address. A nearby landmark helps students place it. Your full address stays private.',
    },
  },
  {
    title: 'Host review',
    text: {
      students:
        'The owner sends an application with a document. An administrator must approve it before a listing can go live.',
      owners:
        'Send your host application with a document. An administrator must approve it before a listing can go live.',
    },
  },
  {
    title: 'Verified email addresses',
    text: {
      students:
        'Owners verify their email before applying to host, and students verify theirs before asking for a visit.',
      owners:
        'Verify your email before you apply to host. Students verify theirs before they can ask you for a visit.',
    },
  },
];

export function ListingReviewCard({ audience }: CardProps) {
  const id = useId();
  const [open, setOpen] = useState<number | null>(0);
  return (
    <TrustCard
      icon={ShieldCheck}
      tone="emerald"
      badge="LISTING REVIEW CHECKS"
      title="Reviewed before it goes live"
      intro={REVIEW_COPY[audience]}
      className="md:col-span-2 lg:col-span-7"
      footer={
        <ul className="mt-4 flex flex-wrap gap-2 border-t border-[#F1EFF7] pt-3.5 text-xs font-medium">
          {['Email verified', 'Host approved'].map((label) => (
            <li
              key={label}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#ECFDF5] px-2.5 py-1 text-[#047857]"
            >
              <Check className="h-3 w-3" aria-hidden="true" />
              {label}
            </li>
          ))}
          <li className="inline-flex items-center gap-1.5 rounded-full bg-[#F5F3FF] px-2.5 py-1 text-[#5B21B6]">
            <BadgeCheck className="h-3 w-3" aria-hidden="true" />
            Verified badge: separate review
          </li>
          <li className={cn('rounded-full bg-[#F4F3F8] px-2.5 py-1', MUTED)}>
            {open === null ? 'Tap to inspect' : `${open + 1}/${CHECKS.length} inspecting`}
          </li>
        </ul>
      }
      aside={
        <ul className="flex h-full flex-col justify-between gap-2">
          {CHECKS.map((check, index) => {
            const expanded = open === index;
            return (
              <li
                key={check.title}
                className={cn(
                  'rounded-2xl border transition-colors',
                  expanded ? 'border-[#A7F3D0] bg-[#F6FEFA]' : 'border-[#EAE6F3] bg-white',
                )}
              >
                <button
                  type="button"
                  id={`${id}-check-${index}`}
                  aria-expanded={expanded}
                  aria-controls={`${id}-detail-${index}`}
                  onClick={() => setOpen(expanded ? null : index)}
                  className={cn(
                    'flex min-h-11 w-full items-center gap-2.5 rounded-2xl px-3 min-[1180px]:min-h-[52px] py-2 text-left text-sm font-semibold text-[#1E1B4B]',
                    FOCUS_RING,
                  )}
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#D1FAE5] text-[#047857]">
                    <Check className="h-3 w-3" strokeWidth={3} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">{check.title}</span>
                  <ChevronDown
                    className={cn(
                      'h-4 w-4 shrink-0 text-[#64748B] transition-transform duration-200',
                      expanded && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </button>
                <div
                  id={`${id}-detail-${index}`}
                  role="region"
                  aria-labelledby={`${id}-check-${index}`}
                  className={cn(
                    'grid transition-[grid-template-rows,visibility] duration-200',
                    expanded ? 'visible grid-rows-[1fr]' : 'invisible grid-rows-[0fr]',
                  )}
                >
                  <div className="overflow-hidden">
                    <p className="pb-3 pl-[42px] pr-4 text-[13px] leading-relaxed text-[#475569]">
                      {check.text[audience]}
                    </p>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      }
    >
      <p className="rounded-2xl bg-[#F5F3FF] px-3 py-2.5 text-xs leading-relaxed text-[#475569] sm:p-3.5 sm:text-[13px]">
        The Verified badge is awarded separately. It cannot be bought, and it is not an in-person
        inspection.{' '}
        <Link
          to="/verification"
          className={cn('rounded-sm font-semibold text-[#5B38F5] underline', FOCUS_RING)}
        >
          How verification works
        </Link>
      </p>
    </TrustCard>
  );
}

/* ---------------------------------------------------------------- 2. Costs */

const COST_COPY: AudienceCopy = {
  students: 'Each listing shows its rent, deposit and extra charges, so you can plan your month.',
  owners:
    'Clear rent, deposit, meals and extra charges mean fewer mismatched calls and wasted visits.',
};

const TIERS = [
  { value: 'single', label: 'Single' },
  { value: 'double', label: 'Double' },
  { value: 'triple', label: 'Triple' },
] as const;
type Tier = (typeof TIERS)[number]['value'];

/** Made-up amounts for the example only. */
const EXAMPLE = {
  rent: { single: 9000, double: 6500, triple: 5000 } satisfies Record<Tier, number>,
  meals: 3000,
  utilities: 500,
};

/** Rows share spare height, so the card stays even beside a taller one. */
const COST_ROW = 'flex flex-1 items-center justify-between gap-3 border-b border-[#F1EFF7] py-1.5';
const COST_AMOUNT = 'shrink-0 font-medium tabular-nums text-[#1E1B4B]';

export function CostCard({ audience }: CardProps) {
  const mealsLabel = useId();
  const [tier, setTier] = useState<Tier>('double');
  const [meals, setMeals] = useState(true);
  const rent = EXAMPLE.rent[tier];
  const total = rent + (meals ? EXAMPLE.meals : 0) + EXAMPLE.utilities;

  return (
    <TrustCard
      icon={Wallet}
      tone="amber"
      badge="TRANSPARENT COSTS"
      tag="Sample Example"
      title="Know the full monthly cost"
      intro={COST_COPY[audience]}
      className="lg:col-span-5"
    >
      <div className="mt-3 flex flex-1 flex-col">
        <SegmentTabs label="Example room type" value={tier} onChange={setTier} options={TIERS} fill>
          <dl className="mt-1.5 flex flex-1 flex-col text-sm">
            <div className={COST_ROW}>
              <dt className="text-[#475569]">Base Room Rent</dt>
              <dd className={COST_AMOUNT}>{formatRupees(rent)}</dd>
            </div>
            <div className={COST_ROW}>
              <dt className="flex items-center gap-3 text-[#475569]">
                <span id={mealsLabel}>Meals</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={meals}
                  aria-labelledby={mealsLabel}
                  onClick={() => setMeals((on) => !on)}
                  className={cn(
                    // The invisible box around the track keeps the touch target large.
                    'relative h-[22px] min-h-0! w-10 shrink-0 rounded-full transition-colors after:absolute after:-inset-x-3 after:-inset-y-2',
                    meals ? 'bg-[#6D4AFF]' : 'bg-[#8A8FA3]',
                    FOCUS_RING,
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute left-[3px] top-[3px] h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
                      meals && 'translate-x-[18px]',
                    )}
                  />
                </button>
              </dt>
              <dd className={COST_AMOUNT}>
                {meals ? formatRupees(EXAMPLE.meals) : 'Not included'}
              </dd>
            </div>
            <div className={COST_ROW}>
              <dt className="text-[#475569]">Hot Water / Geyser</dt>
              <dd className={COST_AMOUNT}>In rent</dd>
            </div>
            <div className={COST_ROW}>
              <dt className="text-[#475569]">Wi-Fi &amp; Electricity</dt>
              <dd className={COST_AMOUNT}>{formatRupees(EXAMPLE.utilities)}</dd>
            </div>
            <div className={cn(COST_ROW, 'border-b-0')}>
              <dt className="min-w-0 text-[#475569]">
                Refundable Deposit
                <span className={cn('block text-xs leading-tight', MUTED)}>
                  Example terms, paid once
                </span>
              </dt>
              <dd className={COST_AMOUNT}>{formatRupees(rent)}</dd>
            </div>
            <div className="mt-1 flex flex-wrap items-baseline justify-between gap-2 rounded-2xl bg-[#F5F3FF] px-3.5 py-2.5">
              <dt className="font-semibold text-[#1E1B4B]">Total Monthly Cost</dt>
              <dd className="text-xl font-bold leading-none tabular-nums text-[#4C2FD9]">
                {formatRupees(total)}
              </dd>
            </div>
          </dl>
        </SegmentTabs>
      </div>
      <p className={cn('mt-2.5 text-xs leading-relaxed text-pretty', MUTED)}>
        Illustrative example — actual rent, meals, deposit, and utility inclusions are shown per
        listing.
        {audience === 'owners' && ' Rent and details lock once submitted or live.'}
      </p>
    </TrustCard>
  );
}

/* ---------------------------------------------------------------- 3. Campus search */

const CAMPUS_COPY: AudienceCopy = {
  students: 'Start from your campus and look at the stays around it.',
  owners:
    'Students search by campus area, such as Majitar for SMIT, or Tadong for Sikkim University and ICFAI.',
};

/** `area` is the catalog town of the campus, so the link works before the campus is listed. */
const CAMPUSES = [
  {
    value: 'smit',
    label: 'SMIT Majitar',
    area: 'Majitar',
    samples: ['0.4 km', '0.9 km', '1.6 km'],
  },
  {
    value: 'su',
    label: 'Sikkim Univ',
    area: 'Tadong',
    samples: ['0.6 km', '1.1 km', '2.0 km'],
  },
  {
    value: 'icfai',
    label: 'ICFAI Gangtok',
    area: 'Tadong',
    samples: ['0.5 km', '1.3 km', '2.4 km'],
  },
] as const;
type Campus = (typeof CAMPUSES)[number]['value'];

export function CampusCard({ audience }: CardProps) {
  const localityHref = useLocalityHref();
  const [value, setValue] = useState<Campus>('smit');
  const campus = CAMPUSES.find((item) => item.value === value)!;
  return (
    <TrustCard
      icon={GraduationCap}
      tone="violet"
      badge="CAMPUS-FOCUSED"
      tag="Sample Preview"
      title="Search around your campus"
      intro={CAMPUS_COPY[audience]}
      className="lg:col-span-4"
    >
      <div className="mt-4">
        <SegmentTabs label="Campus" value={value} onChange={setValue} options={CAMPUSES}>
          <ul className="mt-3 flex flex-col gap-2">
            {campus.samples.map((distance, index) => (
              <li
                key={distance}
                className="flex items-center gap-2.5 rounded-xl border border-[#EAE6F3] px-3 py-2.5 text-sm"
              >
                <MapPin className="h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
                <span className="min-w-0 flex-1 text-[#1E1B4B]">
                  Sample stay {'ABC'.charAt(index)}
                </span>
                <span className="font-semibold tabular-nums text-[#1E1B4B]">{distance}</span>
              </li>
            ))}
          </ul>
          <p className={cn('mt-3 text-xs leading-relaxed text-pretty', MUTED)}>
            Made-up straight-line distances. Real ones are shown per listing, where the campus and
            the stay are both on the map.
          </p>
        </SegmentTabs>
      </div>
      <Link
        to={localityHref(campus.area)}
        className={cn(
          'mt-auto inline-flex min-h-11 items-center gap-1.5 self-start rounded-lg pt-4 text-sm font-semibold text-[#5B38F5] hover:text-[#4C2FD9] hover:underline',
          FOCUS_RING,
        )}
      >
        Explore near {campus.label}
        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </Link>
    </TrustCard>
  );
}

/* ---------------------------------------------------------------- 4. Privacy */

const PRIVACY_COPY: AudienceCopy = {
  students:
    'You see the area before you ask for a visit. The owner’s phone number appears once they accept.',
  owners:
    'Only your area shows publicly, unless you choose to show the exact point. Accepting a visit shares only your phone number.',
};

const VIEWS = [
  { value: 'public', label: 'Public Listing View' },
  { value: 'visit', label: 'Visit Confirmed' },
] as const;
type View = (typeof VIEWS)[number]['value'];

const PRIVACY_NOTES: Record<View, AudienceCopy> = {
  public: {
    students: 'The map shows an exact point only if the owner chooses to.',
    owners: 'Your full street address and phone number are never on the public listing.',
  },
  visit: {
    students: 'Call the owner for directions. The full address is not added to the listing.',
    owners: 'Your full street address is not shared. Give directions when the student calls.',
  },
};

export function PrivacyCard({ audience }: CardProps) {
  const [view, setView] = useState<View>('public');
  const accepted = view === 'visit';
  // Accepting a visit shares the phone number only, so the pin does not turn into an exact address.
  const Center = accepted ? Phone : MapPin;
  return (
    <TrustCard
      icon={Lock}
      tone="violet"
      badge="PRIVACY FIRST"
      title="Private details stay private"
      intro={PRIVACY_COPY[audience]}
      className="lg:col-span-4"
    >
      <div className="mt-4 flex flex-1 flex-col">
        <SegmentTabs
          label="What a student sees"
          value={view}
          onChange={setView}
          options={VIEWS}
          fill
        >
          <div className="relative mt-3 flex min-h-[186px] flex-1 flex-col items-center justify-between overflow-hidden rounded-2xl border border-[#EAE6F3] bg-[#FAF9FE] bg-[linear-gradient(#ECE9F6_1px,transparent_1px),linear-gradient(90deg,#ECE9F6_1px,transparent_1px)] bg-[size:24px_24px] p-3">
            <div className="flex flex-1 items-center justify-center" aria-hidden="true">
              <span className="relative flex h-28 w-28 items-center justify-center">
                <span
                  className={cn(
                    'absolute inset-0 rounded-full border transition-all duration-500',
                    accepted
                      ? 'scale-50 border-[#10B981]/50 bg-[#10B981]/20'
                      : 'scale-100 border-[#6D4AFF]/30 bg-[#6D4AFF]/15',
                  )}
                />
                <span
                  className={cn(
                    'relative flex h-10 w-10 items-center justify-center rounded-full text-white shadow-md transition-colors duration-500',
                    accepted ? 'bg-[#047857]' : 'bg-[#6D4AFF]',
                  )}
                >
                  <Center className="h-5 w-5" />
                </span>
              </span>
            </div>
            <p
              className={cn(
                'max-w-[92%] rounded-2xl border bg-white px-3 py-1.5 text-center text-xs font-semibold leading-snug text-balance shadow-sm',
                accepted ? 'border-[#A7F3D0] text-[#047857]' : 'border-[#DDD6FE] text-[#5B21B6]',
              )}
            >
              {accepted
                ? audience === 'owners'
                  ? 'Only your phone number is shared'
                  : 'Owner’s phone number shared'
                : 'Approximate area, phone hidden'}
            </p>
          </div>
          <p className={cn('mt-3 text-xs leading-relaxed text-pretty', MUTED)}>
            {PRIVACY_NOTES[view][audience]}
          </p>
        </SegmentTabs>
      </div>
    </TrustCard>
  );
}

/* ---------------------------------------------------------------- 5. Visits */

const VISIT_COPY: AudienceCopy = {
  students: 'See which rooms have free beds, then ask the owner for a visit. No broker in between.',
  owners:
    'Update your free beds yourself at any time, so nobody asks about a full room. Visit requests come straight to you, with no brokerage.',
};

const ROOMS = [
  { name: 'Single Room', beds: '1 bed left', low: true },
  { name: 'Double Sharing', beds: '3 beds open', low: false },
  { name: 'Triple Sharing', beds: '2 beds open', low: false },
] as const;

export function VisitCard({ audience, onPreview }: CardProps & { onPreview: () => void }) {
  const [selected, setSelected] = useState<string>(ROOMS[1].name);
  return (
    <TrustCard
      icon={CalendarCheck}
      tone="violet"
      badge="DIRECT VISITS"
      tag="Interactive Preview"
      title="Clear beds, direct visits"
      intro={VISIT_COPY[audience]}
      className="lg:col-span-4"
    >
      <div role="group" aria-label="Sample rooms" className="mb-4 mt-4 flex flex-col gap-2">
        {ROOMS.map((room) => {
          const active = room.name === selected;
          return (
            <button
              key={room.name}
              type="button"
              aria-pressed={active}
              onClick={() => setSelected(room.name)}
              className={cn(
                'flex min-h-12 w-full flex-wrap items-center justify-between gap-x-3 gap-y-0.5 rounded-xl border px-3.5 py-2 text-left text-sm transition-colors',
                active
                  ? 'border-[#6D4AFF] bg-[#F5F3FF]'
                  : 'border-[#EAE6F3] bg-white hover:border-[#D4CCFA]',
                FOCUS_RING,
              )}
            >
              <span className="font-semibold text-[#1E1B4B]">{room.name}</span>
              <span
                className={cn(
                  'inline-flex items-center gap-1.5 text-xs font-semibold',
                  room.low ? 'text-[#B45309]' : 'text-[#047857]',
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn('h-2 w-2 rounded-full', room.low ? 'bg-[#F59E0B]' : 'bg-[#10B981]')}
                />
                {room.beds}
              </span>
            </button>
          );
        })}
        <p className={cn('mt-1 text-xs leading-relaxed', MUTED)}>
          {audience === 'owners'
            ? 'Sample rooms. On your own listing you set the number of free beds.'
            : 'Sample rooms. Real listings show the free beds their owner last reported.'}
        </p>
      </div>
      <button
        type="button"
        onClick={onPreview}
        className={cn(
          'mt-auto inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-full bg-[#6D4AFF] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#5B38F5]',
          FOCUS_RING,
        )}
      >
        Preview Visit Request
        <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
      </button>
    </TrustCard>
  );
}
