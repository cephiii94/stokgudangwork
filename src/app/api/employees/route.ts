import { NextRequest, NextResponse } from 'next/server';
import {
  deleteEmployee,
  importEmployeesFromExcel,
  listEmployeeDirectory,
  listEmployees,
  saveEmployee,
} from '@/lib/data/employee-service';
import { recordSyncLog } from '@/lib/data/stock-service';
import { getServerSessionUser, requireAdminAccess } from '@/lib/auth/server';
import {
  buildCanvasserScope,
  isPaymentOwnedByCanvasser,
} from '@/lib/auth/canvasser-scope';
import { isGuestSession } from '@/lib/auth/guest';
import { isNeonAuthConfigured } from '@/lib/db/config';
import type {
  EmployeeImportItem,
  EmployeeStatus,
  SyncMode,
} from '@/types/stock';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const directoryMode = searchParams.get('directory') === '1';

    if (directoryMode) {
      const [user, guest] = await Promise.all([
        isNeonAuthConfigured() ? getServerSessionUser() : Promise.resolve(null),
        isGuestSession(),
      ]);

      if (isNeonAuthConfigured() && !user && !guest) {
        return NextResponse.json(
          { error: 'Unauthorized. Silakan login terlebih dahulu.' },
          { status: 401 }
        );
      }

      if (user?.role === 'canvasser') {
        const scope = buildCanvasserScope(user);
        const result = await listEmployeeDirectory();
        return NextResponse.json({
          ...result,
          employees: result.employees.filter((e) =>
            isPaymentOwnedByCanvasser(scope, {
              canvasserId: e.employeeCode,
              canvasserName: e.fullName,
            })
          ),
        });
      }

      const spvScope =
        user?.role === 'supervisor' && user.spvName
          ? user.spvName
          : searchParams.get('spv') || undefined;

      const result = await listEmployeeDirectory({ spv: spvScope });
      return NextResponse.json(result);
    }

    const adminCheck = await requireAdminAccess();
    if (!adminCheck.allowed) {
      return NextResponse.json(
        { error: adminCheck.error || 'Akses khusus Admin.' },
        { status: adminCheck.status ?? 403 }
      );
    }

    const status = searchParams.get('status') || undefined;
    const position = searchParams.get('position') || undefined;
    const spv = searchParams.get('spv') || undefined;
    const search = searchParams.get('search') || undefined;

    const result = await listEmployees({ status, position, spv, search });
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/employees GET]', error);
    return NextResponse.json(
      { error: 'Gagal memuat database karyawan.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminCheck = await requireAdminAccess();
    if (!adminCheck.allowed) {
      return NextResponse.json(
        { error: adminCheck.error || 'Akses khusus Admin.' },
        { status: adminCheck.status ?? 403 }
      );
    }

    const body = (await request.json()) as {
      bulk?: boolean;
      mode?: SyncMode;
      fileName?: string;
      fileSize?: number;
      employees?: EmployeeImportItem[];
      employeeCode?: string;
      fullName?: string;
      position?: string;
      spvName?: string;
      phone?: string;
      username?: string;
      status?: EmployeeStatus;
      joinDate?: string | null;
      notes?: string;
    };

    if (body.bulk && Array.isArray(body.employees)) {
      if (body.employees.length === 0) {
        return NextResponse.json(
          { error: 'Daftar karyawan pada file Excel kosong.' },
          { status: 400 }
        );
      }

      const mode: SyncMode = body.mode === 'replace' ? 'replace' : 'upsert';
      const result = await importEmployeesFromExcel(body.employees, { mode });

      const message = `Import Database Karyawan berhasil: ${result.totalProcessed} data (${result.insertedCount} baru, ${result.updatedCount} update${
        result.removedCount > 0 ? `, ${result.removedCount} diganti` : ''
      })${
        result.syncedProfilesCount > 0
          ? ` • ${result.syncedProfilesCount} akun user otomatis disinkronkan`
          : ''
      }.`;

      await recordSyncLog({
        source: 'excel_upload',
        fileName: (body.fileName ?? 'import-karyawan.xlsx').trim(),
        fileSize: Number(body.fileSize ?? 0),
        syncMode: mode,
        detectedSheets: 'Karyawan',
        uploadedBy: adminCheck.user?.name || 'Admin',
        status: 'success',
        message,
      });

      return NextResponse.json(
        {
          ok: true,
          ...result,
          message,
        },
        { status: 201 }
      );
    }

    const fullName = String(body.fullName ?? '').trim();
    if (!fullName) {
      return NextResponse.json(
        { error: 'Nama Karyawan wajib diisi.' },
        { status: 400 }
      );
    }

    const result = await saveEmployee({
      employeeCode: body.employeeCode,
      fullName,
      position: body.position,
      spvName: body.spvName,
      phone: body.phone,
      username: body.username,
      status: body.status,
      joinDate: body.joinDate,
      notes: body.notes,
    });

    return NextResponse.json(
      {
        ok: true,
        ...result,
        message: `Data karyawan "${result.employee.fullName}" berhasil ditambahkan${
          result.syncedProfilesCount > 0
            ? ` (${result.syncedProfilesCount} akun user ikut disinkronkan)`
            : ''
        }.`,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[API /api/employees POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan data karyawan.',
      },
      { status: 500 }
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const adminCheck = await requireAdminAccess();
    if (!adminCheck.allowed) {
      return NextResponse.json(
        { error: adminCheck.error || 'Akses khusus Admin.' },
        { status: adminCheck.status ?? 403 }
      );
    }

    const body = (await request.json()) as {
      id?: string;
      employeeCode?: string;
      fullName?: string;
      position?: string;
      spvName?: string;
      phone?: string;
      username?: string;
      status?: EmployeeStatus;
      joinDate?: string | null;
      notes?: string;
    };

    const id = String(body.id ?? '').trim();
    if (!id) {
      return NextResponse.json(
        { error: 'Parameter id karyawan wajib diberikan.' },
        { status: 400 }
      );
    }
    const fullName = String(body.fullName ?? '').trim();
    if (!fullName) {
      return NextResponse.json(
        { error: 'Nama Karyawan wajib diisi.' },
        { status: 400 }
      );
    }

    const result = await saveEmployee({
      id,
      employeeCode: body.employeeCode,
      fullName,
      position: body.position,
      spvName: body.spvName,
      phone: body.phone,
      username: body.username,
      status: body.status,
      joinDate: body.joinDate,
      notes: body.notes,
    });

    return NextResponse.json({
      ok: true,
      ...result,
      message: `Data karyawan "${result.employee.fullName}" berhasil diperbarui${
        result.syncedProfilesCount > 0
          ? ` (${result.syncedProfilesCount} akun user ikut disinkronkan)`
          : ''
      }.`,
    });
  } catch (error) {
    console.error('[API /api/employees PATCH]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal memperbarui data karyawan.',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const adminCheck = await requireAdminAccess();
    if (!adminCheck.allowed) {
      return NextResponse.json(
        { error: adminCheck.error || 'Akses khusus Admin.' },
        { status: adminCheck.status ?? 403 }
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

    const result = await deleteEmployee(id);
    return NextResponse.json({
      ok: true,
      ...result,
      message: 'Data karyawan berhasil dihapus.',
    });
  } catch (error) {
    console.error('[API /api/employees DELETE]', error);
    return NextResponse.json(
      { error: 'Gagal menghapus data karyawan.' },
      { status: 500 }
    );
  }
}
