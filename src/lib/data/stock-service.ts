import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type {
  Announcement,
  CanvasserProductGroup,
  GudangItem,
  SerialNumberItem,
  StockDataset,
  StockOpnameRecord,
  SyncCanvasserRawItem,
  SyncLogEntry,
  SyncMode,
  SyncOpnameRawItem,
  SyncPayload,
} from '@/types/stock';
import {
  getFirebaseEndpoint,
  isDatabaseConfigured,
  isNeonAuthConfigured,
  isS3StorageConfigured,
} from '@/lib/db/config';
import { getNeonSql } from '@/lib/db/neon';
import {
  formatIndonesianDate,
  normalizeSlug,
  normalizeText,
} from '@/lib/utils';

interface FirebaseRawPayload {
  LastUpdate?: string;
  Gudang?: Array<{
    nama?: string;
    provider?: string;
    jenis?: string;
    tipe?: string;
    stok?: number | string;
  }>;
  Canvasser?: Record<
    string,
    Array<{
      nama?: string;
      provider?: string;
      jenis?: string;
      tipe?: string;
      sn?: string;
      status?: string;
      alokasi?: string;
    }>
  >;
  Pengumuman?: Array<{
    Judul?: string;
    Isi?: string;
    Tipe?: string;
    Tanggal?: string;
  }>;
}

const DEFAULT_ANNOUNCEMENTS: Announcement[] = [
  {
    id: 'sys-v3-neon',
    judul: 'Sistem STOK GUDANG | PPU V3.1 (Neon + Cloudra S3)',
    isi: 'Aplikasi kini berjalan di Neon PostgreSQL + Neon Auth, dilengkapi Stock Opname permanen, Import Excel/Google Sheets, serta menu Payment dengan upload file resi ke Object Storage cloudra.id.',
    tipe: 'info',
    tanggal: formatIndonesianDate(),
  },
];

export async function fetchFirebaseRawPayload(): Promise<FirebaseRawPayload | null> {
  const endpoint = getFirebaseEndpoint();
  const res = await fetch(endpoint, {
    next: { revalidate: 30 },
  });
  if (!res.ok) {
    throw new Error(`Firebase Bridge HTTP ${res.status}`);
  }
  return (await res.json()) as FirebaseRawPayload | null;
}

export function transformFirebasePayload(
  dbData: FirebaseRawPayload | null
): StockDataset {
  const lastUpdate = dbData?.LastUpdate || 'Belum ada update';

  const gudangSummary: GudangItem[] = (dbData?.Gudang ?? [])
    .filter(Boolean)
    .map((item) => ({
      nama: (item.nama ?? '').trim(),
      provider: normalizeText(item.provider),
      jenis: normalizeSlug(item.jenis),
      tipe: normalizeText(item.tipe),
      stok: parseInt(String(item.stok ?? 0), 10) || 0,
    }))
    .filter((item) => item.nama.length > 0);

  const grouped: Record<string, CanvasserProductGroup> = {};
  const canvasserTimestamps: Record<string, string> = {};

  if (dbData?.Canvasser) {
    for (const [canvasserName, items] of Object.entries(dbData.Canvasser)) {
      if (!Array.isArray(items)) continue;
      canvasserTimestamps[canvasserName] = lastUpdate;

      for (const item of items) {
        if (!item?.nama) continue;
        const nama = item.nama.trim();
        const key = `${nama}::${canvasserName}`;

        if (!grouped[key]) {
          grouped[key] = {
            nama,
            provider: normalizeText(item.provider),
            jenis: normalizeSlug(item.jenis),
            tipe: normalizeText(item.tipe),
            lokasi: 'Canvasser',
            canvasser: canvasserName,
            items: [],
          };
        }

        if (item.sn) {
          grouped[key].items.push({
            id: String(item.sn).trim(),
            status: item.status || 'Alokasi',
            alokasiAwal: item.alokasi ?? null,
          });
        }
      }
    }
  }

  const announcements: Announcement[] =
    dbData?.Pengumuman && dbData.Pengumuman.length > 0
      ? dbData.Pengumuman.map((p, idx) => ({
          id: `fb-ann-${idx}`,
          judul: p.Judul || 'Informasi Sistem',
          isi: p.Isi || '',
          tipe: normalizeText(p.Tipe || 'info'),
          tanggal: p.Tanggal || lastUpdate,
        }))
      : DEFAULT_ANNOUNCEMENTS;

  return {
    source: 'firebase_bridge',
    databaseConfigured: isDatabaseConfigured(),
    authConfigured: isNeonAuthConfigured(),
    storageConfigured: isS3StorageConfigured(),
    gudangSummary,
    canvasserProducts: Object.values(grouped),
    gudangSerialNumbers: {},
    announcements,
    updateTimestamps: {
      gudang: lastUpdate,
      canvassers: canvasserTimestamps,
    },
    fetchedAt: new Date().toISOString(),
  };
}

