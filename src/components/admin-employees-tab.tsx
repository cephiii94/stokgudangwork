'use client';

import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  AtSign,
  Briefcase,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  IdCard,
  Loader2,
  Pencil,
  Phone,
  Plus,
  Save,
  Search,
  Trash2,
  UploadCloud,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useConfirm, useToast } from '@/components/providers';
import { usePagination } from '@/hooks/use-pagination';
import {
  useDeleteEmployee,
  useEmployees,
  useImportEmployees,
  useSaveEmployee,
} from '@/hooks/use-employees';
import { useAdminUsers } from '@/hooks/use-auth-status';
import { normalizeAccountUsername } from '@/lib/employee-user-match';
import {
  downloadEmployeeExcelTemplate,
  exportEmployeesToExcel,
  parseEmployeeExcelFile,
} from '@/lib/excel';
import { cn, formatNumber } from '@/lib/utils';
import type {
  EmployeeImportItem,
  EmployeeRecord,
  EmployeeStatus,
  SyncMode,
} from '@/types/stock';

interface AdminEmployeesTabProps {
  paymentSpvOptions: string[];
}

const POSITION_PRESETS = [
  'Canvasser',
  'Promotor',
  'Supervisor',
  'Admin',
  'Gudang',
  'Lainnya',
] as const;

function getPositionBadgeCls(position: string): string {
  const lower = position.toLowerCase();
  if (lower.includes('supervisor') || lower === 'spv') {
    return 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300';
  }
  if (lower.includes('promotor') || lower.includes('promoter')) {
    return 'bg-violet-100 text-violet-700 dark:bg-violet-900/40 dark:text-violet-300';
  }
  if (lower.includes('admin')) {
    return 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300';
  }
  if (lower.includes('gudang')) {
    return 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300';
  }
  return 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300';
}

