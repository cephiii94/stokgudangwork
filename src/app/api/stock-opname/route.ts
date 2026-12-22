import { NextRequest, NextResponse } from 'next/server';
import {
  deleteStockOpname,
  listStockOpnames,
  saveStockOpname,
} from '@/lib/data/stock-service';
import { getServerSessionUser } from '@/lib/auth/server';
import {
  buildCanvasserScope,
  isLocationOwnedByCanvasser,
} from '@/lib/auth/canvasser-scope';
import { isGuestSession } from '@/lib/auth/guest';
import { isNeonAuthConfigured } from '@/lib/db/config';
import type { StockOpnameItem } from '@/types/stock';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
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

    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date') || undefined;
    const location = searchParams.get('location') || undefined;

    if (user?.role === 'canvasser') {
      const scope = buildCanvasserScope(user);
      if (!scope.hasIdentity) {
        return NextResponse.json({ records: [], storage: 'neon' });
      }
      const result = await listStockOpnames({ date });
      return NextResponse.json({
        ...result,
        records: result.records.filter((r) =>
          isLocationOwnedByCanvasser(scope, r.location)
        ),
      });
    }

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
    const [user, guest] = await Promise.all([
      isNeonAuthConfigured() ? getServerSessionUser() : Promise.resolve(null),
      isGuestSession(),
    ]);
    if ((!user && guest) || user?.role === 'guest') {
      return NextResponse.json(
        {
          error:
            'Mode Guest bersifat read-only. Silakan login dengan akun resmi untuk menyimpan atau menghapus Stock Opname.',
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

    let resolvedLocation = body.location.trim();

    if (user?.role === 'canvasser') {
      const scope = buildCanvasserScope(user);
      if (!scope.hasIdentity || !scope.canonicalName) {
        return NextResponse.json(
          {
            error:
              'Profil Canvasser Anda belum dikaitkan dengan nama Canvasser. Hubungi Admin untuk melengkapi profil Anda.',
          },
          { status: 403 }
        );
      }
      if (body.id) {
        const existingList = await listStockOpnames();
        const existing = existingList.records.find((r) => r.id === body.id);
        if (existing && !isLocationOwnedByCanvasser(scope, existing.location)) {
          return NextResponse.json(
            {
              error:
                'Akses ditolak. Akun Canvasser hanya dapat mengubah laporan SO miliknya sendiri.',
            },
            { status: 403 }
          );
        }
      }
      resolvedLocation = scope.canonicalName;
    }

    const result = await saveStockOpname({
      id: body.id,
      date: body.date,
      location: resolvedLocation,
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
    const [user, guest] = await Promise.all([
      isNeonAuthConfigured() ? getServerSessionUser() : Promise.resolve(null),
      isGuestSession(),
    ]);
    if ((!user && guest) || user?.role === 'guest') {
      return NextResponse.json(
        {
          error:
            'Mode Guest bersifat read-only. Silakan login dengan akun resmi untuk menyimpan atau menghapus Stock Opname.',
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

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id');

    if (!id) {
      return NextResponse.json(
        { error: 'Parameter id wajib diberikan.' },
        { status: 400 }
      );
    }

    if (user?.role === 'canvasser') {
      const scope = buildCanvasserScope(user);
      const existingList = await listStockOpnames();
      const existing = existingList.records.find((r) => r.id === id);
      if (!existing || !isLocationOwnedByCanvasser(scope, existing.location)) {
        return NextResponse.json(
          {
            error:
              'Akses ditolak. Akun Canvasser hanya dapat menghapus laporan SO miliknya sendiri.',
          },
          { status: 403 }
        );
      }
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
