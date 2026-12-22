export type MatchableUserRole = 'admin' | 'supervisor' | 'canvasser' | 'guest';

export interface EmployeeMatchCandidate {
  id?: string;
  employeeCode?: string;
  fullName: string;
  position: string;
  spvName?: string;
  username?: string;
  status?: string;
}

/**
 * Normalisasi username akun agar konsisten di client & server
 * (sama persis dengan normalizeUsername di src/lib/auth/server.ts).
 */
export function normalizeAccountUsername(raw: unknown): string {
  return String(raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 40);
}

/**
 * Konversi Jabatan pada Database Karyawan menjadi Role akun di Kelola User.
 */
export function mapEmployeePositionToUserRole(
  position: unknown
): MatchableUserRole {
  const lower = String(position ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();

  if (!lower) return 'canvasser';
  if (lower.includes('admin')) {
    return 'admin';
  }
  if (
    lower === 'spv' ||
    lower.includes('supervisor') ||
    lower.startsWith('spv ') ||
    lower.includes(' spv')
  ) {
    return 'supervisor';
  }
  if (
    lower.includes('guest') ||
    lower.includes('tamu') ||
    lower.includes('viewer')
  ) {
    return 'guest';
  }
  return 'canvasser';
}

/**
 * Mencari data karyawan yang cocok dengan username akun.
 * Prioritas:
 * 1. Kolom `username` pada Database Karyawan (aktif diutamakan)
 * 2. Fallback kolom `employeeCode` / ID Karyawan (misal FL-26116248 -> fl-26116248)
 */
export function findEmployeeForUsername<T extends EmployeeMatchCandidate>(
  rawUsername: string | null | undefined,
  employees: T[]
): { employee: T; matchedBy: 'username' | 'employee_code' } | null {
  const target = normalizeAccountUsername(rawUsername);
  if (!target || employees.length === 0) return null;

  const prioritized = [...employees].sort((a, b) => {
    const aAktif = a.status === 'nonaktif' ? 1 : 0;
    const bAktif = b.status === 'nonaktif' ? 1 : 0;
    return aAktif - bAktif;
  });

  const byUsername = prioritized.find(
    (emp) =>
      emp.username && normalizeAccountUsername(emp.username) === target
  );
  if (byUsername) {
    return { employee: byUsername, matchedBy: 'username' };
  }

  const byCode = prioritized.find(
    (emp) =>
      emp.employeeCode &&
      normalizeAccountUsername(emp.employeeCode) === target
  );
  if (byCode) {
    return { employee: byCode, matchedBy: 'employee_code' };
  }

  return null;
}

/**
 * Menurunkan profil akun user (nama lengkap, role, tautan SPV/Canvasser)
 * dari baris Database Karyawan yang cocok.
 */
export function deriveProfileFromEmployee(emp: EmployeeMatchCandidate): {
  fullName: string;
  role: MatchableUserRole;
  spvName: string;
  canvasserName: string;
} {
  const role = mapEmployeePositionToUserRole(emp.position);
  const fullName = String(emp.fullName ?? '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    fullName,
    role,
    spvName: role === 'supervisor' ? fullName : '',
    canvasserName: role === 'canvasser' ? fullName : '',
  };
}
