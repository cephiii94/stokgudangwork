'use client';

import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  FilePenLine,
  Plus,
  ReceiptText,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  Undo2,
  Users,
  Warehouse,
} from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { PaginationBar } from '@/components/ui/pagination-bar';
import { useToast } from '@/components/providers';
import { useRenameExcelFile } from '@/hooks/use-auth-status';
import { usePagination } from '@/hooks/use-pagination';
import { useSavePayment } from '@/hooks/use-payments';
import {
  useBatchEditCanvasserSn,
  useSaveGudangItem,
  useSaveStockOpname,
} from '@/hooks/use-stock';
import { cn, formatNumber } from '@/lib/utils';
import type {
  CanvasserProductGroup,
  ExcelUploadFile,
  GudangItem,
  PaymentRecord,
  StockOpnameRecord,
} from '@/types/stock';

const FIELD_INPUT_CLS =
  'w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs text-[var(--text-primary)] outline-none transition focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/15';

const PAYMENT_METHODS = ['Transfer Bank', 'QRIS', 'Tunai', 'Giro'] as const;

// ============================================================
// 1. PAYMENT ROW EDIT / CREATE MODAL
// ============================================================

interface PaymentRowEditModalProps {
  open: boolean;
  onClose: () => void;
  record: PaymentRecord | null;
  defaultFile?: ExcelUploadFile | null;
  spvOptions: string[];
  canvasserOptions: string[];
}

