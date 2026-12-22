'use client';

import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Lock,
  ArrowRight,
  ShieldCheck,
  User,
  UserPlus,
  AtSign,
  Eye,
  ReceiptText,
  Palette,
} from 'lucide-react';
import { authClient } from '@/lib/auth/client';
import { useToast } from '@/components/providers';
import { BackgroundStudioModal } from '@/components/background-studio-modal';

interface AuthStatusResponse {
  authConfigured: boolean;
  databaseConfigured: boolean;
  storageConfigured: boolean;
  hasUsers?: boolean;
  isGuest?: boolean;
  user: { id: string; name: string; email: string } | null;
}

function resolveSafeNextPath(): string {
  if (typeof window === 'undefined') return '/';
  const rawNext = new URLSearchParams(window.location.search).get('next') || '';
  if (rawNext.startsWith('/') && !rawNext.startsWith('//')) {
    return rawNext;
  }
  return '/';
}

function resolveGuestTargetPath(): string {
  const nextPath = resolveSafeNextPath();
  if (
    nextPath.startsWith('/api/payments/resi/') ||
    (nextPath !== '/' && !nextPath.startsWith('/admin'))
  ) {
    return nextPath;
  }
  return '/payment';
}

function subscribeNoop() {
  return () => {};
}

function getClientResiNextTarget(): boolean {
  return resolveSafeNextPath().startsWith('/api/payments/resi/');
}

