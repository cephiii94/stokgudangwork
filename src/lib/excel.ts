import * as XLSX from 'xlsx';
import type {
  CanvasserProductGroup,
  DetectedExcelCategory,
  ExcelUploadFile,
  GudangItem,
  PaymentRecord,
  StockOpnameRecord,
  SyncCanvasserRawItem,
  SyncOpnameRawItem,
  SyncPayload,
  SyncPaymentRawItem,
} from '@/types/stock';
import {
  formatIndonesianDate,
  normalizeSlug,
  normalizeText,
} from '@/lib/utils';

export type ExcelParseTarget =
  | 'auto'
  | 'payment'
  | 'stok'
  | 'gudang'
  | 'canvasser'
  | 'opname';

const KNOWN_HEADER_TOKENS = new Set([
  'no',
  'nomor',
  'lastupdate',
  'tanggal',
  'tgl',
  'date',
  'spv',
  'supervisor',
  'canvasserid',
  'canvassername',
  'canvasser',
  'productid',
  'productname',
  'produk',
  'namaproduk',
  'nama',
  'totalproduct',
  'totalpayment',
  'nominal',
  'stok',
  'stock',
  'provider',
  'jenis',
  'tipe',
  'sn',
  'msisdn',
  'serialnumber',
  'sistem',
  'fisik',
  'lokasi',
  'kode',
]);

function normalizeHeaderToken(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '');
}

export function detectCategoryFromFileName(
  fileName: string
): { target: ExcelParseTarget; label: string } | null {
  const base = fileName.trim().toLowerCase();
  if (/^(pay[-_\s.]|payment[-_\s.]|payment\.)/.test(base)) {
    return { target: 'payment', label: 'Prefix nama file (pay-...)' };
  }
  if (/^(so[-_\s.]|opname[-_\s.]|rekap[-_\s]?so)/.test(base)) {
    return { target: 'opname', label: 'Prefix nama file (so-...)' };
  }
  if (/^(stok[-_\s.]|stock[-_\s.]|gudang[-_\s.])/.test(base)) {
    return { target: 'stok', label: 'Prefix nama file (stok-...)' };
  }
  if (/^(canvasser[-_\s.]|cvs[-_\s.]|sn[-_\s.])/.test(base)) {
    return { target: 'canvasser', label: 'Prefix nama file (canvasser-...)' };
  }
  return null;
}

function extractSheetRowsWithSmartHeader(
  ws: XLSX.WorkSheet
): Record<string, unknown>[] {
  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
  });
  if (matrix.length === 0) return [];

  // Cari baris header terbaik dalam 10 baris pertama (aman jika ada judul/baris kosong di atas tabel)
  let headerRowIdx = 0;
  let bestScore = -1;
  const maxScan = Math.min(10, matrix.length);

  for (let i = 0; i < maxScan; i++) {
    const row = matrix[i];
    if (!Array.isArray(row)) continue;
    let score = 0;
    for (const cell of row) {
      const token = normalizeHeaderToken(cell);
      if (token && KNOWN_HEADER_TOKENS.has(token)) {
        score++;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      headerRowIdx = i;
    }
  }

  // Jika baris pertama sudah standar atau tidak ditemukan skor lebih baik
  if (bestScore <= 0) {
    return XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: '',
    });
  }

  const headerCells = (matrix[headerRowIdx] ?? []).map((cell, idx) => {
    const label = String(cell ?? '').trim();
    return label || `__col_${idx}`;
  });

  const rows: Record<string, unknown>[] = [];
  for (let r = headerRowIdx + 1; r < matrix.length; r++) {
    const rawRow = matrix[r];
    if (!Array.isArray(rawRow)) continue;
    const hasContent = rawRow.some(
      (v) => v !== '' && v !== null && v !== undefined
    );
    if (!hasContent) continue;

    const obj: Record<string, unknown> = {};
    for (let c = 0; c < headerCells.length; c++) {
      obj[headerCells[c]] = rawRow[c] ?? '';
    }
    rows.push(obj);
  }

  return rows;
}

