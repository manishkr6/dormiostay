// T-27 property detail sections. Every value shown comes from the public details response or the
// public catalog/search APIs; missing information is stated honestly and nothing is invented.
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router';
import {
  BadgeCheck,
  CalendarClock,
  Cigarette,
  Clock,
  Flag,
  GraduationCap,
  MapPin,
  Share2,
  Users,
  UtensilsCrossed,
  UserRound,
} from 'lucide-react';
import { amenityIcon } from '../../../lib/amenity-icons';
import { formatStraightLineDistance } from '../../../lib/distance-text';
import type { PublicInstitution } from '../../../lib/master-data-api';
import { formatRupees, sharingLabel, type RoomConfiguration } from '../../../lib/properties-api';
import type { PublicPropertyDetail } from '../../../lib/property-detail-api';
import {
  foodPolicyLabel,
  genderPolicyLabel,
  smokingPolicyLabel,
  visitorPolicyLabel,
} from '../../../lib/property-policy-labels';
import type { PublicPropertySearchItem } from '../../../lib/public-discovery-api';
import { cn } from '../../../lib/utils';
import { Badge } from '../../ui/badge';
import { PublicPropertyCard } from '../PublicPropertyCard';
import { SaveHeartButton } from '../SaveHeartButton';
import { PropertyCardSkeleton } from '../PropertyCardSkeleton';
import { PropertyLocationMap } from './PropertyLocationMap';
import {
  formatCurfew,
  localityText,
  rentText,
  scrollBehavior,
  type PropertySummary,
} from '../../../lib/property-detail-format';

// ---------------------------------------------------------------------------------------------
// Derived, display-only summaries
// ---------------------------------------------------------------------------------------------

// ---------------------------------------------------------------------------------------------
// Shared layout pieces
// ---------------------------------------------------------------------------------------------

