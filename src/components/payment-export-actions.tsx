'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarRange,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderArchive,
  Info,
  Layers,
  Loader2,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { useToast } from '@/components/providers';
import { exportPaymentsToExcel } from '@/lib/excel';
import {
  exportPaymentsArchiveZip,
  preparePaymentArchivePlan,
  type ArchiveExportProgress,
  type ArchiveExportResult,
} from '@/lib/payment-archive-export';
import { cn, formatNumber, formatRupiah } from '@/lib/utils';
import type { PaymentRecord } from '@/types/stock';

type ExportFormat = 'excel' | 'zip';
type ExportPeriodMode = 'all' | 'month' | 'range';

interface PaymentExportActionsProps {
  /** Seluruh data payment yang sudah mengikuti filter non-tanggal (SPV, Canvasser, Status, File, Search) */
  records: PaymentRecord[];
  /** Bulan aktif di halaman (format YYYY-MM), jika sedang memfilter bulan tertentu */
  initialMonth?: string;
  /** Tanggal aktif di halaman (format YYYY-MM-DD), jika sedang memfilter tanggal tertentu */
  initialDate?: string;
  /** Suffix tambahan non-tanggal untuk nama file (misal SPV atau nama file Excel) */
  baseFilenameSuffix?: string;
  /** Label ringkasan filter non-tanggal yang aktif (misal "SPV: ARMY • Status: Sudah Upload") */
  baseFilterLabel?: string;
  compact?: boolean;
  /** Apakah user boleh mengunduh arsip ZIP berisi file bukti resi (false untuk mode Guest) */
  allowZipArchive?: boolean;
  /** Filter izin akses file bukti resi per baris (agar SPV/Canvasser hanya mengunduh resi miliknya) */
  canAccessReceipt?: (record: PaymentRecord) => boolean;
}

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

function formatMonthLabel(ym: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym);
  if (!m) return ym;
  const monthName = MONTH_NAMES_ID[Number(m[2]) - 1];
  return monthName ? `${monthName} ${m[1]}` : ym;
}

function formatDateId(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  return `${m[3]}/${m[2]}/${m[1]}`;
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function toIsoDateLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getMonthBounds(ym: string): { start: string; end: string } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym);
  if (!m) {
    const today = toIsoDateLocal(new Date());
    return { start: today, end: today };
  }
  const year = Number(m[1]);
  const month = Number(m[2]);
  const lastDay = new Date(year, month, 0).getDate();
  return {
    start: `${m[1]}-${m[2]}-01`,
    end: `${m[1]}-${m[2]}-${String(lastDay).padStart(2, '0')}`,
  };
}

