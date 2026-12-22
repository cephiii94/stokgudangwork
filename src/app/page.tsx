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
  Boxes,
  HandCoins,
  Calendar,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Modal } from '@/components/ui/modal';
import { QrCodeModal } from '@/components/qr-code-modal';
import {
  AnnouncementBanner,
  CanvasserHomeWorkspace,
  PaymentSummaryWidget,
  RecentActivityWidget,
} from '@/components/home/home-widgets';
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
      ? 'Selamat pagi'
      : hour < 15
      ? 'Selamat siang'
      : hour < 19
      ? 'Selamat sore'
      : 'Selamat malam';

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
  const [canvasserSearch, setCanvasserSearch] = useState('');
  const [canvasserSort, setCanvasserSort] = useState<CanvasserSortMode>('name');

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
    const menungguExcelCount = pendingUploads.filter(
      (u) => u.matchStatus === 'menunggu_excel'
    ).length;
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

    return {
      belumUploadCount: belumUpload.length,
      belumUploadNominal,
      menungguExcelCount,
      soPerluCekCount,
      updatedTodayCount,
      totalCanvassers: canvasserSummaries.length,
      totalAlokasi,
      totalSellIn,
    };
  }, [paymentRecords, pendingUploads, opnameRecords, canvasserSummaries]);

  const gudangUpdatedAt = data?.updateTimestamps.gudang;
  const gudangIsToday = isDateToday(gudangUpdatedAt);

  const displayName =
    authStatus?.user?.name ||
    authStatus?.user?.canvasserName ||
    (isAdmin ? 'Admin PPU' : 'Tim PPU');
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
      title={isCanvasser ? 'Beranda Canvasser' : 'Beranda Operasional'}
      subtitle={
        isCanvasser
          ? 'Ringkasan harian stok, upload resi payment, dan stock opname Anda'
          : 'Pusat ringkasan harian stok gudang, canvasser, payment, dan stock opname'
      }
    >
      {isError && (
        <div className="mb-6 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
          Gagal memuat data stok dari server. Pastikan koneksi internet aktif
          atau periksa pengaturan database.
        </div>
      )}

      {/* 1. Banner Pengumuman Terbaru */}
      <AnnouncementBanner announcements={data?.announcements ?? []} />

      {/* 2. Sapaan + Aksi Cepat (Quick Actions) */}
      <section className="surface-card mb-6 flex flex-col justify-between gap-4 p-5 lg:flex-row lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3
              suppressHydrationWarning
              className="text-base font-bold text-[var(--text-primary)] sm:text-lg"
            >
              {timeCtx.greeting}, {displayName}
            </h3>
            <span className="rounded-full bg-[var(--brand-primary)]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--brand-primary)]">
              {roleLabel}
            </span>
          </div>
          <p
            suppressHydrationWarning
            className="mt-1 flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"
          >
            <Calendar className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
            <span>{timeCtx.todayLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isCanvasser ? (
            <>
              <Link
                href="/payment"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)]"
              >
                <UploadCloud className="h-3.5 w-3.5" />
                <span>Upload Bukti Resi</span>
              </Link>
              <Link
                href={
                  ownCanvasserName
                    ? `/canvasser/${encodeURIComponent(ownCanvasserName)}`
                    : '/dashboard'
                }
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>Stok & SN Saya</span>
              </Link>
              <Link
                href="/stock-opname"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>Rekap SO</span>
              </Link>
            </>
          ) : (
            <>
              {isAdmin && (
                <Link
                  href="/admin"
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)]"
                >
                  <UploadCloud className="h-3.5 w-3.5" />
                  <span>Sync Excel</span>
                </Link>
              )}
              <Link
                href="/payment"
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition',
                  isAdmin
                    ? 'border border-[var(--border-color)] bg-[var(--bg-page)] text-[var(--text-primary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]'
                    : 'bg-[var(--brand-primary)] text-white shadow-xs hover:bg-[var(--brand-primary-dark)]'
                )}
              >
                <ReceiptText className="h-3.5 w-3.5" />
                <span>Payment & Resi</span>
              </Link>
              <Link
                href="/stock-opname"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
              >
                <ClipboardList className="h-3.5 w-3.5" />
                <span>Rekap SO</span>
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
              >
                <PieChart className="h-3.5 w-3.5" />
                <span>Analisa Stok</span>
              </Link>
            </>
          )}
        </div>
      </section>

      {/* 3. Kartu "Perlu Perhatian" / Status Ringkas */}
      <section className="mb-7 grid grid-cols-2 gap-3.5 lg:grid-cols-4">
        {/* Card 1: Payment Belum Upload */}
        <Link
          href="/payment"
          className="surface-card group flex flex-col justify-between p-4 transition hover:-translate-y-0.5 hover:border-[var(--brand-primary)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              {isCanvasser ? 'Resi Belum Upload' : 'Payment Pending'}
            </span>
            <div
              className={cn(
                'rounded-lg p-1.5',
                alerts.belumUploadCount > 0
                  ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'
                  : 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300'
              )}
            >
              {alerts.belumUploadCount > 0 ? (
                <ReceiptText className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)]">
            {isPaymentsLoading ? '...' : formatNumber(alerts.belumUploadCount)}
          </p>
          <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
            {isPaymentsLoading
              ? 'Memuat...'
              : alerts.belumUploadCount > 0
              ? formatRupiah(alerts.belumUploadNominal)
              : 'Semua resi sudah diupload'}
          </p>
        </Link>

        {/* Card 2: Resi Menunggu Excel */}
        <Link
          href="/payment"
          className="surface-card group flex flex-col justify-between p-4 transition hover:-translate-y-0.5 hover:border-[var(--brand-primary)]"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[var(--text-secondary)]">
              Tunggu Excel
            </span>
            <div className="rounded-lg bg-indigo-100 p-1.5 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300">
              <Hourglass className="h-4 w-4" />
            </div>
          </div>
          <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)]">
            {isPaymentsLoading
              ? '...'
              : formatNumber(alerts.menungguExcelCount)}
          </p>
          <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
            {alerts.menungguExcelCount > 0
              ? 'Resi menunggu pencocokan'
              : 'Tidak ada antrean resi'}
          </p>
        </Link>

        {isCanvasser ? (
          <>
            {/* Card 3 Canvasser: Alokasi Saya */}
            <Link
              href={
                ownCanvasserName
                  ? `/canvasser/${encodeURIComponent(ownCanvasserName)}`
                  : '/dashboard'
              }
              className="surface-card group flex flex-col justify-between p-4 transition hover:-translate-y-0.5 hover:border-[var(--brand-primary)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Alokasi Saya
                </span>
                <div className="rounded-lg bg-blue-100 p-1.5 text-[var(--brand-primary)] dark:bg-blue-900/40">
                  <Boxes className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2.5 text-2xl font-bold text-[var(--brand-primary)]">
                {isLoading ? '...' : formatNumber(alerts.totalAlokasi)}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                {formatNumber(canvasserProducts.length)} jenis produk
              </p>
            </Link>

            {/* Card 4 Canvasser: Sell In Saya */}
            <Link
              href="/stock-opname"
              className="surface-card group flex flex-col justify-between p-4 transition hover:-translate-y-0.5 hover:border-[var(--brand-primary)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Sell In Saya
                </span>
                <div className="rounded-lg bg-emerald-100 p-1.5 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
                  <HandCoins className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2.5 text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {isLoading ? '...' : formatNumber(alerts.totalSellIn)}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                {alerts.soPerluCekCount > 0
                  ? `${alerts.soPerluCekCount} SO perlu cek`
                  : `${formatNumber(opnameRecords.length)} catatan SO`}
              </p>
            </Link>
          </>
        ) : (
          <>
            {/* Card 3 Admin/SPV: SO Perlu Cek */}
            <Link
              href="/stock-opname"
              className="surface-card group flex flex-col justify-between p-4 transition hover:-translate-y-0.5 hover:border-[var(--brand-primary)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  SO Perlu Cek
                </span>
                <div
                  className={cn(
                    'rounded-lg p-1.5',
                    alerts.soPerluCekCount > 0
                      ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300'
                      : 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300'
                  )}
                >
                  {alerts.soPerluCekCount > 0 ? (
                    <AlertTriangle className="h-4 w-4" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                </div>
              </div>
              <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)]">
                {isOpnamesLoading ? '...' : formatNumber(alerts.soPerluCekCount)}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                {alerts.soPerluCekCount > 0
                  ? 'Ada selisih fisik vs sistem'
                  : `Dari ${formatNumber(opnameRecords.length)} rekap SO`}
              </p>
            </Link>

            {/* Card 4 Admin/SPV: Update Hari Ini */}
            <a
              href="#stok-canvasser"
              className="surface-card group flex flex-col justify-between p-4 transition hover:-translate-y-0.5 hover:border-[var(--brand-primary)]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--text-secondary)]">
                  Update Hari Ini
                </span>
                <div
                  className={cn(
                    'rounded-lg p-1.5',
                    gudangIsToday
                      ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300'
                      : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                  )}
                >
                  <Clock className="h-4 w-4" />
                </div>
              </div>
              <p className="mt-2.5 text-2xl font-bold text-[var(--text-primary)]">
                {isLoading
                  ? '...'
                  : `${alerts.updatedTodayCount}/${alerts.totalCanvassers}`}
              </p>
              <p className="mt-1 truncate text-[11px] text-[var(--text-muted)]">
                Gudang:{' '}
                <span
                  className={cn(
                    'font-semibold',
                    gudangIsToday
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  )}
                >
                  {gudangIsToday ? 'Sudah update' : 'Belum hari ini'}
                </span>
              </p>
            </a>
          </>
        )}
      </section>

      {/* 4. Konten Utama sesuai Role */}
      {isCanvasser ? (
        <CanvasserHomeWorkspace
          canvasserName={ownCanvasserName}
          products={canvasserProducts}
          payments={paymentRecords}
          opnames={opnameRecords}
          updateTime={ownUpdateTime}
          isStockLoading={isLoading}
          isPaymentsLoading={isPaymentsLoading}
          onOpenQr={({ productName, jenis, items }) =>
            setQrState({ open: true, productName, jenis, items })
          }
        />
      ) : (
        <>
          {/* Ringkasan Payment & Aktivitas Terbaru */}
          <section className="mb-8 grid gap-6 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <PaymentSummaryWidget
                records={paymentRecords}
                pendingUploads={pendingUploads}
                isLoading={isPaymentsLoading}
                currentMonthPrefix={timeCtx.currentMonthPrefix}
                currentMonthLabel={timeCtx.currentMonthLabel}
              />
            </div>
            <div className="lg:col-span-5">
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

          {/* Section Stok Gudang */}
          <section className="mb-8">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="h-5 w-5 text-[var(--brand-primary)]" />
                <h3 className="text-base font-semibold text-[var(--text-primary)] sm:text-lg">
                  Stok Gudang
                </h3>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium',
                    gudangIsToday
                      ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                      : 'border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-muted)]'
                  )}
                >
                  <Clock className="h-3.5 w-3.5" />
                  {isLoading
                    ? 'Memuat...'
                    : `Diperbarui: ${gudangUpdatedAt || 'Tidak ditemukan'}`}
                </span>
                <Link
                  href="/dashboard"
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1 text-xs font-semibold text-[var(--brand-primary)] transition hover:border-[var(--brand-primary)]"
                >
                  <span>Rincian</span>
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            </div>

            {/* Filter Pills */}
            <div className="mb-5 flex flex-wrap items-center gap-3">
              <div className="inline-flex rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-1">
                {(
                  [
                    ['kartu-perdana', 'KARTU PERDANA'],
                    ['voucher', 'VOUCHER'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setJenisFilter(val)}
                    className={cn(
                      'rounded-lg px-3.5 py-1.5 text-xs font-semibold transition',
                      jenisFilter === val
                        ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                        : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="inline-flex rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-1">
                {(
                  [
                    ['kosongan', 'KOSONGAN'],
                    ['paket', 'PAKET'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setTipeFilter(val)}
                    className={cn(
                      'rounded-lg px-3.5 py-1.5 text-xs font-semibold transition',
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

            {/* Summary Cards */}
            {isLoading ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="surface-card h-28 animate-pulse bg-slate-200/60 dark:bg-slate-800/60"
                  />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
                {gudangCards.map((card) => (
                  <div
                    key={card.key}
                    onClick={() => {
                      if (card.clickable && card.providerKey) {
                        setSelectedProviderModal(card.providerKey);
                      }
                    }}
                    className={cn(
                      'surface-card flex flex-col justify-between p-5 transition',
                      card.clickable &&
                        'cursor-pointer hover:-translate-y-0.5 hover:border-[var(--brand-primary)]'
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                        {card.label}
                      </span>
                      {card.clickable && (
                        <ChevronRight className="h-4 w-4 text-[var(--brand-primary)]" />
                      )}
                    </div>
                    <p className="mt-3 text-2xl font-bold text-[var(--text-primary)] sm:text-3xl">
                      {formatNumber(card.amount)}
                    </p>
                    {card.clickable && (
                      <span className="mt-1 text-[11px] font-medium text-[var(--brand-primary)]">
                        Klik untuk rincian paket
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Section Stok Canvasser dengan Search & Sort */}
          <section id="stok-canvasser">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Users className="h-5 w-5 text-[var(--brand-primary)]" />
                <div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)] sm:text-lg">
                    Stok Canvasser
                  </h3>
                  <p className="text-xs text-[var(--text-muted)]">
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
                    className="w-44 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] sm:w-52"
                  />
                </div>
                <select
                  value={canvasserSort}
                  onChange={(e) =>
                    setCanvasserSort(e.target.value as CanvasserSortMode)
                  }
                  aria-label="Urutkan canvasser"
                  className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="name">Urut: Nama (A-Z)</option>
                  <option value="alokasi">Urut: Alokasi Terbanyak</option>
                  <option value="sellin">Urut: Sell In Terbanyak</option>
                  <option value="stale">Urut: Belum Update Hari Ini</option>
                </select>
              </div>
            </div>

            {isLoading ? (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((n) => (
                  <div
                    key={n}
                    className="surface-card h-44 animate-pulse bg-slate-200/60 dark:bg-slate-800/60"
                  />
                ))}
              </div>
            ) : visibleCanvassers.length === 0 ? (
              <div className="surface-card p-8 text-center text-sm text-[var(--text-muted)]">
                {canvasserSearch.trim()
                  ? `Tidak ada canvasser dengan nama "${canvasserSearch}".`
                  : 'Belum ada data stok canvasser.'}
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {visibleCanvassers.map((c) => (
                  <div
                    key={c.name}
                    className="surface-card flex flex-col justify-between p-5 transition hover:border-[var(--brand-primary)]/60"
                  >
                    <div>
                      <div className="mb-4 flex items-start justify-between gap-2">
                        <h4 className="text-base font-bold text-[var(--text-primary)]">
                          {c.name}
                        </h4>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
                            c.isToday
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                          )}
                        >
                          <Clock className="h-3 w-3" />
                          {c.updateTime}
                        </span>
                      </div>

                      <div className="mb-4 grid grid-cols-2 gap-3">
                        <div className="rounded-xl bg-[var(--bg-page)] p-3">
                          <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                            Stok Alokasi
                          </p>
                          <p className="mt-0.5 text-xl font-bold text-[var(--brand-primary)]">
                            {formatNumber(c.alokasi)}
                          </p>
                        </div>
                        <div className="rounded-xl bg-[var(--bg-page)] p-3">
                          <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                            Stok Sell In
                          </p>
                          <p className="mt-0.5 text-xl font-bold text-emerald-600 dark:text-emerald-400">
                            {formatNumber(c.sellIn)}
                          </p>
                        </div>
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedCanvasserModal(c.name)}
                        className="flex-1 rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
                      >
                        Lihat Detail
                      </button>
                      <Link
                        href={`/canvasser/${encodeURIComponent(c.name)}`}
                        className="inline-flex items-center justify-center rounded-xl border border-[var(--border-color)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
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
        </>
      )}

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
                className="inline-flex items-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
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
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-color)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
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
