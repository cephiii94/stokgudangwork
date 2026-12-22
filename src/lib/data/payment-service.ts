import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type {
  PaymentRecord,
  PaymentStatus,
  PaymentUploadMatchStatus,
  PaymentUploadRecord,
  SyncMode,
  SyncPaymentRawItem,
} from '@/types/stock';
import { getNeonSql } from '@/lib/db/neon';
import { isS3StorageConfigured } from '@/lib/db/config';
import { deleteReceiptFromStorage } from '@/lib/storage/s3';
import { lookupEmployeeByCanvasserIdentity } from '@/lib/data/employee-service';
import {
  doesCanvasserIdentityMatch,
  doesUploadMatchPaymentRow,
  normalizePaymentMatchText,
} from '@/lib/payment-match';

const LOCAL_PAYMENT_PATH = path.join(
  process.cwd(),
  'data',
  'local-payments.json'
);

const LOCAL_PAYMENT_UPLOADS_PATH = path.join(
  process.cwd(),
  'data',
  'local-payment-uploads.json'
);

let schemaReadyPromise: Promise<void> | null = null;

async function ensurePaymentSchema(): Promise<void> {
  const sql = getNeonSql();
  if (!sql) return;

  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS public.excel_uploads (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            file_key TEXT NOT NULL UNIQUE,
            file_name TEXT NOT NULL,
            file_size INTEGER NOT NULL DEFAULT 0,
            detected_sheets TEXT DEFAULT '',
            payments_count INTEGER NOT NULL DEFAULT 0,
            gudang_count INTEGER NOT NULL DEFAULT 0,
            canvasser_items_count INTEGER NOT NULL DEFAULT 0,
            opname_count INTEGER NOT NULL DEFAULT 0,
            uploaded_by TEXT DEFAULT 'Admin',
            upload_count INTEGER NOT NULL DEFAULT 1,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `;
        await sql`
          ALTER TABLE public.payments
            ADD COLUMN IF NOT EXISTS row_no INTEGER,
            ADD COLUMN IF NOT EXISTS spv TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS canvasser_id TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS product_id TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS product_name TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS total_product INTEGER NOT NULL DEFAULT 0,
            ADD COLUMN IF NOT EXISTS sender_name TEXT DEFAULT '',
            ADD COLUMN IF NOT EXISTS transfer_date DATE,
            ADD COLUMN IF NOT EXISTS import_key TEXT,
            ADD COLUMN IF NOT EXISTS source_file_id UUID REFERENCES public.excel_uploads(id) ON DELETE CASCADE,
            ADD COLUMN IF NOT EXISTS source_file_name TEXT DEFAULT ''
        `;
        await sql`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_payments_import_key
          ON public.payments (import_key)
          WHERE import_key IS NOT NULL
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_payments_source_file
          ON public.payments (source_file_id)
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_payments_spv
          ON public.payments (spv)
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_payments_canvasser_id
          ON public.payments (canvasser_id)
        `;
        // Konversi kolom status dari enum lama ke TEXT agar fleksibel (belum_upload / sudah_upload / status baru nanti)
        await sql`
          DO $$
          DECLARE
            col_type TEXT;
          BEGIN
            SELECT data_type INTO col_type
            FROM information_schema.columns
            WHERE table_schema = 'public'
              AND table_name = 'payments'
              AND column_name = 'status';

            IF col_type = 'USER-DEFINED' THEN
              ALTER TABLE public.payments ALTER COLUMN status DROP DEFAULT;
              ALTER TABLE public.payments ALTER COLUMN status TYPE TEXT USING status::text;
              ALTER TABLE public.payments ALTER COLUMN status SET DEFAULT 'belum_upload';
            END IF;
          END $$;
        `;
        await sql`
          UPDATE public.payments
          SET status = CASE
            WHEN resi_key IS NOT NULL AND resi_key <> '' THEN 'sudah_upload'
            ELSE 'belum_upload'
          END
          WHERE status NOT IN ('belum_upload', 'sudah_upload')
        `;
        await sql`
          CREATE TABLE IF NOT EXISTS public.payment_uploads (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            kode TEXT NOT NULL UNIQUE,
            target_date DATE NOT NULL,
            spv TEXT DEFAULT '',
            canvasser_id TEXT DEFAULT '',
            canvasser_name TEXT NOT NULL,
            sender_name TEXT NOT NULL,
            transfer_date DATE NOT NULL,
            catatan TEXT DEFAULT '',
            resi_key TEXT NOT NULL,
            resi_filename TEXT NOT NULL,
            resi_mime_type TEXT NOT NULL,
            resi_size INTEGER NOT NULL DEFAULT 0,
            resi_storage TEXT NOT NULL DEFAULT 's3',
            match_status TEXT NOT NULL DEFAULT 'menunggu_excel',
            matched_at TIMESTAMPTZ,
            matched_count INTEGER NOT NULL DEFAULT 0,
            created_by TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
            created_by_name TEXT DEFAULT 'User',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_payment_uploads_date_status
          ON public.payment_uploads (target_date DESC, match_status)
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_payment_uploads_canvasser
          ON public.payment_uploads (LOWER(canvasser_name))
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_payment_uploads_spv
          ON public.payment_uploads (spv)
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_payment_uploads_resi_key
          ON public.payment_uploads (resi_key)
        `;
      } catch (err) {
        schemaReadyPromise = null;
        console.warn('[ensurePaymentSchema warning]', err);
      }
    })();
  }

  await schemaReadyPromise;
}

async function readLocalPayments(): Promise<PaymentRecord[]> {
  try {
    const raw = await fs.readFile(LOCAL_PAYMENT_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Array<Partial<PaymentRecord>>;
    return parsed.map((r) => normalizeLocalRecord(r));
  } catch {
    return [];
  }
}

async function writeLocalPayments(records: PaymentRecord[]): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_PAYMENT_PATH), { recursive: true });
  await fs.writeFile(
    LOCAL_PAYMENT_PATH,
    JSON.stringify(records, null, 2),
    'utf-8'
  );
}

function normalizeLocalUploadRecord(
  u: Partial<PaymentUploadRecord>
): PaymentUploadRecord {
  const targetDate = u.targetDate || new Date().toISOString().slice(0, 10);
  return {
    id: u.id || crypto.randomUUID(),
    kode:
      u.kode ||
      `UPL-${targetDate.replace(/-/g, '')}-001`,
    targetDate,
    spv: normalizeSpv(u.spv),
    canvasserId: (u.canvasserId ?? '').trim(),
    canvasserName: (u.canvasserName ?? '').trim(),
    senderName: (u.senderName ?? '').trim(),
    transferDate: u.transferDate || targetDate,
    catatan: u.catatan ?? '',
    resiKey: u.resiKey ?? '',
    resiFilename: u.resiFilename ?? 'resi',
    resiMimeType: u.resiMimeType ?? 'application/octet-stream',
    resiSize: Number(u.resiSize ?? 0),
    resiStorage: u.resiStorage === 'local' ? 'local' : 's3',
    matchStatus: u.matchStatus === 'matched' ? 'matched' : 'menunggu_excel',
    matchedAt: u.matchedAt ?? null,
    matchedCount: Number(u.matchedCount ?? 0),
    createdById: u.createdById ?? null,
    createdByName: u.createdByName || 'User',
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

async function readLocalPaymentUploads(): Promise<PaymentUploadRecord[]> {
  try {
    const raw = await fs.readFile(LOCAL_PAYMENT_UPLOADS_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Array<Partial<PaymentUploadRecord>>;
    return parsed.map((u) => normalizeLocalUploadRecord(u));
  } catch {
    return [];
  }
}

async function writeLocalPaymentUploads(
  uploads: PaymentUploadRecord[]
): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_PAYMENT_UPLOADS_PATH), { recursive: true });
  await fs.writeFile(
    LOCAL_PAYMENT_UPLOADS_PATH,
    JSON.stringify(uploads, null, 2),
    'utf-8'
  );
}

function mapRowToPaymentUpload(
  row: Record<string, unknown>
): PaymentUploadRecord {
  const targetDate = normalizeDateString(row.target_date);
  return {
    id: String(row.id),
    kode: String(row.kode),
    targetDate,
    spv: normalizeSpv(row.spv),
    canvasserId: row.canvasser_id ? String(row.canvasser_id) : '',
    canvasserName: String(row.canvasser_name ?? ''),
    senderName: String(row.sender_name ?? ''),
    transferDate: row.transfer_date
      ? normalizeDateString(row.transfer_date)
      : targetDate,
    catatan: row.catatan ? String(row.catatan) : '',
    resiKey: String(row.resi_key ?? ''),
    resiFilename: String(row.resi_filename ?? 'resi'),
    resiMimeType: String(row.resi_mime_type ?? 'application/octet-stream'),
    resiSize: Number(row.resi_size ?? 0),
    resiStorage: row.resi_storage === 'local' ? 'local' : 's3',
    matchStatus:
      row.match_status === 'matched' ? 'matched' : 'menunggu_excel',
    matchedAt: row.matched_at ? String(row.matched_at) : null,
    matchedCount: Number(row.matched_count ?? 0),
    createdById: row.created_by ? String(row.created_by) : null,
    createdByName: row.created_by_name ? String(row.created_by_name) : 'User',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function normalizeDateString(val: unknown): string {
  if (!val) return '';
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val);
  return str.length >= 10 ? str.slice(0, 10) : str;
}

export function normalizePaymentStatus(
  rawStatus: unknown,
  hasResi: boolean
): PaymentStatus {
  if (rawStatus === 'sudah_upload') return 'sudah_upload';
  if (rawStatus === 'belum_upload') return 'belum_upload';
  return hasResi ? 'sudah_upload' : 'belum_upload';
}

function normalizeSpv(val: unknown): string {
  return String(val ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeLocalRecord(r: Partial<PaymentRecord>): PaymentRecord {
  const hasResi = Boolean(r.resiKey);
  return {
    id: r.id || crypto.randomUUID(),
    kode: r.kode || `PAY-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-001`,
    rowNo: typeof r.rowNo === 'number' ? r.rowNo : null,
    date: r.date || new Date().toISOString().slice(0, 10),
    spv: normalizeSpv(r.spv),
    canvasserId: r.canvasserId ?? '',
    canvasserName: r.canvasserName ?? '',
    productId: r.productId ?? '',
    productName: r.productName ?? '',
    totalProduct: Number(r.totalProduct ?? 0),
    metode: r.metode || 'Transfer Bank',
    nominal: Number(r.nominal ?? 0),
    status: normalizePaymentStatus(r.status, hasResi),
    senderName: r.senderName ?? '',
    transferDate: r.transferDate ?? null,
    catatan: r.catatan ?? '',
    importKey: r.importKey ?? null,
    sourceFileId: r.sourceFileId ?? null,
    sourceFileName: r.sourceFileName ?? '',
    resiKey: r.resiKey ?? null,
    resiFilename: r.resiFilename ?? null,
    resiMimeType: r.resiMimeType ?? null,
    resiSize: r.resiSize ?? null,
    resiStorage: r.resiStorage ?? null,
    createdByName: r.createdByName || 'Admin',
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
}

function mapRowToPayment(row: Record<string, unknown>): PaymentRecord {
  const resiKey = row.resi_key ? String(row.resi_key) : null;
  return {
    id: String(row.id),
    kode: String(row.kode),
    rowNo:
      row.row_no !== null && row.row_no !== undefined
        ? Number(row.row_no)
        : null,
    date: normalizeDateString(row.tanggal),
    spv: normalizeSpv(row.spv),
    canvasserId: row.canvasser_id ? String(row.canvasser_id) : '',
    canvasserName: String(row.canvasser_name ?? ''),
    productId: row.product_id ? String(row.product_id) : '',
    productName: row.product_name ? String(row.product_name) : '',
    totalProduct: Number(row.total_product ?? 0),
    metode: String(row.metode ?? 'Transfer Bank'),
    nominal: Number(row.nominal ?? 0),
    status: normalizePaymentStatus(row.status, Boolean(resiKey)),
    senderName: row.sender_name ? String(row.sender_name) : '',
    transferDate: row.transfer_date
      ? normalizeDateString(row.transfer_date)
      : null,
    catatan: row.catatan ? String(row.catatan) : '',
    importKey: row.import_key ? String(row.import_key) : null,
    sourceFileId: row.source_file_id ? String(row.source_file_id) : null,
    sourceFileName: row.source_file_name ? String(row.source_file_name) : '',
    resiKey,
    resiFilename: row.resi_filename ? String(row.resi_filename) : null,
    resiMimeType: row.resi_mime_type ? String(row.resi_mime_type) : null,
    resiSize:
      row.resi_size !== null && row.resi_size !== undefined
        ? Number(row.resi_size)
        : null,
    resiStorage:
      row.resi_storage === 's3' || row.resi_storage === 'local'
        ? row.resi_storage
        : null,
    createdByName: row.created_by_name ? String(row.created_by_name) : 'Admin',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

function buildImportKey(
  item: Pick<
    SyncPaymentRawItem,
    'date' | 'canvasserId' | 'canvasserName' | 'productId' | 'productName'
  >,
  fileKeyScope?: string
): string {
  const datePart = item.date.trim();
  const canvPart = (item.canvasserId || item.canvasserName)
    .trim()
    .toLowerCase();
  const prodPart = (item.productId || item.productName || 'general')
    .trim()
    .toLowerCase();
  const base = `${datePart}::${canvPart}::${prodPart}`;
  return fileKeyScope ? `${fileKeyScope}::${base}` : base;
}

function allocateUniqueImportKey(
  baseKey: string,
  usedKeys: Set<string>
): string {
  if (!usedKeys.has(baseKey)) {
    usedKeys.add(baseKey);
    return baseKey;
  }
  let suffix = 2;
  while (usedKeys.has(`${baseKey}#${suffix}`)) {
    suffix++;
  }
  const candidate = `${baseKey}#${suffix}`;
  usedKeys.add(candidate);
  return candidate;
}

export async function listPayments(filters?: {
  date?: string;
  month?: string;
  spv?: string;
  canvasser?: string;
  status?: string;
  search?: string;
}): Promise<{
  records: PaymentRecord[];
  pendingUploads: PaymentUploadRecord[];
  storage: 'neon' | 'local_file';
  objectStorageConfigured: boolean;
}> {
  const objectStorageConfigured = isS3StorageConfigured();
  const sql = getNeonSql();
  const statusFilterRaw =
    filters?.status && filters.status !== 'All'
      ? filters.status.trim()
      : null;
  const includePayments = statusFilterRaw !== 'menunggu_excel';
  const includePendingUploads =
    !statusFilterRaw || statusFilterRaw === 'menunggu_excel';

  if (sql) {
    try {
      await ensurePaymentSchema();
      const dateFilter = filters?.date?.trim() || null;
      const rawMonth = filters?.month?.trim() || '';
      const monthStart = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)
        ? `${rawMonth}-01`
        : null;
      const spvFilter =
        filters?.spv && filters.spv !== 'All'
          ? normalizeSpv(filters.spv)
          : null;
      const canvFilter =
        filters?.canvasser && filters.canvasser !== 'All'
          ? filters.canvasser.trim()
          : null;
      const statusFilter =
        statusFilterRaw && statusFilterRaw !== 'menunggu_excel'
          ? statusFilterRaw
          : null;
      const searchFilter = filters?.search?.trim()
        ? `%${filters.search.trim().toLowerCase()}%`
        : null;

      const [rows, pendingRes] = await Promise.all([
        includePayments
          ? (sql`
              SELECT
                id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
                product_id, product_name, total_product,
                metode, nominal, status, sender_name, transfer_date, catatan, import_key,
                source_file_id, source_file_name,
                resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
                created_by_name, created_at, updated_at
              FROM public.payments
              WHERE (${dateFilter}::date IS NULL OR tanggal = ${dateFilter}::date)
                AND (
                  ${monthStart}::date IS NULL
                  OR (
                    tanggal >= ${monthStart}::date
                    AND tanggal < (${monthStart}::date + INTERVAL '1 month')
                  )
                )
                AND (${spvFilter}::text IS NULL OR COALESCE(spv, '') = ${spvFilter})
                AND (${canvFilter}::text IS NULL OR canvasser_name = ${canvFilter})
                AND (${statusFilter}::text IS NULL OR status = ${statusFilter})
                AND (
                  ${searchFilter}::text IS NULL
                  OR LOWER(COALESCE(spv, '')) LIKE ${searchFilter}
                  OR LOWER(COALESCE(sender_name, '')) LIKE ${searchFilter}
                  OR LOWER(canvasser_name) LIKE ${searchFilter}
                  OR LOWER(COALESCE(canvasser_id, '')) LIKE ${searchFilter}
                  OR LOWER(COALESCE(product_name, '')) LIKE ${searchFilter}
                  OR LOWER(COALESCE(product_id, '')) LIKE ${searchFilter}
                  OR LOWER(kode) LIKE ${searchFilter}
                )
              ORDER BY COALESCE(row_no, 999999) ASC, tanggal DESC, created_at DESC
            ` as Promise<Array<Record<string, unknown>>>)
          : Promise.resolve([] as Array<Record<string, unknown>>),
        includePendingUploads
          ? listPaymentUploads({
              date: filters?.date,
              month: filters?.month,
              spv: filters?.spv,
              canvasser: filters?.canvasser,
              matchStatus: 'menunggu_excel',
              search: filters?.search,
            })
          : Promise.resolve({
              uploads: [] as PaymentUploadRecord[],
              storage: 'neon' as const,
            }),
      ]);

      return {
        records: rows.map(mapRowToPayment),
        pendingUploads: pendingRes.uploads,
        storage: 'neon',
        objectStorageConfigured,
      };
    } catch (err) {
      console.error('[Neon listPayments fallback]', err);
    }
  }

  let records = includePayments ? await readLocalPayments() : [];
  if (includePayments) {
    if (filters?.date) {
      records = records.filter((r) => r.date === filters.date);
    }
    if (
      filters?.month &&
      /^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month.trim())
    ) {
      const targetMonth = filters.month.trim();
      records = records.filter((r) => r.date.startsWith(targetMonth));
    }
    if (filters?.spv && filters.spv !== 'All') {
      const targetSpv = normalizeSpv(filters.spv);
      records = records.filter((r) => normalizeSpv(r.spv) === targetSpv);
    }
    if (filters?.canvasser && filters.canvasser !== 'All') {
      records = records.filter((r) => r.canvasserName === filters.canvasser);
    }
    if (statusFilterRaw && statusFilterRaw !== 'menunggu_excel') {
      records = records.filter((r) => r.status === statusFilterRaw);
    }
    if (filters?.search?.trim()) {
      const q = filters.search.trim().toLowerCase();
      records = records.filter(
        (r) =>
          r.spv.toLowerCase().includes(q) ||
          r.senderName.toLowerCase().includes(q) ||
          r.canvasserName.toLowerCase().includes(q) ||
          r.canvasserId.toLowerCase().includes(q) ||
          r.productName.toLowerCase().includes(q) ||
          r.productId.toLowerCase().includes(q) ||
          r.kode.toLowerCase().includes(q)
      );
    }
    records.sort((a, b) => {
      const noA = a.rowNo ?? 999999;
      const noB = b.rowNo ?? 999999;
      if (noA !== noB) return noA - noB;
      return `${b.date}-${b.createdAt ?? ''}`.localeCompare(
        `${a.date}-${a.createdAt ?? ''}`
      );
    });
  }

  const pendingUploads = includePendingUploads
    ? (
        await listPaymentUploads({
          date: filters?.date,
          month: filters?.month,
          spv: filters?.spv,
          canvasser: filters?.canvasser,
          matchStatus: 'menunggu_excel',
          search: filters?.search,
        })
      ).uploads
    : [];

  return {
    records,
    pendingUploads,
    storage: 'local_file',
    objectStorageConfigured,
  };
}

