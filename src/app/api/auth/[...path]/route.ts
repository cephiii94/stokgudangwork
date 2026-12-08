import { NextResponse } from 'next/server';
import { getNeonAuth, hasAnyRegisteredProfile } from '@/lib/auth/server';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

function notConfiguredResponse() {
  return NextResponse.json(
    {
      error:
        'Neon Auth belum dikonfigurasi. Lengkapi NEON_AUTH_BASE_URL dan NEON_AUTH_COOKIE_SECRET (min 32 karakter) di .env.local.',
    },
    { status: 503 }
  );
}

export async function GET(request: Request, context: RouteContext) {
  const auth = getNeonAuth();
  if (!auth) return notConfiguredResponse();
  return auth.handler().GET(request, context);
}

export async function POST(request: Request, context: RouteContext) {
  const auth = getNeonAuth();
  if (!auth) return notConfiguredResponse();

  // Tutup pendaftaran publik jika sudah ada akun terdaftar (hanya Admin yang bisa membuat akun lewat /admin)
  const resolvedParams = await context.params;
  const joinedPath = (resolvedParams.path ?? []).join('/').toLowerCase();
  if (joinedPath === 'sign-up/email') {
    const hasUsers = await hasAnyRegisteredProfile();
    if (hasUsers) {
      return NextResponse.json(
        {
          message:
            'Pendaftaran akun mandiri ditutup. Hubungi Admin PPU untuk dibuatkan username & password.',
        },
        { status: 403 }
      );
    }
  }

  return auth.handler().POST(request, context);
}

export async function PUT(request: Request, context: RouteContext) {
  const auth = getNeonAuth();
  if (!auth) return notConfiguredResponse();
  return auth.handler().PUT(request, context);
}

export async function DELETE(request: Request, context: RouteContext) {
  const auth = getNeonAuth();
  if (!auth) return notConfiguredResponse();
  return auth.handler().DELETE(request, context);
}

export async function PATCH(request: Request, context: RouteContext) {
  const auth = getNeonAuth();
  if (!auth) return notConfiguredResponse();
  return auth.handler().PATCH(request, context);
}
