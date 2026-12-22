import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import type {
  EmployeeDirectoryItem,
  EmployeeImportItem,
  EmployeeRecord,
  EmployeeStatus,
  SyncMode,
} from '@/types/stock';
import { getNeonSql } from '@/lib/db/neon';
import { ensureProfilesSchema } from '@/lib/auth/server';
import {
  deriveProfileFromEmployee,
  findEmployeeForUsername,
  normalizeAccountUsername,
} from '@/lib/employee-user-match';
import {
  doesCanvasserIdentityMatch,
  normalizePaymentMatchText,
} from '@/lib/payment-match';

const LOCAL_EMPLOYEES_PATH = path.join(
  process.cwd(),
  'data',
  'local-employees.json'
);

let employeeSchemaPromise: Promise<void> | null = null;

export async function ensureEmployeesSchema(): Promise<void> {
  const sql = getNeonSql();
  if (!sql) return;

  if (!employeeSchemaPromise) {
    employeeSchemaPromise = (async () => {
      try {
        await sql`
          CREATE TABLE IF NOT EXISTS public.employees (
            id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
            employee_code TEXT DEFAULT '',
            full_name TEXT NOT NULL,
            position TEXT NOT NULL DEFAULT 'Canvasser',
            spv_name TEXT DEFAULT '',
            phone TEXT DEFAULT '',
            username TEXT DEFAULT '',
            status TEXT NOT NULL DEFAULT 'aktif',
            join_date DATE,
            notes TEXT DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          )
        `;
        await sql`
          ALTER TABLE public.employees
            ADD COLUMN IF NOT EXISTS username TEXT DEFAULT ''
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_employees_name_lower
          ON public.employees (LOWER(full_name))
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_employees_code_lower
          ON public.employees (LOWER(employee_code))
          WHERE employee_code IS NOT NULL AND employee_code <> ''
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_employees_username_lower
          ON public.employees (LOWER(username))
          WHERE username IS NOT NULL AND username <> ''
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_employees_spv
          ON public.employees (spv_name)
        `;
        await sql`
          CREATE INDEX IF NOT EXISTS idx_employees_status
          ON public.employees (status)
        `;
      } catch (err) {
        employeeSchemaPromise = null;
        console.warn('[ensureEmployeesSchema warning]', err);
      }
    })();
  }

  await employeeSchemaPromise;
}

