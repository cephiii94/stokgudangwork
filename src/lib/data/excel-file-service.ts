import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type { ExcelUploadFile } from '@/types/stock';
import { getNeonSql } from '@/lib/db/neon';
import {
  deletePaymentsBySourceFile,
  listPayments,
  renamePaymentsSourceFile,
} from '@/lib/data/payment-service';

const LOCAL_FILES_PATH = path.join(
  process.cwd(),
  'data',
  'local-excel-files.json'
);

let excelUploadsSchemaPromise: Promise<void> | null = null;

export async function ensureExcelUploadsSchema(): Promise<void> {
  const sql = getNeonSql();
  if (!sql) return;

  if (!excelUploadsSchemaPromise) {
    excelUploadsSchemaPromise = (async () => {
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
      } catch (err) {
        excelUploadsSchemaPromise = null;
        console.warn('[ensureExcelUploadsSchema warning]', err);
      }
    })();
  }

  await excelUploadsSchemaPromise;
}

async function readLocalExcelFiles(): Promise<ExcelUploadFile[]> {
  try {
    const raw = await fs.readFile(LOCAL_FILES_PATH, 'utf-8');
    return JSON.parse(raw) as ExcelUploadFile[];
  } catch {
    return [];
  }
}

async function writeLocalExcelFiles(files: ExcelUploadFile[]): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_FILES_PATH), { recursive: true });
  await fs.writeFile(
    LOCAL_FILES_PATH,
    JSON.stringify(files, null, 2),
    'utf-8'
  );
}

export function normalizeFileKey(fileName: string): string {
  return fileName.trim().toLowerCase();
}

function mapRowToExcelFile(row: Record<string, unknown>): ExcelUploadFile {
  return {
    id: String(row.id),
    fileKey: String(row.file_key ?? ''),
    fileName: String(row.file_name ?? ''),
    fileSize: Number(row.file_size ?? 0),
    detectedSheets: row.detected_sheets ? String(row.detected_sheets) : '',
    paymentsCount: Number(row.live_payments_count ?? row.payments_count ?? 0),
    gudangCount: Number(row.gudang_count ?? 0),
    canvasserItemsCount: Number(row.canvasser_items_count ?? 0),
    opnameCount: Number(row.opname_count ?? 0),
    uploadedResiCount: Number(row.uploaded_resi_count ?? 0),
    totalPaymentNominal: Number(row.total_payment_nominal ?? 0),
    uploadedBy: row.uploaded_by ? String(row.uploaded_by) : 'Admin',
    uploadCount: Number(row.upload_count ?? 1),
    createdAt: row.created_at
      ? String(row.created_at)
      : new Date().toISOString(),
    updatedAt: row.updated_at
      ? String(row.updated_at)
      : new Date().toISOString(),
  };
}

