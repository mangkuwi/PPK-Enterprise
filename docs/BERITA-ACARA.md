# Berita Acara (generator)

Menu **Administrasi Dokumen → Berita Acara** (`/berita-acara`). BA dibuat dari template DOCX berkop KOMDIGI/BAKTI (A4),
sumber: BA Verifikasi IP Transit Telkom H73 Oktober 2026 (contoh pemilik 2026-12-04). Kop, huruf, penomoran butir, dan margin tidak diubah.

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
