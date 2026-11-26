import { NextResponse } from 'next/server';
import {
  fetchFirebaseRawPayload,
  firebaseRawToSyncPayload,
  syncStockToSupabase,
} from '@/lib/data/stock-service';
import { isSupabaseAdminConfigured } from '@/lib/supabase/config';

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

    if (!isSupabaseAdminConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          preview: {
            lastUpdate: payload.lastUpdate,
            gudangCount: payload.gudang.length,
            canvasserItemsCount: payload.canvasserItems.length,
          },
          error:
            'SUPABASE_SERVICE_ROLE_KEY belum diatur di .env.local. Preview Firebase berhasil dibaca, silakan lengkapi env Supabase untuk migrasi permanen.',
        },
        { status: 400 }
      );
    }

    const result = await syncStockToSupabase(payload);
    return NextResponse.json({
      ok: true,
      ...result,
      message: `Migrasi Firebase -> Supabase berhasil! ${result.gudangCount} produk gudang & ${result.canvasserItemsCount} item SN tersimpan.`,
    });
  } catch (error) {
    console.error('[API /api/sync/firebase-to-supabase POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal melakukan sinkronisasi Firebase ke Supabase.',
      },
      { status: 500 }
    );
  }
}