function formatIsoToDmy(isoDate: string): string {
  const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return isoDate;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function exportGudangToExcel(items: GudangItem[]) {
  const rows = items.map((item, idx) => ({
    No: idx + 1,
    'Nama Produk': item.nama,
    Provider: item.provider.toUpperCase(),
    Jenis: item.jenis.replace(/-/g, ' '),
    Tipe: item.tipe,
    Stok: item.stok,
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Gudang');
  XLSX.writeFile(
    wb,
    `stok-gudang-ppu-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function exportCanvasserToExcel(groups: CanvasserProductGroup[]) {
  const rows = groups.map((g, idx) => {
    const alokasi = g.items.filter((i) => i.status === 'Alokasi').length;
    const sellIn = g.items.filter((i) => i.status === 'Sell In').length;
    return {
      No: idx + 1,
      Canvasser: g.canvasser,
      'Nama Produk': g.nama,
      Provider: g.provider.toUpperCase(),
      Jenis: g.jenis.replace(/-/g, ' '),
      Tipe: g.tipe,
      Alokasi: alokasi,
      'Sell In': sellIn,
    };
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Canvasser');
  XLSX.writeFile(
    wb,
    `stok-canvasser-ppu-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export const DEFAULT_APP_ORIGIN = 'https://stokppu.vercel.app';

export function resolveAppOrigin(overrideOrigin?: string): string {
  if (overrideOrigin && /^https?:\/\//i.test(overrideOrigin.trim())) {
    return overrideOrigin.trim().replace(/\/$/, '');
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/$/, '');
  }
  return DEFAULT_APP_ORIGIN;
}

export function buildPaymentReceiptOnlineUrl(
  paymentId: string,
  origin?: string
): string {
  const base = resolveAppOrigin(origin);
  return `${base}/api/payments/resi/${encodeURIComponent(paymentId)}`;
}

export interface PaymentExcelExportOptions {
  /** Base URL aplikasi untuk kolom link online (default: origin browser / https://stokppu.vercel.app) */
  appOrigin?: string;
  /** Peta resiKey -> path relatif file bukti di dalam arsip ZIP (jika disediakan, kolom Bukti Lokal ditambahkan) */
  localReceiptPathByResiKey?: Record<string, string>;
  /** Set resiKey yang gagal diunduh saat pembuatan arsip ZIP */
  failedResiKeys?: Set<string>;
  /** Suffix opsional pada nama file hasil export (misal: "2026-12" atau "SPV_A") */
  filenameSuffix?: string;
  /** Jika true, kolom kosong diekspor sebagai string kosong (bukan "-") agar aman untuk edit & upload ulang (rewrite) */
  preserveEmptyForReimport?: boolean;
}

function sanitizeExportSlug(raw: string | undefined): string {
  if (!raw) return '';
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
}

function buildPaymentWorksheet(
  records: PaymentRecord[],
  options?: PaymentExcelExportOptions
): XLSX.WorkSheet {
  const origin = resolveAppOrigin(options?.appOrigin);
  const localMap = options?.localReceiptPathByResiKey;
  const failedKeys = options?.failedResiKeys;
  const includeLocalCol = Boolean(localMap);
  const emptyVal = options?.preserveEmptyForReimport ? '' : '-';

  const rows = records.map((r, idx) => {
    const hasResi = Boolean(r.resiKey);
    const onlineUrl = hasResi
      ? buildPaymentReceiptOnlineUrl(r.id, origin)
      : emptyVal;
    const localPath = hasResi && r.resiKey ? localMap?.[r.resiKey] : undefined;
    const isFailedLocal = Boolean(
      hasResi && r.resiKey && failedKeys?.has(r.resiKey)
    );

    const baseRow: Record<string, string | number> = {
      No: r.rowNo ?? idx + 1,
      'Last Update': formatIsoToDmy(r.date),
      SPV: r.spv || emptyVal,
      'Canvasser ID': r.canvasserId || emptyVal,
      'Canvasser Name': r.canvasserName,
      'Product ID': r.productId || emptyVal,
      'Product Name': r.productName || emptyVal,
      'Total Product': r.totalProduct,
      'Total Payment': r.nominal,
      'Status Resi': r.status === 'sudah_upload' ? 'Sudah Upload' : 'Belum Upload',
      'Nama Pengirim': r.senderName || emptyVal,
      'Tanggal Transfer': r.transferDate
        ? formatIsoToDmy(r.transferDate)
        : emptyVal,
      'File Resi': r.resiFilename || emptyVal,
    };

    if (includeLocalCol) {
      baseRow['Bukti Lokal (Arsip)'] = !hasResi
        ? '-'
        : localPath
        ? `Buka Bukti (${r.resiFilename || 'File'})`
        : isFailedLocal
        ? 'Gagal unduh (gunakan Link Online)'
        : '-';
      baseRow['Link Online'] = onlineUrl;
    } else {
      baseRow['Link Bukti Payment'] = onlineUrl;
    }

    baseRow['Catatan'] = r.catatan || '';
    return baseRow;
  });

  const ws = XLSX.utils.json_to_sheet(rows);

  // Pasang native OOXML hyperlink pada kolom bukti agar langsung bisa diklik di Excel / Google Sheets
  const headers =
    rows.length > 0 ? Object.keys(rows[0]) : [];
  const localColIdx = includeLocalCol
    ? headers.indexOf('Bukti Lokal (Arsip)')
    : -1;
  const onlineColIdx = headers.indexOf(
    includeLocalCol ? 'Link Online' : 'Link Bukti Payment'
  );

  records.forEach((r, idx) => {
    const rowIdx = idx + 1; // Baris 0 adalah header
    if (!r.resiKey) return;

    if (localColIdx >= 0 && localMap?.[r.resiKey]) {
      const localPath = localMap[r.resiKey];
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: localColIdx });
      if (ws[addr]) {
        ws[addr].l = {
          Target: localPath,
          Tooltip: `Buka bukti lokal: ${localPath} (Extract ZIP terlebih dahulu)`,
        };
      }
    }

    if (onlineColIdx >= 0) {
      const url = buildPaymentReceiptOnlineUrl(r.id, origin);
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: onlineColIdx });
      if (ws[addr]) {
        ws[addr].l = {
          Target: url,
          Tooltip:
            'Klik untuk membuka bukti payment di stokppu.vercel.app (memerlukan login)',
        };
      }
    }
  });

  ws['!cols'] = includeLocalCol
    ? [
        { wch: 6 }, // No
        { wch: 13 }, // Last Update
        { wch: 22 }, // SPV
        { wch: 15 }, // Canvasser ID
        { wch: 24 }, // Canvasser Name
        { wch: 14 }, // Product ID
        { wch: 28 }, // Product Name
        { wch: 14 }, // Total Product
        { wch: 16 }, // Total Payment
        { wch: 15 }, // Status Resi
        { wch: 22 }, // Nama Pengirim
        { wch: 16 }, // Tanggal Transfer
        { wch: 36 }, // File Resi
        { wch: 38 }, // Bukti Lokal (Arsip)
        { wch: 52 }, // Link Online
        { wch: 28 }, // Catatan
      ]
    : [
        { wch: 6 }, // No
        { wch: 13 }, // Last Update
        { wch: 22 }, // SPV
        { wch: 15 }, // Canvasser ID
        { wch: 24 }, // Canvasser Name
        { wch: 14 }, // Product ID
        { wch: 28 }, // Product Name
        { wch: 14 }, // Total Product
        { wch: 16 }, // Total Payment
        { wch: 15 }, // Status Resi
        { wch: 22 }, // Nama Pengirim
        { wch: 16 }, // Tanggal Transfer
        { wch: 36 }, // File Resi
        { wch: 54 }, // Link Bukti Payment
        { wch: 28 }, // Catatan
      ];

  return ws;
}

export function buildPaymentsWorkbookBytes(
  records: PaymentRecord[],
  options?: PaymentExcelExportOptions
): Uint8Array {
  const wb = XLSX.utils.book_new();
  const ws = buildPaymentWorksheet(records, options);
  XLSX.utils.book_append_sheet(wb, ws, 'Payment');
  const out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
  return new Uint8Array(out);
}

export function exportPaymentsToExcel(
  records: PaymentRecord[],
  options?: PaymentExcelExportOptions
) {
  const wb = XLSX.utils.book_new();
  const ws = buildPaymentWorksheet(records, options);
  XLSX.utils.book_append_sheet(wb, ws, 'Payment');
  const suffix = sanitizeExportSlug(options?.filenameSuffix);
  const datePart = new Date().toISOString().slice(0, 10);
  const filename = suffix
    ? `data-payment-ppu-${suffix}-${datePart}.xlsx`
    : `data-payment-ppu-${datePart}.xlsx`;
  XLSX.writeFile(wb, filename);
}

export function exportOpnameToExcel(records: StockOpnameRecord[]) {
  const summaryRows = records.map((r) => {
    const totalSistem = r.items.reduce((s, i) => s + i.system, 0);
    const totalFisik = r.items.reduce((s, i) => s + i.physical, 0);
    return {
      Kode: r.kode,
      Tanggal: r.date,
      Lokasi: r.location,
      'Jumlah Item': r.items.length,
      'Total Sistem': totalSistem,
      'Total Fisik': totalFisik,
      Selisih: totalFisik - totalSistem,
      Status: r.status === 'valid' ? 'Valid' : 'Perlu Cek',
    };
  });

  const detailRows = records.flatMap((r) =>
    r.items.map((item) => ({
      Kode: r.kode,
      Tanggal: r.date,
      Lokasi: r.location,
      Produk: item.name,
      Sistem: item.system,
      Fisik: item.physical,
      Selisih: item.physical - item.system,
      Keterangan: item.note || '-',
    }))
  );

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(summaryRows),
    'Ringkasan SO'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(detailRows),
    'Detail Item SO'
  );
  XLSX.writeFile(
    wb,
    `rekap-stock-opname-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export function exportAllDataToExcel(data: {
  payments: PaymentRecord[];
  gudang: GudangItem[];
  canvasserProducts: CanvasserProductGroup[];
  opnames: StockOpnameRecord[];
}) {
  const wb = XLSX.utils.book_new();

  const origin = resolveAppOrigin();
  const paymentWs =
    data.payments.length > 0
      ? buildPaymentWorksheet(data.payments, { appOrigin: origin })
      : XLSX.utils.json_to_sheet([
          {
            No: 1,
            'Last Update': '28/11/2026',
            SPV: '',
            'Canvasser ID': '',
            'Canvasser Name': '',
            'Product ID': '',
            'Product Name': '',
            'Total Product': 0,
            'Total Payment': 0,
            'Status Resi': 'Belum Upload',
            'Nama Pengirim': '',
            'Tanggal Transfer': '',
            'File Resi': '',
            'Link Bukti Payment': '',
            Catatan: '',
          },
        ]);

  const gudangRows = data.gudang.map((g, idx) => ({
    No: idx + 1,
    nama: g.nama,
    provider: g.provider,
    jenis: g.jenis,
    tipe: g.tipe,
    stok: g.stok,
  }));

  const canvasserRows = data.canvasserProducts.flatMap((group) =>
    group.items.map((sn) => ({
      canvasser: group.canvasser,
      nama: group.nama,
      provider: group.provider,
      jenis: group.jenis,
      tipe: group.tipe,
      sn: sn.id,
      status: sn.status,
      alokasi: sn.alokasiAwal || '',
    }))
  );

  const opnameRows = data.opnames.flatMap((r) =>
    r.items.map((item) => ({
      Kode: r.kode,
      Tanggal: r.date,
      Lokasi: r.location,
      Produk: item.name,
      Sistem: item.system,
      Fisik: item.physical,
      Keterangan: item.note || '',
    }))
  );

  XLSX.utils.book_append_sheet(wb, paymentWs, 'Payment');
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      gudangRows.length > 0
        ? gudangRows
        : [{ No: 1, nama: '', provider: '', jenis: '', tipe: '', stok: 0 }]
    ),
    'Gudang'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      canvasserRows.length > 0
        ? canvasserRows
        : [
            {
              canvasser: '',
              nama: '',
              provider: '',
              jenis: '',
              tipe: '',
              sn: '',
              status: 'Alokasi',
            },
          ]
    ),
    'Canvasser'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      opnameRows.length > 0
        ? opnameRows
        : [
            {
              Kode: '',
              Tanggal: '',
              Lokasi: 'Gudang',
              Produk: '',
              Sistem: 0,
              Fisik: 0,
              Keterangan: '',
            },
          ]
    ),
    'Rekap SO'
  );

  XLSX.writeFile(
    wb,
    `master-data-ppu-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

/**
 * Export 1 file Excel Root menggunakan nama file aslinya agar praktis diedit di Excel
 * lalu di-upload ulang (otomatis memicu Mode REWRITE dengan bukti resi tetap aman).
 */
export function exportExcelRootFile(params: {
  file: ExcelUploadFile;
  payments: PaymentRecord[];
  gudang: GudangItem[];
  canvasserProducts: CanvasserProductGroup[];
  opnames: StockOpnameRecord[];
  appOrigin?: string;
}): { exportedFileName: string; sheets: string[]; totalRows: number } {
  const { file } = params;
  const origin = resolveAppOrigin(params.appOrigin);
  const wb = XLSX.utils.book_new();
  const sheets: string[] = [];
  let totalRows = 0;

  const filePayments = params.payments
    .filter((p) => p.sourceFileId === file.id)
    .sort((a, b) => {
      const noA = a.rowNo ?? 999999;
      const noB = b.rowNo ?? 999999;
      if (noA !== noB) return noA - noB;
      return a.date.localeCompare(b.date);
    });

  const includePayments =
    filePayments.length > 0 ||
    file.paymentsCount > 0 ||
    /payment/i.test(file.detectedSheets);

  if (includePayments) {
    const paymentWs =
      filePayments.length > 0
        ? buildPaymentWorksheet(filePayments, {
            appOrigin: origin,
            preserveEmptyForReimport: true,
          })
        : XLSX.utils.json_to_sheet([
            {
              No: 1,
              'Last Update': formatIsoToDmy(
                new Date().toISOString().slice(0, 10)
              ),
              SPV: '',
              'Canvasser ID': '',
              'Canvasser Name': '',
              'Product ID': '',
              'Product Name': '',
              'Total Product': 0,
              'Total Payment': 0,
              Catatan: '',
            },
          ]);
    XLSX.utils.book_append_sheet(wb, paymentWs, 'Payment');
    sheets.push('Payment');
    totalRows += filePayments.length;
  }

  if (file.gudangCount > 0 && params.gudang.length > 0) {
    const gudangRows = params.gudang.map((g, idx) => ({
      No: idx + 1,
      nama: g.nama,
      provider: g.provider,
      jenis: g.jenis,
      tipe: g.tipe,
      stok: g.stok,
    }));
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(gudangRows),
      'Gudang'
    );
    sheets.push('Gudang');
    totalRows += gudangRows.length;
  }

  if (file.canvasserItemsCount > 0 && params.canvasserProducts.length > 0) {
    const canvasserRows = params.canvasserProducts.flatMap((group) =>
      group.items.map((sn) => ({
        canvasser: group.canvasser,
        nama: group.nama,
        provider: group.provider,
        jenis: group.jenis,
        tipe: group.tipe,
        sn: sn.id,
        status: sn.status,
        alokasi: sn.alokasiAwal || '',
      }))
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(canvasserRows),
      'Canvasser'
    );
    sheets.push('Canvasser');
    totalRows += canvasserRows.length;
  }

  if (file.opnameCount > 0 && params.opnames.length > 0) {
    const opnameRows = params.opnames.flatMap((r) =>
      r.items.map((item) => ({
        Kode: r.kode,
        Tanggal: r.date,
        Lokasi: r.location,
        Produk: item.name,
        Sistem: item.system,
        Fisik: item.physical,
        Keterangan: item.note || '',
      }))
    );
    XLSX.utils.book_append_sheet(
      wb,
      XLSX.utils.json_to_sheet(opnameRows),
      'Rekap SO'
    );
    sheets.push('Rekap SO');
    totalRows += opnameRows.length;
  }

  // Fallback jika file belum punya baris sama sekali
  if (sheets.length === 0) {
    const emptyWs = XLSX.utils.json_to_sheet([
      {
        No: 1,
        'Last Update': formatIsoToDmy(new Date().toISOString().slice(0, 10)),
        SPV: '',
        'Canvasser ID': '',
        'Canvasser Name': '',
        'Product ID': '',
        'Product Name': '',
        'Total Product': 0,
        'Total Payment': 0,
        Catatan: '',
      },
    ]);
    XLSX.utils.book_append_sheet(wb, emptyWs, 'Payment');
    sheets.push('Payment');
  }

  const rawName = (file.fileName || 'file-excel-root.xlsx')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '_');
  const lower = rawName.toLowerCase();

  let exportedFileName = rawName;
  let bookType: XLSX.BookType = 'xlsx';

  if (lower.endsWith('.csv') && sheets.length === 1) {
    bookType = 'csv';
  } else if (lower.endsWith('.xls')) {
    bookType = 'biff8';
  } else if (lower.endsWith('.xlsx')) {
    bookType = 'xlsx';
  } else {
    exportedFileName = `${rawName.replace(/\.csv$/i, '')}.xlsx`;
    bookType = 'xlsx';
  }

  XLSX.writeFile(wb, exportedFileName, { bookType });
  return { exportedFileName, sheets, totalRows };
}

