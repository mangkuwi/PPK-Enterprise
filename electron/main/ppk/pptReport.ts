import fs from 'node:fs';
import path from 'node:path';
import type { Actor } from '@shared/numbering';
import { Zip } from '../ooxml/zip';
import type { PpkStore } from './store';
import { PpkError, ppkAudit, requirePpk } from './access';
import { formatRupiah } from '@shared/ppk/money';
import { MONTH_LABEL, type PpkReport, type ReportTotal } from '@shared/ppk/forecast';
import { C, availabilitySlide, monthlySlide, summarySlide } from './pptVisual';

/**
 * Laporan PowerPoint dari template resmi BAKTI yang diunggah admin (tidak disimpan di repo).
 * Slide pertama template = sampul, slide kedua = contoh halaman isi (judul + isi), slide terakhir = penutup.
 * Desain, logo, master, dan nomor halaman tidak diubah: hanya teks sampul, judul halaman isi, dan tabel angka yang diisi.
 * Angka diambil dari PpkReport yang sama dengan halaman Monitoring & Prognosis dan ekspor Excel; data kosong ditulis sebagai peringatan, tidak diisi angka.
 */

export interface PptOptions { title: string; meeting: string; date: string; program: string | null }
export interface PptTable { header: string[]; rows: string[][]; widths: number[] }
export interface PptSlide { title: string; table?: PptTable; note?: string; shapes?: string }

