import { cookies } from 'next/headers';
import {
  GUEST_SESSION_COOKIE_NAME,
  verifyGuestSessionToken,
} from '@/lib/auth/guest-token';

export {
  GUEST_SESSION_COOKIE_NAME,
  GUEST_SESSION_MAX_AGE_SECONDS,
  createGuestSessionToken,
  getGuestCookieOptions,
  isSecureRequest,
  verifyGuestSessionToken,
} from '@/lib/auth/guest-token';

export async function isGuestSession(): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const token = cookieStore.get(GUEST_SESSION_COOKIE_NAME)?.value;
    return await verifyGuestSessionToken(token);
  } catch {
    return false;
  }
}