function getRawField(row: Record<string, unknown>, keys: string[]): unknown {
  for (const [k, v] of Object.entries(row)) {
    const cleanKey = k.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (keys.includes(cleanKey) && v !== undefined && v !== null && v !== '') {
      return v;
    }
  }
  return undefined;
}

function getField(row: Record<string, unknown>, keys: string[]): string {
  const raw = getRawField(row, keys);
  if (raw === undefined || raw === null) return '';
  return String(raw).trim();
}

export function parseIndonesianNumber(val: unknown): number {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? Math.round(val) : 0;
  }
  const raw = String(val ?? '').trim();
  if (!raw) return 0;

  // Hilangkan prefix mata uang & spasi (misal "Rp 30.000", "IDR 200,000")
  let cleaned = raw.replace(/rp\.?|idr|\s+/gi, '');

  // Format angka Indonesia dengan titik ribuan: "30.000", "1.250.000"
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(cleaned)) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(cleaned)) {
    // Format angka US dengan koma ribuan: "30,000", "1,250,000.00"
    cleaned = cleaned.replace(/,/g, '');
  } else if (/^\d+\.\d{3}$/.test(cleaned)) {
    // Kasus spesifik seperti "30.000" atau "200.000"
    cleaned = cleaned.replace(/\./g, '');
  } else {
    cleaned = cleaned.replace(/[^\d.-]/g, '');
  }

  const parsed = Number(cleaned);
  return Number.isFinite(parsed) ? Math.round(parsed) : 0;
}

