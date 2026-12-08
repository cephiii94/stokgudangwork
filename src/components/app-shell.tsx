'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import {
  Home,
  PieChart,
  ClipboardList,
  RefreshCw,
  Moon,
  Sun,
  Bell,
  Info,
  Database,
  LogOut,
  LogIn,
  Mail,
  MessageCircle,
  AlertTriangle,
  Wrench,
  ReceiptText,
  ShieldCheck,
} from 'lucide-react';
import { useTheme } from '@/components/providers';
import { useStockDataset } from '@/hooks/use-stock';
import { useAuthStatus } from '@/hooks/use-auth-status';
import { Modal } from '@/components/ui/modal';
import { cn, isDateToday } from '@/lib/utils';
import { authClient } from '@/lib/auth/client';

const NAV_ITEMS = [
  { href: '/', label: 'Home', shortLabel: 'Home', icon: Home, adminOnly: false },
  {
    href: '/dashboard',
    label: 'Dashboard',
    shortLabel: 'Dash',
    icon: PieChart,
    adminOnly: false,
  },
  {
    href: '/stock-opname',
    label: 'Rekap SO',
    shortLabel: 'SO',
    icon: ClipboardList,
    adminOnly: false,
  },
  {
    href: '/payment',
    label: 'Payment & Resi',
    shortLabel: 'Pay',
    icon: ReceiptText,
    adminOnly: false,
  },
  {
    href: '/admin',
    label: 'Admin Data',
    shortLabel: 'Admin',
    icon: ShieldCheck,
    adminOnly: true,
  },
];

interface AppShellProps {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}