export async function getPaymentById(
  id: string
): Promise<PaymentRecord | null> {
  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();
      const rows = (await sql`
        SELECT
          id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
          product_id, product_name, total_product,
          metode, nominal, status, sender_name, transfer_date, catatan, import_key,
          source_file_id, source_file_name,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          created_by_name, created_at, updated_at
        FROM public.payments
        WHERE id = ${id}::uuid
        LIMIT 1
      `) as Array<Record<string, unknown>>;
      if (rows[0]) return mapRowToPayment(rows[0]);
    } catch (err) {
      console.error('[Neon getPaymentById fallback]', err);
    }
  }

  const records = await readLocalPayments();
  return records.find((r) => r.id === id) ?? null;
}

export async function getPaymentsByIds(
  ids: string[]
): Promise<PaymentRecord[]> {
  const uniqueIds = Array.from(
    new Set(ids.map((v) => v.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) return [];

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();
      const rows = (await sql`
        SELECT
          id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
          product_id, product_name, total_product,
          metode, nominal, status, sender_name, transfer_date, catatan, import_key,
          source_file_id, source_file_name,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          created_by_name, created_at, updated_at
        FROM public.payments
        WHERE id = ANY(${uniqueIds}::uuid[])
        ORDER BY COALESCE(row_no, 999999) ASC, created_at ASC
      `) as Array<Record<string, unknown>>;
      return rows.map(mapRowToPayment);
    } catch (err) {
      console.error('[Neon getPaymentsByIds fallback]', err);
    }
  }

  const idSet = new Set(uniqueIds);
  const records = await readLocalPayments();
  return records.filter((r) => idSet.has(r.id));
}

export async function getPaymentsByResiKey(
  resiKey: string
): Promise<PaymentRecord[]> {
  const cleanKey = resiKey.trim();
  if (!cleanKey) return [];

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();
      const rows = (await sql`
        SELECT
          id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
          product_id, product_name, total_product,
          metode, nominal, status, sender_name, transfer_date, catatan, import_key,
          source_file_id, source_file_name,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          created_by_name, created_at, updated_at
        FROM public.payments
        WHERE resi_key = ${cleanKey}
      `) as Array<Record<string, unknown>>;
      return rows.map(mapRowToPayment);
    } catch (err) {
      console.error('[Neon getPaymentsByResiKey fallback]', err);
    }
  }

  const records = await readLocalPayments();
  return records.filter((r) => r.resiKey === cleanKey);
}

async function deleteReceiptIfUnusedNeon(
  resiKey: string | null | undefined,
  resiStorage: 's3' | 'local' | null | undefined
): Promise<void> {
  if (!resiKey) return;
  const sql = getNeonSql();
  if (!sql) return;
  try {
    await ensurePaymentSchema();
    const rows = (await sql`
      SELECT (
        (SELECT COUNT(*)::int FROM public.payments WHERE resi_key = ${resiKey}) +
        (SELECT COUNT(*)::int FROM public.payment_uploads WHERE resi_key = ${resiKey})
      )::int AS cnt
    `) as Array<{ cnt: number }>;
    if ((rows[0]?.cnt ?? 0) === 0) {
      await deleteReceiptFromStorage(resiKey, resiStorage);
    }
  } catch (err) {
    console.warn('[deleteReceiptIfUnusedNeon warning]', err);
  }
}

async function deleteReceiptIfUnusedLocal(
  remainingRecords: PaymentRecord[],
  resiKey: string | null | undefined,
  resiStorage: 's3' | 'local' | null | undefined,
  remainingUploads?: PaymentUploadRecord[]
): Promise<void> {
  if (!resiKey) return;
  const uploads = remainingUploads ?? (await readLocalPaymentUploads());
  const stillUsed =
    remainingRecords.some((r) => r.resiKey === resiKey) ||
    uploads.some((u) => u.resiKey === resiKey);
  if (!stillUsed) {
    await deleteReceiptFromStorage(resiKey, resiStorage);
  }
}

export async function listPaymentUploads(filters?: {
  date?: string;
  month?: string;
  spv?: string;
  canvasser?: string;
  matchStatus?: PaymentUploadMatchStatus | 'All';
  search?: string;
}): Promise<{
  uploads: PaymentUploadRecord[];
  storage: 'neon' | 'local_file';
}> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      const dateFilter = filters?.date?.trim() || null;
      const rawMonth = filters?.month?.trim() || '';
      const monthStart = /^\d{4}-(0[1-9]|1[0-2])$/.test(rawMonth)
        ? `${rawMonth}-01`
        : null;
      const spvFilter =
        filters?.spv && filters.spv !== 'All'
          ? normalizeSpv(filters.spv)
          : null;
      const canvFilter =
        filters?.canvasser && filters.canvasser !== 'All'
          ? filters.canvasser.trim()
          : null;
      const matchFilter =
        filters?.matchStatus && filters.matchStatus !== 'All'
          ? filters.matchStatus
          : null;
      const searchFilter = filters?.search?.trim()
        ? `%${filters.search.trim().toLowerCase()}%`
        : null;

      const rows = (await sql`
        SELECT
          id, kode, target_date, spv, canvasser_id, canvasser_name,
          sender_name, transfer_date, catatan,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          match_status, matched_at, matched_count,
          created_by, created_by_name, created_at, updated_at
        FROM public.payment_uploads
        WHERE (${dateFilter}::date IS NULL OR target_date = ${dateFilter}::date)
          AND (
            ${monthStart}::date IS NULL
            OR (
              target_date >= ${monthStart}::date
              AND target_date < (${monthStart}::date + INTERVAL '1 month')
            )
          )
          AND (${spvFilter}::text IS NULL OR LOWER(COALESCE(spv, '')) = LOWER(${spvFilter}))
          AND (${canvFilter}::text IS NULL OR LOWER(canvasser_name) = LOWER(${canvFilter}))
          AND (${matchFilter}::text IS NULL OR match_status = ${matchFilter})
          AND (
            ${searchFilter}::text IS NULL
            OR LOWER(COALESCE(spv, '')) LIKE ${searchFilter}
            OR LOWER(COALESCE(sender_name, '')) LIKE ${searchFilter}
            OR LOWER(canvasser_name) LIKE ${searchFilter}
            OR LOWER(COALESCE(canvasser_id, '')) LIKE ${searchFilter}
            OR LOWER(COALESCE(catatan, '')) LIKE ${searchFilter}
            OR LOWER(kode) LIKE ${searchFilter}
          )
        ORDER BY target_date DESC, updated_at DESC, created_at DESC
      `) as Array<Record<string, unknown>>;

      return {
        uploads: rows.map(mapRowToPaymentUpload),
        storage: 'neon',
      };
    } catch (err) {
      console.error('[Neon listPaymentUploads fallback]', err);
    }
  }

  let uploads = await readLocalPaymentUploads();
  if (filters?.date) {
    uploads = uploads.filter((u) => u.targetDate === filters.date);
  }
  if (filters?.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(filters.month.trim())) {
    const targetMonth = filters.month.trim();
    uploads = uploads.filter((u) => u.targetDate.startsWith(targetMonth));
  }
  if (filters?.spv && filters.spv !== 'All') {
    const targetSpv = normalizeSpv(filters.spv).toLowerCase();
    uploads = uploads.filter(
      (u) => normalizeSpv(u.spv).toLowerCase() === targetSpv
    );
  }
  if (filters?.canvasser && filters.canvasser !== 'All') {
    const targetCanv = filters.canvasser.trim().toLowerCase();
    uploads = uploads.filter(
      (u) => u.canvasserName.trim().toLowerCase() === targetCanv
    );
  }
  if (filters?.matchStatus && filters.matchStatus !== 'All') {
    uploads = uploads.filter((u) => u.matchStatus === filters.matchStatus);
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    uploads = uploads.filter(
      (u) =>
        u.spv.toLowerCase().includes(q) ||
        u.senderName.toLowerCase().includes(q) ||
        u.canvasserName.toLowerCase().includes(q) ||
        u.canvasserId.toLowerCase().includes(q) ||
        u.catatan.toLowerCase().includes(q) ||
        u.kode.toLowerCase().includes(q)
    );
  }
  uploads.sort((a, b) =>
    `${b.targetDate}-${b.updatedAt ?? b.createdAt ?? ''}`.localeCompare(
      `${a.targetDate}-${a.updatedAt ?? a.createdAt ?? ''}`
    )
  );

  return {
    uploads,
    storage: 'local_file',
  };
}

export async function getPaymentUploadById(
  id: string
): Promise<PaymentUploadRecord | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();
      const rows = (await sql`
        SELECT
          id, kode, target_date, spv, canvasser_id, canvasser_name,
          sender_name, transfer_date, catatan,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          match_status, matched_at, matched_count,
          created_by, created_by_name, created_at, updated_at
        FROM public.payment_uploads
        WHERE id = ${cleanId}::uuid
        LIMIT 1
      `) as Array<Record<string, unknown>>;
      if (rows[0]) return mapRowToPaymentUpload(rows[0]);
    } catch (err) {
      console.error('[Neon getPaymentUploadById fallback]', err);
    }
  }

  const uploads = await readLocalPaymentUploads();
  return uploads.find((u) => u.id === cleanId) ?? null;
}

export async function getPaymentUploadsByResiKey(
  resiKey: string
): Promise<PaymentUploadRecord[]> {
  const cleanKey = resiKey.trim();
  if (!cleanKey) return [];

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();
      const rows = (await sql`
        SELECT
          id, kode, target_date, spv, canvasser_id, canvasser_name,
          sender_name, transfer_date, catatan,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          match_status, matched_at, matched_count,
          created_by, created_by_name, created_at, updated_at
        FROM public.payment_uploads
        WHERE resi_key = ${cleanKey}
      `) as Array<Record<string, unknown>>;
      return rows.map(mapRowToPaymentUpload);
    } catch (err) {
      console.error('[Neon getPaymentUploadsByResiKey fallback]', err);
    }
  }

  const uploads = await readLocalPaymentUploads();
  return uploads.filter((u) => u.resiKey === cleanKey);
}

/**
 * Lengkapi spv & canvasserId secara otomatis dari riwayat public.payments
 * bila user (khususnya Canvasser/Admin) hanya mengisi Canvasser Name.
 */
