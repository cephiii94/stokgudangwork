import * as XLSX from 'xlsx';
import type {
  BatchUserImportItem,
  CanvasserProductGroup,
  DetectedExcelCategory,
  EmployeeImportItem,
  EmployeeRecord,
  ExcelUploadFile,
  GudangItem,
  PaymentReceiptItem,
  PaymentRecord,
  StockOpnameRecord,
  SyncCanvasserRawItem,
  SyncOpnameRawItem,
  SyncPayload,
  SyncPaymentRawItem,
} from '@/types/stock';
import { normalizeAccountUsername } from '@/lib/employee-user-match';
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
  'idkaryawan',
  'nik',
  'namakaryawan',
  'namalengkap',
  'jabatan',
  'posisi',
  'nohp',
  'whatsapp',
  'username',
  'user',
  'password',
  'pasword',
  'pass',
  'sandi',
  'tanggalmasuk',
  'tglmasuk',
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

/**
 * Normalisasi header ZIP / ZIP64 Data Descriptor sebelum dibaca SheetJS (xlsx@0.18.5).
 *
 * File .xlsx hasil ekspor dari beberapa aplikasi (Google Sheets, LibreOffice, ERP/POI, dll.)
 * menulis ZIP64 Data Descriptor (8 byte per field) dengan bit 3 (0x0008) aktif pada Local File Header.
 * Parser ZIP milik xlsx@0.18.5 hanya membaca 4 byte sehingga:
 *   1) Memunculkan error console palsu `Bad uncompressed size: X != 0`
 *   2) Memaksa inflate() melakukan ratusan realloc buffer linear (bisa bikin tab freeze pada sheet besar).
 *
 * Helper ini menyalin ukuran asli & CRC32 dari Central Directory (+ ZIP64 extra field 0x0001 bila ada)
 * ke Local File Header dan membersihkan bit 3, tanpa mengubah offset byte file sedikit pun.
 */
