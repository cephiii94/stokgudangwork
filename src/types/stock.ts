export type DataSourceMode = 'supabase' | 'firebase_bridge' | 'fallback';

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
  id: string; // MSISDN or Serial Number
  status: 'Alokasi' | 'Sell In' | 'Gudang' | string;
  alokasiAwal?: string | null;
}

export interface CanvasserProductGroup {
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
  supabaseConfigured: boolean;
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

export interface SyncPayload {
  source: 'google_sheets' | 'excel_upload' | 'firebase_bridge' | 'manual';
  lastUpdate?: string;
  gudang: GudangItem[];
  canvasserItems: SyncCanvasserRawItem[];
}