export async function resolveCanvasserIdentityFromPayments(input: {
  spv?: string;
  canvasserId?: string;
  canvasserName: string;
}): Promise<{ spv: string; canvasserId: string; canvasserName: string }> {
  let spv = normalizeSpv(input.spv);
  let canvasserId = (input.canvasserId ?? '').trim();
  const canvasserName = input.canvasserName.replace(/\s+/g, ' ').trim();

  if (spv && canvasserId) {
    return { spv, canvasserId, canvasserName };
  }

  const normName = normalizePaymentMatchText(canvasserName);
  const normId = normalizePaymentMatchText(canvasserId);
  if (!normName && !normId) {
    return { spv, canvasserId, canvasserName };
  }

  // 1. Cek Database Karyawan terlebih dahulu (sumber master ID Karyawan & SPV)
  try {
    const emp = await lookupEmployeeByCanvasserIdentity({
      canvasserId,
      canvasserName,
    });
    if (emp) {
      if (!spv && emp.spvName) spv = normalizeSpv(emp.spvName);
      if (!canvasserId && emp.employeeCode) canvasserId = emp.employeeCode;
      if (spv && canvasserId) {
        return { spv, canvasserId, canvasserName };
      }
    }
  } catch (err) {
    console.warn('[resolveCanvasserIdentity employee lookup warning]', err);
  }

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();
      const rows = (await sql`
        SELECT spv, canvasser_id, canvasser_name
        FROM public.payments
        WHERE (${normName} <> '' AND LOWER(TRIM(canvasser_name)) = ${normName})
           OR (${normId} <> '' AND LOWER(TRIM(COALESCE(canvasser_id, ''))) = ${normId})
           OR (${normName} <> '' AND LOWER(TRIM(COALESCE(canvasser_id, ''))) = ${normName})
        ORDER BY tanggal DESC, updated_at DESC
        LIMIT 5
      `) as Array<{
        spv: string | null;
        canvasser_id: string | null;
        canvasser_name: string | null;
      }>;

      for (const row of rows) {
        if (!spv && row.spv) spv = normalizeSpv(row.spv);
        if (!canvasserId && row.canvasser_id) {
          canvasserId = String(row.canvasser_id).trim();
        }
        if (spv && canvasserId) break;
      }
      return { spv, canvasserId, canvasserName };
    } catch (err) {
      console.warn('[resolveCanvasserIdentityFromPayments warning]', err);
    }
  }

  const localPayments = await readLocalPayments();
  for (const p of localPayments) {
    if (
      doesCanvasserIdentityMatch(
        { canvasserId, canvasserName },
        { canvasserId: p.canvasserId, canvasserName: p.canvasserName }
      )
    ) {
      if (!spv && p.spv) spv = normalizeSpv(p.spv);
      if (!canvasserId && p.canvasserId) canvasserId = p.canvasserId.trim();
      if (spv && canvasserId) break;
    }
  }
  return { spv, canvasserId, canvasserName };
}

export interface ReconcilePaymentUploadsResult {
  matchedUploadsCount: number;
  matchedPaymentRowsCount: number;
  revertedUploadsCount: number;
}

/**
 * Sinkronisasi otomatis antara tabel pre-upload (`payment_uploads`) dan data Excel (`payments`):
 * 1. Setiap pre-upload yang cocok (Peruntukan Tanggal + Canvasser) dengan baris `payments` yang belum punya resi
 *    langsung menempelkan bukti resi, Nama Pengirim, Tanggal Transfer & status `sudah_upload`.
 * 2. Jika file Excel dihapus/diubah sehingga pre-upload yang sebelumnya `matched` tak lagi punya baris Excel,
 *    statusnya otomatis kembali ke `menunggu_excel` (file bukti tetap aman).
 */
export async function reconcilePaymentUploadsWithPayments(): Promise<ReconcilePaymentUploadsResult> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      const uploadRows = (await sql`
        SELECT
          id, kode, target_date, spv, canvasser_id, canvasser_name,
          sender_name, transfer_date, catatan,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          match_status, matched_at, matched_count,
          created_by, created_by_name, created_at, updated_at
        FROM public.payment_uploads
        ORDER BY updated_at DESC, created_at DESC
      `) as Array<Record<string, unknown>>;

      const uploads = uploadRows.map(mapRowToPaymentUpload);
      if (uploads.length === 0) {
        return {
          matchedUploadsCount: 0,
          matchedPaymentRowsCount: 0,
          revertedUploadsCount: 0,
        };
      }

      const uniqueDates = Array.from(
        new Set(uploads.map((u) => u.targetDate).filter(Boolean))
      );
      if (uniqueDates.length === 0) {
        return {
          matchedUploadsCount: 0,
          matchedPaymentRowsCount: 0,
          revertedUploadsCount: 0,
        };
      }

      const paymentRows = (await sql`
        SELECT
          id, tanggal, spv, canvasser_id, canvasser_name, resi_key, catatan
        FROM public.payments
        WHERE tanggal = ANY(${uniqueDates}::date[])
      `) as Array<{
        id: string;
        tanggal: unknown;
        spv: string | null;
        canvasser_id: string | null;
        canvasser_name: string | null;
        resi_key: string | null;
        catatan: string | null;
      }>;

      const paymentsByDate = new Map<
        string,
        Array<{
          id: string;
          date: string;
          spv: string;
          canvasserId: string;
          canvasserName: string;
          resiKey: string | null;
        }>
      >();

      for (const p of paymentRows) {
        const d = normalizeDateString(p.tanggal);
        if (!d) continue;
        const entry = {
          id: String(p.id),
          date: d,
          spv: normalizeSpv(p.spv),
          canvasserId: p.canvasser_id ? String(p.canvasser_id).trim() : '',
          canvasserName: p.canvasser_name ? String(p.canvasser_name).trim() : '',
          resiKey: p.resi_key ? String(p.resi_key) : null,
        };
        const bucket = paymentsByDate.get(d);
        if (bucket) bucket.push(entry);
        else paymentsByDate.set(d, [entry]);
      }

      const assignedPaymentIds = new Set<string>();
      let matchedUploadsCount = 0;
      let matchedPaymentRowsCount = 0;
      let revertedUploadsCount = 0;

      for (const upload of uploads) {
        const candidates = paymentsByDate.get(upload.targetDate) ?? [];
        const matchedRows = candidates.filter((p) =>
          doesUploadMatchPaymentRow(upload, p)
        );

        if (matchedRows.length === 0) {
          if (upload.matchStatus === 'matched' || upload.matchedCount > 0) {
            await sql`
              UPDATE public.payment_uploads
              SET
                match_status = 'menunggu_excel',
                matched_at = NULL,
                matched_count = 0,
                updated_at = NOW()
              WHERE id = ${upload.id}::uuid
            `;
            revertedUploadsCount++;
          }
          continue;
        }

        const rowsNeedingReceipt = matchedRows.filter(
          (p) => !p.resiKey && !assignedPaymentIds.has(p.id)
        );
        const trimmedNote = upload.catatan.trim();

        if (rowsNeedingReceipt.length > 0) {
          const targetIds = rowsNeedingReceipt.map((p) => p.id);
          await sql`
            UPDATE public.payments
            SET
              status = 'sudah_upload',
              sender_name = ${upload.senderName},
              transfer_date = ${upload.transferDate}::date,
              catatan = CASE
                WHEN COALESCE(catatan, '') = '' AND ${trimmedNote} <> '' THEN ${trimmedNote}
                ELSE catatan
              END,
              resi_key = ${upload.resiKey},
              resi_filename = ${upload.resiFilename},
              resi_mime_type = ${upload.resiMimeType},
              resi_size = ${upload.resiSize},
              resi_storage = ${upload.resiStorage},
              updated_at = NOW()
            WHERE id = ANY(${targetIds}::uuid[])
          `;
          for (const rowId of targetIds) {
            assignedPaymentIds.add(rowId);
          }
          matchedPaymentRowsCount += targetIds.length;
        }

        const resolvedSpv =
          upload.spv || matchedRows.find((r) => r.spv)?.spv || '';
        const resolvedCanvId =
          upload.canvasserId ||
          matchedRows.find((r) => r.canvasserId)?.canvasserId ||
          '';

        const wasPending = upload.matchStatus !== 'matched';
        const needsMetaSync =
          wasPending ||
          upload.matchedCount !== matchedRows.length ||
          resolvedSpv !== upload.spv ||
          resolvedCanvId !== upload.canvasserId;

        if (needsMetaSync) {
          await sql`
            UPDATE public.payment_uploads
            SET
              match_status = 'matched',
              matched_at = COALESCE(matched_at, NOW()),
              matched_count = ${matchedRows.length},
              spv = ${resolvedSpv},
              canvasser_id = ${resolvedCanvId},
              updated_at = NOW()
            WHERE id = ${upload.id}::uuid
          `;
        }

        if (wasPending || rowsNeedingReceipt.length > 0) {
          matchedUploadsCount++;
        }
      }

      return {
        matchedUploadsCount,
        matchedPaymentRowsCount,
        revertedUploadsCount,
      };
    } catch (err) {
      console.error('[Neon reconcilePaymentUploadsWithPayments fallback]', err);
    }
  }

  // Fallback local JSON reconciliation
  const [uploads, payments] = await Promise.all([
    readLocalPaymentUploads(),
    readLocalPayments(),
  ]);

  if (uploads.length === 0) {
    return {
      matchedUploadsCount: 0,
      matchedPaymentRowsCount: 0,
      revertedUploadsCount: 0,
    };
  }

  const sortedUploads = [...uploads].sort((a, b) =>
    `${b.updatedAt ?? b.createdAt ?? ''}`.localeCompare(
      `${a.updatedAt ?? a.createdAt ?? ''}`
    )
  );

  const nowIso = new Date().toISOString();
  const assignedPaymentIds = new Set<string>();
  let matchedUploadsCount = 0;
  let matchedPaymentRowsCount = 0;
  let revertedUploadsCount = 0;
  let paymentsChanged = false;
  let uploadsChanged = false;

  const updatedUploadsById = new Map<string, PaymentUploadRecord>();
  const nextPayments = [...payments];

  for (const upload of sortedUploads) {
    const matchedIndices: number[] = [];
    for (let i = 0; i < nextPayments.length; i++) {
      if (doesUploadMatchPaymentRow(upload, nextPayments[i])) {
        matchedIndices.push(i);
      }
    }

    if (matchedIndices.length === 0) {
      if (upload.matchStatus === 'matched' || upload.matchedCount > 0) {
        updatedUploadsById.set(upload.id, {
          ...upload,
          matchStatus: 'menunggu_excel',
          matchedAt: null,
          matchedCount: 0,
          updatedAt: nowIso,
        });
        uploadsChanged = true;
        revertedUploadsCount++;
      } else {
        updatedUploadsById.set(upload.id, upload);
      }
      continue;
    }

    let appliedToRows = 0;
    let resolvedSpv = upload.spv;
    let resolvedCanvId = upload.canvasserId;

    for (const idx of matchedIndices) {
      const p = nextPayments[idx];
      if (!resolvedSpv && p.spv) resolvedSpv = p.spv;
      if (!resolvedCanvId && p.canvasserId) resolvedCanvId = p.canvasserId;
      if (!p.resiKey && !assignedPaymentIds.has(p.id)) {
        nextPayments[idx] = {
          ...p,
          status: 'sudah_upload',
          senderName: upload.senderName,
          transferDate: upload.transferDate,
          catatan: p.catatan || upload.catatan,
          resiKey: upload.resiKey,
          resiFilename: upload.resiFilename,
          resiMimeType: upload.resiMimeType,
          resiSize: upload.resiSize,
          resiStorage: upload.resiStorage,
          updatedAt: nowIso,
        };
        assignedPaymentIds.add(p.id);
        appliedToRows++;
        paymentsChanged = true;
      }
    }

    matchedPaymentRowsCount += appliedToRows;
    const wasPending = upload.matchStatus !== 'matched';
    if (
      wasPending ||
      upload.matchedCount !== matchedIndices.length ||
      resolvedSpv !== upload.spv ||
      resolvedCanvId !== upload.canvasserId
    ) {
      updatedUploadsById.set(upload.id, {
        ...upload,
        spv: resolvedSpv,
        canvasserId: resolvedCanvId,
        matchStatus: 'matched',
        matchedAt: upload.matchedAt ?? nowIso,
        matchedCount: matchedIndices.length,
        updatedAt: nowIso,
      });
      uploadsChanged = true;
    } else {
      updatedUploadsById.set(upload.id, upload);
    }

    if (wasPending || appliedToRows > 0) {
      matchedUploadsCount++;
    }
  }

  if (paymentsChanged) {
    await writeLocalPayments(nextPayments);
  }
  if (uploadsChanged) {
    const nextUploads = uploads.map(
      (u) => updatedUploadsById.get(u.id) ?? u
    );
    await writeLocalPaymentUploads(nextUploads);
  }

  return {
    matchedUploadsCount,
    matchedPaymentRowsCount,
    revertedUploadsCount,
  };
}

/**
 * Sinkronkan `payment_uploads` ketika user/admin langsung mengganti atau menghapus resi
 * pada baris `public.payments` yang sudah ada (agar pre-upload tidak menyimpan resi basi).
 */
async function syncPaymentUploadsForDirectReceiptChange(params: {
  groups: Array<{ date: string; spv: string; canvasserId: string; canvasserName: string }>;
  senderName?: string;
  transferDate?: string | null;
  catatan?: string;
  resi?: {
    key: string;
    filename: string;
    mimeType: string;
    size: number;
    storage: 's3' | 'local';
  } | null;
  removeResi?: boolean;
}): Promise<void> {
  if (params.groups.length === 0) return;

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();
      const targetDates = Array.from(
        new Set(params.groups.map((g) => g.date).filter(Boolean))
      );
      if (targetDates.length === 0) return;

      const rows = (await sql`
        SELECT
          id, kode, target_date, spv, canvasser_id, canvasser_name,
          sender_name, transfer_date, catatan,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          match_status, matched_at, matched_count,
          created_by, created_by_name, created_at, updated_at
        FROM public.payment_uploads
        WHERE target_date = ANY(${targetDates}::date[])
      `) as Array<Record<string, unknown>>;

      const uploads = rows.map(mapRowToPaymentUpload);
      const matchingUploads = uploads.filter((u) =>
        params.groups.some((g) => doesUploadMatchPaymentRow(u, g))
      );
      if (matchingUploads.length === 0) return;

      if (params.removeResi) {
        const ids = matchingUploads.map((u) => u.id);
        await sql`
          DELETE FROM public.payment_uploads
          WHERE id = ANY(${ids}::uuid[])
        `;
        const checkedKeys = new Set<string>();
        for (const u of matchingUploads) {
          if (u.resiKey && !checkedKeys.has(u.resiKey)) {
            checkedKeys.add(u.resiKey);
            await deleteReceiptIfUnusedNeon(u.resiKey, u.resiStorage);
          }
        }
        return;
      }

      if (params.resi) {
        const ids = matchingUploads.map((u) => u.id);
        const trimmedNote = (params.catatan ?? '').trim();
        await sql`
          UPDATE public.payment_uploads
          SET
            sender_name = COALESCE(NULLIF(${(params.senderName ?? '').trim()}, ''), sender_name),
            transfer_date = COALESCE(${params.transferDate || null}::date, transfer_date),
            catatan = CASE WHEN ${trimmedNote} <> '' THEN ${trimmedNote} ELSE catatan END,
            resi_key = ${params.resi.key},
            resi_filename = ${params.resi.filename},
            resi_mime_type = ${params.resi.mimeType},
            resi_size = ${params.resi.size},
            resi_storage = ${params.resi.storage},
            match_status = 'matched',
            matched_at = COALESCE(matched_at, NOW()),
            updated_at = NOW()
          WHERE id = ANY(${ids}::uuid[])
        `;
        const checkedKeys = new Set<string>();
        for (const u of matchingUploads) {
          if (
            u.resiKey &&
            u.resiKey !== params.resi.key &&
            !checkedKeys.has(u.resiKey)
          ) {
            checkedKeys.add(u.resiKey);
            await deleteReceiptIfUnusedNeon(u.resiKey, u.resiStorage);
          }
        }
      }
      return;
    } catch (err) {
      console.warn('[syncPaymentUploadsForDirectReceiptChange neon warning]', err);
    }
  }

  const uploads = await readLocalPaymentUploads();
  const matching = uploads.filter((u) =>
    params.groups.some((g) => doesUploadMatchPaymentRow(u, g))
  );
  if (matching.length === 0) return;

  const matchingIds = new Set(matching.map((u) => u.id));
  const localPayments = await readLocalPayments();

  if (params.removeResi) {
    const remaining = uploads.filter((u) => !matchingIds.has(u.id));
    await writeLocalPaymentUploads(remaining);
    for (const u of matching) {
      await deleteReceiptIfUnusedLocal(
        localPayments,
        u.resiKey,
        u.resiStorage,
        remaining
      );
    }
    return;
  }

  if (params.resi) {
    const nowIso = new Date().toISOString();
    const trimmedNote = (params.catatan ?? '').trim();
    const nextUploads = uploads.map((u) => {
      if (!matchingIds.has(u.id)) return u;
      return {
        ...u,
        senderName: (params.senderName ?? '').trim() || u.senderName,
        transferDate: params.transferDate || u.transferDate,
        catatan: trimmedNote || u.catatan,
        resiKey: params.resi!.key,
        resiFilename: params.resi!.filename,
        resiMimeType: params.resi!.mimeType,
        resiSize: params.resi!.size,
        resiStorage: params.resi!.storage,
        matchStatus: 'matched' as const,
        matchedAt: u.matchedAt ?? nowIso,
        updatedAt: nowIso,
      };
    });
    await writeLocalPaymentUploads(nextUploads);
    for (const u of matching) {
      if (u.resiKey && u.resiKey !== params.resi.key) {
        await deleteReceiptIfUnusedLocal(
          localPayments,
          u.resiKey,
          u.resiStorage,
          nextUploads
        );
      }
    }
  }
}

