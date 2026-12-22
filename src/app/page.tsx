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
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Modal } from '@/components/ui/modal';
import { QrCodeModal } from '@/components/qr-code-modal';
import { useAuthStatus } from '@/hooks/use-auth-status';
import { useStockDataset } from '@/hooks/use-stock';
import { cn, formatNumber, isDateToday } from '@/lib/utils';
import type { CanvasserProductGroup, SerialNumberItem } from '@/types/stock';

export default function HomePage() {
  const { data: authStatus } = useAuthStatus();
  const isCanvasser = authStatus?.user?.role === 'canvasser';
  const { data, isLoading, isError } = useStockDataset();

  const [jenisFilter, setJenisFilter] = useState<'kartu-perdana' | 'voucher'>(
    'kartu-perdana'
  );
  const [tipeFilter, setTipeFilter] = useState<'kosongan' | 'paket'>('kosongan');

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
    return Object.entries(map).sort(([a], [b]) => a.localeCompare(b));
  }, [canvasserProducts]);

  const selectedCanvasserProducts: CanvasserProductGroup[] = useMemo(() => {
    if (!selectedCanvasserModal) return [];
    return canvasserProducts.filter(
      (p) => p.canvasser === selectedCanvasserModal
    );
  }, [canvasserProducts, selectedCanvasserModal]);

  const gudangUpdatedAt = data?.updateTimestamps.gudang;
  const gudangIsToday = isDateToday(gudangUpdatedAt);

  return (
    <AppShell
      title={isCanvasser ? 'Ringkasan Stok Saya' : 'Ringkasan Stok'}
      subtitle={
        isCanvasser
          ? 'Pantau stok alokasi dan sell in milik Anda secara real-time'
          : 'Pantau stok gudang utama dan distribusi canvasser secara real-time'
      }
    >
      {isError && (
        <div className="mb-6 rounded-2xl border border-rose-300 bg-rose-50 p-4 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200">
          Gagal memuat data stok dari server. Pastikan koneksi internet aktif
          atau periksa pengaturan database.
        </div>
      )}

      {/* Section Stok Gudang (disembunyikan untuk role Canvasser — hanya lihat data sendiri) */}
      {!isCanvasser && (
      <section className="mb-8">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Package className="h-5 w-5 text-[var(--brand-primary)]" />
            <h3 className="text-base font-semibold text-[var(--text-primary)] sm:text-lg">
              Stok Gudang
            </h3>
          </div>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium',
              gudangIsToday
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                : 'bg-[var(--bg-surface)] text-[var(--text-muted)] border border-[var(--border-color)]'
            )}
          >
            <Clock className="h-3.5 w-3.5" />
            {isLoading
              ? 'Memuat...'
              : `Diperbarui: ${gudangUpdatedAt || 'Tidak ditemukan'}`}
          </span>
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
      )}

      {/* Section Stok Canvasser */}
      <section>
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="h-5 w-5 text-[var(--brand-primary)]" />
            <h3 className="text-base font-semibold text-[var(--text-primary)] sm:text-lg">
              {isCanvasser ? 'Stok Saya (Canvasser)' : 'Stok Canvasser'}
            </h3>
          </div>
          <span className="text-xs text-[var(--text-muted)]">
            {isCanvasser
              ? authStatus?.user?.canvasserName || authStatus?.user?.name || 'Data Saya'
              : `${canvasserSummaries.length} Canvasser aktif`}
          </span>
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
        ) : canvasserSummaries.length === 0 ? (
          <div className="surface-card p-8 text-center text-sm text-[var(--text-muted)]">
            Belum ada data stok canvasser.
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {canvasserSummaries.map(([name, summary]) => {
              const updateTime =
                data?.updateTimestamps.canvassers[name] || 'N/A';
              const isToday = isDateToday(updateTime);

              return (
                <div
                  key={name}
                  className="surface-card flex flex-col justify-between p-5 transition hover:border-[var(--brand-primary)]/60"
                >
                  <div>
                    <div className="mb-4 flex items-start justify-between gap-2">
                      <h4 className="text-base font-bold text-[var(--text-primary)]">
                        {name}
                      </h4>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium',
                          isToday
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                        )}
                      >
                        <Clock className="h-3 w-3" />
                        {updateTime}
                      </span>
                    </div>

                    <div className="mb-4 grid grid-cols-2 gap-3">
                      <div className="rounded-xl bg-[var(--bg-page)] p-3">
                        <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                          Stok Alokasi
                        </p>
                        <p className="mt-0.5 text-xl font-bold text-[var(--brand-primary)]">
                          {formatNumber(summary.alokasi)}
                        </p>
                      </div>
                      <div className="rounded-xl bg-[var(--bg-page)] p-3">
                        <p className="text-[11px] font-medium text-[var(--text-secondary)]">
                          Stok Sell In
                        </p>
                        <p className="mt-0.5 text-xl font-bold text-emerald-600 dark:text-emerald-400">
                          {formatNumber(summary.sellIn)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setSelectedCanvasserModal(name)}
                      className="flex-1 rounded-xl bg-[var(--brand-primary)] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
                    >
                      Lihat Detail
                    </button>
                    <Link
                      href={`/canvasser/${encodeURIComponent(name)}`}
                      className="inline-flex items-center justify-center rounded-xl border border-[var(--border-color)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] transition hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                      title="Buka halaman rinci"
                    >
                      <ArrowRight className="h-4 w-4" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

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
