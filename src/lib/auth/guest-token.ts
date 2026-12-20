export const GUEST_SESSION_COOKIE_NAME = 'ppu_guest_session';
export const GUEST_SESSION_MAX_AGE_SECONDS = 60 * 60 * 12; // 12 jam

const GUEST_TOKEN_VERSION = 'v1';

function getGuestSigningSecret(): string {
  const configuredSecret = process.env.NEON_AUTH_COOKIE_SECRET?.trim();
  if (configuredSecret && configuredSecret.length >= 16) {
    return configuredSecret;
  }
  const dbFallback = process.env.DATABASE_URL?.trim();
  if (dbFallback) {
    return `ppu-guest-fallback:${dbFallback}`;
  }
  return 'ppu-guest-readonly-local-fallback-secret-v1';
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

async function signPayload(payload: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(getGuestSigningSecret()),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuffer = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode(payload)
  );
  return bytesToBase64Url(new Uint8Array(sigBuffer));
}

export async function createGuestSessionToken(
  ttlSeconds = GUEST_SESSION_MAX_AGE_SECONDS
): Promise<string> {
  const expiresAtSec = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${GUEST_TOKEN_VERSION}.${expiresAtSec}`;
  const signature = await signPayload(`guest:${payload}`);
  return `${payload}.${signature}`;
}

export async function verifyGuestSessionToken(
  token: string | undefined | null
): Promise<boolean> {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [version, expRaw, providedSig] = parts;
  if (version !== GUEST_TOKEN_VERSION || !expRaw || !providedSig) {
    return false;
  }

  const expiresAtSec = Number(expRaw);
  if (
    !Number.isInteger(expiresAtSec) ||
    expiresAtSec <= Math.floor(Date.now() / 1000)
  ) {
    return false;
  }

  const expectedSig = await signPayload(`guest:${version}.${expRaw}`);
  return constantTimeEqual(providedSig, expectedSig);
}

export function isSecureRequest(request?: Request): boolean {
  if (request) {
    const forwardedProto = request.headers
      .get('x-forwarded-proto')
      ?.split(',')[0]
      ?.trim()
      .toLowerCase();
    if (forwardedProto) {
      return forwardedProto === 'https';
    }
    try {
      return new URL(request.url).protocol === 'https:';
    } catch {
      // fallback below
    }
  }
  return process.env.NODE_ENV === 'production';
}

export function getGuestCookieOptions(
  maxAge = GUEST_SESSION_MAX_AGE_SECONDS,
  secure = process.env.NODE_ENV === 'production'
) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
    path: '/',
    maxAge,
  };
}
