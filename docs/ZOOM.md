# Menghubungkan akun Zoom kantor

Tombol **Buat Zoom** ada di formulir agenda dan formulir surat undangan. Sebelum tersambung, tombol itu hanya menjelaskan cara menghubungkan Zoom. Setelah tersambung, tombol itu membuat meeting
terjadwal di akun Zoom kantor dari judul, tanggal, dan jam kegiatan (WIB), lalu mengisi link meeting secara otomatis.

## Syarat
- Akun Zoom **berbayar** (Pro, Business, atau lebih tinggi). Akun Basic gratis membatasi meeting 40 menit.
- Yang membuat aplikasi di Zoom adalah **admin/owner akun Zoom** (atau pengguna yang diberi izin membuat aplikasi Server-to-Server OAuth).
- Satu **email host**: akun berlisensi di akun Zoom tersebut yang menjadi host semua meeting yang dibuat aplikasi.
- Komputer yang membuat Zoom terhubung ke internet (zoom.us dan api.zoom.us).

## Langkah di Zoom Marketplace (sekali saja, oleh admin Zoom)
1. Masuk ke https://marketplace.zoom.us dengan akun admin Zoom kantor.
2. Pilih **Develop → Build App → Server-to-Server OAuth App**. Beri nama, mis. "PPK Management".
3. Salin **Account ID**, **Client ID**, dan **Client Secret** dari halaman *App Credentials*.
4. Isi *Information* (nama perusahaan, nama dan email kontak) — wajib sebelum aplikasi bisa diaktifkan.
5. Di **Scopes**, tambahkan:
   - `meeting:write:meeting:admin` (membuat meeting untuk pengguna di akun), dan
   - `user:read:user:admin` (dipakai tombol *Uji koneksi* untuk memeriksa email host).
   Pada aplikasi lama dengan scope klasik, padanannya `meeting:write:admin` dan `user:read:admin`.
6. Buka **Activation** lalu klik **Activate your app**.

## Langkah di aplikasi PPK Management (administrator)
1. Buka **Pengaturan → Zoom (opsional)**.
2. Isi Account ID, Client ID, Client Secret, dan Email host Zoom, lalu **Simpan**.
3. Klik **Uji koneksi**. Bila berhasil, nyalakan **Aktifkan pembuatan Zoom otomatis** lalu Simpan lagi.

## Catatan keamanan dan perilaku
- Client Secret disimpan terenkripsi oleh sistem operasi (Windows DPAPI / Keychain macOS), tidak pernah ditampilkan kembali,
  tidak dikirim ke browser, dan tidak ditulis ke log. Hanya administrator yang dapat mengubah, menguji, atau menghapusnya.
- Semua pengguna yang masuk (kecuali peran Pembaca PPK) dapat menekan **Buat Zoom**. Setiap meeting yang dibuat tercatat di
  log audit (`zoom.create`: ID meeting, waktu, link).
- Meeting dibuat dengan ruang tunggu aktif, peserta masuk dalam keadaan bisu, dan peserta tidak bisa masuk sebelum host.
  Passcode mengikuti pengaturan akun Zoom; link yang diisi sudah memuat passcode.
- Durasi = jam selesai − jam mulai; tanpa jam selesai ("s.d. Selesai") dipakai 60 menit (meeting Zoom tidak berhenti otomatis).
- Permintaan ke Zoom dibatasi 15 detik. Bila gagal, meeting **tidak** dibuat ulang otomatis agar tidak terjadi meeting ganda;
  tekan Buat Zoom lagi setelah memeriksa koneksi.
- Mengganti link dengan menekan Buat Zoom lagi tidak menghapus meeting lama di Zoom; hapus sendiri di zoom.us bila perlu.
- Pengaturan tersimpan di komputer tempat diisi. Pada mode web, yang dipakai adalah pengaturan laptop server.
  Pada mode server PostgreSQL dengan beberapa komputer desktop, isi di setiap komputer yang akan membuat Zoom.

# Tautan pendek s.id otomatis (opsional)

Tombol **Buat s.id** di surat undangan membuat tautan pendek untuk link Zoom, mis. `s.id/Surat_Undangan_Monev_Cikarang`.
Tanpa akun s.id terhubung, tombol tetap bekerja secara manual: link Zoom disalin dan situs s.id dibuka.

1. Masuk ke akun s.id kantor, buka https://home.s.id/dashboard/api, klik **Generate New API Credentials**.
   (API s.id masih beta. Bila halaman API tidak tersedia untuk akun Anda, minta akses ke helpdesk@s.id.)
2. Di aplikasi: **Pengaturan → s.id (opsional)**, isi X-Auth-Id dan X-Auth-Key, Simpan, **Uji koneksi**, lalu aktifkan.

Perilaku: nama tautan diambil dari kolom Tautan pendek bila sudah diisi `s.id/Nama`, selain itu dari judul undangan.
Nama yang sudah dipakai orang lain ditolak sebelum tautan dibuat. Bila s.id menolak mengganti ke nama itu, tautan berkode
acak tetap diisi dan staf diberi tahu. X-Auth-Key disimpan terenkripsi, hanya administrator yang mengaturnya; setiap tautan tercatat di log audit (`sid.shorten`).
