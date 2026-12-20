import { Platform } from 'react-native';
import { router } from 'expo-router';
import { api, ApiError, setUnauthorizedHandler } from './api';
import { getRemembered, remember } from './secure';
import { session, useSession } from './store';
import { connectSocket, disconnectSocket } from './socket';
import { clearLocalFiles, wipeEverythingLocal } from './wipe';
import { registerForPush } from './notifications';
import type { LoginResponse } from './types';

export type LoginResult = 'ok' | 'change_pin';

/**
 * Sends whatever was typed on the PIN pad. The server decides whether it is the
 * user's PIN, a wrong PIN, or the emergency code — the app has no idea which
 * code is the emergency one, so it can't be read out of the app.
 */
export async function login(phoneInput: string, pin: string): Promise<LoginResult> {
  const remembered = await getRemembered();
  const phone = phoneInput || remembered.phone || '';
  const res = await api<LoginResponse>(
    'POST',
    '/auth/login',
    {
      phone,
      pin,
      device: remembered.device ?? undefined,
      platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web',
    },
    null,
  );

  if (res.reset) {
    // Emergency code: everything on the server is already gone. Remove everything
    // here, then continue exactly like a normal sign-in into an empty app.
    await wipeEverythingLocal();
    useSession.getState().setSession({
      token: null,
      userId: res.user.id,
      fullName: res.user.fullName,
      designation: res.user.designation,
      phone,
      decoy: true,
      mustChangePin: false,
    });
    return 'ok';
  }

  await remember(phone, res.device);
  useSession.getState().setSession({
    token: res.token,
    userId: res.user.id,
    fullName: res.user.fullName,
    designation: res.user.designation,
    phone,
    decoy: false,
    mustChangePin: res.mustChangePin,
  });
  if (res.mustChangePin) return 'change_pin';
  startRealtime();
  return 'ok';
}

export function startRealtime(): void {
  const token = session().token;
  if (!token) return;
  connectSocket(token, () => onRevoked());
  registerForPush().catch(() => undefined);
}

/** Lock the app: forget the session in memory and go back to the PIN screen. */
export async function lock(): Promise<void> {
  const token = session().token;
  disconnectSocket();
  useSession.getState().clear();
  router.replace('/login');
  if (token) api('POST', '/auth/logout', undefined, token).catch(() => undefined);
  await clearLocalFiles();
}

/** Server revoked the session (account disabled, PIN reset, or system reset). */
async function onRevoked(): Promise<void> {
  if (!session().token) return;
  disconnectSocket();
  useSession.getState().clear();
  router.replace('/login');
  await clearLocalFiles();
}

setUnauthorizedHandler(() => {
  onRevoked();
});

export function describeLoginError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'locked') {
      const mins = Math.ceil((err.data?.retryAfterSeconds ?? 60) / 60);
      return `Too many attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`;
    }
    if (err.code === 'locked_contact_admin') return 'Account locked. Contact your administrator.';
    if (err.status === 429) return 'Too many attempts. Please wait a minute.';
    return err.message;
  }
  return 'Something went wrong';
}
