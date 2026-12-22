'use client';

import {
  buildPaymentsWorkbookBytes,
  resolveAppOrigin,
} from '@/lib/excel';
import { buildZipBlob, type ZipEntryInput } from '@/lib/zip-builder';
import type { PaymentReceiptItem, PaymentRecord } from '@/types/stock';

export interface UniqueReceiptExportItem {
  resiKey: string;
  paymentId: string;
  displayFilename: string;
  archivePath: string;
  estimatedSize: number;
  spv: string;
  date: string;
  canvasserName: string;
}

export interface ArchiveExportSummary {
  totalRecords: number;
  recordsWithReceipt: number;
  uniqueReceiptCount: number;
  estimatedBytes: number;
  items: UniqueReceiptExportItem[];
}

export interface ArchiveExportProgress {
  phase: 'downloading' | 'packing' | 'done';
  completed: number;
  total: number;
  downloadedCount: number;
  failedCount: number;
  downloadedBytes: number;
  currentFile: string;
}

export interface ArchiveExportResult {
  zipFilename: string;
  excelFilename: string;
  totalRecords: number;
  uniqueReceiptCount: number;
  downloadedCount: number;
  failedItems: Array<{
    archivePath: string;
    displayFilename: string;
    reason: string;
  }>;
  zipSizeBytes: number;
}

function sanitizeSegment(
  raw: string | null | undefined,
  fallback: string,
  maxLen: number
): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
  if (!cleaned) return fallback;
  return cleaned.slice(0, maxLen);
}

function inferExtension(
  filename: string | null | undefined,
  resiKey: string | null | undefined,
  mimeType: string | null | undefined
): string {
  const extractExt = (val: string | null | undefined) => {
    if (!val) return '';
    const match = val.match(/(\.[a-zA-Z0-9]{2,5})$/);
    return match ? match[1].toLowerCase() : '';
  };

  const fromName = extractExt(filename);
  if (fromName) return fromName;

  const fromKey = extractExt(resiKey);
  if (fromKey) return fromKey;

  switch (mimeType) {
    case 'image/jpeg':
      return '.jpg';
    case 'image/png':
      return '.png';
    case 'image/webp':
      return '.webp';
    case 'application/pdf':
      return '.pdf';
    default:
      return '.jpg';
  }
}

function sanitizeFilenameForArchive(
  rawFilename: string | null | undefined,
  resiKey: string,
  mimeType: string | null | undefined,
  fallbackBase: string
): string {
  const baseOnly = (rawFilename || '')
    .split(/[\\/]/)
    .pop()
    ?.trim() || '';
  const ext = inferExtension(baseOnly, resiKey, mimeType);
  const withoutExt = baseOnly
    ? baseOnly.replace(/\.[a-zA-Z0-9]{2,5}$/, '')
    : fallbackBase;
  const safeBase = sanitizeSegment(withoutExt, fallbackBase, 68);
  return `${safeBase}${ext}`;
}

