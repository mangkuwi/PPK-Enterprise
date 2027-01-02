# Alur Pagu → Kontrak → Tagihan (mulai TA 2027)

Rancangan disetujui pemilik 2027-01-01 (dokumen "Rancangan alur Pagu, Kontrak, Tagihan 2027", opsi "kontrak lebih pagu ditahan").
Tanpa migrasi, tanpa mengubah data TA 2026.

## Keputusan teknis
- `strictYear(year)` (`shared/ppk/budget.ts`, batas 2027) menentukan aturan ketat. TA 2026 memakai aturan lama.
- Kontrak ikut TA N bila `fiscal_year_id` = N, atau punya baris `ppk_contract_year_values` tahun N sesudah tahun asalnya ("dilanjutkan").
  `listContracts`/`getContract` menerima TA; `ta_value`, `allocated`, `billed`, `paid`, `sisa_kontrak` dihitung untuk TA itu.
- TA tagihan = TA baris anggaran di sumber dananya, bukan TA asal kontrak.
- Aktif di TA ketat = pembebanan sama persis dengan nilai TA dan muat di pagu. Draf tidak memotong pagu.
- Addendum/nilai tahun yang berubah menyesuaikan pembebanan otomatis (`syncAllocations`); pagu kurang = ditolak.
- Tagihan hanya dari baris pembebanan kontrak dan maksimal sisa porsinya. Melebihi pagu: boleh draf, tidak bisa diverifikasi.
- Baris "belum diisi" tidak disimpan: layar Anggaran menampilkan susunan TA sebelumnya, baris dibuat saat pagunya diisi (`fillPagu`).

## Tahap
1. Domain + test: `shared/ppk/{budget,contracts,forecast,matrix}.ts`, `electron/main/ppk/{budget,contracts,bills,reports,sp2d,import,dataImport}.ts`, `tests/ppk-alur-2027.test.ts`.
2. TA bersama di kepala halaman (`src/features/ppk/fiscalYear.tsx`), Buka TA, isi pagu.
3. Layar kontrak (pilih pagu, lanjutkan kontrak) dan tagihan (sumber dana dari kontrak), Dashboard, Impor.
4. Typecheck, lint, vitest (SQLite + PostgreSQL), jalankan aplikasi dan tangkapan layar.