async function fetchFromNeon(): Promise<StockDataset | null> {
  const sql = getNeonSql();
  if (!sql) return null;

  const [warehouseRows, snRows, annRows, syncLogRows] = await Promise.all([
    sql`
      SELECT
        ws.stok,
        ws.source_updated_label,
        ws.updated_at,
        p.id AS product_id,
        p.nama,
        p.provider,
        p.jenis,
        p.tipe,
        p.display_group
      FROM public.warehouse_stocks ws
      JOIN public.products p ON p.id = ws.product_id
      ORDER BY p.nama ASC
    `,
    sql`
      SELECT
        sn.id AS sn_row_id,
        sn.sn,
        sn.lokasi,
        sn.status,
        sn.alokasi_awal,
        p.id AS product_id,
        p.nama AS product_nama,
        p.provider,
        p.jenis,
        p.tipe,
        c.nama AS canvasser_nama,
        c.last_sync_label
      FROM public.serial_numbers sn
      JOIN public.products p ON p.id = sn.product_id
      LEFT JOIN public.canvassers c ON c.id = sn.canvasser_id
    `,
    sql`
      SELECT id, judul, isi, tipe, created_at
      FROM public.announcements
      WHERE is_active = TRUE
      ORDER BY created_at DESC
    `,
    sql`
      SELECT last_update_label, created_at
      FROM public.sync_logs
      ORDER BY created_at DESC
      LIMIT 1
    `,
  ]);

  if (!warehouseRows || warehouseRows.length === 0) {
    // Jika tabel Neon masih kosong, kembalikan dataset kosong siap pakai (atau biarkan fallback jika Firebase aktif)
    return null;
  }

  const latestSyncLabel =
    String(syncLogRows?.[0]?.last_update_label || '') ||
    String(warehouseRows[0]?.source_updated_label || '') ||
    formatIndonesianDate();

  const gudangSummary: GudangItem[] = warehouseRows.map(
    (row: Record<string, unknown>) => ({
      id: String(row.product_id ?? ''),
      nama: String(row.nama ?? ''),
      provider: normalizeText(String(row.provider ?? '')),
      jenis: normalizeSlug(String(row.jenis ?? '')),
      tipe: normalizeText(String(row.tipe ?? '')),
      stok: Number(row.stok ?? 0),
      displayGroup: row.display_group ? String(row.display_group) : null,
    })
  );

  const grouped: Record<string, CanvasserProductGroup> = {};
  const gudangSerialNumbers: Record<string, SerialNumberItem[]> = {};
  const canvasserTimestamps: Record<string, string> = {};

  for (const raw of (snRows ?? []) as Array<Record<string, unknown>>) {
    const prodName = String(raw.product_nama ?? '').trim();
    if (!prodName) continue;

    const snItem: SerialNumberItem = {
      rowId: raw.sn_row_id ? String(raw.sn_row_id) : undefined,
      id: String(raw.sn ?? ''),
      status: String(raw.status ?? 'Alokasi'),
      alokasiAwal: raw.alokasi_awal ? String(raw.alokasi_awal) : null,
    };

    const canvName = raw.canvasser_nama ? String(raw.canvasser_nama) : '';
    if (String(raw.lokasi) === 'Gudang' || !canvName) {
      if (!gudangSerialNumbers[prodName]) gudangSerialNumbers[prodName] = [];
      gudangSerialNumbers[prodName].push(snItem);
      continue;
    }

    canvasserTimestamps[canvName] = String(
      raw.last_sync_label || latestSyncLabel
    );

    const key = `${prodName}::${canvName}`;
    if (!grouped[key]) {
      grouped[key] = {
        productId: raw.product_id ? String(raw.product_id) : undefined,
        nama: prodName,
        provider: normalizeText(String(raw.provider ?? '')),
        jenis: normalizeSlug(String(raw.jenis ?? '')),
        tipe: normalizeText(String(raw.tipe ?? '')),
        lokasi: 'Canvasser',
        canvasser: canvName,
        items: [],
      };
    }
    grouped[key].items.push(snItem);
  }

  const announcements: Announcement[] =
    annRows && annRows.length > 0
      ? annRows.map((a: Record<string, unknown>) => ({
          id: String(a.id),
          judul: String(a.judul),
          isi: String(a.isi),
          tipe: String(a.tipe ?? 'info'),
          tanggal: a.created_at
            ? formatIndonesianDate(new Date(String(a.created_at)))
            : latestSyncLabel,
        }))
      : DEFAULT_ANNOUNCEMENTS;

  return {
    source: 'neon',
    databaseConfigured: true,
    authConfigured: isNeonAuthConfigured(),
    storageConfigured: isS3StorageConfigured(),
    gudangSummary,
    canvasserProducts: Object.values(grouped),
    gudangSerialNumbers,
    announcements,
    updateTimestamps: {
      gudang: latestSyncLabel,
      canvassers: canvasserTimestamps,
    },
    fetchedAt: new Date().toISOString(),
  };
}

export async function getStockDataset(): Promise<StockDataset> {
  if (isDatabaseConfigured()) {
    try {
      const neonData = await fetchFromNeon();
      if (neonData) return neonData;
    } catch (err) {
      console.error('[Neon read fallback to bridge]', err);
    }
  }

  try {
    const raw = await fetchFirebaseRawPayload();
    return transformFirebasePayload(raw);
  } catch (err) {
    console.error('[Firebase Bridge error]', err);
    return {
      source: isDatabaseConfigured() ? 'neon' : 'fallback',
      databaseConfigured: isDatabaseConfigured(),
      authConfigured: isNeonAuthConfigured(),
      storageConfigured: isS3StorageConfigured(),
      gudangSummary: [],
      canvasserProducts: [],
      gudangSerialNumbers: {},
      announcements: DEFAULT_ANNOUNCEMENTS,
      updateTimestamps: {
        gudang: isDatabaseConfigured()
          ? 'Belum ada data stok (silakan Import Excel)'
          : 'Database Neon belum dikonfigurasi',
        canvassers: {},
      },
      fetchedAt: new Date().toISOString(),
    };
  }
}