export function PaymentExportActions({
  records,
  initialMonth,
  initialDate,
  baseFilenameSuffix,
  baseFilterLabel,
  compact = false,
  allowZipArchive = true,
  canAccessReceipt,
}: PaymentExportActionsProps) {
  const { showToast } = useToast();
  const [modalOpen, setModalOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('excel');
  const [periodMode, setPeriodMode] = useState<ExportPeriodMode>('all');
  const [selectedMonth, setSelectedMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<ArchiveExportProgress | null>(null);
  const [result, setResult] = useState<ArchiveExportResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Daftar bulan unik yang tersedia dari data payment (terbaru di atas)
  const availableMonths = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of records) {
      if (r.date && /^\d{4}-(0[1-9]|1[0-2])/.test(r.date)) {
        const ym = r.date.slice(0, 7);
        counts.set(ym, (counts.get(ym) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([ym, count]) => ({ ym, label: formatMonthLabel(ym), count }));
  }, [records]);

  const dateBounds = useMemo(() => {
    let min = '';
    let max = '';
    for (const r of records) {
      if (!r.date || !/^\d{4}-\d{2}-\d{2}/.test(r.date)) continue;
      const d = r.date.slice(0, 10);
      if (!min || d < min) min = d;
      if (!max || d > max) max = d;
    }
    return { min, max };
  }, [records]);

  const openExportModal = (targetFormat: ExportFormat) => {
    if (records.length === 0) {
      showToast('Tidak ada data payment untuk di-export.', 'warning');
      return;
    }

    const effectiveFormat: ExportFormat =
      targetFormat === 'zip' && !allowZipArchive ? 'excel' : targetFormat;

    const latestMonth =
      availableMonths[0]?.ym || toIsoDateLocal(new Date()).slice(0, 7);
    const defaultStart =
      dateBounds.min || getMonthBounds(latestMonth).start;
    const defaultEnd =
      dateBounds.max || getMonthBounds(latestMonth).end;

    setExportFormat(effectiveFormat);
    setProgress(null);
    setResult(null);

    if (initialDate && /^\d{4}-\d{2}-\d{2}$/.test(initialDate)) {
      setPeriodMode('range');
      setSelectedMonth(initialDate.slice(0, 7));
      setStartDate(initialDate);
      setEndDate(initialDate);
    } else if (initialMonth && /^\d{4}-(0[1-9]|1[0-2])$/.test(initialMonth)) {
      const bounds = getMonthBounds(initialMonth);
      setPeriodMode('month');
      setSelectedMonth(initialMonth);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
    } else {
      setPeriodMode('all');
      setSelectedMonth(latestMonth);
      setStartDate(defaultStart);
      setEndDate(defaultEnd);
    }

    setModalOpen(true);
  };

  const handleSelectPeriodMode = (nextMode: ExportPeriodMode) => {
    if (exporting) return;
    setResult(null);
    setPeriodMode(nextMode);

    if (nextMode === 'month' && !selectedMonth) {
      setSelectedMonth(
        availableMonths[0]?.ym || toIsoDateLocal(new Date()).slice(0, 7)
      );
    }
    if (nextMode === 'range' && (!startDate || !endDate)) {
      const refMonth =
        selectedMonth ||
        availableMonths[0]?.ym ||
        toIsoDateLocal(new Date()).slice(0, 7);
      const bounds = getMonthBounds(refMonth);
      setStartDate(dateBounds.min || bounds.start);
      setEndDate(dateBounds.max || bounds.end);
    }
  };

  const applyRangePreset = (
    preset: 'today' | '7d' | '30d' | 'this_month' | 'prev_month'
  ) => {
    if (exporting) return;
    setResult(null);
    setPeriodMode('range');
    const now = new Date();
    const todayStr = toIsoDateLocal(now);

    if (preset === 'today') {
      setStartDate(todayStr);
      setEndDate(todayStr);
      return;
    }
    if (preset === '7d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 6);
      setStartDate(toIsoDateLocal(start));
      setEndDate(todayStr);
      return;
    }
    if (preset === '30d') {
      const start = new Date(now);
      start.setDate(start.getDate() - 29);
      setStartDate(toIsoDateLocal(start));
      setEndDate(todayStr);
      return;
    }
    if (preset === 'this_month') {
      const ym = todayStr.slice(0, 7);
      const bounds = getMonthBounds(ym);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
      return;
    }
    if (preset === 'prev_month') {
      const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const ym = toIsoDateLocal(prev).slice(0, 7);
      const bounds = getMonthBounds(ym);
      setStartDate(bounds.start);
      setEndDate(bounds.end);
    }
  };

  const isRangeInvalid =
    periodMode === 'range' &&
    Boolean(startDate) &&
    Boolean(endDate) &&
    startDate > endDate;

  const periodFilteredRecords = useMemo(() => {
    if (periodMode === 'all') return records;

    if (periodMode === 'month') {
      if (!selectedMonth) return records;
      return records.filter((r) => (r.date || '').startsWith(selectedMonth));
    }

    // periodMode === 'range'
    if (isRangeInvalid) return [];
    return records.filter((r) => {
      const d = (r.date || '').slice(0, 10);
      if (!d) return false;
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    });
  }, [records, periodMode, selectedMonth, startDate, endDate, isRangeInvalid]);

  // Untuk arsip ZIP, hanya ikutkan file bukti resi yang memang boleh diakses oleh akun saat ini
  const zipScopedRecords = useMemo(() => {
    if (!canAccessReceipt) return periodFilteredRecords;
    return periodFilteredRecords.map((r) =>
      (r.resiKey || (r.receipts && r.receipts.length > 0)) && !canAccessReceipt(r)
        ? { ...r, resiKey: null, receipts: [] }
        : r
    );
  }, [periodFilteredRecords, canAccessReceipt]);

  const plan = useMemo(
    () => preparePaymentArchivePlan(zipScopedRecords),
    [zipScopedRecords]
  );

  const totalNominal = useMemo(
    () => periodFilteredRecords.reduce((sum, r) => sum + (r.nominal || 0), 0),
    [periodFilteredRecords]
  );

  const exportMeta = useMemo(() => {
    const labelParts: string[] = [];
    const slugParts: string[] = [];

    if (periodMode === 'month' && selectedMonth) {
      labelParts.push(`Bulan: ${formatMonthLabel(selectedMonth)}`);
      slugParts.push(selectedMonth);
    } else if (periodMode === 'range') {
      if (startDate && endDate) {
        if (startDate === endDate) {
          labelParts.push(`Tanggal: ${formatDateId(startDate)}`);
          slugParts.push(startDate);
        } else {
          labelParts.push(
            `Rentang: ${formatDateId(startDate)} s/d ${formatDateId(endDate)}`
          );
          slugParts.push(`${startDate}_sd_${endDate}`);
        }
      } else if (startDate) {
        labelParts.push(`Mulai: ${formatDateId(startDate)}`);
        slugParts.push(`dari-${startDate}`);
      } else if (endDate) {
        labelParts.push(`Sampai: ${formatDateId(endDate)}`);
        slugParts.push(`sd-${endDate}`);
      }
    } else {
      labelParts.push('Periode: Semua Tanggal');
    }

    if (baseFilterLabel) {
      labelParts.push(baseFilterLabel);
    }
    if (baseFilenameSuffix) {
      slugParts.push(baseFilenameSuffix);
    }

    return {
      filterLabel: labelParts.join(' • '),
      filenameSuffix: slugParts.join('-') || undefined,
    };
  }, [
    periodMode,
    selectedMonth,
    startDate,
    endDate,
    baseFilterLabel,
    baseFilenameSuffix,
  ]);

  const handleRunExport = async () => {
    if (exporting || isRangeInvalid) return;
    if (periodFilteredRecords.length === 0) {
      showToast(
        'Tidak ada data payment pada periode yang dipilih.',
        'warning'
      );
      return;
    }

    if (exportFormat === 'excel') {
      exportPaymentsToExcel(periodFilteredRecords, {
        filenameSuffix: exportMeta.filenameSuffix,
      });
      showToast(
        `Excel berhasil diunduh (${formatNumber(
          periodFilteredRecords.length
        )} baris • ${exportMeta.filterLabel}).`,
        'success'
      );
      setModalOpen(false);
      return;
    }

    if (exportFormat === 'zip' && !allowZipArchive) {
      showToast(
        'Mode Guest tidak diizinkan mengunduh arsip file bukti resi. Silakan login dengan akun resmi.',
        'warning'
      );
      return;
    }

    // Export Arsip (.zip)
    const controller = new AbortController();
    abortRef.current = controller;
    setExporting(true);
    setResult(null);
    setProgress({
      phase: 'downloading',
      completed: 0,
      total: plan.uniqueReceiptCount,
      downloadedCount: 0,
      failedCount: 0,
      downloadedBytes: 0,
      currentFile: plan.items[0]?.displayFilename || '',
    });

    try {
      const exportResult = await exportPaymentsArchiveZip(
        zipScopedRecords,
        {
          filenameSuffix: exportMeta.filenameSuffix,
          filterLabel: exportMeta.filterLabel,
          concurrency: 4,
          signal: controller.signal,
          onProgress: (next) => setProgress(next),
        }
      );

      setResult(exportResult);

      if (exportResult.failedItems.length > 0) {
        showToast(
          `Arsip ZIP selesai (${exportResult.downloadedCount}/${exportResult.uniqueReceiptCount} bukti terunduh, ${exportResult.failedItems.length} gagal).`,
          'warning'
        );
      } else {
        showToast(
          `Arsip ${exportResult.zipFilename} berhasil diunduh (${exportResult.downloadedCount} file bukti).`,
          'success'
        );
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast('Proses export arsip ZIP dibatalkan.', 'warning');
      } else {
        showToast(
          err instanceof Error
            ? err.message
            : 'Gagal membuat arsip export payment.',
          'error'
        );
      }
      setProgress(null);
    } finally {
      abortRef.current = null;
      setExporting(false);
    }
  };

  const handleCancelOrClose = () => {
    if (exporting) {
      abortRef.current?.abort();
      return;
    }
    setModalOpen(false);
  };

  const progressPercent = useMemo(() => {
    if (!progress) return 0;
    if (progress.phase === 'done') return 100;
    if (progress.phase === 'packing') return 96;
    if (progress.total <= 0) return 90;
    return Math.min(94, Math.round((progress.completed / progress.total) * 94));
  }, [progress]);

  const isLargeArchive =
    exportFormat === 'zip' &&
    (plan.estimatedBytes > 100 * 1024 * 1024 || plan.uniqueReceiptCount > 150);

  return (
    <>
      <div className="flex items-center gap-1.5 sm:gap-2">
        <button
          type="button"
          onClick={() => openExportModal('excel')}
          disabled={records.length === 0}
          title="Export Excel (.xlsx) dengan pilihan bulan/rentang tanggal & kolom Link Bukti Payment"
          className={cn(
            'inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-50',
            compact ? 'px-2.5 py-1.5 text-xs' : 'px-2.5 py-1.5 text-xs md:px-3'
          )}
        >
          <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
          <span className="hidden sm:inline">Export Excel</span>
          <span className="sm:hidden">Excel</span>
        </button>

        {allowZipArchive && (
          <button
            type="button"
            onClick={() => openExportModal('zip')}
            disabled={records.length === 0}
            title="Export Arsip (.zip) berisi Excel + file bukti payment yang Anda miliki"
            className={cn(
              'inline-flex items-center gap-1.5 rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/10 font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary)] hover:text-white disabled:cursor-not-allowed disabled:opacity-50',
              compact ? 'px-2.5 py-1.5 text-xs' : 'px-2.5 py-1.5 text-xs md:px-3'
            )}
          >
            <FolderArchive className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden sm:inline">Arsip (.zip)</span>
            <span className="sm:hidden">ZIP</span>
          </button>
        )}
      </div>

      <Modal
        open={modalOpen}
        onClose={handleCancelOrClose}
        title="Export Data Payment"
        subtitle="Pilih periode (bulan / rentang tanggal) dan format export yang diinginkan"
        size="md"
        footer={
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCancelOrClose}
              className="rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              {exporting ? 'Batalkan' : 'Tutup'}
            </button>

            <button
              type="button"
              onClick={handleRunExport}
              disabled={
                exporting || isRangeInvalid || periodFilteredRecords.length === 0
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              {exporting ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Mengemas Arsip...</span>
                </>
              ) : exportFormat === 'excel' ? (
                <>
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Download Excel (.xlsx)</span>
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {result ? 'Download Ulang Arsip (.zip)' : 'Download Arsip (.zip)'}
                  </span>
                </>
              )}
            </button>
          </div>
        }
      >
        <div className="space-y-4 text-xs">
          {/* 1. Pilihan Format Export */}
          <div>
            <label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              1. Format Export
            </label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={exporting}
                onClick={() => {
                  setExportFormat('excel');
                  setResult(null);
                }}
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border p-3 text-left transition disabled:opacity-60',
                  exportFormat === 'excel'
                    ? 'border-emerald-500 bg-emerald-50/70 ring-1 ring-emerald-500/40 dark:bg-emerald-950/30'
                    : 'border-[var(--border-color)] bg-[var(--bg-page)] hover:border-[var(--brand-primary)]/50'
                )}
              >
                <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Excel (.xlsx)
                  </p>
                  <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-secondary)]">
                    Ringan &amp; instan, dengan kolom Link Online bukti payment.
                  </p>
                </div>
              </button>

              <button
                type="button"
                disabled={exporting || !allowZipArchive}
                title={
                  !allowZipArchive
                    ? 'Unduh arsip file bukti resi memerlukan login akun resmi'
                    : undefined
                }
                onClick={() => {
                  if (!allowZipArchive) return;
                  setExportFormat('zip');
                  setResult(null);
                }}
                className={cn(
                  'flex items-start gap-2.5 rounded-xl border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50',
                  exportFormat === 'zip'
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 ring-1 ring-[var(--brand-primary)]/40'
                    : 'border-[var(--border-color)] bg-[var(--bg-page)] hover:border-[var(--brand-primary)]/50'
                )}
              >
                <FolderArchive className="mt-0.5 h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
                <div className="min-w-0">
                  <p className="font-semibold text-[var(--text-primary)]">
                    Arsip (.zip) Offline
                  </p>
                  <p className="mt-0.5 text-[10px] leading-snug text-[var(--text-secondary)]">
                    Excel ter-link ke folder gambar/PDF bukti + link online cadangan.
                  </p>
                </div>
              </button>
            </div>
          </div>

          {/* 2. Pilihan Periode (Semua / Per Bulan / Rentang Tanggal) */}
          <div className="space-y-2.5">
            <label className="block text-[11px] font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
              2. Periode Data Payment
            </label>

            <div className="grid grid-cols-3 gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-1">
              <button
                type="button"
                disabled={exporting}
                onClick={() => handleSelectPeriodMode('all')}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold transition disabled:opacity-60',
                  periodMode === 'all'
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <Layers className="h-3.5 w-3.5 shrink-0" />
                <span>Semua</span>
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => handleSelectPeriodMode('month')}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold transition disabled:opacity-60',
                  periodMode === 'month'
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <Calendar className="h-3.5 w-3.5 shrink-0" />
                <span>Per Bulan</span>
              </button>

              <button
                type="button"
                disabled={exporting}
                onClick={() => handleSelectPeriodMode('range')}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-[11px] font-semibold transition disabled:opacity-60',
                  periodMode === 'range'
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
              >
                <CalendarRange className="h-3.5 w-3.5 shrink-0" />
                <span>Rentang Tgl</span>
              </button>
            </div>

            {/* Kontrol Per Bulan */}
            {periodMode === 'month' && (
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                <label
                  htmlFor="export-month-select"
                  className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]"
                >
                  Pilih Bulan Payment
                </label>
                {availableMonths.length > 0 ? (
                  <select
                    id="export-month-select"
                    disabled={exporting}
                    value={selectedMonth}
                    onChange={(e) => {
                      setSelectedMonth(e.target.value);
                      setResult(null);
                    }}
                    className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                  >
                    {!availableMonths.some((m) => m.ym === selectedMonth) &&
                      selectedMonth && (
                        <option value={selectedMonth}>
                          {formatMonthLabel(selectedMonth)} (0 baris)
                        </option>
                      )}
                    {availableMonths.map((m) => (
                      <option key={m.ym} value={m.ym}>
                        {m.label} ({formatNumber(m.count)} baris)
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    id="export-month-select"
                    type="month"
                    disabled={exporting}
                    value={selectedMonth}
                    onChange={(e) => {
                      setSelectedMonth(e.target.value);
                      setResult(null);
                    }}
                    className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                  />
                )}
              </div>
            )}

            {/* Kontrol Rentang Tanggal */}
            {periodMode === 'range' && (
              <div className="space-y-2.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="export-date-start"
                      className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]"
                    >
                      Dari Tanggal
                    </label>
                    <input
                      id="export-date-start"
                      type="date"
                      disabled={exporting}
                      value={startDate}
                      max={endDate || undefined}
                      onChange={(e) => {
                        setStartDate(e.target.value);
                        setResult(null);
                      }}
                      className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="export-date-end"
                      className="mb-1 block text-[11px] font-medium text-[var(--text-secondary)]"
                    >
                      Sampai Tanggal
                    </label>
                    <input
                      id="export-date-end"
                      type="date"
                      disabled={exporting}
                      value={endDate}
                      min={startDate || undefined}
                      onChange={(e) => {
                        setEndDate(e.target.value);
                        setResult(null);
                      }}
                      className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>
                </div>

                {/* Preset Cepat Rentang Tanggal */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10px] text-[var(--text-muted)]">
                    Cepat:
                  </span>
                  {(
                    [
                      { id: 'today', label: 'Hari Ini' },
                      { id: '7d', label: '7 Hari' },
                      { id: '30d', label: '30 Hari' },
                      { id: 'this_month', label: 'Bulan Ini' },
                      { id: 'prev_month', label: 'Bulan Lalu' },
                    ] as const
                  ).map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      disabled={exporting}
                      onClick={() => applyRangePreset(p.id)}
                      className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1 text-[10px] font-medium text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)] disabled:opacity-50"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>

                {isRangeInvalid && (
                  <p className="flex items-center gap-1.5 text-[11px] font-medium text-rose-600 dark:text-rose-400">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Tanggal mulai tidak boleh lebih besar dari tanggal selesai.
                    </span>
                  </p>
                )}
              </div>
            )}

            {/* Info filter tambahan non-tanggal (SPV/Canvasser/Status/File) */}
            {baseFilterLabel && (
              <p className="text-[11px] text-[var(--text-muted)]">
                Filter tambahan aktif:{' '}
                <span className="font-medium text-[var(--text-secondary)]">
                  {baseFilterLabel}
                </span>
              </p>
            )}
          </div>

          {/* 3. Statistik Ringkas Live sesuai Periode */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">Baris Data</p>
              <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                {formatNumber(plan.totalRecords)}
              </p>
              <p className="truncate text-[10px] text-[var(--text-secondary)]">
                {formatRupiah(totalNominal)}
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">
                File Bukti Unik
              </p>
              <p className="mt-1 text-base font-bold text-[var(--brand-primary)]">
                {formatNumber(plan.uniqueReceiptCount)}
              </p>
              <p className="text-[10px] text-[var(--text-secondary)]">
                Dari {formatNumber(plan.recordsWithReceipt)} baris
              </p>
            </div>

            <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
              <p className="text-[11px] text-[var(--text-muted)]">
                {exportFormat === 'zip' ? 'Estimasi Arsip' : 'Ukuran File'}
              </p>
              <p className="mt-1 text-base font-bold text-[var(--text-primary)]">
                {exportFormat === 'excel'
                  ? '< 100 KB'
                  : plan.estimatedBytes > 0
                  ? formatBytes(plan.estimatedBytes)
                  : '< 100 KB'}
              </p>
              <p className="text-[10px] text-[var(--text-secondary)]">
                {exportFormat === 'zip' ? 'ZIP + Excel + Bukti' : 'Excel + Link'}
              </p>
            </div>
          </div>

          {/* Info Kontekstual sesuai Format */}
          {exportFormat === 'zip' ? (
            <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-blue-950 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-100">
              <div className="flex items-start gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                <p className="text-[11px] leading-relaxed">
                  Berisi file <code>.xlsx</code> (kolom{' '}
                  <strong>Bukti Lokal (Arsip)</strong> &amp;{' '}
                  <strong>Link Online</strong>) + folder{' '}
                  <code>bukti-payment/SPV/Tanggal/</code>.{' '}
                  <strong>Wajib Extract All</strong> sebelum membuka Excel agar
                  link bukti lokal dapat dibuka offline.
                </p>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-100">
              <div className="flex items-start gap-2">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <p className="text-[11px] leading-relaxed">
                  File <code>.xlsx</code> dilengkapi kolom{' '}
                  <strong>Link Bukti Payment</strong> permanen (tidak expired)
                  menuju <code>stokppu.vercel.app</code>. Langsung bisa dibuka
                  di Excel Desktop, Google Sheets, maupun HP.
                </p>
              </div>
            </div>
          )}

          {/* Peringatan jika periode kosong */}
          {periodFilteredRecords.length === 0 && !isRangeInvalid && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">
                Tidak ditemukan data payment pada periode yang dipilih. Ubah
                bulan atau rentang tanggal di atas.
              </p>
            </div>
          )}

          {/* Peringatan jika 0 bukti pada mode ZIP */}
          {exportFormat === 'zip' &&
            periodFilteredRecords.length > 0 &&
            plan.uniqueReceiptCount === 0 &&
            !exporting &&
            !result && (
              <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <p className="leading-relaxed">
                  Belum ada file bukti transfer pada periode ini. Anda dapat
                  memilih format <strong>Excel (.xlsx)</strong> agar lebih
                  ringan.
                </p>
              </div>
            )}

          {/* Peringatan jika arsip besar */}
          {isLargeArchive && !exporting && !result && (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900 dark:border-amber-800/70 dark:bg-amber-950/40 dark:text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p className="leading-relaxed">
                Ukuran arsip cukup besar ({plan.uniqueReceiptCount} file, ~
                {formatBytes(plan.estimatedBytes)}). Disarankan perkecil pilihan{' '}
                <strong>Bulan</strong> atau <strong>Rentang Tanggal</strong>{' '}
                agar proses unduh lebih cepat.
              </p>
            </div>
          )}

          {/* Progress Bar saat Export ZIP berjalan */}
          {progress && exporting && (
            <div className="space-y-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-[var(--text-primary)]">
                  {progress.phase === 'packing'
                    ? 'Menyusun Excel & mengemas arsip .zip...'
                    : `Mengunduh bukti (${progress.completed}/${progress.total})`}
                </span>
                <span className="font-mono font-bold text-[var(--brand-primary)]">
                  {progressPercent}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                <div
                  className="h-full rounded-full bg-[var(--brand-primary)] transition-all duration-200"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--text-secondary)]">
                <span className="truncate">
                  {progress.currentFile || 'Memproses...'}
                </span>
                <span className="shrink-0 font-mono">
                  {formatBytes(progress.downloadedBytes)}
                </span>
              </div>
            </div>
          )}

          {/* Hasil Selesai ZIP */}
          {result && !exporting && (
            <div className="space-y-2 rounded-xl border border-emerald-300 bg-emerald-50/80 p-3.5 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/30 dark:text-emerald-100">
              <div className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-semibold">
                    Arsip Berhasil Dibuat &amp; Diunduh
                  </p>
                  <p className="truncate font-mono text-[11px]">
                    {result.zipFilename} ({formatBytes(result.zipSizeBytes)})
                  </p>
                  <p className="text-[11px]">
                    {result.downloadedCount} dari {result.uniqueReceiptCount}{' '}
                    file bukti berhasil dimasukkan ke arsip.
                  </p>
                  {result.failedItems.length > 0 && (
                    <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                      {result.failedItems.length} file bukti gagal diunduh —
                      detail tercatat di <code>BACA_SAYA.txt</code> dan tetap
                      dapat diakses lewat kolom <strong>Link Online</strong>.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
