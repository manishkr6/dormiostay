import type { FeaturedStayItem } from '../components/home/FeaturedStaySection';
import type { OfferCardItem } from '../components/home/OffersSection';
import type { TestimonialItem } from '../components/home/TestimonialsSection';
import pgRoom1 from './dev-assets/pg-room-1.webp';
import pgRoom2 from './dev-assets/pg-room-2.webp';
import offerHimalayan from './dev-assets/offer-himalayan.webp';
import offerChristmas from './dev-assets/offer-christmas.webp';
import offerNewYear from './dev-assets/offer-newyear.webp';
import offerReferral from './dev-assets/offer-referral.webp';

export const DIAGNOSTIC_FEATURED_STAYS: FeaturedStayItem[] = [
  {
    isSponsored: true,
    summary:
      'Illustrative featured preview: bright student PG in Lower Tadong with mountain views, study desks, and shared kitchen access.',
    property: {
      id: 'diag-feat-1',
      name: 'Kanchenjunga View Student PG',
      slug: 'kanchenjunga-view-student-pg',
      category_id: 'diag-cat-pg',
      category_name: 'PG',
      gender_policy: 'girls',
      verification_status: 'verified',
      published_at: '2026-12-10T00:00:00Z',
      updated_at: '2026-12-12T00:00:00Z',
      last_availability_update_at: '2026-12-12T00:00:00Z',
      starting_monthly_rent: 6500,
      matching_available_beds: 3,
      total_available_beds: 3,
      sharing_types: ['double', 'triple'],
      location: {
        location_id: '22222222-2222-4222-8222-222222222222',
        location_name: 'Tadong',
        public_address_text: 'Lower Tadong, Gangtok',
        public_latitude: 27.31,
        public_longitude: 88.6,
        landmark: 'Near Tadong College',
        is_exact_location: false,
      },
      cover_image: {
        url: pgRoom1,
        alt_text: 'Diagnostic illustration of a student PG room with mountain view',
      },
      amenities: [
        { id: 'diag-am-1', name: 'WiFi', icon: 'wifi' },
        { id: 'diag-am-2', name: 'Meals Included', icon: 'utensils' },
        { id: 'diag-am-3', name: 'Geyser', icon: 'flame' },
      ],
      distance_km: null,
      distance_is_approximate: null,
      distance_label: null,
    },
  },
  {
    isSponsored: true,
    summary:
      'Illustrative featured preview: twin-sharing student hostel in Deorali with natural daylight and dedicated study tables.',
    property: {
      id: 'diag-feat-2',
      name: 'Deorali Pine Crest Hostel',
      slug: 'deorali-pine-crest-hostel',
      category_id: 'diag-cat-pg',
      category_name: 'Hostel',
      gender_policy: 'boys',
      verification_status: 'verified',
      published_at: '2026-12-09T00:00:00Z',
      updated_at: '2026-12-11T00:00:00Z',
      last_availability_update_at: '2026-12-11T00:00:00Z',
      starting_monthly_rent: 5800,
      matching_available_beds: 4,
      total_available_beds: 4,
      sharing_types: ['double', 'four'],
      location: {
        location_id: '33333333-3333-4333-8333-333333333333',
        location_name: 'Deorali',
        public_address_text: 'Deorali Bazaar Road, Gangtok',
        public_latitude: 27.32,
        public_longitude: 88.605,
        landmark: 'Near Ropeway',
        is_exact_location: false,
      },
      cover_image: {
        url: pgRoom2,
        alt_text: 'Diagnostic illustration of a twin-sharing student hostel room',
      },
      amenities: [
        { id: 'diag-am-1', name: 'WiFi', icon: 'wifi' },
        { id: 'diag-am-3', name: 'Geyser', icon: 'flame' },
      ],
      distance_km: null,
      distance_is_approximate: null,
      distance_label: null,
    },
  },
];

export const DIAGNOSTIC_OFFERS: OfferCardItem[] = [
  {
    id: 'diag-offer-1',
    title: 'First Stay Offer',
    discountLabel: 'Flat ₹1,000 OFF',
    description: 'On your first eligible stay.',
    code: 'FIRST1000',
    eligibility:
      'Diagnostic preview only: illustrative first-stay voucher for future T-49 promotional support. Copying a code does not apply a discount.',
    tone: 'lavender',
    iconName: 'star',
    artworkUrl: offerHimalayan,
    href: '/search?verified_only=true',
  },
  {
    id: 'diag-offer-2',
    title: 'Christmas Offer',
    discountLabel: '15% OFF',
    description: 'Selected Christmas accommodation offers.',
    code: 'XMAS15',
    eligibility:
      'Diagnostic preview only: illustrative seasonal voucher for future T-49 promotions. No active commercial redemption is enabled.',
    tone: 'peach',
    iconName: 'tree',
    artworkUrl: offerChristmas,
    href: '/search',
  },
  {
    id: 'diag-offer-3',
    title: 'New Year Special',
    discountLabel: 'Flat ₹2,000 OFF',
    description: 'Start 2027 with special stay savings.',
    code: 'NEWYEAR2K',
    eligibility:
      'Diagnostic preview only: illustrative New Year offer layout for future T-49 campaigns. No active discount is applied.',
    tone: 'violet',
    iconName: 'sparkles',
    artworkUrl: offerNewYear,
    href: '/search',
  },
  {
    id: 'diag-offer-4',
    title: 'Refer & Save',
    discountLabel: '₹500 OFF',
    description: 'Illustrative referral savings for you and your friend.',
    code: 'REFER500',
    eligibility:
      'Diagnostic preview only: referral tracking, rewards, and redemption belong to future tickets and are not active.',
    tone: 'mint',
    iconName: 'users',
    artworkUrl: offerReferral,
    href: '/search',
  },
];

export const DIAGNOSTIC_TESTIMONIALS: TestimonialItem[] = [
  {
    id: 'diag-test-1',
    displayName: 'Ananya S.',
    institution: "Bachelor's Student (Sample)",
    locationLabel: 'Gangtok',
    quote:
      'Sample review: transparent monthly rent, clear amenities, and bed availability made shortlisting student stays in Gangtok much simpler.',
    isPlaceholder: true,
  },
  {
    id: 'diag-test-2',
    displayName: 'Rohan M.',
    institution: 'Engineering Student (Sample)',
    locationLabel: 'Sichey',
    quote:
      'Sample review: comparing verified listings, room-sharing options, and public area details helped narrow down suitable stays within budget.',
    isPlaceholder: true,
  },
  {
    id: 'diag-test-3',
    displayName: 'Priya K.',
    institution: 'Postgraduate Student (Sample)',
    locationLabel: 'Ranipool',
    quote:
      'Sample review: privacy-safe location information and clear rent breakdowns gave helpful context before requesting a visit.',
    isPlaceholder: true,
  },
  {
    id: 'diag-test-4',
    displayName: 'Siddharth T.',
    institution: 'Management Student (Sample)',
    locationLabel: 'Tadong',
    quote:
      'Sample review: campus-focused search and clean sharing filters made it easy to explore PGs and hostels near Tadong.',
    isPlaceholder: true,
  },
];
