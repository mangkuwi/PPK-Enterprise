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

## 5. Pindahkan data dari laptop (setelah uji coba)

Lakukan hanya bila data di laptop sudah ingin dipakai di VPS. Data VPS yang sudah ada akan **diganti**.

1. Di laptop: pastikan *Pengaturan → Server PPK* menunjukkan mode **lokal** (bukan PostgreSQL; bila PostgreSQL, tanyakan dulu).
   Tutup aplikasi dan matikan `npm run server`.
2. Salin berkas `naskahdinas.db` dari folder `data` di folder data laptop (lokasinya tertulis di baris `Data:` saat
   `npm run server` dijalankan) ke VPS, misalnya dengan WinSCP ke `/opt/ppk/deploy/`.
3. Di VPS:
   ```
   cd /opt/ppk/deploy
   docker compose stop app
   docker compose cp naskahdinas.db app:/data/data/naskahdinas.db
   docker compose run --rm --no-deps --user root app sh -c "rm -f /data/data/naskahdinas.db-wal /data/data/naskahdinas.db-shm && chown -R node:node /data"
   docker compose start app
   rm naskahdinas.db
   ```
4. Masuk dengan akun dan kata sandi yang sama seperti di laptop. Cocokkan angka di Dashboard dengan laptop.

## Backup

Server membuat backup penuh **setiap hari** ke volume data (14 terakhir disimpan). Administrator juga bisa membuat
backup kapan saja dari *Pengaturan* di browser. Simpan salinan di luar VPS, misalnya seminggu sekali:

```
cd /opt/ppk/deploy && docker compose cp app:/data/backups ./salinan-backup
```

lalu unduh folder `salinan-backup` dengan WinSCP. Volume `ppk-data` tetap ada walau kontainer dibuat ulang;
jangan jalankan `docker compose down -v` (opsi `-v` menghapus data).

## Memperbarui aplikasi

```
cd /opt/ppk && git pull && cd deploy && docker compose up -d --build
```

Staf perlu masuk lagi setelah pembaruan (sesi disimpan di memori server).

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
- Belum bisa dari browser: restore backup dan mode server PostgreSQL (data PPK di VPS disimpan di database aplikasi
  itu sendiri, satu tempat dan ikut backup harian).

## Jika ada masalah

| Gejala | Coba |
| --- | --- |
| Browser tidak bisa membuka domain | `ping <domain>` harus menunjuk IP VPS; `sudo ufw status` harus mengizinkan 80 dan 443. |
| Peringatan sertifikat / HTTPS gagal | `docker compose logs caddy`. Biasanya DNS belum mengarah ke VPS; tunggu lalu `docker compose restart caddy`. |
| Halaman "502" | Aplikasi masih menyala atau berhenti: `docker compose logs app`. |
| "Kata sandi administrator belum dibuat" di log | Isi `PPK_ADMIN_PASSWORD` di `.env`, lalu `docker compose up -d`. |
| Lupa kata sandi administrator | Administrator lain bisa mengatur ulang; bila tidak ada, hubungi pengembang. |
