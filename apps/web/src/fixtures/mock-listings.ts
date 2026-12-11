export interface PropertyListing {
  locationId?: string;
  categoryId?: string;
  id: string;
  name: string;
  tagline: string;
  area: string;
  address: string;
  campus: string;
  distanceToCampus: string;
  distanceMeters: number;
  monthlyRent: number;
  securityDeposit: number;
  sharingTypes: ('Single' | 'Double' | 'Triple')[];
  amenities: string[];
  gender: 'Boys' | 'Girls' | 'Co-ed';
  isVerified: boolean;
  isFeatured: boolean;
  availability: 'Available now' | 'Only 2 beds left' | '1 bed left' | 'Filling fast';
  availableBeds: number;
  rating: number;
  reviewCount: number;
  coverImage: string;
  coverImageAlt: string;
  ownerName: string;
  ownerPhoneMasked: string;
  updatedAt: string;
}

export const MOCK_LISTINGS: (PropertyListing & { locationId: string; categoryId: string })[] = [
  {
    id: 'prop-pg-001',
    locationId: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
    categoryId: 'c3d35e1c-573e-4465-a400-923790294a17',
    name: 'Pine Ridge Student Residency',
    tagline: 'Quiet, premium student living with scenic mountain balconies',
    area: 'Tadong',
    address: 'Near ICFAI University, 5th Mile, Tadong, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '350m from ICFAI University',
    distanceMeters: 350,
    monthlyRent: 7500,
    securityDeposit: 7500,
    sharingTypes: ['Single', 'Double'],
    amenities: [
      'High-speed WiFi',
      '3 Meals Included',
      'Geyser',
      'Attached Washroom',
      'Power Backup',
      'Laundry',
      'CCTV Security',
    ],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: true,
    availability: 'Only 2 beds left',
    availableBeds: 2,
    rating: 4.8,
    reviewCount: 24,
    coverImage:
      'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Pine Ridge Student Residency cozy furnished double room with study desks',
    ownerName: 'Tenzing Bhutia',
    ownerPhoneMasked: '+91 98*** **412',
    updatedAt: 'Updated yesterday',
  },
  {
    id: 'prop-pg-002',
    locationId: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
    categoryId: '2cc82ad7-5c10-4703-8ede-3d2ac1ced42a',
    name: 'Kanchenjunga Heights Boys PG',
    tagline: 'Spacious rooms with high-speed fiber internet and home-cooked meals',
    area: 'Tadong',
    address: 'Daragaon, Tadong, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '600m from ICFAI Sikkim',
    distanceMeters: 600,
    monthlyRent: 6500,
    securityDeposit: 6500,
    sharingTypes: ['Double', 'Triple'],
    amenities: [
      'High-speed WiFi',
      '3 Meals Included',
      'Geyser',
      'Power Backup',
      'Study Desk',
      'RO Water Purifier',
    ],
    gender: 'Boys',
    isVerified: true,
    isFeatured: false,
    availability: 'Available now',
    availableBeds: 4,
    rating: 4.6,
    reviewCount: 18,
    coverImage:
      'https://images.unsplash.com/photo-1595526114035-0d45ed16cfbf?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Bright twin sharing bedroom with wooden floors and wardrobes',
    ownerName: 'Karma Lepcha',
    ownerPhoneMasked: '+91 97*** **880',
    updatedAt: 'Updated 2 days ago',
  },
  {
    id: 'prop-pg-003',
    locationId: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
    categoryId: '94a3a262-d7e5-4ffa-a248-8797b0261d62',
    name: 'Orchid Villa Girls PG',
    tagline: 'Safe, gated accommodation with biometric entry and in-house warden',
    area: '5th Mile',
    address: 'Near Manipal Hospital junction, 5th Mile, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '800m from ICFAI Sikkim',
    distanceMeters: 800,
    monthlyRent: 8500,
    securityDeposit: 8500,
    sharingTypes: ['Single', 'Double'],
    amenities: [
      'High-speed WiFi',
      '3 Meals Included',
      'Geyser',
      'Attached Washroom',
      'Power Backup',
      'Laundry',
      'CCTV Security',
      'Biometric Access',
    ],
    gender: 'Girls',
    isVerified: true,
    isFeatured: true,
    availability: '1 bed left',
    availableBeds: 1,
    rating: 4.9,
    reviewCount: 31,
    coverImage:
      'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Orchid Villa clean single bedroom with natural mountain daylight',
    ownerName: 'Dolma Sherpa',
    ownerPhoneMasked: '+91 94*** **105',
    updatedAt: 'Updated 3 days ago',
  },
  {
    id: 'prop-pg-004',
    locationId: 'cdd1be6b-9646-4e72-87a3-ae4ebea8aa10',
    categoryId: 'c3d35e1c-573e-4465-a400-923790294a17',
    name: 'Mayal Valley Homestay & PG',
    tagline: 'Warm family atmosphere with dedicated study spaces and terrace garden',
    area: 'Ranipool',
    address: 'Bazaar Road, Ranipool, East Sikkim',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '1.8 km from ICFAI Sikkim',
    distanceMeters: 1800,
    monthlyRent: 5500,
    securityDeposit: 5000,
    sharingTypes: ['Double', 'Triple'],
    amenities: [
      'High-speed WiFi',
      '2 Meals Included',
      'Geyser',
      'RO Water Purifier',
      'Terrace Garden',
    ],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: false,
    availability: 'Available now',
    availableBeds: 5,
    rating: 4.5,
    reviewCount: 12,
    coverImage:
      'https://images.unsplash.com/photo-1540518614846-7ede433c4b13?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Comfortable triple bed accommodation with large windows',
    ownerName: 'Pemba Tamang',
    ownerPhoneMasked: '+91 98*** **339',
    updatedAt: 'Updated 5 days ago',
  },
  {
    id: 'prop-pg-005',
    locationId: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
    categoryId: 'c3d35e1c-573e-4465-a400-923790294a17',
    name: 'Alpine Nest Executive Student Living',
    tagline: 'Modern private studio rooms with kitchenette and soundproof windows',
    area: 'Tadong',
    address: 'Near Central Referral Hospital, Tadong, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '450m from ICFAI University',
    distanceMeters: 450,
    monthlyRent: 11000,
    securityDeposit: 11000,
    sharingTypes: ['Single'],
    amenities: [
      'High-speed WiFi',
      'Attached Washroom',
      'Kitchenette',
      'Geyser',
      'Power Backup',
      'Work Desk',
      'Laundry',
      'CCTV Security',
    ],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: true,
    availability: 'Only 2 beds left',
    availableBeds: 2,
    rating: 4.9,
    reviewCount: 15,
    coverImage:
      'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Modern minimalist studio room with private desk and en-suite bath',
    ownerName: 'Sonam Norbu',
    ownerPhoneMasked: '+91 96*** **722',
    updatedAt: 'Updated today',
  },
  {
    id: 'prop-pg-006',
    locationId: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
    categoryId: '57a3b1ff-6c57-4bf4-b4e9-3a82996d5012',
    name: 'Majhitar Riverside Student Hostel',
    tagline: 'Budget-friendly student rooms with meal plans and common recreation hall',
    area: 'Majhitar',
    address: 'Near SMIT Campus, Rangpo-Majhitar Highway',
    campus: 'Sikkim Manipal University',
    distanceToCampus: '300m from SMIT / 12 km from Gangtok',
    distanceMeters: 300,
    monthlyRent: 5000,
    securityDeposit: 5000,
    sharingTypes: ['Double', 'Triple'],
    amenities: [
      'WiFi',
      '3 Meals Included',
      'Geyser',
      'Power Backup',
      'Common TV Lounge',
      'Table Tennis',
    ],
    gender: 'Boys',
    isVerified: false,
    isFeatured: false,
    availability: 'Filling fast',
    availableBeds: 3,
    rating: 4.3,
    reviewCount: 9,
    coverImage:
      'https://images.unsplash.com/photo-1598928506311-c55ded91a20c?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Spacious student hostel room with double beds and study tables',
    ownerName: 'Rajesh Pradhan',
    ownerPhoneMasked: '+91 97*** **901',
    updatedAt: 'Updated 1 week ago',
  },
];