export async function syncStockToNeon(
  payload: SyncPayload & { skipLog?: boolean }
): Promise<{
  savedTo: 'neon' | 'validated_only';
  gudangCount: number;
  canvasserItemsCount: number;
  lastUpdate: string;
}> {
  const lastUpdate = payload.lastUpdate || formatIndonesianDate();
  const sql = getNeonSql();

  if (!sql) {
    return {
      savedTo: 'validated_only',
      gudangCount: payload.gudang.length,
      canvasserItemsCount: payload.canvasserItems.length,
      lastUpdate,
    };
  }

  // 1. Collect unique products from gudang & canvasserItems
  const productMap = new Map<
    string,
    { nama: string; provider: string; jenis: string; tipe: string }
  >();

  for (const g of payload.gudang) {
    if (!g.nama) continue;
    productMap.set(g.nama.trim(), {
      nama: g.nama.trim(),
      provider: normalizeText(g.provider),
      jenis: normalizeSlug(g.jenis),
      tipe: normalizeText(g.tipe),
    });
  }
  for (const c of payload.canvasserItems) {
    if (!c.nama) continue;
    const nama = c.nama.trim();
    if (!productMap.has(nama)) {
      productMap.set(nama, {
        nama,
        provider: normalizeText(c.provider),
        jenis: normalizeSlug(c.jenis),
        tipe: normalizeText(c.tipe),
      });
    }
  }

  const productsArray = Array.from(productMap.values());
  if (productsArray.length > 0) {
    const names = productsArray.map((p) => p.nama);
    const providers = productsArray.map((p) => p.provider);
    const jenisList = productsArray.map((p) => p.jenis);
    const tipes = productsArray.map((p) => p.tipe);

    await sql`
      INSERT INTO public.products (nama, provider, jenis, tipe, updated_at)
      SELECT * FROM unnest(
        ${names}::text[],
        ${providers}::text[],
        ${jenisList}::text[],
        ${tipes}::text[],
        array_fill(NOW(), ARRAY[${productsArray.length}])
      )
      ON CONFLICT (nama) DO UPDATE SET
        provider = EXCLUDED.provider,
        jenis = EXCLUDED.jenis,
        tipe = EXCLUDED.tipe,
        updated_at = NOW()
    `;
  }

  const allProducts = (await sql`
    SELECT id, nama FROM public.products
  `) as Array<{ id: string; nama: string }>;

  const productIdByName = new Map<string, string>();
  for (const p of allProducts) {
    productIdByName.set(p.nama, p.id);
  }

  // 2. Upsert Warehouse Stocks (deduped by product_id)
  const warehouseByProduct = new Map<string, number>();
  for (const g of payload.gudang) {
    const productId = productIdByName.get(g.nama.trim());
    if (!productId) continue;
    warehouseByProduct.set(
      productId,
      Math.max(0, parseInt(String(g.stok), 10) || 0)
    );
  }

  const warehouseEntries = Array.from(warehouseByProduct.entries());
  if (warehouseEntries.length > 0) {
    const productIds = warehouseEntries.map(([id]) => id);
    const stoks = warehouseEntries.map(([, stok]) => stok);
    const labels = warehouseEntries.map(() => lastUpdate);

    if (payload.mode === 'replace') {
      await sql`
        DELETE FROM public.warehouse_stocks
        WHERE product_id <> ALL(${productIds}::uuid[])
      `;
    }

    await sql`
      INSERT INTO public.warehouse_stocks (product_id, stok, source_updated_label, updated_at)
      SELECT * FROM unnest(
        ${productIds}::uuid[],
        ${stoks}::int[],
        ${labels}::text[],
        array_fill(NOW(), ARRAY[${warehouseEntries.length}])
      )
      ON CONFLICT (product_id) DO UPDATE SET
        stok = EXCLUDED.stok,
        source_updated_label = EXCLUDED.source_updated_label,
        updated_at = NOW()
    `;
  }

  // 3. Upsert Canvassers
  const canvasserNames = Array.from(
    new Set(
      payload.canvasserItems
        .map((c) => c.canvasser?.trim())
        .filter((n): n is string => Boolean(n))
    )
  );

  if (canvasserNames.length > 0) {
    const labels = canvasserNames.map(() => lastUpdate);
    await sql`
      INSERT INTO public.canvassers (nama, last_sync_label, updated_at)
      SELECT * FROM unnest(
        ${canvasserNames}::text[],
        ${labels}::text[],
        array_fill(NOW(), ARRAY[${canvasserNames.length}])
      )
      ON CONFLICT (nama) DO UPDATE SET
        last_sync_label = EXCLUDED.last_sync_label,
        updated_at = NOW()
    `;
  }

  const allCanvassers = (await sql`
    SELECT id, nama FROM public.canvassers
  `) as Array<{ id: string; nama: string }>;

  const canvasserIdByName = new Map<string, string>();
  for (const c of allCanvassers) {
    canvasserIdByName.set(c.nama, c.id);
  }

  // 4. Upsert Serial Numbers in chunks of 500 (deduped by sn + product_id)
  const snMap = new Map<
    string,
    {
      sn: string;
      productId: string;
      canvasserId: string | null;
      lokasi: string;
      status: string;
      alokasiAwal: string | null;
    }
  >();

  for (const c of payload.canvasserItems) {
    const productId = productIdByName.get(c.nama.trim());
    const canvasserId = canvasserIdByName.get(c.canvasser.trim()) ?? null;
    if (!productId || !c.sn) continue;

    const sn = String(c.sn).trim();
    const validStatus =
      c.status === 'Sell In' || c.status === 'Gudang' ? c.status : 'Alokasi';
    snMap.set(`${sn}::${productId}`, {
      sn,
      productId,
      canvasserId,
      lokasi: canvasserId ? 'Canvasser' : 'Gudang',
      status: validStatus,
      alokasiAwal: c.alokasi ?? null,
    });
  }

  const snUpserts = Array.from(snMap.values());
  if (payload.mode === 'replace' && snUpserts.length > 0) {
    await sql`DELETE FROM public.serial_numbers`;
  }
  for (let i = 0; i < snUpserts.length; i += 500) {
    const chunk = snUpserts.slice(i, i + 500);
    const sns = chunk.map((item) => item.sn);
    const prodIds = chunk.map((item) => item.productId);
    const canvIds = chunk.map((item) => item.canvasserId);
    const lokasis = chunk.map((item) => item.lokasi);
    const statuses = chunk.map((item) => item.status);
    const alokasis = chunk.map((item) => item.alokasiAwal);

    await sql`
      INSERT INTO public.serial_numbers (
        sn, product_id, canvasser_id, lokasi, status, alokasi_awal, updated_at
      )
      SELECT
        t.sn,
        t.product_id,
        t.canvasser_id,
        t.lokasi,
        t.status::stock_item_status,
        t.alokasi_awal,
        NOW()
      FROM unnest(
        ${sns}::text[],
        ${prodIds}::uuid[],
        ${canvIds}::uuid[],
        ${lokasis}::text[],
        ${statuses}::text[],
        ${alokasis}::text[]
      ) AS t(sn, product_id, canvasser_id, lokasi, status, alokasi_awal)
      ON CONFLICT (sn, product_id) DO UPDATE SET
        canvasser_id = EXCLUDED.canvasser_id,
        lokasi = EXCLUDED.lokasi,
        status = EXCLUDED.status,
        alokasi_awal = EXCLUDED.alokasi_awal,
        updated_at = NOW()
    `;
  }

  // 5. Log Sync (hanya jika tidak dicatat di level orchestrator /api/sync/import)
  if (!payload.skipLog) {
    await recordSyncLog({
      source: payload.source,
      fileName: payload.fileName || '',
      fileSize: payload.fileSize || 0,
      syncMode: payload.mode || 'upsert',
      detectedSheets: (payload.detectedSheets ?? []).join(', '),
      lastUpdateLabel: lastUpdate,
      gudangCount: warehouseEntries.length,
      canvasserItemsCount: snUpserts.length,
      paymentsCount: 0,
      opnameCount: 0,
      uploadedBy: 'Admin',
      status: 'success',
      message: `Sinkronisasi berhasil (${warehouseEntries.length} produk gudang, ${snUpserts.length} SN canvasser).`,
    });
  }

  return {
    savedTo: 'neon',
    gudangCount: warehouseEntries.length,
    canvasserItemsCount: snUpserts.length,
    lastUpdate,
  };
}

export function firebaseRawToSyncPayload(
  raw: FirebaseRawPayload | null
): SyncPayload {
  const gudang: GudangItem[] = (raw?.Gudang ?? [])
    .filter(Boolean)
    .map((g) => ({
      nama: String(g.nama ?? '').trim(),
      provider: normalizeText(g.provider),
      jenis: normalizeSlug(g.jenis),
      tipe: normalizeText(g.tipe),
      stok: parseInt(String(g.stok ?? 0), 10) || 0,
    }))
    .filter((g) => g.nama.length > 0);

  const canvasserItems: SyncCanvasserRawItem[] = [];
  if (raw?.Canvasser) {
    for (const [canvasser, list] of Object.entries(raw.Canvasser)) {
      if (!Array.isArray(list)) continue;
      for (const item of list) {
        if (!item?.nama || !item?.sn) continue;
        canvasserItems.push({
          canvasser,
          nama: String(item.nama).trim(),
          provider: normalizeText(item.provider),
          jenis: normalizeSlug(item.jenis),
          tipe: normalizeText(item.tipe),
          sn: String(item.sn).trim(),
          status: item.status || 'Alokasi',
          alokasi: item.alokasi,
        });
      }
    }
  }

  return {
    source: 'firebase_bridge',
    lastUpdate: raw?.LastUpdate || formatIndonesianDate(),
    gudang,
    canvasserItems,
  };
}

