import { useId, useState, type ReactNode } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  ArrowRight,
  BadgeCheck,
  BedDouble,
  Building2,
  CalendarCheck,
  Check,
  ChevronDown,
  FileLock2,
  GraduationCap,
  Images,
  LogIn,
  ShieldAlert,
} from 'lucide-react';
import { SUPPORT_EMAIL } from '../../../../legal-content';
import {
  ActionLink,
  CARD,
  ClosingBand,
  Eyebrow,
  FeatureGrid,
  IconBox,
  PageTitle,
  Section,
  SectionTitle,
  type Feature,
} from '../../components/marketing/parts';
import { PageHead } from '../../components/seo/PageHead';
import { OWNER_ACCOUNT_NOTICE } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import { OWNER_APPLICATION_PATH } from '../../lib/owner-lock';
import { cn } from '../../lib/utils';

const SIGN_IN = '/login';
const SIGN_UP = '/signup?role=owner';

const PATH = [
  { icon: LogIn, title: 'Sign In', text: 'Create your owner account and verify your email.' },
  {
    icon: FileLock2,
    title: 'Verify Property',
    text: 'Send your details and one document for private review.',
  },
  {
    icon: GraduationCap,
    title: 'Welcome Students',
    text: 'Publish your listing and answer visit requests.',
  },
] as const;

const BENEFITS: readonly Feature[] = [
  {
    icon: CalendarCheck,
    title: 'Direct Student Visit Requests',
    text: 'Students ask you for a visit directly. Accept, decline or suggest another time. No middlemen and no brokerage cuts.',
  },
  {
    icon: BadgeCheck,
    title: 'Verified Host Trust',
    text: 'Every host is reviewed by our team. An approved listing can also be awarded the Verified badge, which cannot be bought.',
  },
  {
    icon: GraduationCap,
    title: 'Campus-Targeted Reach',
    text: 'Be found by students searching near SMIT, Sikkim University, ICFAI and Gangtok.',
  },
  {
    icon: Images,
    title: 'Transparent Room Presentation',
    text: 'Show rent, sharing type, house rules and photos clearly, so students know what to expect.',
  },
  {
    icon: BedDouble,
    title: 'Availability in Your Hands',
    text: 'Update the number of free beds yourself at any time, even while your listing is live.',
  },
  {
    icon: FileLock2,
    title: 'Private Document Handling',
    text: 'Your verification documents are kept in private storage and opened only by you and our reviewers.',
  },
];

const STEPS = [
  {
    title: 'Sign in or create your account',
    text: 'DormioStay uses an email address and a password.',
    points: [
      'New owner: open Create account, choose “Property Owner” and fill in your name, email and password.',
      'Open the link we email you to verify your address. The owner area needs a verified email.',
      'Returning owner: open Sign in and use the same email and password. If your application is not approved yet, you go straight to it.',
      'Forgot your password? Use “Forgot password?” on the sign-in page.',
    ],
  },
  {
    title: 'Complete the host application',
    text: 'One form with your details and at least one document.',
    points: [
      'Enter your legal full name, contact phone and property address.',
      'Add your PG or hostel name, locality and notes if you like. “Use current location” can fill in the address for you.',
      'Upload a PDF, JPG or PNG of up to 5 MB.',
      'Not finished? Save a draft and come back later.',
    ],
  },
  {
    title: 'Team review and approval status',
    text: 'Our team checks your details and documents.',
    points: [
      'Sign in to see your status at the top of the application: submitted, more information requested, approved or rejected.',
      'Use “Check approval status” to refresh it.',
      'You cannot edit the application while it is under review.',
      'If we need something else, you see the reviewer’s feedback there and can resubmit.',
    ],
  },
  {
    title: 'Publish rooms and receive visit requests',
    text: 'Approval opens your owner workspace.',
    points: [
      'Add your property with rooms, monthly rent, house rules and photos, then submit it for review.',
      'Our team reviews each listing before students can see it.',
      'Answer visit requests under Visits. Your phone number is shared only for a visit you accept.',
      'Keep your free beds up to date from your dashboard.',
    ],
  },
] as const;

const CHECKLIST = [
  'An active phone number',
  'Your property address, with a landmark near campus',
  'One verification document: ownership or lease proof, a masked government ID, a trade or hostel license, or another supporting document (PDF, JPG or PNG, up to 5 MB)',
  'Clear, recent photos of the rooms, for your listing',
  'Monthly rent, sharing type and house rules, for your listing',
] as const;

