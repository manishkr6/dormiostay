import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, Linking, StyleSheet } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  LEGAL_DOCUMENTS,
  PENDING_REVIEW_NOTICE,
  PRIVACY_VERSION,
  SUPPORT_EMAIL,
  TERMS_VERSION,
} from '../../../legal-content';
import mobilePackage from '../../package.json';
import LoginScreen from '../../app/auth/login';
import SignupScreen from '../../app/auth/signup';
import HelpScreen from '../../app/help';
import LegalDocumentScreen from '../../app/legal/[id]';
import WelcomeScreen from '../../app/welcome';
import { LEGAL_DOCUMENT_IDS } from '../components/legal-document';
import { ApiError } from '../lib/api-client';
import { formatAuthError, signupApi } from '../lib/auth-api';
import { safeIncomingPath } from '../lib/linking';

const mockPush = jest.fn();
const mockReplace = jest.fn();
let mockParams: Record<string, string | string[]> = {};
jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: mockReplace, back: jest.fn() }),
  useLocalSearchParams: () => mockParams,
}));
jest.mock('../providers/auth-context', () => ({
  useAuth: () => ({ status: 'guest', user: null, login: jest.fn(), logout: jest.fn() }),
}));
jest.mock('../providers/session-context', () => ({
  useSession: () => ({ setHasSeenWelcome: jest.fn(), intendedDestination: null }),
}));
jest.mock('../lib/auth-api', () => ({
  ...jest.requireActual('../lib/auth-api'),
  signupApi: jest.fn(),
}));

const mockedSignup = jest.mocked(signupApi);
const show = (ui: React.ReactElement) =>
  render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 360, height: 640 },
        insets: { top: 20, left: 0, right: 0, bottom: 20 },
      }}
    >
      {ui}
    </SafeAreaProvider>,
  );
const link = (name: string) => screen.getByRole('link', { name });

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
});
afterEach(() => jest.restoreAllMocks());

describe('Policy and help documents', () => {
  it('has the seven documents of the ticket', () => {
    expect([...LEGAL_DOCUMENT_IDS].sort()).toEqual(
      ['about', 'contact', 'faq', 'guidelines', 'privacy', 'terms', 'verification'].sort(),
    );
  });

  it.each(LEGAL_DOCUMENT_IDS)(
    'shows all of the shared text of %s, readable and scalable',
    async (id) => {
      mockParams = { id };
      const doc = LEGAL_DOCUMENTS[id];
      await show(<LegalDocumentScreen />);
      expect(screen.getByRole('header', { name: doc.title })).toBeTruthy();
      expect(screen.getByText(PENDING_REVIEW_NOTICE)).toBeTruthy();
      if (doc.version) expect(screen.getByText(`Version ${doc.version}`)).toBeTruthy();
      const texts = [doc.summary];
      for (const section of doc.sections) {
        expect(screen.getByRole('header', { name: section.heading })).toBeTruthy();
        texts.push(...(section.paragraphs ?? []), ...(section.bullets ?? []));
      }
      for (const text of texts) {
        const node = screen.getByText(text);
        expect(node.props.numberOfLines).toBeUndefined();
        expect(node.props.allowFontScaling).not.toBe(false);
        expect(node.props.maxFontSizeMultiplier).toBeUndefined();
        for (let at: typeof node | null = node; at; at = at.parent)
          expect(StyleSheet.flatten(at.props.style)?.height).toBeUndefined();
      }
      // The other six are one press away.
      for (const other of LEGAL_DOCUMENT_IDS.filter((each) => each !== id)) {
        await fireEvent.press(link(LEGAL_DOCUMENTS[other].title));
        expect(mockPush).toHaveBeenLastCalledWith(`/legal/${other}`);
      }
      expect(screen.queryByRole('link', { name: doc.title })).toBeNull();
    },
  );

  it.each([undefined, '', 'cookies', 'Terms', 'constructor', '__proto__', ['terms', 'privacy']])(
    'answers the unknown document %p with links to all seven',
    async (id) => {
      mockParams = id === undefined ? {} : { id };
      await show(<LegalDocumentScreen />);
      expect(screen.getByRole('header', { name: 'Page not found' })).toBeTruthy();
      expect(screen.getAllByRole('link')).toHaveLength(7);
    },
  );

  it('keeps policy links from outside the app out of the app (D9)', () => {
    for (const path of ['/legal/terms', '/terms', '/privacy'])
      for (const base of ['https://dormiostay.com', 'dormiostay:/'])
        expect(safeIncomingPath(base + path)).toBe('/');
  });

  it('opens the documents from Welcome, Sign in and Help', async () => {
    for (const ui of [<WelcomeScreen key="w" />, <LoginScreen key="l" />, <HelpScreen key="h" />]) {
      const view = await show(ui);
      for (const id of ['terms', 'privacy', 'verification'] as const) {
        await fireEvent.press(link(LEGAL_DOCUMENTS[id].title));
        expect(mockPush).toHaveBeenLastCalledWith(`/legal/${id}`);
      }
      await view.unmount();
    }
  });
});

