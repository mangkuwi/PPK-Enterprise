import { degrees, rgb, setWordSpacing, StandardFonts, type PDFDocument, type PDFFont, type PDFImage } from 'pdf-lib';
import { removePageText, type TextTarget } from './pdfText';
import { drawNative, measureNative, missing, nativeFamily } from './pdfFont';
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

/**
 * Cek hasil pembuangan per halaman: tulisan asli yang diedit harus hilang dan tulisan lain tidak boleh ikut hilang.
 * `before`/`after` = daftar tulisan (pdfjs) halaman itu sebelum dan sesudah. Mengembalikan true bila aman.
 */
export function removalSafe(before: string[], after: string[], edited: string[], added: string[]): boolean {
  // dihitung per huruf (spasi diabaikan): pdfjs bisa memecah/menggabung potongan tulisan secara berbeda setelah diubah
  const count = (l: string[], m = new Map<string, number>(), k = 1) => { for (const ch of l.join('').replace(/\s/g, '')) m.set(ch, (m.get(ch) ?? 0) + k); return m; };
  const want = count(added, count(edited, count(before), -1));
  const got = count(after);
  return [...new Set([...want.keys(), ...got.keys()])].every((ch) => (want.get(ch) ?? 0) === (got.get(ch) ?? 0));
}

/** Ukuran halaman yang tampil (poin): lebar/tinggi tertukar bila diputar 90/270. */
export function displaySize(box: Box, rotation: number) {
  const side = (((rotation % 360) + 360) % 360) % 180 === 90;
  return { dw: side ? box.height : box.width, dh: side ? box.width : box.height };
}

/** Tulisan asli yang sedang diedit: posisinya di PDF + keadaan awal, untuk dibuang dari isi halaman bila diubah. */
export type TextSource = TextTarget & { str: string; fx: number; fy: number; font: 'times' | 'helvetica'; bold: boolean };

/** Isian di atas halaman: gambar TTD, kotak putih penutup, atau teks (latar putih = menutup tulisan lama). */
export type Item = Frac & { id: number; page: number } & ({ kind: 'img'; key: string } | { kind: 'cover' } | { kind: 'text'; text: string; size: number; font: 'times' | 'helvetica'; bold: boolean; bg: boolean; src?: TextSource; para?: Para });
export const TEXT_PAD = 2; // poin, jarak teks dari tepi kotak (sama di layar dan PDF)
export const LINE = 1.2; // tinggi baris × ukuran huruf
/** Garis dasar dari atas baris, × ukuran huruf: setengah spasi baris + ascent Times/Arial (~0,89), sama dengan browser. */
export const BASE = (LINE - 1) / 2 + 0.89;

/** Tulisan asli yang diklik tetapi tidak diubah sama sekali: tidak disentuh. */
export const unchanged = (it: Extract<Item, { kind: 'text' }>) => it.para ? it.text === it.para.text && it.size === it.para.size && it.font === it.para.font && it.bold === it.para.bold : !!it.src && it.text === it.src.str && it.size === it.src.size && it.font === it.src.font && it.bold === it.src.bold
  && Math.abs(it.x - it.src.fx) < 1e-6 && Math.abs(it.y - it.src.fy) < 1e-6;

/**
 * Gambar semua isian ke PDF (pdf-lib). `image(key)` memberi gambar yang sudah di-embed.
 * Tulisan asli yang diedit dibuang dulu dari isi halaman (seperti Word); bila tidak bisa, ditutup kotak putih.
 * `keepOriginal` = id isian yang tulisan aslinya tidak dibuang (cadangan bila pembuangan ikut mengenai tulisan lain).
 * Mengembalikan jumlah tulisan yang terpaksa ditutup kotak putih.
 */
