'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Lock,
  ArrowRight,
  ShieldCheck,
  User,
  UserPlus,
  AtSign,
} from 'lucide-react';
import { authClient } from '@/lib/auth/client';
import { useToast } from '@/components/providers';

interface AuthStatusResponse {
  authConfigured: boolean;
  databaseConfigured: boolean;
  storageConfigured: boolean;
  hasUsers?: boolean;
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

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [authConfigured, setAuthConfigured] = useState(false);
  const [allowInitialSignup, setAllowInitialSignup] = useState(false);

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
      showToast('Username atau email wajib diisi.', 'warning');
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
        // Resolve username (misal: admin, army, fl-26116248) -> email untuk Neon Auth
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
            throw new Error(resolveJson.error || 'Username tidak valid.');
          }
          resolvedEmail = resolveJson.email;
        }

        const result = await authClient.signIn.email({
          email: resolvedEmail,
          password,
        });
        if (result.error) {
          throw new Error(
            result.error.message || 'Username / email atau password salah.'
          );
        }
        showToast('Login berhasil!', 'success');
      }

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

  return (
    <div className="flex min-h-screen items-center justify-center bg-[var(--bg-page)] p-4">
      <div className="surface-card w-full max-w-md p-6 sm:p-7">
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
              ? 'Masuk menggunakan Username atau Email (Admin / SPV / Canvasser)'
              : 'Buat akun Admin pertama di sistem'}
          </p>
        </div>

        {!statusLoading && !authConfigured && (
          <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            <p className="font-semibold">Neon Auth Belum Dikonfigurasi</p>
            <p className="mt-1 leading-relaxed">
              Isi <code>NEON_AUTH_BASE_URL</code> &amp;{' '}
              <code>NEON_AUTH_COOKIE_SECRET</code> di <code>.env.local</code>{' '}
              untuk mengaktifkan login. Saat ini Anda dapat langsung masuk ke
              dashboard mode lokal/bridge.
            </p>
            <Link
              href="/"
              className="mt-2.5 inline-flex items-center gap-1.5 font-semibold text-amber-800 underline dark:text-amber-300"
            >
              <span>Buka Dashboard Sekarang</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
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
              Username atau Email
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
                placeholder="Contoh: admin, army, fl-26116248, atau email"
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
            disabled={loading || statusLoading || !authConfigured}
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
              Belum punya username &amp; password? Hubungi{' '}
              <strong className="text-[var(--text-secondary)]">Admin PPU</strong>{' '}
              untuk dibuatkan akun.
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
