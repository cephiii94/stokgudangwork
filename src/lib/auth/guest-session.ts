import crypto from 'crypto';

export const GUEST_SESSION_COOKIE_NAME = 'ppu_guest_session';
export const GUEST_SESSION_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 hari
export const GUEST_SESSION_USER_ID = 'guest-session';

function getGuestSigningSecret(): string {
  const configured =
    process.env.NEON_AUTH_COOKIE_SECRET?.trim() ||
    process.env.SYNC_API_SECRET?.trim() ||
    '';
  return configured || 'ppu-stok-gudang-guest-session-v1';
}

function signPayload(payload: string): string {
  return crypto
    .createHmac('sha256', getGuestSigningSecret())
    .update(payload)
    .digest('hex');
}

export function createGuestSessionToken(
  ttlSeconds = GUEST_SESSION_TTL_SECONDS
): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `guest.${exp}`;
  const sig = signPayload(payload);
  return `${payload}.${sig}`;
}

export function verifyGuestSessionToken(
  token: string | null | undefined
): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [prefix, expRaw, providedSig] = parts;
  if (prefix !== 'guest') return false;

  const exp = Number(expRaw);
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) {
    return false;
  }

  const expectedSig = signPayload(`${prefix}.${expRaw}`);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}
