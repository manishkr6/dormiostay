/**
 * NativeWind wraps Pressable on a device but not under Jest, so a style that it drops still looks
 * right in every other test. Loading its component list here switches the wrapping on.
 */
import 'react-native-css-interop/dist/runtime/components';
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { Pressable, StyleSheet, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { AuthGateModal } from '../components/auth-gate-modal';
import { LegalDocumentLinks } from '../components/legal-document';
import { PropertyCard } from '../components/property-card';
import { StyledPressable } from '../components/styled-pressable';
import { Checkbox } from '../components/ui';
import { MOCK_LISTINGS } from '../fixtures/mock-listings';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock('../providers/session-context', () => ({
  useSession: () => ({ setIntendedDestination: jest.fn() }),
}));

const styleOf = (name: string | RegExp) =>
  StyleSheet.flatten(screen.getByLabelText(name).props.style as never) as Record<string, unknown>;

it('loses a style given as a function, which is why StyledPressable exists', async () => {
  await render(
    <>
      <Pressable accessibilityLabel="function" style={() => ({ padding: 3 })}>
        <Text>x</Text>
      </Pressable>
      <StyledPressable
        accessibilityLabel="plain"
        style={{ padding: 3 }}
        pressedStyle={{ opacity: 0.5 }}
      >
        <Text>x</Text>
      </StyledPressable>
    </>,
  );
  expect(styleOf('function')?.padding).toBeUndefined();
  expect(styleOf('plain')).toEqual({ padding: 3 });
  await fireEvent(screen.getByLabelText('plain'), 'pressIn');
  expect(styleOf('plain')).toEqual({ padding: 3, opacity: 0.5 });
  await fireEvent(screen.getByLabelText('plain'), 'pressOut');
  expect(styleOf('plain')).toEqual({ padding: 3 });
});

it('keeps the row of a checkbox, and dims it while disabled', async () => {
  await render(<Checkbox label="Agree" value={false} onChange={jest.fn()} disabled />);
  expect(styleOf('Agree')).toMatchObject({ flexDirection: 'row', opacity: 0.5 });
});

it('keeps the card and the round heart of a property card', async () => {
  const listing = MOCK_LISTINGS[0]!;
  await render(<PropertyCard listing={listing} />);
  expect(styleOf(new RegExp(`^${listing.name}, `)).borderRadius).toBeGreaterThan(0);
  expect(styleOf(/to favorites$|from favorites$/)).toMatchObject({ position: 'absolute' });
});

it('keeps the rows of the policy links', async () => {
  await render(<LegalDocumentLinks onOpen={jest.fn()} />);
  expect(styleOf('Privacy Policy')).toMatchObject({ flexDirection: 'row' });
});

it('keeps the close button of the sign-in dialog in its corner', async () => {
  await render(<AuthGateModal visible onClose={jest.fn()} />);
  expect(styleOf('Close sign in dialog')).toMatchObject({ position: 'absolute' });
});

it('gives no Pressable a style function anywhere in the app', () => {
  const root = join(__dirname, '..', '..');
  const files = ['app', 'src'].flatMap((folder) =>
    readdirSync(join(root, folder), { recursive: true, encoding: 'utf8' })
      .filter((name) => name.endsWith('.tsx') && !name.includes('__tests__'))
      .map((name) => join(folder, name)),
  );
  expect(files.length).toBeGreaterThan(50);
  const offenders = files.filter((name) =>
    /^(?!\s*\*).*\bstyle=\{\s*\(/m.test(readFileSync(join(root, name), 'utf8')),
  );
  expect(offenders).toEqual([]);
});