export function DetailSection({
  id,
  title,
  description,
  children,
  className,
}: {
  id: string;
  title: string;
  description?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className={cn(
        'scroll-mt-[150px] border-t border-border pt-8 lg:scroll-mt-[136px] lg:pt-10',
        className,
      )}
    >
      <h2
        id={`${id}-heading`}
        tabIndex={-1}
        className="font-heading text-2xl font-bold text-primary-950 focus:outline-none"
      >
        {title}
      </h2>
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

const SECTION_LINKS = [
  { id: 'overview', label: 'Overview' },
  { id: 'rooms', label: 'Rooms' },
  { id: 'amenities', label: 'Amenities' },
  { id: 'house-rules', label: 'House rules' },
  { id: 'location', label: 'Location' },
] as const;

/** In-page navigation that clears the sticky header and moves focus to the section heading. */
export function SectionNav() {
  const go = (id: string) => {
    const section = document.getElementById(id);
    if (!section) return;
    section.scrollIntoView({ behavior: scrollBehavior(), block: 'start' });
    document.getElementById(`${id}-heading`)?.focus({ preventScroll: true });
  };
  return (
    <nav
      aria-label="Property sections"
      className="z-20 -mx-4 mt-6 border-b border-border bg-canvas px-4 sm:-mx-6 sm:px-6 lg:sticky lg:top-[var(--nav-offset)] lg:mx-0 lg:mt-8 lg:px-0"
    >
      <ul className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {SECTION_LINKS.map((link) => (
          <li key={link.id} className="shrink-0">
            <a
              href={`#${link.id}`}
              onClick={(event) => {
                event.preventDefault();
                go(link.id);
              }}
              className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-semibold text-muted transition hover:border-primary-600 hover:text-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600 focus-visible:ring-inset"
            >
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function PropertyBadges({ detail }: { detail: PublicPropertyDetail }) {
  const gender = genderPolicyLabel(detail.gender_policy);
  return (
    <div className="flex flex-wrap gap-2">
      {detail.verification_status === 'verified' && (
        <Badge tone="success" className="gap-1">
          <BadgeCheck className="h-3.5 w-3.5" aria-hidden="true" />
          Verified
        </Badge>
      )}
      {detail.category_name && <Badge tone="brand">{detail.category_name}</Badge>}
      {gender && <Badge>{gender}</Badge>}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Info card (desktop) and sticky action bar (mobile)
// ---------------------------------------------------------------------------------------------

export interface PropertyActionsProps {
  /** Null for owners: only student accounts can request visits. */
  onRequestVisit: (() => void) | null;
  onShare: (() => void) | null;
  onReport: () => void;
  /** Show the T-28 Save control (never on Owner/Admin previews). */
  canSave?: boolean;
}

export function PropertyInfoCard({
  detail,
  summary,
  actions,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
  actions: PropertyActionsProps;
}) {
  const rent = rentText(summary);
  const locality = localityText(detail);
  return (
    <div className="rounded-[24px] border border-border bg-surface p-6 shadow-pop">
      <PropertyBadges detail={detail} />
      <h1 className="mt-3 font-heading text-[28px] leading-tight font-bold text-primary-950">
        {detail.name}
      </h1>
      {locality && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-muted">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" aria-hidden="true" />
          {locality}
        </p>
      )}
      <div className="mt-5 border-t border-border pt-5">
        {rent ? (
          <p className="text-sm text-muted">
            Monthly rent
            <span className="mt-0.5 block font-heading text-[26px] leading-tight font-bold whitespace-nowrap text-primary-900">
              {rent}
              <span className="ml-1 font-sans text-sm font-medium text-muted">/ month</span>
            </span>
          </p>
        ) : (
          <p className="text-sm font-semibold text-ink">Rent not listed yet</p>
        )}
        <AvailabilityLine summary={summary} className="mt-3" />
      </div>
      <div className="mt-6 grid gap-2">
        {actions.onRequestVisit && (
          <button
            type="button"
            onClick={actions.onRequestVisit}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-primary-600 px-6 text-sm font-semibold text-white shadow-sm transition hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/40"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Request a visit
          </button>
        )}
        {actions.canSave && (
          <SaveHeartButton propertyId={detail.id} propertyName={detail.name} variant="full" />
        )}
        {actions.onShare && (
          <button
            type="button"
            onClick={actions.onShare}
            className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-border px-6 text-sm font-semibold text-primary-900 transition hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/40"
          >
            <Share2 className="h-4 w-4" aria-hidden="true" />
            Share
          </button>
        )}
      </div>
      <p className="mt-4 text-center text-xs text-muted">
        No booking or payment on DormioStay — talk to the owner before you decide.
      </p>
    </div>
  );
}

function AvailabilityLine({
  summary,
  className,
}: {
  summary: PropertySummary;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)}>
      {summary.availability ? (
        <Badge tone={summary.availability.tone}>{summary.availability.label}</Badge>
      ) : (
        <span className="text-muted">Availability not listed yet</span>
      )}
      <span className="inline-flex items-center gap-1 text-xs text-muted">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        {summary.freshness.text}
      </span>
    </div>
  );
}

/** Mobile summary shown under the carousel (the desktop card is not simply shrunk). */
export function MobilePropertySummary({
  detail,
  summary,
  onShare,
  canSave = false,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
  onShare: (() => void) | null;
  canSave?: boolean;
}) {
  const rent = rentText(summary);
  const locality = localityText(detail);
  return (
    <div className="pt-5">
      <PropertyBadges detail={detail} />
      <div className="mt-3 flex items-start justify-between gap-3">
        <h1 className="font-heading text-[26px] leading-tight font-bold text-primary-950">
          {detail.name}
        </h1>
        <div className="flex shrink-0 items-center gap-2">
          {canSave && (
            <SaveHeartButton propertyId={detail.id} propertyName={detail.name} variant="icon" />
          )}
          {onShare && (
            <button
              type="button"
              onClick={onShare}
              aria-label={`Share ${detail.name}`}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-primary-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {locality && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-muted">
          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-primary-600" aria-hidden="true" />
          {locality}
        </p>
      )}
      <p className="mt-3 text-base font-semibold text-primary-900">
        {rent ? (
          <>
            {rent} <span className="text-sm font-normal whitespace-nowrap text-muted">/ month</span>
          </>
        ) : (
          'Rent not listed yet'
        )}
      </p>
      <AvailabilityLine summary={summary} className="mt-2" />
    </div>
  );
}

export function MobileActionBar({
  summary,
  onRequestVisit,
}: {
  summary: PropertySummary;
  onRequestVisit: (() => void) | null;
}) {
  const rent = summary.minRent === null ? null : formatRupees(summary.minRent);
  return (
    <div
      role="region"
      aria-label={onRequestVisit ? 'Rent and visit request' : 'Rent'}
      className="sticky bottom-0 z-30 -mx-4 mt-10 border-t border-border bg-surface/95 px-4 pt-3 pb-[max(12px,env(safe-area-inset-bottom))] shadow-pop backdrop-blur sm:-mx-6 sm:px-6 lg:hidden"
    >
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-xs leading-tight text-muted">
          {rent ? (
            <>
              {summary.minRent !== summary.maxRent && <span className="block">From</span>}
              <span className="font-heading text-lg font-bold whitespace-nowrap text-primary-900">
                {rent}
              </span>
              <span className="whitespace-nowrap"> / month</span>
            </>
          ) : (
            <span className="font-semibold text-ink">Rent not listed yet</span>
          )}
        </p>
        {onRequestVisit && (
          <button
            type="button"
            onClick={onRequestVisit}
            className="inline-flex min-h-12 shrink-0 items-center justify-center gap-2 rounded-full bg-primary-600 px-5 text-sm font-semibold text-white hover:bg-primary-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary-600/40"
          >
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            Request a visit
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------
// Content sections
// ---------------------------------------------------------------------------------------------

export function OverviewSection({
  detail,
  summary,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
}) {
  const facts: { label: string; value: string }[] = [];
  if (summary.roomCount > 0) {
    facts.push({
      label: 'Room types',
      value: `${summary.roomCount} ${summary.roomCount === 1 ? 'option' : 'options'}`,
    });
    facts.push({
      label: 'Beds available',
      value: `${summary.availableBeds} of ${summary.totalBeds}`,
    });
  }
  if (detail.category_name) facts.push({ label: 'Stay type', value: detail.category_name });
  const gender = genderPolicyLabel(detail.gender_policy);
  if (gender) facts.push({ label: 'For', value: gender });
  return (
    <DetailSection id="overview" title="About this stay" className="border-t-0 pt-6 lg:pt-8">
      {detail.description?.trim() ? (
        <p className="max-w-[68ch] text-base leading-relaxed whitespace-pre-line text-ink">
          {detail.description}
        </p>
      ) : (
        <p className="text-sm text-muted">The owner hasn’t added a description yet.</p>
      )}
      {facts.length > 0 && (
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {facts.map((fact) => (
            <div key={fact.label} className="rounded-2xl bg-surface p-4 ring-1 ring-border">
              <dt className="text-xs text-muted">{fact.label}</dt>
              <dd className="mt-1 text-sm font-semibold text-primary-950">{fact.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="mt-4 inline-flex items-center gap-1.5 text-xs text-muted">
        <Clock className="h-3.5 w-3.5" aria-hidden="true" />
        {summary.freshness.text}
      </p>
    </DetailSection>
  );
}

function roomStatus(room: RoomConfiguration) {
  return room.available_beds > 0
    ? {
        label: `${room.available_beds} ${room.available_beds === 1 ? 'bed' : 'beds'} free`,
        tone: 'success' as const,
      }
    : { label: 'Full', tone: 'warning' as const };
}

export function RoomsSection({
  rooms,
  canRequestVisit = true,
}: {
  rooms: readonly RoomConfiguration[];
  canRequestVisit?: boolean;
}) {
  return (
    <DetailSection
      id="rooms"
      title="Rooms and pricing"
      description="Monthly rent and refundable security deposit, as listed by the owner."
    >
      {rooms.length === 0 ? (
        <p className="rounded-2xl bg-surface p-5 text-sm text-muted ring-1 ring-border">
          The owner hasn’t listed room options yet.
          {canRequestVisit && ' Request a visit to ask about rooms and rent.'}
        </p>
      ) : (
        <>
          <div className="hidden overflow-hidden rounded-2xl bg-surface ring-1 ring-border sm:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Room options with rent, deposit and availability
              </caption>
              <thead className="bg-surface-muted text-xs tracking-wide text-muted uppercase">
                <tr>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Room type
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Monthly rent
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Deposit
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Beds
                  </th>
                  <th scope="col" className="px-5 py-3 font-semibold">
                    Availability
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rooms.map((room) => {
                  const status = roomStatus(room);
                  return (
                    <tr key={room.id}>
                      <th
                        scope="row"
                        className="px-5 py-4 align-top font-semibold text-primary-950"
                      >
                        {sharingLabel(room.sharing_type)}
                        {room.description && (
                          <span className="mt-1 block text-xs font-normal text-muted">
                            {room.description}
                          </span>
                        )}
                        {room.additional_charges && (
                          <span className="mt-1 block text-xs font-normal text-muted">
                            Extra charges: {room.additional_charges}
                          </span>
                        )}
                      </th>
                      <td className="px-5 py-4 align-top font-semibold text-primary-900">
                        {formatRupees(room.monthly_rent)}
                      </td>
                      <td className="px-5 py-4 align-top text-ink">
                        {formatRupees(room.security_deposit)}
                      </td>
                      <td className="px-5 py-4 align-top text-ink">
                        {room.available_beds} of {room.total_beds} available
                      </td>
                      <td className="px-5 py-4 align-top">
                        <Badge tone={status.tone}>{status.label}</Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <ul className="grid gap-3 sm:hidden">
            {rooms.map((room) => {
              const status = roomStatus(room);
              return (
                <li key={room.id} className="rounded-2xl bg-surface p-4 ring-1 ring-border">
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-semibold text-primary-950">
                      {sharingLabel(room.sharing_type)}
                    </h3>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>
                  {room.description && (
                    <p className="mt-1 text-xs text-muted">{room.description}</p>
                  )}
                  <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
                    <div>
                      <dt className="text-xs text-muted">Rent / month</dt>
                      <dd className="font-semibold text-primary-900">
                        {formatRupees(room.monthly_rent)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">Deposit</dt>
                      <dd className="text-ink">{formatRupees(room.security_deposit)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-muted">Beds</dt>
                      <dd className="text-ink">
                        {room.available_beds} of {room.total_beds}
                      </dd>
                    </div>
                  </dl>
                  {room.additional_charges && (
                    <p className="mt-2 text-xs text-muted">
                      Extra charges: {room.additional_charges}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </DetailSection>
  );
}

export function AmenitiesSection({ detail }: { detail: PublicPropertyDetail }) {
  const amenities = detail.amenities ?? [];
  return (
    <DetailSection id="amenities" title="Amenities">
      {amenities.length === 0 ? (
        <p className="text-sm text-muted">
          {detail.amenity_ids.length > 0
            ? 'Amenity details are unavailable right now.'
            : 'The owner hasn’t listed amenities yet.'}
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {amenities.map((amenity) => {
            const Icon = amenityIcon(amenity.name, amenity.icon);
            return (
              <li
                key={amenity.id}
                className="flex min-h-12 items-center gap-3 rounded-2xl bg-surface px-3 py-2.5 text-sm font-medium text-ink ring-1 ring-border"
              >
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-primary-100 text-primary-700">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </span>
                {amenity.name}
              </li>
            );
          })}
        </ul>
      )}
    </DetailSection>
  );
}

export function HouseRulesSection({ detail }: { detail: PublicPropertyDetail }) {
  const rules = [
    { label: 'Who can stay', icon: UserRound, value: genderPolicyLabel(detail.gender_policy) },
    { label: 'Food', icon: UtensilsCrossed, value: foodPolicyLabel(detail.food_policy) },
    { label: 'Visitors', icon: Users, value: visitorPolicyLabel(detail.visitor_policy) },
    {
      label: 'Curfew',
      icon: Clock,
      value:
        formatCurfew(detail.curfew_time) ??
        (detail.curfew_time === null ? 'No curfew listed' : null),
    },
    { label: 'Smoking', icon: Cigarette, value: smokingPolicyLabel(detail.smoking_policy) },
  ];
  return (
    <DetailSection id="house-rules" title="House rules">
      <dl className="grid gap-3 sm:grid-cols-2">
        {rules.map((rule) => (
          <div
            key={rule.label}
            className="flex items-center gap-3 rounded-2xl bg-surface px-4 py-3 ring-1 ring-border"
          >
            <rule.icon className="h-5 w-5 shrink-0 text-primary-600" aria-hidden="true" />
            <div>
              <dt className="text-xs text-muted">{rule.label}</dt>
              <dd className={cn('text-sm font-semibold', rule.value ? 'text-ink' : 'text-muted')}>
                {rule.value ?? 'Not specified by the owner'}
              </dd>
            </div>
          </div>
        ))}
      </dl>
    </DetailSection>
  );
}

export interface InstitutionChoice {
  institutions: readonly PublicInstitution[];
  status: 'loading' | 'error' | 'ready';
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onRetry: () => void;
  notice: string | null;
  /** True while the distance for a newly chosen campus is loading. */
  pending: boolean;
}

export function LocationSection({
  detail,
  summary,
  institution,
}: {
  detail: PublicPropertyDetail;
  summary: PropertySummary;
  institution: InstitutionChoice;
}) {
  const selectId = useId();
  const location = detail.location;
  const distance = formatStraightLineDistance(detail);
  const hasCoordinates =
    location !== null &&
    Number.isFinite(location.public_latitude) &&
    Number.isFinite(location.public_longitude);
  const exact = location?.is_exact_location === true;
  const selectedName = institution.institutions.find((i) => i.id === institution.selectedId)?.name;
  return (
    <DetailSection id="location" title="Location">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_260px]">
        {hasCoordinates && location ? (
          <PropertyLocationMap
            propertyId={detail.id}
            propertyName={detail.name}
            latitude={location.public_latitude}
            longitude={location.public_longitude}
            isExactLocation={exact}
            startingMonthlyRent={summary.minRent}
            className="h-[300px] sm:h-[360px]"
          />
        ) : (
          <p className="flex items-center rounded-2xl bg-surface p-5 text-sm text-muted ring-1 ring-border">
            The owner hasn’t shared a public location for this stay yet.
          </p>
        )}
        <div className="space-y-4 text-sm">
          {location && (
            <div>
              <h3 className="font-semibold text-primary-950">Area</h3>
              <p className="mt-1 text-ink">{localityText(detail)}</p>
              {location.landmark && <p className="mt-1 text-muted">Near {location.landmark}</p>}
              <p className="mt-2">
                <Badge tone={exact ? 'info' : 'neutral'}>
                  {exact ? 'Exact location' : 'Approximate area'}
                </Badge>
              </p>
              <p className="mt-2 text-xs text-muted">
                {exact
                  ? 'The owner has chosen to show this stay’s location on the map.'
                  : 'The map shows the general area only, not the exact building.'}
              </p>
            </div>
          )}
          <div>
            <label
              htmlFor={selectId}
              className="flex items-center gap-1.5 font-semibold text-primary-950"
            >
              <GraduationCap className="h-4 w-4 text-primary-600" aria-hidden="true" />
              Distance to your campus
            </label>
            {institution.status === 'error' ? (
              <p className="mt-2 text-muted">
                The campus list couldn’t load.{' '}
                <button
                  type="button"
                  onClick={institution.onRetry}
                  className="min-h-11 font-semibold text-primary-700 underline underline-offset-2"
                >
                  Retry
                </button>
              </p>
            ) : (
              <select
                id={selectId}
                className="control mt-2 min-h-11 w-full"
                value={institution.selectedId ?? ''}
                disabled={institution.status === 'loading'}
                onChange={(event) => institution.onSelect(event.target.value || null)}
              >
                <option value="">
                  {institution.status === 'loading' ? 'Loading campuses…' : 'Choose a campus'}
                </option>
                {institution.institutions.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            )}
            {institution.notice && (
              <p role="status" className="mt-2 text-xs text-warning-text">
                {institution.notice}
              </p>
            )}
            <p className="mt-2 text-ink" aria-live="polite">
              {institution.pending
                ? 'Calculating distance…'
                : institution.selectedId
                  ? (distance ??
                    `Distance to ${selectedName ?? 'this campus'} isn’t available because a public location is missing.`)
                  : 'Choose a campus to see the straight-line distance.'}
            </p>
            {distance && !institution.pending && (
              <p className="mt-1 text-xs text-muted">
                Straight-line (as the crow flies), not travel or road distance.
              </p>
            )}
          </div>
        </div>
      </div>
    </DetailSection>
  );
}

export function SimilarPropertiesSection({
  locationName,
  status,
  items,
  institutionId,
  onRetry,
  searchHref,
}: {
  locationName: string | null;
  status: 'loading' | 'error' | 'ready';
  items: readonly PublicPropertySearchItem[];
  institutionId: string | null;
  onRetry: () => void;
  searchHref: string;
}) {
  return (
    <section aria-labelledby="similar-heading" className="mt-14 border-t border-border pt-10">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h2 id="similar-heading" className="font-heading text-2xl font-bold text-primary-950">
          {locationName ? `More stays in ${locationName}` : 'More stays nearby'}
        </h2>
        <Link
          to={searchHref}
          className="inline-flex min-h-11 items-center text-sm font-semibold text-primary-700 underline-offset-2 hover:underline"
        >
          See all stays
        </Link>
      </div>
      <div className="mt-6">
        {status === 'loading' ? (
          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4" aria-busy="true">
            {[0, 1, 2, 3].map((i) => (
              <PropertyCardSkeleton key={i} className={i > 1 ? 'hidden lg:flex' : ''} />
            ))}
          </div>
        ) : status === 'error' ? (
          <p className="text-sm text-muted">
            Similar stays couldn’t load.{' '}
            <button
              type="button"
              onClick={onRetry}
              className="min-h-11 font-semibold text-primary-700 underline underline-offset-2"
            >
              Retry
            </button>
          </p>
        ) : items.length === 0 ? (
          <p className="text-sm text-muted">No other stays are listed in this area yet.</p>
        ) : (
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {items.map((item) => (
              <li key={item.id} className="flex">
                <PublicPropertyCard
                  item={item}
                  headingLevel="h3"
                  institutionId={institutionId}
                  className="w-full"
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

export function ReportLink({ onReport }: { onReport: () => void }) {
  return (
    <button
      type="button"
      onClick={onReport}
      className="mt-10 inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-muted underline-offset-2 hover:text-primary-900 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-600"
    >
      <Flag className="h-3.5 w-3.5" aria-hidden="true" />
      Report this listing
    </button>
  );
}