// ============================================================
// STOCK OPNAME STORAGE (Neon PostgreSQL + Local JSON Fallback)
// ============================================================

const LOCAL_OPNAME_PATH = path.join(process.cwd(), 'data', 'local-opnames.json');

async function readLocalOpnames(): Promise<StockOpnameRecord[]> {
  try {
    const raw = await fs.readFile(LOCAL_OPNAME_PATH, 'utf-8');
    return JSON.parse(raw) as StockOpnameRecord[];
  } catch {
    return [];
  }
}

async function writeLocalOpnames(records: StockOpnameRecord[]): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_OPNAME_PATH), { recursive: true });
  await fs.writeFile(
    LOCAL_OPNAME_PATH,
    JSON.stringify(records, null, 2),
    'utf-8'
  );
}

function normalizeDateString(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val);
  return str.length >= 10 ? str.slice(0, 10) : str;
}

export async function listStockOpnames(filters?: {
  date?: string;
  location?: string;
}): Promise<{ records: StockOpnameRecord[]; storage: 'neon' | 'local_file' }> {
  const sql = getNeonSql();

  if (sql) {
    try {
      const dateFilter = filters?.date?.trim() || null;
      const locFilter =
        filters?.location && filters.location !== 'All'
          ? filters.location.trim()
          : null;

      const opnameRows = (await sql`
        SELECT id, kode, tanggal, lokasi, status, catatan_umum, created_by_name, created_at
        FROM public.stock_opnames
        WHERE (${dateFilter}::date IS NULL OR tanggal = ${dateFilter}::date)
          AND (${locFilter}::text IS NULL OR lokasi = ${locFilter})
        ORDER BY tanggal DESC, created_at DESC
      `) as Array<Record<string, unknown>>;

      const opnameIds = opnameRows.map((r) => String(r.id));
      const itemsByOpname = new Map<string, StockOpnameRecord['items']>();

      if (opnameIds.length > 0) {
        const itemRows = (await sql`
          SELECT id, opname_id, product_name, system_stock, physical_stock, variance, note
          FROM public.stock_opname_items
          WHERE opname_id = ANY(${opnameIds}::uuid[])
        `) as Array<Record<string, unknown>>;

        for (const item of itemRows) {
          const opId = String(item.opname_id);
          const list = itemsByOpname.get(opId) ?? [];
          list.push({
            id: String(item.id),
            name: String(item.product_name),
            system: Number(item.system_stock ?? 0),
            physical: Number(item.physical_stock ?? 0),
            variance: Number(item.variance ?? 0),
            note: String(item.note ?? ''),
          });
          itemsByOpname.set(opId, list);
        }
      }

      const records: StockOpnameRecord[] = opnameRows.map((row) => ({
        id: String(row.id),
        kode: String(row.kode),
        date: normalizeDateString(row.tanggal),
        location: String(row.lokasi),
        status: (row.status as StockOpnameRecord['status']) || 'valid',
        catatanUmum: row.catatan_umum ? String(row.catatan_umum) : '',
        createdByName: row.created_by_name
          ? String(row.created_by_name)
          : 'Admin',
        createdAt: row.created_at ? String(row.created_at) : undefined,
        items: itemsByOpname.get(String(row.id)) ?? [],
      }));

      return { records, storage: 'neon' };
    } catch (err) {
      console.error('[Neon listStockOpnames fallback]', err);
    }
  }

  let records = await readLocalOpnames();
  if (filters?.date) {
    records = records.filter((r) => r.date === filters.date);
  }
  if (filters?.location && filters.location !== 'All') {
    records = records.filter((r) => r.location === filters.location);
  }
  records.sort((a, b) => b.date.localeCompare(a.date));
  return { records, storage: 'local_file' };
}

export async function saveStockOpname(
  input: Omit<StockOpnameRecord, 'id' | 'kode' | 'status'> & {
    id?: string;
    createdById?: string | null;
  }
): Promise<{ record: StockOpnameRecord; storage: 'neon' | 'local_file' }> {
  const hasVariance = input.items.some((i) => i.physical !== i.system);
  const status: StockOpnameRecord['status'] = hasVariance
    ? 'perlu_cek'
    : 'valid';

  const sql = getNeonSql();

  if (sql) {
    try {
      let header: Record<string, unknown> | undefined;

      if (input.id) {
        const updatedRows = (await sql`
          UPDATE public.stock_opnames
          SET
            tanggal = ${input.date}::date,
            lokasi = ${input.location},
            status = ${status}::opname_status,
            catatan_umum = ${input.catatanUmum ?? ''},
            updated_at = NOW()
          WHERE id = ${input.id}::uuid
          RETURNING id, kode, tanggal, lokasi, status, catatan_umum, created_by_name, created_at
        `) as Array<Record<string, unknown>>;

        header = updatedRows[0];
        if (header) {
          await sql`
            DELETE FROM public.stock_opname_items
            WHERE opname_id = ${String(header.id)}::uuid
          `;
        }
      } else {
        const kode = `SO-${input.date.replace(/-/g, '')}-${Math.floor(
          100 + Math.random() * 900
        )}`;
        const createdRows = (await sql`
          INSERT INTO public.stock_opnames (
            kode, tanggal, lokasi, status, catatan_umum, created_by, created_by_name
          )
          VALUES (
            ${kode},
            ${input.date}::date,
            ${input.location},
            ${status}::opname_status,
            ${input.catatanUmum ?? ''},
            ${input.createdById ?? null},
            ${input.createdByName || 'Admin'}
          )
          RETURNING id, kode, tanggal, lokasi, status, catatan_umum, created_by_name, created_at
        `) as Array<Record<string, unknown>>;

        header = createdRows[0];
      }

      if (header) {
        const opnameId = String(header.id);
        if (input.items.length > 0) {
          const names = input.items.map((i) => i.name);
          const systems = input.items.map((i) => i.system);
          const physicals = input.items.map((i) => i.physical);
          const notes = input.items.map((i) => i.note ?? '');

          await sql`
            INSERT INTO public.stock_opname_items (
              opname_id, product_name, system_stock, physical_stock, note
            )
            SELECT
              ${opnameId}::uuid,
              t.product_name,
              t.system_stock,
              t.physical_stock,
              t.note
            FROM unnest(
              ${names}::text[],
              ${systems}::int[],
              ${physicals}::int[],
              ${notes}::text[]
            ) AS t(product_name, system_stock, physical_stock, note)
          `;
        }

        return {
          storage: 'neon',
          record: {
            id: opnameId,
            kode: String(header.kode),
            date: normalizeDateString(header.tanggal),
            location: String(header.lokasi),
            status: header.status as StockOpnameRecord['status'],
            catatanUmum: header.catatan_umum ? String(header.catatan_umum) : '',
            createdByName: header.created_by_name
              ? String(header.created_by_name)
              : 'Admin',
            createdAt: header.created_at
              ? String(header.created_at)
              : undefined,
            items: input.items.map((i) => ({
              ...i,
              variance: i.physical - i.system,
            })),
          },
        };
      }
    } catch (err) {
      console.error('[Neon saveStockOpname fallback]', err);
    }
  }

  // Fallback local JSON persistence (dev mode sebelum DATABASE_URL diisi)
  const records = await readLocalOpnames();
  if (input.id) {
    const idx = records.findIndex((r) => r.id === input.id);
    if (idx !== -1) {
      const updated: StockOpnameRecord = {
        ...records[idx],
        date: input.date,
        location: input.location,
        status,
        catatanUmum: input.catatanUmum,
        items: input.items.map((i) => ({
          ...i,
          variance: i.physical - i.system,
        })),
      };
      records[idx] = updated;
      await writeLocalOpnames(records);
      return { record: updated, storage: 'local_file' };
    }
  }

  const newRecord: StockOpnameRecord = {
    id: crypto.randomUUID(),
    kode: `SO-${input.date.replace(/-/g, '')}-${String(
      records.length + 1
    ).padStart(3, '0')}`,
    date: input.date,
    location: input.location,
    status,
    catatanUmum: input.catatanUmum,
    createdByName: input.createdByName || 'Admin',
    createdAt: new Date().toISOString(),
    items: input.items.map((i) => ({
      ...i,
      variance: i.physical - i.system,
    })),
  };

  records.unshift(newRecord);
  await writeLocalOpnames(records);
  return { record: newRecord, storage: 'local_file' };
}

