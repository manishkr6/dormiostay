export interface DevicePosition {
  latitude: number;
  longitude: number;
  accuracyMetres: number;
}

export type DevicePositionResult =
  | { status: 'found'; position: DevicePosition }
  | { status: 'denied' }
  /** No position, or none within a reasonable time after permission was given. */
  | { status: 'unavailable' }
  /** This build contains no location module and declares no location permission. */
  | { status: 'not_enabled' };

/**
 * The one place that reads the position of this device. No location module is installed and
 * app.config.ts blocks the Android permissions, so today it can only say so. Turning it on needs
 * expo-location, the permission settings and a new native build.
 */
export async function readDevicePosition(): Promise<DevicePositionResult> {
  return { status: 'not_enabled' };
}