const FAQS: readonly { question: string; answer: ReactNode }[] = [
  {
    question: 'How do I log in if I already started an application?',
    answer:
      'Open the sign-in page and use the email address and password you registered with. Until you are approved, you go straight to your application, with everything you saved. If you forgot your password, use “Forgot password?” on that page.',
  },
  {
    question: 'Is there a brokerage fee to list on DormioStay?',
    answer:
      'No. DormioStay takes no brokerage, and it does not collect rent or deposits. You agree those directly with the student. The Verified badge cannot be bought either.',
  },
  {
    question: 'What documents are accepted and who can view them?',
    answer:
      'Property ownership or lease proof, a masked government ID, a trade or hostel license, or another supporting document, as a PDF, JPG or PNG of up to 5 MB. They are kept in private storage. Only you and the DormioStay administrators who review them can open them.',
  },
  {
    question: 'Can I save a draft and finish my application later?',
    answer:
      'Yes. Fill in your legal name, contact phone and property address, then choose “Save draft”. The draft stays private until you submit it.',
  },
  {
    question: 'How do I update rent or room availability after approval?',
    answer: (
      <>
        You can change the number of free beds yourself at any time from your dashboard. Rent and
        other details are locked once a listing is submitted or live, because our team has reviewed
        them. To change those, write to <SupportLink />.
      </>
    ),
  },
  {
    question: 'What if I need help with verification?',
    answer: (
      <>
        Write to <SupportLink /> from your account’s email address. Please do not send identity
        documents or your password by email. Upload documents in the application instead.
      </>
    ),
  },
];

function SupportLink({ className }: { className?: string }) {
  return (
    <a
      href={`mailto:${SUPPORT_EMAIL}`}
      className={cn('rounded font-semibold underline underline-offset-4', className)}
    >
      {SUPPORT_EMAIL}
    </a>
  );
}

/** The next real step for whoever is looking. One account has one role, so students get a note. */
function OwnerActions({ onDark = false }: { onDark?: boolean }) {
  const role = useOptionalAuth()?.user?.role;
  const secondary = onDark ? 'onDark' : 'secondary';
  if (role === 'owner')
    return (
      <>
        <ActionLink to="/owner">Open Owner Dashboard</ActionLink>
        <ActionLink to={OWNER_APPLICATION_PATH} tone={secondary}>
          Check Application Status
        </ActionLink>
      </>
    );
  if (role)
    return (
      <p className={cn('max-w-md text-sm', onDark ? 'text-white/80' : 'text-[#475569]')}>
        {role === 'tenant'
          ? OWNER_ACCOUNT_NOTICE
          : 'Administrator accounts can’t list a property. This page is for property owners.'}
      </p>
    );
  return (
    <>
      <ActionLink to={SIGN_UP}>
        {onDark ? 'Start Host Application' : 'Start Listing'}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </ActionLink>
      <ActionLink to={SIGN_IN} tone={secondary}>
        Owner Sign In
      </ActionLink>
    </>
  );
}

