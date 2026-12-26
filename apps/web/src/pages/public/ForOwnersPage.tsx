import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentPropsWithoutRef,
  type PointerEvent,
  type ReactNode,
} from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  ArrowRight,
  BadgeCheck,
  BedDouble,
  Building2,
  CalendarCheck,
  Check,
  ChevronDown,
  ClipboardCheck,
  FilePenLine,
  FileLock2,
  GraduationCap,
  Images,
  LogIn,
  Lightbulb,
  ShieldAlert,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { Link } from 'react-router';
import { LEGAL_DOCUMENTS } from '../../../../legal-content';
import {
  ActionLink,
  ClosingBand,
  Section,
  SectionTitle,
  SupportLink,
  TwilightHero,
} from '../../components/marketing/parts';
import { PageHead } from '../../components/seo/PageHead';
import { OWNER_ACCOUNT_NOTICE } from '../../lib/auth-api';
import { useOptionalAuth } from '../../lib/auth-store';
import { OWNER_APPLICATION_PATH } from '../../lib/owner-lock';
import { useMediaQuery } from '../../lib/use-media-query';
import { cn } from '../../lib/utils';

const SIGN_IN = '/login';
const SIGN_UP = '/signup?role=owner';

/** `guide` is the step of the full guide that explains this stage. */
const PATH = [
  {
    icon: LogIn,
    title: 'Sign In',
    text: 'Create your owner account and verify your email.',
    hint: 'You need an email address and a password.',
    guide: '0',
  },
  {
    icon: FileLock2,
    title: 'Verify Property',
    text: 'Send your details and one document for private review.',
    hint: 'You can save a draft and finish it later.',
    guide: '1',
  },
  {
    icon: GraduationCap,
    title: 'Welcome Students',
    text: 'Publish your listing and answer visit requests.',
    hint: 'You decide which visits to accept.',
    guide: '3',
  },
] as const;

const PROMISES = ['Zero brokerage fees', 'Private document review', 'Direct visit requests'];

const VERIFIED_NOTE = 'The Verified badge is not an in-person inspection.';

const STEPS = [
  {
    title: 'Account & Email Verification',
    text: 'DormioStay uses an email address and a password.',
    points: [
      'New owner: open Create account, choose “Property Owner” and fill in your name, email and password.',
      'Open the link we email you to verify your address.',
      'Returning owner: open Sign in and use the same email and password. If your application is not approved yet, you go straight to it.',
      'Forgot your password? Use “Forgot password?” on the sign-in page.',
    ],
    tip: 'The owner area opens only after you have verified your email address.',
  },
  {
    title: 'Host Application',
    text: 'One form with your details and at least one document.',
    points: [
      'Enter your legal full name, contact phone and property address.',
      'Add your PG or hostel name, locality and notes if you like. “Use current location” can fill in the address for you.',
      'Upload a PDF, JPG or PNG of up to 5 MB.',
      'Not finished? Save a draft and come back later.',
    ],
    tip: 'Mask full government ID numbers, such as a 12-digit Aadhaar number, before you upload an ID.',
  },
  {
    title: 'Team Review',
    text: 'Our team checks your details and documents.',
    points: [
      'Sign in to see your status at the top of the application: submitted, more information requested, approved or rejected.',
      'Use “Check approval status” to refresh it.',
      'If we need something else, you see the reviewer’s feedback there and can resubmit.',
    ],
    tip: 'You cannot edit the application while it is under review.',
  },
  {
    title: 'Publish & Accept Visits',
    text: 'Approval opens your owner workspace.',
    points: [
      'Add your property with rooms, monthly rent, house rules and photos, then submit it for review.',
      'Our team reviews each listing before students can see it.',
      'Answer visit requests under Visits. Your phone number is shared only for a visit you accept.',
      'Keep your free beds up to date from your dashboard.',
    ],
    tip: 'Rent and other details are locked once a listing is submitted. Check them first.',
  },
] as const;

