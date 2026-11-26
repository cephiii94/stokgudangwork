import * as XLSX from 'xlsx';
import type {
  CanvasserProductGroup,
  GudangItem,
  StockOpnameRecord,
  SyncCanvasserRawItem,
  SyncPayload,
} from '@/types/stock';
import {
  formatIndonesianDate,
  normalizeSlug,
  normalizeText,
} from '@/lib/utils';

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
  XLSX.utils.book_append_sheet(wb, ws, 'Stok Gudang');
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
  XLSX.utils.book_append_sheet(wb, ws, 'Stok Canvasser');
  XLSX.writeFile(
    wb,
    `stok-canvasser-ppu-${new Date().toISOString().slice(0, 10)}.xlsx`
  );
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

function getField(row: Record<string, unknown>, keys: string[]): string {
  for (const [k, v] of Object.entries(row)) {
    const cleanKey = k.trim().toLowerCase().replace(/[\s_-]+/g, '');
    if (keys.includes(cleanKey) && v !== undefined && v !== null) {
      return String(v).trim();
    }
  }
  return '';
}

export async function parseExcelOrCsvFile(file: File): Promise<SyncPayload> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: 'array' });

  const gudang: GudangItem[] = [];
  const canvasserItems: SyncCanvasserRawItem[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, {
      defval: '',
    });
    if (rows.length === 0) continue;

    const lowerSheet = sheetName.toLowerCase();
    const firstKeys = Object.keys(rows[0]).map((k) =>
      k.trim().toLowerCase().replace(/[\s_-]+/g, '')
    );
    const looksLikeCanvasser =
      lowerSheet.includes('canvasser') ||
      firstKeys.includes('sn') ||
      firstKeys.includes('msisdn') ||
      firstKeys.includes('canvasser');

    if (looksLikeCanvasser) {
      for (const row of rows) {
        const canvasser = getField(row, ['canvasser', 'sales', 'namacanvasser']);
        const nama = getField(row, ['nama', 'namaproduk', 'produk', 'product']);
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
      for (const row of rows) {
        const nama = getField(row, ['nama', 'namaproduk', 'produk', 'product']);
        if (!nama) continue;
        const stokStr = getField(row, ['stok', 'stock', 'qty', 'jumlah']);
        gudang.push({
          nama,
          provider: normalizeText(getField(row, ['provider', 'operator'])),
          jenis: normalizeSlug(getField(row, ['jenis', 'kategori'])),
          tipe: normalizeText(getField(row, ['tipe', 'type'])),
          stok: parseInt(stokStr, 10) || 0,
        });
      }
    }
  }

  return {
    source: 'excel_upload',
    lastUpdate: formatIndonesianDate(),
    gudang,
    canvasserItems,
  };
}

export function downloadExcelTemplate() {
  const wb = XLSX.utils.book_new();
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
  XLSX.writeFile(wb, 'template-import-stok-ppu.xlsx');
}