function PaymentRowEditBody({
  record,
  defaultFile,
  spvOptions,
  canvasserOptions,
  onClose,
}: {
  record: PaymentRecord | null;
  defaultFile?: ExcelUploadFile | null;
  spvOptions: string[];
  canvasserOptions: string[];
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const saveMutation = useSavePayment();

  const [rowNo, setRowNo] = useState(
    record?.rowNo !== null && record?.rowNo !== undefined
      ? String(record.rowNo)
      : ''
  );
  const [date, setDate] = useState(
    record?.date || new Date().toISOString().slice(0, 10)
  );
  const [spv, setSpv] = useState(record?.spv || '');
  const [canvasserId, setCanvasserId] = useState(record?.canvasserId || '');
  const [canvasserName, setCanvasserName] = useState(
    record?.canvasserName || ''
  );
  const [productId, setProductId] = useState(record?.productId || '');
  const [productName, setProductName] = useState(record?.productName || '');
  const [totalProduct, setTotalProduct] = useState(
    String(record?.totalProduct ?? 1)
  );
  const [nominal, setNominal] = useState(String(record?.nominal ?? ''));
  const [metode, setMetode] = useState(record?.metode || 'Transfer Bank');
  const [catatan, setCatatan] = useState(record?.catatan || '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date.trim() || !canvasserName.trim()) {
      showToast('Tanggal dan Canvasser Name wajib diisi.', 'warning');
      return;
    }
    const numNominal = Number(nominal || 0);
    if (
      Number.isNaN(numNominal) ||
      numNominal < 0 ||
      (!record && numNominal <= 0)
    ) {
      showToast(
        record
          ? 'Total Payment tidak boleh bernilai negatif.'
          : 'Total Payment harus lebih dari 0.',
        'warning'
      );
      return;
    }

    const fd = new FormData();
    if (record?.id) fd.set('id', record.id);
    if (rowNo.trim()) fd.set('rowNo', rowNo.trim());
    fd.set('date', date.trim());
    fd.set('spv', spv.trim());
    fd.set('canvasserId', canvasserId.trim());
    fd.set('canvasserName', canvasserName.trim());
    fd.set('productId', productId.trim());
    fd.set('productName', productName.trim());
    fd.set(
      'totalProduct',
      String(Math.max(0, Math.round(Number(totalProduct) || 0)))
    );
    fd.set('nominal', String(Math.round(numNominal)));
    fd.set('metode', metode);
    fd.set('catatan', catatan.trim());
    if (!record && defaultFile) {
      fd.set('sourceFileId', defaultFile.id);
      fd.set('sourceFileName', defaultFile.fileName);
    }

    try {
      await saveMutation.mutateAsync(fd);
      showToast(
        record
          ? `Baris payment "${canvasserName.trim()}" berhasil diperbarui.`
          : `Baris payment "${canvasserName.trim()}" berhasil ditambahkan.`,
        'success'
      );
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan baris payment.',
        'error'
      );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={
        <span className="inline-flex items-center gap-2">
          <ReceiptText className="h-5 w-5 text-[var(--brand-primary)]" />
          <span>
            {record ? 'Edit Baris Payment' : 'Tambah Baris Payment Baru'}
          </span>
        </span>
      }
      subtitle={
        record?.sourceFileName
          ? `Sumber file: ${record.sourceFileName}`
          : defaultFile
          ? `Akan ditambahkan ke file: ${defaultFile.fileName}`
          : 'Perubahan langsung tersinkron ke halaman Payment & Admin.'
      }
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={onClose}
            className="rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            Batal
          </button>
          <button
            type="submit"
            form="admin-payment-row-form"
            disabled={saveMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan Data'}
            </span>
          </button>
        </div>
      }
    >
      <datalist id="admin-pay-spv-list">
        {spvOptions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="admin-pay-canvasser-list">
        {canvasserOptions.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      {record?.status === 'sudah_upload' && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <p>
            Baris ini sudah memiliki bukti resi (
            <strong>{record.resiFilename || 'File Resi'}</strong>
            {record.senderName ? ` • Pengirim: ${record.senderName}` : ''}).
            Mengedit kolom data di bawah <strong>tidak akan menghapus resi</strong>.
          </p>
        </div>
      )}

      <form
        id="admin-payment-row-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            No Urut (Opsional)
          </label>
          <input
            type="number"
            min={1}
            value={rowNo}
            onChange={(e) => setRowNo(e.target.value)}
            placeholder="Contoh: 1"
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Last Update (Tanggal) *
          </label>
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            SPV
          </label>
          <input
            type="text"
            list="admin-pay-spv-list"
            value={spv}
            onChange={(e) => setSpv(e.target.value)}
            placeholder="Nama SPV"
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Canvasser ID
          </label>
          <input
            type="text"
            value={canvasserId}
            onChange={(e) => setCanvasserId(e.target.value)}
            placeholder="Contoh: SF-26116243 / FL-26116248"
            className={cn(FIELD_INPUT_CLS, 'font-mono')}
          />
        </div>

        <div className="sm:col-span-2">
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Canvasser Name *
          </label>
          <input
            type="text"
            required
            list="admin-pay-canvasser-list"
            value={canvasserName}
            onChange={(e) => setCanvasserName(e.target.value)}
            placeholder="Nama Canvasser"
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Product ID
          </label>
          <input
            type="text"
            value={productId}
            onChange={(e) => setProductId(e.target.value)}
            placeholder="Contoh: 2609002335"
            className={cn(FIELD_INPUT_CLS, 'font-mono')}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Product Name
          </label>
          <input
            type="text"
            value={productName}
            onChange={(e) => setProductName(e.target.value)}
            placeholder="Nama produk"
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Total Product (Qty)
          </label>
          <input
            type="number"
            min={0}
            value={totalProduct}
            onChange={(e) => setTotalProduct(e.target.value)}
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Total Payment (Rp) *
          </label>
          <input
            type="number"
            min={0}
            required
            value={nominal}
            onChange={(e) => setNominal(e.target.value)}
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Metode Pembayaran
          </label>
          <select
            value={metode}
            onChange={(e) => setMetode(e.target.value)}
            className={FIELD_INPUT_CLS}
          >
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Catatan
          </label>
          <input
            type="text"
            value={catatan}
            onChange={(e) => setCatatan(e.target.value)}
            placeholder="Opsional..."
            className={FIELD_INPUT_CLS}
          />
        </div>
      </form>
    </Modal>
  );
}

export function PaymentRowEditModal({
  open,
  onClose,
  record,
  defaultFile,
  spvOptions,
  canvasserOptions,
}: PaymentRowEditModalProps) {
  if (!open) return null;
  return (
    <PaymentRowEditBody
      key={record?.id ?? `new-${defaultFile?.id ?? 'standalone'}`}
      record={record}
      defaultFile={defaultFile}
      spvOptions={spvOptions}
      canvasserOptions={canvasserOptions}
      onClose={onClose}
    />
  );
}

// ============================================================
// 2. STOK GUDANG EDIT / CREATE MODAL
// ============================================================

interface GudangItemEditModalProps {
  open: boolean;
  onClose: () => void;
  item: GudangItem | null;
}

function GudangItemEditBody({
  item,
  onClose,
}: {
  item: GudangItem | null;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const saveMutation = useSaveGudangItem();

  const [nama, setNama] = useState(item?.nama || '');
  const [provider, setProvider] = useState(item?.provider || 'xl');
  const [jenis, setJenis] = useState(item?.jenis || 'kartu-perdana');
  const [tipe, setTipe] = useState(item?.tipe || 'paket');
  const [stok, setStok] = useState(String(item?.stok ?? 0));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nama.trim()) {
      showToast('Nama produk wajib diisi.', 'warning');
      return;
    }
    const parsedStok = Number(stok);
    if (Number.isNaN(parsedStok) || parsedStok < 0) {
      showToast('Stok tidak boleh negatif.', 'warning');
      return;
    }

    try {
      const res = await saveMutation.mutateAsync({
        id: item?.id,
        originalNama: item?.nama,
        nama: nama.trim(),
        provider: provider.trim(),
        jenis: jenis.trim(),
        tipe: tipe.trim(),
        stok: Math.round(parsedStok),
      });
      showToast(res.message || 'Stok gudang berhasil disimpan.', 'success');
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan stok gudang.',
        'error'
      );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="md"
      title={
        <span className="inline-flex items-center gap-2">
          <Warehouse className="h-5 w-5 text-blue-600" />
          <span>
            {item ? 'Edit SKU Stok Gudang' : 'Tambah SKU Stok Gudang'}
          </span>
        </span>
      }
      subtitle="Perubahan langsung memperbarui stok di Home, Dashboard, dan acuan Stok Sistem di Rekap SO."
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={saveMutation.isPending}
            onClick={onClose}
            className="rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
          >
            Batal
          </button>
          <button
            type="submit"
            form="admin-gudang-item-form"
            disabled={saveMutation.isPending}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>
              {saveMutation.isPending ? 'Menyimpan...' : 'Simpan SKU'}
            </span>
          </button>
        </div>
      }
    >
      <form
        id="admin-gudang-item-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-3"
      >
        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Nama Produk *
          </label>
          <input
            type="text"
            required
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            placeholder="Contoh: SP AXIS 3GB 5 HARI"
            className={FIELD_INPUT_CLS}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Provider
            </label>
            <input
              type="text"
              list="gudang-provider-list"
              value={provider}
              onChange={(e) => setProvider(e.target.value)}
              placeholder="xl / axis / smartfren"
              className={FIELD_INPUT_CLS}
            />
            <datalist id="gudang-provider-list">
              <option value="xl" />
              <option value="axis" />
              <option value="smartfren" />
              <option value="telkomsel" />
              <option value="indosat" />
              <option value="tri" />
            </datalist>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Jenis
            </label>
            <input
              type="text"
              list="gudang-jenis-list"
              value={jenis}
              onChange={(e) => setJenis(e.target.value)}
              placeholder="kartu-perdana / voucher"
              className={FIELD_INPUT_CLS}
            />
            <datalist id="gudang-jenis-list">
              <option value="kartu-perdana" />
              <option value="voucher" />
              <option value="dompul" />
            </datalist>
          </div>

          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Tipe
            </label>
            <input
              type="text"
              list="gudang-tipe-list"
              value={tipe}
              onChange={(e) => setTipe(e.target.value)}
              placeholder="paket / kosongan / dompul"
              className={FIELD_INPUT_CLS}
            />
            <datalist id="gudang-tipe-list">
              <option value="paket" />
              <option value="kosongan" />
              <option value="dompul" />
            </datalist>
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Jumlah Stok (pcs) *
          </label>
          <input
            type="number"
            min={0}
            required
            value={stok}
            onChange={(e) => setStok(e.target.value)}
            className={cn(FIELD_INPUT_CLS, 'font-bold')}
          />
        </div>
      </form>
    </Modal>
  );
}

