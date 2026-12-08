# STOK GUDANG | PPU (V3.1)

Aplikasi manajemen stok gudang & canvasser berbasis **Next.js (App Router) + TypeScript + Tailwind CSS + TanStack Query + Neon PostgreSQL + Neon Auth + Object Storage cloudra.id (S3)**.

## Fitur Utama V3.1
- **Ringkasan Stok (`/`)**: Filter Kartu Perdana/Voucher × Kosongan/Paket, kartu stok gudang per provider (termasuk Axis Reguler, Axis ex School, Dompul), grid stok canvasser, modal QR Code MSISDN/SN, notifikasi update harian, dan pusat pengumuman.
- **Dashboard Rincian (`/dashboard`)**: KPI summary, tabel collapsible stok gudang & stok canvasser dengan pencarian cepat dan **Export Excel (`.xlsx`)**.
- **Detail Canvasser (`/canvasser/[name]`)**: Rincian alokasi, sell in, serta modal QR Code & daftar MSISDN/SN dengan fitur cari & salin.
- **Rekap Stock Opname (`/stock-opname`)**: Pencatatan SO permanen di Neon PostgreSQL (atau fallback lokal `data/local-opnames.json` saat mode dev), hitung selisih otomatis, edit/hapus laporan, filter tanggal/lokasi, dan Export Excel.
- **Payment & Upload Resi (`/payment`)**: Pencatatan setoran/pembayaran canvasser lengkap dengan verifikasi status (`Menunggu` / `Terverifikasi` / `Ditolak`), upload file resi (JPG/PNG/WebP/PDF maks 10 MB) ke **Object Storage `cloudra.id` (S3)**, serta preview resi aman lewat **Presigned URL**.
- **Import Excel & Sinkronisasi (`/sync`)**: Upload file `.xlsx`/`.csv` dengan preview, tombol migrasi 1-klik dari Firebase RTDB ke Neon, dan endpoint webhook untuk **Google Sheets (Apps Script)**.
- **Autentikasi & Keamanan**: Menggunakan **Neon Auth** (`@neondatabase/auth`) dengan proteksi route di `src/proxy.ts` dan catch-all handler `/api/auth/[...path]`.

## Cara Menjalankan (Lokal)

```bash
npm install
cp .env.example .env.local
npm run dev
```

Buka `http://localhost:3000`.

### 1. Setup Neon PostgreSQL & Neon Auth
1. Buat project baru di [Neon Console](https://console.neon.tech) (disarankan pilih region **Singapore `ap-southeast-1`**).
2. Buka **SQL Editor** di Neon Console, lalu jalankan isi file `neon/schema.sql`.
3. Aktifkan **Auth (Neon Auth)** di Neon Console, lalu salin Auth URL-nya.
4. Isi `.env.local`:
   - `DATABASE_URL` — Connection string PostgreSQL Neon
   - `NEON_AUTH_BASE_URL` — URL Neon Auth dari tab Auth → Configuration
   - `NEON_AUTH_COOKIE_SECRET` — Random secret minimal 32 karakter
   - `SYNC_API_SECRET` — Secret untuk webhook Google Sheets
5. Restart `npm run dev`, lalu buat akun admin pertama melalui `/login` (tab **Daftar Akun**).

### 2. Setup Object Storage `cloudra.id` (S3-Compatible) untuk Resi Payment
Isi variabel berikut di `.env.local` sesuai dashboard `cloudra.id`:
- `S3_ENDPOINT` — URL endpoint S3 bucket (contoh: `https://s3-jak01.storageraya.com`)
- `S3_REGION` — Region bucket
- `S3_BUCKET` — Nama bucket (disarankan **Private Bucket** agar resi hanya bisa diakses lewat Presigned URL)
- `S3_ACCESS_KEY_ID` & `S3_SECRET_ACCESS_KEY` — Credential S3
- `S3_FORCE_PATH_STYLE=true`

*(Jika variabel `S3_*` belum diisi, upload resi di `/payment` otomatis menggunakan fallback lokal di `data/uploads/` untuk keperluan testing dev.)*

### 3. Sinkronisasi Otomatis dari Google Sheets
Buka file `scripts/google-apps-script-sync.gs`, tempel di **Extensions → Apps Script** pada Google Sheets Anda, lalu isi `API_URL` dan `SYNC_SECRET`.
