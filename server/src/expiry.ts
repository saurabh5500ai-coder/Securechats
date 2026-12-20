import { config } from './config.js';
import { pool, query, Queryable } from './db.js';
import { deleteMedia, sweepOrphanFiles } from './storage.js';
import { emitToUsers } from './realtime.js';

export type ExpiryMode = '24h' | 'seen' | '1w' | 'lifetime';
export const EXPIRY_MODES: ExpiryMode[] = ['24h', 'seen', '1w', 'lifetime'];

export function expiresAtFor(mode: ExpiryMode, from = new Date()): Date | null {
  const h = 3600_000;
  switch (mode) {
    case '24h':
      return new Date(from.getTime() + 24 * h);
    case '1w':
      return new Date(from.getTime() + 7 * 24 * h);
    case 'seen':
      return new Date(from.getTime() + config.SEEN_MAX_TTL_HOURS * h); // safety ceiling
    case 'lifetime':
      return null;
  }
}

interface DeletedRow {
  id: string;
  conversation_id: string;
  media_id: string | null;
}

/** Deletes rows (already chosen by a DELETE ... RETURNING) side effects: media + realtime events. Idempotent. */
async function afterDelete(rows: DeletedRow[], db: Queryable = pool): Promise<void> {
  if (!rows.length) return;
  await deleteMedia(rows.map((r) => r.media_id), db);
  const byConv = new Map<string, string[]>();
  for (const r of rows) byConv.set(r.conversation_id, [...(byConv.get(r.conversation_id) ?? []), r.id]);
  for (const [conversationId, ids] of byConv) {
    const members = await query<{ user_id: string }>(
      'SELECT user_id FROM conversation_members WHERE conversation_id = $1',
      [conversationId],
      db,
    );
    emitToUsers(
      members.map((m) => m.user_id),
      'message:deleted',
      { conversationId, ids },
    );
  }
}

export async function deleteMessagesById(ids: string[]): Promise<number> {
  if (!ids.length) return 0;
  const rows = await query<DeletedRow>(
    'DELETE FROM messages WHERE id = ANY($1::uuid[]) RETURNING id, conversation_id, media_id',
    [ids],
  );
  await afterDelete(rows);
  return rows.length;
}

/** "Immediately after seen": delete messages whose every recipient has now seen them. */
export async function deleteFullySeen(messageIds?: string[]): Promise<number> {
  const rows = await query<DeletedRow>(
    `DELETE FROM messages m
      WHERE m.expiry_mode = 'seen'
        ${messageIds ? 'AND m.id = ANY($1::uuid[])' : ''}
        AND NOT EXISTS (SELECT 1 FROM message_views v WHERE v.message_id = m.id AND v.seen_at IS NULL)
        AND m.type <> 'system'
      RETURNING m.id, m.conversation_id, m.media_id`,
    messageIds ? [messageIds] : [],
  );
  await afterDelete(rows);
  return rows.length;
}

export async function sweepExpired(): Promise<{ expired: number; seen: number }> {
  const rows = await query<DeletedRow>(
    'DELETE FROM messages WHERE expires_at IS NOT NULL AND expires_at <= now() RETURNING id, conversation_id, media_id',
  );
  await afterDelete(rows);
  const seen = await deleteFullySeen();
  return { expired: rows.length, seen };
}

export async function sweepHousekeeping(): Promise<void> {
  // Uploaded but never sent within an hour.
  const stale = await query<{ id: string }>(
    `SELECT id FROM media_objects
      WHERE kind = 'message' AND attached = false AND created_at < now() - interval '1 hour'`,
  );
  await deleteMedia(stale.map((r) => r.id));
  await query('DELETE FROM sessions WHERE expires_at < now() - interval \'1 day\' OR revoked_at < now() - interval \'1 day\'');
  await query('DELETE FROM admin_sessions WHERE expires_at < now()');
  await query("DELETE FROM audit_events WHERE at < now() - interval '90 days'");
  await sweepOrphanFiles();
}

let timers: NodeJS.Timeout[] = [];

export function startWorkers(log: { error: (o: unknown, msg?: string) => void }): void {
  const run = (fn: () => Promise<unknown>) => () => fn().catch((err) => log.error(err, 'expiry worker failed'));
  timers.push(setInterval(run(sweepExpired), config.EXPIRY_SWEEP_SECONDS * 1000));
  timers.push(setInterval(run(sweepHousekeeping), 10 * 60 * 1000));
  run(sweepExpired)();
}

export function stopWorkers(): void {
  timers.forEach(clearInterval);
  timers = [];
}
