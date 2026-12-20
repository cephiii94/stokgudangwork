import { NextRequest, NextResponse } from 'next/server';
import {
  deleteStockOpname,
  listStockOpnames,
  saveStockOpname,
} from '@/lib/data/stock-service';
import { getServerSessionUser } from '@/lib/auth/server';
import { isNeonAuthConfigured } from '@/lib/db/config';
import type { StockOpnameItem } from '@/types/stock';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date') || undefined;
    const location = searchParams.get('location') || undefined;

    const result = await listStockOpnames({ date, location });
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/stock-opname GET]', error);
    return NextResponse.json(
      { error: 'Gagal mengambil riwayat Stock Opname.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const user = await getServerSessionUser();
    if (isNeonAuthConfigured() && !user) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }
    if (user?.role === 'guest') {
      return NextResponse.json(
        {
          error:
            'Akses ditolak. Akun Guest bersifat read-only dan tidak dapat menyimpan Stock Opname.',
        },
        { status: 403 }
      );
    }

    const body = (await request.json()) as {
      id?: string;
      date?: string;
      location?: string;
      catatanUmum?: string;
      createdByName?: string;
      items?: StockOpnameItem[];
    };

    if (!body.date || !body.location || !Array.isArray(body.items)) {
      return NextResponse.json(
        { error: 'Tanggal, lokasi, dan daftar item wajib diisi.' },
        { status: 400 }
      );
    }

    const validItems = body.items
      .filter((i) => i.name && i.name.trim().length > 0)
      .map((i) => ({
        name: i.name.trim(),
        system: Number(i.system) || 0,
        physical: Math.max(0, Number(i.physical) || 0),
        note: String(i.note ?? '').trim(),
      }));

    if (validItems.length === 0) {
      return NextResponse.json(
        { error: 'Minimal 1 produk harus dipilih untuk disimpan.' },
        { status: 400 }
      );
    }

    const result = await saveStockOpname({
      id: body.id,
      date: body.date,
      location: body.location,
      catatanUmum: body.catatanUmum,
      createdById: user?.id ?? null,
      createdByName: user?.name || body.createdByName || 'Admin',
      items: validItems,
    });

    return NextResponse.json(result, { status: body.id ? 200 : 201 });
  } catch (error) {
    console.error('[API /api/stock-opname POST]', error);
    return NextResponse.json(
      { error: 'Gagal menyimpan laporan Stock Opname.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getServerSessionUser();
    if (isNeonAuthConfigured() && !user) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }
    if (user?.role === 'guest') {
      return NextResponse.json(
        {
          error:
            'Akses ditolak. Akun Guest bersifat read-only dan tidak dapat menghapus Stock Opname.',
        },
        { status: 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'Parameter id wajib diberikan.' },
        { status: 400 }
      );
    }

    const result = await deleteStockOpname(id);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/stock-opname DELETE]', error);
    return NextResponse.json(
      { error: 'Gagal menghapus laporan Stock Opname.' },
      { status: 500 }
    );
  }
}
