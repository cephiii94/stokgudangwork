import { createNeonAuth } from '@neondatabase/auth/next/server';
import { isNeonAuthConfigured } from '@/lib/db/config';
import { getNeonSql } from '@/lib/db/neon';

type NeonAuthInstance = ReturnType<typeof createNeonAuth>;

let cachedAuth: NeonAuthInstance | null = null;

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

export interface AuthSessionUser {
  id: string;
  email: string;
  name: string;
  role: 'admin' | 'supervisor' | 'canvasser';
  canvasserName: string | null;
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

export async function getServerSessionUser(): Promise<AuthSessionUser | null> {
  const auth = getNeonAuth();
  if (!auth) return null;

  try {
    const result = await auth.getSession();
    const user = result?.data?.user;
    if (!user?.id) return null;

    const email = user.email ?? '';
    const displayName =
      user.name?.trim() || (email ? email.split('@')[0] : 'Admin');

    const defaultRole = resolveDefaultRole(email);
    let role: AuthSessionUser['role'] = defaultRole;
    let canvasserName: string | null = null;

    const sql = getNeonSql();
    if (sql) {
      try {
        const rows = (await sql`
          INSERT INTO public.profiles (id, email, full_name, role)
          VALUES (${user.id}, ${email || null}, ${displayName}, ${defaultRole}::user_role)
          ON CONFLICT (id) DO UPDATE
            SET email = COALESCE(EXCLUDED.email, public.profiles.email),
                updated_at = NOW()
          RETURNING full_name, role, canvasser_name
        `) as Array<{
          full_name: string;
          role: AuthSessionUser['role'];
          canvasser_name: string | null;
        }>;

        if (rows[0]) {
          role = rows[0].role ?? defaultRole;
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

    return {
      id: user.id,
      email,
      name: displayName,
      role,
      canvasserName,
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
    return { allowed: true, user: null };
  }

  const user = await getServerSessionUser();
  if (!user) {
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
