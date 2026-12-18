# PPK Management mode server untuk VPS (Linux tanpa layar). Dibangun dari folder deploy/ lewat docker compose.
# Aplikasi berjalan sebagai Electron tersembunyi (xvfb) agar ekspor PDF dan modul database sama persis dengan desktop.
# Tesseract (bahasa Indonesia) + pdftoppm: OCR lokal untuk PDF undangan hasil scan.
# LibreOffice (Writer + Impress) + font Carlito/Caladea (pengganti Calibri/Cambria) untuk pratinjau dan PDF dokumen Word dan laporan PowerPoint di server.
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY scripts ./scripts
RUN npm ci --no-audit --no-fund
COPY . .
# Typecheck sudah dijalankan CI; di image cukup build tampilan + proses utama.
RUN npm run build:renderer && npm run build:electron

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      xvfb xauth libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgtk-3-0 libgbm1 libasound2 libxss1 libxshmfence1 \
      libreoffice-writer-nogui libreoffice-impress-nogui fonts-liberation fonts-crosextra-carlito fonts-crosextra-caladea fonts-dejavu ca-certificates tzdata \
      poppler-utils tesseract-ocr tesseract-ocr-ind \
    && rm -rf /var/lib/apt/lists/*
ENV TZ=Asia/Jakarta
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-electron ./dist-electron
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
# Hanya mendengarkan di 127.0.0.1: satu-satunya pintu masuk adalah Caddy (HTTPS) yang berbagi jaringan dengan kontainer ini.
CMD ["xvfb-run", "-a", "node_modules/.bin/electron", ".", "--server", "--no-sandbox", "--password-store=basic", "--user-data-dir=/data", "--host=127.0.0.1", "--port=8080"]
