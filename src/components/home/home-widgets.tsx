'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  Hourglass,
  Info,
  Package,
  QrCode,
  ReceiptText,
  Search,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { cn, formatNumber, formatRupiah } from '@/lib/utils';
import type {
  Announcement,
  CanvasserProductGroup,
  PaymentRecord,
  PaymentUploadRecord,
  SerialNumberItem,
  StockOpnameRecord,
  SyncLogEntry,
} from '@/types/stock';

function formatShortDateTime(iso?: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatYmdShort(ymd?: string | null): string {
  if (!ymd) return '-';
  const parts = ymd.split('-');
  if (parts.length !== 3) return ymd;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return ymd;
  return d.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function AnnouncementBanner({
  announcements,
}: {
  announcements: Announcement[];
}) {
  const [dismissedId, setDismissedId] = useState<string | null>(null);

  const featured = useMemo(() => {
    if (!announcements.length) return null;
    const priority = announcements.find(
      (a) => a.tipe === 'penting' || a.tipe === 'perbaikan'
    );
    return priority ?? announcements[0];
  }, [announcements]);

  if (!featured || dismissedId === featured.id) return null;

  const isPenting = featured.tipe === 'penting';
  const isPerbaikan = featured.tipe === 'perbaikan';
  const Icon = isPenting ? AlertTriangle : isPerbaikan ? Wrench : Info;

  return (
    <div
      className={cn(
        'mb-6 flex items-start justify-between gap-3 rounded-2xl border px-4 py-3.5 text-sm shadow-xs',
        isPenting
          ? 'border-rose-200 bg-rose-50/90 text-rose-900 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-100'
          : isPerbaikan
          ? 'border-amber-200 bg-amber-50/90 text-amber-900 dark:border-amber-900/70 dark:bg-amber-950/40 dark:text-amber-100'
          : 'border-blue-200 bg-blue-50/90 text-blue-950 dark:border-blue-900/70 dark:bg-blue-950/40 dark:text-blue-100'
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          className={cn(
            'mt-0.5 shrink-0 rounded-xl p-2',
            isPenting
              ? 'bg-rose-100 text-rose-600 dark:bg-rose-900/60 dark:text-rose-300'
              : isPerbaikan
              ? 'bg-amber-100 text-amber-600 dark:bg-amber-900/60 dark:text-amber-300'
              : 'bg-blue-100 text-blue-600 dark:bg-blue-900/60 dark:text-blue-300'
          )}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">{featured.judul}</span>
            {featured.tanggal && (
              <span className="rounded-full bg-black/5 px-2 py-0.5 text-[11px] font-medium opacity-80 dark:bg-white/10">
                {featured.tanggal}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed opacity-90">
            {featured.isi}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setDismissedId(featured.id)}
        className="shrink-0 rounded-lg p-1 opacity-70 transition hover:bg-black/5 hover:opacity-100 dark:hover:bg-white/10"
        aria-label="Tutup pengumuman"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}

export function PaymentSummaryWidget({
  records,
  pendingUploads,
  isLoading,
  currentMonthPrefix,
  currentMonthLabel,
}: {
  records: PaymentRecord[];
  pendingUploads: PaymentUploadRecord[];
  isLoading: boolean;
  currentMonthPrefix: string;
  currentMonthLabel: string;
}) {
  const [scope, setScope] = useState<'month' | 'all'>('month');

  const stats = useMemo(() => {
    const filteredRecords =
      scope === 'month'
        ? records.filter((r) => r.date?.startsWith(currentMonthPrefix))
        : records;

    const filteredPending =
      scope === 'month'
        ? pendingUploads.filter(
            (u) =>
              u.matchStatus === 'menunggu_excel' &&
              u.targetDate?.startsWith(currentMonthPrefix)
          )
        : pendingUploads.filter((u) => u.matchStatus === 'menunggu_excel');

    let totalNominal = 0;
    let sudahNominal = 0;
    let belumNominal = 0;
    let sudahCount = 0;
    let belumCount = 0;

    for (const r of filteredRecords) {
      const nom = Number(r.nominal || 0);
      totalNominal += nom;
      if (r.status === 'sudah_upload') {
        sudahCount++;
        sudahNominal += nom;
      } else {
        belumCount++;
        belumNominal += nom;
      }
    }

    const totalCount = filteredRecords.length;
    const uploadPercent =
      totalCount > 0 ? Math.round((sudahCount / totalCount) * 100) : 0;

    return {
      totalCount,
      totalNominal,
      sudahCount,
      sudahNominal,
      belumCount,
      belumNominal,
      pendingCount: filteredPending.length,
      uploadPercent,
    };
  }, [records, pendingUploads, scope, currentMonthPrefix]);

  return (
    <div className="surface-card flex flex-col justify-between p-5">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-emerald-100 p-2 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
              <Wallet className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] sm:text-base">
                Ringkasan Payment & Resi
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                {scope === 'month'
                  ? `Periode ${currentMonthLabel}`
                  : 'Seluruh periode tersimpan'}
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-0.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={cn(
                'rounded-lg px-2.5 py-1 transition',
                scope === 'month'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              Bulan Ini
            </button>
            <button
              type="button"
              onClick={() => setScope('all')}
              className={cn(
                'rounded-lg px-2.5 py-1 transition',
                scope === 'all'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              Semua
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-3">
            <div className="h-12 animate-pulse rounded-xl bg-slate-200/60 dark:bg-slate-800/60" />
            <div className="grid grid-cols-3 gap-3">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-16 animate-pulse rounded-xl bg-slate-200/60 dark:bg-slate-800/60"
                />
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-2 rounded-xl bg-[var(--bg-page)] p-3.5">
              <div>
                <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                  Total Nominal Payment
                </p>
                <p className="mt-0.5 text-xl font-bold text-[var(--text-primary)] sm:text-2xl">
                  {formatRupiah(stats.totalNominal)}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  {stats.uploadPercent}% Terverifikasi Resi
                </p>
                <p className="text-[11px] text-[var(--text-muted)]">
                  {formatNumber(stats.totalCount)} baris transaksi
                </p>
              </div>
            </div>

            {/* Progress Bar */}
            <div className="mb-4">
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${stats.uploadPercent}%` }}
                />
              </div>
            </div>

            {/* Breakdown */}
            <div className="grid grid-cols-3 gap-2.5">
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Sudah Upload
                </p>
                <p className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {formatNumber(stats.sudahCount)}
                </p>
                <p className="truncate text-[10px] text-[var(--text-muted)]">
                  {formatRupiah(stats.sudahNominal)}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Belum Upload
                </p>
                <p className="mt-0.5 text-base font-bold text-amber-600 dark:text-amber-400">
                  {formatNumber(stats.belumCount)}
                </p>
                <p className="truncate text-[10px] text-[var(--text-muted)]">
                  {formatRupiah(stats.belumNominal)}
                </p>
              </div>
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3">
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Tunggu Excel
                </p>
                <p className="mt-0.5 text-base font-bold text-indigo-600 dark:text-indigo-400">
                  {formatNumber(stats.pendingCount)}
                </p>
                <p className="truncate text-[10px] text-[var(--text-muted)]">
                  Resi masuk awal
                </p>
              </div>
            </div>

            {scope === 'month' &&
              stats.totalCount === 0 &&
              records.length > 0 && (
                <p className="mt-3 text-[11px] text-[var(--text-muted)]">
                  Belum ada transaksi pada {currentMonthLabel}. Klik{' '}
                  <button
                    type="button"
                    onClick={() => setScope('all')}
                    className="font-semibold text-[var(--brand-primary)] underline"
                  >
                    Semua
                  </button>{' '}
                  untuk melihat seluruh periode ({formatNumber(records.length)}{' '}
                  baris).
                </p>
              )}
          </>
        )}
      </div>

      <div className="mt-4 flex justify-end border-t border-[var(--border-color)] pt-3">
        <Link
          href="/payment"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary)] transition hover:underline"
        >
          <span>Kelola Payment & Resi</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

export function RecentActivityWidget({
  isAdmin,
  syncLogs,
  opnames,
  pendingUploads,
  isLoading,
}: {
  isAdmin: boolean;
  syncLogs: SyncLogEntry[];
  opnames: StockOpnameRecord[];
  pendingUploads: PaymentUploadRecord[];
  isLoading: boolean;
}) {
  const [tab, setTab] = useState<'opname' | 'resi' | 'sync'>(
    isAdmin ? 'sync' : 'opname'
  );

  const activeTab = !isAdmin && tab === 'sync' ? 'opname' : tab;

  const recentOpnames = useMemo(() => opnames.slice(0, 4), [opnames]);
  const recentSyncs = useMemo(() => syncLogs.slice(0, 4), [syncLogs]);
  const recentResi = useMemo(
    () =>
      pendingUploads
        .filter((u) => u.matchStatus === 'menunggu_excel')
        .slice(0, 4),
    [pendingUploads]
  );

  return (
    <div className="surface-card flex flex-col justify-between p-5">
      <div>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="rounded-xl bg-blue-100 p-2 text-[var(--brand-primary)] dark:bg-blue-900/40">
              <Clock className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[var(--text-primary)] sm:text-base">
                Aktivitas Terbaru
              </h3>
              <p className="text-[11px] text-[var(--text-muted)]">
                Ringkasan update terakhir lintas modul
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-0.5 text-[11px] font-semibold">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setTab('sync')}
                className={cn(
                  'rounded-lg px-2.5 py-1 transition',
                  activeTab === 'sync'
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                Sync
              </button>
            )}
            <button
              type="button"
              onClick={() => setTab('opname')}
              className={cn(
                'rounded-lg px-2.5 py-1 transition',
                activeTab === 'opname'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              SO
            </button>
            <button
              type="button"
              onClick={() => setTab('resi')}
              className={cn(
                'rounded-lg px-2.5 py-1 transition',
                activeTab === 'resi'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              Resi
            </button>
          </div>
        </div>

        {isLoading ? (
          <div className="space-y-2.5">
            {[1, 2, 3].map((n) => (
              <div
                key={n}
                className="h-14 animate-pulse rounded-xl bg-slate-200/60 dark:bg-slate-800/60"
              />
            ))}
          </div>
        ) : activeTab === 'sync' ? (
          recentSyncs.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              Belum ada riwayat sinkronisasi Excel.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {recentSyncs.map((log) => (
                <li
                  key={log.id}
                  className="flex items-start justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3"
                >
                  <div className="flex min-w-0 items-start gap-2.5">
                    <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {log.fileName || log.source}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {log.uploadedBy || 'Admin'} •{' '}
                        {formatShortDateTime(log.createdAt)}
                      </p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                    {log.paymentsCount > 0
                      ? `${log.paymentsCount} pay`
                      : log.canvasserItemsCount > 0
                      ? `${log.canvasserItemsCount} SN`
                      : `${log.gudangCount} SKU`}
                  </span>
                </li>
              ))}
            </ul>
          )
        ) : activeTab === 'opname' ? (
          recentOpnames.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              Belum ada catatan Stock Opname.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {recentOpnames.map((so) => {
                const perluCek = so.status === 'perlu_cek';
                return (
                  <li
                    key={so.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <ClipboardList className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                          {so.location}{' '}
                          <span className="font-normal text-[var(--text-muted)]">
                            ({so.kode})
                          </span>
                        </p>
                        <p className="text-[11px] text-[var(--text-muted)]">
                          {formatYmdShort(so.date)} • {so.items.length} produk
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        perluCek
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                      )}
                    >
                      {perluCek ? 'Perlu Cek' : 'Valid'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )
        ) : recentResi.length === 0 ? (
          <p className="py-8 text-center text-xs text-[var(--text-muted)]">
            Tidak ada resi yang menunggu pencocokan Excel.
          </p>
        ) : (
          <ul className="space-y-2.5">
            {recentResi.map((u) => (
              <li
                key={u.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3"
              >
                <div className="flex min-w-0 items-start gap-2.5">
                  <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-indigo-500" />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {u.canvasserName || u.senderName}
                    </p>
                    <p className="truncate text-[11px] text-[var(--text-muted)]">
                      Target {formatYmdShort(u.targetDate)} • {u.resiFilename}
                    </p>
                  </div>
                </div>
                <span className="shrink-0 rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                  Menunggu
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="mt-4 flex justify-end border-t border-[var(--border-color)] pt-3">
        <Link
          href={
            activeTab === 'sync'
              ? '/admin'
              : activeTab === 'opname'
              ? '/stock-opname'
              : '/payment'
          }
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary)] transition hover:underline"
        >
          <span>
            {activeTab === 'sync'
              ? 'Buka Admin & Riwayat Sync'
              : activeTab === 'opname'
              ? 'Lihat Semua Rekap SO'
              : 'Lihat Resi di Payment'}
          </span>
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}

export function CanvasserHomeWorkspace({
  canvasserName,
  products,
  payments,
  opnames,
  updateTime,
  isStockLoading,
  isPaymentsLoading,
  onOpenQr,
}: {
  canvasserName: string;
  products: CanvasserProductGroup[];
  payments: PaymentRecord[];
  opnames: StockOpnameRecord[];
  updateTime: string;
  isStockLoading: boolean;
  isPaymentsLoading: boolean;
  onOpenQr: (payload: {
    productName: string;
    jenis?: string;
    items: SerialNumberItem[];
  }) => void;
}) {
  const [productSearch, setProductSearch] = useState('');

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = q
      ? products.filter((p) => p.nama.toLowerCase().includes(q))
      : products;
    return [...list].sort((a, b) => {
      const alokasiA = a.items.filter((i) => i.status === 'Alokasi').length;
      const alokasiB = b.items.filter((i) => i.status === 'Alokasi').length;
      if (alokasiB !== alokasiA) return alokasiB - alokasiA;
      return a.nama.localeCompare(b.nama);
    });
  }, [products, productSearch]);

  const prioritizedPayments = useMemo(() => {
    return [...payments]
      .sort((a, b) => {
        if (a.status === 'belum_upload' && b.status !== 'belum_upload') {
          return -1;
        }
        if (b.status === 'belum_upload' && a.status !== 'belum_upload') {
          return 1;
        }
        return (b.date || '').localeCompare(a.date || '');
      })
      .slice(0, 5);
  }, [payments]);

  const recentOpnames = useMemo(() => opnames.slice(0, 3), [opnames]);

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Kiri: Daftar Produk Alokasi & Sell In + Tombol QR langsung */}
      <section className="surface-card flex flex-col justify-between overflow-hidden lg:col-span-7">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
            <div>
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-[var(--brand-primary)]" />
                <h3 className="text-sm font-semibold text-[var(--text-primary)] sm:text-base">
                  Stok Produk Saya ({products.length})
                </h3>
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Diperbarui: {updateTime || 'Belum tersedia'}
              </p>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={productSearch}
                onChange={(e) => setProductSearch(e.target.value)}
                placeholder="Cari produk saya..."
                className="w-44 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] sm:w-52"
              />
            </div>
          </div>

          <div className="max-h-[420px] overflow-x-auto overflow-y-auto">
            <table className="w-full text-left text-sm">
              <thead className="sticky top-0 bg-[var(--bg-surface)]">
                <tr className="border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                  <th className="px-5 py-3">Produk</th>
                  <th className="px-3 py-3 text-right">Alokasi</th>
                  <th className="px-3 py-3 text-right">Sell In</th>
                  <th className="px-5 py-3 text-right">SN / QR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {isStockLoading ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-5 py-8 text-center text-xs text-[var(--text-muted)]"
                    >
                      Memuat stok produk...
                    </td>
                  </tr>
                ) : filteredProducts.length === 0 ? (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-5 py-8 text-center text-xs text-[var(--text-muted)]"
                    >
                      Belum ada data produk stok untuk akun Anda.
                    </td>
                  </tr>
                ) : (
                  filteredProducts.map((product) => {
                    const alokasiItems = product.items.filter(
                      (i) => i.status === 'Alokasi'
                    );
                    const sellInCount = product.items.filter(
                      (i) => i.status === 'Sell In'
                    ).length;

                    return (
                      <tr
                        key={`${product.canvasser}-${product.nama}`}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">
                          {product.nama}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-[var(--brand-primary)]">
                          {formatNumber(alokasiItems.length)}
                        </td>
                        <td className="px-3 py-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                          {formatNumber(sellInCount)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          {alokasiItems.length > 0 ? (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenQr({
                                  productName: product.nama,
                                  jenis: product.jenis,
                                  items: alokasiItems,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                            >
                              <QrCode className="h-3.5 w-3.5" />
                              <span>SN</span>
                            </button>
                          ) : (
                            <span className="text-xs text-[var(--text-muted)]">
                              -
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="flex items-center justify-between border-t border-[var(--border-color)] px-5 py-3">
          <span className="text-[11px] text-[var(--text-muted)]">
            Klik tombol SN untuk lihat daftar & QR Code
          </span>
          {canvasserName && (
            <Link
              href={`/canvasser/${encodeURIComponent(canvasserName)}`}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-primary)] hover:underline"
            >
              <span>Halaman Rinci</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
        </div>
      </section>

      {/* Kanan: Payment Terbaru & Riwayat SO Saya */}
      <div className="space-y-6 lg:col-span-5">
        <section className="surface-card p-5">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ReceiptText className="h-4 w-4 text-[var(--brand-primary)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Payment Terbaru Saya
              </h3>
            </div>
            <Link
              href="/payment"
              className="text-xs font-semibold text-[var(--brand-primary)] hover:underline"
            >
              Upload Resi →
            </Link>
          </div>

          {isPaymentsLoading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-14 animate-pulse rounded-xl bg-slate-200/60 dark:bg-slate-800/60"
                />
              ))}
            </div>
          ) : prioritizedPayments.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--text-muted)]">
              Belum ada tagihan payment atas nama Anda.
            </p>
          ) : (
            <ul className="space-y-2.5">
              {prioritizedPayments.map((pay) => {
                const isUploaded = pay.status === 'sudah_upload';
                return (
                  <li
                    key={pay.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {pay.productName || 'Payment'}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {formatYmdShort(pay.date)} •{' '}
                        {formatRupiah(pay.nominal)}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        isUploaded
                          ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                      )}
                    >
                      {isUploaded ? (
                        <CheckCircle2 className="h-3 w-3" />
                      ) : (
                        <Clock className="h-3 w-3" />
                      )}
                      <span>{isUploaded ? 'Sudah' : 'Belum'}</span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="surface-card p-5">
          <div className="mb-3.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-[var(--brand-primary)]" />
              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                Rekap SO Terakhir
              </h3>
            </div>
            <Link
              href="/stock-opname"
              className="text-xs font-semibold text-[var(--brand-primary)] hover:underline"
            >
              Semua SO →
            </Link>
          </div>

          {recentOpnames.length === 0 ? (
            <p className="py-5 text-center text-xs text-[var(--text-muted)]">
              Belum ada catatan Stock Opname.
            </p>
          ) : (
            <ul className="space-y-2">
              {recentOpnames.map((so) => {
                const perluCek = so.status === 'perlu_cek';
                return (
                  <li
                    key={so.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {so.kode}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        {formatYmdShort(so.date)} • {so.items.length} item
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        perluCek
                          ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                          : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                      )}
                    >
                      {perluCek ? 'Perlu Cek' : 'Valid'}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
