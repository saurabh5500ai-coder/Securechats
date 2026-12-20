import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { one, query } from '../db.js';
import { canInteract, HttpError, requireUser } from '../auth.js';
import { signMediaUrl } from '../security.js';
import { categoryOf, readUpload, storeMedia } from './media.js';
import { deleteMedia } from '../storage.js';

export async function userOrgs(userId: string) {
  return query<{ id: string; name: string }>(
    `SELECT o.id, o.name FROM user_organisations uo JOIN organisations o ON o.id = uo.org_id
      WHERE uo.user_id = $1 AND o.active ORDER BY o.name`,
    [userId],
  );
}

export async function userRoutes(app: FastifyInstance) {
  app.get('/me', { preHandler: requireUser }, async (req) => {
    const u = await one(
      'SELECT id, full_name, phone, designation, avatar_media_id FROM users WHERE id = $1',
      [req.session!.userId],
    );
    if (!u) throw new HttpError(401, 'unauthorized');
    return {
      id: u.id,
      fullName: u.full_name,
      phone: u.phone,
      designation: u.designation,
      avatarUrl: signMediaUrl(u.avatar_media_id),
      organisations: await userOrgs(u.id),
    };
  });

  app.post('/me/avatar', { preHandler: requireUser }, async (req) => {
    const upload = await readUpload(req);
    if (categoryOf(upload.mime) !== 'image') throw new HttpError(415, 'image_required');
    const media = await storeMedia(req.session!.userId, 'avatar', upload);
    const prev = await one<{ avatar_media_id: string | null }>(
      'SELECT avatar_media_id FROM users WHERE id = $1',
      [req.session!.userId],
    );
    await query('UPDATE users SET avatar_media_id = $2, updated_at = now() WHERE id = $1', [
      req.session!.userId,
      media!.id,
    ]);
    await deleteMedia([prev?.avatar_media_id]);
    return { avatarUrl: signMediaUrl(media!.id) };
  });

  app.put('/me/push-token', { preHandler: requireUser }, async (req) => {
    const { token } = z.object({ token: z.string().max(300).nullable() }).parse(req.body);
    await query('UPDATE devices SET push_token = $2 WHERE id = $1', [req.session!.deviceId, token]);
    return { ok: true };
  });

  // Only people who share at least one active organisation are visible.
  app.get('/contacts', { preHandler: requireUser }, async (req) => {
    const me = req.session!.userId;
    const rows = await query(
      `SELECT u.id, u.full_name, u.designation, u.avatar_media_id,
              array_agg(DISTINCT o.name ORDER BY o.name) AS shared_orgs
         FROM user_organisations mine
         JOIN organisations o ON o.id = mine.org_id AND o.active
         JOIN user_organisations theirs ON theirs.org_id = mine.org_id
         JOIN users u ON u.id = theirs.user_id AND u.status = 'active'
        WHERE mine.user_id = $1 AND u.id <> $1
        GROUP BY u.id
        ORDER BY u.full_name`,
      [me],
    );
    return rows.map((u) => ({
      id: u.id,
      fullName: u.full_name,
      designation: u.designation,
      avatarUrl: signMediaUrl(u.avatar_media_id),
      sharedOrganisations: u.shared_orgs,
    }));
  });

  app.get('/users/:id', { preHandler: requireUser }, async (req) => {
    const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
    if (!(await canInteract(req.session!.userId, id))) throw new HttpError(404, 'not_found');
    const u = await one('SELECT id, full_name, designation, avatar_media_id FROM users WHERE id = $1', [id]);
    if (!u) throw new HttpError(404, 'not_found');
    return {
      id: u.id,
      fullName: u.full_name,
      designation: u.designation,
      avatarUrl: signMediaUrl(u.avatar_media_id),
      // Only the organisations both people share.
      organisations: await query(
        `SELECT o.id, o.name FROM user_organisations a
           JOIN user_organisations b ON b.org_id = a.org_id
           JOIN organisations o ON o.id = a.org_id AND o.active
          WHERE a.user_id = $1 AND b.user_id = $2 ORDER BY o.name`,
        [req.session!.userId, id],
      ),
    };
  });
}
