/**
 * Edit PDF seperti Word: membuang perintah penulis teks (Tj/TJ/'/") milik tulisan yang diedit dari isi halaman,
 * sehingga tulisan lama benar-benar hilang (tidak tersalin), lalu tulisan baru digambar di tempatnya.
 * Posisi awal tiap perintah dihitung dari CTM × matriks teks; perintah lanjutan di baris yang sama ikut status perintah sebelumnya.
 */
import { decodePDFRawStream, PDFArray, PDFName, PDFRawStream, type PDFDocument } from 'pdf-lib';

/** Tulisan sasaran dalam koordinat PDF (poin): titik awal garis dasar, lebar, ukuran huruf. */
export interface TextTarget { x: number; y: number; w: number; size: number }
type M = number[];
const mul = (a: M, b: M): M => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[4] * b[0] + a[5] * b[2] + b[4], a[4] * b[1] + a[5] * b[3] + b[5]];
const I: M = [1, 0, 0, 1, 0, 0];
const WS = new Set([0, 9, 10, 12, 13, 32]);
const DELIM = new Set([...'()<>[]{}/%'].map((c) => c.charCodeAt(0)));

/** Pecah isi halaman menjadi operator + angka operannya, dengan rentang byte (operan pertama s.d. akhir operator). */
function* ops(b: Uint8Array): Generator<{ op: string; nums: (number | null)[]; start: number; end: number }> {
  let i = 0; let nums: (number | null)[] = []; let start = -1;
  const mark = () => { if (start < 0) start = i; };
  while (i < b.length) {
    const c = b[i];
    if (WS.has(c)) { i++; continue; }
    if (c === 37) { while (i < b.length && b[i] !== 10 && b[i] !== 13) i++; continue; } // % komentar
    if (c === 40) { // (string), boleh bersarang, \ = escape
      mark(); let depth = 0;
      for (; i < b.length; i++) { if (b[i] === 92) { i++; continue; } if (b[i] === 40) depth++; else if (b[i] === 41 && --depth === 0) { i++; break; } }
      nums.push(null); continue;
    }
    if (c === 60 && b[i + 1] !== 60) { mark(); while (i < b.length && b[i] !== 62) i++; i++; nums.push(null); continue; } // <hex>
    if (c === 60 || c === 62) { mark(); i += 2; nums.push(null); continue; } // << >>
    if (c === 91 || c === 93 || c === 123 || c === 125) { mark(); i++; nums.push(null); continue; }
    if (c === 47) { mark(); i++; while (i < b.length && !WS.has(b[i]) && !DELIM.has(b[i])) i++; nums.push(null); continue; } // /nama
    mark(); const s = i;
    while (i < b.length && !WS.has(b[i]) && !DELIM.has(b[i])) i++;
    if (i === s) { i++; continue; } // pembatas nyasar, mis. kurung tutup tanpa pasangan
    const word = String.fromCharCode(...b.subarray(s, i));
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) { nums.push(Number(word)); continue; }
    if (word === 'true' || word === 'false' || word === 'null') { nums.push(null); continue; }
    if (word === 'BI') { // gambar sisipan: lompati data biner sampai "EI"
      while (i < b.length && !(WS.has(b[i - 1]) && b[i] === 69 && b[i + 1] === 73 && (i + 2 >= b.length || WS.has(b[i + 2])))) i++;
      i += 2;
    }
    yield { op: word, nums, start, end: i };
    nums = []; start = -1;
  }
}

/**
 * Buang perintah teks yang titik awalnya jatuh di salah satu sasaran. Mengembalikan isi baru + sasaran mana yang kena.
 * shortcut: teks di dalam Form XObject (mis. kop surat sebagai stempel) tidak dijangkau; pemanggil memakai kotak putih bila tidak kena.
 */
export function removeTextOps(content: Uint8Array, targets: TextTarget[]): { content: Uint8Array; hit: boolean[] } {
  const hit = targets.map(() => false); const cut: [number, number][] = [];
  let ctm = I; const stack: M[] = []; let tm = I; let tlm = I; let tl = 0;
  let fresh = true; let prevIn = -1;
  const line = (tx: number, ty: number) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; fresh = true; };
  const show = (start: number, end: number) => {
    let inT = prevIn;
    if (fresh) {
      const m = mul(tm, ctm); const x = m[4]; const y = m[5];
      inT = targets.findIndex((t) => Math.abs(y - t.y) <= t.size * 0.35 && x >= t.x - t.size * 0.35 && x <= t.x + t.w - t.size * 0.2);
    }
    if (inT >= 0) { hit[inT] = true; cut.push([start, end]); }
    prevIn = inT; fresh = false;
  };
  for (const o of ops(content)) {
    const n = o.nums as number[];
    switch (o.op) {
      case 'q': stack.push(ctm); break;
      case 'Q': ctm = stack.pop() ?? I; break;
      case 'cm': if (n.length === 6 && n.every((v) => v !== null)) ctm = mul(n, ctm); break;
      case 'BT': tm = tlm = I; fresh = true; prevIn = -1; break;
      case 'Tm': if (n.length === 6) { tm = tlm = n.slice(); fresh = true; } break;
      case 'Td': line(n[0], n[1]); break;
      case 'TD': tl = -n[1]; line(n[0], n[1]); break;
      case 'TL': tl = n[0]; break;
      case 'T*': line(0, -tl); break;
      case 'Tj': case 'TJ': show(o.start, o.end); break;
      case "'": line(0, -tl); show(o.start, o.end); break;
      case '"': line(0, -tl); show(o.start, o.end); break;
    }
  }
  if (!cut.length) return { content, hit };
  const parts: Uint8Array[] = []; let at = 0;
  for (const [s, e] of cut) { parts.push(content.subarray(at, s), Uint8Array.of(32)); at = e; }
  parts.push(content.subarray(at));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0;
  for (const p of parts) { out.set(p, k); k += p.length; }
  return { content: out, hit };
}

/** Terapkan removeTextOps ke satu halaman pdf-lib. Isi yang tidak bisa dibaca (filter tak dikenal) = tidak ada yang dibuang. */
export function removePageText(pdf: PDFDocument, pageIndex: number, targets: TextTarget[]): boolean[] {
  const page = pdf.getPage(pageIndex); const c = page.node.Contents();
  const streams = c instanceof PDFArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
  let joined: Uint8Array;
  try {
    const parts = streams.map((s) => { if (!(s instanceof PDFRawStream)) throw new Error('isi halaman tidak dikenal'); return decodePDFRawStream(s).decode(); });
    joined = new Uint8Array(parts.reduce((a, p) => a + p.length + 1, 0)); let k = 0;
    for (const p of parts) { joined.set(p, k); k += p.length; joined[k++] = 10; }
  } catch { return targets.map(() => false); }
  const r = removeTextOps(joined, targets);
  if (r.hit.some(Boolean)) page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(r.content)));
  return r.hit;
}
