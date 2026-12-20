-- ============================================================
-- STOK GUDANG | PPU - Skema Database PostgreSQL (Supabase)
-- Jalankan file ini di Supabase SQL Editor (Dashboard -> SQL Editor)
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

-- 3. Profiles (Extends Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'canvasser',
  canvasser_name TEXT, -- isi nama canvasser jika role = 'canvasser'
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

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
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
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

-- 10. Announcements (Pengumuman Pusat Informasi)
CREATE TABLE IF NOT EXISTS public.announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  judul TEXT NOT NULL,
  isi TEXT NOT NULL,
  tipe announcement_type NOT NULL DEFAULT 'info',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 11. Sync Metadata & Audit Logs
CREATE TABLE IF NOT EXISTS public.sync_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  source TEXT NOT NULL,            -- 'firebase_bridge', 'excel_upload', 'google_sheets'
  last_update_label TEXT,
  gudang_count INTEGER DEFAULT 0,
  canvasser_items_count INTEGER DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'success',
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================
-- ROW LEVEL SECURITY (RLS) POLICIES
-- ============================================================
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.warehouse_stocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.canvassers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.serial_numbers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_opnames ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_opname_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sync_logs ENABLE ROW LEVEL SECURITY;

-- Helper function cek role admin/supervisor
CREATE OR REPLACE FUNCTION public.is_admin_or_supervisor()
RETURNS BOOLEAN AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role IN ('admin', 'supervisor')
  );
$$ LANGUAGE sql SECURITY DEFINER STABLE;

-- Profiles: user bisa baca profil sendiri, admin bisa baca semua
DROP POLICY IF EXISTS "profiles_read_own" ON public.profiles;
CREATE POLICY "profiles_read_own" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_admin_or_supervisor());

-- Products, Warehouse, Canvassers, Announcements: semua user login bisa membaca
DROP POLICY IF EXISTS "products_read_auth" ON public.products;
CREATE POLICY "products_read_auth" ON public.products
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "warehouse_read_auth" ON public.warehouse_stocks;
CREATE POLICY "warehouse_read_auth" ON public.warehouse_stocks
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "canvassers_read_auth" ON public.canvassers;
CREATE POLICY "canvassers_read_auth" ON public.canvassers
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "announcements_read_auth" ON public.announcements;
CREATE POLICY "announcements_read_auth" ON public.announcements
  FOR SELECT USING (auth.role() = 'authenticated' AND is_active = TRUE);

-- Serial Numbers: Admin/Supervisor lihat semua; Canvasser hanya lihat milik sendiri
DROP POLICY IF EXISTS "sn_read_role" ON public.serial_numbers;
CREATE POLICY "sn_read_role" ON public.serial_numbers
  FOR SELECT USING (
    public.is_admin_or_supervisor()
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      JOIN public.canvassers c ON LOWER(c.nama) = LOWER(p.canvasser_name)
      WHERE p.id = auth.uid() AND c.id = serial_numbers.canvasser_id
    )
  );

-- Stock Opname: Authenticated bisa baca; Admin/Supervisor bisa tulis/edit/hapus
DROP POLICY IF EXISTS "so_read_auth" ON public.stock_opnames;
CREATE POLICY "so_read_auth" ON public.stock_opnames
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "so_write_admin" ON public.stock_opnames;
CREATE POLICY "so_write_admin" ON public.stock_opnames
  FOR ALL USING (public.is_admin_or_supervisor())
  WITH CHECK (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "so_items_read_auth" ON public.stock_opname_items;
CREATE POLICY "so_items_read_auth" ON public.stock_opname_items
  FOR SELECT USING (auth.role() = 'authenticated');

DROP POLICY IF EXISTS "so_items_write_admin" ON public.stock_opname_items;
CREATE POLICY "so_items_write_admin" ON public.stock_opname_items
  FOR ALL USING (public.is_admin_or_supervisor())
  WITH CHECK (public.is_admin_or_supervisor());

DROP POLICY IF EXISTS "sync_logs_read_admin" ON public.sync_logs;
CREATE POLICY "sync_logs_read_admin" ON public.sync_logs
  FOR SELECT USING (public.is_admin_or_supervisor());

-- Trigger otomatis buat profil saat user daftar di Supabase Auth
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', split_part(NEW.email, '@', 1)),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'admin')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

-- Seed contoh pengumuman awal
INSERT INTO public.announcements (judul, isi, tipe)
VALUES (
  'Upgrade Sistem V3 (Next.js + Supabase)',
  'Sistem STOK GUDANG | PPU kini mendukung autentikasi, Stock Opname permanen, Import Excel/CSV, serta sinkronisasi Google Sheets.',
  'info'
)
ON CONFLICT DO NOTHING;
