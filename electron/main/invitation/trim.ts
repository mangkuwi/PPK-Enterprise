import { nativeImage } from 'electron';
import type { SignImage } from './docx';

/** Kotak tinta (piksel tidak transparan dan tidak putih) pada bitmap BGRA, dengan sedikit ruang. null bila kosong. */
export function inkBounds(px: Uint8Array, w: number, h: number): { x: number; y: number; width: number; height: number } | null {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4;
    if (px[i + 3] > 32 && (px[i] < 200 || px[i + 1] < 200 || px[i + 2] < 200)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (x1 < 0) return null;
  const pad = Math.max(2, Math.round(Math.max(x1 - x0, y1 - y0) * 0.03));
  const x = Math.max(0, x0 - pad); const y = Math.max(0, y0 - pad);
  return { x, y, width: Math.min(w, x1 + pad + 1) - x, height: Math.min(h, y1 + pad + 1) - y };
}

/** Buang tepi kosong spesimen agar gambar paraf/tanda tangan benar-benar di tengah kolomnya. Di luar Electron (test) gambar dipakai apa adanya. */
export function trimSign(img: SignImage): SignImage {
  const ni = nativeImage?.createFromBuffer(img.data);
  if (!ni || ni.isEmpty()) return img;
  const { width, height } = ni.getSize();
  const r = inkBounds(ni.toBitmap(), width, height);
  if (!r || (r.width === width && r.height === height)) return img;
  return { data: ni.crop(r).toPNG(), type: 'png', width: r.width, height: r.height };
}
