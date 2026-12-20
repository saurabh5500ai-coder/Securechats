import { requireOptionalNativeModule } from 'expo';
import presetsFile from '../../disguises.json';

interface NativeAppDisguise {
  canChangeName: boolean;
  canPinShortcut: boolean;
  getCurrent(ids: string[]): Promise<string>;
  setDisguise(id: string, ids: string[]): Promise<void>;
  isPinShortcutSupported(): Promise<boolean>;
  pinShortcut(label: string, imageUri: string): Promise<boolean>;
}

/** null on platforms without the native module (web, Expo Go). */
const Native = requireOptionalNativeModule<NativeAppDisguise>('AppDisguise');

export interface DisguisePreset {
  id: string;
  label: string;
}

export const presets: DisguisePreset[] = presetsFile.presets.map((p) => ({ id: p.id, label: p.label }));
const ids = presets.map((p) => p.id);

export const isAvailable = !!Native;
export const canChangeName = Native?.canChangeName ?? false;
export const canPinShortcut = Native?.canPinShortcut ?? false;

export async function getCurrent(): Promise<string> {
  return Native ? Native.getCurrent(ids) : 'default';
}

export async function setDisguise(id: string): Promise<void> {
  if (!Native) throw new Error('Not available in this build');
  await Native.setDisguise(id, ids);
}

export async function isPinShortcutSupported(): Promise<boolean> {
  return Native ? Native.isPinShortcutSupported() : false;
}

/** Android only: adds a home-screen shortcut with any name and picture. */
export async function pinShortcut(label: string, imageUri: string): Promise<boolean> {
  if (!Native) throw new Error('Not available in this build');
  return Native.pinShortcut(label, imageUri);
}
