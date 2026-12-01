/**
 * Membuat template Surat Undangan bertoken dari DOCX undangan berkop KOMDIGI (11 November 2026, keputusan pemilik 2026-12-01).
 * Kop (gambar + garis), styles, numbering, ukuran kertas dan margin diambil apa adanya; isi diganti penanda {{KEY}} dan blok {{#NAMA}}…{{/NAMA}}.
 *
 *   node --experimental-strip-types scripts/build-invitation-template.ts <sumber.docx>
 *
 * Hasil: electron/main/invitation/template-docx.ts (base64). Jalankan ulang hanya bila kop/template sumber berganti.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Zip } from '../electron/main/ooxml/zip.ts';

const src = process.argv[2];
if (!src) throw new Error('Pakai: node --experimental-strip-types scripts/build-invitation-template.ts <sumber.docx>');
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
// Atribut revisi/ID paragraf Word tidak dibawa: blok disalin berkali-kali saat surat dibuat.
const clean = (x: string) => x.replace(/ (?:w14:paraId|w14:textId|w:rsid\w*)="[^"]*"/g, '').replace(/<w:proofErr [^>]*\/>/g, '');
const B = topBlocks(doc.slice(bodyStart, sectAt)).map(clean);
const sect = doc.slice(sectAt, doc.indexOf('</w:body>')).replace(/w:bottom="\d+"/, 'w:bottom="1134"'); // halaman diputus eksplisit, bukan dengan baris kosong

const need = (i: number, text: string) => { if (!B[i].replace(/<[^>]+>/g, '').includes(text)) throw new Error(`Blok ${i} tidak memuat "${text}" — sumber bukan DOCX 11 November yang diharapkan.`); };
need(3, 'Nomor'); need(7, 'Kepada'); need(15, 'Agenda'); need(22 - 0, 'Paraf'); need(83, 'LAMPIRAN UNDANGAN'); need(91, 'Aksesibilitas'); need(92, 'Direktur');

const pPr = (b: string) => b.match(/<w:pPr>[\s\S]*?<\/w:pPr>/)?.[0] ?? '';
const rPr = (b: string, n = 0) => [...b.matchAll(/<w:r>(<w:rPr>[\s\S]*?<\/w:rPr>)/g)][n]?.[1] ?? '';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
const run = (rp: string, text: string) => text.split('\t').map((t, i) => `<w:r>${rp}${i ? '<w:tab/>' : ''}${t ? `<w:t xml:space="preserve">${esc(t)}</w:t>` : ''}</w:r>`).join('');
const para = (pp: string, ...runs: string[]) => `<w:p>${pp}${runs.join('')}</w:p>`;
const marker = (s: string) => `<w:p><w:r><w:t>${s}</w:t></w:r></w:p>`;
const block = (name: string, ...xs: string[]) => [marker(`{{#${name}}}`), ...xs, marker(`{{/${name}}}`)].join('');
const setPPr = (pp: string, f: (x: string) => string) => f(pp);

const rBody = rPr(B[4]);
const rBold = rBody.replace('<w:rPr>', '<w:rPr><w:b/>');
const ppLine = pPr(B[4]);
const ppNomor = pPr(B[3]);
const ppKepada = setPPr(pPr(B[7]), (x) => x.replace(/ w:right="\d+"/, ''));
const rKepada = rPr(B[7]); const rKepadaKet = rPr(B[7], 4);
const ppRinci = pPr(B[15]); const rRinci = rPr(B[15]);
const ppTtd = '<w:pPr><w:ind w:left="5670"/><w:jc w:val="center"/></w:pPr>';
const blank = B[8];

// Tabel paraf: baris data diganti penanda baris berulang {{PARAF.KOLOM}}; baris judul tetap.
const tbl = B[22];
const rows = [...tbl.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)].map((m) => m[0]);
if (rows.length !== 2) throw new Error('Tabel paraf sumber harus 2 baris (judul + 1 data).');
let k = 0; const tok = ['{{PARAF.NAMA}}', '{{PARAF.JABATAN}}', '{{PARAF.TTD}}']; // TTD = gambar paraf elektronik (kosong = paraf basah)
const dataRow = rows[1].replace(/<w:tc>([\s\S]*?)<\/w:tc>/g, (_m, inner: string) => {
  const t = tok[k++] ?? '';
  const firstP = inner.match(/<w:p[ >][\s\S]*?<\/w:p>/)?.[0] ?? '<w:p/>';
  const pp = pPr(firstP); const rp = rPr(firstP);
  return `<w:tc>${inner.replace(/<w:p[ >][\s\S]*<\/w:p>/, '')}${para(pp, t ? run(rp, t) : '')}</w:tc>`;
});
const parafTable = tbl.replace(rows[1], dataRow);

// Daftar undangan: paragraf grup (romawi, ilvl 0) dan butir (angka, ilvl 1) dengan numbering asli Word.
const listPair = [para(pPr(B[91]), run(rPr(B[91]), '{{DAFTAR_GRUP}}')), para(pPr(B[92]), run(rPr(B[92]), '{{DAFTAR_BUTIR}}'))].join('');

const surat = block('SURAT',
  B[0], B[1], B[2],
  para(ppNomor, run(rBody, 'Nomor\t: {{NOMOR_SURAT}}\t{{TEMPAT_SURAT}}, {{TANGGAL_SURAT}}')),
  para(ppLine, run(rBody, 'Klasifikasi\t: {{KLASIFIKASI}}')),
  para(ppLine, run(rBody, 'Lampiran\t: {{LAMPIRAN}}')),
  para(ppLine, run(rBody, 'Perihal\t: {{PERIHAL}}')),
  blank,
  para(ppKepada, run(rKepada, 'Kepada Yth. {{?KEPADA}}')),
  para(ppKepada, run(rKepadaKet, '{{?KEPADA_KET}}')),
  block('DAFTAR_BADAN', listPair),
  blank,
  para(pPr(B[9]), run(rPr(B[9]), '{{PEMBUKA}}')),
  B[10],
  para(ppRinci, run(rRinci, 'Hari/ Tanggal\t:\t{{HARI_TANGGAL}}')),
  para(ppRinci, run(rRinci, 'Waktu\t:\t{{WAKTU}}')),
  para(ppRinci, run(rRinci, 'Tempat\t:\t{{TEMPAT}}')),
  para(ppRinci, run(rRinci, 'Agenda\t:\t{{AGENDA}}')),
  B[16], B[17], B[18], B[19],
  para(ppTtd, run(rBold, '{{JABATAN_PENANDA}}')),
  B[21],
  block('PARAF', parafTable),
  block('TANPA_PARAF', blank, blank, blank),
  blank, para(ppTtd, run(rBody, '{{?TTD_IMG}}')), // gambar tanda tangan PPK (kosong = tanda tangan basah)
  para(ppTtd, run(rBold, '{{NAMA_PENANDA}}'))
);

const ppHead = pPr(B[85]); const rHead = rPr(B[85]);
const lampHead = (no: string) => [
  para(pPr(B[83]), run(rPr(B[83]), `LAMPIRAN UNDANGAN ${no}`)), B[84],
  para(ppHead, run(rHead, 'Nomor\t: {{NOMOR_SURAT}}')), para(pPr(B[86]), run(rPr(B[86]), 'Tanggal\t: {{TANGGAL_SURAT}}')), B[87]
].join('');

const lampiran1 = block('LAMPIRAN_I', lampHead('I'),
  para(pPr(B[88]), run(rPr(B[88]), 'DAFTAR UNDANGAN')),
  para(pPr(B[89]), run(rPr(B[88]).replace('<w:b/>', ''), '{{?JUDUL_DAFTAR}}')),
  B[90], listPair);

// Lampiran II tidak ada di sumber: tabel jadwal 3 kolom bergaris, judul berlatar abu-abu (seperti rujukan 19 Oktober & 16 November).
const cell = (w: number, text: string, head: boolean) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${head ? '<w:shd w:val="clear" w:color="auto" w:fill="D9D9D9"/>' : ''}<w:vAlign w:val="center"/></w:tcPr>` +
  para('<w:pPr><w:spacing w:before="60" w:after="60"/><w:jc w:val="center"/></w:pPr>', run(head ? rBold : rBody, text)) + '</w:tc>';
const W = [3000, 3000, 4000];
const row = (cells: string[], head: boolean) => `<w:tr>${head ? '<w:trPr><w:tblHeader/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}${cells.map((c, i) => cell(W[i], c, head)).join('')}</w:tr>`;
const border = (s: string) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`;
const jadwal = `<w:tbl><w:tblPr><w:tblW w:w="10000" w:type="dxa"/><w:jc w:val="center"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr>` +
  `<w:tblGrid>${W.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>` +
  row(['HARI, TANGGAL', 'WAKTU PELAKSANAAN', 'AGENDA'], true) + row(['{{JADWAL.HARI_TANGGAL}}', '{{JADWAL.WAKTU}}', '{{JADWAL.AGENDA}}'], false) + '</w:tbl>';
const lampiran2 = block('LAMPIRAN_II', lampHead('II'),
  para(pPr(B[88]), run(rPr(B[88]), 'Jadwal Kegiatan')), B[87], jadwal, blank);

const out = zip.clone();
out.set('word/document.xml', doc.slice(0, bodyStart) + surat + lampiran1 + lampiran2 + sect + '</w:body></w:document>');
for (const n of out.names()) if (/^docProps\/(core|app)\.xml$/.test(n)) out.remove(n); // nama penulis/perusahaan sumber tidak dibawa
const ct = out.text('[Content_Types].xml')!.replace(/<Override PartName="\/docProps\/(core|app)\.xml"[^>]*\/>/g, '');
out.set('[Content_Types].xml', ct);
const rels = out.text('_rels/.rels')!.replace(/<Relationship [^>]*Target="docProps\/(core|app)\.xml"[^>]*\/>/g, '');
out.set('_rels/.rels', rels);
const buf = out.toBuffer();
const dest = path.join(path.dirname(new URL(import.meta.url).pathname), '..', 'electron', 'main', 'invitation', 'template-docx.ts');
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, `// Dibuat oleh scripts/build-invitation-template.ts dari DOCX undangan berkop KOMDIGI. Jangan diubah manual.\nexport const TEMPLATE_DOCX_B64 =\n  '${buf.toString('base64')}';\n`);
console.log(`Template undangan: ${buf.length} byte → ${dest}`);
