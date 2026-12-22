'use client';

import React, { useMemo, useState } from 'react';
import {
  Plus,
  Filter,
  Download,
  Trash2,
  Pencil,
  Save,
  Search,
  X,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useConfirm, useToast } from '@/components/providers';
import { usePagination } from '@/hooks/use-pagination';
import {
  useDeleteStockOpname,
  useSaveStockOpname,
  useStockDataset,
  useStockOpnames,
} from '@/hooks/use-stock';
import { useAuthStatus } from '@/hooks/use-auth-status';
import { exportOpnameToExcel } from '@/lib/excel';
import { cn, formatNumber } from '@/lib/utils';
import type { StockOpnameItem, StockOpnameRecord } from '@/types/stock';

interface EditableRow {
  rowId: string;
  name: string;
  system: number;
  physical: number;
  note: string;
  isManual: boolean;
}

export default function StockOpnamePage() {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { data: stockData } = useStockDataset();
  const { data: authStatus } = useAuthStatus();
  const isGuest = Boolean(
    (authStatus?.isGuest && !authStatus?.user) ||
      authStatus?.user?.role === 'guest'
  );
  const isCanvasser = authStatus?.user?.role === 'canvasser';
  const ownCanvasserLocation =
    authStatus?.user?.canvasserName?.trim() ||
    authStatus?.user?.name?.trim() ||
    authStatus?.user?.employeeCode?.trim() ||
    '';

  const [filterDate, setFilterDate] = useState('');
  const [filterLocation, setFilterLocation] = useState('All');

  const {
    data: opnameData,
    isLoading,
    isFetching,
    refetch: refetchOpnames,
  } = useStockOpnames({
    date: filterDate,
    location: filterLocation,
  });
  const saveMutation = useSaveStockOpname();
  const deleteMutation = useDeleteStockOpname();

  // Modal Form SO State
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [soDate, setSoDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [soLocation, setSoLocation] = useState('Gudang');
  const [soSearch, setSoSearch] = useState('');
  const [rows, setRows] = useState<EditableRow[]>([]);

  // Detail Modal State
  const [detailRecord, setDetailRecord] = useState<StockOpnameRecord | null>(
    null
  );

  const gudangSummary = useMemo(
    () => stockData?.gudangSummary ?? [],
    [stockData?.gudangSummary]
  );
  const canvasserProducts = useMemo(
    () => stockData?.canvasserProducts ?? [],
    [stockData?.canvasserProducts]
  );

  const canvasserNames = useMemo(() => {
    return Array.from(new Set(canvasserProducts.map((p) => p.canvasser))).sort();
  }, [canvasserProducts]);

  const masterProductNames = useMemo(() => {
    const names = new Set<string>();
    gudangSummary.forEach((p) => names.add(p.nama));
    canvasserProducts.forEach((p) => names.add(p.nama));
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [gudangSummary, canvasserProducts]);

  const getSystemStock = (productName: string, locationName: string) => {
    if (!productName) return 0;
    if (locationName === 'Gudang') {
      const found = gudangSummary.find((p) => p.nama === productName);
      return found ? found.stok : 0;
    }
    const locLower = locationName.trim().toLowerCase();
    const found = canvasserProducts.find(
      (p) =>
        (isCanvasser || p.canvasser.trim().toLowerCase() === locLower) &&
        p.nama === productName
    );
    return found ? found.items.filter((i) => i.status === 'Alokasi').length : 0;
  };

  const buildRowsForLocation = (locationName: string): EditableRow[] => {
    if (locationName === 'Gudang') {
      return gudangSummary.map((p, idx) => ({
        rowId: `g-${idx}-${p.nama}`,
        name: p.nama,
        system: p.stok,
        physical: p.stok,
        note: '',
        isManual: false,
      }));
    }

    const locLower = locationName.trim().toLowerCase();
    const list = isCanvasser
      ? canvasserProducts
      : canvasserProducts.filter(
          (p) => p.canvasser.trim().toLowerCase() === locLower
        );
    return list.map((p, idx) => {
      const sys = p.items.filter((i) => i.status === 'Alokasi').length;
      return {
        rowId: `c-${idx}-${p.nama}`,
        name: p.nama,
        system: sys,
        physical: sys,
        note: '',
        isManual: false,
      };
    });
  };

  const openNewSoModal = () => {
    if (isGuest) return;
    const defaultLoc = isCanvasser ? ownCanvasserLocation : 'Gudang';
    setEditingId(undefined);
    setSoDate(new Date().toISOString().slice(0, 10));
    setSoLocation(defaultLoc);
    setSoSearch('');
    setRows(buildRowsForLocation(defaultLoc));
    setFormOpen(true);
  };

  const openEditSoModal = (record: StockOpnameRecord) => {
    if (isGuest) return;
    setDetailRecord(null);
    setEditingId(record.id);
    setSoDate(record.date);
    setSoLocation(record.location);
    setSoSearch('');
    setRows(
      record.items.map((item, idx) => ({
        rowId: `edit-${idx}-${item.name}`,
        name: item.name,
        system: item.system,
        physical: item.physical,
        note: item.note || '',
        isManual: true,
      }))
    );
    setFormOpen(true);
  };

  const handleLocationChange = (nextLoc: string) => {
    setSoLocation(nextLoc);
    setRows(buildRowsForLocation(nextLoc));
  };

  const addManualRow = () => {
    setRows((prev) => [
      ...prev,
      {
        rowId: `manual-${Date.now()}-${Math.random()}`,
        name: '',
        system: 0,
        physical: 0,
        note: '',
        isManual: true,
      },
    ]);
  };

  const updateRow = (rowId: string, patch: Partial<EditableRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        return { ...row, ...patch };
      })
    );
  };

  const removeRow = (rowId: string) => {
    setRows((prev) => prev.filter((r) => r.rowId !== rowId));
  };

  const handleSave = async () => {
    const validItems: StockOpnameItem[] = rows
      .filter((r) => r.name.trim().length > 0)
      .map((r) => ({
        name: r.name,
        system: r.system,
        physical: r.physical,
        note: r.note,
      }));

    if (validItems.length === 0) {
      showToast('Pilih minimal 1 produk sebelum menyimpan SO.', 'warning');
      return;
    }

    try {
      const res = await saveMutation.mutateAsync({
        id: editingId,
        date: soDate,
        location: soLocation,
        items: validItems,
      });
      showToast(
        `Laporan SO berhasil disimpan (${
          res.storage === 'neon' ? 'Neon PostgreSQL' : 'Penyimpanan Lokal'
        }).`,
        'success'
      );
      setFormOpen(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan laporan SO.',
        'error'
      );
    }
  };

  const handleDelete = async (record: StockOpnameRecord) => {
    const ok = await confirm({
      title: 'Hapus Laporan Stock Opname?',
      description: `Laporan SO ${record.kode} untuk lokasi "${record.location}" akan dihapus permanen.`,
      details: 'Riwayat hasil pengecekan fisik pada laporan ini tidak dapat dipulihkan.',
      confirmLabel: 'Ya, Hapus Laporan',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteMutation.mutateAsync(record.id);
      setDetailRecord(null);
      showToast('Laporan Stock Opname dihapus.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus laporan.',
        'error'
      );
    }
  };

  const visibleModalRows = useMemo(() => {
    const q = soSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.name === '' || r.name.toLowerCase().includes(q)
    );
  }, [rows, soSearch]);

  const records = useMemo(
    () => opnameData?.records ?? [],
    [opnameData?.records]
  );

  const opnamePagination = usePagination(records, {
    resetKey: `${filterDate}|${filterLocation}`,
  });

  return (
    <AppShell
      title="Rekap Stock Opname (SO)"
      subtitle={`Catat hasil opname fisik gudang & canvasser secara permanen (${
        opnameData?.storage === 'neon'
          ? 'tersimpan di Neon PostgreSQL'
          : 'tersimpan di server lokal'
      })`}
    >
      {/* Filter & Action Bar */}
      <section className="surface-card mb-6 flex flex-wrap items-end justify-between gap-4 p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Filter Tanggal
            </label>
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>

          {isCanvasser ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Lokasi Saya
              </label>
              <div className="rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 px-3 py-2 text-xs font-semibold text-[var(--brand-primary)]">
                {ownCanvasserLocation || 'Akun Saya'}
              </div>
            </div>
          ) : (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Filter Lokasi
              </label>
              <select
                value={filterLocation}
                onChange={(e) => setFilterLocation(e.target.value)}
                className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              >
                <option value="All">Semua Lokasi</option>
                <option value="Gudang">GUDANG UTAMA</option>
                {canvasserNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {(filterDate || filterLocation !== 'All') && (
            <button
              type="button"
              onClick={() => {
                setFilterDate('');
                setFilterLocation('All');
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Filter className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={records.length === 0}
            onClick={() => exportOpnameToExcel(records)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-emerald-500 hover:text-emerald-600 disabled:opacity-40"
          >
            <Download className="h-4 w-4" />
            <span>Export Excel</span>
          </button>

          {!isGuest && (
            <button
              type="button"
              onClick={openNewSoModal}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--brand-primary-dark)]"
            >
              <Plus className="h-4 w-4" />
              <span>Buat SO Baru</span>
            </button>
          )}
        </div>
      </section>

      {/* Riwayat SO Table */}
      <section className="surface-card overflow-hidden">
        <div className="border-b border-[var(--border-color)] px-5 py-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            Riwayat Stock Opname ({records.length})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-xs uppercase text-[var(--text-secondary)]">
                <th className="px-5 py-3">Kode</th>
                <th className="px-3 py-3">Tanggal</th>
                <th className="px-3 py-3">Lokasi</th>
                <th className="px-3 py-3 text-right">Item SO</th>
                <th className="px-3 py-3 text-right">Total Sistem</th>
                <th className="px-3 py-3 text-right">Total Fisik</th>
                <th className="px-3 py-3 text-right">Selisih</th>
                <th className="px-5 py-3 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-8 text-center text-sm text-[var(--text-muted)]"
                  >
                    Memuat riwayat SO...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    {isGuest ? (
                      'Belum ada laporan Stock Opname untuk filter ini.'
                    ) : (
                      <>
                        Belum ada laporan Stock Opname untuk filter ini. Klik{' '}
                        <strong>Buat SO Baru</strong> untuk mulai mencatat.
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                opnamePagination.paginatedItems.map((rec) => {
                  const totalSistem = rec.items.reduce(
                    (sum, i) => sum + i.system,
                    0
                  );
                  const totalFisik = rec.items.reduce(
                    (sum, i) => sum + i.physical,
                    0
                  );
                  const totalSelisih = totalFisik - totalSistem;
                  const hasIssue = rec.items.some(
                    (i) => i.physical !== i.system
                  );

                  return (
                    <tr
                      key={rec.id}
                      onClick={() => setDetailRecord(rec)}
                      className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-slate-800/50"
                    >
                      <td className="px-5 py-3 font-mono text-xs font-semibold text-[var(--brand-primary)]">
                        {rec.kode}
                      </td>
                      <td className="px-3 py-3">{rec.date}</td>
                      <td className="px-3 py-3">
                        <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                          {rec.location}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        {rec.items.length} Item
                      </td>
                      <td className="px-3 py-3 text-right">
                        {formatNumber(totalSistem)}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold">
                        {formatNumber(totalFisik)}
                      </td>
                      <td
                        className={cn(
                          'px-3 py-3 text-right font-bold',
                          totalSelisih === 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        )}
                      >
                        {totalSelisih > 0 ? `+${totalSelisih}` : totalSelisih}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {hasIssue ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                            <AlertTriangle className="h-3 w-3" />
                            Selisih
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            Valid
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

        <PaginationBar
          currentPage={opnamePagination.currentPage}
          totalPages={opnamePagination.totalPages}
          totalItems={opnamePagination.totalItems}
          pageSize={opnamePagination.pageSize}
          onPageChange={opnamePagination.setPage}
          onPageSizeChange={opnamePagination.setPageSize}
          onRefresh={() => void refetchOpnames()}
          isRefreshing={isFetching}
        />
      </section>

      {/* Modal Input / Edit Lembar SO */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingId ? 'Edit Lembar Stock Opname' : 'Lembar Stock Opname Baru'}
        subtitle="Sesuaikan jumlah fisik lapangan dan tambahkan catatan bila ada selisih"
        size="xl"
        footer={
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-[var(--text-secondary)]">
              Total baris: <strong>{rows.length}</strong> • Selisih:{' '}
              <strong>
                {rows.filter((r) => r.physical !== r.system).length} item
              </strong>
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={saveMutation.isPending}
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
              >
                <Save className="h-4 w-4" />
                <span>
                  {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Laporan'}
                </span>
              </button>
            </div>
          </div>
        }
      >
        <div className="mb-4 grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Tanggal SO
            </label>
            <input
              type="date"
              value={soDate}
              onChange={(e) => setSoDate(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Lokasi Opname
            </label>
            {isCanvasser ? (
              <div className="w-full rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 px-3 py-2 text-xs font-semibold text-[var(--brand-primary)]">
                {soLocation || ownCanvasserLocation || 'Akun Saya'}
              </div>
            ) : (
              <select
                value={soLocation}
                onChange={(e) => handleLocationChange(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              >
                <option value="Gudang">GUDANG UTAMA</option>
                {canvasserNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Cari Barang di Lembar
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={soSearch}
                onChange={(e) => setSoSearch(e.target.value)}
                placeholder="Ketik nama produk..."
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>
        </div>

        <div className="max-h-[45vh] overflow-auto rounded-xl border border-[var(--border-color)]">
          <table className="w-full text-left text-xs sm:text-sm">
            <thead className="sticky top-0 z-10 bg-[var(--bg-page)] text-xs uppercase text-[var(--text-secondary)]">
              <tr className="border-b border-[var(--border-color)]">
                <th className="min-w-[200px] px-3 py-2.5">Produk</th>
                <th className="w-20 px-2 py-2.5 text-center">Sistem</th>
                <th className="w-24 px-2 py-2.5 text-center">Fisik</th>
                <th className="w-20 px-2 py-2.5 text-center">Selisih</th>
                <th className="min-w-[140px] px-3 py-2.5">Keterangan</th>
                <th className="w-10 px-2 py-2.5"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {visibleModalRows.map((row) => {
                const diff = row.physical - row.system;
                return (
                  <tr key={row.rowId}>
                    <td className="px-3 py-2">
                      <select
                        value={row.name}
                        onChange={(e) => {
                          const newName = e.target.value;
                          const sys = getSystemStock(newName, soLocation);
                          updateRow(row.rowId, {
                            name: newName,
                            system: sys,
                            physical: sys,
                          });
                        }}
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      >
                        <option value="">Pilih Produk...</option>
                        {masterProductNames.map((prod) => (
                          <option key={prod} value={prod}>
                            {prod}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-center font-semibold text-[var(--text-secondary)]">
                      {row.system}
                    </td>
                    <td className="px-2 py-2 text-center">
                      <input
                        type="number"
                        min={0}
                        value={row.physical}
                        onChange={(e) =>
                          updateRow(row.rowId, {
                            physical: Math.max(
                              0,
                              parseInt(e.target.value, 10) || 0
                            ),
                          })
                        }
                        className="w-20 rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2 py-1 text-center text-xs font-semibold text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td
                      className={cn(
                        'px-2 py-2 text-center font-bold',
                        diff === 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      )}
                    >
                      {diff > 0 ? `+${diff}` : diff}
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="text"
                        value={row.note}
                        onChange={(e) =>
                          updateRow(row.rowId, { note: e.target.value })
                        }
                        placeholder="Catatan..."
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td className="px-2 py-2 text-center">
                      <button
                        type="button"
                        onClick={() => removeRow(row.rowId)}
                        className="rounded p-1 text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                        title="Hapus baris"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <button
          type="button"
          onClick={addManualRow}
          className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-[var(--border-color)] py-2.5 text-xs font-semibold text-[var(--brand-primary)] transition hover:border-[var(--brand-primary)] hover:bg-blue-50/50 dark:hover:bg-slate-800/60"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Item Baris Baru</span>
        </button>
      </Modal>

      {/* Modal Detail Laporan SO */}
      <Modal
        open={Boolean(detailRecord)}
        onClose={() => setDetailRecord(null)}
        title={`Rincian Laporan ${detailRecord?.kode ?? ''}`}
        subtitle={
          detailRecord
            ? `${detailRecord.date} • Lokasi: ${detailRecord.location}`
            : ''
        }
        size="lg"
        footer={
          detailRecord &&
          (isGuest ? (
            <div className="flex items-center justify-end">
              <button
                type="button"
                onClick={() => setDetailRecord(null)}
                className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Tutup
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                disabled={deleteMutation.isPending}
                onClick={() => handleDelete(detailRecord)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-100 dark:bg-rose-950/60 dark:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
                <span>Hapus Laporan</span>
              </button>

              <button
                type="button"
                onClick={() => openEditSoModal(detailRecord)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
              >
                <Pencil className="h-4 w-4" />
                <span>Edit Data</span>
              </button>
            </div>
          ))
        }
      >
        {detailRecord && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-color)] text-xs uppercase text-[var(--text-secondary)]">
                  <th className="py-2.5 pr-3">Produk</th>
                  <th className="px-2 py-2.5 text-right">Sistem</th>
                  <th className="px-2 py-2.5 text-right">Fisik</th>
                  <th className="px-2 py-2.5 text-right">Selisih</th>
                  <th className="py-2.5 pl-3">Keterangan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {detailRecord.items.map((item, idx) => {
                  const diff = item.physical - item.system;
                  return (
                    <tr key={`${item.name}-${idx}`}>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                        {item.name}
                      </td>
                      <td className="px-2 py-2.5 text-right">{item.system}</td>
                      <td className="px-2 py-2.5 text-right font-semibold">
                        {item.physical}
                      </td>
                      <td
                        className={cn(
                          'px-2 py-2.5 text-right font-bold',
                          diff === 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        )}
                      >
                        {diff > 0 ? `+${diff}` : diff}
                      </td>
                      <td className="py-2.5 pl-3 text-xs text-[var(--text-secondary)]">
                        {item.note || '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
