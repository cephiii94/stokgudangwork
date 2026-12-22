import { createNeonAuth } from '@neondatabase/auth/next/server';
import { isNeonAuthConfigured } from '@/lib/db/config';
import { getNeonSql } from '@/lib/db/neon';
import { isGuestSession } from '@/lib/auth/guest';
import {
  checkReceiptOwnership,
  type ReceiptOwnershipTarget,
} from '@/lib/auth/receipt-access';

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;

let cachedAuth: NeonAuthInstance | null = null;
let profileSchemaPromise: Promise<void> | null = null;

export function getNeonAuth(): NeonAuthInstance | null {
  if (!isNeonAuthConfigured()) return null;
  if (cachedAuth) return cachedAuth;

  cachedAuth = createNeonAuth({
    baseUrl: process.env.NEON_AUTH_BASE_URL!.trim(),
    cookies: {
      secret: process.env.NEON_AUTH_COOKIE_SECRET!.trim(),
      sessionDataTtl: 300,
    },
  });

  return cachedAuth;
}

export async function ensureProfilesSchema(): Promise<void> {
  const sql = getNeonSql();
  if (!sql) return;

  if (!profileSchemaPromise) {
    profileSchemaPromise = (async () => {
      try {
        await sql`ALTER TYPE public.user_role ADD VALUE IF NOT EXISTS 'guest'`;
      } catch (err) {
        console.warn('[ensureProfilesSchema enum warning]', err);
      }
      try {
        await sql`
          ALTER TABLE public.profiles
            ADD COLUMN IF NOT EXISTS username TEXT,
            ADD COLUMN IF NOT EXISTS spv_name TEXT
        `;
        await sql`
          CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower
          ON public.profiles (LOWER(username))
          WHERE username IS NOT NULL AND username <> ''
        `;
      } catch (err) {
        profileSchemaPromise = null;
        console.warn('[ensureProfilesSchema warning]', err);
      }
    })();
  }

  await profileSchemaPromise;
}

export type UserRole = 'admin' | 'supervisor' | 'canvasser' | 'guest';

export function normalizeUserRole(raw: unknown): UserRole {
  if (
    raw === 'admin' ||
    raw === 'supervisor' ||
    raw === 'canvasser' ||
    raw === 'guest'
  ) {
    return raw;
  }
  return 'canvasser';
}

export interface AuthSessionUser {
  id: string;
  username: string | null;
  email: string;
  name: string;
  role: UserRole;
  spvName: string | null;
  canvasserName: string | null;
  employeeCode: string | null;
}

export function normalizeUsername(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 40);
}

export function usernameToInternalEmail(username: string): string {
  const clean = normalizeUsername(username);
  return `${clean}@ppu.id`;
}

