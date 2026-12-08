'use client';

import React, { useState } from 'react';
import {
  UploadCloud,
  FileSpreadsheet,
  Database,
  Download,
  RefreshCw,
  CheckCircle2,
  Copy,
  Check,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/app-shell';
import { useToast } from '@/components/providers';
import { useStockDataset } from '@/hooks/use-stock';
import { downloadExcelTemplate, parseExcelOrCsvFile } from '@/lib/excel';
import type { SyncPayload } from '@/types/stock';

export default function SyncPage() {
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const { data } = useStockDataset();

  const [parsedPayload, setParsedPayload] = useState<SyncPayload | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [fileSize, setFileSize] = useState<number>(0);
  const [importing, setImporting] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const payload = await parseExcelOrCsvFile(file);
      setParsedPayload(payload);
      setFileName(file.name);
      setFileSize(file.size);
      showToast(
        `File dibaca: ${payload.gudang.length} produk gudang & ${payload.canvasserItems.length} SN canvasser.`,
        'info'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.',
        'error'
      );
    }
  };

  const handleImportSubmit = async () => {
    if (!parsedPayload) return;
    setImporting(true);
    try {
      const res = await fetch('/api/sync/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...parsedPayload,
          fileName,
          fileSize,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Import gagal');

      showToast(json.message || 'Import berhasil!', 'success');
      queryClient.invalidateQueries({ queryKey: ['stock-dataset'] });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat import.',
        'error'
      );
    } finally {
      setImporting(false);
    }
  };

  const handleMigrateFirebase = async () => {
    setMigrating(true);
    try {
      const res = await fetch('/api/sync/firebase-to-neon', {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Migrasi gagal');

      showToast(json.message || 'Sinkronisasi selesai!', 'success');
      queryClient.invalidateQueries({ queryKey: ['stock-dataset'] });
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal migrasi dari Firebase.',
        'warning'
      );
    } finally {
      setMigrating(false);
    }
  };

  const webhookEndpoint =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/sync/import`
      : '/api/sync/import';

  const copyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(webhookEndpoint);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <AppShell
      title="Import Excel & Sinkronisasi Data"
      subtitle="Unggah file Excel/CSV, tarik data dari Firebase lama, atau hubungkan Google Sheets otomatis"
    >
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Card 1: Upload Excel / CSV */}
        <section className="surface-card p-6">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="rounded-xl bg-emerald-100 p-2.5 text-emerald-600 dark:bg-emerald-900/40 dark:text-emerald-300">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Import File Excel / CSV
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Mendukung sheet &quot;Gudang&quot; &amp; &quot;Canvasser&quot;
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={downloadExcelTemplate}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
            >
              <Download className="h-3.5 w-3.5" />
              Template
            </button>
          </div>

          <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-color)] bg-[var(--bg-page)] p-8 text-center transition hover:border-[var(--brand-primary)]">
            <UploadCloud className="mb-2 h-8 w-8 text-[var(--brand-primary)]" />
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {fileName || 'Klik untuk pilih file .xlsx / .xls / .csv'}
            </span>
            <span className="mt-1 text-xs text-[var(--text-muted)]">
              Kolom Gudang: nama, provider, jenis, tipe, stok
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {parsedPayload && (
            <div className="mt-4 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-4">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-[var(--text-primary)]">
                  Siap di-import ({parsedPayload.lastUpdate})
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-500" />
              </div>
              <div className="mt-3 grid grid-cols-2 gap-3 text-center">
                <div className="rounded-lg bg-[var(--bg-surface)] p-2.5">
                  <p className="text-lg font-bold text-[var(--brand-primary)]">
                    {parsedPayload.gudang.length}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Baris Stok Gudang
                  </p>
                </div>
                <div className="rounded-lg bg-[var(--bg-surface)] p-2.5">
                  <p className="text-lg font-bold text-emerald-600 dark:text-emerald-400">
                    {parsedPayload.canvasserItems.length}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Item SN Canvasser
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={importing}
                onClick={handleImportSubmit}
                className="mt-4 w-full rounded-xl bg-[var(--brand-primary)] py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
              >
                {importing ? 'Memproses Import...' : 'Kirim & Simpan ke Database'}
              </button>
            </div>
          )}
        </section>

        {/* Card 2: Firebase Bridge -> Neon & Google Sheets Webhook */}
        <div className="space-y-6">
          <section className="surface-card p-6">
            <div className="mb-3 flex items-center gap-2.5">
              <div className="rounded-xl bg-amber-100 p-2.5 text-amber-600 dark:bg-amber-900/40 dark:text-amber-300">
                <Database className="h-5 w-5" />
              </div>
              <div>
                <h3 className="text-base font-semibold text-[var(--text-primary)]">
                  Bridge Firebase → Neon PostgreSQL
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Status saat ini:{' '}
                  <strong>
                    {data?.source === 'neon'
                      ? 'Neon PostgreSQL Aktif'
                      : 'Firebase Bridge (Server-Side)'}
                  </strong>
                </p>
              </div>
            </div>

            <p className="mb-4 text-xs leading-relaxed text-[var(--text-secondary)]">
              Klik tombol di bawah untuk menyalin snapshot stok &amp; seluruh SN
              canvasser dari Firebase RTDB lama langsung ke tabel PostgreSQL
              Neon Anda.
            </p>

            <button
              type="button"
              disabled={migrating}
              onClick={handleMigrateFirebase}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 py-2.5 text-xs font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary)] hover:text-white disabled:opacity-50"
            >
              <RefreshCw
                className={migrating ? 'h-4 w-4 animate-spin' : 'h-4 w-4'}
              />
              <span>
                {migrating
                  ? 'Menyinkronkan dari Firebase...'
                  : 'Sinkronkan Data Firebase ke Neon'}
              </span>
            </button>
          </section>

          <section className="surface-card p-6">
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              Integrasi Otomatis Google Sheets (Apps Script)
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-[var(--text-secondary)]">
              Gunakan template script di{' '}
              <code className="rounded bg-[var(--bg-page)] px-1.5 py-0.5 font-mono text-[11px]">
                scripts/google-apps-script-sync.gs
              </code>{' '}
              pada Google Sheets Anda dan arahkan ke endpoint webhook berikut
              dengan header{' '}
              <code className="rounded bg-[var(--bg-page)] px-1.5 py-0.5 font-mono text-[11px]">
                x-sync-secret
              </code>
              :
            </p>

            <div className="mt-3 flex items-center gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2">
              <code className="flex-1 truncate font-mono text-xs text-[var(--text-primary)]">
                {webhookEndpoint}
              </code>
              <button
                type="button"
                onClick={copyEndpoint}
                className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-slate-200 dark:hover:bg-slate-800"
                title="Salin URL Webhook"
              >
                {copiedUrl ? (
                  <Check className="h-4 w-4 text-emerald-500" />
                ) : (
                  <Copy className="h-4 w-4" />
                )}
              </button>
            </div>
          </section>
        </div>
      </div>
    </AppShell>
  );
}