export function parseExcelDateToIso(val: unknown): string {
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    const y = val.getFullYear();
    const m = String(val.getMonth() + 1).padStart(2, '0');
    const d = String(val.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  if (typeof val === 'number' && Number.isFinite(val) && val > 20000) {
    const parsed = XLSX.SSF.parse_date_code(val);
    if (parsed && parsed.y && parsed.m && parsed.d) {
      return `${String(parsed.y).padStart(4, '0')}-${String(parsed.m).padStart(
        2,
        '0'
      )}-${String(parsed.d).padStart(2, '0')}`;
    }
  }

  const str = String(val ?? '').trim();
  if (!str) return new Date().toISOString().slice(0, 10);

  // Format YYYY-MM-DD atau YYYY/MM/DD
  const isoMatch = str.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2].padStart(2, '0')}-${isoMatch[3].padStart(
      2,
      '0'
    )}`;
  }

  // Format DD/MM/YYYY atau DD-MM-YYYY (sesuai contoh Excel: 28/11/2026)
  const dmyMatch = str.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = dmyMatch[3];
    // Handle jika input ternyata MM/DD/YYYY (bulan > 12)
    if (month > 12 && day <= 12) {
      return `${year}-${String(day).padStart(2, '0')}-${String(month).padStart(
        2,
        '0'
      )}`;
    }
    return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(
      2,
      '0'
    )}`;
  }

  const parsedDate = new Date(str);
  if (!Number.isNaN(parsedDate.getTime())) {
    return parsedDate.toISOString().slice(0, 10);
  }

  return new Date().toISOString().slice(0, 10);
}

