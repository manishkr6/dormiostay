import React, { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { MapLibreMockState } from '../../__mocks__/@maplibre/maplibre-react-native';

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

import { PinPlacementMap } from '../components/map/pin-placement-map';
import {
  formatPinCoordinate,
  normalizePinCoordinate,
  nudgePinCoordinate,
  parseCoordinateInput,
  type PinCoordinate,
} from '../lib/pin-placement';
import { FIXTURE_MAP_CREDIT, type NativeMapConfiguration } from '../lib/map-config';

const lib = () =>
  (globalThis as { __maplibreMock?: MapLibreMockState }).__maplibreMock as MapLibreMockState;

const FIXTURE: NativeMapConfiguration = {
  ok: true,
  mapStyle: { version: 8, sources: {}, layers: [] },
  source: 'fixture',
  credit: FIXTURE_MAP_CREDIT,
};

function Harness({
  initial,
  configuration = FIXTURE,
  onChange,
}: {
  initial: PinCoordinate | null;
  configuration?: NativeMapConfiguration;
  onChange?: (value: PinCoordinate) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <PinPlacementMap
      value={value}
      configuration={configuration}
      onChange={(next) => {
        onChange?.(next);
        setValue(next);
      }}
    />
  );
}

describe('pin placement rules', () => {
  it('validates typed coordinates with specific messages', () => {
    expect(parseCoordinateInput(' 27.3314 ', '88.6138')).toEqual({
      ok: true,
      value: { latitude: 27.3314, longitude: 88.6138 },
    });
    expect(parseCoordinateInput('', 'abc')).toEqual({
      ok: false,
      latitudeError: 'Enter a latitude.',
      longitudeError: 'Enter the longitude as a decimal number, for example 27.3314.',
    });
    expect(parseCoordinateInput('91', '-181')).toEqual({
      ok: false,
      latitudeError: 'The latitude must be between -90 and 90.',
      longitudeError: 'The longitude must be between -180 and 180.',
    });
    expect(parseCoordinateInput('1e3', '88')).toMatchObject({ ok: false });
  });

  it('rounds to the stored precision and rejects anything outside the globe', () => {
    expect(normalizePinCoordinate({ latitude: 27.123456789, longitude: -0.00000001 })).toEqual({
      latitude: 27.1234568,
      longitude: 0,
    });
    expect(normalizePinCoordinate({ latitude: Number.NaN, longitude: 1 })).toBeNull();
    expect(normalizePinCoordinate({ latitude: 1, longitude: 180.5 })).toBeNull();
  });

  it('nudges in steps, clamping latitude and wrapping longitude', () => {
    expect(nudgePinCoordinate({ latitude: 27.3314, longitude: 88.6138 }, 'north')).toEqual({
      latitude: 27.3315,
      longitude: 88.6138,
    });
    expect(nudgePinCoordinate({ latitude: 90, longitude: 0 }, 'north').latitude).toBe(90);
    expect(nudgePinCoordinate({ latitude: 0, longitude: 179.99995 }, 'east').longitude).toBe(
      -179.99995,
    );
    expect(formatPinCoordinate(27.5)).toBe('27.5');
    expect(formatPinCoordinate(10)).toBe('10');
  });
});

describe('Owner pin-placement adapter', () => {
  beforeEach(() => {
    mockApiClient.mockReset();
    (globalThis as { __maplibreMock?: MapLibreMockState }).__maplibreMock?.reset();
  });

  it('shows an existing pin and moves it by tap, drag and accessible nudges', async () => {
    const onChange = jest.fn();
    await render(
      <Harness initial={{ latitude: 27.3314, longitude: 88.6138 }} onChange={onChange} />,
    );
    expect(await screen.findByTestId('annotation:property-pin')).toBeTruthy();
    expect(screen.getByDisplayValue('27.3314')).toBeTruthy();
    expect(lib().annotations['property-pin']?.draggable).toBe(true);

    await act(async () => {
      (lib().mapProps?.onPress as (e: unknown) => void)({
        nativeEvent: { lngLat: [88.62, 27.34], point: [0, 0] },
      });
    });
    expect(onChange).toHaveBeenLastCalledWith({ latitude: 27.34, longitude: 88.62 });
    expect(screen.getByDisplayValue('27.34')).toBeTruthy();

    await act(async () => {
      (lib().annotations['property-pin']?.onDragEnd as (e: unknown) => void)({
        nativeEvent: { id: 'property-pin', lngLat: [88.63, 27.35], point: [0, 0] },
      });
    });
    expect(onChange).toHaveBeenLastCalledWith({ latitude: 27.35, longitude: 88.63 });

    await fireEvent.press(screen.getByLabelText('Move pin north'));
    expect(onChange).toHaveBeenLastCalledWith({ latitude: 27.3501, longitude: 88.63 });
    expect(screen.getByText('Pin at 27.3501, 88.63')).toBeTruthy();
  });

  it('places the pin at the map centre', async () => {
    const onChange = jest.fn();
    await render(<Harness initial={null} onChange={onChange} />);
    await screen.findByTestId('pin-map');
    lib().center = [88.6, 27.3];
    await act(async () => {
      await fireEvent.press(screen.getByText('Place pin at map centre'));
    });
    expect(onChange).toHaveBeenLastCalledWith({ latitude: 27.3, longitude: 88.6 });
  });

  it('accepts only valid typed coordinates', async () => {
    const onChange = jest.fn();
    await render(<Harness initial={null} onChange={onChange} />);
    expect(screen.getByText('No pin placed yet')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Latitude'), '95');
    await fireEvent.changeText(screen.getByLabelText('Longitude'), '88.6');
    await fireEvent.press(screen.getByText('Use these coordinates'));
    expect(screen.getByText('The latitude must be between -90 and 90.')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText('Latitude'), '27.3314');
    await fireEvent.press(screen.getByText('Use these coordinates'));
    expect(onChange).toHaveBeenLastCalledWith({ latitude: 27.3314, longitude: 88.6 });
  });

  it('keeps manual entry working when the map fails, and can retry the map', async () => {
    const onChange = jest.fn();
    await render(<Harness initial={null} onChange={onChange} />);
    await screen.findByTestId('pin-map');
    await act(async () => {
      (lib().mapProps?.onDidFailLoadingMap as () => void)();
    });
    expect(
      screen.getByText('The map could not be loaded. Enter the coordinates below instead.'),
    ).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Latitude'), '27.3');
    await fireEvent.changeText(screen.getByLabelText('Longitude'), '88.6');
    await fireEvent.press(screen.getByText('Use these coordinates'));
    expect(onChange).toHaveBeenLastCalledWith({ latitude: 27.3, longitude: 88.6 });
    await fireEvent.press(screen.getByText('Retry map'));
    expect(await screen.findByTestId('pin-map')).toBeTruthy();
  });

  it('works without a map key and never calls a geocoding service', async () => {
    const onChange = jest.fn();
    await render(
      <Harness
        initial={null}
        configuration={{ ok: false, reason: 'missing-key' }}
        onChange={onChange}
      />,
    );
    expect(
      screen.getByText(
        'The map is not available in this build. Enter the coordinates below instead.',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('pin-map')).toBeNull();
    await fireEvent.changeText(screen.getByLabelText('Latitude'), '27.3');
    await fireEvent.changeText(screen.getByLabelText('Longitude'), '88.6');
    await fireEvent.press(screen.getByText('Use these coordinates'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(mockApiClient).not.toHaveBeenCalled();
  });
  it('clears both typed fields when the controlled value becomes null', async () => {
    const onChange = jest.fn();
    const view = (value: PinCoordinate | null) => (
      <PinPlacementMap value={value} configuration={FIXTURE} onChange={onChange} />
    );
    await render(view({ latitude: 27.33, longitude: 88.61 }));
    expect(screen.getByLabelText('Latitude').props.value).toBe('27.33');
    expect(screen.getByLabelText('Longitude').props.value).toBe('88.61');
    await screen.rerender(view(null));
    expect(screen.getByText('No pin placed yet')).toBeTruthy();
    expect(screen.getByLabelText('Latitude').props.value).toBe('');
    expect(screen.getByLabelText('Longitude').props.value).toBe('');
    // The cleared location cannot come back without new input.
    await fireEvent.press(screen.getByText('Use these coordinates'));
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a latitude.')).toBeTruthy();
  });

  it('updates both typed fields when the controlled value changes', async () => {
    const onChange = jest.fn();
    const view = (value: PinCoordinate | null) => (
      <PinPlacementMap value={value} configuration={FIXTURE} onChange={onChange} />
    );
    await render(view({ latitude: 27.33, longitude: 88.61 }));
    await screen.rerender(view({ latitude: 27.4, longitude: 88.7 }));
    expect(screen.getByLabelText('Latitude').props.value).toBe('27.4');
    expect(screen.getByLabelText('Longitude').props.value).toBe('88.7');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('places a newly typed pin after the value was cleared', async () => {
    const onChange = jest.fn();
    const view = (value: PinCoordinate | null) => (
      <PinPlacementMap value={value} configuration={FIXTURE} onChange={onChange} />
    );
    await render(view({ latitude: 27.33, longitude: 88.61 }));
    await screen.rerender(view(null));
    await fireEvent.changeText(screen.getByLabelText('Latitude'), '27.35');
    await fireEvent.changeText(screen.getByLabelText('Longitude'), '88.62');
    await fireEvent.press(screen.getByText('Use these coordinates'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({ latitude: 27.35, longitude: 88.62 });
  });
});