export function AppShell({ title, subtitle, children }: AppShellProps) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const { data, isFetching, refetch } = useStockDataset();
  const { data: authStatus } = useAuthStatus();

  const isAdminUser =
    !authStatus?.authConfigured || authStatus?.user?.role === 'admin';

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => !item.adminOnly || isAdminUser),
    [isAdminUser]
  );

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifRead, setNotifRead] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [infoTab, setInfoTab] = useState<'pengumuman' | 'aplikasi'>(
    'pengumuman'
  );

  const notifications = useMemo(() => {
    const list: string[] = [];
    const ts = data?.updateTimestamps;
    if (ts?.gudang && isDateToday(ts.gudang)) {
      list.push('Stok Gudang telah diperbarui hari ini.');
    }
    if (ts?.canvassers) {
      for (const [name, dateStr] of Object.entries(ts.canvassers)) {
        if (isDateToday(dateStr)) {
          list.push(`Stok ${name} telah diperbarui hari ini.`);
        }
      }
    }
    return list;
  }, [data?.updateTimestamps]);

  const handleSignOut = async () => {
    try {
      await authClient.signOut();
    } catch {
      // ignore if Neon Auth not configured
    }
    queryClient.clear();
    window.location.assign('/login');
  };

  const sourceBadge =
    data?.source === 'neon'
      ? {
          label: 'Neon Live',
          cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
        }
      : {
          label: 'Mode Bridge',
          cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
        };

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      {/* Mobile Top Navbar */}
      <header className="sticky top-0 z-40 flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-surface)]/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-2.5">
          <img
            src="/icon.png"
            alt="Logo"
            className="h-7 w-7 rounded-lg object-cover"
          />
          <div>
            <p className="text-sm font-bold leading-tight text-[var(--brand-primary)]">
              STOK GUDANG | PPU
            </p>
            <span
              className={cn(
                'inline-block rounded-full px-2 py-0.5 text-[10px] font-medium',
                sourceBadge.cls
              )}
            >
              {sourceBadge.label}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => refetch()}
            className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800"
            title="Muat ulang data"
          >
            <RefreshCw
              className={cn('h-4 w-4', isFetching && 'animate-spin')}
            />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Ganti tema"
          >
            {theme === 'dark' ? (
              <Sun className="h-4 w-4 text-amber-400" />
            ) : (
              <Moon className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Pusat informasi"
          >
            <Info className="h-4 w-4" />
          </button>
          {data?.authConfigured && (
            <button
              type="button"
              onClick={handleSignOut}
              className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
              aria-label="Keluar"
              title="Keluar"
            >
              <LogOut className="h-4 w-4" />
            </button>
          )}
        </div>
      </header>

      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-[var(--border-color)] bg-[var(--bg-surface)] px-5 py-6 md:flex">
        <div className="mb-8 flex items-center gap-3">
          <img
            src="/icon.png"
            alt="Logo PPU"
            className="h-9 w-9 rounded-xl object-cover shadow-xs"
          />
          <div>
            <h1 className="text-base font-bold tracking-tight text-[var(--brand-primary)]">
              STOK GUDANG
            </h1>
            <p className="text-[11px] font-medium text-[var(--text-muted)]">
              Distribusi PPU • V3
            </p>
          </div>
        </div>

        <nav className="flex-1 space-y-1.5">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/'
                ? pathname === '/'
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition',
                  active
                    ? 'bg-[var(--brand-primary)] text-white shadow-sm'
                    : 'text-[var(--text-secondary)] hover:bg-slate-100 hover:text-[var(--text-primary)] dark:hover:bg-slate-800'
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="mt-auto space-y-3 pt-4">
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)]">
              <Database className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
              <span>Sumber Data</span>
            </div>
            <span
              className={cn(
                'mt-1.5 inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold',
                sourceBadge.cls
              )}
            >
              {sourceBadge.label}
            </span>
          </div>

          <div className="flex items-center justify-between rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                {authStatus?.user?.name || 'Admin PPU'}
              </p>
              <p className="truncate text-[11px] text-[var(--text-muted)]">
                {data?.authConfigured
                  ? `${
                      authStatus?.user?.username
                        ? `@${authStatus.user.username} • `
                        : ''
                    }${authStatus?.user?.role ?? 'user'}`
                  : 'Mode Bridge'}
              </p>
            </div>
            {data?.authConfigured ? (
              <button
                type="button"
                onClick={handleSignOut}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                title="Keluar"
              >
                <LogOut className="h-4 w-4" />
              </button>
            ) : (
              <Link
                href="/login"
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-blue-50 hover:text-[var(--brand-primary)] dark:hover:bg-slate-800"
                title="Halaman Login"
              >
                <LogIn className="h-4 w-4" />
              </Link>
            )}
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <main className="min-w-0 flex-1 px-4 pb-24 pt-5 sm:px-6 md:px-8 md:pb-10 md:pt-7">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
              {title}
            </h2>
            {subtitle && (
              <p className="mt-0.5 text-xs text-[var(--text-secondary)] sm:text-sm">
                {subtitle}
              </p>
            )}
          </div>

          <div className="hidden items-center gap-2 md:flex">
            <button
              type="button"
              onClick={() => refetch()}
              className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')}
              />
              <span>Refresh</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
              aria-label="Ganti tema gelap atau terang"
            >
              {theme === 'dark' ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((prev) => !prev);
                  setNotifRead(true);
                }}
                className="relative rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                aria-label="Notifikasi"
              >
                <Bell className="h-4 w-4" />
                {notifications.length > 0 && !notifRead && (
                  <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3 shadow-xl z-50">
                  <div className="mb-2 flex items-center justify-between border-b border-[var(--border-color)] pb-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      Notifikasi Update
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)]">
                      {notifications.length} baru
                    </span>
                  </div>
                  {notifications.length > 0 ? (
                    <ul className="max-h-60 space-y-2 overflow-y-auto text-xs">
                      {notifications.map((msg, i) => (
                        <li
                          key={i}
                          className="rounded-lg bg-[var(--bg-page)] px-3 py-2 text-[var(--text-primary)]"
                        >
                          {msg}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-4 text-center text-xs text-[var(--text-muted)]">
                      Tidak ada pembaruan hari ini.
                    </p>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setInfoOpen(true)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-2 text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
              aria-label="Pusat informasi"
            >
              <Info className="h-4 w-4" />
            </button>
          </div>
        </header>

        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-color)] bg-[var(--bg-surface)]/95 backdrop-blur md:hidden">
        <div className="flex items-center justify-around">
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === '/'
                ? pathname === '/'
                : pathname.startsWith(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  'flex flex-1 flex-col items-center gap-1 py-2.5 text-[10px] font-medium transition',
                  active
                    ? 'text-[var(--brand-primary)]'
                    : 'text-[var(--text-muted)]'
                )}
              >
                <Icon className="h-5 w-5" />
                <span>{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {/* Pusat Informasi Modal */}
      <Modal
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        title="Pusat Informasi"
        size="md"
      >
        <div className="mb-4 flex gap-2 border-b border-[var(--border-color)] pb-2">
          <button
            type="button"
            onClick={() => setInfoTab('pengumuman')}
            className={cn(
              'rounded-lg px-3.5 py-1.5 text-sm font-medium transition',
              infoTab === 'pengumuman'
                ? 'bg-[var(--brand-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800'
            )}
          >
            Pengumuman
          </button>
          <button
            type="button"
            onClick={() => setInfoTab('aplikasi')}
            className={cn(
              'rounded-lg px-3.5 py-1.5 text-sm font-medium transition',
              infoTab === 'aplikasi'
                ? 'bg-[var(--brand-primary)] text-white'
                : 'text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800'
            )}
          >
            Informasi Aplikasi
          </button>
        </div>

        {infoTab === 'pengumuman' ? (
          <div className="space-y-3">
            {(data?.announcements ?? []).length > 0 ? (
              data!.announcements.map((ann) => {
                const Icon =
                  ann.tipe === 'penting'
                    ? AlertTriangle
                    : ann.tipe === 'perbaikan'
                    ? Wrench
                    : Info;
                return (
                  <div
                    key={ann.id}
                    className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-4"
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <h4 className="flex items-center gap-2 text-sm font-semibold text-[var(--text-primary)]">
                        <Icon className="h-4 w-4 text-[var(--brand-primary)]" />
                        {ann.judul}
                      </h4>
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {ann.tanggal}
                      </span>
                    </div>
                    <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                      {ann.isi}
                    </p>
                  </div>
                );
              })
            ) : (
              <p className="py-8 text-center text-sm text-[var(--text-muted)]">
                Tidak ada pengumuman saat ini.
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-4 text-sm text-[var(--text-secondary)]">
            <div>
              <h4 className="font-semibold text-[var(--text-primary)]">
                Tentang Aplikasi
              </h4>
              <p className="mt-1 leading-relaxed">
                Aplikasi STOK GUDANG | PPU dirancang untuk memantau stok gudang,
                alokasi canvasser (MSISDN/SN), dan pencatatan Stock Opname
                secara akurat dengan dukungan Excel/CSV & Google Sheets sync.
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-[var(--text-primary)]">
                Versi & Arsitektur
              </h4>
              <p className="mt-1">
                Versi 3.1.0 — Next.js App Router + TypeScript + Tailwind CSS +
                Neon PostgreSQL + Neon Auth + Object Storage cloudra.id (S3).
              </p>
            </div>
            <div>
              <h4 className="font-semibold text-[var(--text-primary)]">
                Bantuan & Laporan
              </h4>
              <div className="mt-2 flex flex-wrap gap-2">
                <a
                  href="mailto:cecephard12@gmail.com"
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
                >
                  <Mail className="h-4 w-4 text-[var(--brand-primary)]" />
                  Email Pengembang
                </a>
                <a
                  href="https://wa.me/6287777540577"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] hover:border-emerald-500"
                >
                  <MessageCircle className="h-4 w-4 text-emerald-500" />
                  WhatsApp
                </a>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