export async function parseExcelOrCsvFile(
  file: File,
  targetHint: ExcelParseTarget = 'auto'
): Promise<SyncPayload> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });

  const fileNameHint =
    targetHint === 'auto' ? detectCategoryFromFileName(file.name) : null;
  const effectiveTarget: ExcelParseTarget =
    targetHint !== 'auto' ? targetHint : fileNameHint?.target ?? 'auto';

  const gudang: GudangItem[] = [];
  const canvasserItems: SyncCanvasserRawItem[] = [];
  const payments: SyncPaymentRawItem[] = [];
  const opnameItems: SyncOpnameRawItem[] = [];
  const detectedSheets: string[] = [];
  const warnings: string[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = extractSheetRowsWithSmartHeader(ws);
    if (rows.length === 0) continue;

    const lowerSheet = sheetName.toLowerCase();
    const firstKeys = Object.keys(rows[0]).map((k) => normalizeHeaderToken(k));

    const headerLooksLikePayment =
      firstKeys.includes('totalpayment') ||
      firstKeys.includes('canvasserid') ||
      firstKeys.includes('totalproduct') ||
      (firstKeys.includes('canvassername') && firstKeys.includes('productname')) ||
      (firstKeys.includes('spv') && firstKeys.includes('canvassername'));

    const headerLooksLikeOpname =
      firstKeys.includes('sistem') && firstKeys.includes('fisik');

    const headerLooksLikeCanvasser =
      firstKeys.includes('sn') ||
      firstKeys.includes('msisdn') ||
      firstKeys.includes('serialnumber') ||
      firstKeys.includes('noseri');

    const looksLikePayment =
      effectiveTarget === 'payment' ||
      (effectiveTarget === 'auto' &&
        (lowerSheet.includes('payment') ||
          lowerSheet.includes('bayar') ||
          lowerSheet.includes('setoran') ||
          headerLooksLikePayment));

    const looksLikeOpname =
      !looksLikePayment &&
      (effectiveTarget === 'opname' ||
        (effectiveTarget === 'auto' &&
          (lowerSheet.includes('opname') ||
            lowerSheet.includes('rekap') ||
            headerLooksLikeOpname)));

    const looksLikeCanvasser =
      !looksLikePayment &&
      !looksLikeOpname &&
      (effectiveTarget === 'canvasser' ||
        ((effectiveTarget === 'auto' || effectiveTarget === 'stok') &&
          (lowerSheet.includes('canvasser') || headerLooksLikeCanvasser)));

    if (looksLikePayment) {
      detectedSheets.push(`${sheetName} (Payment)`);
      let skipped = 0;
      rows.forEach((row, idx) => {
        const spv = getField(row, [
          'spv',
          'supervisor',
          'namaspv',
          'spvname',
        ])
          .replace(/\s+/g, ' ')
          .trim();
        const canvasserName = getField(row, [
          'canvassername',
          'namacanvasser',
          'canvasser',
          'sales',
          'pembayar',
        ]);
        const canvasserId = getField(row, [
          'canvasserid',
          'idcanvasser',
          'kodecanvasser',
        ]);
        const productId = getField(row, [
          'productid',
          'idproduk',
          'kodeproduk',
        ]);
        const productName = getField(row, [
          'productname',
          'namaproduk',
          'produk',
          'product',
        ]);
        const rawNo = getRawField(row, ['no', 'nomor']);
        const rawDate = getRawField(row, [
          'lastupdate',
          'tanggal',
          'tgl',
          'date',
        ]);
        const rawTotalProduct = getRawField(row, [
          'totalproduct',
          'totalproduk',
          'qty',
          'jumlahproduk',
          'jumlah',
        ]);
        const rawTotalPayment = getRawField(row, [
          'totalpayment',
          'nominal',
          'totalbayar',
          'payment',
          'total',
        ]);

        if (!canvasserName && !canvasserId) {
          skipped++;
          return;
        }

        const parsedNo =
          rawNo !== undefined ? parseIndonesianNumber(rawNo) : idx + 1;

        payments.push({
          rowNo: parsedNo > 0 ? parsedNo : idx + 1,
          date: parseExcelDateToIso(rawDate),
          spv,
          canvasserId,
          canvasserName: canvasserName || canvasserId,
          productId,
          productName,
          totalProduct: Math.max(0, parseIndonesianNumber(rawTotalProduct)),
          nominal: Math.max(0, parseIndonesianNumber(rawTotalPayment)),
          metode: getField(row, ['metode', 'method']) || 'Transfer Bank',
          catatan: getField(row, ['catatan', 'keterangan', 'note']) || '',
        });
      });

      if (skipped > 0) {
        warnings.push(
          `Sheet "${sheetName}": ${skipped} baris kosong/tanpa Canvasser dilewati.`
        );
      }
    } else if (looksLikeOpname) {
      detectedSheets.push(`${sheetName} (Rekap SO)`);
      let skipped = 0;
      for (const row of rows) {
        const productName = getField(row, [
          'produk',
          'namaproduk',
          'product',
          'productname',
          'nama',
        ]);
        const location = getField(row, ['lokasi', 'location', 'canvasser']);
        if (!productName || !location) {
          skipped++;
          continue;
        }
        opnameItems.push({
          kode: getField(row, ['kode', 'kodeso', 'code']) || undefined,
          date: parseExcelDateToIso(
            getRawField(row, ['tanggal', 'tgl', 'date', 'lastupdate'])
          ),
          location,
          productName,
          system: Math.max(
            0,
            parseIndonesianNumber(
              getRawField(row, ['sistem', 'system', 'stoksistem'])
            )
          ),
          physical: Math.max(
            0,
            parseIndonesianNumber(
              getRawField(row, ['fisik', 'physical', 'stokfisik'])
            )
          ),
          note: getField(row, ['keterangan', 'note', 'catatan']),
        });
      }
      if (skipped > 0) {
        warnings.push(
          `Sheet "${sheetName}": ${skipped} baris SO tanpa Lokasi/Produk dilewati.`
        );
      }
    } else if (looksLikeCanvasser) {
      detectedSheets.push(`${sheetName} (SN Canvasser)`);
      for (const row of rows) {
        const canvasser = getField(row, [
          'canvasser',
          'canvassername',
          'sales',
          'namacanvasser',
        ]);
        const nama = getField(row, [
          'nama',
          'namaproduk',
          'produk',
          'product',
          'productname',
        ]);
        const sn = getField(row, ['sn', 'msisdn', 'serialnumber', 'noseri']);
        if (!canvasser || !nama || !sn) continue;
        canvasserItems.push({
          canvasser,
          nama,
          provider: normalizeText(getField(row, ['provider', 'operator'])),
          jenis: normalizeSlug(getField(row, ['jenis', 'kategori'])),
          tipe: normalizeText(getField(row, ['tipe', 'type'])),
          sn,
          status: getField(row, ['status']) || 'Alokasi',
          alokasi: getField(row, ['alokasi', 'alokasiawal']) || undefined,
        });
      }
    } else {
      detectedSheets.push(`${sheetName} (Stok Gudang)`);
      for (const row of rows) {
        const nama = getField(row, [
          'nama',
          'namaproduk',
          'produk',
          'product',
          'productname',
        ]);
        if (!nama) continue;
        const rawStok = getRawField(row, ['stok', 'stock', 'qty', 'jumlah']);
        gudang.push({
          nama,
          provider: normalizeText(getField(row, ['provider', 'operator'])),
          jenis: normalizeSlug(getField(row, ['jenis', 'kategori'])),
          tipe: normalizeText(getField(row, ['tipe', 'type'])),
          stok: Math.max(0, parseIndonesianNumber(rawStok)),
        });
      }
    }
  }

  const activeModules = [
    payments.length > 0 ? 'payment' : null,
    gudang.length > 0 ? 'gudang' : null,
    canvasserItems.length > 0 ? 'canvasser' : null,
    opnameItems.length > 0 ? 'opname' : null,
  ].filter(Boolean);

  let detectedCategory: DetectedExcelCategory = 'master';
  if (activeModules.length === 1) {
    if (activeModules[0] === 'payment') detectedCategory = 'payment';
    else if (activeModules[0] === 'opname') detectedCategory = 'opname';
    else if (activeModules[0] === 'canvasser') detectedCategory = 'canvasser';
    else if (activeModules[0] === 'gudang') detectedCategory = 'stok';
  } else if (
    activeModules.length === 2 &&
    gudang.length > 0 &&
    canvasserItems.length > 0 &&
    payments.length === 0 &&
    opnameItems.length === 0
  ) {
    detectedCategory = 'stok';
  }

  const detectionReason = fileNameHint
    ? fileNameHint.label
    : 'Deteksi header kolom cerdas otomatis';

  return {
    source: 'excel_upload',
    lastUpdate: formatIndonesianDate(),
    fileName: file.name,
    fileSize: file.size,
    detectedCategory,
    detectionReason,
    gudang,
    canvasserItems,
    payments,
    opnameItems,
    detectedSheets,
    warnings,
  };
}

