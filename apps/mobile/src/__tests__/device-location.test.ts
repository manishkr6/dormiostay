import * as Location from 'expo-location';
import { POSITION_TIMEOUT_MS, readDevicePosition } from '../lib/device-location';

jest.mock('expo-location', () => ({
  Accuracy: { High: 4 },
  requestForegroundPermissionsAsync: jest.fn(),
  requestBackgroundPermissionsAsync: jest.fn(),
  hasServicesEnabledAsync: jest.fn(),
  getCurrentPositionAsync: jest.fn(),
  getLastKnownPositionAsync: jest.fn(),
}));

const mocked = jest.mocked(Location);
const allow = (granted: boolean) =>
  mocked.requestForegroundPermissionsAsync.mockResolvedValue({ granted } as never);
const answer = (coords: object) =>
  mocked.getCurrentPositionAsync.mockResolvedValue({ coords } as never);
const HERE = { latitude: 27.3111, longitude: 88.5971, accuracy: 12 };

beforeEach(() => {
  jest.resetAllMocks();
  allow(true);
  mocked.hasServicesEnabledAsync.mockResolvedValue(true);
  answer(HERE);
});
afterEach(() => {
  jest.useRealTimers();
  // An older position is not where the host is now, and nothing here works in the background.
  expect(mocked.getLastKnownPositionAsync).not.toHaveBeenCalled();
  expect(mocked.requestBackgroundPermissionsAsync).not.toHaveBeenCalled();
});

it('returns the position once permission is given', async () => {
  await expect(readDevicePosition()).resolves.toEqual({
    status: 'found',
    position: { latitude: 27.3111, longitude: 88.5971, accuracyMetres: 12 },
  });
  expect(mocked.getCurrentPositionAsync).toHaveBeenCalledTimes(1);
  expect(mocked.getCurrentPositionAsync).toHaveBeenCalledWith({
    accuracy: 4,
    mayShowUserSettingsDialog: false,
  });
});

it('reads nothing when permission is denied', async () => {
  allow(false);
  await expect(readDevicePosition()).resolves.toEqual({ status: 'denied' });
  expect(mocked.getCurrentPositionAsync).not.toHaveBeenCalled();
});

it('reads nothing when location services are switched off', async () => {
  mocked.hasServicesEnabledAsync.mockResolvedValue(false);
  await expect(readDevicePosition()).resolves.toEqual({ status: 'off' });
  expect(mocked.requestForegroundPermissionsAsync).not.toHaveBeenCalled();
  expect(mocked.getCurrentPositionAsync).not.toHaveBeenCalled();
});

it.each([
  ['the permission request', mocked.requestForegroundPermissionsAsync],
  ['the services check', mocked.hasServicesEnabledAsync],
  ['the position', mocked.getCurrentPositionAsync],
])('is unavailable when %s fails', async (_what, call) => {
  (call as jest.Mock).mockRejectedValue(new Error('native failure'));
  await expect(readDevicePosition()).resolves.toEqual({ status: 'unavailable' });
});

it.each([
  ['no accuracy', { ...HERE, accuracy: null }],
  ['a negative accuracy', { ...HERE, accuracy: -1 }],
  ['no latitude', { ...HERE, latitude: NaN }],
])('refuses a position with %s', async (_what, coords) => {
  answer(coords);
  await expect(readDevicePosition()).resolves.toEqual({ status: 'unavailable' });
});

it('gives up on a position that never comes, and ignores a late one', async () => {
  jest.useFakeTimers();
  let late!: (value: never) => void;
  mocked.getCurrentPositionAsync.mockReturnValue(new Promise((resolve) => (late = resolve)));
  const done = jest.fn();
  const result = readDevicePosition().then((value) => (done(value), value));
  await jest.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS - 1);
  expect(done).not.toHaveBeenCalled();
  await jest.advanceTimersByTimeAsync(1);
  late({ coords: HERE } as never);
  await expect(result).resolves.toEqual({ status: 'unavailable' });
});

it('does not count the time that the permission dialog is open', async () => {
  jest.useFakeTimers();
  let choose!: (value: never) => void;
  mocked.requestForegroundPermissionsAsync.mockReturnValue(
    new Promise((resolve) => (choose = resolve)),
  );
  const result = readDevicePosition();
  await jest.advanceTimersByTimeAsync(POSITION_TIMEOUT_MS * 4);
  choose({ granted: true } as never);
  await expect(result).resolves.toMatchObject({ status: 'found' });
  expect(jest.getTimerCount()).toBe(0);
});