/** Exactly what the application asks for: a verified account and its four required entries. */
const CHECKLIST = [
  {
    title: 'A verified email address',
    text: 'You sign in with it, and the owner area needs it verified.',
  },
  {
    title: 'Your legal full name',
    text: 'Your own name. The property name is a separate, optional field.',
  },
  { title: 'An active phone number', text: 'A student sees it only for a visit you accept.' },
  { title: 'Your property address', text: 'Add a landmark near campus if there is one.' },
  {
    title: 'One verification document',
    text: 'Property ownership or lease proof, a masked government ID, a trade or hostel license, or another supporting document. PDF, JPG or PNG, up to 5 MB.',
  },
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
    question: 'What does the Verified badge mean?',
    answer: (
      <>
        Our team approved you as a host, approved the listing and then chose to award the badge.{' '}
        {VERIFIED_NOTE} It is not a guarantee either. Read{' '}
        <Link
          to={LEGAL_DOCUMENTS.verification.path}
          className="rounded font-semibold underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
        >
          how verification works
        </Link>
        .
      </>
    ),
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

/** The next real step for whoever is looking. One account has one role, so students get a note. */
function OwnerActions({ closing = false }: { closing?: boolean }) {
  const role = useOptionalAuth()?.user?.role;
  if (role === 'owner')
    return (
      <>
        <ActionLink to="/owner">Open Owner Dashboard</ActionLink>
        <ActionLink to={OWNER_APPLICATION_PATH} tone="onDark">
          Check Application Status
        </ActionLink>
      </>
    );
  if (role)
    return (
      <p className="max-w-md text-sm text-white/90">
        {role === 'tenant'
          ? OWNER_ACCOUNT_NOTICE
          : 'Administrator accounts can’t list a property. This page is for property owners.'}
      </p>
    );
  return (
    <>
      <ActionLink to={SIGN_UP}>
        {closing ? 'Start Host Application' : 'Start Listing'}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </ActionLink>
      <ActionLink to={SIGN_IN} tone="onDark">
        Owner Sign In
      </ActionLink>
    </>
  );
}

const PILL = 'rounded-full border border-[#DCD6F7] bg-[#F2EFFB] px-2.5 py-1 text-xs font-semibold';

/** One card of the benefits grid. `children` sit at its lower edge, level with its neighbours. */
function Benefit({
  icon: Icon,
  tile,
  tag,
  title,
  text,
  dark = false,
  className,
  children,
  ...events
}: Pick<ComponentPropsWithoutRef<'li'>, 'onPointerEnter' | 'onPointerMove' | 'onPointerLeave'> & {
  icon: LucideIcon;
  /** Size and tint of the icon tile. */
  tile: string;
  tag: string;
  title: string;
  text: string;
  dark?: boolean;
  className: string;
  children: ReactNode;
}) {
  return (
    <li
      {...events}
      className={cn(
        'relative isolate grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] grid-rows-[auto_1fr_auto] items-start gap-x-3 overflow-hidden rounded-3xl border p-5 sm:grid-rows-[auto_auto_1fr_auto] transition-[transform,border-color,box-shadow] duration-200 motion-safe:hover:-translate-y-0.5 sm:p-7',
        dark
          ? 'border-[#1E1B4B] bg-[#1E1B4B] shadow-[0_18px_40px_-16px_rgb(30_27_75/0.5)]'
          : 'border-[#E6E2F2] bg-white shadow-[0_2px_12px_-4px_rgb(30_27_75/0.06)] hover:border-[#DCD6F7] hover:shadow-[0_16px_36px_-14px_rgb(30_27_75/0.18)]',
        className,
      )}
    >
      {dark && (
        <div
          aria-hidden="true"
          className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_100%_0%,rgb(109_74_255/0.38),transparent_55%)]"
        />
      )}
      <span
        className={cn(
          'col-start-1 row-start-1 flex shrink-0 items-center justify-center rounded-2xl',
          tile,
        )}
      >
        <Icon className="h-[46%] w-[46%]" aria-hidden="true" />
      </span>
      <span
        className={cn(
          PILL,
          'col-start-3 row-start-1',
          dark ? 'border-white/20 bg-white/10 text-[#A7F3D0]' : 'text-[#4C28D4]',
        )}
      >
        {tag}
      </span>
      <h3
        className={cn(
          'col-start-2 row-start-1 self-center text-base! font-semibold! leading-snug! sm:col-span-3 sm:col-start-1 sm:row-start-2 sm:mt-5 sm:text-xl!',
          dark ? 'text-white!' : 'text-[#1E1B4B]',
        )}
      >
        {title}
      </h3>
      <p
        className={cn(
          'col-span-3 mt-3 max-w-none text-sm sm:mt-2 leading-relaxed sm:text-[15px] sm:leading-relaxed',
          dark ? 'text-white/85' : 'text-[#475569]',
        )}
      >
        {text}
      </p>
      <div className="col-span-3 min-w-0 pt-4 sm:pt-6">{children}</div>
    </li>
  );
}

function BenefitLabel({
  icon: Icon,
  dark,
  children,
}: {
  icon: LucideIcon;
  dark?: boolean;
  children: string;
}) {
  return (
    <p
      className={cn(
        'flex max-w-none items-center gap-2 border-t pt-3 text-sm font-medium sm:pt-4',
        dark ? 'border-white/15 text-white' : 'border-[#EFEBF7] text-[#1E1B4B]',
      )}
    >
      <Icon
        className={cn('h-4 w-4 shrink-0', dark ? 'text-[#34D399]' : 'text-[#6D4AFF]')}
        aria-hidden="true"
      />
      {children}
    </p>
  );
}

const VISIT_FLOW = ['Request', 'Accept', 'Share phone'];
const CAMPUS_CHIPS = ['SMIT', 'SU', 'ICFAI', 'Gangtok'];
const TILE = 'h-11 w-11 sm:h-12 sm:w-12';

const FLOW_STEP_MS = 1500;
/** The strip leans towards the pointer by at most this much, so its text stays sharp. */
const FLOW_TILT_DEG = 4;
const PILL_FORWARD =
  'perspective(800px) translateZ(18px) translateY(-3px) rotateX(8deg) scale(1.06)';
