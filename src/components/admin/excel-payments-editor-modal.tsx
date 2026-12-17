'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  Plus,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useConfirm, useToast } from '@/components/providers';
import { usePagination } from '@/hooks/use-pagination';
import {
  useBatchEditExcelFilePayments,
  type BatchEditExcelRowCreate,
  type BatchEditExcelRowUpdate,
} from '@/hooks/use-auth-status';
import { cn, formatNumber, formatRupiah } from '@/lib/utils';
import type { ExcelUploadFile, PaymentRecord } from '@/types/stock';

interface ExcelPaymentsEditorModalProps {
  open: boolean;
  onClose: () => void;
  file: ExcelUploadFile | null;
  records: PaymentRecord[];
  spvOptions: string[];
  canvasserOptions: string[];
  onDownloadFile?: (file: ExcelUploadFile) => void;
}

interface DraftPaymentRow {
  draftId: string;
  isNew: boolean;
  markedForDelete: boolean;
  original?: PaymentRecord;
  rowNo: string;
  date: string;
  spv: string;
  canvasserId: string;
  canvasserName: string;
  productId: string;
  productName: string;
  totalProduct: string;
  nominal: string;
  catatan: string;
}

type StatusFilter = 'all' | 'changed' | 'sudah_upload' | 'belum_upload';

function buildInitialRows(records: PaymentRecord[]): DraftPaymentRow[] {
  const sorted = [...records].sort((a, b) => {
    const noA = a.rowNo ?? 999999;
    const noB = b.rowNo ?? 999999;
    if (noA !== noB) return noA - noB;
    return a.date.localeCompare(b.date);
  });

  return sorted.map((r) => ({
    draftId: r.id,
    isNew: false,
    markedForDelete: false,
    original: r,
    rowNo: r.rowNo !== null && r.rowNo !== undefined ? String(r.rowNo) : '',
    date: r.date,
    spv: r.spv || '',
    canvasserId: r.canvasserId || '',
    canvasserName: r.canvasserName || '',
    productId: r.productId || '',
    productName: r.productName || '',
    totalProduct: String(r.totalProduct ?? 0),
    nominal: String(r.nominal ?? 0),
    catatan: r.catatan || '',
  }));
}

function isDraftRowModified(row: DraftPaymentRow): boolean {
  if (row.isNew || row.markedForDelete) return false;
  const orig = row.original;
  if (!orig) return false;

  const origRowNo =
    orig.rowNo !== null && orig.rowNo !== undefined ? String(orig.rowNo) : '';
  return (
    row.rowNo.trim() !== origRowNo ||
    row.date.trim() !== orig.date ||
    row.spv.trim() !== (orig.spv || '').trim() ||
    row.canvasserId.trim() !== (orig.canvasserId || '').trim() ||
    row.canvasserName.trim() !== (orig.canvasserName || '').trim() ||
    row.productId.trim() !== (orig.productId || '').trim() ||
    row.productName.trim() !== (orig.productName || '').trim() ||
    Number(row.totalProduct || 0) !== Number(orig.totalProduct ?? 0) ||
    Number(row.nominal || 0) !== Number(orig.nominal ?? 0) ||
    row.catatan.trim() !== (orig.catatan || '').trim()
  );
}

const INPUT_CELL_CLS =
  'w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15 disabled:opacity-50';

