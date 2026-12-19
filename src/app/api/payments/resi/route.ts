import { NextRequest, NextResponse } from 'next/server';
import { getPaymentById } from '@/lib/data/payment-service';
import {
  getReceiptPresignedUrl,
  readLocalReceiptFile,
} from '@/lib/storage/s3';
import { getServerSessionUser } from '@/lib/auth/server';
import { isGuestSession } from '@/lib/auth/guest';
import { isNeonAuthConfigured } from '@/lib/db/config';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    if (isNeonAuthConfigured()) {
      const [user, guest] = await Promise.all([
        getServerSessionUser(),
        isGuestSession(),
      ]);
      if (!user && !guest) {
        return NextResponse.json(
          { error: 'Unauthorized. Silakan login untuk melihat resi.' },
          { status: 401 }
        );
      }
    }

    const { searchParams } = new URL(request.url);
    const rawMode = searchParams.get('raw') === '1';
    const keyParam = searchParams.get('key');
    const idParam = searchParams.get('id');

    // Mode stream file lokal (fallback dev sebelum S3 cloudra.id diisi)
    if (rawMode && keyParam) {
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
          'Cache-Control': 'private, max-age=300',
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
    if (!payment || !payment.resiKey) {
      return NextResponse.json(
        { error: 'File resi tidak ditemukan untuk pembayaran ini.' },
        { status: 404 }
      );
    }

    const url = await getReceiptPresignedUrl(
      payment.resiKey,
      payment.resiStorage,
      600
    );

    if (!url) {
      return NextResponse.json(
        { error: 'Gagal membuat tautan akses file resi.' },
        { status: 500 }
      );
    }

    return NextResponse.json({
      url,
      filename: payment.resiFilename || 'resi',
      mimeType: payment.resiMimeType || 'application/octet-stream',
      size: payment.resiSize ?? 0,
      storage: payment.resiStorage ?? 's3',
      expiresInSeconds: 600,
    });
  } catch (error) {
    console.error('[API /api/payments/resi GET]', error);
    return NextResponse.json(
      { error: 'Gagal mengakses file resi.' },
      { status: 500 }
    );
  }
}