function sanitizeSlug(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function formatBytesHuman(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function extractRecordReceipts(rec: PaymentRecord): PaymentReceiptItem[] {
  if (rec.receipts && rec.receipts.length > 0) {
    return rec.receipts.filter((item) => Boolean(item.resiKey));
  }
  if (!rec.resiKey) return [];
  return [
    {
      id: rec.id,
      kode: rec.kode,
      senderName: rec.senderName || '',
      transferDate: rec.transferDate || null,
      catatan: rec.catatan || '',
      resiKey: rec.resiKey,
      resiFilename: rec.resiFilename || 'resi',
      resiMimeType: rec.resiMimeType || 'application/octet-stream',
      resiSize: rec.resiSize ?? 0,
      resiStorage: rec.resiStorage === 'local' ? 'local' : 's3',
      createdByName: rec.createdByName || 'Admin',
      createdAt: rec.createdAt,
      updatedAt: rec.updatedAt,
    },
  ];
}

/**
 * Menganalisis daftar payment dan melakukan deduplikasi berdasarkan `resiKey`
 * (mendukung multi-bukti transfer per tagihan sekaligus tetap hemat ruang jika 1 bukti dipakai beberapa baris produk).
 */
export function preparePaymentArchivePlan(
  records: PaymentRecord[]
): ArchiveExportSummary {
  const byResiKey = new Map<string, UniqueReceiptExportItem>();
  const usedArchivePaths = new Set<string>();
  let recordsWithReceipt = 0;

  for (const rec of records) {
    const receiptList = extractRecordReceipts(rec);
    if (receiptList.length === 0) continue;
    recordsWithReceipt++;

    const spvFolder = sanitizeSegment(rec.spv, 'Tanpa_SPV', 34);
    const dateFolder = /^\d{4}-\d{2}-\d{2}/.test(rec.date)
      ? rec.date.slice(0, 10)
      : 'Tanpa_Tanggal';

    for (let i = 0; i < receiptList.length; i++) {
      const receipt = receiptList[i];
      if (!receipt.resiKey || byResiKey.has(receipt.resiKey)) {
        continue;
      }

      const fallbackBase = sanitizeSegment(
        `${rec.canvasserName || 'Canvasser'}_${receipt.kode || rec.kode || 'PAY'}`,
        'bukti',
        48
      );
      const safeFileName = sanitizeFilenameForArchive(
        receipt.resiFilename,
        receipt.resiKey,
        receipt.resiMimeType,
        fallbackBase
      );

      const extMatch = safeFileName.match(/(\.[a-zA-Z0-9]{2,5})$/);
      const ext = extMatch ? extMatch[1] : '';
      const stem = ext ? safeFileName.slice(0, -ext.length) : safeFileName;

      let candidatePath = `bukti-payment/${spvFolder}/${dateFolder}/${safeFileName}`;
      let dupIndex = 2;
      while (usedArchivePaths.has(candidatePath.toLowerCase())) {
        candidatePath = `bukti-payment/${spvFolder}/${dateFolder}/${stem}-${dupIndex}${ext}`;
        dupIndex++;
      }
      usedArchivePaths.add(candidatePath.toLowerCase());

      byResiKey.set(receipt.resiKey, {
        resiKey: receipt.resiKey,
        paymentId: receipt.id,
        displayFilename: receipt.resiFilename || safeFileName,
        archivePath: candidatePath,
        estimatedSize: receipt.resiSize ?? 0,
        spv: rec.spv || '-',
        date: rec.date || '-',
        canvasserName: rec.canvasserName || '-',
      });
    }
  }

  const items = Array.from(byResiKey.values());
  const estimatedBytes = items.reduce(
    (sum, item) => sum + Math.max(0, item.estimatedSize),
    0
  );

  return {
    totalRecords: records.length,
    recordsWithReceipt,
    uniqueReceiptCount: items.length,
    estimatedBytes,
    items,
  };
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  // Tunda revoke agar browser sempat memulai proses download file besar
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function buildReadmeContent(params: {
  excelFilename: string;
  filterLabel?: string;
  totalRecords: number;
  recordsWithReceipt: number;
  uniqueReceiptCount: number;
  downloadedCount: number;
  failedItems: Array<{
    archivePath: string;
    displayFilename: string;
    reason: string;
  }>;
  appOrigin: string;
}): string {
  const lines: string[] = [
    '============================================================',
    'ARSIP EXPORT PAYMENT & BUKTI TRANSFER - STOK GUDANG | PPU',
    '============================================================',
    `Tanggal Export   : ${new Date().toLocaleString('id-ID')}`,
    `Sumber Aplikasi  : ${params.appOrigin}`,
    ...(params.filterLabel ? [`Filter Aktif     : ${params.filterLabel}`] : []),
    `Total Baris Data : ${params.totalRecords}`,
    `Baris Ada Bukti  : ${params.recordsWithReceipt}`,
    `File Bukti Unik  : ${params.downloadedCount} / ${params.uniqueReceiptCount} berhasil diunduh`,
    '',
    'CARA MEMBUKA FILE EXCEL & LINK BUKTI OFFLINE:',
    '1. WAJIB Extract / Unzip seluruh isi arsip .zip ini ke sebuah folder terlebih dahulu',
    '   (Klik kanan file .zip -> "Extract All..." / "Ekstrak di sini").',
    '   Jangan membuka Excel langsung dari dalam jendela preview ZIP.',
    `2. Buka file "${params.excelFilename}" dari folder hasil extract.`,
    '3. Jika Microsoft Excel menampilkan banner kuning "Protected View", klik "Enable Editing".',
    '4. Klik tautan pada kolom "Bukti Lokal (Arsip)" untuk membuka gambar/PDF bukti secara offline.',
    '   (Jika muncul peringatan keamanan standar Microsoft Office untuk file lokal, klik Yes/OK.)',
    '5. Kolom "Link Online" disediakan sebagai cadangan jika file dibuka di Google Sheets / perangkat lain.',
    '',
    'CATATAN:',
    '- Struktur folder bukti di dalam "bukti-payment/" dikelompokkan per SPV / Tanggal.',
    '- Transaksi dengan multi-bukti transfer (split transfer) seluruh filenya ikut dikemas di dalam ZIP',
    '  dan masing-masing memiliki tautan klik-langsung pada sheet "Daftar Bukti" di file Excel.',
    '- Transaksi yang menggunakan 1 bukti transfer secara bersamaan (upload grup) cukup disimpan',
    '  1 file fisik agar ukuran arsip tetap hemat, dan seluruh baris terkait otomatis terhubung ke file tersebut.',
  ];

  if (params.failedItems.length > 0) {
    lines.push(
      '',
      '------------------------------------------------------------',
      `FILE YANG GAGAL DIUNDUH (${params.failedItems.length}):`,
      'Gunakan kolom "Link Online" pada Excel untuk mengakses file berikut:'
    );
    for (const item of params.failedItems) {
      lines.push(`- ${item.displayFilename} (${item.reason})`);
    }
  }

  return `${lines.join('\r\n')}\r\n`;
}

export async function exportPaymentsArchiveZip(
  records: PaymentRecord[],
  options?: {
    filenameSuffix?: string;
    filterLabel?: string;
    concurrency?: number;
    signal?: AbortSignal;
    onProgress?: (progress: ArchiveExportProgress) => void;
  }
): Promise<ArchiveExportResult> {
  const plan = preparePaymentArchivePlan(records);
  const appOrigin = resolveAppOrigin();
  const datePart = new Date().toISOString().slice(0, 10);
  const suffix = sanitizeSlug(options?.filenameSuffix);
  const baseName = suffix
    ? `arsip-payment-ppu-${suffix}-${datePart}`
    : `arsip-payment-ppu-${datePart}`;
  const excelFilename = `${baseName}.xlsx`;
  const zipFilename = `${baseName}.zip`;

  const localPathByResiKey: Record<string, string> = {};
  const failedResiKeys = new Set<string>();
  const failedItems: ArchiveExportResult['failedItems'] = [];
  const receiptZipEntries: ZipEntryInput[] = [];

  const total = plan.items.length;
  let completed = 0;
  let downloadedCount = 0;
  let downloadedBytes = 0;

  const emitProgress = (
    phase: ArchiveExportProgress['phase'],
    currentFile: string
  ) => {
    options?.onProgress?.({
      phase,
      completed,
      total,
      downloadedCount,
      failedCount: failedItems.length,
      downloadedBytes,
      currentFile,
    });
  };

  emitProgress('downloading', total > 0 ? plan.items[0].displayFilename : '');

  const internalAbort = new AbortController();
  const externalSignal = options?.signal;
  const onExternalAbort = () => internalAbort.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      throw new DOMException('Export arsip dibatalkan.', 'AbortError');
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  let authExpiredError: Error | null = null;
  const concurrency = Math.max(1, Math.min(6, options?.concurrency ?? 4));
  let cursor = 0;

  const worker = async () => {
    while (cursor < plan.items.length) {
      if (internalAbort.signal.aborted) {
        return;
      }

      const item = plan.items[cursor++];
      emitProgress('downloading', item.displayFilename);

      try {
        const res = await fetch(
          `/api/payments/resi/${encodeURIComponent(item.paymentId)}?stream=1`,
          {
            method: 'GET',
            cache: 'no-store',
            credentials: 'same-origin',
            signal: internalAbort.signal,
          }
        );

        if (res.status === 401) {
          authExpiredError = new Error(
            'Sesi login berakhir. Silakan login ulang sebelum melakukan export arsip.'
          );
          internalAbort.abort();
          return;
        }

        if (!res.ok) {
          let reason = `HTTP ${res.status}`;
          try {
            const errJson = (await res.json()) as { error?: string };
            if (errJson?.error) reason = errJson.error;
          } catch {
            // ignore non-JSON body
          }
          failedResiKeys.add(item.resiKey);
          failedItems.push({
            archivePath: item.archivePath,
            displayFilename: item.displayFilename,
            reason,
          });
        } else {
          const buffer = await res.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          receiptZipEntries.push({
            path: item.archivePath,
            data: bytes,
          });
          localPathByResiKey[item.resiKey] = item.archivePath;
          downloadedCount++;
          downloadedBytes += bytes.byteLength;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        failedResiKeys.add(item.resiKey);
        failedItems.push({
          archivePath: item.archivePath,
          displayFilename: item.displayFilename,
          reason: err instanceof Error ? err.message : 'Gagal mengunduh file',
        });
      } finally {
        if (!internalAbort.signal.aborted) {
          completed++;
          emitProgress('downloading', item.displayFilename);
        }
      }
    }
  };

  try {
    if (plan.items.length > 0) {
      const workerCount = Math.min(concurrency, plan.items.length);
      await Promise.all(Array.from({ length: workerCount }, () => worker()));
    }
  } finally {
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }

  if (authExpiredError) {
    throw authExpiredError;
  }

  if (externalSignal?.aborted || internalAbort.signal.aborted) {
    throw new DOMException('Export arsip dibatalkan.', 'AbortError');
  }

  emitProgress('packing', excelFilename);

  const excelBytes = buildPaymentsWorkbookBytes(records, {
    appOrigin,
    localReceiptPathByResiKey: localPathByResiKey,
    failedResiKeys,
    filenameSuffix: options?.filenameSuffix,
  });

  const readmeText = buildReadmeContent({
    excelFilename,
    filterLabel: options?.filterLabel,
    totalRecords: plan.totalRecords,
    recordsWithReceipt: plan.recordsWithReceipt,
    uniqueReceiptCount: plan.uniqueReceiptCount,
    downloadedCount,
    failedItems,
    appOrigin,
  });
  const readmeBytes = new TextEncoder().encode(readmeText);

  const allEntries: ZipEntryInput[] = [
    { path: excelFilename, data: excelBytes },
    { path: 'BACA_SAYA.txt', data: readmeBytes },
    ...receiptZipEntries,
  ];

  const zipBlob = buildZipBlob(allEntries);
  triggerBlobDownload(zipBlob, zipFilename);

  emitProgress('done', `${zipFilename} (${formatBytesHuman(zipBlob.size)})`);

  return {
    zipFilename,
    excelFilename,
    totalRecords: plan.totalRecords,
    uniqueReceiptCount: plan.uniqueReceiptCount,
    downloadedCount,
    failedItems,
    zipSizeBytes: zipBlob.size,
  };
}
