import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  ensureProfilesSchema,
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

    const cleanUsername = body.username
      ? normalizeUsername(body.username)
      : '';
    const fullName = String(body.fullName ?? '').trim();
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
      const dup = (await sql`
        SELECT id FROM public.profiles
        WHERE LOWER(COALESCE(username, '')) = ${cleanUsername}
          AND id <> ${id}
        LIMIT 1
      `) as Array<{ id: string }>;
      if (dup.length > 0) {
        return NextResponse.json(
          { error: `Username "${cleanUsername}" sudah dipakai user lain.` },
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

    const rows = (await sql`
      UPDATE public.profiles
      SET
        username = ${cleanUsername || null},
        full_name = CASE WHEN ${fullName} <> '' THEN ${fullName} ELSE full_name END,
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

    return NextResponse.json({
      ok: true,
      user: mapProfileRow(rows[0]),
      message: 'Profil & role user berhasil diperbarui.',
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
    await sql`DELETE FROM public.profiles WHERE id = ${id}`;

    // Opsional: coba bersihkan juga dari neon_auth.user jika izin database mengizinkan
    try {
      await sql`DELETE FROM neon_auth.session WHERE "userId" = ${id}`;
      await sql`DELETE FROM neon_auth.account WHERE "userId" = ${id}`;
      await sql`DELETE FROM neon_auth."user" WHERE id = ${id}`;
    } catch {
      // Abaikan jika schema neon_auth read-only bagi role SQL saat ini
    }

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
