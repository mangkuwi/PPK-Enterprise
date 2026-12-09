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
- Review wajib bernomor. Final hanya lewat persetujuan Pejabat PPK; Final menerbitkan nomor dan mengunci surat. Membuka kembali hanya administrator, dengan alasan (tercatat di audit).
- Pembatalan surat yang sudah terbit: "Catat pembatalan" (riwayat versi + audit); nomor tetap tercatat, tanpa status baru.
- Kunci Final juga berlaku untuk dokumen lain (simpan, pulihkan versi, perbarui dari formulir, ubah status dari Final): hanya administrator.
- Duplikat tidak pernah menyalin nomor.

## Paraf dan persetujuan PPK (migrasi v18)
- Spesimen: Pengaturan → Paraf & Tanda Tangan. Tiap pengguna mengunggah paraf/tanda tangannya sendiri (PNG/JPG ≤ 1 MB). Ganti = spesimen lama dicabut; tidak pernah dihapus.
- Baris paraf yang namanya cocok dengan akun ditautkan ke akun itu. Setelah "Ajukan ke PPK", setiap akun tertaut membubuhkan parafnya ("Bubuhkan paraf saya"). Baris tanpa akun = paraf basah.
- Pejabat PPK (peran PPK, nama akun cocok dengan nama penanda tangan) menyetujui dengan tanda tangan tersimpan atau tanda tangan basah, atau mengembalikan ke draf dengan catatan.
- Penanda tangan fleksibel (2026-12-09, tanpa migrasi): di tab penanda tangan bisa dipilih akun lain selain PPK (`penanda_user_id` di isian). Bila dipilih, hanya akun itu yang menyetujui/menandatangani dan tautan WhatsApp dikirim ke nomornya; bila kosong, tetap Pejabat PPK seperti sebelumnya.
- Gambar paraf hanya di salinan konsep; tanda tangan PPK di konsep dan bersih. Tanpa cap/stempel.
- Paraf/persetujuan terikat pada isi surat (hash). Mengubah isi atau mengembalikan ke draf membatalkannya; semua tercatat (append-only + audit).
- "Kirim tautan ke PPK" membuka WhatsApp ke nomor PPK dengan tautan LAN surat (Akses dari HP / Browser harus menyala).

## Agenda dan kalender
- Saat disetujui: satu agenda PPK per tanggal jadwal (PIC = paraf pertama, pendukung = paraf lain, tautan rapat = tautan pendek/Zoom). Tidak dobel bila diulang.
- Final dibuka kembali atau dibatalkan: agenda terkait berstatus dibatalkan.
- "Tambahkan ke kalender" mengunduh .ics (Outlook/Google/HP). "s.d Selesai" dianggap 1 jam.

## Zoom
- Tombol "Buat Zoom" di samping isian Tautan Zoom (perlu kredensial Zoom di Pengaturan PPK).

## Hapus data undangan lama (administrator)
Menghapus semua dokumen kategori Undangan beserta versi dan daftar penerima WhatsApp-nya, setelah backup penuh otomatis.
Nomor draf kembali Tersedia; nomor terbit tetap tercatat. Log pengiriman WhatsApp tidak dihapus (append-only).

## Template
`scripts/build-invitation-template.ts <sumber.docx>` membuat ulang `electron/main/invitation/template-docx.ts`. Jalankan hanya bila kop berganti.
Pratinjau dan PDF memerlukan LibreOffice.
