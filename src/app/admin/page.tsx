'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  UploadCloud,
  FileSpreadsheet,
  Download,
  Search,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ReceiptText,
  Warehouse,
  Users,
  ClipboardList,
  Layers,
  History,
  ExternalLink,
  Trash2,
  X,
  Lock,
  Eye,
  FolderOpen,
  RefreshCw,
  UserCog,
  Pencil,
  Plus,
  FilePenLine,
  Loader2,
  Hourglass,
  Sparkles,
  IdCard,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/app-shell';
import { AdminUsersTab } from '@/components/admin-users-tab';
import { AdminEmployeesTab } from '@/components/admin-employees-tab';
import { ExcelPaymentsEditorModal } from '@/components/admin/excel-payments-editor-modal';
import {
  CanvasserSnEditorModal,
  GudangItemEditModal,
  OpnameEditModal,
  PaymentRowEditModal,
  RenameExcelFileModal,
} from '@/components/admin/admin-row-edit-modals';
import { PaymentExportActions } from '@/components/payment-export-actions';
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useConfirm, useToast } from '@/components/providers';
import { usePagination } from '@/hooks/use-pagination';
import {
  useAdminExcelFiles,
  useAdminSyncLogs,
  useAuthStatus,
  useDeleteExcelFile,
} from '@/hooks/use-auth-status';
import {
  useDeletePayment,
  useDeletePaymentUpload,
  usePayments,
} from '@/hooks/use-payments';
import { useEmployees } from '@/hooks/use-employees';
import {
  useDeleteGudangItem,
  useDeleteStockOpname,
  useStockDataset,
  useStockOpnames,
} from '@/hooks/use-stock';
import {
  buildPaymentRowFingerprint,
  downloadEmployeeExcelTemplate,
  downloadExcelTemplate,
  downloadPaymentExcelTemplate,
  exportAllDataToExcel,
  exportCanvasserToExcel,
  exportExcelRootFile,
  exportGudangToExcel,
  exportOpnameToExcel,
  parseExcelOrCsvFile,
} from '@/lib/excel';
import { doesUploadMatchPaymentRow } from '@/lib/payment-match';
import { cn, formatNumber, formatRupiah } from '@/lib/utils';
import type {
  CanvasserProductGroup,
  ExcelUploadFile,
  GudangItem,
  PaymentRecord,
  PaymentUploadRecord,
  StockOpnameRecord,
  SyncMode,
  SyncPayload,
  SyncPaymentRawItem,
} from '@/types/stock';

type AdminTab =
  | 'all'
  | 'payment'
  | 'gudang'
  | 'canvasser'
  | 'opname'
  | 'logs'
  | 'employees'
  | 'users';

interface AdminPaymentRecapGroup {
  groupKey: string;
  date: string;
  spv: string;
  canvasserId: string;
  canvasserName: string;
  sourceFileId: string | null;
  sourceFileName: string;
  records: PaymentRecord[];
  totalNominal: number;
  uploadedCount: number;
  status: 'sudah_upload' | 'belum_upload' | 'menunggu_excel';
  isPartialUpload: boolean;
  isPreUpload: boolean;
  preUpload: PaymentUploadRecord | null;
  primaryResiRecord: PaymentRecord | null;
  senderName: string;
  transferDate: string | null;
  firstRowNo: number | null;
}

