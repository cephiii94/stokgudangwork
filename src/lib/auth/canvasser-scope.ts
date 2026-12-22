import { doesCanvasserIdentityMatch } from '@/lib/payment-match';

export interface CanvasserScopeInput {
  id?: string | null;
  username?: string | null;
  name?: string | null;
  canvasserName?: string | null;
  employeeCode?: string | null;
}

export interface CanvasserScope {
  userId: string;
  canonicalName: string;
  canvasserId: string;
  username: string;
  /** Himpunan identitas ter-normalisasi (lowercase, trim) untuk pencocokan ketat. */
  normalizedTokens: Set<string>;
  /** True jika akun Canvasser memiliki minimal 1 identitas valid (fail-closed bila false). */
  hasIdentity: boolean;
}

function normalizeToken(value: string | null | undefined): string {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function buildCanvasserScope(
  actor: CanvasserScopeInput | null | undefined
): CanvasserScope {
  const userId = String(actor?.id ?? '').trim();
  const rawCanvName = String(actor?.canvasserName ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const rawEmpCode = String(actor?.employeeCode ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  const rawUsername = String(actor?.username ?? '').trim();
  const rawDisplayName = String(actor?.name ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  const canonicalName = rawCanvName || rawDisplayName || rawEmpCode || rawUsername;
  const canvasserId =
    rawEmpCode ||
    (rawUsername && /^(?:fl|sf)[-_]/i.test(rawUsername)
      ? rawUsername.toUpperCase()
      : '');

  const normalizedTokens = new Set<string>();
  const add = (val: string) => {
    const t = normalizeToken(val);
    if (t) normalizedTokens.add(t);
  };

  add(rawCanvName);
  add(rawEmpCode);
  add(canvasserId);
  add(rawUsername);
  // Hanya gunakan display name jika canvasserName kosong agar tidak melebar tak terduga
  if (!rawCanvName && rawDisplayName) {
    add(rawDisplayName);
  }

  return {
    userId,
    canonicalName,
    canvasserId,
    username: rawUsername,
    normalizedTokens,
    hasIdentity: normalizedTokens.size > 0,
  };
}

/**
 * Cek apakah 1 baris Payment (Excel / manual) milik Canvasser ini.
 * Fail-closed: mengembalikan false bila akun Canvasser belum punya identitas.
 */
export function isPaymentOwnedByCanvasser(
  scope: CanvasserScope,
  target: {
    canvasserId?: string | null;
    canvasserName?: string | null;
  }
): boolean {
  if (!scope.hasIdentity) return false;

  if (
    doesCanvasserIdentityMatch(
      {
        canvasserId: scope.canvasserId || scope.username,
        canvasserName: scope.canonicalName,
      },
      {
        canvasserId: target.canvasserId ?? '',
        canvasserName: target.canvasserName ?? '',
      }
    )
  ) {
    return true;
  }

  const targetName = normalizeToken(target.canvasserName);
  const targetId = normalizeToken(target.canvasserId);

  if (targetName && scope.normalizedTokens.has(targetName)) return true;
  if (targetId && scope.normalizedTokens.has(targetId)) return true;

  return false;
}

/**
 * Cek apakah 1 baris Pre-Upload Bukti Payment milik Canvasser ini.
 */
export function isPaymentUploadOwnedByCanvasser(
  scope: CanvasserScope,
  upload: {
    canvasserId?: string | null;
    canvasserName?: string | null;
    createdById?: string | null;
  }
): boolean {
  if (isPaymentOwnedByCanvasser(scope, upload)) {
    return true;
  }
  if (scope.userId && upload.createdById && upload.createdById === scope.userId) {
    return true;
  }
  return false;
}

/**
 * Cek apakah nama lokasi stok / Stock Opname / parameter halaman `/canvasser/[name]`
 * milik Canvasser ini (tidak pernah mengizinkan lokasi 'Gudang' atau Canvasser lain).
 */
export function isLocationOwnedByCanvasser(
  scope: CanvasserScope,
  locationOrCanvasser: string | null | undefined
): boolean {
  if (!scope.hasIdentity) return false;
  const clean = normalizeToken(locationOrCanvasser);
  if (!clean || clean === 'gudang' || clean === 'gudang utama') {
    return false;
  }
  return scope.normalizedTokens.has(clean);
}
