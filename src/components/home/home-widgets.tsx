'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  Hourglass,
  ImagePlus,
  Info,
  Moon,
  Package,
  Palette,
  QrCode,
  ReceiptText,
  RotateCcw,
  Search,
  Sparkles,
  Sun,
  UploadCloud,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { useBackground, useTheme, useToast } from '@/components/providers';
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

/* Reusable Pastel Glass Toggle Switch (matches wireframe switches) */
export function GlassToggleSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: () => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={onChange}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border p-0.5 transition-all duration-200',
        checked
          ? 'border-blue-300/80 bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] shadow-inner'
          : 'border-[var(--border-color)] bg-white/60 dark:bg-slate-800/70'
      )}
    >
      <span
        className={cn(
          'inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform duration-200',
          checked ? 'translate-x-5' : 'translate-x-0.5'
        )}
      />
    </button>
  );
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
        'glass-panel mb-3.5 flex items-start justify-between gap-3 rounded-[20px] px-4 py-3 text-sm',
        isPenting
          ? 'border-rose-300/70 text-rose-900 dark:border-rose-700/50 dark:text-rose-100'
          : isPerbaikan
          ? 'border-amber-300/70 text-amber-900 dark:border-amber-700/50 dark:text-amber-100'
          : 'text-[var(--text-primary)]'
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <div
          className={cn(
            'mt-0.5 shrink-0 rounded-full p-2',
            isPenting
              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
              : isPerbaikan
              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
              : 'bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]'
          )}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold sm:text-sm">
              {featured.judul}
            </span>
            {featured.tanggal && (
              <span className="rounded-full bg-[var(--brand-primary)]/12 px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-primary)]">
                {featured.tanggal}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed opacity-85">
            {featured.isi}
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={() => setDismissedId(featured.id)}
        className="shrink-0 rounded-full p-1.5 opacity-70 transition hover:bg-white/60 hover:opacity-100 dark:hover:bg-slate-800/60"
        aria-label="Tutup pengumuman"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

/* =========================================================================
 * PANEL 3 (Bottom-Left Medium Bento): Ringkasan Payment & Resi
 * ========================================================================= */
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

    const pendingGroupKeys = new Set<string>();
    for (const u of filteredPending) {
      const canvPart = (u.canvasserId || u.canvasserName).trim().toLowerCase();
      pendingGroupKeys.add(`${u.targetDate}::${canvPart}`);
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
      pendingCount: pendingGroupKeys.size,
      pendingFileCount: filteredPending.length,
      uploadPercent,
    };
  }, [records, pendingUploads, scope, currentMonthPrefix]);

  return (
    <div className="glass-panel flex h-full flex-col justify-between p-4 sm:p-5">
      <div>
        {/* Top Row: Title + Subtitle + Scope Pill Toggle */}
        <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/12 px-2.5 py-0.5 text-[11px] font-bold text-[var(--brand-primary)]">
              <Wallet className="h-3 w-3" />
              Ringkasan Payment
            </span>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              {scope === 'month'
                ? `Periode ${currentMonthLabel}`
                : 'Seluruh periode tersimpan'}
            </p>
          </div>

          <div className="glass-subcard inline-flex rounded-full p-0.5 text-[10px] font-semibold">
            <button
              type="button"
              onClick={() => setScope('month')}
              className={cn(
                'rounded-full px-2.5 py-1 transition',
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
                'rounded-full px-2.5 py-1 transition',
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
            <div className="h-14 animate-pulse rounded-2xl bg-blue-200/40 dark:bg-slate-800/60" />
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3].map((n) => (
                <div
                  key={n}
                  className="h-16 animate-pulse rounded-2xl bg-blue-200/40 dark:bg-slate-800/60"
                />
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Total Nominal
                </p>
                <p className="mt-0.5 text-xl font-bold tracking-tight text-[var(--text-primary)] sm:text-2xl">
                  {formatRupiah(stats.totalNominal)}
                </p>
              </div>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                {stats.uploadPercent}% Valid
              </span>
            </div>

            {/* 3 Breakdown Chips */}
            <div className="grid grid-cols-3 gap-2">
              <div className="glass-subcard rounded-2xl p-2.5">
                <p className="truncate text-[10px] font-medium text-[var(--text-secondary)]">
                  Sudah Resi
                </p>
                <p className="mt-0.5 text-base font-bold text-emerald-600 dark:text-emerald-400">
                  {formatNumber(stats.sudahCount)}
                </p>
                <p className="truncate text-[9px] text-[var(--text-muted)]">
                  {formatRupiah(stats.sudahNominal)}
                </p>
              </div>
              <div className="glass-subcard rounded-2xl p-2.5">
                <p className="truncate text-[10px] font-medium text-[var(--text-secondary)]">
                  Belum Resi
                </p>
                <p className="mt-0.5 text-base font-bold text-amber-600 dark:text-amber-400">
                  {formatNumber(stats.belumCount)}
                </p>
                <p className="truncate text-[9px] text-[var(--text-muted)]">
                  {formatRupiah(stats.belumNominal)}
                </p>
              </div>
              <div className="glass-subcard rounded-2xl p-2.5">
                <p className="truncate text-[10px] font-medium text-[var(--text-secondary)]">
                  Tunggu Excel
                </p>
                <p className="mt-0.5 text-base font-bold text-[var(--brand-primary)]">
                  {formatNumber(stats.pendingCount)}
                </p>
                <p className="truncate text-[9px] text-[var(--text-muted)]">
                  {stats.pendingFileCount > stats.pendingCount
                    ? `${formatNumber(stats.pendingFileCount)} bukti masuk`
                    : 'Resi masuk'}
                </p>
              </div>
            </div>

            {scope === 'month' &&
              stats.totalCount === 0 &&
              records.length > 0 && (
                <p className="mt-2.5 text-[11px] text-[var(--text-muted)]">
                  Kosong di {currentMonthLabel}.{' '}
                  <button
                    type="button"
                    onClick={() => setScope('all')}
                    className="font-semibold text-[var(--brand-primary)] underline"
                  >
                    Lihat semua ({formatNumber(records.length)})
                  </button>
                </p>
              )}
          </>
        )}
      </div>

      {/* Wireframe Bottom Section: Left Pill + Right Stat + Sleek Bottom Progress Bar */}
      <div className="mt-4 space-y-2 pt-2">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/payment"
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-semibold text-[var(--brand-primary)]"
          >
            <span>Kelola Payment</span>
            <ArrowRight className="h-3 w-3" />
          </Link>
          <span className="text-[11px] font-semibold text-[var(--text-secondary)]">
            {formatNumber(stats.totalCount)} transaksi
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200/50 dark:bg-slate-800/80">
          <div
            className="h-full rounded-full bg-gradient-to-r from-[#6cb0ff] via-[#4a90e2] to-emerald-400 transition-all duration-500"
            style={{ width: `${Math.max(stats.uploadPercent, 4)}%` }}
          />
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
 * PANEL 2 (Top-Right Vertical List Bento): Aktivitas Terbaru
 * Matches wireframe: Header pill + 4 rows with circular avatars + 1 highlighted pill + bottom full button
 * ========================================================================= */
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
  const [selectedIdx, setSelectedIdx] = useState<number>(2);

  const activeTab = !isAdmin && tab === 'sync' ? 'opname' : tab;

  const listItems = useMemo(() => {
    if (activeTab === 'sync') {
      return syncLogs.slice(0, 4).map((log) => ({
        id: log.id,
        title: log.fileName || log.source,
        subtitle: `${log.uploadedBy || 'Admin'} • ${formatShortDateTime(log.createdAt)}`,
        badge:
          log.paymentsCount > 0
            ? `${log.paymentsCount} pay`
            : log.canvasserItemsCount > 0
            ? `${log.canvasserItemsCount} SN`
            : `${log.gudangCount} SKU`,
        icon: FileSpreadsheet,
      }));
    }
    if (activeTab === 'opname') {
      return opnames.slice(0, 4).map((so) => ({
        id: so.id,
        title: `${so.location} (${so.kode})`,
        subtitle: `${formatYmdShort(so.date)} • ${so.items.length} produk`,
        badge: so.status === 'perlu_cek' ? 'Cek' : 'Valid',
        icon: ClipboardList,
      }));
    }
    return pendingUploads
      .filter((u) => u.matchStatus === 'menunggu_excel')
      .slice(0, 4)
      .map((u) => ({
        id: u.id,
        title: u.canvasserName || u.senderName,
        subtitle: `${formatYmdShort(u.targetDate)} • ${u.resiFilename}`,
        badge: 'Antre',
        icon: Hourglass,
      }));
  }, [activeTab, syncLogs, opnames, pendingUploads]);

  const effectiveActiveIdx =
    listItems.length === 0
      ? -1
      : selectedIdx < listItems.length
      ? selectedIdx
      : 0;

  return (
    <div className="glass-panel flex h-full flex-col justify-between p-4 sm:p-5">
      <div>
        {/* Header Pill + Compact Segmented Tabs */}
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/12 px-3 py-1 text-[11px] font-bold text-[var(--brand-primary)]">
            <Clock className="h-3.5 w-3.5" />
            Aktivitas
          </span>

          <div className="glass-subcard inline-flex rounded-full p-0.5 text-[10px] font-semibold">
            {isAdmin && (
              <button
                type="button"
                onClick={() => setTab('sync')}
                className={cn(
                  'rounded-full px-2.5 py-1 transition',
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
                'rounded-full px-2.5 py-1 transition',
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
                'rounded-full px-2.5 py-1 transition',
                activeTab === 'resi'
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              )}
            >
              Resi
            </button>
          </div>
        </div>

        {/* 4-Row Vertical List with Circular Avatars & Highlighted Pill Row */}
        {isLoading ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-14 animate-pulse rounded-full bg-blue-200/40 dark:bg-slate-800/60"
              />
            ))}
          </div>
        ) : listItems.length === 0 ? (
          <div className="glass-subcard flex min-h-[210px] flex-col items-center justify-center rounded-2xl p-5 text-center">
            <Clock className="mb-2 h-6 w-6 text-[var(--brand-primary)]/60" />
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {activeTab === 'sync'
                ? 'Belum ada riwayat sync Excel.'
                : activeTab === 'opname'
                ? 'Belum ada catatan Stock Opname.'
                : 'Tidak ada resi yang menunggu.'}
            </p>
          </div>
        ) : (
          <ul className="space-y-2">
            {listItems.map((item, idx) => {
              const Icon = item.icon;
              const isHighlighted = idx === effectiveActiveIdx;
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={cn(
                      'flex w-full items-center justify-between gap-2.5 px-2.5 py-2 text-left transition-all duration-200',
                      isHighlighted
                        ? 'rounded-full bg-gradient-to-r from-[#60a8fa] via-[#4a90e2] to-[#3b82f6] text-white shadow-md shadow-blue-400/30 ring-1 ring-white/50'
                        : 'rounded-2xl hover:bg-white/55 dark:hover:bg-slate-800/50'
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={cn(
                          'flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition',
                          isHighlighted
                            ? 'bg-white/25 text-white ring-1 ring-white/50'
                            : 'bg-[var(--brand-primary)]/14 text-[var(--brand-primary)] ring-1 ring-white/70 dark:ring-blue-300/20'
                        )}
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <p
                          className={cn(
                            'truncate text-xs font-semibold',
                            isHighlighted
                              ? 'text-white'
                              : 'text-[var(--text-primary)]'
                          )}
                        >
                          {item.title}
                        </p>
                        <p
                          className={cn(
                            'truncate text-[10px]',
                            isHighlighted
                              ? 'text-blue-50/90'
                              : 'text-[var(--text-muted)]'
                          )}
                        >
                          {item.subtitle}
                        </p>
                      </div>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                        isHighlighted
                          ? 'bg-white/25 text-white'
                          : 'bg-[var(--brand-primary)]/12 text-[var(--brand-primary)]'
                      )}
                    >
                      {item.badge}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Full-Width Bottom Rounded Pill CTA Button */}
      <Link
        href={
          activeTab === 'sync'
            ? '/admin'
            : activeTab === 'opname'
            ? '/stock-opname'
            : '/payment'
        }
        className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-blue-400/25 transition hover:brightness-105"
      >
        <span>
          {activeTab === 'sync'
            ? 'Buka Riwayat Sync'
            : activeTab === 'opname'
            ? 'Lihat Semua Rekap SO'
            : 'Lihat Antrean Resi'}
        </span>
        <ArrowRight className="h-3.5 w-3.5" />
      </Link>
    </div>
  );
}

/* =========================================================================
 * PANEL 5 (Bottom-Right Compact Bento): Background Studio & Quick Switcher
 * Matches wireframe: Title + Top-Right Switch + 5-Control Row (- - (O) - -) + Bottom Progress
 * ========================================================================= */
export function BackgroundControlCard({
  onOpenStudio,
}: {
  onOpenStudio: () => void;
}) {
  const {
    settings,
    activePreset,
    presets,
    presetIndex,
    cyclePreset,
    setCustomImage,
    resetBackground,
  } = useBackground();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const quickFileRef = useRef<HTMLInputElement | null>(null);

  const progressPct = Math.round(((presetIndex + 1) / presets.length) * 100);

  const handleQuickUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 1440;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          const ratio = Math.min(maxDim / width, maxDim / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          setCustomImage(canvas.toDataURL('image/jpeg', 0.8));
          showToast('Foto background berhasil dipasang.', 'success');
        }
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="glass-panel flex h-full flex-col justify-between p-4 sm:p-5">
      {/* Top Row: Title + Subtitle + Top-Right Theme Switch */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/12 px-2.5 py-0.5 text-[11px] font-bold text-[var(--brand-primary)]">
            <Sparkles className="h-3 w-3" />
            Latar Kaca
          </span>
          <p className="mt-1 truncate text-xs font-semibold text-[var(--text-primary)]">
            {settings.customImage ? 'Foto Kustom Aktif' : activePreset.name}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          {theme === 'dark' ? (
            <Moon className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
          ) : (
            <Sun className="h-3.5 w-3.5 text-amber-500" />
          )}
          <GlassToggleSwitch
            checked={theme === 'dark'}
            onChange={toggleTheme}
            ariaLabel="Toggle mode malam atau terang"
          />
        </div>
      </div>

      {/* Live Miniature Preview Strip */}
      <button
        type="button"
        onClick={onOpenStudio}
        className="group relative my-3 h-14 w-full overflow-hidden rounded-2xl border border-white/70 shadow-inner transition hover:scale-[1.01] dark:border-blue-300/25"
        style={{
          background: settings.customImage
            ? `url("${settings.customImage.replace(/"/g, '\\"')}") center/cover no-repeat`
            : theme === 'dark'
            ? activePreset.darkBackground
            : activePreset.lightBackground,
        }}
        title="Buka Studio Background"
      >
        <div className="absolute inset-0 flex items-center justify-between bg-gradient-to-r from-white/35 via-transparent to-white/25 px-3 backdrop-blur-[1px] dark:from-slate-950/35 dark:to-slate-950/25">
          <span className="rounded-full bg-white/75 px-2.5 py-0.5 text-[10px] font-bold text-slate-800 shadow-xs backdrop-blur-md dark:bg-slate-900/75 dark:text-blue-100">
            {settings.customImage ? 'Custom Wallpaper' : activePreset.subtitle}
          </span>
          <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10px] font-semibold text-[var(--brand-primary)] opacity-90 transition group-hover:opacity-100 dark:bg-slate-900/80">
            Galeri
          </span>
        </div>
      </button>

      {/* Iconic 5-Control Row (- - (O) - -) + Bottom Indicator Track */}
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-1.5">
          <input
            ref={quickFileRef}
            type="file"
            accept="image/*"
            onChange={handleQuickUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => quickFileRef.current?.click()}
            title="Upload foto background"
            aria-label="Upload foto background"
            className="glass-pill flex h-8 w-10 items-center justify-center rounded-full text-[var(--text-secondary)]"
          >
            <ImagePlus className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => cyclePreset(-1)}
            title="Background sebelumnya"
            aria-label="Background sebelumnya"
            className="glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)]"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onOpenStudio}
            title="Buka Studio Background"
            aria-label="Buka Studio Background"
            className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-[#6bb2ff] via-[#4a90e2] to-[#3475c4] text-white shadow-lg shadow-blue-400/35 ring-2 ring-white/75 transition hover:scale-105 active:scale-95 dark:ring-blue-300/30"
          >
            <Palette className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => cyclePreset(1)}
            title="Background berikutnya"
            aria-label="Background berikutnya"
            className="glass-pill flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-secondary)]"
          >
            <ChevronRight className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              resetBackground();
              showToast('Kembali ke Pastel Sky default.', 'info');
            }}
            title="Reset background default"
            aria-label="Reset background default"
            className="glass-pill flex h-8 w-10 items-center justify-center rounded-full text-[var(--text-secondary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Bottom Progress Indicator */}
        <div className="flex items-center gap-2">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-blue-200/50 dark:bg-slate-800/80">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#6cb0ff] to-[#4a90e2] transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="text-[10px] font-semibold text-[var(--text-muted)]">
            {presetIndex + 1}/{presets.length}
          </span>
        </div>
      </div>
    </div>
  );
}

