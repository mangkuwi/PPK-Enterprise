/**
 * Membuat template Berita Acara Verifikasi dari DOCX BA asli berkop KOMDIGI/BAKTI
 * ("Telkom - 2026-11-XXXX_BA Verifikasi IP Transit H73 - Oktober.docx", contoh pemilik 2026-12-04).
 * Kop (header), styles, numbering, ukuran kertas A4 dan margin diambil apa adanya. Paragraf isi diganti paragraf contoh
 * bertanda {{NAMA}} yang menyimpan format aslinya; electron/main/beritaAcara/docx.ts mengisinya (satu paragraf per baris).
 *
 *   npx vite-node scripts/build-ba-template.ts <sumber.docx>
 *
 * Hasil: electron/main/beritaAcara/template-docx.ts (base64). Jalankan ulang hanya bila kop/template sumber berganti.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Zip } from '../electron/main/ooxml/zip';

const src = process.argv[2];
if (!src) throw new Error('Pakai: npx vite-node scripts/build-ba-template.ts <sumber.docx>');
const zip = Zip.read(fs.readFileSync(src));
const doc = zip.text('word/document.xml')!;
const bodyStart = doc.indexOf('<w:body>') + '<w:body>'.length;
const sectAt = doc.lastIndexOf('<w:sectPr');

/** Blok tingkat atas (paragraf/tabel) di body, urut. */
function topBlocks(xml: string): string[] {
  const out: string[] = []; let i = 0;
  const open = /<w:(p|tbl)[ >]/g;
  for (;;) {
    open.lastIndex = i; const m = open.exec(xml); if (!m) break;
    const tag = m[1]; const re = new RegExp(`<w:${tag}[ >]|</w:${tag}>`, 'g'); re.lastIndex = m.index;
    let depth = 0; let end = -1;
    for (let mm = re.exec(xml); mm; mm = re.exec(xml)) { depth += mm[0].startsWith('</') ? -1 : 1; if (!depth) { end = mm.index + mm[0].length; break; } }
    out.push(xml.slice(m.index, end)); i = end;
  }
  return out;
}
const clean = (x: string) => x.replace(/ (?:w14:paraId|w14:textId|w:rsid\w*)="[^"]*"/g, '').replace(/<w:proofErr [^>]*\/>/g, '').replace(/<w:lastRenderedPageBreak\/>/g, '');
const B = topBlocks(doc.slice(bodyStart, sectAt)).map(clean);
const text = (b: string) => b.replace(/<[^>]+>/g, '');
const need = (i: number, t: string) => { if (!text(B[i]).includes(t)) throw new Error(`Blok ${i} tidak memuat "${t}": sumber bukan DOCX BA Verifikasi Telkom H73 Oktober yang diharapkan.`); };
need(4, 'BERITA'); need(10, 'NOMOR'); need(13, 'Pada hari ini'); need(15, 'DASAR'); need(22, 'OBJEK'); need(27, 'PEMBAHASAN'); need(34, 'HASIL');
need(37, 'Setelah dilakukan'); need(42, 'Hasil'); need(49, 'Berdasarkan'); need(52, 'Demikian');
if (!B[54].startsWith('<w:tbl') || !B[26].includes('<w:sectPr')) throw new Error('Susunan sumber berubah: tabel tanda tangan / pemisah bagian tidak ditemukan.');

const pPr = (b: string) => b.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
const rPr = (b: string) => b.match(/<w:r>(<w:rPr>[\s\S]*?<\/w:rPr>)?<w:t/)?.[1] ?? '';
/** Paragraf contoh: format paragraf + format huruf asli, isinya penanda. */
const proto = (b: string, name: string, run = rPr(b)) => `<w:p>${pPr(b)}<w:r>${run}<w:t>{{${name}}}</w:t></w:r></w:p>`;
const marker = (name: string) => `<w:p><w:r><w:t>{{${name}}}</w:t></w:r></w:p>`;
const titleRun = '<w:rPr><w:b/><w:sz w:val="24"/><w:u w:val="single"/></w:rPr>';

const body = [
  B[0], B[1], B[2], B[3],
  proto(B[4], 'JUDUL_1', titleRun), proto(B[5], 'JUDUL', titleRun),
  B[8], B[9], proto(B[10], 'NOMOR', ''), B[11], B[12],
  proto(B[13], 'PEMBUKA', ''), B[14],
  B[15], B[16], proto(B[17], 'DASAR', '<w:rPr><w:sz w:val="24"/></w:rPr>'), B[21],
  B[22], proto(B[23], 'OBJEK'),
  B[26].replace('<w:type w:val="continuous"/>', '<w:type w:val="nextPage"/>'), // kop hanya di halaman 1; pembahasan mulai halaman 2 seperti contoh
  B[27], B[28], proto(B[29], 'PEMBAHASAN'), B[32], B[33],
  B[34], B[35], B[36], proto(B[37], 'HASIL_PENGANTAR', ''), proto(B[38], 'HASIL'), B[41],
  proto(B[42], 'SLA_PENGANTAR', ''), B[43], marker('SLA'), B[45],
  proto(B[49], 'PENUTUP', ''), B[53], marker('TTD'), B[55]
].join('');

const sect = doc.slice(sectAt, doc.indexOf('</w:body>'));
const out = zip.clone();
out.set('word/document.xml', doc.slice(0, bodyStart) + body + sect + '</w:body></w:document>');
// Gambar tabel SLA tempelan dari sumber tidak dipakai (tabel dibuat ulang sebagai tabel asli).
let rels = out.text('word/_rels/document.xml.rels')!;
for (const m of rels.matchAll(/<Relationship [^>]*Target="(media\/[^"]+)"[^>]*\/>/g)) {
  if (body.includes(`"${m[0].match(/Id="([^"]+)"/)![1]}"`)) continue;
  rels = rels.replace(m[0], ''); out.remove(`word/${m[1]}`);
}
out.set('word/_rels/document.xml.rels', rels);
for (const n of out.names()) if (/^docProps\/(core|app)\.xml$/.test(n)) out.remove(n); // nama penulis/perusahaan sumber tidak dibawa
out.set('[Content_Types].xml', out.text('[Content_Types].xml')!.replace(/<Override PartName="\/docProps\/(core|app)\.xml"[^>]*\/>/g, ''));
out.set('_rels/.rels', out.text('_rels/.rels')!.replace(/<Relationship [^>]*Target="docProps\/(core|app)\.xml"[^>]*\/>/g, ''));
const buf = out.toBuffer();
const dest = path.join(process.cwd(), 'electron', 'main', 'beritaAcara', 'template-docx.ts');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, `// Dibuat oleh scripts/build-ba-template.ts dari DOCX BA Verifikasi berkop KOMDIGI/BAKTI. Jangan diubah manual.\nexport const BA_TEMPLATE_DOCX_B64 =\n  '${buf.toString('base64')}';\n`);
console.log(`Template berita acara: ${buf.length} byte → ${dest}`);
