# PLAN LIQUID 3 — CQI Machine Planning System

Aplikasi web **PWA** (React + Vite + TypeScript) tanpa login untuk membantu dan mengotomasi alokasi pengecekan mesin **CQI (Core Quality Inspection)** lintas line produksi. Seluruh data (denah, **Manpower Core**, **Manpower Non-Core**, planning aktif, histori planning, dan bobot **BrainAI**) disimpan langsung di browser (`localStorage`).

## Fitur Utama

- **Tanpa Login & Penyimpanan Lokal** — Aplikasi langsung terbuka ke denah pabrik; seluruh perubahan tersimpan otomatis di `localStorage` browser (`planliquid_*`).
- **Interactive Floor Map** — Ubah status mesin (*Running* / *Off*) dan pos CQI (*Ready* / *Off*), edit tata letak denah, ekspor denah `.json`, atau reset data ke bawaan lewat menu Pengaturan.
- **BrainAI Planning Engine** — Membagi mesin ke pos CQI secara otomatis berdasarkan kedekatan posisi, prioritas workstation, dan bobot pembelajaran lokal per shift.
- **Manpower & Tugas Khusus** — Kelola daftar Manpower Core, Non-Core, Longshift, OT, WW, serta PIC QC Passed, Mil-Std, dan Support FG.
- **Papan Drag & Drop & Ekspor** — Pindahkan mesin atau personel antar pos CQI lengkap dengan Undo / Redo, salin pesan WhatsApp, dan ekspor `.xlsx` (`exceljs`).
- **PWA Siap Instal & Offline** — Mendukung instalasi ke desktop/Android/iOS (`vite-plugin-pwa`), indikator mode offline, dan cache aset offline pada build produksi (`dist/`).

## Menjalankan Secara Lokal

```bash
npm install
npm run dev      # Server Express + Vite di http://localhost:3000
npm run lint     # Pengecekan TypeScript (tsc --noEmit)
npm run build    # Build produksi PWA ke folder dist/
```

## Struktur Penyimpanan Browser (`localStorage`)

- `planliquid_map_v1` — Denah pabrik (`machines`, `cqis`, `labels`, `lines`)
- `planliquid_manpower_v1` — Master manpower bawaan (`core`, `nonCore`, `longShift`)
- `planliquid_custom_manpower_v1` — Tambahan/ubah manpower kustom (`core`, `nonCore`)
- `planliquid_workspace_v1` — Status mesin/CQI aktif, manpower aktif, tanggal, shift, dan planning aktif
- `planliquid_plans_v1` — Histori planning tervalidasi (maks. 60 shift terakhir)
- `planliquid_ai_weights_v1` — Bobot pembelajaran BrainAI per shift & mesin-CQI
- `planliquid_theme` — Preferensi tema terang/gelap
