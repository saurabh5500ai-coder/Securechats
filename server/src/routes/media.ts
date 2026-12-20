import type { FastifyInstance, FastifyRequest } from 'fastify';
import { fileTypeFromBuffer } from 'file-type';
import { one } from '../db.js';
import { HttpError, requireUser } from '../auth.js';
import { putObject, readObject } from '../storage.js';
import { verifyMediaSig } from '../security.js';

export type MediaCategory = 'image' | 'video' | 'audio' | 'file';

// Allowed types, detected from file contents (magic bytes), not from the client's claim.
const ALLOWED: Record<string, MediaCategory> = {
  'image/jpeg': 'image',
  'image/png': 'image',
  'image/webp': 'image',
  'image/gif': 'image',
  'image/heic': 'image',
  'image/heif': 'image',
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'video/3gpp': 'video',
  'audio/mp4': 'audio',
  'audio/x-m4a': 'audio',
  'audio/aac': 'audio',
  'audio/mpeg': 'audio',
  'audio/ogg': 'audio',
  'audio/wav': 'audio',
  'audio/webm': 'audio',
  'audio/3gpp': 'audio',
  'application/pdf': 'file',
  'application/zip': 'file',
  'application/x-cfb': 'file', // legacy .doc/.xls/.ppt
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'file',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'file',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation': 'file',
};

/** Text-like files have no magic bytes; accept a few by extension if the content is valid UTF-8 text. */
const TEXT_EXT: Record<string, string> = { txt: 'text/plain', csv: 'text/csv', md: 'text/markdown' };

export function categoryOf(mime: string): MediaCategory {
  if (ALLOWED[mime]) return ALLOWED[mime];
  if (mime.startsWith('text/')) return 'file';
  return 'file';
}

export async function readUpload(req: FastifyRequest) {
  const part = await req.file();
  if (!part) throw new HttpError(400, 'no_file');
  const buf = await part.toBuffer(); // throws if larger than the multipart limit
  if (!buf.length) throw new HttpError(400, 'empty_file');

  let mime: string | undefined;
  const detected = await fileTypeFromBuffer(buf);
  if (detected) {
    // m4a voice notes are often detected as video/mp4 container; trust the audio claim in that case.
    mime = detected.mime;
    if (mime === 'video/mp4' && part.mimetype.startsWith('audio/')) mime = 'audio/mp4';
    if (!ALLOWED[mime]) throw new HttpError(415, 'file_type_not_allowed', `Files of type ${mime} are not allowed`);
  } else {
    const ext = (part.filename.split('.').pop() ?? '').toLowerCase();
    const textMime = TEXT_EXT[ext];
    const sample = buf.subarray(0, 4096).toString('utf8');
    if (!textMime || sample.includes('\uFFFD') || sample.includes('\u0000')) {
      throw new HttpError(415, 'file_type_not_allowed', 'This file type is not allowed');
    }
    mime = textMime;
  }

  const fields = part.fields as Record<string, any>;
  const durationRaw = fields?.durationMs?.value;
  const durationMs = durationRaw ? Math.max(0, Math.min(3_600_000, parseInt(durationRaw, 10) || 0)) : null;
  const originalName = (part.filename || 'file').replace(/[\\/\u0000-\u001f]/g, '_').slice(0, 200);

  return { buf, mime, originalName, durationMs };
}

export async function storeMedia(
  ownerId: string | null,
  kind: 'message' | 'avatar' | 'group_avatar',
  upload: Awaited<ReturnType<typeof readUpload>>,
) {
  const key = await putObject(upload.buf);
  return one<{ id: string }>(
    `INSERT INTO media_objects (owner_id, kind, storage_key, mime, size_bytes, original_name, duration_ms, attached)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id`,
    [ownerId, kind, key, upload.mime, upload.buf.length, upload.originalName, upload.durationMs, kind !== 'message'],
  );
}

export async function mediaRoutes(app: FastifyInstance) {
  app.post('/media', { preHandler: requireUser, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const upload = await readUpload(req);
    const row = await storeMedia(req.session!.userId, 'message', upload);
    return { id: row!.id, mime: upload.mime, size: upload.buf.length, category: categoryOf(upload.mime) };
  });

  // Media is fetched via short-lived signed links handed out only to authorised members.
  app.get('/media/:id', async (req, reply) => {
    const { id } = req.params as { id: string };
    const { e, s } = req.query as { e?: string; s?: string };
    if (!/^[0-9a-f-]{36}$/i.test(id) || !e || !s || !verifyMediaSig(id, Number(e), s)) {
      throw new HttpError(404, 'not_found');
    }
    const media = await one<{ storage_key: string; mime: string; size_bytes: string; original_name: string | null }>(
      'SELECT storage_key, mime, size_bytes, original_name FROM media_objects WHERE id = $1',
      [id],
    );
    if (!media) throw new HttpError(404, 'not_found');
    reply
      .header('content-type', media.mime)
      .header('content-length', media.size_bytes)
      .header('cache-control', 'private, no-store')
      .header('x-content-type-options', 'nosniff')
      .header('content-disposition', `inline; filename="${encodeURIComponent(media.original_name ?? 'file')}"`);
    const body = await readObject(media.storage_key);
    if (!body) throw new HttpError(404, 'not_found');
    return reply.send(body);
  });
}
