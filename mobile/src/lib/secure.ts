import { Platform } from 'react-native';
import * as ExpoSecureStore from 'expo-secure-store';

// Web has no secure enclave; an in-memory stand-in keeps the web preview working.
const memory = new Map<string, string>();
const SecureStore =
  Platform.OS === 'web'
    ? {
        ...ExpoSecureStore,
        getItemAsync: async (k: string, _o?: unknown) => memory.get(k) ?? null,
        setItemAsync: async (k: string, v: string, _o?: unknown) => void memory.set(k, v),
        deleteItemAsync: async (k: string, _o?: unknown) => void memory.delete(k),
      }
    : ExpoSecureStore;

// Stored in the iOS Keychain / Android Keystore, never in plain files,
// and marked "this device only" so it is not copied into backups.
const OPTS: ExpoSecureStore.SecureStoreOptions = {
  keychainAccessible: ExpoSecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

const KEYS = {
  phone: 'sc.phone',
  deviceId: 'sc.device.id',
  deviceSecret: 'sc.device.secret',
} as const;

export interface DeviceCreds {
  id: string;
  secret: string;
}

export async function getRemembered(): Promise<{ phone: string | null; device: DeviceCreds | null }> {
  const [phone, id, secret] = await Promise.all([
    SecureStore.getItemAsync(KEYS.phone, OPTS),
    SecureStore.getItemAsync(KEYS.deviceId, OPTS),
    SecureStore.getItemAsync(KEYS.deviceSecret, OPTS),
  ]);
  return { phone, device: id && secret ? { id, secret } : null };
}

export async function remember(phone: string, device?: DeviceCreds): Promise<void> {
  await SecureStore.setItemAsync(KEYS.phone, phone, OPTS);
  if (device) {
    await SecureStore.setItemAsync(KEYS.deviceId, device.id, OPTS);
    await SecureStore.setItemAsync(KEYS.deviceSecret, device.secret, OPTS);
  }
}

export async function forgetAll(): Promise<void> {
  await Promise.all(Object.values(KEYS).map((k) => SecureStore.deleteItemAsync(k, OPTS).catch(() => undefined)));
}
