// Platform-neutral policy and help text shared by Web (T-44) and Native Mobile (T-44M). Both show
// every document in full, so one version always means one text. Data only: no DOM, React, network
// or storage access.
//
// All of this text is a draft that is pending legal review (readiness item LEGAL-01). When the
// Terms or the Privacy Policy changes, change its version here and in
// apps/api/app/core/policies.py together. An API unit test fails if the two files differ, and
// signup rejects any other version.

export const TERMS_VERSION = '2026-12-23-draft';
export const PRIVACY_VERSION = '2026-12-26-draft';

export const SUPPORT_EMAIL = 'dormiostay@gmail.com';

export const PENDING_REVIEW_NOTICE =
  'Draft, pending legal review. This text is a placeholder and may change before DormioStay launches.';

export interface LegalSection {
  heading: string;
  paragraphs?: readonly string[];
  bullets?: readonly string[];
}

export interface LegalDocument {
  id: LegalDocumentId;
  path: string;
  title: string;
  summary: string;
  /** Only documents that a person accepts at signup have a version. */
  version?: string;
  pendingReview: boolean;
  sections: readonly LegalSection[];
}

export type LegalDocumentId =
  'terms' | 'privacy' | 'guidelines' | 'verification' | 'faq' | 'contact' | 'about';