function cleanSpaces(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeEmployeeStatus(value: unknown): EmployeeStatus {
  const raw = cleanSpaces(value).toLowerCase();
  if (
    raw === 'nonaktif' ||
    raw === 'non-aktif' ||
    raw === 'tidak aktif' ||
    raw === 'inactive' ||
    raw === 'resign' ||
    raw === 'keluar'
  ) {
    return 'nonaktif';
  }
  return 'aktif';
}

export function inferPositionFromEmployeeCode(
  employeeCode: unknown
): string | null {
  const code = cleanSpaces(employeeCode);
  if (!code) return null;
  if (/^fl[-_]/i.test(code)) return 'Promotor';
  if (/^sf[-_]/i.test(code)) return 'Canvasser';
  if (/^spv[-_]/i.test(code)) return 'Supervisor';
  if (/^gdg[-_]/i.test(code)) return 'Gudang';
  return null;
}

export function normalizeEmployeePosition(
  value: unknown,
  employeeCode?: unknown
): string {
  const clean = cleanSpaces(value);
  if (!clean) {
    return inferPositionFromEmployeeCode(employeeCode) ?? 'Canvasser';
  }
  const lower = clean.toLowerCase();
  if (
    lower === 'promotor' ||
    lower === 'promoter' ||
    lower === 'fl' ||
    lower === 'frontliner'
  ) {
    return 'Promotor';
  }
  if (
    lower === 'canvasser' ||
    lower === 'cvs' ||
    lower === 'sf' ||
    lower === 'sales force' ||
    lower === 'sales'
  ) {
    return 'Canvasser';
  }
  if (lower === 'spv' || lower === 'supervisor') {
    return 'Supervisor';
  }
  if (lower === 'admin' || lower === 'administrator') {
    return 'Admin';
  }
  if (lower === 'gudang' || lower === 'warehouse' || lower === 'staff gudang') {
    return 'Gudang';
  }
  return clean;
}

function normalizeDateString(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  const str = String(val).trim();
  if (!str) return null;
  const match = str.match(/^(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : null;
}

function normalizeLocalEmployee(e: Partial<EmployeeRecord>): EmployeeRecord {
  return {
    id: e.id || crypto.randomUUID(),
    employeeCode: cleanSpaces(e.employeeCode),
    fullName: cleanSpaces(e.fullName),
    position: normalizeEmployeePosition(e.position),
    spvName: cleanSpaces(e.spvName),
    phone: cleanSpaces(e.phone),
    username: normalizeAccountUsername(e.username),
    status: normalizeEmployeeStatus(e.status),
    joinDate: normalizeDateString(e.joinDate),
    notes: cleanSpaces(e.notes),
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

function mapRowToEmployee(row: Record<string, unknown>): EmployeeRecord {
  return {
    id: String(row.id),
    employeeCode: row.employee_code ? cleanSpaces(row.employee_code) : '',
    fullName: cleanSpaces(row.full_name),
    position: normalizeEmployeePosition(row.position),
    spvName: row.spv_name ? cleanSpaces(row.spv_name) : '',
    phone: row.phone ? cleanSpaces(row.phone) : '',
    username: row.username ? normalizeAccountUsername(row.username) : '',
    status: normalizeEmployeeStatus(row.status),
    joinDate: normalizeDateString(row.join_date),
    notes: row.notes ? String(row.notes) : '',
    createdAt: row.created_at ? String(row.created_at) : undefined,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

async function readLocalEmployees(): Promise<EmployeeRecord[]> {
  try {
    const raw = await fs.readFile(LOCAL_EMPLOYEES_PATH, 'utf-8');
    const parsed = JSON.parse(raw) as Array<Partial<EmployeeRecord>>;
    return parsed.map((e) => normalizeLocalEmployee(e));
  } catch {
    return [];
  }
}

async function writeLocalEmployees(records: EmployeeRecord[]): Promise<void> {
  await fs.mkdir(path.dirname(LOCAL_EMPLOYEES_PATH), { recursive: true });
  await fs.writeFile(
    LOCAL_EMPLOYEES_PATH,
    JSON.stringify(records, null, 2),
    'utf-8'
  );
}

export async function listEmployees(filters?: {
  status?: string;
  position?: string;
  spv?: string;
  search?: string;
}): Promise<{
  employees: EmployeeRecord[];
  storage: 'neon' | 'local_file';
}> {
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensureEmployeesSchema();
      const statusFilter =
        filters?.status && filters.status !== 'All'
          ? normalizeEmployeeStatus(filters.status)
          : null;
      const positionFilter =
        filters?.position && filters.position !== 'All'
          ? cleanSpaces(filters.position)
          : null;
      const spvFilter =
        filters?.spv && filters.spv !== 'All' ? cleanSpaces(filters.spv) : null;
      const searchFilter = filters?.search?.trim()
        ? `%${filters.search.trim().toLowerCase()}%`
        : null;

      const rows = (await sql`
        SELECT
          id, employee_code, full_name, position, spv_name,
          phone, username, status, join_date, notes, created_at, updated_at
        FROM public.employees
        WHERE (${statusFilter}::text IS NULL OR status = ${statusFilter})
          AND (${positionFilter}::text IS NULL OR LOWER(position) = LOWER(${positionFilter}))
          AND (${spvFilter}::text IS NULL OR LOWER(COALESCE(spv_name, '')) = LOWER(${spvFilter}))
          AND (
            ${searchFilter}::text IS NULL
            OR LOWER(full_name) LIKE ${searchFilter}
            OR LOWER(COALESCE(employee_code, '')) LIKE ${searchFilter}
            OR LOWER(COALESCE(spv_name, '')) LIKE ${searchFilter}
            OR LOWER(COALESCE(position, '')) LIKE ${searchFilter}
            OR LOWER(COALESCE(phone, '')) LIKE ${searchFilter}
            OR LOWER(COALESCE(username, '')) LIKE ${searchFilter}
          )
        ORDER BY
          CASE status WHEN 'aktif' THEN 0 ELSE 1 END ASC,
          LOWER(full_name) ASC
      `) as Array<Record<string, unknown>>;

      return {
        employees: rows.map(mapRowToEmployee),
        storage: 'neon',
      };
    } catch (err) {
      console.error('[Neon listEmployees fallback]', err);
    }
  }

  let employees = await readLocalEmployees();
  if (filters?.status && filters.status !== 'All') {
    const target = normalizeEmployeeStatus(filters.status);
    employees = employees.filter((e) => e.status === target);
  }
  if (filters?.position && filters.position !== 'All') {
    const target = cleanSpaces(filters.position).toLowerCase();
    employees = employees.filter((e) => e.position.toLowerCase() === target);
  }
  if (filters?.spv && filters.spv !== 'All') {
    const target = cleanSpaces(filters.spv).toLowerCase();
    employees = employees.filter((e) => e.spvName.toLowerCase() === target);
  }
  if (filters?.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    employees = employees.filter(
      (e) =>
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.spvName.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q)
    );
  }

  employees.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'aktif' ? -1 : 1;
    return a.fullName.localeCompare(b.fullName);
  });

  return {
    employees,
    storage: 'local_file',
  };
}

export async function listEmployeeDirectory(options?: {
  spv?: string | null;
}): Promise<{
  employees: EmployeeDirectoryItem[];
  storage: 'neon' | 'local_file';
}> {
  const res = await listEmployees({
    status: 'aktif',
    spv: options?.spv?.trim() || undefined,
  });

  return {
    employees: res.employees.map((e) => ({
      id: e.id,
      employeeCode: e.employeeCode,
      fullName: e.fullName,
      position: e.position,
      spvName: e.spvName,
      username: e.username,
      status: e.status,
    })),
    storage: res.storage,
  };
}

/**
 * Lookup SPV & Canvasser ID dari Database Karyawan untuk melengkapi identitas Canvasser
 * (misal saat Canvasser baru meng-upload bukti payment sebelum ada riwayat Excel).
 */
export async function lookupEmployeeByCanvasserIdentity(input: {
  canvasserId?: string;
  canvasserName?: string;
}): Promise<{ spvName: string; employeeCode: string; fullName: string } | null> {
  const normName = normalizePaymentMatchText(input.canvasserName);
  const normId = normalizePaymentMatchText(input.canvasserId);
  if (!normName && !normId) return null;

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureEmployeesSchema();
      const rows = (await sql`
        SELECT employee_code, full_name, spv_name
        FROM public.employees
        WHERE (${normName} <> '' AND LOWER(TRIM(full_name)) = ${normName})
           OR (${normId} <> '' AND LOWER(TRIM(COALESCE(employee_code, ''))) = ${normId})
           OR (${normName} <> '' AND LOWER(TRIM(COALESCE(employee_code, ''))) = ${normName})
        ORDER BY CASE status WHEN 'aktif' THEN 0 ELSE 1 END ASC, updated_at DESC
        LIMIT 1
      `) as Array<{
        employee_code: string | null;
        full_name: string | null;
        spv_name: string | null;
      }>;
      if (rows[0]) {
        return {
          employeeCode: rows[0].employee_code
            ? cleanSpaces(rows[0].employee_code)
            : '',
          fullName: rows[0].full_name ? cleanSpaces(rows[0].full_name) : '',
          spvName: rows[0].spv_name ? cleanSpaces(rows[0].spv_name) : '',
        };
      }
      return null;
    } catch (err) {
      console.warn('[lookupEmployeeByCanvasserIdentity warning]', err);
    }
  }

  const local = await readLocalEmployees();
  const match = local.find((e) =>
    doesCanvasserIdentityMatch(
      { canvasserId: input.canvasserId, canvasserName: input.canvasserName },
      { canvasserId: e.employeeCode, canvasserName: e.fullName }
    )
  );
  if (!match) return null;
  return {
    employeeCode: match.employeeCode,
    fullName: match.fullName,
    spvName: match.spvName,
  };
}

