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

/** Gambar paraf/tanda tangan elektronik. paraf sejajar dengan baris paraf yang dicetak (nama terisi); null = paraf basah. */
export interface SignImage { data: Buffer; type: 'png' | 'jpg'; width: number; height: number }
export interface Signs { paraf: Array<SignImage | null>; ttd: SignImage | null }

const EMU_CM = 360000;
const BLANK = '§-§'; // nilai pengisi agar paragraf/sel tetap ada saat tidak ada gambar
const drawing = (rid: string, id: number, img: SignImage, maxW: number, maxH: number, nama = 'Tanda tangan') => {
  const k = Math.min(maxW / img.width, maxH / img.height); const cx = Math.round(img.width * k); const cy = Math.round(img.height * k);
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="${nama} ${id}"/>` +
    '<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture">' +
    `<pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="0" name="${rid}"/><pic:cNvPicPr/></pic:nvPicPr>` +
    `<pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill>` +
    `<pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;
};

/** Ganti penanda §IMG:key§ dengan gambar (berkas media + relasi + content type) dan §-§ dengan kosong. */
export function placeImages(zip: Zip, imgs: Record<string, SignImage>, box?: [number, number], firstId = 900, nama?: string): void {
  let doc = zip.text(DOC)!; let rels = zip.text('word/_rels/document.xml.rels')!; let ct = zip.text('[Content_Types].xml')!;
  let did = firstId;
  for (const [key, img] of Object.entries(imgs)) {
    const rid = `rIdSig${key}`; const ext = img.type === 'png' ? 'png' : 'jpeg';
    zip.set(`word/media/sig-${key}.${ext}`, img.data);
    rels = rels.replace('</Relationships>', `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/sig-${key}.${ext}"/></Relationships>`);
    if (!new RegExp(`<Default Extension="${ext}"`, 'i').test(ct)) ct = ct.replace('<Default ', `<Default Extension="${ext}" ContentType="image/${ext}"/><Default `);
    const [w, h] = box ?? (key === 'ttd' ? [5 * EMU_CM, 1.8 * EMU_CM] : [2.2 * EMU_CM, 0.8 * EMU_CM]);
    doc = doc.replace(new RegExp(`<w:r(?: [^>]*)?>(?:(?!</w:r>)[\\s\\S])*?§IMG:${key}§(?:(?!</w:r>)[\\s\\S])*?</w:r>`, 'g'), () => drawing(rid, did++, img, w, h, nama));
  }
  if (doc.includes('§IMG:')) throw new Error('Gambar paraf/tanda tangan tidak dapat ditempatkan pada template.');
  zip.set(DOC, doc.split(BLANK).join('')); zip.set('word/_rels/document.xml.rels', rels); zip.set('[Content_Types].xml', ct);
}

/** Paragraf tanda tangan setinggi minimal 1,8 cm (tinggi gambar tanda tangan), ada atau tidak ada gambarnya: cukup untuk tanda tangan basah, tidak terlalu jauh dari jabatan.
 *  Gambar rata kanan dengan indentasi kanan yang menaruh tengahnya di tengah kolom nama: tetap tepat walau baris ini membungkus tabel paraf
 *  yang mengapung (LibreOffice 7.4 di VPS mengabaikan indentasi kiri di samping tabel, sehingga rata tengah bergeser ke kiri). */
function ttdSpace(xml: string, sect: string, ttd: SignImage | null): string {
  const t = xml.indexOf('{{?TTD_IMG}}'); const p = xml.lastIndexOf('<w:p>', t);
  const pPr = '<w:pPr><w:ind w:left="5670"/><w:jc w:val="center"/></w:pPr>';
  if (t < 0 || p < 0 || xml.slice(p + 5, p + 5 + pPr.length) !== pPr) throw new Error('Template undangan rusak: paragraf tanda tangan tidak ditemukan.');
  const page = Number(/<w:pgSz w:w="(\d+)"/.exec(sect)?.[1] ?? 12240);
  const margins = Number(/<w:pgMar[^>]*w:right="(\d+)"/.exec(sect)?.[1] ?? 820) + Number(/<w:pgMar[^>]*w:left="(\d+)"/.exec(sect)?.[1] ?? 860);
  const k = ttd ? Math.min((5 * EMU_CM) / ttd.width, (1.8 * EMU_CM) / ttd.height) / 635 : 0; // EMU → twip
  const width = ttd ? Math.round(ttd.width * k) : 0; const height = ttd ? Math.round(ttd.height * k) : 0;
  const right = Math.max(0, Math.round((page - margins - 5670 - width) / 2));
  // Dengan gambar: sisa ruang 1,8 cm ditaruh di bawah gambar (bukan di atasnya) agar tanda tangan berada di tengah antara jabatan dan nama.
  const spacing = ttd ? `<w:spacing w:before="160" w:after="${Math.max(0, 1020 - height)}"/>` : '<w:spacing w:before="0" w:after="0" w:line="1020" w:lineRule="atLeast"/>';
  const own = `<w:pPr>${spacing}<w:ind w:left="5670" w:right="${right}"/><w:jc w:val="${ttd ? 'right' : 'center'}"/></w:pPr>`;
  const out = xml.slice(0, p + 5) + own + xml.slice(p + 5 + pPr.length);
  // Baris kosong sebelum tanda tangan dipindah ke sesudahnya: jarak jabatan–tanda tangan dan tanda tangan–nama jadi seimbang (tanda tangan di tengah).
  const b = out.lastIndexOf('<w:p>', p - 1); const blank = out.slice(b, p);
  if (b < 0 || blank.includes('<w:t') || !blank.endsWith('</w:p>')) return out;
  const end = out.indexOf('</w:p>', p) + '</w:p>'.length;
  return out.slice(0, b) + out.slice(p, end) + blank + out.slice(end);
}

