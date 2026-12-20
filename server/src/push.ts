import { config } from './config.js';
import { query } from './db.js';

/**
 * Sends a content-free "New message" notification through the Expo push service.
 * Message text and sender name are never included, so a locked phone reveals nothing.
 */
export async function notifyNewMessage(recipientIds: string[], conversationId: string): Promise<void> {
  if (!config.PUSH_ENABLED || !recipientIds.length) return;
  const rows = await query<{ push_token: string }>(
    `SELECT push_token FROM devices
      WHERE user_id = ANY($1::uuid[]) AND revoked_at IS NULL AND push_token IS NOT NULL`,
    [recipientIds],
  );
  if (!rows.length) return;
  const messages = rows.map((r) => ({
    to: r.push_token,
    body: 'New message',
    sound: 'default',
    data: { conversationId },
  }));
  try {
    await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(messages),
    });
  } catch {
    // Push is best-effort; delivery happens over the socket / next fetch anyway.
  }
}
