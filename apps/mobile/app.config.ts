import type { ConfigContext, ExpoConfig } from 'expo/config';
import actionHosts from './src/lib/action-hosts.json';
import tokens from './src/theme/tokens.json';

function validateApiBase(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('API base must be an HTTPS URL ending in /api/v1.');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    url.pathname !== '/api/v1'
  ) {
    throw new Error('API base must be an HTTPS URL ending in /api/v1.');
  }
  return url.href;
}

export default ({ config }: ConfigContext): ExpoConfig => {
  const variant = process.env.APP_VARIANT || 'development';
  if (!['development', 'preview', 'production'].includes(variant)) {
    throw new Error('Invalid APP_VARIANT');
  }
  const apiBase = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (apiBase) validateApiBase(apiBase);
  const suffix = variant === 'production' ? '' : `.${variant}`;

  const scheme =
    variant === 'production'
      ? 'dormiostay'
      : variant === 'preview'
        ? 'dormiostay-preview'
        : 'dormiostay-development';
  const hosts = actionHosts[scheme];
  return {
    ...config,
    name: variant === 'production' ? 'DormioStay' : `DormioStay ${variant}`,
    owner: 'dormiostay',
    slug: 'dormiostay-mobile',
    version: '0.1.0',
    scheme,
    userInterfaceStyle: 'light',
    orientation: 'default',
    icon: './assets/icon.png',
    ios: {
      bundleIdentifier: `app.dormiostay.mobile${suffix}`,
      supportsTablet: true,
      config: { usesNonExemptEncryption: false },
      infoPlist: {
        EXDevMenuShowFloatingActionButton: false,
      },
      associatedDomains: hosts.map((host) => 'applinks:' + host),
    },
    android: {
      package: `app.dormiostay.mobile${suffix}`,
      permissions: [],
      blockedPermissions: [
        'android.permission.CAMERA',
        'android.permission.RECORD_AUDIO',
        // "Use current location" reads the position once, while the app is open. Nothing else may.
        'android.permission.ACCESS_BACKGROUND_LOCATION',
        'android.permission.FOREGROUND_SERVICE_LOCATION',
        'android.permission.READ_CONTACTS',
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.POST_NOTIFICATIONS',
        'android.permission.SYSTEM_ALERT_WINDOW',
      ],
      adaptiveIcon: {
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: tokens.colors.indigo,
      },
      softwareKeyboardLayoutMode: 'resize',
      intentFilters: hosts.map((host) => ({
        action: 'VIEW',
        autoVerify: true,
        category: ['BROWSABLE', 'DEFAULT'],
        data: [
          ...['/verify-email', '/reset-password'].map((path) => ({ scheme: 'https', host, path })),
          // T-27M property links (canonical and legacy). The app re-validates every link; hosted
          // assetlinks.json/AASA association remains the AUTH-04 release gate.
          ...['/property/', '/properties/'].map((pathPrefix) => ({
            scheme: 'https',
            host,
            pathPrefix,
          })),
        ],
      })),
    },
    plugins: [
      'expo-router',
      ['expo-secure-store', { configureAndroidBackup: true }],
      [
        'expo-splash-screen',
        {
          // Keep native launch handoff as a solid canvas; the JS launch scene starts on top.
          image: './assets/splash-icon.png',
          imageWidth: 100,
          backgroundColor: tokens.colors.ivory,
          ios: {
            image: './assets/dormiostay-logo.png',
            imageWidth: 96,
            backgroundColor: tokens.colors.ivory,
          },
        },
      ],
      // T-21M photo selection from device library (no camera or microphone permissions).
      [
        'expo-image-picker',
        {
          photosPermission:
            'Allow DormioStay to access your photo library to upload property photos.',
          cameraPermission: false,
          microphonePermission: false,
        },
      ],
      // "Use current location" on the host application, in the foreground only. `false` leaves out a
      // usage message that the plugin would otherwise add.
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'When you tap “Use current location”, DormioStay uses your location to fill in your property’s locality and street address.',
          locationAlwaysAndWhenInUsePermission: false,
          locationAlwaysPermission: false,
          motionUsagePermission: false,
          isIosBackgroundLocationEnabled: false,
          isAndroidBackgroundLocationEnabled: false,
          isAndroidForegroundServiceEnabled: false,
        },
      ],
      // T-26M native maps (MapLibre React Native, MIT). Adds the iOS Podfile post-install hook.
      '@maplibre/maplibre-react-native',
      // Dynamic seasonal Home hero looping muted video (foreground only, no PiP).
      ['expo-video', { supportsBackgroundPlayback: false, supportsPictureInPicture: false }],
      './plugins/with-ios-scene-delegate.cjs',
      './plugins/with-network-inspector-disabled.cjs',
      './plugins/with-android-font-scale.cjs',
    ],
    experiments: { typedRoutes: true },
    extra: {
      ...config.extra,
      eas: { projectId: '99c16a2f-a890-495e-a57b-9513015ea292' },
    },
  };
};