export interface SaveEmployeeInput {
  id?: string;
  employeeCode?: string;
  fullName: string;
  position?: string;
  spvName?: string;
  phone?: string;
  username?: string;
  status?: EmployeeStatus;
  joinDate?: string | null;
  notes?: string;
}

/**
 * Mencocokkan & menyinkronkan profil akun di public.profiles dengan Database Karyawan
 * berdasarkan kecocokan username (atau fallback ID Karyawan).
 * Aman: tidak pernah menurunkan role akun 'admin' yang sudah ada.
 */
export async function syncProfilesWithEmployees(): Promise<{
  syncedCount: number;
  matchedProfilesCount: number;
  totalProfilesChecked: number;
}> {
  const sql = getNeonSql();
  if (!sql) {
    return { syncedCount: 0, matchedProfilesCount: 0, totalProfilesChecked: 0 };
  }

  try {
    await ensureProfilesSchema();
    const { employees } = await listEmployees();
    if (employees.length === 0) {
      return { syncedCount: 0, matchedProfilesCount: 0, totalProfilesChecked: 0 };
    }

    const profiles = (await sql`
      SELECT id, username, full_name, role, spv_name, canvasser_name
      FROM public.profiles
      WHERE username IS NOT NULL AND username <> ''
    `) as Array<{
      id: string;
      username: string | null;
      full_name: string | null;
      role: string;
      spv_name: string | null;
      canvasser_name: string | null;
    }>;

    let syncedCount = 0;
    let matchedProfilesCount = 0;

    for (const profile of profiles) {
      const match = findEmployeeForUsername(profile.username, employees);
      if (!match) continue;
      matchedProfilesCount++;

      const derived = deriveProfileFromEmployee(match.employee);
      const isExistingAdmin = profile.role === 'admin';
      const nextRole = isExistingAdmin ? 'admin' : derived.role;
      const nextFullName = derived.fullName || profile.full_name || profile.username || 'User';
      const nextSpvName =
        nextRole === 'supervisor' ? derived.spvName || null : null;
      const nextCanvasserName =
        nextRole === 'canvasser' ? derived.canvasserName || null : null;

      const changed =
        (profile.full_name ?? '') !== nextFullName ||
        profile.role !== nextRole ||
        (profile.spv_name ?? null) !== nextSpvName ||
        (profile.canvasser_name ?? null) !== nextCanvasserName;

      if (changed) {
        await sql`
          UPDATE public.profiles
          SET
            full_name = ${nextFullName},
            role = ${nextRole}::user_role,
            spv_name = ${nextSpvName},
            canvasser_name = ${nextCanvasserName},
            updated_at = NOW()
          WHERE id = ${profile.id}
        `;
        syncedCount++;
      }
    }

    return {
      syncedCount,
      matchedProfilesCount,
      totalProfilesChecked: profiles.length,
    };
  } catch (err) {
    console.warn('[syncProfilesWithEmployees warning]', err);
    return { syncedCount: 0, matchedProfilesCount: 0, totalProfilesChecked: 0 };
  }
}

