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
  SyncPayload,
} from '@/types/stock';
import {
  createSupabaseAdminClient,
  createSupabaseServerClient,
} from '@/lib/supabase/server';
import {
  getFirebaseEndpoint,
  isSupabaseConfigured,
} from '@/lib/supabase/config';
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
    id: 'sys-v3',
    judul: 'Sistem STOK GUDANG | PPU V3 Aktif',
    isi: 'Aplikasi kini berjalan di arsitektur Next.js + TypeScript dengan server-side bridge aman, Stock Opname permanen, serta fitur Import Excel & Sync Google Sheets.',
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

        grouped[key].items.push({
          id: String(item.sn ?? '').trim(),
          status: item.status ?? 'Alokasi',
          alokasiAwal: item.alokasi ?? null,
        });
      }
    }
  }

  const announcements: Announcement[] =
    dbData?.Pengumuman && dbData.Pengumuman.length > 0
      ? dbData.Pengumuman.map((a, idx) => ({
          id: `fb-ann-${idx}`,
          judul: a.Judul || 'Pengumuman',
          isi: a.Isi || '',
          tipe: normalizeText(a.Tipe) || 'info',
          tanggal: a.Tanggal || lastUpdate,
        }))
      : DEFAULT_ANNOUNCEMENTS;

  return {
    source: 'firebase_bridge',
    supabaseConfigured: isSupabaseConfigured(),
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

async function fetchFromSupabase(): Promise<StockDataset | null> {
  const client =
    createSupabaseAdminClient() ?? (await createSupabaseServerClient());
  if (!client) return null;

  const [
    { data: warehouseRows, error: wErr },
    { data: snRows, error: snErr },
    { data: annRows },
    { data: syncLogRows },
  ] = await Promise.all([
    client
      .from('warehouse_stocks')
      .select(
        'stok, source_updated_label, updated_at, products(id, nama, provider, jenis, tipe, display_group)'
      ),
    client
      .from('serial_numbers')
      .select(
        'sn, lokasi, status, alokasi_awal, products(nama, provider, jenis, tipe), canvassers(nama, last_sync_label)'
      ),
    client
      .from('announcements')
      .select('id, judul, isi, tipe, created_at')
      .eq('is_active', true)
      .order('created_at', { ascending: false }),
    client
      .from('sync_logs')
      .select('last_update_label, created_at')
      .order('created_at', { ascending: false })
      .limit(1),
  ]);

  if (wErr || snErr || !warehouseRows || warehouseRows.length === 0) {
    // Jika tabel masih kosong, fallback ke Firebase Bridge agar dashboard langsung tampil
    return null;
  }

  const latestSyncLabel =
    syncLogRows?.[0]?.last_update_label ||
    warehouseRows[0]?.source_updated_label ||
    formatIndonesianDate();

  const gudangSummary: GudangItem[] = warehouseRows
    .map((row: Record<string, unknown>) => {
      const prod = row.products as Record<string, unknown> | null;
      if (!prod?.nama) return null;
      return {
        id: String(prod.id ?? ''),
        nama: String(prod.nama),
        provider: normalizeText(String(prod.provider ?? '')),
        jenis: normalizeSlug(String(prod.jenis ?? '')),
        tipe: normalizeText(String(prod.tipe ?? '')),
        stok: Number(row.stok ?? 0),
        displayGroup: prod.display_group ? String(prod.display_group) : null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const grouped: Record<string, CanvasserProductGroup> = {};
  const gudangSerialNumbers: Record<string, SerialNumberItem[]> = {};
  const canvasserTimestamps: Record<string, string> = {};

  for (const raw of (snRows ?? []) as Array<Record<string, unknown>>) {
    const prod = raw.products as Record<string, unknown> | null;
    const canv = raw.canvassers as Record<string, unknown> | null;
    if (!prod?.nama) continue;

    const prodName = String(prod.nama);
    const snItem: SerialNumberItem = {
      id: String(raw.sn ?? ''),
      status: String(raw.status ?? 'Alokasi'),
      alokasiAwal: raw.alokasi_awal ? String(raw.alokasi_awal) : null,
    };

    if (String(raw.lokasi) === 'Gudang' || !canv?.nama) {
      if (!gudangSerialNumbers[prodName]) gudangSerialNumbers[prodName] = [];
      gudangSerialNumbers[prodName].push(snItem);
      continue;
    }

    const canvName = String(canv.nama);
    canvasserTimestamps[canvName] = String(
      canv.last_sync_label || latestSyncLabel
    );

    const key = `${prodName}::${canvName}`;
    if (!grouped[key]) {
      grouped[key] = {
        nama: prodName,
        provider: normalizeText(String(prod.provider ?? '')),
        jenis: normalizeSlug(String(prod.jenis ?? '')),
        tipe: normalizeText(String(prod.tipe ?? '')),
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
    source: 'supabase',
    supabaseConfigured: true,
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
  if (isSupabaseConfigured()) {
    try {
      const supaData = await fetchFromSupabase();
      if (supaData) return supaData;
    } catch (err) {
      console.error('[Supabase read fallback to bridge]', err);
    }
  }

  try {
    const raw = await fetchFirebaseRawPayload();
    return transformFirebasePayload(raw);
  } catch (err) {
    console.error('[Firebase Bridge error]', err);
    return {
      source: 'fallback',
      supabaseConfigured: isSupabaseConfigured(),
      gudangSummary: [],
      canvasserProducts: [],
      gudangSerialNumbers: {},
      announcements: DEFAULT_ANNOUNCEMENTS,
      updateTimestamps: { gudang: 'Offline / Gagal memuat', canvassers: {} },
      fetchedAt: new Date().toISOString(),
    };
  }
}

export async function syncStockToSupabase(payload: SyncPayload): Promise<{
  savedTo: 'supabase' | 'validated_only';
  gudangCount: number;
  canvasserItemsCount: number;
  lastUpdate: string;
}> {
  const lastUpdate = payload.lastUpdate || formatIndonesianDate();
  const admin = createSupabaseAdminClient();

  if (!admin) {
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
    const { error } = await admin
      .from('products')
      .upsert(productsArray, { onConflict: 'nama' });
    if (error) throw new Error(`Gagal upsert products: ${error.message}`);
  }

  const { data: allProducts, error: prodFetchErr } = await admin
    .from('products')
    .select('id, nama');
  if (prodFetchErr) throw new Error(prodFetchErr.message);

  const productIdByName = new Map<string, string>();
  for (const p of allProducts ?? []) {
    productIdByName.set(p.nama, p.id);
  }

  // 2. Upsert Warehouse Stocks
  const warehouseUpserts = payload.gudang
    .map((g) => {
      const productId = productIdByName.get(g.nama.trim());
      if (!productId) return null;
      return {
        product_id: productId,
        stok: Math.max(0, parseInt(String(g.stok), 10) || 0),
        source_updated_label: lastUpdate,
        updated_at: new Date().toISOString(),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (warehouseUpserts.length > 0) {
    const { error } = await admin
      .from('warehouse_stocks')
      .upsert(warehouseUpserts, { onConflict: 'product_id' });
    if (error) throw new Error(`Gagal upsert warehouse_stocks: ${error.message}`);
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
    const { error } = await admin.from('canvassers').upsert(
      canvasserNames.map((nama) => ({
        nama,
        last_sync_label: lastUpdate,
        updated_at: new Date().toISOString(),
      })),
      { onConflict: 'nama' }
    );
    if (error) throw new Error(`Gagal upsert canvassers: ${error.message}`);
  }

  const { data: allCanvassers } = await admin
    .from('canvassers')
    .select('id, nama');
  const canvasserIdByName = new Map<string, string>();
  for (const c of allCanvassers ?? []) {
    canvasserIdByName.set(c.nama, c.id);
  }

  // 4. Upsert Serial Numbers in chunks of 500
  const snUpserts = payload.canvasserItems
    .map((c) => {
      const productId = productIdByName.get(c.nama.trim());
      const canvasserId = canvasserIdByName.get(c.canvasser.trim());
      if (!productId || !c.sn) return null;
      const validStatus =
        c.status === 'Sell In' || c.status === 'Gudang' ? c.status : 'Alokasi';
      return {
        sn: String(c.sn).trim(),
        product_id: productId,
        canvasser_id: canvasserId ?? null,
        lokasi: canvasserId ? 'Canvasser' : 'Gudang',
        status: validStatus,
        alokasi_awal: c.alokasi ?? null,
        updated_at: new Date().toISOString(),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  for (let i = 0; i < snUpserts.length; i += 500) {
    const chunk = snUpserts.slice(i, i + 500);
    const { error } = await admin
      .from('serial_numbers')
      .upsert(chunk, { onConflict: 'sn,product_id' });
    if (error) throw new Error(`Gagal upsert serial_numbers: ${error.message}`);
  }

  // 5. Log Sync
  await admin.from('sync_logs').insert({
    source: payload.source,
    last_update_label: lastUpdate,
    gudang_count: warehouseUpserts.length,
    canvasser_items_count: snUpserts.length,
    status: 'success',
    message: `Sinkronisasi berhasil (${warehouseUpserts.length} produk gudang, ${snUpserts.length} SN canvasser).`,
  });

  return {
    savedTo: 'supabase',
    gudangCount: warehouseUpserts.length,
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
// STOCK OPNAME STORAGE (Supabase PostgreSQL + Local JSON Fallback)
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

export async function listStockOpnames(filters?: {
  date?: string;
  location?: string;
}): Promise<{ records: StockOpnameRecord[]; storage: 'supabase' | 'local_file' }> {
  const client =
    createSupabaseAdminClient() ?? (await createSupabaseServerClient());

  if (client) {
    let query = client
      .from('stock_opnames')
      .select(
        'id, kode, tanggal, lokasi, status, catatan_umum, created_by_name, created_at, stock_opname_items(id, product_name, system_stock, physical_stock, variance, note)'
      )
      .order('tanggal', { ascending: false })
      .order('created_at', { ascending: false });

    if (filters?.date) {
      query = query.eq('tanggal', filters.date);
    }
    if (filters?.location && filters.location !== 'All') {
      query = query.eq('lokasi', filters.location);
    }

    const { data, error } = await query;
    if (!error && data) {
      const records: StockOpnameRecord[] = data.map(
        (row: Record<string, unknown>) => ({
          id: String(row.id),
          kode: String(row.kode),
          date: String(row.tanggal),
          location: String(row.lokasi),
          status: (row.status as StockOpnameRecord['status']) || 'valid',
          catatanUmum: row.catatan_umum ? String(row.catatan_umum) : '',
          createdByName: row.created_by_name
            ? String(row.created_by_name)
            : 'Admin',
          createdAt: row.created_at ? String(row.created_at) : undefined,
          items: (
            (row.stock_opname_items as Array<Record<string, unknown>>) ?? []
          ).map((item) => ({
            id: String(item.id),
            name: String(item.product_name),
            system: Number(item.system_stock ?? 0),
            physical: Number(item.physical_stock ?? 0),
            variance: Number(item.variance ?? 0),
            note: String(item.note ?? ''),
          })),
        })
      );
      return { records, storage: 'supabase' };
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
  input: Omit<StockOpnameRecord, 'id' | 'kode' | 'status'> & { id?: string }
): Promise<{ record: StockOpnameRecord; storage: 'supabase' | 'local_file' }> {
  const hasVariance = input.items.some((i) => i.physical !== i.system);
  const status: StockOpnameRecord['status'] = hasVariance
    ? 'perlu_cek'
    : 'valid';

  const admin = createSupabaseAdminClient();
  const client = admin ?? (await createSupabaseServerClient());

  if (client) {
    const kode = `SO-${input.date.replace(/-/g, '')}-${Math.floor(
      100 + Math.random() * 900
    )}`;

    if (input.id) {
      const { data: updated, error: updErr } = await client
        .from('stock_opnames')
        .update({
          tanggal: input.date,
          lokasi: input.location,
          status,
          catatan_umum: input.catatanUmum ?? '',
          updated_at: new Date().toISOString(),
        })
        .eq('id', input.id)
        .select('id, kode, tanggal, lokasi, status, created_by_name, created_at')
        .single();

      if (!updErr && updated) {
        await client
          .from('stock_opname_items')
          .delete()
          .eq('opname_id', input.id);
        if (input.items.length > 0) {
          await client.from('stock_opname_items').insert(
            input.items.map((item) => ({
              opname_id: input.id,
              product_name: item.name,
              system_stock: item.system,
              physical_stock: item.physical,
              note: item.note ?? '',
            }))
          );
        }
        return {
          storage: 'supabase',
          record: {
            id: updated.id,
            kode: updated.kode,
            date: updated.tanggal,
            location: updated.lokasi,
            status: updated.status,
            createdByName: updated.created_by_name ?? 'Admin',
            createdAt: updated.created_at,
            items: input.items,
          },
        };
      }
    } else {
      const { data: created, error: insErr } = await client
        .from('stock_opnames')
        .insert({
          kode,
          tanggal: input.date,
          lokasi: input.location,
          status,
          catatan_umum: input.catatanUmum ?? '',
          created_by_name: input.createdByName || 'Admin',
        })
        .select('id, kode, tanggal, lokasi, status, created_by_name, created_at')
        .single();

      if (!insErr && created) {
        if (input.items.length > 0) {
          await client.from('stock_opname_items').insert(
            input.items.map((item) => ({
              opname_id: created.id,
              product_name: item.name,
              system_stock: item.system,
              physical_stock: item.physical,
              note: item.note ?? '',
            }))
          );
        }
        return {
          storage: 'supabase',
          record: {
            id: created.id,
            kode: created.kode,
            date: created.tanggal,
            location: created.lokasi,
            status: created.status,
            createdByName: created.created_by_name ?? 'Admin',
            createdAt: created.created_at,
            items: input.items,
          },
        };
      }
    }
  }

  // Fallback local JSON persistence (dev / Firebase bridge mode)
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
): Promise<{ deleted: boolean; storage: 'supabase' | 'local_file' }> {
  const client =
    createSupabaseAdminClient() ?? (await createSupabaseServerClient());

  if (client) {
    const { error } = await client.from('stock_opnames').delete().eq('id', id);
    if (!error) return { deleted: true, storage: 'supabase' };
  }

  const records = await readLocalOpnames();
  const next = records.filter((r) => r.id !== id);
  await writeLocalOpnames(next);
  return { deleted: next.length < records.length, storage: 'local_file' };
}
