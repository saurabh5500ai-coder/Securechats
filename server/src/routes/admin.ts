import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, one, query, tx } from '../db.js';
import { HttpError, requireAdmin } from '../auth.js';
import {
  generatePin,
  hashSecret,
  matchesAdminPin,
  normalizePhone,
  PHONE_RE,
  randomToken,
  sha256,
  signMediaUrl,
} from '../security.js';
import { config } from '../config.js';
import { revokeUserSockets, emitToUsers } from '../realtime.js';
import { deleteMedia } from '../storage.js';
import { categoryOf, readUpload, storeMedia } from './media.js';
import { deleteConversation, removeMemberCleanup } from './conversations.js';

const uuid = z.string().uuid();
const phone = z
  .string()
  .transform(normalizePhone)
  .refine((p) => PHONE_RE.test(p), 'Enter a valid phone number, e.g. +919876543210');

const userBody = z.object({
  fullName: z.string().trim().min(1).max(100),
  phone,
  designation: z.string().trim().max(100).optional().nullable(),
  organisationIds: z.array(uuid).max(50).default([]),
  status: z.enum(['active', 'disabled']).default('active'),
});

async function adminUserView(id: string) {
  const u = await one(
    `SELECT u.id, u.full_name, u.phone, u.designation, u.status, u.avatar_media_id, u.pin_is_temporary,
            u.failed_attempts, u.locked_until, u.created_at,
            (SELECT max(last_seen_at) FROM devices d WHERE d.user_id = u.id AND d.revoked_at IS NULL) AS last_seen,
            (SELECT platform FROM devices d WHERE d.user_id = u.id AND d.revoked_at IS NULL ORDER BY created_at DESC LIMIT 1) AS platform,
            COALESCE((SELECT json_agg(json_build_object('id', o.id, 'name', o.name) ORDER BY o.name)
                        FROM user_organisations uo JOIN organisations o ON o.id = uo.org_id
                       WHERE uo.user_id = u.id), '[]') AS organisations
       FROM users u WHERE u.id = $1`,
    [id],
  );
  if (!u) throw new HttpError(404, 'not_found');
  return {
    id: u.id,
    fullName: u.full_name,
    phone: u.phone,
    designation: u.designation,
    status: u.status,
    avatarUrl: signMediaUrl(u.avatar_media_id),
    awaitingFirstLogin: u.pin_is_temporary,
    locked: !!u.locked_until && new Date(u.locked_until) > new Date(),
    failedAttempts: u.failed_attempts,
    lastSeen: u.last_seen,
    platform: u.platform,
    organisations: u.organisations,
    createdAt: u.created_at,
  };
}

async function setOrgs(userId: string, orgIds: string[], c?: any) {
  const valid = orgIds.length
    ? await query<{ id: string }>('SELECT id FROM organisations WHERE id = ANY($1::uuid[])', [orgIds], c)
    : [];
  if (valid.length !== new Set(orgIds).size) throw new HttpError(400, 'unknown_organisation');
  await query('DELETE FROM user_organisations WHERE user_id = $1', [userId], c);
  for (const o of valid) {
    await query('INSERT INTO user_organisations (user_id, org_id) VALUES ($1, $2)', [userId, o.id], c);
  }
}

function uniqueViolation(err: any, message: string): never {
  if (err?.code === '23505') throw new HttpError(409, 'duplicate', message);
  throw err;
}

