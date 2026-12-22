'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Warehouse,
  Boxes,
  HandCoins,
  Signal,
  Radio,
  Cpu,
  Search,
  ChevronDown,
  Download,
  QrCode,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import {
  ProviderBadge,
  JenisBadge,
  TipeBadge,
} from '@/components/ui/badges';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { QrCodeModal } from '@/components/qr-code-modal';
import { usePagination } from '@/hooks/use-pagination';
import { useAuthStatus } from '@/hooks/use-auth-status';
import { useStockDataset } from '@/hooks/use-stock';
import { exportCanvasserToExcel, exportGudangToExcel } from '@/lib/excel';
import { cn, formatNumber } from '@/lib/utils';
import type { SerialNumberItem } from '@/types/stock';

export default function DashboardPage() {
  const { data: authStatus } = useAuthStatus();
  const isCanvasser = authStatus?.user?.role === 'canvasser';
  const { data, isLoading, isFetching, refetch } = useStockDataset();
  const [gudangExpanded, setGudangExpanded] = useState(true);
  const [gudangSearch, setGudangSearch] = useState('');
  const [canvasserSearch, setCanvasserSearch] = useState('');

  const [snModal, setSnModal] = useState<{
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

  const kpi = useMemo(() => {
    const totalGudang = gudangSummary.reduce((sum, p) => sum + p.stok, 0);
    const byProvider: Record<string, number> = {};
    for (const p of gudangSummary) {
      if (!p.provider) continue;
      byProvider[p.provider] = (byProvider[p.provider] || 0) + p.stok;
    }

    let totalAlokasi = 0;
    let totalSellIn = 0;
    for (const group of canvasserProducts) {
      for (const item of group.items) {
        if (item.status === 'Alokasi') totalAlokasi++;
        else if (item.status === 'Sell In') totalSellIn++;
      }
    }

    return { totalGudang, byProvider, totalAlokasi, totalSellIn };
  }, [gudangSummary, canvasserProducts]);

  const filteredGudang = useMemo(() => {
    const q = gudangSearch.trim().toLowerCase();
    if (!q) return gudangSummary;
    return gudangSummary.filter(
      (p) =>
        p.nama.toLowerCase().includes(q) ||
        p.provider.toLowerCase().includes(q) ||
        p.jenis.toLowerCase().includes(q)
    );
  }, [gudangSummary, gudangSearch]);

  const filteredCanvasser = useMemo(() => {
    const q = canvasserSearch.trim().toLowerCase();
    if (!q) return canvasserProducts;
    return canvasserProducts.filter(
      (p) =>
        p.nama.toLowerCase().includes(q) ||
        p.canvasser.toLowerCase().includes(q) ||
        p.provider.toLowerCase().includes(q)
    );
  }, [canvasserProducts, canvasserSearch]);

  const gudangPagination = usePagination(filteredGudang, {
    resetKey: gudangSearch,
  });
  const canvasserPagination = usePagination(filteredCanvasser, {
    resetKey: canvasserSearch,
  });

  return (
    <AppShell
      title={isCanvasser ? 'Dashboard Stok Saya' : 'Dashboard Rincian Stok'}
      subtitle={
        isCanvasser
          ? 'Rincian alokasi, sell in, dan export data stok milik Anda sendiri'
          : 'Analisa menyeluruh stok gudang, distribusi canvasser, dan export laporan Excel'
      }
    >
      {/* KPI Cards */}
      <section
        className={cn(
          'mb-7 grid grid-cols-2 gap-4',
          isCanvasser ? 'sm:grid-cols-3' : 'lg:grid-cols-3 xl:grid-cols-6'
        )}
      >
        {!isCanvasser && (
          <>
            <div className="surface-card flex items-center gap-3.5 p-4">
              <div className="rounded-xl bg-blue-100 p-2.5 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300">
                <Warehouse className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-lg font-bold text-[var(--text-primary)]">
                  {isLoading ? '...' : formatNumber(kpi.totalGudang)}
                </p>
                <p className="truncate text-xs text-[var(--text-secondary)]">
                  Total Gudang
                </p>
              </div>
            </div>

            {Object.entries(kpi.byProvider).map(([provider, total]) => {
              const Icon =
                provider === 'xl'
                  ? Signal
                  : provider === 'axis'
                  ? Radio
                  : Cpu;
              return (
                <div
                  key={provider}
                  className="surface-card flex items-center gap-3.5 p-4"
                >
                  <div className="rounded-xl bg-slate-100 p-2.5 text-[var(--brand-primary)] dark:bg-slate-800">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-lg font-bold text-[var(--text-primary)]">
                      {formatNumber(total)}
                    </p>
                    <p className="truncate text-xs text-[var(--text-secondary)]">
                      Stok {provider.toUpperCase()}
                    </p>
                  </div>
                </div>
              );
            })}
          </>
        )}

        <div className="surface-card flex items-center gap-3.5 p-4">
          <div className="rounded-xl bg-indigo-100 p-2.5 text-indigo-600 dark:bg-indigo-900/40 dark:text-indigo-300">
            <Boxes className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-lg font-bold text-[var(--text-primary)]">
              {isLoading ? '...' : formatNumber(kpi.totalAlokasi)}
            </p>
            <p className="truncate text-xs text-[var(--text-secondary)]">
              {isCanvasser ? 'Alokasi Saya' : 'Alokasi Canvasser'}
            </p>
          </div>
        </div>

        <div className="surface-card flex items-center gap-3.5 p-4">
          <div className="rounded-xl bg-emerald-100 p-2.5 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
            <HandCoins className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <p className="text-lg font-bold text-[var(--text-primary)]">
              {isLoading ? '...' : formatNumber(kpi.totalSellIn)}
            </p>
            <p className="truncate text-xs text-[var(--text-secondary)]">
              {isCanvasser ? 'Sell In Saya' : 'Sell In Canvasser'}
            </p>
          </div>
        </div>

        {isCanvasser && (
          <div className="surface-card flex items-center gap-3.5 p-4">
            <div className="rounded-xl bg-blue-100 p-2.5 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300">
              <Warehouse className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <p className="text-lg font-bold text-[var(--text-primary)]">
                {isLoading ? '...' : formatNumber(canvasserProducts.length)}
              </p>
              <p className="truncate text-xs text-[var(--text-secondary)]">
                Jenis Produk
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Collapsible Rincian Stok Gudang (khusus Admin/SPV/Guest, disembunyikan untuk Canvasser) */}
      {!isCanvasser && (
      <section className="surface-card mb-7 overflow-hidden">
        <div
          onClick={() => setGudangExpanded((prev) => !prev)}
          className="flex cursor-pointer flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4"
        >
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              Rincian Stok Gudang ({filteredGudang.length})
            </h3>
            <p className="text-xs text-[var(--text-muted)]">
              Klik header untuk membuka atau menutup tabel
            </p>
          </div>

          <div
            className="flex flex-wrap items-center gap-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={gudangSearch}
                onChange={(e) => setGudangSearch(e.target.value)}
                placeholder="Cari produk gudang..."
                className="w-48 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-1.5 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] sm:w-60"
              />
            </div>

            <button
              type="button"
              onClick={() => exportGudangToExcel(filteredGudang)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-emerald-500 hover:text-emerald-600"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>

            <button
              type="button"
              onClick={() => setGudangExpanded((prev) => !prev)}
              className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Toggle tabel gudang"
            >
              <ChevronDown
                className={cn(
                  'h-4 w-4 transition-transform',
                  gudangExpanded && 'rotate-180'
                )}
              />
            </button>
          </div>
        </div>

        {gudangExpanded && (
          <>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-xs uppercase text-[var(--text-secondary)]">
                  <th className="px-5 py-3">Nama Produk</th>
                  <th className="px-3 py-3">Provider</th>
                  <th className="px-3 py-3">Jenis</th>
                  <th className="px-3 py-3">Tipe</th>
                  <th className="px-3 py-3 text-right">Stok</th>
                  <th className="px-5 py-3 text-right">SN Gudang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {filteredGudang.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-5 py-8 text-center text-sm text-[var(--text-muted)]"
                    >
                      {isLoading ? 'Memuat data...' : 'Data tidak ditemukan.'}
                    </td>
                  </tr>
                ) : (
                  gudangPagination.paginatedItems.map((p) => {
                    const snItems = data?.gudangSerialNumbers[p.nama] ?? [];
                    return (
                      <tr
                        key={p.nama}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                      >
                        <td className="px-5 py-3 font-medium text-[var(--text-primary)]">
                          {p.nama}
                        </td>
                        <td className="px-3 py-3">
                          <ProviderBadge provider={p.provider} />
                        </td>
                        <td className="px-3 py-3">
                          <JenisBadge jenis={p.jenis} />
                        </td>
                        <td className="px-3 py-3">
                          <TipeBadge tipe={p.tipe} />
                        </td>
                        <td className="px-3 py-3 text-right font-semibold">
                          {formatNumber(p.stok)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              setSnModal({
                                open: true,
                                productName: p.nama,
                                jenis: p.jenis,
                                items: snItems,
                              })
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>
                              {snItems.length > 0
                                ? `${snItems.length} SN`
                                : 'Lihat'}
                            </span>
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <PaginationBar
            currentPage={gudangPagination.currentPage}
            totalPages={gudangPagination.totalPages}
            totalItems={gudangPagination.totalItems}
            pageSize={gudangPagination.pageSize}
            onPageChange={gudangPagination.setPage}
            onPageSizeChange={gudangPagination.setPageSize}
            onRefresh={() => void refetch()}
            isRefreshing={isFetching}
          />
          </>
        )}
      </section>
      )}

      {/* Rincian Stok Canvasser */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            {isCanvasser
              ? `Rincian Stok Saya (${filteredCanvasser.length})`
              : `Rincian Stok Canvasser (${filteredCanvasser.length})`}
          </h3>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={canvasserSearch}
                onChange={(e) => setCanvasserSearch(e.target.value)}
                placeholder="Cari produk / canvasser..."
                className="w-48 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-1.5 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] sm:w-64"
              />
            </div>

            <button
              type="button"
              onClick={() => exportCanvasserToExcel(filteredCanvasser)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] hover:border-emerald-500 hover:text-emerald-600"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Excel</span>
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-xs uppercase text-[var(--text-secondary)]">
                <th className="px-5 py-3">Nama Produk</th>
                <th className="px-3 py-3">Canvasser</th>
                <th className="px-3 py-3">Provider</th>
                <th className="px-3 py-3">Jenis</th>
                <th className="px-3 py-3">Tipe</th>
                <th className="px-3 py-3 text-right">Alokasi</th>
                <th className="px-5 py-3 text-right">Sell In</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {filteredCanvasser.length === 0 ? (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-8 text-center text-sm text-[var(--text-muted)]"
                  >
                    {isLoading ? 'Memuat data...' : 'Data tidak ditemukan.'}
                  </td>
                </tr>
              ) : (
                canvasserPagination.paginatedItems.map((p) => {
                  const alokasi = p.items.filter(
                    (i) => i.status === 'Alokasi'
                  ).length;
                  const sellIn = p.items.filter(
                    (i) => i.status === 'Sell In'
                  ).length;

                  return (
                    <tr
                      key={`${p.canvasser}-${p.nama}`}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                    >
                      <td className="px-5 py-3 font-medium text-[var(--text-primary)]">
                        {p.nama}
                      </td>
                      <td className="px-3 py-3">
                        <Link
                          href={`/canvasser/${encodeURIComponent(p.canvasser)}`}
                          className="font-semibold text-[var(--brand-primary)] hover:underline"
                        >
                          {p.canvasser}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        <ProviderBadge provider={p.provider} />
                      </td>
                      <td className="px-3 py-3">
                        <JenisBadge jenis={p.jenis} />
                      </td>
                      <td className="px-3 py-3">
                        <TipeBadge tipe={p.tipe} />
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-[var(--brand-primary)]">
                        {formatNumber(alokasi)}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                        {formatNumber(sellIn)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          currentPage={canvasserPagination.currentPage}
          totalPages={canvasserPagination.totalPages}
          totalItems={canvasserPagination.totalItems}
          pageSize={canvasserPagination.pageSize}
          onPageChange={canvasserPagination.setPage}
          onPageSizeChange={canvasserPagination.setPageSize}
          onRefresh={() => void refetch()}
          isRefreshing={isFetching}
        />
      </section>

      <QrCodeModal
        open={snModal.open}
        onClose={() => setSnModal((prev) => ({ ...prev, open: false }))}
        productName={snModal.productName}
        jenis={snModal.jenis}
        items={snModal.items}
      />
    </AppShell>
  );
}
