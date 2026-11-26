# STOK GUDANG | PPU (V3)

Upgrade arsitektur dari HTML/JS statis (branch `main`) ke stack modern **Next.js (App Router) + TypeScript + Tailwind CSS + TanStack Query + Supabase PostgreSQL** pada branch `v3-nextjs`.

## Fitur Utama V3
- **Ringkasan Stok (`/`)**: Filter Kartu Perdana/Voucher × Kosongan/Paket, kartu stok gudang per provider (termasuk Axis Reguler, Axis ex School, Dompul), grid stok canvasser, modal QR Code MSISDN/SN, notifikasi update harian, dan pusat pengumuman.
- **Dashboard Rincian (`/dashboard`)**: KPI summary, tabel collapsible stok gudang & stok canvasser dengan pencarian cepat dan **Export Excel (`.xlsx`)**.
- **Detail Canvasser (`/canvasser/[name]`)**: Rincian alokasi, sell in, serta modal QR Code & daftar MSISDN/SN dengan fitur cari & salin.
- **Rekap Stock Opname (`/stock-opname`)**: Pencatatan SO permanen (tersimpan di PostgreSQL Supabase, atau fallback lokal `data/local-opnames.json` saat mode bridge), hitung selisih otomatis, edit/hapus laporan, filter tanggal/lokasi, dan Export Excel.
- **Import Excel & Sinkronisasi (`/sync`)**: Upload file `.xlsx`/`.csv` dengan preview, tombol migrasi 1-klik dari Firebase RTDB ke Supabase, dan endpoint webhook untuk **Google Sheets (Apps Script)**.
- **Autentikasi & Keamanan**: Endpoint Firebase tidak lagi terekspos di sisi browser (ditarik melalui server-side API route), dilengkapi Supabase Auth + Row Level Security (RLS) di `supabase/schema.sql`.

## Cara Menjalankan (Lokal)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Buka `http://localhost:3000`.

### 1. Mode Bridge (Langsung Jalan Tanpa Setup Supabase)
Jika `NEXT_PUBLIC_SUPABASE_URL` di `.env.local` masih kosong, aplikasi otomatis berjalan dalam **Mode Firebase Bridge**:
- Data stok diambil aman dari server (`/api/stock`) menggunakan `FIREBASE_RTDB_ENDPOINT`.
- Riwayat Stock Opname tetap tersimpan permanen di file lokal `data/local-opnames.json`.

### 2. Migrasi Penuh ke Supabase PostgreSQL
1. Buat project baru di [Supabase](https://supabase.com).
2. Buka **SQL Editor**, lalu jalankan isi file `supabase/schema.sql`.
3. Isi `.env.local` dengan `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, dan `SYNC_API_SECRET`.
4. Buat user admin di **Supabase Dashboard → Authentication → Users**.
5. Buka halaman `/sync` lalu klik **Sinkronkan Data Firebase ke Supabase** (atau upload file Excel/CSV Anda).

### 3. Sinkronisasi Otomatis dari Google Sheets
Buka file `scripts/google-apps-script-sync.gs`, tempel di **Extensions → Apps Script** pada Google Sheets Anda, lalu isi `API_URL` dan `SYNC_SECRET`.
