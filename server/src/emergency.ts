import { pool } from './db.js';
import { wipeAllObjects } from './storage.js';
import { revokeAllSockets } from './realtime.js';

/**
 * Emergency destruction: removes every application record and every stored file.
 * Order: kill live connections and sessions first, then data, then files.
 * The admin portal keeps working afterwards (admin PIN lives in env), so the
 * system can be re-provisioned.
 */
export async function wipeEverything(): Promise<void> {
  revokeAllSockets();
  await pool.query(`
    TRUNCATE
      sessions, admin_sessions, devices,
      message_views, messages, conversation_members, conversations,
      user_organisations, organisations, users, media_objects, media_blobs,
      audit_events
    RESTART IDENTITY CASCADE`);
  await pool.query('UPDATE admin_state SET failed_attempts = 0, locked_until = NULL');
  await wipeAllObjects();
  // Leave a single content-free marker so the administrator knows a reset happened.
  await pool.query("INSERT INTO audit_events (actor, event) VALUES ('system', 'system.reset')");
}