export const LEGAL_DOCUMENTS: Record<LegalDocumentId, LegalDocument> = {
  terms: {
    id: 'terms',
    path: '/terms',
    title: 'Terms of Use',
    summary: 'The rules for using DormioStay as a guest, a student or a property owner.',
    version: TERMS_VERSION,
    pendingReview: true,
    sections: [
      {
        heading: 'What DormioStay does',
        paragraphs: [
          'DormioStay helps students and young professionals find PGs, hostels and co-living stays in Sikkim, and helps property owners list them.',
          'DormioStay is not a party to any rental agreement. The student and the owner agree the rent, the deposit and the house rules with each other. DormioStay does not collect rent or deposits.',
        ],
      },
      {
        heading: 'Your account',
        bullets: [
          'Give accurate details and keep your password private.',
          'Use one account for yourself. Do not create an account for someone else without their permission.',
          'Tell us if you think someone else has used your account.',
        ],
      },
      {
        heading: 'Visits and contact details',
        paragraphs: [
          'You can ask to visit a listing. An owner’s phone number is shared only for a visit that the owner has accepted. Use it to arrange that visit, and do not pass it on.',
        ],
      },
      {
        heading: 'Listings',
        paragraphs: [
          'Owners are responsible for their listings and for having the right to offer the property. Listings must follow the Community and Listing Guidelines. An administrator reviews a listing before it is published.',
        ],
      },
      {
        heading: 'Moderation',
        paragraphs: [
          'We may hide a listing, or suspend or ban an account, that breaks these terms or the guidelines, or that puts people at risk.',
        ],
      },
      {
        heading: 'Checks you should make yourself',
        paragraphs: [
          'Visit the property and read any agreement before you pay anyone. A listing, or a Verified badge, is not a guarantee of safety, quality or availability.',
        ],
      },
      {
        heading: 'Changes and questions',
        paragraphs: [
          `Each version of these terms has its own version number. We record the version you accept when you sign up, and the time. Questions: ${SUPPORT_EMAIL}.`,
        ],
      },
    ],
  },
  privacy: {
    id: 'privacy',
    path: '/privacy',
    title: 'Privacy Policy',
    summary:
      'What DormioStay stores about you, why, and what the website and the mobile app keep on your device.',
    version: PRIVACY_VERSION,
    pendingReview: true,
    sections: [
      {
        heading: 'What we collect',
        bullets: [
          'Account: your name, email address, role and optional phone number. Your password is stored only as a one-way hash.',
          'Profile: optional details you add, such as your budget and preferred areas.',
          'Activity: saved listings, visit requests, reports and notifications.',
          'Owners: listing details, photos, the property address, and the documents sent for host review.',
          'Policy acceptance: which version of the Terms of Use and the Privacy Policy you accepted, and when.',
          'Security: sign-in sessions, and IP addresses used to limit abuse and to record sensitive actions.',
        ],
      },
      {
        heading: 'Who can see it',
        bullets: [
          'An owner’s phone number is shown to a student only for a visit that the owner has accepted.',
          'A full private address is not shown on a public listing. The map shows an approximate location unless the owner chooses to show the exact one.',
          'Host review documents are kept in private storage. Only the owner who sent them and administrators who review them can open them.',
          'We do not sell personal data.',
        ],
      },
      {
        heading: 'On the website',
        paragraphs: [
          'DormioStay sets the cookies below itself, and keeps two small hints in your browser that are not sent to us. We do not use advertising cookies, third-party analytics or cross-site tracking.',
          'Your browser loads map images from Geoapify, photos from our photo storage provider and fonts from Google, so those companies receive your IP address.',
          'When an owner chooses “Use current location” in the host application, the browser asks for permission first. The owner’s coordinates are sent through our server to Geoapify, which looks up the nearest address. Geoapify does not receive the owner’s name, account or IP address with them. We do not write the coordinates or the address to our application logs. The address that was found stays in a temporary cache for up to 24 hours, without account details. It becomes part of the application only when the owner saves it.',
        ],
        bullets: [
          'dormiostay_session (cookie) keeps you signed in. It is removed when you sign out.',
          'dormiostay_csrf_anon (cookie) protects forms such as sign-up and sign-in from forged requests.',
          'dormiostay_admin_challenge (cookie) is used only while an administrator signs in with a second step.',
          'dormiostay_property_view (cookie) is a random value that lets us count one view per listing instead of many. It holds no account details and is not used to follow you to other sites. It stops working after 24 hours, or sooner if your browser clears it.',
          'dormiostay_welcome_seen (local storage) remembers that you left the welcome page.',
          'Names that start with dormiostay:t21:step (session storage) remember which step of a listing form an owner was on, until the tab is closed. The rest of the name identifies the owner account and the listing.',
        ],
      },
      {
        heading: 'In the mobile app',
        paragraphs: [
          'The app does not use advertising or third-party analytics. It does not use cookies or general app storage (AsyncStorage). It does not send push notifications yet: notifications appear only inside the app.',
          'DormioStay counts listing views using a temporary visitor identifier kept only in the app’s memory. A listing counts at most once per visitor session. The identifier stops working after 24 hours or when the app process discards it, whichever comes first.',
          'The identifier holds no account details. Each request to count a view also carries a random value that prevents double counting. If you are signed in, it carries your session token too, so that views by the listing’s owner or an administrator are not counted.',
          'The app loads map images from Geoapify and photos from our photo storage provider, so those companies receive your IP address. Fonts are included in the app, so it does not request them from Google.',
          'When an owner taps “Use current location” in the host application, the app asks for permission first. It reads the location once for each tap, only while the app is open, and never in the background. The owner’s coordinates are sent through our server to Geoapify, which looks up the nearest address. Geoapify does not receive the owner’s name, account or IP address with them. We do not write the coordinates or the address to our application logs. The address that was found stays in a temporary cache on our server for up to 24 hours, without account details. It becomes part of the application only when the owner saves it.',
        ],
        bullets: [
          'Secure storage on your device (SecureStore) holds the token that keeps you signed in, which is removed when you sign out, and dormiostay_welcome_seen, which remembers that you left the welcome page.',
          'The app’s temporary cache holds an empty marker file used to restore your session, temporary copies of photos and documents that you pick to upload, and images and map tiles that the app has loaded.',
        ],
      },
      {
        heading: 'Error reports',
        paragraphs: [
          'When error reporting is switched on, the mobile app and our servers can send short error reports to a company called Sentry. Before a report is sent, we remove your account details, the original error message and what you were viewing.',
          'A report from the app says only that an error happened, how serious it was, when, and on which platform. A report from our servers has only an error code and a random request number. When the app sends a report, Sentry also receives your IP address. The website’s own code does not send error reports.',
        ],
      },
      {
        heading: 'Services we rely on',
        paragraphs: [
          'We use other companies to run DormioStay: hosting and databases, email delivery, photo storage, private document storage, maps, address search and address lookup, and error reporting when it is switched on.',
        ],
      },
      {
        heading: 'Your choices',
        paragraphs: [
          `You can read and change your profile in your account. To ask for a copy of your data, a correction or deletion, or to raise a complaint, write to ${SUPPORT_EMAIL}. How long each kind of data is kept will be stated here after the legal review.`,
        ],
      },
    ],
  },
  guidelines: {
    id: 'guidelines',
    path: '/guidelines',
    title: 'Community and Listing Guidelines',
    summary: 'How to treat each other on DormioStay, and what a good listing needs.',
    pendingReview: true,
    sections: [
      {
        heading: 'For everyone',
        bullets: [
          'Be honest and respectful. Harassment, threats, discrimination and fraud are not allowed.',
          'Keep contact details private and use them only for the visit they were shared for.',
          'Come to visits you have agreed, or cancel early.',
        ],
      },
      {
        heading: 'For listings',
        bullets: [
          'List only a property that you own or are allowed to offer.',
          'Use recent photos of the actual property.',
          'State the real rent, deposit, sharing type, rules and available beds, and keep them up to date.',
          'Do not put phone numbers, links or private addresses in the public description.',
          'Do not list the same property twice.',
        ],
      },
      {
        heading: 'Reporting a problem',
        paragraphs: [
          'Signed-in students and owners can report a listing from its page, or report the other person in a visit. Reports are not shown to the person you report. An administrator reviews each report and may hide the listing or suspend the account.',
          'If someone is in immediate danger, contact the local emergency services first.',
        ],
      },
    ],
  },
  verification: {
    id: 'verification',
    path: '/verification',
    title: 'How Verification Works',
    summary: 'What the Verified badge means, what it does not mean, and why it is never for sale.',
    pendingReview: true,
    sections: [
      {
        heading: 'What “Verified” means',
        paragraphs: [
          'Verified means that a DormioStay administrator has approved the owner as a host, has approved the listing, and has then chosen to award the badge to that listing.',
          'An owner cannot award the badge to their own listing.',
        ],
      },
      {
        heading: 'It cannot be purchased',
        paragraphs: [
          'The Verified badge cannot be purchased. No payment, plan or promotion can earn it, speed it up or keep it.',
        ],
      },
      {
        heading: 'How a listing gets there',
        bullets: [
          'The owner sends a host application with documents.',
          'An administrator reviews the application and approves or rejects it.',
          'The owner submits a listing, and an administrator reviews it before it is published.',
          'An administrator can then award the Verified badge.',
        ],
      },
      {
        heading: 'What it does not mean',
        paragraphs: [
          'The badge does not mean that DormioStay has visited the property in person, and it is not a guarantee of safety, quality or availability. A listing without the badge has still been reviewed before publication. Always visit before you pay.',
        ],
      },
      {
        heading: 'Losing the badge',
        paragraphs: [
          'An administrator can remove the badge at any time. If a Verified listing looks wrong, please report it.',
        ],
      },
    ],
  },
  faq: {
    id: 'faq',
    path: '/faq',
    title: 'Frequently Asked Questions',
    summary: 'Short answers for students and property owners.',
    pendingReview: true,
    sections: [
      {
        heading: 'Do I need an account to search?',
        paragraphs: [
          'No. Anyone can search and open listings. You need an account to save a listing, ask for a visit or send a report.',
        ],
      },
      {
        heading: 'Do I pay rent through DormioStay?',
        paragraphs: [
          'No. DormioStay does not collect rent or deposits. You arrange payment with the owner, after you have visited.',
        ],
      },
      {
        heading: 'How do I visit a property?',
        paragraphs: [
          'Verify your email address, open the listing and ask for a visit. The owner can accept, decline or suggest another time.',
        ],
      },
      {
        heading: 'When do I see the owner’s phone number?',
        paragraphs: ['After the owner accepts your visit request.'],
      },
      {
        heading: 'Can an owner pay for the Verified badge?',
        paragraphs: ['No. The Verified badge cannot be purchased. See How Verification Works.'],
      },
      {
        heading: 'How do I list my property?',
        paragraphs: [
          'Create a property owner account, send a host application, and add your listing. An administrator reviews both before the listing is published.',
        ],
      },
      {
        heading: 'How do I report a listing or a person?',
        paragraphs: [
          `Use the report option on the listing or on the visit. You can also write to ${SUPPORT_EMAIL}.`,
        ],
      },
    ],
  },
  contact: {
    id: 'contact',
    path: '/contact',
    title: 'Contact',
    summary: 'How to reach DormioStay.',
    pendingReview: true,
    sections: [
      {
        heading: 'What to include',
        bullets: [
          'The link to the listing, if your question is about one.',
          'The email address of your DormioStay account, if you have one.',
          'Never send your password, a sign-in link or identity documents by email.',
        ],
      },
      {
        heading: 'Urgent safety problems',
        paragraphs: [
          'If someone is in immediate danger, contact the local emergency services first, and then tell us.',
        ],
      },
    ],
  },
  about: {
    id: 'about',
    path: '/about',
    title: 'About DormioStay',
    summary: 'Student-focused PGs, hostels and co-living stays across Sikkim.',
    pendingReview: true,
    sections: [
      {
        heading: 'Why we built it',
        paragraphs: [
          'Finding a place to live near a new campus is hard when the rent, the rules and the location are unclear. DormioStay puts them in one place, so that students can compare stays before they travel.',
        ],
      },
      {
        heading: 'What we care about',
        bullets: [
          'Clear monthly rent and room details.',
          'Listings that are reviewed before they are published.',
          'A Verified badge that cannot be purchased.',
          'Private addresses and phone numbers that stay private until they are needed.',
        ],
      },
      {
        heading: 'Where we are',
        paragraphs: [
          'We focus on Gangtok and the area around ICFAI University Sikkim, and we serve both students and property owners.',
        ],
      },
    ],
  },
};
