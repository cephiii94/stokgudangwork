'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Plus,
  Filter,
  UploadCloud,
  FileText,
  Image as ImageIcon,
  CheckCircle2,
  Clock,
  Eye,
  Trash2,
  Pencil,
  ExternalLink,
  HardDrive,
  Wallet,
  X,
  Search,
  Download,
  ShieldCheck,
  Package,
  Camera,
  Calendar,
  UserCheck,
  SlidersHorizontal,
  ChevronDown,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { Modal } from '@/components/ui/modal';
import { useConfirm, useToast } from '@/components/providers';
import { useStockDataset } from '@/hooks/use-stock';
import { useAuthStatus } from '@/hooks/use-auth-status';
import {
  useDeletePayment,
  usePayments,
  useSavePayment,
} from '@/hooks/use-payments';
import { exportPaymentsToExcel } from '@/lib/excel';
import { cn, formatNumber, formatRupiah } from '@/lib/utils';
import type { PaymentRecord, PaymentStatus } from '@/types/stock';

const PAYMENT_METHODS = ['Transfer Bank', 'QRIS', 'Tunai', 'Giro'] as const;

const STATUS_META: Record<
  PaymentStatus,
  { label: string; badgeCls: string; icon: typeof Clock }
> = {
  belum_upload: {
    label: 'Belum Upload',
    badgeCls:
      'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
    icon: Clock,
  },
  sudah_upload: {
    label: 'Sudah Upload',
    badgeCls:
      'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    icon: CheckCircle2,
  },
};

function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function buildResiFilenamePreview(params: {
  spv?: string;
  canvasserName: string;
  paymentDate: string;
  senderName: string;
  transferDate: string;
  productId?: string;
  file?: File | null;
}): string {
  const fmtName = (raw: string, fallback: string, maxLen = 32) => {
    const cleaned = raw
      .trim()
      .replace(/[^a-zA-Z0-9\s]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!cleaned) return fallback;
    return cleaned
      .split(' ')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join('_')
      .slice(0, maxLen);
  };
  const fmtDate = (iso: string) => {
    const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : 'DD.MM.YYYY';
  };

  const spvFolder = fmtName(params.spv ?? '', 'Tanpa_SPV', 48);
  const dateFolder =
    params.paymentDate.match(/^(\d{4}-\d{2}-\d{2})/)?.[1] || 'YYYY-MM-DD';
  const cvs = fmtName(params.canvasserName, 'Canvasser', 32);
  const payDate = fmtDate(params.paymentDate);
  const sender = fmtName(params.senderName, 'Pengirim', 32);
  const tfDate = fmtDate(params.transferDate);
  const prod = (params.productId ?? '').replace(/[^a-zA-Z0-9]/g, '').slice(0, 16);
  const ext =
    params.file?.type === 'application/pdf'
      ? '.pdf'
      : params.file?.type === 'image/png'
      ? '.png'
      : params.file?.type === 'image/webp'
      ? '.webp'
      : '.jpg';

  return `payments/${spvFolder}/${dateFolder}/${cvs}-${payDate}-${sender}-${tfDate}${
    prod ? `-${prod}` : ''
  }${ext}`;
}

