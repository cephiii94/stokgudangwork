'use client';

import React, { useMemo, useState } from 'react';
import {
  UserPlus,
  Pencil,
  Trash2,
  ShieldCheck,
  UserCheck,
  Users,
  Search,
  AtSign,
  KeyRound,
  Eye,
  EyeOff,
  Save,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useConfirm, useToast } from '@/components/providers';
import { usePagination } from '@/hooks/use-pagination';
import {
  useAdminUsers,
  useCreateAdminUser,
  useDeleteAdminUser,
  useUpdateAdminUser,
  type AdminUserItem,
} from '@/hooks/use-auth-status';
import { cn } from '@/lib/utils';

interface AdminUsersTabProps {
  currentUserId?: string | null;
  spvOptions: string[];
  canvasserOptions: string[];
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
}: AdminUsersTabProps) {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { data, isLoading, isFetching, refetch } = useAdminUsers(true);
  const createMutation = useCreateAdminUser();
  const updateMutation = useUpdateAdminUser();
  const deleteMutation = useDeleteAdminUser();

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

  const users = useMemo(() => data?.users ?? [], [data?.users]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.username.toLowerCase().includes(q) ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.spvName.toLowerCase().includes(q) ||
        u.canvasserName.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, search]);

  const usersPagination = usePagination(filteredUsers, { resetKey: search });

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

  const previewCleanUsername = username
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '.')
    .replace(/[^a-z0-9._-]/g, '');

  return (
    <section className="surface-card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-[var(--border-color)] px-4 py-3.5 md:flex-row md:items-center md:justify-between md:px-5">
        <div>
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Kelola Akun User, SPV &amp; Canvasser ({filteredUsers.length})
          </h3>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Buat, ubah username, role, maupun reset password tim. User dapat
            login memakai <strong>Username</strong> (misal <code>army</code>,{' '}
            <code>yusuf</code>, <code>fl-26116248</code>) atau Email.
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:w-56">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari username, nama, SPV..."
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>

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

      {/* Mobile Cards */}
      <div className="divide-y divide-[var(--border-color)] md:hidden">
        {isLoading ? (
          <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
            Memuat daftar user...
          </p>
        ) : filteredUsers.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
            Belum ada user terdaftar. Klik <strong>Tambah User</strong> untuk
            membuat akun SPV / Canvasser.
          </p>
        ) : (
          usersPagination.paginatedItems.map((u) => {
            const meta = ROLE_META[u.role] ?? ROLE_META.canvasser;
            const RoleIcon = meta.icon;
            const isSelf = currentUserId === u.id;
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

                {(u.spvName || u.canvasserName) && (
                  <p className="rounded-xl bg-[var(--bg-page)] px-3 py-1.5 text-[11px] text-[var(--text-secondary)]">
                    {u.role === 'supervisor'
                      ? `Auto-Filter SPV: ${u.spvName}`
                      : `Canvasser: ${u.canvasserName}`}
                  </p>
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
              <th className="px-3 py-2.5">Tautan SPV / Canvasser</th>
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
                  Belum ada user terdaftar. Klik <strong>Tambah User</strong>{' '}
                  untuk membuat akun.
                </td>
              </tr>
            ) : (
              usersPagination.paginatedItems.map((u) => {
                const meta = ROLE_META[u.role] ?? ROLE_META.canvasser;
                const RoleIcon = meta.icon;
                const isSelf = currentUserId === u.id;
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
                      {u.role === 'supervisor'
                        ? u.spvName || '-'
                        : u.role === 'canvasser'
                        ? u.canvasserName || '-'
                        : u.role === 'guest'
                        ? 'Read-Only (Semua Data & Bukti)'
                        : 'Akses Semua Data'}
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
        <form id="admin-user-form" onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                Username Login {!editingUser && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                required={!editingUser}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Contoh: army, yusuf, fl-26116248"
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
