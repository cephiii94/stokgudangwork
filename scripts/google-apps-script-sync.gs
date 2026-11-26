/**
 * ============================================================
 * GOOGLE APPS SCRIPT - SYNC STOK GUDANG & CANVASSER KE NEXT.JS API
 * ============================================================
 * Cara pakai:
 * 1. Buka Google Sheets sumber data stok Anda.
 * 2. Klik Extensions -> Apps Script.
 * 3. Tempel script ini, sesuaikan API_URL, SYNC_SECRET, dan nama Sheet.
 * 4. Jalankan fungsi `syncStokToApp()` atau pasang Trigger terjadwal (misal tiap 1 jam).
 */

const CONFIG = {
  // Ganti dengan domain Vercel / Netlify produksi Anda
  API_URL: 'https://domain-anda.vercel.app/api/sync/import',
  // Harus sama persis dengan SYNC_API_SECRET di .env.local / Vercel Environment Variables
  SYNC_SECRET: 'ganti-dengan-token-rahasia-anda',
  SHEET_GUDANG: 'Gudang',
  SHEET_CANVASSER: 'Canvasser',
};

function formatTanggalIndonesia(date) {
  const bulan = [
    'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'
  ];
  return date.getDate() + ' ' + bulan[date.getMonth()] + ' ' + date.getFullYear();
}

function readSheetAsObjects(sheetName) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) return [];

  const values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];

  const headers = values[0].map(h => String(h).trim().toLowerCase());
  const rows = [];

  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (row.every(cell => cell === '' || cell === null)) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx];
    });
    rows.push(obj);
  }
  return rows;
}

function syncStokToApp() {
  // Ekspektasi kolom Sheet "Gudang": nama | provider | jenis | tipe | stok
  const gudangRows = readSheetAsObjects(CONFIG.SHEET_GUDANG).map(r => ({
    nama: String(r.nama || '').trim(),
    provider: String(r.provider || '').trim().toLowerCase(),
    jenis: String(r.jenis || '').trim().toLowerCase().replace(/\s+/g, '-'),
    tipe: String(r.tipe || '').trim().toLowerCase(),
    stok: parseInt(r.stok, 10) || 0,
  })).filter(r => r.nama);

  // Ekspektasi kolom Sheet "Canvasser": canvasser | nama | provider | jenis | tipe | sn | status | alokasi
  const canvasserRows = readSheetAsObjects(CONFIG.SHEET_CANVASSER).map(r => ({
    canvasser: String(r.canvasser || '').trim(),
    nama: String(r.nama || '').trim(),
    provider: String(r.provider || '').trim().toLowerCase(),
    jenis: String(r.jenis || '').trim().toLowerCase().replace(/\s+/g, '-'),
    tipe: String(r.tipe || '').trim().toLowerCase(),
    sn: String(r.sn || r.msisdn || '').trim(),
    status: String(r.status || 'Alokasi').trim(),
    alokasi: r.alokasi ? String(r.alokasi) : undefined,
  })).filter(r => r.canvasser && r.nama && r.sn);

  const payload = {
    source: 'google_sheets',
    lastUpdate: formatTanggalIndonesia(new Date()),
    gudang: gudangRows,
    canvasserItems: canvasserRows,
  };

  const response = UrlFetchApp.fetch(CONFIG.API_URL, {
    method: 'post',
    contentType: 'application/json',
    headers: {
      'x-sync-secret': CONFIG.SYNC_SECRET,
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  });

  Logger.log('HTTP ' + response.getResponseCode() + ': ' + response.getContentText());
}
