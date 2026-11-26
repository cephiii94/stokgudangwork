import { NextRequest, NextResponse } from 'next/server';
import { syncStockToSupabase } from '@/lib/data/stock-service';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { isSupabaseConfigured } from '@/lib/supabase/config';
import type { SyncPayload } from '@/types/stock';

export const dynamic = 'force-dynamic';

async function isAuthorized(request: NextRequest): Promise<boolean> {
  // 1. Cek webhook secret untuk Google Apps Script / cron eksternal
  const expectedSecret = process.env.SYNC_API_SECRET;
  const providedSecret = request.headers.get('x-sync-secret');
  if (expectedSecret && providedSecret && providedSecret === expectedSecret) {
    return true;
  }

  // 2. Cek session user Supabase (untuk upload Excel dari UI admin)
  if (isSupabaseConfigured()) {
    const supabase = await createSupabaseServerClient();
    if (supabase) {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) return true;
    }
    return false;
  }

  // 3. Mode Bridge/Dev (Supabase belum dikonfigurasi)
  return true;
}

export async function POST(request: NextRequest) {
  try {
    const allowed = await isAuthorized(request);
    if (!allowed) {
      return NextResponse.json(
        { error: 'Unauthorized. Sertakan header x-sync-secret yang valid atau login terlebih dahulu.' },
        { status: 401 }
      );
    }

    const payload = (await request.json()) as Partial<SyncPayload>;

    const gudang = Array.isArray(payload.gudang) ? payload.gudang : [];
    const canvasserItems = Array.isArray(payload.canvasserItems)
      ? payload.canvasserItems
      : [];

    if (gudang.length === 0 && canvasserItems.length === 0) {
      return NextResponse.json(
        { error: 'Payload kosong. Pastikan kolom data Gudang atau Canvasser sesuai template.' },
        { status: 400 }
      );
    }

    const result = await syncStockToSupabase({
      source: payload.source || 'excel_upload',
      lastUpdate: payload.lastUpdate,
      gudang,
      canvasserItems,
    });

    return NextResponse.json({
      ok: true,
      ...result,
      message:
        result.savedTo === 'supabase'
          ? `Berhasil menyimpan ${result.gudangCount} produk gudang & ${result.canvasserItemsCount} SN ke Supabase.`
          : `Validasi sukses (${result.gudangCount} produk gudang & ${result.canvasserItemsCount} SN). Isi SUPABASE_SERVICE_ROLE_KEY di .env.local untuk menyimpan permanen ke PostgreSQL.`,
    });
  } catch (error) {
    console.error('[API /api/sync/import POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Gagal memproses import data.',
      },
      { status: 500 }
    );
  }
}