export async function upsertExcelUploadRoot(input: {
  fileName: string;
  fileSize?: number;
  detectedSheets?: string;
  paymentsCount?: number;
  gudangCount?: number;
  canvasserItemsCount?: number;
  opnameCount?: number;
  uploadedBy?: string;
}): Promise<{ file: ExcelUploadFile; isRewrite: boolean }> {
  const cleanName = input.fileName.trim() || 'upload.xlsx';
  const fileKey = normalizeFileKey(cleanName);
  const fileSize = Math.max(0, Math.round(input.fileSize ?? 0));
  const detectedSheets = (input.detectedSheets ?? '').trim();
  const uploadedBy = input.uploadedBy || 'Admin';

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureExcelUploadsSchema();

      const existing = (await sql`
        SELECT id FROM public.excel_uploads WHERE file_key = ${fileKey} LIMIT 1
      `) as Array<{ id: string }>;
      const isRewrite = existing.length > 0;

      const rows = (await sql`
        INSERT INTO public.excel_uploads (
          file_key, file_name, file_size, detected_sheets,
          payments_count, gudang_count, canvasser_items_count, opname_count,
          uploaded_by, upload_count, created_at, updated_at
        )
        VALUES (
          ${fileKey},
          ${cleanName},
          ${fileSize},
          ${detectedSheets},
          ${input.paymentsCount ?? 0},
          ${input.gudangCount ?? 0},
          ${input.canvasserItemsCount ?? 0},
          ${input.opnameCount ?? 0},
          ${uploadedBy},
          1,
          NOW(),
          NOW()
        )
        ON CONFLICT (file_key) DO UPDATE SET
          file_name = EXCLUDED.file_name,
          file_size = EXCLUDED.file_size,
          detected_sheets = EXCLUDED.detected_sheets,
          payments_count = EXCLUDED.payments_count,
          gudang_count = EXCLUDED.gudang_count,
          canvasser_items_count = EXCLUDED.canvasser_items_count,
          opname_count = EXCLUDED.opname_count,
          uploaded_by = EXCLUDED.uploaded_by,
          upload_count = public.excel_uploads.upload_count + 1,
          updated_at = NOW()
        RETURNING *
      `) as Array<Record<string, unknown>>;

      if (rows[0]) {
        return {
          file: mapRowToExcelFile(rows[0]),
          isRewrite,
        };
      }
    } catch (err) {
      console.error('[Neon upsertExcelUploadRoot fallback]', err);
    }
  }

  // Fallback lokal
  const files = await readLocalExcelFiles();
  const nowIso = new Date().toISOString();
  const idx = files.findIndex((f) => f.fileKey === fileKey);

  if (idx !== -1) {
    const updated: ExcelUploadFile = {
      ...files[idx],
      fileName: cleanName,
      fileSize,
      detectedSheets,
      paymentsCount: input.paymentsCount ?? files[idx].paymentsCount,
      gudangCount: input.gudangCount ?? files[idx].gudangCount,
      canvasserItemsCount:
        input.canvasserItemsCount ?? files[idx].canvasserItemsCount,
      opnameCount: input.opnameCount ?? files[idx].opnameCount,
      uploadedBy,
      uploadCount: (files[idx].uploadCount || 1) + 1,
      updatedAt: nowIso,
    };
    files[idx] = updated;
    await writeLocalExcelFiles(files);
    return { file: updated, isRewrite: true };
  }

  const created: ExcelUploadFile = {
    id: crypto.randomUUID(),
    fileKey,
    fileName: cleanName,
    fileSize,
    detectedSheets,
    paymentsCount: input.paymentsCount ?? 0,
    gudangCount: input.gudangCount ?? 0,
    canvasserItemsCount: input.canvasserItemsCount ?? 0,
    opnameCount: input.opnameCount ?? 0,
    uploadedResiCount: 0,
    totalPaymentNominal: 0,
    uploadedBy,
    uploadCount: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  files.unshift(created);
  await writeLocalExcelFiles(files);
  return { file: created, isRewrite: false };
}

export async function getExcelUploadFileById(
  id: string
): Promise<ExcelUploadFile | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureExcelUploadsSchema();
      await sql`
        ALTER TABLE public.payments
          ADD COLUMN IF NOT EXISTS source_file_id UUID REFERENCES public.excel_uploads(id) ON DELETE CASCADE,
          ADD COLUMN IF NOT EXISTS source_file_name TEXT DEFAULT ''
      `;

      const rows = (await sql`
        SELECT
          e.*,
          COUNT(p.id)::int AS live_payments_count,
          COUNT(p.id) FILTER (WHERE p.status = 'sudah_upload')::int AS uploaded_resi_count,
          COALESCE(SUM(p.nominal), 0)::bigint AS total_payment_nominal
        FROM public.excel_uploads e
        LEFT JOIN public.payments p ON p.source_file_id = e.id
        WHERE e.id = ${cleanId}::uuid
        GROUP BY e.id
        LIMIT 1
      `) as Array<Record<string, unknown>>;

      return rows[0] ? mapRowToExcelFile(rows[0]) : null;
    } catch (err) {
      console.error('[Neon getExcelUploadFileById fallback]', err);
    }
  }

  const [files, paymentRes] = await Promise.all([
    readLocalExcelFiles(),
    listPayments({}),
  ]);
  const target = files.find((f) => f.id === cleanId);
  if (!target) return null;

  const childPayments = paymentRes.records.filter(
    (p) => p.sourceFileId === target.id
  );
  return {
    ...target,
    paymentsCount: childPayments.length,
    uploadedResiCount: childPayments.filter((p) => p.status === 'sudah_upload')
      .length,
    totalPaymentNominal: childPayments.reduce((sum, p) => sum + p.nominal, 0),
  };
}

