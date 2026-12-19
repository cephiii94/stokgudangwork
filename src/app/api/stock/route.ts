import { NextResponse } from 'next/server';
import { getStockDataset } from '@/lib/data/stock-service';
import { getServerSessionUser } from '@/lib/auth/server';
import { isGuestSession } from '@/lib/auth/guest';
import { isNeonAuthConfigured } from '@/lib/db/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [user, guest] = await Promise.all([
      isNeonAuthConfigured() ? getServerSessionUser() : Promise.resolve(null),
      isGuestSession(),
    ]);

    if (!user && guest) {
      return NextResponse.json(
        {
          error:
            'Mode Guest bersifat read-only dan hanya dapat mengakses halaman bukti payment.',
        },
        { status: 403 }
      );
    }

    if (isNeonAuthConfigured() && !user) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }

    const dataset = await getStockDataset();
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