export function normalizeZip64DataDescriptors(
  input: ArrayBuffer | Uint8Array
): Uint8Array {
  const src = input instanceof Uint8Array ? input : new Uint8Array(input);
  // Hanya proses arsip ZIP (signature PK); .xls (OLE2) dan .csv langsung dilewati
  if (src.length < 22 || src[0] !== 0x50 || src[1] !== 0x4b) {
    return src;
  }

  try {
    const view = new DataView(src.buffer, src.byteOffset, src.byteLength);

    // Cari End of Central Directory (EOCD: 0x06054b50) dari akhir file
    const minEocd = Math.max(0, src.length - 65557);
    let eocdPos = -1;
    let fallbackEocdPos = -1;
    for (let i = src.length - 22; i >= minEocd; i--) {
      if (
        src[i] === 0x50 &&
        src[i + 1] === 0x4b &&
        src[i + 2] === 0x05 &&
        src[i + 3] === 0x06
      ) {
        if (fallbackEocdPos === -1) fallbackEocdPos = i;
        const commentLen = view.getUint16(i + 20, true);
        if (i + 22 + commentLen === src.length) {
          eocdPos = i;
          break;
        }
      }
    }
    if (eocdPos === -1) eocdPos = fallbackEocdPos;
    if (eocdPos === -1) return src;

    const entryCount = view.getUint16(eocdPos + 10, true);
    const cdSize = view.getUint32(eocdPos + 12, true);
    const cdOffset = view.getUint32(eocdPos + 16, true);

    if (
      entryCount === 0xffff ||
      cdOffset === 0xffffffff ||
      cdOffset + cdSize > src.length
    ) {
      return src;
    }

    let out: Uint8Array | null = null;
    let outView: DataView | null = null;
    const ensureMutable = (): DataView => {
      if (!out || !outView) {
        out = new Uint8Array(src);
        outView = new DataView(out.buffer, out.byteOffset, out.byteLength);
      }
      return outView;
    };

    let pos = cdOffset;
    const cdEnd = cdOffset + cdSize;
    for (let idx = 0; idx < entryCount && pos + 46 <= cdEnd; idx++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;

      const cdFlags = view.getUint16(pos + 8, true);
      const cdCrc32 = view.getUint32(pos + 16, true);
      const cdCsz = view.getUint32(pos + 20, true);
      const cdUsz = view.getUint32(pos + 24, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const cdLocalOffset = view.getUint32(pos + 42, true);

      const extraStart = pos + 46 + nameLen;
      const nextPos = extraStart + extraLen + commentLen;
      if (nextPos > cdEnd) break;

      let resolvedCsz = cdCsz;
      let resolvedUsz = cdUsz;
      let resolvedLocalOffset = cdLocalOffset;
      let unresolvable64 = false;

      // Jika Central Directory memakai sentinel 0xFFFFFFFF, baca ZIP64 extra field (0x0001)
      if (
        cdUsz === 0xffffffff ||
        cdCsz === 0xffffffff ||
        cdLocalOffset === 0xffffffff
      ) {
        let exPos = extraStart;
        const exEnd = extraStart + extraLen;
        while (exPos + 4 <= exEnd) {
          const headerId = view.getUint16(exPos, true);
          const dataSize = view.getUint16(exPos + 2, true);
          const dataStart = exPos + 4;
          const dataEnd = dataStart + dataSize;
          if (dataEnd > exEnd) break;

          if (headerId === 0x0001) {
            let cursor = dataStart;
            const readUint64ToSafe32 = (): number | null => {
              if (cursor + 8 > dataEnd) return null;
              const lo = view.getUint32(cursor, true);
              const hi = view.getUint32(cursor + 4, true);
              cursor += 8;
              if (hi !== 0 || lo >= 0xffffffff) return null;
              return lo;
            };
            if (cdUsz === 0xffffffff) {
              const v = readUint64ToSafe32();
              if (v === null) unresolvable64 = true;
              else resolvedUsz = v;
            }
            if (!unresolvable64 && cdCsz === 0xffffffff) {
              const v = readUint64ToSafe32();
              if (v === null) unresolvable64 = true;
              else resolvedCsz = v;
            }
            if (!unresolvable64 && cdLocalOffset === 0xffffffff) {
              const v = readUint64ToSafe32();
              if (v === null) unresolvable64 = true;
              else resolvedLocalOffset = v;
            }
            break;
          }
          exPos = dataEnd;
        }
        if (
          resolvedUsz === 0xffffffff ||
          resolvedCsz === 0xffffffff ||
          resolvedLocalOffset === 0xffffffff
        ) {
          unresolvable64 = true;
        }
      }

      if (
        !unresolvable64 &&
        resolvedLocalOffset + 30 <= src.length &&
        view.getUint32(resolvedLocalOffset, true) === 0x04034b50
      ) {
        const localFlags = view.getUint16(resolvedLocalOffset + 6, true);
        const localCsz = view.getUint32(resolvedLocalOffset + 18, true);
        const localUsz = view.getUint32(resolvedLocalOffset + 22, true);

        const needsLocalPatch =
          (localFlags & 0x0008) !== 0 ||
          localCsz !== resolvedCsz ||
          localUsz !== resolvedUsz;
        const needsCdPatch =
          (cdFlags & 0x0008) !== 0 ||
          cdCsz !== resolvedCsz ||
          cdUsz !== resolvedUsz ||
          cdLocalOffset !== resolvedLocalOffset;

        if (needsLocalPatch || needsCdPatch) {
          const mv = ensureMutable();
          if (needsLocalPatch) {
            mv.setUint16(resolvedLocalOffset + 6, localFlags & ~0x0008, true);
            mv.setUint32(resolvedLocalOffset + 14, cdCrc32, true);
            mv.setUint32(resolvedLocalOffset + 18, resolvedCsz, true);
            mv.setUint32(resolvedLocalOffset + 22, resolvedUsz, true);
          }
          if (needsCdPatch) {
            mv.setUint16(pos + 8, cdFlags & ~0x0008, true);
            mv.setUint32(pos + 20, resolvedCsz, true);
            mv.setUint32(pos + 24, resolvedUsz, true);
            mv.setUint32(pos + 42, resolvedLocalOffset, true);
          }
        }
      }

      pos = nextPos;
    }

    return out ?? src;
  } catch {
    return src;
  }
}

/**
 * Pangkas rentang `!ref` worksheet mode dense agar ribuan baris/kolom kosong terformat
 * (misal border hingga baris 1.048.576) tidak ikut dialokasikan saat konversi JSON.
 */
function trimDenseWorksheetRange(ws: XLSX.WorkSheet): void {
  const denseRows: unknown = ws;
  if (!Array.isArray(denseRows)) return;
  let minR = Number.POSITIVE_INFINITY;
  let maxR = -1;
  let minC = Number.POSITIVE_INFINITY;
  let maxC = -1;

  for (const rowKey of Object.keys(denseRows)) {
    const r = Number(rowKey);
    if (!Number.isInteger(r) || r < 0) continue;
    const row = denseRows[r] as Array<XLSX.CellObject | undefined> | undefined;
    if (!Array.isArray(row)) continue;

    for (const colKey of Object.keys(row)) {
      const c = Number(colKey);
      if (!Number.isInteger(c) || c < 0) continue;
      const cell = row[c];
      if (!cell || cell.t === 'z') continue;
      if (cell.v === undefined || cell.v === null) continue;
      if (typeof cell.v === 'string' && cell.v.trim() === '') continue;

      if (r < minR) minR = r;
      if (r > maxR) maxR = r;
      if (c < minC) minC = c;
      if (c > maxC) maxC = c;
    }
  }

  if (maxR >= minR && maxC >= minC) {
    ws['!ref'] = XLSX.utils.encode_range({
      s: { r: minR, c: minC },
      e: { r: maxR, c: maxC },
    });
  } else {
    delete ws['!ref'];
  }
}

/**
 * Sidik jari deterministik baris Payment untuk mendeteksi baris duplikat lintas file Excel.
 */
export function buildPaymentRowFingerprint(row: {
  date: string;
  canvasserId?: string;
  canvasserName: string;
  productId?: string;
  productName?: string;
  totalProduct: number;
  nominal: number;
}): string {
  const datePart = String(row.date ?? '').trim();
  const canvPart = (row.canvasserId || row.canvasserName || '')
    .trim()
    .toLowerCase();
  const prodPart = (row.productId || row.productName || 'general')
    .trim()
    .toLowerCase();
  const qtyPart = Math.max(0, Math.round(Number(row.totalProduct) || 0));
  const nomPart = Math.max(0, Math.round(Number(row.nominal) || 0));
  return `${datePart}::${canvPart}::${prodPart}::${qtyPart}::${nomPart}`;
}

function extractSheetRowsWithSmartHeader(
  ws: XLSX.WorkSheet
): Record<string, unknown>[] {
  trimDenseWorksheetRange(ws);
  if (!ws['!ref']) return [];

  const matrix = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    defval: '',
    blankrows: false,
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
      blankrows: false,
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
      const key = headerCells[c];
      const val = rawRow[c] ?? '';
      // Jika ada dua kolom dengan judul sama, jangan timpa nilai berisi dengan sel kosong
      if (!(key in obj) || (obj[key] === '' && val !== '')) {
        obj[key] = val;
      }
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

function getEffectiveReceiptsForExport(
  r: PaymentRecord
): PaymentReceiptItem[] {
  if (r.receipts && r.receipts.length > 0) {
    return r.receipts.filter((item) => Boolean(item.resiKey));
  }
  if (!r.resiKey) return [];
  return [
    {
      id: r.id,
      kode: r.kode,
      senderName: r.senderName || '',
      transferDate: r.transferDate || null,
      catatan: r.catatan || '',
      resiKey: r.resiKey,
      resiFilename: r.resiFilename || 'resi',
      resiMimeType: r.resiMimeType || 'application/octet-stream',
      resiSize: r.resiSize ?? 0,
      resiStorage: r.resiStorage === 'local' ? 'local' : 's3',
      createdByName: r.createdByName || 'Admin',
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    },
  ];
}

function summarizeDistinctValues(values: Array<string | null | undefined>): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const clean = (val ?? '').trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out.join('; ');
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

  const effectiveReceiptsPerRow = records.map((r) =>
    getEffectiveReceiptsForExport(r)
  );

  const rows = records.map((r, idx) => {
    const receiptList = effectiveReceiptsPerRow[idx];
    const primaryReceipt = receiptList[0] ?? null;
    const hasResi = Boolean(primaryReceipt);
    const extraCount = Math.max(0, receiptList.length - 1);
    const onlineUrl = primaryReceipt
      ? buildPaymentReceiptOnlineUrl(primaryReceipt.id, origin)
      : emptyVal;
    const localPath = primaryReceipt
      ? localMap?.[primaryReceipt.resiKey]
      : undefined;
    const isFailedLocal = Boolean(
      primaryReceipt && failedKeys?.has(primaryReceipt.resiKey)
    );

    const combinedSenders =
      summarizeDistinctValues(receiptList.map((rc) => rc.senderName)) ||
      r.senderName ||
      emptyVal;
    const combinedFilenames =
      summarizeDistinctValues(receiptList.map((rc) => rc.resiFilename)) ||
      r.resiFilename ||
      emptyVal;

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
      'Status Resi':
        r.status === 'sudah_upload'
          ? 'Sudah Upload'
          : r.status === 'menunggu_excel'
          ? 'Menunggu Excel'
          : 'Belum Upload',
      'Jumlah Bukti': receiptList.length,
      'Nama Pengirim': combinedSenders,
      'Tanggal Transfer':
        primaryReceipt?.transferDate || r.transferDate
          ? formatIsoToDmy(primaryReceipt?.transferDate || r.transferDate || '')
          : emptyVal,
      'File Resi': combinedFilenames,
    };

    if (includeLocalCol) {
      baseRow['Bukti Lokal (Arsip)'] = !hasResi
        ? '-'
        : localPath
        ? extraCount > 0
          ? `Buka Bukti #1 (+${extraCount} di sheet Daftar Bukti)`
          : `Buka Bukti (${primaryReceipt?.resiFilename || 'File'})`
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
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  const localColIdx = includeLocalCol
    ? headers.indexOf('Bukti Lokal (Arsip)')
    : -1;
  const onlineColIdx = headers.indexOf(
    includeLocalCol ? 'Link Online' : 'Link Bukti Payment'
  );

  records.forEach((_r, idx) => {
    const rowIdx = idx + 1; // Baris 0 adalah header
    const primaryReceipt = effectiveReceiptsPerRow[idx]?.[0];
    if (!primaryReceipt) return;

    if (localColIdx >= 0 && localMap?.[primaryReceipt.resiKey]) {
      const localPath = localMap[primaryReceipt.resiKey];
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: localColIdx });
      if (ws[addr]) {
        ws[addr].l = {
          Target: localPath,
          Tooltip: `Buka bukti lokal: ${localPath} (Extract ZIP terlebih dahulu)`,
        };
      }
    }

    if (onlineColIdx >= 0) {
      const url = buildPaymentReceiptOnlineUrl(primaryReceipt.id, origin);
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
        { wch: 13 }, // Jumlah Bukti
        { wch: 24 }, // Nama Pengirim
        { wch: 16 }, // Tanggal Transfer
        { wch: 38 }, // File Resi
        { wch: 42 }, // Bukti Lokal (Arsip)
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
        { wch: 13 }, // Jumlah Bukti
        { wch: 24 }, // Nama Pengirim
        { wch: 16 }, // Tanggal Transfer
        { wch: 38 }, // File Resi
        { wch: 54 }, // Link Bukti Payment
        { wch: 28 }, // Catatan
      ];

  return ws;
}

function buildPaymentReceiptsWorksheet(
  records: PaymentRecord[],
  options?: PaymentExcelExportOptions
): XLSX.WorkSheet | null {
  const origin = resolveAppOrigin(options?.appOrigin);
  const localMap = options?.localReceiptPathByResiKey;
  const failedKeys = options?.failedResiKeys;
  const includeLocalCol = Boolean(localMap);

  interface ReceiptRowEntry {
    date: string;
    spv: string;
    canvasserId: string;
    canvasserName: string;
    receiptIndex: number;
    receipt: PaymentReceiptItem;
  }

  const seenGroupResi = new Set<string>();
  const groupCountMap = new Map<string, number>();
  const entries: ReceiptRowEntry[] = [];

  for (const r of records) {
    const receipts = getEffectiveReceiptsForExport(r);
    if (receipts.length === 0) continue;
    const canvPart = (r.canvasserId || r.canvasserName).trim().toLowerCase();
    const groupKey = `${r.date}::${canvPart}`;

    for (const rc of receipts) {
      const dedupKey = `${groupKey}::${rc.resiKey}`;
      if (seenGroupResi.has(dedupKey)) continue;
      seenGroupResi.add(dedupKey);
      const nextIdx = (groupCountMap.get(groupKey) ?? 0) + 1;
      groupCountMap.set(groupKey, nextIdx);
      entries.push({
        date: r.date,
        spv: r.spv || '-',
        canvasserId: r.canvasserId || '-',
        canvasserName: r.canvasserName,
        receiptIndex: nextIdx,
        receipt: rc,
      });
    }
  }

  if (entries.length === 0) return null;

  const rows = entries.map((e, idx) => {
    const onlineUrl = buildPaymentReceiptOnlineUrl(e.receipt.id, origin);
    const localPath = localMap?.[e.receipt.resiKey];
    const isFailedLocal = Boolean(failedKeys?.has(e.receipt.resiKey));

    const row: Record<string, string | number> = {
      No: idx + 1,
      'Tanggal Tagihan': formatIsoToDmy(e.date),
      SPV: e.spv,
      'Canvasser ID': e.canvasserId,
      'Canvasser Name': e.canvasserName,
      'Bukti Ke': `Bukti #${e.receiptIndex}`,
      'Kode Bukti': e.receipt.kode || '-',
      'Nama Pengirim': e.receipt.senderName || '-',
      'Tanggal Transfer': e.receipt.transferDate
        ? formatIsoToDmy(e.receipt.transferDate)
        : '-',
      'Nama File': e.receipt.resiFilename || '-',
    };

    if (includeLocalCol) {
      row['Bukti Lokal (Arsip)'] = localPath
        ? `Buka Bukti (${e.receipt.resiFilename || 'File'})`
        : isFailedLocal
        ? 'Gagal unduh (gunakan Link Online)'
        : '-';
      row['Link Online'] = onlineUrl;
    } else {
      row['Link Bukti Payment'] = onlineUrl;
    }

    row['Diunggah Oleh'] = e.receipt.createdByName || '-';
    row['Catatan'] = e.receipt.catatan || '';
    return row;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const headers = rows.length > 0 ? Object.keys(rows[0]) : [];
  const localColIdx = includeLocalCol
    ? headers.indexOf('Bukti Lokal (Arsip)')
    : -1;
  const onlineColIdx = headers.indexOf(
    includeLocalCol ? 'Link Online' : 'Link Bukti Payment'
  );

  entries.forEach((e, idx) => {
    const rowIdx = idx + 1;
    if (localColIdx >= 0 && localMap?.[e.receipt.resiKey]) {
      const localPath = localMap[e.receipt.resiKey];
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: localColIdx });
      if (ws[addr]) {
        ws[addr].l = {
          Target: localPath,
          Tooltip: `Buka bukti lokal: ${localPath} (Extract ZIP terlebih dahulu)`,
        };
      }
    }
    if (onlineColIdx >= 0) {
      const url = buildPaymentReceiptOnlineUrl(e.receipt.id, origin);
      const addr = XLSX.utils.encode_cell({ r: rowIdx, c: onlineColIdx });
      if (ws[addr]) {
        ws[addr].l = {
          Target: url,
          Tooltip: 'Klik untuk membuka bukti payment (memerlukan login)',
        };
      }
    }
  });

  ws['!cols'] = includeLocalCol
    ? [
        { wch: 6 },
        { wch: 15 },
        { wch: 22 },
        { wch: 15 },
        { wch: 24 },
        { wch: 11 },
        { wch: 24 },
        { wch: 22 },
        { wch: 16 },
        { wch: 36 },
        { wch: 38 },
        { wch: 52 },
        { wch: 18 },
        { wch: 28 },
      ]
    : [
        { wch: 6 },
        { wch: 15 },
        { wch: 22 },
        { wch: 15 },
        { wch: 24 },
        { wch: 11 },
        { wch: 24 },
        { wch: 22 },
        { wch: 16 },
        { wch: 36 },
        { wch: 54 },
        { wch: 18 },
        { wch: 28 },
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
  const receiptsWs = buildPaymentReceiptsWorksheet(records, options);
  if (receiptsWs) {
    XLSX.utils.book_append_sheet(wb, receiptsWs, 'Daftar Bukti');
  }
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
  const receiptsWs = buildPaymentReceiptsWorksheet(records, options);
  if (receiptsWs) {
    XLSX.utils.book_append_sheet(wb, receiptsWs, 'Daftar Bukti');
  }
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
  const normalizedBytes = normalizeZip64DataDescriptors(buffer);
  const wb = XLSX.read(normalizedBytes, {
    type: 'array',
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    dense: true,
  });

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

export function downloadEmployeeExcelTemplate() {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    {
      No: 1,
      'ID Karyawan': 'FL-26116248',
      'Nama Karyawan': 'Titi rina rusdiana',
      Jabatan: 'Promotor',
      SPV: 'ARMY ISMAWATI',
      'No HP': '081234567890',
      Username: '',
      Status: 'Aktif',
      'Tanggal Masuk': '01/11/2026',
      Catatan: 'Promotor (ID FL-) area Penajam',
    },
    {
      No: 2,
      'ID Karyawan': 'SF-26116243',
      'Nama Karyawan': 'Riski ramadani',
      Jabatan: 'Canvasser',
      SPV: 'Muhammad Yusuf Abdillah Yahya',
      'No HP': '081298765432',
      Username: '',
      Status: 'Aktif',
      'Tanggal Masuk': '01/11/2026',
      Catatan: 'Canvasser (ID SF-) area Waru',
    },
    {
      No: 3,
      'ID Karyawan': 'SPV-001',
      'Nama Karyawan': 'ARMY ISMAWATI',
      Jabatan: 'Supervisor',
      SPV: '',
      'No HP': '081311223344',
      Username: 'army',
      Status: 'Aktif',
      'Tanggal Masuk': '01/01/2026',
      Catatan: 'Supervisor tim Penajam',
    },
    {
      No: 4,
      'ID Karyawan': 'GDG-001',
      'Nama Karyawan': 'Staff Gudang PPU',
      Jabatan: 'Gudang',
      SPV: '',
      'No HP': '085200112233',
      Username: '',
      Status: 'Aktif',
      'Tanggal Masuk': '01/01/2026',
      Catatan: 'Admin / operasional gudang',
    },
  ];

  const wsKaryawan = XLSX.utils.json_to_sheet(sampleRows);
  wsKaryawan['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 28 },
    { wch: 14 },
    { wch: 28 },
    { wch: 16 },
    { wch: 20 },
    { wch: 12 },
    { wch: 15 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, wsKaryawan, 'Karyawan');

  const panduanRows = [
    {
      Kolom: 'ID Karyawan',
      Wajib: 'Disarankan',
      Keterangan:
        'Kode karyawan: SF-... untuk Canvasser, FL-... untuk Promotor, SPV-... untuk Supervisor, GDG-... untuk Gudang. Dipakai untuk login, auto-match Upload Batch User, dan auto-match bukti payment.',
    },
    {
      Kolom: 'Nama Karyawan',
      Wajib: 'Wajib',
      Keterangan:
        'Nama lengkap karyawan. Canvasser (SF-) & Promotor (FL-) aktif otomatis muncul di dropdown Upload Bukti Payment.',
    },
    {
      Kolom: 'Jabatan',
      Wajib: 'Opsional (Otomatis dari ID)',
      Keterangan:
        'Contoh: Canvasser (ID SF-), Promotor (ID FL-), Supervisor, Admin, Gudang. Bila dikosongkan, sistem otomatis mengisi Promotor untuk ID FL- dan Canvasser untuk ID SF-.',
    },
    {
      Kolom: 'SPV',
      Wajib: 'Disarankan untuk Canvasser',
      Keterangan:
        'Nama Supervisor penanggung jawab. Memungkinkan dropdown Canvasser otomatis terfilter per tim SPV.',
    },
    {
      Kolom: 'No HP',
      Wajib: 'Opsional',
      Keterangan: 'Nomor HP / WhatsApp karyawan.',
    },
    {
      Kolom: 'Username',
      Wajib: 'Opsional (Boleh Kosong)',
      Keterangan:
        'Aman dikosongkan di file Excel. Jika kosong, login & auto-match batch user otomatis memakai ID Karyawan (misal: FL-26116248). Isi hanya jika karyawan punya username khusus (misal: army).',
    },
    {
      Kolom: 'Status',
      Wajib: 'Opsional (Default: Aktif)',
      Keterangan:
        'Isi "Aktif" atau "Nonaktif". Hanya karyawan berstatus Aktif yang muncul di dropdown Upload Payment.',
    },
    {
      Kolom: 'Tanggal Masuk',
      Wajib: 'Opsional',
      Keterangan: 'Format DD/MM/YYYY atau YYYY-MM-DD (contoh: 01/11/2026).',
    },
    {
      Kolom: 'Catatan',
      Wajib: 'Opsional',
      Keterangan: 'Keterangan tambahan bila diperlukan.',
    },
  ];
  const wsPanduan = XLSX.utils.json_to_sheet(panduanRows);
  wsPanduan['!cols'] = [{ wch: 18 }, { wch: 24 }, { wch: 80 }];
  XLSX.utils.book_append_sheet(wb, wsPanduan, 'Panduan Pengisian');

  XLSX.writeFile(wb, 'template-database-karyawan-ppu.xlsx');
}

export function exportEmployeesToExcel(employees: EmployeeRecord[]) {
  const rows = employees.map((e, idx) => ({
    No: idx + 1,
    'ID Karyawan': e.employeeCode || '',
    'Nama Karyawan': e.fullName,
    Jabatan: e.position || 'Canvasser',
    SPV: e.spvName || '',
    'No HP': e.phone || '',
    Username: e.username || '',
    Status: e.status === 'nonaktif' ? 'Nonaktif' : 'Aktif',
    'Tanggal Masuk': e.joinDate ? formatIsoToDmy(e.joinDate) : '',
    Catatan: e.notes || '',
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(
    rows.length > 0
      ? rows
      : [
          {
            No: 1,
            'ID Karyawan': '',
            'Nama Karyawan': '',
            Jabatan: 'Canvasser',
            SPV: '',
            'No HP': '',
            Username: '',
            Status: 'Aktif',
            'Tanggal Masuk': '',
            Catatan: '',
          },
        ]
  );
  ws['!cols'] = [
    { wch: 6 },
    { wch: 16 },
    { wch: 28 },
    { wch: 14 },
    { wch: 28 },
    { wch: 16 },
    { wch: 20 },
    { wch: 12 },
    { wch: 15 },
    { wch: 30 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Karyawan');
  XLSX.writeFile(
    wb,
    `database-karyawan-ppu-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
}

export async function parseEmployeeExcelFile(file: File): Promise<{
  employees: EmployeeImportItem[];
  detectedSheets: string[];
  warnings: string[];
}> {
  const buffer = await file.arrayBuffer();
  const normalizedBytes = normalizeZip64DataDescriptors(buffer);
  const wb = XLSX.read(normalizedBytes, {
    type: 'array',
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    dense: true,
  });

  const employees: EmployeeImportItem[] = [];
  const detectedSheets: string[] = [];
  const warnings: string[] = [];

  for (const sheetName of wb.SheetNames) {
    const lowerSheet = sheetName.trim().toLowerCase();
    // Lewati sheet panduan jika user meng-upload langsung dari file template
    if (lowerSheet.includes('panduan') || lowerSheet.includes('guide')) {
      continue;
    }

    const ws = wb.Sheets[sheetName];
    const rows = extractSheetRowsWithSmartHeader(ws);
    if (rows.length === 0) continue;

    detectedSheets.push(sheetName);
    let skipped = 0;

    for (const row of rows) {
      const fullName = getField(row, [
        'namakaryawan',
        'namalengkap',
        'nama',
        'name',
        'fullname',
        'canvassername',
        'namacanvasser',
        'canvasser',
        'karyawan',
      ]);
      if (!fullName) {
        skipped++;
        continue;
      }

      const employeeCode = getField(row, [
        'idkaryawan',
        'canvasserid',
        'kodekaryawan',
        'id',
        'nik',
        'nip',
        'kode',
        'employeecode',
      ]);
      const rawPosition = getField(row, [
        'jabatan',
        'posisi',
        'position',
        'role',
        'divisi',
      ]);
      const position =
        rawPosition ||
        (/^fl[-_]/i.test(employeeCode)
          ? 'Promotor'
          : /^spv[-_]/i.test(employeeCode)
          ? 'Supervisor'
          : /^gdg[-_]/i.test(employeeCode)
          ? 'Gudang'
          : 'Canvasser');
      const spvName = getField(row, [
        'spv',
        'supervisor',
        'namaspv',
        'spvname',
        'atasan',
      ])
        .replace(/\s+/g, ' ')
        .trim();
      const phone = getField(row, [
        'nohp',
        'hp',
        'telepon',
        'telp',
        'notelp',
        'whatsapp',
        'nowa',
        'wa',
        'phone',
      ]);
      const rawUsername = getField(row, [
        'username',
        'user',
        'userid',
        'userlogin',
        'akun',
        'login',
      ]);
      const username = normalizeAccountUsername(rawUsername);
      const rawStatus = getField(row, ['status', 'aktif']).toLowerCase();
      const status =
        rawStatus === 'nonaktif' ||
        rawStatus === 'non-aktif' ||
        rawStatus === 'tidak aktif' ||
        rawStatus === 'inactive' ||
        rawStatus === 'resign'
          ? ('nonaktif' as const)
          : ('aktif' as const);
      const rawJoinDate = getRawField(row, [
        'tanggalmasuk',
        'tglmasuk',
        'joindate',
        'tanggalgabung',
        'tglgabung',
      ]);
      const joinDate =
        rawJoinDate !== undefined && String(rawJoinDate).trim() !== ''
          ? parseExcelDateToIso(rawJoinDate)
          : null;
      const notes = getField(row, ['catatan', 'keterangan', 'note', 'notes']);

      employees.push({
        employeeCode,
        fullName,
        position,
        spvName,
        phone,
        username,
        status,
        joinDate,
        notes,
      });
    }

    if (skipped > 0) {
      warnings.push(
        `Sheet "${sheetName}": ${skipped} baris tanpa Nama Karyawan dilewati.`
      );
    }
  }

  return { employees, detectedSheets, warnings };
}

export function downloadBatchUserExcelTemplate() {
  const wb = XLSX.utils.book_new();
  const sampleRows = [
    { User: 'FL-26116248', Password: 'ppu12345' },
    { User: 'SF-26116243', Password: 'ppu12345' },
    { User: 'army', Password: 'ppu12345' },
    { User: 'GDG-001', Password: 'ppu12345' },
  ];

  const wsUser = XLSX.utils.json_to_sheet(sampleRows);
  wsUser['!cols'] = [{ wch: 24 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, wsUser, 'Batch User');

  const panduanRows = [
    {
      Kolom: 'User',
      Wajib: 'Wajib',
      Keterangan:
        'Bisa diisi ID Karyawan (SF-... untuk Canvasser, FL-... untuk Promotor, GDG-... untuk Gudang) maupun Username (misal: army). Otomatis dicocokkan dengan Database Karyawan untuk mengisi Nama Lengkap, Role/Jabatan & tautan SPV/Canvasser.',
    },
    {
      Kolom: 'Password',
      Wajib: 'Wajib',
      Keterangan:
        'Password login akun minimal 8 karakter (contoh: ppu12345). Header "Password" atau "Pasword" sama-sama didukung.',
    },
    {
      Kolom: 'Email (Opsional)',
      Wajib: 'Opsional',
      Keterangan:
        'Jika dikosongkan, sistem otomatis mengisi format <username>@ppu.id agar user langsung bisa login memakai Username & Password.',
    },
  ];
  const wsPanduan = XLSX.utils.json_to_sheet(panduanRows);
  wsPanduan['!cols'] = [{ wch: 20 }, { wch: 14 }, { wch: 84 }];
  XLSX.utils.book_append_sheet(wb, wsPanduan, 'Panduan Pengisian');

  XLSX.writeFile(wb, 'template-batch-user-ppu.xlsx');
}

export async function parseBatchUserExcelFile(file: File): Promise<{
  users: BatchUserImportItem[];
  detectedSheets: string[];
  warnings: string[];
}> {
  const buffer = await file.arrayBuffer();
  const normalizedBytes = normalizeZip64DataDescriptors(buffer);
  const wb = XLSX.read(normalizedBytes, {
    type: 'array',
    cellDates: false,
    cellFormula: false,
    cellHTML: false,
    cellStyles: false,
    dense: true,
  });

  const users: BatchUserImportItem[] = [];
  const detectedSheets: string[] = [];
  const warnings: string[] = [];

  for (const sheetName of wb.SheetNames) {
    const lowerSheet = sheetName.trim().toLowerCase();
    if (lowerSheet.includes('panduan') || lowerSheet.includes('guide')) {
      continue;
    }

    const ws = wb.Sheets[sheetName];
    const rows = extractSheetRowsWithSmartHeader(ws);
    if (rows.length === 0) continue;

    detectedSheets.push(sheetName);
    let skipped = 0;

    rows.forEach((row, idx) => {
      const rawUser = getField(row, [
        'user',
        'username',
        'userid',
        'userlogin',
        'akun',
        'login',
        'namapengguna',
      ]);
      const rawPassword = getField(row, [
        'password',
        'pasword',
        'pass',
        'pwd',
        'sandi',
        'katasandi',
        'passw',
        'passcode',
      ]);
      const rawEmail = getField(row, ['email', 'emaillogin', 'mail']);
      const rawNo = getRawField(row, ['no', 'nomor']);

      if (!rawUser && !rawPassword) {
        skipped++;
        return;
      }

      const parsedNo =
        rawNo !== undefined ? parseIndonesianNumber(rawNo) : idx + 1;

      users.push({
        rowNo: parsedNo > 0 ? parsedNo : idx + 1,
        username: normalizeAccountUsername(rawUser) || rawUser.trim(),
        password: rawPassword,
        email: rawEmail || undefined,
      });
    });

    if (skipped > 0) {
      warnings.push(
        `Sheet "${sheetName}": ${skipped} baris kosong dilewati.`
      );
    }
  }

  return { users, detectedSheets, warnings };
}
