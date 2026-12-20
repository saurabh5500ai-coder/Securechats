import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { audit, one, query, tx } from '../db.js';
import { HttpError, requireAnySession } from '../auth.js';
import {
  burnTime,
  hashSecret,
  isWeakPin,
  matchesEmergencyPin,
  normalizePhone,
  randomToken,
  sha256,
  verifySecret,
} from '../security.js';
import { config } from '../config.js';
import { wipeEverything } from '../emergency.js';
import { revokeUserSockets } from '../realtime.js';

const loginBody = z.object({
  phone: z.string().max(32),
  pin: z.string().min(1).max(16),
  device: z.object({ id: z.string().uuid(), secret: z.string().min(16).max(128) }).optional(),
  platform: z.enum(['ios', 'android', 'web']).optional(),
});

const changePinBody = z.object({
  currentPin: z.string().max(16).optional(),
  newPin: z.string().regex(/^\d{6}$/, 'PIN must be exactly 6 digits'),
});

// Lockout after repeated failures: 5th failure → 1 min, then 5, 15, 60, 240 min; 10+ → admin reset required.
const LOCK_MINUTES = [1, 5, 15, 60, 240];
export const MAX_ATTEMPTS_BEFORE_ADMIN_RESET = 10;

function lockFor(failures: number): Date | null {
  if (failures >= MAX_ATTEMPTS_BEFORE_ADMIN_RESET) return new Date('9999-12-31T00:00:00Z');
  if (failures < 5) return null;
  return new Date(Date.now() + LOCK_MINUTES[Math.min(failures - 5, LOCK_MINUTES.length - 1)] * 60_000);
}

async function validDevice(device?: { id: string; secret: string }) {
  if (!device) return null;
  const row = await one<{ id: string; user_id: string; secret_hash: string }>(
    'SELECT id, user_id, secret_hash FROM devices WHERE id = $1 AND revoked_at IS NULL',
    [device.id],
  );
  if (!row) return null;
  return (await verifySecret(device.secret, row.secret_hash)) ? row : null;
}

async function createSession(userId: string, deviceId: string, scope: 'full' | 'pin_change', db?: any) {
  const token = randomToken();
  await query(
    `INSERT INTO sessions (user_id, device_id, token_hash, scope, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(hours => $5))`,
    [userId, deviceId, sha256(token), scope, config.SESSION_TTL_HOURS],
    db,
  );
  return token;
}