export function GudangItemEditModal({
  open,
  onClose,
  item,
}: GudangItemEditModalProps) {
  if (!open) return null;
  return (
    <GudangItemEditBody
      key={item?.id ?? item?.nama ?? 'new-gudang'}
      item={item}
      onClose={onClose}
    />
  );
}

// ============================================================
// 3. CANVASSER SERIAL NUMBER BATCH EDITOR MODAL
// ============================================================

interface CanvasserSnEditorModalProps {
  open: boolean;
  onClose: () => void;
  group: CanvasserProductGroup | null;
  canvasserOptions: string[];
}

interface DraftSnRow {
  draftId: string;
  isNew: boolean;
  markedForDelete: boolean;
  rowId?: string;
  originalSn: string;
  originalStatus: 'Alokasi' | 'Sell In' | 'Gudang';
  originalCanvasser: string;
  originalAlokasiAwal: string;
  sn: string;
  status: 'Alokasi' | 'Sell In' | 'Gudang';
  canvasser: string;
  alokasiAwal: string;
}

function normalizeSnStatusUi(val: string): 'Alokasi' | 'Sell In' | 'Gudang' {
  if (val === 'Sell In') return 'Sell In';
  if (val === 'Gudang') return 'Gudang';
  return 'Alokasi';
}

function isSnRowModified(r: DraftSnRow): boolean {
  if (r.isNew || r.markedForDelete) return false;
  return (
    r.sn.trim() !== r.originalSn ||
    r.status !== r.originalStatus ||
    r.canvasser.trim() !== r.originalCanvasser ||
    r.alokasiAwal.trim() !== r.originalAlokasiAwal
  );
}