export function downloadPaymentExcelTemplate() {
  const wb = XLSX.utils.book_new();
  const paymentSample = [
    {
      No: 1,
      'Last Update': '28/11/2026',
      SPV: 'ARMY ISMAWATI',
      'Canvasser ID': 'FL-26116248',
      'Canvasser Name': 'Titi rina rusdiana',
      'Product ID': '2609002335',
      'Product Name': 'SP Promotor A NEW',
      'Total Product': 2,
      'Total Payment': 30000,
    },
    {
      No: 2,
      'Last Update': '28/11/2026',
      SPV: 'Muhammad Yusuf Abdillah Yahya',
      'Canvasser ID': 'FL-26116243',
      'Canvasser Name': 'Riski ramadani',
      'Product ID': '2609002335',
      'Product Name': 'SP Promotor A NEW',
      'Total Product': 10,
      'Total Payment': 150000,
    },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(paymentSample),
    'Payment'
  );
  XLSX.writeFile(wb, 'template-import-payment-ppu.xlsx');
}

export function downloadExcelTemplate() {
  const wb = XLSX.utils.book_new();
  const paymentSample = [
    {
      No: 1,
      'Last Update': '28/11/2026',
      SPV: 'ARMY ISMAWATI',
      'Canvasser ID': 'FL-26116248',
      'Canvasser Name': 'Titi rina rusdiana',
      'Product ID': '2609002335',
      'Product Name': 'SP Promotor A NEW',
      'Total Product': 2,
      'Total Payment': 30000,
    },
  ];
  const gudangSample = [
    {
      nama: 'SP10K Axis Reguler',
      provider: 'axis',
      jenis: 'kartu-perdana',
      tipe: 'kosongan',
      stok: 150,
    },
    {
      nama: 'Voucher XL 5GB',
      provider: 'xl',
      jenis: 'voucher',
      tipe: 'paket',
      stok: 80,
    },
  ];
  const canvasserSample = [
    {
      canvasser: 'Ali',
      nama: 'SP10K Axis Reguler',
      provider: 'axis',
      jenis: 'kartu-perdana',
      tipe: 'kosongan',
      sn: '6283812345678',
      status: 'Alokasi',
    },
  ];
  const opnameSample = [
    {
      Kode: 'SO-20261128-001',
      Tanggal: '28/11/2026',
      Lokasi: 'Gudang',
      Produk: 'SP10K Axis Reguler',
      Sistem: 150,
      Fisik: 150,
      Keterangan: 'Sesuai',
    },
  ];
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(paymentSample),
    'Payment'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(gudangSample),
    'Gudang'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(canvasserSample),
    'Canvasser'
  );
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(opnameSample),
    'Rekap SO'
  );
  XLSX.writeFile(wb, 'template-master-ppu.xlsx');
}
