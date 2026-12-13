# Kirim undangan via WhatsApp

## WhatsApp kantor gratis (WAHA, hanya di VPS)
Satu nomor WhatsApp biasa (sebaiknya nomor kedua, bukan nomor pribadi) dihubungkan ke aplikasi lewat WAHA, yang
berjalan di VPS sendiri. Tidak ada biaya bulanan. Nomor ini bisa menerima dan mengirim PDF.

**Menghubungkan (administrator, sekali):** buka *Kotak Masuk WhatsApp*, tekan **Hubungkan**. Di HP nomor kantor:
WhatsApp, lalu **Perangkat tertaut**, lalu **Tautkan perangkat**, lalu pindai QR di layar. HP tidak perlu terus menyala.
Bila HP tidak membuka WhatsApp selama sekitar 14 hari, tautan bisa terputus, jadi hubungkan ulang.

**Menerima:** teruskan PDF undangan atau pesan berformat AGENDA PPK ke nomor kantor, atau masukkan nomor kantor ke
grup. Pesan langsung tampil di Kotak Masuk. PDF yang terbaca dan pesan AGENDA PPK yang lengkap otomatis menjadi
agenda berlabel "Perlu verifikasi". Dari grup, hanya PDF dan pesan AGENDA PPK yang diambil, sehingga obrolan tidak ikut.

**Mengirim:** di halaman agenda, tekan **Kirim ke WhatsApp**. Pilih PIC atau staf (nomornya diambil dari Akun Staf)
dan grup, lalu ubah pesan bila perlu. PDF undangan bisa ikut dilampirkan.

**Tanpa nomor kantor:** di Kotak Masuk, tekan **Tempel pesan WhatsApp**, lalu tempel pesan yang disalin dari WhatsApp.

**Risiko:** jalur ini tidak resmi, seperti WhatsApp Web. WhatsApp bisa memblokir nomor yang mengirim ke banyak orang
yang belum pernah chat dengannya. Kirim hanya ke staf dan grup kantor.


## Mode bawaan: WhatsApp Desktop / Web
1. Simpan surat, lalu tekan **Kirim via WhatsApp**. PDF dibuat di `<data aplikasi>/kirim-whatsapp/` (dihapus otomatis setelah 30 hari).
2. Isi penerima (nomor `08…`, `62…`, atau `+62…`), tekan **Simpan daftar penerima**.
3. **Buka WhatsApp** membuka chat dengan pesan terisi. Lampirkan PDF sendiri (tombol *Tampilkan di folder*), lalu tekan Kirim di WhatsApp.

Aplikasi hanya mencatat "WhatsApp dibuka". Aplikasi tidak bisa tahu pesan benar-benar terkirim.

## Mode WhatsApp Business API (opsional)
Aktifkan hanya bila akun WhatsApp Business, nomor bisnis, token, dan persetujuan administrator sudah ada.
1. Di Meta for Developers: buat aplikasi Business, tambahkan produk WhatsApp, daftarkan nomor bisnis, buat token akses permanen (System User) dengan izin `whatsapp_business_messaging`.
2. Di aplikasi: *Pengaturan → WhatsApp Business API* (administrator ber-PIN). Isi Phone Number ID dan token, lalu aktifkan.
3. Token disimpan terenkripsi (DPAPI/Keychain), tidak pernah dikirim ke tampilan dan tidak ditulis ke log.

Batas yang diketahui:
- WhatsApp hanya mengizinkan pesan bebas dalam 24 jam setelah penerima terakhir mengirim pesan. Di luar itu perlu template pesan yang disetujui Meta; belum didukung.
- Status terkirim/sampai/dibaca butuh webhook publik. Penerima webhook belum dibuat, jadi status berhenti di "Diserahkan ke WhatsApp".
