import { NextResponse } from 'next/server';
import {
  createGuestSessionToken,
  GUEST_SESSION_COOKIE_NAME,
  GUEST_SESSION_TTL_SECONDS,
  GUEST_SESSION_USER_ID,
} from '@/lib/auth/guest-session';

export const dynamic = 'force-dynamic';

export async function POST() {
  const token = createGuestSessionToken(GUEST_SESSION_TTL_SECONDS);

  const response = NextResponse.json(
    {
      ok: true,
      user: {
        id: GUEST_SESSION_USER_ID,
        username: 'guest',
        email: 'guest@ppu.id',
        name: 'Guest',
        role: 'guest' as const,
        spvName: null,
        canvasserName: null,
      },
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );

  response.cookies.set(GUEST_SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: GUEST_SESSION_TTL_SECONDS,
  });

  return response;
}

export async function DELETE() {
  const response = NextResponse.json(
    { ok: true },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );

  response.cookies.set(GUEST_SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });

  return response;
}