export async function deleteStockOpname(
  id: string
): Promise<{ deleted: boolean; storage: 'neon' | 'local_file' }> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await sql`
        DELETE FROM public.stock_opnames WHERE id = ${id}::uuid
      `;
      return { deleted: true, storage: 'neon' };
    } catch (err) {
      console.error('[Neon deleteStockOpname fallback]', err);
    }
  }

  const records = await readLocalOpnames();
  const next = records.filter((r) => r.id !== id);
  await writeLocalOpnames(next);
  return { deleted: next.length < records.length, storage: 'local_file' };
}

export async function syncOpnamesFromExcel(
  items: SyncOpnameRawItem[],
  options?: {
    mode?: SyncMode;
    createdById?: string | null;
    createdByName?: string;
  }
): Promise<{
  storage: 'neon' | 'local_file';
  opnameCount: number;
  itemCount: number;
}> {
  const grouped = new Map<
    string,
    {
      kode?: string;
      date: string;
      location: string;
      items: Array<{
        name: string;
        system: number;
        physical: number;
        note: string;
      }>;
    }
  >();

  for (const row of items) {
    if (!row.date || !row.location || !row.productName) continue;
    const groupKey = row.kode?.trim()
      ? `kode::${row.kode.trim()}`
      : `loc::${row.date.trim()}::${row.location.trim().toLowerCase()}`;

    const existingGroup = grouped.get(groupKey);
    const entry = {
      name: row.productName.trim(),
      system: Math.max(0, Math.round(Number(row.system) || 0)),
      physical: Math.max(0, Math.round(Number(row.physical) || 0)),
      note: (row.note ?? '').trim(),
    };

    if (existingGroup) {
      existingGroup.items.push(entry);
    } else {
      grouped.set(groupKey, {
        kode: row.kode?.trim() || undefined,
        date: row.date.trim(),
        location: row.location.trim(),
        items: [entry],
      });
    }
  }

  const groups = Array.from(grouped.values());
  if (groups.length === 0) {
    return {
      storage: getNeonSql() ? 'neon' : 'local_file',
      opnameCount: 0,
      itemCount: 0,
    };
  }

  const { records: existingOpnames } = await listStockOpnames();
  const byKode = new Map(existingOpnames.map((r) => [r.kode, r]));
  const byDateLoc = new Map(
    existingOpnames.map((r) => [`${r.date}::${r.location.toLowerCase()}`, r])
  );

  let lastStorage: 'neon' | 'local_file' = 'local_file';
  let totalItems = 0;

  for (const g of groups) {
    const matched =
      (g.kode ? byKode.get(g.kode) : undefined) ??
      byDateLoc.get(`${g.date}::${g.location.toLowerCase()}`);

    const res = await saveStockOpname({
      id: matched?.id,
      date: g.date,
      location: g.location,
      catatanUmum: matched?.catatanUmum || 'Import Excel Admin',
      createdById: options?.createdById ?? null,
      createdByName: options?.createdByName || 'Admin',
      items: g.items,
    });
    lastStorage = res.storage;
    totalItems += g.items.length;
  }

  return {
    storage: lastStorage,
    opnameCount: groups.length,
    itemCount: totalItems,
  };
}

const LOCAL_SYNC_LOGS_PATH = path.join(
  process.cwd(),
  'data',
  'local-sync-logs.json'
);

let syncLogSchemaReady: Promise<void> | null = null;

async function ensureSyncLogsSchema(): Promise<void> {
  const sql = getNeonSql();
  if (!sql) return;

  if (!syncLogSchemaReady) {
    syncLogSchemaReady = (async () => {
      try {
        await sql`
          ALTER TABLE public.sync_logs
            ADD COLUMN IF NOT EXISTS file_name TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS file_size INTEGER DEFAULT 0,
            ADD COLUMN IF NOT EXISTS sync_mode TEXT DEFAULT 'upsert',
            ADD COLUMN IF NOT EXISTS detected_sheets TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS payments_count INTEGER DEFAULT 0,
            ADD COLUMN IF NOT EXISTS opname_count INTEGER DEFAULT 0,
            ADD COLUMN IF NOT EXISTS uploaded_by TEXT DEFAULT 'Admin'
        `;
      } catch (err) {
        syncLogSchemaReady = null;
        console.warn('[ensureSyncLogsSchema warning]', err);
      }
    })();
  }

  await syncLogSchemaReady;
}

async function readLocalSyncLogs(): Promise<SyncLogEntry[]> {
  try {
    const raw = await fs.readFile(LOCAL_SYNC_LOGS_PATH, 'utf-8');
    return JSON.parse(raw) as SyncLogEntry[];
  } catch {
    return [];
  }
}

async function writeLocalSyncLogs(logs: SyncLogEntry[]): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_SYNC_LOGS_PATH), { recursive: true });
  await fs.writeFile(
    LOCAL_SYNC_LOGS_PATH,
    JSON.stringify(logs.slice(0, 100), null, 2),
    'utf-8'
  );
}