export async function adminRoutes(app: FastifyInstance) {
  /* ----------------------------- auth ----------------------------- */
  app.post('/admin/login', { config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (req) => {
    const { pin } = z.object({ pin: z.string().min(1).max(64) }).parse(req.body);
    if (!matchesAdminPin) throw new HttpError(503, 'admin_disabled', 'Admin login is not configured on the server');
    const state = await one<{ failed_attempts: number; locked_until: Date | null }>(
      'SELECT failed_attempts, locked_until FROM admin_state WHERE id = 1',
    );
    if (state?.locked_until && state.locked_until > new Date()) {
      throw new HttpError(423, 'locked', 'Too many attempts. Try again later.', {
        retryAfterSeconds: Math.ceil((state.locked_until.getTime() - Date.now()) / 1000),
      });
    }
    if (!(await matchesAdminPin(pin))) {
      const failures = (state?.failed_attempts ?? 0) + 1;
      const lockMinutes = failures >= 5 ? Math.min(2 ** (failures - 5) * 5, 24 * 60) : 0;
      await query(
        `UPDATE admin_state SET failed_attempts = $1,
                locked_until = CASE WHEN $2 > 0 THEN now() + make_interval(mins => $2) ELSE NULL END WHERE id = 1`,
        [failures, lockMinutes],
      );
      await audit('admin', 'admin.login_failed', null, { failures });
      throw new HttpError(401, 'invalid_credentials', 'Incorrect PIN');
    }
    await query('UPDATE admin_state SET failed_attempts = 0, locked_until = NULL WHERE id = 1');
    const token = randomToken();
    await query(
      `INSERT INTO admin_sessions (token_hash, expires_at) VALUES ($1, now() + make_interval(mins => $2))`,
      [sha256(token), config.ADMIN_SESSION_TTL_MINUTES],
    );
    await audit('admin', 'admin.login');
    return { token, appName: config.APP_NAME };
  });

  app.register(async (r) => {
    r.addHook('preHandler', requireAdmin);

    r.post('/admin/logout', async (req) => {
      const token = req.headers.authorization?.slice(7) ?? '';
      await query('DELETE FROM admin_sessions WHERE token_hash = $1', [sha256(token)]);
      return { ok: true };
    });

    r.get('/admin/overview', async () => {
      const row = await one(`SELECT
        (SELECT count(*) FROM users)::int AS users,
        (SELECT count(*) FROM users WHERE status = 'active')::int AS active_users,
        (SELECT count(*) FROM organisations)::int AS organisations,
        (SELECT count(*) FROM conversations WHERE type = 'group')::int AS groups,
        (SELECT count(*) FROM messages)::int AS live_messages,
        (SELECT max(at) FROM audit_events WHERE event = 'system.reset') AS last_reset`);
      return { appName: config.APP_NAME, ...row };
    });

    /* ----------------------- organisations ----------------------- */
    r.get('/admin/organisations', async () => {
      const rows = await query(
        `SELECT o.id, o.name, o.active, o.created_at,
                (SELECT count(*) FROM user_organisations uo WHERE uo.org_id = o.id)::int AS members
           FROM organisations o ORDER BY o.name`,
      );
      return rows.map((o) => ({ id: o.id, name: o.name, active: o.active, members: o.members, createdAt: o.created_at }));
    });

    r.post('/admin/organisations', async (req) => {
      const { name } = z.object({ name: z.string().trim().min(1).max(100) }).parse(req.body);
      const row = await one('INSERT INTO organisations (name) VALUES ($1) RETURNING id', [name]).catch((e) =>
        uniqueViolation(e, 'An organisation with that name already exists'),
      );
      await audit('admin', 'org.created', row!.id);
      return { id: row!.id };
    });

    r.patch('/admin/organisations/:id', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const body = z
        .object({ name: z.string().trim().min(1).max(100).optional(), active: z.boolean().optional() })
        .parse(req.body);
      const row = await one(
        `UPDATE organisations SET name = COALESCE($2, name), active = COALESCE($3, active) WHERE id = $1 RETURNING id`,
        [id, body.name ?? null, body.active ?? null],
      ).catch((e) => uniqueViolation(e, 'An organisation with that name already exists'));
      if (!row) throw new HttpError(404, 'not_found');
      await audit('admin', 'org.updated', id, body);
      return { ok: true };
    });

    r.delete('/admin/organisations/:id', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const row = await one('DELETE FROM organisations WHERE id = $1 RETURNING id', [id]);
      if (!row) throw new HttpError(404, 'not_found');
      await audit('admin', 'org.deleted', id);
      return { ok: true };
    });

    /* --------------------------- users --------------------------- */
    r.get('/admin/users', async () => {
      const ids = await query<{ id: string }>('SELECT id FROM users ORDER BY full_name');
      return Promise.all(ids.map((u) => adminUserView(u.id)));
    });

    r.post('/admin/users', async (req) => {
      const body = userBody.parse(req.body);
      const tempPin = generatePin();
      const pinHash = await hashSecret(tempPin);
      const id = await tx(async (c) => {
        const row = await one<{ id: string }>(
          `INSERT INTO users (full_name, phone, designation, status, pin_hash, pin_is_temporary)
           VALUES ($1, $2, $3, $4, $5, true) RETURNING id`,
          [body.fullName, body.phone, body.designation || null, body.status, pinHash],
          c,
        ).catch((e) => uniqueViolation(e, 'A user with this phone number already exists'));
        await setOrgs(row!.id, body.organisationIds, c);
        return row!.id;
      });
      await audit('admin', 'user.created', id);
      // The temporary PIN is shown once and never stored in plaintext.
      return { user: await adminUserView(id), temporaryPin: tempPin };
    });

    r.patch('/admin/users/:id', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const body = userBody.partial().parse(req.body);
      const before = await one<{ status: string }>('SELECT status FROM users WHERE id = $1', [id]);
      if (!before) throw new HttpError(404, 'not_found');
      await tx(async (c) => {
        await c
          .query(
            `UPDATE users SET full_name = COALESCE($2, full_name), phone = COALESCE($3, phone),
                    designation = CASE WHEN $4::boolean THEN $5 ELSE designation END,
                    status = COALESCE($6, status), updated_at = now()
              WHERE id = $1`,
            [
              id,
              body.fullName ?? null,
              body.phone ?? null,
              body.designation !== undefined,
              body.designation || null,
              body.status ?? null,
            ],
          )
          .catch((e) => uniqueViolation(e, 'A user with this phone number already exists'));
        if (body.organisationIds) await setOrgs(id, body.organisationIds, c);
      });
      if (body.status === 'disabled' && before.status !== 'disabled') {
        await query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
        revokeUserSockets(id);
      }
      await audit('admin', 'user.updated', id, { fields: Object.keys(body) });
      return adminUserView(id);
    });

    r.post('/admin/users/:id/reset-pin', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const tempPin = generatePin();
      const row = await one(
        `UPDATE users SET pin_hash = $2, pin_is_temporary = true, failed_attempts = 0, locked_until = NULL,
                updated_at = now() WHERE id = $1 RETURNING id`,
        [id, await hashSecret(tempPin)],
      );
      if (!row) throw new HttpError(404, 'not_found');
      await query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      await query('UPDATE devices SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [id]);
      revokeUserSockets(id);
      await audit('admin', 'user.pin_reset', id);
      return { temporaryPin: tempPin };
    });

    r.post('/admin/users/:id/unlock', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      await query('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [id]);
      await audit('admin', 'user.unlocked', id);
      return adminUserView(id);
    });

    r.post('/admin/users/:id/avatar', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const exists = await one<{ avatar_media_id: string | null }>('SELECT avatar_media_id FROM users WHERE id = $1', [id]);
      if (!exists) throw new HttpError(404, 'not_found');
      const upload = await readUpload(req);
      if (categoryOf(upload.mime) !== 'image') throw new HttpError(415, 'image_required');
      const media = await storeMedia(id, 'avatar', upload);
      await query('UPDATE users SET avatar_media_id = $2 WHERE id = $1', [id, media!.id]);
      await deleteMedia([exists.avatar_media_id]);
      return adminUserView(id);
    });

    r.delete('/admin/users/:id', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const groups = await query<{ conversation_id: string; type: string }>(
        `SELECT cm.conversation_id, c.type FROM conversation_members cm
           JOIN conversations c ON c.id = cm.conversation_id WHERE cm.user_id = $1`,
        [id],
      );
      // Everything this user sent and uploaded goes with them.
      const media = await query<{ id: string }>('SELECT id FROM media_objects WHERE owner_id = $1', [id]);
      await query('DELETE FROM messages WHERE sender_id = $1', [id]);
      revokeUserSockets(id);
      const row = await one('DELETE FROM users WHERE id = $1 RETURNING id', [id]);
      if (!row) throw new HttpError(404, 'not_found');
      await deleteMedia(media.map((m) => m.id));
      for (const g of groups) {
        if (g.type === 'direct') {
          const left = await query<{ user_id: string }>(
            'SELECT user_id FROM conversation_members WHERE conversation_id = $1',
            [g.conversation_id],
          );
          await deleteConversation(g.conversation_id);
          emitToUsers(left.map((l) => l.user_id), 'conversation:removed', { conversationId: g.conversation_id });
        } else {
          await removeMemberCleanup(g.conversation_id, id, null);
        }
      }
      await audit('admin', 'user.deleted', id);
      return { ok: true };
    });

    /* --------------------------- groups --------------------------- */
    // Admin sees group names and membership, never message content.
    r.get('/admin/groups', async () => {
      const rows = await query(
        `SELECT c.id, c.name, c.disabled, c.expiry_mode, c.created_at, cu.full_name AS created_by,
                COALESCE(json_agg(json_build_object('id', u.id, 'fullName', u.full_name, 'role', cm.role)
                         ORDER BY u.full_name) FILTER (WHERE u.id IS NOT NULL), '[]') AS members
           FROM conversations c
           LEFT JOIN users cu ON cu.id = c.created_by
           LEFT JOIN conversation_members cm ON cm.conversation_id = c.id
           LEFT JOIN users u ON u.id = cm.user_id
          WHERE c.type = 'group'
          GROUP BY c.id, cu.full_name
          ORDER BY c.created_at DESC`,
      );
      return rows.map((g) => ({
        id: g.id,
        name: g.name,
        disabled: g.disabled,
        expiryMode: g.expiry_mode,
        createdAt: g.created_at,
        createdBy: g.created_by,
        members: g.members,
      }));
    });

    r.patch('/admin/groups/:id', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const { disabled } = z.object({ disabled: z.boolean() }).parse(req.body);
      const row = await one(`UPDATE conversations SET disabled = $2 WHERE id = $1 AND type = 'group' RETURNING id`, [
        id,
        disabled,
      ]);
      if (!row) throw new HttpError(404, 'not_found');
      const members = await query<{ user_id: string }>(
        'SELECT user_id FROM conversation_members WHERE conversation_id = $1',
        [id],
      );
      emitToUsers(members.map((m) => m.user_id), 'conversation:updated', { conversationId: id });
      await audit('admin', disabled ? 'group.disabled' : 'group.enabled', id);
      return { ok: true };
    });

    r.delete('/admin/groups/:id/members/:userId', async (req) => {
      const { id, userId } = z.object({ id: uuid, userId: uuid }).parse(req.params);
      const removed = await one('DELETE FROM conversation_members WHERE conversation_id = $1 AND user_id = $2 RETURNING 1', [
        id,
        userId,
      ]);
      if (!removed) throw new HttpError(404, 'not_found');
      await removeMemberCleanup(id, userId, null);
      await audit('admin', 'group.member_removed', id);
      return { ok: true };
    });

    r.delete('/admin/groups/:id', async (req) => {
      const { id } = z.object({ id: uuid }).parse(req.params);
      const members = await query<{ user_id: string }>(
        'SELECT user_id FROM conversation_members WHERE conversation_id = $1',
        [id],
      );
      await deleteConversation(id);
      emitToUsers(members.map((m) => m.user_id), 'conversation:removed', { conversationId: id });
      await audit('admin', 'group.deleted', id);
      return { ok: true };
    });

    r.get('/admin/audit', async (req) => {
      const { limit } = z.object({ limit: z.coerce.number().min(1).max(500).default(100) }).parse(req.query);
      return query('SELECT at, actor, event, subject FROM audit_events ORDER BY at DESC LIMIT $1', [limit]);
    });
  });
}
