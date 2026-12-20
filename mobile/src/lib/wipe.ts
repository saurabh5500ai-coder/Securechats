import { Image } from 'expo-image';
import { clearVideoCacheAsync } from 'expo-video';
import { Directory, Paths } from 'expo-file-system';
import { forgetAll } from './secure';

/** Removes every file the app has written to its cache (downloads, recordings, picked media). */
export async function clearLocalFiles(): Promise<void> {
  // Never let one failing step stop the rest of the wipe.
  const safe = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch {
      /* ignore */
    }
  };
  await Promise.all([safe(() => Image.clearMemoryCache()), safe(() => Image.clearDiskCache()), safe(() => clearVideoCacheAsync())]);
  for (const dir of [Paths.cache, Paths.document]) {
    try {
      for (const entry of new Directory(dir).list()) {
        try {
          entry.delete();
        } catch {
          // Some OS-managed entries can't be removed; skip them.
        }
      }
    } catch {
      // Directory may not exist.
    }
  }
}

/** Full local wipe: files plus the remembered phone number and device keys. */
export async function wipeEverythingLocal(): Promise<void> {
  await Promise.all([clearLocalFiles().catch(() => undefined), forgetAll().catch(() => undefined)]);
}
