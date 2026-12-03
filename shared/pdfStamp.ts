/** Modul Tempel TTD: posisi gambar di layar (pecahan 0–1 dari halaman yang tampil) → koordinat PDF. Murni agar bisa diuji. */
export interface Frac { x: number; y: number; w: number; h: number } // kiri-atas, lebar, tinggi; relatif terhadap halaman yang tampil
export interface Box { x: number; y: number; width: number; height: number } // CropBox halaman (satuan PDF)

/**
 * Titik pangkal gambar (pojok kiri-bawah gambar) dalam koordinat PDF + rotasi untuk drawImage pdf-lib,
 * sehingga gambar tampil tegak di halaman yang diputar (/Rotate 0/90/180/270).
 */
export function toPdfPlacement(f: Frac, box: Box, rotation: number) {
  const r = ((rotation % 360) + 360) % 360;
  const side = r === 90 || r === 270;
  const dw = side ? box.height : box.width; const dh = side ? box.width : box.height; // ukuran halaman yang tampil
  const u = f.x * dw; const v = (f.y + f.h) * dh; // pojok kiri-bawah gambar di layar, dalam poin
  const { x: x0, y: y0, width: W, height: H } = box;
  const [x, y] = r === 90 ? [x0 + v, y0 + u] : r === 180 ? [x0 + W - u, y0 + v] : r === 270 ? [x0 + W - v, y0 + H - u] : [x0 + u, y0 + H - v];
  return { x, y, width: f.w * dw, height: f.h * dh, rotate: r };
}

/** Nama berkas hasil: "surat.pdf" → "surat-ttd.pdf". */
export const stampedName = (name: string) => `${name.replace(/\.pdf$/i, '') || 'dokumen'}-ttd.pdf`;
