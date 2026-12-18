#!/bin/sh
# Dipanggil GitHub Actions (workflow "Perbarui VPS") lewat SSH: ambil kode terbaru lalu bangun ulang aplikasi.
# Isi dibungkus { } agar seluruh skrip terbaca dulu sebelum git pull mengganti file ini.
{
  set -e
  cd /opt/ppk
  git pull --ff-only
  cd deploy
  docker compose build --pull && docker compose up -d # --pull: ambil image dasar Node terbaru (tambalan keamanan); gateway WhatsApp ikut bila .env berisi COMPOSE_PROFILES=whatsapp
  docker image prune -f        # buang image lama agar disk VPS tidak penuh
  exit 0
}
