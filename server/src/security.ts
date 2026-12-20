import { createHash, createHmac, randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { config } from './config.js';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number, opts: object) => Promise<Buffer>;

const N = 1 << 15;
const R = 8;
const P = 1;
const KEYLEN = 32;
const MAXMEM = 128 * N * R * 2;

/** Hash a PIN/secret with scrypt. Format: scrypt$N$r$p$salt$hash (base64). */
export async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(secret, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return ['scrypt', N, R, P, salt.toString('base64'), hash.toString('base64')].join('$');
}

export async function verifySecret(secret: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, 'base64');
  const actual = await scrypt(secret, Buffer.from(saltB64, 'base64'), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: 128 * Number(n) * Number(r) * 2,
  });
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

// A fixed hash used to keep timing similar when a phone number does not exist.
let dummyHash: string | undefined;
export async function burnTime(secret: string): Promise<void> {
  dummyHash ??= await hashSecret('000000-dummy');
  await verifySecret(secret, dummyHash);
}

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Cryptographically random 6-digit PIN that avoids trivially weak patterns. */
export function generatePin(): string {
  for (;;) {
    const pin = randomInt(0, 1_000_000).toString().padStart(6, '0');
    if (!isWeakPin(pin)) return pin;
  }
}

export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1{5}$/.test(pin)) return true; // 111111
  const digits = pin.split('').map(Number);
  const asc = digits.every((d, i) => i === 0 || d === (digits[i - 1] + 1) % 10);
  const desc = digits.every((d, i) => i === 0 || d === (digits[i - 1] + 9) % 10);
  if (asc || desc) return true; // 123456, 654321
  if (/^(\d\d)\1\1$/.test(pin) || /^(\d\d\d)\1$/.test(pin)) return true; // 121212, 123123
  return false;
}

/* ---------- Plain-or-hashed secret matchers (admin PIN, emergency code) ---------- */

const hmacKey = randomBytes(32);
function hmac(value: string): Buffer {
  return createHmac('sha256', hmacKey).update(value).digest();
}

export function makeSecretMatcher(plain?: string, hashed?: string): ((input: string) => Promise<boolean>) | null {
  if (hashed) return (input) => verifySecret(input, hashed);
  if (plain) {
    const expected = hmac(plain);
    return async (input) => timingSafeEqual(hmac(input), expected);
  }
  return null;
}

export const matchesAdminPin = makeSecretMatcher(config.ADMIN_PIN, config.ADMIN_PIN_HASH);
export const matchesEmergencyPin = makeSecretMatcher(config.EMERGENCY_PIN, config.EMERGENCY_PIN_HASH);

/* ---------- Signed, short-lived media links ---------- */

const mediaKey = config.MEDIA_SIGNING_SECRET ? Buffer.from(config.MEDIA_SIGNING_SECRET) : randomBytes(32);

function mediaSig(mediaId: string, exp: number): string {
  return createHmac('sha256', mediaKey).update(`${mediaId}.${exp}`).digest('base64url');
}

/** Returns a relative URL; clients prefix it with the API base URL. */
export function signMediaUrl(mediaId: string | null | undefined): string | null {
  if (!mediaId) return null;
  const exp = Math.floor(Date.now() / 1000) + config.MEDIA_URL_TTL_MINUTES * 60;
  return `/media/${mediaId}?e=${exp}&s=${mediaSig(mediaId, exp)}`;
}

export function verifyMediaSig(mediaId: string, exp: number, sig: string): boolean {
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  const expected = Buffer.from(mediaSig(mediaId, exp));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function normalizePhone(raw: string): string {
  return raw.replace(/[\s\-().]/g, '');
}
export const PHONE_RE = /^\+?\d{7,15}$/;
