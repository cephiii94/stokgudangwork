import { NextRequest, NextResponse } from 'next/server';
import {
  applyReceiptToPayments,
  countReceiptsForGroup,
  deletePayment,
  getPaymentsByIds,
  listPayments,
  MAX_RECEIPTS_PER_PAYMENT_GROUP,
  savePayment,
  updatePaymentStatus,
} from '@/lib/data/payment-service';
import { touchExcelUploadStats } from '@/lib/data/excel-file-service';
import { uploadReceiptToStorage } from '@/lib/storage/s3';
import {
  getServerSessionUser,
  requireAdminAccess,
  verifyPaymentReceiptOwnership,
} from '@/lib/auth/server';
import {
  buildCanvasserScope,
  isPaymentOwnedByCanvasser,
  isPaymentUploadOwnedByCanvasser,
} from '@/lib/auth/canvasser-scope';
import { isGuestSession } from '@/lib/auth/guest';
import { isNeonAuthConfigured } from '@/lib/db/config';
import type { PaymentStatus } from '@/types/stock';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const [user, guest] = isNeonAuthConfigured()
      ? await Promise.all([getServerSessionUser(), isGuestSession()])
      : [null, false];

    if (isNeonAuthConfigured() && !user && !guest) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date') || undefined;
    const month = searchParams.get('month') || undefined;
    const spv = searchParams.get('spv') || undefined;
    const canvasser = searchParams.get('canvasser') || undefined;
    const status = searchParams.get('status') || undefined;
    const search = searchParams.get('search') || undefined;

    // Canvasser hanya boleh melihat data payment & bukti upload miliknya sendiri
    if (user?.role === 'canvasser') {
      const scope = buildCanvasserScope(user);
      if (!scope.hasIdentity) {
        return NextResponse.json({
          records: [],
          pendingUploads: [],
          storage: 'neon',
        });
      }

      const result = await listPayments({
        date,
        month,
        status,
        search,
      });

      return NextResponse.json({
        ...result,
        records: result.records.filter((r) =>
          isPaymentOwnedByCanvasser(scope, r)
        ),
        pendingUploads: result.pendingUploads.filter((u) =>
          isPaymentUploadOwnedByCanvasser(scope, u)
        ),
      });
    }

    const result = await listPayments({
      date,
      month,
      spv,
      canvasser,
      status,
      search,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/payments GET]', error);
    return NextResponse.json(
      { error: 'Gagal mengambil data pembayaran.' },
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
            'Mode Guest bersifat read-only. Silakan login dengan akun resmi untuk mengunggah atau mengubah data payment.',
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

    const contentType = request.headers.get('content-type') || '';

    let id: string | undefined;
    let ids: string[] = [];
    let rowNo: number | null | undefined;
    let date = '';
    let spv = '';
    let canvasserId = '';
    let canvasserName = '';
    let productId = '';
    let productName = '';
    let totalProduct = 0;
    let metode = 'Transfer Bank';
    let nominal = 0;
    let status: PaymentStatus | undefined;
    let senderName: string | undefined;
    let transferDate: string | undefined;
    let catatan = '';
    let sourceFileId: string | undefined;
    let sourceFileName: string | undefined;
    let removeResi = false;
    let removeReceiptId: string | undefined;
    let quickResiOnly = false;
    let rawResiFiles: File[] = [];
    type PerFileMeta = {
      senderName?: string;
      transferDate?: string;
      catatan?: string;
    };
    let parsedItemMeta: PerFileMeta[] = [];
    let uploadedResi:
      | {
          key: string;
          filename: string;
          mimeType: string;
          size: number;
          storage: 's3' | 'local';
        }
      | null = null;

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      id = String(formData.get('id') || '').trim() || undefined;
      const rawIds = String(formData.get('ids') || '').trim();
      if (rawIds) {
        try {
          const parsed = JSON.parse(rawIds);
          if (Array.isArray(parsed)) {
            ids = parsed.map((v) => String(v || '').trim()).filter(Boolean);
          }
        } catch {
          ids = rawIds
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean);
        }
      }
      quickResiOnly = String(formData.get('quickResiOnly') || '') === 'true';

      const rawRowNo = String(formData.get('rowNo') || '').trim();
      rowNo = rawRowNo ? Number(rawRowNo) : undefined;

      date = String(formData.get('date') || '').trim();
      spv = String(formData.get('spv') || '')
        .replace(/\s+/g, ' ')
        .trim();
      canvasserId = String(formData.get('canvasserId') || '').trim();
      canvasserName = String(formData.get('canvasserName') || '').trim();
      productId = String(formData.get('productId') || '').trim();
      productName = String(formData.get('productName') || '').trim();
      totalProduct = Number(formData.get('totalProduct') || 0);
      metode = String(formData.get('metode') || 'Transfer Bank').trim();
      nominal = Number(formData.get('nominal') || 0);
      const rawStatus = String(formData.get('status') || '').trim();
      status =
        rawStatus === 'sudah_upload' || rawStatus === 'belum_upload'
          ? rawStatus
          : undefined;
      if (formData.has('senderName')) {
        senderName = String(formData.get('senderName') || '')
          .replace(/\s+/g, ' ')
          .trim();
      }
      if (formData.has('transferDate')) {
        transferDate = String(formData.get('transferDate') || '').trim();
      }
      catatan = String(formData.get('catatan') || '').trim();
      sourceFileId = String(formData.get('sourceFileId') || '').trim() || undefined;
      sourceFileName =
        String(formData.get('sourceFileName') || '').trim() || undefined;
      removeResi = String(formData.get('removeResi') || '') === 'true';
      removeReceiptId =
        String(formData.get('removeReceiptId') || '').trim() || undefined;

      const rawItemMeta = String(formData.get('itemMeta') || '').trim();
      if (rawItemMeta) {
        try {
          const parsed = JSON.parse(rawItemMeta);
          if (Array.isArray(parsed)) {
            parsedItemMeta = parsed.map((entry) => ({
              senderName:
                typeof entry?.senderName === 'string'
                  ? entry.senderName.replace(/\s+/g, ' ').trim()
                  : '',
              transferDate:
                typeof entry?.transferDate === 'string'
                  ? entry.transferDate.trim()
                  : '',
              catatan:
                typeof entry?.catatan === 'string' ? entry.catatan.trim() : '',
            }));
          }
        } catch {
          parsedItemMeta = [];
        }
      }

      rawResiFiles = formData
        .getAll('resi')
        .filter((entry): entry is File => entry instanceof File && entry.size > 0);
    } else {
      const body = (await request.json()) as {
        id?: string;
        ids?: string[];
        rowNo?: number | null;
        date?: string;
        spv?: string;
        canvasserId?: string;
        canvasserName?: string;
        productId?: string;
        productName?: string;
        totalProduct?: number;
        metode?: string;
        nominal?: number;
        status?: PaymentStatus;
        senderName?: string;
        transferDate?: string;
        catatan?: string;
        sourceFileId?: string;
        sourceFileName?: string;
        removeResi?: boolean;
        removeReceiptId?: string;
        quickResiOnly?: boolean;
      };
      id = body.id?.trim() || undefined;
      if (Array.isArray(body.ids)) {
        ids = body.ids.map((v) => String(v || '').trim()).filter(Boolean);
      }
      quickResiOnly = Boolean(body.quickResiOnly);
      rowNo = body.rowNo;
      date = String(body.date || '').trim();
      spv = String(body.spv || '')
        .replace(/\s+/g, ' ')
        .trim();
      canvasserId = String(body.canvasserId || '').trim();
      canvasserName = String(body.canvasserName || '').trim();
      productId = String(body.productId || '').trim();
      productName = String(body.productName || '').trim();
      totalProduct = Number(body.totalProduct || 0);
      metode = String(body.metode || 'Transfer Bank').trim();
      nominal = Number(body.nominal || 0);
      status =
        body.status === 'sudah_upload' || body.status === 'belum_upload'
          ? body.status
          : undefined;
      if (body.senderName !== undefined) {
        senderName = String(body.senderName || '')
          .replace(/\s+/g, ' ')
          .trim();
      }
      if (body.transferDate !== undefined) {
        transferDate = String(body.transferDate || '').trim();
      }
      catatan = String(body.catatan || '').trim();
      sourceFileId = body.sourceFileId?.trim() || undefined;
      sourceFileName = body.sourceFileName?.trim() || undefined;
      removeResi = Boolean(body.removeResi);
      removeReceiptId = body.removeReceiptId?.trim() || undefined;
    }

    const rawResiFile = rawResiFiles[0] ?? null;

    // Validasi wajib Nama Pengirim & Tanggal Transfer saat upload bukti resi
    if (rawResiFiles.length > 0) {
      for (let i = 0; i < rawResiFiles.length; i++) {
        const meta = parsedItemMeta[i];
        const effSender = meta?.senderName || senderName;
        const effTransferDate = meta?.transferDate || transferDate;
        if (!effSender) {
          return NextResponse.json(
            {
              error:
                rawResiFiles.length > 1
                  ? `Nama Pengirim wajib diisi untuk bukti ke-${i + 1}.`
                  : 'Nama Pengirim wajib diisi sebelum upload bukti payment.',
            },
            { status: 400 }
          );
        }
        if (!effTransferDate || !/^\d{4}-\d{2}-\d{2}$/.test(effTransferDate)) {
          return NextResponse.json(
            {
              error:
                rawResiFiles.length > 1
                  ? `Tanggal Transfer pada bukti ke-${i + 1} wajib diisi dengan format valid.`
                  : 'Tanggal Transfer wajib diisi dengan format tanggal yang valid.',
            },
            { status: 400 }
          );
        }
      }
    }

    // Mode cepat: tambah 1 atau banyak bukti resi / hapus bukti untuk seluruh grup tanggal (diizinkan untuk user & admin)
    const targetIds = Array.from(
      new Set([...ids, ...(id ? [id] : [])].filter(Boolean))
    );
    if (quickResiOnly && targetIds.length > 0) {
      const existingList = await getPaymentsByIds(targetIds);
      if (existingList.length === 0) {
        return NextResponse.json(
          { error: 'Data payment tidak ditemukan.' },
          { status: 404 }
        );
      }
      const primary = existingList[0];
      const resolvedSpv =
        existingList.find((r) => r.spv)?.spv ?? primary.spv;
      const resolvedCanvId =
        existingList.find((r) => r.canvasserId)?.canvasserId ??
        primary.canvasserId;

      const isAdminUser = !isNeonAuthConfigured() || user?.role === 'admin';
      if ((removeResi || removeReceiptId) && !isAdminUser) {
        return NextResponse.json(
          { error: 'Hanya Admin yang dapat menghapus bukti resi yang sudah match.' },
          { status: 403 }
        );
      }
      if (!isAdminUser && user) {
        for (const rec of existingList) {
          const ownership = verifyPaymentReceiptOwnership(user, rec);
          if (!ownership.allowed) {
            return NextResponse.json(
              {
                error:
                  ownership.error ||
                  'Anda tidak memiliki izin mengunggah resi untuk transaksi milik SPV/Canvasser lain.',
              },
              { status: 403 }
            );
          }
        }
      }
      if (rawResiFiles.length === 0 && !removeResi && !removeReceiptId) {
        return NextResponse.json(
          { error: 'File resi wajib dipilih.' },
          { status: 400 }
        );
      }

      if (rawResiFiles.length > 0) {
        const existingGroupCount = await countReceiptsForGroup({
          targetDate: primary.date,
          canvasserId: resolvedCanvId,
          canvasserName: primary.canvasserName,
        });
        if (
          existingGroupCount + rawResiFiles.length >
          MAX_RECEIPTS_PER_PAYMENT_GROUP
        ) {
          const remainingSlots = Math.max(
            0,
            MAX_RECEIPTS_PER_PAYMENT_GROUP - existingGroupCount
          );
          return NextResponse.json(
            {
              error:
                remainingSlots === 0
                  ? `Tagihan ini sudah mencapai batas maksimal ${MAX_RECEIPTS_PER_PAYMENT_GROUP} bukti transfer.`
                  : `Maksimal ${MAX_RECEIPTS_PER_PAYMENT_GROUP} bukti transfer per tagihan harian (saat ini sudah ada ${existingGroupCount}, sisa slot ${remainingSlots} file).`,
            },
            { status: 400 }
          );
        }
      }

      const uploadedItems = [];
      for (let i = 0; i < rawResiFiles.length; i++) {
        const file = rawResiFiles[i];
        const meta = parsedItemMeta[i];
        const effSender = meta?.senderName || senderName;
        const effTransferDate = meta?.transferDate || transferDate;
        const effNote = meta?.catatan || catatan;

        const arrayBuffer = await file.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        const uploaded = await uploadReceiptToStorage({
          buffer,
          filename: file.name || 'resi',
          mimeType: file.type || 'application/octet-stream',
          paymentCode: primary.kode,
          spv: resolvedSpv,
          canvasserName: primary.canvasserName,
          paymentDate: primary.date,
          senderName: effSender,
          transferDate: effTransferDate,
          productId: existingList.length === 1 ? primary.productId : '',
        });
        uploadedItems.push({
          resi: uploaded,
          senderName: effSender,
          transferDate: effTransferDate,
          catatan: effNote,
        });
      }

      const batchResult = await applyReceiptToPayments({
        ids: existingList.map((r) => r.id),
        senderName,
        transferDate,
        catatan,
        receipts: uploadedItems,
        removeResi,
        removeReceiptId,
        createdById: user?.id ?? null,
        createdByName: user?.name || 'Admin',
      });

      return NextResponse.json(
        {
          record: batchResult.records[0] ?? primary,
          records: batchResult.records,
          updatedCount: batchResult.records.length,
          addedCount: batchResult.addedCount,
          storage: batchResult.storage,
        },
        { status: 200 }
      );
    }

    // Tambah / Edit data payment lengkap hanya untuk Admin
    const adminCheck = await requireAdminAccess();
    if (!adminCheck.allowed) {
      return NextResponse.json(
        { error: adminCheck.error || 'Aksi ini hanya untuk Admin.' },
        { status: adminCheck.status ?? 403 }
      );
    }

    if (!date || !canvasserName) {
      return NextResponse.json(
        { error: 'Tanggal (Last Update) dan Canvasser Name wajib diisi.' },
        { status: 400 }
      );
    }

    if (Number.isNaN(nominal) || nominal < 0 || (!id && nominal <= 0)) {
      return NextResponse.json(
        {
          error: id
            ? 'Total Payment tidak boleh bernilai negatif.'
            : 'Total Payment harus lebih dari 0.',
        },
        { status: 400 }
      );
    }

    if (rawResiFile) {
      const arrayBuffer = await rawResiFile.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      uploadedResi = await uploadReceiptToStorage({
        buffer,
        filename: rawResiFile.name || 'resi',
        mimeType: rawResiFile.type || 'application/octet-stream',
        paymentCode: `PAY-${date.replace(/-/g, '') || 'RESI'}`,
        spv,
        canvasserName,
        paymentDate: date,
        senderName,
        transferDate,
        productId,
      });
    }

    const resolvedStatus: PaymentStatus | undefined = uploadedResi
      ? 'sudah_upload'
      : removeResi
      ? 'belum_upload'
      : status;

    const result = await savePayment({
      id,
      rowNo,
      date,
      spv,
      canvasserId,
      canvasserName,
      productId,
      productName,
      totalProduct: Number.isNaN(totalProduct) ? 0 : totalProduct,
      metode,
      nominal,
      status: resolvedStatus,
      senderName,
      transferDate:
        transferDate !== undefined ? transferDate || null : undefined,
      catatan,
      sourceFileId,
      sourceFileName,
      resi: uploadedResi,
      removeResi,
      createdById: user?.id ?? null,
      createdByName: user?.name || 'Admin',
    });

    if (result.record.sourceFileId) {
      await touchExcelUploadStats(result.record.sourceFileId, {
        updatedBy: user?.name || 'Admin',
      });
    }

    return NextResponse.json(result, { status: id ? 200 : 201 });
  } catch (error) {
    console.error('[API /api/payments POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan data pembayaran.',
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const adminCheck = await requireAdminAccess();
    if (!adminCheck.allowed) {
      return NextResponse.json(
        { error: adminCheck.error || 'Aksi ini hanya untuk Admin.' },
        { status: adminCheck.status ?? 403 }
      );
    }

    const body = (await request.json()) as {
      id?: string;
      status?: PaymentStatus;
    };

    if (
      !body.id ||
      !body.status ||
      !['belum_upload', 'sudah_upload'].includes(body.status)
    ) {
      return NextResponse.json(
        {
          error:
            'Parameter id dan status (belum_upload / sudah_upload) wajib valid.',
        },
        { status: 400 }
      );
    }

    const result = await updatePaymentStatus(body.id, body.status);
    if (!result.record) {
      return NextResponse.json(
        { error: 'Data pembayaran tidak ditemukan.' },
        { status: 404 }
      );
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/payments PATCH]', error);
    return NextResponse.json(
      { error: 'Gagal memperbarui status pembayaran.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const adminCheck = await requireAdminAccess();
    if (!adminCheck.allowed) {
      return NextResponse.json(
        { error: adminCheck.error || 'Hanya Admin yang dapat menghapus payment.' },
        { status: adminCheck.status ?? 403 }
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

    const result = await deletePayment(id);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/payments DELETE]', error);
    return NextResponse.json(
      { error: 'Gagal menghapus data pembayaran.' },
      { status: 500 }
    );
  }
}
