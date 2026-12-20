import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string; lockAfterSeconds?: number };

export const API_URL = (extra.apiUrl ?? 'http://localhost:4000').replace(/\/$/, '');
export const APP_NAME = Constants.expoConfig?.name ?? 'SecureConnect';
export const LOCK_AFTER_MS = (extra.lockAfterSeconds ?? 30) * 1000;

export function mediaUrl(path: string | null | undefined): string | null {
  return path ? `${API_URL}${path}` : null;
}
