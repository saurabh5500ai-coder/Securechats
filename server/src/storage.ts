import { mkdir, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { config } from './config.js';
import { one, query, Queryable, pool } from './db.js';

/**
 * Media storage. Two drivers:
 *  - disk:     files in MEDIA_DIR (needs a persistent disk)
 *  - postgres: bytes in the media_blobs table (works on free hosts with ephemeral disks)
 */
const usePg = config.STORAGE_DRIVER === 'postgres';
const root = path.resolve(config.MEDIA_DIR);

function checkKey(key: string): string {
  // keys are server-generated UUIDs; guard anyway.
  if (!/^[0-9a-f-]{36}$/.test(key)) throw new Error('bad storage key');
  return key;
}
const fullPath = (key: string) => path.join(root, checkKey(key));

export async function ensureStorage(): Promise<void> {
  if (!usePg) await mkdir(root, { recursive: true, mode: 0o700 });
}

export async function putObject(data: Buffer): Promise<string> {
  const key = randomUUID();
  if (usePg) await query('INSERT INTO media_blobs (storage_key, data) VALUES ($1, $2)', [key, data]);
  else await writeFile(fullPath(key), data, { mode: 0o600 });
  return key;
}

export async function readObject(key: string): Promise<Readable | Buffer | null> {
  if (usePg) {
    const row = await one<{ data: Buffer }>('SELECT data FROM media_blobs WHERE storage_key = $1', [checkKey(key)]);
    return row?.data ?? null;
  }
  return createReadStream(fullPath(key));
}

export async function deleteObjects(keys: string[], db: Queryable = pool): Promise<void> {
  if (!keys.length) return;
  if (usePg) {
    await query('DELETE FROM media_blobs WHERE storage_key = ANY($1::text[])', [keys], db);
    return;
  }
  await Promise.all(
    keys.map(async (key) => {
      try {
        await unlink(fullPath(key));
      } catch (err: any) {
        if (err?.code !== 'ENOENT') throw err; // idempotent
      }
    }),
  );
}

/** Deletes media rows and their stored bytes. Safe to call repeatedly. */
export async function deleteMedia(ids: (string | null | undefined)[], db: Queryable = pool): Promise<void> {
  const clean = [...new Set(ids.filter((x): x is string => !!x))];
  if (!clean.length) return;
  const rows = await query<{ storage_key: string }>(
    'DELETE FROM media_objects WHERE id = ANY($1::uuid[]) RETURNING storage_key',
    [clean],
    db,
  );
  await deleteObjects(rows.map((r) => r.storage_key), db);
}

/** Removes stored bytes that have no media row (e.g. after a crash mid-upload). */
export async function sweepOrphanFiles(olderThanMs = 60 * 60 * 1000): Promise<number> {
  if (usePg) {
    const rows = await query(
      `DELETE FROM media_blobs b
        WHERE b.created_at < now() - make_interval(secs => $1)
          AND NOT EXISTS (SELECT 1 FROM media_objects m WHERE m.storage_key = b.storage_key)
        RETURNING 1`,
      [olderThanMs / 1000],
    );
    return rows.length;
  }
  const files = await readdir(root).catch(() => [] as string[]);
  if (!files.length) return 0;
  const known = new Set(
    (await query<{ storage_key: string }>('SELECT storage_key FROM media_objects')).map((r) => r.storage_key),
  );
  let removed = 0;
  for (const f of files) {
    if (known.has(f)) continue;
    const p = path.join(root, f);
    const s = await stat(p).catch(() => null);
    if (s && Date.now() - s.mtimeMs > olderThanMs) {
      await rm(p, { force: true, recursive: true });
      removed++;
    }
  }
  return removed;
}

export async function wipeAllObjects(): Promise<void> {
  if (usePg) return; // media_blobs is truncated with the rest of the database
  const files = await readdir(root).catch(() => [] as string[]);
  await Promise.all(files.map((f) => rm(path.join(root, f), { force: true, recursive: true })));
}
