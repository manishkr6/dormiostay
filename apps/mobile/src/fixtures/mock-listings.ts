export interface RoomConfiguration {
  id: string;
  sharingType: 'Single' | 'Double' | 'Triple';
  monthlyRent: number;
  securityDeposit: number;
  totalBeds: number;
  availableBeds: number;
  amenities: string[];
}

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
  roomConfigurations: RoomConfiguration[];
  houseRules: string[];
}

export const MOCK_LISTINGS: (PropertyListing & { locationId: string; categoryId: string })[] = [
  {
    id: 'prop-pg-001',
    locationId: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
    categoryId: 'c3d35e1c-573e-4465-a400-923790294a17',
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
      'Geyser / Hot Water',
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
    roomConfigurations: [
      {
        id: 'room-01',
        sharingType: 'Single',
        monthlyRent: 9500,
        securityDeposit: 9500,
        totalBeds: 4,
        availableBeds: 1,
        amenities: ['Private Balcony', 'Study Table', 'Attached Bath'],
      },
      {
        id: 'room-02',
        sharingType: 'Double',
        monthlyRent: 7500,
        securityDeposit: 7500,
        totalBeds: 8,
        availableBeds: 1,
        amenities: ['Twin Wardrobes', 'Shared Balcony'],
      },
    ],
    houseRules: [
      'Gate closes at 9:30 PM (Campus security guidelines)',
      'Visitors permitted in ground floor lounge until 7:00 PM',
      'Strictly non-smoking premises',
      'Quiet study hours after 10:00 PM',
    ],
  },
  {
    id: 'prop-pg-002',
    locationId: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
    categoryId: '2cc82ad7-5c10-4703-8ede-3d2ac1ced42a',
    name: 'Kanchenjunga Heights Boys PG',
    tagline: 'Spacious rooms with high-speed fiber internet and home-cooked food',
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
      'Geyser / Hot Water',
      'Power Backup',
      'CCTV Security',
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
    coverImageAlt: 'Bright twin sharing bedroom with wooden floors',
    ownerName: 'Karma Lepcha',
    ownerPhoneMasked: '+91 97*** **880',
    updatedAt: 'Updated 2 days ago',
    roomConfigurations: [
      {
        id: 'room-03',
        sharingType: 'Double',
        monthlyRent: 6500,
        securityDeposit: 6500,
        totalBeds: 6,
        availableBeds: 2,
        amenities: ['Attached Washroom', 'Study Desk'],
      },
      {
        id: 'room-04',
        sharingType: 'Triple',
        monthlyRent: 5500,
        securityDeposit: 5500,
        totalBeds: 9,
        availableBeds: 2,
        amenities: ['Spacious Wardrobe'],
      },
    ],
    houseRules: [
      'Gate closes at 10:00 PM',
      'Fresh hot meals served in dining hall',
      'Cleanliness inspection every Saturday',
    ],
  },
  {
    id: 'prop-pg-003',
    locationId: 'b138d8f0-e5bc-46a8-a46a-37529daba78d',
    categoryId: '94a3a262-d7e5-4ffa-a248-8797b0261d62',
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
      'Geyser / Hot Water',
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
    roomConfigurations: [
      {
        id: 'room-05',
        sharingType: 'Single',
        monthlyRent: 10000,
        securityDeposit: 10000,
        totalBeds: 4,
        availableBeds: 0,
        amenities: ['Private Balcony', 'Attached Bath'],
      },
      {
        id: 'room-06',
        sharingType: 'Double',
        monthlyRent: 8500,
        securityDeposit: 8500,
        totalBeds: 6,
        availableBeds: 1,
        amenities: ['Study Desk', 'Individual Locker'],
      },
    ],
    houseRules: [
      'Strict biometric access control',
      'Gate closes at 9:00 PM',
      '24/7 on-site female warden',
    ],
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
    amenities: ['High-speed WiFi', 'Geyser / Hot Water', 'RO Water Purifier', 'Power Backup'],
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
    roomConfigurations: [
      {
        id: 'room-07',
        sharingType: 'Double',
        monthlyRent: 5500,
        securityDeposit: 5000,
        totalBeds: 6,
        availableBeds: 3,
        amenities: ['Valley View', 'Shared Bath'],
      },
    ],
    houseRules: ['Family environment', 'Gate closes at 9:30 PM'],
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
      'Geyser / Hot Water',
      'Power Backup',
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
    coverImageAlt: 'Modern minimalist studio room with private desk',
    ownerName: 'Sonam Norbu',
    ownerPhoneMasked: '+91 96*** **722',
    updatedAt: 'Updated today',
    roomConfigurations: [
      {
        id: 'room-08',
        sharingType: 'Single',
        monthlyRent: 11000,
        securityDeposit: 11000,
        totalBeds: 5,
        availableBeds: 2,
        amenities: ['Private Kitchenette', 'Work Desk', 'En-suite Bathroom'],
      },
    ],
    houseRules: ['Self-catering or optional tiffin service', '24/7 keycard access'],
  },
  {
    id: 'prop-pg-006',
    locationId: '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd',
    categoryId: '57a3b1ff-6c57-4bf4-b4e9-3a82996d5012',
    name: 'Majhitar Riverside Student Hostel',
    tagline: 'Budget-friendly student rooms with meal plans and recreation hall',
    area: 'Majhitar',
    address: 'Near SMIT Campus, Rangpo-Majhitar Highway',
    campus: 'Sikkim Manipal University',
    distanceToCampus: '300m from SMIT / 12 km from Gangtok',
    distanceMeters: 300,
    monthlyRent: 5000,
    securityDeposit: 5000,
    sharingTypes: ['Double', 'Triple'],
    amenities: ['High-speed WiFi', '3 Meals Included', 'Geyser / Hot Water', 'Power Backup'],
    gender: 'Boys',
    isVerified: false,
    isFeatured: false,
    availability: 'Filling fast',
    availableBeds: 3,
    rating: 4.3,
    reviewCount: 9,
    coverImage:
      'https://images.unsplash.com/photo-1598928506311-c55ded91a20c?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Hostel room with double beds and study desks',
    ownerName: 'Rajesh Pradhan',
    ownerPhoneMasked: '+91 97*** **901',
    updatedAt: 'Updated 1 week ago',
    roomConfigurations: [
      {
        id: 'room-09',
        sharingType: 'Double',
        monthlyRent: 5000,
        securityDeposit: 5000,
        totalBeds: 8,
        availableBeds: 3,
        amenities: ['Study Desk', 'Campus Proximity'],
      },
    ],
    houseRules: ['Walking distance to SMIT gate', 'Gate closes at 9:00 PM'],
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
  'Geyser / Hot Water',
  'Attached Washroom',
  'Power Backup',
  'Laundry',
  'CCTV Security',
  'RO Water Purifier',
] as const;

export interface MockVisit {
  id: string;
  propertyId: string;
  propertyName: string;
  propertyArea: string;
  propertyDistance: string;
  dateIST: string;
  timeSlot: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'completed';
  ownerName: string;
  ownerPhone: string;
}

export const MOCK_VISITS: MockVisit[] = [
  {
    id: 'visit-001',
    propertyId: 'prop-pg-001',
    propertyName: 'Pine Ridge Student Residency',
    propertyArea: 'Tadong',
    propertyDistance: '350m from ICFAI University',
    dateIST: 'Tomorrow, 30 Nov 2026',
    timeSlot: '2:30 PM – 3:30 PM',
    status: 'confirmed',
    ownerName: 'Tenzing Bhutia',
    ownerPhone: '+91 98000 12345',
  },
  {
    id: 'visit-002',
    propertyId: 'prop-pg-003',
    propertyName: 'Orchid Villa Girls PG',
    propertyArea: '5th Mile',
    propertyDistance: '800m from ICFAI Sikkim',
    dateIST: 'Friday, 4 Dec 2026',
    timeSlot: '11:00 AM – 12:00 PM',
    status: 'pending',
    ownerName: 'Dolma Sherpa',
    ownerPhone: '+91 94000 54321',
  },
];

export interface MockOwnerProperty {
  id: string;
  name: string;
  area: string;
  totalRooms: number;
  totalBeds: number;
  availableBeds: number;
  monthlyRent: number;
  status: 'published' | 'draft' | 'under_review';
  isVerified: boolean;
}

export const MOCK_OWNER_PROPERTIES: MockOwnerProperty[] = [
  {
    id: 'owner-prop-01',
    name: 'Pine Ridge Student Residency',
    area: 'Tadong, Gangtok',
    totalRooms: 12,
    totalBeds: 24,
    availableBeds: 2,
    monthlyRent: 7500,
    status: 'published',
    isVerified: true,
  },
  {
    id: 'owner-prop-02',
    name: 'Valley Green Hostel',
    area: '5th Mile, Tadong',
    totalRooms: 8,
    totalBeds: 16,
    availableBeds: 4,
    monthlyRent: 6500,
    status: 'draft',
    isVerified: false,
  },
];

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
    amenities: [
      'High-speed WiFi',
      '3 Meals Included',
      'Geyser / Hot Water',
      'Power Backup',
      'CCTV Security',
    ],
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
    roomConfigurations: [
      {
        id: 'room-mv-01',
        sharingType: 'Single',
        monthlyRent: 10500,
        securityDeposit: 10500,
        totalBeds: 4,
        availableBeds: 1,
        amenities: ['Private Balcony', 'Study Table', 'Attached Bath'],
      },
      {
        id: 'room-mv-02',
        sharingType: 'Double',
        monthlyRent: 8500,
        securityDeposit: 8500,
        totalBeds: 8,
        availableBeds: 1,
        amenities: ['Attached Washroom', 'Valley View', 'Geyser'],
      },
    ],
    houseRules: [
      'Gate closes at 9:30 PM (Campus security guidelines)',
      'Visitors permitted in ground floor lounge until 7:00 PM',
      'Strictly non-smoking premises',
    ],
  },
  {
    id: 'prop-featured-002',
    name: 'Pinewood Student Living',
    tagline: 'Modern brick residence with balconies close to campus and local markets',
    area: 'Development Area',
    address: 'Development Area, Gangtok',
    campus: 'Sikkim University',
    distanceToCampus: '450m from Sikkim University Hub',
    distanceMeters: 450,
    monthlyRent: 7200,
    securityDeposit: 7200,
    sharingTypes: ['Single', 'Double'],
    amenities: [
      'High-speed WiFi',
      'Furnished Rooms',
      '3 Meals Included',
      'Power Backup',
      'Laundry Service',
    ],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: true,
    availability: 'Only 2 beds left',
    availableBeds: 2,
    rating: 4.8,
    reviewCount: 29,
    coverImage:
      'https://images.unsplash.com/photo-1574362848149-11496d93a7c7?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Pinewood Student Living modern apartments in Development Area, Gangtok',
    ownerName: 'Karma Lepcha',
    ownerPhoneMasked: '+91 97*** **884',
    updatedAt: 'Updated yesterday',
    roomConfigurations: [
      {
        id: 'room-pw-01',
        sharingType: 'Single',
        monthlyRent: 9000,
        securityDeposit: 9000,
        totalBeds: 3,
        availableBeds: 1,
        amenities: ['Private Balcony', 'Study Table', 'Attached Bath'],
      },
      {
        id: 'room-pw-02',
        sharingType: 'Double',
        monthlyRent: 7200,
        securityDeposit: 7200,
        totalBeds: 6,
        availableBeds: 1,
        amenities: ['Attached Washroom', 'Geyser', 'Study Desk'],
      },
    ],
    houseRules: [
      'Gate closes at 9:30 PM (Campus security guidelines)',
      'Visitors permitted until 7:30 PM',
      'No loud music after 10:00 PM',
    ],
  },
  {
    id: 'prop-featured-003',
    name: 'Himalayan Comfort Hostel',
    tagline: 'Scenic cottage-style hostel with private deck and quiet study environment',
    area: 'Deorali',
    address: 'Deorali, Gangtok',
    campus: 'ICFAI Sikkim',
    distanceToCampus: '600m from Deorali Taxi Stand',
    distanceMeters: 600,
    monthlyRent: 9000,
    securityDeposit: 9000,
    sharingTypes: ['Single', 'Double'],
    amenities: [
      'High-speed WiFi',
      'Attached Washroom',
      '3 Meals Included',
      'Geyser / Hot Water',
      'CCTV Security',
    ],
    gender: 'Co-ed',
    isVerified: true,
    isFeatured: true,
    availability: '1 bed left',
    availableBeds: 1,
    rating: 4.9,
    reviewCount: 35,
    coverImage:
      'https://images.unsplash.com/photo-1570129477492-45c003edd2be?auto=format&fit=crop&w=800&q=80',
    coverImageAlt: 'Himalayan Comfort Hostel scenic residence in Deorali, Gangtok',
    ownerName: 'Dolma Sherpa',
    ownerPhoneMasked: '+91 94*** **105',
    updatedAt: 'Updated today',
    roomConfigurations: [
      {
        id: 'room-hc-01',
        sharingType: 'Single',
        monthlyRent: 11000,
        securityDeposit: 11000,
        totalBeds: 2,
        availableBeds: 1,
        amenities: ['Mountain View', 'Attached Bath', 'Workstation'],
      },
      {
        id: 'room-hc-02',
        sharingType: 'Double',
        monthlyRent: 9000,
        securityDeposit: 9000,
        totalBeds: 6,
        availableBeds: 0,
        amenities: ['Shared Balcony', 'Hot Water', 'Study Lamp'],
      },
    ],
    houseRules: [
      'Gate closes at 9:30 PM',
      'ID card verification for visitors',
      'Strictly non-smoking premises',
    ],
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
    amenities: ['Wi-Fi', 'Furnished', 'Meals', 'Geyser / Hot Water', 'Power Backup'],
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
    roomConfigurations: [
      {
        id: 'room-an-01',
        sharingType: 'Single',
        monthlyRent: 8500,
        securityDeposit: 8500,
        totalBeds: 3,
        availableBeds: 1,
        amenities: ['Furnished', 'Scenic View'],
      },
      {
        id: 'room-an-02',
        sharingType: 'Double',
        monthlyRent: 7500,
        securityDeposit: 7500,
        totalBeds: 6,
        availableBeds: 2,
        amenities: ['Wi-Fi', 'Meals Included'],
      },
    ],
    houseRules: ['Quiet hours after 10 PM', 'Gate closes at 9:30 PM'],
  },
  ...MOCK_LISTINGS,
];
