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
function* ops(b: Uint8Array): Generator<{ op: string; nums: (number | null)[]; name: string; start: number; end: number }> {
  let i = 0; let nums: (number | null)[] = []; let start = -1; let name = '';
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
    if (c === 47) { mark(); const s = ++i; while (i < b.length && !WS.has(b[i]) && !DELIM.has(b[i])) i++; name = String.fromCharCode(...b.subarray(s, i)); nums.push(null); continue; } // /nama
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
    yield { op: word, nums, name, start, end: i };
    nums = []; start = -1; name = '';
  }
}

const inv = (m: M): M => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d]; };
const f = (v: number) => String(Math.round(v * 1000) / 1000);
/** Geser isi di bawah garis `below` (koordinat PDF) turun sejauh `dy` poin (negatif = naik), seperti baris berikut di Word. */
export interface Shift { below: number; dy: number }
const PATH = new Set(['m', 'l', 'c', 'v', 'y', 're', 'h']);
const PAINT = new Set(['S', 's', 'f', 'F', 'f*', 'B', 'B*', 'b', 'b*', 'n']);

/**
 * Buang perintah teks yang titik awalnya jatuh di salah satu sasaran, dan (opsional) geser isi di bawah `shift.below`:
 * teks lewat text rise (Ts), gambar dan garis/kotak lewat `q cm … Q`. Mengembalikan isi baru + sasaran mana yang kena.
 * shortcut: teks di dalam Form XObject (mis. kop surat sebagai stempel) tidak dijangkau; pemanggil memakai kotak putih bila tidak kena.
 */