function ReturningOwner() {
  const role = useOptionalAuth()?.user?.role;
  if (role && role !== 'owner') return null;
  return (
    <aside aria-label="Returning owner" className="rounded-2xl bg-[#F1EDFF] p-6">
      <h3 className="text-lg! font-semibold! text-[#1E1B4B]">
        {role ? 'You are signed in' : 'Returning owner?'}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-[#475569]">
        {role
          ? 'Your application and its status are one click away.'
          : 'Sign in to continue your draft, see your approval status or manage your listing.'}
      </p>
      <ActionLink
        to={role ? OWNER_APPLICATION_PATH : SIGN_IN}
        tone="secondary"
        className="mt-5 w-full"
      >
        {role ? 'View My Application' : 'Go to Owner Sign In'}
      </ActionLink>
    </aside>
  );
}

function OwnerSteps() {
  const guest = !useOptionalAuth()?.user;
  return (
    <Tabs.Root defaultValue="0" className="mt-10">
      <Tabs.List
        aria-label="Getting started steps"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
      >
        {STEPS.map((step, index) => (
          <Tabs.Trigger
            key={step.title}
            value={String(index)}
            className="group flex items-center gap-3 rounded-2xl border border-[#E7E5F0] bg-white p-4 text-left text-sm font-semibold text-[#334155] transition-colors hover:border-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] data-[state=active]:border-[#6D4AFF] data-[state=active]:text-[#1E1B4B]"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EDE9FE] text-[#6D4AFF] group-data-[state=active]:bg-[#6D4AFF] group-data-[state=active]:text-white">
              {index + 1}
            </span>
            {step.title}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <div className="mt-5 grid items-start gap-5 lg:grid-cols-[1fr_320px]">
        <div>
          {STEPS.map((step, index) => (
            <Tabs.Content
              key={step.title}
              value={String(index)}
              className={cn(
                CARD,
                'p-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:p-8',
              )}
            >
              <h3 className="font-heading text-2xl! font-semibold! text-[#1E1B4B]">
                Step {index + 1}: {step.title}
              </h3>
              <p className="mt-2 text-base text-[#475569]">{step.text}</p>
              <ul className="mt-5 space-y-3">
                {step.points.map((point) => (
                  <CheckItem key={point}>{point}</CheckItem>
                ))}
              </ul>
              {index === 0 && guest && (
                <div className="mt-7 flex flex-col gap-3 sm:flex-row">
                  <ActionLink to={SIGN_IN}>Sign In</ActionLink>
                  <ActionLink to={SIGN_UP} tone="secondary">
                    Create Owner Account
                  </ActionLink>
                </div>
              )}
            </Tabs.Content>
          ))}
        </div>
        <ReturningOwner />
      </div>
    </Tabs.Root>
  );
}

function CheckItem({ children }: { children: ReactNode }) {
  return (
    <li className="flex gap-3 text-sm leading-relaxed text-[#334155] sm:text-base">
      <Check className="mt-1 h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

function FaqItem({ question, answer }: { question: string; answer: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <div className="border-b border-[#E7E5F0] last:border-b-0">
      <h3 className="text-base! font-semibold! leading-snug!">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex w-full items-center justify-between gap-4 rounded-lg px-1 py-5 text-left text-[#1E1B4B] hover:text-[#6D4AFF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
        >
          {question}
          <ChevronDown
            className={cn(
              'h-5 w-5 shrink-0 text-[#6D4AFF] transition-transform',
              open && 'rotate-180',
            )}
            aria-hidden="true"
          />
        </button>
      </h3>
      <div
        id={id}
        hidden={!open}
        className="px-1 pb-5 text-sm leading-relaxed text-[#475569] sm:text-base"
      >
        {answer}
      </div>
    </div>
  );
}

export function ForOwnersPage() {
  return (
    <>
      <PageHead
        title="For Property Owners"
        description="List your PG, hostel or co-living space in Sikkim. See how to sign in, get verified, what to prepare and how visit requests work."
      />

      <section aria-labelledby="owners-title" className="mx-auto max-w-[1210px] px-4 sm:px-6">
        <div className="grid items-center gap-10 py-10 lg:grid-cols-[7fr_5fr] lg:gap-14 lg:py-16">
          <div>
            <Eyebrow>For property owners</Eyebrow>
            <PageTitle id="owners-title">
              List your PG or hostel with students{' '}
              <span className="italic text-[#6D4AFF]">across Sikkim.</span>
            </PageTitle>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-[#475569] sm:text-lg">
              Reach students who are looking for a room near their campus. No brokerage, and you
              decide which visits to accept and who stays with you.
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <OwnerActions />
            </div>
          </div>
          <div className={cn(CARD, 'p-6 sm:p-8')}>
            <div className="flex items-center gap-3">
              <IconBox icon={Building2} />
              <h2 className="font-heading text-xl! font-semibold! leading-snug! text-[#1E1B4B]">
                Your path to hosting
              </h2>
            </div>
            <ol className="mt-6">
              {PATH.map((stage, index) => (
                <li key={stage.title} className="relative flex gap-4 pb-6 last:pb-0">
                  {index < PATH.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute left-[21px] top-11 bottom-0 w-px bg-[#D9D5EA]"
                    />
                  )}
                  <IconBox icon={stage.icon} />
                  <div>
                    <p className="font-semibold text-[#1E1B4B]">{stage.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-[#475569]">{stage.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      <Section labelledBy="benefits-title" tone="white">
        <SectionTitle
          id="benefits-title"
          eyebrow="Why list with us"
          title="Made for owners who host students"
        />
        <FeatureGrid items={BENEFITS} className="sm:grid-cols-2 lg:grid-cols-3" />
      </Section>

      <Section labelledBy="steps-title">
        <SectionTitle
          id="steps-title"
          eyebrow="Get started"
          title="How to log in and get verified"
          intro="Four steps, from your first sign-in to your first visit request."
        />
        <OwnerSteps />
      </Section>

      <Section labelledBy="ready-title" tone="white">
        <div className="grid items-start gap-8 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <SectionTitle
            id="ready-title"
            eyebrow="Before you start"
            title="What to keep ready"
            intro="With these at hand, you can fill in the application in one go."
          />
          <div className={cn(CARD, 'p-6 sm:p-8')}>
            <ul className="space-y-4">
              {CHECKLIST.map((item) => (
                <CheckItem key={item}>{item}</CheckItem>
              ))}
            </ul>
            <p className="mt-6 flex max-w-none gap-3 rounded-xl border border-[#F3D9A4] bg-[#FFF8E8] p-4 text-sm leading-relaxed text-[#7A4B00]">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              Please mask full government ID numbers, such as a 12-digit Aadhaar number, before you
              upload an ID.
            </p>
          </div>
        </div>
      </Section>

      <Section labelledBy="faq-title">
        <div className="grid items-start gap-8 lg:grid-cols-[5fr_7fr] lg:gap-16">
          <SectionTitle id="faq-title" eyebrow="Owner FAQ" title="Questions owners ask" />
          <div className={cn(CARD, 'px-5 sm:px-7')}>
            {FAQS.map((faq) => (
              <FaqItem key={faq.question} {...faq} />
            ))}
          </div>
        </div>
      </Section>

      <ClosingBand
        id="owners-cta-title"
        title="Ready to welcome students?"
        text={
          <>
            Start your host application today. Need a hand? Write to{' '}
            <SupportLink className="text-white" />.
          </>
        }
      >
        <OwnerActions onDark />
      </ClosingBand>
    </>
  );
}
