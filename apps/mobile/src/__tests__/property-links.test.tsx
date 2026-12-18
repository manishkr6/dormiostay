// T-27M property links, canonical share URL and validated post-login return.
jest.mock('expo-constants', () => ({ expoConfig: { scheme: 'dormiostay' } }));
import React from 'react';
import { Share } from 'react-native';
import { render, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { propertyLinkTarget, propertyRoute, safeIncomingPath } from '../lib/linking';
import { canonicalPropertyUrl, shareProperty } from '../lib/property-share';
import { redirectSystemPath } from '../../app/+native-intent';
import LoginScreen from '../../app/auth/login';
import { useAuth } from '../providers/auth-context';

jest.mock('expo-router', () => ({ useRouter: jest.fn(), useLocalSearchParams: jest.fn() }));
jest.mock('../providers/auth-context', () => ({ useAuth: jest.fn() }));

const CAMPUS = '6b34e2c7-ea08-4b8b-9c09-8086cfea4edd';

describe('property deep links', () => {
  it.each([
    ['https://dormiostay.com/property/hilltop-residency', '/properties/hilltop-residency'],
    ['https://www.dormiostay.com/property/hilltop-residency/', '/properties/hilltop-residency'],
    ['https://dormiostay.com/properties/hilltop-residency', '/properties/hilltop-residency'],
    ['dormiostay://property/hilltop-residency', '/properties/hilltop-residency'],
    ['dormiostay-preview://properties/hilltop-residency', '/properties/hilltop-residency'],
    ['/property/hilltop-residency', '/properties/hilltop-residency'],
    [
      `https://dormiostay.com/property/hilltop-residency?institution_id=${CAMPUS}`,
      `/properties/hilltop-residency?institution_id=${CAMPUS}`,
    ],
    [
      `dormiostay://property/hilltop-residency?institution_id=${CAMPUS}`,
      `/properties/hilltop-residency?institution_id=${CAMPUS}`,
    ],
  ])('accepts %s', (link, route) => {
    expect(safeIncomingPath(link)).toBe(route);
    expect(redirectSystemPath({ path: link, initial: true })).toBe(route);
  });

  it.each([
    'https://dormiostay.com/property/hilltop-residency?preview=true',
    `https://dormiostay.com/property/hilltop-residency?institution_id=${CAMPUS}&preview=true`,
    `https://dormiostay.com/property/hilltop-residency?institution_id=${CAMPUS}&institution_id=${CAMPUS}`,
    'https://dormiostay.com/property/hilltop-residency?institution_id=not-a-uuid',
    'https://dormiostay.com/property/hilltop-residency?utm_source=x',
    'https://dormiostay.com/property/Hilltop-Residency',
    'https://dormiostay.com/property/hilltop%2Fresidency',
    'https://dormiostay.com/property/hilltop-residency#photos',
    'https://dormiostay.com/property/-hilltop',
    `https://dormiostay.com/property/${'a'.repeat(121)}`,
    'https://dormiostay.com/property/',
    'https://dormiostay.com/property/hilltop-residency/rooms',
    'https://dormiostay.com/property/../admin',
    'https://dormiostay.com:8443/property/hilltop-residency',
    'https://user@dormiostay.com/property/hilltop-residency',
    'https://evil.example/property/hilltop-residency',
    'https://dormiostay.com.evil.example/property/hilltop-residency',
    'http://dormiostay.com/property/hilltop-residency',
    'javascript://dormiostay.com/property/hilltop-residency',
    '//dormiostay.com/property/hilltop-residency',
    '/property-preview',
  ])('rejects %s to the safe home', (link) => {
    expect(safeIncomingPath(link)).toBe('/');
    expect(propertyLinkTarget(link)).toBeNull();
  });

  it('parses validated targets and builds the internal route', () => {
    expect(propertyLinkTarget(`/properties/hilltop-residency?institution_id=${CAMPUS}`)).toEqual({
      slug: 'hilltop-residency',
      institutionId: CAMPUS,
    });
    expect(propertyLinkTarget('/tenant/saved')).toBeNull();
    expect(propertyRoute({ slug: 'hilltop-residency', institutionId: null })).toBe(
      '/properties/hilltop-residency',
    );
  });
});

describe('canonical share URL', () => {
  it('uses the variant’s first approved Web host and the canonical path', () => {
    expect(canonicalPropertyUrl('hilltop-residency')).toBe(
      'https://dormiostay.com/property/hilltop-residency',
    );
    expect(canonicalPropertyUrl('hilltop-residency', 'dormiostay-preview')).toBe(
      'https://staging.dormiostay.com/property/hilltop-residency',
    );
    expect(canonicalPropertyUrl('hilltop-residency', 'unknown-scheme')).toBeNull();
    expect(canonicalPropertyUrl('../admin')).toBeNull();
  });

  it('opens the native share sheet with only the public name and canonical URL', async () => {
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: Share.sharedAction });
    await expect(shareProperty('hilltop-residency', 'Hilltop Residency')).resolves.toBe('shared');
    expect(share).toHaveBeenCalledWith(
      {
        title: 'Hilltop Residency',
        message:
          'Hilltop Residency on DormioStay: https://dormiostay.com/property/hilltop-residency',
        url: 'https://dormiostay.com/property/hilltop-residency',
      },
      expect.objectContaining({ dialogTitle: 'Share Hilltop Residency' }),
    );
    share.mockResolvedValueOnce({ action: Share.dismissedAction });
    await expect(shareProperty('hilltop-residency', 'Hilltop Residency')).resolves.toBe(
      'dismissed',
    );
    share.mockRejectedValueOnce(new Error('no activity'));
    await expect(shareProperty('hilltop-residency', 'Hilltop Residency')).resolves.toBe('failed');
    share.mockRestore();
  });
});