export function buildInvitationDocx(f: InvitationForm, nomor: { number_text: string; number_date: string } | null, signs: Signs = { paraf: [], ttd: null }): BuiltInvitation {
  const zip = Zip.read(Buffer.from(TEMPLATE_DOCX_B64, 'base64'));
  const doc = zip.text(DOC)!;
  const head = doc.slice(0, doc.indexOf('<w:body>') + '<w:body>'.length);
  const sect = doc.slice(doc.lastIndexOf('<w:sectPr'));
  const o = outputs(f);
  const groups = cleanGroups(f.penerima);

  // Gambar paraf rata tengah di kolom Paraf.
  const surat = ttdSpace(keep(inner(doc, 'SURAT'), 'DAFTAR_BADAN', o.daftarDiBadan), sect, signs.ttd)
    .replace(/<w:pStyle w:val="BodyText"\/>((?:(?!<\/w:p>)[\s\S])*?\{\{PARAF\.TTD\}\})/, '<w:pStyle w:val="BodyText"/><w:jc w:val="center"/>$1');
  const parts: Array<[string, string]> = [];
  // Tabel paraf mengapung di kiri blok tanda tangan. Nama penanda tangan dipaksa mulai di bawah tabel (pemutus "clear" dalam
  // paragraf 1 pt) agar tidak ikut membungkus tabel dan bergeser bila tabel paraf lebih tinggi dari ruang tanda tangan.
  if (o.konsep) {
    const k = keep(keep(surat, 'PARAF', true), 'TANPA_PARAF', false); const at = k.indexOf('</w:p>', k.indexOf('{{?TTD_IMG}}')) + '</w:p>'.length;
    parts.push(['Surat (paraf)', `${k.slice(0, at)}<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr><w:r><w:br w:type="textWrapping" w:clear="all"/></w:r></w:p>${k.slice(at)}`]);
  }
  // Baris kosong pengganti tabel paraf tidak dipakai: ruang tanda tangan sudah dari ttdSpace (jarak jabatan–nama sama di kedua salinan).
  if (o.bersih) parts.push(['Surat bersih', keep(keep(surat, 'PARAF', false), 'TANPA_PARAF', false)]);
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
  const imgs: Record<string, SignImage> = {};
  values['@PARAF'] = JSON.stringify((JSON.parse(values['@PARAF']) as Array<Record<string, string>>).map((r, i) => {
    const img = signs.paraf[i]; if (img) imgs[`p${i}`] = img;
    return { ...r, TTD: img ? `§IMG:p${i}§` : BLANK };
  }));
  if (signs.ttd) imgs.ttd = signs.ttd;
  values.TTD_IMG = signs.ttd ? '§IMG:ttd§' : BLANK;
  const r = fillZip(out, { values, optionalKeys: new Set(['KEPADA', 'KEPADA_KET', 'JUDUL_DAFTAR']) });
  const left = r.unresolved.filter((k) => k !== 'PARAF' || o.konsep);
  if (left.length) throw new Error(`Isian surat belum lengkap: ${left.join(', ')}.`);
  placeImages(r.zip, imgs);
  const buf = r.zip.toBuffer();
  const report: ValidationReport = {
    ok: true, created_at: new Date().toISOString(), protected_hashes: {}, output_sha256: sha256(buf),
    checks: [{ id: 'invitation', label: 'Paket Surat Undangan', status: 'pass', detail: `${parts.map(([n]) => n).join(', ')} dari template berkop KOMDIGI` }]
  };
  return { buf, report, pages: parts.map(([n]) => n) };
}
