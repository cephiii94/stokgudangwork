'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Clock,
  ArrowRight,
  QrCode,
  Package,
  Users,
  ChevronRight,
  ReceiptText,
  ClipboardList,
  PieChart,
  UploadCloud,
  AlertTriangle,
  CheckCircle2,
  Hourglass,
  Search,
  Calendar,
  Sparkles,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Modal } from '@/components/ui/modal';
import { QrCodeModal } from '@/components/qr-code-modal';
import { BackgroundStudioModal } from '@/components/background-studio-modal';
import {
  AnnouncementBanner,
  BackgroundControlCard,
  CanvasserHomeWorkspace,
  GlassToggleSwitch,
  PaymentSummaryWidget,
  RecentActivityWidget,
} from '@/components/home/home-widgets';
import { useBackground } from '@/components/providers';
import { useAdminSyncLogs, useAuthStatus } from '@/hooks/use-auth-status';
import { usePayments } from '@/hooks/use-payments';
import { useStockDataset, useStockOpnames } from '@/hooks/use-stock';
import {
  cn,
  formatIndonesianDate,
  formatNumber,
  formatRupiah,
  isDateToday,
} from '@/lib/utils';
import type { CanvasserProductGroup, SerialNumberItem } from '@/types/stock';

type CanvasserSortMode = 'name' | 'alokasi' | 'sellin' | 'stale';

function computeTimeContext() {
  const now = new Date();
  const hour = now.getHours();
  const greeting =
    hour < 11
      ? 'Selamat Pagi'
      : hour < 15
      ? 'Selamat Siang'
      : hour < 19
      ? 'Selamat Sore'
      : 'Selamat Malam';

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const currentMonthPrefix = `${year}-${month}`;
  const currentMonthLabel = now.toLocaleDateString('id-ID', {
    month: 'long',
    year: 'numeric',
  });

  return {
    greeting,
    todayLabel: formatIndonesianDate(now),
    currentMonthPrefix,
    currentMonthLabel,
  };
}