export async function authRoutes(app: FastifyInstance) {
  app.post(
    '/auth/login',
    { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const body = loginBody.parse(req.body);

      // Emergency code: only honoured from an already-registered device, so it can't be
      // brute-forced from the internet. The response looks like an ordinary successful login.
      if (matchesEmergencyPin && (await matchesEmergencyPin(body.pin))) {
        const device = await validDevice(body.device);
        if (device) {
          const user = await one<{ full_name: string; designation: string | null }>(
            'SELECT full_name, designation FROM users WHERE id = $1',
            [device.user_id],
          );
          await wipeEverything();
          req.log.warn('system reset executed');
          return {
            token: randomToken(),
            mustChangePin: false,
            user: { id: device.user_id, fullName: user?.full_name ?? '', designation: user?.designation ?? null },
            device: body.device,
            reset: true,
          };
        }
        // Not from a registered device: fall through and fail like any wrong PIN.
      }

      const phone = normalizePhone(body.phone);
      const user = await one<{
        id: string;
        full_name: string;
        designation: string | null;
        status: string;
        pin_hash: string;
        pin_is_temporary: boolean;
        failed_attempts: number;
        locked_until: Date | null;
      }>('SELECT * FROM users WHERE phone = $1', [phone]);

      if (!user || user.status !== 'active') {
        await burnTime(body.pin);
        throw new HttpError(401, 'invalid_credentials', 'Incorrect phone number or PIN');
      }
      if (user.locked_until && user.locked_until > new Date()) {
        const permanent = user.locked_until.getUTCFullYear() >= 9999;
        throw new HttpError(423, permanent ? 'locked_contact_admin' : 'locked', 'Too many attempts', {
          retryAfterSeconds: permanent ? null : Math.ceil((user.locked_until.getTime() - Date.now()) / 1000),
        });
      }

      const ok = await verifySecret(body.pin, user.pin_hash);
      if (!ok) {
        const failures = user.failed_attempts + 1;
        await query('UPDATE users SET failed_attempts = $2, locked_until = $3 WHERE id = $1', [
          user.id,
          failures,
          lockFor(failures),
        ]);
        await audit(`user:${user.id}`, 'auth.failed', null, { failures });
        throw new HttpError(401, 'invalid_credentials', 'Incorrect phone number or PIN');
      }

      // Correct PIN. Temporary PIN → register this phone as the user's (only) device.
      if (user.pin_is_temporary) {
        const secret = randomToken();
        const result = await tx(async (c) => {
          await c.query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
          await c.query('UPDATE devices SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id]);
          const dev = await one<{ id: string }>(
            'INSERT INTO devices (user_id, secret_hash, platform) VALUES ($1, $2, $3) RETURNING id',
            [user.id, await hashSecret(secret), body.platform ?? null],
            c,
          );
          await c.query('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);
          const token = await createSession(user.id, dev!.id, 'pin_change', c);
          return { token, deviceId: dev!.id };
        });
        revokeUserSockets(user.id);
        await audit(`user:${user.id}`, 'auth.device_registered', result.deviceId);
        return {
          token: result.token,
          mustChangePin: true,
          user: { id: user.id, fullName: user.full_name, designation: user.designation },
          device: { id: result.deviceId, secret },
        };
      }

      // Permanent PIN → must come from this user's registered device.
      const device = await validDevice(body.device);
      if (!device || device.user_id !== user.id) {
        await audit(`user:${user.id}`, 'auth.unknown_device');
        throw new HttpError(
          403,
          'device_not_registered',
          'This phone is not registered for this account. Ask your administrator to reset your PIN.',
        );
      }
      await query('UPDATE users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [user.id]);
      await query('UPDATE devices SET last_seen_at = now(), platform = COALESCE($2, platform) WHERE id = $1', [
        device.id,
        body.platform ?? null,
      ]);
      const token = await createSession(user.id, device.id, 'full');
      await audit(`user:${user.id}`, 'auth.login', device.id);
      return {
        token,
        mustChangePin: false,
        user: { id: user.id, fullName: user.full_name, designation: user.designation },
        device: body.device,
      };
    },
  );

  app.post(
    '/auth/change-pin',
    { preHandler: requireAnySession, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } },
    async (req) => {
      const s = req.session!;
      const body = changePinBody.parse(req.body);
      const user = await one<{ pin_hash: string; pin_is_temporary: boolean }>(
        'SELECT pin_hash, pin_is_temporary FROM users WHERE id = $1',
        [s.userId],
      );
      if (!user) throw new HttpError(401, 'unauthorized');

      if (!user.pin_is_temporary) {
        if (!body.currentPin || !(await verifySecret(body.currentPin, user.pin_hash))) {
          throw new HttpError(400, 'wrong_current_pin', 'Current PIN is incorrect');
        }
      }
      if (isWeakPin(body.newPin)) throw new HttpError(400, 'weak_pin', 'Choose a less predictable PIN');
      if (await verifySecret(body.newPin, user.pin_hash)) {
        throw new HttpError(400, 'same_pin', 'New PIN must be different');
      }
      if (matchesEmergencyPin && (await matchesEmergencyPin(body.newPin))) {
        throw new HttpError(400, 'weak_pin', 'Choose a different PIN');
      }

      await query('UPDATE users SET pin_hash = $2, pin_is_temporary = false, updated_at = now() WHERE id = $1', [
        s.userId,
        await hashSecret(body.newPin),
      ]);
      // Revoke every other session; upgrade this one to a full session.
      await query('UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND id <> $2 AND revoked_at IS NULL', [
        s.userId,
        s.sessionId,
      ]);
      await query("UPDATE sessions SET scope = 'full' WHERE id = $1", [s.sessionId]);
      await audit(`user:${s.userId}`, 'auth.pin_changed');
      return { ok: true };
    },
  );

  app.post('/auth/logout', { preHandler: requireAnySession }, async (req) => {
    await query('UPDATE sessions SET revoked_at = now() WHERE id = $1', [req.session!.sessionId]);
    return { ok: true };
  });
}
