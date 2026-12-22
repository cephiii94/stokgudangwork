import { NextRequest, NextResponse } from 'next/server';
import {
  getPaymentById,
  getPaymentUploadById,
} from '@/lib/data/payment-service';
import {
  buildSafeDownloadFilename,
  getReceiptPresignedUrl,
  streamReceiptFromStorage,
} from '@/lib/storage/s3';
import {
  requireReceiptSessionAccess,
  verifyPaymentReceiptOwnership,
} from '@/lib/auth/server';

export const dynamic = 'force-dynamic';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildHtmlMessage(
  title: string,
  message: string,
  status: number,
  cta?: { href: string; label: string }
) {
  const safeTitle = escapeHtml(title);
  const safeMessage = escapeHtml(message);
  const ctaHref = escapeHtml(cta?.href || '/payment');
  const ctaLabel = escapeHtml(cta?.label || 'Kembali ke Halaman Payment');
  const html = `<!DOCTYPE html>
<html lang="id">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle} - STOK GUDANG | PPU</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 16px; }
    .card { max-width: 440px; width: 100%; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 24px; box-shadow: 0 10px 25px rgba(15,23,42,0.06); }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 14px; color: #475569; margin: 0 0 18px; line-height: 1.5; }
    .actions { display: flex; flex-wrap: wrap; gap: 10px; }
    a { display: inline-block; background: #2563eb; color: #fff; text-decoration: none; font-size: 13px; font-weight: 600; padding: 10px 16px; border-radius: 10px; }
    a.secondary { background: #f1f5f9; color: #334155; }
  </style>
</head>
<body>
  <div class="card">
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    <div class="actions">
      <a href="${ctaHref}">${ctaLabel}</a>
      ${cta ? '<a class="secondary" href="/payment">Kembali ke Payment</a>' : ''}
    </div>
  </div>
</body>
</html>`;

  return new NextResponse(html, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-store',
    },
  });
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params;
    const cleanId = id?.trim();

    const { searchParams } = new URL(request.url);
    const streamMode = searchParams.get('stream') === '1';
    const downloadMode = searchParams.get('download') === '1';

    // 1. Validasi sesi: izinkan akun resmi maupun sesi Guest (401 / redirect ke /login jika belum masuk)
    const sessionCheck = await requireReceiptSessionAccess();
    if (!sessionCheck.allowed) {
      const nextTarget = `${request.nextUrl.pathname}${request.nextUrl.search}`;
      const loginUrl = new URL('/login', request.url);
      loginUrl.searchParams.set('next', nextTarget);

      if (streamMode) {
        return NextResponse.json(
          { error: sessionCheck.error || 'Akses bukti resi ditolak.' },
          { status: sessionCheck.status ?? 401 }
        );
      }

      if (sessionCheck.status === 401) {
        return NextResponse.redirect(loginUrl);
      }

      return buildHtmlMessage(
        'Akses Bukti Resi Dibatasi',
        sessionCheck.error ||
          'Mode Guest tidak diizinkan membuka bukti resi. Silakan login menggunakan akun resmi Anda.',
        403,
        {
          href: `${loginUrl.pathname}${loginUrl.search}`,
          label: 'Login dengan Akun Resmi',
        }
      );
    }

    if (!cleanId) {
      if (streamMode) {
        return NextResponse.json(
          { error: 'ID pembayaran tidak valid.' },
          { status: 400 }
        );
      }
      return buildHtmlMessage(
        'Tautan Tidak Valid',
        'ID pembayaran tidak ditemukan pada tautan bukti payment ini.',
        400
      );
    }

    const payment = await getPaymentById(cleanId);
    const upload = !payment?.resiKey
      ? await getPaymentUploadById(cleanId)
      : null;
    const target = payment?.resiKey ? payment : upload?.resiKey ? upload : null;

    if (!target || !target.resiKey) {
      if (streamMode) {
        return NextResponse.json(
          { error: 'File resi tidak ditemukan untuk pembayaran ini.' },
          { status: 404 }
        );
      }
      return buildHtmlMessage(
        'Bukti Payment Tidak Ditemukan',
        'File bukti payment belum diunggah atau data transaksi sudah dihapus dari sistem.',
        404
      );
    }

    // 2. Validasi kepemilikan: Admin (semua), Supervisor (SPV sendiri), Canvasser (transaksi sendiri)
    const ownership = verifyPaymentReceiptOwnership(sessionCheck.user, target);
    if (!ownership.allowed) {
      if (streamMode) {
        return NextResponse.json(
          {
            error:
              ownership.error ||
              'Akses ditolak. Anda tidak memiliki izin mengakses bukti resi ini.',
          },
          { status: 403 }
        );
      }
      return buildHtmlMessage(
        'Akses Bukti Resi Ditolak',
        ownership.error ||
          'Anda tidak memiliki izin mengakses bukti resi milik SPV/Canvasser lain.',
        403
      );
    }

    const safeFilename = buildSafeDownloadFilename(
      target.resiFilename || target.kode,
      'bukti-payment'
    );

    // Mode stream binary same-origin untuk pembentuk arsip ZIP client-side (bebas CORS & aman di Vercel)
    if (streamMode) {
      const streamed = await streamReceiptFromStorage(
        target.resiKey,
        target.resiStorage
      );
      if (!streamed) {
        return NextResponse.json(
          { error: 'File resi tidak dapat dibaca dari Object Storage.' },
          { status: 404 }
        );
      }

      const headers: Record<string, string> = {
        'Content-Type': target.resiMimeType || streamed.mimeType,
        'Content-Disposition': `inline; filename="${safeFilename}"`,
        'Cache-Control': 'private, no-store',
        'X-Receipt-Filename': encodeURIComponent(safeFilename),
      };
      if (streamed.contentLength && streamed.contentLength > 0) {
        headers['Content-Length'] = String(streamed.contentLength);
      }

      return new NextResponse(streamed.stream, {
        status: 200,
        headers,
      });
    }

    // Mode buka / unduh langsung dari tautan permanen Excel:
    // Untuk S3, redirect ke Presigned URL terbaru (hemat bandwidth Vercel & tidak pernah expired)
    const presignedUrl = await getReceiptPresignedUrl(
      target.resiKey,
      target.resiStorage,
      600,
      downloadMode
        ? { disposition: 'attachment', downloadFilename: safeFilename }
        : { disposition: 'inline', downloadFilename: safeFilename }
    );

    if (presignedUrl && /^https?:\/\//i.test(presignedUrl)) {
      return NextResponse.redirect(presignedUrl, {
        status: 302,
        headers: {
          'Cache-Control': 'private, no-store',
        },
      });
    }

    // Fallback stream langsung untuk penyimpanan lokal
    const streamed = await streamReceiptFromStorage(
      target.resiKey,
      target.resiStorage
    );
    if (!streamed) {
      return buildHtmlMessage(
        'File Bukti Tidak Tersedia',
        'File bukti payment tidak ditemukan pada penyimpanan lokal.',
        404
      );
    }

    const disposition = downloadMode ? 'attachment' : 'inline';
    const headers: Record<string, string> = {
      'Content-Type': target.resiMimeType || streamed.mimeType,
      'Content-Disposition': `${disposition}; filename="${safeFilename}"`,
      'Cache-Control': 'private, max-age=300',
    };
    if (streamed.contentLength && streamed.contentLength > 0) {
      headers['Content-Length'] = String(streamed.contentLength);
    }

    return new NextResponse(streamed.stream, {
      status: 200,
      headers,
    });
  } catch (error) {
    console.error('[API /api/payments/resi/[id] GET]', error);
    const { searchParams } = new URL(request.url);
    if (searchParams.get('stream') === '1') {
      return NextResponse.json(
        { error: 'Gagal mengakses file resi.' },
        { status: 500 }
      );
    }
    return buildHtmlMessage(
      'Gagal Membuka Bukti Payment',
      'Terjadi kendala saat mengambil file bukti payment dari server. Silakan coba lagi beberapa saat.',
      500
    );
  }
}