/* =========================================================================
 * CANVASSER 5-PANEL FLOATING BENTO WORKSPACE
 * ========================================================================= */
export function CanvasserHomeWorkspace({
  canvasserName,
  products,
  payments,
  opnames,
  updateTime,
  isStockLoading,
  isPaymentsLoading,
  todayLabel,
  onOpenQr,
  onOpenBgStudio,
}: {
  canvasserName: string;
  products: CanvasserProductGroup[];
  payments: PaymentRecord[];
  opnames: StockOpnameRecord[];
  updateTime: string;
  isStockLoading: boolean;
  isPaymentsLoading: boolean;
  todayLabel: string;
  onOpenQr: (payload: {
    productName: string;
    jenis?: string;
    items: SerialNumberItem[];
  }) => void;
  onOpenBgStudio: () => void;
}) {
  const [productSearch, setProductSearch] = useState('');
  const [activePayIdx, setActivePayIdx] = useState(0);
  const { settings: bgSettings, toggleGlassMode } = useBackground();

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

  const totals = useMemo(() => {
    let alokasi = 0;
    let sellIn = 0;
    for (const p of products) {
      for (const item of p.items) {
        if (item.status === 'Alokasi') alokasi++;
        else if (item.status === 'Sell In') sellIn++;
      }
    }
    const belumUpload = payments.filter((p) => p.status === 'belum_upload').length;
    const total = alokasi + sellIn;
    const sellInPct = total > 0 ? Math.round((sellIn / total) * 100) : 0;
    return { alokasi, sellIn, belumUpload, sellInPct };
  }, [products, payments]);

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
      .slice(0, 4);
  }, [payments]);

  const recentOpnames = useMemo(() => opnames.slice(0, 2), [opnames]);

  return (
    <div className="space-y-3.5">
      {/* Row 1: Top-Left Hero (8 cols) + Top-Right Payment Feed (4 cols) */}
      <div className="grid gap-3.5 lg:grid-cols-12">
        {/* Top-Left Hero: Greeting + Quick Pills + Stok Produk Saya */}
        <section className="glass-panel flex flex-col justify-between p-4 sm:p-5 lg:col-span-8">
          <div>
            {/* Top Bar inside Hero */}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/14 px-3 py-1 text-xs font-bold text-[var(--brand-primary)]">
                  Canvasser
                </span>
                <span
                  suppressHydrationWarning
                  className="text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  {todayLabel}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Link
                  href="/payment"
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--brand-primary)] px-3 py-1 text-[11px] font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)]"
                >
                  <UploadCloud className="h-3 w-3" />
                  <span>Upload Resi</span>
                </Link>
                <Link
                  href={
                    canvasserName
                      ? `/canvasser/${encodeURIComponent(canvasserName)}`
                      : '/dashboard'
                  }
                  className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  <QrCode className="h-3 w-3 text-[var(--brand-primary)]" />
                  <span>Stok & SN</span>
                </Link>
                <Link
                  href="/stock-opname"
                  className="glass-pill inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
                >
                  <ClipboardList className="h-3 w-3 text-[var(--brand-primary)]" />
                  <span>Rekap SO</span>
                </Link>
              </div>
            </div>

            {/* Search & Product List */}
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Package className="h-4 w-4 text-[var(--brand-primary)]" />
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Stok Produk Saya ({products.length})
                </h3>
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  placeholder="Cari produk saya..."
                  className="w-44 rounded-full border border-[var(--border-color)] bg-[var(--bg-surface)] py-1.5 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] sm:w-52"
                />
              </div>
            </div>

            <div className="glass-subcard max-h-[270px] overflow-x-auto overflow-y-auto rounded-2xl">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-[var(--bg-surface-strong)] backdrop-blur-md">
                  <tr className="border-b border-[var(--border-color)] text-[10px] uppercase tracking-wider text-[var(--text-secondary)]">
                    <th className="px-4 py-2.5">Produk</th>
                    <th className="px-3 py-2.5 text-right">Alokasi</th>
                    <th className="px-3 py-2.5 text-right">Sell In</th>
                    <th className="px-4 py-2.5 text-right">SN / QR</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {isStockLoading ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-8 text-center text-xs text-[var(--text-muted)]"
                      >
                        Memuat stok produk...
                      </td>
                    </tr>
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td
                        colSpan={4}
                        className="px-4 py-8 text-center text-xs text-[var(--text-muted)]"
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
                          className="transition hover:bg-white/45 dark:hover:bg-slate-800/40"
                        >
                          <td className="px-4 py-2.5 font-semibold text-[var(--text-primary)]">
                            {product.nama}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-[var(--brand-primary)]">
                            {formatNumber(alokasiItems.length)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-emerald-600 dark:text-emerald-400">
                            {formatNumber(sellInCount)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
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
                                className="glass-pill inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold text-[var(--text-primary)]"
                              >
                                <QrCode className="h-3 w-3 text-[var(--brand-primary)]" />
                                <span>SN</span>
                              </button>
                            ) : (
                              <span className="text-[var(--text-muted)]">-</span>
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

          {/* Bottom Bar inside Hero */}
          <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
              <Clock className="h-3 w-3 text-[var(--brand-primary)]" />
              Diperbarui: {updateTime || 'Belum tersedia'}
            </span>
            {canvasserName && (
              <Link
                href={`/canvasser/${encodeURIComponent(canvasserName)}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-primary)] hover:underline"
              >
                <span>Halaman Rinci</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        </section>

        {/* Top-Right Feed: Payment Terbaru Saya */}
        <section className="glass-panel flex flex-col justify-between p-4 sm:p-5 lg:col-span-4">
          <div>
            <div className="mb-3.5 flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/12 px-3 py-1 text-[11px] font-bold text-[var(--brand-primary)]">
                <ReceiptText className="h-3.5 w-3.5" />
                Payment Saya
              </span>
              <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                {totals.belumUpload} pending
              </span>
            </div>

            {isPaymentsLoading ? (
              <div className="space-y-2.5">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-14 animate-pulse rounded-full bg-blue-200/40 dark:bg-slate-800/60"
                  />
                ))}
              </div>
            ) : prioritizedPayments.length === 0 ? (
              <div className="glass-subcard flex min-h-[200px] items-center justify-center rounded-2xl p-5 text-center text-xs text-[var(--text-muted)]">
                Belum ada tagihan payment atas nama Anda.
              </div>
            ) : (
              <ul className="space-y-2">
                {prioritizedPayments.map((pay, idx) => {
                  const isUploaded = pay.status === 'sudah_upload';
                  const isHighlighted = idx === activePayIdx;
                  return (
                    <li key={pay.id}>
                      <button
                        type="button"
                        onClick={() => setActivePayIdx(idx)}
                        className={cn(
                          'flex w-full items-center justify-between gap-2.5 px-2.5 py-2 text-left transition-all',
                          isHighlighted
                            ? 'rounded-full bg-gradient-to-r from-[#60a8fa] via-[#4a90e2] to-[#3b82f6] text-white shadow-md shadow-blue-400/30'
                            : 'rounded-2xl hover:bg-white/55 dark:hover:bg-slate-800/50'
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={cn(
                              'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
                              isHighlighted
                                ? 'bg-white/25 text-white'
                                : isUploaded
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                            )}
                          >
                            {isUploaded ? (
                              <CheckCircle2 className="h-4 w-4" />
                            ) : (
                              <Clock className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={cn(
                                'truncate text-xs font-semibold',
                                isHighlighted
                                  ? 'text-white'
                                  : 'text-[var(--text-primary)]'
                              )}
                            >
                              {pay.productName || 'Payment'}
                            </p>
                            <p
                              className={cn(
                                'truncate text-[10px]',
                                isHighlighted
                                  ? 'text-blue-50/90'
                                  : 'text-[var(--text-muted)]'
                              )}
                            >
                              {formatYmdShort(pay.date)} •{' '}
                              {formatRupiah(pay.nominal)}
                            </p>
                          </div>
                        </div>
                        <span
                          className={cn(
                            'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold',
                            isHighlighted
                              ? 'bg-white/25 text-white'
                              : isUploaded
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          )}
                        >
                          {isUploaded ? 'Sudah' : 'Belum'}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <Link
            href="/payment"
            className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] px-4 py-2.5 text-xs font-semibold text-white shadow-md shadow-blue-400/25 transition hover:brightness-105"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            <span>Upload Bukti Resi</span>
          </Link>
        </section>
      </div>

      {/* Row 2: 3 Floating Bento Panels (1.35fr : 1fr : 1fr) */}
      <div className="grid gap-3.5 lg:grid-cols-[1.35fr_1fr_1fr]">
        {/* Bottom-Left: Ringkasan Performa Stok Saya */}
        <div className="glass-panel flex flex-col justify-between p-4 sm:p-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/12 px-2.5 py-0.5 text-[11px] font-bold text-[var(--brand-primary)]">
              <Package className="h-3 w-3" />
              Ringkasan Stok Saya
            </span>
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Perbandingan Alokasi dan Sell In aktif
            </p>
            <div className="mt-3.5 grid grid-cols-3 gap-2">
              <div className="glass-subcard rounded-2xl p-3">
                <p className="text-[10px] text-[var(--text-secondary)]">Alokasi</p>
                <p className="mt-0.5 text-lg font-bold text-[var(--brand-primary)]">
                  {formatNumber(totals.alokasi)}
                </p>
              </div>
              <div className="glass-subcard rounded-2xl p-3">
                <p className="text-[10px] text-[var(--text-secondary)]">Sell In</p>
                <p className="mt-0.5 text-lg font-bold text-emerald-600 dark:text-emerald-400">
                  {formatNumber(totals.sellIn)}
                </p>
              </div>
              <div className="glass-subcard rounded-2xl p-3">
                <p className="text-[10px] text-[var(--text-secondary)]">Produk</p>
                <p className="mt-0.5 text-lg font-bold text-[var(--text-primary)]">
                  {formatNumber(products.length)}
                </p>
              </div>
            </div>
          </div>

          <div className="mt-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold">
              <span className="text-[var(--text-secondary)]">Rasio Sell In</span>
              <span className="text-[var(--brand-primary)]">
                {totals.sellInPct}%
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-blue-200/50 dark:bg-slate-800/80">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#6cb0ff] to-emerald-400 transition-all duration-500"
                style={{ width: `${Math.max(totals.sellInPct, 5)}%` }}
              />
            </div>
          </div>
        </div>

        {/* Bottom-Middle: Rekap SO Terakhir + Nested Glass Sub-Card */}
        <div className="glass-panel flex flex-col justify-between p-4 sm:p-5">
          <div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand-primary)]/12 px-2.5 py-0.5 text-[11px] font-bold text-[var(--brand-primary)]">
              <ClipboardList className="h-3 w-3" />
              Rekap SO Terakhir
            </span>
            <div className="mt-3 space-y-2">
              {recentOpnames.length === 0 ? (
                <p className="py-3 text-xs text-[var(--text-muted)]">
                  Belum ada catatan Stock Opname.
                </p>
              ) : (
                recentOpnames.map((so) => (
                  <div
                    key={so.id}
                    className="flex items-center justify-between gap-2 text-xs"
                  >
                    <span className="truncate font-semibold text-[var(--text-primary)]">
                      {so.kode}
                    </span>
                    <span
                      className={cn(
                        'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                        so.status === 'perlu_cek'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                          : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      )}
                    >
                      {so.status === 'perlu_cek' ? 'Perlu Cek' : 'Valid'}
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="glass-subcard mt-3 space-y-3 rounded-[20px] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate text-[11px] font-bold text-[var(--text-primary)]">
                  Mode Kaca {bgSettings.glassMode === 'crystal' ? 'Crystal' : 'Frosted'}
                </p>
                <p className="truncate text-[10px] text-[var(--text-muted)]">
                  Transparansi panel mengambang
                </p>
              </div>
              <GlassToggleSwitch
                checked={bgSettings.glassMode === 'frosted'}
                onChange={toggleGlassMode}
                ariaLabel="Ganti mode transparansi kaca"
              />
            </div>
            <Link
              href="/stock-opname"
              className="flex w-full items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#5da3f5] to-[#4a90e2] py-2 text-xs font-semibold text-white shadow-sm transition hover:brightness-105"
            >
              <span>Buka Rekap SO</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>

        {/* Bottom-Right: Background Switcher Card */}
        <BackgroundControlCard onOpenStudio={onOpenBgStudio} />
      </div>
    </div>
  );
}
