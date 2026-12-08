import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  ensureProfilesSchema,
  getNeonAuth,
  normalizeUsername,
  requireAdminAccess,
  usernameToInternalEmail,
} from '@/lib/auth/server';
import { getNeonSql } from '@/lib/db/neon';
import { isNeonAuthConfigured } from '@/lib/db/config';

export const dynamic = 'force-dynamic';

export interface AdminUserProfile {
  id: string;
  username: string;
  email: string;
  fullName: string;
  role: 'admin' | 'supervisor' | 'canvasser';
  spvName: string;
  canvasserName: string;
  createdAt: string;
  updatedAt: string;
}

function mapProfileRow(row: Record<string, unknown>): AdminUserProfile {
  return {
    id: String(row.id),
    username: row.username ? String(row.username) : '',
    email: row.email ? String(row.email) : '',
    fullName: row.full_name ? String(row.full_name) : '',
    role:
      row.role === 'admin' || row.role === 'supervisor'
        ? row.role
        : 'canvasser',
    spvName: row.spv_name ? String(row.spv_name) : '',
    canvasserName: row.canvasser_name ? String(row.canvasser_name) : '',
    createdAt: row.created_at
      ? String(row.created_at)
      : new Date().toISOString(),
    updatedAt: row.updated_at
      ? String(row.updated_at)
      : new Date().toISOString(),
  };
}

/**
 * Resolve actual user ID in neon_auth."user" by profile ID or email fallback.
 */
async function resolveNeonAuthUserId(
  sql: NonNullable<ReturnType<typeof getNeonSql>>,
  profileId: string,
  email: string | null
): Promise<string> {
  try {
    const byId = (await sql`
      SELECT id FROM neon_auth."user" WHERE id::text = ${profileId} LIMIT 1
    `) as Array<{ id: string }>;
    if (byId[0]?.id) return String(byId[0].id);

    if (email) {
      const byEmail = (await sql`
        SELECT id FROM neon_auth."user" WHERE LOWER(email) = ${email.toLowerCase()} LIMIT 1
      `) as Array<{ id: string }>;
      if (byEmail[0]?.id) return String(byEmail[0].id);
    }
  } catch {
    // Fallback ke profileId jika schema neon_auth tidak bisa di-query
  }
  return profileId;
}

function formatNeonAuthAdminError(
  error: { message?: string; status?: number; code?: string } | null | undefined,
  fallback: string
): string {
  const status = error?.status;
  const msg = error?.message || '';
  if (
    status === 403 ||
    /forbidden|not allowed|admin/i.test(msg)
  ) {
    return `${fallback}: akun Admin Anda perlu memiliki role "admin" di Neon Console → Auth → Users. (${msg || 'HTTP 403'})`;
  }
  return msg || fallback;
}