export const SIKKIM_AREAS = [
  'All Areas',
  'Tadong',
  '5th Mile',
  'Ranipool',
  'Majhitar',
  'Deorali',
] as const;

export const SHARING_TYPES = ['All', 'Single', 'Double', 'Triple'] as const;

export const AMENITIES_LIST = [
  'High-speed WiFi',
  '3 Meals Included',
  'Attached Washroom',
  'Geyser',
  'Power Backup',
  'Laundry',
  'CCTV Security',
  'RO Water Purifier',
] as const;

export interface StayCategory {
  id: string;
  name: string;
  subtitle: string;
  image: string;
  bgColor: string;
  textColor: string;
  iconName: 'Bed' | 'User' | 'Users' | 'Building';
}

export const STAY_CATEGORIES: StayCategory[] = [
  {
    id: 'cat-boys',
    name: 'Boys PG',
    subtitle: 'Verified male student stays',
    image:
      'https://images.unsplash.com/photo-1595526114035-0d45ed16cfbf?auto=format&fit=crop&w=600&q=80',
    bgColor: '#EDE9FE',
    textColor: '#5B21B6',
    iconName: 'Bed',
  },
  {
    id: 'cat-girls',
    name: 'Girls PG',
    subtitle: 'Secure gated female stays',
    image:
      'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=600&q=80',
    bgColor: '#FCE7F3',
    textColor: '#9D174D',
    iconName: 'User',
  },
  {
    id: 'cat-coliving',
    name: 'Co-living',
    subtitle: 'Shared spaces & community',
    image:
      'https://images.unsplash.com/photo-1502672260266-1c1ef2d93688?auto=format&fit=crop&w=600&q=80',
    bgColor: '#FEF3C7',
    textColor: '#92400E',
    iconName: 'Users',
  },
  {
    id: 'cat-hostels',
    name: 'Hostels',
    subtitle: 'Budget dorms & student hubs',
    image:
      'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=600&q=80',
    bgColor: '#E0F2FE',
    textColor: '#075985',
    iconName: 'Building',
  },
];

