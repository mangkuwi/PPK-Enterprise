/** Halaman LAMPIRAN BA (A4 mendatar): gambar tabel SLA NMS, Chargeable Downtime, Excluded Downtime. Susunan disetujui pemilik 2026-12-28. */
import { Zip } from '../ooxml/zip';
import { encodeXml } from '../ooxml/scan';
import { parseImage } from '../image';
import { placeImages } from '../invitation/docx';
import { periodeLabel, periodeOf, type BaForm } from '@shared/beritaAcara';
import type { Lampiran, TiketGateway } from '@shared/baOtomatis';

const DOC = 'word/document.xml';
const LEBAR = 15400; // twip: A4 mendatar dikurangi margin kiri-kanan 720
// eslint-disable-next-line no-control-regex -- karakter kontrol tidak sah di XML, sengaja dibuang
const bersih = (s: string) => encodeXml(s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ''));

/** Kolom yang dicetak dan bobot lebarnya per bentuk tabel tiket; kolom yang tidak dikenal dibagi rata. */
const BENTUK: Array<{ kunci: string; kolom: number[]; bobot: number[] }> = [
  { kunci: 'Ticket Type', kolom: [2, 3, 4, 5, 7, 8, 9, 10, 11, 12, 13, 15, 16, 17, 18, 19], bobot: [98, 54, 68, 68, 56, 68, 68, 66, 82, 68, 56, 68, 74, 66, 74, 178] },
  { kunci: 'No Ticket', kolom: [...Array(16).keys()], bobot: [86, 228, 75, 75, 62, 59, 85, 74, 75, 50, 60, 58, 52, 77, 75, 224] }
];
function bentuk(kepala: string[]) {
  const b = BENTUK.find((x) => x.kunci === kepala[0] && Math.max(...x.kolom) < kepala.length);
  const kolom = b?.kolom ?? kepala.map((_, i) => i); const bobot = b?.bobot ?? kolom.map(() => 1);
  const jumlah = bobot.reduce((a, c) => a + c, 0); const w = bobot.map((x) => Math.floor((x * LEBAR) / jumlah));
  w[w.length - 1] += LEBAR - w.reduce((a, c) => a + c, 0);
  return { kolom, w };
}

const huruf = (sz: number, b = false) => `<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/>${b ? '<w:b/><w:bCs/>' : ''}<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>`;
const run = (s: string, rPr: string) => (s ? `<w:r>${rPr}${s.split('\n').map((x) => `<w:t xml:space="preserve">${bersih(x)}</w:t>`).join('<w:br/>')}</w:r>` : '');
interface Sel { t: string; w: number; b?: boolean; kiri?: boolean; fill?: string; span?: number; nempel?: boolean }
const sel = (c: Sel) => `<w:tc><w:tcPr><w:tcW w:w="${c.w}" w:type="dxa"/>${c.span ? `<w:gridSpan w:val="${c.span}"/>` : ''}${c.fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>` +
  `<w:p><w:pPr>${c.nempel ? '<w:keepNext/>' : ''}<w:spacing w:before="0" w:after="0"/><w:jc w:val="${c.kiri ? 'left' : 'center'}"/></w:pPr>${run(c.t, huruf(13, c.b))}</w:p></w:tc>`;
const baris = (cs: Sel[], kepala = false) => `<w:tr><w:trPr><w:cantSplit/>${kepala ? '<w:tblHeader/>' : ''}</w:trPr>${cs.map(sel).join('')}</w:tr>`;
const para = (s: string, sz: number, before: number, after: number) => `<w:p><w:pPr><w:keepNext/><w:spacing w:before="${before}" w:after="${after}"/></w:pPr>${run(s, huruf(sz, true))}</w:p>`;
const GARIS = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');
const JARAK = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="160" w:lineRule="exact"/></w:pPr></w:p>';
const RATA_KIRI = /^(subject|description|detail causes|detail problem|satnet)$/i;