export async function touchExcelUploadStats(
  id: string,
  options?: { paymentsCount?: number; updatedBy?: string }
): Promise<ExcelUploadFile | null> {
  const cleanId = id.trim();
  if (!cleanId) return null;

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureExcelUploadsSchema();
      const liveCounts = (await sql`
        SELECT COUNT(*)::int AS cnt
        FROM public.payments
        WHERE source_file_id = ${cleanId}::uuid
      `) as Array<{ cnt: number }>;
      const nextCount =
        options?.paymentsCount !== undefined
          ? Math.max(0, Math.round(options.paymentsCount))
          : liveCounts[0]?.cnt ?? 0;

      await sql`
        UPDATE public.excel_uploads
        SET
          payments_count = ${nextCount},
          uploaded_by = COALESCE(NULLIF(${options?.updatedBy ?? ''}, ''), uploaded_by),
          updated_at = NOW()
        WHERE id = ${cleanId}::uuid
      `;

      return getExcelUploadFileById(cleanId);
    } catch (err) {
      console.error('[Neon touchExcelUploadStats fallback]', err);
    }
  }

  const files = await readLocalExcelFiles();
  const idx = files.findIndex((f) => f.id === cleanId);
  if (idx === -1) return null;

  const paymentRes = await listPayments({});
  const childPayments = paymentRes.records.filter(
    (p) => p.sourceFileId === cleanId
  );

  files[idx] = {
    ...files[idx],
    paymentsCount: options?.paymentsCount ?? childPayments.length,
    uploadedBy: options?.updatedBy || files[idx].uploadedBy,
    updatedAt: new Date().toISOString(),
  };
  await writeLocalExcelFiles(files);
  return {
    ...files[idx],
    paymentsCount: childPayments.length,
    uploadedResiCount: childPayments.filter((p) => p.status === 'sudah_upload')
      .length,
    totalPaymentNominal: childPayments.reduce((sum, p) => sum + p.nominal, 0),
  };
}

