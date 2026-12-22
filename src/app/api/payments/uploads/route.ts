import { NextRequest, NextResponse } from 'next/server';
import {
  countReceiptsForGroup,
  deletePaymentUpload,
  getPaymentUploadById,
  listPaymentUploads,
  MAX_RECEIPTS_PER_PAYMENT_GROUP,
  resolveCanvasserIdentityFromPayments,
  savePaymentUpload,
} from '@/lib/data/payment-service';
import { uploadReceiptToStorage } from '@/lib/storage/s3';
import {
  getServerSessionUser,
  verifyPaymentReceiptOwnership,
} from '@/lib/auth/server';
import {
  buildCanvasserScope,
  isPaymentUploadOwnedByCanvasser,
} from '@/lib/auth/canvasser-scope';
import { isGuestSession } from '@/lib/auth/guest';
import { isNeonAuthConfigured } from '@/lib/db/config';
import { normalizePaymentMatchText } from '@/lib/payment-match';
import type { PaymentUploadMatchStatus } from '@/types/stock';

export const dynamic = 'force-dynamic';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(request: NextRequest) {
  try {
    const [user, guest] = isNeonAuthConfigured()
      ? await Promise.all([getServerSessionUser(), isGuestSession()])
      : [null, false];

    if (isNeonAuthConfigured() && !user && !guest) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }

    const { searchParams } = new URL(request.url);
    const date = searchParams.get('date') || undefined;
    const month = searchParams.get('month') || undefined;
    const spv = searchParams.get('spv') || undefined;
    const canvasser = searchParams.get('canvasser') || undefined;
    const rawMatchStatus = searchParams.get('matchStatus');
    const matchStatus: PaymentUploadMatchStatus | 'All' =
      rawMatchStatus === 'menunggu_excel' || rawMatchStatus === 'matched'
        ? rawMatchStatus
        : 'All';
    const search = searchParams.get('search') || undefined;

    if (user?.role === 'canvasser') {
      const scope = buildCanvasserScope(user);
      if (!scope.hasIdentity) {
        return NextResponse.json({ uploads: [], storage: 'neon' });
      }
      const result = await listPaymentUploads({
        date,
        month,
        matchStatus,
        search,
      });
      return NextResponse.json({
        ...result,
        uploads: result.uploads.filter((u) =>
          isPaymentUploadOwnedByCanvasser(scope, u)
        ),
      });
    }

    const result = await listPaymentUploads({
      date,
      month,
      spv,
      canvasser,
      matchStatus,
      search,
    });
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/payments/uploads GET]', error);
    return NextResponse.json(
      { error: 'Gagal memuat data upload bukti payment.' },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const [user, guest] = await Promise.all([
      isNeonAuthConfigured() ? getServerSessionUser() : Promise.resolve(null),
      isGuestSession(),
    ]);
    if ((!user && guest) || user?.role === 'guest') {
      return NextResponse.json(
        {
          error:
            'Mode Guest bersifat read-only. Silakan login dengan akun resmi untuk mengunggah bukti payment.',
        },
        { status: 403 }
      );
    }
    if (isNeonAuthConfigured() && !user) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
      );
    }

    const formData = await request.formData();
    const id = String(formData.get('id') || '').trim() || undefined;
    const targetDate = String(
      formData.get('targetDate') || formData.get('date') || ''
    ).trim();
    let spv = String(formData.get('spv') || '')
      .replace(/\s+/g, ' ')
      .trim();
    let canvasserId = String(formData.get('canvasserId') || '').trim();
    let canvasserName = String(formData.get('canvasserName') || '')
      .replace(/\s+/g, ' ')
      .trim();
    const senderName = String(formData.get('senderName') || '')
      .replace(/\s+/g, ' ')
      .trim();
    const rawTransferDate = String(formData.get('transferDate') || '').trim();
    const catatan = String(formData.get('catatan') || '').trim();

    const rawResiFiles = formData
      .getAll('resi')
      .filter((entry): entry is File => entry instanceof File && entry.size > 0);

    type PerFileMeta = {
      senderName?: string;
      transferDate?: string;
      catatan?: string;
    };
    let parsedItemMeta: PerFileMeta[] = [];
    const rawItemMeta = String(formData.get('itemMeta') || '').trim();
    if (rawItemMeta) {
      try {
        const parsed = JSON.parse(rawItemMeta);
        if (Array.isArray(parsed)) {
          parsedItemMeta = parsed.map((entry) => ({
            senderName:
              typeof entry?.senderName === 'string'
                ? entry.senderName.replace(/\s+/g, ' ').trim()
                : '',
            transferDate:
              typeof entry?.transferDate === 'string'
                ? entry.transferDate.trim()
                : '',
            catatan:
              typeof entry?.catatan === 'string' ? entry.catatan.trim() : '',
          }));
        }
      } catch {
        parsedItemMeta = [];
      }
    }

    if (!targetDate || !ISO_DATE_RE.test(targetDate)) {
      return NextResponse.json(
        { error: 'Peruntukan Tanggal wajib diisi dengan format tanggal valid.' },
        { status: 400 }
      );
    }

    const transferDate = rawTransferDate || targetDate;
    if (!ISO_DATE_RE.test(transferDate)) {
      return NextResponse.json(
        { error: 'Tanggal Transfer harus menggunakan format tanggal valid.' },
        { status: 400 }
      );
    }

    const isAdminUser = !isNeonAuthConfigured() || user?.role === 'admin';

    // Validasi kepemilikan jika sedang mengedit upload yang sudah ada
    if (id) {
      if (!senderName) {
        return NextResponse.json(
          { error: 'Nama Pengirim wajib diisi sebelum upload bukti payment.' },
          { status: 400 }
        );
      }
      const existing = await getPaymentUploadById(id);
      if (!existing) {
        return NextResponse.json(
          { error: 'Data upload bukti payment tidak ditemukan.' },
          { status: 404 }
        );
      }
      if (!isAdminUser && user) {
        if (existing.matchStatus === 'matched') {
          return NextResponse.json(
            {
              error:
                'Bukti payment yang sudah match dengan data Excel hanya dapat diubah dari baris tagihan terkait atau oleh Admin.',
            },
            { status: 403 }
          );
        }
        const existingOwnership = verifyPaymentReceiptOwnership(user, existing);
        if (!existingOwnership.allowed) {
          return NextResponse.json(
            {
              error:
                existingOwnership.error ||
                'Anda tidak memiliki izin mengubah bukti payment ini.',
            },
            { status: 403 }
          );
        }
      }
    } else {
      if (rawResiFiles.length === 0) {
        return NextResponse.json(
          { error: 'Foto atau PDF bukti payment wajib dipilih.' },
          { status: 400 }
        );
      }
      for (let i = 0; i < rawResiFiles.length; i++) {
        const meta = parsedItemMeta[i];
        const effSender = meta?.senderName || senderName;
        const effTransferDate = meta?.transferDate || transferDate;
        if (!effSender) {
          return NextResponse.json(
            {
              error: `Nama Pengirim wajib diisi untuk bukti ke-${i + 1}.`,
            },
            { status: 400 }
          );
        }
        if (!ISO_DATE_RE.test(effTransferDate)) {
          return NextResponse.json(
            {
              error: `Tanggal Transfer pada bukti ke-${i + 1} harus menggunakan format tanggal valid.`,
            },
            { status: 400 }
          );
        }
      }
    }

    // Terapkan batas role untuk Canvasser & Supervisor
    if (!isAdminUser && user) {
      if (user.role === 'canvasser') {
        const scope = buildCanvasserScope(user);
        if (!scope.hasIdentity || !scope.canonicalName) {
          return NextResponse.json(
            {
              error:
                'Profil Canvasser Anda belum dikaitkan dengan nama atau ID Canvasser. Hubungi Admin untuk melengkapi profil Anda.',
            },
            { status: 403 }
          );
        }
        canvasserName = scope.canonicalName;
        if (!canvasserId && scope.canvasserId) {
          canvasserId = scope.canvasserId;
        }
      } else if (user.role === 'supervisor') {
        if (!user.spvName) {
          return NextResponse.json(
            {
              error:
                'Profil Supervisor Anda belum memiliki nama SPV. Hubungi Admin untuk melengkapi profil Anda.',
            },
            { status: 403 }
          );
        }
        spv = user.spvName.replace(/\s+/g, ' ').trim();
      }
    }

    if (!canvasserName) {
      return NextResponse.json(
        { error: 'Nama Canvasser wajib diisi untuk pencocokan otomatis dengan data Excel.' },
        { status: 400 }
      );
    }

    // Lengkapi SPV & Canvasser ID dari riwayat payments sebelum validasi & upload ke S3
    const historicalIdentity = await resolveCanvasserIdentityFromPayments({
      spv: '',
      canvasserId,
      canvasserName,
    });

    if (!isAdminUser && user?.role === 'supervisor') {
      if (
        historicalIdentity.spv &&
        normalizePaymentMatchText(historicalIdentity.spv) !==
          normalizePaymentMatchText(spv)
      ) {
        return NextResponse.json(
          {
            error: `Canvasser "${canvasserName}" terdaftar di bawah SPV "${historicalIdentity.spv}", bukan di bawah tim SPV Anda.`,
          },
          { status: 403 }
        );
      }
      // Tetap kunci SPV sesuai profil Supervisor
      canvasserId = canvasserId || historicalIdentity.canvasserId;
      canvasserName = historicalIdentity.canvasserName;
    } else {
      spv = spv || historicalIdentity.spv;
      canvasserId = canvasserId || historicalIdentity.canvasserId;
      canvasserName = historicalIdentity.canvasserName;
    }

    if (!isAdminUser && user) {
      const ownership = verifyPaymentReceiptOwnership(user, {
        spv,
        canvasserId,
        canvasserName,
      });
      if (!ownership.allowed) {
        return NextResponse.json(
          {
            error:
              ownership.error ||
              'Anda tidak memiliki izin mengunggah bukti payment untuk SPV/Canvasser lain.',
          },
          { status: 403 }
        );
      }
    }

    if (id) {
      const singleFile = rawResiFiles[0] ?? null;
      let uploadedResi:
        | {
            key: string;
            filename: string;
            mimeType: string;
            size: number;
            storage: 's3' | 'local';
          }
        | null = null;

      if (singleFile) {
        const arrayBuffer = await singleFile.arrayBuffer();
        const buffer = Buffer.from(arrayBuffer);
        uploadedResi = await uploadReceiptToStorage({
          buffer,
          filename: singleFile.name || 'resi',
          mimeType: singleFile.type || 'application/octet-stream',
          paymentCode: `UPL-${targetDate.replace(/-/g, '')}`,
          spv,
          canvasserName,
          paymentDate: targetDate,
          senderName,
          transferDate,
        });
      }

      const result = await savePaymentUpload({
        id,
        targetDate,
        spv,
        canvasserId,
        canvasserName,
        senderName,
        transferDate,
        catatan,
        resi: uploadedResi,
        createdById: user?.id ?? null,
        createdByName: user?.name || 'Admin',
      });

      return NextResponse.json(
        {
          ...result,
          uploads: [result.upload],
          addedCount: 1,
        },
        { status: 200 }
      );
    }

    // Validasi kuota maksimal bukti per grup harian SEBELUM upload ke Object Storage
    const existingGroupCount = await countReceiptsForGroup({
      targetDate,
      canvasserId,
      canvasserName,
    });
    if (existingGroupCount + rawResiFiles.length > MAX_RECEIPTS_PER_PAYMENT_GROUP) {
      const remainingSlots = Math.max(
        0,
        MAX_RECEIPTS_PER_PAYMENT_GROUP - existingGroupCount
      );
      return NextResponse.json(
        {
          error:
            remainingSlots === 0
              ? `Tagihan ini sudah mencapai batas maksimal ${MAX_RECEIPTS_PER_PAYMENT_GROUP} bukti transfer.`
              : `Maksimal ${MAX_RECEIPTS_PER_PAYMENT_GROUP} bukti transfer per tagihan harian (saat ini sudah ada ${existingGroupCount}, sisa slot ${remainingSlots} file).`,
        },
        { status: 400 }
      );
    }

    const savedUploads = [];
    let matchedImmediately = false;
    let matchedCount = 0;
    let storage: 'neon' | 'local_file' = 'neon';

    for (let i = 0; i < rawResiFiles.length; i++) {
      const file = rawResiFiles[i];
      const meta = parsedItemMeta[i];
      const effSender = meta?.senderName || senderName;
      const effTransferDate = meta?.transferDate || transferDate;
      const effNote = meta?.catatan || catatan;

      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      const uploadedResi = await uploadReceiptToStorage({
        buffer,
        filename: file.name || 'resi',
        mimeType: file.type || 'application/octet-stream',
        paymentCode: `UPL-${targetDate.replace(/-/g, '')}`,
        spv,
        canvasserName,
        paymentDate: targetDate,
        senderName: effSender,
        transferDate: effTransferDate,
      });

      const saved = await savePaymentUpload({
        targetDate,
        spv,
        canvasserId,
        canvasserName,
        senderName: effSender,
        transferDate: effTransferDate,
        catatan: effNote,
        resi: uploadedResi,
        createdById: user?.id ?? null,
        createdByName: user?.name || 'Admin',
      });
      savedUploads.push(saved.upload);
      matchedImmediately = matchedImmediately || saved.matchedImmediately;
      matchedCount = Math.max(matchedCount, saved.matchedCount);
      storage = saved.storage;
    }

    return NextResponse.json(
      {
        upload: savedUploads[0],
        uploads: savedUploads,
        addedCount: savedUploads.length,
        matchedImmediately,
        matchedCount,
        replacedExistingPending: false,
        storage,
      },
      { status: 201 }
    );
  } catch (error) {
    console.error('[API /api/payments/uploads POST]', error);
    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'Gagal menyimpan upload bukti payment.',
      },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const [user, guest] = await Promise.all([
      isNeonAuthConfigured() ? getServerSessionUser() : Promise.resolve(null),
      isGuestSession(),
    ]);
    if ((!user && guest) || user?.role === 'guest') {
      return NextResponse.json(
        { error: 'Mode Guest bersifat read-only.' },
        { status: 403 }
      );
    }
    if (isNeonAuthConfigured() && !user) {
      return NextResponse.json(
        { error: 'Unauthorized. Silakan login terlebih dahulu.' },
        { status: 401 }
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

    const existing = await getPaymentUploadById(id);
    if (!existing) {
      return NextResponse.json(
        { error: 'Data upload bukti payment tidak ditemukan.' },
        { status: 404 }
      );
    }

    const isAdminUser = !isNeonAuthConfigured() || user?.role === 'admin';
    if (!isAdminUser && user) {
      if (existing.matchStatus === 'matched') {
        return NextResponse.json(
          {
            error:
              'Bukti payment yang sudah match dengan Excel hanya dapat dihapus oleh Admin.',
          },
          { status: 403 }
        );
      }
      const ownership = verifyPaymentReceiptOwnership(user, existing);
      if (!ownership.allowed) {
        return NextResponse.json(
          {
            error:
              ownership.error ||
              'Anda tidak memiliki izin menghapus bukti payment ini.',
          },
          { status: 403 }
        );
      }
    }

    const result = await deletePaymentUpload(id);
    return NextResponse.json(result);
  } catch (error) {
    console.error('[API /api/payments/uploads DELETE]', error);
    return NextResponse.json(
      { error: 'Gagal menghapus data upload bukti payment.' },
      { status: 500 }
    );
  }
}
