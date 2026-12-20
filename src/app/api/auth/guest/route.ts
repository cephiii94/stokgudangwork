import { NextRequest, NextResponse } from 'next/server';
import {
  createGuestSessionToken,
  getGuestCookieOptions,
  GUEST_SESSION_COOKIE_NAME,
  GUEST_SESSION_MAX_AGE_SECONDS,
  isSecureRequest,
} from '@/lib/auth/guest';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const token = await createGuestSessionToken();
    const response = NextResponse.json(
      {
        ok: true,
        isGuest: true,
        role: 'guest',
        readOnly: true,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate',
        },
      }
    );

    response.cookies.set(
      GUEST_SESSION_COOKIE_NAME,
      token,
      getGuestCookieOptions(
        GUEST_SESSION_MAX_AGE_SECONDS,
        isSecureRequest(request)
      )
    );

    return response;
  } catch (error) {
    console.error('[API /api/auth/guest POST]', error);
    return NextResponse.json(
      { error: 'Gagal membuat sesi Guest.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  const response = NextResponse.json(
    {
      ok: true,
      isGuest: false,
    },
    {
      headers: {
        'Cache-Control': 'no-store, no-cache, must-revalidate',
      },
    }
  );

  response.cookies.set(
    GUEST_SESSION_COOKIE_NAME,
    '',
    getGuestCookieOptions(0, isSecureRequest(request))
  );
  return response;
}
