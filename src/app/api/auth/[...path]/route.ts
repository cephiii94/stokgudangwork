import { NextResponse } from 'next/server';
import { getNeonAuth } from '@/lib/auth/server';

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
