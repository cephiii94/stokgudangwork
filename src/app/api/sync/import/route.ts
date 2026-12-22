import { NextRequest, NextResponse } from 'next/server';
import {
  recordSyncLog,
  syncOpnamesFromExcel,
  syncStockToNeon,
} from '@/lib/data/stock-service';
import { syncPaymentsFromExcel } from '@/lib/data/payment-service';
import {
  normalizeFileKey,
  upsertExcelUploadRoot,
} from '@/lib/data/excel-file-service';
import { requireAdminAccess } from '@/lib/auth/server';
import type { SyncMode, SyncPayload } from '@/types/stock';

export const dynamic = 'force-dynamic';

async function authorizeSync(request: NextRequest): Promise<{
  allowed: boolean;
  status?: number;
  error?: string;
  userId?: string | null;
  userName?: string;
}> {
  // 1. Webhook secret untuk Google Apps Script / cron eksternal
  const expectedSecret = process.env.SYNC_API_SECRET;
  const providedSecret = request.headers.get('x-sync-secret');
  if (expectedSecret && providedSecret && providedSecret === expectedSecret) {
    return { allowed: true, userId: null, userName: 'Webhook Sync' };
  }

  // 2. Proteksi Admin untuk UI /admin & /sync
  const adminCheck = await requireAdminAccess();
  if (!adminCheck.allowed) {
    return {
      allowed: false,
      status: adminCheck.status ?? 403,
      error:
        adminCheck.error ||
        'Akses ditolak. Sertakan x-sync-secret yang valid atau login sebagai Admin.',
    };
  }

  return {
    allowed: true,
    userId: adminCheck.user?.id ?? null,
    userName: adminCheck.user?.name || 'Admin',
  };
}

export async function POST(request: NextRequest) {
  try {
    const auth = await authorizeSync(request);
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 401 }
      );
    }

    const payload = (await request.json()) as Partial<SyncPayload>;
    const mode: SyncMode = payload.mode === 'replace' ? 'replace' : 'upsert';

    const gudang = Array.isArray(payload.gudang) ? payload.gudang : [];
    const canvasserItems = Array.isArray(payload.canvasserItems)
      ? payload.canvasserItems
      : [];
    const payments = Array.isArray(payload.payments) ? payload.payments : [];
    const opnameItems = Array.isArray(payload.opnameItems)
      ? payload.opnameItems
      : [];

    if (
      gudang.length === 0 &&
      canvasserItems.length === 0 &&
      payments.length === 0 &&
      opnameItems.length === 0
    ) {
      return NextResponse.json(
        {
          error:
            'Payload kosong. Pastikan kolom Excel sesuai template (Payment, Gudang, Canvasser, atau Rekap SO).',
        },
        { status: 400 }
      );
    }

    const summaryParts: string[] = [];
    let stockResult: Awaited<ReturnType<typeof syncStockToNeon>> | null = null;
    let paymentResult: Awaited<
      ReturnType<typeof syncPaymentsFromExcel>
    > | null = null;
    let opnameResult: Awaited<ReturnType<typeof syncOpnamesFromExcel>> | null =
      null;

    // Jika upload berasal dari file Excel, daftarkan/update sebagai ROOT file terlebih dahulu
    let rootFile: Awaited<ReturnType<typeof upsertExcelUploadRoot>> | null =
      null;
    const cleanFileName = (payload.fileName ?? '').trim();
    if (cleanFileName) {
      rootFile = await upsertExcelUploadRoot({
        fileName: cleanFileName,
        fileSize: payload.fileSize ?? 0,
        detectedSheets: Array.isArray(payload.detectedSheets)
          ? payload.detectedSheets.join(', ')
          : '',
        paymentsCount: payments.length,
        gudangCount: gudang.length,
        canvasserItemsCount: canvasserItems.length,
        opnameCount: opnameItems.length,
        uploadedBy: auth.userName || 'Admin',
      });
    }

    if (gudang.length > 0 || canvasserItems.length > 0) {
      stockResult = await syncStockToNeon({
        source: payload.source || 'excel_upload',
        mode,
        lastUpdate: payload.lastUpdate,
        fileName: cleanFileName,
        fileSize: payload.fileSize,
        detectedSheets: payload.detectedSheets,
        gudang,
        canvasserItems,
        skipLog: true,
      });
      summaryParts.push(
        `${stockResult.gudangCount} produk gudang & ${stockResult.canvasserItemsCount} SN`
      );
    }

    if (payments.length > 0) {
      paymentResult = await syncPaymentsFromExcel(payments, {
        mode,
        lastUpdate: payload.lastUpdate,
        sourceFileId: rootFile?.file.id ?? null,
        sourceFileName: rootFile?.file.fileName ?? cleanFileName,
        sourceFileKey: cleanFileName
          ? normalizeFileKey(cleanFileName)
          : undefined,
        createdById: auth.userId ?? null,
        createdByName: auth.userName || 'Admin',
      });
      const matchNote =
        paymentResult.matchedPreUploadsCount > 0
          ? `, ${paymentResult.matchedPreUploadsCount} bukti upload otomatis match (${paymentResult.matchedPaymentRowsCount} baris)`
          : '';
      summaryParts.push(
        `${paymentResult.totalProcessed} payment (${paymentResult.insertedCount} baru, ${paymentResult.updatedCount} update${
          paymentResult.removedCount > 0
            ? `, ${paymentResult.removedCount} dihapus`
            : ''
        }${matchNote})`
      );
    }

    if (opnameItems.length > 0) {
      opnameResult = await syncOpnamesFromExcel(opnameItems, {
        mode,
        createdById: auth.userId ?? null,
        createdByName: auth.userName || 'Admin',
      });
      summaryParts.push(
        `${opnameResult.opnameCount} dokumen SO (${opnameResult.itemCount} item)`
      );
    }

    const actionLabel = rootFile?.isRewrite
      ? `Rewrite file "${rootFile.file.fileName}" berhasil`
      : rootFile
      ? `Upload file "${rootFile.file.fileName}" berhasil`
      : 'Sinkronisasi berhasil';
    const message = `${actionLabel}: ${summaryParts.join(' • ')}.`;

    await recordSyncLog({
      source: payload.source || 'excel_upload',
      fileName: cleanFileName,
      fileSize: payload.fileSize || 0,
      syncMode: rootFile?.isRewrite ? 'rewrite' : mode,
      detectedSheets: Array.isArray(payload.detectedSheets)
        ? payload.detectedSheets.join(', ')
        : '',
      lastUpdateLabel: payload.lastUpdate || null,
      gudangCount: stockResult?.gudangCount ?? 0,
      canvasserItemsCount: stockResult?.canvasserItemsCount ?? 0,
      paymentsCount: paymentResult?.totalProcessed ?? 0,
      opnameCount: opnameResult?.opnameCount ?? 0,
      uploadedBy: auth.userName || 'Admin',
      status: 'success',
      message,
    });

    return NextResponse.json({
      ok: true,
      mode,
      isRewrite: rootFile?.isRewrite ?? false,
      rootFile: rootFile?.file ?? null,
      stockResult,
      paymentResult,
      opnameResult,
      gudangCount: stockResult?.gudangCount ?? 0,
      canvasserItemsCount: stockResult?.canvasserItemsCount ?? 0,
      paymentsCount: paymentResult?.totalProcessed ?? 0,
      opnameCount: opnameResult?.opnameCount ?? 0,
      message,
    });
  } catch (error) {
    console.error('[API /api/sync/import POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal memproses import data.',
      },
      { status: 500 }
    );
  }
}