export async function listExcelUploadFiles(): Promise<ExcelUploadFile[]> {
  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureExcelUploadsSchema();
      // Pastikan kolom source_file_id sudah ada sebelum LEFT JOIN
      await sql`
        ALTER TABLE public.payments
          ADD COLUMN IF NOT EXISTS source_file_id UUID REFERENCES public.excel_uploads(id) ON DELETE CASCADE,
          ADD COLUMN IF NOT EXISTS source_file_name TEXT DEFAULT ''
      `;

      const rows = (await sql`
        SELECT
          e.*,
          COUNT(p.id)::int AS live_payments_count,
          COUNT(p.id) FILTER (WHERE p.status = 'sudah_upload')::int AS uploaded_resi_count,
          COALESCE(SUM(p.nominal), 0)::bigint AS total_payment_nominal
        FROM public.excel_uploads e
        LEFT JOIN public.payments p ON p.source_file_id = e.id
        GROUP BY e.id
        ORDER BY e.updated_at DESC
      `) as Array<Record<string, unknown>>;

      return rows.map(mapRowToExcelFile);
    } catch (err) {
      console.error('[Neon listExcelUploadFiles fallback]', err);
    }
  }

  const [files, paymentRes] = await Promise.all([
    readLocalExcelFiles(),
    listPayments({}),
  ]);

  return files
    .map((f) => {
      const childPayments = paymentRes.records.filter(
        (p) => p.sourceFileId === f.id
      );
      return {
        ...f,
        paymentsCount: childPayments.length,
        uploadedResiCount: childPayments.filter(
          (p) => p.status === 'sudah_upload'
        ).length,
        totalPaymentNominal: childPayments.reduce(
          (sum, p) => sum + p.nominal,
          0
        ),
      };
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function renameExcelUploadFile(input: {
  id: string;
  newFileName: string;
  updatedBy?: string;
}): Promise<{
  renamed: boolean;
  conflict?: boolean;
  previousFileName: string;
  file: ExcelUploadFile | null;
  updatedPayments: number;
  storage: 'neon' | 'local_file';
}> {
  const cleanId = input.id.trim();
  const cleanName = input.newFileName.trim();
  const newKey = normalizeFileKey(cleanName);
  const updatedBy = input.updatedBy?.trim() || 'Admin';

  if (!cleanId || !cleanName) {
    throw new Error('ID dan nama file baru wajib diisi.');
  }
  if (/[\\/:*?"<>|]/.test(cleanName)) {
    throw new Error(
      'Nama file tidak boleh mengandung karakter khusus (\\ / : * ? " < > |).'
    );
  }
  if (cleanName.length > 180) {
    throw new Error('Nama file maksimal 180 karakter.');
  }

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureExcelUploadsSchema();

      const currentRows = (await sql`
        SELECT id, file_key, file_name
        FROM public.excel_uploads
        WHERE id = ${cleanId}::uuid
        LIMIT 1
      `) as Array<{ id: string; file_key: string; file_name: string }>;

      const current = currentRows[0];
      if (!current) {
        return {
          renamed: false,
          previousFileName: '',
          file: null,
          updatedPayments: 0,
          storage: 'neon',
        };
      }

      const conflictRows = (await sql`
        SELECT id, file_name
        FROM public.excel_uploads
        WHERE file_key = ${newKey}
          AND id <> ${cleanId}::uuid
        LIMIT 1
      `) as Array<{ id: string; file_name: string }>;

      if (conflictRows[0]) {
        return {
          renamed: false,
          conflict: true,
          previousFileName: current.file_name,
          file: null,
          updatedPayments: 0,
          storage: 'neon',
        };
      }

      await sql`
        UPDATE public.excel_uploads
        SET
          file_key = ${newKey},
          file_name = ${cleanName},
          uploaded_by = ${updatedBy},
          updated_at = NOW()
        WHERE id = ${cleanId}::uuid
      `;

      const updatedPayments = await renamePaymentsSourceFile({
        sourceFileId: cleanId,
        oldFileKey: current.file_key,
        newFileKey: newKey,
        newFileName: cleanName,
      });

      const updatedFile = await getExcelUploadFileById(cleanId);
      return {
        renamed: true,
        previousFileName: current.file_name,
        file: updatedFile,
        updatedPayments,
        storage: 'neon',
      };
    } catch (err) {
      console.error('[Neon renameExcelUploadFile fallback]', err);
    }
  }

  // Fallback lokal
  const files = await readLocalExcelFiles();
  const idx = files.findIndex((f) => f.id === cleanId);
  if (idx === -1) {
    return {
      renamed: false,
      previousFileName: '',
      file: null,
      updatedPayments: 0,
      storage: 'local_file',
    };
  }

  const conflict = files.find((f) => f.fileKey === newKey && f.id !== cleanId);
  if (conflict) {
    return {
      renamed: false,
      conflict: true,
      previousFileName: files[idx].fileName,
      file: null,
      updatedPayments: 0,
      storage: 'local_file',
    };
  }

  const previousFileName = files[idx].fileName;
  const previousFileKey = files[idx].fileKey;

  files[idx] = {
    ...files[idx],
    fileKey: newKey,
    fileName: cleanName,
    uploadedBy: updatedBy,
    updatedAt: new Date().toISOString(),
  };
  await writeLocalExcelFiles(files);

  const updatedPayments = await renamePaymentsSourceFile({
    sourceFileId: cleanId,
    oldFileKey: previousFileKey,
    newFileKey: newKey,
    newFileName: cleanName,
  });

  const updatedFile = await getExcelUploadFileById(cleanId);
  return {
    renamed: true,
    previousFileName,
    file: updatedFile ?? files[idx],
    updatedPayments,
    storage: 'local_file',
  };
}

export async function deleteExcelUploadFile(id: string): Promise<{
  deleted: boolean;
  fileName: string;
  removedPayments: number;
  storage: 'neon' | 'local_file';
}> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensureExcelUploadsSchema();

      const rows = (await sql`
        SELECT id, file_name FROM public.excel_uploads WHERE id = ${id}::uuid LIMIT 1
      `) as Array<{ id: string; file_name: string }>;

      if (!rows[0]) {
        return {
          deleted: false,
          fileName: '',
          removedPayments: 0,
          storage: 'neon',
        };
      }

      const fileName = rows[0].file_name;

      // 1. Hapus semua payment + bukti resi S3 milik file Excel ini
      const removedPayments = await deletePaymentsBySourceFile(id);

      // 2. Hapus root file Excel itu sendiri
      await sql`
        DELETE FROM public.excel_uploads WHERE id = ${id}::uuid
      `;

      return {
        deleted: true,
        fileName,
        removedPayments,
        storage: 'neon',
      };
    } catch (err) {
      console.error('[Neon deleteExcelUploadFile fallback]', err);
    }
  }

  const files = await readLocalExcelFiles();
  const target = files.find((f) => f.id === id);
  if (!target) {
    return {
      deleted: false,
      fileName: '',
      removedPayments: 0,
      storage: 'local_file',
    };
  }

  const removedPayments = await deletePaymentsBySourceFile(id);
  const nextFiles = files.filter((f) => f.id !== id);
  await writeLocalExcelFiles(nextFiles);

  return {
    deleted: true,
    fileName: target.fileName,
    removedPayments,
    storage: 'local_file',
  };
}
