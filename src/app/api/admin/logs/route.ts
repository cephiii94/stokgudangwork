import { NextResponse } from 'next/server';
import { requireAdminAccess } from '@/lib/auth/server';
import { listSyncLogs } from '@/lib/data/stock-service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 403 }
      );
    }

    const logs = await listSyncLogs(50);
    return NextResponse.json({ logs });
  } catch (error) {
    console.error('[API /api/admin/logs GET]', error);
    return NextResponse.json(
      { error: 'Gagal memuat riwayat sinkronisasi.' },
      { status: 500 }
    );
  }
}
