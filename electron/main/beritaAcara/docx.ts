/** Membuat DOCX Berita Acara dari template berkop KOMDIGI/BAKTI: paragraf contoh {{NAMA}} diisi satu paragraf per baris (format asli dipertahankan),
 *  tabel SLA dan kolom tanda tangan dibuat sebagai tabel Word asli. */
import { Zip, sha256 } from '../ooxml/zip';
import { encodeXml } from '../ooxml/scan';
import { placeImages, type SignImage } from '../invitation/docx';
import type { ValidationReport } from '@shared/importer';
import {
  context, fillText, fmtPct, hargaPerHariTeks, pembayaran, periodeLabel, richSegments, rupiah, totalTabel, type BaForm, type Seg, type SlaTabel
} from '@shared/beritaAcara';
import { tambahLampiran } from './lampiran';
import { BA_TEMPLATE_DOCX_B64 } from './template-docx';

const DOC = 'word/document.xml';
const EMU_CM = 360000;

/** rPr + tebal/miring; urutan elemen rPr Word dijaga (b/i setelah rStyle/rFonts). */
function styled(rPr: string, s: Seg): string {
  const add = (s.b ? '<w:b/><w:bCs/>' : '') + (s.i ? '<w:i/><w:iCs/>' : '');
  if (!add) return rPr;
  if (!rPr) return `<w:rPr>${add}</w:rPr>`;
  return rPr.replace(/^<w:rPr>((?:<w:rStyle [^>]*\/>)?(?:<w:rFonts [^>]*\/>)?)/, `<w:rPr>$1${add}`);
}
const run = (rPr: string, s: Seg) => `<w:r>${styled(rPr, s)}<w:t xml:space="preserve">${encodeXml(s.text)}</w:t></w:r>`;
const para = (pPr: string, rPr: string, line: string) => `<w:p>${pPr}${richSegments(line).map((s) => run(rPr, s)).join('')}</w:p>`;

/** Ganti paragraf contoh {{name}} dengan satu paragraf per baris (format paragraf/huruf contoh). */
function expand(xml: string, name: string, lines: string[], gap = ''): string {
  const re = new RegExp(`<w:p>(<w:pPr>(?:(?!</w:pPr>)[\\s\\S])*</w:pPr>)?<w:r>(<w:rPr>(?:(?!</w:rPr>)[\\s\\S])*</w:rPr>)?<w:t>\\{\\{${name}\\}\\}</w:t></w:r></w:p>`);
  const m = re.exec(xml);
  if (!m) throw new Error(`Template berita acara rusak: paragraf {{${name}}} tidak ditemukan.`);
  const out = lines.map((l) => para(m[1] ?? '', m[2] ?? '', l)).join(gap);
  return xml.slice(0, m.index) + out + xml.slice(m.index + m[0].length);
}

// ---------- tabel ----------
const border = (s: string, v = 'single') => `<w:${s} w:val="${v}" w:sz="4" w:space="0" w:color="000000"/>`;
const ALL = ['top', 'left', 'bottom', 'right'].map((s) => border(s)).join('');
const NONE = ['top', 'left', 'bottom', 'right'].map((s) => border(s, 'nil')).join('');
const SMALL = '<w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="16"/><w:szCs w:val="16"/></w:rPr>';
interface Cell { text?: string; w: number; span?: number; vm?: 'restart' | 'continue'; b?: boolean; jc?: 'center' | 'right' | 'left'; borders?: string; fill?: string; pad?: number }
const tc = (c: Cell) => `<w:tc><w:tcPr><w:tcW w:w="${c.w}" w:type="dxa"/>${c.span ? `<w:gridSpan w:val="${c.span}"/>` : ''}${c.vm ? `<w:vMerge${c.vm === 'restart' ? ' w:val="restart"' : ''}/>` : ''}` +
  `<w:tcBorders>${c.borders ?? ALL}</w:tcBorders>${c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>` +
  `<w:p><w:pPr><w:spacing w:before="${c.pad ?? 0}" w:after="${c.pad ?? 0}"/><w:jc w:val="${c.jc ?? 'center'}"/></w:pPr>${c.text ? run(SMALL, { text: c.text, b: c.b }) : ''}</w:p></w:tc>`;
