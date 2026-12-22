-- ============================================================
-- STOK GUDANG | PPU - Skema Database PostgreSQL (Neon)
-- Jalankan file ini di Neon SQL Editor (Console -> SQL Editor)
-- ============================================================

-- 1. Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 2. Enum Types
DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('admin', 'supervisor', 'canvasser', 'guest');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TYPE user_role ADD VALUE IF NOT EXISTS 'guest';

DO $$ BEGIN
  CREATE TYPE stock_item_status AS ENUM ('Gudang', 'Alokasi', 'Sell In');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE opname_status AS ENUM ('valid', 'perlu_cek', 'draft');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE announcement_type AS ENUM ('info', 'penting', 'perbaikan');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM ('pending', 'verified', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Profiles (Extends Neon Auth user id)
-- Catatan: Neon Auth menyimpan akun di schema neon_auth.
-- Kolom id menggunakan TEXT agar kompatibel dengan ID user dari Neon Auth / Better Auth.
CREATE TABLE IF NOT EXISTS public.profiles (
  id TEXT PRIMARY KEY,
  username TEXT UNIQUE,            -- username login singkat (misal: admin, army, yusuf, fl-26116248)
  email TEXT UNIQUE,
  full_name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'canvasser',
  spv_name TEXT,                   -- isi nama SPV jika role = 'supervisor' (auto-filter di /payment)
  canvasser_name TEXT,             -- isi nama canvasser jika role = 'canvasser'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_username_lower
  ON public.profiles (LOWER(username))
  WHERE username IS NOT NULL AND username <> '';

-- 4. Master Products
CREATE TABLE IF NOT EXISTS public.products (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,          -- xl, axis, smartfren, dll
  jenis TEXT NOT NULL,             -- kartu-perdana, voucher
  tipe TEXT NOT NULL,              -- kosongan, paket, dompul
  display_group TEXT,              -- opsional: 'axis-reguler', 'axis-ex-school', 'dompul'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_products_filter ON public.products (provider, jenis, tipe);

-- 5. Warehouse Stocks (Ringkasan Stok Gudang per Produk)
CREATE TABLE IF NOT EXISTS public.warehouse_stocks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  product_id UUID NOT NULL UNIQUE REFERENCES public.products(id) ON DELETE CASCADE,
  stok INTEGER NOT NULL DEFAULT 0 CHECK (stok >= 0),
  source_updated_label TEXT,       -- misal "26 November 2026"
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Canvassers
CREATE TABLE IF NOT EXISTS public.canvassers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nama TEXT NOT NULL UNIQUE,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  last_sync_label TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Serial Numbers / MSISDN (Detail per item di Gudang atau Canvasser)
CREATE TABLE IF NOT EXISTS public.serial_numbers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  sn TEXT NOT NULL,
  product_id UUID NOT NULL REFERENCES public.products(id) ON DELETE CASCADE,
  canvasser_id UUID REFERENCES public.canvassers(id) ON DELETE SET NULL,
  lokasi TEXT NOT NULL DEFAULT 'Canvasser', -- 'Gudang' atau 'Canvasser'
  status stock_item_status NOT NULL DEFAULT 'Alokasi',
  alokasi_awal TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (sn, product_id)
);

CREATE INDEX IF NOT EXISTS idx_sn_canvasser ON public.serial_numbers (canvasser_id, status);
CREATE INDEX IF NOT EXISTS idx_sn_product ON public.serial_numbers (product_id, lokasi);
CREATE INDEX IF NOT EXISTS idx_sn_lookup ON public.serial_numbers (sn);

-- 8. Stock Opname Header
CREATE TABLE IF NOT EXISTS public.stock_opnames (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,       -- contoh: SO-20261127-001
  tanggal DATE NOT NULL,
  lokasi TEXT NOT NULL,            -- 'Gudang' atau nama canvasser
  status opname_status NOT NULL DEFAULT 'valid',
  catatan_umum TEXT,
  created_by TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_so_date_loc ON public.stock_opnames (tanggal DESC, lokasi);

-- 9. Stock Opname Detail Items
CREATE TABLE IF NOT EXISTS public.stock_opname_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  opname_id UUID NOT NULL REFERENCES public.stock_opnames(id) ON DELETE CASCADE,
  product_name TEXT NOT NULL,
  system_stock INTEGER NOT NULL DEFAULT 0,
  physical_stock INTEGER NOT NULL DEFAULT 0,
  variance INTEGER GENERATED ALWAYS AS (physical_stock - system_stock) STORED,
  note TEXT DEFAULT ''
);

CREATE INDEX IF NOT EXISTS idx_so_items_opname ON public.stock_opname_items (opname_id);

-- 10a. Root Uploaded Excel Files (Setiap file Excel menjadi induk/root data)
CREATE TABLE IF NOT EXISTS public.excel_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  file_key TEXT NOT NULL UNIQUE,   -- nama file lowercase untuk deteksi nama sama (rewrite)
  file_name TEXT NOT NULL,         -- nama file asli (misal Payment-Nov2026.xlsx)
  file_size INTEGER NOT NULL DEFAULT 0,
  detected_sheets TEXT DEFAULT '',
  payments_count INTEGER NOT NULL DEFAULT 0,
  gudang_count INTEGER NOT NULL DEFAULT 0,
  canvasser_items_count INTEGER NOT NULL DEFAULT 0,
  opname_count INTEGER NOT NULL DEFAULT 0,
  uploaded_by TEXT DEFAULT 'Admin',
  upload_count INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Payments & Resi (Object Storage cloudra.id)
-- Menggunakan TEXT untuk status agar fleksibel untuk pengembangan status lanjutan
-- Status awal: 'belum_upload' | 'sudah_upload'
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,       -- contoh: PAY-20261128-001
  row_no INTEGER,                  -- kolom "No" dari Excel
  tanggal DATE NOT NULL,           -- kolom "Last Update" dari Excel
  spv TEXT DEFAULT '',             -- kolom "SPV" dari Excel
  canvasser_id TEXT DEFAULT '',    -- kolom "Canvasser ID" (misal FL-26116248)
  canvasser_name TEXT NOT NULL,    -- kolom "Canvasser Name"
  product_id TEXT DEFAULT '',      -- kolom "Product ID" (misal 2609002335)
  product_name TEXT DEFAULT '',    -- kolom "Product Name"
  total_product INTEGER NOT NULL DEFAULT 0 CHECK (total_product >= 0), -- kolom "Total Product"
  metode TEXT NOT NULL DEFAULT 'Transfer Bank', -- Transfer Bank, Tunai, QRIS, Giro
  nominal BIGINT NOT NULL DEFAULT 0 CHECK (nominal >= 0),              -- kolom "Total Payment"
  status TEXT NOT NULL DEFAULT 'belum_upload',  -- 'belum_upload' | 'sudah_upload'
  sender_name TEXT DEFAULT '',     -- nama pengirim transfer (wajib saat upload resi)
  transfer_date DATE,              -- tanggal transfer (wajib saat upload resi)
  catatan TEXT DEFAULT '',
  import_key TEXT UNIQUE,          -- kunci unik untuk upsert/rewrite dari Excel
  source_file_id UUID REFERENCES public.excel_uploads(id) ON DELETE CASCADE,
  source_file_name TEXT DEFAULT '',
  resi_key TEXT,                   -- object key di bucket cloudra.id S3 (misal payments/SPV/YYYY-MM-DD/...)
  resi_filename TEXT,              -- nama file asli
  resi_mime_type TEXT,             -- image/jpeg, image/png, application/pdf, dll
  resi_size INTEGER,               -- ukuran file (bytes)
  resi_storage TEXT DEFAULT 's3',  -- 's3' (cloudra.id) atau 'local'
  created_by TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT 'Admin',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_date ON public.payments (tanggal DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_spv ON public.payments (spv);
CREATE INDEX IF NOT EXISTS idx_payments_canvasser ON public.payments (canvasser_name);
CREATE INDEX IF NOT EXISTS idx_payments_canvasser_id ON public.payments (canvasser_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments (status);
CREATE INDEX IF NOT EXISTS idx_payments_source_file ON public.payments (source_file_id);

-- 10b. Standalone / Pre-Upload Bukti Payment (tersimpan meski Excel belum di-upload, auto-match saat Excel masuk)
CREATE TABLE IF NOT EXISTS public.payment_uploads (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kode TEXT NOT NULL UNIQUE,           -- contoh: UPL-20261220-001-ABCD
  target_date DATE NOT NULL,           -- Peruntukan Tanggal (dicocokkan dengan public.payments.tanggal)
  spv TEXT DEFAULT '',
  canvasser_id TEXT DEFAULT '',
  canvasser_name TEXT NOT NULL,        -- Nama Canvasser (dicocokkan dengan public.payments.canvasser_name/id)
  sender_name TEXT NOT NULL,           -- Nama Pengirim (wajib)
  transfer_date DATE NOT NULL,         -- Tanggal Transfer (default mengikuti target_date)
  catatan TEXT DEFAULT '',
  resi_key TEXT NOT NULL,              -- object key di bucket cloudra.id S3 atau lokal
  resi_filename TEXT NOT NULL,
  resi_mime_type TEXT NOT NULL,
  resi_size INTEGER NOT NULL DEFAULT 0,
  resi_storage TEXT NOT NULL DEFAULT 's3',
  match_status TEXT NOT NULL DEFAULT 'menunggu_excel', -- 'menunggu_excel' | 'matched'
  matched_at TIMESTAMPTZ,
  matched_count INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_by_name TEXT DEFAULT 'User',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payment_uploads_date_status
  ON public.payment_uploads (target_date DESC, match_status);
CREATE INDEX IF NOT EXISTS idx_payment_uploads_canvasser
  ON public.payment_uploads (LOWER(canvasser_name));
CREATE INDEX IF NOT EXISTS idx_payment_uploads_spv
  ON public.payment_uploads (spv);
CREATE INDEX IF NOT EXISTS idx_payment_uploads_resi_key
  ON public.payment_uploads (resi_key);

-- 10c. Master Database Karyawan (Canvasser, SPV, Admin, Gudang)
CREATE TABLE IF NOT EXISTS public.employees (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  employee_code TEXT DEFAULT '',          -- ID Karyawan / Canvasser ID (misal FL-26116248)
  full_name TEXT NOT NULL,                -- Nama Lengkap Karyawan
  position TEXT NOT NULL DEFAULT 'Canvasser', -- Jabatan: Canvasser, Supervisor, Admin, Gudang, dll
  spv_name TEXT DEFAULT '',               -- Nama SPV (untuk Canvasser)
  phone TEXT DEFAULT '',                  -- No. HP / WhatsApp
  username TEXT DEFAULT '',               -- Username login akun (untuk auto-match Kelola User)
  status TEXT NOT NULL DEFAULT 'aktif',   -- 'aktif' | 'nonaktif'
  join_date DATE,                         -- Tanggal masuk (opsional)
  notes TEXT DEFAULT '',                  -- Catatan tambahan
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_employees_name_lower
  ON public.employees (LOWER(full_name));
CREATE INDEX IF NOT EXISTS idx_employees_code_lower
  ON public.employees (LOWER(employee_code))
  WHERE employee_code IS NOT NULL AND employee_code <> '';
CREATE INDEX IF NOT EXISTS idx_employees_username_lower
  ON public.employees (LOWER(username))
  WHERE username IS NOT NULL AND username <> '';
CREATE INDEX IF NOT EXISTS idx_employees_spv
  ON public.employees (spv_name);
CREATE INDEX IF NOT EXISTS idx_employees_status
  ON public.employees (status);

-- 11. Announcements (Pengumuman Pusat Informasi)
CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul TEXT NOT NULL,
  isi TEXT NOT NULL,
  tipe announcement_type NOT NULL DEFAULT 'info',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 12. Sync Metadata & Audit Logs (Riwayat File Excel & Sinkronisasi)
CREATE TABLE IF NOT EXISTS public.sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,            -- 'firebase_bridge', 'excel_upload', 'google_sheets'
  file_name TEXT DEFAULT '',       -- nama file Excel/CSV yang diupload admin
  file_size INTEGER DEFAULT 0,     -- ukuran file dalam bytes
  sync_mode TEXT DEFAULT 'upsert', -- 'upsert' atau 'replace'
  detected_sheets TEXT DEFAULT '', -- daftar sheet yang terbaca
  last_update_label TEXT,
  gudang_count INTEGER DEFAULT 0,
  canvasser_items_count INTEGER DEFAULT 0,
  payments_count INTEGER DEFAULT 0,
  opname_count INTEGER DEFAULT 0,
  uploaded_by TEXT DEFAULT 'Admin',
  status TEXT NOT NULL DEFAULT 'success',
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed contoh pengumuman awal
INSERT INTO public.announcements (judul, isi, tipe)
SELECT
  'Upgrade Sistem V3.1 (Next.js + Neon + Cloudra S3)',
  'Sistem STOK GUDANG | PPU kini berjalan di Neon PostgreSQL + Neon Auth, serta mendukung menu Payment dengan upload file resi ke Object Storage cloudra.id.',
  'info'
WHERE NOT EXISTS (
  SELECT 1 FROM public.announcements
  WHERE judul = 'Upgrade Sistem V3.1 (Next.js + Neon + Cloudra S3)'
);
