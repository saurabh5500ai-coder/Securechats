/**
 * Usage: npm run hash-pin -- <pin>
 * Prints a scrypt hash to use as ADMIN_PIN_HASH or EMERGENCY_PIN_HASH,
 * so the plaintext never has to live in your environment.
 */
const pin = process.argv[2];
if (!pin) {
  console.error('Usage: npm run hash-pin -- <pin>');
  process.exit(1);
}
process.env.DATABASE_URL ??= 'unused';
process.env.ADMIN_PIN ??= 'unused';
process.env.EMERGENCY_PIN ??= 'unused';
const { hashSecret } = await import('../src/security.js');
console.log(await hashSecret(pin));