export interface SavePaymentUploadInput {
  id?: string;
  targetDate: string; // YYYY-MM-DD (Peruntukan Tanggal)
  spv?: string;
  canvasserId?: string;
  canvasserName: string;
  senderName: string;
  transferDate?: string | null; // optional -> defaults to targetDate
  catatan?: string;
  resi?: {
    key: string;
    filename: string;
    mimeType: string;
    size: number;
    storage: 's3' | 'local';
  } | null;
  createdById?: string | null;
  createdByName?: string;
}

export async function savePaymentUpload(
  input: SavePaymentUploadInput
): Promise<{
  upload: PaymentUploadRecord;
  matchedImmediately: boolean;
  matchedCount: number;
  replacedExistingPending: boolean;
  storage: 'neon' | 'local_file';
}> {
  const cleanTargetDate = input.targetDate.trim();
  const cleanTransferDate = input.transferDate?.trim() || cleanTargetDate;
  const cleanSenderName = input.senderName.replace(/\s+/g, ' ').trim();
  const cleanCatatan = (input.catatan ?? '').trim();

  const resolvedIdentity = await resolveCanvasserIdentityFromPayments({
    spv: input.spv,
    canvasserId: input.canvasserId,
    canvasserName: input.canvasserName,
  });

  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      let savedUpload: PaymentUploadRecord | null = null;
      let replacedExistingPending = false;
      const oldReceipts = new Map<string, 's3' | 'local'>();

      if (input.id) {
        const existing = await getPaymentUploadById(input.id);
        if (!existing) {
          throw new Error('Data upload bukti payment tidak ditemukan.');
        }

        const nextResiKey = input.resi?.key ?? existing.resiKey;
        const nextResiFilename = input.resi?.filename ?? existing.resiFilename;
        const nextResiMimeType = input.resi?.mimeType ?? existing.resiMimeType;
        const nextResiSize = input.resi?.size ?? existing.resiSize;
        const nextResiStorage = input.resi?.storage ?? existing.resiStorage;

        if (input.resi && existing.resiKey && existing.resiKey !== input.resi.key) {
          oldReceipts.set(existing.resiKey, existing.resiStorage);
        }

        const rows = (await sql`
          UPDATE public.payment_uploads
          SET
            target_date = ${cleanTargetDate}::date,
            spv = ${resolvedIdentity.spv},
            canvasser_id = ${resolvedIdentity.canvasserId},
            canvasser_name = ${resolvedIdentity.canvasserName},
            sender_name = ${cleanSenderName},
            transfer_date = ${cleanTransferDate}::date,
            catatan = ${cleanCatatan},
            resi_key = ${nextResiKey},
            resi_filename = ${nextResiFilename},
            resi_mime_type = ${nextResiMimeType},
            resi_size = ${nextResiSize},
            resi_storage = ${nextResiStorage},
            match_status = 'menunggu_excel',
            matched_at = NULL,
            matched_count = 0,
            updated_at = NOW()
          WHERE id = ${input.id}::uuid
          RETURNING
            id, kode, target_date, spv, canvasser_id, canvasser_name,
            sender_name, transfer_date, catatan,
            resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
            match_status, matched_at, matched_count,
            created_by, created_by_name, created_at, updated_at
        `) as Array<Record<string, unknown>>;

        if (rows[0]) {
          savedUpload = mapRowToPaymentUpload(rows[0]);
        }
      } else {
        if (!input.resi) {
          throw new Error('Foto / file bukti payment wajib diunggah.');
        }

        // Cek apakah sudah ada pre-upload menunggu_excel untuk tanggal & canvasser yang sama
        const sameDateRows = (await sql`
          SELECT
            id, kode, target_date, spv, canvasser_id, canvasser_name,
            sender_name, transfer_date, catatan,
            resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
            match_status, matched_at, matched_count,
            created_by, created_by_name, created_at, updated_at
          FROM public.payment_uploads
          WHERE target_date = ${cleanTargetDate}::date
            AND match_status = 'menunggu_excel'
          ORDER BY updated_at DESC
        `) as Array<Record<string, unknown>>;

        const existingPending = sameDateRows
          .map(mapRowToPaymentUpload)
          .find((u) =>
            doesCanvasserIdentityMatch(u, resolvedIdentity)
          );

        if (existingPending) {
          replacedExistingPending = true;
          if (
            existingPending.resiKey &&
            existingPending.resiKey !== input.resi.key
          ) {
            oldReceipts.set(
              existingPending.resiKey,
              existingPending.resiStorage
            );
          }
          const rows = (await sql`
            UPDATE public.payment_uploads
            SET
              spv = ${resolvedIdentity.spv || existingPending.spv},
              canvasser_id = ${resolvedIdentity.canvasserId || existingPending.canvasserId},
              canvasser_name = ${resolvedIdentity.canvasserName},
              sender_name = ${cleanSenderName},
              transfer_date = ${cleanTransferDate}::date,
              catatan = ${cleanCatatan},
              resi_key = ${input.resi.key},
              resi_filename = ${input.resi.filename},
              resi_mime_type = ${input.resi.mimeType},
              resi_size = ${input.resi.size},
              resi_storage = ${input.resi.storage},
              updated_at = NOW()
            WHERE id = ${existingPending.id}::uuid
            RETURNING
              id, kode, target_date, spv, canvasser_id, canvasser_name,
              sender_name, transfer_date, catatan,
              resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
              match_status, matched_at, matched_count,
              created_by, created_by_name, created_at, updated_at
          `) as Array<Record<string, unknown>>;
          if (rows[0]) savedUpload = mapRowToPaymentUpload(rows[0]);
        } else {
          const stamp = Date.now().toString(36).slice(-4).toUpperCase();
          const rand = crypto.randomBytes(2).toString('hex').toUpperCase();
          const kode = `UPL-${cleanTargetDate.replace(/-/g, '')}-${rand}-${stamp}`;

          const rows = (await sql`
            INSERT INTO public.payment_uploads (
              kode, target_date, spv, canvasser_id, canvasser_name,
              sender_name, transfer_date, catatan,
              resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
              match_status, created_by, created_by_name
            )
            VALUES (
              ${kode},
              ${cleanTargetDate}::date,
              ${resolvedIdentity.spv},
              ${resolvedIdentity.canvasserId},
              ${resolvedIdentity.canvasserName},
              ${cleanSenderName},
              ${cleanTransferDate}::date,
              ${cleanCatatan},
              ${input.resi.key},
              ${input.resi.filename},
              ${input.resi.mimeType},
              ${input.resi.size},
              ${input.resi.storage},
              'menunggu_excel',
              ${input.createdById ?? null},
              ${input.createdByName || 'User'}
            )
            RETURNING
              id, kode, target_date, spv, canvasser_id, canvasser_name,
              sender_name, transfer_date, catatan,
              resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
              match_status, matched_at, matched_count,
              created_by, created_by_name, created_at, updated_at
          `) as Array<Record<string, unknown>>;
          if (rows[0]) savedUpload = mapRowToPaymentUpload(rows[0]);
        }
      }

      if (savedUpload) {
        // Cek apakah data Excel untuk tanggal + canvasser ini SUDAH ada di public.payments -> langsung match!
        const candidatePayments = (await sql`
          SELECT id, tanggal, spv, canvasser_id, canvasser_name, resi_key, resi_storage
          FROM public.payments
          WHERE tanggal = ${savedUpload.targetDate}::date
        `) as Array<{
          id: string;
          tanggal: unknown;
          spv: string | null;
          canvasser_id: string | null;
          canvasser_name: string | null;
          resi_key: string | null;
          resi_storage: 's3' | 'local' | null;
        }>;

        const matchedPayments = candidatePayments.filter((p) =>
          doesUploadMatchPaymentRow(savedUpload!, {
            date: normalizeDateString(p.tanggal),
            canvasserId: p.canvasser_id ?? '',
            canvasserName: p.canvasser_name ?? '',
          })
        );

        let matchedImmediately = false;
        let matchedCount = 0;

        if (matchedPayments.length > 0) {
          const targetIds = matchedPayments.map((p) => p.id);
          for (const p of matchedPayments) {
            if (p.resi_key && p.resi_key !== savedUpload.resiKey) {
              oldReceipts.set(
                p.resi_key,
                p.resi_storage === 'local' ? 'local' : 's3'
              );
            }
          }

          await sql`
            UPDATE public.payments
            SET
              status = 'sudah_upload',
              sender_name = ${savedUpload.senderName},
              transfer_date = ${savedUpload.transferDate}::date,
              catatan = CASE
                WHEN ${savedUpload.catatan} <> '' THEN ${savedUpload.catatan}
                ELSE catatan
              END,
              resi_key = ${savedUpload.resiKey},
              resi_filename = ${savedUpload.resiFilename},
              resi_mime_type = ${savedUpload.resiMimeType},
              resi_size = ${savedUpload.resiSize},
              resi_storage = ${savedUpload.resiStorage},
              updated_at = NOW()
            WHERE id = ANY(${targetIds}::uuid[])
          `;

          const resolvedSpv =
            savedUpload.spv ||
            normalizeSpv(matchedPayments.find((p) => p.spv)?.spv) ||
            '';
          const resolvedCanvId =
            savedUpload.canvasserId ||
            (matchedPayments.find((p) => p.canvasser_id)?.canvasser_id ?? '').trim();

          const updatedRows = (await sql`
            UPDATE public.payment_uploads
            SET
              match_status = 'matched',
              matched_at = NOW(),
              matched_count = ${matchedPayments.length},
              spv = ${resolvedSpv},
              canvasser_id = ${resolvedCanvId},
              updated_at = NOW()
            WHERE id = ${savedUpload.id}::uuid
            RETURNING
              id, kode, target_date, spv, canvasser_id, canvasser_name,
              sender_name, transfer_date, catatan,
              resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
              match_status, matched_at, matched_count,
              created_by, created_by_name, created_at, updated_at
          `) as Array<Record<string, unknown>>;

          if (updatedRows[0]) {
            savedUpload = mapRowToPaymentUpload(updatedRows[0]);
          }
          matchedImmediately = true;
          matchedCount = matchedPayments.length;
        }

        for (const [oldKey, oldStorage] of oldReceipts.entries()) {
          await deleteReceiptIfUnusedNeon(oldKey, oldStorage);
        }

        return {
          upload: savedUpload,
          matchedImmediately,
          matchedCount,
          replacedExistingPending,
          storage: 'neon',
        };
      }
    } catch (err) {
      if (
        err instanceof Error &&
        (err.message.includes('wajib diunggah') ||
          err.message.includes('tidak ditemukan'))
      ) {
        throw err;
      }
      console.error('[Neon savePaymentUpload fallback]', err);
    }
  }

  // Fallback local JSON persistence
  const [uploads, payments] = await Promise.all([
    readLocalPaymentUploads(),
    readLocalPayments(),
  ]);
  const nowIso = new Date().toISOString();
  const oldReceipts = new Map<string, 's3' | 'local'>();
  let replacedExistingPending = false;
  let savedUpload: PaymentUploadRecord;
  let nextUploads = [...uploads];

  if (input.id) {
    const idx = nextUploads.findIndex((u) => u.id === input.id);
    if (idx === -1) {
      throw new Error('Data upload bukti payment tidak ditemukan.');
    }
    const existing = nextUploads[idx];
    if (input.resi && existing.resiKey && existing.resiKey !== input.resi.key) {
      oldReceipts.set(existing.resiKey, existing.resiStorage);
    }
    savedUpload = {
      ...existing,
      targetDate: cleanTargetDate,
      spv: resolvedIdentity.spv,
      canvasserId: resolvedIdentity.canvasserId,
      canvasserName: resolvedIdentity.canvasserName,
      senderName: cleanSenderName,
      transferDate: cleanTransferDate,
      catatan: cleanCatatan,
      resiKey: input.resi?.key ?? existing.resiKey,
      resiFilename: input.resi?.filename ?? existing.resiFilename,
      resiMimeType: input.resi?.mimeType ?? existing.resiMimeType,
      resiSize: input.resi?.size ?? existing.resiSize,
      resiStorage: input.resi?.storage ?? existing.resiStorage,
      matchStatus: 'menunggu_excel',
      matchedAt: null,
      matchedCount: 0,
      updatedAt: nowIso,
    };
    nextUploads[idx] = savedUpload;
  } else {
    if (!input.resi) {
      throw new Error('Foto / file bukti payment wajib diunggah.');
    }
    const existingIdx = nextUploads.findIndex(
      (u) =>
        u.matchStatus === 'menunggu_excel' &&
        u.targetDate === cleanTargetDate &&
        doesCanvasserIdentityMatch(u, resolvedIdentity)
    );
    if (existingIdx !== -1) {
      replacedExistingPending = true;
      const prev = nextUploads[existingIdx];
      if (prev.resiKey && prev.resiKey !== input.resi.key) {
        oldReceipts.set(prev.resiKey, prev.resiStorage);
      }
      savedUpload = {
        ...prev,
        spv: resolvedIdentity.spv || prev.spv,
        canvasserId: resolvedIdentity.canvasserId || prev.canvasserId,
        canvasserName: resolvedIdentity.canvasserName,
        senderName: cleanSenderName,
        transferDate: cleanTransferDate,
        catatan: cleanCatatan,
        resiKey: input.resi.key,
        resiFilename: input.resi.filename,
        resiMimeType: input.resi.mimeType,
        resiSize: input.resi.size,
        resiStorage: input.resi.storage,
        updatedAt: nowIso,
      };
      nextUploads[existingIdx] = savedUpload;
    } else {
      const stamp = Date.now().toString(36).slice(-4).toUpperCase();
      savedUpload = {
        id: crypto.randomUUID(),
        kode: `UPL-${cleanTargetDate.replace(/-/g, '')}-${String(
          nextUploads.length + 1
        ).padStart(3, '0')}-${stamp}`,
        targetDate: cleanTargetDate,
        spv: resolvedIdentity.spv,
        canvasserId: resolvedIdentity.canvasserId,
        canvasserName: resolvedIdentity.canvasserName,
        senderName: cleanSenderName,
        transferDate: cleanTransferDate,
        catatan: cleanCatatan,
        resiKey: input.resi.key,
        resiFilename: input.resi.filename,
        resiMimeType: input.resi.mimeType,
        resiSize: input.resi.size,
        resiStorage: input.resi.storage,
        matchStatus: 'menunggu_excel',
        matchedAt: null,
        matchedCount: 0,
        createdById: input.createdById ?? null,
        createdByName: input.createdByName || 'User',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      nextUploads.unshift(savedUpload);
    }
  }

  let matchedImmediately = false;
  let matchedCount = 0;
  let nextPayments = payments;

  const matchedPaymentIndices: number[] = [];
  for (let i = 0; i < payments.length; i++) {
    if (doesUploadMatchPaymentRow(savedUpload, payments[i])) {
      matchedPaymentIndices.push(i);
    }
  }

  if (matchedPaymentIndices.length > 0) {
    matchedImmediately = true;
    matchedCount = matchedPaymentIndices.length;
    nextPayments = [...payments];
    let resolvedSpv = savedUpload.spv;
    let resolvedCanvId = savedUpload.canvasserId;

    for (const idx of matchedPaymentIndices) {
      const p = nextPayments[idx];
      if (!resolvedSpv && p.spv) resolvedSpv = p.spv;
      if (!resolvedCanvId && p.canvasserId) resolvedCanvId = p.canvasserId;
      if (p.resiKey && p.resiKey !== savedUpload.resiKey) {
        oldReceipts.set(p.resiKey, p.resiStorage === 'local' ? 'local' : 's3');
      }
      nextPayments[idx] = {
        ...p,
        status: 'sudah_upload',
        senderName: savedUpload.senderName,
        transferDate: savedUpload.transferDate,
        catatan: savedUpload.catatan || p.catatan,
        resiKey: savedUpload.resiKey,
        resiFilename: savedUpload.resiFilename,
        resiMimeType: savedUpload.resiMimeType,
        resiSize: savedUpload.resiSize,
        resiStorage: savedUpload.resiStorage,
        updatedAt: nowIso,
      };
    }

    savedUpload = {
      ...savedUpload,
      spv: resolvedSpv,
      canvasserId: resolvedCanvId,
      matchStatus: 'matched',
      matchedAt: nowIso,
      matchedCount,
      updatedAt: nowIso,
    };
    nextUploads = nextUploads.map((u) =>
      u.id === savedUpload.id ? savedUpload : u
    );
    await writeLocalPayments(nextPayments);
  }

  await writeLocalPaymentUploads(nextUploads);

  for (const [oldKey, oldStorage] of oldReceipts.entries()) {
    await deleteReceiptIfUnusedLocal(
      nextPayments,
      oldKey,
      oldStorage,
      nextUploads
    );
  }

  return {
    upload: savedUpload,
    matchedImmediately,
    matchedCount,
    replacedExistingPending,
    storage: 'local_file',
  };
}