export async function recordSyncLog(input: {
  source: string;
  fileName?: string;
  fileSize?: number;
  syncMode?: string;
  detectedSheets?: string;
  lastUpdateLabel?: string | null;
  gudangCount?: number;
  canvasserItemsCount?: number;
  paymentsCount?: number;
  opnameCount?: number;
  uploadedBy?: string;
  status?: string;
  message?: string;
}): Promise<SyncLogEntry> {
  const entry: SyncLogEntry = {
    id: crypto.randomUUID(),
    source: input.source,
    fileName: (input.fileName ?? '').trim(),
    fileSize: Math.max(0, Math.round(input.fileSize ?? 0)),
    syncMode: input.syncMode || 'upsert',
    detectedSheets: (input.detectedSheets ?? '').trim(),
    lastUpdateLabel: input.lastUpdateLabel ?? formatIndonesianDate(),
    gudangCount: input.gudangCount ?? 0,
    canvasserItemsCount: input.canvasserItemsCount ?? 0,
    paymentsCount: input.paymentsCount ?? 0,
    opnameCount: input.opnameCount ?? 0,
    uploadedBy: input.uploadedBy || 'Admin',
    status: input.status || 'success',
    message: input.message ?? null,
    createdAt: new Date().toISOString(),
  };

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureSyncLogsSchema();
      const rows = (await sql`
        INSERT INTO public.sync_logs (
          source, file_name, file_size, sync_mode, detected_sheets,
          last_update_label, gudang_count, canvasser_items_count,
          payments_count, opname_count, uploaded_by, status, message
        )
        VALUES (
          ${entry.source},
          ${entry.fileName},
          ${entry.fileSize},
          ${entry.syncMode},
          ${entry.detectedSheets},
          ${entry.lastUpdateLabel},
          ${entry.gudangCount},
          ${entry.canvasserItemsCount},
          ${entry.paymentsCount},
          ${entry.opnameCount},
          ${entry.uploadedBy},
          ${entry.status},
          ${entry.message}
        )
        RETURNING id, created_at
      `) as Array<{ id: string; created_at: string }>;

      if (rows[0]) {
        return {
          ...entry,
          id: String(rows[0].id),
          createdAt: String(rows[0].created_at),
        };
      }
    } catch (err) {
      console.error('[Neon recordSyncLog fallback]', err);
    }
  }

  const existing = await readLocalSyncLogs();
  existing.unshift(entry);
  await writeLocalSyncLogs(existing);
  return entry;
}

export async function listSyncLogs(limit = 50): Promise<SyncLogEntry[]> {
  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureSyncLogsSchema();
      const rows = (await sql`
        SELECT
          id, source, file_name, file_size, sync_mode, detected_sheets,
          last_update_label, gudang_count, canvasser_items_count,
          payments_count, opname_count, uploaded_by, status, message, created_at
        FROM public.sync_logs
        ORDER BY created_at DESC
        LIMIT ${limit}
      `) as Array<Record<string, unknown>>;

      return rows.map((r) => ({
        id: String(r.id),
        source: String(r.source ?? ''),
        fileName: r.file_name ? String(r.file_name) : '',
        fileSize: Number(r.file_size ?? 0),
        syncMode: r.sync_mode ? String(r.sync_mode) : 'upsert',
        detectedSheets: r.detected_sheets ? String(r.detected_sheets) : '',
        lastUpdateLabel: r.last_update_label
          ? String(r.last_update_label)
          : null,
        gudangCount: Number(r.gudang_count ?? 0),
        canvasserItemsCount: Number(r.canvasser_items_count ?? 0),
        paymentsCount: Number(r.payments_count ?? 0),
        opnameCount: Number(r.opname_count ?? 0),
        uploadedBy: r.uploaded_by ? String(r.uploaded_by) : 'Admin',
        status: String(r.status ?? 'success'),
        message: r.message ? String(r.message) : null,
        createdAt: r.created_at
          ? String(r.created_at)
          : new Date().toISOString(),
      }));
    } catch (err) {
      console.warn('[Neon listSyncLogs fallback]', err);
    }
  }

  const localLogs = await readLocalSyncLogs();
  return localLogs.slice(0, limit);
}

// ============================================================
// ADMIN DIRECT EDIT: STOK GUDANG & SN CANVASSER
// ============================================================

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isValidUuid(val: string | null | undefined): val is string {
  return typeof val === 'string' && UUID_REGEX.test(val.trim());
}

export async function saveGudangItemAdmin(input: {
  id?: string;
  originalNama?: string;
  nama: string;
  provider: string;
  jenis: string;
  tipe: string;
  stok: number;
}): Promise<{ item: GudangItem; created: boolean }> {
  const sql = getNeonSql();
  if (!sql) {
    throw new Error(
      'Database Neon belum dikonfigurasi. Edit Stok Gudang memerlukan koneksi database aktif.'
    );
  }

  const nama = input.nama.trim();
  if (!nama) {
    throw new Error('Nama produk wajib diisi.');
  }
  const provider = normalizeText(input.provider || 'lainnya') || 'lainnya';
  const jenis = normalizeSlug(input.jenis || 'kartu-perdana') || 'kartu-perdana';
  const tipe = normalizeText(input.tipe || 'paket') || 'paket';
  const stok = Math.max(0, Math.round(Number(input.stok) || 0));
  const label = formatIndonesianDate();

  let targetProductId: string | null = null;
  if (isValidUuid(input.id)) {
    const found = (await sql`
      SELECT id FROM public.products WHERE id = ${input.id.trim()}::uuid LIMIT 1
    `) as Array<{ id: string }>;
    targetProductId = found[0]?.id ?? null;
  }

  if (!targetProductId && input.originalNama?.trim()) {
    const foundByName = (await sql`
      SELECT id FROM public.products WHERE nama = ${input.originalNama.trim()} LIMIT 1
    `) as Array<{ id: string }>;
    targetProductId = foundByName[0]?.id ?? null;
  }

  let created = false;

  if (targetProductId) {
    const conflict = (await sql`
      SELECT id FROM public.products
      WHERE nama = ${nama} AND id <> ${targetProductId}::uuid
      LIMIT 1
    `) as Array<{ id: string }>;
    if (conflict[0]) {
      throw new Error(
        `Nama produk "${nama}" sudah digunakan oleh SKU lain. Gunakan nama berbeda.`
      );
    }

    await sql`
      UPDATE public.products
      SET
        nama = ${nama},
        provider = ${provider},
        jenis = ${jenis},
        tipe = ${tipe},
        updated_at = NOW()
      WHERE id = ${targetProductId}::uuid
    `;
  } else {
    const existingByNewName = (await sql`
      SELECT id FROM public.products WHERE nama = ${nama} LIMIT 1
    `) as Array<{ id: string }>;

    if (existingByNewName[0]) {
      targetProductId = existingByNewName[0].id;
      await sql`
        UPDATE public.products
        SET
          provider = ${provider},
          jenis = ${jenis},
          tipe = ${tipe},
          updated_at = NOW()
        WHERE id = ${targetProductId}::uuid
      `;
    } else {
      const inserted = (await sql`
        INSERT INTO public.products (nama, provider, jenis, tipe, updated_at)
        VALUES (${nama}, ${provider}, ${jenis}, ${tipe}, NOW())
        RETURNING id
      `) as Array<{ id: string }>;
      targetProductId = inserted[0]?.id ?? null;
      created = true;
    }
  }

  if (!targetProductId) {
    throw new Error('Gagal menyimpan data produk ke database.');
  }

  await sql`
    INSERT INTO public.warehouse_stocks (product_id, stok, source_updated_label, updated_at)
    VALUES (${targetProductId}::uuid, ${stok}, ${label}, NOW())
    ON CONFLICT (product_id) DO UPDATE SET
      stok = EXCLUDED.stok,
      source_updated_label = EXCLUDED.source_updated_label,
      updated_at = NOW()
  `;

  return {
    created,
    item: {
      id: targetProductId,
      nama,
      provider,
      jenis,
      tipe,
      stok,
    },
  };
}