const PILL_BACK = 'perspective(800px) translateZ(0px) translateY(0px) rotateX(0deg) scale(0.96)';

/**
 * The visit flow as three pills that come forward in turn. It waits while the pointer is on the
 * card or the keyboard is in it. Choosing a pill holds it there; choosing it again lets it go.
 */
function VisitRequestsBenefit() {
  const still = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [current, setCurrent] = useState(0);
  const [held, setHeld] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);
  const trackRef = useRef<HTMLOListElement>(null);
  const last = VISIT_FLOW.length - 1;
  const active = held ?? (still ? last : current);
  const running = !still && !paused && held === null;

  useEffect(() => {
    if (!running) return;
    const timer = setInterval(
      () => setCurrent((step) => (step + 1) % VISIT_FLOW.length),
      FLOW_STEP_MS,
    );
    return () => clearInterval(timer);
  }, [running]);

  const lean = (x: number, y: number) => {
    if (trackRef.current)
      trackRef.current.style.transform = `rotateX(${(-y * FLOW_TILT_DEG).toFixed(2)}deg) rotateY(${(x * FLOW_TILT_DEG).toFixed(2)}deg)`;
  };
  const follow = (event: PointerEvent<HTMLElement>) => {
    if (still || event.pointerType !== 'mouse') return;
    const box = event.currentTarget.getBoundingClientRect();
    const offset = (at: number, start: number, size: number) =>
      size ? Math.max(-1, Math.min(1, ((at - start) / size) * 2 - 1)) : 0;
    lean(offset(event.clientX, box.left, box.width), offset(event.clientY, box.top, box.height));
  };

  return (
    <Benefit
      icon={CalendarCheck}
      tile="h-11 w-11 bg-[#6D4AFF] sm:h-14 sm:w-14 text-white shadow-[0_10px_24px_-8px_rgb(109_74_255/0.6)]"
      tag="Direct"
      title="Direct Student Visit Requests"
      text="Students ask you for a visit directly. Accept, decline or suggest another time. No middlemen and no brokerage cuts."
      className="sm:col-span-2 lg:col-span-7"
      onPointerEnter={(event) => {
        if (event.pointerType === 'mouse') setPaused(true);
      }}
      onPointerMove={follow}
      onPointerLeave={(event) => {
        if (event.pointerType !== 'mouse') return;
        setPaused(false);
        setHeld(null);
        lean(0, 0);
      }}
    >
      <div style={{ perspective: '800px' }}>
        <ol
          ref={trackRef}
          aria-label="How a visit request works"
          style={{ transformStyle: 'preserve-3d' }}
          className="flex items-center rounded-2xl border border-[#E6E2F2] bg-[#F4F2FB] px-2 py-3 shadow-[inset_0_2px_6px_rgb(30_27_75/0.07)] transition-transform duration-300 ease-out sm:px-3.5 sm:py-4"
        >
          {VISIT_FLOW.map((stage, index) => {
            const on = index === active;
            return (
              <li
                key={stage}
                style={{ transformStyle: 'preserve-3d' }}
                className={cn(
                  'flex flex-auto items-center',
                  index === 0 ? 'sm:flex-[1_1_0]' : 'sm:flex-[1.2_1_0]',
                )}
              >
                {index > 0 && (
                  <ArrowRight
                    className={cn(
                      'mx-0.5 h-3.5 w-3.5 shrink-0 text-[#8B84A8] sm:mx-3 sm:h-4 sm:w-4',
                      on && !still && 'flow-arrow',
                    )}
                    aria-hidden="true"
                  />
                )}
                <button
                  type="button"
                  aria-pressed={held === index}
                  data-active={on || undefined}
                  onFocus={() => {
                    setPaused(true);
                    setCurrent(index);
                  }}
                  onBlur={() => setPaused(false)}
                  onClick={() => {
                    setCurrent(index);
                    setHeld(held === index ? null : index);
                  }}
                  className={cn(
                    'relative isolate flex min-h-10 min-w-0 flex-1 cursor-pointer items-center justify-center rounded-full px-1 text-[11px] font-semibold whitespace-nowrap transition-colors duration-600 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#6D4AFF] sm:px-3 sm:text-sm',
                    on ? 'text-white' : 'text-[#5B5578] hover:text-[#1E1B4B]',
                  )}
                >
                  {/* Only the pill tilts. Its label just moves with it, which keeps the text sharp. */}
                  <span
                    aria-hidden="true"
                    data-pill
                    style={still ? undefined : { transform: on ? PILL_FORWARD : PILL_BACK }}
                    className={cn(
                      'absolute inset-0 -z-10 overflow-hidden rounded-full border transition-[transform,background-color,border-color,box-shadow] duration-600 ease-[cubic-bezier(0.22,1,0.36,1)]',
                      on
                        ? 'border-[#1E1B4B] bg-[#1E1B4B] shadow-[0_10px_24px_-8px_rgb(109_74_255/0.45)]'
                        : 'border-[#E6E2F2] bg-white',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute inset-x-[18%] bottom-0 h-px bg-[linear-gradient(90deg,transparent,#C4B5FD,transparent)] transition-opacity duration-600',
                        on ? 'opacity-100' : 'opacity-0',
                      )}
                    />
                  </span>
                  <span
                    style={still ? undefined : { transform: `translateY(${on ? -3 : 0}px)` }}
                    className="transition-transform duration-600 ease-[cubic-bezier(0.22,1,0.36,1)]"
                  >
                    {stage}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </div>
    </Benefit>
  );
}

function Benefits() {
  return (
    <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-5 lg:grid-cols-12">
      <VisitRequestsBenefit />
      <Benefit
        dark
        icon={ShieldCheck}
        tile={cn(TILE, 'bg-[#ECFDF5]/10 text-[#34D399]')}
        tag="Trust"
        title="Verified Host Trust"
        text={`Every host is reviewed by our team. An approved listing can also be awarded the Verified badge, which cannot be bought. ${VERIFIED_NOTE}`}
        className="lg:col-span-5"
      >
        <BenefitLabel dark icon={BadgeCheck}>
          Cannot be purchased
        </BenefitLabel>
      </Benefit>
      <Benefit
        icon={GraduationCap}
        tile={cn(TILE, 'bg-[#E8E7F3] text-[#1E1B4B]')}
        tag="Local"
        title="Campus-Targeted Reach"
        text="Be found by students searching near SMIT, Sikkim University, ICFAI and Gangtok."
        className="lg:col-span-4"
      >
        <ul
          aria-label="Campuses and areas"
          className="flex flex-wrap gap-1.5 border-t border-[#EFEBF7] pt-3 sm:pt-4"
        >
          {CAMPUS_CHIPS.map((campus) => (
            <li key={campus} className={cn(PILL, 'text-[#1E1B4B]')}>
              {campus}
            </li>
          ))}
        </ul>
      </Benefit>
      <Benefit
        icon={Images}
        tile={cn(TILE, 'bg-[#EFEBFD] text-[#6D4AFF]')}
        tag="Clarity"
        title="Transparent Room Presentation"
        text="Show rent, sharing type, house rules and photos clearly, so students know what to expect."
        className="lg:col-span-4"
      >
        <BenefitLabel icon={Check}>Clear room details upfront</BenefitLabel>
      </Benefit>
      <Benefit
        icon={BedDouble}
        tile={cn(TILE, 'bg-[#ECFDF5] text-[#059669]')}
        tag="Live"
        title="Availability in Your Hands"
        text="Update the number of free beds yourself at any time, even while your listing is live."
        className="lg:col-span-4"
      >
        <BenefitLabel icon={Check}>Instant bed count updates</BenefitLabel>
      </Benefit>
      <li className="flex min-w-0 flex-col gap-4 rounded-3xl border border-[#E6E2F2] bg-white p-5 sm:gap-5 shadow-[0_2px_12px_-4px_rgb(30_27_75/0.06)] transition-[transform,border-color,box-shadow] duration-200 hover:border-[#DCD6F7] hover:shadow-[0_16px_36px_-14px_rgb(30_27_75/0.18)] motion-safe:hover:-translate-y-0.5 sm:col-span-2 sm:p-7 lg:col-span-12 lg:flex-row lg:items-center lg:justify-between lg:gap-8">
        <div className="flex min-w-0 items-start gap-3 sm:items-center sm:gap-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F2EFFB] sm:h-12 sm:w-12 text-[#6D4AFF]">
            <FileLock2 className="h-[46%] w-[46%]" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <h3 className="text-base! font-semibold! leading-snug! text-[#1E1B4B] sm:text-xl!">
              Private Document Handling
            </h3>
            <p className="mt-1.5 max-w-2xl text-sm leading-relaxed text-[#475569] sm:text-[15px] sm:leading-relaxed">
              Your verification documents are kept in private storage and opened only by you and our
              reviewers.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <span className={cn(PILL, 'text-[#4C28D4]')}>Private storage</span>
          <span className={cn(PILL, 'text-[#4C28D4]')}>You and our reviewers only</span>
        </div>
      </li>
    </ul>
  );
}

function PathCard({ onOpenGuide }: { onOpenGuide: (step: string) => void }) {
  const [active, setActive] = useState(0);
  const stage = PATH[active] ?? PATH[0];
  return (
    <div className="min-w-0 rounded-3xl border border-white/60 bg-white/95 p-5 text-[#1E1B4B] shadow-[0_24px_60px_rgb(15_12_45/0.35)] backdrop-blur-md sm:p-7">
      <div className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2.5 font-heading text-xl! font-semibold! leading-snug! text-[#1E1B4B]">
          <Building2 className="h-5 w-5 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
          Your Path to Hosting
        </h2>
        <span className="shrink-0 rounded-full border border-[#DCD6F7] bg-[#F2EFFB] px-2.5 py-1 text-xs font-semibold text-[#4C28D4]">
          3 steps
        </span>
      </div>
      <ol className="mt-4">
        {PATH.map(({ icon: Icon, title, text }, index) => {
          const on = index === active;
          return (
            <li key={title} className="relative">
              {index < PATH.length - 1 && (
                <span
                  aria-hidden="true"
                  className="absolute top-[3.625rem] -bottom-2.5 left-[31px] sm:top-[3.75rem] sm:-bottom-3 sm:left-[33px] z-10 w-px bg-[#DCD6F7]"
                />
              )}
              <button
                type="button"
                aria-pressed={on}
                onClick={() => setActive(index)}
                className={cn(
                  'flex w-full items-start gap-3 rounded-2xl p-2.5 text-left ring-1 sm:gap-4 sm:p-3 ring-inset transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6D4AFF]',
                  on ? 'bg-[#F2EFFB] ring-[#DCD6F7]' : 'ring-transparent hover:bg-[#F8F7FC]',
                )}
              >
                <span
                  className={cn(
                    'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-colors',
                    on ? 'bg-[#1E1B4B] text-white' : 'bg-[#EFEBFD] text-[#6D4AFF]',
                  )}
                >
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </span>
                <span>
                  <span className="block font-semibold text-[#1E1B4B]">{title}</span>
                  <span className="mt-0.5 block text-sm leading-relaxed text-[#4A4470]">
                    {text}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 border-t sm:mt-4 sm:gap-y-1 border-[#E6E2F2] pt-3">
        <p className="text-sm text-[#4A4470]" aria-live="polite">
          {stage.hint}
        </p>
        <button
          type="button"
          onClick={() => onOpenGuide(stage.guide)}
          className="inline-flex min-h-11 items-center gap-1 rounded text-sm font-semibold text-[#4C28D4] underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
        >
          Full guide
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}

const PORTAL_ACTIONS = [
  { icon: FilePenLine, text: 'Resume a saved draft' },
  { icon: ClipboardCheck, text: 'Track review & approval status' },
  { icon: BedDouble, text: 'Update open bed counts anytime' },
] as const;

function ReturningOwner() {
  const role = useOptionalAuth()?.user?.role;
  if (role && role !== 'owner') return null;
  return (
    <aside
      aria-label="Returning owner"
      className="relative isolate min-w-0 overflow-hidden rounded-3xl bg-[#1E1B4B] p-5 text-white sm:p-7 lg:col-span-4"
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-[radial-gradient(circle_at_100%_0%,rgb(109_74_255/0.5),transparent_55%)]"
      />
      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#C4B5FD]">
        HOST PORTAL
      </p>
      <h3 className="mt-2 font-heading text-2xl! font-semibold! text-white!">
        {role ? 'You are signed in' : 'Returning Owner?'}
      </h3>
      <p className="mt-2 text-sm leading-relaxed text-white/85">
        {role
          ? 'Your application and its status are one click away.'
          : 'Sign in to continue your draft, see your approval status or manage your listing.'}
      </p>
      <ul className="mt-5 divide-y divide-white/12 border-y border-white/12">
        {PORTAL_ACTIONS.map(({ icon: Icon, text }) => (
          <li key={text} className="flex items-center gap-3 py-3 text-sm font-medium">
            <Icon className="h-4 w-4 shrink-0 text-[#6EE7B7]" aria-hidden="true" />
            {text}
          </li>
        ))}
      </ul>
      <ActionLink to={role ? OWNER_APPLICATION_PATH : SIGN_IN} tone="light" className="mt-6 w-full">
        {role ? 'View My Application' : 'Go to Owner Sign In'}
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </ActionLink>
      <p className="mx-auto mt-4 text-center text-[13px] text-white/75">
        Need help? <SupportLink />
      </p>
    </aside>
  );
}

/** Where a step really happens. Students and administrators have no owner pages to open. */
function StepActions({ step }: { step: number }) {
  const role = useOptionalAuth()?.user?.role;
  if (step === 3)
    return (
      <ActionLink to={LEGAL_DOCUMENTS.verification.path} tone="secondary">
        How Verification Works
      </ActionLink>
    );
  if (role && role !== 'owner') return null;
  if (step === 0)
    return role ? null : (
      <>
        <ActionLink to={SIGN_UP}>Create Owner Account</ActionLink>
        <ActionLink to={SIGN_IN} tone="secondary">
          Sign In
        </ActionLink>
      </>
    );
  if (step === 1)
    return (
      <ActionLink to={role ? OWNER_APPLICATION_PATH : SIGN_UP}>
        {role ? 'Open My Application' : 'Start Host Application'}
      </ActionLink>
    );
  return <ActionLink to={role ? OWNER_APPLICATION_PATH : SIGN_IN}>Check Status</ActionLink>;
}

function OwnerSteps({ value, onChange }: { value: string; onChange: (step: string) => void }) {
  return (
    <Tabs.Root value={value} onValueChange={onChange} className="mt-7 sm:mt-10">
      <Tabs.List
        aria-label="Getting started steps"
        className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-4"
      >
        {STEPS.map((step, index) => (
          <Tabs.Trigger
            key={step.title}
            value={String(index)}
            className="group flex h-full min-h-14 min-w-0 items-center gap-2 rounded-2xl border border-[#E6E2F2] bg-white p-2.5 text-left text-[13px] max-sm:leading-snug font-semibold text-[#1E1B4B] transition-colors hover:border-[#C4B5FD] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2 data-[state=active]:border-[#1E1B4B] data-[state=active]:bg-[#1E1B4B] data-[state=active]:text-white sm:min-h-[4.5rem] sm:gap-3 sm:px-4 sm:py-3.5 sm:text-sm"
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#EFEBFD] text-[11px] sm:h-9 sm:w-9 sm:text-xs tabular-nums text-[#4C28D4] group-data-[state=active]:bg-[#6D4AFF] group-data-[state=active]:text-white">
              0{index + 1}
            </span>
            {step.title}
          </Tabs.Trigger>
        ))}
      </Tabs.List>
      <div className="mt-3 grid grid-cols-1 items-start gap-4 sm:mt-5 sm:gap-5 lg:grid-cols-12 lg:gap-6">
        {/* Every panel stays in the same grid cell, so the row keeps the height of the longest one
            and switching steps moves nothing. Phones show only the open panel. */}
        <div className="grid min-w-0 lg:col-span-8">
          {STEPS.map((step, index) => (
            <Tabs.Content
              key={step.title}
              value={String(index)}
              forceMount
              style={value === String(index) ? undefined : { visibility: 'hidden' }}
              className={cn(
                'col-start-1 row-start-1 flex min-w-0 flex-col rounded-3xl border border-[#E6E2F2] bg-[#F8F7FC] p-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] sm:p-7',
                value === String(index) ? 'animate-featured-fade' : 'max-lg:hidden',
              )}
            >
              <h3 className="font-heading text-xl! font-semibold! text-[#1E1B4B] sm:text-2xl!">
                {step.title}
              </h3>
              <p className="mt-1.5 text-[15px] text-[#4A4470] sm:mt-2 sm:text-base">{step.text}</p>
              <ul className="mt-4 space-y-2.5 sm:mt-5 sm:space-y-3">
                {step.points.map((point) => (
                  <li
                    key={point}
                    className="flex gap-3 text-sm leading-relaxed text-[#334155] sm:text-base"
                  >
                    <Check className="mt-1 h-4 w-4 shrink-0 text-[#059669]" aria-hidden="true" />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
              <Note icon={Lightbulb}>{step.tip}</Note>
              <div className="mt-auto flex flex-wrap gap-2.5 pt-5 empty:hidden max-sm:[&>a]:flex-auto max-sm:[&>a]:px-4 sm:gap-3 sm:pt-6">
                <StepActions step={index} />
              </div>
            </Tabs.Content>
          ))}
        </div>
        <ReturningOwner />
      </div>
    </Tabs.Root>
  );
}

function Note({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) {
  return (
    <p className="mt-5 flex max-w-none gap-2.5 rounded-2xl border border-[#DCD6F7] bg-[#F2EFFB] p-3.5 text-sm sm:mt-6 sm:gap-3 sm:p-4 leading-relaxed text-[#1E1B4B]">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-[#6D4AFF]" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

const RING_RADIUS = 52;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** A private aid: the ticks live on this page only and are never sent or stored. */
function ReadyChecklist() {
  const [ready, setReady] = useState<readonly string[]>([]);
  const scoreRef = useRef<HTMLDivElement>(null);
  const role = useOptionalAuth()?.user?.role;
  const total = CHECKLIST.length;
  const percent = (ready.length / total) * 100;
  const complete = ready.length === total;
  const toggle = (title: string) =>
    setReady((now) => (now.includes(title) ? now.filter((t) => t !== title) : [...now, title]));
  const reset = () => {
    setReady([]);
    // The button goes away with the ticks, so the keyboard stays at the score.
    scoreRef.current?.focus({ preventScroll: true });
  };
  return (
    <div className="grid items-start gap-5 lg:grid-cols-12 lg:gap-8">
      <div
        ref={scoreRef}
        tabIndex={-1}
        className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 rounded-3xl border border-[#E6E2F2] bg-white p-5 lg:block lg:text-center shadow-[0_12px_32px_-12px_rgb(30_27_75/0.14)] focus:outline-none lg:sticky lg:top-28 lg:col-span-4 lg:p-7"
      >
        <h3
          id="readiness-label"
          className="col-start-2 self-end text-base! font-semibold! text-[#1E1B4B]"
        >
          Readiness Score
        </h3>
        <div
          role="progressbar"
          aria-labelledby="readiness-label"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          className="relative col-start-1 row-span-3 row-start-1 h-24 w-24 sm:h-28 sm:w-28 lg:mx-auto lg:mt-5 lg:h-36 lg:w-36"
        >
          <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden="true">
            <circle
              cx="60"
              cy="60"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="9"
              className="stroke-[#EFEBFD]"
            />
            <circle
              cx="60"
              cy="60"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="9"
              strokeLinecap="round"
              strokeDasharray={RING_LENGTH}
              strokeDashoffset={RING_LENGTH * (1 - percent / 100)}
              className={cn(
                'transition-[stroke-dashoffset,stroke,opacity] duration-500 ease-out',
                complete ? 'stroke-[#059669]' : 'stroke-[#6D4AFF]',
                // A round cap would show as a dot at 0%.
                percent === 0 && 'opacity-0',
              )}
            />
          </svg>
          <span
            className={cn(
              'absolute inset-0 flex items-center justify-center text-xl font-bold lg:text-3xl tabular-nums tracking-tight transition-colors',
              complete ? 'text-[#047857]' : 'text-[#1E1B4B]',
            )}
          >
            {percent}%
          </span>
        </div>
        <p
          aria-live="polite"
          className={cn(
            'col-start-2 mt-2 w-fit rounded-full border px-3 py-0.5 text-sm lg:mx-auto lg:mt-5 lg:px-3.5 lg:py-1 font-semibold tabular-nums transition-colors',
            complete
              ? 'border-[#A7F3D0] bg-[#ECFDF5] text-[#047857]'
              : 'border-[#DCD6F7] bg-[#F2EFFB] text-[#4C28D4]',
          )}
        >
          {ready.length} of {total} ready
        </p>
        <p className="col-start-2 mt-2 self-start text-[13px] leading-relaxed text-[#5B5578] lg:mx-auto lg:mt-4 lg:text-sm lg:leading-relaxed lg:text-balance">
          Only for you. Nothing you tick here is saved or sent.
        </p>
        {complete && (!role || role === 'owner') && (
          <ActionLink
            to={role ? OWNER_APPLICATION_PATH : SIGN_UP}
            className="animate-featured-fade col-span-2 mt-5 w-full"
          >
            {role ? 'Open My Application' : 'Start Host Application'}
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </ActionLink>
        )}
        {ready.length > 0 && (
          <button
            type="button"
            onClick={reset}
            className="col-span-2 mt-2 inline-flex min-h-11 items-center justify-self-center rounded px-2 text-sm font-medium text-[#5B5578] underline underline-offset-4 hover:text-[#1E1B4B] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF]"
          >
            Reset ticks
          </button>
        )}
      </div>

      <div className="min-w-0 lg:col-span-8">
        <ul aria-label="What to keep ready" className="space-y-2.5 sm:space-y-3">
          {CHECKLIST.map(({ title, text }, index) => {
            const checked = ready.includes(title);
            return (
              <li key={title}>
                <button
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggle(title)}
                  className={cn(
                    'flex w-full items-start gap-3 rounded-2xl border p-3.5 text-left sm:gap-4 transition-[background-color,border-color,box-shadow,transform] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#6D4AFF] focus-visible:ring-offset-2 sm:px-6 sm:py-5',
                    checked
                      ? 'border-[#A7F3D0] bg-[#F0FDF7]'
                      : 'border-[#E6E2F2] bg-white shadow-[0_2px_12px_-4px_rgb(30_27_75/0.05)] hover:border-[#DCD6F7] hover:shadow-[0_10px_24px_-10px_rgb(30_27_75/0.14)] motion-safe:hover:-translate-y-0.5',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm sm:h-9 sm:w-9 font-semibold tabular-nums transition-colors',
                      checked
                        ? 'border-[#059669] bg-[#059669] text-white'
                        : 'border-[#DCD6F7] bg-[#F2EFFB] text-[#4C28D4]',
                    )}
                  >
                    {checked ? <Check className="h-4 w-4" strokeWidth={3} /> : index + 1}
                  </span>
                  <span className="min-w-0">
                    <span className="block font-semibold text-[#1E1B4B]">{title}</span>
                    <span className="mt-0.5 block text-sm leading-relaxed text-[#475569]">
                      {text}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        <Note icon={ShieldAlert}>
          Please mask full government ID numbers, such as a 12-digit Aadhaar number, before you
          upload an ID.
        </Note>
        <p className="mt-6 max-w-none border-t border-[#E6E2F2] pt-5 text-sm leading-relaxed text-[#5B5578]">
          <span className="font-semibold text-[#1E1B4B]">Later, for your listing:</span> clear,
          recent photos of the rooms, the monthly rent, sharing type and house rules.
        </p>
      </div>
    </div>
  );
}

function FaqItem({ question, answer }: { question: string; answer: ReactNode }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <li
      className={cn(
        'rounded-2xl border transition-[background-color,border-color,box-shadow] duration-300 has-[button:focus-visible]:ring-2 has-[button:focus-visible]:ring-[#6D4AFF] has-[button:focus-visible]:ring-offset-2',
        open
          ? 'border-[#6D4AFF]/40 bg-[#FAF9FE] shadow-[0_12px_32px_-10px_rgb(30_27_75/0.16)]'
          : 'border-[#E6E2F2] bg-white shadow-[0_2px_12px_-4px_rgb(30_27_75/0.05)] hover:border-[#DCD6F7]',
      )}
    >
      <h3 className="text-base! font-semibold! leading-snug!">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
          className="flex w-full items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-left text-[15px] sm:gap-4 sm:py-5 sm:text-base text-[#1E1B4B] focus-visible:outline-none sm:px-6"
        >
          {question}
          <span
            className={cn(
              'flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform] duration-300',
              open ? 'rotate-180 bg-[#6D4AFF] text-white' : 'bg-[#F2EFFB] text-[#6D4AFF]',
            )}
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </span>
        </button>
      </h3>
      {/* `visibility` keeps a closed answer away from the keyboard and screen readers. */}
      <div
        id={id}
        style={{ gridTemplateRows: open ? '1fr' : '0fr', visibility: open ? 'visible' : 'hidden' }}
        className={cn(
          'grid transition-[grid-template-rows,opacity,visibility] duration-300 ease-out',
          open ? 'opacity-100' : 'opacity-0',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className="px-4 pb-5 text-sm sm:pb-6 leading-relaxed text-[#475569] sm:px-6 sm:pr-16 sm:text-base sm:leading-relaxed">
            {answer}
          </div>
        </div>
      </div>
    </li>
  );
}

export function ForOwnersPage() {
  const [step, setStep] = useState('0');
  const guideRef = useRef<HTMLDivElement>(null);

  const openGuide = (next: string) => {
    setStep(next);
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    guideRef.current?.scrollIntoView?.({ behavior: reduced ? 'auto' : 'smooth' });
    guideRef.current?.focus({ preventScroll: true });
  };

  return (
    <>
      <PageHead
        title="For Property Owners"
        description="List your PG, hostel or co-living space in Sikkim. See how to sign in, get verified, what to prepare and how visit requests work."
      />

      <TwilightHero
        titleId="owners-title"
        icon={Building2}
        eyebrow="FOR PROPERTY OWNERS"
        title={
          <>
            List your PG or hostel with students{' '}
            <span className="italic text-[#C4B5FD]">across Sikkim.</span>
          </>
        }
        aside={<PathCard onOpenGuide={openGuide} />}
      >
        <p className="mt-5 max-w-xl text-base leading-relaxed text-white/90 sm:text-lg">
          Reach students looking for a room near SMIT, Sikkim University, ICFAI and Gangtok. You
          decide which visits to accept and who stays with you.
        </p>
        <div className="mt-6 grid auto-cols-fr grid-flow-col gap-2.5 sm:mt-8 sm:flex sm:gap-3 max-sm:[&>a]:px-3">
          <OwnerActions />
        </div>
        <ul className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-white/20 pt-4 text-[13px] sm:mt-8 sm:gap-x-6 sm:pt-5 sm:text-sm font-medium text-white/90">
          {PROMISES.map((promise) => (
            <li key={promise} className="flex items-center gap-2">
              <Check className="h-4 w-4 shrink-0 text-[#C4B5FD]" aria-hidden="true" />
              {promise}
            </li>
          ))}
        </ul>
      </TwilightHero>

      <Section labelledBy="benefits-title" className="max-sm:py-11">
        <SectionTitle
          id="benefits-title"
          eyebrow="Why list with us"
          title={
            <>
              Made for owners who <span className="italic text-[#6D4AFF]">host students</span>
            </>
          }
          intro="Direct student connections, private review, and zero middlemen."
          className="mx-auto mb-7 text-center sm:mb-10 [&>p]:mx-auto"
        />
        <Benefits />
      </Section>

      <Section labelledBy="steps-title" tone="white" className="max-sm:py-11">
        <div ref={guideRef} tabIndex={-1} className="scroll-mt-28 focus:outline-none">
          <SectionTitle
            id="steps-title"
            eyebrow="Get started"
            title="How to log in and get verified"
            intro="Four steps, from your first sign-in to your first visit request."
          />
          <OwnerSteps value={step} onChange={setStep} />
        </div>
      </Section>

      <Section labelledBy="ready-title" className="max-sm:py-11">
        <SectionTitle
          id="ready-title"
          eyebrow="Before you start"
          title={
            <>
              What to keep <span className="italic text-[#6D4AFF]">ready</span>
            </>
          }
          intro="With these at hand, you can fill in the application in one go."
          className="mx-auto mb-7 text-center sm:mb-10 [&>p]:mx-auto"
        />
        <ReadyChecklist />
      </Section>

      <Section labelledBy="faq-title" tone="white" className="max-sm:py-11">
        <SectionTitle
          id="faq-title"
          eyebrow="Owner FAQ"
          title={
            <>
              Questions owners <span className="italic text-[#6D4AFF]">ask</span>
            </>
          }
          intro="Straightforward answers about verification, zero brokerage and managing your listing."
          className="mx-auto mb-7 text-center sm:mb-12 [&>p]:mx-auto"
        />
        <ul className="mx-auto max-w-3xl space-y-2.5 sm:space-y-3">
          {FAQS.map((faq) => (
            <FaqItem key={faq.question} {...faq} />
          ))}
        </ul>
        <p className="mx-auto mt-8 text-center text-sm leading-relaxed text-[#475569]">
          Still have a question? Write to us at{' '}
          <span className="text-[#6D4AFF]">
            <SupportLink />
          </span>
        </p>
      </Section>

      <ClosingBand
        id="owners-cta-title"
        className="max-sm:py-11"
        title="Ready to welcome students?"
        text={
          <>
            Start your host application today. Need a hand? Write to <SupportLink />.
          </>
        }
      >
        <OwnerActions closing />
      </ClosingBand>
    </>
  );
}