export function AdminEmployeesTab({
  paymentSpvOptions,
}: AdminEmployeesTabProps) {
  const { showToast } = useToast();
  const confirm = useConfirm();

  const { data, isLoading, isFetching, refetch } = useEmployees(true);
  const { data: usersData } = useAdminUsers(true);
  const saveMutation = useSaveEmployee();
  const importMutation = useImportEmployees();
  const deleteMutation = useDeleteEmployee();

  const employees = useMemo(() => data?.employees ?? [], [data?.employees]);
  const existingUsernames = useMemo(() => {
    const set = new Set<string>();
    for (const u of usersData?.users ?? []) {
      const clean = normalizeAccountUsername(u.username);
      if (clean) set.add(clean);
    }
    return set;
  }, [usersData?.users]);

  const hasLinkedUserAccount = (emp: EmployeeRecord): boolean => {
    const byUser = normalizeAccountUsername(emp.username);
    if (byUser && existingUsernames.has(byUser)) return true;
    const byCode = normalizeAccountUsername(emp.employeeCode);
    if (byCode && existingUsernames.has(byCode)) return true;
    return false;
  };

  // Filter state
  const [search, setSearch] = useState('');
  const [positionFilter, setPositionFilter] = useState('All');
  const [spvFilter, setSpvFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState<'All' | EmployeeStatus>('All');

  // Form Modal state (Tambah / Edit 1 Karyawan)
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] =
    useState<EmployeeRecord | null>(null);
  const [employeeCode, setEmployeeCode] = useState('');
  const [fullName, setFullName] = useState('');
  const [position, setPosition] = useState('Canvasser');
  const [spvName, setSpvName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [status, setStatus] = useState<EmployeeStatus>('aktif');
  const [joinDate, setJoinDate] = useState('');
  const [notes, setNotes] = useState('');

  // Staging state untuk Import Excel Karyawan
  const [parsingFile, setParsingFile] = useState(false);
  const [stagedFileName, setStagedFileName] = useState('');
  const [stagedFileSize, setStagedFileSize] = useState(0);
  const [stagedRows, setStagedRows] = useState<EmployeeImportItem[] | null>(
    null
  );
  const [stagedWarnings, setStagedWarnings] = useState<string[]>([]);
  const [importMode, setImportMode] = useState<SyncMode>('upsert');

  const spvOptions = useMemo(() => {
    const map = new Map<string, string>();
    const addSpv = (raw: string | undefined) => {
      const clean = (raw ?? '').replace(/\s+/g, ' ').trim();
      if (!clean) return;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    };
    for (const s of paymentSpvOptions) addSpv(s);
    for (const e of employees) {
      addSpv(e.spvName);
      if (e.position.toLowerCase().includes('supervisor')) {
        addSpv(e.fullName);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [paymentSpvOptions, employees]);

  const positionOptions = useMemo(() => {
    const set = new Set<string>(POSITION_PRESETS);
    for (const e of employees) {
      if (e.position) set.add(e.position);
    }
    return Array.from(set);
  }, [employees]);

  const stats = useMemo(() => {
    let aktif = 0;
    let nonaktif = 0;
    let canvasser = 0;
    let promotor = 0;
    let supervisor = 0;
    for (const e of employees) {
      if (e.status === 'aktif') aktif++;
      else nonaktif++;
      const pos = e.position.toLowerCase();
      if (pos.includes('promotor') || pos.includes('promoter')) promotor++;
      else if (pos.includes('canvasser')) canvasser++;
      else if (pos.includes('supervisor') || pos === 'spv') supervisor++;
    }
    return {
      total: employees.length,
      aktif,
      nonaktif,
      canvasser,
      promotor,
      supervisor,
    };
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees.filter((e) => {
      if (statusFilter !== 'All' && e.status !== statusFilter) return false;
      if (
        positionFilter !== 'All' &&
        e.position.toLowerCase() !== positionFilter.toLowerCase()
      ) {
        return false;
      }
      if (
        spvFilter !== 'All' &&
        e.spvName.toLowerCase() !== spvFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.employeeCode.toLowerCase().includes(q) ||
        e.position.toLowerCase().includes(q) ||
        e.spvName.toLowerCase().includes(q) ||
        e.phone.toLowerCase().includes(q) ||
        e.username.toLowerCase().includes(q) ||
        e.notes.toLowerCase().includes(q)
      );
    });
  }, [employees, search, positionFilter, spvFilter, statusFilter]);

  const pagination = usePagination(filteredEmployees, {
    resetKey: `${search}|${positionFilter}|${spvFilter}|${statusFilter}`,
  });

  const openCreateModal = () => {
    setEditingEmployee(null);
    setEmployeeCode('');
    setFullName('');
    setPosition('Canvasser');
    setSpvName(spvOptions[0] ?? '');
    setPhone('');
    setUsername('');
    setStatus('aktif');
    setJoinDate('');
    setNotes('');
    setModalOpen(true);
  };

  const openEditModal = (emp: EmployeeRecord) => {
    setEditingEmployee(emp);
    setEmployeeCode(emp.employeeCode || '');
    setFullName(emp.fullName || '');
    setPosition(emp.position || 'Canvasser');
    setSpvName(emp.spvName || '');
    setPhone(emp.phone || '');
    setUsername(emp.username || '');
    setStatus(emp.status);
    setJoinDate(emp.joinDate || '');
    setNotes(emp.notes || '');
    setModalOpen(true);
  };

  const handleSaveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fullName.trim()) {
      showToast('Nama Karyawan wajib diisi.', 'warning');
      return;
    }

    try {
      const res = await saveMutation.mutateAsync({
        id: editingEmployee?.id,
        employeeCode: employeeCode.trim(),
        fullName: fullName.trim(),
        position: position.trim() || 'Canvasser',
        spvName: spvName.trim(),
        phone: phone.trim(),
        username: normalizeAccountUsername(username),
        status,
        joinDate: joinDate.trim() || null,
        notes: notes.trim(),
      });
      showToast(res.message, 'success');
      setModalOpen(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan data karyawan.',
        'error'
      );
    }
  };

  const handleDelete = async (emp: EmployeeRecord) => {
    const ok = await confirm({
      title: 'Hapus Data Karyawan?',
      description: `Data karyawan "${emp.fullName}"${
        emp.employeeCode ? ` (${emp.employeeCode})` : ''
      } akan dihapus dari Database Karyawan.`,
      details:
        'Riwayat payment dan akun login tidak akan ikut terhapus, namun nama karyawan ini tidak lagi muncul dari master Database Karyawan.',
      confirmLabel: 'Ya, Hapus Karyawan',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteMutation.mutateAsync(emp.id);
      showToast(`Karyawan "${emp.fullName}" berhasil dihapus.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus karyawan.',
        'error'
      );
    }
  };

  const handleDownloadTemplate = () => {
    downloadEmployeeExcelTemplate();
    showToast(
      'Template "template-database-karyawan-ppu.xlsx" berhasil diunduh (berisi contoh data & sheet Panduan Pengisian).',
      'success'
    );
  };

  const handleExportExcel = () => {
    exportEmployeesToExcel(filteredEmployees);
    showToast(
      `Export Excel Database Karyawan berhasil (${formatNumber(
        filteredEmployees.length
      )} data).`,
      'success'
    );
  };

  const handleImportFileSelect = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsingFile(true);
    try {
      const parsed = await parseEmployeeExcelFile(file);
      if (parsed.employees.length === 0) {
        showToast(
          'Tidak ditemukan baris karyawan valid pada file Excel. Gunakan template resmi agar kolom sesuai.',
          'warning'
        );
        return;
      }
      setStagedFileName(file.name);
      setStagedFileSize(file.size);
      setStagedRows(parsed.employees);
      setStagedWarnings(parsed.warnings);
      setImportMode('upsert');
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal membaca file Excel karyawan.',
        'error'
      );
    } finally {
      setParsingFile(false);
    }
  };

  const handleConfirmImport = async () => {
    if (!stagedRows || stagedRows.length === 0) return;

    if (importMode === 'replace' && employees.length > 0) {
      const ok = await confirm({
        title: 'Ganti Seluruh Database Karyawan?',
        description: `Mode "Ganti Semua" akan menghapus ${employees.length} data karyawan lama dan menggantinya dengan ${stagedRows.length} data dari file "${stagedFileName}".`,
        confirmLabel: 'Ya, Ganti Semua',
        cancelLabel: 'Batal',
        variant: 'danger',
      });
      if (!ok) return;
    }

    try {
      const res = await importMutation.mutateAsync({
        employees: stagedRows,
        mode: importMode,
        fileName: stagedFileName,
        fileSize: stagedFileSize,
      });
      showToast(res.message, 'success');
      setStagedRows(null);
      setStagedFileName('');
      setStagedFileSize(0);
      setStagedWarnings([]);
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal mengimpor database karyawan.',
        'error'
      );
    }
  };

  return (
    <section className="space-y-4">
      {/* KPI Mini Row */}
      <div className="grid grid-cols-2 gap-2.5 md:grid-cols-4 md:gap-4">
        <div className="surface-card p-3 md:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Total Karyawan</span>
            <IdCard className="h-4 w-4 text-[var(--brand-primary)]" />
          </div>
          <p className="mt-1.5 text-lg font-bold text-[var(--text-primary)] md:text-xl">
            {formatNumber(stats.total)}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
            {stats.aktif} Aktif • {stats.nonaktif} Nonaktif
          </p>
        </div>

        <div className="surface-card p-3 md:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Canvasser &amp; Promotor</span>
            <Users className="h-4 w-4 text-blue-600" />
          </div>
          <p className="mt-1.5 text-lg font-bold text-blue-600 dark:text-blue-400 md:text-xl">
            {formatNumber(stats.canvasser + stats.promotor)}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
            {stats.canvasser} Canvasser (SF-) • {stats.promotor} Promotor (FL-)
          </p>
        </div>

        <div className="surface-card p-3 md:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Supervisor (SPV)</span>
            <UserCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-1.5 text-lg font-bold text-emerald-600 dark:text-emerald-400 md:text-xl">
            {formatNumber(stats.supervisor)}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
            Pengelompokan tim per SPV
          </p>
        </div>

        <div className="surface-card p-3 md:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Penyimpanan</span>
            <Briefcase className="h-4 w-4 text-indigo-600" />
          </div>
          <p className="mt-1.5 text-sm font-bold text-[var(--text-primary)] md:text-base">
            {data?.storage === 'neon' ? 'Neon Database' : 'Fallback Lokal'}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
            Siap import &amp; export Excel (.xlsx)
          </p>
        </div>
      </div>

      {/* Main Card */}
      <div className="surface-card overflow-hidden">
        {/* Header & Action Buttons */}
        <div className="flex flex-col gap-3 border-b border-[var(--border-color)] px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)] sm:text-base">
              <IdCard className="h-4 w-4 text-[var(--brand-primary)]" />
              <span>Database Karyawan ({filteredEmployees.length})</span>
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
              Kelola master data karyawan (Canvasser, SPV, Admin, Gudang).
              Login &amp; auto-match Upload Batch User otomatis memakai{' '}
              <strong>ID Karyawan</strong> (kolom <strong>Username</strong>{' '}
              bersifat opsional dan aman dikosongkan di Excel).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50/80 px-3 py-2 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download Template (.xlsx)</span>
            </button>

            <label
              className={cn(
                'inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/10 px-3 py-2 text-xs font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary)] hover:text-white',
                parsingFile && 'pointer-events-none opacity-60'
              )}
            >
              {parsingFile ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <UploadCloud className="h-3.5 w-3.5" />
              )}
              <span>{parsingFile ? 'Membaca...' : 'Import Excel'}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                disabled={parsingFile || importMutation.isPending}
                onChange={handleImportFileSelect}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={handleExportExcel}
              disabled={employees.length === 0}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              onClick={openCreateModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)]"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Karyawan</span>
            </button>
          </div>
        </div>

        {/* Staging Preview Box untuk Import Excel Karyawan */}
        {stagedRows && (
          <div className="border-b border-[var(--border-color)] bg-emerald-50/50 p-4 dark:bg-emerald-950/20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                <span className="font-bold text-[var(--text-primary)]">
                  Preview Import Excel Karyawan: {stagedFileName} (
                  {formatNumber(stagedRows.length)} baris siap disimpan)
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setStagedRows(null);
                  setStagedFileName('');
                  setStagedWarnings([]);
                }}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600"
              >
                <X className="h-3.5 w-3.5" />
                Batal
              </button>
            </div>

            {stagedWarnings.length > 0 && (
              <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span>Catatan pembacaan file:</span>
                </div>
                <ul className="mt-1 list-disc pl-5">
                  {stagedWarnings.map((w, i) => (
                    <li key={i}>{w}</li>
                  ))}
                </ul>
              </div>
            )}

            {/* Sample 5 baris pertama */}
            <div className="mt-3 overflow-x-auto rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/70 uppercase text-[var(--text-secondary)]">
                    <th className="px-3 py-2">ID Karyawan</th>
                    <th className="px-3 py-2">Nama Karyawan</th>
                    <th className="px-3 py-2">Jabatan</th>
                    <th className="px-3 py-2">SPV</th>
                    <th className="px-3 py-2">No HP</th>
                    <th className="px-3 py-2">Username</th>
                    <th className="px-3 py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {stagedRows.slice(0, 5).map((row, idx) => (
                    <tr key={idx}>
                      <td className="px-3 py-1.5 font-mono text-[var(--brand-primary)]">
                        {row.employeeCode || '-'}
                      </td>
                      <td className="px-3 py-1.5 font-semibold text-[var(--text-primary)]">
                        {row.fullName}
                      </td>
                      <td className="px-3 py-1.5">{row.position || 'Canvasser'}</td>
                      <td className="px-3 py-1.5">{row.spvName || '-'}</td>
                      <td className="px-3 py-1.5 font-mono text-[var(--text-muted)]">
                        {row.phone || '-'}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-[var(--brand-primary)]">
                        {row.username ? `@${row.username}` : '-'}
                      </td>
                      <td className="px-3 py-1.5">
                        {row.status === 'nonaktif' ? 'Nonaktif' : 'Aktif'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {stagedRows.length > 5 && (
                <p className="border-t border-[var(--border-color)] px-3 py-1.5 text-[10px] text-[var(--text-muted)]">
                  + {formatNumber(stagedRows.length - 5)} baris karyawan lainnya
                </p>
              )}
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="flex cursor-pointer items-center gap-1.5 font-medium text-[var(--text-primary)]">
                  <input
                    type="radio"
                    name="emp-import-mode"
                    checked={importMode === 'upsert'}
                    onChange={() => setImportMode('upsert')}
                  />
                  <span>Update &amp; Tambah Baru (Upsert — Aman)</span>
                </label>
                <label className="flex cursor-pointer items-center gap-1.5 font-medium text-rose-600 dark:text-rose-400">
                  <input
                    type="radio"
                    name="emp-import-mode"
                    checked={importMode === 'replace'}
                    onChange={() => setImportMode('replace')}
                  />
                  <span>Ganti Semua Data Lama (Replace)</span>
                </label>
              </div>

              <button
                type="button"
                disabled={importMutation.isPending}
                onClick={() => void handleConfirmImport()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-700 disabled:opacity-50"
              >
                {importMutation.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="h-3.5 w-3.5" />
                )}
                <span>
                  {importMutation.isPending
                    ? 'Menyimpan...'
                    : `Simpan ${formatNumber(stagedRows.length)} Karyawan`}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Filter Toolbar */}
        <div className="flex flex-col gap-2.5 border-b border-[var(--border-color)] bg-[var(--bg-page)]/40 px-4 py-3 sm:px-5 md:flex-row md:flex-wrap md:items-center">
          <div className="relative flex-1 md:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, ID karyawan, SPV, No HP, username..."
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] py-2 pl-9 pr-8 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                aria-label="Hapus pencarian"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2 md:flex md:items-center">
            <select
              value={positionFilter}
              onChange={(e) => setPositionFilter(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua Jabatan</option>
              {positionOptions.map((pos) => (
                <option key={pos} value={pos}>
                  {pos}
                </option>
              ))}
            </select>

            <select
              value={spvFilter}
              onChange={(e) => setSpvFilter(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua SPV</option>
              {spvOptions.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as 'All' | EmployeeStatus)
              }
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua Status</option>
              <option value="aktif">Aktif</option>
              <option value="nonaktif">Nonaktif</option>
            </select>
          </div>
        </div>

        {/* Mobile Card List (< md) */}
        <div className="divide-y divide-[var(--border-color)] md:hidden">
          {isLoading ? (
            <p className="px-4 py-10 text-center text-xs text-[var(--text-muted)]">
              Memuat database karyawan...
            </p>
          ) : filteredEmployees.length === 0 ? (
            <div className="space-y-3 px-4 py-10 text-center text-xs text-[var(--text-muted)]">
              <p>
                {employees.length === 0
                  ? 'Database Karyawan masih kosong. Download contoh template Excel untuk diisi massal atau tambah manual.'
                  : 'Tidak ada karyawan yang cocok dengan filter.'}
              </p>
              {employees.length === 0 && (
                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Download Contoh Template</span>
                  </button>
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-xs font-semibold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Tambah Manual</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            pagination.paginatedItems.map((emp, idx) => (
              <div key={emp.id} className="space-y-2 p-3.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span className="rounded-md bg-[var(--bg-page)] px-2 py-0.5 font-mono text-[11px] font-bold text-[var(--text-secondary)]">
                      #{pagination.startIndex + idx + 1}
                    </span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        getPositionBadgeCls(emp.position)
                      )}
                    >
                      {emp.position}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                      emp.status === 'aktif'
                        ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                    )}
                  >
                    {emp.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                  </span>
                </div>

                <div>
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {emp.fullName}
                  </p>
                  {emp.employeeCode && (
                    <p className="font-mono text-[11px] font-semibold text-[var(--brand-primary)]">
                      {emp.employeeCode}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[var(--text-secondary)]">
                  {emp.spvName && (
                    <span className="inline-flex items-center gap-1">
                      <UserCheck className="h-3 w-3 text-[var(--brand-primary)]" />
                      SPV: {emp.spvName}
                    </span>
                  )}
                  {emp.username && (
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--brand-primary)]">
                      <AtSign className="h-3 w-3 opacity-75" />
                      {emp.username}
                    </span>
                  )}
                  {hasLinkedUserAccount(emp) && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                      <CheckCircle2 className="h-2.5 w-2.5" />
                      Akun Aktif
                    </span>
                  )}
                  {emp.phone && (
                    <span className="inline-flex items-center gap-1 font-mono">
                      <Phone className="h-3 w-3 text-[var(--text-muted)]" />
                      {emp.phone}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 border-t border-[var(--border-color)] pt-2">
                  <button
                    type="button"
                    onClick={() => openEditModal(emp)}
                    className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]"
                  >
                    <Pencil className="h-3 w-3" />
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={deleteMutation.isPending}
                    onClick={() => void handleDelete(emp)}
                    className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1.5 text-[11px] font-semibold text-rose-600 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                    Hapus
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        {/* Desktop Table (>= md) */}
        <div className="hidden overflow-x-auto md:block">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                <th className="px-4 py-2.5">No</th>
                <th className="px-3 py-2.5">ID Karyawan</th>
                <th className="px-3 py-2.5">Nama Karyawan</th>
                <th className="px-3 py-2.5">Jabatan</th>
                <th className="px-3 py-2.5">SPV</th>
                <th className="px-3 py-2.5">No HP</th>
                <th className="px-3 py-2.5">Username</th>
                <th className="px-3 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-10 text-center text-[var(--text-muted)]"
                  >
                    Memuat database karyawan...
                  </td>
                </tr>
              ) : filteredEmployees.length === 0 ? (
                <tr>
                  <td
                    colSpan={9}
                    className="px-4 py-10 text-center text-[var(--text-muted)]"
                  >
                    <div className="space-y-3">
                      <p>
                        {employees.length === 0
                          ? 'Database Karyawan masih kosong. Unduh contoh template Excel (.xlsx) untuk diisi lalu import kembali, atau tambah karyawan secara manual.'
                          : 'Tidak ada data karyawan yang sesuai filter.'}
                      </p>
                      {employees.length === 0 && (
                        <div className="flex items-center justify-center gap-2">
                          <button
                            type="button"
                            onClick={handleDownloadTemplate}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3.5 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                          >
                            <Download className="h-3.5 w-3.5" />
                            <span>Download Contoh Template (.xlsx)</span>
                          </button>
                          <button
                            type="button"
                            onClick={openCreateModal}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-dark)]"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Tambah Karyawan</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                pagination.paginatedItems.map((emp, idx) => (
                  <tr
                    key={emp.id}
                    className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                  >
                    <td className="px-4 py-2.5 text-[var(--text-muted)]">
                      {pagination.startIndex + idx + 1}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-semibold text-[var(--brand-primary)]">
                      {emp.employeeCode || '-'}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-semibold text-[var(--text-primary)]">
                        {emp.fullName}
                      </p>
                      {emp.notes && (
                        <p className="max-w-[240px] truncate text-[10px] text-[var(--text-muted)]">
                          {emp.notes}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                          getPositionBadgeCls(emp.position)
                        )}
                      >
                        {emp.position}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-medium text-[var(--text-secondary)]">
                      {emp.spvName || '-'}
                    </td>
                    <td className="px-3 py-2.5">
                      <p className="font-mono text-[11px] text-[var(--text-primary)]">
                        {emp.phone || '-'}
                      </p>
                      {emp.joinDate && (
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Masuk: {emp.joinDate}
                        </p>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      {emp.username ? (
                        <div className="flex flex-col gap-0.5">
                          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[var(--brand-primary)]">
                            <AtSign className="h-3 w-3 opacity-65" />
                            {emp.username}
                          </span>
                          {hasLinkedUserAccount(emp) && (
                            <span className="inline-flex w-fit items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                              <CheckCircle2 className="h-2.5 w-2.5" />
                              Match User
                            </span>
                          )}
                        </div>
                      ) : hasLinkedUserAccount(emp) ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          <CheckCircle2 className="h-2.5 w-2.5" />
                          Match ID
                        </span>
                      ) : (
                        <span className="text-[11px] italic text-[var(--text-muted)]">
                          -
                        </span>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-2.5">
                      <span
                        className={cn(
                          'inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                          emp.status === 'aktif'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400'
                        )}
                      >
                        {emp.status === 'aktif' ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(emp)}
                          className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-slate-100 hover:text-[var(--brand-primary)] dark:hover:bg-slate-800"
                          title="Edit Karyawan"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={deleteMutation.isPending}
                          onClick={() => void handleDelete(emp)}
                          className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                          title="Hapus Karyawan"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          totalItems={pagination.totalItems}
          pageSize={pagination.pageSize}
          onPageChange={pagination.setPage}
          onPageSizeChange={pagination.setPageSize}
          onRefresh={() => void refetch()}
          isRefreshing={isFetching}
        />
      </div>

      {/* Modal Tambah / Edit Karyawan */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingEmployee
            ? `Edit Karyawan — ${editingEmployee.fullName}`
            : 'Tambah Karyawan Baru'
        }
        subtitle="Canvasser berstatus Aktif otomatis muncul pada dropdown Upload Bukti Payment"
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
              form="employee-form"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>
                {saveMutation.isPending
                  ? 'Menyimpan...'
                  : editingEmployee
                  ? 'Simpan Perubahan'
                  : 'Simpan Karyawan'}
              </span>
            </button>
          </div>
        }
      >
        <form
          id="employee-form"
          onSubmit={handleSaveSubmit}
          className="space-y-3.5"
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                ID Karyawan (SF- Canvasser / FL- Promotor)
              </label>
              <input
                type="text"
                value={employeeCode}
                onChange={(e) => {
                  const next = e.target.value;
                  setEmployeeCode(next);
                  if (!editingEmployee) {
                    if (/^fl[-_]/i.test(next.trim()) && position === 'Canvasser') {
                      setPosition('Promotor');
                    } else if (
                      /^sf[-_]/i.test(next.trim()) &&
                      position === 'Promotor'
                    ) {
                      setPosition('Canvasser');
                    }
                  }
                }}
                placeholder="Contoh: SF-26116243 / FL-26116248"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Nama Karyawan <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Nama lengkap sesuai data Excel"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Jabatan
              </label>
              <input
                type="text"
                list="employee-position-datalist"
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                placeholder="Canvasser / Promotor / Supervisor / Gudang"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              <datalist id="employee-position-datalist">
                {POSITION_PRESETS.map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                SPV (Atasan)
              </label>
              <input
                type="text"
                list="employee-spv-datalist"
                value={spvName}
                onChange={(e) => setSpvName(e.target.value)}
                placeholder="Contoh: ARMY ISMAWATI"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              <datalist id="employee-spv-datalist">
                {spvOptions.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                No. HP / WA
              </label>
              <input
                type="text"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0812..."
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Username (Opsional)
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Boleh kosong (pakai ID)"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as EmployeeStatus)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              >
                <option value="aktif">Aktif</option>
                <option value="nonaktif">Nonaktif</option>
              </select>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Tanggal Masuk (Opsional)
              </label>
              <input
                type="date"
                value={joinDate}
                onChange={(e) => setJoinDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Catatan (Opsional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Catatan tambahan..."
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>
        </form>
      </Modal>
    </section>
  );
}
