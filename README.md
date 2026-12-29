# My Daily Life — Personal Daily Planner & Finance Tracker

Aplikasi web responsif untuk mengelola aktivitas harian, perencanaan jadwal (dengan checklist bukti & histori perubahan), pencatatan pemasukan/pengeluaran terpadu di timeline, evaluasi malam, riwayat & pencarian pintar, serta laporan produktivitas mingguan & bulanan menggunakan zona waktu **WITA (`Asia/Makassar`, UTC+8)**.

## Fitur Utama

1. **Dashboard Utama** — tanggal & hari otomatis, jam real-time WITA, sapaan waktu, ringkasan jadwal (total, selesai, belum terlaksana, berubah, persentase produktivitas), saldo harian, progress bar, dan grafik donat.
2. **Perencanaan Jadwal Harian** — tambah, edit, hapus, pindah tanggal, prioritas (tinggi/sedang/rendah), lokasi opsional, kategori, catatan, serta tombol **Isi Contoh Jadwal**.
3. **Checklist Bukti Pelaksanaan** — centang langsung berubah menjadi `SELESAI` dengan cap waktu aktual WITA. Status lengkap: `Belum dikerjakan`, `Sedang dikerjakan`, `Selesai`, dan `Tidak terlaksana` (wajib alasan). Jadwal yang lewat waktu **tidak pernah** otomatis ditandai selesai.
4. **Catatan Perubahan Jadwal** — menyimpan rencana awal secara permanen (tidak dihapus/ditimpa), jadwal baru, waktu perubahan dibuat, alasan perubahan, dan catatan tambahan. Dilengkapi label **Berubah** & modal perbandingan sebelum/sesudah.
5. **Keuangan Terpadu & Timeline Harian** — input pemasukan (hijau) & pengeluaran (merah) langsung dari halaman Jadwal Harian maupun menu Keuangan, terurut otomatis berdasarkan jam bersama kegiatan harian. Transaksi **tidak dihitung** dalam persentase produktivitas.
6. **Evaluasi Harian** — formulir malam lengkap dengan 7 pertanyaan reflektif + catatan bebas + tombol tarik ringkasan otomatis dari data hari itu.
7. **Riwayat & Pencarian Pintar** — cari sebagian teks pada tanggal, nama kegiatan/transaksi, kategori, nominal (misal `15000` atau `15.000`), alasan, maupun status. Filter cepat: Hari Ini, Kemarin, Minggu Ini, Bulan Ini, Rentang Tanggal, dan Semua Waktu.
8. **Laporan Mingguan & Bulanan** — grafik produktivitas harian, perbandingan pemasukan vs pengeluaran, komposisi pengeluaran per kategori, dan tabel ringkasan harian (bisa dicetak).
9. **Integrasi Alarm & Kalender HP** —
   - Ekspor **`.ics`** per jadwal maupun satu hari penuh (dengan zona waktu `Asia/Makassar` dan pengingat `VALARM`) untuk **Google Calendar** & **Apple Calendar**.
   - Tombol **Setel Alarm HP** khusus Android Chrome (membuka aplikasi Jam bawaan HP lewat *Android Intent* dengan jam & label terisi otomatis).
   - **Pengingat Suara In-App & Notifikasi Browser** saat web dibuka.
10. **Penyimpanan & Backup Lengkap** —
    - Login/Registrasi multi-akun terisolasi (`bcryptjs` + JWT Cookie `HttpOnly`).
    - Mode **Cloud Sync** menggunakan **Neon PostgreSQL** di Vercel.
    - Otomatis berjalan dalam **Mode Lokal Browser** apabila `DATABASE_URL` / `JWT_SECRET` belum diset (cocok untuk uji coba cepat sebelum menyambungkan database).
    - Ekspor **Excel (`.xlsx`) multi-sheet**, **CSV UTF-8**, serta **Backup & Restore JSON**.

---

## Struktur File

```text
my-daily-life/
├── api/
│   └── index.js         # Entry Vercel Serverless Function
├── db/
│   └── schema.sql       # Skema SQL referensi (tabel otomatis dibuat server saat jalan)
├── public/
│   ├── index.html       # Halaman utama & seluruh komponen modal
│   ├── app.js           # Logika aplikasi lengkap (WITA, timeline, chart, ekspor, alarm)
│   ├── styles.css       # Styling tambahan, timeline rail, animasi, print
│   ├── manifest.json    # Manifest PWA (Add to Home Screen)
│   └── icon.svg         # Ikon aplikasi
├── server.js            # Express API + autentikasi JWT + koneksi Neon PostgreSQL
├── package.json
├── vercel.json          # Konfigurasi routing Vercel (/api -> serverless, / -> public)
├── .env.example
├── .gitignore
└── README.md
```

---

## Panduan Deploy ke GitHub & Vercel (+ Neon PostgreSQL)

### 1. Siapkan Database Neon PostgreSQL
1. Masuk ke dashboard **Neon** (`console.neon.tech`), buat project baru (misal `my-daily-life`, region terdekat seperti Singapore `ap-southeast-1`).
2. Salin **Connection String** (berawalan `postgresql://...`). Tabel akan dibuat **secara otomatis** oleh aplikasi saat pertama kali terhubung (Anda tidak wajib menjalankan `db/schema.sql` manual, meski file referensi tetap disediakan).

### 2. Upload ke GitHub (`izumi72`)
1. Buat repository baru di GitHub: **`my-daily-life`** (boleh *Private* atau *Public*, kosongkan README).
2. Ekstrak file ZIP ini, buka PowerShell di dalam folder `my-daily-life`, lalu jalankan:
   ```powershell
   git init
   git add .
   git commit -m "Initial deploy My Daily Life"
   git branch -M main
   git remote add origin https://github.com/izumi72/my-daily-life.git
   git push -u origin main
   ```

### 3. Deploy di Vercel
1. Buka Vercel → **Add New…** → **Project** → Import repository **`izumi72/my-daily-life`**.
2. Biarkan **Framework Preset** = `Other` (atau default otomatis), tidak perlu mengubah *Build Command* / *Output Directory*.
3. Buka bagian **Environment Variables**, tambahkan 2 variabel wajib untuk **Cloud Sync**:
   - `DATABASE_URL` = *(paste connection string dari Neon)*
   - `JWT_SECRET` = *(buat string acak panjang minimal 32 karakter, misalnya dari PowerShell: `[guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')`)*
4. Klik **Deploy**.
5. Setelah aktif, buka URL Vercel Anda → cek indikator di pojok sidebar: harus tertulis **Cloud Sync (Neon)** → klik **Daftar** untuk membuat akun pribadi Anda.

> **Tips:** Jika ingin menambahkan ke layar utama HP, buka link Vercel lewat Chrome (Android) atau Safari (iPhone) → pilih **Add to Home Screen / Tambahkan ke Layar Utama**.

---

## Menjalankan di Laptop (Lokal)

```powershell
npm install
copy .env.example .env
# Edit .env dan isi DATABASE_URL + JWT_SECRET (atau kosongkan untuk Mode Lokal Browser)
npm start
```
Buka `http://localhost:3000`.