export default function PaymentPage() {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { data: stockData } = useStockDataset();
  const { data: authStatus } = useAuthStatus();
  const isAdmin =
    !authStatus?.authConfigured || authStatus?.user?.role === 'admin';

  const [filterDate, setFilterDate] = useState('');
  const [selectedSpv, setFilterSpv] = useState<string | null>(null);
  const [selectedCanvasser, setFilterCanvasser] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileExtraFilterOpen, setMobileExtraFilterOpen] = useState(false);

  // Auto-terapkan filter SPV / Canvasser saat user SPV atau Canvasser login (derived state)
  const filterSpv =
    selectedSpv ??
    (authStatus?.user?.role === 'supervisor' && authStatus.user.spvName
      ? authStatus.user.spvName
      : 'All');

  const filterCanvasser =
    selectedCanvasser ??
    (authStatus?.user?.role === 'canvasser' && authStatus.user.canvasserName
      ? authStatus.user.canvasserName
      : 'All');

  // Ambil data per tanggal, lalu filter SPV/Canvasser/Status/Search secara instan di client
  // agar dropdown SPV & counter tab status mobile selalu akurat tanpa kedip loading
  const { data: paymentData, isLoading } = usePayments({
    date: filterDate,
  });

  const saveMutation = useSavePayment();
  const deleteMutation = useDeletePayment();

  // Form Modal State (Tambah / Edit lengkap — khusus Admin)
  const [formOpen, setFormOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<PaymentRecord | null>(
    null
  );
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [spv, setSpv] = useState('');
  const [canvasserId, setCanvasserId] = useState('');
  const [canvasserName, setCanvasserName] = useState('');
  const [productId, setProductId] = useState('');
  const [productName, setProductName] = useState('');
  const [totalProduct, setTotalProduct] = useState('1');
  const [metode, setMetode] = useState<string>('Transfer Bank');
  const [nominal, setNominal] = useState('');
  const [senderName, setSenderName] = useState('');
  const [transferDate, setTransferDate] = useState('');
  const [catatan, setCatatan] = useState('');
  const [resiFile, setResiFile] = useState<File | null>(null);
  const [removeExistingResi, setRemoveExistingResi] = useState(false);

  // Quick Upload Resi Modal State (1-klik upload resi untuk baris dari Excel)
  const [quickResiRecord, setQuickResiRecord] = useState<PaymentRecord | null>(
    null
  );
  const [quickResiFile, setQuickResiFile] = useState<File | null>(null);
  const [quickSenderName, setQuickSenderName] = useState('');
  const [quickTransferDate, setQuickTransferDate] = useState('');
  const [quickResiNote, setQuickResiNote] = useState('');

  // Preview Resi Modal State
  const [previewRecord, setPreviewRecord] = useState<PaymentRecord | null>(
    null
  );
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState<{
    url: string;
    filename: string;
    mimeType: string;
    storage: string;
  } | null>(null);

  const resiPreviewUrl = useMemo(() => {
    if (!resiFile || !resiFile.type.startsWith('image/')) return null;
    return URL.createObjectURL(resiFile);
  }, [resiFile]);

  useEffect(() => {
    if (!resiPreviewUrl) return;
    return () => URL.revokeObjectURL(resiPreviewUrl);
  }, [resiPreviewUrl]);

  const quickResiPreview = useMemo(() => {
    if (!quickResiFile || !quickResiFile.type.startsWith('image/')) return null;
    return URL.createObjectURL(quickResiFile);
  }, [quickResiFile]);

  useEffect(() => {
    if (!quickResiPreview) return;
    return () => URL.revokeObjectURL(quickResiPreview);
  }, [quickResiPreview]);

  const rawRecords = useMemo(
    () => paymentData?.records ?? [],
    [paymentData?.records]
  );

  const spvOptions = useMemo(() => {
    const set = new Set<string>();
    for (const rec of rawRecords) {
      if (rec.spv) set.add(rec.spv);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [rawRecords]);

  const canvasserOptions = useMemo(() => {
    const set = new Set<string>();
    const sourceRecords =
      filterSpv === 'All'
        ? rawRecords
        : rawRecords.filter((r) => r.spv === filterSpv);

    for (const rec of sourceRecords) {
      if (rec.canvasserName) set.add(rec.canvasserName);
    }
    if (filterSpv === 'All') {
      for (const item of stockData?.canvasserProducts ?? []) {
        if (item.canvasser) set.add(item.canvasser);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [stockData?.canvasserProducts, rawRecords, filterSpv]);

  const baseFilteredRecords = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return rawRecords.filter((r) => {
      if (filterSpv !== 'All' && r.spv !== filterSpv) return false;
      if (filterCanvasser !== 'All' && r.canvasserName !== filterCanvasser) {
        return false;
      }
      if (!q) return true;
      return (
        r.spv.toLowerCase().includes(q) ||
        r.senderName.toLowerCase().includes(q) ||
        r.canvasserName.toLowerCase().includes(q) ||
        r.canvasserId.toLowerCase().includes(q) ||
        r.productName.toLowerCase().includes(q) ||
        r.productId.toLowerCase().includes(q) ||
        r.kode.toLowerCase().includes(q)
      );
    });
  }, [rawRecords, filterSpv, filterCanvasser, searchQuery]);

  const statusTabCounts = useMemo(() => {
    let sudah = 0;
    let belum = 0;
    for (const r of baseFilteredRecords) {
      if (r.status === 'sudah_upload') sudah++;
      else belum++;
    }
    return {
      all: baseFilteredRecords.length,
      belum,
      sudah,
    };
  }, [baseFilteredRecords]);

  const records = useMemo(() => {
    if (filterStatus === 'All') return baseFilteredRecords;
    return baseFilteredRecords.filter((r) => r.status === filterStatus);
  }, [baseFilteredRecords, filterStatus]);

  const stats = useMemo(() => {
    let totalNominal = 0;
    let totalProductQty = 0;
    let sudahUploadCount = 0;
    let belumUploadCount = 0;
    let belumUploadNominal = 0;

    for (const r of records) {
      totalNominal += r.nominal;
      totalProductQty += r.totalProduct;
      if (r.status === 'sudah_upload') {
        sudahUploadCount += 1;
      } else {
        belumUploadCount += 1;
        belumUploadNominal += r.nominal;
      }
    }

    return {
      totalNominal,
      totalProductQty,
      sudahUploadCount,
      belumUploadCount,
      belumUploadNominal,
    };
  }, [records]);

  const validateReceiptFile = (file: File): boolean => {
    const allowed = [
      'image/jpeg',
      'image/png',
      'image/webp',
      'application/pdf',
    ];
    if (!allowed.includes(file.type)) {
      showToast('Format resi harus JPG, PNG, WebP, atau PDF.', 'error');
      return false;
    }
    if (file.size > 10 * 1024 * 1024) {
      showToast('Ukuran file resi maksimal 10 MB.', 'error');
      return false;
    }
    return true;
  };

  const openCreateModal = () => {
    setEditingRecord(null);
    setDate(new Date().toISOString().slice(0, 10));
    setSpv(spvOptions[0] ?? '');
    setCanvasserId('');
    setCanvasserName(canvasserOptions[0] ?? '');
    setProductId('');
    setProductName('');
    setTotalProduct('1');
    setMetode('Transfer Bank');
    setNominal('');
    setSenderName('');
    setTransferDate('');
    setCatatan('');
    setResiFile(null);
    setRemoveExistingResi(false);
    setFormOpen(true);
  };

  const openEditModal = (rec: PaymentRecord) => {
    setEditingRecord(rec);
    setDate(rec.date);
    setSpv(rec.spv || '');
    setCanvasserId(rec.canvasserId || '');
    setCanvasserName(rec.canvasserName);
    setProductId(rec.productId || '');
    setProductName(rec.productName || '');
    setTotalProduct(String(rec.totalProduct || 0));
    setMetode(rec.metode);
    setNominal(String(rec.nominal));
    setSenderName(rec.senderName || '');
    setTransferDate(rec.transferDate || '');
    setCatatan(rec.catatan || '');
    setResiFile(null);
    setRemoveExistingResi(false);
    setFormOpen(true);
  };

  const openQuickResiModal = (rec: PaymentRecord) => {
    setQuickResiRecord(rec);
    setQuickResiFile(null);
    setQuickSenderName(rec.senderName || '');
    setQuickTransferDate(rec.transferDate || '');
    setQuickResiNote(rec.catatan || '');
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!validateReceiptFile(file)) return;
    setResiFile(file);
    setRemoveExistingResi(false);
  };

  const handleQuickFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!validateReceiptFile(file)) return;
    setQuickResiFile(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericNominal = Number(nominal.replace(/[^\d]/g, ''));
    const numericQty = Number(totalProduct.replace(/[^\d]/g, '')) || 0;

    if (!canvasserName.trim()) {
      showToast('Canvasser Name wajib diisi.', 'warning');
      return;
    }
    if (!numericNominal || numericNominal <= 0) {
      showToast('Total Payment harus lebih dari Rp 0.', 'warning');
      return;
    }
    if (resiFile && (!senderName.trim() || !transferDate.trim())) {
      showToast(
        'Nama Pengirim dan Tanggal Transfer wajib diisi saat upload bukti resi.',
        'warning'
      );
      return;
    }

    const willHaveResi =
      Boolean(resiFile) ||
      (Boolean(editingRecord?.resiKey) && !removeExistingResi);

    const formData = new FormData();
    if (editingRecord) formData.set('id', editingRecord.id);
    formData.set('date', date);
    formData.set('spv', spv.trim());
    formData.set('canvasserId', canvasserId.trim());
    formData.set('canvasserName', canvasserName.trim());
    formData.set('productId', productId.trim());
    formData.set('productName', productName.trim());
    formData.set('totalProduct', String(numericQty));
    formData.set('metode', metode);
    formData.set('nominal', String(numericNominal));
    formData.set('status', willHaveResi ? 'sudah_upload' : 'belum_upload');
    formData.set('senderName', senderName.trim());
    formData.set('transferDate', transferDate.trim());
    formData.set('catatan', catatan.trim());
    if (removeExistingResi) formData.set('removeResi', 'true');
    if (resiFile) formData.set('resi', resiFile);

    try {
      const res = await saveMutation.mutateAsync(formData);
      showToast(
        editingRecord
          ? `Payment ${res.record.canvasserName} berhasil diperbarui.`
          : `Payment ${res.record.canvasserName} tersimpan${
              res.record.resiKey ? ' & status otomatis Sudah Upload.' : '.'
            }`,
        'success'
      );
      setFormOpen(false);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan payment.',
        'error'
      );
    }
  };

  const handleQuickResiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickResiRecord) return;

    if (!quickSenderName.trim()) {
      showToast('Nama Pengirim wajib diisi sebelum upload.', 'warning');
      return;
    }
    if (!quickTransferDate.trim()) {
      showToast('Tanggal Transfer wajib diisi sebelum upload.', 'warning');
      return;
    }
    if (!quickResiFile) {
      showToast('Pilih file foto atau PDF resi terlebih dahulu.', 'warning');
      return;
    }

    const formData = new FormData();
    formData.set('id', quickResiRecord.id);
    formData.set('quickResiOnly', 'true');
    formData.set('senderName', quickSenderName.trim());
    formData.set('transferDate', quickTransferDate.trim());
    formData.set('catatan', quickResiNote.trim());
    formData.set('resi', quickResiFile);

    try {
      const res = await saveMutation.mutateAsync(formData);
      showToast(
        `Resi berhasil diunggah (${res.record.resiFilename || 'tersimpan'}). Status otomatis Sudah Upload!`,
        'success'
      );
      setQuickResiRecord(null);
      setQuickResiFile(null);
      setQuickSenderName('');
      setQuickTransferDate('');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengunggah resi.',
        'error'
      );
    }
  };

  const handleOpenPreview = async (rec: PaymentRecord) => {
    if (!rec.resiKey) return;
    setPreviewRecord(rec);
    setPreviewData(null);
    setPreviewLoading(true);
    try {
      const res = await fetch(
        `/api/payments/resi?id=${encodeURIComponent(rec.id)}`,
        { cache: 'no-store' }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal memuat file resi.');
      setPreviewData(json);
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal memuat resi.',
        'error'
      );
      setPreviewRecord(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleDelete = async (rec: PaymentRecord) => {
    const ok = await confirm({
      title: 'Hapus Data Payment?',
      description: `Transaksi milik ${rec.canvasserName} (${
        rec.productName || rec.kode
      }) akan dihapus permanen.`,
      details:
        rec.resiKey || rec.resiFilename
          ? 'Bukti resi yang sudah terupload untuk transaksi ini juga akan ikut dihapus dari storage.'
          : 'Tindakan ini tidak dapat dibatalkan.',
      confirmLabel: 'Ya, Hapus Payment',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteMutation.mutateAsync(rec.id);
      showToast(`Data payment dihapus.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus payment.',
        'error'
      );
    }
  };

  return (
    <AppShell
      title="Payment & Upload Resi"
      subtitle={`Monitoring tagihan payment per canvasser & upload bukti resi ke Object Storage cloudra.id (${
        paymentData?.storage === 'neon'
          ? 'Database Neon Aktif'
          : 'Database Fallback Lokal'
      })`}
    >
      {/* Storage Status & Shortcut Admin Banner */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 py-2.5 text-xs md:mb-5 md:px-4 md:py-3">
        <div className="flex items-center gap-2">
          <HardDrive className="h-4 w-4 shrink-0 text-[var(--brand-primary)]" />
          <span className="hidden font-semibold text-[var(--text-primary)] sm:inline">
            Object Storage (cloudra.id S3):
          </span>
          {paymentData?.objectStorageConfigured ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              <span className="sm:hidden">S3 Aktif</span>
              <span className="hidden sm:inline">Terhubung</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
              <Clock className="h-3.5 w-3.5" />
              Fallback Lokal
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => exportPaymentsToExcel(records)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1.5 font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)] md:px-3"
          >
            <Download className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Export Excel</span>
            <span className="sm:hidden">Excel</span>
          </button>
          {isAdmin && (
            <Link
              href="/admin"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600/10 px-2.5 py-1.5 font-semibold text-indigo-700 transition hover:bg-indigo-600 hover:text-white dark:text-indigo-300 md:px-3"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Import Excel di Admin Data</span>
              <span className="sm:hidden">Admin</span>
            </Link>
          )}
        </div>
      </div>

      {/* KPI Summary Cards (2x2 compact di mobile, 4 kolom di desktop) */}
      <section className="mb-4 grid grid-cols-2 gap-2.5 md:mb-6 md:gap-4 lg:grid-cols-4">
        <div className="surface-card p-3 md:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Total Payment</span>
            <Wallet className="h-3.5 w-3.5 text-[var(--brand-primary)] md:h-4 md:w-4" />
          </div>
          <p className="mt-1.5 truncate text-base font-bold text-[var(--text-primary)] md:mt-2 md:text-xl">
            {formatRupiah(stats.totalNominal)}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            Dari {records.length} baris payment
          </p>
        </div>

        <div className="surface-card p-3 md:p-4">
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Total Product</span>
            <Package className="h-3.5 w-3.5 text-blue-600 md:h-4 md:w-4" />
          </div>
          <p className="mt-1.5 text-base font-bold text-[var(--text-primary)] md:mt-2 md:text-xl">
            {formatNumber(stats.totalProductQty)} pcs
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            Akumulasi produk terjual
          </p>
        </div>

        <button
          type="button"
          onClick={() =>
            setFilterStatus(
              filterStatus === 'sudah_upload' ? 'All' : 'sudah_upload'
            )
          }
          className={cn(
            'surface-card p-3 text-left transition md:p-4',
            filterStatus === 'sudah_upload' &&
              'ring-2 ring-emerald-500/50'
          )}
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Sudah Upload</span>
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500 md:h-4 md:w-4" />
          </div>
          <p className="mt-1.5 text-base font-bold text-emerald-600 dark:text-emerald-400 md:mt-2 md:text-xl">
            {stats.sudahUploadCount} / {records.length}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            {records.length > 0
              ? `${Math.round(
                  (stats.sudahUploadCount / records.length) * 100
                )}% resi terlampir`
              : 'Belum ada data'}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            setFilterStatus(
              filterStatus === 'belum_upload' ? 'All' : 'belum_upload'
            )
          }
          className={cn(
            'surface-card p-3 text-left transition md:p-4',
            filterStatus === 'belum_upload' &&
              'ring-2 ring-amber-500/50'
          )}
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Belum Upload</span>
            <Clock className="h-3.5 w-3.5 text-amber-500 md:h-4 md:w-4" />
          </div>
          <p className="mt-1.5 text-base font-bold text-amber-600 dark:text-amber-400 md:mt-2 md:text-xl">
            {stats.belumUploadCount}
          </p>
          <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            Senilai {formatRupiah(stats.belumUploadNominal)}
          </p>
        </button>
      </section>

      {/* ============================================================
          MOBILE FILTER PANEL (khusus < md agar SPV nyaman di HP)
         ============================================================ */}
      <section className="surface-card mb-4 space-y-3 p-3.5 md:hidden">
        {/* Baris 1: Pencarian penuh + tombol filter lanjutan */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari Canvasser, Produk, SPV..."
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 pl-9 pr-8 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--text-muted)]"
                aria-label="Hapus pencarian"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setMobileExtraFilterOpen((prev) => !prev)}
            className={cn(
              'inline-flex shrink-0 items-center gap-1 rounded-xl border px-3 py-2.5 text-xs font-semibold transition',
              mobileExtraFilterOpen || filterDate
                ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]'
                : 'border-[var(--border-color)] bg-[var(--bg-page)] text-[var(--text-secondary)]'
            )}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 transition-transform',
                mobileExtraFilterOpen && 'rotate-180'
              )}
            />
          </button>
        </div>

        {/* Baris 2: Filter SPV & Canvasser langsung 1-tap (2 kolom) */}
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Filter SPV
            </label>
            <select
              value={filterSpv}
              onChange={(e) => {
                setFilterSpv(e.target.value);
                setFilterCanvasser('All');
              }}
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua SPV</option>
              {spvOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Canvasser
            </label>
            <select
              value={filterCanvasser}
              onChange={(e) => setFilterCanvasser(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua Canvasser</option>
              {canvasserOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Baris 3: Segmented Status Pills (1-tap cek yang Belum Upload!) */}
        <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-[var(--bg-page)] p-1">
          <button
            type="button"
            onClick={() => setFilterStatus('All')}
            className={cn(
              'rounded-lg py-1.5 text-[11px] font-semibold transition',
              filterStatus === 'All'
                ? 'bg-[var(--brand-primary)] text-white shadow-xs'
                : 'text-[var(--text-secondary)]'
            )}
          >
            Semua ({statusTabCounts.all})
          </button>
          <button
            type="button"
            onClick={() => setFilterStatus('belum_upload')}
            className={cn(
              'rounded-lg py-1.5 text-[11px] font-semibold transition',
              filterStatus === 'belum_upload'
                ? 'bg-amber-500 text-white shadow-xs'
                : 'text-[var(--text-secondary)]'
            )}
          >
            Belum ({statusTabCounts.belum})
          </button>
          <button
            type="button"
            onClick={() => setFilterStatus('sudah_upload')}
            className={cn(
              'rounded-lg py-1.5 text-[11px] font-semibold transition',
              filterStatus === 'sudah_upload'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-[var(--text-secondary)]'
            )}
          >
            Sudah ({statusTabCounts.sudah})
          </button>
        </div>

        {/* Panel Filter Tanggal + Reset + Tambah (Admin) */}
        {(mobileExtraFilterOpen ||
          filterDate ||
          filterSpv !== 'All' ||
          filterCanvasser !== 'All' ||
          filterStatus !== 'All' ||
          searchQuery ||
          isAdmin) && (
          <div className="space-y-2.5 border-t border-[var(--border-color)] pt-2.5">
            {mobileExtraFilterOpen && (
              <div>
                <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                  Tanggal (Last Update)
                </label>
                <input
                  type="date"
                  value={filterDate}
                  onChange={(e) => setFilterDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
            )}

            <div className="flex items-center gap-2">
              {(filterDate ||
                filterSpv !== 'All' ||
                filterCanvasser !== 'All' ||
                filterStatus !== 'All' ||
                searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterDate('');
                    setFilterSpv('All');
                    setFilterCanvasser('All');
                    setFilterStatus('All');
                    setSearchQuery('');
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] py-2 text-xs font-semibold text-[var(--text-secondary)]"
                >
                  <Filter className="h-3.5 w-3.5" />
                  Reset Filter
                </button>
              )}

              {isAdmin && (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] py-2 text-xs font-semibold text-white shadow-xs"
                >
                  <Plus className="h-4 w-4" />
                  Tambah Manual
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* ============================================================
          DESKTOP FILTER & ACTION BAR (dipertahankan penuh >= md)
         ============================================================ */}
      <section className="surface-card mb-6 hidden flex-wrap items-end justify-between gap-4 p-4 md:flex">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Cari Data
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="SPV / ID / Canvasser / Produk..."
                className="w-52 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Last Update
            </label>
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              SPV
            </label>
            <select
              value={filterSpv}
              onChange={(e) => {
                setFilterSpv(e.target.value);
                setFilterCanvasser('All');
              }}
              className="max-w-[200px] rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua SPV</option>
              {spvOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Canvasser
            </label>
            <select
              value={filterCanvasser}
              onChange={(e) => setFilterCanvasser(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua Canvasser</option>
              {canvasserOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Status Resi
            </label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua Status</option>
              <option value="belum_upload">Belum Upload</option>
              <option value="sudah_upload">Sudah Upload</option>
            </select>
          </div>

          {(filterDate ||
            filterSpv !== 'All' ||
            filterCanvasser !== 'All' ||
            filterStatus !== 'All' ||
            searchQuery) && (
            <button
              type="button"
              onClick={() => {
                setFilterDate('');
                setFilterSpv('All');
                setFilterCanvasser('All');
                setFilterStatus('All');
                setSearchQuery('');
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Filter className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--brand-primary-dark)]"
          >
            <Plus className="h-4 w-4" />
            <span>Tambah Payment Manual</span>
          </button>
        )}
      </section>

      {/* ============================================================
          MOBILE CARD LIST (khusus < md — nyaman dicek & upload di HP)
         ============================================================ */}
      <section className="space-y-3 md:hidden">
        <div className="flex items-center justify-between px-1">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Daftar Payment ({records.length})
          </h3>
          {filterSpv !== 'All' && (
            <span className="max-w-[55%] truncate rounded-full bg-[var(--brand-primary)]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--brand-primary)]">
              SPV: {filterSpv}
            </span>
          )}
        </div>

        {isLoading ? (
          <div className="surface-card py-10 text-center text-xs text-[var(--text-muted)]">
            Memuat data payment...
          </div>
        ) : records.length === 0 ? (
          <div className="surface-card px-5 py-10 text-center text-xs text-[var(--text-muted)]">
            {isAdmin ? (
              <>
                Tidak ada data payment yang cocok. Upload Excel di{' '}
                <Link
                  href="/admin"
                  className="font-semibold text-[var(--brand-primary)] underline"
                >
                  Admin Data Center
                </Link>{' '}
                atau ubah filter di atas.
              </>
            ) : (
              'Tidak ada data payment yang sesuai filter.'
            )}
          </div>
        ) : (
          records.map((rec, idx) => {
            const meta = STATUS_META[rec.status] ?? STATUS_META.belum_upload;
            const StatusIcon = meta.icon;
            const isPdf = rec.resiMimeType === 'application/pdf';

            return (
              <article
                key={rec.id}
                className="surface-card overflow-hidden p-3.5 transition"
              >
                {/* Top Meta: Nomor, Tanggal, Status */}
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] pb-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-md bg-[var(--bg-page)] px-2 py-0.5 font-mono font-bold text-[var(--text-secondary)]">
                      #{rec.rowNo ?? idx + 1}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[var(--text-muted)]">
                      <Calendar className="h-3 w-3" />
                      {rec.date}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                      meta.badgeCls
                    )}
                  >
                    <StatusIcon className="h-3 w-3" />
                    {meta.label}
                  </span>
                </div>

                {/* Canvasser & SPV */}
                <div className="mt-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold leading-snug text-[var(--text-primary)]">
                        {rec.canvasserName}
                      </h4>
                      {rec.canvasserId && (
                        <p className="font-mono text-[11px] font-medium text-[var(--brand-primary)]">
                          {rec.canvasserId}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                        Total Payment
                      </p>
                      <p className="text-sm font-extrabold text-[var(--text-primary)]">
                        {formatRupiah(rec.nominal)}
                      </p>
                    </div>
                  </div>

                  {rec.spv && (
                    <div className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-lg bg-[var(--bg-page)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
                      <UserCheck className="h-3 w-3 shrink-0 text-[var(--brand-primary)]" />
                      <span className="truncate">SPV: {rec.spv}</span>
                    </div>
                  )}
                </div>

                {/* Product Detail Box */}
                <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl bg-[var(--bg-page)] px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {rec.productName || '-'}
                    </p>
                    {rec.productId && (
                      <p className="font-mono text-[10px] text-[var(--text-muted)]">
                        Product ID: {rec.productId}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 rounded-lg bg-[var(--bg-surface)] px-2.5 py-1 text-center border border-[var(--border-color)]">
                    <p className="text-xs font-bold text-[var(--text-primary)]">
                      {formatNumber(rec.totalProduct)}
                    </p>
                    <p className="text-[9px] uppercase text-[var(--text-muted)]">
                      Qty
                    </p>
                  </div>
                </div>

                {/* Info Pengirim & Tanggal Transfer (tampil jika sudah di-upload) */}
                {(rec.senderName || rec.transferDate) && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-1.5 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                    {rec.senderName && (
                      <span>
                        Pengirim: <strong>{rec.senderName}</strong>
                      </span>
                    )}
                    {rec.transferDate && (
                      <span>
                        Tgl TF: <strong className="font-mono">{rec.transferDate}</strong>
                      </span>
                    )}
                  </div>
                )}

                {/* Touch-Friendly Action Row */}
                <div className="mt-3 flex items-center gap-2">
                  {rec.resiKey ? (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenPreview(rec)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 py-2.5 text-xs font-semibold text-emerald-700 active:scale-[0.99] dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                      >
                        {isPdf ? (
                          <FileText className="h-4 w-4" />
                        ) : (
                          <Eye className="h-4 w-4" />
                        )}
                        <span>Lihat Resi</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => openQuickResiModal(rec)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 text-xs font-semibold text-[var(--text-primary)] active:scale-[0.99]"
                      >
                        <UploadCloud className="h-4 w-4 text-[var(--brand-primary)]" />
                        <span>Ganti Resi</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => openQuickResiModal(rec)}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] py-2.5 text-xs font-semibold text-white shadow-xs active:scale-[0.99] hover:bg-[var(--brand-primary-dark)]"
                    >
                      <UploadCloud className="h-4 w-4" />
                      <span>Upload Bukti Resi</span>
                    </button>
                  )}

                  {isAdmin && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        onClick={() => openEditModal(rec)}
                        className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-2.5 text-[var(--text-secondary)]"
                        title="Edit Payment (Admin)"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={deleteMutation.isPending}
                        onClick={() => handleDelete(rec)}
                        className="rounded-xl border border-rose-200 bg-rose-50/60 p-2.5 text-rose-600 dark:border-rose-900 dark:bg-rose-950/40"
                        title="Hapus Payment (Admin)"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}
      </section>

      {/* ============================================================
          DESKTOP PAYMENTS TABLE (dipertahankan penuh >= md)
         ============================================================ */}
      <section className="surface-card hidden overflow-hidden md:block">
        <div className="border-b border-[var(--border-color)] px-5 py-4">
          <h3 className="text-base font-semibold text-[var(--text-primary)]">
            Daftar Payment &amp; Resi ({records.length})
          </h3>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                <th className="px-4 py-3">Nomor</th>
                <th className="px-3 py-3">Last Update</th>
                <th className="px-3 py-3">SPV</th>
                <th className="px-3 py-3">Canvasser ID / Name</th>
                <th className="px-3 py-3">Product ID / Name</th>
                <th className="px-3 py-3 text-right">Total Product</th>
                <th className="px-3 py-3 text-right">Total Payment</th>
                <th className="px-3 py-3">Bukti Resi</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-5 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    Memuat data payment...
                  </td>
                </tr>
              ) : records.length === 0 ? (
                <tr>
                  <td
                    colSpan={10}
                    className="px-5 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    {isAdmin ? (
                      <>
                        Belum ada data payment. Upload Excel di{' '}
                        <Link
                          href="/admin"
                          className="font-semibold text-[var(--brand-primary)] underline"
                        >
                          Admin Data Center
                        </Link>{' '}
                        atau klik <strong>Tambah Payment Manual</strong>.
                      </>
                    ) : (
                      'Belum ada data payment yang tersedia.'
                    )}
                  </td>
                </tr>
              ) : (
                records.map((rec, idx) => {
                  const meta =
                    STATUS_META[rec.status] ?? STATUS_META.belum_upload;
                  const StatusIcon = meta.icon;
                  const isPdf = rec.resiMimeType === 'application/pdf';

                  return (
                    <tr
                      key={rec.id}
                      className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-3 font-medium text-[var(--text-muted)]">
                        {rec.rowNo ?? idx + 1}
                      </td>
                      <td className="px-3 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                        {rec.date}
                      </td>
                      <td className="px-3 py-3 font-medium text-[var(--text-secondary)]">
                        {rec.spv || '-'}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {rec.canvasserName}
                        </p>
                        {rec.canvasserId && (
                          <p className="font-mono text-[10px] text-[var(--brand-primary)]">
                            {rec.canvasserId}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-medium text-[var(--text-primary)]">
                          {rec.productName || '-'}
                        </p>
                        {rec.productId && (
                          <p className="font-mono text-[10px] text-[var(--text-muted)]">
                            ID: {rec.productId}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right font-semibold text-[var(--text-primary)]">
                        {formatNumber(rec.totalProduct)}
                      </td>
                      <td className="px-3 py-3 text-right font-bold text-[var(--text-primary)]">
                        {formatRupiah(rec.nominal)}
                      </td>
                      <td className="px-3 py-3">
                        {rec.resiKey ? (
                          <div className="space-y-1">
                            <button
                              type="button"
                              onClick={() => handleOpenPreview(rec)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50/60 px-2.5 py-1 text-[11px] font-semibold text-emerald-700 transition hover:border-emerald-400 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                            >
                              {isPdf ? (
                                <FileText className="h-3.5 w-3.5" />
                              ) : (
                                <ImageIcon className="h-3.5 w-3.5" />
                              )}
                              <span>Lihat Resi</span>
                              <Eye className="h-3 w-3 opacity-70" />
                            </button>
                            {(rec.senderName || rec.transferDate) && (
                              <p className="max-w-[180px] truncate text-[10px] text-[var(--text-muted)]">
                                {rec.senderName || '-'}
                                {rec.transferDate ? ` • ${rec.transferDate}` : ''}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[var(--text-muted)]">
                            Belum ada
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                            meta.badgeCls
                          )}
                        >
                          <StatusIcon className="h-3 w-3" />
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openQuickResiModal(rec)}
                            className={cn(
                              'inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition',
                              rec.resiKey
                                ? 'border border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]'
                                : 'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-dark)]'
                            )}
                            title={
                              rec.resiKey
                                ? 'Upload Ulang Bukti Resi'
                                : 'Upload Bukti Resi'
                            }
                          >
                            <UploadCloud className="h-3.5 w-3.5" />
                            <span>{rec.resiKey ? 'Ganti Resi' : 'Upload'}</span>
                          </button>

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(rec)}
                                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-slate-100 hover:text-[var(--brand-primary)] dark:hover:bg-slate-800"
                                title="Edit Payment (Admin)"
                              >
                                <Pencil className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                disabled={deleteMutation.isPending}
                                onClick={() => handleDelete(rec)}
                                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                                title="Hapus Payment (Admin)"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal Quick Upload Resi (1-klik dari tabel) */}
      <Modal
        open={Boolean(quickResiRecord)}
        onClose={() => {
          setQuickResiRecord(null);
          setQuickResiFile(null);
        }}
        title="Upload Bukti Resi Payment"
        subtitle={
          quickResiRecord
            ? `${quickResiRecord.canvasserName} (${
                quickResiRecord.canvasserId || quickResiRecord.kode
              }) • ${quickResiRecord.productName || 'Payment'} • ${formatRupiah(
                quickResiRecord.nominal
              )}`
            : ''
        }
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setQuickResiRecord(null);
                setQuickResiFile(null);
              }}
              className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="quick-resi-form"
              disabled={
                !quickResiFile ||
                !quickSenderName.trim() ||
                !quickTransferDate.trim() ||
                saveMutation.isPending
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50"
            >
              <UploadCloud className="h-4 w-4" />
              <span>
                {saveMutation.isPending
                  ? 'Mengunggah...'
                  : 'Upload & Tandai Sudah Upload'}
              </span>
            </button>
          </div>
        }
      >
        <form
          id="quick-resi-form"
          onSubmit={handleQuickResiSubmit}
          className="space-y-4"
        >
          {/* Wajib diisi: Nama Pengirim & Tanggal Transfer */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                Nama Pengirim <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={quickSenderName}
                onChange={(e) => setQuickSenderName(e.target.value)}
                placeholder="Nama pemilik rekening / pengirim"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                Tanggal Transfer <span className="text-rose-500">*</span>
              </label>
              <input
                type="date"
                required
                value={quickTransferDate}
                onChange={(e) => setQuickTransferDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          {(!quickSenderName.trim() || !quickTransferDate.trim()) && (
            <p className="rounded-xl border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-300">
              Isi <strong>Nama Pengirim</strong> dan{' '}
              <strong>Tanggal Transfer</strong> terlebih dahulu agar tombol
              upload aktif.
            </p>
          )}

          {quickResiRecord &&
            quickSenderName.trim() &&
            quickTransferDate.trim() && (
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                <span className="block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                  Format Nama File di Cloud S3
                </span>
                <code className="mt-0.5 block break-all font-mono text-[11px] font-semibold text-[var(--brand-primary)]">
                  {buildResiFilenamePreview({
                    spv: quickResiRecord.spv,
                    canvasserName: quickResiRecord.canvasserName,
                    paymentDate: quickResiRecord.date,
                    senderName: quickSenderName,
                    transferDate: quickTransferDate,
                    productId: quickResiRecord.productId,
                    file: quickResiFile,
                  })}
                </code>
              </div>
            )}
          {/* Mobile: 2 tombol besar langsung Kamera atau Galeri/PDF */}
          <div className="grid grid-cols-2 gap-3 sm:hidden">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--brand-primary)]/50 bg-[var(--brand-primary)]/5 px-3 py-5 text-center active:scale-[0.98]">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--brand-primary)] text-white shadow-xs">
                <Camera className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Foto Kamera
                </p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  Langsung jepret struk
                </p>
              </div>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                capture="environment"
                onChange={handleQuickFileSelect}
                className="hidden"
              />
            </label>

            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-5 text-center active:scale-[0.98]">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
                <ImageIcon className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-bold text-[var(--text-primary)]">
                  Galeri / PDF
                </p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  Screenshot / file WA
                </p>
              </div>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleQuickFileSelect}
                className="hidden"
              />
            </label>
          </div>

          {/* Desktop: dropzone klasik */}
          <label className="hidden cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-color)] bg-[var(--bg-page)] p-6 text-center transition hover:border-[var(--brand-primary)] sm:flex">
            <UploadCloud className="mb-2 h-8 w-8 text-[var(--brand-primary)]" />
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              {quickResiFile
                ? `${quickResiFile.name} (${formatFileSize(quickResiFile.size)})`
                : 'Klik untuk pilih foto / PDF bukti resi'}
            </span>
            <span className="mt-1 text-[11px] text-[var(--text-muted)]">
              JPG, PNG, WebP, atau PDF (maks 10 MB) — disimpan ke cloudra.id S3
            </span>
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              onChange={handleQuickFileSelect}
              className="hidden"
            />
          </label>

          {quickResiFile && (
            <div className="overflow-hidden rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)]">
              {quickResiPreview && (
                <div className="flex justify-center border-b border-[var(--border-color)] bg-slate-950/5 p-2 dark:bg-slate-950/40">
                  <img
                    src={quickResiPreview}
                    alt="Preview resi"
                    className="max-h-48 rounded-xl object-contain"
                  />
                </div>
              )}
              <div className="flex items-center justify-between p-3">
                <div className="flex min-w-0 items-center gap-2.5">
                  {!quickResiPreview && (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60">
                      <FileText className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {quickResiFile.name}
                    </p>
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      {formatFileSize(quickResiFile.size)} • Siap diunggah
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setQuickResiFile(null)}
                  className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Catatan Tambahan (Opsional)
            </label>
            <input
              type="text"
              value={quickResiNote}
              onChange={(e) => setQuickResiNote(e.target.value)}
              placeholder="Contoh: Transfer BCA a.n. Canvasser"
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>
        </form>
      </Modal>

      {/* Modal Tambah / Edit Payment Lengkap */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={
          editingRecord
            ? `Edit Payment (${editingRecord.canvasserName})`
            : 'Tambah Payment Manual'
        }
        subtitle="Status otomatis berubah menjadi Sudah Upload saat file resi terlampir"
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="payment-form"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
            >
              <UploadCloud className="h-4 w-4" />
              <span>
                {saveMutation.isPending
                  ? 'Menyimpan...'
                  : editingRecord
                  ? 'Simpan Perubahan'
                  : 'Simpan Payment'}
              </span>
            </button>
          </div>
        }
      >
        <form id="payment-form" onSubmit={handleSubmit} className="space-y-3.5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Last Update (Tanggal)
              </label>
              <input
                type="date"
                required
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                SPV
              </label>
              <input
                type="text"
                list="spv-datalist"
                value={spv}
                onChange={(e) => setSpv(e.target.value)}
                placeholder="Contoh: ARMY ISMAWATI"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              <datalist id="spv-datalist">
                {spvOptions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Canvasser ID
              </label>
              <input
                type="text"
                value={canvasserId}
                onChange={(e) => setCanvasserId(e.target.value)}
                placeholder="Contoh: FL-26116248"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Canvasser Name
              </label>
              <input
                type="text"
                required
                list="canvasser-datalist"
                value={canvasserName}
                onChange={(e) => setCanvasserName(e.target.value)}
                placeholder="Pilih atau ketik nama canvasser..."
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              <datalist id="canvasser-datalist">
                {canvasserOptions.map((name) => (
                  <option key={name} value={name} />
                ))}
              </datalist>
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Product ID
              </label>
              <input
                type="text"
                value={productId}
                onChange={(e) => setProductId(e.target.value)}
                placeholder="Contoh: 2609002335"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Product Name
              </label>
              <input
                type="text"
                value={productName}
                onChange={(e) => setProductName(e.target.value)}
                placeholder="Contoh: SP Promotor A NEW"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Total Product
              </label>
              <input
                type="number"
                min={0}
                step={1}
                value={totalProduct}
                onChange={(e) => setTotalProduct(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Total Payment (Rp)
              </label>
              <input
                type="number"
                required
                min={1}
                step={1}
                value={nominal}
                onChange={(e) => setNominal(e.target.value)}
                placeholder="30000"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Metode
              </label>
              <select
                value={metode}
                onChange={(e) => setMetode(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              >
                {PAYMENT_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Catatan
            </label>
            <textarea
              rows={2}
              value={catatan}
              onChange={(e) => setCatatan(e.target.value)}
              placeholder="Catatan tambahan atau nomor referensi transfer..."
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>

          {/* Upload File Resi + Info Pengirim & Tgl Transfer */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Nama Pengirim {resiFile && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="text"
                required={Boolean(resiFile)}
                value={senderName}
                onChange={(e) => setSenderName(e.target.value)}
                placeholder="Wajib diisi jika upload resi"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Tanggal Transfer {resiFile && <span className="text-rose-500">*</span>}
              </label>
              <input
                type="date"
                required={Boolean(resiFile)}
                value={transferDate}
                onChange={(e) => setTransferDate(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Upload Bukti Resi (JPG / PNG / WebP / PDF, maks 10 MB)
            </label>

            <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-[var(--border-color)] bg-[var(--bg-page)] p-4 text-center transition hover:border-[var(--brand-primary)]">
              <UploadCloud className="mb-1 h-6 w-6 text-[var(--brand-primary)]" />
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                {resiFile
                  ? `${resiFile.name} (${formatFileSize(resiFile.size)})`
                  : 'Klik untuk pilih foto/PDF resi pembayaran'}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                onChange={handleFileSelect}
                className="hidden"
              />
            </label>

            {resiFile && (
              <div className="mt-2 flex items-center justify-between rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-2">
                <div className="flex min-w-0 items-center gap-2">
                  {resiPreviewUrl ? (
                    <img
                      src={resiPreviewUrl}
                      alt="Preview resi"
                      className="h-10 w-10 rounded-lg border border-[var(--border-color)] object-cover"
                    />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60">
                      <FileText className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                      {resiFile.name}
                    </p>
                    <p className="text-[10px] text-emerald-600">
                      Status otomatis: Sudah Upload
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setResiFile(null)}
                  className="rounded-lg p-1 text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}

            {!resiFile &&
              editingRecord?.resiKey &&
              !removeExistingResi && (
                <div className="mt-2 flex items-center justify-between rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs">
                  <span className="truncate text-[var(--text-secondary)]">
                    Resi tersimpan:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {editingRecord.resiFilename || 'resi'}
                    </strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setRemoveExistingResi(true)}
                    className="text-[11px] font-semibold text-rose-600 hover:underline"
                  >
                    Hapus Resi
                  </button>
                </div>
              )}
          </div>
        </form>
      </Modal>

      {/* Modal Preview File Resi */}
      <Modal
        open={Boolean(previewRecord)}
        onClose={() => {
          setPreviewRecord(null);
          setPreviewData(null);
        }}
        title={`Bukti Resi — ${previewRecord?.canvasserName ?? ''}`}
        subtitle={
          previewRecord
            ? `${previewRecord.canvasserId || previewRecord.kode} • ${
                previewRecord.productName || 'Payment'
              } • ${formatRupiah(previewRecord.nominal)} • Payment ${
                previewRecord.date
              }`
            : ''
        }
        size="lg"
        footer={
          previewData && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="min-w-0 text-[var(--text-muted)]">
                <p className="truncate font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                  {previewData.filename}
                </p>
                <p className="text-[11px]">
                  Penyimpanan:{' '}
                  <strong>
                    {previewData.storage === 's3'
                      ? 'Object Storage cloudra.id'
                      : 'Fallback Lokal'}
                  </strong>
                </p>
              </div>
              <a
                href={previewData.url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>Buka / Unduh File Asli</span>
              </a>
            </div>
          )
        }
      >
        {previewRecord &&
          (previewRecord.senderName || previewRecord.transferDate) && (
            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs">
              <span>
                Nama Pengirim:{' '}
                <strong className="text-[var(--text-primary)]">
                  {previewRecord.senderName || '-'}
                </strong>
              </span>
              <span>
                Tanggal Transfer:{' '}
                <strong className="font-mono text-[var(--text-primary)]">
                  {previewRecord.transferDate || '-'}
                </strong>
              </span>
            </div>
          )}
        {previewLoading ? (
          <div className="py-12 text-center text-sm text-[var(--text-muted)]">
            Membuat tautan aman (Presigned URL)...
          </div>
        ) : previewData ? (
          previewData.mimeType === 'application/pdf' ? (
            <iframe
              src={previewData.url}
              title={previewData.filename}
              className="h-[65vh] w-full rounded-xl border border-[var(--border-color)]"
            />
          ) : (
            <div className="flex justify-center">
              <img
                src={previewData.url}
                alt={previewData.filename}
                className="max-h-[65vh] rounded-xl border border-[var(--border-color)] object-contain"
              />
            </div>
          )
        ) : (
          <div className="py-10 text-center text-sm text-[var(--text-muted)]">
            File resi tidak tersedia.
          </div>
        )}
      </Modal>
    </AppShell>
  );
}
