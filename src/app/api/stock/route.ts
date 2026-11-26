import { NextResponse } from 'next/server';
import { getStockDataset } from '@/lib/data/stock-service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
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