export async function saveEmployee(input: SaveEmployeeInput): Promise<{
  employee: EmployeeRecord;
  storage: 'neon' | 'local_file';
  syncedProfilesCount: number;
}> {
  const employeeCode = cleanSpaces(input.employeeCode);
  const fullName = cleanSpaces(input.fullName);
  const position = normalizeEmployeePosition(input.position, employeeCode);
  const spvName = cleanSpaces(input.spvName);
  const phone = cleanSpaces(input.phone);
  const username = normalizeAccountUsername(input.username);
  const status = normalizeEmployeeStatus(input.status);
  const joinDate = normalizeDateString(input.joinDate);
  const notes = cleanSpaces(input.notes);

  if (!fullName) {
    throw new Error('Nama Karyawan wajib diisi.');
  }

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureEmployeesSchema();
      if (input.id?.trim()) {
        const rows = (await sql`
          UPDATE public.employees
          SET
            employee_code = ${employeeCode},
            full_name = ${fullName},
            position = ${position},
            spv_name = ${spvName},
            phone = ${phone},
            username = ${username},
            status = ${status},
            join_date = ${joinDate}::date,
            notes = ${notes},
            updated_at = NOW()
          WHERE id = ${input.id.trim()}::uuid
          RETURNING
            id, employee_code, full_name, position, spv_name,
            phone, username, status, join_date, notes, created_at, updated_at
        `) as Array<Record<string, unknown>>;

        if (rows[0]) {
          const syncRes = await syncProfilesWithEmployees();
          return {
            employee: mapRowToEmployee(rows[0]),
            storage: 'neon',
            syncedProfilesCount: syncRes.syncedCount,
          };
        }
        throw new Error('Data karyawan tidak ditemukan.');
      }

      const rows = (await sql`
        INSERT INTO public.employees (
          employee_code, full_name, position, spv_name,
          phone, username, status, join_date, notes
        )
        VALUES (
          ${employeeCode},
          ${fullName},
          ${position},
          ${spvName},
          ${phone},
          ${username},
          ${status},
          ${joinDate}::date,
          ${notes}
        )
        RETURNING
          id, employee_code, full_name, position, spv_name,
          phone, username, status, join_date, notes, created_at, updated_at
      `) as Array<Record<string, unknown>>;

      if (rows[0]) {
        const syncRes = await syncProfilesWithEmployees();
        return {
          employee: mapRowToEmployee(rows[0]),
          storage: 'neon',
          syncedProfilesCount: syncRes.syncedCount,
        };
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('tidak ditemukan')) {
        throw err;
      }
      console.error('[Neon saveEmployee fallback]', err);
    }
  }

  const existing = await readLocalEmployees();
  const nowIso = new Date().toISOString();

  if (input.id?.trim()) {
    const idx = existing.findIndex((e) => e.id === input.id!.trim());
    if (idx === -1) {
      throw new Error('Data karyawan tidak ditemukan.');
    }
    const updated: EmployeeRecord = {
      ...existing[idx],
      employeeCode,
      fullName,
      position,
      spvName,
      phone,
      username,
      status,
      joinDate,
      notes,
      updatedAt: nowIso,
    };
    existing[idx] = updated;
    await writeLocalEmployees(existing);
    return { employee: updated, storage: 'local_file', syncedProfilesCount: 0 };
  }

  const created: EmployeeRecord = {
    id: crypto.randomUUID(),
    employeeCode,
    fullName,
    position,
    spvName,
    phone,
    username,
    status,
    joinDate,
    notes,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  existing.unshift(created);
  await writeLocalEmployees(existing);
  return { employee: created, storage: 'local_file', syncedProfilesCount: 0 };
}