const tr = (cells: Cell[], head = false) => `<w:tr><w:trPr><w:cantSplit/>${head ? '<w:tblHeader/>' : ''}</w:trPr>${cells.map((c) => tc({ pad: 50, ...c })).join('')}</w:tr>`;
/** ind: indentasi kiri; tanpa ind tabel di tengah. */
const tbl = (widths: number[], rows: string, ind?: number) => `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, b) => a + b, 0)}" w:type="dxa"/>${ind == null ? '<w:jc w:val="center"/>' : `<w:tblInd w:w="${ind}" w:type="dxa"/>`}` +
  `<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="40" w:type="dxa"/><w:right w:w="40" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
  `<w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows}</w:tbl>`;

// Lebar kolom (twip) mengikuti lebar paragraf (indentasi kiri 710, kanan 421).
const W = [770, 500, 1440, 820, 1030, 1030, 600, 810, 650, 650, 1063];
const KEPALA = 'C5D9F1';

/** Tabel SLA seperti gambar Excel di BA asli (satu tabel per bulan). */
export function slaTableXml(t: SlaTabel, f: BaForm): string {
  const linkHead = /hub/i.test(f.layanan) ? 'GATEWAY' : 'LINK';
  const w = (i: number, n = 1) => W.slice(i, i + n).reduce((a, b) => a + b, 0);
  const head1 = tr([
    ...['PENYEDIA', 'IP-HUB', linkHead, 'KAPASITAS', 'Harga sewa', 'Harga sewa perhari', 'SLM'].map((x, i): Cell => ({ text: x, w: W[i], vm: 'restart', b: true, fill: KEPALA })),
    { text: 'SLA', w: w(7, 3), span: 3, b: true, fill: KEPALA }, { text: 'Pembayaran', w: W[10], vm: 'restart', b: true, fill: KEPALA }
  ], true);
  const head2 = tr([
    ...W.slice(0, 7).map((x): Cell => ({ w: x, vm: 'continue', fill: KEPALA })),
    ...['Tercatat', 'Final', 'AP'].map((x, i): Cell => ({ text: x, w: W[7 + i], b: true, fill: KEPALA })), { w: W[10], vm: 'continue', fill: KEPALA }
  ], true);
  const body = t.rows.map((r, i) => tr([
    { text: i ? '' : t.penyedia?.trim() || f.penyedia_singkat.trim().toUpperCase(), w: W[0], vm: t.rows.length > 1 ? (i ? 'continue' : 'restart') : undefined },
    { text: i ? '' : t.hub.trim(), w: W[1], vm: t.rows.length > 1 ? (i ? 'continue' : 'restart') : undefined },
    { text: r.link.trim(), w: W[2] }, { text: r.kapasitas.trim(), w: W[3] }, { text: rupiah(r.harga), w: W[4] },
    { text: hargaPerHariTeks(r.harga, t), w: W[5] }, { text: fmtPct(r.slm, 2), w: W[6] },
    { text: fmtPct(r.tercatat, 4), w: W[7] }, { text: fmtPct(r.final, 2), w: W[8] }, { text: fmtPct(r.ap, 2), w: W[9] },
    { text: rupiah(pembayaran(r, t)), w: W[10], jc: 'right' }
  ])).join('');
  const total = tr([{ w: w(0, 9), span: 9, borders: NONE }, { text: 'Total', w: W[9], b: true }, { text: rupiah(totalTabel(t)), w: W[10], b: true, jc: 'right' }]);
  const title = tr([{ text: periodeLabel(t), w: w(0, 11), span: 11, b: true }], true);
  return tbl(W, title + head1 + head2 + body + total, 710);
}

const TTD_W = 2410;
const TTD_P = '<w:pPr><w:spacing w:before="0" w:after="0" w:line="360" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>';
const TTD_R = '<w:rPr><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr>';
const ttdCell = (inner: string) => `<w:tc><w:tcPr><w:tcW w:w="${TTD_W}" w:type="dxa"/><w:tcBorders>${ALL}</w:tcBorders><w:vAlign w:val="center"/></w:tcPr><w:p>${TTD_P}${inner}</w:p></w:tc>`;
const ttdRow = (h: number | null, cells: string[]) => `<w:tr><w:trPr><w:cantSplit/>${h ? `<w:trHeight w:val="${h}"/>` : ''}<w:jc w:val="center"/></w:trPr>${cells.join('')}</w:tr>`;

/** Kolom tanda tangan: per tiga kolom = baris jabatan, ruang tanda tangan, nama (seperti BA asli). Baris terakhir hanya selebar kolom sisanya, di tengah. Kolom PPK memuat gambar tanda tangan bila disetujui. */
export function ttdTableXml(f: BaForm, signed: boolean): string {
  // Penanda yang belum diisi tampil sebagai pengingat, bukan sel kosong.
  const ctx = Object.fromEntries(Object.entries(context(f)).map(([k, v]) => [k, v || `(${k.replace(/_/g, ' ')} belum diisi)`]));
  const cells = f.ttd.filter((c) => c.jabatan.trim() || c.nama.trim());
  const txt = (s: string) => (s.trim() ? run(TTD_R, { text: s.trim() }) : '');
  const tables: string[] = [];
  for (let i = 0; i < cells.length; i += 3) {
    const g = cells.slice(i, i + 3);
    tables.push(tbl(Array(g.length).fill(TTD_W),
      ttdRow(841, g.map((c) => ttdCell(txt(fillText(c.jabatan, ctx))))) +
      ttdRow(1839, g.map((c) => ttdCell(c.ppk && signed ? `<w:r><w:t>§IMG:ttd§</w:t></w:r>` : ''))) +
      ttdRow(null, g.map((c) => ttdCell(txt(c.nama))))));
  }
  // Paragraf tipis di antara tabel agar Word tidak menggabungkan tabel dengan jumlah kolom berbeda.
  return tables.join('<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>');
}

export interface BuiltBa { buf: Buffer; report: ValidationReport }

export function buildBaDocx(f: BaForm, nomor: { number_text: string } | null, ttd: SignImage | null = null): BuiltBa {
  const zip = Zip.read(Buffer.from(BA_TEMPLATE_DOCX_B64, 'base64'));
  const ctx = context(f);
  const T = (s: string) => fillText(s, ctx).trim();
  const list = (xs: string[]) => xs.map(T).filter(Boolean);
  const judul = T(f.judul).toUpperCase().split('\n').map((x) => x.trim()).filter(Boolean);

  let xml = zip.text(DOC)!;
  xml = expand(xml, 'JUDUL_1', judul.slice(0, 1));
  xml = expand(xml, 'JUDUL', judul.slice(1));
  xml = expand(xml, 'NOMOR', [`NOMOR: ${nomor?.number_text || '(nomor belum dipilih)'}`]);
  xml = expand(xml, 'PEMBUKA', [T(f.pembuka)]);
  xml = expand(xml, 'DASAR', list(f.dasar));
  xml = expand(xml, 'OBJEK', list(f.objek));
  xml = expand(xml, 'PEMBAHASAN', list(f.pembahasan));
  xml = expand(xml, 'HASIL_PENGANTAR', list([f.hasil_pengantar]));
  xml = expand(xml, 'HASIL', list(f.hasil));
  xml = expand(xml, 'SLA_PENGANTAR', list([f.sla_pengantar]));
  const gap = '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr></w:p>';
  xml = xml.replace('<w:p><w:r><w:t>{{SLA}}</w:t></w:r></w:p>', () => f.sla.map((t) => slaTableXml(t, f)).join(gap));
  // Paragraf penutup tidak terpotong di pergantian halaman.
  xml = xml.replace(/(<w:pStyle w:val="BodyText"\/>)((?:(?!<\/w:p>)[\s\S])*?\{\{PENUTUP\}\})/, '$1<w:keepLines/>$2');
  xml = expand(xml, 'PENUTUP', list(f.penutup), gap);
  xml = xml.replace('<w:p><w:r><w:t>{{TTD}}</w:t></w:r></w:p>', () => ttdTableXml(f, !!ttd));
  if (/\{\{[A-Z_0-9]+\}\}/.test(xml)) throw new Error('Template berita acara rusak: ada penanda yang tidak terisi.');
  zip.set(DOC, xml);
  if (ttd) placeImages(zip, { ttd }, [4 * EMU_CM, 1.6 * EMU_CM]);
  if (f.lampiran) tambahLampiran(zip, f, f.lampiran);
  const buf = zip.toBuffer();
  const report: ValidationReport = {
    ok: true, created_at: new Date().toISOString(), protected_hashes: {}, output_sha256: sha256(buf),
    checks: [{ id: 'berita-acara', label: 'Berita Acara', status: 'pass', detail: `${f.sla.length} tabel SLA, ${f.ttd.length} kolom tanda tangan${f.lampiran ? ', lampiran SLA' : ''}, dari template berkop KOMDIGI/BAKTI` }]
  };
  return { buf, report };
}