function uploadToAdminSyntheticRecord(u: PaymentUploadRecord): PaymentRecord {
  return {
    id: u.id,
    kode: u.kode,
    rowNo: null,
    date: u.targetDate,
    spv: u.spv,
    canvasserId: u.canvasserId,
    canvasserName: u.canvasserName,
    productId: '',
    productName: 'Menunggu Data Excel',
    totalProduct: 0,
    metode: 'Transfer Bank',
    nominal: 0,
    status: 'menunggu_excel',
    senderName: u.senderName,
    transferDate: u.transferDate,
    catatan: u.catatan,
    sourceFileId: null,
    sourceFileName: '',
    resiKey: u.resiKey,
    resiFilename: u.resiFilename,
    resiMimeType: u.resiMimeType,
    resiSize: u.resiSize,
    resiStorage: u.resiStorage,
    createdByName: u.createdByName,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

const TAB_CONFIG: Array<{
  id: AdminTab;
  label: string;
  icon: typeof Layers;
}> = [
  { id: 'logs', label: 'File Excel Root', icon: FolderOpen },
  { id: 'payment', label: 'Payment & Resi', icon: ReceiptText },
  { id: 'employees', label: 'Database Karyawan', icon: IdCard },
  { id: 'users', label: 'Kelola User', icon: UserCog },
  { id: 'gudang', label: 'Stok Gudang', icon: Warehouse },
  { id: 'canvasser', label: 'SN Canvasser', icon: Users },
  { id: 'opname', label: 'Rekap SO', icon: ClipboardList },
  { id: 'all', label: 'Semua Data', icon: Layers },
];

const CATEGORY_BADGE_MAP: Record<string, { label: string; cls: string }> = {
  payment: {
    label: 'DATA PAYMENT',
    cls: 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300',
  },
  opname: {
    label: 'DATA REKAP SO',
    cls: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300',
  },
  stok: {
    label: 'DATA STOK',
    cls: 'bg-blue-100 text-blue-700 dark:bg-blue-900/40 dark:text-blue-300',
  },
  canvasser: {
    label: 'DATA SN CANVASSER',
    cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
  },
  master: {
    label: 'MASTER ALL-IN-ONE',
    cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
  },
};

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function AdminDataPage() {
  const { showToast } = useToast();
  const confirm = useConfirm();
  const queryClient = useQueryClient();

  const { data: authStatus, isLoading: authLoading } = useAuthStatus();
  const isGuest = Boolean(
    (authStatus?.isGuest && !authStatus?.user) ||
      authStatus?.user?.role === 'guest'
  );
  const isAdmin = Boolean(
    authStatus &&
      !isGuest &&
      (!authStatus.authConfigured || authStatus.user?.role === 'admin')
  );

  const {
    data: stockData,
    isLoading: stockLoading,
    isFetching: stockFetching,
    refetch: refetchStock,
  } = useStockDataset();
  const {
    data: paymentData,
    isLoading: paymentLoading,
    isFetching: paymentFetching,
    refetch: refetchPayments,
  } = usePayments({});
  const {
    data: opnameData,
    isLoading: opnameLoading,
    isFetching: opnameFetching,
    refetch: refetchOpnames,
  } = useStockOpnames({});
  const {
    data: excelFilesData,
    isFetching: excelFilesFetching,
    refetch: refetchExcelFiles,
  } = useAdminExcelFiles(Boolean(isAdmin));
  const {
    data: logData,
    isFetching: syncLogsFetching,
    refetch: refetchSyncLogs,
  } = useAdminSyncLogs(Boolean(isAdmin));
  const { data: employeeData } = useEmployees(Boolean(isAdmin));
  const deletePaymentMutation = useDeletePayment();
  const deletePaymentUploadMutation = useDeletePaymentUpload();
  const deleteExcelFileMutation = useDeleteExcelFile();
  const deleteGudangMutation = useDeleteGudangItem();
  const deleteOpnameMutation = useDeleteStockOpname();

  const [activeTab, setActiveTab] = useState<AdminTab>('logs');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFileId, setSelectedFileId] = useState<string>('All');
  const [paymentSpvFilter, setPaymentSpvFilter] = useState('All');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState<
    'All' | 'belum_upload' | 'sudah_upload' | 'menunggu_excel'
  >('All');

  // Direct row & Excel file editor modals state
  const [editingExcelFile, setEditingExcelFile] =
    useState<ExcelUploadFile | null>(null);
  const [renamingExcelFile, setRenamingExcelFile] =
    useState<ExcelUploadFile | null>(null);
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [editingPaymentRow, setEditingPaymentRow] =
    useState<PaymentRecord | null>(null);
  const [gudangModalOpen, setGudangModalOpen] = useState(false);
  const [editingGudangItem, setEditingGudangItem] = useState<GudangItem | null>(
    null
  );
  const [editingCanvasserGroup, setEditingCanvasserGroup] =
    useState<CanvasserProductGroup | null>(null);
  const [editingOpname, setEditingOpname] = useState<StockOpnameRecord | null>(
    null
  );

  // Upload staging state
  const [stagedPayload, setStagedPayload] = useState<SyncPayload | null>(null);
  const [stagedFileName, setStagedFileName] = useState('');
  const [stagedFileSize, setStagedFileSize] = useState(0);
  const [parsingFile, setParsingFile] = useState(false);
  const [parsingFileName, setParsingFileName] = useState('');
  const [parseError, setParseError] = useState<string | null>(null);
  const [skipCrossFileDuplicates, setSkipCrossFileDuplicates] = useState(true);
  const [syncMode, setSyncMode] = useState<SyncMode>('upsert');
  const [submitting, setSubmitting] = useState(false);
  const [logSearchQuery, setLogSearchQuery] = useState('');

  const payments = useMemo(
    () => paymentData?.records ?? [],
    [paymentData?.records]
  );
  const pendingUploads = useMemo(
    () => paymentData?.pendingUploads ?? [],
    [paymentData?.pendingUploads]
  );
  const gudangSummary = useMemo(
    () => stockData?.gudangSummary ?? [],
    [stockData?.gudangSummary]
  );
  const canvasserProducts = useMemo(
    () => stockData?.canvasserProducts ?? [],
    [stockData?.canvasserProducts]
  );
  const opnames = useMemo(
    () => opnameData?.records ?? [],
    [opnameData?.records]
  );
  const excelFiles = useMemo(
    () => excelFilesData?.files ?? [],
    [excelFilesData?.files]
  );
  const employees = useMemo(
    () => employeeData?.employees ?? [],
    [employeeData?.employees]
  );
  const syncLogs = useMemo(() => logData?.logs ?? [], [logData?.logs]);

  const existingMatchingFile = useMemo(() => {
    const key = stagedFileName.trim().toLowerCase();
    if (!key) return null;
    return excelFiles.find((f) => f.fileKey === key) ?? null;
  }, [excelFiles, stagedFileName]);

  const crossFileDuplicateAnalysis = useMemo(() => {
    const incomingPayments = stagedPayload?.payments ?? [];
    if (incomingPayments.length === 0) {
      return {
        duplicateCount: 0,
        duplicateIndices: new Set<number>(),
        duplicateSamples: [] as Array<{
          index: number;
          row: SyncPaymentRawItem;
          matchedFiles: string[];
        }>,
        conflictingFileNames: [] as string[],
        uniqueRows: incomingPayments,
      };
    }

    // Bandingkan hanya terhadap data Payment dari FILE LAIN
    // (upload ulang dengan nama file sama menggunakan mode Rewrite sehingga bukan duplikat lintas file)
    const poolByFingerprint = new Map<
      string,
      { remaining: number; fileNames: Set<string> }
    >();
    for (const p of payments) {
      if (
        existingMatchingFile &&
        p.sourceFileId &&
        p.sourceFileId === existingMatchingFile.id
      ) {
        continue;
      }
      const fp = buildPaymentRowFingerprint({
        date: p.date,
        canvasserId: p.canvasserId,
        canvasserName: p.canvasserName,
        productId: p.productId,
        productName: p.productName,
        totalProduct: p.totalProduct,
        nominal: p.nominal,
      });
      const label = p.sourceFileName?.trim() || 'Data Existing';
      const existingEntry = poolByFingerprint.get(fp);
      if (existingEntry) {
        existingEntry.remaining += 1;
        existingEntry.fileNames.add(label);
      } else {
        poolByFingerprint.set(fp, {
          remaining: 1,
          fileNames: new Set([label]),
        });
      }
    }

    const duplicateIndices = new Set<number>();
    const duplicateSamples: Array<{
      index: number;
      row: SyncPaymentRawItem;
      matchedFiles: string[];
    }> = [];
    const conflictingFileSet = new Set<string>();
    const uniqueRows: SyncPaymentRawItem[] = [];

    incomingPayments.forEach((row, idx) => {
      const fp = buildPaymentRowFingerprint(row);
      const entry = poolByFingerprint.get(fp);
      if (entry && entry.remaining > 0) {
        entry.remaining -= 1;
        duplicateIndices.add(idx);
        const matchedFiles = Array.from(entry.fileNames);
        matchedFiles.forEach((f) => conflictingFileSet.add(f));
        if (duplicateSamples.length < 5) {
          duplicateSamples.push({ index: idx, row, matchedFiles });
        }
      } else {
        uniqueRows.push(row);
      }
    });

    return {
      duplicateCount: duplicateIndices.size,
      duplicateIndices,
      duplicateSamples,
      conflictingFileNames: Array.from(conflictingFileSet),
      uniqueRows,
    };
  }, [stagedPayload, payments, existingMatchingFile]);

  const effectivePaymentsToSync = useMemo(() => {
    const incoming = stagedPayload?.payments ?? [];
    if (
      skipCrossFileDuplicates &&
      crossFileDuplicateAnalysis.duplicateCount > 0
    ) {
      return crossFileDuplicateAnalysis.uniqueRows;
    }
    return incoming;
  }, [stagedPayload, skipCrossFileDuplicates, crossFileDuplicateAnalysis]);

  const effectiveTotalRowsToSync = useMemo(() => {
    if (!stagedPayload) return 0;
    return (
      stagedPayload.gudang.length +
      stagedPayload.canvasserItems.length +
      effectivePaymentsToSync.length +
      (stagedPayload.opnameItems?.length ?? 0)
    );
  }, [stagedPayload, effectivePaymentsToSync]);

  // Deteksi berapa banyak bukti payment berstatus "Menunggu Excel" yang akan otomatis match dengan file Excel ini
  const stagedAutoMatchPreview = useMemo(() => {
    if (
      effectivePaymentsToSync.length === 0 ||
      pendingUploads.length === 0
    ) {
      return {
        matchedUploads: [] as PaymentUploadRecord[],
        matchedRowCount: 0,
      };
    }

    const matchedUploads: PaymentUploadRecord[] = [];
    let matchedRowCount = 0;

    for (const u of pendingUploads) {
      const hits = effectivePaymentsToSync.filter((row) =>
        doesUploadMatchPaymentRow(u, row)
      );
      if (hits.length > 0) {
        matchedUploads.push(u);
        matchedRowCount += hits.length;
      }
    }

    return { matchedUploads, matchedRowCount };
  }, [effectivePaymentsToSync, pendingUploads]);

  const selectedFileRecord = useMemo(
    () => excelFiles.find((f) => f.id === selectedFileId) ?? null,
    [excelFiles, selectedFileId]
  );

  const editingExcelFilePayments = useMemo(() => {
    if (!editingExcelFile) return [];
    return payments.filter((p) => p.sourceFileId === editingExcelFile.id);
  }, [editingExcelFile, payments]);

  const resolvePrimaryTabForFile = (file: ExcelUploadFile): AdminTab => {
    if (
      file.paymentsCount > 0 ||
      /payment/i.test(file.detectedSheets) ||
      payments.some((p) => p.sourceFileId === file.id)
    ) {
      return 'payment';
    }
    if (file.gudangCount > 0) return 'gudang';
    if (file.canvasserItemsCount > 0) return 'canvasser';
    if (file.opnameCount > 0) return 'opname';
    return 'payment';
  };

  const handleViewExcelFileContent = (file: ExcelUploadFile) => {
    const target = resolvePrimaryTabForFile(file);
    if (target === 'payment') {
      setSelectedFileId(file.id);
    }
    setActiveTab(target);
  };

  const handleEditExcelFileContent = (file: ExcelUploadFile) => {
    const target = resolvePrimaryTabForFile(file);
    if (target === 'payment') {
      setEditingExcelFile(file);
      return;
    }
    setActiveTab(target);
    const tabLabel =
      target === 'gudang'
        ? 'Stok Gudang'
        : target === 'canvasser'
        ? 'SN Canvasser'
        : 'Rekap SO';
    showToast(
      `Dialihkan ke tab ${tabLabel}. Klik ikon Edit pada baris yang ingin diubah.`,
      'info'
    );
  };

  const handleDownloadExcelRootFile = (file: ExcelUploadFile) => {
    try {
      const res = exportExcelRootFile({
        file,
        payments,
        gudang: gudangSummary,
        canvasserProducts,
        opnames,
      });
      showToast(
        `File "${res.exportedFileName}" berhasil diunduh (${res.totalRows} baris • siap edit & upload ulang untuk rewrite).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengekspor file Excel.',
        'error'
      );
    }
  };

  const buildExcelFileMenuItems = (file: ExcelUploadFile): ActionMenuItem[] => [
    {
      id: 'edit',
      label: 'Edit Isi',
      icon: <Pencil className="h-3.5 w-3.5" />,
      variant: 'primary',
      onClick: () => handleEditExcelFileContent(file),
    },
    {
      id: 'view',
      label: 'Lihat Isi',
      icon: <Eye className="h-3.5 w-3.5" />,
      onClick: () => handleViewExcelFileContent(file),
    },
    {
      id: 'download',
      label: 'Download Excel',
      icon: <Download className="h-3.5 w-3.5" />,
      variant: 'success',
      onClick: () => handleDownloadExcelRootFile(file),
    },
    {
      id: 'rename',
      label: 'Rename File',
      icon: <FilePenLine className="h-3.5 w-3.5" />,
      onClick: () => setRenamingExcelFile(file),
    },
    {
      id: 'delete',
      label: 'Hapus File',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      variant: 'danger',
      dividerBefore: true,
      disabled: deleteExcelFileMutation.isPending,
      onClick: () =>
        void handleDeleteExcelFile(file.id, file.fileName, file.paymentsCount),
    },
  ];

  const buildPaymentRecapMenuItems = (
    group: AdminPaymentRecapGroup
  ): ActionMenuItem[] => {
    const items: ActionMenuItem[] = [];
    if (group.primaryResiRecord?.resiKey) {
      const receiptList =
        group.primaryResiRecord.receipts &&
        group.primaryResiRecord.receipts.length > 0
          ? group.primaryResiRecord.receipts
          : [
              {
                id: group.primaryResiRecord.id,
                resiFilename: group.primaryResiRecord.resiFilename || 'resi',
              },
            ];
      receiptList.forEach((rc, idx) => {
        items.push({
          id: `view-resi-${rc.id}`,
          label:
            receiptList.length > 1
              ? `Lihat Bukti #${idx + 1}`
              : 'Lihat Bukti Resi',
          icon: <Eye className="h-3.5 w-3.5" />,
          variant: 'success',
          onClick: () => {
            window.open(
              `/api/payments/resi/${encodeURIComponent(rc.id)}`,
              '_blank',
              'noopener,noreferrer'
            );
          },
        });
      });
    }

    if (group.isPreUpload && group.preUpload) {
      const targetUpload = group.preUpload;
      items.push({
        id: 'delete-preupload',
        label: 'Hapus Bukti Upload',
        icon: <Trash2 className="h-3.5 w-3.5" />,
        variant: 'danger',
        dividerBefore: items.length > 0,
        onClick: () => void handleDeletePreUpload(targetUpload),
      });
      return items;
    }

    if (group.records.length === 1) {
      const single = group.records[0];
      items.push({
        id: 'edit',
        label: 'Edit Data',
        icon: <Pencil className="h-3.5 w-3.5" />,
        variant: 'primary',
        onClick: () => {
          setEditingPaymentRow(single);
          setPaymentModalOpen(true);
        },
      });
    } else if (group.sourceFileId) {
      const matchedFile = excelFiles.find((f) => f.id === group.sourceFileId);
      if (matchedFile) {
        items.push({
          id: 'edit-file',
          label: 'Edit Isi File Excel',
          icon: <Pencil className="h-3.5 w-3.5" />,
          variant: 'primary',
          onClick: () => setEditingExcelFile(matchedFile),
        });
      }
    }

    items.push({
      id: 'delete',
      label:
        group.records.length > 1
          ? `Hapus (${group.records.length} Baris)`
          : 'Hapus Data',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      variant: 'danger',
      dividerBefore: items.length > 0,
      onClick: () => {
        if (group.records.length === 1) {
          const single = group.records[0];
          void handleDeletePaymentRow(
            single.id,
            `${single.canvasserName} (${single.date})`
          );
        } else {
          void handleDeletePaymentGroup(group);
        }
      },
    });

    return items;
  };

  const buildGudangMenuItems = (g: GudangItem): ActionMenuItem[] => [
    {
      id: 'edit',
      label: 'Edit SKU',
      icon: <Pencil className="h-3.5 w-3.5" />,
      variant: 'primary',
      onClick: () => {
        setEditingGudangItem(g);
        setGudangModalOpen(true);
      },
    },
    {
      id: 'delete',
      label: 'Hapus SKU',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      variant: 'danger',
      dividerBefore: true,
      onClick: () => void handleDeleteGudangRow(g),
    },
  ];

  const buildCanvasserMenuItems = (
    c: CanvasserProductGroup
  ): ActionMenuItem[] => [
    {
      id: 'edit-sn',
      label: 'Edit Daftar SN',
      icon: <Pencil className="h-3.5 w-3.5" />,
      variant: 'primary',
      onClick: () => setEditingCanvasserGroup(c),
    },
  ];

  const buildOpnameMenuItems = (rec: StockOpnameRecord): ActionMenuItem[] => [
    {
      id: 'edit',
      label: 'Edit Dokumen SO',
      icon: <Pencil className="h-3.5 w-3.5" />,
      variant: 'primary',
      onClick: () => setEditingOpname(rec),
    },
    {
      id: 'delete',
      label: 'Hapus SO',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      variant: 'danger',
      dividerBefore: true,
      onClick: () => void handleDeleteOpnameRow(rec),
    },
  ];

  const kpi = useMemo(() => {
    const totalPaymentRp = payments.reduce((sum, r) => sum + r.nominal, 0);
    const totalPaymentQty = payments.reduce((sum, r) => sum + r.totalProduct, 0);
    const uploadedCount = payments.filter(
      (r) => r.status === 'sudah_upload'
    ).length;
    const notUploadedCount = payments.length - uploadedCount;

    const totalGudangStok = gudangSummary.reduce((sum, g) => sum + g.stok, 0);
    const totalSn = canvasserProducts.reduce(
      (sum, g) => sum + g.items.length,
      0
    );
    const totalCanvasser = new Set(canvasserProducts.map((g) => g.canvasser))
      .size;
    const opnamePerluCek = opnames.filter(
      (o) => o.status === 'perlu_cek'
    ).length;

    return {
      totalPaymentRp,
      totalPaymentQty,
      uploadedCount,
      notUploadedCount,
      totalGudangStok,
      totalSn,
      totalCanvasser,
      opnamePerluCek,
    };
  }, [payments, gudangSummary, canvasserProducts, opnames]);

  const spvOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of payments) {
      if (p.spv) set.add(p.spv);
    }
    for (const u of pendingUploads) {
      if (u.spv) set.add(u.spv);
    }
    for (const e of employees) {
      if (e.spvName) set.add(e.spvName);
      if (e.position.toLowerCase().includes('supervisor') && e.fullName) {
        set.add(e.fullName);
      }
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [payments, pendingUploads, employees]);

  const canvasserOptions = useMemo(() => {
    const set = new Set<string>();
    for (const e of employees) {
      if (
        e.status === 'aktif' &&
        e.fullName &&
        !e.position.toLowerCase().includes('supervisor') &&
        !e.position.toLowerCase().includes('admin') &&
        !e.position.toLowerCase().includes('gudang')
      ) {
        set.add(e.fullName);
      }
    }
    for (const p of payments) {
      if (p.canvasserName) set.add(p.canvasserName);
    }
    for (const u of pendingUploads) {
      if (u.canvasserName) set.add(u.canvasserName);
    }
    for (const c of canvasserProducts) {
      if (c.canvasser) set.add(c.canvasser);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [employees, payments, pendingUploads, canvasserProducts]);

  const filteredPaymentRecaps = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const baseRecords = payments.filter((p) => {
      if (selectedFileId !== 'All' && p.sourceFileId !== selectedFileId) {
        return false;
      }
      if (paymentSpvFilter !== 'All' && p.spv !== paymentSpvFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.spv.toLowerCase().includes(q) ||
        (p.sourceFileName ?? '').toLowerCase().includes(q) ||
        p.canvasserName.toLowerCase().includes(q) ||
        p.canvasserId.toLowerCase().includes(q) ||
        p.senderName.toLowerCase().includes(q) ||
        p.kode.toLowerCase().includes(q) ||
        p.date.includes(q)
      );
    });

    const map = new Map<string, AdminPaymentRecapGroup>();
    for (const rec of baseRecords) {
      const canvPart = (rec.canvasserId || rec.canvasserName)
        .trim()
        .toLowerCase();
      const key = `${rec.date}::${canvPart}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          groupKey: key,
          date: rec.date,
          spv: rec.spv || '',
          canvasserId: rec.canvasserId || '',
          canvasserName: rec.canvasserName,
          sourceFileId: rec.sourceFileId ?? null,
          sourceFileName: rec.sourceFileName ?? '',
          records: [rec],
          totalNominal: rec.nominal,
          uploadedCount: rec.status === 'sudah_upload' ? 1 : 0,
          status: rec.status === 'sudah_upload' ? 'sudah_upload' : 'belum_upload',
          isPartialUpload: false,
          isPreUpload: false,
          preUpload: null,
          primaryResiRecord: rec.resiKey ? rec : null,
          senderName: rec.senderName || '',
          transferDate: rec.transferDate ?? null,
          firstRowNo: rec.rowNo ?? null,
        });
      } else {
        existing.records.push(rec);
        existing.totalNominal += rec.nominal;
        if (rec.status === 'sudah_upload') existing.uploadedCount++;
        if (!existing.spv && rec.spv) existing.spv = rec.spv;
        if (!existing.canvasserId && rec.canvasserId) {
          existing.canvasserId = rec.canvasserId;
        }
        if (!existing.primaryResiRecord && rec.resiKey) {
          existing.primaryResiRecord = rec;
        }
        if (!existing.senderName && rec.senderName) {
          existing.senderName = rec.senderName;
        }
        if (!existing.transferDate && rec.transferDate) {
          existing.transferDate = rec.transferDate;
        }
        if (
          rec.rowNo !== null &&
          rec.rowNo !== undefined &&
          (existing.firstRowNo === null || rec.rowNo < existing.firstRowNo)
        ) {
          existing.firstRowNo = rec.rowNo;
        }
      }
    }

    const groups: AdminPaymentRecapGroup[] = Array.from(map.values()).map((g) => {
      const allUploaded =
        g.records.length > 0 && g.uploadedCount === g.records.length;
      const isPartial =
        g.uploadedCount > 0 && g.uploadedCount < g.records.length;
      return {
        ...g,
        status: allUploaded
          ? ('sudah_upload' as const)
          : ('belum_upload' as const),
        isPartialUpload: isPartial,
      };
    });

    // Sertakan bukti upload mandiri (Menunggu Excel) saat tidak memfilter file Excel tertentu
    // Dikelompokkan per (Tanggal + Canvasser) agar multi-bukti muncul dalam 1 grup
    if (selectedFileId === 'All') {
      const preGroupMap = new Map<string, PaymentUploadRecord[]>();
      for (const u of pendingUploads) {
        if (paymentSpvFilter !== 'All' && u.spv !== paymentSpvFilter) {
          continue;
        }
        const canvPart = (u.canvasserId || u.canvasserName).trim().toLowerCase();
        const key = `${u.targetDate}::${canvPart}`;
        const list = preGroupMap.get(key);
        if (list) list.push(u);
        else preGroupMap.set(key, [u]);
      }

      for (const [preKey, list] of preGroupMap.entries()) {
        const sortedList = [...list].sort((a, b) =>
          `${a.createdAt ?? ''}-${a.id}`.localeCompare(
            `${b.createdAt ?? ''}-${b.id}`
          )
        );
        const first = sortedList[0];
        if (q) {
          const hit =
            first.spv.toLowerCase().includes(q) ||
            first.canvasserName.toLowerCase().includes(q) ||
            first.canvasserId.toLowerCase().includes(q) ||
            first.targetDate.includes(q) ||
            sortedList.some(
              (u) =>
                u.senderName.toLowerCase().includes(q) ||
                u.kode.toLowerCase().includes(q)
            ) ||
            'menunggu excel'.includes(q);
          if (!hit) continue;
        }
        const receipts = sortedList.map((u) => ({
          id: u.id,
          kode: u.kode,
          senderName: u.senderName,
          transferDate: u.transferDate || null,
          catatan: u.catatan,
          resiKey: u.resiKey,
          resiFilename: u.resiFilename,
          resiMimeType: u.resiMimeType,
          resiSize: u.resiSize,
          resiStorage: u.resiStorage,
          createdByName: u.createdByName,
          createdAt: u.createdAt,
          updatedAt: u.updatedAt,
        }));
        const uniqueSenders = Array.from(
          new Set(sortedList.map((u) => u.senderName.trim()).filter(Boolean))
        ).join(', ');
        const synthetic: PaymentRecord = {
          ...uploadToAdminSyntheticRecord(first),
          senderName: uniqueSenders || first.senderName,
          receipts,
        };
        groups.push({
          groupKey: `preupload::${preKey}`,
          date: first.targetDate,
          spv: sortedList.find((u) => u.spv)?.spv || '',
          canvasserId: sortedList.find((u) => u.canvasserId)?.canvasserId || '',
          canvasserName: first.canvasserName,
          sourceFileId: null,
          sourceFileName: '',
          records: [synthetic],
          totalNominal: 0,
          uploadedCount: 0,
          status: 'menunggu_excel',
          isPartialUpload: false,
          isPreUpload: true,
          preUpload: first,
          primaryResiRecord: synthetic,
          senderName: uniqueSenders || first.senderName,
          transferDate: first.transferDate,
          firstRowNo: null,
        });
      }
    }

    groups.sort((a, b) => {
      if (a.date !== b.date) return b.date.localeCompare(a.date);
      if (a.isPreUpload !== b.isPreUpload) return a.isPreUpload ? -1 : 1;
      const noA = a.firstRowNo ?? 999999;
      const noB = b.firstRowNo ?? 999999;
      if (noA !== noB) return noA - noB;
      return a.canvasserName.localeCompare(b.canvasserName);
    });

    if (paymentStatusFilter === 'All') return groups;
    return groups.filter((g) => g.status === paymentStatusFilter);
  }, [
    payments,
    pendingUploads,
    searchQuery,
    selectedFileId,
    paymentSpvFilter,
    paymentStatusFilter,
  ]);

  const filteredPayments = useMemo(
    () => filteredPaymentRecaps.flatMap((g) => g.records),
    [filteredPaymentRecaps]
  );

  const paymentRecapStats = useMemo(() => {
    let uploaded = 0;
    let notUploaded = 0;
    let waitingExcel = 0;
    for (const g of filteredPaymentRecaps) {
      if (g.status === 'sudah_upload') uploaded++;
      else if (g.status === 'menunggu_excel') waitingExcel++;
      else notUploaded++;
    }
    return {
      total: filteredPaymentRecaps.length,
      uploaded,
      notUploaded,
      waitingExcel,
    };
  }, [filteredPaymentRecaps]);

  const filteredGudang = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return gudangSummary;
    return gudangSummary.filter(
      (g) =>
        g.nama.toLowerCase().includes(q) ||
        g.provider.toLowerCase().includes(q) ||
        g.jenis.toLowerCase().includes(q)
    );
  }, [gudangSummary, searchQuery]);

  const filteredCanvasser = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return canvasserProducts;
    return canvasserProducts.filter(
      (c) =>
        c.canvasser.toLowerCase().includes(q) ||
        c.nama.toLowerCase().includes(q) ||
        c.provider.toLowerCase().includes(q)
    );
  }, [canvasserProducts, searchQuery]);

  const filteredOpnames = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return opnames;
    return opnames.filter(
      (o) =>
        o.kode.toLowerCase().includes(q) ||
        o.location.toLowerCase().includes(q) ||
        o.date.includes(q)
    );
  }, [opnames, searchQuery]);

  const filteredSyncLogs = useMemo(() => {
    const q = logSearchQuery.trim().toLowerCase();
    if (!q) return syncLogs;
    return syncLogs.filter(
      (log) =>
        log.fileName.toLowerCase().includes(q) ||
        log.detectedSheets.toLowerCase().includes(q) ||
        log.uploadedBy.toLowerCase().includes(q) ||
        (log.message ?? '').toLowerCase().includes(q) ||
        log.source.toLowerCase().includes(q)
    );
  }, [syncLogs, logSearchQuery]);

  const excelFilesPagination = usePagination(excelFiles);
  const syncLogsPagination = usePagination(filteredSyncLogs, {
    resetKey: logSearchQuery,
  });
  const paymentsPagination = usePagination(filteredPaymentRecaps, {
    resetKey: `${searchQuery}|${selectedFileId}|${paymentSpvFilter}|${paymentStatusFilter}`,
  });
  const gudangPagination = usePagination(filteredGudang, {
    resetKey: searchQuery,
  });
  const canvasserPagination = usePagination(filteredCanvasser, {
    resetKey: searchQuery,
  });
  const opnamesPagination = usePagination(filteredOpnames, {
    resetKey: searchQuery,
  });

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setParsingFile(true);
    setParsingFileName(file.name);
    setParseError(null);
    setStagedPayload(null);
    setStagedFileName('');
    setStagedFileSize(0);

    try {
      // Beri browser kesempatan merender indikator loading sebelum parsing sheet besar
      await new Promise<void>((resolve) => {
        if (typeof window !== 'undefined' && window.requestAnimationFrame) {
          window.requestAnimationFrame(() => setTimeout(resolve, 0));
        } else {
          setTimeout(resolve, 0);
        }
      });

      const payload = await parseExcelOrCsvFile(file, 'auto');
      const totalRows =
        payload.gudang.length +
        payload.canvasserItems.length +
        (payload.payments?.length ?? 0) +
        (payload.opnameItems?.length ?? 0);

      if (totalRows === 0) {
        const msg =
          'Tidak ada baris valid yang terbaca. Pastikan header kolom Excel sesuai template.';
        setParseError(msg);
        showToast(msg, 'warning');
        return;
      }

      setStagedPayload(payload);
      setStagedFileName(file.name);
      setStagedFileSize(file.size);
      setSkipCrossFileDuplicates(true);
      const catBadge =
        CATEGORY_BADGE_MAP[payload.detectedCategory ?? 'master']?.label ??
        'EXCEL';
      showToast(
        `File "${file.name}" dikenali sebagai ${catBadge} (${totalRows} baris siap ditinjau).`,
        'info'
      );
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.';
      setParseError(msg);
      showToast(msg, 'error');
    } finally {
      setParsingFile(false);
      setParsingFileName('');
    }
  };

  const handleCommitSync = async () => {
    if (!stagedPayload) return;

    if (effectiveTotalRowsToSync === 0) {
      showToast(
        'Tidak ada baris baru untuk disimpan karena semua baris sudah ada di file lain.',
        'warning'
      );
      return;
    }

    if (syncMode === 'replace') {
      const ok = await confirm({
        title: 'Gunakan Mode REPLACE?',
        description:
          'Mode REPLACE akan mengganti data lama yang tidak tercantum di file Excel terbaru.',
        details:
          'Tenang, file resi yang sudah diupload pada baris transaksi yang cocok tetap aman dan tidak akan terhapus.',
        confirmLabel: 'Ya, Timpa Data',
        cancelLabel: 'Batal',
        variant: 'warning',
      });
      if (!ok) return;
    }

    const skippedDuplicates =
      skipCrossFileDuplicates && crossFileDuplicateAnalysis.duplicateCount > 0
        ? crossFileDuplicateAnalysis.duplicateCount
        : 0;

    setSubmitting(true);
    try {
      const res = await fetch('/api/sync/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...stagedPayload,
          payments: effectivePaymentsToSync,
          mode: syncMode,
          fileName: stagedFileName,
          fileSize: stagedFileSize,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Gagal menyimpan data Excel.');

      const baseMsg = json.message || 'Data berhasil diperbarui!';
      showToast(
        skippedDuplicates > 0
          ? `${baseMsg} (${skippedDuplicates} baris duplikat lintas file dilewati).`
          : baseMsg,
        'success'
      );
      setStagedPayload(null);
      setStagedFileName('');
      setStagedFileSize(0);
      setParseError(null);

      // Refresh semua modul secara otomatis
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['payments'] }),
        queryClient.invalidateQueries({ queryKey: ['stock-dataset'] }),
        queryClient.invalidateQueries({ queryKey: ['stock-opnames'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-excel-files'] }),
        queryClient.invalidateQueries({ queryKey: ['admin-sync-logs'] }),
      ]);
      if (json.rootFile?.id) {
        setSelectedFileId(json.rootFile.id);
      }
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Terjadi kesalahan saat sync.',
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePreUpload = async (upload: PaymentUploadRecord) => {
    const ok = await confirm({
      title: 'Hapus Bukti Payment (Menunggu Excel)?',
      description: `Bukti payment milik "${upload.canvasserName}" untuk tanggal ${upload.targetDate} (Pengirim: ${upload.senderName}) akan dihapus permanen.`,
      details:
        'File bukti yang belum match dengan data Excel akan dihapus dari database & Object Storage.',
      confirmLabel: 'Ya, Hapus Bukti',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deletePaymentUploadMutation.mutateAsync(upload.id);
      showToast(
        `Bukti upload ${upload.canvasserName} (${upload.targetDate}) dihapus.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus bukti upload payment.',
        'error'
      );
    }
  };

  const handleDeletePaymentRow = async (id: string, label: string) => {
    const ok = await confirm({
      title: 'Hapus Baris Payment?',
      description: `Baris payment "${label}" akan dihapus permanen dari daftar transaksi.`,
      details:
        'Jika transaksi ini sudah memiliki bukti resi, file resi terkait juga akan ikut dibersihkan.',
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deletePaymentMutation.mutateAsync(id);
      await queryClient.invalidateQueries({ queryKey: ['admin-excel-files'] });
      showToast(`Baris payment ${label} dihapus.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus payment.',
        'error'
      );
    }
  };

  const handleDeletePaymentGroup = async (group: AdminPaymentRecapGroup) => {
    const ok = await confirm({
      title: 'Hapus Rekap Payment Tanggal Ini?',
      description: `Seluruh ${group.records.length} baris payment milik "${group.canvasserName}" pada tanggal ${group.date} (total ${formatRupiah(group.totalNominal)}) akan dihapus permanen.`,
      details:
        'Jika transaksi ini sudah memiliki bukti resi, file resi terkait juga akan ikut dibersihkan.',
      confirmLabel: 'Ya, Hapus Semua',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await Promise.all(
        group.records.map((r) => deletePaymentMutation.mutateAsync(r.id))
      );
      await queryClient.invalidateQueries({ queryKey: ['admin-excel-files'] });
      showToast(
        `Rekap payment ${group.canvasserName} (${group.date}) dihapus.`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus data payment.',
        'error'
      );
    }
  };

  const handleDeleteExcelFile = async (
    id: string,
    fileName: string,
    paymentsCount: number
  ) => {
    const ok = await confirm({
      title: 'Hapus File Excel & Semua Datanya?',
      description: `File "${fileName}" beserta seluruh ${paymentsCount} data payment di dalamnya akan dihapus permanen.`,
      details:
        'Data transaksi dan file resi yang berasal dari file Excel ini akan langsung hilang dari menu Payment & Admin.',
      confirmLabel: 'Ya, Hapus Permanen',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      const res = await deleteExcelFileMutation.mutateAsync(id);
      if (selectedFileId === id) {
        setSelectedFileId('All');
      }
      showToast(res.message, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus file Excel.',
        'error'
      );
    }
  };

  const handleDeleteGudangRow = async (item: GudangItem) => {
    const ok = await confirm({
      title: 'Hapus SKU Stok Gudang?',
      description: `SKU "${item.nama}" (stok: ${formatNumber(item.stok)}) akan dihapus dari daftar Stok Gudang.`,
      details:
        'Jika produk ini masih memiliki data SN di Canvasser, data SN Canvasser tetap aman dan tidak ikut terhapus.',
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      const res = await deleteGudangMutation.mutateAsync({
        id: item.id,
        nama: item.nama,
      });
      showToast(res.message || `SKU "${item.nama}" dihapus.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus SKU stok gudang.',
        'error'
      );
    }
  };

  const handleDeleteOpnameRow = async (rec: StockOpnameRecord) => {
    const ok = await confirm({
      title: 'Hapus Dokumen Stock Opname?',
      description: `Dokumen "${rec.kode}" (${rec.location} • ${rec.date}) beserta ${rec.items.length} item di dalamnya akan dihapus permanen.`,
      confirmLabel: 'Ya, Hapus',
      cancelLabel: 'Batal',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteOpnameMutation.mutateAsync(rec.id);
      showToast(`Dokumen SO ${rec.kode} berhasil dihapus.`, 'success');
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menghapus dokumen SO.',
        'error'
      );
    }
  };

  if (!authLoading && !isAdmin) {
    return (
      <AppShell
        title="Admin Data Center"
        subtitle="Halaman khusus administrator untuk pengelolaan sumber data master"
      >
        <div className="surface-card mx-auto max-w-lg p-8 text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-900/40 dark:text-rose-300">
            <Lock className="h-6 w-6" />
          </div>
          <h3 className="text-lg font-bold text-[var(--text-primary)]">
            Akses Khusus Admin
          </h3>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            Akun Anda saat ini login sebagai{' '}
            <strong>{authStatus?.user?.role ?? 'guest'}</strong>. Hanya akun
            dengan role <strong>admin</strong> yang dapat mengakses pusat upload
            Excel dan manajemen sumber data.
          </p>
          <Link
            href="/"
            className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white"
          >
            Kembali ke Beranda
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell
      title="Admin Data Center"
      subtitle="Sumber data detail terpusat — upload Excel per tab atau multi-sheet, otomatis ter-update ke Payment, Stok Gudang, Canvasser & Rekap SO"
    >
      {/* Top Admin Status & Quick Export/Template Bar */}
      <section className="mb-4 flex flex-col gap-2.5 rounded-2xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3.5 py-3 text-xs md:mb-5 md:flex-row md:flex-wrap md:items-center md:justify-between md:px-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-1 font-semibold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
            <ShieldCheck className="h-3.5 w-3.5" />
            Khusus Admin
          </span>
          <span className="truncate text-[11px] text-[var(--text-secondary)] md:text-xs">
            {authStatus?.user?.email
              ? `${authStatus.user.name} (${authStatus.user.email})`
              : 'Mode Dev / Bridge'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <button
            type="button"
            onClick={downloadPaymentExcelTemplate}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] sm:px-3 sm:py-1.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
            <span className="truncate">Template Pay</span>
          </button>
          <button
            type="button"
            onClick={() => {
              downloadEmployeeExcelTemplate();
              showToast(
                'Template "template-database-karyawan-ppu.xlsx" berhasil diunduh.',
                'success'
              );
            }}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] sm:px-3 sm:py-1.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-indigo-600" />
            <span className="truncate">Template Karyawan</span>
          </button>
          <button
            type="button"
            onClick={downloadExcelTemplate}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-2.5 py-2 font-semibold text-[var(--text-primary)] transition hover:border-[var(--brand-primary)] sm:px-3 sm:py-1.5"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-[var(--brand-primary)]" />
            <span className="truncate">Template Master</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportAllDataToExcel({
                payments,
                gudang: gudangSummary,
                canvasserProducts,
                opnames,
              })
            }
            className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3 py-2 font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] sm:col-span-1 sm:py-1.5"
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" />
            <span>Export Semua Data (.xlsx)</span>
          </button>
        </div>
      </section>

      {/* KPI Summary Cards (2x2 compact di mobile, 4 kolom di desktop) */}
      <section className="mb-4 grid grid-cols-2 gap-2.5 md:mb-6 md:gap-4 lg:grid-cols-4">
        <button
          type="button"
          onClick={() => setActiveTab('payment')}
          className={cn(
            'surface-card p-3 text-left transition hover:border-[var(--brand-primary)] md:p-4',
            activeTab === 'payment' && 'ring-2 ring-[var(--brand-primary)]/40'
          )}
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Data Payment</span>
            <ReceiptText className="h-3.5 w-3.5 text-[var(--brand-primary)] md:h-4 md:w-4" />
          </div>
          <p className="mt-1 truncate text-base font-bold text-[var(--text-primary)] md:mt-1.5 md:text-lg">
            {formatRupiah(kpi.totalPaymentRp)}
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            {payments.length} baris •{' '}
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">
              {kpi.uploadedCount} Sudah
            </span>{' '}
            / {kpi.notUploadedCount} Belum
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('gudang')}
          className={cn(
            'surface-card p-3 text-left transition hover:border-[var(--brand-primary)] md:p-4',
            activeTab === 'gudang' && 'ring-2 ring-[var(--brand-primary)]/40'
          )}
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Stok Gudang</span>
            <Warehouse className="h-3.5 w-3.5 text-blue-600 md:h-4 md:w-4" />
          </div>
          <p className="mt-1 text-base font-bold text-[var(--text-primary)] md:mt-1.5 md:text-lg">
            {formatNumber(kpi.totalGudangStok)} pcs
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            {gudangSummary.length} SKU produk
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('canvasser')}
          className={cn(
            'surface-card p-3 text-left transition hover:border-[var(--brand-primary)] md:p-4',
            activeTab === 'canvasser' && 'ring-2 ring-[var(--brand-primary)]/40'
          )}
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>SN Canvasser</span>
            <Users className="h-3.5 w-3.5 text-emerald-600 md:h-4 md:w-4" />
          </div>
          <p className="mt-1 text-base font-bold text-[var(--text-primary)] md:mt-1.5 md:text-lg">
            {formatNumber(kpi.totalSn)} SN
          </p>
          <p className="mt-0.5 text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            {kpi.totalCanvasser} canvasser aktif
          </p>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('opname')}
          className={cn(
            'surface-card p-3 text-left transition hover:border-[var(--brand-primary)] md:p-4',
            activeTab === 'opname' && 'ring-2 ring-[var(--brand-primary)]/40'
          )}
        >
          <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] md:text-xs">
            <span>Rekap SO</span>
            <ClipboardList className="h-3.5 w-3.5 text-amber-600 md:h-4 md:w-4" />
          </div>
          <p className="mt-1 text-base font-bold text-[var(--text-primary)] md:mt-1.5 md:text-lg">
            {opnames.length} Dokumen
          </p>
          <p className="mt-0.5 truncate text-[10px] text-[var(--text-muted)] md:mt-1 md:text-[11px]">
            {kpi.opnamePerluCek > 0
              ? `${kpi.opnamePerluCek} perlu cek selisih`
              : 'Semua valid'}
          </p>
        </button>
      </section>

      {/* Navigation Tabs (horizontal scrollable di mobile, wrap di desktop) */}
      <div className="-mx-4 mb-4 flex gap-2 overflow-x-auto px-4 pb-1.5 md:mx-0 md:mb-5 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
        {TAB_CONFIG.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl border px-3 py-2 text-xs font-semibold transition md:gap-2 md:px-3.5',
                active
                  ? 'border-[var(--brand-primary)] bg-[var(--brand-primary)] text-white shadow-xs'
                  : 'border-[var(--border-color)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--brand-primary)] hover:text-[var(--text-primary)]'
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
              {tab.id === 'logs' && excelFiles.length > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]'
                  )}
                >
                  {excelFiles.length}
                </span>
              )}
              {tab.id === 'employees' && employees.length > 0 && (
                <span
                  className={cn(
                    'rounded-full px-1.5 py-0.5 text-[10px] font-bold',
                    active
                      ? 'bg-white/20 text-white'
                      : 'bg-[var(--brand-primary)]/10 text-[var(--brand-primary)]'
                  )}
                >
                  {employees.length}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Upload Excel Panel — HANYA tampil di tab File Excel Root */}
      {activeTab === 'logs' && (
        <section className="surface-card mb-5 p-4 md:mb-6 md:p-5">
          <div className="mb-3 flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Upload File Excel Root (Deteksi Nama File &amp; Header Cerdas)
              </h3>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Upload file Excel di sini sebagai sumber root. Upload ulang dengan nama file sama otomatis <strong>rewrite</strong>; hapus file akan menghapus datanya.
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[10px] md:text-[11px]">
                <span className="rounded-lg border border-indigo-200 bg-indigo-50/70 px-2 py-0.5 font-mono font-semibold text-indigo-700 dark:border-indigo-900 dark:bg-indigo-950/40 dark:text-indigo-300">
                  pay-08.12.26.xlsx → Payment
                </span>
                <span className="rounded-lg border border-amber-200 bg-amber-50/70 px-2 py-0.5 font-mono font-semibold text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                  so-12.12.26.xlsx → Rekap SO
                </span>
                <span className="rounded-lg border border-blue-200 bg-blue-50/70 px-2 py-0.5 font-mono font-semibold text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300">
                  stok-12.12.26.xlsx → Stok
                </span>
              </div>
            </div>

            {/* Mode Sync Selector */}
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] p-1 text-xs md:flex md:shrink-0 md:items-center md:gap-2">
              <button
                type="button"
                onClick={() => setSyncMode('upsert')}
                className={cn(
                  'rounded-lg px-2.5 py-1.5 font-semibold transition md:py-1',
                  syncMode === 'upsert'
                    ? 'bg-[var(--brand-primary)] text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
                title="Update baris yang cocok & tambah baris baru"
              >
                Upsert (Aman)
              </button>
              <button
                type="button"
                onClick={() => setSyncMode('replace')}
                className={cn(
                  'rounded-lg px-2.5 py-1.5 font-semibold transition md:py-1',
                  syncMode === 'replace'
                    ? 'bg-amber-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                )}
                title="Sinkron penuh sesuai Excel terbaru"
              >
                Replace Penuh
              </button>
            </div>
          </div>

          <label
            className={cn(
              'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed bg-[var(--bg-page)] px-4 py-6 text-center transition md:px-6 md:py-7',
              parsingFile || submitting
                ? 'cursor-wait border-[var(--brand-primary)]/60 opacity-85'
                : 'cursor-pointer border-[var(--border-color)] hover:border-[var(--brand-primary)]'
            )}
          >
            {parsingFile ? (
              <Loader2 className="mb-2 h-8 w-8 animate-spin text-[var(--brand-primary)]" />
            ) : (
              <UploadCloud className="mb-2 h-8 w-8 text-[var(--brand-primary)]" />
            )}
            <span className="break-all text-xs font-semibold text-[var(--text-primary)] sm:text-sm">
              {parsingFile
                ? `Membaca & memvalidasi file "${parsingFileName}"...`
                : stagedFileName
                ? `File terpilih: ${stagedFileName} (klik untuk ganti)`
                : 'Klik untuk pilih file Excel (.xlsx / .xls / .csv)'}
            </span>
            <span className="mt-1 text-[11px] text-[var(--text-muted)] md:text-xs">
              {parsingFile
                ? 'Mohon tunggu sebentar, sedang memproses sheet Excel...'
                : 'Deteksi otomatis prefix (pay- / so- / stok-) & header kolom'}
            </span>
            <input
              type="file"
              accept=".xlsx,.xls,.csv"
              disabled={parsingFile || submitting}
              onChange={handleFileSelect}
              className="hidden"
            />
          </label>

          {parseError && (
            <div className="mt-3 flex items-start justify-between gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800 dark:border-rose-900/70 dark:bg-rose-950/40 dark:text-rose-200">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                <div>
                  <p className="font-semibold">Gagal Membaca File Excel</p>
                  <p className="mt-0.5 text-[11px] opacity-90">{parseError}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setParseError(null)}
                className="rounded-lg p-1 text-rose-600 hover:bg-rose-100 dark:text-rose-300 dark:hover:bg-rose-900/50"
                aria-label="Tutup pesan error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Staging Preview & Validation Box */}
          {stagedPayload && (
            <div className="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50/50 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  <span className="text-xs font-bold text-[var(--text-primary)]">
                    Preview Import Siap Disimpan ({stagedFileName})
                  </span>
                  <span
                    className={cn(
                      'rounded-full px-2.5 py-0.5 text-[10px] font-bold',
                      CATEGORY_BADGE_MAP[
                        stagedPayload.detectedCategory ?? 'master'
                      ]?.cls ?? 'bg-slate-100 text-slate-700'
                    )}
                  >
                    {CATEGORY_BADGE_MAP[
                      stagedPayload.detectedCategory ?? 'master'
                    ]?.label ?? 'EXCEL'}
                  </span>
                  {stagedPayload.detectionReason && (
                    <span className="rounded-full bg-[var(--bg-surface)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-secondary)]">
                      {stagedPayload.detectionReason}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setStagedPayload(null);
                    setStagedFileName('');
                    setStagedFileSize(0);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-[var(--text-secondary)] hover:bg-rose-50 hover:text-rose-600"
                >
                  <X className="h-3.5 w-3.5" />
                  Batal
                </button>
              </div>

              {stagedPayload.detectedSheets &&
                stagedPayload.detectedSheets.length > 0 && (
                  <p className="mt-1.5 text-[11px] text-[var(--text-secondary)]">
                    Sheet terdeteksi:{' '}
                    <strong>{stagedPayload.detectedSheets.join(', ')}</strong>
                  </p>
                )}

              {existingMatchingFile && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2.5 text-[11px] text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                  <RefreshCw className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                  <div>
                    <p className="font-bold">
                      Nama file sama terdeteksi ({existingMatchingFile.fileName}) — Mode REWRITE Otomatis
                    </p>
                    <p className="mt-0.5 opacity-90">
                      Menyimpan akan <strong>menimpa (rewrite)</strong> seluruh
                      data dari file ini sesuai isi Excel terbaru (bukti resi
                      yang sudah ter-upload pada baris yang cocok tetap aman,
                      dan data dari file Excel lain tidak terganggu).
                    </p>
                  </div>
                </div>
              )}

              {stagedAutoMatchPreview.matchedUploads.length > 0 && (
                <div className="mt-3 flex items-start gap-2 rounded-xl border border-sky-300 bg-sky-50 px-3 py-2.5 text-[11px] text-sky-900 dark:border-sky-800 dark:bg-sky-950/50 dark:text-sky-200">
                  <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                  <div className="min-w-0">
                    <p className="font-bold">
                      {stagedAutoMatchPreview.matchedUploads.length} Bukti
                      Payment (Menunggu Excel) Siap Otomatis Match!
                    </p>
                    <p className="mt-0.5 opacity-90">
                      Menyimpan file Excel ini akan otomatis mencocokkan &amp;
                      menempelkan bukti resi ke{' '}
                      <strong>
                        {stagedAutoMatchPreview.matchedRowCount} baris produk
                      </strong>{' '}
                      (
                      {stagedAutoMatchPreview.matchedUploads
                        .slice(0, 3)
                        .map((u) => `${u.canvasserName} · ${u.targetDate}`)
                        .join(', ')}
                      {stagedAutoMatchPreview.matchedUploads.length > 3
                        ? `, +${stagedAutoMatchPreview.matchedUploads.length - 3} lainnya`
                        : ''}
                      ).
                    </p>
                  </div>
                </div>
              )}

              {crossFileDuplicateAnalysis.duplicateCount > 0 && (
                <div className="mt-3 rounded-xl border border-orange-300 bg-orange-50 px-3 py-2.5 text-[11px] text-orange-950 dark:border-orange-800/80 dark:bg-orange-950/40 dark:text-orange-200">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-orange-600 dark:text-orange-400" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">
                        Ditemukan {crossFileDuplicateAnalysis.duplicateCount} baris Payment yang sama dengan file lain
                        {crossFileDuplicateAnalysis.conflictingFileNames.length > 0 && (
                          <>
                            {' '}
                            (
                            {crossFileDuplicateAnalysis.conflictingFileNames
                              .slice(0, 3)
                              .join(', ')}
                            {crossFileDuplicateAnalysis.conflictingFileNames.length > 3
                              ? `, +${crossFileDuplicateAnalysis.conflictingFileNames.length - 3} file lainnya`
                              : ''}
                            )
                          </>
                        )}
                      </p>
                      <p className="mt-0.5 opacity-90">
                        Karena nama file berbeda, menyimpan semua baris sekaligus akan membuat transaksi tersebut terduplikasi.
                      </p>

                      <label className="mt-2 flex cursor-pointer items-center gap-2 font-semibold text-orange-950 dark:text-orange-100">
                        <input
                          type="checkbox"
                          checked={skipCrossFileDuplicates}
                          onChange={(e) =>
                            setSkipCrossFileDuplicates(e.target.checked)
                          }
                          className="h-3.5 w-3.5 rounded border-orange-400 text-orange-600 focus:ring-orange-500"
                        />
                        <span>
                          Lewati otomatis {crossFileDuplicateAnalysis.duplicateCount} baris duplikat (simpan hanya{' '}
                          {crossFileDuplicateAnalysis.uniqueRows.length} baris baru)
                        </span>
                      </label>

                      {crossFileDuplicateAnalysis.duplicateSamples.length > 0 && (
                        <ul className="mt-2 space-y-0.5 border-t border-orange-200/80 pt-1.5 text-[10px] opacity-90 dark:border-orange-800/60">
                          {crossFileDuplicateAnalysis.duplicateSamples.map(
                            ({ index, row, matchedFiles }) => (
                              <li key={index} className="truncate">
                                • Baris #{row.rowNo ?? index + 1}:{' '}
                                <strong>{row.canvasserName}</strong> —{' '}
                                {row.productName || '-'} ({formatRupiah(row.nominal)}) · sudah ada di{' '}
                                <span className="font-mono">
                                  {matchedFiles.slice(0, 2).join(', ')}
                                </span>
                              </li>
                            )
                          )}
                          {crossFileDuplicateAnalysis.duplicateCount >
                            crossFileDuplicateAnalysis.duplicateSamples.length && (
                            <li className="italic opacity-80">
                              +
                              {crossFileDuplicateAnalysis.duplicateCount -
                                crossFileDuplicateAnalysis.duplicateSamples.length}{' '}
                              baris duplikat lainnya
                            </li>
                          )}
                        </ul>
                      )}

                      {skipCrossFileDuplicates && effectiveTotalRowsToSync === 0 && (
                        <p className="mt-2 rounded-lg bg-orange-100/90 px-2.5 py-1.5 font-semibold text-orange-950 dark:bg-orange-900/40 dark:text-orange-100">
                          Semua baris pada file ini sudah ada di file lain. Hapus centang di atas jika tetap ingin menyimpan ulang, atau pilih file lain.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}

              <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl bg-[var(--bg-surface)] p-2.5 text-center">
                  <p className="text-base font-bold text-[var(--brand-primary)]">
                    {effectivePaymentsToSync.length}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Baris Payment
                    {skipCrossFileDuplicates &&
                    crossFileDuplicateAnalysis.duplicateCount > 0
                      ? ` (-${crossFileDuplicateAnalysis.duplicateCount} dup)`
                      : ''}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface)] p-2.5 text-center">
                  <p className="text-base font-bold text-blue-600">
                    {stagedPayload.gudang.length}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Produk Gudang
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface)] p-2.5 text-center">
                  <p className="text-base font-bold text-emerald-600">
                    {stagedPayload.canvasserItems.length}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    SN Canvasser
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--bg-surface)] p-2.5 text-center">
                  <p className="text-base font-bold text-amber-600">
                    {stagedPayload.opnameItems?.length ?? 0}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Baris Rekap SO
                  </p>
                </div>
              </div>

              {stagedPayload.warnings && stagedPayload.warnings.length > 0 && (
                <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Catatan Validasi:
                  </div>
                  <ul className="mt-1 list-disc pl-5">
                    {stagedPayload.warnings.map((w, idx) => (
                      <li key={idx}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Preview Data khusus Payment (Cards di Mobile, Table di Desktop) */}
              {stagedPayload.payments && stagedPayload.payments.length > 0 && (
                <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)]">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-color)] px-3 py-2 text-[11px]">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Preview Payment ({effectivePaymentsToSync.length} baris akan disimpan
                      {skipCrossFileDuplicates &&
                      crossFileDuplicateAnalysis.duplicateCount > 0
                        ? ` dari ${stagedPayload.payments.length}`
                        : ''}
                      )
                    </span>
                    <span className="font-semibold text-[var(--brand-primary)]">
                      Total:{' '}
                      {formatRupiah(
                        effectivePaymentsToSync.reduce(
                          (s, r) => s + r.nominal,
                          0
                        )
                      )}
                    </span>
                  </div>

                  {/* Mobile Preview List */}
                  <div className="divide-y divide-[var(--border-color)] md:hidden">
                    {stagedPayload.payments.slice(0, 5).map((row, idx) => {
                      const isDup =
                        crossFileDuplicateAnalysis.duplicateIndices.has(idx);
                      const isSkipped = isDup && skipCrossFileDuplicates;
                      return (
                        <div
                          key={idx}
                          className={cn(
                            'space-y-1 p-3 text-xs',
                            isSkipped && 'bg-orange-50/50 opacity-60 dark:bg-orange-950/20'
                          )}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="flex items-center gap-1.5 truncate font-bold text-[var(--text-primary)]">
                                <span className={cn(isSkipped && 'line-through')}>
                                  #{row.rowNo ?? idx + 1} {row.canvasserName}
                                </span>
                                {isDup && (
                                  <span className="shrink-0 rounded-full bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold text-orange-800 dark:bg-orange-900/60 dark:text-orange-200">
                                    {isSkipped ? 'Dilewati' : 'Duplikat'}
                                  </span>
                                )}
                              </p>
                              <p className="truncate font-mono text-[10px] text-[var(--text-muted)]">
                                {row.canvasserId || '-'} • {row.date}
                                {row.spv ? ` • SPV: ${row.spv}` : ''}
                              </p>
                            </div>
                            <span
                              className={cn(
                                'shrink-0 font-bold text-emerald-700 dark:text-emerald-400',
                                isSkipped && 'line-through'
                              )}
                            >
                              {formatRupiah(row.nominal)}
                            </span>
                          </div>
                          <p className="truncate text-[11px] text-[var(--text-secondary)]">
                            {row.productName || '-'} ({formatNumber(row.totalProduct)} pcs)
                          </p>
                        </div>
                      );
                    })}
                    {stagedPayload.payments.length > 5 && (
                      <p className="px-3 py-2 text-center text-[11px] text-[var(--text-muted)]">
                        +{stagedPayload.payments.length - 5} baris lainnya siap ditinjau
                      </p>
                    )}
                  </div>

                  {/* Desktop Preview Table */}
                  <div className="hidden overflow-x-auto md:block">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/70 text-[10px] uppercase text-[var(--text-secondary)]">
                          <th className="px-3 py-2">Nomor</th>
                          <th className="px-3 py-2">Last Update</th>
                          <th className="px-3 py-2">SPV</th>
                          <th className="px-3 py-2">Canvasser ID</th>
                          <th className="px-3 py-2">Canvasser Name</th>
                          <th className="px-3 py-2">Product ID</th>
                          <th className="px-3 py-2">Product Name</th>
                          <th className="px-3 py-2 text-right">Total Product</th>
                          <th className="px-3 py-2 text-right">Total Payment</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-color)]">
                        {stagedPayload.payments.slice(0, 10).map((row, idx) => {
                          const isDup =
                            crossFileDuplicateAnalysis.duplicateIndices.has(idx);
                          const isSkipped = isDup && skipCrossFileDuplicates;
                          return (
                            <tr
                              key={idx}
                              className={cn(
                                isSkipped &&
                                  'bg-orange-50/50 text-[var(--text-muted)] opacity-65 dark:bg-orange-950/20'
                              )}
                            >
                              <td className="px-3 py-1.5 text-[var(--text-muted)]">
                                <span className={cn(isSkipped && 'line-through')}>
                                  {row.rowNo ?? idx + 1}
                                </span>
                                {isDup && (
                                  <span className="ml-1.5 rounded-full bg-orange-100 px-1.5 py-0.5 text-[9px] font-bold text-orange-800 dark:bg-orange-900/60 dark:text-orange-200">
                                    {isSkipped ? 'Dilewati' : 'Dup'}
                                  </span>
                                )}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px]">
                                {row.date}
                              </td>
                              <td className="px-3 py-1.5 font-medium text-[var(--text-secondary)]">
                                {row.spv || '-'}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-[var(--brand-primary)]">
                                {row.canvasserId || '-'}
                              </td>
                              <td
                                className={cn(
                                  'px-3 py-1.5 font-medium',
                                  isSkipped && 'line-through'
                                )}
                              >
                                {row.canvasserName}
                              </td>
                              <td className="px-3 py-1.5 font-mono text-[11px] text-[var(--text-secondary)]">
                                {row.productId || '-'}
                              </td>
                              <td className="px-3 py-1.5">
                                {row.productName || '-'}
                              </td>
                              <td className="px-3 py-1.5 text-right font-semibold">
                                {formatNumber(row.totalProduct)}
                              </td>
                              <td
                                className={cn(
                                  'px-3 py-1.5 text-right font-semibold text-emerald-700 dark:text-emerald-400',
                                  isSkipped && 'line-through'
                                )}
                              >
                                {formatRupiah(row.nominal)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting || effectiveTotalRowsToSync === 0}
                  onClick={handleCommitSync}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--brand-primary)] px-5 py-2.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[var(--brand-primary-dark)] disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                >
                  <UploadCloud className="h-4 w-4" />
                  <span>
                    {submitting
                      ? 'Menyimpan & Menyinkronkan...'
                      : existingMatchingFile
                      ? 'Timpa (Rewrite) File & Update Database'
                      : 'Simpan File & Update ke Database'}
                  </span>
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {/* Search & Filter Toolbar for Live Data Tables (Mobile-friendly stack, Desktop inline) */}
      {activeTab !== 'logs' &&
        activeTab !== 'users' &&
        activeTab !== 'employees' && (
        <div className="mb-4 flex flex-col gap-2.5 md:flex-row md:flex-wrap md:items-center md:justify-between md:gap-3">
          <div className="relative w-full md:max-w-md md:flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                activeTab === 'payment'
                  ? 'Cari SPV, Canvasser ID, Nama Canvasser, Pengirim, Tanggal...'
                  : 'Cari SPV, Canvasser ID, Nama, Produk, Lokasi...'
              }
              className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] py-2.5 pl-9 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] md:py-2"
            />
          </div>

          {(activeTab === 'payment' || activeTab === 'all') && (
            <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
              {excelFiles.length > 0 && (
                <select
                  value={selectedFileId}
                  onChange={(e) => setSelectedFileId(e.target.value)}
                  className="col-span-2 w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] md:col-span-1 md:w-auto md:max-w-[220px]"
                >
                  <option value="All">Semua File Excel</option>
                  {excelFiles.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.fileName} ({f.paymentsCount})
                    </option>
                  ))}
                </select>
              )}

              <select
                value={paymentSpvFilter}
                onChange={(e) => setPaymentSpvFilter(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] md:w-auto"
              >
                <option value="All">Semua SPV</option>
                {spvOptions.map((spv) => (
                  <option key={spv} value={spv}>
                    {spv}
                  </option>
                ))}
              </select>

              <select
                value={paymentStatusFilter}
                onChange={(e) =>
                  setPaymentStatusFilter(
                    e.target.value as
                      | 'All'
                      | 'belum_upload'
                      | 'sudah_upload'
                      | 'menunggu_excel'
                  )
                }
                className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] md:w-auto"
              >
                <option value="All">Semua Status</option>
                <option value="belum_upload">Belum Upload</option>
                <option value="sudah_upload">Sudah Upload</option>
                <option value="menunggu_excel">Menunggu Excel</option>
              </select>
            </div>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] md:w-auto md:py-2"
          >
            <UploadCloud className="h-3.5 w-3.5" />
            <span>Upload di File Excel Root</span>
          </button>
        </div>
      )}

      {/* ============================================================
          TAB: PAYMENT (atau tampil juga di tab ALL)
         ============================================================ */}
      {(activeTab === 'payment' || activeTab === 'all') && (
        <section className="surface-card mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Rekap Bukti Payment Canvasser ({paymentRecapStats.total})
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {selectedFileRecord
                  ? `File "${selectedFileRecord.fileName}" • `
                  : ''}
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  {paymentRecapStats.uploaded} Sudah Upload
                </span>{' '}
                •{' '}
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  {paymentRecapStats.notUploaded} Belum Upload
                </span>
                {paymentRecapStats.waitingExcel > 0 && (
                  <>
                    {' '}
                    •{' '}
                    <span className="font-semibold text-sky-600 dark:text-sky-400">
                      {paymentRecapStats.waitingExcel} Menunggu Excel
                    </span>
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {selectedFileRecord && (
                <button
                  type="button"
                  onClick={() => setEditingExcelFile(selectedFileRecord)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-amber-700"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  <span>Edit Massal File</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setEditingPaymentRow(null);
                  setPaymentModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-600" />
                <span>Tambah Baris</span>
              </button>
              <PaymentExportActions
                records={filteredPayments}
                compact
                baseFilenameSuffix={
                  [
                    selectedFileRecord
                      ? selectedFileRecord.fileName.replace(/\.[^.]+$/, '')
                      : '',
                    paymentSpvFilter !== 'All' ? paymentSpvFilter : '',
                  ]
                    .filter(Boolean)
                    .join('-') || undefined
                }
                baseFilterLabel={
                  [
                    selectedFileRecord
                      ? `File: ${selectedFileRecord.fileName}`
                      : '',
                    paymentSpvFilter !== 'All'
                      ? `SPV: ${paymentSpvFilter}`
                      : '',
                    paymentStatusFilter !== 'All'
                      ? `Status: ${
                          paymentStatusFilter === 'sudah_upload'
                            ? 'Sudah Upload'
                            : paymentStatusFilter === 'menunggu_excel'
                            ? 'Menunggu Excel'
                            : 'Belum Upload'
                        }`
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' • ') || undefined
                }
              />
              <Link
                href="/payment"
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--brand-primary)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white"
              >
                <span>Buka Menu Payment</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {/* Mobile Card List: Rekap Bukti Payment Canvasser */}
          <div className="divide-y divide-[var(--border-color)] md:hidden">
            {paymentLoading ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Memuat rekap bukti payment...
              </p>
            ) : filteredPaymentRecaps.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Belum ada data payment. Upload file Excel di tab File Excel Root.
              </p>
            ) : (
              paymentsPagination.paginatedItems.map((group, idx) => (
                <div key={group.groupKey} className="space-y-2 p-3.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-[11px]">
                      <span className="rounded-md bg-[var(--bg-page)] px-2 py-0.5 font-mono font-bold text-[var(--text-secondary)]">
                        #{paymentsPagination.startIndex + idx + 1}
                      </span>
                      <span className="font-mono text-[var(--text-muted)]">
                        {group.date}
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      {group.status === 'sudah_upload' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          Sudah Upload
                        </span>
                      ) : group.status === 'menunggu_excel' ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                          <Hourglass className="h-3 w-3" />
                          Menunggu Excel
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                          <Clock className="h-3 w-3" />
                          {group.isPartialUpload
                            ? `Sebagian (${group.uploadedCount}/${group.records.length})`
                            : 'Belum Upload'}
                        </span>
                      )}
                      <ActionMenu
                        ariaLabel={`Aksi rekap ${group.canvasserName}`}
                        items={buildPaymentRecapMenuItems(group)}
                      />
                    </div>
                  </div>

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-[var(--text-primary)]">
                        {group.canvasserName}
                      </p>
                      <p className="font-mono text-[10px] text-[var(--brand-primary)]">
                        {group.canvasserId || '-'}
                        {group.spv ? ` • SPV: ${group.spv}` : ''}
                      </p>
                    </div>
                    {group.isPreUpload ? (
                      <p className="shrink-0 text-xs font-semibold italic text-sky-700 dark:text-sky-300">
                        Menunggu Excel
                      </p>
                    ) : (
                      <p className="shrink-0 text-sm font-extrabold text-[var(--text-primary)]">
                        {formatRupiah(group.totalNominal)}
                      </p>
                    )}
                  </div>

                  {(group.senderName || group.transferDate) && (
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-300">
                      Pengirim: <strong>{group.senderName || '-'}</strong>
                      {group.transferDate
                        ? ` • Tgl TF: ${group.transferDate}`
                        : ''}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>

          {/* Desktop Table: Rekap Bukti Payment Canvasser */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                  <th className="px-4 py-2.5">No</th>
                  <th className="px-3 py-2.5">Last Update</th>
                  <th className="px-3 py-2.5">SPV</th>
                  <th className="px-3 py-2.5">Canvasser ID</th>
                  <th className="px-3 py-2.5">Canvasser Name</th>
                  <th className="px-3 py-2.5 text-right">Total Payment</th>
                  <th className="px-3 py-2.5">Status Bukti Payment</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {paymentLoading ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Memuat rekap bukti payment...
                    </td>
                  </tr>
                ) : filteredPaymentRecaps.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Belum ada data payment. Upload file Excel Payment di tab
                      File Excel Root untuk mengisi otomatis.
                    </td>
                  </tr>
                ) : (
                  paymentsPagination.paginatedItems.map((group, idx) => (
                    <tr
                      key={group.groupKey}
                      className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-2.5 text-[var(--text-muted)]">
                        {paymentsPagination.startIndex + idx + 1}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                        {group.date}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[var(--text-secondary)]">
                        {group.spv || '-'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-mono text-[11px] font-semibold text-[var(--brand-primary)]">
                        {group.canvasserId || '-'}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                        {group.canvasserName}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right font-semibold text-[var(--text-primary)]">
                        {group.isPreUpload ? (
                          <span className="text-[11px] font-normal italic text-[var(--text-muted)]">
                            Menunggu Excel
                          </span>
                        ) : (
                          formatRupiah(group.totalNominal)
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {group.status === 'sudah_upload' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" />
                              Sudah Upload
                            </span>
                            {(group.senderName || group.transferDate) && (
                              <p className="mt-0.5 max-w-[180px] truncate text-[10px] text-[var(--text-muted)]">
                                {group.senderName || '-'}
                                {group.transferDate
                                  ? ` • ${group.transferDate}`
                                  : ''}
                              </p>
                            )}
                          </div>
                        ) : group.status === 'menunggu_excel' ? (
                          <div>
                            <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-[10px] font-semibold text-sky-800 dark:bg-sky-900/40 dark:text-sky-300">
                              <Hourglass className="h-3 w-3" />
                              Menunggu Excel
                            </span>
                            {(group.senderName || group.transferDate) && (
                              <p className="mt-0.5 max-w-[180px] truncate text-[10px] text-[var(--text-muted)]">
                                {group.senderName || '-'}
                                {group.transferDate
                                  ? ` • ${group.transferDate}`
                                  : ''}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                            <Clock className="h-3 w-3" />
                            {group.isPartialUpload
                              ? `Sebagian (${group.uploadedCount}/${group.records.length})`
                              : 'Belum Upload'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end">
                          <ActionMenu
                            ariaLabel={`Aksi rekap ${group.canvasserName}`}
                            items={buildPaymentRecapMenuItems(group)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <PaginationBar
            currentPage={paymentsPagination.currentPage}
            totalPages={paymentsPagination.totalPages}
            totalItems={paymentsPagination.totalItems}
            pageSize={paymentsPagination.pageSize}
            onPageChange={paymentsPagination.setPage}
            onPageSizeChange={paymentsPagination.setPageSize}
            onRefresh={() => void refetchPayments()}
            isRefreshing={paymentFetching}
          />
        </section>
      )}

      {/* ============================================================
          TAB: STOK GUDANG (atau tampil juga di tab ALL)
         ============================================================ */}
      {(activeTab === 'gudang' || activeTab === 'all') && (
        <section className="surface-card mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Sumber Data Detail: Stok Gudang ({filteredGudang.length} SKU)
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Update otomatis ke Home, Dashboard, dan acuan Stok Sistem di Rekap SO
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setEditingGudangItem(null);
                  setGudangModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Tambah SKU</span>
              </button>
              <button
                type="button"
                onClick={() => exportGudangToExcel(filteredGudang)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
              >
                <Download className="h-3.5 w-3.5" />
                Export Excel
              </button>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--brand-primary)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white"
              >
                <span>Buka Dashboard</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {/* Mobile Card List: Stok Gudang */}
          <div className="divide-y divide-[var(--border-color)] md:hidden">
            {stockLoading ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Memuat stok gudang...
              </p>
            ) : filteredGudang.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Belum ada data stok gudang.
              </p>
            ) : (
              gudangPagination.paginatedItems.map((g, idx) => (
                <div
                  key={`m-g-${g.nama}-${gudangPagination.startIndex + idx}`}
                  className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-[var(--text-primary)]">
                      {g.nama}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                      <span className="uppercase">{g.provider || '-'}</span> •{' '}
                      {g.jenis || '-'} • {g.tipe || '-'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <div className="rounded-xl bg-[var(--bg-page)] px-3 py-1.5 text-right">
                      <p className="text-sm font-bold text-[var(--brand-primary)]">
                        {formatNumber(g.stok)}
                      </p>
                      <p className="text-[9px] uppercase text-[var(--text-muted)]">
                        Stok
                      </p>
                    </div>
                    <ActionMenu
                      ariaLabel={`Aksi SKU ${g.nama}`}
                      items={buildGudangMenuItems(g)}
                    />
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop Table: Stok Gudang */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                  <th className="px-4 py-2.5">No</th>
                  <th className="px-3 py-2.5">Nama Produk</th>
                  <th className="px-3 py-2.5">Provider</th>
                  <th className="px-3 py-2.5">Jenis</th>
                  <th className="px-3 py-2.5">Tipe</th>
                  <th className="px-3 py-2.5 text-right">Stok</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {stockLoading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Memuat stok gudang...
                    </td>
                  </tr>
                ) : filteredGudang.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Belum ada data stok gudang.
                    </td>
                  </tr>
                ) : (
                  gudangPagination.paginatedItems.map((g, idx) => (
                    <tr
                      key={`${g.nama}-${gudangPagination.startIndex + idx}`}
                      className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                    >
                      <td className="px-4 py-2.5 text-[var(--text-muted)]">
                        {gudangPagination.startIndex + idx + 1}
                      </td>
                      <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                        {g.nama}
                      </td>
                      <td className="px-3 py-2.5 uppercase text-[var(--text-secondary)]">
                        {g.provider || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                        {g.jenis || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                        {g.tipe || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-[var(--brand-primary)]">
                        {formatNumber(g.stok)}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div className="flex justify-end">
                          <ActionMenu
                            ariaLabel={`Aksi SKU ${g.nama}`}
                            items={buildGudangMenuItems(g)}
                          />
                        </div>
                      </td>
                    </tr>
                  ))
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
            onRefresh={() => void refetchStock()}
            isRefreshing={stockFetching}
          />
        </section>
      )}

      {/* ============================================================
          TAB: SN CANVASSER (atau tampil juga di tab ALL)
         ============================================================ */}
      {(activeTab === 'canvasser' || activeTab === 'all') && (
        <section className="surface-card mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Sumber Data Detail: Distribusi Canvasser (
                {filteredCanvasser.length} grup produk)
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Update otomatis ke halaman Canvasser, Dashboard, dan dropdown Canvasser
              </p>
            </div>
            <button
              type="button"
              onClick={() => exportCanvasserToExcel(filteredCanvasser)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
            >
              <Download className="h-3.5 w-3.5" />
              Export Excel
            </button>
          </div>

          {/* Mobile Card List: SN Canvasser */}
          <div className="divide-y divide-[var(--border-color)] md:hidden">
            {stockLoading ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Memuat data canvasser...
              </p>
            ) : filteredCanvasser.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Belum ada data SN canvasser.
              </p>
            ) : (
              canvasserPagination.paginatedItems.map((c, idx) => {
                const alokasi = c.items.filter(
                  (i) => i.status === 'Alokasi'
                ).length;
                const sellIn = c.items.filter(
                  (i) => i.status === 'Sell In'
                ).length;
                return (
                  <div
                    key={`m-c-${c.canvasser}-${c.nama}-${canvasserPagination.startIndex + idx}`}
                    className="space-y-2 px-4 py-3 text-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link
                          href={`/canvasser/${encodeURIComponent(c.canvasser)}`}
                          className="font-bold text-[var(--brand-primary)] hover:underline"
                        >
                          {c.canvasser}
                        </Link>
                        <p className="truncate font-medium text-[var(--text-primary)]">
                          {c.nama}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="rounded-full bg-[var(--bg-page)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
                          {c.provider || '-'}
                        </span>
                        <ActionMenu
                          ariaLabel={`Aksi SN ${c.canvasser} ${c.nama}`}
                          items={buildCanvasserMenuItems(c)}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-page)] p-2 text-center">
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Alokasi
                        </p>
                        <p className="font-bold text-blue-600">
                          {formatNumber(alokasi)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Sell In
                        </p>
                        <p className="font-bold text-emerald-600">
                          {formatNumber(sellIn)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Total SN
                        </p>
                        <p className="font-bold text-[var(--text-primary)]">
                          {formatNumber(c.items.length)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table: SN Canvasser */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                  <th className="px-4 py-2.5">Canvasser</th>
                  <th className="px-3 py-2.5">Produk</th>
                  <th className="px-3 py-2.5">Provider</th>
                  <th className="px-3 py-2.5 text-right">Alokasi</th>
                  <th className="px-3 py-2.5 text-right">Sell In</th>
                  <th className="px-3 py-2.5 text-right">Total SN</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {stockLoading ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Memuat data canvasser...
                    </td>
                  </tr>
                ) : filteredCanvasser.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Belum ada data SN canvasser.
                    </td>
                  </tr>
                ) : (
                  canvasserPagination.paginatedItems.map((c, idx) => {
                    const alokasi = c.items.filter(
                      (i) => i.status === 'Alokasi'
                    ).length;
                    const sellIn = c.items.filter(
                      (i) => i.status === 'Sell In'
                    ).length;
                    return (
                      <tr
                        key={`${c.canvasser}-${c.nama}-${canvasserPagination.startIndex + idx}`}
                        className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-2.5 font-semibold text-[var(--brand-primary)]">
                          <Link
                            href={`/canvasser/${encodeURIComponent(c.canvasser)}`}
                            className="hover:underline"
                          >
                            {c.canvasser}
                          </Link>
                        </td>
                        <td className="px-3 py-2.5 font-medium text-[var(--text-primary)]">
                          {c.nama}
                        </td>
                        <td className="px-3 py-2.5 uppercase text-[var(--text-secondary)]">
                          {c.provider || '-'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-blue-600">
                          {formatNumber(alokasi)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-emerald-600">
                          {formatNumber(sellIn)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold">
                          {formatNumber(c.items.length)}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="flex justify-end">
                            <ActionMenu
                              ariaLabel={`Aksi SN ${c.canvasser} ${c.nama}`}
                              items={buildCanvasserMenuItems(c)}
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
            currentPage={canvasserPagination.currentPage}
            totalPages={canvasserPagination.totalPages}
            totalItems={canvasserPagination.totalItems}
            pageSize={canvasserPagination.pageSize}
            onPageChange={canvasserPagination.setPage}
            onPageSizeChange={canvasserPagination.setPageSize}
            onRefresh={() => void refetchStock()}
            isRefreshing={stockFetching}
          />
        </section>
      )}

      {/* ============================================================
          TAB: REKAP SO (atau tampil juga di tab ALL)
         ============================================================ */}
      {(activeTab === 'opname' || activeTab === 'all') && (
        <section className="surface-card mb-6 overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-3.5">
            <div>
              <h3 className="text-sm font-bold text-[var(--text-primary)]">
                Sumber Data Detail: Rekap Stock Opname ({filteredOpnames.length})
              </h3>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Update otomatis ke halaman Rekap SO
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => exportOpnameToExcel(filteredOpnames)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-color)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
              >
                <Download className="h-3.5 w-3.5" />
                Export Excel
              </button>
              <Link
                href="/stock-opname"
                className="inline-flex items-center gap-1 rounded-xl bg-[var(--brand-primary)]/10 px-3 py-1.5 text-xs font-semibold text-[var(--brand-primary)] hover:bg-[var(--brand-primary)] hover:text-white"
              >
                <span>Buka Rekap SO</span>
                <ExternalLink className="h-3 w-3" />
              </Link>
            </div>
          </div>

          {/* Mobile Card List: Rekap SO */}
          <div className="divide-y divide-[var(--border-color)] md:hidden">
            {opnameLoading ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Memuat rekap SO...
              </p>
            ) : filteredOpnames.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                Belum ada dokumen Stock Opname.
              </p>
            ) : (
              opnamesPagination.paginatedItems.map((rec) => {
                const sys = rec.items.reduce((s, i) => s + i.system, 0);
                const phys = rec.items.reduce((s, i) => s + i.physical, 0);
                return (
                  <div key={`m-so-${rec.id}`} className="space-y-2 px-4 py-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-mono font-bold text-[var(--brand-primary)]">
                          {rec.kode}
                        </p>
                        <p className="text-[11px] text-[var(--text-secondary)]">
                          {rec.location} • {rec.date}
                        </p>
                      </div>
                      <div className="flex items-center gap-1">
                        <span
                          className={cn(
                            'inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                            rec.status === 'valid'
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                          )}
                        >
                          {rec.status === 'valid' ? 'Valid' : 'Perlu Cek'}
                        </span>
                        <ActionMenu
                          ariaLabel={`Aksi SO ${rec.kode}`}
                          items={buildOpnameMenuItems(rec)}
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-page)] p-2 text-center">
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Item
                        </p>
                        <p className="font-bold">{rec.items.length}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Sistem
                        </p>
                        <p className="font-bold">{formatNumber(sys)}</p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Fisik
                        </p>
                        <p className="font-bold text-[var(--brand-primary)]">
                          {formatNumber(phys)}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Table: Rekap SO */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                  <th className="px-4 py-2.5">Kode</th>
                  <th className="px-3 py-2.5">Tanggal</th>
                  <th className="px-3 py-2.5">Lokasi</th>
                  <th className="px-3 py-2.5 text-right">Item</th>
                  <th className="px-3 py-2.5 text-right">Sistem</th>
                  <th className="px-3 py-2.5 text-right">Fisik</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-color)]">
                {opnameLoading ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Memuat rekap SO...
                    </td>
                  </tr>
                ) : filteredOpnames.length === 0 ? (
                  <tr>
                    <td
                      colSpan={8}
                      className="px-4 py-8 text-center text-[var(--text-muted)]"
                    >
                      Belum ada dokumen Stock Opname.
                    </td>
                  </tr>
                ) : (
                  opnamesPagination.paginatedItems.map((rec) => {
                    const sys = rec.items.reduce((s, i) => s + i.system, 0);
                    const phys = rec.items.reduce((s, i) => s + i.physical, 0);
                    return (
                      <tr
                        key={rec.id}
                        className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-2.5 font-mono font-semibold text-[var(--brand-primary)]">
                          {rec.kode}
                        </td>
                        <td className="px-3 py-2.5 text-[var(--text-secondary)]">
                          {rec.date}
                        </td>
                        <td className="px-3 py-2.5 font-medium">
                          {rec.location}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {rec.items.length}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          {formatNumber(sys)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold">
                          {formatNumber(phys)}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={cn(
                              'inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                              rec.status === 'valid'
                                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                            )}
                          >
                            {rec.status === 'valid' ? 'Valid' : 'Perlu Cek'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="flex justify-end">
                            <ActionMenu
                              ariaLabel={`Aksi SO ${rec.kode}`}
                              items={buildOpnameMenuItems(rec)}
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
            currentPage={opnamesPagination.currentPage}
            totalPages={opnamesPagination.totalPages}
            totalItems={opnamesPagination.totalItems}
            pageSize={opnamesPagination.pageSize}
            onPageChange={opnamesPagination.setPage}
            onPageSizeChange={opnamesPagination.setPageSize}
            onRefresh={() => void refetchOpnames()}
            isRefreshing={opnameFetching}
          />
        </section>
      )}

      {/* ============================================================
          TAB: FILE EXCEL ROOT & RIWAYAT LOG
         ============================================================ */}
      {activeTab === 'logs' && (
        <div className="space-y-6">
          {/* Tabel 1: Root File Excel Aktif */}
          <section className="surface-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-3.5">
              <div>
                <h3 className="text-sm font-bold text-[var(--text-primary)]">
                  Root File Excel Aktif ({excelFiles.length})
                </h3>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Klik ikon titik tiga (<strong>⋮</strong>) pada setiap file untuk Edit Isi, Lihat Isi, Download Excel (siap rewrite), Rename, atau Hapus File.
                </p>
              </div>
            </div>
            {/* Mobile Card List: Root File Excel Aktif */}
            <div className="divide-y divide-[var(--border-color)] md:hidden">
              {excelFiles.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                  Belum ada file Excel Root yang aktif. Upload file Excel di
                  form atas untuk membuat root file baru.
                </p>
              ) : (
                excelFilesPagination.paginatedItems.map((file) => (
                  <div key={`m-rf-${file.id}`} className="space-y-2.5 p-4 text-xs">
                    <div className="flex items-start gap-2.5">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                        <FileSpreadsheet className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="break-all font-bold text-[var(--text-primary)]">
                            {file.fileName}
                          </p>
                          {file.uploadCount > 1 && (
                            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                              Rewrite #{file.uploadCount}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 text-[11px] text-[var(--text-muted)]">
                          {new Date(file.updatedAt).toLocaleString('id-ID')} •{' '}
                          {formatBytes(file.fileSize)}
                        </p>
                      </div>
                      <ActionMenu
                        ariaLabel={`Menu aksi ${file.fileName}`}
                        items={buildExcelFileMenuItems(file)}
                      />
                    </div>

                    <div className="grid grid-cols-3 gap-2 rounded-xl bg-[var(--bg-page)] p-2.5 text-center">
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Baris
                        </p>
                        <p className="font-bold text-indigo-600 dark:text-indigo-400">
                          {file.paymentsCount}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Total Rp
                        </p>
                        <p className="truncate font-bold text-[var(--text-primary)]">
                          {formatRupiah(file.totalPaymentNominal ?? 0)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] text-[var(--text-muted)]">
                          Resi
                        </p>
                        <p className="font-bold text-emerald-600 dark:text-emerald-400">
                          {file.uploadedResiCount ?? 0}/{file.paymentsCount}
                        </p>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table: Root File Excel Aktif */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                    <th className="px-4 py-2.5">Nama File Excel</th>
                    <th className="px-3 py-2.5">Terakhir Diperbarui</th>
                    <th className="px-3 py-2.5">Isi Data</th>
                    <th className="px-3 py-2.5 text-right">Total Payment</th>
                    <th className="px-3 py-2.5">Status Resi</th>
                    <th className="px-4 py-2.5 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {excelFiles.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-10 text-center text-[var(--text-muted)]"
                      >
                        Belum ada file Excel Root yang aktif. Upload file Excel
                        di tab Payment atau Master untuk membuat root file baru.
                      </td>
                    </tr>
                  ) : (
                    excelFilesPagination.paginatedItems.map((file) => (
                      <tr
                        key={file.id}
                        className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-start gap-2">
                            <FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                            <div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="font-bold text-[var(--text-primary)]">
                                  {file.fileName}
                                </p>
                                {file.uploadCount > 1 && (
                                  <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                    Rewrite #{file.uploadCount}
                                  </span>
                                )}
                              </div>
                              <p className="text-[10px] text-[var(--text-muted)]">
                                {formatBytes(file.fileSize)} • Oleh{' '}
                                {file.uploadedBy}
                                {file.detectedSheets
                                  ? ` • ${file.detectedSheets}`
                                  : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                          {new Date(file.updatedAt).toLocaleString('id-ID')}
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-1">
                            {(file.paymentsCount > 0 ||
                              (file.gudangCount === 0 &&
                                file.canvasserItemsCount === 0 &&
                                file.opnameCount === 0)) && (
                              <span className="rounded-full bg-indigo-100 px-2.5 py-0.5 text-[10px] font-semibold text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300">
                                {file.paymentsCount} Baris Payment
                              </span>
                            )}
                            {file.gudangCount > 0 && (
                              <span className="rounded-full bg-blue-100 px-2.5 py-0.5 text-[10px] font-semibold text-blue-700 dark:bg-blue-900/40 dark:text-blue-300">
                                {file.gudangCount} SKU Gudang
                              </span>
                            )}
                            {file.canvasserItemsCount > 0 && (
                              <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                                {file.canvasserItemsCount} SN
                              </span>
                            )}
                            {file.opnameCount > 0 && (
                              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                {file.opnameCount} Item SO
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3 py-3 text-right font-bold text-[var(--text-primary)]">
                          {formatRupiah(file.totalPaymentNominal ?? 0)}
                        </td>
                        <td className="px-3 py-3 text-[11px]">
                          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                            {file.uploadedResiCount ?? 0} Sudah
                          </span>{' '}
                          /{' '}
                          <span className="text-amber-600 dark:text-amber-400">
                            {Math.max(
                              0,
                              file.paymentsCount - (file.uploadedResiCount ?? 0)
                            )}{' '}
                            Belum
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="flex justify-end">
                            <ActionMenu
                              ariaLabel={`Menu aksi ${file.fileName}`}
                              items={buildExcelFileMenuItems(file)}
                            />
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <PaginationBar
              currentPage={excelFilesPagination.currentPage}
              totalPages={excelFilesPagination.totalPages}
              totalItems={excelFilesPagination.totalItems}
              pageSize={excelFilesPagination.pageSize}
              onPageChange={excelFilesPagination.setPage}
              onPageSizeChange={excelFilesPagination.setPageSize}
              onRefresh={() => void refetchExcelFiles()}
              isRefreshing={excelFilesFetching}
            />
          </section>

          {/* Tabel 2: Riwayat Log Aktivitas Upload & Hapus */}
          <section className="surface-card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-color)] px-5 py-3.5">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-[var(--brand-primary)]" />
                <div>
                  <h3 className="text-sm font-bold text-[var(--text-primary)]">
                    Log Aktivitas Upload, Rewrite &amp; Hapus (
                    {filteredSyncLogs.length})
                  </h3>
                </div>
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={logSearchQuery}
                  onChange={(e) => setLogSearchQuery(e.target.value)}
                  placeholder="Cari nama file Excel, sheet, pengunggah..."
                  className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                />
              </div>
            </div>
            {/* Mobile Card List: Log Aktivitas */}
            <div className="divide-y divide-[var(--border-color)] md:hidden">
              {filteredSyncLogs.length === 0 ? (
                <p className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                  Belum ada aktivitas upload atau hapus file Excel.
                </p>
              ) : (
                syncLogsPagination.paginatedItems.map((log) => (
                  <div key={`m-log-${log.id}`} className="space-y-1.5 p-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[10px] text-[var(--text-muted)]">
                        {new Date(log.createdAt).toLocaleString('id-ID')}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase',
                            log.syncMode === 'delete'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                              : log.syncMode === 'edit'
                              ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                              : log.syncMode === 'rename'
                              ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                              : log.syncMode === 'rewrite' ||
                                log.syncMode === 'replace'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          )}
                        >
                          {log.syncMode || 'upsert'}
                        </span>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 text-[10px] font-semibold',
                            log.status === 'deleted'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                              : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                          )}
                        >
                          {log.status}
                        </span>
                      </div>
                    </div>
                    <p className="break-all font-bold text-[var(--text-primary)]">
                      {log.fileName || `Sync (${log.source})`}
                    </p>
                    <p className="text-[11px] leading-relaxed text-[var(--text-secondary)]">
                      {log.message || '-'}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)]">
                      Oleh: {log.uploadedBy || 'Admin'}
                    </p>
                  </div>
                ))
              )}
            </div>

            {/* Desktop Table: Log Aktivitas */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)]/60 text-[11px] uppercase text-[var(--text-secondary)]">
                    <th className="px-4 py-2.5">Waktu</th>
                    <th className="px-3 py-2.5">Nama File Excel</th>
                    <th className="px-3 py-2.5">Aksi / Mode</th>
                    <th className="px-3 py-2.5">Oleh</th>
                    <th className="px-3 py-2.5">Ringkasan</th>
                    <th className="px-4 py-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-color)]">
                  {filteredSyncLogs.length === 0 ? (
                    <tr>
                      <td
                        colSpan={6}
                        className="px-4 py-8 text-center text-[var(--text-muted)]"
                      >
                        Belum ada aktivitas upload atau hapus file Excel.
                      </td>
                    </tr>
                  ) : (
                    syncLogsPagination.paginatedItems.map((log) => (
                      <tr
                        key={log.id}
                        className="transition hover:bg-slate-50/70 dark:hover:bg-slate-800/30"
                      >
                        <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-[var(--text-secondary)]">
                          {new Date(log.createdAt).toLocaleString('id-ID')}
                        </td>
                        <td className="px-3 py-3 font-semibold text-[var(--text-primary)]">
                          {log.fileName || `Sync (${log.source})`}
                        </td>
                        <td className="px-3 py-3">
                          <span
                            className={cn(
                              'inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase',
                              log.syncMode === 'delete'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                : log.syncMode === 'edit'
                                ? 'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                                : log.syncMode === 'rename'
                                ? 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300'
                                : log.syncMode === 'rewrite' ||
                                  log.syncMode === 'replace'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            )}
                          >
                            {log.syncMode || 'upsert'}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-[var(--text-secondary)]">
                          {log.uploadedBy || 'Admin'}
                        </td>
                        <td className="max-w-sm px-3 py-3 text-[11px] text-[var(--text-secondary)]">
                          {log.message || '-'}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold',
                              log.status === 'deleted'
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
                                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                            )}
                          >
                            {log.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            <PaginationBar
              currentPage={syncLogsPagination.currentPage}
              totalPages={syncLogsPagination.totalPages}
              totalItems={syncLogsPagination.totalItems}
              pageSize={syncLogsPagination.pageSize}
              onPageChange={syncLogsPagination.setPage}
              onPageSizeChange={syncLogsPagination.setPageSize}
              onRefresh={() => void refetchSyncLogs()}
              isRefreshing={syncLogsFetching}
            />
          </section>
        </div>
      )}
      {/* ============================================================
          TAB: DATABASE KARYAWAN (MASTER CANVASSER, SPV, ADMIN, GUDANG)
         ============================================================ */}
      {activeTab === 'employees' && (
        <AdminEmployeesTab paymentSpvOptions={spvOptions} />
      )}

      {/* ============================================================
          TAB: KELOLA USER, ROLE & USERNAME
         ============================================================ */}
      {activeTab === 'users' && (
        <AdminUsersTab
          currentUserId={authStatus?.user?.id ?? null}
          spvOptions={spvOptions}
          canvasserOptions={canvasserOptions}
          employees={employeeData?.employees ?? []}
        />
      )}

      {/* ============================================================
          MODALS: DIRECT EDIT EXCEL FILE & ROWS
         ============================================================ */}
      <ExcelPaymentsEditorModal
        open={Boolean(editingExcelFile)}
        onClose={() => setEditingExcelFile(null)}
        file={editingExcelFile}
        records={editingExcelFilePayments}
        spvOptions={spvOptions}
        canvasserOptions={canvasserOptions}
        onDownloadFile={handleDownloadExcelRootFile}
      />

      <RenameExcelFileModal
        open={Boolean(renamingExcelFile)}
        onClose={() => setRenamingExcelFile(null)}
        file={renamingExcelFile}
        existingFiles={excelFiles}
      />

      <PaymentRowEditModal
        open={paymentModalOpen}
        onClose={() => {
          setPaymentModalOpen(false);
          setEditingPaymentRow(null);
        }}
        record={editingPaymentRow}
        defaultFile={selectedFileRecord}
        spvOptions={spvOptions}
        canvasserOptions={canvasserOptions}
      />

      <GudangItemEditModal
        open={gudangModalOpen}
        onClose={() => {
          setGudangModalOpen(false);
          setEditingGudangItem(null);
        }}
        item={editingGudangItem}
      />

      <CanvasserSnEditorModal
        open={Boolean(editingCanvasserGroup)}
        onClose={() => setEditingCanvasserGroup(null)}
        group={editingCanvasserGroup}
        canvasserOptions={canvasserOptions}
      />

      <OpnameEditModal
        open={Boolean(editingOpname)}
        onClose={() => setEditingOpname(null)}
        record={editingOpname}
      />
    </AppShell>
  );
}