export async function deletePaymentUpload(
  id: string
): Promise<{ deleted: boolean; storage: 'neon' | 'local_file' }> {
  const cleanId = id.trim();
  const existing = await getPaymentUploadById(cleanId);
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      await sql`
        DELETE FROM public.payment_uploads
        WHERE id = ${cleanId}::uuid
      `;
      if (existing?.resiKey) {
        await deleteReceiptIfUnusedNeon(existing.resiKey, existing.resiStorage);
      }
      return { deleted: Boolean(existing), storage: 'neon' };
    } catch (err) {
      console.error('[Neon deletePaymentUpload fallback]', err);
    }
  }

  const [uploads, payments] = await Promise.all([
    readLocalPaymentUploads(),
    readLocalPayments(),
  ]);
  const next = uploads.filter((u) => u.id !== cleanId);
  await writeLocalPaymentUploads(next);

  if (existing?.resiKey) {
    await deleteReceiptIfUnusedLocal(
      payments,
      existing.resiKey,
      existing.resiStorage,
      next
    );
  }

  return { deleted: next.length < uploads.length, storage: 'local_file' };
}

export interface SavePaymentInput {
  id?: string;
  rowNo?: number | null;
  date: string;
  spv?: string;
  canvasserId?: string;
  canvasserName: string;
  productId?: string;
  productName?: string;
  totalProduct?: number;
  metode: string;
  nominal: number;
  status?: PaymentStatus;
  senderName?: string;
  transferDate?: string | null;
  catatan?: string;
  sourceFileId?: string | null;
  sourceFileName?: string;
  sourceFileKey?: string;
  resi?: {
    key: string;
    filename: string;
    mimeType: string;
    size: number;
    storage: 's3' | 'local';
  } | null;
  removeResi?: boolean;
  createdById?: string | null;
  createdByName?: string;
}

export async function savePayment(input: SavePaymentInput): Promise<{
  record: PaymentRecord;
  storage: 'neon' | 'local_file';
}> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      if (input.id) {
        const existing = await getPaymentById(input.id);

        const nextResiKey = input.resi
          ? input.resi.key
          : input.removeResi
          ? null
          : existing?.resiKey ?? null;
        const nextResiFilename = input.resi
          ? input.resi.filename
          : input.removeResi
          ? null
          : existing?.resiFilename ?? null;
        const nextResiMimeType = input.resi
          ? input.resi.mimeType
          : input.removeResi
          ? null
          : existing?.resiMimeType ?? null;
        const nextResiSize = input.resi
          ? input.resi.size
          : input.removeResi
          ? null
          : existing?.resiSize ?? null;
        const nextResiStorage = input.resi
          ? input.resi.storage
          : input.removeResi
          ? null
          : existing?.resiStorage ?? null;

        const nextStatus: PaymentStatus = input.resi
          ? 'sudah_upload'
          : input.removeResi
          ? 'belum_upload'
          : input.status !== undefined
          ? normalizePaymentStatus(input.status, Boolean(nextResiKey))
          : nextResiKey
          ? 'sudah_upload'
          : existing?.status ?? 'belum_upload';

        const nextSenderName = input.removeResi
          ? ''
          : input.senderName !== undefined
          ? input.senderName.trim()
          : existing?.senderName ?? '';
        const nextTransferDate = input.removeResi
          ? null
          : input.transferDate !== undefined
          ? input.transferDate || null
          : existing?.transferDate ?? null;

        const nextCanvasserId = input.canvasserId ?? existing?.canvasserId ?? '';
        const nextProductId = input.productId ?? existing?.productId ?? '';
        const nextProductName = input.productName ?? existing?.productName ?? '';

        let nextImportKey = existing?.importKey ?? null;
        if (existing?.sourceFileId || existing?.importKey) {
          const scope =
            input.sourceFileKey?.trim().toLowerCase() ||
            (existing?.sourceFileName
              ? existing.sourceFileName.trim().toLowerCase()
              : undefined);
          const candidateBase = buildImportKey(
            {
              date: input.date,
              canvasserId: nextCanvasserId,
              canvasserName: input.canvasserName,
              productId: nextProductId,
              productName: nextProductName,
            },
            scope
          );
          const otherKeysRows = (await sql`
            SELECT import_key
            FROM public.payments
            WHERE import_key IS NOT NULL
              AND id <> ${input.id}::uuid
          `) as Array<{ import_key: string }>;
          const usedKeys = new Set(otherKeysRows.map((r) => r.import_key));
          nextImportKey = allocateUniqueImportKey(candidateBase, usedKeys);
        }

        const rows = (await sql`
          UPDATE public.payments
          SET
            row_no = ${input.rowNo ?? existing?.rowNo ?? null},
            tanggal = ${input.date}::date,
            spv = ${
              input.spv !== undefined
                ? normalizeSpv(input.spv)
                : existing?.spv ?? ''
            },
            canvasser_id = ${nextCanvasserId},
            canvasser_name = ${input.canvasserName},
            product_id = ${nextProductId},
            product_name = ${nextProductName},
            total_product = ${Math.max(
              0,
              Math.round(input.totalProduct ?? existing?.totalProduct ?? 0)
            )},
            metode = ${input.metode},
            nominal = ${Math.max(0, Math.round(input.nominal))},
            status = ${nextStatus},
            sender_name = ${nextSenderName},
            transfer_date = ${nextTransferDate}::date,
            catatan = ${input.catatan ?? ''},
            import_key = ${nextImportKey},
            resi_key = ${nextResiKey},
            resi_filename = ${nextResiFilename},
            resi_mime_type = ${nextResiMimeType},
            resi_size = ${nextResiSize},
            resi_storage = ${nextResiStorage},
            updated_at = NOW()
          WHERE id = ${input.id}::uuid
          RETURNING
            id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
            product_id, product_name, total_product,
            metode, nominal, status, sender_name, transfer_date, catatan, import_key,
            source_file_id, source_file_name,
            resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
            created_by_name, created_at, updated_at
        `) as Array<Record<string, unknown>>;

        if (rows[0]) {
          let saved = mapRowToPayment(rows[0]);
          if (input.resi || input.removeResi) {
            await syncPaymentUploadsForDirectReceiptChange({
              groups: [
                {
                  date: saved.date,
                  spv: saved.spv,
                  canvasserId: saved.canvasserId,
                  canvasserName: saved.canvasserName,
                },
              ],
              senderName: saved.senderName,
              transferDate: saved.transferDate,
              catatan: saved.catatan,
              resi: input.resi,
              removeResi: input.removeResi,
            });
          } else if (!nextResiKey) {
            const recRes = await reconcilePaymentUploadsWithPayments();
            if (recRes.matchedPaymentRowsCount > 0) {
              const refreshed = await getPaymentById(saved.id);
              if (refreshed) saved = refreshed;
            }
          }

          if (
            existing?.resiKey &&
            (input.resi || input.removeResi) &&
            existing.resiKey !== nextResiKey
          ) {
            await deleteReceiptIfUnusedNeon(
              existing.resiKey,
              existing.resiStorage
            );
          }

          return {
            record: saved,
            storage: 'neon',
          };
        }
      } else {
        const stamp = Date.now().toString(36).slice(-4).toUpperCase();
        const kode = `PAY-${input.date.replace(/-/g, '')}-${Math.floor(
          100 + Math.random() * 900
        )}-${stamp}`;
        const nextStatus: PaymentStatus = input.resi
          ? 'sudah_upload'
          : normalizePaymentStatus(input.status, false);

        const cleanSourceFileId = input.sourceFileId?.trim() || null;
        const cleanSourceFileName = (input.sourceFileName ?? '').trim();
        let newImportKey: string | null = null;
        if (cleanSourceFileId) {
          const scope =
            input.sourceFileKey?.trim().toLowerCase() ||
            (cleanSourceFileName
              ? cleanSourceFileName.toLowerCase()
              : undefined);
          const candidateBase = buildImportKey(
            {
              date: input.date,
              canvasserId: input.canvasserId ?? '',
              canvasserName: input.canvasserName,
              productId: input.productId ?? '',
              productName: input.productName ?? '',
            },
            scope
          );
          const existingKeysRows = (await sql`
            SELECT import_key
            FROM public.payments
            WHERE import_key IS NOT NULL
          `) as Array<{ import_key: string }>;
          const usedKeys = new Set(existingKeysRows.map((r) => r.import_key));
          newImportKey = allocateUniqueImportKey(candidateBase, usedKeys);
        }

        const rows = (await sql`
          INSERT INTO public.payments (
            kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
            product_id, product_name, total_product,
            metode, nominal, status, sender_name, transfer_date, catatan,
            import_key, source_file_id, source_file_name,
            resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
            created_by, created_by_name
          )
          VALUES (
            ${kode},
            ${input.rowNo ?? null},
            ${input.date}::date,
            ${normalizeSpv(input.spv)},
            ${input.canvasserId ?? ''},
            ${input.canvasserName},
            ${input.productId ?? ''},
            ${input.productName ?? ''},
            ${Math.max(0, Math.round(input.totalProduct ?? 0))},
            ${input.metode},
            ${Math.max(0, Math.round(input.nominal))},
            ${nextStatus},
            ${input.senderName?.trim() ?? ''},
            ${input.transferDate || null}::date,
            ${input.catatan ?? ''},
            ${newImportKey},
            ${cleanSourceFileId}::uuid,
            ${cleanSourceFileName},
            ${input.resi?.key ?? null},
            ${input.resi?.filename ?? null},
            ${input.resi?.mimeType ?? null},
            ${input.resi?.size ?? null},
            ${input.resi?.storage ?? null},
            ${input.createdById ?? null},
            ${input.createdByName || 'Admin'}
          )
          RETURNING
            id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
            product_id, product_name, total_product,
            metode, nominal, status, sender_name, transfer_date, catatan, import_key,
            source_file_id, source_file_name,
            resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
            created_by_name, created_at, updated_at
        `) as Array<Record<string, unknown>>;

        if (rows[0]) {
          let saved = mapRowToPayment(rows[0]);
          if (!input.resi) {
            const recRes = await reconcilePaymentUploadsWithPayments();
            if (recRes.matchedPaymentRowsCount > 0) {
              const refreshed = await getPaymentById(saved.id);
              if (refreshed) saved = refreshed;
            }
          }
          return {
            record: saved,
            storage: 'neon',
          };
        }
      }
    } catch (err) {
      console.error('[Neon savePayment fallback]', err);
    }
  }

  // Fallback local JSON persistence
  const records = await readLocalPayments();
  if (input.id) {
    const idx = records.findIndex((r) => r.id === input.id);
    if (idx !== -1) {
      const existing = records[idx];
      const nextResiKey = input.resi
        ? input.resi.key
        : input.removeResi
        ? null
        : existing.resiKey;
      const nextResiStorage = input.resi
        ? input.resi.storage
        : input.removeResi
        ? null
        : existing.resiStorage;

      const nextStatus: PaymentStatus = input.resi
        ? 'sudah_upload'
        : input.removeResi
        ? 'belum_upload'
        : input.status !== undefined
        ? normalizePaymentStatus(input.status, Boolean(nextResiKey))
        : nextResiKey
        ? 'sudah_upload'
        : existing.status;

      const nextCanvasserId = input.canvasserId ?? existing.canvasserId;
      const nextProductId = input.productId ?? existing.productId;
      const nextProductName = input.productName ?? existing.productName;

      let nextImportKey = existing.importKey ?? null;
      if (existing.sourceFileId || existing.importKey) {
        const scope =
          input.sourceFileKey?.trim().toLowerCase() ||
          (existing.sourceFileName
            ? existing.sourceFileName.trim().toLowerCase()
            : undefined);
        const usedKeys = new Set(
          records
            .filter((r) => r.id !== existing.id && r.importKey)
            .map((r) => r.importKey as string)
        );
        nextImportKey = allocateUniqueImportKey(
          buildImportKey(
            {
              date: input.date,
              canvasserId: nextCanvasserId,
              canvasserName: input.canvasserName,
              productId: nextProductId,
              productName: nextProductName,
            },
            scope
          ),
          usedKeys
        );
      }

      const updated: PaymentRecord = {
        ...existing,
        rowNo: input.rowNo ?? existing.rowNo,
        date: input.date,
        spv:
          input.spv !== undefined ? normalizeSpv(input.spv) : existing.spv,
        canvasserId: nextCanvasserId,
        canvasserName: input.canvasserName,
        productId: nextProductId,
        productName: nextProductName,
        totalProduct: Math.max(
          0,
          Math.round(input.totalProduct ?? existing.totalProduct)
        ),
        metode: input.metode,
        nominal: Math.max(0, Math.round(input.nominal)),
        status: nextStatus,
        senderName: input.removeResi
          ? ''
          : input.senderName !== undefined
          ? input.senderName.trim()
          : existing.senderName,
        transferDate: input.removeResi
          ? null
          : input.transferDate !== undefined
          ? input.transferDate || null
          : existing.transferDate,
        catatan: input.catatan ?? '',
        importKey: nextImportKey,
        resiKey: nextResiKey,
        resiFilename: input.resi
          ? input.resi.filename
          : input.removeResi
          ? null
          : existing.resiFilename,
        resiMimeType: input.resi
          ? input.resi.mimeType
          : input.removeResi
          ? null
          : existing.resiMimeType,
        resiSize: input.resi
          ? input.resi.size
          : input.removeResi
          ? null
          : existing.resiSize,
        resiStorage: nextResiStorage,
        updatedAt: new Date().toISOString(),
      };

      records[idx] = updated;
      await writeLocalPayments(records);

      let finalUpdated = updated;
      if (input.resi || input.removeResi) {
        await syncPaymentUploadsForDirectReceiptChange({
          groups: [
            {
              date: updated.date,
              spv: updated.spv,
              canvasserId: updated.canvasserId,
              canvasserName: updated.canvasserName,
            },
          ],
          senderName: updated.senderName,
          transferDate: updated.transferDate,
          catatan: updated.catatan,
          resi: input.resi,
          removeResi: input.removeResi,
        });
      } else if (!nextResiKey) {
        const recRes = await reconcilePaymentUploadsWithPayments();
        if (recRes.matchedPaymentRowsCount > 0) {
          const refreshed = (await readLocalPayments()).find(
            (r) => r.id === updated.id
          );
          if (refreshed) finalUpdated = refreshed;
        }
      }

      if (
        existing.resiKey &&
        (input.resi || input.removeResi) &&
        existing.resiKey !== nextResiKey
      ) {
        await deleteReceiptIfUnusedLocal(
          await readLocalPayments(),
          existing.resiKey,
          existing.resiStorage
        );
      }

      return { record: finalUpdated, storage: 'local_file' };
    }
  }

  const nextStatus: PaymentStatus = input.resi
    ? 'sudah_upload'
    : normalizePaymentStatus(input.status, false);

  const cleanSourceFileId = input.sourceFileId?.trim() || null;
  const cleanSourceFileName = (input.sourceFileName ?? '').trim();
  let newImportKey: string | null = null;
  if (cleanSourceFileId) {
    const scope =
      input.sourceFileKey?.trim().toLowerCase() ||
      (cleanSourceFileName ? cleanSourceFileName.toLowerCase() : undefined);
    const usedKeys = new Set(
      records.filter((r) => r.importKey).map((r) => r.importKey as string)
    );
    newImportKey = allocateUniqueImportKey(
      buildImportKey(
        {
          date: input.date,
          canvasserId: input.canvasserId ?? '',
          canvasserName: input.canvasserName,
          productId: input.productId ?? '',
          productName: input.productName ?? '',
        },
        scope
      ),
      usedKeys
    );
  }

  const newRecord: PaymentRecord = {
    id: crypto.randomUUID(),
    kode: `PAY-${input.date.replace(/-/g, '')}-${String(
      records.length + 1
    ).padStart(3, '0')}`,
    rowNo: input.rowNo ?? null,
    date: input.date,
    spv: normalizeSpv(input.spv),
    canvasserId: input.canvasserId ?? '',
    canvasserName: input.canvasserName,
    productId: input.productId ?? '',
    productName: input.productName ?? '',
    totalProduct: Math.max(0, Math.round(input.totalProduct ?? 0)),
    metode: input.metode,
    nominal: Math.max(0, Math.round(input.nominal)),
    status: nextStatus,
    senderName: input.senderName?.trim() ?? '',
    transferDate: input.transferDate || null,
    catatan: input.catatan ?? '',
    importKey: newImportKey,
    sourceFileId: cleanSourceFileId,
    sourceFileName: cleanSourceFileName,
    resiKey: input.resi?.key ?? null,
    resiFilename: input.resi?.filename ?? null,
    resiMimeType: input.resi?.mimeType ?? null,
    resiSize: input.resi?.size ?? null,
    resiStorage: input.resi?.storage ?? null,
    createdByName: input.createdByName || 'Admin',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  records.unshift(newRecord);
  await writeLocalPayments(records);
  let finalCreated = newRecord;
  if (!input.resi) {
    const recRes = await reconcilePaymentUploadsWithPayments();
    if (recRes.matchedPaymentRowsCount > 0) {
      const refreshed = (await readLocalPayments()).find(
        (r) => r.id === newRecord.id
      );
      if (refreshed) finalCreated = refreshed;
    }
  }
  return { record: finalCreated, storage: 'local_file' };
}

