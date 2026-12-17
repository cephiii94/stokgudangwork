export type DataSourceMode = 'neon' | 'firebase_bridge' | 'fallback';

export interface GudangItem {
  id?: string;
  nama: string;
  provider: string; // xl, axis, smartfren, etc.
  jenis: string;    // kartu-perdana, voucher
  tipe: string;     // kosongan, paket, dompul
  stok: number;
  displayGroup?: string | null;
}

export interface SerialNumberItem {
  rowId?: string; // UUID row in public.serial_numbers (when backed by Neon)
  id: string; // MSISDN or Serial Number
  status: 'Alokasi' | 'Sell In' | 'Gudang' | string;
  alokasiAwal?: string | null;
}

export interface CanvasserProductGroup {
  productId?: string;
  nama: string;
  provider: string;
  jenis: string;
  tipe: string;
  lokasi: 'Canvasser' | 'Gudang';
  canvasser: string;
  items: SerialNumberItem[];
}

export interface Announcement {
  id: string;
  judul: string;
  isi: string;
  tipe: 'info' | 'penting' | 'perbaikan' | string;
  tanggal: string;
}

export interface UpdateTimestamps {
  gudang: string | null;
  canvassers: Record<string, string>;
}

export interface StockDataset {
  source: DataSourceMode;
  databaseConfigured: boolean;
  authConfigured: boolean;
  storageConfigured: boolean;
  gudangSummary: GudangItem[];
  canvasserProducts: CanvasserProductGroup[];
  gudangSerialNumbers: Record<string, SerialNumberItem[]>;
  announcements: Announcement[];
  updateTimestamps: UpdateTimestamps;
  fetchedAt: string;
}

export interface StockOpnameItem {
  id?: string;
  name: string;
  system: number;
  physical: number;
  variance?: number;
  note: string;
}

export interface StockOpnameRecord {
  id: string;
  kode: string;
  date: string; // YYYY-MM-DD
  location: string; // 'Gudang' or canvasser name
  status: 'valid' | 'perlu_cek' | 'draft';
  catatanUmum?: string;
  createdByName?: string;
  createdAt?: string;
  items: StockOpnameItem[];
}

export type PaymentStatus = 'belum_upload' | 'sudah_upload';

export interface PaymentRecord {
  id: string;
  kode: string;
  rowNo: number | null;
  date: string; // YYYY-MM-DD (Last Update)
  spv: string;
  canvasserId: string;
  canvasserName: string;
  productId: string;
  productName: string;
  totalProduct: number;
  metode: string; // Transfer Bank, Tunai, QRIS, Giro
  nominal: number; // Total Payment
  status: PaymentStatus;
  senderName: string;
  transferDate: string | null; // YYYY-MM-DD
  catatan: string;
  importKey?: string | null;
  sourceFileId?: string | null;
  sourceFileName?: string;
  resiKey: string | null;
  resiFilename: string | null;
  resiMimeType: string | null;
  resiSize: number | null;
  resiStorage: 's3' | 'local' | null;
  createdByName: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SyncCanvasserRawItem {
  canvasser: string;
  nama: string;
  provider: string;
  jenis: string;
  tipe: string;
  sn: string;
  status: string;
  alokasi?: string;
}

export interface SyncPaymentRawItem {
  rowNo?: number;
  date: string; // YYYY-MM-DD
  spv?: string;
  canvasserId: string;
  canvasserName: string;
  productId: string;
  productName: string;
  totalProduct: number;
  nominal: number;
  metode?: string;
  catatan?: string;
}

export interface SyncOpnameRawItem {
  kode?: string;
  date: string; // YYYY-MM-DD
  location: string;
  productName: string;
  system: number;
  physical: number;
  note?: string;
}

export type SyncMode = 'upsert' | 'replace';

export type DetectedExcelCategory =
  | 'payment'
  | 'stok'
  | 'canvasser'
  | 'opname'
  | 'master';

export interface SyncPayload {
  source: 'google_sheets' | 'excel_upload' | 'firebase_bridge' | 'manual';
  mode?: SyncMode;
  lastUpdate?: string;
  fileName?: string;
  fileSize?: number;
  detectedCategory?: DetectedExcelCategory;
  detectionReason?: string;
  gudang: GudangItem[];
  canvasserItems: SyncCanvasserRawItem[];
  payments?: SyncPaymentRawItem[];
  opnameItems?: SyncOpnameRawItem[];
  detectedSheets?: string[];
  warnings?: string[];
}

export interface SyncLogEntry {
  id: string;
  source: string;
  fileName: string;
  fileSize: number;
  syncMode: string;
  detectedSheets: string;
  lastUpdateLabel: string | null;
  gudangCount: number;
  canvasserItemsCount: number;
  paymentsCount: number;
  opnameCount: number;
  uploadedBy: string;
  status: string;
  message: string | null;
  createdAt: string;
}

export interface ExcelUploadFile {
  id: string;
  fileKey: string;
  fileName: string;
  fileSize: number;
  detectedSheets: string;
  paymentsCount: number;
  gudangCount: number;
  canvasserItemsCount: number;
  opnameCount: number;
  uploadedResiCount?: number;
  totalPaymentNominal?: number;
  uploadedBy: string;
  uploadCount: number;
  createdAt: string;
  updatedAt: string;
}