export function removeTextOps(content: Uint8Array, targets: TextTarget[], shift?: Shift): { content: Uint8Array; hit: boolean[]; font: string[] } {
  const hit = targets.map(() => false); const font = targets.map(() => ''); let tf = ''; const fstack: string[] = []; const ed: [number, number, string][] = [];
  let ctm = I; const stack: [M, number][] = []; let tm = I; let tlm = I; let tl = 0; let ts = 0;
  let fresh = true; let prevIn = -1; let prevDown = false;
  let path: { start: number; end: number; op: string; n: number[] }[] = []; let pathTop = -Infinity;
  const pageY = (x: number, y: number) => x * ctm[1] + y * ctm[3] + ctm[5];
  // terjemahan di ruang pengguna saat ini yang sama dengan turun dy di halaman: CTM × T × CTM⁻¹
  const move = () => mul(mul(ctm, [1, 0, 0, 1, 0, -shift!.dy]), inv(ctm));
  const line = (tx: number, ty: number) => { tlm = mul([1, 0, 0, 1, tx, ty], tlm); tm = tlm; fresh = true; };
  const show = (start: number, end: number) => {
    let inT = prevIn; let dn = prevDown; const m = mul(tm, ctm);
    if (fresh) {
      const x = m[4]; const y = m[5];
      inT = targets.findIndex((t) => Math.abs(y - t.y) <= t.size * 0.35 && x >= t.x - t.size * 0.35 && x <= t.x + t.w - t.size * 0.2);
      dn = !!shift && y < shift.below && Math.abs(m[2]) < 1e-6 && Math.abs(m[3]) > 1e-6;
    }
    if (inT >= 0) { hit[inT] = true; font[inT] ||= tf; ed.push([start, end, ' ']); }
    else if (dn && shift!.dy) { ed.push([start, start, `${f(ts - shift!.dy / m[3])} Ts `], [end, end, ` ${f(ts)} Ts`]); }
    prevIn = inT; prevDown = dn; fresh = false;
  };
  const image = (start: number, end: number) => {
    const top = Math.max(pageY(0, 0), pageY(1, 0), pageY(0, 1), pageY(1, 1));
    if (shift?.dy && top < shift.below) { const k = move(); ed.push([start, start, `q 1 0 0 1 ${f(k[4])} ${f(k[5])} cm `], [end, end, ' Q']); }
  };
  for (const o of ops(content)) {
    const n = o.nums as number[];
    if (PATH.has(o.op)) {
      if (!path.length) pathTop = -Infinity;
      path.push({ start: o.start, end: o.end, op: o.op, n });
      for (let k = 0; k + 1 < n.length; k += 2) pathTop = Math.max(pathTop, pageY(n[k], n[k + 1]));
      if (o.op === 're') pathTop = Math.max(pathTop, pageY(n[0], n[1] + n[3]), pageY(n[0] + n[2], n[1] + n[3]));
      continue;
    }
    if (PAINT.has(o.op)) {
      // koordinat jalur ditulis ulang (bukan q/cm/Q) agar jalur pemotong (W n) ikut bergeser bersama isinya
      if (path.length && shift?.dy && pathTop < shift.below) {
        const k = move();
        for (const p of path) {
          if (p.op === 'h' || p.n.some((v) => v === null)) continue;
          const v = p.n.map((x, j) => (p.op === 're' && j > 1 ? x : x + (j % 2 ? k[5] : k[4])));
          ed.push([p.start, p.end, `${v.map(f).join(' ')} ${p.op}`]);
        }
      }
      path = []; continue;
    }
    switch (o.op) {
      case 'q': stack.push([ctm, ts]); fstack.push(tf); break;
      case 'Q': [ctm, ts] = stack.pop() ?? [I, 0]; tf = fstack.pop() ?? ''; break;
      case 'Tf': tf = o.name; break;
      case 'cm': if (n.length === 6 && n.every((v) => v !== null)) ctm = mul(n, ctm); break;
      case 'BT': tm = tlm = I; fresh = true; prevIn = -1; prevDown = false; break;
      case 'Tm': if (n.length === 6) { tm = tlm = n.slice(); fresh = true; } break;
      case 'Td': line(n[0], n[1]); break;
      case 'TD': tl = -n[1]; line(n[0], n[1]); break;
      case 'TL': tl = n[0]; break;
      case 'Ts': ts = n[0] ?? 0; break;
      case 'T*': line(0, -tl); break;
      case 'Tj': case 'TJ': show(o.start, o.end); break;
      case "'": line(0, -tl); show(o.start, o.end); break;
      case '"': line(0, -tl); show(o.start, o.end); break;
      case 'Do': case 'BI': image(o.start, o.end); break;
    }
  }
  if (!ed.length) return { content, hit, font };
  ed.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const enc = new TextEncoder(); const parts: Uint8Array[] = []; let at = 0;
  for (const [s, e, txt] of ed) { parts.push(content.subarray(at, s), enc.encode(txt)); at = e; }
  parts.push(content.subarray(at));
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let k = 0;
  for (const p of parts) { out.set(p, k); k += p.length; }
  return { content: out, hit, font };
}

/** Terapkan removeTextOps ke satu halaman pdf-lib (`dry` = hanya cari, halaman tidak diubah). Isi yang tidak bisa dibaca (filter tak dikenal) = tidak ada yang dibuang. */
export function removePageText(pdf: PDFDocument, pageIndex: number, targets: TextTarget[], shift?: Shift, dry = false): { hit: boolean[]; font: string[] } {
  const page = pdf.getPage(pageIndex); const c = page.node.Contents();
  const streams = c instanceof PDFArray ? c.asArray().map((r) => pdf.context.lookup(r)) : [c];
  let joined: Uint8Array;
  try {
    const parts = streams.map((s) => { if (!(s instanceof PDFRawStream)) throw new Error('isi halaman tidak dikenal'); return decodePDFRawStream(s).decode(); });
    joined = new Uint8Array(parts.reduce((a, p) => a + p.length + 1, 0)); let k = 0;
    for (const p of parts) { joined.set(p, k); k += p.length; joined[k++] = 10; }
  } catch { return { hit: targets.map(() => false), font: targets.map(() => '') }; }
  const r = removeTextOps(joined, targets, shift);
  if (!dry && (r.hit.some(Boolean) || r.content !== joined)) page.node.set(PDFName.of('Contents'), pdf.context.register(pdf.context.flateStream(r.content)));
  return { hit: r.hit, font: r.font };
}
