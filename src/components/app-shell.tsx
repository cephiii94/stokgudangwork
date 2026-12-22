'use client';

import React, {
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useIsFetching, useQueryClient } from '@tanstack/react-query';
import {
  Home,
  PieChart,
  ClipboardList,
  RefreshCw,
  Moon,
  Sun,
  Bell,
  Info,
  LogOut,
  LogIn,
  Mail,
  MessageCircle,
  AlertTriangle,
  Wrench,
  ReceiptText,
  ShieldCheck,
  PanelLeftOpen,
  PanelLeftClose,
  Eye,
  Palette,
  Sparkles,
} from 'lucide-react';
import { useBackground, useTheme } from '@/components/providers';
import { BackgroundStudioModal } from '@/components/background-studio-modal';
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

/* Desktop rail expand state (false = slim icon rail matching Bento design) */
const RAIL_STORAGE_KEY = 'desktop-rail-expanded';
const railListeners = new Set<() => void>();
let railExpandedFallback = false;

function getDesktopRailExpanded(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    const saved = window.localStorage.getItem(RAIL_STORAGE_KEY);
    if (saved === 'true') return true;
    if (saved === 'false') return false;
  } catch {
    return railExpandedFallback;
  }
  return railExpandedFallback;
}

function setDesktopRailExpanded(next: boolean) {
  railExpandedFallback = next;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RAIL_STORAGE_KEY, String(next));
    } catch {
      // ignore storage errors
    }
  }
  railListeners.forEach((listener) => listener());
}

function subscribeDesktopRail(callback: () => void) {
  railListeners.add(callback);
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === RAIL_STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    railListeners.delete(callback);
    window.removeEventListener('storage', onStorage);
  };
}

function getServerDesktopRailExpanded(): boolean {
  return false;
}

interface AppShellProps {
  title: string;
  subtitle?: string;
  compactHeader?: boolean;
  children: React.ReactNode;
}

