import { NextResponse } from 'next/server';
import {
  fetchFirebaseRawPayload,
  firebaseRawToSyncPayload,
  syncStockToNeon,
} from '@/lib/data/stock-service';
import { isDatabaseConfigured } from '@/lib/db/config';

export const dynamic = 'force-dynamic';

export async function POST() {
  try {
    const raw = await fetchFirebaseRawPayload();
    if (!raw) {
      return NextResponse.json(
        { error: 'Data dari Firebase kosong atau tidak dapat dibaca.' },
        { status: 404 }
      );
    }

    const payload = firebaseRawToSyncPayload(raw);

    if (!isDatabaseConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          preview: {
            lastUpdate: payload.lastUpdate,
            gudangCount: payload.gudang.length,
            canvasserItemsCount: payload.canvasserItems.length,
          },
          error:
            'DATABASE_URL Neon belum diatur di .env.local. Preview Firebase berhasil dibaca, silakan lengkapi DATABASE_URL untuk migrasi permanen.',
        },
        { status: 400 }
      );
    }

    const result = await syncStockToNeon(payload);
    return NextResponse.json({
      ok: true,
      ...result,
      message: `Migrasi Firebase → Neon berhasil! ${result.gudangCount} produk gudang & ${result.canvasserItemsCount} item SN tersimpan.`,
    });
  } catch (error) {
    console.error('[API /api/sync/firebase-to-neon POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal melakukan sinkronisasi Firebase ke Neon.',
      },
      { status: 500 }
    );
  }
}