export async function drawItems(pdf: PDFDocument, all: Item[], image: (key: string) => Promise<PDFImage>, keepOriginal = new Set<number>()): Promise<number> {
  const items = all.filter((it) => it.kind !== 'text' || (!it.para && !unchanged(it))); // paragraf diterapkan lebih dulu lewat replaceParagraph
  const removed = new Set<number>(); let covered = 0;
  for (const pg of new Set(items.map((i) => i.page))) {
    const edits = items.filter((i): i is Extract<Item, { kind: 'text' }> => i.page === pg && i.kind === 'text' && !!i.src);
    covered += edits.filter((e) => keepOriginal.has(e.id)).length;
    edits.splice(0, edits.length, ...edits.filter((e) => !keepOriginal.has(e.id)));
    if (!edits.length) continue;
    const { hit } = removePageText(pdf, pg, edits.map((e) => e.src!));
    edits.forEach((e, k) => { if (hit[k]) removed.add(e.id); else covered++; });
  }
  const fonts = {
    times: await pdf.embedFont(StandardFonts.TimesRoman), 'times-bold': await pdf.embedFont(StandardFonts.TimesRomanBold),
    helvetica: await pdf.embedFont(StandardFonts.Helvetica), 'helvetica-bold': await pdf.embedFont(StandardFonts.HelveticaBold)
  };
  for (const it of items) {
    const page = pdf.getPage(it.page); const box = page.getCropBox(); const rot = page.getRotation().angle;
    const p = toPdfPlacement(it, box, rot); const rotate = degrees(p.rotate);
    if (it.kind === 'img') { page.drawImage(await image(it.key), { ...p, rotate }); continue; }
    if (it.kind === 'cover' || (it.bg && !removed.has(it.id))) page.drawRectangle({ ...p, rotate, color: rgb(1, 1, 1) });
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
  return covered;
}

/** Potongan tulisan asli PDF yang bisa diklik untuk diedit: kotak (pecahan halaman tampil, termasuk jarak tepi) + gaya huruf. */
export interface TextRun extends Frac { str: string; size: number; font: 'times' | 'helvetica'; bold: boolean; pdf: TextTarget }

/** Item teks pdfjs → TextRun. `t` = transform item, `vt` = transform viewport skala 1 (satuan poin). Teks miring/vertikal dilewati. */
export function textRun(str: string, t: number[], width: number, vt: number[], dw: number, dh: number, fontName = ''): TextRun | null {
  const m = [vt[0] * t[0] + vt[2] * t[1], vt[1] * t[0] + vt[3] * t[1], vt[0] * t[2] + vt[2] * t[3], vt[1] * t[2] + vt[3] * t[3], vt[0] * t[4] + vt[2] * t[5] + vt[4], vt[1] * t[4] + vt[3] * t[5] + vt[5]];
  if (!str.trim() || Math.abs(m[1]) > 0.01 || Math.abs(m[2]) > 0.01 || m[0] <= 0) return null;
  const size = Math.abs(m[3]); const left = m[4]; const base = m[5];
  return {
    str, size: Math.round(size * 10) / 10,
    font: /times|serif|roman|bookman|georgia|garamond|cambria|cmr/i.test(fontName) && !/sans/i.test(fontName) ? 'times' : 'helvetica',
    bold: /bold|black|heavy|semibold|demi/i.test(fontName),
    pdf: { x: t[4], y: t[5], w: width, size: Math.round(size * 10) / 10 },
    x: (left - TEXT_PAD) / dw, y: (base - BASE * size - TEXT_PAD) / dh, w: (width + 2 * TEXT_PAD) / dw, h: (LINE * size + 2 * TEXT_PAD) / dh
  };
}

/**
 * Satu paragraf tulisan asli (baris-baris yang bersambung karena terpotong lebar), dalam koordinat PDF:
 * left/right/top = tepi kiri, batas kanan, garis dasar baris pertama; lead = jarak antarbaris; floor = garis dasar tulisan terbawah di bawahnya.
 */
export interface Para { targets: TextTarget[]; strs: string[]; text: string; left: number; width: number; indent: number; top: number; lead: number; lines: number; size: number; font: 'times' | 'helvetica'; bold: boolean; justify: boolean; floor: number; box: Frac }

/** Kelompokkan tulisan halaman menjadi baris (sambung mendatar), lalu ambil paragraf yang memuat tulisan ke-i. dw/dh = ukuran halaman tampil (poin). */
export function paragraphAt(runs: TextRun[], i: number, dw: number, dh: number): Para {
  type L = { y: number; size: number; left: number; right: number; runs: TextRun[] };
  const lines: L[] = [];
  for (const r of [...runs].sort((a, b) => b.pdf.y - a.pdf.y || a.pdf.x - b.pdf.x)) {
    const p = r.pdf; const gap = (l: L) => p.x - l.right;
    const l = lines.find((l) => Math.abs(l.y - p.y) < 0.3 * p.size && gap(l) > -p.size && gap(l) < 1.5 * p.size);
    if (l) { l.runs.push(r); l.right = Math.max(l.right, p.x + p.w); } else lines.push({ y: p.y, size: p.size, left: p.x, right: p.x + p.w, runs: [r] });
  }
  const textOf = (l: L) => l.runs.reduce((s, r, k) => s + (k && r.pdf.x - (l.runs[k - 1].pdf.x + l.runs[k - 1].pdf.w) > 0.15 * r.pdf.size && !/\s$/.test(s) && !/^\s/.test(r.str) ? ' ' : '') + r.str, '').trim();
  const margin = Math.max(...lines.map((l) => l.right));
  // baris a bersambung ke b bila kata pertama b tidak akan muat di sisa baris a (a terpotong karena lebar)
  const wraps = (a: L, b: L) => a.right + (textOf(b).split(/\s/)[0].length + 1) * 0.5 * b.size >= margin - 0.5 * a.size;
  const near = (a: L, b: L, lead: number) => {
    const d = a.y - b.y;
    return Math.abs(a.size - b.size) < 0.6 && Math.abs(a.left - b.left) <= 4 * a.size && b.left < a.right && a.left < b.right
      && (lead ? Math.abs(d - lead) <= 0.2 * lead : d >= 0.9 * a.size && d <= 1.9 * a.size);
  };
  const next = (a: L, dir: 1 | -1) => lines.filter((b) => (b.y - a.y) * dir > 0.3 * a.size && b.left < a.right && a.left < b.right).sort((x, y) => (x.y - y.y) * dir)[0];
  const start = lines.find((l) => l.runs.includes(runs[i]))!;
  const para = [start]; let lead = 0;
  for (let b = next(start, -1); b && near(para[para.length - 1], b, lead) && wraps(para[para.length - 1], b); b = next(b, -1)) { lead ||= para[para.length - 1].y - b.y; para.push(b); }
  for (let a = next(start, 1); a && near(a, para[0], lead) && wraps(a, para[0]); a = next(a, 1)) { lead ||= a.y - para[0].y; para.unshift(a); }
  const last = para[para.length - 1]; const first = para[0]; const size = first.size;
  const body = para.length > 1 ? Math.min(...para.slice(1).map((l) => l.left)) : first.left;
  const left = Math.min(body, first.left); const right = para.length > 1 ? Math.max(...para.map((l) => l.right)) : margin;
  const all = para.flatMap((l) => l.runs); const lead2 = lead || LINE * size;
  const below = lines.filter((l) => l.y < last.y - 0.3 * size);
  const top = first.runs.reduce((a, b) => (a.y < b.y ? a : b)); const leftRun = para.flatMap((l) => l.runs).reduce((a, b) => (a.x < b.x ? a : b));
  return {
    targets: all.map((r) => r.pdf), strs: all.map((r) => r.str), text: para.map(textOf).join(' '),
    left, width: right - left, indent: first.left - left, top: first.y, lead: lead2, lines: para.length, size, font: top.font, bold: top.bold,
    justify: para.length > 1 && para.slice(0, -1).every((l) => l.right >= margin - size), // rata kanan-kiri: baris non-terakhir sampai dekat tepi kanan
    floor: below.length ? Math.min(...below.map((l) => l.y)) : Infinity,
    box: { x: leftRun.x, y: top.y + (LINE * size - lead2) / 2 / dh, w: (right - left + 2 * TEXT_PAD) / dw, h: (para.length * lead2 + 2 * TEXT_PAD) / dh }
  };
}

/** Semua paragraf halaman, urut dari atas (untuk Asisten AI). */
export function paragraphsOf(runs: TextRun[], dw: number, dh: number): Para[] {
  const seen = new Set<TextTarget>(); const out: Para[] = [];
  runs.forEach((r, i) => { if (seen.has(r.pdf)) return; const p = paragraphAt(runs, i, dw, dh); p.targets.forEach((t) => seen.add(t)); out.push(p); });
  return out.sort((a, b) => b.top - a.top || a.left - b.left);
}

/** Potong satu paragraf menjadi baris selebar `width` (baris pertama `first`), per kata seperti Word. */
export function wrapText(text: string, width: number, first: number, measure: (s: string) => number): string[] {
  const out: string[] = []; let cur = '';
  for (const w of text.split(/\s+/).filter(Boolean)) {
    const t = cur ? `${cur} ${w}` : w;
    if (cur && measure(t) > (out.length ? width : first)) { out.push(cur); cur = w; } else cur = t;
  }
  return [...out, cur];
}

/**
 * Ganti satu paragraf seperti Word: tulisan lama dibuang dari isi halaman, teks baru disusun ulang selebar paragraf,
 * dan isi di bawahnya bergeser bila jumlah baris berubah. `fallback` = tutup kotak putih tanpa menggeser (bila pembuangan gagal).
 * shortcut: hanya halaman tanpa putaran (/Rotate 0); halaman diputar memakai edit per baris.
 */
export async function replaceParagraph(pdf: PDFDocument, page: number, p: Para, it: { text: string; size: number; font: 'times' | 'helvetica'; bold: boolean }, fallback = false) {
  const pg = pdf.getPage(page);
  const font: PDFFont = await pdf.embedFont(it.font === 'times' ? (it.bold ? StandardFonts.TimesRomanBold : StandardFonts.TimesRoman) : (it.bold ? StandardFonts.HelveticaBold : StandardFonts.Helvetica));
  const lead = p.lead * (it.size / p.size);
  // huruf asli PDF bila gaya tidak diubah; huruf yang tidak ada di file memakai huruf standar
  const res = removePageText(pdf, page, p.targets, undefined, true).font.find(Boolean) ?? '';
  const fam = !fallback && it.font === p.font && it.bold === p.bold ? nativeFamily(pdf, page, res) : [];
  const native = fam.length > 0 && missing(fam, it.text) < [...it.text].length;
  const measure = (s: string) => (native ? measureNative(fam, font, s, it.size) : font.widthOfTextAtSize(s, it.size));
  const lines: string[] = []; const ends = new Set<number>(); // Enter = paragraf baru; baris terakhirnya tidak dirata kanan-kiri
  for (const part of it.text.split('\n')) { lines.push(...wrapText(part, p.width, lines.length ? p.width : p.width - p.indent, measure)); ends.add(lines.length - 1); }
  for (const l of lines) { try { font.encodeText(l.split('').filter((ch) => !native || missing(fam, ch)).join('')); } catch { throw new Error(`Ada huruf yang tidak didukung di teks "${l.slice(0, 40)}". Gunakan huruf Latin biasa.`); } }
  const dy = lines.length * lead - p.lines * p.lead;
  let hit = false;
  if (!fallback) hit = removePageText(pdf, page, p.targets, { below: p.top - (p.lines - 1) * p.lead - 0.3 * p.size, dy }).hit.some(Boolean);
  if (!hit) pg.drawRectangle({ x: p.left - TEXT_PAD, y: p.top - (p.lines - 1) * p.lead - 0.3 * p.size, width: p.width + 2 * TEXT_PAD, height: (p.lines - 1) * p.lead + 1.3 * p.size, color: rgb(1, 1, 1) });
  lines.forEach((l, k) => {
    if (!l) return;
    const x = p.left + (k ? 0 : p.indent); const room = p.width - (k ? 0 : p.indent);
    const spaces = l.split(' ').length - 1;
    const tw = p.justify && !ends.has(k) && spaces ? Math.min(it.size, (room - measure(l)) / spaces) : 0;
    if (native && hit) return drawNative(pdf, page, fam, font, l, x, p.top - k * lead, it.size, Math.max(0, tw));
    if (tw > 0) pg.pushOperators(setWordSpacing(tw));
    pg.drawText(l, { x, y: p.top - k * lead, size: it.size, font, color: rgb(0, 0, 0) });
    if (tw > 0) pg.pushOperators(setWordSpacing(0));
  });
  return { hit, native: native && hit ? missing(fam, it.text) : -1, lines: lines.filter(Boolean), overflow: hit && p.floor - dy < pg.getCropBox().y + 10 };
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
