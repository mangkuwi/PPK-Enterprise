import { degrees, rgb, StandardFonts, type PDFDocument, type PDFImage } from 'pdf-lib';
/** Modul Tempel TTD: posisi gambar di layar (pecahan 0–1 dari halaman yang tampil) → koordinat PDF. Murni agar bisa diuji. */
export interface Frac { x: number; y: number; w: number; h: number } // kiri-atas, lebar, tinggi; relatif terhadap halaman yang tampil
export interface Box { x: number; y: number; width: number; height: number } // CropBox halaman (satuan PDF)

/**
 * Titik pangkal gambar (pojok kiri-bawah gambar) dalam koordinat PDF + rotasi untuk drawImage pdf-lib,
 * sehingga gambar tampil tegak di halaman yang diputar (/Rotate 0/90/180/270).
 */
export function toPdfPlacement(f: Frac, box: Box, rotation: number) {
  const r = ((rotation % 360) + 360) % 360;
  const { dw, dh } = displaySize(box, r);
  const u = f.x * dw; const v = (f.y + f.h) * dh; // pojok kiri-bawah gambar di layar, dalam poin
  const { x: x0, y: y0, width: W, height: H } = box;
  const [x, y] = r === 90 ? [x0 + v, y0 + u] : r === 180 ? [x0 + W - u, y0 + v] : r === 270 ? [x0 + W - v, y0 + H - u] : [x0 + u, y0 + H - v];
  return { x, y, width: f.w * dw, height: f.h * dh, rotate: r };
}

/** Ukuran halaman yang tampil (poin): lebar/tinggi tertukar bila diputar 90/270. */
export function displaySize(box: Box, rotation: number) {
  const side = (((rotation % 360) + 360) % 360) % 180 === 90;
  return { dw: side ? box.height : box.width, dh: side ? box.width : box.height };
}

/** Isian di atas halaman: gambar TTD, kotak putih penutup, atau teks (latar putih = menutup tulisan lama). */
export type Item = Frac & { id: number; page: number } & ({ kind: 'img'; key: string } | { kind: 'cover' } | { kind: 'text'; text: string; size: number; font: 'times' | 'helvetica'; bold: boolean; bg: boolean });
export const TEXT_PAD = 2; // poin, jarak teks dari tepi kotak (sama di layar dan PDF)
export const LINE = 1.2; // tinggi baris × ukuran huruf
/** Garis dasar dari atas baris, × ukuran huruf: setengah spasi baris + ascent Times/Arial (~0,89), sama dengan browser. */
export const BASE = (LINE - 1) / 2 + 0.89;

/** Gambar semua isian ke PDF (pdf-lib). `image(key)` memberi gambar yang sudah di-embed. */
export async function drawItems(pdf: PDFDocument, items: Item[], image: (key: string) => Promise<PDFImage>) {
  const fonts = {
    times: await pdf.embedFont(StandardFonts.TimesRoman), 'times-bold': await pdf.embedFont(StandardFonts.TimesRomanBold),
    helvetica: await pdf.embedFont(StandardFonts.Helvetica), 'helvetica-bold': await pdf.embedFont(StandardFonts.HelveticaBold)
  };
  for (const it of items) {
    const page = pdf.getPage(it.page); const box = page.getCropBox(); const rot = page.getRotation().angle;
    const p = toPdfPlacement(it, box, rot); const rotate = degrees(p.rotate);
    if (it.kind === 'img') { page.drawImage(await image(it.key), { ...p, rotate }); continue; }
    if (it.kind === 'cover' || it.bg) page.drawRectangle({ ...p, rotate, color: rgb(1, 1, 1) });
    if (it.kind === 'cover') continue;
    const { dw, dh } = displaySize(box, rot); const font = fonts[it.bold ? `${it.font}-bold` as const : it.font];
    it.text.split('\n').forEach((line, i) => {
      if (!line) return;
      try { font.encodeText(line); } catch { throw new Error(`Ada huruf yang tidak didukung di teks "${line.slice(0, 40)}". Gunakan huruf Latin biasa.`); }
      // kotak setinggi BASE dari atas baris: pojok kiri-bawahnya = garis dasar huruf
      const top = it.y * dh + TEXT_PAD + i * it.size * LINE;
      const b = toPdfPlacement({ x: it.x + TEXT_PAD / dw, y: top / dh, w: 0, h: (it.size * BASE) / dh }, box, rot);
      page.drawText(line, { x: b.x, y: b.y, size: it.size, font, rotate, color: rgb(0, 0, 0) });
    });
  }
}

