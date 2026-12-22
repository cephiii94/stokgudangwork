'use client';

import React, { useRef } from 'react';
import {
  Camera,
  FileText,
  Image as ImageIcon,
  Plus,
  SlidersHorizontal,
  UploadCloud,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

export interface QueuedReceiptFile {
  localId: string;
  file: File;
  previewUrl: string | null;
  useCustomMeta: boolean;
  senderName: string;
  transferDate: string;
  catatan: string;
}

export function createQueuedReceiptFile(file: File): QueuedReceiptFile {
  const localId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  return {
    localId,
    file,
    previewUrl: file.type.startsWith('image/')
      ? URL.createObjectURL(file)
      : null,
    useCustomMeta: false,
    senderName: '',
    transferDate: '',
    catatan: '',
  };
}

export function revokeQueuedReceiptUrls(items: QueuedReceiptFile[]): void {
  for (const item of items) {
    if (item.previewUrl) {
      URL.revokeObjectURL(item.previewUrl);
    }
  }
}

function formatFileSize(bytes: number): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface PaymentReceiptQueueProps {
  items: QueuedReceiptFile[];
  existingCount?: number;
  maxTotal?: number;
  singleOnly?: boolean;
  defaultSenderName: string;
  defaultTransferDate: string;
  emptyDesktopLabel?: string;
  onAddFiles: (files: File[]) => void;
  onRemoveItem: (localId: string) => void;
  onUpdateItem: (localId: string, patch: Partial<QueuedReceiptFile>) => void;
}

export function PaymentReceiptQueue({
  items,
  existingCount = 0,
  maxTotal = 10,
  singleOnly = false,
  defaultSenderName,
  defaultTransferDate,
  emptyDesktopLabel,
  onAddFiles,
  onRemoveItem,
  onUpdateItem,
}: PaymentReceiptQueueProps) {
  const desktopInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraRef = useRef<HTMLInputElement | null>(null);
  const mobileGalleryRef = useRef<HTMLInputElement | null>(null);

  const remainingSlots = singleOnly
    ? 1
    : Math.max(0, maxTotal - existingCount - items.length);
  const canAddMore = singleOnly ? true : remainingSlots > 0;

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    onAddFiles(Array.from(fileList));
    e.target.value = '';
  };

  return (
    <div className="space-y-3">
      {/* Input picker (tampil penuh jika belum ada file atau masih bisa tambah) */}
      {canAddMore && (
        <>
          {/* Mobile: 2 tombol besar Kamera & Galeri/PDF */}
          <div className="grid grid-cols-2 gap-3 sm:hidden">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--brand-primary)]/50 bg-[var(--brand-primary)]/5 px-3 py-4 text-center active:scale-[0.98]">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white shadow-xs">
                <Camera className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Foto Kamera
                </p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  {items.length > 0 ? 'Tambah foto lagi' : 'Langsung jepret struk'}
                </p>
              </div>
              <input
                ref={mobileCameraRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handleInputChange}
                className="hidden"
              />
            </label>

            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-4 text-center active:scale-[0.98]">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <ImageIcon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Galeri / PDF
                </p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  {singleOnly ? 'Pilih 1 file' : 'Bisa pilih banyak file'}
                </p>
              </div>
              <input
                ref={mobileGalleryRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                multiple={!singleOnly}
                onChange={handleInputChange}
                className="hidden"
              />
            </label>
          </div>

          {/* Desktop: dropzone */}
          <label
            className={cn(
              'hidden cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-color)] bg-[var(--bg-page)] text-center transition hover:border-[var(--brand-primary)] sm:flex',
              items.length > 0 ? 'px-4 py-3.5' : 'p-6'
            )}
          >
            {items.length > 0 ? (
              <div className="flex items-center gap-2 text-xs font-semibold text-[var(--brand-primary)]">
                <Plus className="h-4 w-4" />
                <span>
                  {singleOnly
                    ? 'Klik untuk ganti file terpilih'
                    : `Tambah Foto / PDF Lagi (sisa ${remainingSlots} slot)`}
                </span>
              </div>
            ) : (
              <>
                <UploadCloud className="mb-2 h-8 w-8 text-[var(--brand-primary)]" />
                <span className="text-xs font-semibold text-[var(--text-primary)]">
                  {emptyDesktopLabel ||
                    (singleOnly
                      ? 'Klik untuk pilih foto / PDF bukti payment'
                      : 'Klik untuk pilih 1 atau beberapa foto / PDF bukti transfer')}
                </span>
                <span className="mt-1 text-[11px] text-[var(--text-muted)]">
                  JPG, PNG, WebP, atau PDF (maks 10 MB/file
                  {singleOnly ? '' : `, maks ${maxTotal} bukti per tagihan`}) —
                  disimpan ke cloudra.id S3
                </span>
              </>
            )}
            <input
              ref={desktopInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              multiple={!singleOnly}
              onChange={handleInputChange}
              className="hidden"
            />
          </label>
        </>
      )}

      {/* Daftar Antrean File Siap Upload */}
      {items.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--text-primary)]">
              File Siap Diunggah ({items.length})
            </span>
            {!singleOnly && (
              <span className="text-[var(--text-muted)]">
                Total di tagihan nanti: {existingCount + items.length}/{maxTotal}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {items.map((item, idx) => (
              <div
                key={item.localId}
                className="overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)]"
              >
                <div className="flex items-center gap-3 p-2.5">
                  {item.previewUrl ? (
                    <img
                      src={item.previewUrl}
                      alt={item.file.name}
                      className="h-12 w-12 shrink-0 rounded-xl border border-[var(--border-color)] object-cover"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-rose-50 text-rose-600 dark:bg-rose-950/60">
                      <FileText className="h-5 w-5" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="inline-flex shrink-0 rounded-md bg-[var(--brand-primary)]/10 px-1.5 py-0.5 text-[10px] font-bold text-[var(--brand-primary)]">
                        #{existingCount + idx + 1}
                      </span>
                      <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                        {item.file.name}
                      </p>
                    </div>
                    <p className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                      {formatFileSize(item.file.size)}
                      {item.useCustomMeta && item.senderName.trim()
                        ? ` • Pengirim: ${item.senderName.trim()}`
                        : defaultSenderName.trim()
                        ? ` • Ikut pengirim utama (${defaultSenderName.trim()})`
                        : ' • Siap diunggah'}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {!singleOnly && items.length > 1 && (
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateItem(item.localId, {
                            useCustomMeta: !item.useCustomMeta,
                            senderName: item.senderName || defaultSenderName,
                            transferDate:
                              item.transferDate || defaultTransferDate,
                          })
                        }
                        title="Atur Nama Pengirim / Tanggal Transfer khusus untuk file ini"
                        className={cn(
                          'inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-semibold transition',
                          item.useCustomMeta
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]'
                            : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)]/50'
                        )}
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        <span className="hidden sm:inline">Beda Info</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveItem(item.localId)}
                      className="rounded-lg p-1.5 text-[var(--text-muted)] transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                      aria-label={`Hapus ${item.file.name}`}
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {/* Form opsional beda pengirim / tgl transfer / catatan khusus file ini */}
                {!singleOnly && item.useCustomMeta && (
                  <div className="grid gap-2 border-t border-[var(--border-color)] bg-[var(--bg-surface)]/70 p-2.5 sm:grid-cols-3">
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-secondary)]">
                        Pengirim (File ini)
                      </label>
                      <input
                        type="text"
                        value={item.senderName}
                        onChange={(e) =>
                          onUpdateItem(item.localId, {
                            senderName: e.target.value,
                          })
                        }
                        placeholder={defaultSenderName || 'Nama pengirim'}
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-secondary)]">
                        Tgl Transfer
                      </label>
                      <input
                        type="date"
                        value={item.transferDate}
                        onChange={(e) =>
                          onUpdateItem(item.localId, {
                            transferDate: e.target.value,
                          })
                        }
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </div>
                    <div>
                      <label className="mb-0.5 block text-[10px] font-semibold text-[var(--text-secondary)]">
                        Catatan (Opsional)
                      </label>
                      <input
                        type="text"
                        value={item.catatan}
                        onChange={(e) =>
                          onUpdateItem(item.localId, {
                            catatan: e.target.value,
                          })
                        }
                        placeholder="Misal: Transfer BCA tahap 2"
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1.5 text-[11px] text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