export function AppShell({
  title,
  subtitle,
  compactHeader = false,
  children,
}: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { theme, toggleTheme } = useTheme();
  const { activePreset, settings: bgSettings } = useBackground();
  const { data: authStatus } = useAuthStatus();
  const isGuestCookie = Boolean(authStatus?.isGuest && !authStatus?.user);
  const isGuest = isGuestCookie || authStatus?.user?.role === 'guest';
  const shouldLoadStock = Boolean(
    authStatus && (!authStatus.authConfigured || authStatus.user || isGuestCookie)
  );
  const {
    data,
    isFetching: isStockFetching,
    refetch,
  } = useStockDataset(shouldLoadStock);
  const isPaymentsFetching = useIsFetching({ queryKey: ['payments'] }) > 0;
  const isOpnamesFetching = useIsFetching({ queryKey: ['stock-opnames'] }) > 0;
  const isFetching = pathname.startsWith('/payment')
    ? isPaymentsFetching || isStockFetching
    : pathname === '/'
    ? isStockFetching || isPaymentsFetching || isOpnamesFetching
    : isStockFetching;
  const isAuthConfigured = Boolean(
    authStatus?.authConfigured ?? data?.authConfigured
  );

  const isAdminUser = Boolean(
    authStatus &&
      !isGuest &&
      (!authStatus.authConfigured || authStatus.user?.role === 'admin')
  );

  const visibleNavItems = useMemo(
    () => NAV_ITEMS.filter((item) => !item.adminOnly || isAdminUser),
    [isAdminUser]
  );

  useEffect(() => {
    if (isGuest && pathname.startsWith('/admin')) {
      router.replace('/payment');
    }
  }, [isGuest, pathname, router]);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifRead, setNotifRead] = useState(false);
  const [infoOpen, setInfoOpen] = useState(false);
  const [bgStudioOpen, setBgStudioOpen] = useState(false);
  const [infoTab, setInfoTab] = useState<'pengumuman' | 'aplikasi'>(
    'pengumuman'
  );

  const railExpanded = useSyncExternalStore(
    subscribeDesktopRail,
    getDesktopRailExpanded,
    getServerDesktopRailExpanded
  );

  const toggleRail = useCallback(() => {
    setDesktopRailExpanded(!getDesktopRailExpanded());
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'b'
      ) {
        if (!window.matchMedia('(min-width: 768px)').matches) return;
        const target = event.target as HTMLElement | null;
        if (target?.isContentEditable) return;
        event.preventDefault();
        toggleRail();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [toggleRail]);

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

  const handleRefresh = () => {
    if (pathname === '/' || pathname.startsWith('/payment')) {
      void queryClient.invalidateQueries({ queryKey: ['payments'] });
    }
    if (pathname === '/' || pathname.startsWith('/stock-opname')) {
      void queryClient.invalidateQueries({ queryKey: ['stock-opnames'] });
    }
    if (pathname === '/' && isAdminUser) {
      void queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] });
    }
    void refetch();
  };

  const handleExitGuest = async () => {
    try {
      await fetch('/api/auth/guest', { method: 'DELETE' });
    } catch {
      // ignore
    }
    queryClient.clear();
    router.replace('/login');
    router.refresh();
  };

  const handleSignOut = async () => {
    try {
      await Promise.all([
        authClient.signOut(),
        fetch('/api/auth/guest', { method: 'DELETE' }),
      ]);
    } catch {
      // ignore if Neon Auth not configured
    }
    queryClient.clear();
    window.location.assign('/login');
  };

  const isNeonSource = isGuest
    ? Boolean(authStatus?.databaseConfigured)
    : data?.source === 'neon';

  const sourceBadge = isNeonSource
    ? {
        label: 'Neon Live',
        dotCls: 'bg-emerald-500',
        cls: 'bg-emerald-500/15 text-emerald-700 dark:bg-emerald-400/20 dark:text-emerald-300',
      }
    : {
        label: isGuest ? 'Mode Lokal' : 'Mode Bridge',
        dotCls: 'bg-amber-500',
        cls: 'bg-amber-500/15 text-amber-800 dark:bg-amber-400/20 dark:text-amber-300',
      };

  const userDisplayName = isGuestCookie
    ? 'Guest (Read-Only)'
    : authStatus?.user?.name ||
      (isAuthConfigured ? 'Memuat...' : 'Admin PPU');

  const userInitials = useMemo(() => {
    const clean = userDisplayName.trim();
    if (!clean) return 'PP';
    const parts = clean.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return clean.slice(0, 2).toUpperCase();
  }, [userDisplayName]);

  return (
    <div className="min-h-screen w-full p-0 md:h-dvh md:overflow-hidden md:p-4 lg:p-5">
      {/* Desktop Floating Glass Bezel Frame (full-page without outer shell frame on mobile) */}
      <div className="desktop-glass-shell-frame flex min-h-screen w-full flex-col md:h-full md:min-h-0 md:flex-row md:gap-3.5 md:overflow-hidden md:rounded-[28px] md:p-3.5 lg:rounded-[30px] lg:p-4">
        {/* Mobile Full-Width Top Bar */}
        <header className="sticky top-0 z-40 flex items-center justify-between border-b border-[var(--border-color)] bg-[var(--bg-surface-strong)] px-3.5 py-2.5 backdrop-blur-xl md:hidden">
          <div className="flex items-center gap-2.5">
            <img
              src="/icon.png"
              alt="Logo"
              className="h-8 w-8 rounded-full border border-white/70 object-cover shadow-xs"
            />
            <div>
              <p className="text-xs font-bold leading-tight text-[var(--text-primary)]">
                STOK GUDANG | PPU
              </p>
              <span
                className={cn(
                  'mt-0.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                  sourceBadge.cls
                )}
              >
                <span className={cn('h-1.5 w-1.5 rounded-full', sourceBadge.dotCls)} />
                {sourceBadge.label}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setBgStudioOpen(true)}
              className="glass-pill rounded-full p-2 text-[var(--brand-primary)]"
              aria-label="Ganti background"
              title="Ganti background"
            >
              <Palette className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={handleRefresh}
              className="glass-pill rounded-full p-2 text-[var(--text-secondary)]"
              title="Muat ulang data"
            >
              <RefreshCw
                className={cn('h-4 w-4', isFetching && 'animate-spin')}
              />
            </button>
            <button
              type="button"
              onClick={toggleTheme}
              className="glass-pill rounded-full p-2 text-[var(--text-secondary)]"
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
              className="glass-pill rounded-full p-2 text-[var(--text-secondary)]"
              aria-label="Pusat informasi"
            >
              <Info className="h-4 w-4" />
            </button>
            {isGuestCookie ? (
              <button
                type="button"
                onClick={handleExitGuest}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-primary)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
                aria-label="Login Akun"
                title="Login Akun"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Login</span>
              </button>
            ) : (
              isAuthConfigured && (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="glass-pill rounded-full p-2 text-[var(--text-secondary)] hover:text-rose-500"
                  aria-label="Keluar"
                  title="Keluar"
                >
                  <LogOut className="h-4 w-4" />
                </button>
              )
            )}
          </div>
        </header>

        {/* Desktop Floating Left Vertical Icon Rail (fixed inside desktop floating frame) */}
        <aside
          id="desktop-sidebar"
          aria-label="Navigasi utama"
          className={cn(
            'glass-rail hidden h-full shrink-0 flex-col items-center rounded-[22px] py-3.5 transition-[width,padding] duration-250 ease-out md:flex',
            railExpanded ? 'w-[220px] items-stretch px-3' : 'w-[70px] px-2'
          )}
        >
          {/* Top Brand Circle + Small Expand/Collapse Toggle Dot */}
          <div
            className={cn(
              'relative flex w-full items-center',
              railExpanded ? 'justify-between px-1' : 'justify-center'
            )}
          >
            <Link
              href="/"
              className="flex min-w-0 items-center gap-2.5"
              title="STOK GUDANG | PPU"
            >
              <div className="relative shrink-0">
                <img
                  src="/icon.png"
                  alt="Logo PPU"
                  className="h-10 w-10 rounded-full border-2 border-white/80 object-cover shadow-md shadow-blue-400/25 dark:border-blue-300/35"
                />
                <span
                  className={cn(
                    'absolute -bottom-0.5 -right-0.5 h-3 w-3 rounded-full border-2 border-white dark:border-slate-900',
                    sourceBadge.dotCls
                  )}
                  title={sourceBadge.label}
                />
              </div>
              {railExpanded && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-bold tracking-tight text-[var(--text-primary)]">
                    STOK GUDANG
                  </p>
                  <p className="truncate text-[10px] font-medium text-[var(--text-muted)]">
                    PPU • {sourceBadge.label}
                  </p>
                </div>
              )}
            </Link>

            <button
              type="button"
              onClick={toggleRail}
              aria-label={railExpanded ? 'Ciutkan sidebar' : 'Perluas sidebar'}
              aria-controls="desktop-sidebar"
              aria-expanded={railExpanded}
              title={
                railExpanded
                  ? 'Mode ikon ringkas (Ctrl+B)'
                  : 'Perluas label menu (Ctrl+B)'
              }
              className={cn(
                'flex items-center justify-center rounded-lg border border-white/70 bg-white/80 text-[var(--brand-primary)] shadow-xs transition hover:scale-105 hover:bg-white dark:border-blue-300/25 dark:bg-slate-800/80 dark:hover:bg-slate-800',
                railExpanded
                  ? 'h-7 w-7 shrink-0'
                  : 'absolute -right-1 top-0 h-5 w-5 rounded-md'
              )}
            >
              {railExpanded ? (
                <PanelLeftClose className="h-3.5 w-3.5" />
              ) : (
                <PanelLeftOpen className="h-3 w-3" />
              )}
            </button>
          </div>

          {/* Divider 1 */}
          <div className="my-3.5 h-px w-full bg-[var(--glass-divider)]" />

          {/* Main Nav Icons Stack */}
          <nav className="flex w-full flex-1 flex-col gap-2 overflow-y-auto px-0.5">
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
                  title={item.label}
                  aria-label={item.label}
                  className={cn(
                    'group relative flex items-center transition-all duration-200',
                    railExpanded
                      ? 'gap-3 rounded-2xl px-3 py-2.5 text-xs font-semibold'
                      : 'mx-auto h-11 w-11 justify-center rounded-[15px]',
                    active
                      ? 'bg-gradient-to-br from-[#6bb2ff] via-[#4a90e2] to-[#367bd1] text-white shadow-md shadow-blue-500/30 ring-1 ring-white/50'
                      : 'bg-white/45 text-[var(--text-secondary)] ring-1 ring-white/55 hover:bg-white/80 hover:text-[var(--brand-primary)] dark:bg-slate-800/45 dark:ring-blue-300/15 dark:hover:bg-slate-800/80'
                  )}
                >
                  <Icon className="h-[18px] w-[18px] shrink-0" />
                  {railExpanded && <span className="truncate">{item.label}</span>}
                </Link>
              );
            })}

            {/* Divider 2 (matching reference image lower icons block) */}
            <div className="my-2 h-px w-full bg-[var(--glass-divider)]" />

            {/* Background Studio Trigger */}
            <button
              type="button"
              onClick={() => setBgStudioOpen(true)}
              title={`Ganti Background (${bgSettings.customImage ? 'Kustom' : activePreset.name})`}
              aria-label="Ganti Background"
              className={cn(
                'flex items-center transition-all duration-200',
                railExpanded
                  ? 'gap-3 rounded-2xl px-3 py-2.5 text-xs font-semibold'
                  : 'mx-auto h-10 w-10 justify-center rounded-[14px]',
                'bg-blue-100/70 text-[var(--brand-primary)] ring-1 ring-white/70 hover:bg-white/85 dark:bg-blue-500/20 dark:ring-blue-300/20 dark:hover:bg-blue-500/30'
              )}
            >
              <Palette className="h-[17px] w-[17px] shrink-0" />
              {railExpanded && (
                <span className="truncate">Ganti Background</span>
              )}
            </button>

            {/* Theme Light/Dark Toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              title={
                theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Malam'
              }
              aria-label="Ganti tema gelap atau terang"
              className={cn(
                'flex items-center transition-all duration-200',
                railExpanded
                  ? 'gap-3 rounded-2xl px-3 py-2.5 text-xs font-semibold'
                  : 'mx-auto h-10 w-10 justify-center rounded-[14px]',
                'bg-white/45 text-[var(--text-secondary)] ring-1 ring-white/55 hover:bg-white/80 hover:text-[var(--brand-primary)] dark:bg-slate-800/45 dark:ring-blue-300/15 dark:hover:bg-slate-800/80'
              )}
            >
              {theme === 'dark' ? (
                <Sun className="h-[17px] w-[17px] shrink-0 text-amber-400" />
              ) : (
                <Moon className="h-[17px] w-[17px] shrink-0" />
              )}
              {railExpanded && (
                <span className="truncate">
                  {theme === 'dark' ? 'Mode Terang' : 'Mode Malam'}
                </span>
              )}
            </button>
          </nav>

          {/* Bottom User Circle + Logout/Login */}
          <div className="mt-3 w-full pt-2">
            {railExpanded ? (
              <div className="glass-subcard flex items-center justify-between gap-2 rounded-2xl p-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#6cb0ff] to-[#4a90e2] text-[11px] font-bold text-white shadow-xs">
                    {isGuest ? <Eye className="h-3.5 w-3.5" /> : userInitials}
                  </div>
                  <div className="min-w-0">
                    <p className="truncate text-[11px] font-bold text-[var(--text-primary)]">
                      {userDisplayName}
                    </p>
                    <p className="truncate text-[10px] text-[var(--text-muted)]">
                      {isGuestCookie
                        ? 'Read-Only'
                        : authStatus?.user?.role ?? 'Operasional'}
                    </p>
                  </div>
                </div>
                {isGuestCookie ? (
                  <button
                    type="button"
                    onClick={handleExitGuest}
                    className="rounded-xl p-1.5 text-[var(--brand-primary)] transition hover:bg-white/70 dark:hover:bg-slate-800"
                    title="Login Akun"
                  >
                    <LogIn className="h-4 w-4" />
                  </button>
                ) : isAuthConfigured ? (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    className="rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-rose-500/15 hover:text-rose-500"
                    title="Keluar"
                  >
                    <LogOut className="h-4 w-4" />
                  </button>
                ) : (
                  <Link
                    href="/login"
                    className="rounded-xl p-1.5 text-[var(--text-secondary)] transition hover:bg-white/70 hover:text-[var(--brand-primary)] dark:hover:bg-slate-800"
                    title="Halaman Login"
                  >
                    <LogIn className="h-4 w-4" />
                  </Link>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2">
                {isGuestCookie ? (
                  <button
                    type="button"
                    onClick={handleExitGuest}
                    title="Guest (Read-Only) — Klik untuk Login Akun"
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#6cb0ff] to-[#4a90e2] text-white shadow-md shadow-blue-400/30 ring-2 ring-white/70 transition hover:scale-105"
                  >
                    <LogIn className="h-4 w-4" />
                  </button>
                ) : isAuthConfigured ? (
                  <button
                    type="button"
                    onClick={handleSignOut}
                    title={`${userDisplayName} — Klik untuk Keluar`}
                    className="group relative flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#7cb9ff] to-[#4a90e2] text-xs font-bold text-white shadow-md shadow-blue-400/25 ring-2 ring-white/75 transition hover:from-rose-400 hover:to-rose-500 dark:ring-blue-300/30"
                  >
                    <span className="group-hover:hidden">{userInitials}</span>
                    <LogOut className="hidden h-4 w-4 group-hover:block" />
                  </button>
                ) : (
                  <Link
                    href="/login"
                    title={`${userDisplayName} — Halaman Login`}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br from-[#7cb9ff] to-[#4a90e2] text-xs font-bold text-white shadow-md shadow-blue-400/25 ring-2 ring-white/75 transition hover:scale-105 dark:ring-blue-300/30"
                  >
                    {userInitials}
                  </Link>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Main Workspace Column: fixed header + inner scrollable content on desktop, full page on mobile */}
        <main className="flex min-w-0 flex-1 flex-col px-3.5 pt-3.5 sm:px-4 md:h-full md:min-h-0 md:overflow-hidden md:px-1 md:pt-0.5">
          {/* Fixed Top Header Strip */}
          <header
            className={cn(
              'shrink-0 flex flex-wrap items-center justify-between gap-3',
              compactHeader ? 'mb-3.5 md:px-1' : 'mb-5 md:px-1'
            )}
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2
                  suppressHydrationWarning
                  className={cn(
                    'font-bold tracking-tight text-[var(--text-primary)]',
                    compactHeader
                      ? 'text-lg sm:text-xl'
                      : 'text-xl sm:text-2xl'
                  )}
                >
                  {title}
                </h2>
                <span
                  className={cn(
                    'hidden items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[10px] font-semibold sm:inline-flex',
                    sourceBadge.cls
                  )}
                >
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      sourceBadge.dotCls
                    )}
                  />
                  {sourceBadge.label}
                </span>
              </div>
              {subtitle && (
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  {subtitle}
                </p>
              )}
            </div>

            <div className="hidden items-center gap-2 md:flex">
              <button
                type="button"
                onClick={() => setBgStudioOpen(true)}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-[var(--brand-primary)]"
                title="Ubah latar belakang & efek kaca"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>
                  {bgSettings.customImage ? 'Foto Kustom' : activePreset.name}
                </span>
              </button>

              <button
                type="button"
                onClick={handleRefresh}
                className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)]"
              >
                <RefreshCw
                  className={cn('h-3.5 w-3.5', isFetching && 'animate-spin')}
                />
                <span>Refresh</span>
              </button>

              {/* Notifications */}
              {!isGuest && (
                <div className="relative">
                  <button
                    type="button"
                    onClick={() => {
                      setNotifOpen((prev) => !prev);
                      setNotifRead(true);
                    }}
                    className="glass-pill relative rounded-full p-2 text-[var(--text-secondary)]"
                    aria-label="Notifikasi"
                  >
                    <Bell className="h-4 w-4" />
                    {notifications.length > 0 && !notifRead && (
                      <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-rose-500" />
                    )}
                  </button>

                  {notifOpen && (
                    <div className="glass-modal absolute right-0 z-50 mt-2 w-80 rounded-2xl p-3.5">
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
                              className="glass-subcard rounded-xl px-3 py-2 text-[var(--text-primary)]"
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
              )}

              <button
                type="button"
                onClick={() => setInfoOpen(true)}
                className="glass-pill rounded-full p-2 text-[var(--text-secondary)]"
                aria-label="Pusat informasi"
              >
                <Info className="h-4 w-4" />
              </button>

              {isGuest && (
                <button
                  type="button"
                  onClick={handleExitGuest}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)] px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--brand-primary-dark)]"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>Login Akun</span>
                </button>
              )}
            </div>
          </header>

          {/* Scrollable Inner Content Area (scrolls inside floating box on desktop) */}
          <div
            className={cn(
              'min-h-0 flex-1 md:overflow-y-auto md:pb-2 md:pr-1.5',
              isGuest ? 'pb-6' : 'pb-24 md:pb-2'
            )}
          >
            {isGuest && !pathname.startsWith('/payment') ? null : children}
          </div>
        </main>
      </div>

      {/* Mobile Full-Width Bottom Navigation */}
      {!isGuest && (
        <nav className="fixed bottom-0 left-0 right-0 z-40 border-t border-[var(--border-color)] bg-[var(--bg-surface-strong)] px-2 py-1 pb-[calc(0.25rem+env(safe-area-inset-bottom))] backdrop-blur-xl md:hidden">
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
                    'flex flex-1 flex-col items-center gap-0.5 rounded-xl py-2 text-[10px] font-semibold transition',
                    active
                      ? 'bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]'
                      : 'text-[var(--text-muted)]'
                  )}
                >
                  <Icon className="h-4 w-4" />
                  <span>{item.shortLabel}</span>
                </Link>
              );
            })}
          </div>
        </nav>
      )}

      {/* Background Studio Modal */}
      <BackgroundStudioModal
        open={bgStudioOpen}
        onClose={() => setBgStudioOpen(false)}
      />

      {/* Pusat Informasi Modal */}
      <Modal
        open={infoOpen}
        onClose={() => setInfoOpen(false)}
        title="Pusat Informasi"
        size="md"
      >
        {!isGuest && (
          <div className="mb-4 flex gap-2 border-b border-[var(--border-color)] pb-2">
            <button
              type="button"
              onClick={() => setInfoTab('pengumuman')}
              className={cn(
                'rounded-full px-3.5 py-1.5 text-xs font-semibold transition',
                infoTab === 'pengumuman'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:bg-white/60 dark:hover:bg-slate-800'
              )}
            >
              Pengumuman
            </button>
            <button
              type="button"
              onClick={() => setInfoTab('aplikasi')}
              className={cn(
                'rounded-full px-3.5 py-1.5 text-xs font-semibold transition',
                infoTab === 'aplikasi'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:bg-white/60 dark:hover:bg-slate-800'
              )}
            >
              Informasi Aplikasi
            </button>
          </div>
        )}

        {!isGuest && infoTab === 'pengumuman' ? (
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
                    className="glass-subcard rounded-2xl p-4"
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
                  className="glass-pill inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)]"
                >
                  <Mail className="h-4 w-4 text-[var(--brand-primary)]" />
                  Email Pengembang
                </a>
                <a
                  href="https://wa.me/6287777540577"
                  target="_blank"
                  rel="noreferrer"
                  className="glass-pill inline-flex items-center gap-2 rounded-full px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)]"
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
