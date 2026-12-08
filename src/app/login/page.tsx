'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Lock,
  Mail,
  ArrowRight,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { authClient } from '@/lib/auth/client';
import { useToast } from '@/components/providers';

interface AuthStatusResponse {
  authConfigured: boolean;
  databaseConfigured: boolean;
  storageConfigured: boolean;
  user: { id: string; name: string; email: string } | null;
}

export default function LoginPage() {
  const router = useRouter();
  const { showToast } = useToast();

  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [statusLoading, setStatusLoading] = useState(true);
  const [authConfigured, setAuthConfigured] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/auth/status', { cache: 'no-store' })
      .then((res) => res.json() as Promise<AuthStatusResponse>)
      .then((json) => {
        if (!active) return;
        setAuthConfigured(Boolean(json.authConfigured));
        if (json.user) {
          router.replace('/');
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

    setLoading(true);
    try {
      if (mode === 'register') {
        const result = await authClient.signUp.email({
          name: name.trim() || email.split('@')[0],
          email: email.trim(),
          password,
        });
        if (result.error) {
          throw new Error(result.error.message || 'Gagal mendaftarkan akun.');
        }
        showToast('Akun berhasil dibuat & login!', 'success');
      } else {
        const result = await authClient.signIn.email({
          email: email.trim(),
          password,
        });
        if (result.error) {
          throw new Error(result.error.message || 'Email atau password salah.');
        }
        showToast('Login berhasil!', 'success');
      }

      router.push('/');
      router.refresh();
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
      <div className="surface-card w-full max-w-md p-7">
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
              ? 'Masuk dengan akun Neon Auth (Admin / Canvasser)'
              : 'Buat akun baru di Neon Auth'}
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
            Daftar Akun
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === 'register' && (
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
                  placeholder="Nama Admin / Canvasser"
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@ppu.id"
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
            {mode === 'register' ? (
              <UserPlus className="h-4 w-4" />
            ) : (
              <ShieldCheck className="h-4 w-4" />
            )}
            <span>
              {loading
                ? 'Memverifikasi...'
                : mode === 'register'
                ? 'Buat Akun'
                : 'Masuk'}
            </span>
          </button>
        </form>
      </div>
    </div>
  );
}
