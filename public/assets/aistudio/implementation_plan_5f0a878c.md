# Rencana Desain Ulang UI Mobile-First (`PLAN LIQUID 3`)

Fokus pembaruan ini adalah membuat aplikasi nyaman dipakai di layar HP (mobile 375px–430px) dengan minimal scroll, area sentuh nyaman (`>= 44px`), teks keterangan ultra-singkat, sambil tetap menjaga layout multi-kolom yang rapi di desktop. Logika Firebase, Master Data, BrainAI, Shift, dan Sync Google Sheets/Excel tidak diubah.

## 1. Map: Sidebar Ringkas dengan Tab per Line (`/src/components/LiveMapView.tsx`, `/src/styles/map.css`)
- **Tab per Line di Sidebar**: Ubah daftar stasiun kerja yang sebelumnya memanjang ke bawah menjadi **tab segmen ringkas** (`Line A`, `Line B`, `Line C`, `Lainnya`). Hanya daftar stasiun pada tab aktif yang ditampilkan sehingga nyaris tanpa scroll vertikal.
- **Kontrol Global Ringkas**: Satukan tombol cepat `Run All / All Off` dan `Ready All / All Off` menjadi 2 baris ringkas plus 1 baris ringkasan angka (`Mesin X/Y · CQI A/B`).
- **Legenda & Teks Peta Minimal**: Hapus teks petunjuk panjang (`.map-clarity-hint`), pertahankan legenda warna singkat dan counter ringkas `Run · Ready · Slot`.

## 2. Dashboard: Bubble Mengambang Penyimpanan Sementara (`/src/components/ConfigWorkspaceView.tsx`, `/src/styles/config.css`)
- **Bubble Transit Mengambang (Mobile `< 1024px`)**:
  - Sembunyikan kotak besar `PENYIMPANAN SEMENTARA` dari atas daftar kartu CQI agar kartu CQI langsung terlihat di layar pertama.
  - Tampilkan **Bubble Mengambang** di pojok kanan bawah (di atas bottom bar) yang menampilkan status singkat: mis. `Transit · 2 Mesin · 1 MP` (atau ikon `✓ Transit` saat kosong).
  - Mengetuk bubble membuka **Bottom Sheet / Drawer** berisi daftar mesin & manpower sisa dengan dukungan **tap-to-assign** (ketuk item lalu pilih kartu CQI tujuan) agar mudah dipakai di layar sentuh HP selain drag-and-drop.
- **Desktop (`>= 1024px`)**: Tetap mempertahankan panel dock kiri yang rapi dengan teks header dipersingkat menjadi `Transit` tanpa subjudul panjang.
- **Header & Strip Dashboard Ringkas**: Hapus deskripsi panjang `.dash-sub-desc` dan `.dash-leg-note`, tampilkan judul, ringkasan `X CQI · Y Mesin`, tombol aksi (`+ CQI`, `Undo`, `Redo`, `Reset`), serta indikator status singkat (`Seimbang` / `Overload` / `Kurang MP`).

## 3. Manpower (Step 1): Tab Cepat per Kategori (`/src/components/ConfigWorkspaceView.tsx`, `/src/styles/config.css`)
- **Tab Kategori Mobile (`<= 991px`)**: Tambahkan tab segmen `Core`, `OT/WW`, `NC/LS`, dan `Khusus` beserta jumlah masing-masing, sehingga operator hanya melihat satu kategori aktif dalam satu waktu tanpa scroll panjang ke bawah. Di desktop (`>= 992px`), keempat kolom tetap tampil berdampingan.
- **Banner & Kartu Statistik Ringkas**:
  - Hapus paragraf panduan panjang pada `.step-clarity-banner`, ganti dengan 1 baris ringkas (`Shift X · Core 12/12 Cukup · 5 NC + 6 LS`).
  - Perkecil padding kartu metrik atas pada mobile agar lebih padat dan rapi.

## 4. Output (Step 3) & Modal Sync Google Sheets (`/src/components/ConfigWorkspaceView.tsx`, `/src/components/SheetsConfirmModal.tsx`, `/src/styles/auth.css`, `/src/styles/config.css`)
- **Halaman Output Lebih Simpel**:
  - Hapus teks subjudul `.output-sub-desc`, ringkas bar tanggal & shift agar pas tanpa label berlebihan, serta persingkat summary strip menjadi `Tanggal · Shift · X CQI · Y Mesin`.
  - Buat tombol aksi bawah (`WhatsApp`, `Excel`, `Sync Sheets`, `Buka Sheets`) tersusun rapi dengan ukuran sentuh nyaman di HP.
- **Modal Sync Google Sheets Sederhana**:
  - Hapus paragraf penjelasan panjang pada `SheetsConfirmModal`.
  - Tampilkan hanya judul `Sync Google Sheets`, ringkasan singkat (`Periode`, `Ringkasan CQI/Mesin`, `Nama File`, tautan `Buka File →` jika ada), serta tombol `Batal` dan `Sync Sekarang`.
  - Sesuaikan tampilan modal di layar mobile agar nyaman dibaca dan ditekan.

## 5. Verifikasi
- Jalankan `compile_applet` dan `lint_applet` untuk memastikan tidak ada error TypeScript atau CSS.
- Restart dev server dan uji respons halaman utama serta aset aplikasi.