function resolveDefaultRole(email: string): AuthSessionUser['role'] {
  const configuredAdmins = (process.env.ADMIN_EMAILS ?? '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);

  if (configuredAdmins.length === 0) {
    return 'admin';
  }
  return configuredAdmins.includes(email.trim().toLowerCase())
    ? 'admin'
    : 'canvasser';
}

export async function hasAnyRegisteredProfile(): Promise<boolean> {
  const sql = getNeonSql();
  if (!sql) return false;
  try {
    await ensureProfilesSchema();
    const rows = (await sql`
      SELECT COUNT(*)::int AS cnt FROM public.profiles
    `) as Array<{ cnt: number }>;
    return (rows[0]?.cnt ?? 0) > 0;
  } catch {
    return false;
  }
}

export async function resolveEmailByIdentifier(
  identifier: string
): Promise<string> {
  const trimmed = identifier.trim();
  if (!trimmed) return '';
  if (trimmed.includes('@')) return trimmed.toLowerCase();

  const rawLower = trimmed.toLowerCase();
  const cleanUsername = normalizeUsername(trimmed);
  if (!cleanUsername) return '';

  const sql = getNeonSql();
  if (sql) {
    try {
      await ensureProfilesSchema();

      // 1. Logika utama (existing): cari langsung berdasarkan username di public.profiles
      const rows = (await sql`
        SELECT email
        FROM public.profiles
        WHERE LOWER(username) = ${cleanUsername}
        LIMIT 1
      `) as Array<{ email: string | null }>;

      if (rows[0]?.email) {
        return rows[0].email.trim().toLowerCase();
      }

      // 2. Fallback baru: cari berdasarkan ID Karyawan (misal: SF-12345 / FL-12345) di public.employees
      let matchedEmployee: {
        employee_code: string | null;
        full_name: string | null;
        username?: string | null;
      } | null = null;

      try {
        const empRows = (await sql`
          SELECT employee_code, full_name, username
          FROM public.employees
          WHERE LOWER(TRIM(COALESCE(employee_code, ''))) = ${rawLower}
             OR LOWER(TRIM(COALESCE(employee_code, ''))) = ${cleanUsername}
          ORDER BY CASE status WHEN 'aktif' THEN 0 ELSE 1 END ASC, updated_at DESC
          LIMIT 1
        `) as Array<{
          employee_code: string | null;
          full_name: string | null;
          username: string | null;
        }>;
        matchedEmployee = empRows[0] ?? null;
      } catch {
        // Fallback aman jika tabel public.employees belum memiliki kolom username
        try {
          const empRowsFallback = (await sql`
            SELECT employee_code, full_name
            FROM public.employees
            WHERE LOWER(TRIM(COALESCE(employee_code, ''))) = ${rawLower}
               OR LOWER(TRIM(COALESCE(employee_code, ''))) = ${cleanUsername}
            ORDER BY CASE status WHEN 'aktif' THEN 0 ELSE 1 END ASC, updated_at DESC
            LIMIT 1
          `) as Array<{
            employee_code: string | null;
            full_name: string | null;
          }>;
          matchedEmployee = empRowsFallback[0] ?? null;
        } catch {
          // Abaikan jika tabel public.employees belum dibuat
        }
      }

      if (matchedEmployee) {
        const empUsername = matchedEmployee.username
          ? normalizeUsername(matchedEmployee.username)
          : '';
        const empFullName = (matchedEmployee.full_name ?? '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();

        // 2a. Cocokkan melalui username yang tercatat pada baris karyawan
        if (empUsername) {
          const byEmpUsername = (await sql`
            SELECT email
            FROM public.profiles
            WHERE LOWER(username) = ${empUsername}
            LIMIT 1
          `) as Array<{ email: string | null }>;

          if (byEmpUsername[0]?.email) {
            return byEmpUsername[0].email.trim().toLowerCase();
          }
        }

        // 2b. Cocokkan melalui nama karyawan (canvasser_name / spv_name / full_name)
        if (empFullName) {
          const byEmpName = (await sql`
            SELECT email
            FROM public.profiles
            WHERE LOWER(TRIM(COALESCE(canvasser_name, ''))) = ${empFullName}
               OR LOWER(TRIM(COALESCE(spv_name, ''))) = ${empFullName}
               OR LOWER(TRIM(COALESCE(full_name, ''))) = ${empFullName}
            ORDER BY
              CASE
                WHEN LOWER(TRIM(COALESCE(canvasser_name, ''))) = ${empFullName} THEN 0
                WHEN LOWER(TRIM(COALESCE(spv_name, ''))) = ${empFullName} THEN 1
                ELSE 2
              END ASC,
              updated_at DESC
            LIMIT 1
          `) as Array<{ email: string | null }>;

          if (byEmpName[0]?.email) {
            return byEmpName[0].email.trim().toLowerCase();
          }
        }

        // 2c. Jika karyawan punya username namun belum ada baris profiles, fallback ke email internalnya
        if (empUsername) {
          return usernameToInternalEmail(empUsername);
        }
      }
    } catch (err) {
      console.warn('[resolveEmailByIdentifier warning]', err);
    }
  }

  return usernameToInternalEmail(cleanUsername);
}

export async function getServerSessionUser(): Promise<AuthSessionUser | null> {
  const auth = getNeonAuth();
  if (!auth) return null;

  try {
    const result = await auth.getSession();
    const user = result?.data?.user;
    if (!user?.id) return null;

    const email = user.email ?? '';
    const fallbackName =
      user.name?.trim() || (email ? email.split('@')[0] : 'Admin');

    const defaultRole = resolveDefaultRole(email);
    let username: string | null = null;
    let displayName = fallbackName;
    let role: AuthSessionUser['role'] = defaultRole;
    let spvName: string | null = null;
    let canvasserName: string | null = null;
    let employeeCode: string | null = null;

    const sql = getNeonSql();
    if (sql) {
      try {
        await ensureProfilesSchema();
        const rows = (await sql`
          INSERT INTO public.profiles (id, email, full_name, role)
          VALUES (${user.id}, ${email || null}, ${fallbackName}, ${defaultRole}::user_role)
          ON CONFLICT (id) DO UPDATE
            SET email = COALESCE(EXCLUDED.email, public.profiles.email),
                updated_at = NOW()
          RETURNING username, full_name, role, spv_name, canvasser_name
        `) as Array<{
          username: string | null;
          full_name: string;
          role: AuthSessionUser['role'];
          spv_name: string | null;
          canvasser_name: string | null;
        }>;

        if (rows[0]) {
          username = rows[0].username ?? null;
          displayName = rows[0].full_name || fallbackName;
          role = rows[0].role ?? defaultRole;
          spvName = rows[0].spv_name ?? null;
          canvasserName = rows[0].canvasser_name ?? null;
        }
      } catch (err) {
        // Jika tabel profiles belum dibuat, tetap kembalikan session user Neon Auth
        console.warn('[Neon Auth profile sync skipped]', err);
      }
    }

    // Jika ADMIN_EMAILS dikonfigurasi dan cocok, pastikan selalu dapat akses admin
    if (process.env.ADMIN_EMAILS && defaultRole === 'admin') {
      role = 'admin';
    }

    // Lengkapi ID Karyawan (misal SF-26116243 Canvasser / FL-26116248 Promotor) & fallback canvasserName dari Database Karyawan
    if (role === 'canvasser') {
      if (sql) {
        const cleanUser = username ? normalizeUsername(username) : '';
        const cleanCanv = (canvasserName || '')
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        if (cleanUser || cleanCanv) {
          try {
            const empRows = (await sql`
              SELECT employee_code, full_name
              FROM public.employees
              WHERE (${cleanUser} <> '' AND (
                      LOWER(TRIM(COALESCE(username, ''))) = ${cleanUser}
                      OR LOWER(TRIM(COALESCE(employee_code, ''))) = ${cleanUser}
                    ))
                 OR (${cleanCanv} <> '' AND LOWER(TRIM(full_name)) = ${cleanCanv})
              ORDER BY CASE status WHEN 'aktif' THEN 0 ELSE 1 END ASC, updated_at DESC
              LIMIT 1
            `) as Array<{
              employee_code: string | null;
              full_name: string | null;
            }>;
            if (empRows[0]) {
              employeeCode = empRows[0].employee_code?.trim() || null;
              if (!canvasserName && empRows[0].full_name?.trim()) {
                canvasserName = empRows[0].full_name.trim();
              }
            }
          } catch {
            // Abaikan jika tabel public.employees belum dibuat/dimigrasi
          }
        }
      }
      if (!employeeCode && username && /^(?:fl|sf)[-_]/i.test(username)) {
        employeeCode = username.toUpperCase();
      }
    }

    return {
      id: user.id,
      username,
      email,
      name: displayName,
      role,
      spvName,
      canvasserName,
      employeeCode,
    };
  } catch (err) {
    console.error('[Neon Auth getSession error]', err);
    return null;
  }
}

export async function requireAdminAccess(): Promise<{
  allowed: boolean;
  status?: 401 | 403;
  error?: string;
  user: AuthSessionUser | null;
}> {
  if (!isNeonAuthConfigured()) {
    if (await isGuestSession()) {
      return {
        allowed: false,
        status: 403,
        error:
          'Mode Guest bersifat read-only. Halaman/API ini hanya untuk Admin.',
        user: null,
      };
    }
    return { allowed: true, user: null };
  }

  const user = await getServerSessionUser();
  if (!user) {
    if (await isGuestSession()) {
      return {
        allowed: false,
        status: 403,
        error:
          'Mode Guest bersifat read-only. Halaman/API ini hanya untuk Admin.',
        user: null,
      };
    }
    return {
      allowed: false,
      status: 401,
      error: 'Unauthorized. Silakan login terlebih dahulu.',
      user: null,
    };
  }

  if (user.role !== 'admin') {
    return {
      allowed: false,
      status: 403,
      error: 'Akses ditolak. Halaman/API ini hanya untuk Admin.',
      user,
    };
  }

  return { allowed: true, user };
}

/**
 * Validasi sesi untuk endpoint bukti resi:
 * - Guest (mode Guest maupun akun role guest) diizinkan melihat/mengunduh bukti resi secara read-only.
 * - Saat Neon Auth aktif, wajib memiliki akun login atau sesi Guest aktif (401 jika belum masuk).
 */
export async function requireReceiptSessionAccess(): Promise<{
  allowed: boolean;
  status?: 401 | 403;
  isGuest?: boolean;
  error?: string;
  user: AuthSessionUser | null;
}> {
  if (!isNeonAuthConfigured()) {
    const guest = await isGuestSession();
    return { allowed: true, isGuest: guest, user: null };
  }

  const [user, guest] = await Promise.all([
    getServerSessionUser(),
    isGuestSession(),
  ]);

  if (!user) {
    if (guest) {
      return {
        allowed: true,
        isGuest: true,
        user: null,
      };
    }
    return {
      allowed: false,
      status: 401,
      error:
        'Unauthorized. Silakan login atau masuk sebagai Guest terlebih dahulu untuk mengakses bukti resi.',
      user: null,
    };
  }

  return { allowed: true, isGuest: user.role === 'guest', user };
}

export function verifyPaymentReceiptOwnership(
  user: AuthSessionUser | null,
  payment: ReceiptOwnershipTarget
): { allowed: boolean; error?: string } {
  if (!user) {
    return { allowed: true };
  }
  const decision = checkReceiptOwnership(user, payment);
  return {
    allowed: decision.allowed,
    error: decision.reason,
  };
}
