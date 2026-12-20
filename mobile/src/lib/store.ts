import { create } from 'zustand';

/**
 * Session state lives in memory only. Nothing about messages or the session is
 * written to disk, so a locked or killed app leaves nothing to read.
 */
interface SessionState {
  token: string | null;
  userId: string | null;
  fullName: string | null;
  designation: string | null;
  phone: string | null;
  /** After the emergency code: the app looks signed in but is empty and offline. */
  decoy: boolean;
  /** Logged in with a temporary PIN; must set a new one before using the app. */
  mustChangePin: boolean;
  setSession: (s: Partial<Omit<SessionState, 'setSession' | 'clear'>>) => void;
  clear: () => void;
}

const empty = {
  token: null,
  userId: null,
  fullName: null,
  designation: null,
  phone: null,
  decoy: false,
  mustChangePin: false,
};

export const useSession = create<SessionState>((set) => ({
  ...empty,
  setSession: (s) => set(s),
  clear: () => set(empty),
}));

export const session = () => useSession.getState();