describe('Accurate disclosures', () => {
  const textOf = (id: 'privacy' | 'verification', heading?: string) =>
    LEGAL_DOCUMENTS[id].sections
      .filter((section) => !heading || section.heading === heading)
      .flatMap((section) => [...(section.paragraphs ?? []), ...(section.bullets ?? [])])
      .join('\n');

  it('names what the mobile app stores and which companies it contacts', () => {
    const app = textOf('privacy', 'In the mobile app');
    for (const fact of [
      'SecureStore',
      'dormiostay_welcome_seen',
      'marker file',
      'temporary copies',
      'Geoapify',
      'AsyncStorage',
      'does not send push notifications yet',
      'does not use advertising or third-party analytics',
    ])
      expect(app).toContain(fact);
    // Not "no analytics": DormioStay counts listing views itself (src/lib/property-view.ts).
    for (const fact of [
      'DormioStay counts listing views using a temporary visitor identifier kept only in the app’s memory',
      'at most once per visitor session',
      'stops working after 24 hours or when the app process discards it',
      'Each request to count a view also carries a random value that prevents double counting',
      'If you are signed in, it carries your session token too',
      'so that views by the listing’s owner or an administrator are not counted',
    ])
      expect(app).toContain(fact);
    // What device-location.ts does. Change these sentences and the version together with it.
    expect(Object.keys(mobilePackage.dependencies)).toContain('expo-location');
    const sent =
      'The owner’s coordinates are sent through our server to Geoapify, which looks up the nearest address.';
    expect(app).toContain(
      `the app asks for permission first. It reads the location once for each tap, only while the app is open, and never in the background. ${sent}`,
    );
    // The whole sentence, and what precedes it: no condition may be put in front of it again.
    const website = textOf('privacy', 'On the website');
    expect(website).toContain(`the browser asks for permission first. ${sent}`);
    for (const text of [app, website]) {
      expect(text).toContain(
        'We do not write the coordinates or the address to our application logs.',
      );
      expect(text).toContain('for up to 24 hours, without account details');
    }
    expect(textOf('privacy', 'Error reports')).toContain('Sentry');
    expect(textOf('privacy', 'On the website')).toContain(
      'Names that start with dormiostay:t21:step',
    );
  });

  it('has no third-party package that would make those statements untrue', () => {
    const names = Object.keys(mobilePackage.dependencies).join('\n');
    expect(names).not.toMatch(
      /async-storage|notifications|analytics|firebase|segment|amplitude|mixpanel|posthog|expo-updates|tracking/i,
    );
  });

  it('says that verification cannot be purchased and is not a visit', () => {
    expect(textOf('verification')).toContain('cannot be purchased');
    expect(textOf('verification')).toContain('does not mean that DormioStay has visited');
  });
});

describe('Contact', () => {
  it('shows a selectable address and opens a mail app', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(true as never);
    await show(<HelpScreen />);
    expect(screen.getByText(SUPPORT_EMAIL).props.selectable).toBe(true);
    await fireEvent.press(screen.getByRole('button', { name: 'Email DormioStay' }));
    expect(open).toHaveBeenCalledWith('mailto:dormiostay@gmail.com');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('says what to do when no mail app opens, and clears that after a retry', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockRejectedValueOnce(new Error('No handler'));
    mockParams = { id: 'contact' };
    await show(<LegalDocumentScreen />);
    const button = screen.getByRole('button', { name: 'Email DormioStay' });
    await fireEvent.press(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      `We couldn’t open a mail app. Write to ${SUPPORT_EMAIL} from any email account.`,
    );
    open.mockResolvedValueOnce(true as never);
    await fireEvent.press(button);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
  });
});