export default function HomePage() {
  const [timeCtx] = useState(computeTimeContext);
  const { settings: bgSettings, toggleGlassMode } = useBackground();
  const { data: authStatus } = useAuthStatus();
  const isGuest = Boolean(
    (authStatus?.isGuest && !authStatus?.user) ||
      authStatus?.user?.role === 'guest'
  );
  const isCanvasser = authStatus?.user?.role === 'canvasser';
  const isAdmin = Boolean(
    authStatus &&
      !isGuest &&
      (!authStatus.authConfigured || authStatus.user?.role === 'admin')
  );
  const canLoadData = Boolean(
    authStatus &&
      !isGuest &&
      (!authStatus.authConfigured || Boolean(authStatus.user))
  );

  const { data, isLoading, isError } = useStockDataset(canLoadData);
  const { data: paymentsData, isLoading: isPaymentsLoading } = usePayments(
    {},
    { enabled: canLoadData }
  );
  const { data: opnameData, isLoading: isOpnamesLoading } = useStockOpnames(
    {},
    { enabled: canLoadData }
  );
  const { data: syncLogsData, isLoading: isSyncLogsLoading } = useAdminSyncLogs(
    canLoadData && isAdmin
  );

  const [jenisFilter, setJenisFilter] = useState<'kartu-perdana' | 'voucher'>(
    'kartu-perdana'
  );
  const [tipeFilter, setTipeFilter] = useState<'kosongan' | 'paket'>('kosongan');
  const [heroView, setHeroView] = useState<'gudang' | 'ringkas'>('gudang');
  const [canvasserSearch, setCanvasserSearch] = useState('');
  const [canvasserSort, setCanvasserSort] = useState<CanvasserSortMode>('name');
  const [bgStudioOpen, setBgStudioOpen] = useState(false);

  const [selectedProviderModal, setSelectedProviderModal] = useState<
    string | null
  >(null);
  const [selectedCanvasserModal, setSelectedCanvasserModal] = useState<
    string | null
  >(null);
  const [qrState, setQrState] = useState<{
    open: boolean;
    productName: string;
    jenis?: string;
    items: SerialNumberItem[];
  }>({ open: false, productName: '', items: [] });

  const gudangSummary = useMemo(
    () => data?.gudangSummary ?? [],
    [data?.gudangSummary]
  );
  const canvasserProducts = useMemo(
    () => data?.canvasserProducts ?? [],
    [data?.canvasserProducts]
  );
  const paymentRecords = useMemo(
    () => paymentsData?.records ?? [],
    [paymentsData?.records]
  );
  const pendingUploads = useMemo(
    () => paymentsData?.pendingUploads ?? [],
    [paymentsData?.pendingUploads]
  );
  const opnameRecords = useMemo(
    () => opnameData?.records ?? [],
    [opnameData?.records]
  );
  const syncLogs = useMemo(
    () => syncLogsData?.logs ?? [],
    [syncLogsData?.logs]
  );

  const gudangCards = useMemo(() => {
    const filtered = gudangSummary.filter(
      (p) => p.jenis === jenisFilter && p.tipe === tipeFilter
    );

    const totals: Record<string, number> = {};
    for (const p of filtered) {
      if (p.provider) {
        totals[p.provider] = (totals[p.provider] || 0) + p.stok;
      }
    }

    const isSpKosongan =
      jenisFilter === 'kartu-perdana' && tipeFilter === 'kosongan';

    if (isSpKosongan) {
      const axisReguler = gudangSummary.find(
        (p) =>
          p.displayGroup === 'axis-reguler' ||
          p.nama.trim().toLowerCase() === 'sp10k axis reguler'
      );
      if (axisReguler) {
        totals['axis'] = axisReguler.stok;
      }
    }

    const cards: Array<{
      key: string;
      label: string;
      amount: number;
      clickable: boolean;
      providerKey?: string;
    }> = [];

    const providers: Array<[string, string]> = [
      ['xl', 'XL'],
      ['axis', 'Axis'],
      ['smartfren', 'Smartfren'],
    ];

    for (const [key, label] of providers) {
      const amount = totals[key] || 0;
      cards.push({
        key,
        label,
        amount,
        clickable: tipeFilter === 'paket' && amount > 0,
        providerKey: key,
      });

      if (key === 'axis' && isSpKosongan) {
        const axisSchool = gudangSummary.find(
          (p) =>
            p.displayGroup === 'axis-ex-school' ||
            p.nama.trim().toLowerCase() === 'sp10k axis ex school'
        );
        if (axisSchool && axisSchool.stok > 0) {
          cards.push({
            key: 'axis-school',
            label: 'Axis ex School',
            amount: axisSchool.stok,
            clickable: false,
          });
        }
      }
    }

    if (isSpKosongan) {
      const totalDompul = gudangSummary
        .filter((p) => p.tipe === 'dompul' || p.displayGroup === 'dompul')
        .reduce((sum, p) => sum + p.stok, 0);
      if (totalDompul > 0) {
        cards.push({
          key: 'dompul',
          label: 'Dompul',
          amount: totalDompul,
          clickable: false,
        });
      }
    }

    return cards;
  }, [gudangSummary, jenisFilter, tipeFilter]);

  const providerModalProducts = useMemo(() => {
    if (!selectedProviderModal) return [];
    return gudangSummary.filter(
      (p) =>
        p.provider === selectedProviderModal &&
        p.jenis === jenisFilter &&
        p.tipe === tipeFilter
    );
  }, [gudangSummary, selectedProviderModal, jenisFilter, tipeFilter]);

  const canvasserSummaries = useMemo(() => {
    const map: Record<string, { alokasi: number; sellIn: number }> = {};
    for (const p of canvasserProducts) {
      if (!map[p.canvasser]) {
        map[p.canvasser] = { alokasi: 0, sellIn: 0 };
      }
      for (const item of p.items) {
        if (item.status === 'Alokasi') map[p.canvasser].alokasi++;
        else if (item.status === 'Sell In') map[p.canvasser].sellIn++;
      }
    }
    return Object.entries(map).map(([name, summary]) => {
      const updateTime = data?.updateTimestamps.canvassers[name] || 'N/A';
      return {
        name,
        alokasi: summary.alokasi,
        sellIn: summary.sellIn,
        updateTime,
        isToday: isDateToday(updateTime),
      };
    });
  }, [canvasserProducts, data?.updateTimestamps.canvassers]);

  const visibleCanvassers = useMemo(() => {
    const q = canvasserSearch.trim().toLowerCase();
    const filtered = q
      ? canvasserSummaries.filter((c) => c.name.toLowerCase().includes(q))
      : canvasserSummaries;

    return [...filtered].sort((a, b) => {
      if (canvasserSort === 'alokasi') {
        if (b.alokasi !== a.alokasi) return b.alokasi - a.alokasi;
      } else if (canvasserSort === 'sellin') {
        if (b.sellIn !== a.sellIn) return b.sellIn - a.sellIn;
      } else if (canvasserSort === 'stale') {
        if (a.isToday !== b.isToday) return a.isToday ? 1 : -1;
      }
      return a.name.localeCompare(b.name);
    });
  }, [canvasserSummaries, canvasserSearch, canvasserSort]);

  const selectedCanvasserProducts: CanvasserProductGroup[] = useMemo(() => {
    if (!selectedCanvasserModal) return [];
    return canvasserProducts.filter(
      (p) => p.canvasser === selectedCanvasserModal
    );
  }, [canvasserProducts, selectedCanvasserModal]);

  const alerts = useMemo(() => {
    const belumUpload = paymentRecords.filter(
      (r) => r.status === 'belum_upload'
    );
    const belumUploadNominal = belumUpload.reduce(
      (sum, r) => sum + Number(r.nominal || 0),
      0
    );
    const menungguExcelKeys = new Set<string>();
    for (const u of pendingUploads) {
      if (u.matchStatus !== 'menunggu_excel') continue;
      const canvPart = (u.canvasserId || u.canvasserName).trim().toLowerCase();
      menungguExcelKeys.add(`${u.targetDate}::${canvPart}`);
    }
    const menungguExcelCount = menungguExcelKeys.size;
    const soPerluCekCount = opnameRecords.filter(
      (r) => r.status === 'perlu_cek'
    ).length;
    const updatedTodayCount = canvasserSummaries.filter(
      (c) => c.isToday
    ).length;

    let totalAlokasi = 0;
    let totalSellIn = 0;
    for (const c of canvasserSummaries) {
      totalAlokasi += c.alokasi;
      totalSellIn += c.sellIn;
    }

    const totalGudangStock = gudangSummary.reduce((sum, p) => sum + p.stok, 0);

    return {
      belumUploadCount: belumUpload.length,
      belumUploadNominal,
      menungguExcelCount,
      soPerluCekCount,
      updatedTodayCount,
      totalCanvassers: canvasserSummaries.length,
      totalAlokasi,
      totalSellIn,
      totalGudangStock,
    };
  }, [
    paymentRecords,
    pendingUploads,
    opnameRecords,
    canvasserSummaries,
    gudangSummary,
  ]);

  const gudangUpdatedAt = data?.updateTimestamps.gudang;
  const gudangIsToday = isDateToday(gudangUpdatedAt);

  const displayName =
    authStatus?.user?.name ||
    authStatus?.user?.canvasserName ||
    (isCanvasser ? 'Canvasser' : isAdmin ? 'Admin' : 'Tim PPU');
  const ownCanvasserName =
    authStatus?.user?.canvasserName ||
    canvasserSummaries[0]?.name ||
    authStatus?.user?.name ||
    '';
  const ownUpdateTime =
    (ownCanvasserName && data?.updateTimestamps.canvassers[ownCanvasserName]) ||
    canvasserSummaries[0]?.updateTime ||
    '';

  const roleLabel =
    authStatus?.user?.role === 'admin'
      ? 'Admin'
      : authStatus?.user?.role === 'supervisor'
      ? 'Supervisor'
      : authStatus?.user?.role === 'canvasser'
      ? 'Canvasser'
      : 'Operasional';

  return (
    <AppShell
      title={`Hallo, ${timeCtx.greeting} ${displayName}!`}
      subtitle={
        isCanvasser
          ? 'Ringkasan harian stok, upload resi payment, dan stock opname Anda'
          : 'Pusat kontrol mengambang stok gudang, canvasser, payment, dan stock opname'
      }
      compactHeader
    >
      {isError && (
        <div className="glass-panel mb-3.5 border-rose-300/70 p-3.5 text-xs text-rose-700 dark:border-rose-800 dark:text-rose-200">
          Gagal memuat data stok dari server. Pastikan koneksi internet aktif
          atau periksa pengaturan database.
        </div>
      )}

      {/* Banner Pengumuman Terbaru */}
      <AnnouncementBanner announcements={data?.announcements ?? []} />

      {isCanvasser ? (
        <CanvasserHomeWorkspace
          canvasserName={ownCanvasserName}
          products={canvasserProducts}
          payments={paymentRecords}
          opnames={opnameRecords}
          updateTime={ownUpdateTime}
          isStockLoading={isLoading}
          isPaymentsLoading={isPaymentsLoading}
          todayLabel={timeCtx.todayLabel}
          onOpenQr={({ productName, jenis, items }) =>
            setQrState({ open: true, productName, jenis, items })
          }
          onOpenBgStudio={() => setBgStudioOpen(true)}
        />
      ) : (
        <div className="space-y-4">
          {/* ==============================================================
           * BENTO ROW 1: Top-Left Large Hero (8 cols) + Top-Right List (4 cols)
           * ============================================================== */}
          <section className="grid gap-3.5 lg:grid-cols-12">
            {/* PANEL 1: Top-Left Hero — Stok Gudang & Quick Operational Hub */}
            <div className="glass-panel flex flex-col justify-between p-4 sm:p-5 lg:col-span-8">
              <div>
                {/* Hero Top Row: Left Greeting Pill + Right 4 Quick Action Pills */}
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#5da3f5]/20 to-[#93c5fd]/25 px-3 py-1 text-xs font-bold text-[var(--text-primary)] ring-1 ring-white/60 dark:ring-blue-300/20">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                      {roleLabel}
                    </span>
                    <span
                      suppressHydrationWarning
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--text-secondary)]"
                    >
                      <Calendar className="h-3 w-3 text-[var(--brand-primary)]" />
                      {timeCtx.todayLabel}
                    </span>
                  </div>

                  {/* 4 Rounded Action Pills (exact match to wireframe top-right 4 pills) */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isAdmin && (
                      <Link
                        href="/admin"
                        className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] px-3 py-1.5 text-[11px] font-semibold text-white shadow-sm shadow-blue-400/25 transition hover:brightness-105"
                      >
                        <UploadCloud className="h-3 w-3" />
                        <span>Sync</span>
                      </Link>
                    )}
                    <Link
                      href="/payment"
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold transition',
                        isAdmin
                          ? 'glass-pill text-[var(--text-primary)]'
                          : 'bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] text-white shadow-sm'
                      )}
                    >
                      <ReceiptText
                        className={cn(
                          'h-3 w-3',
                          isAdmin ? 'text-[var(--brand-primary)]' : 'text-white'
                        )}
                      />
                      <span>Payment</span>
                    </Link>
                    <Link
                      href="/stock-opname"
                      className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]"
                    >
                      <ClipboardList className="h-3 w-3 text-[var(--brand-primary)]" />
                      <span>Rekap SO</span>
                    </Link>
                    <Link
                      href="/dashboard"
                      className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-semibold text-[var(--text-primary)]"
                    >
                      <PieChart className="h-3 w-3 text-[var(--brand-primary)]" />
                      <span>Analisa</span>
                    </Link>
                  </div>
                </div>

                {/* Hero Main Content Area */}
                {heroView === 'gudang' ? (
                  <div>
                    {/* Filter Pills Row */}
                    <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Package className="h-4 w-4 text-[var(--brand-primary)]" />
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Stok Gudang Live
                        </h3>
                        <span className="rounded-full bg-blue-500/12 px-2 py-0.5 text-[10px] font-bold text-[var(--brand-primary)]">
                          {isLoading
                            ? '...'
                            : `${formatNumber(alerts.totalGudangStock)} total`}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="glass-subcard inline-flex rounded-full p-0.5">
                          {(
                            [
                              ['kartu-perdana', 'Kartu Perdana'],
                              ['voucher', 'Voucher'],
                            ] as const
                          ).map(([val, label]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setJenisFilter(val)}
                              className={cn(
                                'rounded-full px-2.5 py-1 text-[10px] font-bold transition',
                                jenisFilter === val
                                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <div className="glass-subcard inline-flex rounded-full p-0.5">
                          {(
                            [
                              ['kosongan', 'Kosongan'],
                              ['paket', 'Paket'],
                            ] as const
                          ).map(([val, label]) => (
                            <button
                              key={val}
                              type="button"
                              onClick={() => setTipeFilter(val)}
                              className={cn(
                                'rounded-full px-2.5 py-1 text-[10px] font-bold transition',
                                tipeFilter === val
                                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>

                    {/* Provider Stock Floating Tiles */}
                    {isLoading ? (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                        {[1, 2, 3, 4].map((n) => (
                          <div
                            key={n}
                            className="glass-subcard h-24 animate-pulse rounded-2xl"
                          />
                        ))}
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:grid-cols-5">
                        {gudangCards.map((card) => (
                          <div
                            key={card.key}
                            onClick={() => {
                              if (card.clickable && card.providerKey) {
                                setSelectedProviderModal(card.providerKey);
                              }
                            }}
                            className={cn(
                              'glass-subcard flex flex-col justify-between rounded-2xl p-3.5 transition',
                              card.clickable &&
                                'cursor-pointer hover:-translate-y-0.5 hover:border-[var(--brand-primary)]'
                            )}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="truncate text-[10px] font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                                {card.label}
                              </span>
                              {card.clickable && (
                                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
                              )}
                            </div>
                            <p className="mt-2 text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                              {formatNumber(card.amount)}
                            </p>
                            <span className="mt-0.5 text-[10px] font-medium text-[var(--text-muted)]">
                              {card.clickable ? 'Klik rincian paket' : 'Unit tersedia'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Compact Operational Alert Strip inside Hero */}
                    <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <Link
                        href="/payment"
                        className="glass-subcard flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 transition hover:border-[var(--brand-primary)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-semibold text-[var(--text-secondary)]">
                            Pending Resi
                          </p>
                          <p className="text-base font-bold text-[var(--text-primary)]">
                            {isPaymentsLoading
                              ? '...'
                              : formatNumber(alerts.belumUploadCount)}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                            alerts.belumUploadCount > 0
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          )}
                        >
                          {alerts.belumUploadCount > 0 ? (
                            <ReceiptText className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </Link>

                      <Link
                        href="/payment"
                        className="glass-subcard flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 transition hover:border-[var(--brand-primary)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-semibold text-[var(--text-secondary)]">
                            Tunggu Excel
                          </p>
                          <p className="text-base font-bold text-[var(--text-primary)]">
                            {isPaymentsLoading
                              ? '...'
                              : formatNumber(alerts.menungguExcelCount)}
                          </p>
                        </div>
                        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-300">
                          <Hourglass className="h-3.5 w-3.5" />
                        </span>
                      </Link>

                      <Link
                        href="/stock-opname"
                        className="glass-subcard flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 transition hover:border-[var(--brand-primary)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-semibold text-[var(--text-secondary)]">
                            SO Perlu Cek
                          </p>
                          <p className="text-base font-bold text-[var(--text-primary)]">
                            {isOpnamesLoading
                              ? '...'
                              : formatNumber(alerts.soPerluCekCount)}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                            alerts.soPerluCekCount > 0
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                              : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                          )}
                        >
                          {alerts.soPerluCekCount > 0 ? (
                            <AlertTriangle className="h-3.5 w-3.5" />
                          ) : (
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          )}
                        </span>
                      </Link>

                      <a
                        href="#stok-canvasser"
                        className="glass-subcard flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 transition hover:border-[var(--brand-primary)]"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-[10px] font-semibold text-[var(--text-secondary)]">
                            Update Hari Ini
                          </p>
                          <p className="text-base font-bold text-[var(--text-primary)]">
                            {isLoading
                              ? '...'
                              : `${alerts.updatedTodayCount}/${alerts.totalCanvassers}`}
                          </p>
                        </div>
                        <span
                          className={cn(
                            'flex h-7 w-7 shrink-0 items-center justify-center rounded-full',
                            gudangIsToday
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                              : 'bg-blue-500/15 text-[var(--brand-primary)]'
                          )}
                        >
                          <Clock className="h-3.5 w-3.5" />
                        </span>
                      </a>
                    </div>
                  </div>
                ) : (
                  /* Slide 2: Canvasser Distribution Overview inside Hero */
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Users className="h-4 w-4 text-[var(--brand-primary)]" />
                        <h3 className="text-sm font-bold text-[var(--text-primary)]">
                          Ringkasan Distribusi Canvasser
                        </h3>
                      </div>
                      <span className="text-xs font-semibold text-[var(--brand-primary)]">
                        {canvasserSummaries.length} Canvasser Aktif
                      </span>
                    </div>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      <div className="glass-subcard rounded-2xl p-4">
                        <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Total Stok Alokasi
                        </p>
                        <p className="mt-1.5 text-2xl font-bold text-[var(--brand-primary)]">
                          {formatNumber(alerts.totalAlokasi)}
                        </p>
                        <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                          Unit siap jual di lapangan
                        </p>
                      </div>
                      <div className="glass-subcard rounded-2xl p-4">
                        <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Total Sell In
                        </p>
                        <p className="mt-1.5 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                          {formatNumber(alerts.totalSellIn)}
                        </p>
                        <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                          Unit terjual tercatat
                        </p>
                      </div>
                      <div className="glass-subcard rounded-2xl p-4">
                        <p className="text-[11px] font-semibold text-[var(--text-secondary)]">
                          Pending Payment
                        </p>
                        <p className="mt-1.5 text-lg font-bold text-amber-600 dark:text-amber-400">
                          {formatRupiah(alerts.belumUploadNominal)}
                        </p>
                        <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                          {alerts.belumUploadCount} transaksi belum resi
                        </p>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Hero Bottom Row: Bottom-Left Status Pill + Bottom-Right Indicator Dots (exact wireframe match) */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold',
                      gudangIsToday
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                        : 'glass-pill text-[var(--text-secondary)]'
                    )}
                  >
                    <Clock className="h-3 w-3" />
                    {isLoading
                      ? 'Memuat...'
                      : `Gudang: ${gudangUpdatedAt || 'Belum ada data'}`}
                  </span>
                  <Link
                    href="/dashboard"
                    className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-[var(--brand-primary)]"
                  >
                    <span>Rincian</span>
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                </div>

                {/* Slide Indicator Dots */}
                <div className="flex items-center gap-1.5" role="tablist" aria-label="Tampilan hero">
                  <button
                    type="button"
                    role="tab"
                    aria-selected={heroView === 'gudang'}
                    onClick={() => setHeroView('gudang')}
                    title="Tampilan Stok Gudang"
                    className={cn(
                      'h-2 rounded-full transition-all duration-300',
                      heroView === 'gudang'
                        ? 'w-7 bg-[var(--brand-primary)]'
                        : 'w-2 bg-[var(--brand-primary)]/35 hover:bg-[var(--brand-primary)]/60'
                    )}
                  />
                  <button
                    type="button"
                    role="tab"
                    aria-selected={heroView === 'ringkas'}
                    onClick={() => setHeroView('ringkas')}
                    title="Tampilan Ringkasan Distribusi"
                    className={cn(
                      'h-2 rounded-full transition-all duration-300',
                      heroView === 'ringkas'
                        ? 'w-7 bg-[var(--brand-primary)]'
                        : 'w-2 bg-[var(--brand-primary)]/35 hover:bg-[var(--brand-primary)]/60'
                    )}
                  />
                </div>
              </div>
            </div>

            {/* PANEL 2: Top-Right Vertical Feed — Aktivitas Terbaru */}
            <div className="lg:col-span-4">
              <RecentActivityWidget
                isAdmin={isAdmin}
                syncLogs={syncLogs}
                opnames={opnameRecords}
                pendingUploads={pendingUploads}
                isLoading={
                  isOpnamesLoading ||
                  isPaymentsLoading ||
                  (isAdmin && isSyncLogsLoading)
                }
              />
            </div>
          </section>

          {/* ==============================================================
           * BENTO ROW 2: 3 Floating Panels (1.35fr : 1fr : 1fr)
           * ============================================================== */}
          <section className="grid gap-3.5 lg:grid-cols-[1.35fr_1fr_1fr]">
            {/* PANEL 3: Bottom-Left Medium — Payment Summary */}
            <PaymentSummaryWidget
              records={paymentRecords}
              pendingUploads={pendingUploads}
              isLoading={isPaymentsLoading}
              currentMonthPrefix={timeCtx.currentMonthPrefix}
              currentMonthLabel={timeCtx.currentMonthLabel}
            />

            {/* PANEL 4: Bottom-Middle Compact — Status & Nested Glass Control Card */}
            <div className="glass-panel flex h-full flex-col justify-between p-4 sm:p-5">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/12 px-3 py-1 text-[11px] font-bold text-[var(--brand-primary)]">
                    <Users className="h-3.5 w-3.5" />
                    Distribusi Tim
                  </span>
                  <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                    {canvasserSummaries.length} aktif
                  </span>
                </div>

                <div className="mt-3.5 grid grid-cols-2 gap-2.5">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Alokasi
                    </p>
                    <p className="mt-0.5 text-xl font-bold text-[var(--brand-primary)]">
                      {isLoading ? '...' : formatNumber(alerts.totalAlokasi)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                      Sell In
                    </p>
                    <p className="mt-0.5 text-xl font-bold text-emerald-600 dark:text-emerald-400">
                      {isLoading ? '...' : formatNumber(alerts.totalSellIn)}
                    </p>
                  </div>
                </div>
              </div>

              {/* Nested Inner Glass Sub-Card (exact wireframe bottom-middle structure) */}
              <div className="glass-subcard mt-4 space-y-3 rounded-[20px] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[var(--text-primary)]">
                      Kaca {bgSettings.glassMode === 'crystal' ? 'Crystal' : 'Frosted'}
                    </p>
                    <p className="truncate text-[10px] text-[var(--text-muted)]">
                      {bgSettings.glassMode === 'crystal'
                        ? 'Bening mengambang'
                        : 'Buram lembut pastel'}
                    </p>
                  </div>
                  <GlassToggleSwitch
                    checked={bgSettings.glassMode === 'frosted'}
                    onChange={toggleGlassMode}
                    ariaLabel="Ganti mode transparansi kaca"
                  />
                </div>

                <a
                  href="#stok-canvasser"
                  className="flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-400/25 transition hover:brightness-105"
                >
                  <span>Daftar Canvasser</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </a>
              </div>
            </div>

            {/* PANEL 5: Bottom-Right Compact — Background Switcher Controls */}
            <BackgroundControlCard onOpenStudio={() => setBgStudioOpen(true)} />
          </section>

          {/* ==============================================================
           * DIRECTORY SECTION: Floating Stok Canvasser Cards
           * ============================================================== */}
          <section id="stok-canvasser" className="glass-panel p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--brand-primary)]/14 text-[var(--brand-primary)]">
                  <Users className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)] sm:text-base">
                    Stok Canvasser
                  </h3>
                  <p className="text-[11px] text-[var(--text-muted)]">
                    {canvasserSummaries.length} aktif • Total Alokasi{' '}
                    {formatNumber(alerts.totalAlokasi)} • Sell In{' '}
                    {formatNumber(alerts.totalSellIn)}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                  <input
                    type="text"
                    value={canvasserSearch}
                    onChange={(e) => setCanvasserSearch(e.target.value)}
                    placeholder="Cari canvasser..."
                    className="w-44 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] sm:w-52"
                  />
                </div>
                <select
                  value={canvasserSort}
                  onChange={(e) =>
                    setCanvasserSort(e.target.value as CanvasserSortMode)
                  }
                  aria-label="Urutkan canvasser"
                  className="rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="name">Urut: Nama (A-Z)</option>
                  <option value="alokasi">Urut: Alokasi Terbanyak</option>
                  <option value="sellin">Urut: Sell In Terbanyak</option>
                  <option value="stale">Urut: Belum Update Hari Ini</option>
                </select>
              </div>
            </div>

            {isLoading ? (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="glass-subcard h-40 animate-pulse rounded-2xl"
                  />
                ))}
              </div>
            ) : visibleCanvassers.length === 0 ? (
              <div className="glass-subcard rounded-2xl p-8 text-center text-sm text-[var(--text-muted)]">
                {canvasserSearch.trim()
                  ? `Tidak ada canvasser dengan nama "${canvasserSearch}".`
                  : 'Belum ada data stok canvasser.'}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {visibleCanvassers.map((c) => (
                  <div
                    key={c.name}
                    className="glass-subcard flex flex-col justify-between rounded-2xl p-4 transition hover:-translate-y-0.5 hover:border-[var(--brand-primary)]/70"
                  >
                    <div>
                      <div className="mb-3 flex items-start justify-between gap-2">
                        <h4 className="text-sm font-bold text-[var(--text-primary)]">
                          {c.name}
                        </h4>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                            c.isToday
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-white/60 text-[var(--text-muted)] dark:bg-slate-800/70'
                          )}
                        >
                          <Clock className="h-3 w-3" />
                          {c.updateTime}
                        </span>
                      </div>

                      <div className="mb-3.5 grid grid-cols-2 gap-2.5">
                        <div className="rounded-xl bg-[var(--bg-surface)] px-3 py-2">
                          <p className="text-[10px] font-medium text-[var(--text-secondary)]">
                            Stok Alokasi
                          </p>
                          <p className="mt-0.5 text-lg font-bold text-[var(--brand-primary)]">
                            {formatNumber(c.alokasi)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[var(--bg-surface)] px-3 py-2">
                          <p className="text-[10px] font-medium text-[var(--text-secondary)]">
                            Stok Sell In
                          </p>
                          <p className="mt-0.5 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                            {formatNumber(c.sellIn)}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCanvasserModal(c.name)}
                        className="flex-1 rounded-full bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] px-3 py-2 text-xs font-semibold text-white shadow-xs transition hover:brightness-105"
                      >
                        Lihat Detail
                      </button>
                      <Link
                        href={`/canvasser/${encodeURIComponent(c.name)}`}
                        className="glass-pill inline-flex items-center justify-center rounded-full px-3 py-2 text-xs font-semibold text-[var(--text-secondary)]"
                        title="Buka halaman rinci"
                      >
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Background Studio Modal triggered from Bento Card */}
      <BackgroundStudioModal
        open={bgStudioOpen}
        onClose={() => setBgStudioOpen(false)}
      />

      {/* Modal Rincian Paket Gudang */}
      <Modal
        open={Boolean(selectedProviderModal)}
        onClose={() => setSelectedProviderModal(null)}
        title={`Rincian Stok Paket ${
          selectedProviderModal ? selectedProviderModal.toUpperCase() : ''
        }`}
        size="md"
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                <th className="py-2.5 pr-4">Nama Produk</th>
                <th className="py-2.5 text-right">Total Stok</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {providerModalProducts.length > 0 ? (
                providerModalProducts.map((product) => (
                  <tr key={product.nama}>
                    <td className="py-2.5 pr-4 font-medium text-[var(--text-primary)]">
                      {product.nama}
                    </td>
                    <td className="py-2.5 text-right font-semibold">
                      {formatNumber(product.stok)}
                    </td>
                  </tr>
                ))
              ) : (
                <tr>
                  <td
                    colSpan={2}
                    className="py-6 text-center text-[var(--text-muted)]"
                  >
                    Tidak ada produk paket tersedia.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* Modal Rincian Canvasser */}
      <Modal
        open={Boolean(selectedCanvasserModal)}
        onClose={() => setSelectedCanvasserModal(null)}
        title={`Rincian Stok: ${selectedCanvasserModal ?? ''}`}
        size="lg"
        footer={
          selectedCanvasserModal && (
            <div className="flex justify-end">
              <Link
                href={`/canvasser/${encodeURIComponent(selectedCanvasserModal)}`}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
              >
                <span>Lihat Halaman Rinci</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          )
        }
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                <th className="py-2.5 pr-3">Nama Produk</th>
                <th className="py-2.5 px-2 text-right">Alokasi</th>
                <th className="py-2.5 px-2 text-right">Sell In</th>
                <th className="py-2.5 pl-3 text-right">Operasi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {selectedCanvasserProducts.map((product) => {
                const alokasiItems = product.items.filter(
                  (i) => i.status === 'Alokasi'
                );
                const sellInCount = product.items.filter(
                  (i) => i.status === 'Sell In'
                ).length;

                return (
                  <tr key={product.nama}>
                    <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                      {product.nama}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold text-[var(--brand-primary)]">
                      {formatNumber(alokasiItems.length)}
                    </td>
                    <td className="py-2.5 px-2 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatNumber(sellInCount)}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      {alokasiItems.length > 0 ? (
                        <button
                          type="button"
                          onClick={() =>
                            setQrState({
                              open: true,
                              productName: product.nama,
                              jenis: product.jenis,
                              items: alokasiItems,
                            })
                          }
                          className="glass-pill inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium text-[var(--text-primary)]"
                        >
                          <QrCode className="h-3.5 w-3.5" />
                          <span>Detail SN</span>
                        </button>
                      ) : (
                        <span className="text-xs text-[var(--text-muted)]">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Modal>

      {/* QR Code Modal */}
      <QrCodeModal
        open={qrState.open}
        onClose={() => setQrState((prev) => ({ ...prev, open: false }))}
        productName={qrState.productName}
        jenis={qrState.jenis}
        items={qrState.items}
      />
    </AppShell>
  );
}