export async function deleteGudangItemAdmin(input: {
  id?: string;
  nama?: string;
}): Promise<{ deleted: boolean; nama: string }> {
  const sql = getNeonSql();
  if (!sql) {
    throw new Error(
      'Database Neon belum dikonfigurasi. Hapus Stok Gudang memerlukan koneksi database aktif.'
    );
  }

  let product: { id: string; nama: string } | null = null;
  if (isValidUuid(input.id)) {
    const rows = (await sql`
      SELECT id, nama FROM public.products WHERE id = ${input.id.trim()}::uuid LIMIT 1
    `) as Array<{ id: string; nama: string }>;
    product = rows[0] ?? null;
  }
  if (!product && input.nama?.trim()) {
    const rows = (await sql`
      SELECT id, nama FROM public.products WHERE nama = ${input.nama.trim()} LIMIT 1
    `) as Array<{ id: string; nama: string }>;
    product = rows[0] ?? null;
  }

  if (!product) {
    return { deleted: false, nama: input.nama?.trim() || '' };
  }

  await sql`
    DELETE FROM public.warehouse_stocks
    WHERE product_id = ${product.id}::uuid
  `;

  // Hapus master product hanya jika tidak sedang dipakai oleh tabel serial_numbers
  const snRef = (await sql`
    SELECT COUNT(*)::int AS cnt
    FROM public.serial_numbers
    WHERE product_id = ${product.id}::uuid
  `) as Array<{ cnt: number }>;

  if ((snRef[0]?.cnt ?? 0) === 0) {
    await sql`
      DELETE FROM public.products WHERE id = ${product.id}::uuid
    `;
  }

  return { deleted: true, nama: product.nama };
}

export interface CanvasserSnUpdateItem {
  rowId?: string;
  originalSn: string;
  sn: string;
  status: 'Alokasi' | 'Sell In' | 'Gudang';
  canvasser: string;
  alokasiAwal?: string | null;
}

export interface CanvasserSnCreateItem {
  sn: string;
  status: 'Alokasi' | 'Sell In' | 'Gudang';
  canvasser: string;
  alokasiAwal?: string | null;
}

export interface CanvasserSnDeleteItem {
  rowId?: string;
  sn: string;
}

function normalizeSnStatus(raw: string): 'Alokasi' | 'Sell In' | 'Gudang' {
  if (raw === 'Sell In') return 'Sell In';
  if (raw === 'Gudang') return 'Gudang';
  return 'Alokasi';
}