type Jenis = 'chargeable' | 'excluded';
function tabel(gs: TiketGateway[], jenis: Jenis): string {
  const kepala = (gs.find((g) => g[jenis].length) ?? gs[0]).kepala;
  const { kolom, w } = bentuk(kepala);
  const isi = gs.flatMap((g) => [
    baris([{ t: `${g.nama} – No of Tickets : ${g[jenis].length}`, w: LEBAR, b: true, kiri: true, fill: 'F2F2F2', span: kolom.length, nempel: true }]),
    ...(g[jenis].length ? g[jenis].map((r) => baris(kolom.map((c, k) => ({ t: r[c] ?? '', w: w[k], kiri: RATA_KIRI.test(g.kepala[c]) && !(g.kepala[0] === 'Ticket Type' && /satnet/i.test(g.kepala[c])) }))))
      : [baris(kolom.map((_, k) => ({ t: '-', w: w[k] })))])
  ]);
  return `<w:tbl><w:tblPr><w:tblW w:w="${LEBAR}" w:type="dxa"/><w:tblBorders>${GARIS}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="50" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="50" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
    `<w:tblGrid>${w.map((x) => `<w:gridCol w:w="${x}"/>`).join('')}</w:tblGrid>${baris(kolom.map((c, k) => ({ t: kepala[c], w: w[k], b: true, fill: 'D9D9D9' })), true)}${isi.join('')}</w:tbl>`;
}

/** Satu bagian (chargeable/excluded): gateway berbentuk tabel sama digabung dalam satu tabel; tanpa tiket sama sekali cukup satu tabel. */
function bagian(gs: TiketGateway[], jenis: Jenis, judul: string): string {
  const total = gs.reduce((a, g) => a + g[jenis].length, 0);
  const grup = new Map<string, TiketGateway[]>();
  for (const g of gs) { const k = total ? `${g.kepala[0]}|${g.kepala.length}` : ''; grup.set(k, [...(grup.get(k) ?? []), g]); }
  return para(`${judul} – No of Tickets : ${total}`, 16, 120, 60) + [...grup.values()].map((x) => tabel(x, jenis)).join(JARAK);
}

/** Tambahkan bagian lampiran di akhir dokumen (setelah tanda tangan). */
export function tambahLampiran(zip: Zip, f: BaForm, L: Lampiran): void {
  const xml = zip.text(DOC)!;
  const i = xml.lastIndexOf('<w:sectPr'); const sect = /^<w:sectPr[\s\S]*?<\/w:sectPr>/.exec(xml.slice(i))?.[0];
  // Bagian tegak ditutup di paragraf kosong terakhir setelah tanda tangan, tanpa menambah baris.
  const akhir = /<\/w:pPr><\/w:p>$/;
  if (!sect || !akhir.test(xml.slice(0, i))) throw new Error('Template berita acara rusak: akhir dokumen tidak dikenali.');
  const img = L.gambar ? parseImage(L.gambar) : null;
  const periode = L.bulan ? periodeLabel(L) : periodeOf(f);
  const isi = para('LAMPIRAN', 24, 0, 60) + para(`SLA ${f.layanan.trim()} ${L.hub} ${f.penyedia_singkat.trim()} Periode ${periode}`.replace(/\s+/g, ' '), 22, 0, 100) +
    (img ? '<w:p><w:pPr><w:spacing w:before="0" w:after="160"/></w:pPr><w:r><w:t>§IMG:nms§</w:t></w:r></w:p>' : '') +
    para('DETAIL SLA DAN TROUBLE TICKET', 20, 0, 0) + bagian(L.gateway, 'chargeable', 'CHARGEABLE DOWNTIME') + bagian(L.gateway, 'excluded', 'EXCLUDED DOWNTIME');
  const tutup = '<w:p><w:pPr><w:spacing w:before="0" w:after="0" w:line="20" w:lineRule="exact"/></w:pPr></w:p>'; // Word mewajibkan paragraf setelah tabel terakhir
  const mendatar = '<w:sectPr><w:pgSz w:w="16840" w:h="11910" w:orient="landscape"/><w:pgMar w:top="850" w:right="720" w:bottom="567" w:left="720" w:header="400" w:footer="400" w:gutter="0"/><w:cols w:space="720"/></w:sectPr>';
  zip.set(DOC, xml.slice(0, i).replace(akhir, () => `${sect}</w:pPr></w:p>`) + isi + tutup + mendatar + xml.slice(i + sect.length));
  if (img && (img.type === 'png' || img.type === 'jpg')) placeImages(zip, { nms: { data: img.data, type: img.type, width: img.width, height: img.height } }, [LEBAR * 635, 9 * 360000], 950, 'Tabel SLA NMS');
}
