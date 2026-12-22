import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAccess } from '@/lib/auth/server';
import {
  getExcelUploadFileById,
  touchExcelUploadStats,
} from '@/lib/data/excel-file-service';
import {
  batchEditExcelFilePayments,
  type ExcelPaymentRowCreate,
  type ExcelPaymentRowUpdate,
} from '@/lib/data/payment-service';
import { recordSyncLog } from '@/lib/data/stock-service';

export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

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
      fileId?: string;
      updates?: Array<Partial<ExcelPaymentRowUpdate>>;
      creates?: Array<Partial<ExcelPaymentRowCreate>>;
      deleteIds?: string[];
    };

    const fileId = String(body.fileId ?? '').trim();
    if (!fileId) {
      return NextResponse.json(
        { error: 'Parameter fileId wajib diberikan.' },
        { status: 400 }
      );
    }

    const rootFile = await getExcelUploadFileById(fileId);
    if (!rootFile) {
      return NextResponse.json(
        { error: 'File Excel Root tidak ditemukan.' },
        { status: 404 }
      );
    }

    const rawUpdates = Array.isArray(body.updates) ? body.updates : [];
    const rawCreates = Array.isArray(body.creates) ? body.creates : [];
    const rawDeletes = Array.isArray(body.deleteIds)
      ? body.deleteIds.map((id) => String(id ?? '').trim()).filter(Boolean)
      : [];

    if (
      rawUpdates.length === 0 &&
      rawCreates.length === 0 &&
      rawDeletes.length === 0
    ) {
      return NextResponse.json(
        { error: 'Tidak ada perubahan baris yang dikirim.' },
        { status: 400 }
      );
    }

    const updates: ExcelPaymentRowUpdate[] = [];
    for (let i = 0; i < rawUpdates.length; i++) {
      const r = rawUpdates[i];
      const id = String(r.id ?? '').trim();
      const date = String(r.date ?? '').trim();
      const canvasserName = String(r.canvasserName ?? '').trim();
      const totalProduct = Number(r.totalProduct ?? 0);
      const nominal = Number(r.nominal ?? 0);

      if (!id) {
        return NextResponse.json(
          { error: `Baris edit #${i + 1} tidak memiliki ID valid.` },
          { status: 400 }
        );
      }
      if (!ISO_DATE_RE.test(date)) {
        return NextResponse.json(
          {
            error: `Tanggal pada baris "${canvasserName || `#${i + 1}`}" harus berformat YYYY-MM-DD.`,
          },
          { status: 400 }
        );
      }
      if (!canvasserName) {
        return NextResponse.json(
          { error: `Canvasser Name pada baris edit #${i + 1} wajib diisi.` },
          { status: 400 }
        );
      }
      if (Number.isNaN(totalProduct) || totalProduct < 0) {
        return NextResponse.json(
          {
            error: `Total Product pada baris "${canvasserName}" tidak boleh negatif.`,
          },
          { status: 400 }
        );
      }
      if (Number.isNaN(nominal) || nominal < 0) {
        return NextResponse.json(
          {
            error: `Total Payment pada baris "${canvasserName}" tidak boleh negatif.`,
          },
          { status: 400 }
        );
      }

      updates.push({
        id,
        rowNo:
          r.rowNo !== undefined && r.rowNo !== null && String(r.rowNo) !== ''
            ? Number(r.rowNo)
            : null,
        date,
        spv: String(r.spv ?? '').trim(),
        canvasserId: String(r.canvasserId ?? '').trim(),
        canvasserName,
        productId: String(r.productId ?? '').trim(),
        productName: String(r.productName ?? '').trim(),
        totalProduct: Math.round(totalProduct),
        nominal: Math.round(nominal),
        metode: r.metode ? String(r.metode).trim() : undefined,
        catatan: String(r.catatan ?? '').trim(),
      });
    }

    const creates: ExcelPaymentRowCreate[] = [];
    for (let i = 0; i < rawCreates.length; i++) {
      const r = rawCreates[i];
      const date = String(r.date ?? '').trim();
      const canvasserName = String(r.canvasserName ?? '').trim();
      const totalProduct = Number(r.totalProduct ?? 0);
      const nominal = Number(r.nominal ?? 0);

      if (!ISO_DATE_RE.test(date)) {
        return NextResponse.json(
          {
            error: `Tanggal pada baris baru #${i + 1} harus berformat YYYY-MM-DD.`,
          },
          { status: 400 }
        );
      }
      if (!canvasserName) {
        return NextResponse.json(
          { error: `Canvasser Name pada baris baru #${i + 1} wajib diisi.` },
          { status: 400 }
        );
      }
      if (Number.isNaN(totalProduct) || totalProduct < 0) {
        return NextResponse.json(
          {
            error: `Total Product pada baris baru "${canvasserName}" tidak boleh negatif.`,
          },
          { status: 400 }
        );
      }
      if (Number.isNaN(nominal) || nominal < 0) {
        return NextResponse.json(
          {
            error: `Total Payment pada baris baru "${canvasserName}" tidak boleh negatif.`,
          },
          { status: 400 }
        );
      }

      creates.push({
        rowNo:
          r.rowNo !== undefined && r.rowNo !== null && String(r.rowNo) !== ''
            ? Number(r.rowNo)
            : null,
        date,
        spv: String(r.spv ?? '').trim(),
        canvasserId: String(r.canvasserId ?? '').trim(),
        canvasserName,
        productId: String(r.productId ?? '').trim(),
        productName: String(r.productName ?? '').trim(),
        totalProduct: Math.round(totalProduct),
        nominal: Math.round(nominal),
        metode: r.metode ? String(r.metode).trim() : 'Transfer Bank',
        catatan: String(r.catatan ?? '').trim(),
      });
    }

    const result = await batchEditExcelFilePayments({
      fileId: rootFile.id,
      fileKey: rootFile.fileKey,
      fileName: rootFile.fileName,
      updates,
      creates,
      deleteIds: rawDeletes,
      editedById: auth.user?.id ?? null,
      editedByName: auth.user?.name || 'Admin',
    });

    const updatedFile = await touchExcelUploadStats(rootFile.id, {
      paymentsCount: result.remainingCount,
      updatedBy: auth.user?.name || 'Admin',
    });

    const summaryParts: string[] = [];
    if (result.updatedCount > 0) summaryParts.push(`${result.updatedCount} diubah`);
    if (result.createdCount > 0) summaryParts.push(`${result.createdCount} ditambah`);
    if (result.deletedCount > 0) summaryParts.push(`${result.deletedCount} dihapus`);
    if (result.matchedPreUploadsCount > 0) {
      summaryParts.push(
        `${result.matchedPreUploadsCount} bukti upload otomatis match`
      );
    }
    const summaryText =
      summaryParts.length > 0 ? summaryParts.join(', ') : 'tidak ada perubahan';
    const message = `Edit isi file "${rootFile.fileName}" berhasil (${summaryText}).`;

    await recordSyncLog({
      source: 'excel_edit',
      fileName: rootFile.fileName,
      fileSize: rootFile.fileSize,
      syncMode: 'edit',
      detectedSheets: rootFile.detectedSheets,
      paymentsCount: result.remainingCount,
      uploadedBy: auth.user?.name || 'Admin',
      status: 'success',
      message,
    });

    return NextResponse.json({
      ok: true,
      ...result,
      file: updatedFile ?? rootFile,
      message,
    });
  } catch (error) {
    console.error('[API /api/admin/files/rows PATCH]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan perubahan isi file Excel.',
      },
      { status: 500 }
    );
  }
}