/** Potongan tulisan asli PDF yang bisa diklik untuk diedit: kotak (pecahan halaman tampil, termasuk jarak tepi) + gaya huruf. */
export interface TextRun extends Frac { str: string; size: number; font: 'times' | 'helvetica'; bold: boolean }

/** Item teks pdfjs → TextRun. `t` = transform item, `vt` = transform viewport skala 1 (satuan poin). Teks miring/vertikal dilewati. */
export function textRun(str: string, t: number[], width: number, vt: number[], dw: number, dh: number, fontName = ''): TextRun | null {
  const m = [vt[0] * t[0] + vt[2] * t[1], vt[1] * t[0] + vt[3] * t[1], vt[0] * t[2] + vt[2] * t[3], vt[1] * t[2] + vt[3] * t[3], vt[0] * t[4] + vt[2] * t[5] + vt[4], vt[1] * t[4] + vt[3] * t[5] + vt[5]];
  if (!str.trim() || Math.abs(m[1]) > 0.01 || Math.abs(m[2]) > 0.01 || m[0] <= 0) return null;
  const size = Math.abs(m[3]); const left = m[4]; const base = m[5];
  return {
    str, size: Math.round(size * 10) / 10,
    font: /times|serif|roman|bookman|georgia|garamond|cambria|cmr/i.test(fontName) && !/sans/i.test(fontName) ? 'times' : 'helvetica',
    bold: /bold|black|heavy|semibold|demi/i.test(fontName),
    x: (left - TEXT_PAD) / dw, y: (base - BASE * size - TEXT_PAD) / dh, w: (width + 2 * TEXT_PAD) / dw, h: (LINE * size + 2 * TEXT_PAD) / dh
  };
}

export type PageOp = { op: 'rotate'; page: number } | { op: 'remove'; page: number } | { op: 'move'; page: number; to: number };

/** Atur halaman langsung pada PDF (pdf-lib) dan sesuaikan isian: halaman dihapus/diputar = isiannya dibuang.
 * Satu langkah per PDF yang baru dimuat: cache getPages() pdf-lib basi setelah insertPage. */
export function applyPageOp(pdf: PDFDocument, items: Item[], o: PageOp): Item[] {
  const n = pdf.getPageCount();
  if (o.op === 'rotate') { const pg = pdf.getPage(o.page); pg.setRotation(degrees((pg.getRotation().angle + 90) % 360)); return items.filter((i) => i.page !== o.page); }
  if (o.op === 'remove') {
    if (n <= 1) throw new Error('PDF harus punya minimal satu halaman.');
    pdf.removePage(o.page);
    return items.filter((i) => i.page !== o.page).map((i) => (i.page > o.page ? { ...i, page: i.page - 1 } : i));
  }
  if (o.to < 0 || o.to >= n || o.to === o.page) return items;
  const pg = pdf.getPage(o.page); pdf.removePage(o.page); pdf.insertPage(o.to, pg);
  const map = [...Array(n).keys()]; map.splice(o.to, 0, ...map.splice(o.page, 1)); // map[baru] = lama
  return items.map((i) => ({ ...i, page: map.indexOf(i.page) }));
}

/** Nama berkas hasil: "surat.pdf" → "surat-ttd.pdf". */
export const stampedName = (name: string) => `${name.replace(/\.pdf$/i, '') || 'dokumen'}-ttd.pdf`;
