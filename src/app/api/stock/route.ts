import { NextResponse } from 'next/server';
import { getStockDataset } from '@/lib/data/stock-service';
import { getServerSessionUser } from '@/lib/auth/server';
import {
  buildCanvasserScope,
  isLocationOwnedByCanvasser,
} from '@/lib/auth/canvasser-scope';
import { isGuestSession } from '@/lib/auth/guest';
import { isNeonAuthConfigured } from '@/lib/db/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [user, guest] = await Promise.all([
      isNeonAuthConfigured() ? getServerSessionUser() : Promise.resolve(null),
      isGuestSession(),
    ]);

    if (isNeonAuthConfigured() && !user && !guest) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }

    const dataset = await getStockDataset();

    // Canvasser hanya boleh melihat stok & alokasi miliknya sendiri (bukan Gudang maupun Canvasser lain)
    if (user?.role === 'canvasser') {
      const scope = buildCanvasserScope(user);
      const filteredCanvasserProducts = dataset.canvasserProducts.filter((p) =>
        isLocationOwnedByCanvasser(scope, p.canvasser)
      );
      const filteredCanvasserTimestamps: Record<string, string> = {};
      for (const [name, ts] of Object.entries(
        dataset.updateTimestamps.canvassers
      )) {
        if (isLocationOwnedByCanvasser(scope, name)) {
          filteredCanvasserTimestamps[name] = ts;
        }
      }

      return NextResponse.json(
        {
          ...dataset,
          gudangSummary: [],
          gudangSerialNumbers: {},
          canvasserProducts: filteredCanvasserProducts,
          updateTimestamps: {
            gudang: null,
            canvassers: filteredCanvasserTimestamps,
          },
        },
        {
          headers: {
            'Cache-Control': 'private, no-store',
          },
        }
      );
    }

    return NextResponse.json(dataset, {
      headers: {
        'Cache-Control': 'private, max-age=15, stale-while-revalidate=30',
      },
    });
  } catch (error) {
    console.error('[API /api/stock GET]', error);
    return NextResponse.json(
      { error: 'Gagal memuat data stok dari server.' },
      { status: 500 }
    );
  }
}