export const FEATURED_STAYS: PropertyListing[] = [
  {
    id: 'prop-featured-001',
    name: 'Mountain View Residency',
    tagline: 'Scenic hillside student living with spacious balconies and modern comfort',
    area: 'Tadong',
    address: 'Tadong, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '300m from ICFAI University',
    distanceMeters: 300,
    monthlyRent: 8500,
    securityDeposit: 8500,
    sharingTypes: ['Single', 'Double'],
    amenities: ['High-speed WiFi', '3 Meals Included', 'Geyser', 'Power Backup', 'CCTV Security'],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: true,
    availability: 'Only 2 beds left',
    availableBeds: 2,
    rating: 4.9,
    reviewCount: 42,
    coverImage:
      'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=1000&q=80',
    coverImageAlt: 'Mountain View Residency exterior with balconies in Tadong, Gangtok',
    ownerName: 'Tenzing Bhutia',
    ownerPhoneMasked: '+91 98*** **412',
    updatedAt: 'Updated today',
  },
  {
    id: 'prop-pg-001',
    name: 'Pine Ridge Student Residency',
    tagline: 'Quiet, premium student living with scenic valley balconies',
    area: 'Tadong',
    address: 'Near ICFAI University, 5th Mile, Tadong, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '350m from ICFAI University',
    distanceMeters: 350,
    monthlyRent: 7500,
    securityDeposit: 7500,
    sharingTypes: ['Single', 'Double'],
    amenities: [
      'High-speed WiFi',
      '3 Meals Included',
      'Geyser',
      'Attached Washroom',
      'Power Backup',
      'Laundry',
      'CCTV Security',
    ],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: true,
    availability: 'Only 2 beds left',
    availableBeds: 2,
    rating: 4.8,
    reviewCount: 24,
    coverImage:
      'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Pine Ridge Student Residency cozy furnished double room',
    ownerName: 'Tenzing Bhutia',
    ownerPhoneMasked: '+91 98*** **412',
    updatedAt: 'Updated yesterday',
  },
  {
    id: 'prop-pg-003',
    name: 'Orchid Villa Girls PG',
    tagline: 'Safe, gated accommodation with biometric entry and resident warden',
    area: '5th Mile',
    address: 'Near Manipal Hospital junction, 5th Mile, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '800m from ICFAI Sikkim',
    distanceMeters: 800,
    monthlyRent: 8500,
    securityDeposit: 8500,
    sharingTypes: ['Single', 'Double'],
    amenities: [
      'High-speed WiFi',
      '3 Meals Included',
      'Geyser',
      'Attached Washroom',
      'Power Backup',
      'Laundry',
      'CCTV Security',
    ],
    gender: 'Girls',
    isVerified: true,
    isFeatured: true,
    availability: '1 bed left',
    availableBeds: 1,
    rating: 4.9,
    reviewCount: 31,
    coverImage:
      'https://images.unsplash.com/photo-1522771739844-6a9f6d5f14af?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Clean single bedroom with natural mountain daylight',
    ownerName: 'Dolma Sherpa',
    ownerPhoneMasked: '+91 94*** **105',
    updatedAt: 'Updated 3 days ago',
  },
];

export const HANDPICKED_PROPERTIES: PropertyListing[] = [
  {
    id: 'prop-handpicked-001',
    name: 'Alpine Nest PG',
    tagline: 'Comfortable student stay with mountain views in peaceful Development Area',
    area: 'Development Area',
    address: 'Development Area, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '1.2 km from Gangtok Hub',
    distanceMeters: 1200,
    monthlyRent: 7500,
    securityDeposit: 7500,
    sharingTypes: ['Single', 'Double'],
    amenities: ['Wi-Fi', 'Furnished', 'Meals', 'Geyser', 'Power Backup'],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: false,
    availability: 'Available now',
    availableBeds: 3,
    rating: 4.8,
    reviewCount: 22,
    coverImage:
      'https://images.unsplash.com/photo-1566665797739-1674de7a421a?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Alpine Nest PG warm bedroom with scenic mountain window view',
    ownerName: 'Pema Wangchuk',
    ownerPhoneMasked: '+91 98*** **551',
    updatedAt: 'Updated today',
  },
  ...MOCK_LISTINGS,
];