export async function batchEditCanvasserSnAdmin(input: {
  productId?: string;
  productName: string;
  provider?: string;
  jenis?: string;
  tipe?: string;
  updates: CanvasserSnUpdateItem[];
  creates: CanvasserSnCreateItem[];
  deletes: CanvasserSnDeleteItem[];
}): Promise<{
  updatedCount: number;
  createdCount: number;
  deletedCount: number;
}> {
  const sql = getNeonSql();
  if (!sql) {
    throw new Error(
      'Database Neon belum dikonfigurasi. Edit SN Canvasser memerlukan koneksi database aktif.'
    );
  }

  const productName = input.productName.trim();
  if (!productName) {
    throw new Error('Nama produk wajib diberikan.');
  }

  let productId: string | null = null;
  if (isValidUuid(input.productId)) {
    const found = (await sql`
      SELECT id FROM public.products WHERE id = ${input.productId.trim()}::uuid LIMIT 1
    `) as Array<{ id: string }>;
    productId = found[0]?.id ?? null;
  }
  if (!productId) {
    const foundByName = (await sql`
      SELECT id FROM public.products WHERE nama = ${productName} LIMIT 1
    `) as Array<{ id: string }>;
    productId = foundByName[0]?.id ?? null;
  }
  if (!productId) {
    const inserted = (await sql`
      INSERT INTO public.products (nama, provider, jenis, tipe, updated_at)
      VALUES (
        ${productName},
        ${normalizeText(input.provider || 'lainnya') || 'lainnya'},
        ${normalizeSlug(input.jenis || 'kartu-perdana') || 'kartu-perdana'},
        ${normalizeText(input.tipe || 'paket') || 'paket'},
        NOW()
      )
      RETURNING id
    `) as Array<{ id: string }>;
    productId = inserted[0]?.id ?? null;
  }

  if (!productId) {
    throw new Error(`Produk "${productName}" tidak ditemukan di database.`);
  }

  // Ensure all target canvassers exist
  const targetCanvassers = new Set<string>();
  for (const u of input.updates) {
    const c = u.canvasser.trim();
    if (c && c.toLowerCase() !== 'gudang' && u.status !== 'Gudang') {
      targetCanvassers.add(c);
    }
  }
  for (const cr of input.creates) {
    const c = cr.canvasser.trim();
    if (c && c.toLowerCase() !== 'gudang' && cr.status !== 'Gudang') {
      targetCanvassers.add(c);
    }
  }

  const canvasserList = Array.from(targetCanvassers);
  if (canvasserList.length > 0) {
    const label = formatIndonesianDate();
    const labels = canvasserList.map(() => label);
    await sql`
      INSERT INTO public.canvassers (nama, last_sync_label, updated_at)
      SELECT * FROM unnest(
        ${canvasserList}::text[],
        ${labels}::text[],
        array_fill(NOW(), ARRAY[${canvasserList.length}])
      )
      ON CONFLICT (nama) DO UPDATE SET
        last_sync_label = EXCLUDED.last_sync_label,
        updated_at = NOW()
    `;
  }

  const allCanvassers = (await sql`
    SELECT id, nama FROM public.canvassers
  `) as Array<{ id: string; nama: string }>;
  const canvasserIdByName = new Map<string, string>();
  for (const c of allCanvassers) {
    canvasserIdByName.set(c.nama, c.id);
  }

  // Load current SNs for this product
  const existingProductSns = (await sql`
    SELECT id, sn
    FROM public.serial_numbers
    WHERE product_id = ${productId}::uuid
  `) as Array<{ id: string; sn: string }>;
  const existingById = new Map(existingProductSns.map((r) => [r.id, r]));
  const existingBySn = new Map(existingProductSns.map((r) => [r.sn, r]));

  // Resolve deletes
  const deleteIds = new Set<string>();
  for (const d of input.deletes) {
    if (isValidUuid(d.rowId) && existingById.has(d.rowId.trim())) {
      deleteIds.add(d.rowId.trim());
    } else if (d.sn?.trim()) {
      const match = existingBySn.get(d.sn.trim());
      if (match) deleteIds.add(match.id);
    }
  }

  // Resolve updates
  const resolvedUpdates: Array<{
    rowId: string;
    oldSn: string;
    sn: string;
    status: 'Alokasi' | 'Sell In' | 'Gudang';
    canvasserId: string | null;
    lokasi: 'Canvasser' | 'Gudang';
    alokasiAwal: string | null;
  }> = [];
  const updatingRowIds = new Set<string>();

  for (const u of input.updates) {
    const cleanSn = u.sn.trim();
    if (!cleanSn) {
      throw new Error('Nomor SN/MSISDN tidak boleh kosong.');
    }
    const existingRow =
      (isValidUuid(u.rowId) ? existingById.get(u.rowId.trim()) : undefined) ??
      existingBySn.get(u.originalSn.trim());
    if (!existingRow || deleteIds.has(existingRow.id)) continue;

    const status = normalizeSnStatus(u.status);
    const cleanCanv = u.canvasser.trim();
    const isGudang =
      status === 'Gudang' || !cleanCanv || cleanCanv.toLowerCase() === 'gudang';
    const canvId = isGudang ? null : canvasserIdByName.get(cleanCanv) ?? null;

    updatingRowIds.add(existingRow.id);
    resolvedUpdates.push({
      rowId: existingRow.id,
      oldSn: existingRow.sn,
      sn: cleanSn,
      status,
      canvasserId: canvId,
      lokasi: canvId ? 'Canvasser' : 'Gudang',
      alokasiAwal: u.alokasiAwal?.trim() || null,
    });
  }

  // Validate SN uniqueness across untouched + updated + created rows for this product
  const occupiedSns = new Set<string>();
  for (const row of existingProductSns) {
    if (!deleteIds.has(row.id) && !updatingRowIds.has(row.id)) {
      occupiedSns.add(row.sn);
    }
  }
  for (const u of resolvedUpdates) {
    if (occupiedSns.has(u.sn)) {
      throw new Error(
        `SN "${u.sn}" duplikat atau sudah terdaftar untuk produk "${productName}".`
      );
    }
    occupiedSns.add(u.sn);
  }

  const resolvedCreates: Array<{
    sn: string;
    status: 'Alokasi' | 'Sell In' | 'Gudang';
    canvasserId: string | null;
    lokasi: 'Canvasser' | 'Gudang';
    alokasiAwal: string | null;
  }> = [];

  for (const cr of input.creates) {
    const cleanSn = cr.sn.trim();
    if (!cleanSn) continue;
    if (occupiedSns.has(cleanSn)) {
      throw new Error(
        `SN baru "${cleanSn}" sudah terdaftar untuk produk "${productName}".`
      );
    }
    occupiedSns.add(cleanSn);

    const status = normalizeSnStatus(cr.status);
    const cleanCanv = cr.canvasser.trim();
    const isGudang =
      status === 'Gudang' || !cleanCanv || cleanCanv.toLowerCase() === 'gudang';
    const canvId = isGudang ? null : canvasserIdByName.get(cleanCanv) ?? null;

    resolvedCreates.push({
      sn: cleanSn,
      status,
      canvasserId: canvId,
      lokasi: canvId ? 'Canvasser' : 'Gudang',
      alokasiAwal: cr.alokasiAwal?.trim() || null,
    });
  }

  // 1. Delete rows
  const deleteIdList = Array.from(deleteIds);
  if (deleteIdList.length > 0) {
    await sql`
      DELETE FROM public.serial_numbers
      WHERE product_id = ${productId}::uuid
        AND id = ANY(${deleteIdList}::uuid[])
    `;
  }

  // 2. Update rows (two-phase SN rename to prevent swap UNIQUE collisions)
  if (resolvedUpdates.length > 0) {
    const renamedUpdates = resolvedUpdates.filter((u) => u.sn !== u.oldSn);
    if (renamedUpdates.length > 0) {
      const tmpIds = renamedUpdates.map((u) => u.rowId);
      const tmpSns = renamedUpdates.map(
        (u) => `__tmp_${u.rowId}_${Date.now()}`
      );
      await sql`
        UPDATE public.serial_numbers AS s
        SET sn = t.sn
        FROM unnest(${tmpIds}::uuid[], ${tmpSns}::text[]) AS t(id, sn)
        WHERE s.id = t.id AND s.product_id = ${productId}::uuid
      `;
    }

    for (let i = 0; i < resolvedUpdates.length; i += 200) {
      const chunk = resolvedUpdates.slice(i, i + 200);
      const ids = chunk.map((u) => u.rowId);
      const sns = chunk.map((u) => u.sn);
      const canvIds = chunk.map((u) => u.canvasserId);
      const lokasis = chunk.map((u) => u.lokasi);
      const statuses = chunk.map((u) => u.status);
      const alokasis = chunk.map((u) => u.alokasiAwal);

      await sql`
        UPDATE public.serial_numbers AS s
        SET
          sn = t.sn,
          canvasser_id = t.canvasser_id,
          lokasi = t.lokasi,
          status = t.status::stock_item_status,
          alokasi_awal = t.alokasi_awal,
          updated_at = NOW()
        FROM unnest(
          ${ids}::uuid[],
          ${sns}::text[],
          ${canvIds}::uuid[],
          ${lokasis}::text[],
          ${statuses}::text[],
          ${alokasis}::text[]
        ) AS t(id, sn, canvasser_id, lokasi, status, alokasi_awal)
        WHERE s.id = t.id AND s.product_id = ${productId}::uuid
      `;
    }
  }

  // 3. Insert newly created SNs
  if (resolvedCreates.length > 0) {
    for (let i = 0; i < resolvedCreates.length; i += 200) {
      const chunk = resolvedCreates.slice(i, i + 200);
      const sns = chunk.map((c) => c.sn);
      const canvIds = chunk.map((c) => c.canvasserId);
      const lokasis = chunk.map((c) => c.lokasi);
      const statuses = chunk.map((c) => c.status);
      const alokasis = chunk.map((c) => c.alokasiAwal);

      await sql`
        INSERT INTO public.serial_numbers (
          sn, product_id, canvasser_id, lokasi, status, alokasi_awal, updated_at
        )
        SELECT
          t.sn,
          ${productId}::uuid,
          t.canvasser_id,
          t.lokasi,
          t.status::stock_item_status,
          t.alokasi_awal,
          NOW()
        FROM unnest(
          ${sns}::text[],
          ${canvIds}::uuid[],
          ${lokasis}::text[],
          ${statuses}::text[],
          ${alokasis}::text[]
        ) AS t(sn, canvasser_id, lokasi, status, alokasi_awal)
      `;
    }
  }

  return {
    updatedCount: resolvedUpdates.length,
    createdCount: resolvedCreates.length,
    deletedCount: deleteIdList.length,
  };
}
