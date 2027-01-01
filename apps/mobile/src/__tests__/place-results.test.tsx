import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import '../test-support/query-notifications';
import { PlaceResults } from '../components/place-results';

const mockReadDevicePosition = jest.fn();
jest.mock('../lib/device-location', () => ({
  readDevicePosition: (...args: unknown[]) => mockReadDevicePosition(...args),
}));

const mockApiClient = jest.fn();
jest.mock('../lib/client', () => ({
  apiClient: (...args: unknown[]) => mockApiClient(...args),
}));

const GANGTOK = {
  id: 'loc-gangtok',
  name: 'Gangtok',
  type: 'city',
  parent_id: null,
  aliases: [],
  display_order: 1,
  latitude: 27.3314,
  longitude: 88.6138,
};
const TADONG = {
  id: 'loc-tadong',
  name: 'Tadong',
  type: 'neighbourhood',
  parent_id: 'loc-gangtok',
  aliases: [],
  display_order: 2,
  latitude: 27.3167,
  longitude: 88.5983,
};
const MAJITAR = {
  id: 'loc-majitar',
  name: 'Majitar',
  type: 'neighbourhood',
  parent_id: null,
  aliases: ['SMIT'],
  display_order: 3,
  latitude: 27.1815,
  longitude: 88.5011,
};
const CAMPUS = {
  id: 'inst-1',
  name: 'ICFAI University Sikkim',
  location_id: 'loc-tadong',
  aliases: [],
  latitude: 27.317,
  longitude: 88.599,
};

const respond = (locations: unknown[] = [GANGTOK, TADONG, MAJITAR], institutions = [CAMPUS]) =>
  mockApiClient.mockImplementation(async (url: string) => {
    if (url === '/locations') return { items: locations };
    if (url === '/institutions') return { items: institutions };
    return { items: [] };
  });

const show = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}
    >
      {ui}
    </QueryClientProvider>,
  );

beforeEach(() => {
  jest.clearAllMocks();
  respond();
});

describe('PlaceResults', () => {
  it('renders Use current location and grouped areas and campuses', async () => {
    const onChoose = jest.fn();
    await show(<PlaceResults query="" enabled bottomSpace={24} onChoose={onChoose} />);
    expect(await screen.findByRole('button', { name: 'Use current location' })).toBeTruthy();
    expect(await screen.findByRole('button', { name: 'Stays in Tadong' })).toBeTruthy();
    expect(screen.getByText('ICFAI University Sikkim')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Stays in Majitar' }));
    expect(onChoose).toHaveBeenCalledWith({
      kind: 'location',
      location_id: 'loc-majitar',
      label: 'Majitar',
    });
  });

  it('picks the nearest neighbourhood when current location succeeds', async () => {
    mockReadDevicePosition.mockResolvedValue({
      status: 'found',
      position: { latitude: 27.317, longitude: 88.5985, accuracyMetres: 12 },
    });
    const onChoose = jest.fn();
    await show(<PlaceResults query="" enabled bottomSpace={24} onChoose={onChoose} />);
    await screen.findByRole('button', { name: 'Stays in Tadong' });
    await fireEvent.press(screen.getByRole('button', { name: 'Use current location' }));
    await waitFor(() =>
      expect(onChoose).toHaveBeenCalledWith({
        kind: 'location',
        location_id: 'loc-tadong',
        label: expect.stringContaining('Tadong'),
      }),
    );
  });

  it.each([
    ['off', /Turn on Location Services/],
    ['denied', /Location permission denied/],
    ['unavailable', /Couldn't read your current location/],
  ] as const)('shows a clear alert when location status is %s', async (status, message) => {
    mockReadDevicePosition.mockResolvedValue({ status });
    const onChoose = jest.fn();
    await show(<PlaceResults query="" enabled bottomSpace={24} onChoose={onChoose} />);
    await screen.findByRole('button', { name: 'Stays in Tadong' });
    await fireEvent.press(screen.getByRole('button', { name: 'Use current location' }));
    expect(await screen.findByText(message)).toBeTruthy();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('warns honestly when the device is outside supported Sikkim areas', async () => {
    mockReadDevicePosition.mockResolvedValue({
      status: 'found',
      position: { latitude: 28.6139, longitude: 77.209, accuracyMetres: 15 },
    });
    const onChoose = jest.fn();
    await show(<PlaceResults query="" enabled bottomSpace={24} onChoose={onChoose} />);
    await screen.findByRole('button', { name: 'Stays in Tadong' });
    await fireEvent.press(screen.getByRole('button', { name: 'Use current location' }));
    expect(await screen.findByText(/No DormioStay areas found near your location/)).toBeTruthy();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('warns honestly when catalog areas have no coordinates', async () => {
    respond([{ ...GANGTOK, latitude: null, longitude: null }]);
    mockReadDevicePosition.mockResolvedValue({
      status: 'found',
      position: { latitude: 27.33, longitude: 88.61, accuracyMetres: 10 },
    });
    const onChoose = jest.fn();
    await show(<PlaceResults query="" enabled bottomSpace={24} onChoose={onChoose} />);
    await screen.findByText('Gangtok');
    await fireEvent.press(screen.getByRole('button', { name: 'Use current location' }));
    expect(await screen.findByText(/Area coordinates aren't available yet/)).toBeTruthy();
    expect(onChoose).not.toHaveBeenCalled();
  });

  it('hides Use current location while typing and offers free-text search', async () => {
    const onChoose = jest.fn();
    await show(<PlaceResults query="  Deorali  " enabled bottomSpace={24} onChoose={onChoose} />);
    expect(screen.queryByRole('button', { name: 'Use current location' })).toBeNull();
    await fireEvent.press(
      screen.getByRole('button', { name: 'Search stays matching the area “Deorali”' }),
    );
    expect(onChoose).toHaveBeenCalledWith({
      kind: 'query',
      location_query: 'Deorali',
      label: 'Deorali',
    });
  });
});
