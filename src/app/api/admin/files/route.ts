import { NextRequest, NextResponse } from 'next/server';
import { requireAdminAccess } from '@/lib/auth/server';
import {
  deleteExcelUploadFile,
  listExcelUploadFiles,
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