function CanvasserSnEditorBody({
  group,
  canvasserOptions,
  onClose,
}: {
  group: CanvasserProductGroup;
  canvasserOptions: string[];
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const batchMutation = useBatchEditCanvasserSn();

  const [rows, setRows] = useState<DraftSnRow[]>(() =>
    group.items.map((item, idx) => {
      const st = normalizeSnStatusUi(item.status);
      const alok = item.alokasiAwal ?? '';
      return {
        draftId: item.rowId ?? `${item.id}-${idx}`,
        isNew: false,
        markedForDelete: false,
        rowId: item.rowId,
        originalSn: item.id,
        originalStatus: st,
        originalCanvasser: group.canvasser,
        originalAlokasiAwal: alok,
        sn: item.id,
        status: st,
        canvasser: group.canvasser,
        alokasiAwal: alok,
      };
    })
  );

  const [search, setSearch] = useState('');
  const [bulkInput, setBulkInput] = useState('');
  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [newSeq, setNewSeq] = useState(1);

  const changesSummary = useMemo(() => {
    let modified = 0;
    let created = 0;
    let deleted = 0;
    for (const r of rows) {
      if (r.markedForDelete) deleted++;
      else if (r.isNew) created++;
      else if (isSnRowModified(r)) modified++;
    }
    return {
      modified,
      created,
      deleted,
      total: modified + created + deleted,
    };
  }, [rows]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.sn.toLowerCase().includes(q) ||
        r.status.toLowerCase().includes(q) ||
        r.canvasser.toLowerCase().includes(q) ||
        r.alokasiAwal.toLowerCase().includes(q)
    );
  }, [rows, search]);

  const pagination = usePagination(filtered, {
    defaultPageSize: 20,
    resetKey: search,
  });

  const handleAddSingle = () => {
    const nextRow: DraftSnRow = {
      draftId: `new-sn-${Date.now()}-${newSeq}`,
      isNew: true,
      markedForDelete: false,
      originalSn: '',
      originalStatus: 'Alokasi',
      originalCanvasser: group.canvasser,
      originalAlokasiAwal: '',
      sn: '',
      status: 'Alokasi',
      canvasser: group.canvasser,
      alokasiAwal: '',
    };
    setNewSeq((n) => n + 1);
    setRows((prev) => [nextRow, ...prev]);
    setSearch('');
    pagination.setPage(1);
  };

  const handleBulkAdd = () => {
    const tokens = Array.from(
      new Set(
        bulkInput
          .split(/[\n,;]+/)
          .map((t) => t.trim())
          .filter(Boolean)
      )
    );
    if (tokens.length === 0) {
      showToast('Masukkan minimal 1 nomor SN.', 'warning');
      return;
    }

    const existingSns = new Set(
      rows.filter((r) => !r.markedForDelete).map((r) => r.sn.trim())
    );
    const toAdd = tokens.filter((sn) => !existingSns.has(sn));
    if (toAdd.length === 0) {
      showToast('Semua SN yang dimasukkan sudah ada di daftar.', 'info');
      return;
    }

    const stamp = Date.now();
    const createdRows: DraftSnRow[] = toAdd.map((sn, i) => ({
      draftId: `bulk-sn-${stamp}-${newSeq + i}`,
      isNew: true,
      markedForDelete: false,
      originalSn: '',
      originalStatus: 'Alokasi',
      originalCanvasser: group.canvasser,
      originalAlokasiAwal: '',
      sn,
      status: 'Alokasi',
      canvasser: group.canvasser,
      alokasiAwal: '',
    }));

    setNewSeq((n) => n + toAdd.length);
    setRows((prev) => [...createdRows, ...prev]);
    setBulkInput('');
    setShowBulkAdd(false);
    setSearch('');
    pagination.setPage(1);
    showToast(`${toAdd.length} SN baru ditambahkan ke draft.`, 'info');
  };

  const handleSave = async () => {
    if (changesSummary.total === 0) {
      showToast('Belum ada perubahan SN.', 'info');
      return;
    }

    const updates: Array<{
      rowId?: string;
      originalSn: string;
      sn: string;
      status: 'Alokasi' | 'Sell In' | 'Gudang';
      canvasser: string;
      alokasiAwal?: string | null;
    }> = [];
    const creates: Array<{
      sn: string;
      status: 'Alokasi' | 'Sell In' | 'Gudang';
      canvasser: string;
      alokasiAwal?: string | null;
    }> = [];
    const deletes: Array<{ rowId?: string; sn: string }> = [];

    for (const r of rows) {
      if (r.markedForDelete) {
        if (!r.isNew) deletes.push({ rowId: r.rowId, sn: r.originalSn });
        continue;
      }
      if (r.isNew) {
        if (!r.sn.trim()) {
          showToast('Ada baris SN baru yang masih kosong.', 'warning');
          return;
        }
        creates.push({
          sn: r.sn.trim(),
          status: r.status,
          canvasser: r.status === 'Gudang' ? '' : r.canvasser.trim(),
          alokasiAwal: r.alokasiAwal.trim() || null,
        });
      } else if (isSnRowModified(r)) {
        if (!r.sn.trim()) {
          showToast('Nomor SN tidak boleh kosong.', 'warning');
          return;
        }
        updates.push({
          rowId: r.rowId,
          originalSn: r.originalSn,
          sn: r.sn.trim(),
          status: r.status,
          canvasser: r.status === 'Gudang' ? '' : r.canvasser.trim(),
          alokasiAwal: r.alokasiAwal.trim() || null,
        });
      }
    }

    try {
      const res = await batchMutation.mutateAsync({
        productId: group.productId,
        productName: group.nama,
        provider: group.provider,
        jenis: group.jenis,
        tipe: group.tipe,
        updates,
        creates,
        deletes,
      });
      showToast(res.message || 'Perubahan SN berhasil disimpan.', 'success');
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal menyimpan perubahan SN.',
        'error'
      );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="inline-flex items-center gap-2">
          <Users className="h-5 w-5 text-emerald-600" />
          <span>
            Edit SN: {group.canvasser} — {group.nama}
          </span>
        </span>
      }
      subtitle="Ubah nomor SN, status (Alokasi / Sell In / Gudang), pindah canvasser, tambah, atau hapus SN."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
            {changesSummary.total > 0 ? (
              <>
                {changesSummary.modified > 0 && (
                  <span className="rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                    {changesSummary.modified} Diubah
                  </span>
                )}
                {changesSummary.created > 0 && (
                  <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300">
                    +{changesSummary.created} Baru
                  </span>
                )}
                {changesSummary.deleted > 0 && (
                  <span className="rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-700 dark:bg-rose-900/40 dark:text-rose-300">
                    -{changesSummary.deleted} Dihapus
                  </span>
                )}
              </>
            ) : (
              <span className="text-[var(--text-muted)]">
                Total {formatNumber(rows.length)} SN
              </span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={batchMutation.isPending}
              onClick={onClose}
              className="rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Batal
            </button>
            <button
              type="button"
              disabled={batchMutation.isPending || changesSummary.total === 0}
              onClick={() => void handleSave()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>
                {batchMutation.isPending
                  ? 'Menyimpan...'
                  : `Simpan SN${
                      changesSummary.total > 0
                        ? ` (${changesSummary.total})`
                        : ''
                    }`}
              </span>
            </button>
          </div>
        </div>
      }
    >
      <datalist id="admin-sn-canvasser-list">
        {canvasserOptions.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari SN / MSISDN / status..."
            className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] py-2 pl-8 pr-3 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowBulkAdd((v) => !v)}
            className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:border-[var(--brand-primary)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Paste Banyak SN</span>
          </button>
          <button
            type="button"
            onClick={handleAddSingle}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah 1 SN</span>
          </button>
        </div>
      </div>

      {showBulkAdd && (
        <div className="mb-3 space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-3 dark:border-emerald-900/60 dark:bg-emerald-950/20">
          <label className="block text-[11px] font-semibold text-[var(--text-primary)]">
            Tempel daftar SN / MSISDN (pisahkan dengan baris baru atau koma):
          </label>
          <textarea
            rows={3}
            value={bulkInput}
            onChange={(e) => setBulkInput(e.target.value)}
            placeholder={'081700011122\n081700011123\n081700011124'}
            className="w-full rounded-xl border border-[var(--border-color)] bg-[var(--bg-surface)] p-2.5 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowBulkAdd(false)}
              className="rounded-lg px-2.5 py-1 text-xs text-[var(--text-secondary)]"
            >
              Tutup
            </button>
            <button
              type="button"
              onClick={handleBulkAdd}
              className="rounded-lg bg-emerald-600 px-3 py-1 text-xs font-semibold text-white hover:bg-emerald-700"
            >
              Tambahkan ke Daftar
            </button>
          </div>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[var(--border-color)]">
        <table className="w-full min-w-[680px] text-left text-xs">
          <thead>
            <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)] text-[10px] uppercase text-[var(--text-secondary)]">
              <th className="px-2.5 py-2">SN / MSISDN *</th>
              <th className="w-[125px] px-2.5 py-2">Status</th>
              <th className="w-[175px] px-2.5 py-2">Canvasser</th>
              <th className="w-[140px] px-2.5 py-2">Alokasi Awal</th>
              <th className="w-[74px] px-2.5 py-2 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-color)]">
            {pagination.paginatedItems.length === 0 ? (
              <tr>
                <td
                  colSpan={5}
                  className="px-4 py-8 text-center text-[var(--text-muted)]"
                >
                  Tidak ada data SN yang cocok.
                </td>
              </tr>
            ) : (
              pagination.paginatedItems.map((row) => {
                const modified = isSnRowModified(row);
                return (
                  <tr
                    key={row.draftId}
                    className={cn(
                      row.markedForDelete
                        ? 'bg-rose-50/70 line-through opacity-65 dark:bg-rose-950/30'
                        : row.isNew
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/20'
                        : modified
                        ? 'bg-amber-50/40 dark:bg-amber-950/20'
                        : ''
                    )}
                  >
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={row.markedForDelete}
                        value={row.sn}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.draftId === row.draftId
                                ? { ...r, sn: e.target.value }
                                : r
                            )
                          )
                        }
                        placeholder="Nomor SN"
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 font-mono text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <select
                        disabled={row.markedForDelete}
                        value={row.status}
                        onChange={(e) => {
                          const nextStatus = normalizeSnStatusUi(
                            e.target.value
                          );
                          setRows((prev) =>
                            prev.map((r) =>
                              r.draftId === row.draftId
                                ? { ...r, status: nextStatus }
                                : r
                            )
                          );
                        }}
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      >
                        <option value="Alokasi">Alokasi</option>
                        <option value="Sell In">Sell In</option>
                        <option value="Gudang">Gudang</option>
                      </select>
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        list="admin-sn-canvasser-list"
                        disabled={row.markedForDelete || row.status === 'Gudang'}
                        value={
                          row.status === 'Gudang' ? 'Gudang' : row.canvasser
                        }
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.draftId === row.draftId
                                ? { ...r, canvasser: e.target.value }
                                : r
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)] disabled:opacity-50"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        disabled={row.markedForDelete}
                        value={row.alokasiAwal}
                        onChange={(e) =>
                          setRows((prev) =>
                            prev.map((r) =>
                              r.draftId === row.draftId
                                ? { ...r, alokasiAwal: e.target.value }
                                : r
                            )
                          )
                        }
                        placeholder="-"
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs text-[var(--text-primary)] outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {(modified || row.markedForDelete) && !row.isNew && (
                          <button
                            type="button"
                            onClick={() =>
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.draftId === row.draftId
                                    ? {
                                        ...r,
                                        markedForDelete: false,
                                        sn: r.originalSn,
                                        status: r.originalStatus,
                                        canvasser: r.originalCanvasser,
                                        alokasiAwal: r.originalAlokasiAwal,
                                      }
                                    : r
                                )
                              )
                            }
                            className="rounded-lg p-1.5 text-[var(--text-secondary)] hover:bg-slate-100 dark:hover:bg-slate-800"
                            title="Kembalikan"
                          >
                            <Undo2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (row.isNew) {
                              setRows((prev) =>
                                prev.filter((r) => r.draftId !== row.draftId)
                              );
                            } else {
                              setRows((prev) =>
                                prev.map((r) =>
                                  r.draftId === row.draftId
                                    ? {
                                        ...r,
                                        markedForDelete: !r.markedForDelete,
                                      }
                                    : r
                                )
                              );
                            }
                          }}
                          className={cn(
                            'rounded-lg p-1.5 transition',
                            row.markedForDelete
                              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : 'text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950'
                          )}
                          title={row.markedForDelete ? 'Batalkan hapus' : 'Hapus SN'}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > 0 && (
        <div className="mt-3 overflow-hidden rounded-xl border border-[var(--border-color)]">
          <PaginationBar
            currentPage={pagination.currentPage}
            totalPages={pagination.totalPages}
            totalItems={pagination.totalItems}
            pageSize={pagination.pageSize}
            onPageChange={pagination.setPage}
            onPageSizeChange={pagination.setPageSize}
          />
        </div>
      )}
    </Modal>
  );
}

