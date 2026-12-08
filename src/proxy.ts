import { NextResponse, type NextRequest } from 'next/server';
import { getNeonAuth } from '@/lib/auth/server';

export async function proxy(request: NextRequest) {
  const auth = getNeonAuth();

  // Jika Neon Auth belum dikonfigurasi, biarkan aplikasi berjalan dalam mode Bridge/Dev
  if (!auth) {
    return NextResponse.next();
  }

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

  const middleware = auth.middleware({
    loginUrl: '/login',
  });

  return middleware(request);
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)',
  ],
};