function ExcelPaymentsEditorBody({
  file,
  records,
  spvOptions,
  canvasserOptions,
  onDownloadFile,
  onClose,
}: {
  file: ExcelUploadFile;
  records: PaymentRecord[];
  spvOptions: string[];
  canvasserOptions: string[];
  onDownloadFile?: (file: ExcelUploadFile) => void;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const batchEditMutation = useBatchEditExcelFilePayments();

  const [rows, setRows] = useState<DraftPaymentRow[]>(() =>
    buildInitialRows(records)
  );
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [newCounter, setNewCounter] = useState(1);

  const stats = useMemo(() => {
    let activeCount = 0;
    let totalQty = 0;
    let totalNominal = 0;
    let uploadedResiCount = 0;
    let modifiedCount = 0;
    let createdCount = 0;
    let deletedCount = 0;
    let deletedWithResiCount = 0;

    for (const r of rows) {
      if (r.markedForDelete) {
        deletedCount++;
        if (r.original?.status === 'sudah_upload') deletedWithResiCount++;
        continue;
      }
      activeCount++;
      totalQty += Math.max(0, Math.round(Number(r.totalProduct) || 0));
      totalNominal += Math.max(0, Math.round(Number(r.nominal) || 0));
      if (r.original?.status === 'sudah_upload') uploadedResiCount++;
      if (r.isNew) createdCount++;
      else if (isDraftRowModified(r)) modifiedCount++;
    }

    return {
      activeCount,
      totalQty,
      totalNominal,
      uploadedResiCount,
      modifiedCount,
      createdCount,
      deletedCount,
      deletedWithResiCount,
      totalChanges: modifiedCount + createdCount + deletedCount,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter === 'changed') {
        if (!r.isNew && !r.markedForDelete && !isDraftRowModified(r)) {
          return false;
        }
      } else if (statusFilter === 'sudah_upload') {
        if (r.original?.status !== 'sudah_upload') return false;
      } else if (statusFilter === 'belum_upload') {
        if (r.original?.status === 'sudah_upload') return false;
      }

      if (!q) return true;
      return (
        r.spv.toLowerCase().includes(q) ||
        r.canvasserId.toLowerCase().includes(q) ||
        r.canvasserName.toLowerCase().includes(q) ||
        r.productId.toLowerCase().includes(q) ||
        r.productName.toLowerCase().includes(q) ||
        r.catatan.toLowerCase().includes(q) ||
        r.date.includes(q) ||
        r.rowNo.includes(q)
      );
    });
  }, [rows, search, statusFilter]);

  const pagination = usePagination(filteredRows, {
    defaultPageSize: 20,
    resetKey: `${search}|${statusFilter}`,
  });

  const updateCell = (
    draftId: string,
    field: keyof Omit<
      DraftPaymentRow,
      'draftId' | 'isNew' | 'markedForDelete' | 'original'
    >,
    value: string
  ) => {
    setRows((prev) =>
      prev.map((row) =>
        row.draftId === draftId ? { ...row, [field]: value } : row
      )
    );
  };

  const handleAddRow = () => {
    const maxRowNo = rows.reduce((max, r) => {
      const n = Number(r.rowNo);
      return Number.isFinite(n) && n > max ? n : max;
    }, 0);
    const defaultDate =
      rows.find((r) => r.date)?.date || new Date().toISOString().slice(0, 10);
    const defaultSpv = rows.find((r) => r.spv)?.spv || spvOptions[0] || '';

    const newRow: DraftPaymentRow = {
      draftId: `new-${Date.now()}-${newCounter}`,
      isNew: true,
      markedForDelete: false,
      rowNo: String(maxRowNo + 1),
      date: defaultDate,
      spv: defaultSpv,
      canvasserId: '',
      canvasserName: '',
      productId: '',
      productName: '',
      totalProduct: '1',
      nominal: '0',
      catatan: '',
    };
    setNewCounter((c) => c + 1);
    setRows((prev) => [newRow, ...prev]);
    setSearch('');
    if (statusFilter === 'sudah_upload') setStatusFilter('all');
    pagination.setPage(1);
  };

  const handleToggleDelete = (row: DraftPaymentRow) => {
    if (row.isNew) {
      setRows((prev) => prev.filter((r) => r.draftId !== row.draftId));
      return;
    }
    setRows((prev) =>
      prev.map((r) =>
        r.draftId === row.draftId
          ? { ...r, markedForDelete: !r.markedForDelete }
          : r
      )
    );
  };

  const handleUndoRow = (row: DraftPaymentRow) => {
    if (row.isNew) {
      setRows((prev) => prev.filter((r) => r.draftId !== row.draftId));
      return;
    }
    const orig = row.original;
    if (!orig) return;
    setRows((prev) =>
      prev.map((r) =>
        r.draftId === row.draftId
          ? {
              ...r,
              markedForDelete: false,
              rowNo:
                orig.rowNo !== null && orig.rowNo !== undefined
                  ? String(orig.rowNo)
                  : '',
              date: orig.date,
              spv: orig.spv || '',
              canvasserId: orig.canvasserId || '',
              canvasserName: orig.canvasserName || '',
              productId: orig.productId || '',
              productName: orig.productName || '',
              totalProduct: String(orig.totalProduct ?? 0),
              nominal: String(orig.nominal ?? 0),
              catatan: orig.catatan || '',
            }
          : r
      )
    );
  };

  const handleResetAll = async () => {
    if (stats.totalChanges === 0) return;
    const ok = await confirm({
      title: 'Batalkan Semua Perubahan?',
      description: `Ada ${stats.totalChanges} perubahan belum disimpan. Semua editan akan dikembalikan ke data awal.`,
      confirmLabel: 'Ya, Reset',
      cancelLabel: 'Lanjut Edit',
      variant: 'warning',
    });
    if (!ok) return;
    setRows(buildInitialRows(records));
  };

  const handleSafeClose = async () => {
    if (batchEditMutation.isPending) return;
    if (stats.totalChanges > 0) {
      const ok = await confirm({
        title: 'Tutup Editor Tanpa Menyimpan?',
        description: `Masih ada ${stats.totalChanges} perubahan pada file "${file.fileName}" yang belum disimpan.`,
        confirmLabel: 'Tutup & Buang Perubahan',
        cancelLabel: 'Kembali Edit',
        variant: 'warning',
      });
      if (!ok) return;
    }
    onClose();
  };

  const handleSave = async () => {
    if (stats.totalChanges === 0) {
      showToast('Belum ada perubahan yang perlu disimpan.', 'info');
      return;
    }

    const updates: BatchEditExcelRowUpdate[] = [];
    const creates: BatchEditExcelRowCreate[] = [];
    const deleteIds: string[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.markedForDelete) {
        if (!r.isNew) deleteIds.push(r.draftId);
        continue;
      }

      const modified = r.isNew || isDraftRowModified(r);
      if (!modified) continue;

      const label = r.rowNo ? `No #${r.rowNo}` : `baris #${i + 1}`;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(r.date.trim())) {
        showToast(
          `Tanggal pada ${label} tidak valid (gunakan format YYYY-MM-DD).`,
          'warning'
        );
        return;
      }
      if (!r.canvasserName.trim()) {
        showToast(`Canvasser Name pada ${label} wajib diisi.`, 'warning');
        return;
      }
      const qty = Number(r.totalProduct || 0);
      const nom = Number(r.nominal || 0);
      if (Number.isNaN(qty) || qty < 0) {
        showToast(`Total Product pada ${label} tidak boleh negatif.`, 'warning');
        return;
      }
      if (Number.isNaN(nom) || nom < 0) {
        showToast(`Total Payment pada ${label} tidak boleh negatif.`, 'warning');
        return;
      }

      const parsedRowNo = r.rowNo.trim() ? Number(r.rowNo.trim()) : null;
      const payloadCommon = {
        rowNo:
          parsedRowNo !== null && Number.isFinite(parsedRowNo) && parsedRowNo > 0
            ? Math.round(parsedRowNo)
            : null,
        date: r.date.trim(),
        spv: r.spv.trim(),
        canvasserId: r.canvasserId.trim(),
        canvasserName: r.canvasserName.trim(),
        productId: r.productId.trim(),
        productName: r.productName.trim(),
        totalProduct: Math.round(qty),
        nominal: Math.round(nom),
        catatan: r.catatan.trim(),
      };

      if (r.isNew) {
        creates.push(payloadCommon);
      } else {
        updates.push({
          id: r.draftId,
          ...payloadCommon,
        });
      }
    }

    if (stats.deletedWithResiCount > 0) {
      const ok = await confirm({
        title: `Hapus ${stats.deletedWithResiCount} Baris yang Sudah Ada Resi?`,
        description: `Ada ${stats.deletedWithResiCount} baris bertanda hapus yang sudah memiliki bukti resi. Menghapus baris tersebut akan ikut menghapus file resinya (jika tidak dipakai baris lain).`,
        confirmLabel: 'Ya, Simpan & Hapus',
        cancelLabel: 'Periksa Lagi',
        variant: 'danger',
      });
      if (!ok) return;
    }

    try {
      const res = await batchEditMutation.mutateAsync({
        fileId: file.id,
        updates,
        creates,
        deleteIds,
      });
      showToast(res.message || 'Perubahan isi file Excel berhasil disimpan!', 'success');
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal menyimpan perubahan isi file Excel.',
        'error'
      );
    }
  };

  return (
    <Modal
      open
      onClose={() => void handleSafeClose()}
      size="2xl"
      title={
        <span className="inline-flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5 text-emerald-600" />
          <span className="break-all">Edit Isi File: {file.fileName}</span>
        </span>
      }
      subtitle="Edit langsung baris data di dalam file Excel Root ini — perubahan langsung tersinkron ke Payment & Dashboard."
      footer={
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            {stats.totalChanges > 0 ? (
              <>
                {stats.modifiedCount > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    {stats.modifiedCount} Diubah
                  </span>
                )}
                {stats.createdCount > 0 && (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                    +{stats.createdCount} Baru
                  </span>
                )}
                {stats.deletedCount > 0 && (
                  <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                    -{stats.deletedCount} Dihapus
                  </span>
                )}
              </>
            ) : (
              <span className="text-[var(--text-muted)]">
                Belum ada perubahan yang dilakukan.
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            {stats.totalChanges > 0 && (
              <button
                type="button"
                disabled={batchEditMutation.isPending}
                onClick={() => void handleResetAll()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset
              </button>
            )}
            <button
              type="button"
              disabled={batchEditMutation.isPending}
              onClick={() => void handleSafeClose()}
              className="rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:text-[var(--text-primary)] disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={batchEditMutation.isPending || stats.totalChanges === 0}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>
                {batchEditMutation.isPending
                  ? 'Menyimpan...'
                  : `Simpan Perubahan${
                      stats.totalChanges > 0 ? ` (${stats.totalChanges})` : ''
                    }`}
              </span>
            </button>
          </div>
        </div>
      }
    >
      {/* Datalist suggestions */}
      <datalist id="excel-editor-spv-list">
        {spvOptions.map((spv) => (
          <option key={spv} value={spv} />
        ))}
      </datalist>
      <datalist id="excel-editor-canvasser-list">
        {canvasserOptions.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {/* Safety Banner + KPI Summary */}
      <div className="mb-4 space-y-3">
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <p>
            <strong>Bukti Resi Aman:</strong> Mengubah Tanggal, SPV, Canvasser,
            Produk, Qty, atau Nominal pada baris yang sudah terupload{' '}
            <strong>tidak akan menghapus bukti resi</strong> (kecuali barisnya
            dihapus).
          </p>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2">
            <p className="text-[10px] text-[var(--text-muted)]">Baris Aktif</p>
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {formatNumber(stats.activeCount)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2">
            <p className="text-[10px] text-[var(--text-muted)]">Total Produk</p>
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {formatNumber(stats.totalQty)} pcs
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2">
            <p className="text-[10px] text-[var(--text-muted)]">Total Nominal</p>
            <p className="truncate text-sm font-bold text-emerald-700 dark:text-emerald-400">
              {formatRupiah(stats.totalNominal)}
            </p>
          </div>
          <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2">
            <p className="text-[10px] text-[var(--text-muted)]">Bukti Resi</p>
            <p className="text-sm font-bold text-indigo-600 dark:text-indigo-400">
              {stats.uploadedResiCount} / {stats.activeCount} Sudah
            </p>
          </div>
        </div>

        {/* Toolbar */}
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1 sm:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari SPV, Canvasser, Produk, Catatan..."
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="all">Semua Baris ({rows.length})</option>
              <option value="changed">
                Hanya Diubah / Baru / Hapus ({stats.totalChanges})
              </option>
              <option value="sudah_upload">Sudah Upload Resi</option>
              <option value="belum_upload">Belum Upload Resi</option>
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onDownloadFile && (
              <button
                type="button"
                onClick={() => onDownloadFile(file)}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-emerald-500 hover:text-emerald-700 dark:hover:text-emerald-400"
                title="Download file Excel ini dengan nama aslinya"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                <span>Download Excel</span>
              </button>
            )}
            <button
              type="button"
              onClick={handleAddRow}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white transition hover:bg-emerald-700"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Tambah Baris</span>
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Editable Card List */}
      <div className="space-y-3 md:hidden">
        {pagination.paginatedItems.length === 0 ? (
          <p className="rounded-xl border border-[var(--border-color)] py-8 text-center text-xs text-[var(--text-muted)]">
            Tidak ada baris yang cocok dengan filter.
          </p>
        ) : (
          pagination.paginatedItems.map((row) => {
            const modified = isDraftRowModified(row);
            const hasResi = row.original?.status === 'sudah_upload';
            return (
              <div
                key={row.draftId}
                className={cn(
                  'space-y-2.5 rounded-2xl border p-3 text-xs transition',
                  row.markedForDelete
                    ? 'border-rose-300 bg-rose-50/60 opacity-75 dark:border-rose-900 dark:bg-rose-950/30'
                    : row.isNew
                    ? 'border-emerald-300 bg-emerald-50/40 dark:border-emerald-900 dark:bg-emerald-950/20'
                    : modified
                    ? 'border-amber-300 bg-amber-50/40 dark:border-amber-900 dark:bg-amber-950/20'
                    : 'border-[var(--border-color)] bg-[var(--bg-page)]/40'
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {row.isNew && (
                      <span className="rounded-full bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        BARU
                      </span>
                    )}
                    {modified && (
                      <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-white">
                        DIUBAH
                      </span>
                    )}
                    {row.markedForDelete && (
                      <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                        AKAN DIHAPUS
                      </span>
                    )}
                    {hasResi ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                        <CheckCircle2 className="h-3 w-3" />
                        Resi Aman
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                        <Clock className="h-3 w-3" />
                        Belum Resi
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1">
                    {(modified || row.markedForDelete) && !row.isNew && (
                      <button
                        type="button"
                        onClick={() => handleUndoRow(row)}
                        className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] p-1.5 text-[var(--text-secondary)]"
                        title="Kembalikan baris ini"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleDelete(row)}
                      className={cn(
                        'rounded-lg border p-1.5',
                        row.markedForDelete
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                          : 'border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-900 dark:bg-rose-950/40'
                      )}
                      title={
                        row.markedForDelete ? 'Batalkan hapus' : 'Hapus baris'
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      No
                    </label>
                    <input
                      type="number"
                      min={1}
                      disabled={row.markedForDelete}
                      value={row.rowNo}
                      onChange={(e) =>
                        updateCell(row.draftId, 'rowNo', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Last Update *
                    </label>
                    <input
                      type="date"
                      disabled={row.markedForDelete}
                      value={row.date}
                      onChange={(e) =>
                        updateCell(row.draftId, 'date', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      SPV
                    </label>
                    <input
                      type="text"
                      list="excel-editor-spv-list"
                      disabled={row.markedForDelete}
                      value={row.spv}
                      onChange={(e) =>
                        updateCell(row.draftId, 'spv', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Canvasser ID
                    </label>
                    <input
                      type="text"
                      disabled={row.markedForDelete}
                      value={row.canvasserId}
                      onChange={(e) =>
                        updateCell(row.draftId, 'canvasserId', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Canvasser Name *
                    </label>
                    <input
                      type="text"
                      list="excel-editor-canvasser-list"
                      disabled={row.markedForDelete}
                      value={row.canvasserName}
                      onChange={(e) =>
                        updateCell(row.draftId, 'canvasserName', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Product ID
                    </label>
                    <input
                      type="text"
                      disabled={row.markedForDelete}
                      value={row.productId}
                      onChange={(e) =>
                        updateCell(row.draftId, 'productId', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Product Name
                    </label>
                    <input
                      type="text"
                      disabled={row.markedForDelete}
                      value={row.productName}
                      onChange={(e) =>
                        updateCell(row.draftId, 'productName', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Total Product
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={row.markedForDelete}
                      value={row.totalProduct}
                      onChange={(e) =>
                        updateCell(row.draftId, 'totalProduct', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div>
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Total Payment (Rp)
                    </label>
                    <input
                      type="number"
                      min={0}
                      disabled={row.markedForDelete}
                      value={row.nominal}
                      onChange={(e) =>
                        updateCell(row.draftId, 'nominal', e.target.value)
                      }
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                  <div className="col-span-2">
                    <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-muted)]">
                      Catatan
                    </label>
                    <input
                      type="text"
                      disabled={row.markedForDelete}
                      value={row.catatan}
                      onChange={(e) =>
                        updateCell(row.draftId, 'catatan', e.target.value)
                      }
                      placeholder="Opsional..."
                      className={INPUT_CELL_CLS}
                    />
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Spreadsheet Table */}
      <div className="hidden overflow-x-auto rounded-xl border border-[var(--border-color)] md:block">
        <table className="w-full min-w-[1180px] text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)] text-[10px] uppercase text-[var(--text-secondary)]">
              <th className="w-[68px] px-2 py-2.5">No</th>
              <th className="w-[132px] px-2 py-2.5">Last Update *</th>
              <th className="w-[125px] px-2 py-2.5">SPV</th>
              <th className="w-[118px] px-2 py-2.5">Canvasser ID</th>
              <th className="min-w-[150px] px-2 py-2.5">Canvasser Name *</th>
              <th className="w-[116px] px-2 py-2.5">Product ID</th>
              <th className="min-w-[165px] px-2 py-2.5">Product Name</th>
              <th className="w-[82px] px-2 py-2.5 text-right">Qty</th>
              <th className="w-[126px] px-2 py-2.5 text-right">
                Total Payment
              </th>
              <th className="w-[130px] px-2 py-2.5">Catatan</th>
              <th className="w-[96px] px-2 py-2.5">Resi</th>
              <th className="w-[74px] px-2 py-2.5 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-color)]">
            {pagination.paginatedItems.length === 0 ? (
              <tr>
                <td
                  colSpan={12}
                  className="px-4 py-10 text-center text-[var(--text-muted)]"
                >
                  Tidak ada baris yang cocok dengan pencarian/filter.
                </td>
              </tr>
            ) : (
              pagination.paginatedItems.map((row) => {
                const modified = isDraftRowModified(row);
                const hasResi = row.original?.status === 'sudah_upload';
                return (
                  <tr
                    key={row.draftId}
                    className={cn(
                      'transition',
                      row.markedForDelete
                        ? 'bg-rose-50/70 line-through opacity-65 dark:bg-rose-950/30'
                        : row.isNew
                        ? 'bg-emerald-50/50 dark:bg-emerald-950/20'
                        : modified
                        ? 'bg-amber-50/50 dark:bg-amber-950/20'
                        : 'hover:bg-slate-50/60 dark:hover:bg-slate-800/20'
                    )}
                  >
                    <td className="px-1.5 py-1.5">
                      <input
                        type="number"
                        min={1}
                        disabled={row.markedForDelete}
                        value={row.rowNo}
                        onChange={(e) =>
                          updateCell(row.draftId, 'rowNo', e.target.value)
                        }
                        className={cn(INPUT_CELL_CLS, 'font-mono text-center')}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="date"
                        disabled={row.markedForDelete}
                        value={row.date}
                        onChange={(e) =>
                          updateCell(row.draftId, 'date', e.target.value)
                        }
                        className={cn(INPUT_CELL_CLS, 'font-mono text-[11px]')}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="text"
                        list="excel-editor-spv-list"
                        disabled={row.markedForDelete}
                        value={row.spv}
                        onChange={(e) =>
                          updateCell(row.draftId, 'spv', e.target.value)
                        }
                        className={INPUT_CELL_CLS}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="text"
                        disabled={row.markedForDelete}
                        value={row.canvasserId}
                        onChange={(e) =>
                          updateCell(row.draftId, 'canvasserId', e.target.value)
                        }
                        className={cn(INPUT_CELL_CLS, 'font-mono text-[11px]')}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="text"
                        list="excel-editor-canvasser-list"
                        disabled={row.markedForDelete}
                        value={row.canvasserName}
                        onChange={(e) =>
                          updateCell(
                            row.draftId,
                            'canvasserName',
                            e.target.value
                          )
                        }
                        placeholder="Wajib diisi"
                        className={cn(
                          INPUT_CELL_CLS,
                          !row.canvasserName.trim() &&
                            !row.markedForDelete &&
                            'border-rose-400'
                        )}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="text"
                        disabled={row.markedForDelete}
                        value={row.productId}
                        onChange={(e) =>
                          updateCell(row.draftId, 'productId', e.target.value)
                        }
                        className={cn(INPUT_CELL_CLS, 'font-mono text-[11px]')}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="text"
                        disabled={row.markedForDelete}
                        value={row.productName}
                        onChange={(e) =>
                          updateCell(row.draftId, 'productName', e.target.value)
                        }
                        className={INPUT_CELL_CLS}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="number"
                        min={0}
                        disabled={row.markedForDelete}
                        value={row.totalProduct}
                        onChange={(e) =>
                          updateCell(
                            row.draftId,
                            'totalProduct',
                            e.target.value
                          )
                        }
                        className={cn(INPUT_CELL_CLS, 'text-right font-semibold')}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="number"
                        min={0}
                        disabled={row.markedForDelete}
                        value={row.nominal}
                        onChange={(e) =>
                          updateCell(row.draftId, 'nominal', e.target.value)
                        }
                        className={cn(
                          INPUT_CELL_CLS,
                          'text-right font-semibold text-emerald-700 dark:text-emerald-400'
                        )}
                      />
                    </td>
                    <td className="px-1.5 py-1.5">
                      <input
                        type="text"
                        disabled={row.markedForDelete}
                        value={row.catatan}
                        onChange={(e) =>
                          updateCell(row.draftId, 'catatan', e.target.value)
                        }
                        placeholder="-"
                        className={INPUT_CELL_CLS}
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <div className="flex flex-col gap-0.5">
                        {row.isNew ? (
                          <span className="inline-flex w-fit rounded-full bg-emerald-600 px-2 py-0.5 text-[9px] font-bold text-white">
                            BARU
                          </span>
                        ) : hasResi ? (
                          <span
                            className="inline-flex w-fit items-center gap-0.5 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300"
                            title={
                              row.original?.senderName
                                ? `Pengirim: ${row.original.senderName}`
                                : 'Resi sudah terupload'
                            }
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            Sudah
                          </span>
                        ) : (
                          <span className="inline-flex w-fit items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            <Clock className="h-3 w-3" />
                            Belum
                          </span>
                        )}
                        {modified && (
                          <span className="text-[9px] font-bold uppercase text-amber-600 dark:text-amber-400">
                            Diubah
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {(modified || row.markedForDelete) && !row.isNew && (
                          <button
                            type="button"
                            onClick={() => handleUndoRow(row)}
                            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Kembalikan baris ini"
                          >
                            <Undo2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleToggleDelete(row)}
                          className={cn(
                            'rounded-lg p-1.5 transition',
                            row.markedForDelete
                              ? 'bg-emerald-100 text-emerald-700 hover:bg-emerald-200 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950'
                          )}
                          title={
                            row.markedForDelete
                              ? 'Batalkan hapus baris'
                              : 'Hapus baris'
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {filteredRows.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border-color)]">
          <PaginationBar
            currentPage={pagination.currentPage}
            totalPages={pagination.totalPages}
            totalItems={pagination.totalItems}
            pageSize={pagination.pageSize}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </div>
      )}
    </Modal>
  );
}

export function ExcelPaymentsEditorModal({
  open,
  onClose,
  file,
  records,
  spvOptions,
  canvasserOptions,
  onDownloadFile,
}: ExcelPaymentsEditorModalProps) {
  if (!open || !file) return null;

  return (
    <ExcelPaymentsEditorBody
      key={file.id}
      file={file}
      records={records}
      spvOptions={spvOptions}
      canvasserOptions={canvasserOptions}
      onDownloadFile={onDownloadFile}
      onClose={onClose}
    />
  );
}