export function CanvasserSnEditorModal({
  open,
  onClose,
  group,
  canvasserOptions,
}: CanvasserSnEditorModalProps) {
  if (!open || !group) return null;
  return (
    <CanvasserSnEditorBody
      key={`${group.canvasser}::${group.nama}`}
      group={group}
      canvasserOptions={canvasserOptions}
      onClose={onClose}
    />
  );
}

// ============================================================
// 4. REKAP STOCK OPNAME EDIT MODAL
// ============================================================

interface OpnameEditModalProps {
  open: boolean;
  onClose: () => void;
  record: StockOpnameRecord | null;
}

interface DraftOpnameItem {
  key: string;
  name: string;
  system: string;
  physical: string;
  note: string;
}

function OpnameEditBody({
  record,
  onClose,
}: {
  record: StockOpnameRecord;
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const saveMutation = useSaveStockOpname();

  const [date, setDate] = useState(record.date);
  const [location, setLocation] = useState(record.location);
  const [catatanUmum, setCatatanUmum] = useState(record.catatanUmum || '');
  const [items, setItems] = useState<DraftOpnameItem[]>(() =>
    record.items.map((it, idx) => ({
      key: it.id ?? `item-${idx}`,
      name: it.name,
      system: String(it.system),
      physical: String(it.physical),
      note: it.note || '',
    }))
  );
  const [seq, setSeq] = useState(1);

  const hasVariance = useMemo(
    () =>
      items.some(
        (it) =>
          (Number(it.physical) || 0) !== (Number(it.system) || 0) &&
          it.name.trim().length > 0
      ),
    [items]
  );

  const handleAddItem = () => {
    setItems((prev) => [
      ...prev,
      {
        key: `new-so-item-${Date.now()}-${seq}`,
        name: '',
        system: '0',
        physical: '0',
        note: '',
      },
    ]);
    setSeq((n) => n + 1);
  };

  const handleReset = () => {
    setDate(record.date);
    setLocation(record.location);
    setCatatanUmum(record.catatanUmum || '');
    setItems(
      record.items.map((it, idx) => ({
        key: it.id ?? `item-${idx}`,
        name: it.name,
        system: String(it.system),
        physical: String(it.physical),
        note: it.note || '',
      }))
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!date.trim() || !location.trim()) {
      showToast('Tanggal dan Lokasi wajib diisi.', 'warning');
      return;
    }

    const cleanItems = items
      .filter((it) => it.name.trim().length > 0)
      .map((it) => ({
        name: it.name.trim(),
        system: Math.max(0, Math.round(Number(it.system) || 0)),
        physical: Math.max(0, Math.round(Number(it.physical) || 0)),
        note: it.note.trim(),
      }));

    if (cleanItems.length === 0) {
      showToast('Minimal 1 baris produk harus diisi.', 'warning');
      return;
    }

    try {
      await saveMutation.mutateAsync({
        id: record.id,
        date: date.trim(),
        location: location.trim(),
        catatanUmum: catatanUmum.trim(),
        items: cleanItems,
      });
      showToast(`Dokumen SO ${record.kode} berhasil diperbarui.`, 'success');
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal memperbarui Stock Opname.',
        'error'
      );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={
        <span className="inline-flex items-center gap-2">
          <ClipboardList className="h-5 w-5 text-amber-600" />
          <span>Edit Rekap SO: {record.kode}</span>
        </span>
      }
      subtitle="Status dokumen (Valid / Perlu Cek) otomatis dihitung ulang dari selisih Stok Fisik vs Sistem."
      footer={
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span
            className={cn(
              'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold',
              hasVariance
                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
            )}
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Status Hasil: {hasVariance ? 'Perlu Cek (Ada Selisih)' : 'Valid'}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1 rounded-xl border border-[var(--border-color)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset
            </button>
            <button
              type="button"
              disabled={saveMutation.isPending}
              onClick={onClose}
              className="rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
            >
              Batal
            </button>
            <button
              type="submit"
              form="admin-opname-edit-form"
              disabled={saveMutation.isPending}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
            >
              <Save className="h-3.5 w-3.5" />
              <span>
                {saveMutation.isPending ? 'Menyimpan...' : 'Simpan SO'}
              </span>
            </button>
          </div>
        </div>
      }
    >
      <form
        id="admin-opname-edit-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-4"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Tanggal *
            </label>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={FIELD_INPUT_CLS}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Lokasi *
            </label>
            <input
              type="text"
              required
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Gudang / Nama Canvasser"
              className={FIELD_INPUT_CLS}
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
              Catatan Umum
            </label>
            <input
              type="text"
              value={catatanUmum}
              onChange={(e) => setCatatanUmum(e.target.value)}
              placeholder="Opsional..."
              className={FIELD_INPUT_CLS}
            />
          </div>
        </div>

        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold text-[var(--text-primary)]">
            Detail Item ({items.length} baris)
          </h4>
          <button
            type="button"
            onClick={handleAddItem}
            className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Tambah Item</span>
          </button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-[var(--border-color)]">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--border-color)] bg-[var(--bg-page)] text-[10px] uppercase text-[var(--text-secondary)]">
                <th className="px-2.5 py-2">Nama Produk *</th>
                <th className="w-[95px] px-2.5 py-2 text-right">Sistem</th>
                <th className="w-[95px] px-2.5 py-2 text-right">Fisik</th>
                <th className="w-[82px] px-2.5 py-2 text-right">Selisih</th>
                <th className="w-[170px] px-2.5 py-2">Keterangan</th>
                <th className="w-[48px] px-2 py-2 text-right">Hapus</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-color)]">
              {items.map((it) => {
                const diff =
                  (Number(it.physical) || 0) - (Number(it.system) || 0);
                return (
                  <tr key={it.key}>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={it.name}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row) =>
                              row.key === it.key
                                ? { ...row, name: e.target.value }
                                : row
                            )
                          )
                        }
                        placeholder="Nama produk"
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        value={it.system}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row) =>
                              row.key === it.key
                                ? { ...row, system: e.target.value }
                                : row
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-right text-xs outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="number"
                        min={0}
                        value={it.physical}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row) =>
                              row.key === it.key
                                ? { ...row, physical: e.target.value }
                                : row
                            )
                          )
                        }
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-right text-xs font-semibold outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td
                      className={cn(
                        'px-2.5 py-1.5 text-right font-mono font-bold',
                        diff === 0
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      )}
                    >
                      {diff > 0 ? `+${diff}` : diff}
                    </td>
                    <td className="px-2 py-1.5">
                      <input
                        type="text"
                        value={it.note}
                        onChange={(e) =>
                          setItems((prev) =>
                            prev.map((row) =>
                              row.key === it.key
                                ? { ...row, note: e.target.value }
                                : row
                            )
                          )
                        }
                        placeholder="-"
                        className="w-full rounded-lg border border-[var(--border-color)] bg-[var(--bg-surface)] px-2 py-1.5 text-xs outline-none focus:border-[var(--brand-primary)]"
                      />
                    </td>
                    <td className="px-2 py-1.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          setItems((prev) =>
                            prev.filter((row) => row.key !== it.key)
                          )
                        }
                        className="rounded-lg p-1.5 text-[var(--text-muted)] hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950"
                        title="Hapus baris"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </form>
    </Modal>
  );
}