export interface ApplyGroupReceiptInput {
  ids: string[];
  senderName?: string;
  transferDate?: string | null;
  catatan?: string;
  resi?: {
    key: string;
    filename: string;
    mimeType: string;
    size: number;
    storage: 's3' | 'local';
  } | null;
  removeResi?: boolean;
}

export async function applyReceiptToPayments(
  input: ApplyGroupReceiptInput
): Promise<{
  records: PaymentRecord[];
  storage: 'neon' | 'local_file';
}> {
  const uniqueIds = Array.from(
    new Set(input.ids.map((v) => v.trim()).filter(Boolean))
  );
  if (uniqueIds.length === 0) {
    return { records: [], storage: getNeonSql() ? 'neon' : 'local_file' };
  }

  const sql = getNeonSql();
  const nextStatus: PaymentStatus = input.resi
    ? 'sudah_upload'
    : 'belum_upload';
  const nextSenderName = input.removeResi
    ? ''
    : (input.senderName ?? '').trim();
  const nextTransferDate = input.removeResi
    ? null
    : input.transferDate || null;
  const trimmedNote = (input.catatan ?? '').trim();

  if (sql) {
    try {
      await ensurePaymentSchema();
      const existing = await getPaymentsByIds(uniqueIds);
      const oldReceipts = new Map<string, 's3' | 'local' | null>();
      for (const rec of existing) {
        if (rec.resiKey && rec.resiKey !== input.resi?.key) {
          oldReceipts.set(rec.resiKey, rec.resiStorage);
        }
      }

      const rows = (await sql`
        UPDATE public.payments
        SET
          status = ${nextStatus},
          sender_name = ${nextSenderName},
          transfer_date = ${nextTransferDate}::date,
          catatan = CASE
            WHEN ${trimmedNote} <> '' THEN ${trimmedNote}
            ELSE catatan
          END,
          resi_key = ${input.resi?.key ?? null},
          resi_filename = ${input.resi?.filename ?? null},
          resi_mime_type = ${input.resi?.mimeType ?? null},
          resi_size = ${input.resi?.size ?? null},
          resi_storage = ${input.resi?.storage ?? null},
          updated_at = NOW()
        WHERE id = ANY(${uniqueIds}::uuid[])
        RETURNING
          id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
          product_id, product_name, total_product,
          metode, nominal, status, sender_name, transfer_date, catatan, import_key,
          source_file_id, source_file_name,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          created_by_name, created_at, updated_at
      `) as Array<Record<string, unknown>>;

      const updatedNeonRecords = rows.map(mapRowToPayment);

      await syncPaymentUploadsForDirectReceiptChange({
        groups: updatedNeonRecords.map((r) => ({
          date: r.date,
          spv: r.spv,
          canvasserId: r.canvasserId,
          canvasserName: r.canvasserName,
        })),
        senderName: nextSenderName,
        transferDate: nextTransferDate,
        catatan: trimmedNote,
        resi: input.resi,
        removeResi: input.removeResi,
      });

      for (const [oldKey, oldStorage] of oldReceipts.entries()) {
        await deleteReceiptIfUnusedNeon(oldKey, oldStorage);
      }

      return {
        records: updatedNeonRecords,
        storage: 'neon',
      };
    } catch (err) {
      console.error('[Neon applyReceiptToPayments fallback]', err);
    }
  }

  const allRecords = await readLocalPayments();
  const idSet = new Set(uniqueIds);
  const oldReceipts = new Map<string, 's3' | 'local' | null>();
  const nowIso = new Date().toISOString();
  const updatedRecords: PaymentRecord[] = [];

  const nextAll = allRecords.map((rec) => {
    if (!idSet.has(rec.id)) return rec;
    if (rec.resiKey && rec.resiKey !== input.resi?.key) {
      oldReceipts.set(rec.resiKey, rec.resiStorage);
    }
    const updated: PaymentRecord = {
      ...rec,
      status: nextStatus,
      senderName: nextSenderName,
      transferDate: nextTransferDate,
      catatan: trimmedNote || rec.catatan,
      resiKey: input.resi?.key ?? null,
      resiFilename: input.resi?.filename ?? null,
      resiMimeType: input.resi?.mimeType ?? null,
      resiSize: input.resi?.size ?? null,
      resiStorage: input.resi?.storage ?? null,
      updatedAt: nowIso,
    };
    updatedRecords.push(updated);
    return updated;
  });

  await writeLocalPayments(nextAll);

  await syncPaymentUploadsForDirectReceiptChange({
    groups: updatedRecords.map((r) => ({
      date: r.date,
      spv: r.spv,
      canvasserId: r.canvasserId,
      canvasserName: r.canvasserName,
    })),
    senderName: nextSenderName,
    transferDate: nextTransferDate,
    catatan: trimmedNote,
    resi: input.resi,
    removeResi: input.removeResi,
  });

  for (const [oldKey, oldStorage] of oldReceipts.entries()) {
    await deleteReceiptIfUnusedLocal(nextAll, oldKey, oldStorage);
  }

  return {
    records: updatedRecords,
    storage: 'local_file',
  };
}

export async function updatePaymentStatus(
  id: string,
  status: PaymentStatus
): Promise<{ record: PaymentRecord | null; storage: 'neon' | 'local_file' }> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      const rows = (await sql`
        UPDATE public.payments
        SET status = ${status}, updated_at = NOW()
        WHERE id = ${id}::uuid
        RETURNING
          id, kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
          product_id, product_name, total_product,
          metode, nominal, status, sender_name, transfer_date, catatan, import_key,
          source_file_id, source_file_name,
          resi_key, resi_filename, resi_mime_type, resi_size, resi_storage,
          created_by_name, created_at, updated_at
      `) as Array<Record<string, unknown>>;

      if (rows[0]) {
        return { record: mapRowToPayment(rows[0]), storage: 'neon' };
      }
    } catch (err) {
      console.error('[Neon updatePaymentStatus fallback]', err);
    }
  }

  const records = await readLocalPayments();
  const idx = records.findIndex((r) => r.id === id);
  if (idx === -1) return { record: null, storage: 'local_file' };

  records[idx] = {
    ...records[idx],
    status,
    updatedAt: new Date().toISOString(),
  };
  await writeLocalPayments(records);
  return { record: records[idx], storage: 'local_file' };
}

export async function deletePayment(
  id: string
): Promise<{ deleted: boolean; storage: 'neon' | 'local_file' }> {
  const existing = await getPaymentById(id);
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      await sql`
        DELETE FROM public.payments WHERE id = ${id}::uuid
      `;
      if (existing?.resiKey) {
        await deleteReceiptIfUnusedNeon(existing.resiKey, existing.resiStorage);
      }
      await reconcilePaymentUploadsWithPayments();
      return { deleted: true, storage: 'neon' };
    } catch (err) {
      console.error('[Neon deletePayment fallback]', err);
    }
  }

  const records = await readLocalPayments();
  const next = records.filter((r) => r.id !== id);
  await writeLocalPayments(next);

  if (existing?.resiKey) {
    await deleteReceiptIfUnusedLocal(next, existing.resiKey, existing.resiStorage);
  }
  await reconcilePaymentUploadsWithPayments();

  return { deleted: next.length < records.length, storage: 'local_file' };
}

export async function deletePaymentsBySourceFile(
  sourceFileId: string
): Promise<number> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();
      const targets = (await sql`
        SELECT id, resi_key, resi_storage
        FROM public.payments
        WHERE source_file_id = ${sourceFileId}::uuid
      `) as Array<{
        id: string;
        resi_key: string | null;
        resi_storage: 's3' | 'local' | null;
      }>;

      if (targets.length > 0) {
        await sql`
          DELETE FROM public.payments
          WHERE source_file_id = ${sourceFileId}::uuid
        `;
      }

      const checkedKeys = new Set<string>();
      for (const t of targets) {
        if (t.resi_key && !checkedKeys.has(t.resi_key)) {
          checkedKeys.add(t.resi_key);
          await deleteReceiptIfUnusedNeon(t.resi_key, t.resi_storage);
        }
      }

      await reconcilePaymentUploadsWithPayments();
      return targets.length;
    } catch (err) {
      console.error('[Neon deletePaymentsBySourceFile fallback]', err);
    }
  }

  const records = await readLocalPayments();
  const toDelete = records.filter((r) => r.sourceFileId === sourceFileId);
  const remaining = records.filter((r) => r.sourceFileId !== sourceFileId);

  await writeLocalPayments(remaining);

  const checkedLocalKeys = new Set<string>();
  for (const r of toDelete) {
    if (r.resiKey && !checkedLocalKeys.has(r.resiKey)) {
      checkedLocalKeys.add(r.resiKey);
      await deleteReceiptIfUnusedLocal(remaining, r.resiKey, r.resiStorage);
    }
  }

  await reconcilePaymentUploadsWithPayments();
  return toDelete.length;
}

