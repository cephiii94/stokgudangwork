'use client';

import React, { use, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Boxes,
  HandCoins,
  Tags,
  Search,
  QrCode,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { ProviderBadge, JenisBadge } from '@/components/ui/badges';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { QrCodeModal } from '@/components/qr-code-modal';
import { usePagination } from '@/hooks/use-pagination';
import { useAuthStatus } from '@/hooks/use-auth-status';
import { useStockDataset } from '@/hooks/use-stock';
import {
  buildCanvasserScope,
  isLocationOwnedByCanvasser,
} from '@/lib/auth/canvasser-scope';
import { formatNumber } from '@/lib/utils';
import type { SerialNumberItem } from '@/types/stock';

export default function CanvasserDetailPage({
  params,
}: {
  params: Promise<{ name: string }>;
}) {
  const { name } = use(params);
  const canvasserName = decodeURIComponent(name);

  const { data: authStatus } = useAuthStatus();
  const sessionUser = authStatus?.user ?? null;
  const isRestrictedCanvasserView =
    sessionUser?.role === 'canvasser' &&
    !isLocationOwnedByCanvasser(buildCanvasserScope(sessionUser), canvasserName);

  const { data, isLoading, isFetching, refetch } = useStockDataset();
  const [search, setSearch] = useState('');
  const [qrState, setQrState] = useState<{
    open: boolean;
    productName: string;
    jenis?: string;
    items: SerialNumberItem[];
  }>({ open: false, productName: '', items: [] });

  const products = useMemo(() => {
    return (data?.canvasserProducts ?? []).filter(
      (p) => p.canvasser.toLowerCase() === canvasserName.toLowerCase()
    );
  }, [data?.canvasserProducts, canvasserName]);

  const summary = useMemo(() => {
    let alokasi = 0;
    let sellIn = 0;
    for (const p of products) {
      for (const item of p.items) {
        if (item.status === 'Alokasi') alokasi++;
        else if (item.status === 'Sell In') sellIn++;
      }
    }
    return { alokasi, sellIn, productCount: products.length };
  }, [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) => p.nama.toLowerCase().includes(q));
  }, [products, search]);

  const productPagination = usePagination(filtered, { resetKey: search });

  return (
    <AppShell
      title={`Detail Stok: ${canvasserName}`}
      subtitle="Rincian alokasi, sell in, dan QR Code MSISDN / Serial Number"
    >
      <div className="mb-5">
        <Link
          href="/"
          className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Kembali ke Ringkasan</span>
        </Link>
      </div>

      {isRestrictedCanvasserView ? (
        <div className="surface-card p-8 text-center">
          <p className="text-sm font-bold text-[var(--text-primary)]">
            Akses Terbatas
          </p>
          <p className="mt-1.5 text-xs text-[var(--text-secondary)]">
            Akun Canvasser hanya dapat melihat data stok miliknya sendiri.
          </p>
        </div>
      ) : (
        <>

      {/* Summary Cards */}
      <section className="mb-6 grid gap-4 sm:grid-cols-3">
        <div className="surface-card flex items-center gap-4 p-5">
          <div className="rounded-xl bg-blue-100 p-3 text-blue-600 dark:bg-blue-900/40 dark:text-blue-300">
            <Boxes className="h-5 w-5" />
          </div>
          <div>
            <p className="text-2xl font-bold text-[var(--text-primary)]">
              {isLoading ? '...' : formatNumber(summary.alokasi)}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Total Stok Alokasi
            </p>
          </div>
        </div>

        <div className="surface-card flex items-center gap-4 p-5">
          <div className="rounded-xl bg-emerald-100 p-3 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
            <HandCoins className="h-5 w-5" />
          </div>
          <div>
            <p className="text-2xl font-bold text-[var(--text-primary)]">
              {isLoading ? '...' : formatNumber(summary.sellIn)}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Total Stok Sell In
            </p>
          </div>
        </div>

        <div className="surface-card flex items-center gap-4 p-5">
          <div className="rounded-xl bg-purple-100 p-3 text-purple-600 dark:bg-purple-900/40 dark:text-purple-300">
            <Tags className="h-5 w-5" />
          </div>
          <div>
            <p className="text-2xl font-bold text-[var(--text-primary)]">
              {isLoading ? '...' : formatNumber(summary.productCount)}
            </p>
            <p className="text-xs text-[var(--text-secondary)]">Jenis Produk</p>
          </div>
        </div>
      </section>

      {/* Product Table */}
      <section className="surface-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            Rincian Produk
          </h3>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama produk..."
              className="w-56 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-1.5 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-xs uppercase text-[var(--text-secondary)]">
                <th className="px-5 py-3">Nama Produk</th>
                <th className="px-3 py-3">Provider</th>
                <th className="px-3 py-3">Jenis</th>
                <th className="px-3 py-3 text-right">Alokasi</th>
                <th className="px-3 py-3 text-right">Sell In</th>
                <th className="px-5 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {filtered.length === 0 ? (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-8 text-center text-sm text-[var(--text-muted)]"
                  >
                    {isLoading ? 'Memuat data...' : 'Produk tidak ditemukan.'}
                  </td>
                </tr>
              ) : (
                productPagination.paginatedItems.map((p) => {
                  const alokasiItems = p.items.filter(
                    (i) => i.status === 'Alokasi'
                  );
                  const sellInCount = p.items.filter(
                    (i) => i.status === 'Sell In'
                  ).length;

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
                              setQrState({
                                open: true,
                                productName: p.nama,
                                jenis: p.jenis,
                                items: alokasiItems,
                              })
                            }
                            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
                          >
                            <QrCode className="h-3.5 w-3.5" />
                            <span>Lihat SN</span>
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

        <PaginationBar
          currentPage={productPagination.currentPage}
          totalPages={productPagination.totalPages}
          totalItems={productPagination.totalItems}
          pageSize={productPagination.pageSize}
          onPageChange={productPagination.setPage}
          onPageSizeChange={productPagination.setPageSize}
          onRefresh={() => void refetch()}
          isRefreshing={isFetching}
        />
      </section>

      <QrCodeModal
        open={qrState.open}
        onClose={() => setQrState((prev) => ({ ...prev, open: false }))}
        productName={qrState.productName}
        jenis={qrState.jenis}
        items={qrState.items}
      />
        </>
      )}
    </AppShell>
  );
}
