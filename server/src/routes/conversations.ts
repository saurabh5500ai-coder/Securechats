import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, one, query, tx } from '../db.js';
import { canInteract, HttpError, permittedSet, requireUser } from '../auth.js';
import { signMediaUrl } from '../security.js';
import { emitToUsers } from '../realtime.js';
import { deleteFullySeen, deleteMessagesById, EXPIRY_MODES, ExpiryMode, expiresAtFor } from '../expiry.js';
import { deleteMedia } from '../storage.js';
import { notifyNewMessage } from '../push.js';
import { categoryOf, readUpload, storeMedia } from './media.js';

const uuid = z.string().uuid();
const expiryMode = z.enum(EXPIRY_MODES as [ExpiryMode, ...ExpiryMode[]]);

const EXPIRY_LABEL: Record<ExpiryMode, string> = {
  '24h': '24 hours',
  seen: 'immediately after seen',
  '1w': '1 week',
  lifetime: 'never (lifetime)',
};

/* ------------------------------ helpers ------------------------------ */

const MESSAGE_SELECT = `
  SELECT m.id, m.conversation_id, m.sender_id, u.full_name AS sender_name, m.type, m.body,
         m.expiry_mode, m.created_at, m.expires_at,
         mo.id AS media_id, mo.mime, mo.size_bytes, mo.original_name, mo.duration_ms
    FROM messages m
    LEFT JOIN users u ON u.id = m.sender_id
    LEFT JOIN media_objects mo ON mo.id = m.media_id`;

export function serializeMessage(r: any) {
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderId: r.sender_id,
    senderName: r.sender_name ?? null,
    type: r.type,
    body: r.body,
    media: r.media_id
      ? {
          id: r.media_id,
          url: signMediaUrl(r.media_id),
          mime: r.mime,
          size: Number(r.size_bytes),
          name: r.original_name,
          durationMs: r.duration_ms,
        }
      : null,
    expiryMode: r.expiry_mode,
    createdAt: r.created_at,
    expiresAt: r.expires_at,
  };
}