function getServerResiNextTarget(): boolean {
  return false;
}

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [guestLoading, setGuestLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [authConfigured, setAuthConfigured] = useState(false);
  const [allowInitialSignup, setAllowInitialSignup] = useState(false);
  const [bgStudioOpen, setBgStudioOpen] = useState(false);
  const isResiNextTarget = useSyncExternalStore(
    subscribeNoop,
    getClientResiNextTarget,
    getServerResiNextTarget
  );

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', { cache: 'no-store' })
      .then((res) => res.json() as Promise<AuthStatusResponse>)
      .then((json) => {
        if (!active) return;
        setAuthConfigured(Boolean(json.authConfigured));
        setAllowInitialSignup(json.hasUsers === false);
        if (json.user) {
          const nextPath = resolveSafeNextPath();
          if (nextPath.startsWith('/api/')) {
            window.location.assign(nextPath);
          } else {
            router.replace(nextPath);
          }
        }
      })
      .catch(() => {
        if (active) setAuthConfigured(false);
      })
      .finally(() => {
        if (active) setStatusLoading(false);
      });

    return () => {
      active = false;
    };
  }, [router]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!authConfigured) {
      showToast(
        'Neon Auth belum dikonfigurasi di .env.local. Masuk lewat Mode Dev/Bridge.',
        'warning'
      );
      return;
    }

    const cleanIdentifier = identifier.trim();
    if (!cleanIdentifier) {
      showToast('ID Karyawan, username, atau email wajib diisi.', 'warning');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'register' && allowInitialSignup) {
        const registerEmail = cleanIdentifier.includes('@')
          ? cleanIdentifier.toLowerCase()
          : `${cleanIdentifier
              .toLowerCase()
              .replace(/\s+/g, '.')
              .replace(/[^a-z0-9._-]/g, '')}@ppu.id`;

        const result = await authClient.signUp.email({
          name: name.trim() || cleanIdentifier,
          email: registerEmail,
          password,
        });
        if (result.error) {
          throw new Error(result.error.message || 'Gagal mendaftarkan akun.');
        }
        showToast('Akun Admin awal berhasil dibuat & login!', 'success');
      } else {
        // Resolve ID Karyawan (misal: FL-12345) atau username (misal: admin, army) -> email untuk Neon Auth
        let resolvedEmail = cleanIdentifier.toLowerCase();
        if (!cleanIdentifier.includes('@')) {
          const resolveRes = await fetch('/api/auth/resolve-username', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ identifier: cleanIdentifier }),
          });
          const resolveJson = (await resolveRes.json()) as {
            email?: string;
            error?: string;
          };
          if (!resolveRes.ok || !resolveJson.email) {
            throw new Error(
              resolveJson.error || 'ID Karyawan atau username tidak valid.'
            );
          }
          resolvedEmail = resolveJson.email;
        }

        const result = await authClient.signIn.email({
          email: resolvedEmail,
          password,
        });
        if (result.error) {
          throw new Error(
            result.error.message ||
              'ID Karyawan / username atau password salah.'
          );
        }
        showToast('Login berhasil!', 'success');
      }

      // Pastikan sisa sesi guest dibersihkan saat login dengan akun resmi
      await fetch('/api/auth/guest', { method: 'DELETE' }).catch(() => {});

      // Bersihkan seluruh cache React Query & muat ulang penuh agar user/role baru langsung aktif tanpa refresh manual
      queryClient.clear();
      window.location.assign(resolveSafeNextPath());
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Autentikasi gagal.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGuestLogin = async () => {
    setGuestLoading(true);
    try {
      const res = await fetch('/api/auth/guest', {
        method: 'POST',
        cache: 'no-store',
      });
      const json = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !json.ok) {
        throw new Error(json.error || 'Gagal mengaktifkan mode Guest.');
      }
      showToast('Masuk sebagai Guest (Read-Only).', 'success');
      queryClient.clear();
      const targetPath = resolveGuestTargetPath();
      if (targetPath.startsWith('/api/')) {
        window.location.assign(targetPath);
      } else {
        router.replace(targetPath);
        router.refresh();
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal masuk sebagai Guest.',
        'error'
      );
      setGuestLoading(false);
    }
  };

  const handleOpenDevDashboard = async () => {
    await fetch('/api/auth/guest', { method: 'DELETE' }).catch(() => {});
    queryClient.clear();
    router.replace('/');
    router.refresh();
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center p-4 pt-16 sm:pt-4">
      <button
        type="button"
        onClick={() => setBgStudioOpen(true)}
        className="glass-pill fixed right-4 top-4 z-20 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary)]"
        title="Ganti latar belakang"
      >
        <Palette className="h-3.5 w-3.5" />
        <span>Ganti Background</span>
      </button>

      <div className="glass-shell-frame w-full max-w-md rounded-[28px] p-2.5 sm:p-3">
      <div className="surface-card w-full p-6 sm:p-7">
        <div className="mb-6 flex flex-col items-center text-center">
          <img
            src="/icon.png"
            alt="Logo STOK GUDANG PPU"
            className="mb-3 h-14 w-14 rounded-2xl object-cover shadow-sm"
          />
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            STOK GUDANG | PPU
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {mode === 'login'
              ? 'Masuk menggunakan ID Karyawan (SF- Canvasser / FL- Promotor), Username, atau Email'
              : 'Buat akun Admin pertama di sistem'}
          </p>
        </div>

        {isResiNextTarget && (
          <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-blue-200 bg-blue-50/80 p-3.5 text-xs text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
            <ReceiptText className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
            <p className="leading-relaxed">
              Anda membuka tautan <strong>bukti resi payment</strong>. Silakan
              masuk menggunakan <strong>akun Anda</strong> atau klik{' '}
              <strong>Masuk sebagai Guest</strong> di bawah untuk melihat bukti
              resi secara read-only.
            </p>
          </div>
        )}

        {!statusLoading && !authConfigured && (
          <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            <p className="font-semibold">Neon Auth Belum Dikonfigurasi</p>
            <p className="mt-1 leading-relaxed">
              Isi <code>NEON_AUTH_BASE_URL</code> &amp;{' '}
              <code>NEON_AUTH_COOKIE_SECRET</code> di <code>.env.local</code>{' '}
              untuk mengaktifkan login. Saat ini Anda dapat langsung masuk ke
              dashboard mode lokal/bridge.
            </p>
            <button
              type="button"
              onClick={handleOpenDevDashboard}
              className="mt-2.5 inline-flex items-center gap-1.5 font-semibold text-amber-800 underline dark:text-amber-300"
            >
              <span>Buka Dashboard Sekarang</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        {/* Tab Daftar hanya tampil saat sistem belum punya 1 pun user (setup awal) */}
        {allowInitialSignup && (
          <div className="mb-5 grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-1">
            <button
              type="button"
              onClick={() => setMode('login')}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'login'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => setMode('register')}
              className={`rounded-lg py-2 text-xs font-semibold transition ${
                mode === 'register'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              Setup Admin Awal
            </button>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && allowInitialSignup && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Nama Lengkap
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nama Admin PPU"
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              ID Karyawan / Username / Email
            </label>
            <div className="relative">
              <AtSign className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="Contoh: SF-12345, FL-12345, admin, army, atau email"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="password"
                autoComplete={
                  mode === 'register' ? 'new-password' : 'current-password'
                }
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || guestLoading || statusLoading || !authConfigured}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
          >
            {mode === 'register' && allowInitialSignup ? (
              <UserPlus className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            <span>
              {loading
                ? 'Memverifikasi...'
                : mode === 'register' && allowInitialSignup
                ? 'Buat Akun Admin'
                : 'Masuk'}
            </span>
          </button>

          {!allowInitialSignup && authConfigured && (
            <p className="pt-1 text-center text-[11px] text-[var(--text-muted)]">
              Belum punya akses login (ID Karyawan / username &amp; password)?
              Hubungi{' '}
              <strong className="text-[var(--text-secondary)]">Admin PPU</strong>{' '}
              untuk dibuatkan akun.
            </p>
          )}
        </form>

        {/* Tombol Guest (Read-Only) — selalu tampil di halaman login */}
        <div className="mt-5">
          <div className="mb-4 flex items-center gap-3">
            <div className="h-px flex-1 bg-[var(--border-color)]" />
            <span className="text-[11px] font-medium text-[var(--text-muted)]">
              atau
            </span>
            <div className="h-px flex-1 bg-[var(--border-color)]" />
          </div>

          <button
            type="button"
            onClick={handleGuestLogin}
            disabled={loading || guestLoading || statusLoading}
            className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/5 hover:text-[var(--brand-primary)] disabled:opacity-50"
          >
            <span className="inline-flex items-center gap-2">
              <Eye className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
              <span>
                {guestLoading
                  ? 'Membuka Mode Guest...'
                  : 'Masuk sebagai Guest'}
              </span>
            </span>
            <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              Read-Only
            </span>
          </button>

          <p className="mt-2 text-center text-[11px] leading-relaxed text-[var(--text-muted)]">
            Ingin melihat <strong>stok, rekap SO, dan bukti payment</strong>{' '}
            tanpa login? Gunakan mode Guest (Read-Only).
          </p>
        </div>
      </div>
      </div>

      <BackgroundStudioModal
        open={bgStudioOpen}
        onClose={() => setBgStudioOpen(false)}
      />
    </div>
  );
}
