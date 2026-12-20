import type { FastifyReply, FastifyRequest } from 'fastify';
import { one, query } from './db.js';
import { sha256 } from './security.js';
import { config } from './config.js';

export interface SessionInfo {
  sessionId: string;
  userId: string;
  deviceId: string;
  scope: 'full' | 'pin_change';
}

declare module 'fastify' {
  interface FastifyRequest {
    session?: SessionInfo;
  }
}

export class HttpError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message?: string,
    public extra?: Record<string, unknown>,
  ) {
    super(message ?? code);
  }
}

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

export async function authenticateToken(token: string): Promise<SessionInfo | null> {
  const row = await one<{ id: string; user_id: string; device_id: string; scope: 'full' | 'pin_change' }>(
    `SELECT s.id, s.user_id, s.device_id, s.scope
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       JOIN devices d ON d.id = s.device_id
      WHERE s.token_hash = $1
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
        AND d.revoked_at IS NULL
        AND u.status = 'active'`,
    [sha256(token)],
  );
  if (!row) return null;
  return { sessionId: row.id, userId: row.user_id, deviceId: row.device_id, scope: row.scope };
}

/** Requires a full session (PIN already changed). */
export async function requireUser(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = bearer(req);
  const session = token ? await authenticateToken(token) : null;
  if (!session) throw new HttpError(401, 'unauthorized');
  if (session.scope !== 'full') throw new HttpError(403, 'pin_change_required');
  req.session = session;
}

/** Allows a session that still has to change its temporary PIN. */
export async function requireAnySession(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = bearer(req);
  const session = token ? await authenticateToken(token) : null;
  if (!session) throw new HttpError(401, 'unauthorized');
  req.session = session;
}

export async function requireAdmin(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = bearer(req);
  if (!token) throw new HttpError(401, 'unauthorized');
  const row = await one(
    `UPDATE admin_sessions SET expires_at = now() + make_interval(mins => $2)
      WHERE token_hash = $1 AND expires_at > now() RETURNING id`,
    [sha256(token), config.ADMIN_SESSION_TTL_MINUTES],
  );
  if (!row) throw new HttpError(401, 'unauthorized');
}

/** Two users may talk only if they share at least one active organisation and both are active. */
export async function canInteract(a: string, b: string): Promise<boolean> {
  if (a === b) return false;
  const row = await one(
    `SELECT 1
       FROM user_organisations ua
       JOIN user_organisations ub ON ub.org_id = ua.org_id
       JOIN organisations o ON o.id = ua.org_id AND o.active
       JOIN users u ON u.id = ub.user_id AND u.status = 'active'
      WHERE ua.user_id = $1 AND ub.user_id = $2
      LIMIT 1`,
    [a, b],
  );
  return !!row;
}

export async function permittedSet(userId: string, candidates: string[]): Promise<Set<string>> {
  if (!candidates.length) return new Set();
  const rows = await query<{ id: string }>(
    `SELECT DISTINCT ub.user_id AS id
       FROM user_organisations ua
       JOIN user_organisations ub ON ub.org_id = ua.org_id
       JOIN organisations o ON o.id = ua.org_id AND o.active
       JOIN users u ON u.id = ub.user_id AND u.status = 'active'
      WHERE ua.user_id = $1 AND ub.user_id = ANY($2::uuid[]) AND ub.user_id <> $1`,
    [userId, candidates],
  );
  return new Set(rows.map((r) => r.id));
}
