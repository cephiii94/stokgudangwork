'use client';

import React, { useMemo, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Copy, Check, Search } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import type { SerialNumberItem } from '@/types/stock';
import { cn } from '@/lib/utils';

interface QrCodeModalProps {
  open: boolean;
  onClose: () => void;
  productName: string;
  jenis?: string;
  items: SerialNumberItem[];
}

export function QrCodeModal({
  open,
  onClose,
  productName,
  jenis,
  items,
}: QrCodeModalProps) {
  const [search, setSearch] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [copied, setCopied] = useState(false);

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter((item) => item.id.toLowerCase().includes(q));
  }, [items, search]);

  const activeItem =
    filteredItems[selectedIndex] ?? filteredItems[0] ?? null;

  const label = jenis === 'kartu-perdana' ? 'MSISDN' : 'Serial Number';

  const handleCopy = async () => {
    if (!activeItem?.id) return;
    try {
      await navigator.clipboard.writeText(activeItem.id);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API fallback ignored
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => {
        setSearch('');
        setSelectedIndex(0);
        onClose();
      }}
      title={`Rincian SN (Alokasi): ${productName}`}
      subtitle={`Total ${items.length} ${label} tersedia`}
      size="lg"
    >
      <div className="grid gap-6 md:grid-cols-2">
        {/* QR Display */}
        <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-6 text-center">
          <h4 className="mb-3 text-sm font-semibold text-[var(--text-secondary)]">
            QR Code {label}
          </h4>
          {activeItem?.id ? (
            <>
              <div className="rounded-xl bg-white p-4 shadow-sm">
                <QRCodeSVG value={activeItem.id} size={176} level="M" />
              </div>
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-1.5">
                <code className="font-mono text-sm font-semibold text-[var(--text-primary)]">
                  {activeItem.id}
                </code>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="rounded p-1 text-[var(--text-secondary)] transition hover:bg-slate-100 hover:text-[var(--brand-primary)] dark:hover:bg-slate-800"
                  title="Salin nomor"
                >
                  {copied ? (
                    <Check className="h-4 w-4 text-emerald-500" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </button>
              </div>
            </>
          ) : (
            <p className="py-12 text-sm text-[var(--text-muted)]">
              Tidak ada {label} yang cocok.
            </p>
          )}
        </div>

        {/* Serial Number List */}
        <div className="flex flex-col">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h4 className="text-sm font-semibold text-[var(--text-primary)]">
              Daftar {label}
            </h4>
            <span className="text-xs text-[var(--text-muted)]">
              {filteredItems.length} / {items.length}
            </span>
          </div>

          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setSelectedIndex(0);
              }}
              placeholder={`Cari ${label}...`}
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-9 pr-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>

          <div className="max-h-72 overflow-y-auto rounded-xl border border-[var(--border-color)]">
            {filteredItems.length === 0 ? (
              <p className="p-6 text-center text-sm text-[var(--text-muted)]">
                Tidak ada data ditemukan.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-color)]">
                {filteredItems.map((item, idx) => {
                  const isActive = activeItem?.id === item.id;
                  return (
                    <li key={`${item.id}-${idx}`}>
                      <button
                        type="button"
                        onClick={() => setSelectedIndex(idx)}
                        className={cn(
                          'flex w-full items-center justify-between px-3.5 py-2.5 text-left text-sm transition',
                          isActive
                            ? 'bg-[var(--brand-primary)] font-semibold text-white'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800/70'
                        )}
                      >
                        <span className="font-mono">
                          {idx + 1}. {item.id}
                        </span>
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5 text-[10px] uppercase',
                            isActive
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                          )}
                        >
                          {item.status}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
