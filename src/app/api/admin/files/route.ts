import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAccess } from '@/lib/auth/server';
import {
  deleteExcelUploadFile,
  listExcelUploadFiles,
  renameExcelUploadFile,
} from '@/lib/data/excel-file-service';
import { recordSyncLog } from '@/lib/data/stock-service';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const auth = await requireAdminAccess();
    if (!auth.allowed) {
      return NextResponse.json(
        { error: auth.error },
        { status: auth.status ?? 403 }
      );
    }

    const files = await listExcelUploadFiles();
    return NextResponse.json({ files });
  } catch (error) {
    console.error('[API /api/admin/files GET]', error);
    return NextResponse.json(
      { error: 'Gagal memuat daftar file Excel.' },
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

    const body = (await request.json()) as {
      id?: string;
      fileName?: string;
    };
    const id = String(body.id ?? '').trim();
    const fileName = String(body.fileName ?? '').trim();

    if (!id || !fileName) {
      return NextResponse.json(
        { error: 'Parameter id dan nama file baru wajib diisi.' },
        { status: 400 }
      );
    }

    const result = await renameExcelUploadFile({
      id,
      newFileName: fileName,
      updatedBy: auth.user?.name || 'Admin',
    });

    if (result.conflict) {
      return NextResponse.json(
        {
          error: `Nama file "${fileName}" sudah digunakan oleh file Excel Root lain.`,
        },
        { status: 409 }
      );
    }

    if (!result.renamed || !result.file) {
      return NextResponse.json(
        { error: 'File Excel Root tidak ditemukan.' },
        { status: 404 }
      );
    }

    const message = `Nama file diubah dari "${result.previousFileName}" menjadi "${result.file.fileName}" (${result.updatedPayments} baris payment ikut disinkronkan).`;

    await recordSyncLog({
      source: 'excel_rename',
      fileName: result.file.fileName,
      fileSize: result.file.fileSize,
      syncMode: 'rename',
      detectedSheets: result.file.detectedSheets,
      paymentsCount: result.file.paymentsCount,
      uploadedBy: auth.user?.name || 'Admin',
      status: 'success',
      message,
    });

    return NextResponse.json({
      ok: true,
      file: result.file,
      previousFileName: result.previousFileName,
      updatedPayments: result.updatedPayments,
      message,
    });
  } catch (error) {
    console.error('[API /api/admin/files PATCH]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal mengubah nama file Excel.',
      },
      { status: 400 }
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

    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id')?.trim();

    if (!id) {
      return NextResponse.json(
        { error: 'Parameter id file Excel wajib diberikan.' },
        { status: 400 }
      );
    }

    const result = await deleteExcelUploadFile(id);
    if (!result.deleted) {
      return NextResponse.json(
        { error: 'File Excel tidak ditemukan.' },
        { status: 404 }
      );
    }

    await recordSyncLog({
      source: 'excel_delete',
      fileName: result.fileName,
      fileSize: 0,
      syncMode: 'delete',
      paymentsCount: result.removedPayments,
      uploadedBy: auth.user?.name || 'Admin',
      status: 'deleted',
      message: `File "${result.fileName}" dihapus beserta ${result.removedPayments} data payment di dalamnya.`,
    });

    return NextResponse.json({
      ok: true,
      ...result,
      message: `File "${result.fileName}" dan ${result.removedPayments} data payment berhasil dihapus.`,
    });
  } catch (error) {
    console.error('[API /api/admin/files DELETE]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menghapus file Excel.',
      },
      { status: 500 }
    );
  }
}