export function OpnameEditModal({
  open,
  onClose,
  record,
}: OpnameEditModalProps) {
  if (!open || !record) return null;
  return <OpnameEditBody key={record.id} record={record} onClose={onClose} />;
}

// ============================================================
// 5. RENAME ROOT EXCEL FILE MODAL
// ============================================================

interface RenameExcelFileModalProps {
  open: boolean;
  onClose: () => void;
  file: ExcelUploadFile | null;
  existingFiles: ExcelUploadFile[];
}

function resolveRenamedFileName(rawInput: string, originalFileName: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (/\.(xlsx|xls|csv)$/i.test(trimmed)) return trimmed;
  const origExtMatch = originalFileName.trim().match(/\.(xlsx|xls|csv)$/i);
  const fallbackExt = origExtMatch ? origExtMatch[0] : '.xlsx';
  return `${trimmed}${fallbackExt}`;
}

function RenameExcelFileBody({
  file,
  existingFiles,
  onClose,
}: {
  file: ExcelUploadFile;
  existingFiles: ExcelUploadFile[];
  onClose: () => void;
}) {
  const { showToast } = useToast();
  const renameMutation = useRenameExcelFile();
  const [nameInput, setNameInput] = useState(file.fileName);

  const resolvedName = useMemo(
    () => resolveRenamedFileName(nameInput, file.fileName),
    [nameInput, file.fileName]
  );

  const hasInvalidChars = /[\\/:*?"<>|]/.test(nameInput);
  const isUnchanged = resolvedName === file.fileName;
  const isDuplicate = useMemo(() => {
    const key = resolvedName.trim().toLowerCase();
    if (!key) return false;
    return existingFiles.some((f) => f.id !== file.id && f.fileKey === key);
  }, [existingFiles, file.id, resolvedName]);

  const canSubmit =
    Boolean(resolvedName) &&
    !hasInvalidChars &&
    !isDuplicate &&
    !isUnchanged &&
    !renameMutation.isPending;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedName) {
      showToast('Nama file baru wajib diisi.', 'warning');
      return;
    }
    if (hasInvalidChars) {
      showToast(
        'Nama file tidak boleh mengandung karakter khusus (\\ / : * ? " < > |).',
        'warning'
      );
      return;
    }
    if (isDuplicate) {
      showToast(
        `Nama file "${resolvedName}" sudah digunakan oleh file Excel Root lain.`,
        'warning'
      );
      return;
    }
    if (isUnchanged) {
      onClose();
      return;
    }

    try {
      const res = await renameMutation.mutateAsync({
        id: file.id,
        fileName: resolvedName,
      });
      showToast(res.message || 'Nama file Excel berhasil diperbarui.', 'success');
      onClose();
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Gagal mengubah nama file Excel.',
        'error'
      );
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={
        <span className="inline-flex items-center gap-2">
          <FilePenLine className="h-5 w-5 text-[var(--brand-primary)]" />
          <span>Rename File Excel Root</span>
        </span>
      }
      subtitle="Ubah nama file di daftar Root File Excel Aktif."
      footer={
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={renameMutation.isPending}
            onClick={onClose}
            className="rounded-xl border border-[var(--border-color)] px-3.5 py-2 text-xs font-semibold text-[var(--text-secondary)]"
          >
            Batal
          </button>
          <button
            type="submit"
            form="admin-rename-excel-form"
            disabled={!canSubmit}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--brand-primary)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--brand-primary-dark)] disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            <span>
              {renameMutation.isPending ? 'Menyimpan...' : 'Simpan Nama Baru'}
            </span>
          </button>
        </div>
      }
    >
      <form
        id="admin-rename-excel-form"
        onSubmit={(e) => void handleSubmit(e)}
        className="space-y-3"
      >
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          <p>
            Seluruh baris transaksi &amp; bukti resi tetap aman. Kunci sinkronisasi
            otomatis disesuaikan ke nama file baru untuk kebutuhan rewrite nanti.
          </p>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Nama File Lama
          </label>
          <p className="break-all rounded-xl border border-[var(--border-color)] bg-[var(--bg-page)]/60 px-3 py-2 font-mono text-xs text-[var(--text-muted)]">
            {file.fileName}
          </p>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-semibold text-[var(--text-secondary)]">
            Nama File Baru *
          </label>
          <input
            type="text"
            required
            autoFocus
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder="Contoh: pay-12.12.26.xlsx"
            className={cn(
              FIELD_INPUT_CLS,
              'font-mono',
              (hasInvalidChars || isDuplicate) && 'border-rose-400'
            )}
          />
          {hasInvalidChars ? (
            <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
              Tidak boleh mengandung karakter \ / : * ? &quot; &lt; &gt; |
            </p>
          ) : isDuplicate ? (
            <p className="mt-1 text-[11px] text-rose-600 dark:text-rose-400">
              Nama file &quot;{resolvedName}&quot; sudah dipakai file Excel Root lain.
            </p>
          ) : resolvedName && resolvedName !== nameInput.trim() ? (
            <p className="mt-1 text-[11px] text-[var(--text-muted)]">
              Akan disimpan sebagai:{' '}
              <strong className="font-mono text-[var(--text-primary)]">
                {resolvedName}
              </strong>
            </p>
          ) : (
            <p className="mt-1 text-[10px] text-[var(--text-muted)]">
              Ekstensi (.xlsx / .xls / .csv) otomatis dipertahankan jika tidak ditulis.
            </p>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function RenameExcelFileModal({
  open,
  onClose,
  file,
  existingFiles,
}: RenameExcelFileModalProps) {
  if (!open || !file) return null;
  return (
    <RenameExcelFileBody
      key={file.id}
      file={file}
      existingFiles={existingFiles}
      onClose={onClose}
    />
  );
}