const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rp = (n: number) => formatRupiah(n);
const month = (m: string | null) => (m ? `${MONTH_LABEL[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : '—');
const progName = (p: string) => p || 'Belum terbebankan';
const ROWS_PER_SLIDE = 12;

/** Isi slide dari laporan; urutan = urutan di presentasi. */
export function reportSlides(r: PpkReport, program: string | null): PptSlide[] {
  const until = month(r.until); const cutoff = month(r.cutoff);
  const progs = program === null ? [...r.programs, r.total] : r.programs.filter((p) => p.program === program);
  const label = (t: ReportTotal) => (t === r.total ? 'Total' : progName(t.program));
  const out: PptSlide[] = [];
  if (!progs.length || !r.lines.length) {
    return [{ title: 'Data belum tersedia', note: `Belum ada baris anggaran${program !== null ? ` untuk program ${progName(program)}` : ''} di TA ${r.year}. Laporan tidak diisi angka perkiraan.` }];
  }
  // Halaman visual dulu (mudah dibaca dalam rapat), tabel angka lengkap sesudahnya sebagai lampiran.
  const tot = program === null ? r.total : progs[0];
  const only = program === null ? r.programs : progs;
  out.push({ title: `Ringkasan Anggaran TA ${r.year}`, shapes: summarySlide(r, tot, only) });
  out.push({ title: 'Ketersediaan Anggaran per Program', shapes: availabilitySlide(r, only) });
  out.push({ title: `Realisasi dan Prognosis per Bulan — ${label(tot)}`, shapes: monthlySlide(r, tot) });
  const add = (title: string, t: PptTable) => {
    for (let i = 0; i < Math.max(1, t.rows.length); i += ROWS_PER_SLIDE)
      out.push({ title: `Lampiran: ${title}${i ? ' (lanjutan)' : ''}`, table: { ...t, rows: t.rows.slice(i, i + ROWS_PER_SLIDE) } });
  };
  add(`Ringkasan Anggaran TA ${r.year} (realisasi s.d. ${cutoff})`, {
    header: ['Program', 'Pagu', 'Realisasi (dibayar)', 'Tagihan dalam proses', 'Sisa pagu saat ini', `Prognosis s.d. ${until}`, `Sisa / kurang s.d. ${until}`],
    rows: progs.map((t) => [label(t), rp(t.pagu), rp(t.paid), rp(t.proses), rp(t.sisa), rp(t.prognosis), rp(t.akhir)]),
    widths: [2.2, 1.5, 1.5, 1.5, 1.5, 1.5, 1.6]
  });
  add('Ketersediaan Anggaran', {
    header: ['Program', 'Pagu', 'Sisa setelah pembelian', 'Sisa pagu setelah pembayaran', 'Biaya per bulan', 'Cukup untuk'],
    rows: progs.map((t) => [label(t), rp(t.pagu), rp(t.sisa_beli), rp(t.sisa_bayar), t.per_bulan ? rp(t.per_bulan) : 'Belum ada kontrak aktif',
      t.cukup_bulan === null ? '—' : t.cukup_bulan === 0 ? `Tidak cukup untuk ${month(t.cukup_mulai)}` : `${t.cukup_bulan} bulan (${month(t.cukup_mulai)} – ${month(t.cukup_sampai)})`]),
    widths: [2.2, 1.7, 1.8, 1.8, 1.7, 2.1]
  });
  add(`Realisasi dan Prognosis per Bulan Layanan — ${label(tot)}`, {
    header: ['Bulan', 'Dibayar', 'Tagihan dalam proses', 'Estimasi', 'Jumlah'],
    rows: tot.months.map((m) => [month(m.month), rp(m.paid), rp(m.proses), rp(m.estimate), rp(m.paid + m.proses + m.estimate)]),
    widths: [2.2, 2.2, 2.2, 2.2, 2.4]
  });
  add('Tagihan Belum Dibayar', {
    header: ['Status', 'Jumlah tagihan', 'Nilai'],
    rows: [['Draf (belum diverifikasi)', String(r.bills.draft), rp(r.bills.draft_amount)], ['Terverifikasi, belum dicatat dibayar', String(r.bills.unpaid), rp(r.bills.unpaid_amount)]],
    widths: [4.4, 2.4, 4.4]
  });
  const partial = r.partial.filter((c) => program === null || c.program === program);
  if (partial.length) add('Pembelian Parsial (kontrak selesai sebelum Desember)', {
    header: ['Program', 'Nomor kontrak', 'Penyedia', 'Selesai', 'Biaya per bulan'],
    rows: partial.map((c) => [progName(c.program), c.contract_number, c.vendor_name, c.effective_end, rp(c.per_bulan)]),
    widths: [2, 3, 3, 1.4, 1.8]
  });
  return out;
}

const line = (tag: string) => `<a:${tag} w="6350"><a:solidFill><a:srgbClr val="D5DEDE"/></a:solidFill></a:${tag}>`;
const BORDERS = ['lnL', 'lnR', 'lnT', 'lnB'].map(line).join('');
/** Sel tabel: kepala teal, baris berselang abu muda, garis tipis; baris Total tebal. */
const cell = (text: string, head: boolean, right: boolean, band: boolean, bold: boolean) =>
  `<a:tc><a:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr algn="${right ? 'r' : 'l'}"/><a:r><a:rPr lang="id-ID" sz="1000"${head || bold ? ' b="1"' : ''} dirty="0">`
  + `<a:solidFill><a:srgbClr val="${head ? 'FFFFFF' : '1F2D2D'}"/></a:solidFill></a:rPr><a:t>${esc(text)}</a:t></a:r></a:p></a:txBody>`
  + `<a:tcPr marL="64008" marR="64008" marT="36576" marB="36576" anchor="ctr">${BORDERS}<a:solidFill><a:srgbClr val="${head ? C.teal : band ? C.card : 'FFFFFF'}"/></a:solidFill></a:tcPr></a:tc>`;

/** Tabel DrawingML di posisi isi slide; kolom angka (berawalan "Rp") rata kanan. */
export function tableXml(t: PptTable, x: number, y: number, width: number): string {
  const unit = width / t.widths.reduce((a, b) => a + b, 0);
  const cols = t.widths.map((w) => Math.round(w * unit));
  const rowH = 330000;
  const right = (i: number) => t.rows.some((r) => /^(Rp|-Rp|−Rp|\d+$)/.test(r[i] ?? ''));
  const tr = (cells: string[], head: boolean, n = 0) => `<a:tr h="${rowH}">${cells.map((c, i) => cell(c, head, right(i), n % 2 === 1, cells[0] === 'Total')).join('')}</a:tr>`;
  return `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="900" name="Tabel Laporan"/><p:cNvGraphicFramePr><a:graphicFrameLocks noGrp="1"/></p:cNvGraphicFramePr><p:nvPr/></p:nvGraphicFramePr>`
    + `<p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cols.reduce((a, b) => a + b, 0)}" cy="${rowH * (t.rows.length + 1)}"/></p:xfrm>`
    + `<a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/>`
    + `<a:tblGrid>${cols.map((w) => `<a:gridCol w="${w}"/>`).join('')}</a:tblGrid>${tr(t.header, true)}${t.rows.map((r, n) => tr(r, false, n)).join('')}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
}

/** Ganti seluruh teks paragraf yang teksnya cocok, memakai format run pertamanya. */
function setParagraph(xml: string, match: (text: string) => boolean, text: string): string {
  return xml.replace(/<a:p>([\s\S]*?)<\/a:p>/g, (p, inner: string) => {
    const full = [...inner.matchAll(/<a:t>([^<]*)<\/a:t>/g)].map((m) => m[1]).join('');
    if (!match(full.trim())) return p;
    const rPr = /<a:rPr\b[^>]*\/>|<a:rPr\b[^>]*>[\s\S]*?<\/a:rPr>/.exec(inner)?.[0] ?? '';
    const pPr = /<a:pPr\b[^>]*\/>|<a:pPr\b[^>]*>[\s\S]*?<\/a:pPr>/.exec(inner)?.[0] ?? '';
    return `<a:p>${pPr}<a:r>${rPr}<a:t>${esc(text)}</a:t></a:r></a:p>`;
  });
}

const relsOf = (part: string) => part.replace(/([^/]+)$/, '_rels/$1.rels');

/** Bangun PPTX dari template. Melempar Error bila template tidak berbentuk sampul + isi + penutup. */
export function buildPptx(template: Buffer, slides: PptSlide[], o: PptOptions): Buffer {
  const zip = Zip.read(template);
  const pres = zip.text('ppt/presentation.xml'); const presRels = zip.text('ppt/_rels/presentation.xml.rels'); let types = zip.text('[Content_Types].xml');
  if (!pres || !presRels || !types) throw new Error('Template bukan berkas PowerPoint (.pptx) yang valid.');
  const rels = new Map([...presRels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [/Id="([^"]+)"/.exec(m[0])![1], /Target="([^"]+)"/.exec(m[0])![1]]));
  const order = [...pres.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"[^>]*\/>/g)].map((m) => `ppt/${rels.get(m[1])!.replace(/^\/?ppt\//, '')}`);
  if (order.length < 3) throw new Error('Template minimal berisi 3 slide: sampul, halaman isi, dan penutup.');
  const [cover, content] = order; const closing = order[order.length - 1];

  // Sampul: judul, rapat, tanggal (teks contoh di template resmi).
  let coverXml = zip.text(cover)!;
  coverXml = setParagraph(coverXml, (t) => /^JUDUL PRESENTASI/i.test(t), o.title);
  coverXml = setParagraph(coverXml, (t) => /^Rapat\b/i.test(t), `Rapat ${o.meeting}`.trim());
  coverXml = setParagraph(coverXml, (t) => /^Tanggal\b/i.test(t), `Tanggal : ${o.date}`);
  zip.set(cover, coverXml);

  // Halaman isi: salinan slide contoh; judul diganti, kotak "Isi presentasi" diganti tabel di posisi yang sama.
  const proto = zip.text(content)!;
  const box = /<p:sp>(?:(?!<p:sp>)[\s\S])*?<p:cNvSpPr txBox="1"\/>[\s\S]*?<\/p:sp>/.exec(proto);
  const off = box && /<a:off x="(\d+)" y="(\d+)"\/>/.exec(box[0]);
  const y = off ? Number(off[2]) : 1250000;
  const slideW = Number(/<p:sldSz cx="(\d+)"/.exec(pres)?.[1] ?? 12192000);
  const title = /<p:sp>(?:(?!<p:sp>)[\s\S])*?<p:ph type="title"[\s\S]*?<\/p:sp>/.exec(proto)?.[0];
  const layoutRel = [...(zip.text(relsOf(content)) ?? '').matchAll(/<Relationship\b[^>]*\/>/g)].map((m) => m[0]).filter((r) => /slideLayout"/.test(r));
  const built = slides.map((sl, i) => {
    let xml = title ? proto.replace(title, title.replace(/<p:txBody>([\s\S]*?)<\/p:txBody>/, (_m, inner: string) => {
      const head = /^[\s\S]*?(?=<a:p>)/.exec(inner)?.[0] ?? '';
      return `<p:txBody>${head}${setParagraph(/<a:p>[\s\S]*?<\/a:p>/.exec(inner)?.[0] ?? '<a:p></a:p>', () => true, sl.title)}</p:txBody>`;
    })) : proto;
    const body = sl.shapes ?? (sl.table ? tableXml(sl.table, 457200, y, slideW - 914400)
      : `<p:sp><p:nvSpPr><p:cNvPr id="901" name="Catatan"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="457200" y="${y}"/><a:ext cx="${slideW - 914400}" cy="900000"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr>`
        + `<p:txBody><a:bodyPr wrap="square"/><a:lstStyle/><a:p><a:r><a:rPr lang="id-ID" sz="1600" b="1" dirty="0"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>${esc(sl.note ?? '')}</a:t></a:r></a:p></p:txBody></p:sp>`);
    xml = box ? xml.replace(box[0], body) : xml.replace('</p:spTree>', `${body}</p:spTree>`);
    const name = `ppt/slides/slide${1000 + i}.xml`;
    zip.set(name, xml);
    zip.set(relsOf(name), `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${layoutRel.join('')}</Relationships>`);
    return name;
  });

  // Buang slide template lain (beserta catatannya) dari paket.
  const keep = new Set([cover, closing, ...built]);
  for (const part of order.filter((p) => !keep.has(p))) {
    for (const n of [...(zip.text(relsOf(part)) ?? '').matchAll(/Target="\.\.\/notesSlides\/([^"]+)"/g)].map((m) => `ppt/notesSlides/${m[1]}`)) {
      zip.remove(n); zip.remove(relsOf(n)); types = types.replace(new RegExp(`<Override PartName="/${n.replace(/\./g, '\\.')}"[^>]*/>`), '');
    }
    zip.remove(part); zip.remove(relsOf(part)); types = types.replace(new RegExp(`<Override PartName="/${part.replace(/\./g, '\\.')}"[^>]*/>`), '');
  }
  const slideType = 'application/vnd.openxmlformats-officedocument.presentationml.slide+xml';
  types = types.replace('</Types>', `${built.map((b) => `<Override PartName="/${b}" ContentType="${slideType}"/>`).join('')}</Types>`);
  zip.set('[Content_Types].xml', types);

  // Daftar slide baru: sampul, isi, penutup.
  const inv = new Map([...rels].map(([id, t]) => [`ppt/${t.replace(/^\/?ppt\//, '')}`, id]));
  let newRels = presRels;
  for (const part of order.filter((p) => !keep.has(p))) newRels = newRels.replace(new RegExp(`<Relationship\\b[^>]*Id="${inv.get(part)}"[^>]*/>`), '');
  const ids = built.map((b, i) => ({ rid: `rIdLap${i}`, target: b.replace('ppt/', '') }));
  newRels = newRels.replace('</Relationships>', `${ids.map((x) => `<Relationship Id="${x.rid}" Type="${NS_REL}/slide" Target="${x.target}"/>`).join('')}</Relationships>`);
  zip.set('ppt/_rels/presentation.xml.rels', newRels);
  let n = 1000;
  const entry = (rid: string) => `<p:sldId id="${n++}" r:id="${rid}"/>`;
  const list = [entry(inv.get(cover)!), ...ids.map((x) => entry(x.rid)), entry(inv.get(closing)!)].join('');
  zip.set('ppt/presentation.xml', pres.replace(/<p:sldIdLst>[\s\S]*?<\/p:sldIdLst>/, `<p:sldIdLst>${list}</p:sldIdLst>`));
  return zip.toBuffer();
}

/** Template resmi disimpan di folder data (bukan database, bukan repo publik). */
export const TEMPLATE_FILE = 'laporan-template.pptx';
const MAX_TEMPLATE = 40 * 1024 * 1024;

export function templateStatus(dir: string): { set: boolean; updated_at: string | null } {
  try { return { set: true, updated_at: fs.statSync(path.join(dir, TEMPLATE_FILE)).mtime.toISOString() }; } catch { return { set: false, updated_at: null }; }
}

export async function setReportTemplate(s: PpkStore, actor: Actor, dir: string, file: { filename: string; content: Buffer }) {
  await requirePpk(s, actor, 'master');
  if (file.content.length > MAX_TEMPLATE) throw new PpkError('INVALID', 'Ukuran template maksimal 40 MB.');
  // Uji dulu: template yang tidak bisa dipakai ditolak sebelum menimpa template lama.
  try { buildPptx(file.content, [], { title: 'uji', meeting: '', date: '', program: null }); } catch (e) { throw new PpkError('INVALID', e instanceof Error ? e.message : String(e)); }
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, TEMPLATE_FILE), file.content);
  await ppkAudit(s, actor, 'report_template.set', 'report_template', null, { filename: file.filename, size: file.content.length });
  return templateStatus(dir);
}

export async function pptReportFile(s: PpkStore, actor: Actor, dir: string, r: PpkReport, o: PptOptions): Promise<Buffer> {
  await requirePpk(s, actor, 'read');
  let tpl: Buffer;
  try { tpl = fs.readFileSync(path.join(dir, TEMPLATE_FILE)); } catch { throw new PpkError('INVALID', 'Template PowerPoint resmi belum diunggah. Unggah dulu lewat tombol "Ganti template".'); }
  return buildPptx(tpl, reportSlides(r, o.program), o);
}
