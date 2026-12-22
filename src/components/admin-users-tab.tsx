'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  IdCard,
  KeyRound,
  Link2,
  Loader2,
  Pencil,
  RefreshCw,
  Save,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useConfirm, useToast } from '@/components/providers';
import { usePagination } from '@/hooks/use-pagination';
import {
  useAdminUsers,
  useBatchImportAdminUsers,
  useCreateAdminUser,
  useDeleteAdminUser,
  useSyncUsersWithEmployees,
  useUpdateAdminUser,
  type AdminUserItem,
  type BatchUserImportResponse,
} from '@/hooks/use-auth-status';
import {
  deriveProfileFromEmployee,
  findEmployeeForUsername,
  normalizeAccountUsername,
} from '@/lib/employee-user-match';
import {
  downloadBatchUserExcelTemplate,
  parseBatchUserExcelFile,
} from '@/lib/excel';
import { cn, formatNumber } from '@/lib/utils';
import type { BatchUserImportItem, EmployeeRecord } from '@/types/stock';

interface AdminUsersTabProps {
  currentUserId?: string | null;
  spvOptions: string[];
  canvasserOptions: string[];
  employees?: EmployeeRecord[];
}

const ROLE_META: Record<
  AdminUserItem['role'],
  { label: string; cls: string; icon: typeof ShieldCheck }
> = {
  admin: {
    label: 'Admin',
    cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
    icon: ShieldCheck,
  },
  supervisor: {
    label: 'SPV',
    cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    icon: UserCheck,
  },
  canvasser: {
    label: 'Canvasser',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300',
    icon: Users,
  },
  guest: {
    label: 'Guest',
    cls: 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
    icon: Eye,
  },
};

