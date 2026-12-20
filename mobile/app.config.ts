import type { ExpoConfig } from 'expo/config';

/**
 * Branding and server are configured with environment variables at build time
 * (see .env.example) so the core code never changes:
 *   APP_NAME, APP_ICON, APP_SLUG, IOS_BUNDLE_ID, ANDROID_PACKAGE, EXPO_PUBLIC_API_URL, EAS_PROJECT_ID
 */
const APP_NAME = process.env.APP_NAME ?? 'SecureConnect';
const APP_ICON = process.env.APP_ICON ?? './assets/icon.png';
const SLUG = process.env.APP_SLUG ?? 'secureconnect';

const config: ExpoConfig = {
  name: APP_NAME,
  slug: SLUG,
  scheme: SLUG,
  version: '1.0.0',
  orientation: 'portrait',
  icon: APP_ICON,
  userInterfaceStyle: 'light',
  ios: {
    bundleIdentifier: process.env.IOS_BUNDLE_ID ?? 'com.example.secureconnect',
    supportsTablet: false,
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: process.env.ANDROID_PACKAGE ?? 'com.example.secureconnect',
    // Keep app data out of Google/ADB backups.
    allowBackup: false,
    adaptiveIcon: {
      backgroundColor: '#1F6FEB',
      foregroundImage: process.env.APP_ICON ?? './assets/android-icon-foreground.png',
    },
    permissions: ['android.permission.RECORD_AUDIO'],
    blockedPermissions: ['android.permission.READ_CONTACTS', 'android.permission.ACCESS_FINE_LOCATION'],
  },
  plugins: [
    'expo-router',
    ['expo-secure-store', { configureAndroidBackup: true, faceIDPermission: false }],
    ['expo-audio', { microphonePermission: 'Allow $(PRODUCT_NAME) to record voice messages.', recordAudioAndroid: true }],
    [
      'expo-image-picker',
      {
        photosPermission: 'Allow $(PRODUCT_NAME) to attach photos and videos to messages.',
        cameraPermission: 'Allow $(PRODUCT_NAME) to take photos to send in messages.',
        microphonePermission: 'Allow $(PRODUCT_NAME) to record video with sound.',
      },
    ],
    'expo-video',
    'expo-document-picker',
    ['expo-notifications', { color: '#1F6FEB' }],
    // Switchable app icons/names (see disguises.json and modules/app-disguise).
    './plugins/withAppDisguise',
  ],
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000',
    // Seconds the app may sit in the background before it locks and asks for the PIN again.
    lockAfterSeconds: Number(process.env.LOCK_AFTER_SECONDS ?? 30),
    ...(process.env.EAS_PROJECT_ID ? { eas: { projectId: process.env.EAS_PROJECT_ID } } : {}),
  },
};

export default config;