async function membership(conversationId: string, userId: string) {
  const row = await one<{
    role: 'admin' | 'member';
    joined_at: Date;
    type: 'direct' | 'group';
    disabled: boolean;
    expiry_mode: ExpiryMode;
    name: string | null;
  }>(
    `SELECT cm.role, cm.joined_at, c.type, c.disabled, c.expiry_mode, c.name
       FROM conversation_members cm JOIN conversations c ON c.id = cm.conversation_id
      WHERE cm.conversation_id = $1 AND cm.user_id = $2`,
    [conversationId, userId],
  );
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

async function memberIds(conversationId: string): Promise<string[]> {
  return (
    await query<{ user_id: string }>('SELECT user_id FROM conversation_members WHERE conversation_id = $1', [
      conversationId,
    ])
  ).map((r) => r.user_id);
}

async function conversationView(conversationId: string, viewerId: string) {
  const c = await one(
    `SELECT c.*, cm.role AS my_role, cm.last_read_at FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = $2
      WHERE c.id = $1`,
    [conversationId, viewerId],
  );
  if (!c) throw new HttpError(404, 'not_found');
  const members = await query(
    `SELECT u.id, u.full_name, u.designation, u.avatar_media_id, cm.role
       FROM conversation_members cm JOIN users u ON u.id = cm.user_id
      WHERE cm.conversation_id = $1 ORDER BY cm.role, u.full_name`,
    [conversationId],
  );
  const other = c.type === 'direct' ? members.find((m) => m.id !== viewerId) : null;
  return {
    id: c.id,
    type: c.type,
    name: c.type === 'group' ? c.name : (other?.full_name ?? 'Unknown user'),
    avatarUrl: signMediaUrl(c.type === 'group' ? c.avatar_media_id : other?.avatar_media_id),
    expiryMode: c.expiry_mode,
    disabled: c.disabled,
    myRole: c.my_role,
    members: members.map((m) => ({
      id: m.id,
      fullName: m.full_name,
      designation: m.designation,
      avatarUrl: signMediaUrl(m.avatar_media_id),
      role: m.role,
    })),
  };
}

async function postSystemMessage(conversationId: string, text: string) {
  const conv = await one<{ expiry_mode: ExpiryMode }>('SELECT expiry_mode FROM conversations WHERE id = $1', [
    conversationId,
  ]);
  if (!conv) return;
  const row = await one(
    `INSERT INTO messages (conversation_id, sender_id, type, body, expiry_mode, expires_at)
     VALUES ($1, NULL, 'system', $2, $3, $4) RETURNING id`,
    [conversationId, text, conv.expiry_mode, expiresAtFor(conv.expiry_mode)],
  );
  const full = await one(`${MESSAGE_SELECT} WHERE m.id = $1`, [row!.id]);
  emitToUsers(await memberIds(conversationId), 'message:new', serializeMessage(full));
}

async function userName(id: string) {
  return (await one<{ full_name: string }>('SELECT full_name FROM users WHERE id = $1', [id]))?.full_name ?? 'Someone';
}

async function deleteConversation(conversationId: string) {
  const media = await query<{ media_id: string | null }>(
    'SELECT media_id FROM messages WHERE conversation_id = $1 AND media_id IS NOT NULL',
    [conversationId],
  );
  const conv = await one<{ avatar_media_id: string | null }>(
    'DELETE FROM conversations WHERE id = $1 RETURNING avatar_media_id',
    [conversationId],
  );
  await deleteMedia([...media.map((m) => m.media_id), conv?.avatar_media_id]);
}
export { deleteConversation };

/* ------------------------------ routes ------------------------------ */

export async function conversationRoutes(app: FastifyInstance) {
  app.addHook('preHandler', requireUser);

  app.get('/conversations', async (req) => {
    const me = req.session!.userId;
    const rows = await query(
      `SELECT c.id, c.type, c.name, c.avatar_media_id, c.expiry_mode, c.disabled, c.created_at,
              last.id AS last_id, last.type AS last_type, last.body AS last_body,
              last.created_at AS last_at, last.sender_id AS last_sender,
              (SELECT count(*) FROM messages m
                WHERE m.conversation_id = c.id AND m.created_at > cm.last_read_at
                  AND m.created_at >= cm.joined_at
                  AND m.sender_id IS DISTINCT FROM $1 AND m.type <> 'system'
                  AND (m.expires_at IS NULL OR m.expires_at > now()))::int AS unread
         FROM conversation_members cm
         JOIN conversations c ON c.id = cm.conversation_id
         LEFT JOIN LATERAL (
           SELECT m.id, m.type, m.body, m.created_at, m.sender_id FROM messages m
            WHERE m.conversation_id = c.id AND m.created_at >= cm.joined_at
              AND (m.expires_at IS NULL OR m.expires_at > now())
            ORDER BY m.created_at DESC LIMIT 1) last ON true
        WHERE cm.user_id = $1
        ORDER BY COALESCE(last.created_at, c.created_at) DESC`,
      [me],
    );
    const ids = rows.map((r) => r.id);
    const others = ids.length
      ? await query(
          `SELECT cm.conversation_id, u.id, u.full_name, u.avatar_media_id
             FROM conversation_members cm JOIN users u ON u.id = cm.user_id
             JOIN conversations c ON c.id = cm.conversation_id AND c.type = 'direct'
            WHERE cm.conversation_id = ANY($1::uuid[]) AND cm.user_id <> $2`,
          [ids, me],
        )
      : [];
    const otherByConv = new Map(others.map((o) => [o.conversation_id, o]));
    return rows.map((r) => {
      const other = otherByConv.get(r.id);
      const preview =
        r.last_type === 'text' || r.last_type === 'system'
          ? (r.last_body ?? '').slice(0, 120)
          : r.last_type
            ? { image: '📷 Photo', video: '🎬 Video', audio: '🎤 Voice message', file: '📄 Document' }[
                r.last_type as string
              ]
            : null;
      return {
        id: r.id,
        type: r.type,
        name: r.type === 'group' ? r.name : (other?.full_name ?? 'Unknown user'),
        avatarUrl: signMediaUrl(r.type === 'group' ? r.avatar_media_id : other?.avatar_media_id),
        otherUserId: other?.id ?? null,
        expiryMode: r.expiry_mode,
        disabled: r.disabled,
        unread: r.unread,
        lastMessage: r.last_id
          ? { preview, at: r.last_at, mine: r.last_sender === me, type: r.last_type }
          : null,
      };
    });
  });

  app.post('/conversations/direct', async (req) => {
    const me = req.session!.userId;
    const { userId } = z.object({ userId: uuid }).parse(req.body);
    if (!(await canInteract(me, userId))) throw new HttpError(403, 'not_permitted');
    const key = [me, userId].sort().join(':');
    const id = await tx(async (c) => {
      const existing = await one<{ id: string }>('SELECT id FROM conversations WHERE direct_key = $1', [key], c);
      if (existing) {
        // Re-add either side if they had been removed (e.g. account re-created).
        await c.query(
          `INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2), ($1, $3)
           ON CONFLICT DO NOTHING`,
          [existing.id, me, userId],
        );
        return existing.id;
      }
      const conv = await one<{ id: string }>(
        `INSERT INTO conversations (type, created_by, direct_key) VALUES ('direct', $1, $2) RETURNING id`,
        [me, key],
        c,
      );
      await c.query(
        `INSERT INTO conversation_members (conversation_id, user_id, role) VALUES ($1, $2, 'admin'), ($1, $3, 'admin')`,
        [conv!.id, me, userId],
      );
      return conv!.id;
    });
    return conversationView(id, me);
  });

  app.post('/conversations/group', async (req) => {
    const me = req.session!.userId;
    const body = z
      .object({
        name: z.string().trim().min(1).max(80),
        memberIds: z.array(uuid).min(1).max(256),
        expiryMode: expiryMode.optional(),
      })
      .parse(req.body);
    const wanted = [...new Set(body.memberIds.filter((id) => id !== me))];
    const allowed = await permittedSet(me, wanted);
    const denied = wanted.filter((id) => !allowed.has(id));
    if (denied.length) throw new HttpError(403, 'not_permitted', 'Some people cannot be added', { denied });
    const id = await tx(async (c) => {
      const conv = await one<{ id: string }>(
        `INSERT INTO conversations (type, name, created_by, expiry_mode) VALUES ('group', $1, $2, $3) RETURNING id`,
        [body.name, me, body.expiryMode ?? '24h'],
        c,
      );
      await c.query(`INSERT INTO conversation_members (conversation_id, user_id, role) VALUES ($1, $2, 'admin')`, [
        conv!.id,
        me,
      ]);
      for (const uid of wanted) {
        await c.query(`INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2)`, [conv!.id, uid]);
      }
      return conv!.id;
    });
    await audit(`user:${me}`, 'group.created', id, { members: wanted.length + 1 });
    await postSystemMessage(id, `${await userName(me)} created the group`);
    emitToUsers(wanted, 'conversation:updated', { conversationId: id });
    return conversationView(id, me);
  });

  app.get('/conversations/:id', async (req) => {
    const { id } = z.object({ id: uuid }).parse(req.params);
    await membership(id, req.session!.userId);
    return conversationView(id, req.session!.userId);
  });

  app.patch('/conversations/:id', async (req) => {
    const me = req.session!.userId;
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z
      .object({ name: z.string().trim().min(1).max(80).optional(), expiryMode: expiryMode.optional() })
      .parse(req.body);
    const m = await membership(id, me);
    if (m.type === 'group' && m.role !== 'admin') throw new HttpError(403, 'admin_only', 'Only group admins can change this');
    if (body.name && m.type !== 'group') throw new HttpError(400, 'cannot_rename_direct');
    if (body.name && body.name !== m.name) {
      await query('UPDATE conversations SET name = $2, updated_at = now() WHERE id = $1', [id, body.name]);
      await postSystemMessage(id, `${await userName(me)} renamed the group to "${body.name}"`);
    }
    if (body.expiryMode && body.expiryMode !== m.expiry_mode) {
      await query('UPDATE conversations SET expiry_mode = $2, updated_at = now() WHERE id = $1', [id, body.expiryMode]);
      await postSystemMessage(
        id,
        `${await userName(me)} set new messages to disappear: ${EXPIRY_LABEL[body.expiryMode]}`,
      );
    }
    emitToUsers(await memberIds(id), 'conversation:updated', { conversationId: id });
    return conversationView(id, me);
  });

  app.post('/conversations/:id/avatar', async (req) => {
    const me = req.session!.userId;
    const { id } = z.object({ id: uuid }).parse(req.params);
    const m = await membership(id, me);
    if (m.type !== 'group' || m.role !== 'admin') throw new HttpError(403, 'admin_only');
    const upload = await readUpload(req);
    if (categoryOf(upload.mime) !== 'image') throw new HttpError(415, 'image_required');
    const media = await storeMedia(me, 'group_avatar', upload);
    const prev = await one<{ avatar_media_id: string | null }>(
      'SELECT avatar_media_id FROM conversations WHERE id = $1',
      [id],
    );
    await query('UPDATE conversations SET avatar_media_id = $2, updated_at = now() WHERE id = $1', [id, media!.id]);
    await deleteMedia([prev?.avatar_media_id]);
    emitToUsers(await memberIds(id), 'conversation:updated', { conversationId: id });
    return conversationView(id, me);
  });

  app.post('/conversations/:id/members', async (req) => {
    const me = req.session!.userId;
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { userIds } = z.object({ userIds: z.array(uuid).min(1).max(256) }).parse(req.body);
    const m = await membership(id, me);
    if (m.type !== 'group') throw new HttpError(400, 'not_a_group');
    if (m.role !== 'admin') throw new HttpError(403, 'admin_only', 'Only group admins can add people');
    if (m.disabled) throw new HttpError(403, 'conversation_disabled');
    const existing = new Set(await memberIds(id));
    const wanted = [...new Set(userIds)].filter((u) => !existing.has(u));
    const allowed = await permittedSet(me, wanted);
    const denied = wanted.filter((u) => !allowed.has(u));
    if (denied.length) throw new HttpError(403, 'not_permitted', 'Some people cannot be added', { denied });
    for (const uid of wanted) {
      await query('INSERT INTO conversation_members (conversation_id, user_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [
        id,
        uid,
      ]);
    }
    if (wanted.length) {
      const names = await Promise.all(wanted.map(userName));
      await postSystemMessage(id, `${await userName(me)} added ${names.join(', ')}`);
      emitToUsers(await memberIds(id), 'conversation:updated', { conversationId: id });
    }
    return conversationView(id, me);
  });

  app.delete('/conversations/:id/members/:userId', async (req) => {
    const me = req.session!.userId;
    const { id, userId } = z.object({ id: uuid, userId: uuid }).parse(req.params);
    const m = await membership(id, me);
    if (m.type !== 'group') throw new HttpError(400, 'not_a_group');
    if (userId !== me && m.role !== 'admin') throw new HttpError(403, 'admin_only');
    const removed = await one('DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2 RETURNING 1', [
      id,
      userId,
    ]);
    if (!removed) throw new HttpError(404, 'not_found');
    await removeMemberCleanup(id, userId, me);
    return { ok: true };
  });

  app.get('/conversations/:id/messages', async (req) => {
    const me = req.session!.userId;
    const { id } = z.object({ id: uuid }).parse(req.params);
    const q = z
      .object({ before: z.string().datetime().optional(), limit: z.coerce.number().min(1).max(200).default(50) })
      .parse(req.query);
    const m = await membership(id, me);
    const rows = await query(
      `${MESSAGE_SELECT}
        WHERE m.conversation_id = $1
          AND m.created_at >= $2
          AND (m.expires_at IS NULL OR m.expires_at > now())
          ${q.before ? 'AND m.created_at < $4' : ''}
        ORDER BY m.created_at DESC
        LIMIT $3`,
      q.before ? [id, m.joined_at, q.limit, q.before] : [id, m.joined_at, q.limit],
    );
    return rows.map(serializeMessage);
  });

  app.post('/conversations/:id/messages', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const me = req.session!.userId;
    const { id } = z.object({ id: uuid }).parse(req.params);
    const body = z
      .object({
        body: z.string().max(4000).optional(),
        mediaId: uuid.optional(),
      })
      .refine((b) => (b.body && b.body.trim().length) || b.mediaId, 'Message is empty')
      .parse(req.body);

    const m = await membership(id, me);
    if (m.disabled) throw new HttpError(403, 'conversation_disabled', 'This conversation has been disabled');
    const members = await memberIds(id);
    const recipients = members.filter((u) => u !== me);
    if (m.type === 'direct') {
      if (!recipients.length || !(await canInteract(me, recipients[0]))) {
        throw new HttpError(403, 'not_permitted', 'You can no longer message this person');
      }
    }

    let type: 'text' | 'image' | 'video' | 'audio' | 'file' = 'text';
    if (body.mediaId) {
      const media = await one<{ mime: string }>(
        `UPDATE media_objects SET attached = true
          WHERE id = $1 AND owner_id = $2 AND kind = 'message' AND attached = false RETURNING mime`,
        [body.mediaId, me],
      );
      if (!media) throw new HttpError(400, 'invalid_media');
      type = categoryOf(media.mime);
    }

    const mode = m.expiry_mode;
    const inserted = await tx(async (c) => {
      const row = await one<{ id: string }>(
        `INSERT INTO messages (conversation_id, sender_id, type, body, media_id, expiry_mode, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [id, me, type, body.body?.trim() || null, body.mediaId ?? null, mode, expiresAtFor(mode)],
        c,
      );
      if (mode === 'seen' && recipients.length) {
        await c.query(
          `INSERT INTO message_views (message_id, user_id) SELECT $1, unnest($2::uuid[])`,
          [row!.id, recipients],
        );
      }
      await c.query('UPDATE conversations SET updated_at = now() WHERE id = $1', [id]);
      await c.query('UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2', [
        id,
        me,
      ]);
      return row!;
    });
    const full = serializeMessage(await one(`${MESSAGE_SELECT} WHERE m.id = $1`, [inserted.id]));
    emitToUsers(members, 'message:new', full);
    notifyNewMessage(recipients, id).catch(() => undefined);
    return full;
  });

  /**
   * Marks the conversation read. `seenIds` are messages the user actually displayed;
   * the app sends them when the user leaves the chat, so "immediately after seen"
   * messages vanish after viewing rather than while being read.
   */
  app.post('/conversations/:id/read', async (req) => {
    const me = req.session!.userId;
    const { id } = z.object({ id: uuid }).parse(req.params);
    const { seenIds } = z.object({ seenIds: z.array(uuid).max(1000).optional() }).parse(req.body ?? {});
    await membership(id, me);
    await query('UPDATE conversation_members SET last_read_at = now() WHERE conversation_id = $1 AND user_id = $2', [
      id,
      me,
    ]);
    let deleted = 0;
    if (seenIds?.length) {
      const marked = await query<{ message_id: string }>(
        `UPDATE message_views v SET seen_at = now()
           FROM messages m
          WHERE v.message_id = m.id AND m.conversation_id = $1 AND v.user_id = $2
            AND v.message_id = ANY($3::uuid[]) AND v.seen_at IS NULL
          RETURNING v.message_id`,
        [id, me, seenIds],
      );
      if (marked.length) deleted = await deleteFullySeen(marked.map((r) => r.message_id));
    }
    return { ok: true, deleted };
  });

  app.delete('/messages/:id', async (req) => {
    const me = req.session!.userId;
    const { id } = z.object({ id: uuid }).parse(req.params);
    const msg = await one<{ sender_id: string }>('SELECT sender_id FROM messages WHERE id = $1', [id]);
    if (!msg || msg.sender_id !== me) throw new HttpError(404, 'not_found');
    await deleteMessagesById([id]);
    return { ok: true };
  });
}

/** After someone leaves or is removed from a group. */
export async function removeMemberCleanup(conversationId: string, userId: string, actorId: string | null) {
  // Their pending "seen" receipts no longer block deletion.
  const pending = await query<{ message_id: string }>(
    `DELETE FROM message_views v USING messages m
      WHERE v.message_id = m.id AND m.conversation_id = $1 AND v.user_id = $2 RETURNING v.message_id`,
    [conversationId, userId],
  );
  if (pending.length) await deleteFullySeen(pending.map((p) => p.message_id));

  emitToUsers([userId], 'conversation:removed', { conversationId });
  const remaining = await memberIds(conversationId);
  if (!remaining.length) {
    await deleteConversation(conversationId);
    return;
  }
  const admins = await one('SELECT 1 FROM conversation_members WHERE conversation_id = $1 AND role = $2 LIMIT 1', [
    conversationId,
    'admin',
  ]);
  if (!admins) {
    await query(
      `UPDATE conversation_members SET role = 'admin'
        WHERE conversation_id = $1 AND user_id = (
          SELECT user_id FROM conversation_members WHERE conversation_id = $1 ORDER BY joined_at LIMIT 1)`,
      [conversationId],
    );
  }
  const name = await userName(userId);
  await postSystemMessage(
    conversationId,
    actorId === userId ? `${name} left` : actorId ? `${await userName(actorId)} removed ${name}` : `${name} was removed`,
  );
  emitToUsers(remaining, 'conversation:updated', { conversationId });
}