export async function GET() {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 403 }
      );
    }

    const sql = getNeonSql();
    if (!sql) {
      return NextResponse.json({ users: [], databaseConfigured: false });
    }

    await ensureProfilesSchema();
    const rows = (await sql`
      SELECT id, username, email, full_name, role, spv_name, canvasser_name, created_at, updated_at
      FROM public.profiles
      ORDER BY
        CASE role WHEN 'admin' THEN 1 WHEN 'supervisor' THEN 2 ELSE 3 END ASC,
        created_at DESC
    `) as Array<Record<string, unknown>>;

    return NextResponse.json({
      users: rows.map(mapProfileRow),
      databaseConfigured: true,
    });
  } catch (error) {
    console.error('[API /api/admin/users GET]', error);
    return NextResponse.json(
      { error: 'Gagal memuat daftar user.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 403 }
      );
    }

    const sql = getNeonSql();
    if (!sql) {
      return NextResponse.json(
        { error: 'DATABASE_URL Neon belum dikonfigurasi.' },
        { status: 503 }
      );
    }

    await ensureProfilesSchema();

    const body = (await request.json()) as {
      username?: string;
      fullName?: string;
      email?: string;
      password?: string;
      role?: 'admin' | 'supervisor' | 'canvasser';
      spvName?: string;
      canvasserName?: string;
    };

    const cleanUsername = normalizeUsername(body.username ?? '');
    const fullName = String(body.fullName ?? '').trim() || cleanUsername;
    const password = String(body.password ?? '');
    const role: 'admin' | 'supervisor' | 'canvasser' =
      body.role === 'admin' || body.role === 'supervisor'
        ? body.role
        : 'canvasser';
    const spvName =
      role === 'supervisor'
        ? String(body.spvName ?? '')
            .replace(/\s+/g, ' ')
            .trim()
        : '';
    const canvasserName =
      role === 'canvasser' ? String(body.canvasserName ?? '').trim() : '';

    if (!cleanUsername || cleanUsername.length < 3) {
      return NextResponse.json(
        { error: 'Username wajib diisi minimal 3 karakter (huruf/angka/.-_).' },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { error: 'Password minimal 8 karakter.' },
        { status: 400 }
      );
    }

    const rawEmail = String(body.email ?? '').trim().toLowerCase();
    const resolvedEmail = rawEmail.includes('@')
      ? rawEmail
      : usernameToInternalEmail(cleanUsername);

    // Cek duplikasi username / email di profiles
    const dup = (await sql`
      SELECT id, username, email
      FROM public.profiles
      WHERE LOWER(COALESCE(username, '')) = ${cleanUsername}
         OR LOWER(COALESCE(email, '')) = ${resolvedEmail}
      LIMIT 1
    `) as Array<{ id: string; username: string | null; email: string | null }>;

    if (dup.length > 0) {
      return NextResponse.json(
        {
          error:
            'Username atau email sudah terdaftar. Gunakan username lain.',
        },
        { status: 409 }
      );
    }

    let createdUserId: string = crypto.randomUUID();

    // Daftarkan ke Neon Auth secara langsung server-side TANPA menimpa cookie session Admin
    if (isNeonAuthConfigured()) {
      const neonAuth = getNeonAuth();
      let createdViaAdminApi = false;

      if (neonAuth) {
        const adminCreateRes = await neonAuth.admin.createUser({
          email: resolvedEmail,
          password,
          name: fullName,
          role: role === 'admin' ? 'admin' : 'user',
        });

        if (!adminCreateRes.error && adminCreateRes.data?.user?.id) {
          createdUserId = adminCreateRes.data.user.id;
          createdViaAdminApi = true;
        }
      }

      if (!createdViaAdminApi) {
        const baseUrl = process.env.NEON_AUTH_BASE_URL!.trim().replace(/\/$/, '');
        const origin =
          request.headers.get('origin') || new URL(request.url).origin;

        const signUpRes = await fetch(`${baseUrl}/sign-up/email`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: origin,
          },
          body: JSON.stringify({
            name: fullName,
            email: resolvedEmail,
            password,
          }),
        });

        const signUpJson = (await signUpRes.json().catch(() => ({}))) as {
          user?: { id?: string; email?: string };
          message?: string;
          error?: { message?: string } | string;
        };

        if (!signUpRes.ok || !signUpJson?.user?.id) {
          const errMsg =
            signUpJson?.message ||
            (typeof signUpJson?.error === 'string'
              ? signUpJson.error
              : signUpJson?.error?.message) ||
            `Gagal mendaftarkan user ke Neon Auth (HTTP ${signUpRes.status}). Pastikan domain ${origin} sudah ada di Trusted Domains Neon Auth.`;
          return NextResponse.json({ error: errMsg }, { status: 400 });
        }

        createdUserId = signUpJson.user.id;
      }
    }

    const rows = (await sql`
      INSERT INTO public.profiles (
        id, username, email, full_name, role, spv_name, canvasser_name, updated_at
      )
      VALUES (
        ${createdUserId},
        ${cleanUsername},
        ${resolvedEmail},
        ${fullName},
        ${role}::user_role,
        ${spvName || null},
        ${canvasserName || null},
        NOW()
      )
      ON CONFLICT (id) DO UPDATE SET
        username = EXCLUDED.username,
        email = EXCLUDED.email,
        full_name = EXCLUDED.full_name,
        role = EXCLUDED.role,
        spv_name = EXCLUDED.spv_name,
        canvasser_name = EXCLUDED.canvasser_name,
        updated_at = NOW()
      RETURNING id, username, email, full_name, role, spv_name, canvasser_name, created_at, updated_at
    `) as Array<Record<string, unknown>>;

    return NextResponse.json(
      {
        ok: true,
        user: mapProfileRow(rows[0]),
        message: `Akun "${cleanUsername}" (${role}) berhasil dibuat.`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[API /api/admin/users POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : 'Gagal membuat akun user.',
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 403 }
      );
    }

    const sql = getNeonSql();
    if (!sql) {
      return NextResponse.json(
        { error: 'DATABASE_URL Neon belum dikonfigurasi.' },
        { status: 503 }
      );
    }

    await ensureProfilesSchema();

    const body = (await request.json()) as {
      id?: string;
      username?: string;
      fullName?: string;
      email?: string;
      newPassword?: string;
      role?: 'admin' | 'supervisor' | 'canvasser';
      spvName?: string;
      canvasserName?: string;
    };

    const id = String(body.id ?? '').trim();
    if (!id) {
      return NextResponse.json(
        { error: 'ID user wajib diberikan.' },
        { status: 400 }
      );
    }

    const existingRows = (await sql`
      SELECT id, username, email, full_name, role, spv_name, canvasser_name
      FROM public.profiles
      WHERE id = ${id}
      LIMIT 1
    `) as Array<{
      id: string;
      username: string | null;
      email: string | null;
      full_name: string;
      role: 'admin' | 'supervisor' | 'canvasser';
      spv_name: string | null;
      canvasser_name: string | null;
    }>;

    const existing = existingRows[0];
    if (!existing) {
      return NextResponse.json(
        { error: 'User tidak ditemukan.' },
        { status: 404 }
      );
    }

    const rawUsername =
      body.username !== undefined ? String(body.username).trim() : undefined;
    const cleanUsername =
      rawUsername !== undefined ? normalizeUsername(rawUsername) : existing.username ?? '';

    if (rawUsername && cleanUsername.length < 3) {
      return NextResponse.json(
        { error: 'Username minimal 3 karakter (huruf/angka/.-_).' },
        { status: 400 }
      );
    }

    const fullName = String(body.fullName ?? '').trim() || existing.full_name;
    const rawEmail =
      body.email !== undefined
        ? String(body.email).trim().toLowerCase()
        : (existing.email ?? '').trim().toLowerCase();
    const emailChanged =
      Boolean(rawEmail) &&
      rawEmail !== (existing.email ?? '').trim().toLowerCase();

    if (emailChanged && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      return NextResponse.json(
        { error: 'Format email tidak valid.' },
        { status: 400 }
      );
    }

    const newPassword = String(body.newPassword ?? '');
    const passwordChanged = newPassword.length > 0;
    if (passwordChanged && newPassword.length < 8) {
      return NextResponse.json(
        { error: 'Password baru minimal 8 karakter.' },
        { status: 400 }
      );
    }

    const role: 'admin' | 'supervisor' | 'canvasser' =
      body.role === 'admin' || body.role === 'supervisor'
        ? body.role
        : 'canvasser';
    const spvName =
      role === 'supervisor'
        ? String(body.spvName ?? '')
            .replace(/\s+/g, ' ')
            .trim()
        : '';
    const canvasserName =
      role === 'canvasser' ? String(body.canvasserName ?? '').trim() : '';

    if (cleanUsername) {
      const dupUsername = (await sql`
        SELECT id FROM public.profiles
        WHERE LOWER(COALESCE(username, '')) = ${cleanUsername}
          AND id <> ${id}
        LIMIT 1
      `) as Array<{ id: string }>;
      if (dupUsername.length > 0) {
        return NextResponse.json(
          { error: `Username "${cleanUsername}" sudah dipakai user lain.` },
          { status: 409 }
        );
      }
    }

    if (emailChanged) {
      const dupEmail = (await sql`
        SELECT id FROM public.profiles
        WHERE LOWER(COALESCE(email, '')) = ${rawEmail}
          AND id <> ${id}
        LIMIT 1
      `) as Array<{ id: string }>;
      if (dupEmail.length > 0) {
        return NextResponse.json(
          { error: `Email "${rawEmail}" sudah dipakai user lain.` },
          { status: 409 }
        );
      }
    }

    // Cegah admin menurunkan role dirinya sendiri secara tidak sengaja
    if (auth.user?.id === id && role !== 'admin') {
      return NextResponse.json(
        { error: 'Anda tidak dapat menurunkan role akun Admin Anda sendiri.' },
        { status: 400 }
      );
    }

    // Sinkronkan password / nama / email / role ke Neon Auth
    if (isNeonAuthConfigured()) {
      const neonAuth = getNeonAuth();
      if (neonAuth) {
        const neonAuthUserId = await resolveNeonAuthUserId(
          sql,
          id,
          existing.email
        );

        // 1. Update password jika diisi
        if (passwordChanged) {
          const pwdRes = await neonAuth.admin.setUserPassword({
            userId: neonAuthUserId,
            newPassword,
          });

          if (pwdRes.error) {
            return NextResponse.json(
              {
                error: formatNeonAuthAdminError(
                  pwdRes.error,
                  'Gagal mengubah password user di Neon Auth'
                ),
              },
              { status: pwdRes.error.status === 403 ? 403 : 400 }
            );
          }
        }

        // 2. Update email & nama di Neon Auth jika berubah
        const neonUpdateData: Record<string, unknown> = {};
        if (fullName && fullName !== existing.full_name) {
          neonUpdateData.name = fullName;
        }
        if (emailChanged) {
          neonUpdateData.email = rawEmail;
        }

        if (Object.keys(neonUpdateData).length > 0) {
          const updRes = await neonAuth.admin.updateUser({
            userId: neonAuthUserId,
            data: neonUpdateData,
          });
          if (updRes.error && emailChanged) {
            return NextResponse.json(
              {
                error: formatNeonAuthAdminError(
                  updRes.error,
                  'Gagal memperbarui email login di Neon Auth'
                ),
              },
              { status: updRes.error.status === 403 ? 403 : 400 }
            );
          }
        }

        // 3. Sinkronkan role admin/user di Neon Auth (best-effort)
        const wasAdmin = existing.role === 'admin';
        const isNowAdmin = role === 'admin';
        if (wasAdmin !== isNowAdmin) {
          await neonAuth.admin
            .setRole({
              userId: neonAuthUserId,
              role: isNowAdmin ? 'admin' : 'user',
            })
            .catch(() => {});
        }
      }
    }

    const rows = (await sql`
      UPDATE public.profiles
      SET
        username = ${cleanUsername || null},
        email = ${rawEmail || existing.email},
        full_name = ${fullName},
        role = ${role}::user_role,
        spv_name = ${spvName || null},
        canvasser_name = ${canvasserName || null},
        updated_at = NOW()
      WHERE id = ${id}
      RETURNING id, username, email, full_name, role, spv_name, canvasser_name, created_at, updated_at
    `) as Array<Record<string, unknown>>;

    if (!rows[0]) {
      return NextResponse.json(
        { error: 'User tidak ditemukan.' },
        { status: 404 }
      );
    }

    const updatedParts: string[] = ['profil'];
    if (passwordChanged) updatedParts.push('password');

    return NextResponse.json({
      ok: true,
      user: mapProfileRow(rows[0]),
      message: `Data ${updatedParts.join(' & ')} user "${cleanUsername || fullName}" berhasil diperbarui.`,
    });
  } catch (error) {
    console.error('[API /api/admin/users PATCH]', error);
    return NextResponse.json(
      { error: 'Gagal memperbarui user.' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 403 }
      );
    }

    const sql = getNeonSql();
    if (!sql) {
      return NextResponse.json(
        { error: 'DATABASE_URL Neon belum dikonfigurasi.' },
        { status: 503 }
      );
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json(
        { error: 'Parameter id wajib diberikan.' },
        { status: 400 }
      );
    }

    if (auth.user?.id === id) {
      return NextResponse.json(
        { error: 'Anda tidak dapat menghapus akun Anda sendiri.' },
        { status: 400 }
      );
    }

    await ensureProfilesSchema();
    const existingRows = (await sql`
      SELECT email FROM public.profiles WHERE id = ${id} LIMIT 1
    `) as Array<{ email: string | null }>;

    if (isNeonAuthConfigured()) {
      const neonAuth = getNeonAuth();
      if (neonAuth) {
        const neonAuthUserId = await resolveNeonAuthUserId(
          sql,
          id,
          existingRows[0]?.email ?? null
        );
        await neonAuth.admin
          .removeUser({ userId: neonAuthUserId })
          .catch(() => {});
      }
    }

    await sql`DELETE FROM public.profiles WHERE id = ${id}`;

    return NextResponse.json({
      ok: true,
      message: 'User berhasil dihapus.',
    });
  } catch (error) {
    console.error('[API /api/admin/users DELETE]', error);
    return NextResponse.json(
      { error: 'Gagal menghapus user.' },
      { status: 500 }
    );
  }
}
