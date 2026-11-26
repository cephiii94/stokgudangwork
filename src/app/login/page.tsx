'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Mail, ArrowRight, ShieldCheck } from 'lucide-react';
import { getSupabaseBrowserClient } from '@/lib/supabase/client';
import { useToast } from '@/components/providers';

export default function LoginPage() {
  const router = useRouter();
  const { showToast } = useToast();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);

  const supabaseConfigured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      showToast(
        'Supabase belum dikonfigurasi di .env.local. Masuk lewat Mode Bridge.',
        'warning'
      );
      return;
    }

    setLoading(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });
      if (error) throw error;
      showToast('Login berhasil!', 'success');
      router.push('/');
      router.refresh();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Email atau password salah.',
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
            Masuk dengan akun Admin atau Canvasser Anda
          </p>
        </div>

        {!supabaseConfigured && (
          <div className="mb-5 rounded-xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
            <p className="font-semibold">Mode Bridge Aktif</p>
            <p className="mt-1 leading-relaxed">
              Environment Supabase belum diisi di <code>.env.local</code>. Anda
              bisa langsung mengakses dashboard melalui tombol di bawah.
            </p>
            <Link
              href="/"
              className="mt-2.5 inline-flex items-center gap-1.5 font-semibold text-amber-800 underline dark:text-amber-300"
            >
              <span>Buka Dashboard Mode Bridge</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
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
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading || !supabaseConfigured}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] py-2.5 text-sm font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>{loading ? 'Memverifikasi...' : 'Masuk'}</span>
          </button>
        </form>
      </div>
    </div>
  );
}
