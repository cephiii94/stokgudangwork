import { NextRequest, NextResponse } from 'next/server';
import {
  isDatabaseConfigured,
  isNeonAuthConfigured,
  isS3StorageConfigured,
} from '@/lib/db/config';
import {
  getServerSessionUser,
  hasAnyRegisteredProfile,
} from '@/lib/auth/server';
import {
  getGuestCookieOptions,
  GUEST_SESSION_COOKIE_NAME,
  isGuestSession,
  isSecureRequest,
} from '@/lib/auth/guest';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const authConfigured = isNeonAuthConfigured();
  const [user, hasUsers, hasGuestCookie] = await Promise.all([
    authConfigured ? getServerSessionUser() : Promise.resolve(null),
    hasAnyRegisteredProfile(),
    isGuestSession(),
  ]);

  const isGuest = !user && hasGuestCookie;

  const response = NextResponse.json(
    {
      authConfigured,
      databaseConfigured: isDatabaseConfigured(),
      storageConfigured: isS3StorageConfigured(),
      hasUsers,
      user,
      isGuest,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );

  // Jika user sudah login dengan akun resmi, bersihkan sisa cookie guest bila masih ada
  if (user && hasGuestCookie) {
    response.cookies.set(
      GUEST_SESSION_COOKIE_NAME,
      '',
      getGuestCookieOptions(0, isSecureRequest(request))
    );
  }

  return response;
}
