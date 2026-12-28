# Berita Acara (generator)

Menu **Administrasi Dokumen → Berita Acara** (`/berita-acara`). BA dibuat dari template DOCX berkop KOMDIGI/BAKTI (A4),
sumber: BA Verifikasi IP Transit Telkom H73 Oktober 2026 (contoh pemilik 2026-12-04). Kop, huruf, penomoran butir, dan margin tidak diubah.

## Isi otomatis dari berkas (2026-12-28)
Kartu di atas formulir, dua unggahan, urutan bebas:
1. **Excel SLA** (satu berkas): lembar data NMS (Summary, satu lembar per gateway, gambar di lembar NMT) ditambah lembar **Tabel SLA** berisi harga.
2. **Surat undangan** BAKTI (PDF, JPG, PNG).

Yang terisi: tabel SLA dan pembayaran, lampiran, lokasi, singkatan penyedia, surat rujukan (undangan + surat penyedia sesuai IP-HUB), tanggal verifikasi (hari rapat).
Kontrak, penyedia, lokasi, dan kolom tanda tangan yang masih kosong disalin dari BA terakhir dengan IP-HUB yang sama. Nomor BA tetap dipilih staf.
Isian yang sudah ada tidak ditimpa, kecuali tabel SLA periode/hub yang sama, lampiran, surat rujukan, dan tanggal verifikasi.

Susunan lembar **Tabel SLA** (sel asli, bukan gambar; urutan kolom bebas, nama kolom harus ada):

| 16-25 Desember 2026 | | | | | | | | | | |
|---|---|---|---|---|---|---|---|---|---|---|
| PENYEDIA | IP-HUB | LINK | KAPASITAS | Harga sewa | Harga sewa perhari | SLM | SLA | | | Pembayaran |
| | | | | | | | Tercatat | Final | AP | |
| CONTOH | H77 | IP Transit Kota A | 24 Gbps | 1.000.000.000 | 32.258.064,52 | 99,50% | 100% | 99,17% | 99,17% | 319.903.226 |

Periode ditulis di atas judul kolom: `Desember 2026` (sebulan penuh), `16-25 Desember 2026`, atau `2026-12-16 s/d 2026-12-25`; satu bulan per tabel.
Aplikasi menghitung ulang semua rupiah. Angka Excel hanya pembanding: beda pembagi hari, pembayaran (lebih dari Rp1), SLA tabel vs Summary, dan jumlah tiket vs "No of Tickets" ditandai **Periksa**.
Tanpa lembar Tabel SLA, SLA diambil dari Summary dan harga dari BA terakhir hub itu; bila tidak ada, harga diisi staf.

**Lampiran** (susunan disetujui pemilik): halaman mendatar berisi gambar tabel SLA NMS, Chargeable Downtime, Excluded Downtime. Daftar satnet/outroute panjang ditulis jumlahnya.

Keputusan teknis:
- Aturan kolom/teks di `shared/baOtomatis.ts`, tanpa AI. Tabel SLA dibaca dari sel Excel, bukan OCR gambar: OCR gambar tabel pada ukuran asli pernah salah membaca angka rupiah.
- Undangan dibaca dari teks PDF; hasil pindai/foto memakai Tesseract lokal yang sudah ada (`electron/main/ppk/ocr.ts`). Surat penyedia yang IP-HUB-nya tidak cocok dikosongkan, tidak ditebak.
- Lampiran (termasuk gambar, maks. 1 MB) disimpan di isian BA (`form_values_json`), jadi ikut hash persetujuan dan tidak perlu migrasi. Berkas Excel dan PDF tidak disimpan.
- `ba:readUndangan` ditolak untuk akun Pembaca (menjalankan OCR di server).

## Kategori
- **BA Verifikasi Rutin** (ada kontrak/Surat Pesanan) dan **BA Verifikasi Retro** (layanan berjalan, belum ada kontrak).
  Mengganti kategori mengganti teks baku pembuka, dasar, objek, pembahasan, dan hasil. Kategori baru = tambah entri di `TEKS` (`shared/beritaAcara.ts`).
- Semua teks dapat diubah. Penanda `{layanan} {program} {lokasi} {periode} {penyedia} {singkat} {surat_pesanan} {pekerjaan} {layanan_lengkap}` terisi otomatis;
  `**tebal**` dan `*miring*`. Bagian bertanda `…` wajib dilengkapi sebelum disimpan.
- Tab B: isian **Surat rujukan** (nomor, perihal, tanggal surat penyedia dan undangan BAKTI) mengisi penanda `{surat_nomor} {surat_perihal} {surat_tanggal} {undangan_nomor} {undangan_perihal} {undangan_tanggal}` di Dasar.
  Teks baku tampil sebagai kalimat jadi; bagian yang belum lengkap disorot; "Ubah teks" membuka teks mentah. Draf lama tetap memakai `…` sampai teksnya diubah atau kategorinya dipilih ulang.
- Hari dan tanggal ditulis otomatis dalam huruf ("Senin, tanggal Enam Belas bulan November tahun Dua Ribu Dua Puluh Enam (16-11-2026)").

## Tabel SLA
- Tabel Word asli (bukan gambar), satu per bulan. Periode mengikuti bulan tabel bila dikosongkan.
- Pembayaran = Harga sewa × AP, dibulatkan ke rupiah terdekat (bilangan bulat, tanpa float). Harga per hari = harga ÷ jumlah hari bulan itu.
- Sebagian bulan (tanggal awal dan akhir diisi): Pembayaran = Harga sewa ÷ jumlah hari bulan itu × jumlah hari layanan × AP, dibulatkan sekali di akhir.
  Total = jumlah pembayaran yang sudah dibulatkan (dapat berbeda ±Rp1 dari Excel yang menjumlah pecahan).
- Impor dari Excel "Summary SLA": tiap blok bulan (kolom PENYEDIA, IP-HUB, LINK/GATEWAY, KAPASITAS, Harga sewa, SLM, SLA Tercatat/Final/AP) menjadi satu tabel.

## Tanda tangan, nomor, status
- Kolom tanda tangan bebas diatur (tiga kolom per baris: jabatan, ruang tanda tangan, nama); bisa disalin dari BA lain. Satu kolom ditandai **PPK**.
- Nomor dari Bank Nomor register **Berita Acara** (format diatur di Bank Nomor). Review wajib bernomor.
- Final hanya lewat persetujuan Pejabat PPK (peran PPK, nama akun cocok dengan nama di kolom PPK): tanda tangan tersimpan masuk ke kolom PPK, atau tanda tangan basah.
  Pihak lain tanda tangan basah. Persetujuan terikat isi (hash); mengubah isi/nomor atau mengembalikan ke draf menggugurkannya.
- "Kirim tautan ke PPK" lewat WhatsApp sama dengan Surat Undangan. Final terkunci; hanya administrator yang membuka kembali (dengan alasan). Duplikat tanpa nomor.
- Tanpa migrasi: isian di `form_values_json` (`__berita_acara`), persetujuan di `document_signoffs` (v18).

## Template
`npx vite-node scripts/build-ba-template.ts <sumber.docx>` membuat ulang `electron/main/beritaAcara/template-docx.ts`. Jalankan hanya bila kop berganti.
Pratinjau dan PDF memerlukan LibreOffice.
