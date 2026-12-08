import crypto from 'crypto';

// Unambiguous Crockford-like alphabet (excludes 0/O, 1/I/L)
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/**
 * Generates a high-entropy, one-time-displayed reusable tracking code
 * formatted as XXXX-XXXX-XXXX (12 chars = ~60 bits of entropy).
 */
export function generateTrackingCode(): string {
  const bytes = crypto.randomBytes(12);
  let raw = '';
  for (let i = 0; i < 12; i++) {
    raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

/**
 * Normalizes user-entered tracking codes by uppercasing and stripping
 * whitespace, hyphens, or other punctuation.
 */
export function normalizeTrackingCode(raw: string): string {
  return (raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Computes a deterministic 64-char SHA-256 hex digest for storage and lookup.
 * Satisfies PostgreSQL check constraint: length(btrim(lookup_token_hash)) >= 32.
 */
export function hashTrackingCode(rawCode: string): string {
  const normalized = normalizeTrackingCode(rawCode);
  const pepper = process.env.ISSUE_TICKET_TOKEN_PEPPER || '';
  return crypto
    .createHash('sha256')
    .update(pepper ? `${pepper}:${normalized}` : normalized)
    .digest('hex');
}
