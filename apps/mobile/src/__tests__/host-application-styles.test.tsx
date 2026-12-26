/**
 * NativeWind wraps Pressable on a device but not under Jest, so a style that it drops still looks
 * right in every other test. Loading its component list here switches the wrapping on.
 */
import 'react-native-css-interop/dist/runtime/components';
import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { render, screen } from '@testing-library/react-native';
import { DocumentsCard } from '../components/owner/host-application/DocumentsCard';
import { LocalityField } from '../components/owner/host-application/LocalityField';
import { HostPressable } from '../components/owner/host-application/parts';

const flat = (element: { props: Record<string, unknown> }) =>
  StyleSheet.flatten(element.props.style as never) as Record<string, unknown>;
const button = (name: string) => screen.getByRole('button', { name });
const GANGTOK = {
  id: 'gangtok',
  name: 'Gangtok',
  type: 'city' as const,
  parent_id: null,
  latitude: 27.33,
  longitude: 88.61,
  aliases: [],
  display_order: 1,
};
const detection = {
  detecting: false,
  error: null,
  fill: null,
  localityFilled: true,
  addressFilled: false,
  detect: jest.fn(),
  cancel: jest.fn(),
  choose: jest.fn(),
  undo: jest.fn(),
};
const locality = (extra: object, id = '') => (
  <LocalityField
    locations={[GANGTOK]}
    listState="ready"
    onRetry={jest.fn()}
    value={{ id, text: null }}
    locked={false}
    busy={false}
    detection={{ ...detection, ...extra }}
  />
);

it('keeps the layout of a pressable', async () => {
  await render(
    <HostPressable accessibilityRole="button" accessibilityLabel="x" style={{ padding: 3 }}>
      <Text>x</Text>
    </HostPressable>,
  );
  expect(flat(button('x'))).toMatchObject({ padding: 3 });
});

it.each([false, true])(
  'draws the location button as one row (detecting: %s)',
  async (detecting) => {
    await render(locality({ detecting }));
    expect(flat(button('Use Current Location'))).toMatchObject({
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: '#EEF2FF',
      borderColor: '#C7D2FE',
      borderRadius: 999,
    });
    expect(screen.getByText(detecting ? 'Detecting...' : 'Use Current Location')).toBeTruthy();
  },
);

it('draws the detected locality as one row', async () => {
  await render(locality({}, 'gangtok'));
  expect(flat(screen.getByTestId('locality-detected-bar'))).toMatchObject({ flexDirection: 'row' });
  expect(flat(button('Change locality'))).toMatchObject({ flexShrink: 0 });
});

it('draws the upload button as a card', async () => {
  await render(
    <DocumentsCard
      documents={[]}
      docType="property_proof"
      onDocTypeChange={jest.fn()}
      onUpload={jest.fn()}
      uploadLabel={null}
      disabled={false}
      locked={false}
    />,
  );
  expect(flat(button('Choose & upload file'))).toMatchObject({
    flexDirection: 'row',
    borderStyle: 'dashed',
    borderRadius: 16,
  });
});
