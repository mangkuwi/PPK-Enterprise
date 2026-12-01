# Surat Undangan (generator)

Menu **Administrasi Dokumen → Surat Undangan** (`/undangan`). Surat dibuat dari template DOCX berkop KOMDIGI
(sumber: undangan 11 November 2026). Kop, huruf, ukuran kertas (Letter) dan margin tidak diubah; hanya isian yang diganti.

## Isi paket
- Surat dengan tabel paraf (salinan konsep) dan/atau surat bersih.
- Lampiran I: daftar undangan (grup bernomor romawi, butir bernomor angka) — atau daftar di badan surat.
- Lampiran II (opsional): tabel jadwal per tanggal.
- Nama hari dihitung dari tanggal. Format waktu: `10.00 WIB s.d Selesai` / `09.00 s.d 12.00 WIB`.
- Rapat daring/hybrid: tautan Zoom wajib; tautan pendek (mis. `s.id/Surat_Undangan_Monev_Cikarang`) opsional dan dicetak menggantikan tautan Zoom.
  Tombol "Buat di s.id" menyalin tautan Zoom, mengusulkan nama dari judul, dan membuka s.id; tautan pendek dibuat staf di situs s.id
  (otomatis memerlukan akun dan kunci API s.id).

## Nomor dan status
- Nomor dipilih dari Bank Nomor register Surat Keluar; tanggal surat = tanggal nomor. Mengganti/mengosongkan nomor mengembalikan nomor lama ke Tersedia.
- Review/Final wajib bernomor. Final menerbitkan nomor dan mengunci surat. Membuka kembali hanya administrator, dengan alasan (tercatat di audit).
- Pembatalan surat yang sudah terbit: "Catat pembatalan" (riwayat versi + audit); nomor tetap tercatat, tanpa status baru.
- Kunci Final juga berlaku untuk dokumen lain (simpan, pulihkan versi, perbarui dari formulir, ubah status dari Final): hanya administrator.
- Duplikat tidak pernah menyalin nomor.

## Hapus data undangan lama (administrator)
Menghapus semua dokumen kategori Undangan beserta versi dan daftar penerima WhatsApp-nya, setelah backup penuh otomatis.
Nomor draf kembali Tersedia; nomor terbit tetap tercatat. Log pengiriman WhatsApp tidak dihapus (append-only).

## Template
`scripts/build-invitation-template.ts <sumber.docx>` membuat ulang `electron/main/invitation/template-docx.ts`. Jalankan hanya bila kop berganti.
Pratinjau dan PDF memerlukan LibreOffice.
