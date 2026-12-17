import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAccess } from '@/lib/auth/server';
import {
  batchEditCanvasserSnAdmin,
  deleteGudangItemAdmin,
  recordSyncLog,
  saveGudangItemAdmin,
  type CanvasserSnCreateItem,
  type CanvasserSnDeleteItem,
  type CanvasserSnUpdateItem,
} from '@/lib/data/stock-service';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error || 'Akses khusus Admin.' },
        { status: auth.status ?? 403 }
      );
    }

    const body = (await request.json()) as {
      id?: string;
      originalNama?: string;
      nama?: string;
      provider?: string;
      jenis?: string;
      tipe?: string;
      stok?: number;
    };

    const nama = String(body.nama ?? '').trim();
    const stok = Number(body.stok ?? 0);

    if (!nama) {
      return NextResponse.json(
        { error: 'Nama produk wajib diisi.' },
        { status: 400 }
      );
    }
    if (Number.isNaN(stok) || stok < 0) {
      return NextResponse.json(
        { error: 'Jumlah stok tidak boleh bernilai negatif.' },
        { status: 400 }
      );
    }

    const result = await saveGudangItemAdmin({
      id: body.id,
      originalNama: body.originalNama,
      nama,
      provider: String(body.provider ?? 'lainnya'),
      jenis: String(body.jenis ?? 'kartu-perdana'),
      tipe: String(body.tipe ?? 'paket'),
      stok: Math.round(stok),
    });

    const message = result.created
      ? `SKU gudang "${result.item.nama}" ditambahkan (stok: ${result.item.stok}).`
      : `SKU gudang "${result.item.nama}" diperbarui (stok: ${result.item.stok}).`;

    await recordSyncLog({
      source: 'admin_edit',
      fileName: 'Stok Gudang (Edit Langsung)',
      syncMode: 'edit',
      gudangCount: 1,
      uploadedBy: auth.user?.name || 'Admin',
      status: 'success',
      message,
    });

    return NextResponse.json(
      { ok: true, ...result, message },
      { status: result.created ? 201 : 200 }
    );
  } catch (error) {
    console.error('[API /api/admin/stock POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan data stok gudang.',
      },
      { status: 400 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error || 'Akses khusus Admin.' },
        { status: auth.status ?? 403 }
      );
    }

    const body = (await request.json()) as {
      productId?: string;
      productName?: string;
      provider?: string;
      jenis?: string;
      tipe?: string;
      updates?: CanvasserSnUpdateItem[];
      creates?: CanvasserSnCreateItem[];
      deletes?: CanvasserSnDeleteItem[];
    };

    const productName = String(body.productName ?? '').trim();
    if (!productName) {
      return NextResponse.json(
        { error: 'Nama produk wajib diberikan.' },
        { status: 400 }
      );
    }

    const updates = Array.isArray(body.updates) ? body.updates : [];
    const creates = Array.isArray(body.creates) ? body.creates : [];
    const deletes = Array.isArray(body.deletes) ? body.deletes : [];

    if (updates.length === 0 && creates.length === 0 && deletes.length === 0) {
      return NextResponse.json(
        { error: 'Tidak ada perubahan SN untuk disimpan.' },
        { status: 400 }
      );
    }

    const result = await batchEditCanvasserSnAdmin({
      productId: body.productId,
      productName,
      provider: body.provider,
      jenis: body.jenis,
      tipe: body.tipe,
      updates,
      creates,
      deletes,
    });

    const parts: string[] = [];
    if (result.updatedCount > 0) parts.push(`${result.updatedCount} diubah`);
    if (result.createdCount > 0) parts.push(`${result.createdCount} ditambah`);
    if (result.deletedCount > 0) parts.push(`${result.deletedCount} dihapus`);
    const message = `Edit SN produk "${productName}" berhasil (${
      parts.join(', ') || 'selesai'
    }).`;

    await recordSyncLog({
      source: 'admin_edit',
      fileName: 'SN Canvasser (Edit Langsung)',
      syncMode: 'edit',
      canvasserItemsCount: result.updatedCount + result.createdCount,
      uploadedBy: auth.user?.name || 'Admin',
      status: 'success',
      message,
    });

    return NextResponse.json({
      ok: true,
      ...result,
      message,
    });
  } catch (error) {
    console.error('[API /api/admin/stock PATCH]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan perubahan SN Canvasser.',
      },
      { status: 400 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error || 'Akses khusus Admin.' },
        { status: auth.status ?? 403 }
      );
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id')?.trim() || undefined;
    const nama = searchParams.get('nama')?.trim() || undefined;

    if (!id && !nama) {
      return NextResponse.json(
        { error: 'Parameter id atau nama produk wajib diberikan.' },
        { status: 400 }
      );
    }

    const result = await deleteGudangItemAdmin({ id, nama });
    if (!result.deleted) {
      return NextResponse.json(
        { error: 'Data SKU stok gudang tidak ditemukan.' },
        { status: 404 }
      );
    }

    const message = `SKU gudang "${result.nama}" berhasil dihapus.`;
    await recordSyncLog({
      source: 'admin_edit',
      fileName: 'Stok Gudang (Hapus SKU)',
      syncMode: 'delete',
      gudangCount: 1,
      uploadedBy: auth.user?.name || 'Admin',
      status: 'deleted',
      message,
    });

    return NextResponse.json({ ok: true, ...result, message });
  } catch (error) {
    console.error('[API /api/admin/stock DELETE]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menghapus SKU stok gudang.',
      },
      { status: 500 }
    );
  }
}