export async function deleteEmployee(
  id: string
): Promise<{ deleted: boolean; storage: 'neon' | 'local_file' }> {
  const cleanId = id.trim();
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensureEmployeesSchema();
      const rows = (await sql`
        DELETE FROM public.employees
        WHERE id = ${cleanId}::uuid
        RETURNING id
      `) as Array<{ id: string }>;
      return { deleted: rows.length > 0, storage: 'neon' };
    } catch (err) {
      console.error('[Neon deleteEmployee fallback]', err);
    }
  }

  const existing = await readLocalEmployees();
  const next = existing.filter((e) => e.id !== cleanId);
  await writeLocalEmployees(next);
  return { deleted: next.length < existing.length, storage: 'local_file' };
}

export async function importEmployeesFromExcel(
  items: EmployeeImportItem[],
  options?: { mode?: SyncMode }
): Promise<{
  storage: 'neon' | 'local_file';
  insertedCount: number;
  updatedCount: number;
  removedCount: number;
  totalProcessed: number;
  syncedProfilesCount: number;
}> {
  const mode: SyncMode = options?.mode === 'replace' ? 'replace' : 'upsert';

  // Deduplikasi baris di dalam file Excel berdasarkan employeeCode, username, atau fullName
  const dedupMap = new Map<
    string,
    {
      employeeCode: string;
      fullName: string;
      position: string;
      spvName: string;
      phone: string;
      username: string;
      status: EmployeeStatus;
      joinDate: string | null;
      notes: string;
    }
  >();

  for (const raw of items) {
    const fullName = cleanSpaces(raw.fullName);
    if (!fullName) continue;
    const employeeCode = cleanSpaces(raw.employeeCode);
    const username = normalizeAccountUsername(raw.username);
    const key = employeeCode
      ? `code::${employeeCode.toLowerCase()}`
      : username
      ? `user::${username}`
      : `name::${fullName.toLowerCase()}`;

    dedupMap.set(key, {
      employeeCode,
      fullName,
      position: normalizeEmployeePosition(raw.position, employeeCode),
      spvName: cleanSpaces(raw.spvName),
      phone: cleanSpaces(raw.phone),
      username,
      status: normalizeEmployeeStatus(raw.status),
      joinDate: normalizeDateString(raw.joinDate),
      notes: cleanSpaces(raw.notes),
    });
  }

  const prepared = Array.from(dedupMap.values());
  const sql = getNeonSql();

  if (sql) {
    try {
      await ensureEmployeesSchema();
      const existingRows = (await sql`
        SELECT
          id, employee_code, full_name, position, spv_name,
          phone, username, status, join_date, notes
        FROM public.employees
      `) as Array<Record<string, unknown>>;
      const existing = existingRows.map(mapRowToEmployee);

      let removedCount = 0;
      if (mode === 'replace' && existing.length > 0) {
        await sql`DELETE FROM public.employees`;
        removedCount = existing.length;
      }

      const byCode = new Map<string, EmployeeRecord>();
      const byUsername = new Map<string, EmployeeRecord>();
      const byName = new Map<string, EmployeeRecord>();
      if (mode !== 'replace') {
        for (const e of existing) {
          if (e.employeeCode) byCode.set(e.employeeCode.toLowerCase(), e);
          if (e.username) byUsername.set(e.username.toLowerCase(), e);
          if (e.fullName) byName.set(e.fullName.toLowerCase(), e);
        }
      }

      let insertedCount = 0;
      let updatedCount = 0;

      for (const item of prepared) {
        const matched =
          (item.employeeCode
            ? byCode.get(item.employeeCode.toLowerCase())
            : undefined) ??
          (item.username ? byUsername.get(item.username.toLowerCase()) : undefined) ??
          byName.get(item.fullName.toLowerCase());

        if (matched) {
          await sql`
            UPDATE public.employees
            SET
              employee_code = ${item.employeeCode || matched.employeeCode},
              full_name = ${item.fullName},
              position = ${item.position},
              spv_name = ${item.spvName || matched.spvName},
              phone = ${item.phone || matched.phone},
              username = ${item.username || matched.username},
              status = ${item.status},
              join_date = ${item.joinDate ?? matched.joinDate}::date,
              notes = ${item.notes || matched.notes},
              updated_at = NOW()
            WHERE id = ${matched.id}::uuid
          `;
          updatedCount++;
        } else {
          await sql`
            INSERT INTO public.employees (
              employee_code, full_name, position, spv_name,
              phone, username, status, join_date, notes
            )
            VALUES (
              ${item.employeeCode},
              ${item.fullName},
              ${item.position},
              ${item.spvName},
              ${item.phone},
              ${item.username},
              ${item.status},
              ${item.joinDate}::date,
              ${item.notes}
            )
          `;
          insertedCount++;
        }
      }

      const syncRes = await syncProfilesWithEmployees();

      return {
        storage: 'neon',
        insertedCount,
        updatedCount,
        removedCount,
        totalProcessed: prepared.length,
        syncedProfilesCount: syncRes.syncedCount,
      };
    } catch (err) {
      console.error('[Neon importEmployeesFromExcel fallback]', err);
    }
  }

  // Fallback local JSON
  const existing = await readLocalEmployees();
  const nowIso = new Date().toISOString();
  let removedCount = 0;
  const nextList: EmployeeRecord[] = mode === 'replace' ? [] : [...existing];
  if (mode === 'replace') {
    removedCount = existing.length;
  }

  let insertedCount = 0;
  let updatedCount = 0;

  for (const item of prepared) {
    const matchIdx =
      mode === 'replace'
        ? -1
        : nextList.findIndex(
            (e) =>
              (item.employeeCode &&
                e.employeeCode.toLowerCase() ===
                  item.employeeCode.toLowerCase()) ||
              (item.username &&
                e.username.toLowerCase() === item.username.toLowerCase()) ||
              e.fullName.toLowerCase() === item.fullName.toLowerCase()
          );

    if (matchIdx !== -1) {
      const prev = nextList[matchIdx];
      nextList[matchIdx] = {
        ...prev,
        employeeCode: item.employeeCode || prev.employeeCode,
        fullName: item.fullName,
        position: item.position,
        spvName: item.spvName || prev.spvName,
        phone: item.phone || prev.phone,
        username: item.username || prev.username,
        status: item.status,
        joinDate: item.joinDate ?? prev.joinDate,
        notes: item.notes || prev.notes,
        updatedAt: nowIso,
      };
      updatedCount++;
    } else {
      nextList.push({
        id: crypto.randomUUID(),
        employeeCode: item.employeeCode,
        fullName: item.fullName,
        position: item.position,
        spvName: item.spvName,
        phone: item.phone,
        username: item.username,
        status: item.status,
        joinDate: item.joinDate,
        notes: item.notes,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      insertedCount++;
    }
  }

  await writeLocalEmployees(nextList);

  return {
    storage: 'local_file',
    insertedCount,
    updatedCount,
    removedCount,
    totalProcessed: prepared.length,
    syncedProfilesCount: 0,
  };
}
