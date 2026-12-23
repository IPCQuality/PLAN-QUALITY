# PLAN LIQUID 3

Aplikasi perencanaan pembagian mesin CQI dan alokasi shift berbasis web (**PWA**) dengan mesin optimasi **BrainAI**. Berjalan langsung di browser tanpa login dan tanpa ketergantungan backend database — seluruh data tersimpan lokal di perangkat menggunakan `localStorage`.

---

## Fitur Utama

- **Live Map Interaktif** — Pantau status mesin & meja CQI (`ON`/`OFF`), edit tata letak peta, dan lihat hasil alokasi secara visual.
- **BrainAI Optimization Engine** — Pembagian mesin otomatis yang mempertimbangkan aturan klaster, kapasitas riil manpower, jarak fisik lantai produksi, keutuhan workstation, serta riwayat belajar per shift.
- **Manajemen Manpower & Ekspor** — Kelola roster Core, OT, WW, Non-Core, Longshift, QC Passed, Mil-Std, dan Support FG, lalu salin format teks WhatsApp atau ekspor ke **Excel (`.xlsx`)**.
- **Penyimpanan Lokal (`localStorage`)** — Otomatis di-seed dari data awal `public/data/map.json` dan `public/data/manpower.json`, lengkap dengan fitur reset data dari menu Pengaturan.
- **Progressive Web App (PWA)** — Bisa dipasang ke layar utama (Android, Desktop, dan iOS Safari) dan tetap dapat dibuka saat offline pada build produksi.

---

## Cara Kerja BrainAI

1. **Aturan Kapasitas & Klaster**
   - 1 Core = maks. **4 mesin** reguler; +1 Support (NC/LS) = maks. **6 mesin**; +2 Support = maks. **8 mesin**.
   - **CQI 19 (OT)** khusus mesin OT (maks. 2 mesin, tanpa Support).
   - **CQI 24 (WW)** khusus mesin WW (maks. 4 mesin).
   - Mesin **GROUP_1** (`SOSOFT`, `SKLSCT`, `12LJUMBO`) dan **GROUP_2** (`POUCH`, `BOTOL`) tidak dicampur dalam satu meja CQI.
2. **Alokasi Multi-Tahap**
   - Menghitung kuota meja per line berdasarkan defisit klaster `GROUP_1`/`GROUP_2` yang sebenarnya.
   - Mengisi **semua line hingga kapasitas dasar 4 mesin/meja terlebih dahulu** agar tidak ada satu line yang menghabiskan kuota Support line lain.
   - Membagi kuota ekspansi Support (tier **6** lalu **8**) secara global lintas line berdasarkan jarak terbaik dan keutuhan workstation.
3. **Optimasi Multi-Pass Deterministik**
   - **Whole-Slot Table Swap & Relokasi CQI** untuk menghilangkan persilangan posisi meja di lantai produksi.
   - **Relokasi & Swap Workstation/Mesin** dengan penalti jarak kuadratik (memangkas jarak terjauh) serta proteksi ketat agar 1 workstation tidak mudah terpecah.
   - **Ejection-Chain Recovery** (1-hop) untuk meminimalkan mesin yang tidak teralokasi pada kondisi batas klaster.
   - **Blended AI Learning** yang menggabungkan histori shift yang sama (bobot 2.2×), faktor kebaruan tanggal (*recency decay*), dan *baseline* kanonik.
4. **Pembagian Support & Evaluasi**
   - Pembagian tugas 2 personel support otomatis memilih zona paling kompak secara fisik.
   - Tersedia `BrainAI.evaluatePlan(slots, unassignedMachines)` untuk menghitung skor kualitas perencanaan (0–100) beserta metrik jarak, *split workstation*, dan keseimbangan beban.

---

## Kunci Penyimpanan `localStorage`

| Kunci | Fungsi |
| --- | --- |
| `planliquid_map_v1` | Tata letak peta (mesin, CQI, label, area line) |
| `planliquid_manpower_v1` | Master daftar manpower (Core, Non-Core, Longshift) |
| `planliquid_custom_manpower_v1` | Manpower tambahan milik pengguna |
| `planliquid_workspace_v1` | Status ON/OFF, pilihan shift/tanggal, roster aktif, & plan aktif |
| `planliquid_plans_v1` | Riwayat snapshot perencanaan (maks. 60 terakhir) |
| `planliquid_ai_weights_v1` | Bobot pembelajaran AI per mesin/CQI/shift (maks. 500 teratas) |
| `planliquid_theme` | Preferensi tema (`light` / `dark`) |

---

## Struktur Proyek

```text
.
├── .github/workflows/deploy.yml   # Workflow build & deploy GitHub Pages
├── index.html                     # Entry point HTML & boot guard
├── package.json                   # Dependensi & skrip npm
├── server.ts                      # Server Express (dev Vite + produksi dist)
├── tsconfig.json                  # Konfigurasi TypeScript
├── vite.config.ts                 # Konfigurasi Vite & vite-plugin-pwa
├── public/
│   ├── data/
│   │   ├── map.json               # Seed tata letak peta & mesin
│   │   └── manpower.json          # Seed daftar manpower
│   ├── favicon.ico
│   ├── favicon.svg
│   └── pwa/icons/                 # Ikon aplikasi PWA (192, 512, maskable, Apple)
└── src/
    ├── App.tsx                    # Bootstrap state lokal & navigasi tampilan
    ├── main.tsx                   # Mount React & registrasi Service Worker produksi
    ├── components/
    │   ├── AppLogo.tsx
    │   ├── ConfigWorkspaceView.tsx
    │   ├── ErrorBoundary.tsx
    │   ├── LiveMapView.tsx
    │   ├── OfflineIndicator.tsx
    │   └── PWAInstallButton.tsx
    ├── engine/
    │   └── brain.ts               # Aturan, pembelajaran AI, & optimizer BrainAI
    ├── hooks/
    │   └── usePWAInstall.ts
    ├── services/
    │   └── localStorageService.ts # Lapisan baca/tulis localStorage
    ├── styles/
    │   ├── auth.css               # Gaya global, sheet modal, PWA, & notifikasi
    │   ├── config.css             # Gaya halaman konfigurasi planning
    │   └── map.css                # Gaya halaman Live Map
    ├── types/
    │   └── planning.ts            # Definisi tipe TypeScript
    └── utils/
        ├── excelExport.ts         # Ekspor perencanaan ke .xlsx (ExcelJS)
        └── scrollLock.ts          # Pengunci scroll saat modal terbuka
```

---

## Menjalankan Proyek

```bash
# Instal dependensi
npm install

# Jalankan server pengembangan (port 3000)
npm run dev

# Cek tipe TypeScript
npm run lint

# Build produksi + aset PWA
npm run build

# Jalankan hasil build produksi
npm run start
```

> Catatan PWA: Service Worker aktif otomatis hanya pada **build produksi** (`npm run build`). Di mode pengembangan (`npm run dev`), Service Worker dinonaktifkan agar pembaruan kode tidak terjebak cache.
