# NASKAHDINAS AI + PPK Management

Aplikasi desktop Windows offline (Electron + React + TypeScript + SQLite). Bahasa UI dan pesan error: Bahasa Indonesia. Mata uang: Rupiah.

## Perintah
- `npm install` lalu `npm run typecheck`, `npm run lint`, `npx vitest run` (semua test, termasuk DB; perlu `npm rebuild better-sqlite3` untuk Node bila modul dipasang untuk Electron).
- `npm run test:db` menjalankan test DB lalu mengembalikan better-sqlite3 ke ABI Electron.
- `npm run dist` hanya di Windows.

## Arsitektur (ikuti, jangan diganti)
- Renderer (`src/`) hanya memanggil `src/services/api.ts` → `window.api.invoke`. Tidak ada akses Node/DB di renderer.
- Setiap channel baru: tambah di `shared/channels.ts`, daftarkan dengan `handle()` (`electron/ipc/handle.ts`) + skema zod.
- Logika domain = fungsi yang menerima `db` di `electron/main/**`; logika murni di `shared/**` agar bisa diuji tanpa DB.
- Database: better-sqlite3, SQL tulisan tangan, migrasi bernomor di `electron/main/migrations.ts` (`PRAGMA user_version`). Tanpa ORM (Prisma sengaja tidak dipakai).
- Migrasi hanya menambah; perubahan tabel lama = tabel baru + salin + rename, dan wajib persetujuan pemilik.
- Riwayat dan log bersifat append-only (trigger). Catat perubahan lewat `audit()` (`electron/main/numbering/audit.ts`).

## Modul PPK
- Kode: `shared/ppk/` (murni), `electron/main/ppk/` (domain + data), `electron/ipc/ppk.ts`, `src/pages/ppk/`.
- Tabel berawalan `ppk_`. Jangan mengubah tabel modul dokumen/penomoran untuk kebutuhan PPK.
- Rupiah = bilangan bulat (`INTEGER`), tidak pernah float. Kurs/valas = teks desimal.
- Nilai turunan (sisa kontrak, sisa pagu, realisasi) dihitung query, tidak disimpan.
- Data keuangan final tidak diubah; koreksi = baris penyesuaian + audit (`before`/`after`).
- Setiap channel `ppk:*` wajib cek izin (`requirePpk`). Modul PPK tidak memanggil AI atau OCR berbayar secara otomatis, termasuk Agenda Center dan Gateway (keputusan pemilik 2026-11-27, menggantikan izin Gemini). Pengecualian pertama: halaman hasil pindai di paket tagihan boleh dikirim ke layanan AI di Pengaturan hanya setelah staf memilih "Baca dengan AI" dan mengonfirmasi (keputusan pemilik 2026-12-08); AI hanya menyalin teks, pembacaan isian tetap aturan di `billPackage.ts`. Pengecualian kedua: PDF undangan hasil scan (tanpa teks) boleh dibaca OCR Tesseract yang berjalan lokal di server (`electron/main/ppk/ocr.ts`, gratis, tanpa layanan luar; keputusan pemilik 2026-12-18); hasilnya tetap agenda "Perlu verifikasi". Pengecualian ketiga: tabel SLA (gambar) di BA Verifikasi dibaca OCR Tesseract lokal yang sama per sel tabel (`electron/main/ppk/verifBa.ts`, modul Form Verifikasi Penyedia, permintaan pemilik 2026-12-21); hasilnya ditinjau staf lalu diterapkan, dengan cek jumlah baris vs Total BA. Undangan dibaca dengan parser format "AGENDA PPK" (`shared/ppk/agendaMessage.ts`); hasilnya hanya mengisi formulir yang wajib diverifikasi staf. Paket tagihan penyedia (ZIP/PDF) dibaca dengan aturan teks di `shared/ppk/billPackage.ts` dengan cara yang sama: isi formulir Tagihan draf + cek silang, tanpa menyimpan file ke database (PDF disimpan di memori 30 menit untuk pratinjau dan baca AI).
- Alur wajib mulai TA 2027 (keputusan pemilik 2027-01-01, `STRICT_FROM` di `shared/ppk/budget.ts`): Pagu → Kontrak → Tagihan. Kontrak hanya aktif bila seluruh nilai TA-nya tertutup pagu terakhir (kalau kurang tetap draf; draf belum memotong pagu), tagihan hanya dari kontrak aktif dan baris pagu kontrak itu. Kontrak TA lama dilanjutkan lewat `setContractYear` (nomor tetap, nilai/pagu/tagihan per TA terpisah). TA 2026 memakai aturan lama dan datanya tidak diubah. TA tagihan = TA baris anggarannya. Pilihan TA bersama ada di `src/features/ppk/fiscalYear.tsx`. Rinciannya: `docs/superpowers/plans/2027-01-01-alur-pagu-kontrak-tagihan.md`.
- SQL PPK ditulis portabel (rencana PostgreSQL di Tahap 6): hindari fungsi khusus SQLite di query domain.
- Rancangan domain: dokumen "Fase 0 — Analisis Spreadsheet" dan "Fase 0 — Audit Repositori" (lihat project).

## Kualitas
- Ponytail mode full. Shortcut dengan batas yang diketahui diberi komentar `shortcut: <batas>, <kapan ditingkatkan>`.
- Logika uang, pajak, dan migrasi wajib punya test.
