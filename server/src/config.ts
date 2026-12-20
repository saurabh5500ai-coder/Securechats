import 'dotenv/config';
import { z } from 'zod';

const bool = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.string().default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  APP_NAME: z.string().default('SecureConnect'),
  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  MEDIA_DIR: z.string().default('./data/media'),
  // 'disk' (default) or 'postgres' — use postgres on hosts whose filesystem is wiped on restart.
  STORAGE_DRIVER: z.enum(['disk', 'postgres']).default('disk'),

  // Admin portal PIN. Prefer ADMIN_PIN_HASH (generate with `npm run hash-pin`).
  ADMIN_PIN: z.string().optional(),
  ADMIN_PIN_HASH: z.string().optional(),

  // Emergency wipe code. Prefer EMERGENCY_PIN_HASH (generate with `npm run hash-pin`).
  EMERGENCY_PIN: z.string().optional(),
  EMERGENCY_PIN_HASH: z.string().optional(),

  // Secret used to sign short-lived media links. Random per boot if not set.
  MEDIA_SIGNING_SECRET: z.string().optional(),
  MEDIA_URL_TTL_MINUTES: z.coerce.number().default(60),

  SESSION_TTL_HOURS: z.coerce.number().default(12),
  ADMIN_SESSION_TTL_MINUTES: z.coerce.number().default(120),
  MAX_UPLOAD_MB: z.coerce.number().default(50),

  // "Immediately after seen" messages are deleted when every recipient has seen them,
  // or after this many hours, whichever comes first (stops one inactive member keeping them forever).
  SEEN_MAX_TTL_HOURS: z.coerce.number().default(168),
  EXPIRY_SWEEP_SECONDS: z.coerce.number().default(30),

  PUSH_ENABLED: bool,
  CORS_ORIGIN: z.string().optional(),
  TRUST_PROXY: bool,
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment configuration:');
  for (const issue of parsed.error.issues) console.error(` - ${issue.path.join('.')}: ${issue.message}`);
  process.exit(1);
}

export const config = parsed.data;

if (!config.ADMIN_PIN && !config.ADMIN_PIN_HASH) {
  console.warn('WARNING: ADMIN_PIN_HASH / ADMIN_PIN not set — admin portal login is disabled.');
}
if (!config.EMERGENCY_PIN && !config.EMERGENCY_PIN_HASH) {
  console.warn('WARNING: EMERGENCY_PIN_HASH / EMERGENCY_PIN not set — emergency wipe is disabled.');
}
