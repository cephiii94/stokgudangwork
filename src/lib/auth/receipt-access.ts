export interface ReceiptAccessActor {
  role: 'admin' | 'supervisor' | 'canvasser' | 'guest';
  username?: string | null;
  spvName?: string | null;
  canvasserName?: string | null;
  employeeCode?: string | null;
}

export interface ReceiptOwnershipTarget {
  spv?: string | null;
  canvasserId?: string | null;
  canvasserName?: string | null;
}

export interface ReceiptAccessDecision {
  allowed: boolean;
  reason?: string;
}

export const GUEST_RECEIPT_DENIED_MESSAGE =
  'Mode Guest tidak diizinkan melihat atau mengunduh file bukti resi. Silakan login menggunakan akun resmi Anda.';

export function normalizeAccessIdentity(
  value: string | null | undefined
): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Validasi kepemilikan akses bukti resi payment berdasarkan role akun:
 * - Admin: akses penuh ke semua resi.
 * - Guest: akses lihat (read-only) ke semua resi.
 * - Supervisor (SPV): hanya resi pada transaksi milik tim SPV sendiri (`spvName`).
 * - Canvasser: hanya resi pada transaksi milik Canvasser sendiri (`canvasserName` atau `username` = `canvasserId`).
 */
export function checkReceiptOwnership(
  actor: ReceiptAccessActor,
  payment: ReceiptOwnershipTarget
): ReceiptAccessDecision {
  if (actor.role === 'admin' || actor.role === 'guest') {
    return { allowed: true };
  }

  if (actor.role === 'supervisor') {
    const expectedSpv = normalizeAccessIdentity(actor.spvName);
    if (!expectedSpv) {
      return {
        allowed: false,
        reason:
          'Profil Supervisor Anda belum memiliki nama SPV. Hubungi Admin untuk melengkapi profil agar dapat mengakses bukti resi.',
      };
    }

    const paymentSpv = normalizeAccessIdentity(payment.spv);
    if (paymentSpv && paymentSpv === expectedSpv) {
      return { allowed: true };
    }

    return {
      allowed: false,
      reason:
        'Akses ditolak. Akun Supervisor hanya dapat mengakses bukti resi milik tim SPV sendiri.',
    };
  }

  // Role: canvasser
  const expectedCanvasser = normalizeAccessIdentity(actor.canvasserName);
  const expectedUsername = normalizeAccessIdentity(actor.username);
  const expectedEmpCode = normalizeAccessIdentity(actor.employeeCode);
  const paymentCanvName = normalizeAccessIdentity(payment.canvasserName);
  const paymentCanvId = normalizeAccessIdentity(payment.canvasserId);

  if (
    expectedCanvasser &&
    ((paymentCanvName && paymentCanvName === expectedCanvasser) ||
      (paymentCanvId && paymentCanvId === expectedCanvasser))
  ) {
    return { allowed: true };
  }

  if (
    expectedEmpCode &&
    ((paymentCanvId && paymentCanvId === expectedEmpCode) ||
      (paymentCanvName && paymentCanvName === expectedEmpCode))
  ) {
    return { allowed: true };
  }

  if (
    expectedUsername &&
    ((paymentCanvId && paymentCanvId === expectedUsername) ||
      (paymentCanvName && paymentCanvName === expectedUsername))
  ) {
    return { allowed: true };
  }

  if (!expectedCanvasser && !expectedEmpCode) {
    return {
      allowed: false,
      reason:
        'Profil Canvasser Anda belum dikaitkan dengan nama atau ID Canvasser. Hubungi Admin untuk melengkapi profil agar dapat mengakses bukti resi.',
    };
  }

  return {
    allowed: false,
    reason:
      'Akses ditolak. Akun Canvasser hanya dapat mengakses bukti resi milik transaksi sendiri.',
  };
}
