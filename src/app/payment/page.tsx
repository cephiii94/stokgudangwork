'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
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
  ShieldCheck,
  Package,
  Calendar,
  UserCheck,
  SlidersHorizontal,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Layers,
  LogIn,
  Lock,
  Hourglass,
  Sparkles,
} from 'lucide-react';
import { AppShell } from '@/components/app-shell';
import { ActionMenu } from '@/components/ui/action-menu';
import {
  CanvasserCombobox,
  type CanvasserComboboxOption,
} from '@/components/ui/canvasser-combobox';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useConfirm, useToast } from '@/components/providers';
import { usePagination } from '@/hooks/use-pagination';
import { useStockDataset } from '@/hooks/use-stock';
import { useAuthStatus } from '@/hooks/use-auth-status';
import { useEmployeeDirectory } from '@/hooks/use-employees';
import {
  useDeletePayment,
  useDeletePaymentUpload,
  usePayments,
  useSavePayment,
  useSavePaymentUpload,
} from '@/hooks/use-payments';
import { PaymentExportActions } from '@/components/payment-export-actions';
import {
  createQueuedReceiptFile,
  PaymentReceiptQueue,
  revokeQueuedReceiptUrls,
  type QueuedReceiptFile,
} from '@/components/payment-receipt-queue';
import {
  checkReceiptOwnership,
  type ReceiptOwnershipTarget,
} from '@/lib/auth/receipt-access';
import { doesUploadMatchPaymentRow } from '@/lib/payment-match';
import { cn, formatNumber, formatRupiah } from '@/lib/utils';
import type {
  PaymentReceiptItem,
  PaymentRecord,
  PaymentStatus,
  PaymentUploadRecord,
} from '@/types/stock';

const MAX_RECEIPTS_PER_GROUP = 10;

interface PaymentDateGroup {
  groupKey: string;
  date: string;
  spv: string;
  canvasserId: string;
  canvasserName: string;
  records: PaymentRecord[];
  productCount: number;
  totalProductQty: number;
  totalNominal: number;
  status: PaymentStatus;
  uploadedRecordCount: number;
  isPartialUpload: boolean;
  isPreUpload: boolean;
  preUpload: PaymentUploadRecord | null;
  preUploads: PaymentUploadRecord[];
  receipts: PaymentReceiptItem[];
  primaryResiRecord: PaymentRecord | null;
  senderName: string;
  transferDate: string | null;
  catatan: string;
  firstRowNo: number | null;
}

function uploadToReceiptItem(upload: PaymentUploadRecord): PaymentReceiptItem {
  return {
    id: upload.id,
    kode: upload.kode,
    senderName: upload.senderName,
    transferDate: upload.transferDate || null,
    catatan: upload.catatan,
    resiKey: upload.resiKey,
    resiFilename: upload.resiFilename,
    resiMimeType: upload.resiMimeType,
    resiSize: upload.resiSize,
    resiStorage: upload.resiStorage,
    createdByName: upload.createdByName,
    createdAt: upload.createdAt,
    updatedAt: upload.updatedAt,
  };
}

function collectGroupReceipts(records: PaymentRecord[]): PaymentReceiptItem[] {
  const list: PaymentReceiptItem[] = [];
  const seenKeys = new Set<string>();

  for (const rec of records) {
    if (rec.receipts && rec.receipts.length > 0) {
      for (const r of rec.receipts) {
        if (!r.resiKey || seenKeys.has(r.resiKey)) continue;
        seenKeys.add(r.resiKey);
        list.push(r);
      }
    } else if (rec.resiKey && !seenKeys.has(rec.resiKey)) {
      seenKeys.add(rec.resiKey);
      list.push({
        id: rec.id,
        kode: rec.kode,
        senderName: rec.senderName || '',
        transferDate: rec.transferDate || null,
        catatan: rec.catatan || '',
        resiKey: rec.resiKey,
        resiFilename: rec.resiFilename || 'resi',
        resiMimeType: rec.resiMimeType || 'application/octet-stream',
        resiSize: rec.resiSize ?? 0,
        resiStorage: rec.resiStorage === 'local' ? 'local' : 's3',
        createdByName: rec.createdByName || 'Admin',
        createdAt: rec.createdAt,
        updatedAt: rec.updatedAt,
      });
    }
  }
  return list;
}

function summarizeReceiptSenders(
  receipts: PaymentReceiptItem[],
  fallback: string
): string {
  const seen = new Set<string>();
  const names: string[] = [];
  for (const r of receipts) {
    const clean = r.senderName.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(clean);
  }
  if (names.length > 0) return names.join(', ');
  return fallback;
}

function uploadToSyntheticPaymentRecord(
  upload: PaymentUploadRecord,
  allGroupReceipts?: PaymentReceiptItem[]
): PaymentRecord {
  const receipts = allGroupReceipts ?? [uploadToReceiptItem(upload)];
  return {
    id: upload.id,
    kode: upload.kode,
    rowNo: null,
    date: upload.targetDate,
    spv: upload.spv,
    canvasserId: upload.canvasserId,
    canvasserName: upload.canvasserName,
    productId: '',
    productName: 'Menunggu Data Excel',
    totalProduct: 0,
    metode: 'Transfer Bank',
    nominal: 0,
    status: 'menunggu_excel',
    senderName: summarizeReceiptSenders(receipts, upload.senderName),
    transferDate: upload.transferDate,
    catatan: upload.catatan,
    sourceFileId: null,
    sourceFileName: '',
    resiKey: upload.resiKey,
    resiFilename: upload.resiFilename,
    resiMimeType: upload.resiMimeType,
    resiSize: upload.resiSize,
    resiStorage: upload.resiStorage,
    receipts,
    createdByName: upload.createdByName,
    createdAt: upload.createdAt,
    updatedAt: upload.updatedAt,
  };
}

function buildPaymentGroupKey(rec: PaymentRecord): string {
  const canvPart = (rec.canvasserId || rec.canvasserName).trim().toLowerCase();
  return `${rec.date}::${canvPart}`;
}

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
  menunggu_excel: {
    label: 'Menunggu Excel',
    badgeCls:
      'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300',
    icon: Hourglass,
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

const MONTH_NAMES_ID = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
] as const;

function formatMonthLabel(ym: string): string {
  const match = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym);
  if (!match) return ym;
  const monthName = MONTH_NAMES_ID[Number(match[2]) - 1];
  return monthName ? `${monthName} ${match[1]}` : ym;
}

function normalizeFilterText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function isSameFilterValue(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  return (
    normalizeFilterText(a).toLowerCase() ===
    normalizeFilterText(b).toLowerCase()
  );
}