describe('post-login return to a property', () => {
  const replace = jest.fn();
  const dismissTo = jest.fn();
  const signedIn = (role: string, verified = true) =>
    jest.mocked(useAuth).mockReturnValue({
      status: 'authenticated',
      user: { id: 'u1', role, email: 'student@example.com', email_verified: verified },
      profile: null,
      authDisabled: false,
      sessionGeneration: 1,
      sessionNotice: null,
      clearSessionNotice: jest.fn(),
      login: jest.fn(),
      logout: jest.fn(),
      syncProfile: jest.fn(),
      credentialForUser: () => 'fixture',
      refreshSession: jest.fn(),
    } as unknown as ReturnType<typeof useAuth>);

  const renderLogin = (returnTo: string) => {
    jest.mocked(useLocalSearchParams).mockReturnValue({ returnTo });
    return render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 44, left: 0, right: 0, bottom: 34 },
        }}
      >
        <LoginScreen />
      </SafeAreaProvider>,
    );
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(useRouter).mockReturnValue({
      replace,
      dismissTo,
      push: jest.fn(),
      setParams: jest.fn(),
    } as unknown as ReturnType<typeof useRouter>);
  });

  it('returns a verified user to the validated property route, whatever the role', async () => {
    for (const role of ['tenant', 'owner']) {
      dismissTo.mockClear();
      signedIn(role);
      await renderLogin(`/properties/hilltop-residency?institution_id=${CAMPUS}`);
      await waitFor(() =>
        expect(dismissTo).toHaveBeenCalledWith(
          `/properties/hilltop-residency?institution_id=${CAMPUS}`,
        ),
      );
    }
    expect(replace).not.toHaveBeenCalled();
  });

  it('never follows an invalid, preview or foreign property return', async () => {
    signedIn('tenant');
    for (const returnTo of [
      '/properties/hilltop-residency?preview=true',
      '/properties/Hilltop',
      'https://evil.example/property/hilltop-residency',
    ]) {
      replace.mockClear();
      await renderLogin(returnTo);
      await waitFor(() => expect(replace).toHaveBeenCalledWith('/tenant'));
    }
    expect(dismissTo).not.toHaveBeenCalled();
  });

  it('keeps unverified non-tenant accounts on their existing verification path and allows unverified tenants to return to a property', async () => {
    signedIn('owner', false);
    await renderLogin('/properties/hilltop-residency');
    await waitFor(() => expect(replace).toHaveBeenCalled());
    expect(dismissTo).not.toHaveBeenCalled();

    dismissTo.mockClear();
    signedIn('tenant', false);
    await renderLogin('/properties/hilltop-residency');
    await waitFor(() => expect(dismissTo).toHaveBeenCalledWith('/properties/hilltop-residency'));
  });
});