export function AdminUsersTab({
  currentUserId,
  spvOptions,
  canvasserOptions,
  employees = [],
}: AdminUsersTabProps) {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { data, isLoading, isFetching, refetch } = useAdminUsers(true);
  const createMutation = useCreateAdminUser();
  const updateMutation = useUpdateAdminUser();
  const deleteMutation = useDeleteAdminUser();
  const batchImportMutation = useBatchImportAdminUsers();
  const syncEmployeesMutation = useSyncUsersWithEmployees();

  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AdminUserItem | null>(null);

  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [role, setRole] = useState<AdminUserItem['role']>('supervisor');
  const [spvName, setSpvName] = useState('');
  const [canvasserName, setCanvasserName] = useState('');

  // State Upload Batch Excel User (User & Password)
  const [parsingBatchFile, setParsingBatchFile] = useState(false);
  const [stagedFileName, setStagedFileName] = useState('');
  const [stagedFileSize, setStagedFileSize] = useState(0);
  const [stagedUsers, setStagedUsers] = useState<BatchUserImportItem[] | null>(
    null
  );
  const [stagedWarnings, setStagedWarnings] = useState<string[]>([]);
  const [batchMode, setBatchMode] = useState<
    'skip_existing' | 'update_existing'
  >('skip_existing');
  const [onlyMatchedEmployees, setOnlyMatchedEmployees] = useState(false);
  const [batchResult, setBatchResult] =
    useState<BatchUserImportResponse | null>(null);

  const users = useMemo(() => data?.users ?? [], [data?.users]);

  const existingUsersByUsername = useMemo(() => {
    const map = new Map<string, AdminUserItem>();
    for (const u of users) {
      const clean = normalizeAccountUsername(u.username);
      if (clean) map.set(clean, u);
    }
    return map;
  }, [users]);

  const matchedEmployeeByUserId = useMemo(() => {
    const map = new Map<
      string,
      { employee: EmployeeRecord; matchedBy: 'username' | 'employee_code' }
    >();
    if (employees.length === 0) return map;
    for (const u of users) {
      const match = findEmployeeForUsername(u.username, employees);
      if (match) {
        map.set(u.id, match);
      }
    }
    return map;
  }, [users, employees]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => {
      const empMatch = matchedEmployeeByUserId.get(u.id)?.employee;
      return (
        u.username.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.spvName.toLowerCase().includes(q) ||
        u.canvasserName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q) ||
        (empMatch?.employeeCode.toLowerCase().includes(q) ?? false) ||
        (empMatch?.position.toLowerCase().includes(q) ?? false)
      );
    });
  }, [users, search, matchedEmployeeByUserId]);

  const usersPagination = usePagination(filteredUsers, { resetKey: search });

  // Evaluasi preview staging Batch User terhadap Database Karyawan & Existing Users
  const stagedPreviewRows = useMemo(() => {
    if (!stagedUsers) return [];
    const seen = new Set<string>();
    return stagedUsers.map((item, idx) => {
      const rowNo = item.rowNo ?? idx + 1;
      const cleanUsername = normalizeAccountUsername(item.username);
      const rawPassword = String(item.password ?? '').trim();
      const isDuplicateInFile =
        cleanUsername.length > 0 && seen.has(cleanUsername);
      if (cleanUsername) seen.add(cleanUsername);

      let validationError = '';
      if (!cleanUsername || cleanUsername.length < 3) {
        validationError = 'Username min. 3 karakter';
      } else if (isDuplicateInFile) {
        validationError = 'Duplikat dalam file Excel';
      } else if (rawPassword.length < 8) {
        validationError = `Password kurang (${rawPassword.length}/8 kar)`;
      }

      const empMatch = cleanUsername
        ? findEmployeeForUsername(cleanUsername, employees)
        : null;
      const derived = empMatch
        ? deriveProfileFromEmployee(empMatch.employee)
        : {
            fullName: cleanUsername || item.username,
            role: 'canvasser' as AdminUserItem['role'],
            spvName: '',
            canvasserName: cleanUsername || item.username,
          };
      const existingUser = cleanUsername
        ? existingUsersByUsername.get(cleanUsername) ?? null
        : null;

      let actionStatus:
        | 'create'
        | 'update'
        | 'skip_existing'
        | 'skip_unmatched'
        | 'error';
      if (validationError) {
        actionStatus = 'error';
      } else if (!empMatch && onlyMatchedEmployees) {
        actionStatus = 'skip_unmatched';
      } else if (existingUser) {
        if (currentUserId && existingUser.id === currentUserId) {
          actionStatus = 'skip_existing';
        } else {
          actionStatus =
            batchMode === 'update_existing' ? 'update' : 'skip_existing';
        }
      } else {
        actionStatus = 'create';
      }

      return {
        rowNo,
        rawUsername: item.username,
        cleanUsername,
        passwordLength: rawPassword.length,
        validationError,
        empMatch,
        derived,
        existingUser,
        actionStatus,
      };
    });
  }, [
    stagedUsers,
    employees,
    existingUsersByUsername,
    batchMode,
    onlyMatchedEmployees,
    currentUserId,
  ]);

  const stagedSummary = useMemo(() => {
    let matchedCount = 0;
    let unmatchedCount = 0;
    let createCount = 0;
    let updateCount = 0;
    let skipCount = 0;
    let errorCount = 0;
    for (const r of stagedPreviewRows) {
      if (r.empMatch) matchedCount++;
      else unmatchedCount++;
      if (r.actionStatus === 'create') createCount++;
      else if (r.actionStatus === 'update') updateCount++;
      else if (r.actionStatus === 'error') errorCount++;
      else skipCount++;
    }
    return {
      total: stagedPreviewRows.length,
      matchedCount,
      unmatchedCount,
      createCount,
      updateCount,
      skipCount,
      errorCount,
      actionableCount: createCount + updateCount,
    };
  }, [stagedPreviewRows]);

  const modalEmployeeMatch = useMemo(() => {
    if (editingUser) return null;
    const clean = normalizeAccountUsername(username);
    if (clean.length < 2) return null;
    return findEmployeeForUsername(clean, employees);
  }, [editingUser, username, employees]);

  const applyEmployeeMatchToForm = () => {
    if (!modalEmployeeMatch) return;
    const derived = deriveProfileFromEmployee(modalEmployeeMatch.employee);
    setFullName(derived.fullName);
    setRole(derived.role);
    setSpvName(derived.spvName);
    setCanvasserName(derived.canvasserName);
    showToast(
      `Profil otomatis diisi dari karyawan "${modalEmployeeMatch.employee.fullName}" (${modalEmployeeMatch.employee.position}).`,
      'success'
    );
  };

  const openCreateModal = () => {
    setEditingUser(null);
    setUsername('');
    setFullName('');
    setEmail('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setRole('supervisor');
    setSpvName(spvOptions[0] ?? '');
    setCanvasserName('');
    setModalOpen(true);
  };

  const openEditModal = (u: AdminUserItem) => {
    setEditingUser(u);
    setUsername(u.username || '');
    setFullName(u.fullName || '');
    setEmail(u.email || '');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setRole(u.role);
    setSpvName(u.spvName || '');
    setCanvasserName(u.canvasserName || '');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (editingUser) {
      if (password) {
        if (password.length < 8) {
          showToast('Password baru minimal 8 karakter.', 'warning');
          return;
        }
        if (password !== confirmPassword) {
          showToast('Konfirmasi password baru tidak sama.', 'warning');
          return;
        }
      }
    } else if (password.length < 8) {
      showToast('Password minimal 8 karakter.', 'warning');
      return;
    }

    try {
      if (editingUser) {
        const res = await updateMutation.mutateAsync({
          id: editingUser.id,
          username: username.trim(),
          fullName: fullName.trim(),
          email: email.trim() || undefined,
          newPassword: password ? password : undefined,
          role,
          spvName: role === 'supervisor' ? spvName.trim() : '',
          canvasserName: role === 'canvasser' ? canvasserName.trim() : '',
        });
        showToast(res.message, 'success');
      } else {
        const res = await createMutation.mutateAsync({
          username: username.trim(),
          fullName: fullName.trim() || username.trim(),
          email: email.trim() || undefined,
          password,
          role,
          spvName: role === 'supervisor' ? spvName.trim() : '',
          canvasserName: role === 'canvasser' ? canvasserName.trim() : '',
        });
        showToast(res.message, 'success');
      }
      setModalOpen(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan user.',
        'error'
      );
    }
  };

  const handleDelete = async (u: AdminUserItem) => {
    const label = u.username ? `@${u.username}` : u.fullName || u.email;
    const ok = await confirm({
      title: 'Hapus Akun User?',
      description: `Anda akan menghapus akun "${label}" (${u.fullName || u.email}).`,
      details:
        'Akun ini akan dihapus permanen dari sistem & Neon Auth sehingga tidak dapat digunakan untuk login lagi.',
      confirmLabel: 'Ya, Hapus User',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      const res = await deleteMutation.mutateAsync(u.id);
      showToast(res.message, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus user.',
        'error'
      );
    }
  };

  const handleDownloadBatchTemplate = () => {
    downloadBatchUserExcelTemplate();
    showToast(
      'Template "template-batch-user-ppu.xlsx" berhasil diunduh (kolom User & Password + Panduan Pengisian).',
      'success'
    );
  };

  const handleBatchFileSelect = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsingBatchFile(true);
    setBatchResult(null);
    try {
      const parsed = await parseBatchUserExcelFile(file);
      if (parsed.users.length === 0) {
        showToast(
          'Tidak ditemukan baris dengan kolom "User" & "Password" pada file Excel. Gunakan template resmi agar header terbaca.',
          'warning'
        );
        return;
      }
      setStagedFileName(file.name);
      setStagedFileSize(file.size);
      setStagedUsers(parsed.users);
      setStagedWarnings(parsed.warnings);
      setBatchMode('skip_existing');
      setOnlyMatchedEmployees(false);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file Excel batch user.',
        'error'
      );
    } finally {
      setParsingBatchFile(false);
    }
  };

  const handleConfirmBatchUpload = async () => {
    if (!stagedUsers || stagedUsers.length === 0) return;

    if (batchMode === 'update_existing' && stagedSummary.updateCount > 0) {
      const ok = await confirm({
        title: 'Perbarui Akun User yang Sudah Ada?',
        description: `Sebanyak ${stagedSummary.updateCount} akun user yang sudah terdaftar akan diperbarui password dan profilnya sesuai data Excel & Database Karyawan.`,
        confirmLabel: 'Ya, Proses Batch',
        cancelLabel: 'Batal',
        variant: 'warning',
      });
      if (!ok) return;
    }

    try {
      const res = await batchImportMutation.mutateAsync({
        users: stagedUsers,
        mode: batchMode,
        onlyMatchedEmployees,
        fileName: stagedFileName,
        fileSize: stagedFileSize,
      });
      setBatchResult(res);
      setStagedUsers(null);
      setStagedFileName('');
      setStagedFileSize(0);
      setStagedWarnings([]);
      showToast(
        res.message,
        res.failedCount > 0 && res.createdCount === 0 && res.updatedCount === 0
          ? 'warning'
          : 'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal memproses upload batch akun user.',
        'error'
      );
    }
  };

  const handleSyncWithEmployees = async () => {
    try {
      const res = await syncEmployeesMutation.mutateAsync();
      showToast(res.message, res.syncedCount > 0 ? 'success' : 'info');
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal menyinkronkan user dengan Database Karyawan.',
        'error'
      );
    }
  };

  const previewCleanUsername = normalizeAccountUsername(username);

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[var(--border-color)] px-4 py-3.5 lg:flex-row lg:items-center lg:justify-between md:px-5">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Kelola Akun User, SPV &amp; Canvasser ({filteredUsers.length})
          </h3>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Buat akun satuan atau <strong>Upload Batch Excel</strong> (kolom{' '}
            <code>User</code> &amp; <code>Password</code>). User dapat login
            menggunakan <strong>ID Karyawan</strong> (<code>SF-</code> Canvasser
            / <code>FL-</code> Promotor) maupun <strong>Username</strong> (misal{' '}
            <code>army</code>) dan otomatis match dengan{' '}
            <strong>Database Karyawan</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[190px] flex-1 sm:w-52 sm:flex-none">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari username, nama, ID..."
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>

          <button
            type="button"
            onClick={handleDownloadBatchTemplate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
            title="Download template Excel dengan header kolom User & Password"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Template User</span>
          </button>

          <label
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/10 px-3 py-2 text-xs font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary)] hover:text-white',
              (parsingBatchFile || batchImportMutation.isPending) &&
                'pointer-events-none opacity-60'
            )}
          >
            {parsingBatchFile ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <UploadCloud className="h-3.5 w-3.5" />
            )}
            <span>
              {parsingBatchFile ? 'Membaca...' : 'Upload Batch User'}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={parsingBatchFile || batchImportMutation.isPending}
              onChange={handleBatchFileSelect}
              className="hidden"
            />
          </label>

          <button
            type="button"
            disabled={syncEmployeesMutation.isPending || employees.length === 0}
            onClick={() => void handleSyncWithEmployees()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] disabled:opacity-50"
            title={
              employees.length === 0
                ? 'Database Karyawan masih kosong'
                : 'Match & sinkronkan profil semua akun user dengan Database Karyawan'
            }
          >
            <RefreshCw
              className={cn(
                'h-3.5 w-3.5',
                syncEmployeesMutation.isPending && 'animate-spin'
              )}
            />
            <span>Sync Karyawan</span>
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
          >
            <UserPlus className="h-3.5 w-3.5" />
            <span>Tambah User</span>
          </button>
        </div>
      </div>

      {/* Staging Preview: Upload Batch Excel User */}
      {stagedUsers && (
        <div className="border-b border-[var(--border-color)] bg-indigo-50/40 p-4 dark:bg-indigo-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <UploadCloud className="h-4 w-4 text-[var(--brand-primary)]" />
              <span className="font-bold text-[var(--text-primary)]">
                Preview Upload Batch User: {stagedFileName} (
                {formatNumber(stagedSummary.total)} baris)
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                setStagedUsers(null);
                setStagedFileName('');
                setStagedFileSize(0);
                setStagedWarnings([]);
              }}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600"
            >
              <X className="h-3.5 w-3.5" />
              Batal
            </button>
          </div>

          {/* Summary Badges */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              Match Karyawan: {formatNumber(stagedSummary.matchedCount)}
            </span>
            {stagedSummary.unmatchedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3" />
                Belum Match Karyawan:{' '}
                {formatNumber(stagedSummary.unmatchedCount)}
              </span>
            )}
            <span className="inline-flex items-center gap-1 rounded-full bg-indigo-100 px-2.5 py-0.5 font-semibold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
              Siap Buat: {formatNumber(stagedSummary.createCount)}
            </span>
            {stagedSummary.updateCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                Akan Update: {formatNumber(stagedSummary.updateCount)}
              </span>
            )}
            {stagedSummary.skipCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-slate-200 px-2.5 py-0.5 font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                Dilewati: {formatNumber(stagedSummary.skipCount)}
              </span>
            )}
            {stagedSummary.errorCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                Error Validasi: {formatNumber(stagedSummary.errorCount)}
              </span>
            )}
          </div>

          {employees.length === 0 && (
            <div className="mt-2.5 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <strong>Info:</strong> Database Karyawan saat ini masih kosong.
              Anda tetap bisa membuat batch user sekarang (default role
              Canvasser), lalu upload <strong>Database Karyawan</strong>{' '}
              belakangan — sistem otomatis men-sync Nama, Role &amp; SPV saat
              Database Karyawan di-upload!
            </div>
          )}

          {stagedWarnings.length > 0 && (
            <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              <ul className="list-disc pl-4">
                {stagedWarnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Staging Preview Table */}
          <div className="mt-3 max-h-72 overflow-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
            <table className="w-full text-left text-[11px]">
              <thead className="sticky top-0 z-10 border-b border-[var(--border-color)] bg-[var(--bg-page)] uppercase text-[var(--text-secondary)]">
                <tr>
                  <th className="px-3 py-2">No</th>
                  <th className="px-3 py-2">User</th>
                  <th className="px-3 py-2">Password</th>
                  <th className="px-3 py-2">Match Database Karyawan</th>
                  <th className="px-3 py-2">Role &amp; Tautan</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {stagedPreviewRows.slice(0, 25).map((row, idx) => {
                  const roleMeta =
                    ROLE_META[row.derived.role] ?? ROLE_META.canvasser;
                  return (
                    <tr key={`${row.rowNo}-${idx}`}>
                      <td className="px-3 py-1.5 text-[var(--text-muted)]">
                        {row.rowNo}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 font-mono font-semibold text-[var(--brand-primary)]">
                        {row.cleanUsername ? `@${row.cleanUsername}` : row.rawUsername || '-'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5 font-mono">
                        {row.passwordLength >= 8 ? (
                          <span className="text-emerald-700 dark:text-emerald-400">
                            •••••••• ({row.passwordLength})
                          </span>
                        ) : (
                          <span className="font-semibold text-rose-600 dark:text-rose-400">
                            {row.passwordLength === 0
                              ? 'Kosong'
                              : `${row.passwordLength} kar (< 8)`}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        {row.empMatch ? (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-semibold text-[var(--text-primary)]">
                              {row.empMatch.employee.fullName}
                            </span>
                            {row.empMatch.employee.employeeCode && (
                              <span className="rounded bg-[var(--bg-page)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                                {row.empMatch.employee.employeeCode}
                              </span>
                            )}
                            <span className="rounded-full bg-emerald-100 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                              {row.empMatch.matchedBy === 'username'
                                ? 'via Username'
                                : 'via ID Karyawan'}
                            </span>
                          </div>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">
                            Belum match (default Canvasser)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              'inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold',
                              roleMeta.cls
                            )}
                          >
                            {roleMeta.label}
                          </span>
                          {(row.derived.spvName || row.derived.canvasserName) && (
                            <span className="truncate text-[10px] text-[var(--text-muted)]">
                              {row.derived.role === 'supervisor'
                                ? row.derived.spvName
                                : row.derived.canvasserName}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        {row.actionStatus === 'create' && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                            Siap Buat
                          </span>
                        )}
                        {row.actionStatus === 'update' && (
                          <span className="rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-700 dark:bg-sky-900/40 dark:text-sky-300">
                            Update Akun
                          </span>
                        )}
                        {row.actionStatus === 'skip_existing' && (
                          <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                            Sudah Ada (Lewati)
                          </span>
                        )}
                        {row.actionStatus === 'skip_unmatched' && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            Lewati (Belum Match)
                          </span>
                        )}
                        {row.actionStatus === 'error' && (
                          <span className="rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                            {row.validationError}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {stagedPreviewRows.length > 25 && (
              <p className="border-t border-[var(--border-color)] px-3 py-1.5 text-[10px] text-[var(--text-muted)]">
                + {formatNumber(stagedPreviewRows.length - 25)} baris user
                lainnya
              </p>
            )}
          </div>

          {/* Options & Confirm */}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-1.5 text-xs sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
              <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={onlyMatchedEmployees}
                  onChange={(e) => setOnlyMatchedEmployees(e.target.checked)}
                />
                <span>Hanya buat yang match Database Karyawan</span>
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[var(--text-primary)]">
                <input
                  type="checkbox"
                  checked={batchMode === 'update_existing'}
                  onChange={(e) =>
                    setBatchMode(
                      e.target.checked ? 'update_existing' : 'skip_existing'
                    )
                  }
                />
                <span>Update password &amp; profil jika user sudah ada</span>
              </label>
            </div>

            <button
              type="button"
              disabled={
                batchImportMutation.isPending ||
                stagedSummary.actionableCount === 0
              }
              onClick={() => void handleConfirmBatchUpload()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
            >
              {batchImportMutation.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UserPlus className="h-3.5 w-3.5" />
              )}
              <span>
                {batchImportMutation.isPending
                  ? 'Memproses Batch...'
                  : `Proses ${formatNumber(stagedSummary.actionableCount)} Akun User`}
              </span>
            </button>
          </div>
        </div>
      )}

      {/* Hasil Proses Batch Upload */}
      {batchResult && (
        <div className="border-b border-[var(--border-color)] bg-emerald-50/50 p-4 dark:bg-emerald-950/20">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span className="font-bold text-[var(--text-primary)]">
                {batchResult.message}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setBatchResult(null)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-slate-200/70 dark:hover:bg-slate-800"
            >
              <X className="h-3.5 w-3.5" />
              Tutup
            </button>
          </div>

          {batchResult.results.length > 0 && (
            <div className="mt-2.5 max-h-56 overflow-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
              <table className="w-full text-left text-[11px]">
                <thead className="sticky top-0 border-b border-[var(--border-color)] bg-[var(--bg-page)] uppercase text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3 py-1.5">User</th>
                    <th className="px-3 py-1.5">Hasil</th>
                    <th className="px-3 py-1.5">Keterangan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {batchResult.results.map((r, i) => (
                    <tr key={`${r.rowNo}-${r.username}-${i}`}>
                      <td className="whitespace-nowrap px-3 py-1.5 font-mono font-semibold text-[var(--brand-primary)]">
                        @{r.username}
                      </td>
                      <td className="whitespace-nowrap px-3 py-1.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                            r.status === 'created'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : r.status === 'updated'
                              ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                              : r.status === 'failed'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                              : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                          )}
                        >
                          {r.status === 'created'
                            ? 'Dibuat'
                            : r.status === 'updated'
                            ? 'Diperbarui'
                            : r.status === 'failed'
                            ? 'Gagal'
                            : 'Dilewati'}
                        </span>
                      </td>
                      <td className="px-3 py-1.5 text-[var(--text-secondary)]">
                        {r.message}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Mobile Cards */}
      <div className="divide-y divide-[var(--border-color)] md:hidden">
        {isLoading ? (
          <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
            Memuat daftar user...
          </p>
        ) : filteredUsers.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
            Belum ada user terdaftar. Klik <strong>Upload Batch User</strong>{' '}
            atau <strong>Tambah User</strong> untuk membuat akun.
          </p>
        ) : (
          usersPagination.paginatedItems.map((u) => {
            const meta = ROLE_META[u.role] ?? ROLE_META.canvasser;
            const RoleIcon = meta.icon;
            const isSelf = currentUserId === u.id;
            const empMatch = matchedEmployeeByUserId.get(u.id);
            return (
              <div key={`m-u-${u.id}`} className="space-y-2 p-4 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-bold text-[var(--text-primary)]">
                        {u.fullName || '-'}
                      </p>
                      {isSelf && (
                        <span className="rounded-full bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-primary)]">
                          Anda
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-[var(--brand-primary)]">
                      {u.username ? `@${u.username}` : '(Belum ada username)'}
                    </p>
                    <p className="truncate text-[10px] text-[var(--text-muted)]">
                      {u.email || '-'}
                    </p>
                  </div>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                      meta.cls
                    )}
                  >
                    <RoleIcon className="h-3 w-3" />
                    {meta.label}
                  </span>
                </div>

                {(u.spvName || u.canvasserName || empMatch) && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-[var(--bg-page)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
                    {(u.spvName || u.canvasserName) && (
                      <span>
                        {u.role === 'supervisor'
                          ? `Auto-Filter SPV: ${u.spvName}`
                          : `Canvasser: ${u.canvasserName}`}
                      </span>
                    )}
                    {empMatch && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                        <Link2 className="h-2.5 w-2.5" />
                        Match Karyawan{' '}
                        {empMatch.employee.employeeCode
                          ? `(${empMatch.employee.employeeCode})`
                          : ''}
                      </span>
                    )}
                  </div>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => openEditModal(u)}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 text-xs font-semibold text-[var(--text-primary)]"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit User / Password</span>
                  </button>
                  {!isSelf && (
                    <button
                      type="button"
                      disabled={deleteMutation.isPending}
                      onClick={() => handleDelete(u)}
                      className="rounded-xl border border-rose-200 bg-rose-50/70 p-2 text-rose-600 dark:border-rose-900 dark:bg-rose-950/40"
                      title="Hapus User"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
              <th className="px-4 py-2.5">Username</th>
              <th className="px-3 py-2.5">Nama Lengkap</th>
              <th className="px-3 py-2.5">Email Login</th>
              <th className="px-3 py-2.5">Role</th>
              <th className="px-3 py-2.5">Tautan &amp; Match Karyawan</th>
              <th className="px-4 py-2.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-color)]">
            {isLoading ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-8 text-center text-[var(--text-muted)]"
                >
                  Memuat daftar user...
                </td>
              </tr>
            ) : filteredUsers.length === 0 ? (
              <tr>
                <td
                  colSpan={6}
                  className="px-4 py-8 text-center text-[var(--text-muted)]"
                >
                  Belum ada user terdaftar. Klik{' '}
                  <strong>Upload Batch User</strong> atau{' '}
                  <strong>Tambah User</strong> untuk membuat akun.
                </td>
              </tr>
            ) : (
              usersPagination.paginatedItems.map((u) => {
                const meta = ROLE_META[u.role] ?? ROLE_META.canvasser;
                const RoleIcon = meta.icon;
                const isSelf = currentUserId === u.id;
                const empMatch = matchedEmployeeByUserId.get(u.id);
                return (
                  <tr
                    key={u.id}
                    className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-3 font-mono font-semibold text-[var(--brand-primary)]">
                      {u.username ? (
                        <span className="inline-flex items-center gap-1">
                          <AtSign className="h-3 w-3 opacity-60" />
                          {u.username}
                        </span>
                      ) : (
                        <span className="font-sans text-[11px] italic text-[var(--text-muted)]">
                          Belum diset
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-semibold text-[var(--text-primary)]">
                      {u.fullName || '-'}{' '}
                      {isSelf && (
                        <span className="ml-1 rounded-full bg-[var(--brand-primary)]/10 px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-primary)]">
                          Anda
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      {u.email || '-'}
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                          meta.cls
                        )}
                      >
                        <RoleIcon className="h-3 w-3" />
                        {meta.label}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-[var(--text-secondary)]">
                      <div className="flex flex-col gap-1">
                        <span>
                          {u.role === 'supervisor'
                            ? u.spvName || '-'
                            : u.role === 'canvasser'
                            ? u.canvasserName || '-'
                            : u.role === 'guest'
                            ? 'Read-Only (Semua Data & Bukti)'
                            : 'Akses Semua Data'}
                        </span>
                        {empMatch ? (
                          <span
                            className="inline-flex w-fit items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                            title={`Cocok dengan Database Karyawan: ${empMatch.employee.fullName} (${empMatch.employee.position}${
                              empMatch.employee.spvName
                                ? ` • SPV: ${empMatch.employee.spvName}`
                                : ''
                            })`}
                          >
                            <IdCard className="h-3 w-3" />
                            <span>
                              Match:{' '}
                              {empMatch.employee.employeeCode ||
                                empMatch.employee.position}
                              {empMatch.employee.spvName
                                ? ` • SPV ${empMatch.employee.spvName}`
                                : ''}
                            </span>
                          </span>
                        ) : (
                          employees.length > 0 &&
                          u.role !== 'admin' &&
                          u.role !== 'guest' && (
                            <span className="text-[10px] italic text-[var(--text-muted)]">
                              Belum match Database Karyawan
                            </span>
                          )
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1 text-[11px] font-semibold text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                          title="Edit User & Password"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                          <span>Edit</span>
                        </button>
                        {!isSelf && (
                          <button
                            type="button"
                            disabled={deleteMutation.isPending}
                            onClick={() => handleDelete(u)}
                            className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                            title="Hapus User"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <PaginationBar
        currentPage={usersPagination.currentPage}
        totalPages={usersPagination.totalPages}
        totalItems={usersPagination.totalItems}
        pageSize={usersPagination.pageSize}
        onPageChange={usersPagination.setPage}
        onPageSizeChange={usersPagination.setPageSize}
        onRefresh={() => void refetch()}
        isRefreshing={isFetching}
      />

      {/* Modal Tambah / Edit User */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingUser
            ? `Edit User (${editingUser.username ? `@${editingUser.username}` : editingUser.fullName || editingUser.email})`
            : 'Buat Akun User Baru'
        }
        subtitle={
          editingUser
            ? 'Ubah username, nama, email, role, tautan SPV/Canvasser, atau reset password user'
            : 'Akun langsung aktif — user dapat login memakai Username & Password ini'
        }
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="admin-user-form"
              disabled={createMutation.isPending || updateMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
            >
              {editingUser ? (
                <Save className="h-4 w-4" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              <span>
                {createMutation.isPending || updateMutation.isPending
                  ? 'Menyimpan...'
                  : editingUser
                  ? 'Simpan Perubahan'
                  : 'Buat Akun'}
              </span>
            </button>
          </div>
        }
      >
        <form
          id="admin-user-form"
          onSubmit={handleSubmit}
          className="space-y-3.5"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                Username Login{' '}
                {!editingUser && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                required={!editingUser}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Contoh: SF-26116243, FL-26116248, army"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                Nama Lengkap <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Contoh: Army Ismawati"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          {modalEmployeeMatch && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50/80 px-3 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                <span>
                  Cocok dengan Karyawan:{' '}
                  <strong>{modalEmployeeMatch.employee.fullName}</strong> (
                  {modalEmployeeMatch.employee.position}
                  {modalEmployeeMatch.employee.employeeCode
                    ? ` • ${modalEmployeeMatch.employee.employeeCode}`
                    : ''}
                  )
                </span>
              </div>
              <button
                type="button"
                onClick={applyEmployeeMatchToForm}
                className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[10px] font-semibold text-white transition hover:bg-emerald-700"
              >
                Isi Otomatis
              </button>
            </div>
          )}

          {!editingUser ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                  Password <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-3 pr-9 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                    title={showPassword ? 'Sembunyikan password' : 'Lihat password'}
                  >
                    {showPassword ? (
                      <EyeOff className="h-3.5 w-3.5" />
                    ) : (
                      <Eye className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  Email (Opsional)
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={
                    previewCleanUsername
                      ? `${previewCleanUsername}@ppu.id (otomatis)`
                      : 'Otomatis username@ppu.id'
                  }
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Email Login
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="email@ppu.id"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
              Role Akses
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as AdminUserItem['role'])}
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="supervisor">
                SPV (Supervisor — Cek &amp; Upload Resi Payment)
              </option>
              <option value="canvasser">
                Canvasser (User — Cek &amp; Upload Resi Payment)
              </option>
              <option value="guest">
                Guest (Read-Only — Lihat Semua Data &amp; Bukti Payment)
              </option>
              <option value="admin">
                Admin (Akses Penuh + Halaman /admin)
              </option>
            </select>
          </div>

          {role === 'supervisor' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Tautkan ke Nama SPV (Auto-Filter di Halaman Payment)
              </label>
              <input
                type="text"
                list="admin-user-spv-list"
                value={spvName}
                onChange={(e) => setSpvName(e.target.value)}
                placeholder="Pilih atau ketik persis nama SPV di Excel (misal: ARMY ISMAWATI)"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              <datalist id="admin-user-spv-list">
                {spvOptions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          )}

          {role === 'canvasser' && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Tautkan ke Nama Canvasser (Auto-Filter di Halaman Payment)
              </label>
              <input
                type="text"
                list="admin-user-cvs-list"
                value={canvasserName}
                onChange={(e) => setCanvasserName(e.target.value)}
                placeholder="Pilih atau ketik nama Canvasser di Excel"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              <datalist id="admin-user-cvs-list">
                {canvasserOptions.map((c) => (
                  <option key={c} value={c} />
                ))}
              </datalist>
            </div>
          )}

          {/* Seksi Ubah Password saat Edit User */}
          {editingUser && (
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3.5">
              <div className="mb-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <KeyRound className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Ubah Password (Opsional)
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--brand-primary)]"
                >
                  {showPassword ? (
                    <>
                      <EyeOff className="h-3 w-3" />
                      <span>Sembunyikan</span>
                    </>
                  ) : (
                    <>
                      <Eye className="h-3 w-3" />
                      <span>Tampilkan</span>
                    </>
                  )}
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                    Password Baru
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    minLength={password ? 8 : undefined}
                    autoComplete="new-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimal 8 karakter"
                    className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]">
                    Konfirmasi Password Baru
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required={password.length > 0}
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password baru"
                    className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                  />
                </div>
              </div>

              <p className="mt-2 text-[10px] text-[var(--text-muted)]">
                Kosongkan kedua kolom ini jika hanya ingin mengubah username,
                nama, email, atau role tanpa mengganti password.
              </p>
            </div>
          )}
        </form>
      </Modal>
    </section>
  );
}
