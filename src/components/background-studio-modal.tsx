'use client';

import React, { useRef, useState } from 'react';
import {
  Check,
  ImagePlus,
  Link2,
  Moon,
  RotateCcw,
  Sparkles,
  Sun,
  Trash2,
  Wand2,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { useBackground, useTheme, useToast } from '@/components/providers';
import { cn } from '@/lib/utils';

function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.onload = () => {
      const src = String(reader.result || '');
      const img = new Image();
      img.onerror = () => reject(new Error('File bukan gambar yang valid.'));
      img.onload = () => {
        const maxDim = 1600;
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
        if (!ctx) {
          resolve(src);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const compressed = canvas.toDataURL('image/jpeg', 0.82);
        resolve(compressed);
      };
      img.src = src;
    };
    reader.readAsDataURL(file);
  });
}

export function BackgroundStudioModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const {
    settings,
    presets,
    setPreset,
    setCustomImage,
    setGlassMode,
    toggleAmbientMotion,
    resetBackground,
  } = useBackground();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [urlInput, setUrlInput] = useState('');
  const [uploading, setUploading] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast('Pilih file gambar (JPG, PNG, atau WebP).', 'warning');
      return;
    }
    try {
      setUploading(true);
      const dataUrl = await compressImageFile(file);
      setCustomImage(dataUrl);
      showToast('Background kustom berhasil diterapkan.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal memuat gambar.',
        'error'
      );
    } finally {
      setUploading(false);
    }
  };

  const handleApplyUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) return;
    if (!/^https?:\/\/.+/i.test(trimmed)) {
      showToast('URL gambar harus diawali http:// atau https://', 'warning');
      return;
    }
    setCustomImage(trimmed);
    setUrlInput('');
    showToast('Background dari URL berhasil diterapkan.', 'success');
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span className="inline-flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[var(--brand-primary)]" />
          <span>Studio Background & Glassmorphism</span>
        </span>
      }
      subtitle="Ganti latar belakang di balik panel kaca mengambang — tema biru pastel tetap terjaga"
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => {
              resetBackground();
              showToast('Tampilan dikembalikan ke Pastel Sky default.', 'info');
            }}
            className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Reset Default</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[var(--brand-primary)] px-5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--brand-primary-dark)]"
          >
            Selesai
          </button>
        </div>
      }
    >
      <div className="space-y-5 pb-2">
        {/* Preset Pastel Blue Wallpapers */}
        <div>
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Preset Latar Biru Pastel
            </h4>
            <span className="text-[11px] text-[var(--text-muted)]">
              {settings.customImage ? 'Foto kustom aktif' : `${presets.length} pilihan`}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {presets.map((preset) => {
              const isSelected =
                !settings.customImage && settings.presetId === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => {
                    setPreset(preset.id);
                    showToast(`Background: ${preset.name}`, 'info');
                  }}
                  className={cn(
                    'group relative overflow-hidden rounded-2xl border p-2.5 text-left transition',
                    isSelected
                      ? 'border-[var(--brand-primary)] ring-2 ring-[var(--brand-primary)]/30'
                      : 'border-[var(--border-color)] hover:border-[var(--brand-primary)]/60'
                  )}
                  style={{
                    background: 'var(--glass-subcard-bg)',
                  }}
                >
                  <div
                    className="relative mb-2.5 h-16 w-full overflow-hidden rounded-xl border border-white/60 shadow-inner"
                    style={{
                      background:
                        theme === 'dark'
                          ? preset.darkBackground
                          : preset.lightBackground,
                    }}
                  >
                    {/* Tiny floating glass card preview inside swatch */}
                    <div className="absolute inset-2 flex items-center gap-1.5 rounded-lg border border-white/60 bg-white/40 p-1.5 backdrop-blur-md dark:border-blue-300/20 dark:bg-slate-900/45">
                      <div className="h-full w-2 rounded-full bg-white/70 dark:bg-blue-300/30" />
                      <div className="flex-1 space-y-1">
                        <div className="h-2 w-3/4 rounded-full bg-white/80 dark:bg-blue-200/35" />
                        <div className="h-1.5 w-1/2 rounded-full bg-white/55 dark:bg-blue-200/20" />
                      </div>
                    </div>
                    {isSelected && (
                      <span className="absolute right-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--brand-primary)] text-white shadow">
                        <Check className="h-3 w-3" />
                      </span>
                    )}
                  </div>
                  <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                    {preset.name}
                  </p>
                  <p className="truncate text-[10px] text-[var(--text-muted)]">
                    {preset.subtitle}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Custom Wallpaper Upload or Image URL */}
        <div className="glass-subcard rounded-2xl p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
                Background Gambar Sendiri
              </h4>
              <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                Upload foto dari perangkat atau tempel tautan gambar untuk latar belakang kaca mengambang
              </p>
            </div>
            {settings.customImage && (
              <button
                type="button"
                onClick={() => {
                  setCustomImage(null);
                  showToast('Background kustom dihapus.', 'info');
                }}
                className="inline-flex items-center gap-1 rounded-full border border-rose-300/70 bg-rose-50/80 px-2.5 py-1 text-[11px] font-semibold text-rose-600 transition hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
                <span>Hapus Foto</span>
              </button>
            )}
          </div>

          <div className="flex flex-col gap-2.5 sm:flex-row">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-60"
            >
              <ImagePlus className="h-4 w-4" />
              <span>{uploading ? 'Memproses...' : 'Upload Foto'}</span>
            </button>

            <form
              onSubmit={handleApplyUrl}
              className="flex flex-1 items-center gap-2"
            >
              <div className="relative flex-1">
                <Link2 className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="url"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://... (URL gambar)"
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] py-2.5 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
              <button
                type="submit"
                className="glass-pill shrink-0 rounded-xl px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)]"
              >
                Pakai URL
              </button>
            </form>
          </div>
        </div>

        {/* Glass Intensity, Motion & Theme Toggles */}
        <div className="grid gap-3 sm:grid-cols-3">
          {/* Glass Style */}
          <div className="glass-subcard flex flex-col justify-between gap-2.5 rounded-2xl p-3.5">
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Efek Kaca
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Transparansi panel mengambang
              </p>
            </div>
            <div className="inline-flex rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-0.5 text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => setGlassMode('crystal')}
                className={cn(
                  'flex-1 rounded-lg py-1.5 transition',
                  settings.glassMode === 'crystal'
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)]'
                )}
              >
                Crystal
              </button>
              <button
                type="button"
                onClick={() => setGlassMode('frosted')}
                className={cn(
                  'flex-1 rounded-lg py-1.5 transition',
                  settings.glassMode === 'frosted'
                    ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)]'
                )}
              >
                Frosted
              </button>
            </div>
          </div>

          {/* Light / Dark Mode */}
          <div className="glass-subcard flex flex-col justify-between gap-2.5 rounded-2xl p-3.5">
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Nuansa Warna
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Biru pastel terang atau malam
              </p>
            </div>
            <button
              type="button"
              onClick={toggleTheme}
              className="glass-pill inline-flex items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span>Mode Terang</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                  <span>Mode Malam</span>
                </>
              )}
            </button>
          </div>

          {/* Ambient Orb Animation */}
          <div className="glass-subcard flex flex-col justify-between gap-2.5 rounded-2xl p-3.5">
            <div>
              <p className="text-xs font-semibold text-[var(--text-primary)]">
                Cahaya Mengalir
              </p>
              <p className="text-[11px] text-[var(--text-muted)]">
                Animasi lembut latar pastel
              </p>
            </div>
            <button
              type="button"
              onClick={toggleAmbientMotion}
              className={cn(
                'inline-flex items-center justify-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition',
                settings.ambientMotion
                  ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'glass-pill text-[var(--text-secondary)]'
              )}
            >
              <Wand2 className="h-3.5 w-3.5" />
              <span>{settings.ambientMotion ? 'Aktif' : 'Nonaktif'}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
