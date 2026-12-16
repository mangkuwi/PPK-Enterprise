/**
 * Huruf asli PDF untuk Edit PDF: tulisan baru ditulis dengan huruf yang sudah tertanam di file (mis. ArialMT),
 * Huruf tertanam biasanya hanya berisi huruf yang dipakai dokumen (subset); huruf yang tidak ada ditulis dengan huruf standar yang mirip.
 * shortcut: hanya font sederhana (TrueType/Type1, 1 byte per huruf); font Type0/CID memakai huruf standar, tingkatkan bila sering ditemui.
 */
import {
  beginText, decodePDFRawStream, endText, moveText, PDFArray, PDFDict, PDFHexString, PDFName, PDFNumber, PDFOperator, PDFOperatorNames,
  PDFRawStream, popGraphicsState, pushGraphicsState, setFillingGrayscaleColor, setFontAndSize, type PDFDocument, type PDFFont
} from 'pdf-lib';

/** Satu font halaman: nama sumber daya (/TT2), peta huruf → kode, dan lebar per kode (1/1000 ukuran huruf). */
export interface NativeFont { res: string; code: Map<string, number>; width: Map<number, number> }

const hexNum = (h: string) => parseInt(h, 16);
const hexStr = (h: string) => String.fromCodePoint(...(h.match(/.{4}/g) ?? []).map(hexNum));

/** Baca CMap ToUnicode (bfchar + bfrange) → peta kode → huruf. */
export function parseToUnicode(cmap: string): Map<number, string> {
  const m = new Map<number, string>();
  for (const block of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g)) for (const [, c, u] of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>/g)) m.set(hexNum(c), hexStr(u));
  for (const block of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, lo, hi, rest] of block[1].matchAll(/<([0-9a-fA-F]+)>\s*<([0-9a-fA-F]+)>\s*(<[0-9a-fA-F]+>|\[[^\]]*\])/g)) {
      const a = hexNum(lo); const b = hexNum(hi);
      if (rest.startsWith('[')) [...rest.matchAll(/<([0-9a-fA-F]+)>/g)].forEach(([, u], k) => m.set(a + k, hexStr(u)));
      else { const base = hexNum(rest.slice(1, -1)); for (let c = a; c <= b; c++) m.set(c, String.fromCodePoint(base + c - a)); }
    }
  }
  return m;
}

function readFont(pdf: PDFDocument, res: string, d: PDFDict): NativeFont | null {
  const sub = d.get(PDFName.of('Subtype'))?.toString();
  const widths = d.lookup(PDFName.of('Widths')); const first = d.lookup(PDFName.of('FirstChar'));
  if ((sub !== '/TrueType' && sub !== '/Type1') || !(widths instanceof PDFArray) || !(first instanceof PDFNumber)) return null;
  const width = new Map<number, number>();
  widths.asArray().forEach((w, k) => { const v = pdf.context.lookup(w); if (v instanceof PDFNumber) width.set(first.asNumber() + k, v.asNumber()); });
  let uni: Map<number, string> = new Map();
  const tu = d.lookup(PDFName.of('ToUnicode'));
  if (tu instanceof PDFRawStream) { try { uni = parseToUnicode(new TextDecoder('latin1').decode(decodePDFRawStream(tu).decode())); } catch { return null; } }
  else if (d.get(PDFName.of('Encoding'))?.toString() === '/WinAnsiEncoding') for (let c = 32; c < 127; c++) uni.set(c, String.fromCharCode(c));
  const code = new Map<string, number>();
  // lebar 0 = huruf tidak ada di subset
  for (const [c, u] of uni) if (u.length === 1 && ((width.get(c) ?? 0) > 0) && !code.has(u)) code.set(u, c);
  return code.size ? { res, code, width } : null;
}

/** Font halaman dengan BaseFont yang sama seperti `res` (pembuat PDF sering memecah satu huruf menjadi beberapa subset), `res` lebih dulu. */
export function nativeFamily(pdf: PDFDocument, page: number, res: string): NativeFont[] {
  const fonts = pdf.getPage(page).node.Resources()?.lookup(PDFName.of('Font'));
  if (!(fonts instanceof PDFDict) || !res) return [];
  const base = (r: string) => { const d = fonts.lookup(PDFName.of(r)); return d instanceof PDFDict ? d.get(PDFName.of('BaseFont'))?.toString().replace(/^\/[A-Z]{6}\+/, '/') : undefined; };
  const want = base(res); if (!want) return [];
  const names = [res, ...fonts.keys().map((k) => k.asString().slice(1)).filter((k) => k !== res && base(k) === want)];
  return names.flatMap((r) => { const d = fonts.lookup(PDFName.of(r)); const f = d instanceof PDFDict ? readFont(pdf, r, d) : null; return f ? [f] : []; });
}

const pick = (fam: NativeFont[], ch: string) => fam.find((f) => f.code.has(ch));
/** Berapa huruf yang tidak ada di huruf asli (akan memakai huruf standar). */
export const missing = (fam: NativeFont[], text: string) => [...text.replace(/\n/g, '')].filter((ch) => !pick(fam, ch)).length;
export const measureNative = (fam: NativeFont[], std: PDFFont, s: string, size: number) =>
  [...s].reduce((a, ch) => { const f = pick(fam, ch); return a + (f ? (f.width.get(f.code.get(ch)!)! * size) / 1000 : std.widthOfTextAtSize(ch, size)); }, 0);

/** Tulis satu baris dengan huruf asli (huruf yang tidak ada: `std`); `space` = tambahan lebar tiap spasi (poin, untuk rata kanan-kiri). */
export function drawNative(pdf: PDFDocument, page: number, fam: NativeFont[], std: PDFFont, line: string, x: number, y: number, size: number, space = 0) {
  const pg = pdf.getPage(page); let stdKey: PDFName | null = null;
  const ops: PDFOperator[] = [pushGraphicsState(), setFillingGrayscaleColor(0), beginText(), moveText(x, y)];
  let cur: NativeFont | PDFFont | null = null; let arr: PDFArray | null = null;
  const flush = () => { if (arr) ops.push(PDFOperator.of(PDFOperatorNames.ShowTextAdjusted, [arr])); arr = null; };
  for (const ch of line) {
    const f = pick(fam, ch) ?? std;
    if (f !== cur) { flush(); ops.push(setFontAndSize(f === std ? (stdKey ??= pg.node.newFontDictionary(std.name, std.ref)) : (f as NativeFont).res, size)); cur = f; }
    arr ??= pdf.context.obj([]);
    arr.push(f === std ? std.encodeText(ch) : PDFHexString.of((f as NativeFont).code.get(ch)!.toString(16).padStart(2, '0')));
    // TJ: angka negatif = geser ke kanan, dalam 1/1000 ukuran huruf (berlaku untuk penyandian apa pun, tidak seperti Tw)
    if (ch === ' ' && space) arr.push(PDFNumber.of((-space * 1000) / size));
  }
  flush(); ops.push(endText(), popGraphicsState());
  pg.pushOperators(...ops);
}
