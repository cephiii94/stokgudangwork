import { NextRequest, NextResponse } from 'next/server';
import { resolveEmailByIdentifier } from '@/lib/auth/server';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { identifier?: string };
    const identifier = String(body.identifier ?? '').trim();

    if (!identifier) {
      return NextResponse.json(
        { error: 'ID Karyawan, username, atau email wajib diisi.' },
        { status: 400 }
      );
    }

    const email = await resolveEmailByIdentifier(identifier);
    if (!email) {
      return NextResponse.json(
        { error: 'Format ID Karyawan, username, atau email tidak valid.' },
        { status: 400 }
      );
    }

    return NextResponse.json({ email });
  } catch (error) {
    console.error('[API /api/auth/resolve-username POST]', error);
    return NextResponse.json(
      { error: 'Gagal memproses ID Karyawan atau username.' },
      { status: 500 }
    );
  }
}
