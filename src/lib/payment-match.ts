export function normalizePaymentMatchText(value: unknown): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export interface PaymentMatchIdentity {
  canvasserId?: string | null;
  canvasserName?: string | null;
}

/**
 * Cocokkan identitas canvasser secara toleran (case-insensitive & spasi dinormalisasi)
 * berdasarkan Canvasser Name maupun Canvasser ID.
 */
export function doesCanvasserIdentityMatch(
  a: PaymentMatchIdentity,
  b: PaymentMatchIdentity
): boolean {
  const aName = normalizePaymentMatchText(a.canvasserName);
  const aId = normalizePaymentMatchText(a.canvasserId);
  const bName = normalizePaymentMatchText(b.canvasserName);
  const bId = normalizePaymentMatchText(b.canvasserId);

  if (aName && bName && aName === bName) return true;
  if (aId && bId && aId === bId) return true;
  if (aName && bId && aName === bId) return true;
  if (aId && bName && aId === bName) return true;
  return false;
}

/**
 * Cocokkan pre-upload bukti payment dengan baris data payment (Excel / manual)
 * menggunakan kunci: Peruntukan Tanggal + Canvasser.
 */
export function doesUploadMatchPaymentRow(
  upload: {
    targetDate: string;
    canvasserId?: string | null;
    canvasserName: string;
  },
  payment: {
    date: string;
    canvasserId?: string | null;
    canvasserName: string;
  }
): boolean {
  const uploadDate = String(upload.targetDate ?? '').trim().slice(0, 10);
  const paymentDate = String(payment.date ?? '').trim().slice(0, 10);
  if (!uploadDate || !paymentDate || uploadDate !== paymentDate) {
    return false;
  }
  return doesCanvasserIdentityMatch(upload, payment);
}
