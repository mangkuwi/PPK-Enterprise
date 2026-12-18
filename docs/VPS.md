# Memasang PPK Management di VPS (web app dengan HTTPS)

Hasilnya: PPK Management terbuka di `https://<domain Anda>` dari mana saja, dengan gembok HTTPS. Satu perintah Docker
menjalankan aplikasi dan Caddy (HTTPS otomatis Let's Encrypt). Gateway WhatsApp bisa ikut dinyalakan bila dibutuhkan.

```
Browser staf ──HTTPS──▶ Caddy (port 443) ──▶ PPK Management (tanpa jendela, data di volume ppk-data)
Meta WhatsApp ──HTTPS /webhook──▶ Caddy ──▶ Gateway WhatsApp (opsional) ──▶ PostgreSQL gateway
```

Hanya port 80 dan 443 yang terbuka. Aplikasi dan database tidak bisa dijangkau langsung dari internet.

## Yang dibutuhkan

- VPS **Ubuntu 24.04**, minimal 2 vCPU, RAM 4 GB, SSD 40 GB. Sebaiknya pusat data di Indonesia.
- **Subdomain** dengan record **A** ke IP VPS, misalnya `ppk.kantor.go.id`. Pasang record ini dulu: HTTPS baru bisa
  dibuat setelah subdomain mengarah ke VPS (cek dengan `ping ppk.kantor.go.id`).
- Email admin untuk pemberitahuan sertifikat.

Semua perintah di bawah dijalankan di VPS lewat SSH sebagai pengguna dengan `sudo`.

## 1. Siapkan VPS (sekali)

```
sudo apt update && sudo apt -y upgrade
sudo apt -y install git ufw unattended-upgrades
sudo ufw allow OpenSSH && sudo ufw allow 80 && sudo ufw allow 443 && sudo ufw --force enable
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker $USER     # lalu keluar dari SSH dan masuk lagi
```

## 2. Ambil kode

Repositori ini privat. Buat token GitHub **hanya-baca** (GitHub → Settings → Developer settings → Fine-grained tokens →
akses *Contents: Read-only* untuk repositori PPK-Enterprise), lalu:

```
sudo mkdir -p /opt/ppk && sudo chown $USER /opt/ppk
git clone -b claude/project-thread-4uz3y2 https://github.com/mangkuwi/PPK-Enterprise.git /opt/ppk
```

Saat diminta *Password*, tempelkan token tadi (bukan kata sandi GitHub).

## 3. Isi pengaturan

```
cd /opt/ppk/deploy
cp .env.example .env
nano .env
```

Isi `DOMAIN`, `ACME_EMAIL`, dan `PPK_ADMIN_PASSWORD` (kata sandi administrator pertama, minimal 8 karakter).
Simpan dengan Ctrl+O, Enter, Ctrl+X. Berkas `.env` berisi rahasia: jangan dikirim ke chat atau ke GitHub.

## 4. Nyalakan

```
docker compose up -d --build
docker compose logs -f app
```

Build pertama makan waktu sekitar 10–15 menit. Selesai bila log menampilkan
`PPK Management (mode server) berjalan`. Tekan Ctrl+C untuk keluar dari log (server tetap berjalan).

Buka `https://<domain Anda>`, pilih **Administrator**, masuk dengan kata sandi dari `.env`.
Setelah berhasil, **hapus isi `PPK_ADMIN_PASSWORD`** dari `.env` (tidak perlu restart).
Lalu buat akun staf di *Pengaturan → PPK → Akun Staf*.

Server menyala lagi sendiri setelah VPS reboot.

## 5. Pindahkan data dari laptop (bisa diulang kapan saja)

Semua data ada di satu backup lengkap: naskah, template, penomoran, seluruh data PPK, lampiran undangan dan laporan,
specimen tanda tangan, akun staf beserta kata sandinya, dan pengaturan. Data VPS yang sudah ada akan **diganti**
(salinannya disimpan otomatis dulu di `/data/backups`, berawalan `naskahdinas-pre-restore-`).

1. Di laptop: pastikan *Pengaturan → Server PPK* menunjukkan mode **lokal** (bila PostgreSQL, tanyakan dulu).
   Buka *Pengaturan → Backup Lengkap (database)*. Lokasi berkas `.zip` tertulis di riwayat backup.
   Setelah ini jangan input data di laptop lagi, karena yang diinput sesudahnya tidak ikut pindah.
2. Salin berkas `.zip` itu ke VPS dengan WinSCP, ke `/opt/ppk/deploy/`.
3. Di VPS (ganti `NAMA-BERKAS.zip`):
   ```
   cd /opt/ppk/deploy
   docker compose cp NAMA-BERKAS.zip app:/data/pulihkan.zip
   docker compose restart app
   docker compose logs app | grep -i pulih
   rm NAMA-BERKAS.zip
   ```
   Berhasil bila tampil `Data dari pulihkan.zip berhasil dipulihkan`. Bila tampil `PULIHKAN GAGAL`, data VPS tidak
   berubah; kirim pesan galatnya (bukan berkasnya) ke pengembang.
4. Masuk dengan akun dan kata sandi **dari laptop** (kata sandi `PPK_ADMIN_PASSWORD` tidak berlaku lagi).
   Cocokkan angka di Dashboard dengan laptop.
5. Kunci dan token yang disimpan di laptop dienkripsi oleh Windows dan tidak bisa dibuka di VPS. Isi ulang di browser
   sebagai administrator bila dipakai: Gateway WhatsApp, Zoom, s.id, dan WhatsApp Cloud.

Langkah 1–3 bisa diulang kapan saja (misalnya uji coba hari ini, pindah sungguhan minggu depan). Arah sebaliknya juga
bisa: unduh backup dari VPS (lihat Backup di bawah) lalu *Pengaturan → Restore* di aplikasi desktop laptop.

## Backup

Server membuat backup penuh **setiap hari** ke volume data (14 terakhir disimpan). Administrator juga bisa membuat
backup kapan saja dari *Pengaturan* di browser. Simpan salinan di luar VPS, misalnya seminggu sekali:

```
cd /opt/ppk/deploy && docker compose cp app:/data/backups ./salinan-backup
```

lalu unduh folder `salinan-backup` dengan WinSCP.

**Enkripsi backup.** Isi `PPK_BACKUP_PASSWORD` di `.env` (minimal 8 karakter) lalu `docker compose up -d`. Semua backup
berikutnya dienkripsi dan `pulihkan.zip` terenkripsi dari laptop bisa dibuka bila kata sandinya sama dengan
*Pengaturan → Backup & Restore → Kata sandi enkripsi backup* di laptop. Tanpa kata sandi itu backup terenkripsi tidak
bisa dipulihkan, jadi catat di tempat aman. Volume `ppk-data` tetap ada walau kontainer dibuat ulang;
jangan jalankan `docker compose down -v` (opsi `-v` menghapus data).

**Enkripsi token/kunci API.** Linux di Docker tidak punya brankas kunci, jadi tanpa pengaturan ini token WhatsApp,
Zoom, s.id, dan Gateway di database hanya dikaburkan. Buat kunci dengan `openssl rand -hex 32`, isi sebagai
`PPK_SECRET_KEY` di `.env`, lalu `docker compose up -d`. Saat menyala, rahasia lama otomatis dienkripsi ulang
(tidak perlu diisi ulang); lognya: `docker compose logs app | grep PPK_SECRET_KEY`. Catat kuncinya di tempat aman:
bila hilang atau diganti, token/kunci API harus diisi ulang di *Pengaturan*.

## Memperbarui aplikasi

```
cd /opt/ppk && git pull && cd deploy && docker compose up -d --build
```

Staf perlu masuk lagi setelah pembaruan (sesi disimpan di memori server).

### Pembaruan otomatis (penyiapan sekali)

Setelah ini, setiap perubahan di cabang `claude/project-thread-4uz3y2` membuat VPS memperbarui diri sendiri
(workflow **Perbarui VPS**, sekitar 5–20 menit). Kunci yang dipakai GitHub hanya boleh menjalankan
`deploy/perbarui.sh`, tidak bisa dipakai untuk masuk ke VPS.

1. Di terminal VPS (sebagai root), tempel dan jalankan:

   ```
   cd /opt/ppk && git pull
   ssh-keygen -t ed25519 -N "" -C github-perbarui -f ~/.ssh/github_perbarui
   echo "command=\"sh /opt/ppk/deploy/perbarui.sh\",restrict $(cat ~/.ssh/github_perbarui.pub)" >> ~/.ssh/authorized_keys
   cat ~/.ssh/github_perbarui
   ```

   Salin semua teks yang muncul terakhir, dari `-----BEGIN OPENSSH PRIVATE KEY-----` sampai
   `-----END OPENSSH PRIVATE KEY-----`.
2. Di GitHub buka repositori → **Settings** → **Secrets and variables** → **Actions** → **New repository secret**,
   buat tiga secret:
   - `VPS_HOST` = domain VPS, misalnya `ppk-satelit.tech`
   - `VPS_USER` = `root`
   - `VPS_SSH_KEY` = teks kunci yang disalin di langkah 1
3. Kembali ke terminal VPS, hapus salinan kunci rahasia: `rm ~/.ssh/github_perbarui`
4. Uji: GitHub → **Actions** → **Perbarui VPS** → **Run workflow**. Centang hijau = VPS sudah terbaru dan situs terbuka.

Memakai Gateway WhatsApp? Tambahkan baris `COMPOSE_PROFILES=whatsapp` di `deploy/.env` agar gateway ikut diperbarui.
Untuk mematikan pembaruan otomatis, hapus secret `VPS_SSH_KEY`.

## WhatsApp kantor gratis (WAHA)
Kontainer `waha` ikut menyala bersama aplikasi. Port-nya tidak terbuka ke internet. Kuncinya `WAHA_API_KEY`, atau
`PPK_SECRET_KEY` bila `WAHA_API_KEY` kosong. Bila keduanya kosong, WhatsApp kantor tidak aktif. Cara menghubungkan
nomor dan memakainya: [WHATSAPP.md](WHATSAPP.md). Sesi login WhatsApp tersimpan di volume `waha-sessions`. Untuk
mengganti nomor, tekan **Putuskan** di Kotak Masuk WhatsApp, lalu hubungkan nomor baru.

## Bot Telegram (gratis, tanpa nomor HP)
Tidak butuh kontainer tambahan. Telegram mengirim pesan ke `https://<DOMAIN>/api/tg/masuk` (alamat diambil dari
`DOMAIN` lewat `PPK_PUBLIC_URL`). Token bot disimpan terenkripsi di database aplikasi. Cara memakai: [WHATSAPP.md](WHATSAPP.md).

## Gateway WhatsApp (opsional)

1. Isi bagian Gateway di `.env` (`GATEWAY_DB_PASSWORD` dan `GATEWAY_API_KEY` buat dengan `openssl rand -hex 32`;
   tiga nilai `WA_...` dari Meta for Developers, lihat `gateway/README.md`).
2. `docker compose --profile whatsapp up -d --build`
3. Di Meta: Callback URL `https://<domain Anda>/webhook`, Verify token = `WA_VERIFY_TOKEN`.
4. Di aplikasi (masuk sebagai administrator): *Pengaturan PPK → Gateway WhatsApp*, alamat `http://localhost:8081`,
   kunci = `GATEWAY_API_KEY`.

Pakai perintah `--profile whatsapp` yang sama setiap kali memperbarui.

## Yang berbeda dari aplikasi desktop

- Semua orang memakai browser; tidak ada yang perlu dipasang di komputer atau HP staf. LibreOffice untuk pratinjau dan PDF dokumen Word sudah ada di dalam server. Cetak langsung diganti ekspor PDF lalu cetak PDF-nya.
- Administrator mengatur pengaturan umum, backup, dan Gateway WhatsApp dari browser.
- Belum bisa dari browser: restore backup (pakai `pulihkan.zip` di langkah 5), kunci API asisten AI naskah, dan mode
  server PostgreSQL (data PPK di VPS disimpan di database aplikasi itu sendiri, satu tempat dan ikut backup harian).

## Jika ada masalah

| Gejala | Coba |
| --- | --- |
| Browser tidak bisa membuka domain | `ping <domain>` harus menunjuk IP VPS; `sudo ufw status` harus mengizinkan 80 dan 443. |
| Peringatan sertifikat / HTTPS gagal | `docker compose logs caddy`. Biasanya DNS belum mengarah ke VPS; tunggu lalu `docker compose restart caddy`. |
| Halaman "502" | Aplikasi masih menyala atau berhenti: `docker compose logs app`. |
| "Kata sandi administrator belum dibuat" di log | Isi `PPK_ADMIN_PASSWORD` di `.env`, lalu `docker compose up -d`. |
| Lupa kata sandi administrator | Administrator lain bisa mengatur ulang; bila tidak ada, hubungi pengembang. |
