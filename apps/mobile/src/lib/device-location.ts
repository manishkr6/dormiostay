import * as Location from 'expo-location';

export interface DevicePosition {
  latitude: number;
  longitude: number;
  accuracyMetres: number;
}

export type DevicePositionResult =
  | { status: 'found'; position: DevicePosition }
  | { status: 'denied' }
  /** Location is switched off for the whole device. */
  | { status: 'off' }
  /** No usable position, or none in time after permission was given. */
  | { status: 'unavailable' };

/** iOS gives its best position after about ten seconds, so the limit has to be longer. */
export const POSITION_TIMEOUT_MS = 15_000;

async function currentPosition(): Promise<DevicePositionResult> {
  const { coords } = await Location.getCurrentPositionAsync({
    accuracy: Location.Accuracy.High,
    // Android's own dialog about better accuracy would use up the time limit.
    mayShowUserSettingsDialog: false,
  });
  const { latitude, longitude, accuracy } = coords;
  // Without an accuracy, nothing says whether a street address would be the right one. iOS marks an
  // invalid position with a negative one.
  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    accuracy === null ||
    !Number.isFinite(accuracy) ||
    accuracy < 0
  )
    return { status: 'unavailable' };
  return { status: 'found', position: { latitude, longitude, accuracyMetres: accuracy } };
}

/**
 * The one place that reads the position of this device: once, in the foreground, and only when the
 * host asks for it. Never rejects, and never answers with an older or an assumed position.
 */
export async function readDevicePosition(): Promise<DevicePositionResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    // Asked first, because iOS reports every app as denied while the whole device is switched off.
    if (!(await Location.hasServicesEnabledAsync())) return { status: 'off' };
    // Has no time limit: the host may take a while to answer the system dialog.
    const permission = await Location.requestForegroundPermissionsAsync();
    if (!permission.granted) return { status: 'denied' };
    return await Promise.race([
      currentPosition(),
      new Promise<DevicePositionResult>((resolve) => {
        timer = setTimeout(() => resolve({ status: 'unavailable' }), POSITION_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timer);
  }
}