export async function syncPaymentsFromExcel(
  items: SyncPaymentRawItem[],
  options?: {
    mode?: SyncMode;
    lastUpdate?: string;
    sourceFileId?: string | null;
    sourceFileName?: string;
    sourceFileKey?: string;
    createdById?: string | null;
    createdByName?: string;
  }
): Promise<{
  storage: 'neon' | 'local_file';
  insertedCount: number;
  updatedCount: number;
  removedCount: number;
  totalProcessed: number;
  matchedPreUploadsCount: number;
  matchedPaymentRowsCount: number;
}> {
  const mode: SyncMode = options?.mode === 'replace' ? 'replace' : 'upsert';
  const sourceFileId = options?.sourceFileId ?? null;
  const sourceFileName = (options?.sourceFileName ?? '').trim();
  const sourceFileKey = (options?.sourceFileKey ?? '').trim();

  // Dedup & assign deterministic unique importKey per row (scoped per file root)
  const keyCounts = new Map<string, number>();
  const prepared = items
    .filter((i) => i.canvasserName.trim().length > 0 && i.date.trim().length > 0)
    .map((item, idx) => {
      const baseKey = buildImportKey(item, sourceFileKey || undefined);
      const seen = (keyCounts.get(baseKey) ?? 0) + 1;
      keyCounts.set(baseKey, seen);
      const importKey = seen === 1 ? baseKey : `${baseKey}#${seen}`;
      const rowNo =
        typeof item.rowNo === 'number' && !Number.isNaN(item.rowNo)
          ? item.rowNo
          : idx + 1;

      return {
        importKey,
        rowNo,
        date: item.date.trim(),
        spv: normalizeSpv(item.spv),
        canvasserId: item.canvasserId.trim(),
        canvasserName: item.canvasserName.trim(),
        productId: item.productId.trim(),
        productName: item.productName.trim(),
        totalProduct: Math.max(0, Math.round(Number(item.totalProduct) || 0)),
        nominal: Math.max(0, Math.round(Number(item.nominal) || 0)),
        metode: item.metode?.trim() || 'Transfer Bank',
        catatan: item.catatan?.trim() || '',
      };
    });

  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();

      const existingRows = (await sql`
        SELECT id, import_key, source_file_id, resi_key, resi_storage
        FROM public.payments
      `) as Array<{
        id: string;
        import_key: string | null;
        source_file_id: string | null;
        resi_key: string | null;
        resi_storage: 's3' | 'local' | null;
      }>;

      const existingKeys = new Set(
        existingRows
          .map((r) => r.import_key)
          .filter((k): k is string => Boolean(k))
      );

      let insertedCount = 0;
      let updatedCount = 0;
      let removedCount = 0;

      // Chunk upsert by 200 rows
      const stamp = Date.now().toString(36).slice(-4).toUpperCase();
      for (let i = 0; i < prepared.length; i += 200) {
        const chunk = prepared.slice(i, i + 200);
        const kodes = chunk.map(
          (item, j) =>
            `PAY-${item.date.replace(/-/g, '')}-${String(i + j + 1).padStart(
              3,
              '0'
            )}-${stamp}`
        );
        const rowNos = chunk.map((item) => item.rowNo);
        const dates = chunk.map((item) => item.date);
        const spvs = chunk.map((item) => item.spv);
        const canvIds = chunk.map((item) => item.canvasserId);
        const canvNames = chunk.map((item) => item.canvasserName);
        const prodIds = chunk.map((item) => item.productId);
        const prodNames = chunk.map((item) => item.productName);
        const totalProds = chunk.map((item) => item.totalProduct);
        const metodes = chunk.map((item) => item.metode);
        const nominals = chunk.map((item) => item.nominal);
        const catatans = chunk.map((item) => item.catatan);
        const importKeys = chunk.map((item) => item.importKey);

        for (const item of chunk) {
          if (existingKeys.has(item.importKey)) updatedCount++;
          else insertedCount++;
        }

        await sql`
          INSERT INTO public.payments (
            kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
            product_id, product_name, total_product,
            metode, nominal, status, catatan, import_key,
            source_file_id, source_file_name,
            created_by, created_by_name, updated_at
          )
          SELECT
            t.kode,
            t.row_no,
            t.tanggal::date,
            t.spv,
            t.canvasser_id,
            t.canvasser_name,
            t.product_id,
            t.product_name,
            t.total_product,
            t.metode,
            t.nominal,
            'belum_upload',
            t.catatan,
            t.import_key,
            ${sourceFileId}::uuid,
            ${sourceFileName},
            ${options?.createdById ?? null},
            ${options?.createdByName || 'Admin'},
            NOW()
          FROM unnest(
            ${kodes}::text[],
            ${rowNos}::int[],
            ${dates}::text[],
            ${spvs}::text[],
            ${canvIds}::text[],
            ${canvNames}::text[],
            ${prodIds}::text[],
            ${prodNames}::text[],
            ${totalProds}::int[],
            ${metodes}::text[],
            ${nominals}::bigint[],
            ${catatans}::text[],
            ${importKeys}::text[]
          ) AS t(
            kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
            product_id, product_name, total_product,
            metode, nominal, catatan, import_key
          )
          ON CONFLICT (import_key) WHERE import_key IS NOT NULL DO UPDATE SET
            row_no = EXCLUDED.row_no,
            tanggal = EXCLUDED.tanggal,
            spv = EXCLUDED.spv,
            canvasser_id = EXCLUDED.canvasser_id,
            canvasser_name = EXCLUDED.canvasser_name,
            product_id = EXCLUDED.product_id,
            product_name = EXCLUDED.product_name,
            total_product = EXCLUDED.total_product,
            nominal = EXCLUDED.nominal,
            source_file_id = COALESCE(EXCLUDED.source_file_id, public.payments.source_file_id),
            source_file_name = CASE
              WHEN EXCLUDED.source_file_name <> '' THEN EXCLUDED.source_file_name
              ELSE public.payments.source_file_name
            END,
            catatan = CASE
              WHEN EXCLUDED.catatan <> '' THEN EXCLUDED.catatan
              ELSE public.payments.catatan
            END,
            -- Pertahankan status 'sudah_upload' jika file resi sudah ada
            status = CASE
              WHEN public.payments.resi_key IS NOT NULL AND public.payments.resi_key <> '' THEN 'sudah_upload'
              ELSE public.payments.status
            END,
            updated_at = NOW()
        `;
      }

      const incomingKeySet = new Set(prepared.map((p) => p.importKey));

      if (sourceFileId) {
        // File Excel sebagai ROOT: jika upload ulang dengan nama file sama,
        // baris lama milik file ini yang tidak ada di versi Excel terbaru otomatis dihapus (rewrite bersih)
        const staleInSameFile = existingRows.filter(
          (r) =>
            r.source_file_id === sourceFileId &&
            (!r.import_key || !incomingKeySet.has(r.import_key))
        );
        if (staleInSameFile.length > 0) {
          const deleteIds = staleInSameFile.map((r) => r.id);
          await sql`
            DELETE FROM public.payments
            WHERE id = ANY(${deleteIds}::uuid[])
          `;
          const checkedKeys = new Set<string>();
          for (const stale of staleInSameFile) {
            if (stale.resi_key && !checkedKeys.has(stale.resi_key)) {
              checkedKeys.add(stale.resi_key);
              await deleteReceiptIfUnusedNeon(
                stale.resi_key,
                stale.resi_storage
              );
            }
          }
          removedCount = staleInSameFile.length;
        }
      } else if (mode === 'replace' && prepared.length > 0) {
        const toDelete = existingRows.filter(
          (r) => !r.import_key || !incomingKeySet.has(r.import_key)
        );
        if (toDelete.length > 0) {
          const deleteIds = toDelete.map((r) => r.id);
          await sql`
            DELETE FROM public.payments
            WHERE id = ANY(${deleteIds}::uuid[])
          `;
          removedCount = toDelete.length;
        }
      }

      const reconcileRes = await reconcilePaymentUploadsWithPayments();

      return {
        storage: 'neon',
        insertedCount,
        updatedCount,
        removedCount,
        totalProcessed: prepared.length,
        matchedPreUploadsCount: reconcileRes.matchedUploadsCount,
        matchedPaymentRowsCount: reconcileRes.matchedPaymentRowsCount,
      };
    } catch (err) {
      console.error('[Neon syncPaymentsFromExcel fallback]', err);
    }
  }

  // Fallback local JSON persistence
  const existing = await readLocalPayments();
  const byKey = new Map<string, PaymentRecord>();
  for (const r of existing) {
    if (r.importKey) byKey.set(r.importKey, r);
  }

  let insertedCount = 0;
  let updatedCount = 0;
  let removedCount = 0;
  const incomingKeySet = new Set<string>();
  const nowIso = new Date().toISOString();

  // Mulai dengan data dari file lain (jika sourceFileId dipakai -> rewrite khusus file ini)
  const baseList: PaymentRecord[] = sourceFileId
    ? existing.filter((r) => r.sourceFileId !== sourceFileId)
    : mode === 'replace'
    ? []
    : [...existing];

  const updatedList: PaymentRecord[] = [...baseList];

  for (let i = 0; i < prepared.length; i++) {
    const item = prepared[i];
    incomingKeySet.add(item.importKey);
    const prev = byKey.get(item.importKey);

    if (prev) {
      updatedCount++;
      const merged: PaymentRecord = {
        ...prev,
        rowNo: item.rowNo,
        date: item.date,
        spv: item.spv,
        canvasserId: item.canvasserId,
        canvasserName: item.canvasserName,
        productId: item.productId,
        productName: item.productName,
        totalProduct: item.totalProduct,
        nominal: item.nominal,
        sourceFileId: sourceFileId ?? prev.sourceFileId ?? null,
        sourceFileName: sourceFileName || prev.sourceFileName || '',
        catatan: item.catatan || prev.catatan,
        status: prev.resiKey ? 'sudah_upload' : prev.status,
        updatedAt: nowIso,
      };
      if (sourceFileId || mode === 'replace') {
        updatedList.push(merged);
      } else {
        const idx = updatedList.findIndex((r) => r.id === prev.id);
        if (idx !== -1) updatedList[idx] = merged;
      }
    } else {
      insertedCount++;
      const created: PaymentRecord = {
        id: crypto.randomUUID(),
        kode: `PAY-${item.date.replace(/-/g, '')}-${String(i + 1).padStart(
          3,
          '0'
        )}`,
        rowNo: item.rowNo,
        date: item.date,
        spv: item.spv,
        canvasserId: item.canvasserId,
        canvasserName: item.canvasserName,
        productId: item.productId,
        productName: item.productName,
        totalProduct: item.totalProduct,
        metode: item.metode,
        nominal: item.nominal,
        status: 'belum_upload',
        senderName: '',
        transferDate: null,
        catatan: item.catatan,
        importKey: item.importKey,
        sourceFileId,
        sourceFileName,
        resiKey: null,
        resiFilename: null,
        resiMimeType: null,
        resiSize: null,
        resiStorage: null,
        createdByName: options?.createdByName || 'Admin',
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      updatedList.push(created);
    }
  }

  await writeLocalPayments(updatedList);

  if (sourceFileId) {
    const staleInSameFile = existing.filter(
      (r) =>
        r.sourceFileId === sourceFileId &&
        (!r.importKey || !incomingKeySet.has(r.importKey))
    );
    const checkedKeys = new Set<string>();
    for (const stale of staleInSameFile) {
      if (stale.resiKey && !checkedKeys.has(stale.resiKey)) {
        checkedKeys.add(stale.resiKey);
        await deleteReceiptIfUnusedLocal(
          updatedList,
          stale.resiKey,
          stale.resiStorage
        );
      }
    }
    removedCount = staleInSameFile.length;
  } else if (mode === 'replace') {
    removedCount = existing.filter(
      (r) => !r.importKey || !incomingKeySet.has(r.importKey)
    ).length;
  }

  const reconcileRes = await reconcilePaymentUploadsWithPayments();

  return {
    storage: 'local_file',
    insertedCount,
    updatedCount,
    removedCount,
    totalProcessed: prepared.length,
    matchedPreUploadsCount: reconcileRes.matchedUploadsCount,
    matchedPaymentRowsCount: reconcileRes.matchedPaymentRowsCount,
  };
}

export interface ExcelPaymentRowUpdate {
  id: string;
  rowNo?: number | null;
  date: string;
  spv?: string;
  canvasserId?: string;
  canvasserName: string;
  productId?: string;
  productName?: string;
  totalProduct: number;
  nominal: number;
  metode?: string;
  catatan?: string;
}

export interface ExcelPaymentRowCreate {
  rowNo?: number | null;
  date: string;
  spv?: string;
  canvasserId?: string;
  canvasserName: string;
  productId?: string;
  productName?: string;
  totalProduct: number;
  nominal: number;
  metode?: string;
  catatan?: string;
}

export interface BatchEditExcelPaymentsInput {
  fileId: string;
  fileKey: string;
  fileName: string;
  updates: ExcelPaymentRowUpdate[];
  creates: ExcelPaymentRowCreate[];
  deleteIds: string[];
  editedById?: string | null;
  editedByName?: string;
}

