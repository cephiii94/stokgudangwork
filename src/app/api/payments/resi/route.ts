import { NextRequest, NextResponse } from 'next/server';
import {
  getPaymentById,
  getPaymentsByResiKey,
  getPaymentUploadById,
  getPaymentUploadsByResiKey,
} from '@/lib/data/payment-service';
import {
  getReceiptPresignedUrl,
  readLocalReceiptFile,
} from '@/lib/storage/s3';
import {
  requireReceiptSessionAccess,
  verifyPaymentReceiptOwnership,
} from '@/lib/auth/server';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    // 1. Validasi sesi: izinkan akun resmi maupun sesi Guest (401 jika belum masuk)
    const sessionCheck = await requireReceiptSessionAccess();
    if (!sessionCheck.allowed) {
      return NextResponse.json(
        { error: sessionCheck.error || 'Akses bukti resi ditolak.' },
        { status: sessionCheck.status ?? 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const rawMode = searchParams.get('raw') === '1';
    const keyParam = searchParams.get('key');
    const idParam = searchParams.get('id');

    // Mode stream file lokal (fallback dev sebelum S3 cloudra.id diisi)
    if (rawMode && keyParam) {
      // Pastikan user SPV/Canvasser hanya bisa membuka file lokal yang dimiliki transaksinya
      if (
        sessionCheck.user &&
        sessionCheck.user.role !== 'admin' &&
        sessionCheck.user.role !== 'guest'
      ) {
        const [linkedPayments, linkedUploads] = await Promise.all([
          getPaymentsByResiKey(keyParam),
          getPaymentUploadsByResiKey(keyParam),
        ]);
        const hasOwnedRecord =
          linkedPayments.some(
            (p) => verifyPaymentReceiptOwnership(sessionCheck.user, p).allowed
          ) ||
          linkedUploads.some(
            (u) => verifyPaymentReceiptOwnership(sessionCheck.user, u).allowed
          );
        if (!hasOwnedRecord) {
          return NextResponse.json(
            {
              error:
                'Akses ditolak. Anda tidak memiliki izin membuka file bukti resi ini.',
            },
            { status: 403 }
          );
        }
      }

      const localFile = await readLocalReceiptFile(keyParam);
      if (!localFile) {
        return NextResponse.json(
          { error: 'File resi lokal tidak ditemukan.' },
          { status: 404 }
        );
      }

      return new NextResponse(new Uint8Array(localFile.buffer), {
        status: 200,
        headers: {
          'Content-Type': localFile.mimeType,
          'Cache-Control': 'private, no-store',
        },
      });
    }

    if (!idParam) {
      return NextResponse.json(
        { error: 'Parameter id pembayaran wajib diberikan.' },
        { status: 400 }
      );
    }

    const payment = await getPaymentById(idParam);
    const upload = !payment?.resiKey
      ? await getPaymentUploadById(idParam)
      : null;
    const target = payment?.resiKey ? payment : upload?.resiKey ? upload : null;

    if (!target || !target.resiKey) {
      return NextResponse.json(
        { error: 'File resi tidak ditemukan untuk pembayaran ini.' },
        { status: 404 }
      );
    }

    // 2. Validasi kepemilikan: Admin (semua), Supervisor (SPV sendiri), Canvasser (transaksi sendiri)
    const ownership = verifyPaymentReceiptOwnership(sessionCheck.user, target);
    if (!ownership.allowed) {
      return NextResponse.json(
        {
          error:
            ownership.error ||
            'Akses ditolak. Anda tidak memiliki izin mengakses bukti resi ini.',
        },
        { status: 403 }
      );
    }

    const url = await getReceiptPresignedUrl(
      target.resiKey,
      target.resiStorage,
      600
    );

    if (!url) {
      return NextResponse.json(
        { error: 'Gagal membuat tautan akses file resi.' },
        { status: 500 }
      );
    }

    return NextResponse.json(
      {
        url,
        filename: target.resiFilename || 'resi',
        mimeType: target.resiMimeType || 'application/octet-stream',
        size: target.resiSize ?? 0,
        storage: target.resiStorage ?? 's3',
        expiresInSeconds: 600,
      },
      {
        headers: {
          'Cache-Control': 'private, no-store',
        },
      }
    );
  } catch (error) {
    console.error('[API /api/payments/resi GET]', error);
    return NextResponse.json(
      { error: 'Gagal mengakses file resi.' },
      { status: 500 }
    );
  }
}
