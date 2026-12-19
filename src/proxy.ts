import { NextResponse, type NextRequest } from 'next/server';
import { getNeonAuth } from '@/lib/auth/server';
import {
  GUEST_SESSION_COOKIE_NAME,
  verifyGuestSessionToken,
} from '@/lib/auth/guest-token';

function isGuestAllowedPagePath(pathname: string): boolean {
  return pathname === '/payment' || pathname.startsWith('/payment/');
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const isPublicPath =
    pathname === '/login' ||
    pathname.startsWith('/api/auth') ||
    pathname.startsWith('/api/sync/') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next') ||
    pathname.startsWith('/manifest.json') ||
    pathname.startsWith('/icon.png');

  if (isPublicPath) {
    return NextResponse.next();
  }

  const guestCookie = request.cookies.get(GUEST_SESSION_COOKIE_NAME)?.value;
  const auth = getNeonAuth();

  // Jika Neon Auth belum dikonfigurasi (mode Bridge/Dev), tetap batasi Guest hanya ke /payment
  if (!auth) {
    if (
      !isGuestAllowedPagePath(pathname) &&
      (await verifyGuestSessionToken(guestCookie))
    ) {
      return NextResponse.redirect(new URL('/payment', request.url));
    }
    return NextResponse.next();
  }

  const middleware = auth.middleware({
    loginUrl: '/login',
  });

  const response = await middleware(request);

  // Izinkan user Guest (read-only) mengakses halaman /payment tanpa sesi Neon Auth
  if (
    isGuestAllowedPagePath(pathname) &&
    response.status >= 300 &&
    response.status < 400
  ) {
    const location = response.headers.get('location') || '';
    if (location.includes('/login')) {
      if (await verifyGuestSessionToken(guestCookie)) {
        return NextResponse.next();
      }
    }
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
