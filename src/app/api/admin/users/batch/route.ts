import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  ensureProfilesSchema,
  getNeonAuth,
  normalizeUsername,
  requireAdminAccess,
  usernameToInternalEmail,
  type UserRole,
} from '@/lib/auth/server';
import { getNeonSql } from '@/lib/db/neon';
import { isNeonAuthConfigured } from '@/lib/db/config';
import {
  listEmployees,
  syncProfilesWithEmployees,
} from '@/lib/data/employee-service';
import { recordSyncLog } from '@/lib/data/stock-service';
import {
  deriveProfileFromEmployee,
  findEmployeeForUsername,
} from '@/lib/employee-user-match';
import type { BatchUserImportItem } from '@/types/stock';

export const dynamic = 'force-dynamic';

export interface BatchUserRowResult {
  rowNo: number;
  username: string;
  email: string;
  fullName: string;
  role: UserRole | null;
  spvName: string;
  canvasserName: string;
  matchedEmployee: {
    employeeCode: string;
    fullName: string;
    position: string;
    spvName: string;
    matchedBy: 'username' | 'employee_code';
  } | null;
  status: 'created' | 'updated' | 'skipped' | 'failed';
  message: string;
}

async function resolveNeonAuthUserId(
  sql: NonNullable<ReturnType<typeof getNeonSql>>,
  profileId: string,
  email: string | null
): Promise<string | null> {
  try {
    if (profileId) {
      const byId = (await sql`
        SELECT id FROM neon_auth."user" WHERE id::text = ${profileId} LIMIT 1
      `) as Array<{ id: string }>;
      if (byId[0]?.id) return String(byId[0].id);
    }

    if (email) {
      const byEmail = (await sql`
        SELECT id FROM neon_auth."user" WHERE LOWER(email) = ${email.toLowerCase()} LIMIT 1
      `) as Array<{ id: string }>;
      if (byEmail[0]?.id) return String(byEmail[0].id);
    }
  } catch {
    // Fallback jika schema neon_auth tidak bisa di-query langsung
  }
  return null;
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
      users?: BatchUserImportItem[];
      mode?: 'skip_existing' | 'update_existing';
      onlyMatchedEmployees?: boolean;
      fileName?: string;
      fileSize?: number;
    };

    const incoming = Array.isArray(body.users) ? body.users : [];
    if (incoming.length === 0) {
      return NextResponse.json(
        { error: 'Daftar user pada file Excel kosong.' },
        { status: 400 }
      );
    }

    if (incoming.length > 500) {
      return NextResponse.json(
        {
          error:
            'Maksimal 500 akun user per sekali upload batch agar proses tetap cepat dan stabil.',
        },
        { status: 400 }
      );
    }

    const mode: 'skip_existing' | 'update_existing' =
      body.mode === 'update_existing' ? 'update_existing' : 'skip_existing';
    const onlyMatchedEmployees = Boolean(body.onlyMatchedEmployees);

    const [{ employees }, rawProfileRows] = await Promise.all([
      listEmployees(),
      sql`
        SELECT id, username, email, full_name, role, spv_name, canvasser_name
        FROM public.profiles
      `,
    ]);
    const existingProfileRows = rawProfileRows as Array<{
      id: string;
      username: string | null;
      email: string | null;
      full_name: string;
      role: UserRole;
      spv_name: string | null;
      canvasser_name: string | null;
    }>;

    const byUsername = new Map<string, (typeof existingProfileRows)[number]>();
    const byEmail = new Map<string, (typeof existingProfileRows)[number]>();
    for (const p of existingProfileRows) {
      if (p.username) byUsername.set(p.username.trim().toLowerCase(), p);
      if (p.email) byEmail.set(p.email.trim().toLowerCase(), p);
    }

    const neonAuthEnabled = isNeonAuthConfigured();
    const neonAuth = neonAuthEnabled ? getNeonAuth() : null;
    const origin =
      request.headers.get('origin') || new URL(request.url).origin;

    const seenInBatch = new Set<string>();
    const results: BatchUserRowResult[] = [];
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;
    let matchedEmployeeCount = 0;

    for (let idx = 0; idx < incoming.length; idx++) {
      const raw = incoming[idx];
      const rowNo =
        typeof raw.rowNo === 'number' && raw.rowNo > 0 ? raw.rowNo : idx + 1;
      const rawUsernameText = String(raw.username ?? '').trim();
      const cleanUsername = normalizeUsername(rawUsernameText);
      const password = String(raw.password ?? '').trim();
      const rawEmail = String(raw.email ?? '').trim().toLowerCase();

      if (!cleanUsername || cleanUsername.length < 3) {
        failedCount++;
        results.push({
          rowNo,
          username: rawUsernameText || '-',
          email: '',
          fullName: '',
          role: null,
          spvName: '',
          canvasserName: '',
          matchedEmployee: null,
          status: 'failed',
          message: 'Username minimal 3 karakter (huruf/angka/.-_).',
        });
        continue;
      }

      if (seenInBatch.has(cleanUsername)) {
        skippedCount++;
        results.push({
          rowNo,
          username: cleanUsername,
          email: rawEmail.includes('@')
            ? rawEmail
            : usernameToInternalEmail(cleanUsername),
          fullName: '',
          role: null,
          spvName: '',
          canvasserName: '',
          matchedEmployee: null,
          status: 'skipped',
          message: 'Username duplikat dalam file Excel yang sama.',
        });
        continue;
      }
      seenInBatch.add(cleanUsername);

      if (password.length < 8) {
        failedCount++;
        results.push({
          rowNo,
          username: cleanUsername,
          email: rawEmail.includes('@')
            ? rawEmail
            : usernameToInternalEmail(cleanUsername),
          fullName: '',
          role: null,
          spvName: '',
          canvasserName: '',
          matchedEmployee: null,
          status: 'failed',
          message: 'Password minimal 8 karakter.',
        });
        continue;
      }

      const resolvedEmail = rawEmail.includes('@')
        ? rawEmail
        : usernameToInternalEmail(cleanUsername);

      const empMatch = findEmployeeForUsername(cleanUsername, employees);
      const matchedSummary = empMatch
        ? {
            employeeCode: empMatch.employee.employeeCode,
            fullName: empMatch.employee.fullName,
            position: empMatch.employee.position,
            spvName: empMatch.employee.spvName,
            matchedBy: empMatch.matchedBy,
          }
        : null;

      if (!empMatch && onlyMatchedEmployees) {
        skippedCount++;
        results.push({
          rowNo,
          username: cleanUsername,
          email: resolvedEmail,
          fullName: cleanUsername,
          role: null,
          spvName: '',
          canvasserName: '',
          matchedEmployee: null,
          status: 'skipped',
          message:
            'Tidak ditemukan di Database Karyawan (dilewati sesuai opsi).',
        });
        continue;
      }

      const derived = empMatch
        ? deriveProfileFromEmployee(empMatch.employee)
        : {
            fullName: cleanUsername,
            role: 'canvasser' as UserRole,
            spvName: '',
            canvasserName: cleanUsername,
          };

      const existing =
        byUsername.get(cleanUsername) ?? byEmail.get(resolvedEmail);

      if (existing) {
        if (mode === 'skip_existing') {
          skippedCount++;
          results.push({
            rowNo,
            username: cleanUsername,
            email: existing.email || resolvedEmail,
            fullName: existing.full_name || derived.fullName,
            role: existing.role,
            spvName: existing.spv_name || '',
            canvasserName: existing.canvasser_name || '',
            matchedEmployee: matchedSummary,
            status: 'skipped',
            message: 'Akun sudah terdaftar di Kelola User.',
          });
          continue;
        }

        if (auth.user?.id && existing.id === auth.user.id) {
          skippedCount++;
          results.push({
            rowNo,
            username: cleanUsername,
            email: existing.email || resolvedEmail,
            fullName: existing.full_name,
            role: existing.role,
            spvName: existing.spv_name || '',
            canvasserName: existing.canvasser_name || '',
            matchedEmployee: matchedSummary,
            status: 'skipped',
            message: 'Akun Admin yang sedang login dilewati demi keamanan.',
          });
          continue;
        }

        const effectiveRole: UserRole =
          existing.role === 'admin' ? 'admin' : derived.role;
        const effectiveFullName = derived.fullName || existing.full_name;
        const effectiveSpv =
          effectiveRole === 'supervisor' ? derived.spvName : '';
        const effectiveCanvasser =
          effectiveRole === 'canvasser' ? derived.canvasserName : '';

        if (neonAuthEnabled && neonAuth) {
          const neonAuthUserId =
            (await resolveNeonAuthUserId(sql, existing.id, existing.email)) ??
            existing.id;

          const pwdRes = await neonAuth.admin.setUserPassword({
            userId: neonAuthUserId,
            newPassword: password,
          });
          if (pwdRes.error) {
            failedCount++;
            results.push({
              rowNo,
              username: cleanUsername,
              email: existing.email || resolvedEmail,
              fullName: effectiveFullName,
              role: effectiveRole,
              spvName: effectiveSpv,
              canvasserName: effectiveCanvasser,
              matchedEmployee: matchedSummary,
              status: 'failed',
              message:
                pwdRes.error.message ||
                'Gagal memperbarui password di Neon Auth.',
            });
            continue;
          }

          if (effectiveFullName && effectiveFullName !== existing.full_name) {
            await neonAuth.admin
              .updateUser({
                userId: neonAuthUserId,
                data: { name: effectiveFullName },
              })
              .catch(() => {});
          }

          if ((existing.role === 'admin') !== (effectiveRole === 'admin')) {
            await neonAuth.admin
              .setRole({
                userId: neonAuthUserId,
                role: effectiveRole === 'admin' ? 'admin' : 'user',
              })
              .catch(() => {});
          }
        }

        await sql`
          UPDATE public.profiles
          SET
            username = ${cleanUsername},
            full_name = ${effectiveFullName},
            role = ${effectiveRole}::user_role,
            spv_name = ${effectiveSpv || null},
            canvasser_name = ${effectiveCanvasser || null},
            updated_at = NOW()
          WHERE id = ${existing.id}
        `;

        updatedCount++;
        if (empMatch) matchedEmployeeCount++;
        results.push({
          rowNo,
          username: cleanUsername,
          email: existing.email || resolvedEmail,
          fullName: effectiveFullName,
          role: effectiveRole,
          spvName: effectiveSpv,
          canvasserName: effectiveCanvasser,
          matchedEmployee: matchedSummary,
          status: 'updated',
          message: empMatch
            ? `Password & profil diperbarui + match karyawan "${empMatch.employee.fullName}".`
            : 'Password & profil diperbarui (belum match Database Karyawan).',
        });
        continue;
      }

      // Buat akun baru di Neon Auth (jika aktif) + public.profiles
      let createdUserId: string = crypto.randomUUID();

      if (neonAuthEnabled) {
        let createdViaAdminApi = false;
        let authErrorMsg = '';

        if (neonAuth) {
          const adminCreateRes = await neonAuth.admin.createUser({
            email: resolvedEmail,
            password,
            name: derived.fullName,
            role: derived.role === 'admin' ? 'admin' : 'user',
          });

          if (!adminCreateRes.error && adminCreateRes.data?.user?.id) {
            createdUserId = adminCreateRes.data.user.id;
            createdViaAdminApi = true;
          } else if (adminCreateRes.error?.message) {
            authErrorMsg = adminCreateRes.error.message;
          }
        }

        if (!createdViaAdminApi) {
          // Cek apakah email sudah ada sebagai orphan user di neon_auth."user"
          const orphanId = await resolveNeonAuthUserId(sql, '', resolvedEmail);
          if (orphanId && neonAuth) {
            const pwdRes = await neonAuth.admin.setUserPassword({
              userId: orphanId,
              newPassword: password,
            });
            if (!pwdRes.error) {
              createdUserId = orphanId;
              createdViaAdminApi = true;
            }
          }
        }

        if (!createdViaAdminApi) {
          const baseUrl = process.env.NEON_AUTH_BASE_URL!.trim().replace(
            /\/$/,
            ''
          );
          const signUpRes = await fetch(`${baseUrl}/sign-up/email`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Origin: origin,
            },
            body: JSON.stringify({
              name: derived.fullName,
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
              authErrorMsg ||
              `Gagal mendaftarkan ke Neon Auth (HTTP ${signUpRes.status}).`;

            failedCount++;
            results.push({
              rowNo,
              username: cleanUsername,
              email: resolvedEmail,
              fullName: derived.fullName,
              role: derived.role,
              spvName: derived.spvName,
              canvasserName: derived.canvasserName,
              matchedEmployee: matchedSummary,
              status: 'failed',
              message: errMsg,
            });
            continue;
          }

          createdUserId = signUpJson.user.id;
        }
      }

      await sql`
        INSERT INTO public.profiles (
          id, username, email, full_name, role, spv_name, canvasser_name, updated_at
        )
        VALUES (
          ${createdUserId},
          ${cleanUsername},
          ${resolvedEmail},
          ${derived.fullName},
          ${derived.role}::user_role,
          ${derived.spvName || null},
          ${derived.canvasserName || null},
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
      `;

      const insertedRecord = {
        id: createdUserId,
        username: cleanUsername,
        email: resolvedEmail,
        full_name: derived.fullName,
        role: derived.role,
        spv_name: derived.spvName || null,
        canvasser_name: derived.canvasserName || null,
      };
      byUsername.set(cleanUsername, insertedRecord);
      byEmail.set(resolvedEmail, insertedRecord);

      createdCount++;
      if (empMatch) matchedEmployeeCount++;
      results.push({
        rowNo,
        username: cleanUsername,
        email: resolvedEmail,
        fullName: derived.fullName,
        role: derived.role,
        spvName: derived.spvName,
        canvasserName: derived.canvasserName,
        matchedEmployee: matchedSummary,
        status: 'created',
        message: empMatch
          ? `Akun dibuat & match karyawan "${empMatch.employee.fullName}" (${empMatch.employee.position}).`
          : 'Akun dibuat (belum ada di Database Karyawan — default Canvasser).',
      });
    }

    const summaryParts: string[] = [];
    if (createdCount > 0) summaryParts.push(`${createdCount} baru`);
    if (updatedCount > 0) summaryParts.push(`${updatedCount} diperbarui`);
    if (skippedCount > 0) summaryParts.push(`${skippedCount} dilewati`);
    if (failedCount > 0) summaryParts.push(`${failedCount} gagal`);

    const message = `Upload Batch User selesai (${
      summaryParts.join(', ') || '0 diproses'
    })${
      matchedEmployeeCount > 0
        ? ` • ${matchedEmployeeCount} cocok dengan Database Karyawan`
        : ''
    }.`;

    await recordSyncLog({
      source: 'excel_upload',
      fileName: (body.fileName ?? 'batch-user.xlsx').trim(),
      fileSize: Number(body.fileSize ?? 0),
      syncMode: mode,
      detectedSheets: 'Batch User',
      uploadedBy: auth.user?.name || 'Admin',
      status: failedCount > 0 && createdCount === 0 && updatedCount === 0 ? 'failed' : 'success',
      message,
    });

    return NextResponse.json(
      {
        ok: true,
        totalProcessed: incoming.length,
        createdCount,
        updatedCount,
        skippedCount,
        failedCount,
        matchedEmployeeCount,
        results,
        message,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[API /api/admin/users/batch POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal memproses upload batch akun user.',
      },
      { status: 500 }
    );
  }
}

export async function PATCH() {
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

    const res = await syncProfilesWithEmployees();
    const message =
      res.syncedCount > 0
        ? `Sinkronisasi selesai: ${res.syncedCount} akun user diperbarui sesuai Database Karyawan (${res.matchedProfilesCount} dari ${res.totalProfilesChecked} akun cocok).`
        : res.matchedProfilesCount > 0
        ? `Semua ${res.matchedProfilesCount} akun yang cocok sudah sesuai dengan Database Karyawan.`
        : 'Belum ada username user yang cocok dengan kolom Username / ID Karyawan pada Database Karyawan.';

    return NextResponse.json({
      ok: true,
      ...res,
      message,
    });
  } catch (error) {
    console.error('[API /api/admin/users/batch PATCH]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyinkronkan user dengan Database Karyawan.',
      },
      { status: 500 }
    );
  }
}