export async function batchEditExcelFilePayments(
  input: BatchEditExcelPaymentsInput
): Promise<{
  storage: 'neon' | 'local_file';
  updatedCount: number;
  createdCount: number;
  deletedCount: number;
  remainingCount: number;
  matchedPreUploadsCount: number;
  matchedPaymentRowsCount: number;
}> {
  const fileId = input.fileId.trim();
  const fileKey = input.fileKey.trim().toLowerCase();
  const fileName = input.fileName.trim();
  const deleteIdSet = new Set(
    input.deleteIds.map((id) => id.trim()).filter(Boolean)
  );

  // Deduplicate updates by id and exclude any row marked for delete
  const updateMap = new Map<string, ExcelPaymentRowUpdate>();
  for (const row of input.updates) {
    const cleanId = row.id.trim();
    if (!cleanId || deleteIdSet.has(cleanId)) continue;
    updateMap.set(cleanId, {
      id: cleanId,
      rowNo:
        row.rowNo !== undefined && row.rowNo !== null && !Number.isNaN(Number(row.rowNo))
          ? Math.max(1, Math.round(Number(row.rowNo)))
          : null,
      date: row.date.trim(),
      spv: normalizeSpv(row.spv),
      canvasserId: (row.canvasserId ?? '').trim(),
      canvasserName: row.canvasserName.trim(),
      productId: (row.productId ?? '').trim(),
      productName: (row.productName ?? '').trim(),
      totalProduct: Math.max(0, Math.round(Number(row.totalProduct) || 0)),
      nominal: Math.max(0, Math.round(Number(row.nominal) || 0)),
      metode: row.metode?.trim() || undefined,
      catatan: (row.catatan ?? '').trim(),
    });
  }

  const cleanCreates = input.creates
    .filter((r) => r.canvasserName.trim().length > 0 && r.date.trim().length > 0)
    .map((row) => ({
      rowNo:
        row.rowNo !== undefined && row.rowNo !== null && !Number.isNaN(Number(row.rowNo))
          ? Math.max(1, Math.round(Number(row.rowNo)))
          : null,
      date: row.date.trim(),
      spv: normalizeSpv(row.spv),
      canvasserId: (row.canvasserId ?? '').trim(),
      canvasserName: row.canvasserName.trim(),
      productId: (row.productId ?? '').trim(),
      productName: (row.productName ?? '').trim(),
      totalProduct: Math.max(0, Math.round(Number(row.totalProduct) || 0)),
      nominal: Math.max(0, Math.round(Number(row.nominal) || 0)),
      metode: row.metode?.trim() || 'Transfer Bank',
      catatan: (row.catatan ?? '').trim(),
    }));

  const sql = getNeonSql();

  if (sql) {
    try {
      await ensurePaymentSchema();

      const allKeyRows = (await sql`
        SELECT id, source_file_id, import_key, resi_key, resi_storage, metode
        FROM public.payments
      `) as Array<{
        id: string;
        source_file_id: string | null;
        import_key: string | null;
        resi_key: string | null;
        resi_storage: 's3' | 'local' | null;
        metode: string | null;
      }>;

      const fileRowsById = new Map<
        string,
        {
          id: string;
          import_key: string | null;
          resi_key: string | null;
          resi_storage: 's3' | 'local' | null;
          metode: string | null;
        }
      >();
      for (const r of allKeyRows) {
        if (r.source_file_id === fileId) {
          fileRowsById.set(r.id, r);
        }
      }

      const validDeletes = Array.from(deleteIdSet).filter((id) =>
        fileRowsById.has(id)
      );
      const validUpdates = Array.from(updateMap.values()).filter((u) =>
        fileRowsById.has(u.id)
      );

      // 1. Delete rows belonging to this file & clean up unreferenced receipts
      let deletedCount = 0;
      if (validDeletes.length > 0) {
        const deletedTargets = validDeletes
          .map((id) => fileRowsById.get(id))
          .filter((r): r is NonNullable<typeof r> => Boolean(r));

        await sql`
          DELETE FROM public.payments
          WHERE source_file_id = ${fileId}::uuid
            AND id = ANY(${validDeletes}::uuid[])
        `;
        deletedCount = deletedTargets.length;

        const checkedKeys = new Set<string>();
        for (const target of deletedTargets) {
          if (target.resi_key && !checkedKeys.has(target.resi_key)) {
            checkedKeys.add(target.resi_key);
            await deleteReceiptIfUnusedNeon(
              target.resi_key,
              target.resi_storage
            );
          }
        }
      }

      // Build used import_key set from rows NOT deleted and NOT being updated
      const updatingIdSet = new Set(validUpdates.map((u) => u.id));
      const deletedIdSetActual = new Set(validDeletes);
      const usedKeys = new Set<string>();
      for (const r of allKeyRows) {
        if (
          r.import_key &&
          !deletedIdSetActual.has(r.id) &&
          !updatingIdSet.has(r.id)
        ) {
          usedKeys.add(r.import_key);
        }
      }

      // 2. Batch update rows (resi_* & status & sender_name & transfer_date untouched!)
      let updatedCount = 0;
      if (validUpdates.length > 0) {
        const updateIds = validUpdates.map((u) => u.id);
        // Clear import_key temporarily on updated rows to avoid unique-key swap collisions
        await sql`
          UPDATE public.payments
          SET import_key = NULL
          WHERE source_file_id = ${fileId}::uuid
            AND id = ANY(${updateIds}::uuid[])
        `;

        const preparedUpdates = validUpdates.map((u) => {
          const prev = fileRowsById.get(u.id);
          const importKey = allocateUniqueImportKey(
            buildImportKey(
              {
                date: u.date,
                canvasserId: u.canvasserId ?? '',
                canvasserName: u.canvasserName,
                productId: u.productId ?? '',
                productName: u.productName ?? '',
              },
              fileKey || undefined
            ),
            usedKeys
          );
          return {
            ...u,
            metode: u.metode || prev?.metode || 'Transfer Bank',
            importKey,
          };
        });

        for (let i = 0; i < preparedUpdates.length; i += 200) {
          const chunk = preparedUpdates.slice(i, i + 200);
          const ids = chunk.map((c) => c.id);
          const rowNos = chunk.map((c) => c.rowNo ?? null);
          const dates = chunk.map((c) => c.date);
          const spvs = chunk.map((c) => c.spv ?? '');
          const canvIds = chunk.map((c) => c.canvasserId ?? '');
          const canvNames = chunk.map((c) => c.canvasserName);
          const prodIds = chunk.map((c) => c.productId ?? '');
          const prodNames = chunk.map((c) => c.productName ?? '');
          const totalProds = chunk.map((c) => c.totalProduct);
          const nominals = chunk.map((c) => c.nominal);
          const metodes = chunk.map((c) => c.metode);
          const catatans = chunk.map((c) => c.catatan ?? '');
          const importKeys = chunk.map((c) => c.importKey);

          await sql`
            UPDATE public.payments AS p
            SET
              row_no = t.row_no,
              tanggal = t.tanggal::date,
              spv = t.spv,
              canvasser_id = t.canvasser_id,
              canvasser_name = t.canvasser_name,
              product_id = t.product_id,
              product_name = t.product_name,
              total_product = t.total_product,
              nominal = t.nominal,
              metode = t.metode,
              catatan = t.catatan,
              import_key = t.import_key,
              updated_at = NOW()
            FROM unnest(
              ${ids}::uuid[],
              ${rowNos}::int[],
              ${dates}::text[],
              ${spvs}::text[],
              ${canvIds}::text[],
              ${canvNames}::text[],
              ${prodIds}::text[],
              ${prodNames}::text[],
              ${totalProds}::int[],
              ${nominals}::bigint[],
              ${metodes}::text[],
              ${catatans}::text[],
              ${importKeys}::text[]
            ) AS t(
              id, row_no, tanggal, spv, canvasser_id, canvasser_name,
              product_id, product_name, total_product, nominal, metode,
              catatan, import_key
            )
            WHERE p.id = t.id
              AND p.source_file_id = ${fileId}::uuid
          `;
        }
        updatedCount = preparedUpdates.length;
      }

      // 3. Batch insert newly added rows attached to this root file
      let createdCount = 0;
      if (cleanCreates.length > 0) {
        const stamp = Date.now().toString(36).slice(-4).toUpperCase();
        const randPrefix = crypto.randomBytes(2).toString('hex').toUpperCase();
        const preparedCreates = cleanCreates.map((c, idx) => ({
          ...c,
          kode: `PAY-${c.date.replace(/-/g, '')}-${String(idx + 1).padStart(
            3,
            '0'
          )}-${stamp}${randPrefix}`,
          importKey: allocateUniqueImportKey(
            buildImportKey(
              {
                date: c.date,
                canvasserId: c.canvasserId,
                canvasserName: c.canvasserName,
                productId: c.productId,
                productName: c.productName,
              },
              fileKey || undefined
            ),
            usedKeys
          ),
        }));

        for (let i = 0; i < preparedCreates.length; i += 200) {
          const chunk = preparedCreates.slice(i, i + 200);
          const kodes = chunk.map((c) => c.kode);
          const rowNos = chunk.map((c) => c.rowNo ?? null);
          const dates = chunk.map((c) => c.date);
          const spvs = chunk.map((c) => c.spv);
          const canvIds = chunk.map((c) => c.canvasserId);
          const canvNames = chunk.map((c) => c.canvasserName);
          const prodIds = chunk.map((c) => c.productId);
          const prodNames = chunk.map((c) => c.productName);
          const totalProds = chunk.map((c) => c.totalProduct);
          const metodes = chunk.map((c) => c.metode);
          const nominals = chunk.map((c) => c.nominal);
          const catatans = chunk.map((c) => c.catatan);
          const importKeys = chunk.map((c) => c.importKey);

          await sql`
            INSERT INTO public.payments (
              kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
              product_id, product_name, total_product,
              metode, nominal, status, catatan, import_key,
              source_file_id, source_file_name,
              created_by, created_by_name, updated_at
            )
            SELECT
              t.kode,
              t.row_no,
              t.tanggal::date,
              t.spv,
              t.canvasser_id,
              t.canvasser_name,
              t.product_id,
              t.product_name,
              t.total_product,
              t.metode,
              t.nominal,
              'belum_upload',
              t.catatan,
              t.import_key,
              ${fileId}::uuid,
              ${fileName},
              ${input.editedById ?? null},
              ${input.editedByName || 'Admin'},
              NOW()
            FROM unnest(
              ${kodes}::text[],
              ${rowNos}::int[],
              ${dates}::text[],
              ${spvs}::text[],
              ${canvIds}::text[],
              ${canvNames}::text[],
              ${prodIds}::text[],
              ${prodNames}::text[],
              ${totalProds}::int[],
              ${metodes}::text[],
              ${nominals}::bigint[],
              ${catatans}::text[],
              ${importKeys}::text[]
            ) AS t(
              kode, row_no, tanggal, spv, canvasser_id, canvasser_name,
              product_id, product_name, total_product,
              metode, nominal, catatan, import_key
            )
          `;
        }
        createdCount = preparedCreates.length;
      }

      const countRows = (await sql`
        SELECT COUNT(*)::int AS cnt
        FROM public.payments
        WHERE source_file_id = ${fileId}::uuid
      `) as Array<{ cnt: number }>;

      const reconcileRes = await reconcilePaymentUploadsWithPayments();

      return {
        storage: 'neon',
        updatedCount,
        createdCount,
        deletedCount,
        remainingCount: countRows[0]?.cnt ?? 0,
        matchedPreUploadsCount: reconcileRes.matchedUploadsCount,
        matchedPaymentRowsCount: reconcileRes.matchedPaymentRowsCount,
      };
    } catch (err) {
      console.error('[Neon batchEditExcelFilePayments fallback]', err);
    }
  }

  // Fallback local JSON persistence
  const existing = await readLocalPayments();
  const nowIso = new Date().toISOString();

  const toDelete = existing.filter(
    (r) => r.sourceFileId === fileId && deleteIdSet.has(r.id)
  );
  const deletedIdSetActual = new Set(toDelete.map((r) => r.id));

  const kept = existing.filter((r) => !deletedIdSetActual.has(r.id));

  const usedKeys = new Set<string>();
  for (const r of kept) {
    if (
      r.importKey &&
      !(r.sourceFileId === fileId && updateMap.has(r.id))
    ) {
      usedKeys.add(r.importKey);
    }
  }

  let updatedCount = 0;
  const nextList = kept.map((r) => {
    if (r.sourceFileId !== fileId) return r;
    const upd = updateMap.get(r.id);
    if (!upd) return r;
    updatedCount++;
    const importKey = allocateUniqueImportKey(
      buildImportKey(
        {
          date: upd.date,
          canvasserId: upd.canvasserId ?? '',
          canvasserName: upd.canvasserName,
          productId: upd.productId ?? '',
          productName: upd.productName ?? '',
        },
        fileKey || undefined
      ),
      usedKeys
    );
    return {
      ...r,
      rowNo: upd.rowNo ?? null,
      date: upd.date,
      spv: upd.spv ?? '',
      canvasserId: upd.canvasserId ?? '',
      canvasserName: upd.canvasserName,
      productId: upd.productId ?? '',
      productName: upd.productName ?? '',
      totalProduct: upd.totalProduct,
      nominal: upd.nominal,
      metode: upd.metode || r.metode || 'Transfer Bank',
      catatan: upd.catatan ?? '',
      importKey,
      updatedAt: nowIso,
    };
  });

  let createdCount = 0;
  const stamp = Date.now().toString(36).slice(-4).toUpperCase();
  for (let i = 0; i < cleanCreates.length; i++) {
    const c = cleanCreates[i];
    createdCount++;
    const importKey = allocateUniqueImportKey(
      buildImportKey(
        {
          date: c.date,
          canvasserId: c.canvasserId,
          canvasserName: c.canvasserName,
          productId: c.productId,
          productName: c.productName,
        },
        fileKey || undefined
      ),
      usedKeys
    );
    nextList.push({
      id: crypto.randomUUID(),
      kode: `PAY-${c.date.replace(/-/g, '')}-${String(i + 1).padStart(
        3,
        '0'
      )}-${stamp}`,
      rowNo: c.rowNo,
      date: c.date,
      spv: c.spv,
      canvasserId: c.canvasserId,
      canvasserName: c.canvasserName,
      productId: c.productId,
      productName: c.productName,
      totalProduct: c.totalProduct,
      metode: c.metode,
      nominal: c.nominal,
      status: 'belum_upload',
      senderName: '',
      transferDate: null,
      catatan: c.catatan,
      importKey,
      sourceFileId: fileId,
      sourceFileName: fileName,
      resiKey: null,
      resiFilename: null,
      resiMimeType: null,
      resiSize: null,
      resiStorage: null,
      createdByName: input.editedByName || 'Admin',
      createdAt: nowIso,
      updatedAt: nowIso,
    });
  }

  await writeLocalPayments(nextList);

  const checkedKeys = new Set<string>();
  for (const del of toDelete) {
    if (del.resiKey && !checkedKeys.has(del.resiKey)) {
      checkedKeys.add(del.resiKey);
      await deleteReceiptIfUnusedLocal(nextList, del.resiKey, del.resiStorage);
    }
  }

  const reconcileRes = await reconcilePaymentUploadsWithPayments();
  const remainingCount = nextList.filter((r) => r.sourceFileId === fileId).length;
  return {
    storage: 'local_file',
    updatedCount,
    createdCount,
    deletedCount: toDelete.length,
    remainingCount,
    matchedPreUploadsCount: reconcileRes.matchedUploadsCount,
    matchedPaymentRowsCount: reconcileRes.matchedPaymentRowsCount,
  };
}

export async function renamePaymentsSourceFile(input: {
  sourceFileId: string;
  oldFileKey: string;
  newFileKey: string;
  newFileName: string;
}): Promise<number> {
  const fileId = input.sourceFileId.trim();
  const oldKey = input.oldFileKey.trim().toLowerCase();
  const newKey = input.newFileKey.trim().toLowerCase();
  const newName = input.newFileName.trim();
  const keyChanged = oldKey !== newKey;

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensurePaymentSchema();

      const targetRows = (await sql`
        SELECT id, tanggal, canvasser_id, canvasser_name, product_id, product_name, import_key
        FROM public.payments
        WHERE source_file_id = ${fileId}::uuid
        ORDER BY COALESCE(row_no, 999999) ASC, created_at ASC
      `) as Array<{
        id: string;
        tanggal: unknown;
        canvasser_id: string | null;
        canvasser_name: string | null;
        product_id: string | null;
        product_name: string | null;
        import_key: string | null;
      }>;

      if (targetRows.length === 0) return 0;

      if (!keyChanged) {
        await sql`
          UPDATE public.payments
          SET source_file_name = ${newName}, updated_at = NOW()
          WHERE source_file_id = ${fileId}::uuid
        `;
        return targetRows.length;
      }

      const otherKeyRows = (await sql`
        SELECT import_key
        FROM public.payments
        WHERE import_key IS NOT NULL
          AND (source_file_id IS NULL OR source_file_id <> ${fileId}::uuid)
      `) as Array<{ import_key: string }>;
      const usedKeys = new Set(otherKeyRows.map((r) => r.import_key));

      // Clear import_key on target rows first to avoid unique-key swap collisions
      await sql`
        UPDATE public.payments
        SET import_key = NULL
        WHERE source_file_id = ${fileId}::uuid
      `;

      const prepared = targetRows.map((row) => {
        const baseKey = buildImportKey(
          {
            date: normalizeDateString(row.tanggal),
            canvasserId: row.canvasser_id ? String(row.canvasser_id) : '',
            canvasserName: row.canvasser_name ? String(row.canvasser_name) : '',
            productId: row.product_id ? String(row.product_id) : '',
            productName: row.product_name ? String(row.product_name) : '',
          },
          newKey || undefined
        );
        const nextImportKey = allocateUniqueImportKey(baseKey, usedKeys);
        return { id: row.id, importKey: nextImportKey };
      });

      for (let i = 0; i < prepared.length; i += 200) {
        const chunk = prepared.slice(i, i + 200);
        const ids = chunk.map((c) => c.id);
        const keys = chunk.map((c) => c.importKey);

        await sql`
          UPDATE public.payments AS p
          SET
            source_file_name = ${newName},
            import_key = t.import_key,
            updated_at = NOW()
          FROM unnest(${ids}::uuid[], ${keys}::text[]) AS t(id, import_key)
          WHERE p.id = t.id
            AND p.source_file_id = ${fileId}::uuid
        `;
      }

      return prepared.length;
    } catch (err) {
      console.error('[Neon renamePaymentsSourceFile fallback]', err);
    }
  }

  // Fallback local JSON persistence
  const records = await readLocalPayments();
  const usedKeys = new Set<string>();
  for (const r of records) {
    if (r.importKey && r.sourceFileId !== fileId) {
      usedKeys.add(r.importKey);
    }
  }

  let updatedCount = 0;
  const nowIso = new Date().toISOString();
  const nextRecords = records.map((r) => {
    if (r.sourceFileId !== fileId) return r;
    updatedCount++;
    const nextImportKey = keyChanged
      ? allocateUniqueImportKey(
          buildImportKey(
            {
              date: r.date,
              canvasserId: r.canvasserId,
              canvasserName: r.canvasserName,
              productId: r.productId,
              productName: r.productName,
            },
            newKey || undefined
          ),
          usedKeys
        )
      : r.importKey ?? null;
    return {
      ...r,
      sourceFileName: newName,
      importKey: nextImportKey,
      updatedAt: nowIso,
    };
  });

  if (updatedCount > 0) {
    await writeLocalPayments(nextRecords);
  }
  return updatedCount;
}
