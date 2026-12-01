/** Membuat paket Surat Undangan (surat + lampiran) dari template DOCX berkop KOMDIGI. Format template tidak diubah; hanya penanda yang diisi. */
import { Zip, sha256 } from '../ooxml/zip';
import { encodeXml } from '../ooxml/scan';
import { fillZip } from '../ooxml/fill';
import { cleanGroups, outputs, tokenValues, type InvitationForm, type PenerimaGroup } from '@shared/invitation';
import type { ValidationReport } from '@shared/importer';
import { TEMPLATE_DOCX_B64 } from './template-docx';

const DOC = 'word/document.xml';
const NUM = 'word/numbering.xml';
const marker = (s: string) => `<w:p><w:r><w:t>${s}</w:t></w:r></w:p>`;

/** Isi blok {{#NAMA}}…{{/NAMA}} pertama. */
function inner(xml: string, name: string): string {
  const a = xml.indexOf(marker(`{{#${name}}}`)); const b = xml.indexOf(marker(`{{/${name}}}`));
  if (a < 0 || b < a) throw new Error(`Template undangan rusak: blok ${name} tidak ditemukan.`);
  return xml.slice(a + marker(`{{#${name}}}`).length, b);
}
/** Semua blok bernama: dipertahankan (penanda dibuang) atau dihapus seluruhnya. */
function keep(xml: string, name: string, on: boolean): string {
  const open = marker(`{{#${name}}}`); const close = marker(`{{/${name}}}`);
  let out = xml;
  for (let a = out.indexOf(open); a >= 0; a = out.indexOf(open)) {
    const b = out.indexOf(close, a);
    out = on ? out.slice(0, a) + out.slice(a + open.length, b) + out.slice(b + close.length) : out.slice(0, a) + out.slice(b + close.length);
  }
  return out;
}

const paraWith = (xml: string, token: string) => {
  const t = xml.indexOf(token); if (t < 0) return null;
  const a = xml.lastIndexOf('<w:p>', t); const b = xml.indexOf('</w:p>', t) + '</w:p>'.length;
  return { a, b, p: xml.slice(a, b) };
};

/** Ganti pasangan paragraf {{DAFTAR_GRUP}}/{{DAFTAR_BUTIR}} dengan daftar; tiap daftar memakai nomor romawi sendiri (numId baru). */
function expandLists(xml: string, groups: PenerimaGroup[], newNumId: () => string): string {
  let out = xml;
  for (let g = paraWith(out, '{{DAFTAR_GRUP}}'); g; g = paraWith(out, '{{DAFTAR_GRUP}}')) {
    const it = paraWith(out.slice(g.b), '{{DAFTAR_BUTIR}}');
    if (!it || it.a !== 0) throw new Error('Template undangan rusak: paragraf butir daftar tidak mengikuti paragraf grup.');
    const id = newNumId();
    const num = (p: string) => p.replace(/<w:numId w:val="\d+"\/>/, `<w:numId w:val="${id}"/>`);
    const list = groups.map((x) => num(g.p).replace('{{DAFTAR_GRUP}}', encodeXml(x.nama)) + x.butir.map((b) => num(it.p).replace('{{DAFTAR_BUTIR}}', encodeXml(b))).join('')).join('');
    out = out.slice(0, g.a) + list + out.slice(g.b + it.b);
  }
  return out;
}

/** Halaman baru sebelum paragraf pertama blok (urutan elemen pPr dijaga: setelah pStyle/keepNext/keepLines). */
function pageBreakBefore(xml: string): string {
  const p = xml.indexOf('<w:p>');
  if (xml.startsWith('<w:p><w:pPr>', p)) return xml.replace(/<w:pPr>((?:<w:pStyle [^>]*\/>)?(?:<w:keepNext\/>)?(?:<w:keepLines\/>)?)/, '<w:pPr>$1<w:pageBreakBefore/>');
  return xml.slice(0, p) + '<w:p><w:pPr><w:pageBreakBefore/></w:pPr>' + xml.slice(p + '<w:p>'.length);
}

export interface BuiltInvitation { buf: Buffer; report: ValidationReport; pages: string[] }

export function buildInvitationDocx(f: InvitationForm, nomor: { number_text: string; number_date: string } | null): BuiltInvitation {
  const zip = Zip.read(Buffer.from(TEMPLATE_DOCX_B64, 'base64'));
  const doc = zip.text(DOC)!;
  const head = doc.slice(0, doc.indexOf('<w:body>') + '<w:body>'.length);
  const sect = doc.slice(doc.lastIndexOf('<w:sectPr'));
  const o = outputs(f);
  const groups = cleanGroups(f.penerima);

  const surat = keep(inner(doc, 'SURAT'), 'DAFTAR_BADAN', o.daftarDiBadan);
  const parts: Array<[string, string]> = [];
  if (o.konsep) parts.push(['Surat (paraf)', keep(keep(surat, 'PARAF', true), 'TANPA_PARAF', false)]);
  if (o.bersih) parts.push(['Surat bersih', keep(keep(surat, 'PARAF', false), 'TANPA_PARAF', true)]);
  if (o.lampiranI) parts.push(['Lampiran I', inner(doc, 'LAMPIRAN_I')]);
  if (o.lampiranII) parts.push(['Lampiran II', inner(doc, 'LAMPIRAN_II')]);

  // numbering: satu instance per daftar agar romawi mulai dari I lagi di tiap salinan/lampiran.
  let numbering = zip.text(NUM)!;
  const abs = /<w:num w:numId="1"[^>]*>\s*<w:abstractNumId w:val="(\d+)"\/>/.exec(numbering)?.[1];
  if (!abs) throw new Error('Template undangan rusak: penomoran daftar tidak ditemukan.');
  let next = Math.max(...[...numbering.matchAll(/<w:num w:numId="(\d+)"/g)].map((m) => Number(m[1]))) + 1;
  const extra: string[] = [];
  const newNumId = () => {
    const id = String(next++);
    extra.push(`<w:num w:numId="${id}"><w:abstractNumId w:val="${abs}"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride><w:lvlOverride w:ilvl="1"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`);
    return id;
  };
  let body = parts.map(([, x], i) => (i ? pageBreakBefore(x) : x)).join('');
  body = expandLists(body, groups, newNumId);
  numbering = numbering.replace('</w:numbering>', `${extra.join('')}</w:numbering>`);
  // Kop disalin per salinan surat: id gambar dibuat unik agar Word tidak menganggap dokumen rusak.
  let did = 100;
  body = body.replace(/<wp:docPr id="\d+"/g, () => `<wp:docPr id="${did++}"`);

  const out = zip.clone();
  out.set(DOC, head + body + sect);
  out.set(NUM, numbering);
  const values = tokenValues(f, nomor);
  const r = fillZip(out, { values, optionalKeys: new Set(['KEPADA', 'KEPADA_KET', 'JUDUL_DAFTAR']) });
  const left = r.unresolved.filter((k) => k !== 'PARAF' || o.konsep);
  if (left.length) throw new Error(`Isian surat belum lengkap: ${left.join(', ')}.`);
  const buf = r.zip.toBuffer();
  const report: ValidationReport = {
    ok: true, created_at: new Date().toISOString(), protected_hashes: {}, output_sha256: sha256(buf),
    checks: [{ id: 'invitation', label: 'Paket Surat Undangan', status: 'pass', detail: `${parts.map(([n]) => n).join(', ')} dari template berkop KOMDIGI` }]
  };
  return { buf, report, pages: parts.map(([n]) => n) };
}