describe('Signup consent', () => {
  const TERMS = 'I agree to the Terms of Use';
  const PRIVACY = 'I agree to the Privacy Policy';
  const box = (name: string) => screen.getByRole('checkbox', { name });
  const submit = () => fireEvent.press(screen.getByRole('button', { name: 'Create account' }));
  const typed = {
    'Full name': 'Pema Wangchuk',
    'Email address': 'pema@example.test',
    Password: 'StrongPass#2026',
    'Confirm password': 'StrongPass#2026',
  };
  const fill = async () => {
    for (const [label, value] of Object.entries(typed))
      await fireEvent.changeText(screen.getByLabelText(label), value);
  };
  const expectTyped = () => {
    for (const [label, value] of Object.entries(typed))
      expect(screen.getByLabelText(label).props.value).toBe(value);
  };

  it('needs both boxes, which start unticked, and then sends the shared versions', async () => {
    mockedSignup.mockResolvedValueOnce({ email: 'pema@example.test' } as never);
    await show(<SignupScreen />);
    await fill();
    expect(box(TERMS)).not.toBeChecked();
    expect(box(PRIVACY)).not.toBeChecked();
    await submit();
    expect(await screen.findByText('You must agree to the Terms of Use')).toBeTruthy();
    expect(screen.getByText('You must agree to the Privacy Policy')).toBeTruthy();

    await fireEvent.press(box(TERMS));
    await submit();
    await waitFor(() =>
      expect(screen.queryByText('You must agree to the Terms of Use')).toBeNull(),
    );
    expect(screen.getByText('You must agree to the Privacy Policy')).toBeTruthy();
    expect(mockedSignup).not.toHaveBeenCalled();

    await fireEvent.press(box(PRIVACY));
    await submit();
    await waitFor(() => expect(mockedSignup).toHaveBeenCalledTimes(1));
    expect(mockedSignup).toHaveBeenCalledWith({
      role: 'tenant',
      full_name: 'Pema Wangchuk',
      email: 'pema@example.test',
      password: 'StrongPass#2026',
      terms_version: TERMS_VERSION,
      privacy_version: PRIVACY_VERSION,
    });
  });

  it('opens each policy directly, and all seven, without losing the form', async () => {
    const announce = jest
      .spyOn(AccessibilityInfo, 'announceForAccessibility')
      .mockImplementation(() => {});
    await show(<SignupScreen />);
    await fill();
    await fireEvent.press(box(TERMS));

    await fireEvent.press(link('Read the Terms of Use'));
    expect(screen.getByRole('header', { name: 'Terms of Use' })).toBeTruthy();
    expect(screen.getByText(`Version ${TERMS_VERSION}`)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(`Version ${TERMS_VERSION}`)).toBeNull();

    await fireEvent.press(link('Read the Privacy Policy'));
    expect(screen.getByRole('header', { name: 'In the mobile app' })).toBeTruthy();
    // Android's back button, which the native host reports on the modal itself.
    const [modal] = screen.container.queryAll((node) => node.type === 'Modal');
    await fireEvent(modal!, 'requestClose');
    expect(screen.queryByRole('header', { name: 'In the mobile app' })).toBeNull();

    await fireEvent.press(link('All policies and help'));
    for (const id of LEGAL_DOCUMENT_IDS) {
      await fireEvent.press(link(LEGAL_DOCUMENTS[id].title));
      expect(screen.getByRole('header', { name: LEGAL_DOCUMENTS[id].title })).toBeTruthy();
      expect(screen.getByText(LEGAL_DOCUMENTS[id].summary)).toBeTruthy();
      expect(announce).toHaveBeenLastCalledWith(LEGAL_DOCUMENTS[id].title);
    }
    await fireEvent.press(screen.getByRole('button', { name: 'Done reading' }));

    expectTyped();
    expect(box(TERMS)).toBeChecked();
    expect(box(PRIVACY)).not.toBeChecked();
    expect(mockPush).not.toHaveBeenCalled();
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('after an outdated version, clears both boxes, keeps the form and asks for an app update', async () => {
    mockedSignup.mockRejectedValueOnce(new ApiError('POLICY_VERSION_OUTDATED', 'raw', 409));
    await show(<SignupScreen />);
    await fill();
    await fireEvent.press(box(TERMS));
    await fireEvent.press(box(PRIVACY));
    await submit();
    expect(within(await screen.findByRole('alert')).getByText(/Update DormioStay/)).toBeTruthy();
    expect(box(TERMS)).not.toBeChecked();
    expect(box(PRIVACY)).not.toBeChecked();
    expectTyped();
  });

  it('keeps the boxes after any other failure', async () => {
    mockedSignup.mockRejectedValueOnce(new ApiError('NETWORK_ERROR', 'raw'));
    await show(<SignupScreen />);
    await fill();
    await fireEvent.press(box(TERMS));
    await fireEvent.press(box(PRIVACY));
    await submit();
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(box(TERMS)).toBeChecked();
    expect(box(PRIVACY)).toBeChecked();
    expect(formatAuthError(new ApiError('POLICY_VERSION_OUTDATED', 'raw', 409))).toBe(
      'Our Terms of Use or Privacy Policy has changed. Update DormioStay from your app store, review the updated policies and try again.',
    );
  });
});