export default function PaymentPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { showToast } = useToast();
  const confirm = useConfirm();
  const { data: authStatus } = useAuthStatus();
  const isGuestCookie = Boolean(authStatus?.isGuest && !authStatus?.user);
  const isGuest = isGuestCookie || authStatus?.user?.role === 'guest';
  const isAdmin = Boolean(
    authStatus &&
      !isGuest &&
      (!authStatus.authConfigured || authStatus.user?.role === 'admin')
  );
  const canUploadResi = Boolean(
    authStatus &&
      !isGuest &&
      (!authStatus.authConfigured || Boolean(authStatus.user))
  );

  // Validasi akses bukti resi per transaksi: Admin & Guest (read-only) semua resi, SPV hanya tim SPV sendiri, Canvasser hanya transaksi sendiri
  const evaluateReceiptAccess = (
    target: ReceiptOwnershipTarget
  ): { allowed: boolean; reason?: string } => {
    if (isGuest) {
      return { allowed: true };
    }
    if (!authStatus) {
      return { allowed: false, reason: 'Memuat status sesi...' };
    }
    if (!authStatus.authConfigured) {
      return { allowed: true };
    }
    if (!authStatus.user) {
      return {
        allowed: false,
        reason: 'Silakan login terlebih dahulu untuk melihat bukti resi.',
      };
    }
    return checkReceiptOwnership(authStatus.user, target);
  };

  const canAccessReceipt = (target: ReceiptOwnershipTarget): boolean =>
    evaluateReceiptAccess(target).allowed;
  const { data: stockData } = useStockDataset(isAdmin);
  const { data: employeeDirectoryData } = useEmployeeDirectory(
    canUploadResi && authStatus?.user?.role !== 'canvasser'
  );

  const [filterMonth, setFilterMonth] = useState('All');
  const [filterDate, setFilterDate] = useState('');
  const [selectedSpv, setFilterSpv] = useState<string | null>(null);
  const [selectedCanvasser, setFilterCanvasser] = useState<string | null>(null);
  const [filterStatus, setFilterStatus] = useState('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileExtraFilterOpen, setMobileExtraFilterOpen] = useState(false);

  // Ambil seluruh data sekali, lalu filter Bulan/Tanggal/SPV/Canvasser/Status/Search secara instan di client
  // agar opsi dropdown Bulan/SPV & counter tab status mobile selalu lengkap tanpa kedip loading
  const {
    data: paymentData,
    isLoading,
    isFetching,
    isError: isPaymentsError,
    error: paymentsError,
    refetch: refetchPayments,
  } = usePayments({});

  const saveMutation = useSavePayment();
  const deleteMutation = useDeletePayment();
  const saveUploadMutation = useSavePaymentUpload();
  const deleteUploadMutation = useDeletePaymentUpload();

  // Standalone Upload Payment Modal State (Upload mandiri — bisa sebelum Excel masuk, otomatis match saat Excel di-upload)
  const [standaloneModalOpen, setStandaloneModalOpen] = useState(false);
  const [editingPreUpload, setEditingPreUpload] =
    useState<PaymentUploadRecord | null>(null);
  const [standaloneTargetDate, setStandaloneTargetDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [standaloneSpv, setStandaloneSpv] = useState('');
  const [standaloneCanvasserId, setStandaloneCanvasserId] = useState('');
  const [standaloneCanvasserName, setStandaloneCanvasserName] = useState('');
  const [standaloneSenderName, setStandaloneSenderName] = useState('');
  const [standaloneTransferDate, setStandaloneTransferDate] = useState('');
  const [standaloneNote, setStandaloneNote] = useState('');
  const [standaloneQueue, setStandaloneQueue] = useState<QueuedReceiptFile[]>(
    []
  );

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

  // Detail Modal State (daftar produk & qty per Canvasser + Tanggal)
  const [detailGroupKey, setDetailGroupKey] = useState<string | null>(null);

  // Quick Upload Resi Modal State (multi-resi otomatis untuk semua produk di tanggal tsb)
  const [quickResiGroup, setQuickResiGroup] =
    useState<PaymentDateGroup | null>(null);
  const [quickResiQueue, setQuickResiQueue] = useState<QueuedReceiptFile[]>([]);
  const [quickSenderName, setQuickSenderName] = useState('');
  const [quickTransferDate, setQuickTransferDate] = useState('');
  const [quickResiNote, setQuickResiNote] = useState('');

  // Preview Resi Modal State (galeri multi-bukti)
  const [previewTarget, setPreviewTarget] = useState<{
    record: PaymentRecord;
    group?: PaymentDateGroup;
    receipts: PaymentReceiptItem[];
    activeIndex: number;
  } | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewDataMap, setPreviewDataMap] = useState<
    Record<
      string,
      {
        url: string;
        filename: string;
        mimeType: string;
        storage: string;
      }
    >
  >({});

  const resiPreviewUrl = useMemo(() => {
    if (!resiFile || !resiFile.type.startsWith('image/')) return null;
    return URL.createObjectURL(resiFile);
  }, [resiFile]);

  useEffect(() => {
    if (!resiPreviewUrl) return;
    return () => URL.revokeObjectURL(resiPreviewUrl);
  }, [resiPreviewUrl]);

  const rawRecords = useMemo(
    () => paymentData?.records ?? [],
    [paymentData?.records]
  );

  const pendingUploads = useMemo(
    () => paymentData?.pendingUploads ?? [],
    [paymentData?.pendingUploads]
  );

  const employeeDirectory = useMemo(
    () => employeeDirectoryData?.employees ?? [],
    [employeeDirectoryData?.employees]
  );

  // Peta info Canvasser -> (SPV, Canvasser ID) dari Database Karyawan + riwayat payment
  const canvasserMetaMap = useMemo(() => {
    const map = new Map<
      string,
      {
        canvasserName: string;
        canvasserId: string;
        spv: string;
        source: 'karyawan' | 'payment';
      }
    >();
    const register = (
      name: string | undefined,
      id: string | undefined,
      spvName: string | undefined,
      source: 'karyawan' | 'payment'
    ) => {
      const cleanName = normalizeFilterText(name);
      if (!cleanName) return;
      const key = cleanName.toLowerCase();
      const prev = map.get(key);
      if (!prev) {
        map.set(key, {
          canvasserName: cleanName,
          canvasserId: (id ?? '').trim(),
          spv: normalizeFilterText(spvName),
          source,
        });
      } else {
        if (!prev.canvasserId && id?.trim()) prev.canvasserId = id.trim();
        if (!prev.spv && normalizeFilterText(spvName)) {
          prev.spv = normalizeFilterText(spvName);
        }
        if (source === 'karyawan') {
          prev.source = 'karyawan';
        }
      }
    };
    // 1. Prioritaskan master Database Karyawan (jabatan Canvasser / sales)
    for (const emp of employeeDirectory) {
      const pos = emp.position.toLowerCase();
      if (
        pos.includes('supervisor') ||
        pos === 'spv' ||
        pos.includes('admin') ||
        pos.includes('gudang')
      ) {
        continue;
      }
      register(emp.fullName, emp.employeeCode, emp.spvName, 'karyawan');
    }
    // 2. Gabungkan juga dari riwayat payment, pre-upload, & stok canvasser
    for (const rec of rawRecords) {
      register(rec.canvasserName, rec.canvasserId, rec.spv, 'payment');
    }
    for (const u of pendingUploads) {
      register(u.canvasserName, u.canvasserId, u.spv, 'payment');
    }
    for (const item of stockData?.canvasserProducts ?? []) {
      register(item.canvasser, '', '', 'payment');
    }
    return map;
  }, [employeeDirectory, rawRecords, pendingUploads, stockData?.canvasserProducts]);

  const monthOptions = useMemo(() => {
    const set = new Set<string>();
    for (const rec of rawRecords) {
      if (rec.date && /^\d{4}-(0[1-9]|1[0-2])/.test(rec.date)) {
        set.add(rec.date.slice(0, 7));
      }
    }
    for (const u of pendingUploads) {
      if (u.targetDate && /^\d{4}-(0[1-9]|1[0-2])/.test(u.targetDate)) {
        set.add(u.targetDate.slice(0, 7));
      }
    }
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }, [rawRecords, pendingUploads]);

  const spvOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const rec of rawRecords) {
      const clean = normalizeFilterText(rec.spv);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    for (const u of pendingUploads) {
      const clean = normalizeFilterText(u.spv);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [rawRecords, pendingUploads]);

  // Default filter SPV / Canvasser saat user SPV atau Canvasser login (cocokkan case-insensitive ke opsi yang ada)
  const userRole = authStatus?.user?.role;
  const isCanvasser = userRole === 'canvasser';
  const userSpvName = authStatus?.user?.spvName;
  const userCanvasserName = authStatus?.user?.canvasserName;
  const userEmployeeCode = authStatus?.user?.employeeCode;
  const canvasserScopeLabel =
    normalizeFilterText(
      userCanvasserName || authStatus?.user?.name || userEmployeeCode || authStatus?.user?.username
    ) || 'Akun Saya';

  const defaultSpv = useMemo(() => {
    if (userRole !== 'supervisor' || !userSpvName) {
      return 'All';
    }
    const clean = normalizeFilterText(userSpvName);
    if (!clean) return 'All';
    const matched = spvOptions.find((opt) => isSameFilterValue(opt, clean));
    return matched ?? clean;
  }, [userRole, userSpvName, spvOptions]);

  const defaultCanvasser = useMemo(() => {
    // Untuk Canvasser, server API (/api/payments) sudah memfilter ketat hanya data miliknya sendiri
    if (userRole === 'canvasser') {
      return 'All';
    }
    return 'All';
  }, [userRole]);

  const filterSpv = isCanvasser ? 'All' : selectedSpv ?? defaultSpv;
  const filterCanvasser = isCanvasser
    ? 'All'
    : selectedCanvasser ?? defaultCanvasser;

  const hasActiveFilter =
    filterMonth !== 'All' ||
    Boolean(filterDate) ||
    !isSameFilterValue(filterSpv, defaultSpv) ||
    !isSameFilterValue(filterCanvasser, defaultCanvasser) ||
    filterStatus !== 'All' ||
    Boolean(searchQuery.trim());

  // Opsi dropdown filter Canvasser: hanya canvasser di bawah SPV aktif
  // yang benar-benar memiliki payment atau pre-upload pada bulan / tanggal aktif
  const filterCanvasserOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const rec of rawRecords) {
      if (filterMonth !== 'All' && !rec.date.startsWith(filterMonth)) continue;
      if (filterDate && rec.date !== filterDate) continue;
      if (filterSpv !== 'All' && !isSameFilterValue(rec.spv, filterSpv)) {
        continue;
      }
      const clean = normalizeFilterText(rec.canvasserName);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    for (const u of pendingUploads) {
      if (filterMonth !== 'All' && !u.targetDate.startsWith(filterMonth)) continue;
      if (filterDate && u.targetDate !== filterDate) continue;
      if (filterSpv !== 'All' && !isSameFilterValue(u.spv, filterSpv)) {
        continue;
      }
      const clean = normalizeFilterText(u.canvasserName);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!map.has(key)) map.set(key, clean);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [rawRecords, pendingUploads, filterMonth, filterDate, filterSpv]);

  // Opsi dropdown combobox untuk form Upload Payment Mandiri (dibatasi ke tim SPV jika role = supervisor)
  const standaloneCanvasserOptions = useMemo<CanvasserComboboxOption[]>(() => {
    const activeSpvScope =
      userRole === 'supervisor'
        ? normalizeFilterText(userSpvName)
        : '';

    const list: CanvasserComboboxOption[] = [];
    for (const meta of canvasserMetaMap.values()) {
      if (activeSpvScope) {
        if (!meta.spv || !isSameFilterValue(meta.spv, activeSpvScope)) {
          continue;
        }
      }
      list.push({
        name: meta.canvasserName,
        canvasserId: meta.canvasserId || undefined,
        spv: meta.spv || undefined,
        source: meta.source,
      });
    }
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [canvasserMetaMap, userRole, userSpvName]);

  // Pratinjau otomatis: cek apakah Peruntukan Tanggal + Canvasser yang diisi SUDAH ada di Excel atau belum
  const standaloneLiveExcelMatch = useMemo(() => {
    const cleanDate = standaloneTargetDate.trim();
    const cleanCanv = standaloneCanvasserName.trim();
    if (!cleanDate || !cleanCanv) return null;
    const matched = rawRecords.filter((r) =>
      doesUploadMatchPaymentRow(
        {
          targetDate: cleanDate,
          canvasserId: standaloneCanvasserId,
          canvasserName: cleanCanv,
        },
        r
      )
    );
    if (matched.length === 0) return null;
    const existingReceipts = collectGroupReceipts(matched);
    return {
      count: matched.length,
      totalNominal: matched.reduce((sum, r) => sum + r.nominal, 0),
      totalQty: matched.reduce((sum, r) => sum + r.totalProduct, 0),
      existingReceiptCount: existingReceipts.length,
    };
  }, [
    rawRecords,
    standaloneTargetDate,
    standaloneCanvasserId,
    standaloneCanvasserName,
  ]);

  const standaloneExistingReceiptCount = useMemo(() => {
    const cleanDate = standaloneTargetDate.trim();
    const cleanCanv = standaloneCanvasserName.trim();
    if (!cleanDate || !cleanCanv) return 0;
    const keys = new Set<string>();
    if (standaloneLiveExcelMatch) {
      const matched = rawRecords.filter((r) =>
        doesUploadMatchPaymentRow(
          {
            targetDate: cleanDate,
            canvasserId: standaloneCanvasserId,
            canvasserName: cleanCanv,
          },
          r
        )
      );
      for (const r of collectGroupReceipts(matched)) {
        keys.add(r.resiKey);
      }
    }
    for (const u of pendingUploads) {
      if (
        doesUploadMatchPaymentRow(
          {
            targetDate: cleanDate,
            canvasserId: standaloneCanvasserId,
            canvasserName: cleanCanv,
          },
          {
            date: u.targetDate,
            canvasserId: u.canvasserId,
            canvasserName: u.canvasserName,
          }
        )
      ) {
        keys.add(u.resiKey);
      }
    }
    return keys.size;
  }, [
    standaloneLiveExcelMatch,
    rawRecords,
    pendingUploads,
    standaloneTargetDate,
    standaloneCanvasserId,
    standaloneCanvasserName,
  ]);

  // Opsi autocomplete untuk form Tambah/Edit Payment manual (lintas tanggal)
  const formCanvasserOptions = useMemo(() => {
    const set = new Set<string>();
    const cleanFormSpv = spv.trim();
    const sourceRecords = cleanFormSpv
      ? rawRecords.filter((r) => isSameFilterValue(r.spv, cleanFormSpv))
      : rawRecords;

    for (const rec of sourceRecords) {
      if (rec.canvasserName) set.add(rec.canvasserName);
    }
    if (!cleanFormSpv) {
      for (const item of stockData?.canvasserProducts ?? []) {
        if (item.canvasser) set.add(item.canvasser);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [stockData?.canvasserProducts, rawRecords, spv]);

  const resetCanvasserIfNotInPeriod = (
    nextMonth: string,
    nextDate: string,
    nextSpv: string
  ) => {
    if (filterCanvasser === 'All') return;
    // Jangan reset otomatis jika user role canvasser sedang melihat filter dirinya sendiri
    if (
      authStatus?.user?.role === 'canvasser' &&
      isSameFilterValue(filterCanvasser, defaultCanvasser)
    ) {
      return;
    }
    const stillHasPayment =
      rawRecords.some((rec) => {
        if (!isSameFilterValue(rec.canvasserName, filterCanvasser)) return false;
        if (nextSpv !== 'All' && !isSameFilterValue(rec.spv, nextSpv)) {
          return false;
        }
        if (nextMonth !== 'All' && !rec.date.startsWith(nextMonth)) return false;
        if (nextDate && rec.date !== nextDate) return false;
        return true;
      }) ||
      pendingUploads.some((u) => {
        if (!isSameFilterValue(u.canvasserName, filterCanvasser)) return false;
        if (nextSpv !== 'All' && !isSameFilterValue(u.spv, nextSpv)) {
          return false;
        }
        if (nextMonth !== 'All' && !u.targetDate.startsWith(nextMonth)) {
          return false;
        }
        if (nextDate && u.targetDate !== nextDate) return false;
        return true;
      });
    if (!stillHasPayment) {
      setFilterCanvasser('All');
    }
  };

  const handleMonthChange = (nextMonth: string) => {
    const nextDate =
      filterDate && (nextMonth === 'All' || !filterDate.startsWith(nextMonth))
        ? ''
        : filterDate;
    setFilterMonth(nextMonth);
    if (nextDate !== filterDate) {
      setFilterDate(nextDate);
    }
    resetCanvasserIfNotInPeriod(nextMonth, nextDate, filterSpv);
  };

  const handleDateChange = (nextDate: string) => {
    const nextMonth =
      nextDate && filterMonth !== 'All' && !nextDate.startsWith(filterMonth)
        ? 'All'
        : filterMonth;
    setFilterDate(nextDate);
    if (nextMonth !== filterMonth) {
      setFilterMonth(nextMonth);
    }
    resetCanvasserIfNotInPeriod(nextMonth, nextDate, filterSpv);
  };

  const handleSpvChange = (nextSpv: string) => {
    setFilterSpv(nextSpv);
    resetCanvasserIfNotInPeriod(filterMonth, filterDate, nextSpv);
  };

  const handleResetFilters = () => {
    setFilterMonth('All');
    setFilterDate('');
    setFilterSpv(null);
    setFilterCanvasser(null);
    setFilterStatus('All');
    setSearchQuery('');
  };

  // Gabungkan data per Canvasser + Tanggal agar 1 baris = 1 tagihan harian per canvasser
  const allDateGroups = useMemo<PaymentDateGroup[]>(() => {
    const map = new Map<string, PaymentRecord[]>();

    for (const r of rawRecords) {
      if (filterMonth !== 'All' && !r.date.startsWith(filterMonth)) continue;
      if (filterDate && r.date !== filterDate) continue;
      if (filterSpv !== 'All' && !isSameFilterValue(r.spv, filterSpv)) {
        continue;
      }
      if (
        filterCanvasser !== 'All' &&
        !isSameFilterValue(r.canvasserName, filterCanvasser)
      ) {
        continue;
      }
      const key = buildPaymentGroupKey(r);
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }

    const groups: PaymentDateGroup[] = [];
    for (const [groupKey, items] of map.entries()) {
      const sortedItems = [...items].sort((a, b) => {
        const noA = a.rowNo ?? 999999;
        const noB = b.rowNo ?? 999999;
        if (noA !== noB) return noA - noB;
        return (a.productName || '').localeCompare(b.productName || '');
      });

      const first = sortedItems[0];
      let totalProductQty = 0;
      let totalNominal = 0;
      let uploadedRecordCount = 0;
      let primaryResiRecord: PaymentRecord | null = null;
      let spvVal = '';
      let canvasserIdVal = '';
      let senderNameVal = '';
      let transferDateVal: string | null = null;
      let catatanVal = '';
      let firstRowNo: number | null = null;

      for (const item of sortedItems) {
        totalProductQty += item.totalProduct;
        totalNominal += item.nominal;
        if (item.status === 'sudah_upload' || Boolean(item.resiKey)) {
          uploadedRecordCount += 1;
        }
        if (!primaryResiRecord && item.resiKey) {
          primaryResiRecord = item;
        }
        if (!spvVal && item.spv) spvVal = item.spv;
        if (!canvasserIdVal && item.canvasserId) {
          canvasserIdVal = item.canvasserId;
        }
        if (!senderNameVal && item.senderName) senderNameVal = item.senderName;
        if (!transferDateVal && item.transferDate) {
          transferDateVal = item.transferDate;
        }
        if (!catatanVal && item.catatan) catatanVal = item.catatan;
        if (
          item.rowNo !== null &&
          (firstRowNo === null || item.rowNo < firstRowNo)
        ) {
          firstRowNo = item.rowNo;
        }
      }

      const allUploaded =
        sortedItems.length > 0 && uploadedRecordCount === sortedItems.length;
      const isPartialUpload =
        uploadedRecordCount > 0 && uploadedRecordCount < sortedItems.length;
      const groupReceipts = collectGroupReceipts(sortedItems);

      groups.push({
        groupKey,
        date: first.date,
        spv: spvVal,
        canvasserId: canvasserIdVal,
        canvasserName: first.canvasserName,
        records: sortedItems,
        productCount: sortedItems.length,
        totalProductQty,
        totalNominal,
        status: allUploaded ? 'sudah_upload' : 'belum_upload',
        uploadedRecordCount,
        isPartialUpload,
        isPreUpload: false,
        preUpload: null,
        preUploads: [],
        receipts: groupReceipts,
        primaryResiRecord,
        senderName: summarizeReceiptSenders(
          groupReceipts,
          primaryResiRecord?.senderName || senderNameVal
        ),
        transferDate:
          groupReceipts[0]?.transferDate ||
          primaryResiRecord?.transferDate ||
          transferDateVal,
        catatan:
          groupReceipts.find((r) => r.catatan)?.catatan ||
          primaryResiRecord?.catatan ||
          catatanVal,
        firstRowNo,
      });
    }

    // Gabungkan juga bukti payment mandiri yang belum punya data Excel (status: menunggu_excel)
    // Kelompokkan per (Peruntukan Tanggal + Canvasser) agar multi-bukti muncul rapi dalam 1 baris grup
    const preUploadMap = new Map<string, PaymentUploadRecord[]>();
    for (const u of pendingUploads) {
      if (filterMonth !== 'All' && !u.targetDate.startsWith(filterMonth)) continue;
      if (filterDate && u.targetDate !== filterDate) continue;
      if (filterSpv !== 'All' && !isSameFilterValue(u.spv, filterSpv)) {
        continue;
      }
      if (
        filterCanvasser !== 'All' &&
        !isSameFilterValue(u.canvasserName, filterCanvasser)
      ) {
        continue;
      }
      const canvPart = (u.canvasserId || u.canvasserName).trim().toLowerCase();
      const key = `${u.targetDate}::${canvPart}`;
      const list = preUploadMap.get(key);
      if (list) list.push(u);
      else preUploadMap.set(key, [u]);
    }

    for (const [preKey, list] of preUploadMap.entries()) {
      const sortedList = [...list].sort((a, b) =>
        `${a.createdAt ?? ''}-${a.id}`.localeCompare(`${b.createdAt ?? ''}-${b.id}`)
      );
      const first = sortedList[0];
      const preReceipts = sortedList.map(uploadToReceiptItem);
      const spvVal = sortedList.find((u) => u.spv)?.spv ?? first.spv;
      const canvIdVal =
        sortedList.find((u) => u.canvasserId)?.canvasserId ?? first.canvasserId;
      const noteVal =
        sortedList.find((u) => u.catatan)?.catatan ?? first.catatan;

      groups.push({
        groupKey: `preupload::${preKey}`,
        date: first.targetDate,
        spv: spvVal,
        canvasserId: canvIdVal,
        canvasserName: first.canvasserName,
        records: [],
        productCount: 0,
        totalProductQty: 0,
        totalNominal: 0,
        status: 'menunggu_excel',
        uploadedRecordCount: 0,
        isPartialUpload: false,
        isPreUpload: true,
        preUpload: first,
        preUploads: sortedList,
        receipts: preReceipts,
        primaryResiRecord: uploadToSyntheticPaymentRecord(first, preReceipts),
        senderName: summarizeReceiptSenders(preReceipts, first.senderName),
        transferDate: first.transferDate,
        catatan: noteVal,
        firstRowNo: null,
      });
    }

    groups.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.isPreUpload !== b.isPreUpload) return a.isPreUpload ? -1 : 1;
      const noA = a.firstRowNo ?? 999999;
      const noB = b.firstRowNo ?? 999999;
      if (noA !== noB) return noA - noB;
      return a.canvasserName.localeCompare(b.canvasserName);
    });

    return groups;
  }, [rawRecords, pendingUploads, filterMonth, filterDate, filterSpv, filterCanvasser]);

  const baseFilteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return allDateGroups;
    return allDateGroups.filter((g) => {
      if (
        g.date.toLowerCase().includes(q) ||
        g.spv.toLowerCase().includes(q) ||
        g.senderName.toLowerCase().includes(q) ||
        (g.transferDate ?? '').toLowerCase().includes(q) ||
        g.catatan.toLowerCase().includes(q) ||
        g.canvasserName.toLowerCase().includes(q) ||
        g.canvasserId.toLowerCase().includes(q) ||
        (g.preUpload?.kode ?? '').toLowerCase().includes(q) ||
        g.receipts.some(
          (rc) =>
            rc.senderName.toLowerCase().includes(q) ||
            rc.resiFilename.toLowerCase().includes(q) ||
            rc.catatan.toLowerCase().includes(q) ||
            rc.kode.toLowerCase().includes(q)
        ) ||
        (g.isPreUpload && 'menunggu excel'.includes(q))
      ) {
        return true;
      }
      return g.records.some(
        (r) =>
          r.spv.toLowerCase().includes(q) ||
          r.senderName.toLowerCase().includes(q) ||
          (r.transferDate ?? '').toLowerCase().includes(q) ||
          r.catatan.toLowerCase().includes(q) ||
          r.productName.toLowerCase().includes(q) ||
          r.productId.toLowerCase().includes(q) ||
          r.kode.toLowerCase().includes(q)
      );
    });
  }, [allDateGroups, searchQuery]);

  const statusTabCounts = useMemo(() => {
    let sudah = 0;
    let belum = 0;
    let menunggu = 0;
    for (const g of baseFilteredGroups) {
      if (g.status === 'sudah_upload') sudah++;
      else if (g.status === 'menunggu_excel') menunggu++;
      else belum++;
    }
    return {
      all: baseFilteredGroups.length,
      belum,
      sudah,
      menunggu,
    };
  }, [baseFilteredGroups]);

  const groupedPayments = useMemo(() => {
    if (filterStatus === 'All') return baseFilteredGroups;
    return baseFilteredGroups.filter((g) => g.status === filterStatus);
  }, [baseFilteredGroups, filterStatus]);

  // Sumber data untuk Export Modal: mengikuti filter SPV/Canvasser/Status/Search
  // namun TANPA memotong bulan/tanggal agar user bebas memilih bulan atau rentang tanggal di modal export
  const exportSourceRecords = useMemo(() => {
    const map = new Map<string, PaymentRecord[]>();
    for (const r of rawRecords) {
      if (filterSpv !== 'All' && !isSameFilterValue(r.spv, filterSpv)) {
        continue;
      }
      if (
        filterCanvasser !== 'All' &&
        !isSameFilterValue(r.canvasserName, filterCanvasser)
      ) {
        continue;
      }
      const key = buildPaymentGroupKey(r);
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }

    const q = searchQuery.trim().toLowerCase();
    const matchedGroups: Array<{
      date: string;
      firstRowNo: number | null;
      canvasserName: string;
      records: PaymentRecord[];
    }> = [];

    for (const items of map.values()) {
      const sortedItems = [...items].sort((a, b) => {
        const noA = a.rowNo ?? 999999;
        const noB = b.rowNo ?? 999999;
        if (noA !== noB) return noA - noB;
        return (a.productName || '').localeCompare(b.productName || '');
      });

      const uploadedCount = sortedItems.filter(
        (item) => item.status === 'sudah_upload' || Boolean(item.resiKey)
      ).length;
      const groupStatus: PaymentStatus =
        sortedItems.length > 0 && uploadedCount === sortedItems.length
          ? 'sudah_upload'
          : 'belum_upload';

      if (filterStatus !== 'All' && groupStatus !== filterStatus) {
        continue;
      }

      if (q) {
        const hit = sortedItems.some(
          (r) =>
            r.date.toLowerCase().includes(q) ||
            r.spv.toLowerCase().includes(q) ||
            r.senderName.toLowerCase().includes(q) ||
            (r.transferDate ?? '').toLowerCase().includes(q) ||
            r.catatan.toLowerCase().includes(q) ||
            r.canvasserName.toLowerCase().includes(q) ||
            r.canvasserId.toLowerCase().includes(q) ||
            r.productName.toLowerCase().includes(q) ||
            r.productId.toLowerCase().includes(q) ||
            r.kode.toLowerCase().includes(q)
        );
        if (!hit) continue;
      }

      const first = sortedItems[0];
      let firstRowNo: number | null = null;
      for (const item of sortedItems) {
        if (
          item.rowNo !== null &&
          (firstRowNo === null || item.rowNo < firstRowNo)
        ) {
          firstRowNo = item.rowNo;
        }
      }

      matchedGroups.push({
        date: first.date,
        firstRowNo,
        canvasserName: first.canvasserName,
        records: sortedItems,
      });
    }

    // Ikutkan pre-upload (Menunggu Excel) dalam export jika status cocok (dikelompokkan per tanggal + canvasser)
    if (filterStatus === 'All' || filterStatus === 'menunggu_excel') {
      const preExportMap = new Map<string, PaymentUploadRecord[]>();
      for (const u of pendingUploads) {
        if (filterSpv !== 'All' && !isSameFilterValue(u.spv, filterSpv)) {
          continue;
        }
        if (
          filterCanvasser !== 'All' &&
          !isSameFilterValue(u.canvasserName, filterCanvasser)
        ) {
          continue;
        }
        const key = `${u.targetDate}::${(u.canvasserId || u.canvasserName)
          .trim()
          .toLowerCase()}`;
        const bucket = preExportMap.get(key);
        if (bucket) bucket.push(u);
        else preExportMap.set(key, [u]);
      }

      for (const list of preExportMap.values()) {
        const sorted = [...list].sort((a, b) =>
          `${a.createdAt ?? ''}-${a.id}`.localeCompare(
            `${b.createdAt ?? ''}-${b.id}`
          )
        );
        const first = sorted[0];
        const preReceipts = sorted.map(uploadToReceiptItem);
        if (q) {
          const hit =
            first.targetDate.toLowerCase().includes(q) ||
            first.spv.toLowerCase().includes(q) ||
            first.canvasserName.toLowerCase().includes(q) ||
            first.canvasserId.toLowerCase().includes(q) ||
            sorted.some(
              (u) =>
                u.senderName.toLowerCase().includes(q) ||
                u.transferDate.toLowerCase().includes(q) ||
                u.catatan.toLowerCase().includes(q) ||
                u.kode.toLowerCase().includes(q)
            ) ||
            'menunggu excel'.includes(q);
          if (!hit) continue;
        }
        matchedGroups.push({
          date: first.targetDate,
          firstRowNo: null,
          canvasserName: first.canvasserName,
          records: [uploadToSyntheticPaymentRecord(first, preReceipts)],
        });
      }
    }

    matchedGroups.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      const noA = a.firstRowNo ?? 999999;
      const noB = b.firstRowNo ?? 999999;
      if (noA !== noB) return noA - noB;
      return a.canvasserName.localeCompare(b.canvasserName);
    });

    return matchedGroups.flatMap((g) => g.records);
  }, [
    rawRecords,
    pendingUploads,
    filterSpv,
    filterCanvasser,
    filterStatus,
    searchQuery,
  ]);

  const exportFilterMeta = useMemo(() => {
    const labelParts: string[] = [];
    const slugParts: string[] = [];
    if (filterSpv !== 'All') {
      labelParts.push(`SPV: ${filterSpv}`);
      slugParts.push(filterSpv);
    }
    if (filterCanvasser !== 'All') {
      labelParts.push(`Canvasser: ${filterCanvasser}`);
      slugParts.push(filterCanvasser);
    }
    if (filterStatus !== 'All') {
      labelParts.push(
        `Status: ${
          filterStatus === 'sudah_upload'
            ? 'Sudah Upload'
            : filterStatus === 'menunggu_excel'
            ? 'Menunggu Excel'
            : 'Belum Upload'
        }`
      );
    }
    if (searchQuery.trim()) {
      labelParts.push(`Cari: "${searchQuery.trim()}"`);
    }
    return {
      baseFilterLabel: labelParts.length > 0 ? labelParts.join(' • ') : undefined,
      baseFilenameSuffix: slugParts.join('-') || undefined,
    };
  }, [filterSpv, filterCanvasser, filterStatus, searchQuery]);

  const detailGroup = useMemo(() => {
    if (!detailGroupKey) return null;
    return (
      allDateGroups.find((g) => g.groupKey === detailGroupKey) ?? null
    );
  }, [allDateGroups, detailGroupKey]);

  const paymentPagination = usePagination(groupedPayments, {
    resetKey: `${filterMonth}|${filterDate}|${filterSpv}|${filterCanvasser}|${filterStatus}|${searchQuery}`,
  });

  const stats = useMemo(() => {
    let totalNominal = 0;
    let totalProductQty = 0;
    let totalItemRows = 0;
    let excelGroupCount = 0;
    let sudahUploadCount = 0;
    let belumUploadCount = 0;
    let belumUploadNominal = 0;
    let menungguExcelCount = 0;

    for (const g of groupedPayments) {
      if (!g.isPreUpload) {
        totalNominal += g.totalNominal;
        totalProductQty += g.totalProductQty;
        totalItemRows += g.productCount;
        excelGroupCount += 1;
      }
    }

    // Ringkasan progres Sudah/Belum Upload selalu dihitung sebelum filter status
    // agar kartu toggle status tidak berubah jadi 100% atau 0 saat salah satu status aktif
    let totalExcelGroupsBeforeStatus = 0;
    for (const g of baseFilteredGroups) {
      if (g.status === 'menunggu_excel') {
        menungguExcelCount += 1;
      } else {
        totalExcelGroupsBeforeStatus += 1;
        if (g.status === 'sudah_upload') {
          sudahUploadCount += 1;
        } else {
          belumUploadCount += 1;
          belumUploadNominal += g.totalNominal;
        }
      }
    }

    return {
      totalNominal,
      totalProductQty,
      totalItemRows,
      excelGroupCount,
      totalGroupsBeforeStatus: totalExcelGroupsBeforeStatus,
      sudahUploadCount,
      belumUploadCount,
      belumUploadNominal,
      menungguExcelCount,
    };
  }, [groupedPayments, baseFilteredGroups]);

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

  const openCreateModal = (preset?: {
    date?: string;
    spv?: string;
    canvasserId?: string;
    canvasserName?: string;
  }) => {
    if (!isAdmin) return;
    setEditingRecord(null);
    setDate(preset?.date || new Date().toISOString().slice(0, 10));
    setSpv(preset?.spv ?? spvOptions[0] ?? '');
    setCanvasserId(preset?.canvasserId ?? '');
    setCanvasserName(preset?.canvasserName ?? formCanvasserOptions[0] ?? '');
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
    if (!isAdmin) return;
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

  const closeQuickResiModal = () => {
    revokeQueuedReceiptUrls(quickResiQueue);
    setQuickResiQueue([]);
    setQuickResiGroup(null);
  };

  const openQuickResiModal = (group: PaymentDateGroup) => {
    if (!canUploadResi) return;
    const access = evaluateReceiptAccess(group);
    if (!access.allowed) {
      showToast(
        access.reason ||
          'Anda tidak memiliki izin mengunggah resi untuk transaksi ini.',
        'warning'
      );
      return;
    }
    if (group.receipts.length >= MAX_RECEIPTS_PER_GROUP) {
      showToast(
        `Tagihan ini sudah mencapai batas maksimal ${MAX_RECEIPTS_PER_GROUP} bukti transfer.`,
        'warning'
      );
      return;
    }
    revokeQueuedReceiptUrls(quickResiQueue);
    setQuickResiQueue([]);
    setQuickResiGroup(group);
    setQuickSenderName(group.receipts[0]?.senderName || group.senderName || '');
    setQuickTransferDate(group.transferDate || group.date || '');
    setQuickResiNote('');
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!validateReceiptFile(file)) return;
    setResiFile(file);
    setRemoveExistingResi(false);
  };

  const handleQuickAddFiles = (files: File[]) => {
    const existingCount = quickResiGroup?.receipts.length ?? 0;
    const remainingSlots = Math.max(
      0,
      MAX_RECEIPTS_PER_GROUP - existingCount - quickResiQueue.length
    );
    if (remainingSlots <= 0) {
      showToast(
        `Maksimal ${MAX_RECEIPTS_PER_GROUP} bukti transfer per tagihan harian.`,
        'warning'
      );
      return;
    }
    const validFiles = files.filter((f) => validateReceiptFile(f));
    if (validFiles.length === 0) return;
    const accepted = validFiles.slice(0, remainingSlots);
    if (validFiles.length > remainingSlots) {
      showToast(
        `Hanya ${remainingSlots} file pertama yang ditambahkan (batas maks ${MAX_RECEIPTS_PER_GROUP} bukti per tagihan).`,
        'warning'
      );
    }
    setQuickResiQueue((prev) => [
      ...prev,
      ...accepted.map(createQueuedReceiptFile),
    ]);
  };

  const handleQuickRemoveFile = (localId: string) => {
    setQuickResiQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const handleQuickUpdateFile = (
    localId: string,
    patch: Partial<QueuedReceiptFile>
  ) => {
    setQuickResiQueue((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item
      )
    );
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
    if (!quickResiGroup) return;

    if (!quickSenderName.trim()) {
      showToast('Nama Pengirim wajib diisi sebelum upload.', 'warning');
      return;
    }
    if (!quickTransferDate.trim()) {
      showToast('Tanggal Transfer wajib diisi sebelum upload.', 'warning');
      return;
    }
    if (quickResiQueue.length === 0) {
      showToast('Pilih minimal 1 file foto atau PDF resi terlebih dahulu.', 'warning');
      return;
    }

    const ids = quickResiGroup.records.map((r) => r.id);
    const formData = new FormData();
    formData.set('id', ids[0]);
    formData.set('ids', JSON.stringify(ids));
    formData.set('quickResiOnly', 'true');
    formData.set('senderName', quickSenderName.trim());
    formData.set('transferDate', quickTransferDate.trim());
    formData.set('catatan', quickResiNote.trim());

    const itemMeta = quickResiQueue.map((item) => ({
      senderName:
        item.useCustomMeta && item.senderName.trim()
          ? item.senderName.trim()
          : quickSenderName.trim(),
      transferDate:
        item.useCustomMeta && item.transferDate.trim()
          ? item.transferDate.trim()
          : quickTransferDate.trim(),
      catatan:
        item.useCustomMeta && item.catatan.trim()
          ? item.catatan.trim()
          : quickResiNote.trim(),
    }));
    formData.set('itemMeta', JSON.stringify(itemMeta));
    for (const item of quickResiQueue) {
      formData.append('resi', item.file);
    }

    try {
      const res = await saveMutation.mutateAsync(formData);
      const added = res.addedCount ?? quickResiQueue.length;
      const productCount = res.updatedCount ?? ids.length;
      const hadExisting = quickResiGroup.receipts.length > 0;
      showToast(
        hadExisting
          ? `${added} bukti resi tambahan berhasil diunggah (total ${
              quickResiGroup.receipts.length + added
            } bukti untuk tanggal ${quickResiGroup.date})!`
          : added > 1
          ? `${added} bukti resi berhasil diunggah & diterapkan ke ${productCount} produk pada ${quickResiGroup.date}!`
          : productCount > 1
          ? `Resi berhasil diunggah & diterapkan ke ${productCount} produk pada ${quickResiGroup.date}!`
          : `Resi berhasil diunggah (${res.record.resiFilename || 'tersimpan'}). Status otomatis Sudah Upload!`,
        'success'
      );
      closeQuickResiModal();
      setQuickSenderName('');
      setQuickTransferDate('');
      setQuickResiNote('');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengunggah resi.',
        'error'
      );
    }
  };

  const fetchReceiptPreviewData = async (receiptId: string) => {
    if (previewDataMap[receiptId]) return;
    setPreviewLoading(true);
    try {
      const res = await fetch(
        `/api/payments/resi?id=${encodeURIComponent(receiptId)}`,
        { cache: 'no-store' }
      );
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal memuat file resi.');
      setPreviewDataMap((prev) => ({ ...prev, [receiptId]: json }));
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal memuat resi.',
        'error'
      );
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleOpenPreview = async (
    rec: PaymentRecord,
    group?: PaymentDateGroup,
    initialIndex = 0
  ) => {
    const receipts: PaymentReceiptItem[] =
      group && group.receipts.length > 0
        ? group.receipts
        : rec.receipts && rec.receipts.length > 0
        ? rec.receipts
        : rec.resiKey
        ? [
            {
              id: rec.id,
              kode: rec.kode,
              senderName: rec.senderName || '',
              transferDate: rec.transferDate || null,
              catatan: rec.catatan || '',
              resiKey: rec.resiKey,
              resiFilename: rec.resiFilename || 'resi',
              resiMimeType: rec.resiMimeType || 'application/octet-stream',
              resiSize: rec.resiSize ?? 0,
              resiStorage: rec.resiStorage === 'local' ? 'local' : 's3',
              createdByName: rec.createdByName || 'Admin',
              createdAt: rec.createdAt,
              updatedAt: rec.updatedAt,
            },
          ]
        : [];
    if (receipts.length === 0) return;

    const access = evaluateReceiptAccess(group ?? rec);
    if (!access.allowed) {
      showToast(
        access.reason || 'Anda tidak memiliki izin membuka bukti resi ini.',
        'warning'
      );
      return;
    }

    const safeIdx = Math.max(0, Math.min(initialIndex, receipts.length - 1));
    setPreviewTarget({
      record: rec,
      group,
      receipts,
      activeIndex: safeIdx,
    });
    await fetchReceiptPreviewData(receipts[safeIdx].id);
  };

  const handleSelectPreviewIndex = async (nextIdx: number) => {
    if (!previewTarget) return;
    const bounded = Math.max(
      0,
      Math.min(nextIdx, previewTarget.receipts.length - 1)
    );
    setPreviewTarget((prev) =>
      prev ? { ...prev, activeIndex: bounded } : null
    );
    const nextReceipt = previewTarget.receipts[bounded];
    if (nextReceipt) {
      await fetchReceiptPreviewData(nextReceipt.id);
    }
  };

  const handleDeleteSingleReceipt = async (
    receipt: PaymentReceiptItem,
    group?: PaymentDateGroup
  ) => {
    const isPendingGroup = Boolean(group?.isPreUpload);
    if (!isPendingGroup && !isAdmin) {
      showToast(
        'Hanya Admin yang dapat menghapus bukti resi yang sudah match dengan Excel.',
        'warning'
      );
      return;
    }

    const ok = await confirm({
      title: 'Hapus Bukti Transfer Ini?',
      description: `File "${receipt.resiFilename}" (Pengirim: ${
        receipt.senderName || '-'
      }) akan dihapus permanen.`,
      details:
        (group?.receipts.length ?? 1) > 1
          ? 'Bukti transfer lain pada tagihan ini tetap tersimpan aman.'
          : isPendingGroup
          ? 'Ini adalah satu-satunya bukti pada entri Menunggu Excel ini.'
          : 'Ini adalah satu-satunya bukti pada tagihan ini. Status tagihan akan kembali menjadi Belum Upload.',
      confirmLabel: 'Ya, Hapus Bukti Ini',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      const isLegacyPaymentId =
        !isPendingGroup &&
        Boolean(group?.records.some((r) => r.id === receipt.id));

      if (isLegacyPaymentId && group) {
        const ids = group.records.map((r) => r.id);
        const fd = new FormData();
        fd.set('id', ids[0]);
        fd.set('ids', JSON.stringify(ids));
        fd.set('quickResiOnly', 'true');
        fd.set('removeResi', 'true');
        await saveMutation.mutateAsync(fd);
      } else {
        await deleteUploadMutation.mutateAsync(receipt.id);
      }

      // Perbarui modal preview jika sedang terbuka
      if (previewTarget) {
        const remaining = previewTarget.receipts.filter(
          (r) => r.id !== receipt.id
        );
        if (remaining.length === 0) {
          setPreviewTarget(null);
        } else {
          const nextIdx = Math.min(
            previewTarget.activeIndex,
            remaining.length - 1
          );
          setPreviewTarget({
            ...previewTarget,
            receipts: remaining,
            activeIndex: nextIdx,
          });
          void fetchReceiptPreviewData(remaining[nextIdx].id);
        }
      }

      if (
        isPendingGroup &&
        group &&
        group.receipts.length <= 1 &&
        detailGroupKey === group.groupKey
      ) {
        setDetailGroupKey(null);
      }

      showToast('Bukti transfer berhasil dihapus.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus bukti transfer.',
        'error'
      );
    }
  };

  const handleDelete = async (rec: PaymentRecord) => {
    if (!isAdmin) return;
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

  const closeStandaloneUploadModal = () => {
    revokeQueuedReceiptUrls(standaloneQueue);
    setStandaloneQueue([]);
    setEditingPreUpload(null);
    setStandaloneModalOpen(false);
  };

  const openStandaloneUploadModal = (
    existingUpload?: PaymentUploadRecord,
    preset?: {
      targetDate?: string;
      spv?: string;
      canvasserId?: string;
      canvasserName?: string;
      senderName?: string;
    }
  ) => {
    if (!canUploadResi) return;
    revokeQueuedReceiptUrls(standaloneQueue);
    setStandaloneQueue([]);

    if (existingUpload) {
      const access = evaluateReceiptAccess(existingUpload);
      if (!access.allowed) {
        showToast(
          access.reason ||
            'Anda tidak memiliki izin mengubah bukti payment ini.',
          'warning'
        );
        return;
      }
      setEditingPreUpload(existingUpload);
      setStandaloneTargetDate(existingUpload.targetDate);
      setStandaloneSpv(existingUpload.spv || '');
      setStandaloneCanvasserId(existingUpload.canvasserId || '');
      setStandaloneCanvasserName(existingUpload.canvasserName || '');
      setStandaloneSenderName(existingUpload.senderName || '');
      setStandaloneTransferDate(existingUpload.transferDate || '');
      setStandaloneNote(existingUpload.catatan || '');
      setStandaloneModalOpen(true);
      return;
    }

    setEditingPreUpload(null);
    setStandaloneTargetDate(
      preset?.targetDate || filterDate || new Date().toISOString().slice(0, 10)
    );
    if (preset?.canvasserName) {
      setStandaloneCanvasserName(preset.canvasserName);
      setStandaloneCanvasserId(preset.canvasserId || '');
      setStandaloneSpv(preset.spv || '');
    } else if (userRole === 'canvasser') {
      const myName = normalizeFilterText(
        userCanvasserName || authStatus?.user?.name || ''
      );
      const meta = myName ? canvasserMetaMap.get(myName.toLowerCase()) : undefined;
      setStandaloneCanvasserName(meta?.canvasserName ?? myName);
      setStandaloneCanvasserId(meta?.canvasserId || userEmployeeCode || '');
      setStandaloneSpv(meta?.spv ?? '');
    } else if (userRole === 'supervisor') {
      const mySpv = normalizeFilterText(userSpvName);
      setStandaloneSpv(mySpv);
      const initialCanv =
        filterCanvasser !== 'All' ? filterCanvasser : '';
      const meta = initialCanv
        ? canvasserMetaMap.get(initialCanv.toLowerCase())
        : undefined;
      setStandaloneCanvasserName(initialCanv);
      setStandaloneCanvasserId(meta?.canvasserId ?? '');
    } else {
      const initialSpv = filterSpv !== 'All' ? filterSpv : '';
      const initialCanv = filterCanvasser !== 'All' ? filterCanvasser : '';
      const meta = initialCanv
        ? canvasserMetaMap.get(initialCanv.toLowerCase())
        : undefined;
      setStandaloneSpv(meta?.spv || initialSpv);
      setStandaloneCanvasserName(initialCanv);
      setStandaloneCanvasserId(meta?.canvasserId ?? '');
    }
    setStandaloneSenderName(preset?.senderName || '');
    setStandaloneTransferDate('');
    setStandaloneNote('');
    setStandaloneModalOpen(true);
  };

  const handleStandaloneCanvasserChange = (
    nextVal: string,
    matchedOpt?: CanvasserComboboxOption
  ) => {
    setStandaloneCanvasserName(nextVal);
    const meta =
      matchedOpt ??
      canvasserMetaMap.get(normalizeFilterText(nextVal).toLowerCase());
    if (meta) {
      setStandaloneCanvasserId(meta.canvasserId ?? '');
      if (userRole !== 'supervisor') {
        setStandaloneSpv(meta.spv ?? '');
      }
    } else {
      setStandaloneCanvasserId('');
      if (userRole !== 'supervisor') {
        setStandaloneSpv('');
      }
    }
  };

  const handleStandaloneAddFiles = (files: File[]) => {
    const validFiles = files.filter((f) => validateReceiptFile(f));
    if (validFiles.length === 0) return;

    if (editingPreUpload) {
      revokeQueuedReceiptUrls(standaloneQueue);
      setStandaloneQueue([createQueuedReceiptFile(validFiles[0])]);
      return;
    }

    const remainingSlots = Math.max(
      0,
      MAX_RECEIPTS_PER_GROUP -
        standaloneExistingReceiptCount -
        standaloneQueue.length
    );
    if (remainingSlots <= 0) {
      showToast(
        `Maksimal ${MAX_RECEIPTS_PER_GROUP} bukti transfer per tagihan harian.`,
        'warning'
      );
      return;
    }
    const accepted = validFiles.slice(0, remainingSlots);
    if (validFiles.length > remainingSlots) {
      showToast(
        `Hanya ${remainingSlots} file pertama yang ditambahkan (batas maks ${MAX_RECEIPTS_PER_GROUP} bukti per tagihan).`,
        'warning'
      );
    }
    setStandaloneQueue((prev) => [
      ...prev,
      ...accepted.map(createQueuedReceiptFile),
    ]);
  };

  const handleStandaloneRemoveFile = (localId: string) => {
    setStandaloneQueue((prev) => {
      const target = prev.find((i) => i.localId === localId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((i) => i.localId !== localId);
    });
  };

  const handleStandaloneUpdateFile = (
    localId: string,
    patch: Partial<QueuedReceiptFile>
  ) => {
    setStandaloneQueue((prev) =>
      prev.map((item) =>
        item.localId === localId ? { ...item, ...patch } : item
      )
    );
  };

  const handleStandaloneUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!standaloneTargetDate.trim()) {
      showToast('Peruntukan Tanggal wajib diisi.', 'warning');
      return;
    }
    if (!standaloneCanvasserName.trim()) {
      showToast('Nama Canvasser wajib diisi.', 'warning');
      return;
    }
    if (!standaloneSenderName.trim()) {
      showToast('Nama Pengirim wajib diisi.', 'warning');
      return;
    }
    if (!editingPreUpload && standaloneQueue.length === 0) {
      showToast('Pilih minimal 1 foto atau PDF bukti payment terlebih dahulu.', 'warning');
      return;
    }

    const formData = new FormData();
    if (editingPreUpload) {
      formData.set('id', editingPreUpload.id);
    }
    const effectiveTransferDate =
      standaloneTransferDate.trim() || standaloneTargetDate.trim();
    formData.set('targetDate', standaloneTargetDate.trim());
    formData.set('spv', standaloneSpv.trim());
    formData.set('canvasserId', standaloneCanvasserId.trim());
    formData.set('canvasserName', standaloneCanvasserName.trim());
    formData.set('senderName', standaloneSenderName.trim());
    formData.set('transferDate', effectiveTransferDate);
    formData.set('catatan', standaloneNote.trim());

    if (editingPreUpload) {
      if (standaloneQueue[0]) {
        formData.set('resi', standaloneQueue[0].file);
      }
    } else {
      const itemMeta = standaloneQueue.map((item) => ({
        senderName:
          item.useCustomMeta && item.senderName.trim()
            ? item.senderName.trim()
            : standaloneSenderName.trim(),
        transferDate:
          item.useCustomMeta && item.transferDate.trim()
            ? item.transferDate.trim()
            : effectiveTransferDate,
        catatan:
          item.useCustomMeta && item.catatan.trim()
            ? item.catatan.trim()
            : standaloneNote.trim(),
      }));
      formData.set('itemMeta', JSON.stringify(itemMeta));
      for (const item of standaloneQueue) {
        formData.append('resi', item.file);
      }
    }

    try {
      const res = await saveUploadMutation.mutateAsync(formData);
      const added = res.addedCount ?? (standaloneQueue.length || 1);
      if (res.matchedImmediately) {
        showToast(
          added > 1
            ? `${added} bukti payment berhasil diunggah & langsung match ke ${res.matchedCount} item tagihan tanggal ${res.upload.targetDate}!`
            : `Bukti payment berhasil diunggah & langsung match ke ${res.matchedCount} item tagihan tanggal ${res.upload.targetDate}!`,
          'success'
        );
      } else if (editingPreUpload) {
        showToast(
          `Upload bukti payment tanggal ${res.upload.targetDate} berhasil diperbarui (Menunggu Excel).`,
          'success'
        );
      } else {
        showToast(
          added > 1
            ? `${added} bukti payment tanggal ${res.upload.targetDate} tersimpan (Menunggu Excel) — otomatis match saat Excel di-upload!`
            : `Bukti payment tanggal ${res.upload.targetDate} tersimpan (Menunggu Excel) — akan otomatis match saat data Excel di-upload!`,
          'success'
        );
      }
      closeStandaloneUploadModal();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan upload payment.',
        'error'
      );
    }
  };

  const handleDeletePreUpload = async (
    upload: PaymentUploadRecord,
    group?: PaymentDateGroup
  ) => {
    const ok = await confirm({
      title: 'Hapus Upload Bukti Payment?',
      description: `Bukti payment milik ${upload.canvasserName} untuk tanggal ${upload.targetDate} (Pengirim: ${upload.senderName}) akan dihapus.`,
      details:
        group && group.preUploads.length > 1
          ? 'Hanya bukti ini yang dihapus; bukti lain pada tanggal & canvasser ini tetap tersimpan.'
          : 'File bukti yang belum match dengan Excel ini akan dihapus dari database dan Object Storage.',
      confirmLabel: 'Ya, Hapus Bukti',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      await deleteUploadMutation.mutateAsync(upload.id);
      if (group && group.preUploads.length <= 1 && detailGroupKey === group.groupKey) {
        setDetailGroupKey(null);
      }
      showToast('Upload bukti payment berhasil dihapus.', 'success');
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus upload bukti payment.',
        'error'
      );
    }
  };

  const handleExitGuest = async () => {
    try {
      await fetch('/api/auth/guest', { method: 'DELETE' });
    } catch {
      // ignore
    }
    queryClient.clear();
    router.replace('/login');
    router.refresh();
  };

  return (
    <AppShell
      title={isGuest ? 'Payment & Bukti Resi' : 'Payment & Upload Resi'}
      subtitle={
        isGuest
          ? 'Mode Guest (Read-Only) — Lihat status tagihan & bukti resi payment'
          : `Monitoring tagihan payment per canvasser & upload bukti resi ke Object Storage cloudra.id (${
              paymentData?.storage === 'neon'
                ? 'Database Neon Aktif'
                : 'Database Fallback Lokal'
            })`
      }
    >
      {/* Banner Info Mode Guest (Read-Only) */}
      {isGuest && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-blue-200/80 bg-blue-50/70 px-4 py-3 text-xs dark:border-blue-900/60 dark:bg-blue-950/35 md:mb-5">
          <div className="flex min-w-0 items-start gap-2.5">
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)]/15 text-[var(--brand-primary)]">
              <Eye className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-semibold text-[var(--text-primary)]">
                  Mode Guest
                </p>
                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                  Read-Only
                </span>
              </div>
              <p className="mt-0.5 leading-relaxed text-[var(--text-secondary)]">
                Anda masuk dalam mode Guest (Read-Only) untuk melihat data
                payment, pratinjau/unduh bukti resi, serta export laporan. Untuk
                upload atau mengubah data, silakan login dengan akun resmi.
              </p>
            </div>
          </div>
          {isGuestCookie && (
            <button
              type="button"
              onClick={handleExitGuest}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)]"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>Login Akun</span>
            </button>
          )}
        </div>
      )}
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
          <PaymentExportActions
            records={exportSourceRecords}
            initialMonth={filterMonth !== 'All' ? filterMonth : undefined}
            initialDate={filterDate || undefined}
            baseFilenameSuffix={exportFilterMeta.baseFilenameSuffix}
            baseFilterLabel={exportFilterMeta.baseFilterLabel}
            allowZipArchive={true}
            canAccessReceipt={canAccessReceipt}
          />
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
            Dari {stats.excelGroupCount} tagihan ({stats.totalItemRows} produk)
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
            {stats.sudahUploadCount} / {stats.totalGroupsBeforeStatus}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            {stats.totalGroupsBeforeStatus > 0
              ? `${Math.round(
                  (stats.sudahUploadCount / stats.totalGroupsBeforeStatus) * 100
                )}% tagihan terlampir`
              : 'Belum ada data Excel'}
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

      {/* Banner Klik-Cepat untuk Bukti Payment yang Menunggu Data Excel */}
      {stats.menungguExcelCount > 0 && (
        <div
          className={cn(
            'mb-4 flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 text-xs transition md:mb-5 md:px-4 md:py-3',
            filterStatus === 'menunggu_excel'
              ? 'border-sky-400 bg-sky-50/90 ring-2 ring-sky-500/30 dark:border-sky-700 dark:bg-sky-950/50'
              : 'border-sky-200/80 bg-sky-50/60 dark:border-sky-900/60 dark:bg-sky-950/30'
          )}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-300">
              <Hourglass className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-[var(--text-primary)]">
                {stats.menungguExcelCount} Bukti Payment Menunggu Data Excel
              </p>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Sudah tersimpan di database &amp; otomatis match saat Admin
                upload/update Excel untuk tanggal terkait.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setFilterStatus(
                filterStatus === 'menunggu_excel' ? 'All' : 'menunggu_excel'
              )
            }
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition',
              filterStatus === 'menunggu_excel'
                ? 'bg-sky-600 text-white hover:bg-sky-700'
                : 'border border-sky-300 bg-white text-sky-700 hover:bg-sky-100/70 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300'
            )}
          >
            <Hourglass className="h-3.5 w-3.5" />
            <span>
              {filterStatus === 'menunggu_excel'
                ? 'Tampilkan Semua'
                : `Lihat Menunggu (${stats.menungguExcelCount})`}
            </span>
          </button>
        </div>
      )}

      {/* ============================================================
          MOBILE FILTER PANEL (khusus < md agar SPV nyaman di HP)
         ============================================================ */}
      <section className="surface-card mb-4 space-y-3 p-3.5 md:hidden">
        {/* Tombol Utama Upload Bukti Payment Mandiri (untuk semua user login non-guest) */}
        {canUploadResi && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => openStandaloneUploadModal()}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] py-2.5 text-xs font-semibold text-white shadow-xs transition active:scale-[0.99] hover:bg-[var(--brand-primary-dark)]"
            >
              <UploadCloud className="h-4 w-4" />
              <span>Upload Bukti Payment</span>
            </button>
            {isAdmin && (
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex shrink-0 items-center justify-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2.5 text-xs font-semibold text-[var(--text-primary)]"
                title="Tambah baris tagihan manual (Admin)"
              >
                <Plus className="h-4 w-4" />
                <span>Manual</span>
              </button>
            )}
          </div>
        )}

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
              mobileExtraFilterOpen || filterMonth !== 'All' || filterDate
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

        {/* Baris 2: Filter SPV & Canvasser langsung 1-tap (terkunci untuk role Canvasser) */}
        {isCanvasser ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--brand-primary)]/25 bg-[var(--brand-primary)]/5 px-3 py-2 text-xs">
            <span className="font-semibold text-[var(--brand-primary)]">
              Data Payment Saya: {canvasserScopeLabel}
            </span>
            {userEmployeeCode && (
              <span className="rounded-md bg-[var(--bg-surface)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-secondary)]">
                {userEmployeeCode}
              </span>
            )}
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Filter SPV
            </label>
            <select
              value={filterSpv}
              onChange={(e) => handleSpvChange(e.target.value)}
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua SPV</option>
              {filterSpv !== 'All' &&
                !spvOptions.some((name) => isSameFilterValue(name, filterSpv)) && (
                  <option value={filterSpv}>{filterSpv} (0 payment)</option>
                )}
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
              <option value="All">
                {filterSpv !== 'All' || filterDate || filterMonth !== 'All'
                  ? filterCanvasserOptions.length > 0
                    ? `Semua Canvasser (${filterCanvasserOptions.length})`
                    : 'Tidak ada canvasser'
                  : 'Semua Canvasser'}
              </option>
              {filterCanvasser !== 'All' &&
                !filterCanvasserOptions.some((name) =>
                  isSameFilterValue(name, filterCanvasser)
                ) && (
                  <option value={filterCanvasser}>
                    {filterCanvasser} (0 payment)
                  </option>
                )}
              {filterCanvasserOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        </div>
        )}

        {/* Baris 3: Segmented Status Pills (1-tap cek Belum / Sudah / Menunggu Excel!) */}
        <div className="grid grid-cols-4 gap-1 rounded-xl bg-[var(--bg-page)] p-1">
          <button
            type="button"
            onClick={() => setFilterStatus('All')}
            className={cn(
              'rounded-lg py-1.5 text-[10px] font-semibold transition',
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
              'rounded-lg py-1.5 text-[10px] font-semibold transition',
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
              'rounded-lg py-1.5 text-[10px] font-semibold transition',
              filterStatus === 'sudah_upload'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-[var(--text-secondary)]'
            )}
          >
            Sudah ({statusTabCounts.sudah})
          </button>
          <button
            type="button"
            onClick={() => setFilterStatus('menunggu_excel')}
            className={cn(
              'rounded-lg py-1.5 text-[10px] font-semibold transition',
              filterStatus === 'menunggu_excel'
                ? 'bg-sky-600 text-white shadow-xs'
                : 'text-[var(--text-secondary)]'
            )}
          >
            Tunggu ({statusTabCounts.menunggu})
          </button>
        </div>

        {/* Panel Filter Bulan & Tanggal + Reset */}
        {(mobileExtraFilterOpen || hasActiveFilter) && (
          <div className="space-y-2.5 border-t border-[var(--border-color)] pt-2.5">
            {mobileExtraFilterOpen && (
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Bulan
                  </label>
                  <select
                    value={filterMonth}
                    onChange={(e) => handleMonthChange(e.target.value)}
                    className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 text-xs font-medium text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                  >
                    <option value="All">Semua Bulan</option>
                    {monthOptions.map((ym) => (
                      <option key={ym} value={ym}>
                        {formatMonthLabel(ym)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                    Tanggal
                  </label>
                  <div className="relative">
                    <input
                      type="date"
                      value={filterDate}
                      onChange={(e) => handleDateChange(e.target.value)}
                      title="Filter berdasarkan Tanggal (Last Update)"
                      className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                    />
                  </div>
                </div>
              </div>
            )}

            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilters}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] py-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                <Filter className="h-3.5 w-3.5" />
                Reset Filter
              </button>
            )}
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
                className="w-52 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-7 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-0.5 text-[var(--text-muted)] transition hover:text-[var(--text-primary)]"
                  aria-label="Hapus pencarian"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Bulan
            </label>
            <select
              value={filterMonth}
              onChange={(e) => handleMonthChange(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua Bulan</option>
              {monthOptions.map((ym) => (
                <option key={ym} value={ym}>
                  {formatMonthLabel(ym)}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Tanggal
            </label>
            <div className="flex items-center gap-1">
              <input
                type="date"
                value={filterDate}
                onChange={(e) => handleDateChange(e.target.value)}
                title="Filter berdasarkan Tanggal (Last Update)"
                className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
              {filterDate && (
                <button
                  type="button"
                  onClick={() => handleDateChange('')}
                  className="rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] p-2 text-[var(--text-muted)] transition hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)]"
                  aria-label="Hapus filter tanggal"
                  title="Hapus filter tanggal"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {isCanvasser ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Akun Canvasser
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-[var(--brand-primary)]/30 bg-[var(--brand-primary)]/5 px-3 py-2 text-xs font-semibold text-[var(--brand-primary)]">
                <span>{canvasserScopeLabel}</span>
                {userEmployeeCode && (
                  <span className="rounded bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-secondary)]">
                    {userEmployeeCode}
                  </span>
                )}
              </div>
            </div>
          ) : (
            <>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                  SPV
                </label>
                <select
                  value={filterSpv}
                  onChange={(e) => handleSpvChange(e.target.value)}
                  className="max-w-[200px] rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="All">Semua SPV</option>
                  {filterSpv !== 'All' &&
                    !spvOptions.some((name) => isSameFilterValue(name, filterSpv)) && (
                      <option value={filterSpv}>{filterSpv} (0 payment)</option>
                    )}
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
                  className="max-w-[200px] rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                >
                  <option value="All">
                    {filterSpv !== 'All' || filterDate || filterMonth !== 'All'
                      ? filterCanvasserOptions.length > 0
                        ? `Semua Canvasser (${filterCanvasserOptions.length})`
                        : 'Tidak ada canvasser'
                      : 'Semua Canvasser'}
                  </option>
                  {filterCanvasser !== 'All' &&
                    !filterCanvasserOptions.some((name) =>
                      isSameFilterValue(name, filterCanvasser)
                    ) && (
                      <option value={filterCanvasser}>
                        {filterCanvasser} (0 payment)
                      </option>
                    )}
                  {filterCanvasserOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Status Resi
            </label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            >
              <option value="All">Semua Status ({statusTabCounts.all})</option>
              <option value="belum_upload">
                Belum Upload ({statusTabCounts.belum})
              </option>
              <option value="sudah_upload">
                Sudah Upload ({statusTabCounts.sudah})
              </option>
              <option value="menunggu_excel">
                Menunggu Excel ({statusTabCounts.menunggu})
              </option>
            </select>
          </div>

          {hasActiveFilter && (
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] px-3 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <Filter className="h-3.5 w-3.5" />
              Reset
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {canUploadResi && (
            <button
              type="button"
              onClick={() => openStandaloneUploadModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-[var(--brand-primary-dark)]"
            >
              <UploadCloud className="h-4 w-4" />
              <span>Upload Payment</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)]"
            >
              <Plus className="h-4 w-4" />
              <span>Tambah Manual</span>
            </button>
          )}
        </div>
      </section>

      {/* ============================================================
          MOBILE CARD LIST (per Canvasser + Tanggal — klik untuk detail produk)
         ============================================================ */}
      <section className="space-y-3 md:hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Tagihan Per Tanggal ({groupedPayments.length})
          </h3>
          <div className="flex flex-wrap items-center gap-1.5">
            {filterMonth !== 'All' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-600 dark:text-indigo-300">
                {formatMonthLabel(filterMonth)}
                <button
                  type="button"
                  onClick={() => handleMonthChange('All')}
                  aria-label="Hapus filter bulan"
                  className="rounded-full p-0.5 hover:bg-indigo-500/20"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            )}
            {filterDate && (
              <span className="inline-flex items-center gap-1 rounded-full bg-sky-500/10 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                {filterDate}
                <button
                  type="button"
                  onClick={() => handleDateChange('')}
                  aria-label="Hapus filter tanggal"
                  className="rounded-full p-0.5 hover:bg-sky-500/20"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </span>
            )}
            {filterSpv !== 'All' && (
              <span className="max-w-[160px] truncate rounded-full bg-[var(--brand-primary)]/10 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--brand-primary)]">
                SPV: {filterSpv}
              </span>
            )}
            {filterCanvasser !== 'All' && (
              <span className="max-w-[160px] truncate rounded-full bg-slate-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-secondary)]">
                {filterCanvasser}
              </span>
            )}
          </div>
        </div>

        {isLoading ? (
          <div className="surface-card py-10 text-center text-xs text-[var(--text-muted)]">
            Memuat data payment...
          </div>
        ) : isPaymentsError ? (
          <div className="surface-card space-y-2 px-5 py-10 text-center text-xs text-rose-600 dark:text-rose-400">
            <p>
              {paymentsError instanceof Error
                ? paymentsError.message
                : 'Gagal memuat data payment.'}
            </p>
            <button
              type="button"
              onClick={() => void refetchPayments()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]"
            >
              Coba Lagi
            </button>
          </div>
        ) : groupedPayments.length === 0 ? (
          <div className="surface-card space-y-3 px-5 py-10 text-center text-xs text-[var(--text-muted)]">
            <p>
              {isAdmin ? (
                <>
                  Tidak ada data payment yang cocok. Upload Excel di{' '}
                  <Link
                    href="/admin"
                    className="font-semibold text-[var(--brand-primary)] underline"
                  >
                    Admin Data Center
                  </Link>{' '}
                  atau unggah bukti payment terlebih dahulu.
                </>
              ) : (
                'Belum ada data payment yang sesuai filter. Anda tetap bisa mengunggah bukti payment sebelum data Excel tersedia.'
              )}
            </p>
            {canUploadResi && (
              <button
                type="button"
                onClick={() => openStandaloneUploadModal()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-xs"
              >
                <UploadCloud className="h-4 w-4" />
                <span>Upload Bukti Payment</span>
              </button>
            )}
          </div>
        ) : (
          paymentPagination.paginatedItems.map((group, idx) => {
            const meta =
              STATUS_META[group.status] ?? STATUS_META.belum_upload;
            const StatusIcon = meta.icon;
            const resiRec = group.primaryResiRecord;
            const isPdf = resiRec?.resiMimeType === 'application/pdf';
            const groupReceiptAccess = evaluateReceiptAccess(group);
            const canViewGroupResi = groupReceiptAccess.allowed;
            const canUploadGroupResi = canUploadResi && canViewGroupResi;

            return (
              <article
                key={group.groupKey}
                className={cn(
                  'surface-card overflow-hidden p-3.5 transition',
                  group.isPreUpload &&
                    'border-sky-300/80 bg-sky-50/20 dark:border-sky-900/70 dark:bg-sky-950/15'
                )}
              >
                {/* Top Meta: Nomor, Tanggal, Status */}
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border-color)] pb-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    <span className="rounded-md bg-[var(--bg-page)] px-2 py-0.5 font-mono font-bold text-[var(--text-secondary)]">
                      #{paymentPagination.startIndex + idx + 1}
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-[var(--text-primary)]">
                      <Calendar className="h-3 w-3 text-[var(--brand-primary)]" />
                      {group.date}
                    </span>
                  </div>
                  <span
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                      meta.badgeCls
                    )}
                  >
                    <StatusIcon className="h-3 w-3" />
                    {group.isPartialUpload
                      ? `Sebagian (${group.uploadedRecordCount}/${group.productCount})`
                      : meta.label}
                  </span>
                </div>

                {/* Clickable Summary Area: Canvasser, Total Payment & Rincian Produk */}
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => setDetailGroupKey(group.groupKey)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetailGroupKey(group.groupKey);
                    }
                  }}
                  className="mt-2.5 cursor-pointer text-left active:opacity-80"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h4 className="text-sm font-bold leading-snug text-[var(--text-primary)]">
                        {group.canvasserName}
                      </h4>
                      {group.canvasserId && (
                        <p className="font-mono text-[11px] font-medium text-[var(--brand-primary)]">
                          {group.canvasserId}
                        </p>
                      )}
                    </div>
                    <div className="text-right">
                      <p className="text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                        Total Payment
                      </p>
                      {group.isPreUpload ? (
                        <p className="text-xs font-semibold italic text-sky-700 dark:text-sky-300">
                          Menunggu Excel
                        </p>
                      ) : (
                        <p className="text-sm font-extrabold text-[var(--text-primary)]">
                          {formatRupiah(group.totalNominal)}
                        </p>
                      )}
                    </div>
                  </div>

                  {group.spv && (
                    <div className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-lg bg-[var(--bg-page)] px-2 py-1 text-[11px] text-[var(--text-secondary)]">
                      <UserCheck className="h-3 w-3 shrink-0 text-[var(--brand-primary)]" />
                      <span className="truncate">SPV: {group.spv}</span>
                    </div>
                  )}

                  {/* Clickable Product Summary Box */}
                  {group.isPreUpload ? (
                    <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-sky-200/80 bg-sky-50/70 px-3 py-2 dark:border-sky-900/60 dark:bg-sky-950/30">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-sky-500/15 text-sky-600 dark:text-sky-300">
                          <Hourglass className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-sky-900 dark:text-sky-200">
                            Menunggu Data Excel ({group.date})
                          </p>
                          <p className="text-[11px] text-sky-700/90 dark:text-sky-300/80">
                            Otomatis match saat Excel di-upload
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                        Detail
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  ) : (
                    <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-[var(--border-color)]/80 bg-[var(--bg-page)] px-3 py-2 transition hover:border-[var(--brand-primary)]/50">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]">
                          <Layers className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="truncate text-xs font-semibold text-[var(--text-primary)]">
                            {group.productCount === 1
                              ? group.records[0].productName || '1 Produk'
                              : `${group.productCount} Produk di tanggal ini`}
                          </p>
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Total Qty:{' '}
                            <strong className="text-[var(--text-primary)]">
                              {formatNumber(group.totalProductQty)} pcs
                            </strong>
                          </p>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-0.5 text-[11px] font-semibold text-[var(--brand-primary)]">
                        Detail
                        <ChevronRight className="h-3.5 w-3.5" />
                      </span>
                    </div>
                  )}
                </div>

                {/* Info Pengirim & Tanggal Transfer (tampil jika sudah di-upload) */}
                {(group.senderName || group.transferDate) && (
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-emerald-200/70 bg-emerald-50/50 px-3 py-1.5 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300">
                    {group.senderName && (
                      <span>
                        Pengirim: <strong>{group.senderName}</strong>
                      </span>
                    )}
                    {group.transferDate && (
                      <span>
                        Tgl TF:{' '}
                        <strong className="font-mono">
                          {group.transferDate}
                        </strong>
                      </span>
                    )}
                  </div>
                )}

                {/* Touch-Friendly Action Row */}
                <div className="mt-3 flex items-center gap-2">
                  {resiRec ? (
                    canViewGroupResi ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleOpenPreview(resiRec, group, 0)}
                          className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 py-2.5 text-xs font-semibold text-emerald-700 active:scale-[0.99] dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                        >
                          {isPdf ? (
                            <FileText className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                          <span>
                            {group.receipts.length > 1
                              ? `Lihat Resi (${group.receipts.length})`
                              : 'Lihat Resi'}
                          </span>
                        </button>
                        {canUploadGroupResi &&
                          (group.isPreUpload && group.preUpload ? (
                            <>
                              {group.receipts.length < MAX_RECEIPTS_PER_GROUP && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    openStandaloneUploadModal(undefined, {
                                      targetDate: group.date,
                                      spv: group.spv,
                                      canvasserId: group.canvasserId,
                                      canvasserName: group.canvasserName,
                                      senderName:
                                        group.preUpload?.senderName || '',
                                    })
                                  }
                                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 text-xs font-semibold text-[var(--text-primary)] active:scale-[0.99]"
                                >
                                  <Plus className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                                  <span>Tambah Bukti</span>
                                </button>
                              )}
                              {group.preUploads.length === 1 && (
                                <button
                                  type="button"
                                  disabled={deleteUploadMutation.isPending}
                                  onClick={() =>
                                    void handleDeletePreUpload(
                                      group.preUpload!,
                                      group
                                    )
                                  }
                                  className="inline-flex shrink-0 items-center justify-center rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2.5 text-rose-600 active:scale-[0.99] dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                                  aria-label="Hapus upload bukti payment"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              )}
                            </>
                          ) : (
                            group.receipts.length < MAX_RECEIPTS_PER_GROUP && (
                              <button
                                type="button"
                                onClick={() => openQuickResiModal(group)}
                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2.5 text-xs font-semibold text-[var(--text-primary)] active:scale-[0.99]"
                              >
                                <Plus className="h-4 w-4 text-[var(--brand-primary)]" />
                                <span>
                                  {group.isPartialUpload
                                    ? 'Lengkapi Resi'
                                    : 'Tambah Bukti'}
                                </span>
                              </button>
                            )
                          ))}
                      </>
                    ) : (
                      <div
                        title={groupReceiptAccess.reason}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 text-xs font-medium text-[var(--text-muted)]"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>
                          {isGuest
                            ? 'Resi Terkunci (Login Akun)'
                            : 'Resi Terbatas (Milik Tim Lain)'}
                        </span>
                      </div>
                    )
                  ) : canUploadGroupResi ? (
                    <button
                      type="button"
                      onClick={() => openQuickResiModal(group)}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] py-2.5 text-xs font-semibold text-white shadow-xs active:scale-[0.99] hover:bg-[var(--brand-primary-dark)]"
                    >
                      <UploadCloud className="h-4 w-4" />
                      <span>Upload Bukti Resi</span>
                    </button>
                  ) : (
                    <div className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-200/80 bg-amber-50/60 py-2 text-xs font-medium text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-300">
                      <Clock className="h-3.5 w-3.5" />
                      <span>Belum Ada Bukti Resi</span>
                    </div>
                  )}
                </div>
              </article>
            );
          })
        )}

        <PaginationBar
          currentPage={paymentPagination.currentPage}
          totalPages={paymentPagination.totalPages}
          totalItems={paymentPagination.totalItems}
          pageSize={paymentPagination.pageSize}
          onPageChange={paymentPagination.setPage}
          onPageSizeChange={paymentPagination.setPageSize}
          onRefresh={() => void refetchPayments()}
          isRefreshing={isFetching}
          className="surface-card rounded-2xl border-t-0"
        />
      </section>

      {/* ============================================================
          DESKTOP PAYMENTS TABLE (Per Canvasser + Tanggal, klik baris untuk detail produk)
         ============================================================ */}
      <section className="surface-card hidden overflow-hidden md:block">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              Daftar Tagihan Per Tanggal ({groupedPayments.length})
            </h3>
            <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
              Klik salah satu baris untuk melihat rincian produk &amp; qty pada tanggal tersebut
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                <th className="px-4 py-3">No</th>
                <th className="px-3 py-3">Tanggal</th>
                <th className="px-3 py-3">SPV</th>
                <th className="px-3 py-3">Canvasser ID / Name</th>
                <th className="px-3 py-3 text-right">Total Qty</th>
                <th className="px-3 py-3 text-right">Total Payment</th>
                <th className="px-3 py-3">Status</th>
                <th className="w-12 px-3 py-3" aria-label="Menu" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {isLoading ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    Memuat data payment...
                  </td>
                </tr>
              ) : isPaymentsError ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-sm text-rose-600 dark:text-rose-400"
                  >
                    {paymentsError instanceof Error
                      ? paymentsError.message
                      : 'Gagal memuat data payment.'}
                  </td>
                </tr>
              ) : groupedPayments.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="px-5 py-10 text-center text-sm text-[var(--text-muted)]"
                  >
                    <div className="space-y-2.5">
                      <p>
                        {isAdmin ? (
                          <>
                            Belum ada data payment yang cocok. Upload Excel di{' '}
                            <Link
                              href="/admin"
                              className="font-semibold text-[var(--brand-primary)] underline"
                            >
                              Admin Data Center
                            </Link>{' '}
                            atau klik <strong>Upload Payment</strong> terlebih
                            dahulu.
                          </>
                        ) : (
                          'Belum ada data payment yang tersedia. Anda tetap dapat mengunggah bukti payment sebelum data Excel di-upload.'
                        )}
                      </p>
                      {canUploadResi && (
                        <button
                          type="button"
                          onClick={() => openStandaloneUploadModal()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[var(--brand-primary-dark)]"
                        >
                          <UploadCloud className="h-4 w-4" />
                          <span>Upload Bukti Payment</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                paymentPagination.paginatedItems.map((group, idx) => {
                  const resiRec = group.primaryResiRecord;
                  const isPdf = resiRec?.resiMimeType === 'application/pdf';
                  const groupReceiptAccess = evaluateReceiptAccess(group);
                  const canViewGroupResi = groupReceiptAccess.allowed;
                  const canUploadGroupResi = canUploadResi && canViewGroupResi;

                  return (
                    <tr
                      key={group.groupKey}
                      onClick={() => setDetailGroupKey(group.groupKey)}
                      className={cn(
                        'cursor-pointer transition hover:bg-slate-50/90 dark:hover:bg-slate-800/40',
                        group.isPreUpload &&
                          'bg-sky-50/35 hover:bg-sky-50/70 dark:bg-sky-950/15 dark:hover:bg-sky-950/30'
                      )}
                    >
                      <td className="px-4 py-3 font-medium text-[var(--text-muted)]">
                        {paymentPagination.startIndex + idx + 1}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                        {group.date}
                      </td>
                      <td className="px-3 py-3 font-medium text-[var(--text-secondary)]">
                        {group.spv || '-'}
                      </td>
                      <td className="px-3 py-3">
                        <p className="font-semibold text-[var(--text-primary)]">
                          {group.canvasserName}
                        </p>
                        {group.canvasserId && (
                          <p className="font-mono text-[10px] text-[var(--brand-primary)]">
                            {group.canvasserId}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-semibold text-[var(--text-primary)]">
                        {group.isPreUpload ? (
                          <span className="text-[11px] font-normal italic text-[var(--text-muted)]">
                            -
                          </span>
                        ) : (
                          <>
                            {formatNumber(group.totalProductQty)}{' '}
                            <span className="text-[10px] font-normal text-[var(--text-muted)]">
                              pcs
                            </span>
                          </>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3 text-right font-bold text-[var(--text-primary)]">
                        {group.isPreUpload ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                            <Hourglass className="h-3 w-3" />
                            Menunggu Excel
                          </span>
                        ) : (
                          formatRupiah(group.totalNominal)
                        )}
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-3"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {resiRec ? (
                          canViewGroupResi ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleOpenPreview(resiRec, group, 0)}
                                className={cn(
                                  'inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition',
                                  group.isPreUpload
                                    ? 'border-sky-200 bg-sky-50/80 text-sky-700 hover:border-sky-400 hover:bg-sky-100/70 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300'
                                    : 'border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:border-emerald-400 hover:bg-emerald-100/70 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300'
                                )}
                                title={
                                  group.senderName || group.transferDate
                                    ? `${group.receipts.length} Bukti • Pengirim: ${
                                        group.senderName || '-'
                                      }${
                                        group.transferDate
                                          ? ` • Tgl TF: ${group.transferDate}`
                                          : ''
                                      }`
                                    : 'Lihat Bukti Resi'
                                }
                              >
                                {isPdf ? (
                                  <FileText className="h-3.5 w-3.5" />
                                ) : (
                                  <ImageIcon className="h-3.5 w-3.5" />
                                )}
                                <span>
                                  {group.receipts.length > 1
                                    ? `Lihat (${group.receipts.length} Bukti)`
                                    : group.isPartialUpload
                                    ? `Lihat Resi (${group.uploadedRecordCount}/${group.productCount})`
                                    : 'Lihat Resi'}
                                </span>
                              </button>
                              {canUploadGroupResi &&
                                group.receipts.length < MAX_RECEIPTS_PER_GROUP && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      group.isPreUpload
                                        ? openStandaloneUploadModal(undefined, {
                                            targetDate: group.date,
                                            spv: group.spv,
                                            canvasserId: group.canvasserId,
                                            canvasserName: group.canvasserName,
                                            senderName:
                                              group.preUpload?.senderName || '',
                                          })
                                        : openQuickResiModal(group)
                                    }
                                    title="Tambah bukti transfer lagi untuk tanggal ini"
                                    className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] text-[var(--brand-primary)] transition hover:border-[var(--brand-primary)] hover:bg-[var(--brand-primary)]/10"
                                  >
                                    <Plus className="h-3.5 w-3.5" />
                                  </button>
                                )}
                            </div>
                          ) : (
                            <span
                              title={groupReceiptAccess.reason}
                              className="inline-flex items-center gap-1 rounded-full border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-muted)]"
                            >
                              <Lock className="h-3 w-3" />
                              <span>{isGuest ? 'Terkunci (Login)' : 'Terbatas'}</span>
                            </span>
                          )
                        ) : canUploadGroupResi ? (
                          <button
                            type="button"
                            onClick={() => openQuickResiModal(group)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[var(--brand-primary)] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
                            title="Upload 1 Bukti Resi untuk Tanggal Ini"
                          >
                            <UploadCloud className="h-3.5 w-3.5" />
                            <span>Upload</span>
                          </button>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            <Clock className="h-3 w-3" />
                            <span>Belum Upload</span>
                          </span>
                        )}
                      </td>
                      <td
                        className="px-3 py-3 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex justify-end">
                          <ActionMenu
                            ariaLabel={`Menu ${group.canvasserName}`}
                            items={
                              group.isPreUpload && group.preUpload
                                ? [
                                    {
                                      id: 'detail',
                                      label: 'Detail Upload',
                                      icon: <Eye className="h-3.5 w-3.5" />,
                                      onClick: () =>
                                        setDetailGroupKey(group.groupKey),
                                    },
                                    ...(canViewGroupResi && resiRec
                                      ? [
                                          {
                                            id: 'view-resi',
                                            label: 'Lihat Bukti Resi',
                                            icon: isPdf ? (
                                              <FileText className="h-3.5 w-3.5" />
                                            ) : (
                                              <ImageIcon className="h-3.5 w-3.5" />
                                            ),
                                            variant: 'success' as const,
                                            onClick: () =>
                                              handleOpenPreview(resiRec, group),
                                          },
                                        ]
                                      : []),
                                      ...(canUploadGroupResi
                                        ? [
                                            ...(group.receipts.length <
                                            MAX_RECEIPTS_PER_GROUP
                                              ? [
                                                  {
                                                    id: 'add-more-upload',
                                                    label: 'Tambah Bukti Lagi',
                                                    icon: (
                                                      <Plus className="h-3.5 w-3.5" />
                                                    ),
                                                    variant: 'primary' as const,
                                                    onClick: () =>
                                                      openStandaloneUploadModal(
                                                        undefined,
                                                        {
                                                          targetDate: group.date,
                                                          spv: group.spv,
                                                          canvasserId:
                                                            group.canvasserId,
                                                          canvasserName:
                                                            group.canvasserName,
                                                          senderName:
                                                            group.preUpload
                                                              ?.senderName || '',
                                                        }
                                                      ),
                                                  },
                                                ]
                                              : []),
                                            ...(group.preUploads.length === 1
                                              ? [
                                                  {
                                                    id: 'edit-upload',
                                                    label: 'Edit / Ganti Bukti',
                                                    icon: (
                                                      <Pencil className="h-3.5 w-3.5" />
                                                    ),
                                                    onClick: () =>
                                                      openStandaloneUploadModal(
                                                        group.preUpload!
                                                      ),
                                                  },
                                                  {
                                                    id: 'delete-upload',
                                                    label: 'Hapus Upload',
                                                    icon: (
                                                      <Trash2 className="h-3.5 w-3.5" />
                                                    ),
                                                    variant: 'danger' as const,
                                                    dividerBefore: true,
                                                    onClick: () =>
                                                      void handleDeletePreUpload(
                                                        group.preUpload!,
                                                        group
                                                      ),
                                                  },
                                                ]
                                              : []),
                                          ]
                                        : []),
                                  ]
                                : [
                                    {
                                      id: 'detail',
                                      label: 'Detail Produk & Qty',
                                      icon: <Eye className="h-3.5 w-3.5" />,
                                      onClick: () =>
                                        setDetailGroupKey(group.groupKey),
                                    },
                                    ...(!canUploadGroupResi &&
                                    canViewGroupResi &&
                                    resiRec
                                      ? [
                                          {
                                            id: 'view-resi',
                                            label:
                                              group.receipts.length > 1
                                                ? `Lihat Bukti (${group.receipts.length})`
                                                : 'Lihat Bukti Resi',
                                            icon: isPdf ? (
                                              <FileText className="h-3.5 w-3.5" />
                                            ) : (
                                              <ImageIcon className="h-3.5 w-3.5" />
                                            ),
                                            variant: 'primary' as const,
                                            onClick: () =>
                                              handleOpenPreview(
                                                resiRec,
                                                group,
                                                0
                                              ),
                                          },
                                        ]
                                      : []),
                                    ...(canUploadGroupResi &&
                                    group.receipts.length <
                                      MAX_RECEIPTS_PER_GROUP
                                      ? [
                                          {
                                            id: 'upload-or-add',
                                            label: resiRec
                                              ? group.isPartialUpload
                                                ? 'Lengkapi Resi'
                                                : 'Tambah Bukti Resi'
                                              : 'Upload Bukti Resi',
                                            icon: resiRec ? (
                                              <Plus className="h-3.5 w-3.5" />
                                            ) : (
                                              <UploadCloud className="h-3.5 w-3.5" />
                                            ),
                                            variant: 'primary' as const,
                                            onClick: () =>
                                              openQuickResiModal(group),
                                          },
                                        ]
                                      : []),
                                  ]
                            }
                          />
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <PaginationBar
          currentPage={paymentPagination.currentPage}
          totalPages={paymentPagination.totalPages}
          totalItems={paymentPagination.totalItems}
          pageSize={paymentPagination.pageSize}
          onPageChange={paymentPagination.setPage}
          onPageSizeChange={paymentPagination.setPageSize}
          onRefresh={() => void refetchPayments()}
          isRefreshing={isFetching}
        />
      </section>

      {/* Modal Detail Produk & Qty per Tanggal */}
      <Modal
        open={
          Boolean(detailGroup) &&
          !quickResiGroup &&
          !previewTarget &&
          !formOpen &&
          !standaloneModalOpen
        }
        onClose={() => setDetailGroupKey(null)}
        title={
          detailGroup ? (
            <span className="flex items-center gap-2">
              {detailGroup.isPreUpload ? (
                <Hourglass className="h-5 w-5 text-sky-600 dark:text-sky-400" />
              ) : (
                <Layers className="h-5 w-5 text-[var(--brand-primary)]" />
              )}
              <span>
                {detailGroup.isPreUpload
                  ? `Bukti Payment (Menunggu Excel) — ${detailGroup.canvasserName}`
                  : `Detail Payment — ${detailGroup.canvasserName}`}
              </span>
            </span>
          ) : (
            ''
          )
        }
        subtitle={
          detailGroup
            ? `Peruntukan Tanggal ${detailGroup.date}${
                detailGroup.spv ? ` • SPV: ${detailGroup.spv}` : ''
              }${
                detailGroup.canvasserId ? ` • ${detailGroup.canvasserId}` : ''
              }`
            : ''
        }
        size="lg"
        footer={
          detailGroup && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {detailGroup.isPreUpload &&
              detailGroup.preUploads.length === 1 &&
              detailGroup.preUpload &&
              canUploadResi &&
              canAccessReceipt(detailGroup) ? (
                <button
                  type="button"
                  disabled={deleteUploadMutation.isPending}
                  onClick={() =>
                    void handleDeletePreUpload(
                      detailGroup.preUpload!,
                      detailGroup
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3.5 py-2 text-xs font-semibold text-rose-600 transition hover:bg-rose-600 hover:text-white dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Hapus Upload</span>
                </button>
              ) : isAdmin && !detailGroup.isPreUpload ? (
                <button
                  type="button"
                  onClick={() =>
                    openCreateModal({
                      date: detailGroup.date,
                      spv: detailGroup.spv,
                      canvasserId: detailGroup.canvasserId,
                      canvasserName: detailGroup.canvasserName,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/5 px-3.5 py-2 text-xs font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary)] hover:text-white"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Tambah Produk di Tgl Ini</span>
                </button>
              ) : (
                <div />
              )}

              <button
                type="button"
                onClick={() => setDetailGroupKey(null)}
                className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
              >
                Tutup
              </button>
            </div>
          )
        }
      >
        {detailGroup && (
          <div className="space-y-4">
            {detailGroup.isPreUpload && detailGroup.preUpload ? (
              <>
                {/* Banner Penjelasan Auto-Match */}
                <div className="rounded-2xl border border-sky-200/80 bg-sky-50/70 p-4 text-xs text-sky-900 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-sky-200">
                  <div className="flex items-start gap-2.5">
                    <Hourglass className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-300" />
                    <div className="space-y-1">
                      <p className="font-semibold">
                        Tersimpan — Menunggu Data Excel Tanggal{' '}
                        <span className="font-mono">{detailGroup.date}</span>
                      </p>
                      <p className="leading-relaxed text-sky-800/90 dark:text-sky-200/80">
                        Bukti payment ini sudah tersimpan aman di database &amp;
                        Object Storage. Begitu Admin meng-upload atau mengupdate
                        Excel yang memuat data{' '}
                        <strong>{detailGroup.canvasserName}</strong> untuk
                        tanggal{' '}
                        <strong className="font-mono">{detailGroup.date}</strong>
                        , bukti ini akan <strong>otomatis cocok (match)</strong>{' '}
                        dan nominal serta rincian produk akan muncul otomatis.
                      </p>
                    </div>
                  </div>
                </div>

                {/* Metadata Upload */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                      Peruntukan Tgl
                    </p>
                    <p className="mt-1 font-mono text-xs font-bold text-[var(--text-primary)]">
                      {detailGroup.preUpload.targetDate}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                      Tanggal Transfer
                    </p>
                    <p className="mt-1 font-mono text-xs font-bold text-[var(--text-primary)]">
                      {detailGroup.preUpload.transferDate || '-'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                      Nama Pengirim
                    </p>
                    <p className="mt-1 truncate text-xs font-bold text-[var(--text-primary)]">
                      {detailGroup.preUpload.senderName || '-'}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                    <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                      Diunggah Oleh
                    </p>
                    <p className="mt-1 truncate text-xs font-bold text-[var(--text-primary)]">
                      {detailGroup.preUpload.createdByName || 'User'}
                    </p>
                  </div>
                </div>

                {/* Daftar Multi-Bukti Pre-Upload */}
                <div className="space-y-2.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-[var(--text-primary)]">
                        Daftar Bukti Transfer ({detailGroup.preUploads.length}/
                        {MAX_RECEIPTS_PER_GROUP})
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)]">
                        Seluruh bukti di bawah akan otomatis match saat Excel tanggal{' '}
                        <span className="font-mono">{detailGroup.date}</span>{' '}
                        di-upload.
                      </p>
                    </div>
                    {canUploadResi &&
                      canAccessReceipt(detailGroup) &&
                      detailGroup.preUploads.length < MAX_RECEIPTS_PER_GROUP && (
                        <button
                          type="button"
                          onClick={() =>
                            openStandaloneUploadModal(undefined, {
                              targetDate: detailGroup.date,
                              spv: detailGroup.spv,
                              canvasserId: detailGroup.canvasserId,
                              canvasserName: detailGroup.canvasserName,
                              senderName:
                                detailGroup.preUpload?.senderName || '',
                            })
                          }
                          className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          <span>Tambah Bukti</span>
                        </button>
                      )}
                  </div>

                  <div className="space-y-2">
                    {detailGroup.preUploads.map((upl, idx) => (
                      <div
                        key={upl.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-3"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center gap-1.5">
                            <span className="inline-flex shrink-0 rounded-md bg-sky-100 px-1.5 py-0.5 text-[10px] font-bold text-sky-700 dark:bg-sky-900/50 dark:text-sky-300">
                              Bukti #{idx + 1}
                            </span>
                            <p className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                              {upl.resiFilename}
                            </p>
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)]">
                            Pengirim: <strong>{upl.senderName || '-'}</strong> •
                            Tgl TF:{' '}
                            <strong className="font-mono">
                              {upl.transferDate || '-'}
                            </strong>{' '}
                            • {formatFileSize(upl.resiSize)}
                          </p>
                          {upl.catatan && (
                            <p className="text-[11px] text-[var(--text-muted)]">
                              Catatan: {upl.catatan}
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {detailGroup.primaryResiRecord &&
                            canAccessReceipt(detailGroup) && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleOpenPreview(
                                    detailGroup.primaryResiRecord!,
                                    detailGroup,
                                    idx
                                  )
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:border-emerald-400 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                              >
                                <Eye className="h-3.5 w-3.5" />
                                <span>Lihat</span>
                              </button>
                            )}
                          {canUploadResi && canAccessReceipt(detailGroup) && (
                            <>
                              <button
                                type="button"
                                onClick={() => openStandaloneUploadModal(upl)}
                                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--brand-primary)]"
                              >
                                <Pencil className="h-3 w-3" />
                                <span>Edit</span>
                              </button>
                              <button
                                type="button"
                                disabled={deleteUploadMutation.isPending}
                                onClick={() =>
                                  void handleDeletePreUpload(upl, detailGroup)
                                }
                                className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 text-rose-600 hover:bg-rose-600 hover:text-white dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                                title="Hapus bukti ini"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <>
            {/* Ringkasan KPI Harian */}
            <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
              <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                  Jumlah Produk
                </p>
                <p className="mt-1 text-base font-bold text-[var(--text-primary)] sm:text-lg">
                  {detailGroup.productCount}{' '}
                  <span className="text-xs font-normal text-[var(--text-muted)]">
                    item
                  </span>
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                  Total Qty Produk
                </p>
                <p className="mt-1 text-base font-bold text-blue-600 dark:text-blue-400 sm:text-lg">
                  {formatNumber(detailGroup.totalProductQty)}{' '}
                  <span className="text-xs font-normal text-[var(--text-muted)]">
                    pcs
                  </span>
                </p>
              </div>
              <div className="rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3">
                <p className="text-[10px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                  Total Payment
                </p>
                <p className="mt-1 truncate text-base font-extrabold text-[var(--text-primary)] sm:text-lg">
                  {formatRupiah(detailGroup.totalNominal)}
                </p>
              </div>
            </div>

            {/* Panel Status Bukti Resi Gabungan (Multi-Bukti) */}
            <div className="space-y-3 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-[var(--text-primary)]">
                      Status Bukti Resi:
                    </span>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                        (
                          STATUS_META[detailGroup.status] ??
                          STATUS_META.belum_upload
                        ).badgeCls
                      )}
                    >
                      {detailGroup.isPartialUpload
                        ? `Sebagian (${detailGroup.uploadedRecordCount}/${detailGroup.productCount} produk)`
                        : (
                            STATUS_META[detailGroup.status] ??
                            STATUS_META.belum_upload
                          ).label}
                    </span>
                    {detailGroup.receipts.length > 0 && (
                      <span className="inline-flex items-center rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        {detailGroup.receipts.length}/{MAX_RECEIPTS_PER_GROUP}{' '}
                        Bukti
                      </span>
                    )}
                  </div>
                  {(detailGroup.senderName || detailGroup.transferDate) && (
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      Pengirim:{' '}
                      <strong className="text-[var(--text-primary)]">
                        {detailGroup.senderName || '-'}
                      </strong>
                      {detailGroup.transferDate && (
                        <>
                          {' '}
                          • Tgl Transfer:{' '}
                          <strong className="font-mono text-[var(--text-primary)]">
                            {detailGroup.transferDate}
                          </strong>
                        </>
                      )}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {detailGroup.primaryResiRecord &&
                    !canAccessReceipt(detailGroup) && (
                      <span
                        title={evaluateReceiptAccess(detailGroup).reason}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium text-[var(--text-muted)]"
                      >
                        <Lock className="h-3.5 w-3.5" />
                        <span>
                          {isGuest
                            ? 'Resi Terkunci (Login Akun)'
                            : 'Resi Terbatas (Milik Tim Lain)'}
                        </span>
                      </span>
                    )}
                  {canUploadResi &&
                    canAccessReceipt(detailGroup) &&
                    detailGroup.receipts.length < MAX_RECEIPTS_PER_GROUP && (
                      <button
                        type="button"
                        onClick={() => openQuickResiModal(detailGroup)}
                        className={cn(
                          'inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition',
                          detailGroup.receipts.length > 0
                            ? 'border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/10 text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white'
                            : 'bg-[var(--brand-primary)] text-white hover:bg-[var(--brand-primary-dark)]'
                        )}
                      >
                        {detailGroup.receipts.length > 0 ? (
                          <Plus className="h-3.5 w-3.5" />
                        ) : (
                          <UploadCloud className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {detailGroup.receipts.length > 0
                            ? 'Tambah Bukti Transfer'
                            : 'Upload Resi Tanggal Ini'}
                        </span>
                      </button>
                    )}
                </div>
              </div>

              {/* Daftar seluruh bukti transfer pada tanggal ini */}
              {detailGroup.receipts.length > 0 && canAccessReceipt(detailGroup) && (
                <div className="space-y-2 border-t border-[var(--border-color)] pt-3">
                  {detailGroup.receipts.map((rc, idx) => (
                    <div
                      key={rc.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2.5"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className="inline-flex shrink-0 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300">
                            Bukti #{idx + 1}
                          </span>
                          <p className="truncate font-mono text-xs font-semibold text-[var(--text-primary)]">
                            {rc.resiFilename}
                          </p>
                        </div>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          Pengirim: <strong>{rc.senderName || '-'}</strong>
                          {rc.transferDate && (
                            <>
                              {' '}
                              • Tgl TF:{' '}
                              <strong className="font-mono">
                                {rc.transferDate}
                              </strong>
                            </>
                          )}{' '}
                          • {formatFileSize(rc.resiSize)}
                        </p>
                        {rc.catatan && (
                          <p className="text-[11px] text-[var(--text-muted)]">
                            Catatan: {rc.catatan}
                          </p>
                        )}
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            handleOpenPreview(
                              detailGroup.primaryResiRecord ||
                                detailGroup.records[0],
                              detailGroup,
                              idx
                            )
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50/80 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:border-emerald-400 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Lihat</span>
                        </button>
                        {isAdmin && (
                          <button
                            type="button"
                            disabled={
                              deleteUploadMutation.isPending ||
                              saveMutation.isPending
                            }
                            onClick={() =>
                              void handleDeleteSingleReceipt(rc, detailGroup)
                            }
                            className="inline-flex items-center justify-center rounded-lg border border-rose-200 bg-rose-50/70 p-1.5 text-rose-600 transition hover:bg-rose-600 hover:text-white dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                            title="Hapus bukti ini (Admin)"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Rincian Produk di Tanggal Tersebut */}
            <div>
              <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-secondary)]">
                Rincian Produk &amp; Qty ({detailGroup.date})
              </h4>

              {/* Mobile list (< sm) */}
              <div className="space-y-2 sm:hidden">
                {detailGroup.records.map((item, idx) => (
                  <div
                    key={item.id}
                    className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[var(--text-primary)]">
                          {idx + 1}. {item.productName || '-'}
                        </p>
                        {item.productId && (
                          <p className="mt-0.5 font-mono text-[10px] text-[var(--text-muted)]">
                            ID: {item.productId}
                          </p>
                        )}
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-xs font-bold text-[var(--text-primary)]">
                          {formatRupiah(item.nominal)}
                        </p>
                        <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                          {formatNumber(item.totalProduct)} pcs
                        </p>
                      </div>
                    </div>

                    {isAdmin && (
                      <div className="mt-2 flex items-center justify-end gap-1.5 border-t border-[var(--border-color)] pt-2">
                        <button
                          type="button"
                          onClick={() => openEditModal(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-secondary)]"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={deleteMutation.isPending}
                          onClick={() => handleDelete(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50/70 px-2.5 py-1 text-[11px] font-medium text-rose-600 dark:border-rose-900 dark:bg-rose-950/40"
                        >
                          <Trash2 className="h-3 w-3" />
                          Hapus
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Desktop table (>= sm) */}
              <div className="hidden overflow-hidden rounded-2xl border border-[var(--border-color)] sm:block">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)] text-[11px] uppercase text-[var(--text-secondary)]">
                      <th className="px-3.5 py-2.5">No</th>
                      <th className="px-3 py-2.5">Nama Produk / Product ID</th>
                      <th className="px-3 py-2.5 text-right">Qty Produk</th>
                      <th className="px-3 py-2.5 text-right">Subtotal</th>
                      {isAdmin && (
                        <th className="px-3.5 py-2.5 text-right">Admin</th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-color)]">
                    {detailGroup.records.map((item, idx) => (
                      <tr
                        key={item.id}
                        className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-3.5 py-2.5 font-mono text-[11px] text-[var(--text-muted)]">
                          {item.rowNo ?? idx + 1}
                        </td>
                        <td className="px-3 py-2.5">
                          <p className="font-semibold text-[var(--text-primary)]">
                            {item.productName || '-'}
                          </p>
                          {item.productId && (
                            <p className="font-mono text-[10px] text-[var(--text-muted)]">
                              ID: {item.productId}
                            </p>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-blue-600 dark:text-blue-400">
                          {formatNumber(item.totalProduct)} pcs
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-[var(--text-primary)]">
                          {formatRupiah(item.nominal)}
                        </td>
                        {isAdmin && (
                          <td className="px-3.5 py-2.5">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                onClick={() => openEditModal(item)}
                                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-slate-100 hover:text-[var(--brand-primary)] dark:hover:bg-slate-800"
                                title="Edit Item Produk (Admin)"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                disabled={deleteMutation.isPending}
                                onClick={() => handleDelete(item)}
                                className="rounded-lg p-1.5 text-[var(--text-secondary)] transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                                title="Hapus Item Produk (Admin)"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="border-t-2 border-[var(--border-color)] bg-[var(--bg-page)] font-bold text-[var(--text-primary)]">
                      <td colSpan={2} className="px-3.5 py-2.5 text-xs">
                        Total ({detailGroup.productCount} Produk)
                      </td>
                      <td className="px-3 py-2.5 text-right text-blue-600 dark:text-blue-400">
                        {formatNumber(detailGroup.totalProductQty)} pcs
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {formatRupiah(detailGroup.totalNominal)}
                      </td>
                      {isAdmin && <td />}
                    </tr>
                  </tfoot>
                </table>
              </div>
            </div>
              </>
            )}
          </div>
        )}
      </Modal>

      {/* Modal Upload Bukti Payment Mandiri (Bisa sebelum Excel masuk, otomatis match saat Excel di-upload) */}
      {canUploadResi && (
        <Modal
          open={standaloneModalOpen}
          onClose={closeStandaloneUploadModal}
          title={
            editingPreUpload
              ? 'Edit Upload Bukti Payment'
              : 'Upload Bukti Payment'
          }
          subtitle="Mendukung banyak bukti transfer untuk 1 tagihan — otomatis match saat data Excel masuk"
          size="md"
          footer={
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={closeStandaloneUploadModal}
                className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]"
              >
                Batal
              </button>
              <button
                type="submit"
                form="standalone-upload-form"
                disabled={
                  !standaloneTargetDate.trim() ||
                  !standaloneCanvasserName.trim() ||
                  !standaloneSenderName.trim() ||
                  (!editingPreUpload && standaloneQueue.length === 0) ||
                  saveUploadMutation.isPending
                }
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <UploadCloud className="h-4 w-4" />
                <span>
                  {saveUploadMutation.isPending
                    ? 'Menyimpan...'
                    : editingPreUpload
                    ? 'Simpan Perubahan'
                    : standaloneLiveExcelMatch
                    ? standaloneQueue.length > 1
                      ? `Upload ${standaloneQueue.length} Bukti & Match`
                      : 'Upload & Match Sekarang'
                    : standaloneQueue.length > 1
                    ? `Simpan ${standaloneQueue.length} Bukti Payment`
                    : 'Simpan Bukti Payment'}
                </span>
              </button>
            </div>
          }
        >
          <form
            id="standalone-upload-form"
            onSubmit={handleStandaloneUploadSubmit}
            className="space-y-4"
          >
            {/* Peringatan jika akun canvasser belum memiliki nama canvasser di profil */}
            {userRole === 'canvasser' && !userCanvasserName && (
              <div className="rounded-xl border border-rose-200 bg-rose-50/80 px-3 py-2 text-[11px] font-medium text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
                Profil Canvasser Anda belum dikaitkan dengan nama Canvasser.
                Hubungi Admin agar Anda dapat mengunggah bukti payment.
              </div>
            )}

            {/* Baris 1: Peruntukan Tanggal & Canvasser */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                  Peruntukan Tanggal <span className="text-rose-500">*</span>
                </label>
                <input
                  type="date"
                  required
                  value={standaloneTargetDate}
                  onChange={(e) => setStandaloneTargetDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
                <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                  Tanggal tagihan di Excel yang akan dicocokkan (match).
                </p>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                  Canvasser <span className="text-rose-500">*</span>
                </label>
                {userRole === 'canvasser' ? (
                  <input
                    type="text"
                    readOnly
                    value={standaloneCanvasserName}
                    className="w-full cursor-not-allowed rounded-xl border border-[var(--border-color)] bg-slate-100/80 px-3 py-2.5 text-xs font-semibold text-[var(--text-primary)] dark:bg-slate-800/70"
                  />
                ) : (
                  <CanvasserCombobox
                    required
                    value={standaloneCanvasserName}
                    onChange={handleStandaloneCanvasserChange}
                    options={standaloneCanvasserOptions}
                    listTitle={
                      userRole === 'supervisor' && userSpvName
                        ? `Canvasser Tim ${userSpvName}`
                        : 'Daftar Canvasser'
                    }
                    placeholder="Pilih dari dropdown atau ketik manual..."
                    showSpvBadge={userRole !== 'supervisor'}
                  />
                )}
                <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                  {userRole === 'canvasser'
                    ? 'Terisi otomatis sesuai akun Canvasser Anda.'
                    : userRole === 'supervisor' && userSpvName
                    ? `Pilih dari tim SPV ${userSpvName} atau ketik nama manual.`
                    : standaloneSpv
                    ? `SPV terdeteksi: ${standaloneSpv}${
                        standaloneCanvasserId ? ` • ${standaloneCanvasserId}` : ''
                      }`
                    : 'Pilih dari dropdown Database Karyawan / Payment atau ketik manual.'}
                </p>
              </div>
            </div>

            {/* Live Status Preview: Sudah ada di Excel atau Menunggu Excel */}
            {standaloneTargetDate.trim() && standaloneCanvasserName.trim() && (
              <div className="space-y-2">
                {standaloneLiveExcelMatch ? (
                  <div className="flex items-start gap-2 rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-300">
                    <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Data Excel untuk{' '}
                      <strong>{standaloneCanvasserName.trim()}</strong> tanggal{' '}
                      <strong className="font-mono">
                        {standaloneTargetDate}
                      </strong>{' '}
                      sudah tersedia ({standaloneLiveExcelMatch.count} produk •{' '}
                      <strong>
                        {formatRupiah(standaloneLiveExcelMatch.totalNominal)}
                      </strong>
                      ). Bukti akan <strong>langsung match</strong> saat disimpan!
                    </span>
                  </div>
                ) : (
                  <div className="flex items-start gap-2 rounded-xl border border-sky-200/80 bg-sky-50/70 px-3 py-2 text-[11px] text-sky-800 dark:border-sky-900/60 dark:bg-sky-950/35 dark:text-sky-300">
                    <Hourglass className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      Data Excel untuk{' '}
                      <strong>{standaloneCanvasserName.trim()}</strong> tanggal{' '}
                      <strong className="font-mono">
                        {standaloneTargetDate}
                      </strong>{' '}
                      belum di-upload. Bukti tetap tersimpan (
                      <strong>Menunggu Excel</strong>) dan akan{' '}
                      <strong>otomatis match</strong> begitu Excel di-upload.
                    </span>
                  </div>
                )}

                {!editingPreUpload && standaloneExistingReceiptCount > 0 && (
                  <div className="flex items-center justify-between rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/35 dark:text-indigo-200">
                    <span>
                      Sudah ada{' '}
                      <strong>{standaloneExistingReceiptCount} bukti</strong>{' '}
                      tersimpan untuk tanggal &amp; canvasser ini — file baru akan{' '}
                      <strong>ditambahkan</strong> tanpa menimpa bukti lama.
                    </span>
                    <span className="ml-2 shrink-0 font-mono font-bold">
                      Sisa {Math.max(0, MAX_RECEIPTS_PER_GROUP - standaloneExistingReceiptCount)}/{MAX_RECEIPTS_PER_GROUP}
                    </span>
                  </div>
                )}
              </div>
            )}

            {/* Baris 2: Nama Pengirim & Tanggal Transfer (Opsional) */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                  Nama Pengirim <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={standaloneSenderName}
                  onChange={(e) => setStandaloneSenderName(e.target.value)}
                  placeholder="Nama pemilik rekening / pengirim"
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--text-primary)]">
                  Tanggal Transfer{' '}
                  <span className="font-normal text-[var(--text-muted)]">
                    (Opsional)
                  </span>
                </label>
                <input
                  type="date"
                  value={standaloneTransferDate}
                  onChange={(e) => setStandaloneTransferDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
                <p className="mt-1 text-[10px] text-[var(--text-muted)]">
                  Kosongkan jika sama dengan Peruntukan Tanggal.
                </p>
              </div>
            </div>

            {/* Preview Format Nama File di Cloud S3 */}
            {standaloneCanvasserName.trim() &&
              standaloneSenderName.trim() &&
              standaloneTargetDate.trim() && (
                <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                  <span className="block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                    Format Nama File di Cloud S3
                  </span>
                  <code className="mt-0.5 block break-all font-mono text-[11px] font-semibold text-[var(--brand-primary)]">
                    {buildResiFilenamePreview({
                      spv: standaloneSpv,
                      canvasserName: standaloneCanvasserName,
                      paymentDate: standaloneTargetDate,
                      senderName: standaloneSenderName,
                      transferDate:
                        standaloneTransferDate.trim() || standaloneTargetDate,
                      file: standaloneQueue[0]?.file ?? null,
                    })}
                  </code>
                </div>
              )}

            {/* Upload Foto / PDF Bukti Payment (Multi-file) */}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-[var(--text-primary)]">
                Foto / PDF Bukti Payment{' '}
                {!editingPreUpload && <span className="text-rose-500">*</span>}
              </label>

              <PaymentReceiptQueue
                items={standaloneQueue}
                existingCount={
                  editingPreUpload ? 0 : standaloneExistingReceiptCount
                }
                maxTotal={MAX_RECEIPTS_PER_GROUP}
                singleOnly={Boolean(editingPreUpload)}
                defaultSenderName={standaloneSenderName}
                defaultTransferDate={
                  standaloneTransferDate.trim() || standaloneTargetDate.trim()
                }
                emptyDesktopLabel={
                  editingPreUpload
                    ? 'Klik untuk ganti foto / PDF (opsional)'
                    : 'Klik untuk pilih 1 atau beberapa foto / PDF bukti transfer'
                }
                onAddFiles={handleStandaloneAddFiles}
                onRemoveItem={handleStandaloneRemoveFile}
                onUpdateItem={handleStandaloneUpdateFile}
              />

              {standaloneQueue.length === 0 && editingPreUpload && (
                <div className="mt-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-secondary)]">
                  File tersimpan:{' '}
                  <strong className="font-mono text-[var(--text-primary)]">
                    {editingPreUpload.resiFilename}
                  </strong>{' '}
                  <span className="text-[10px] text-[var(--text-muted)]">
                    (biarkan kosong jika tidak ingin mengganti foto)
                  </span>
                </div>
              )}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
                Catatan Tambahan (Opsional)
              </label>
              <input
                type="text"
                value={standaloneNote}
                onChange={(e) => setStandaloneNote(e.target.value)}
                placeholder="Contoh: Transfer BCA untuk tagihan tgl 20 Des"
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
              />
            </div>
          </form>
        </Modal>
      )}

      {/* Modal Quick Upload Resi (Multi-Resi untuk seluruh produk di tanggal tsb) */}
      {canUploadResi && (
      <Modal
        open={Boolean(quickResiGroup)}
        onClose={closeQuickResiModal}
        title={
          quickResiGroup && quickResiGroup.receipts.length > 0
            ? 'Tambah Bukti Resi Payment'
            : 'Upload Bukti Resi Payment'
        }
        subtitle={
          quickResiGroup
            ? `${quickResiGroup.canvasserName} • Tgl ${quickResiGroup.date} • ${
                quickResiGroup.productCount
              } Produk (${formatNumber(
                quickResiGroup.totalProductQty
              )} pcs) • ${formatRupiah(quickResiGroup.totalNominal)}`
            : ''
        }
        size="md"
        footer={
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={closeQuickResiModal}
              className="rounded-xl border border-[var(--border-color)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="quick-resi-form"
              disabled={
                quickResiQueue.length === 0 ||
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
                  : quickResiGroup && quickResiGroup.receipts.length > 0
                  ? quickResiQueue.length > 1
                    ? `Tambah ${quickResiQueue.length} Bukti Transfer`
                    : 'Tambah Bukti Transfer'
                  : quickResiQueue.length > 1
                  ? `Upload ${quickResiQueue.length} Bukti Resi`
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
          {quickResiGroup && quickResiGroup.receipts.length > 0 && (
            <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 px-3 py-2.5 text-[11px] text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-200">
              <p className="font-semibold">
                Sudah ada {quickResiGroup.receipts.length} bukti transfer tersimpan (sisa slot{' '}
                {Math.max(0, MAX_RECEIPTS_PER_GROUP - quickResiGroup.receipts.length)}/{MAX_RECEIPTS_PER_GROUP}):
              </p>
              <ul className="mt-1 space-y-0.5 text-[10px]">
                {quickResiGroup.receipts.map((rc, idx) => (
                  <li key={rc.id} className="truncate">
                    #{idx + 1} <strong>{rc.senderName || '-'}</strong> •{' '}
                    <span className="font-mono">{rc.resiFilename}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[10px] opacity-90">
                Bukti baru yang Anda unggah akan <strong>ditambahkan</strong> tanpa menghapus bukti di atas.
              </p>
            </div>
          )}

          {quickResiGroup && quickResiGroup.productCount > 1 && (
            <div className="rounded-xl border border-indigo-200/80 bg-indigo-50/70 px-3 py-2 text-[11px] text-indigo-800 dark:border-indigo-900/60 dark:bg-indigo-950/40 dark:text-indigo-200">
              Bukti resi ini otomatis berlaku untuk semua{' '}
              <strong>{quickResiGroup.productCount} produk</strong> milik{' '}
              <strong>{quickResiGroup.canvasserName}</strong> pada tanggal{' '}
              <strong className="font-mono">{quickResiGroup.date}</strong>{' '}
              (Total{' '}
              <strong>{formatRupiah(quickResiGroup.totalNominal)}</strong>).
            </div>
          )}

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

          {quickResiGroup &&
            quickSenderName.trim() &&
            quickTransferDate.trim() && (
              <div className="rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                <span className="block text-[10px] uppercase tracking-wide text-[var(--text-muted)]">
                  Format Nama File di Cloud S3
                </span>
                <code className="mt-0.5 block break-all font-mono text-[11px] font-semibold text-[var(--brand-primary)]">
                  {buildResiFilenamePreview({
                    spv: quickResiGroup.spv,
                    canvasserName: quickResiGroup.canvasserName,
                    paymentDate: quickResiGroup.date,
                    senderName: quickSenderName,
                    transferDate: quickTransferDate,
                    productId:
                      quickResiGroup.records.length === 1
                        ? quickResiGroup.records[0].productId
                        : undefined,
                    file: quickResiQueue[0]?.file ?? null,
                  })}
                </code>
              </div>
            )}

          <PaymentReceiptQueue
            items={quickResiQueue}
            existingCount={quickResiGroup?.receipts.length ?? 0}
            maxTotal={MAX_RECEIPTS_PER_GROUP}
            defaultSenderName={quickSenderName}
            defaultTransferDate={quickTransferDate}
            onAddFiles={handleQuickAddFiles}
            onRemoveItem={handleQuickRemoveFile}
            onUpdateItem={handleQuickUpdateFile}
          />

          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--text-secondary)]">
              Catatan Tambahan (Opsional)
            </label>
            <input
              type="text"
              value={quickResiNote}
              onChange={(e) => setQuickResiNote(e.target.value)}
              placeholder="Contoh: Transfer BCA tahap 2 a.n. Canvasser"
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
            />
          </div>
        </form>
      </Modal>
      )}

      {/* Modal Tambah / Edit Payment Lengkap */}
      {isAdmin && (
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
                placeholder="Contoh: SF-26116243 / FL-26116248"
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
                {formCanvasserOptions.map((name) => (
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
      )}

      {/* Modal Preview File Resi (Galeri Multi-Bukti) */}
      {(() => {
        const activeReceipt = previewTarget
          ? previewTarget.receipts[previewTarget.activeIndex] ??
            previewTarget.receipts[0] ??
            null
          : null;
        const activePreviewData = activeReceipt
          ? previewDataMap[activeReceipt.id] ?? null
          : null;
        const totalReceipts = previewTarget?.receipts.length ?? 0;
        const previewGroup = previewTarget?.group;
        const canUploadInPreview = Boolean(
          previewGroup &&
            canUploadResi &&
            canAccessReceipt(previewGroup) &&
            totalReceipts < MAX_RECEIPTS_PER_GROUP
        );
        const canDeleteActiveReceipt = Boolean(
          activeReceipt &&
            (previewGroup?.isPreUpload
              ? canUploadResi && canAccessReceipt(previewGroup)
              : isAdmin)
        );

        return (
          <Modal
            open={Boolean(previewTarget)}
            onClose={() => {
              setPreviewTarget(null);
            }}
            title={
              <span className="flex items-center gap-2">
                <span>
                  Bukti Resi —{' '}
                  {previewTarget?.group?.canvasserName ??
                    previewTarget?.record.canvasserName ??
                    ''}
                </span>
                {totalReceipts > 1 && (
                  <span className="rounded-full bg-[var(--brand-primary)]/15 px-2 py-0.5 text-[11px] font-bold text-[var(--brand-primary)]">
                    {(previewTarget?.activeIndex ?? 0) + 1} / {totalReceipts}
                  </span>
                )}
              </span>
            }
            subtitle={
              previewTarget
                ? previewTarget.group
                  ? previewTarget.group.isPreUpload
                    ? `${
                        previewTarget.group.canvasserId ||
                        previewTarget.record.kode
                      } • Menunggu Data Excel • Peruntukan Tgl ${
                        previewTarget.group.date
                      }`
                    : `${
                        previewTarget.group.canvasserId ||
                        previewTarget.record.kode
                      } • ${previewTarget.group.productCount} Produk (${formatNumber(
                        previewTarget.group.totalProductQty
                      )} pcs) • ${formatRupiah(
                        previewTarget.group.totalNominal
                      )} • Payment ${previewTarget.group.date}`
                  : `${
                      previewTarget.record.canvasserId ||
                      previewTarget.record.kode
                    } • ${
                      previewTarget.record.productName || 'Payment'
                    } • ${formatRupiah(
                      previewTarget.record.nominal
                    )} • Payment ${previewTarget.record.date}`
                : ''
            }
            size="lg"
            footer={
              activeReceipt && (
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 text-[var(--text-muted)]">
                    <p className="truncate font-mono text-[11px] font-semibold text-[var(--text-primary)]">
                      {activePreviewData?.filename || activeReceipt.resiFilename}
                    </p>
                    <p className="text-[11px]">
                      {formatFileSize(activeReceipt.resiSize)} • Penyimpanan:{' '}
                      <strong>
                        {(activePreviewData?.storage ||
                          activeReceipt.resiStorage) === 's3'
                          ? 'Object Storage cloudra.id'
                          : 'Fallback Lokal'}
                      </strong>
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canDeleteActiveReceipt && (
                      <button
                        type="button"
                        disabled={
                          deleteUploadMutation.isPending ||
                          saveMutation.isPending
                        }
                        onClick={() =>
                          void handleDeleteSingleReceipt(
                            activeReceipt,
                            previewGroup
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50/70 px-3 py-2 font-semibold text-rose-600 transition hover:bg-rose-600 hover:text-white dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Hapus Bukti</span>
                      </button>
                    )}
                    {canUploadInPreview && previewGroup && (
                      <button
                        type="button"
                        onClick={() => {
                          setPreviewTarget(null);
                          if (previewGroup.isPreUpload) {
                            openStandaloneUploadModal(undefined, {
                              targetDate: previewGroup.date,
                              spv: previewGroup.spv,
                              canvasserId: previewGroup.canvasserId,
                              canvasserName: previewGroup.canvasserName,
                              senderName:
                                activeReceipt.senderName ||
                                previewGroup.senderName,
                            });
                          } else {
                            openQuickResiModal(previewGroup);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--brand-primary)]/40 bg-[var(--brand-primary)]/10 px-3 py-2 font-semibold text-[var(--brand-primary)] transition hover:bg-[var(--brand-primary)] hover:text-white"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Tambah Bukti</span>
                      </button>
                    )}
                    {activePreviewData && (
                      <a
                        href={activePreviewData.url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2 font-semibold text-white transition hover:bg-[var(--brand-primary-dark)]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Buka / Unduh</span>
                      </a>
                    )}
                  </div>
                </div>
              )
            }
          >
            {/* Tab Switcher Galeri Multi-Bukti */}
            {previewTarget && totalReceipts > 1 && (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-2">
                <button
                  type="button"
                  disabled={previewTarget.activeIndex <= 0}
                  onClick={() =>
                    void handleSelectPreviewIndex(previewTarget.activeIndex - 1)
                  }
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Bukti sebelumnya"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>

                <div className="flex flex-1 items-center gap-1.5 overflow-x-auto py-0.5">
                  {previewTarget.receipts.map((rc, idx) => {
                    const isActive = idx === previewTarget.activeIndex;
                    return (
                      <button
                        key={rc.id}
                        type="button"
                        onClick={() => void handleSelectPreviewIndex(idx)}
                        className={cn(
                          'inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition',
                          isActive
                            ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-xs'
                            : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)]/60 hover:text-[var(--text-primary)]'
                        )}
                      >
                        {rc.resiMimeType === 'application/pdf' ? (
                          <FileText className="h-3 w-3" />
                        ) : (
                          <ImageIcon className="h-3 w-3" />
                        )}
                        <span>Bukti #{idx + 1}</span>
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={previewTarget.activeIndex >= totalReceipts - 1}
                  onClick={() =>
                    void handleSelectPreviewIndex(previewTarget.activeIndex + 1)
                  }
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] disabled:cursor-not-allowed disabled:opacity-40"
                  aria-label="Bukti berikutnya"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}

            {/* Metadata Bukti Aktif */}
            {activeReceipt && (
              <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3.5 py-2 text-xs">
                <span>
                  Nama Pengirim:{' '}
                  <strong className="text-[var(--text-primary)]">
                    {activeReceipt.senderName || '-'}
                  </strong>
                </span>
                <span>
                  Tanggal Transfer:{' '}
                  <strong className="font-mono text-[var(--text-primary)]">
                    {activeReceipt.transferDate || '-'}
                  </strong>
                </span>
                {activeReceipt.createdByName && (
                  <span>
                    Diunggah oleh:{' '}
                    <strong className="text-[var(--text-primary)]">
                      {activeReceipt.createdByName}
                    </strong>
                  </span>
                )}
                {activeReceipt.catatan && (
                  <span className="w-full text-[11px] text-[var(--text-secondary)]">
                    Catatan: {activeReceipt.catatan}
                  </span>
                )}
              </div>
            )}

            {previewLoading && !activePreviewData ? (
              <div className="py-12 text-center text-sm text-[var(--text-muted)]">
                Membuat tautan aman (Presigned URL)...
              </div>
            ) : activePreviewData ? (
              activePreviewData.mimeType === 'application/pdf' ? (
                <iframe
                  src={activePreviewData.url}
                  title={activePreviewData.filename}
                  className="h-[62vh] w-full rounded-xl border border-[var(--border-color)]"
                />
              ) : (
                <div className="flex justify-center">
                  <img
                    src={activePreviewData.url}
                    alt={activePreviewData.filename}
                    className="max-h-[62vh] rounded-xl border border-[var(--border-color)] object-contain"
                  />
                </div>
              )
            ) : (
              <div className="py-10 text-center text-sm text-[var(--text-muted)]">
                File resi tidak tersedia.
              </div>
            )}
          </Modal>
        );
      })()}
    </AppShell>
  );
}
