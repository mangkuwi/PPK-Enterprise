/**
 * Form Penerimaan & Verifikasi Penyedia (Form Reviu + Form Persetujuan) per periode verifikasi SLA.
 * Logika murni: tanggal, impor dari Excel form lama, pembacaan BA Verifikasi (teks + tabel hasil OCR), pencocokan BA ke form.
 */
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];

export interface VerifRow { wilayah: string; kapasitas: string; /** persen seperti tertulis di BA, mis. "99,9653%" */ sla: string; /** rupiah pembayaran */ harga: number | null }
export interface VerifForm {
  id: string; judul: string; /** frasa di paragraf: "... verifikasi layanan pekerjaan <pekerjaan> Periode ..." */ pekerjaan: string;
  penyedia: string; periode: string; nomor_surat: string; /** ISO */ tanggal_surat: string | null; rows: VerifRow[];
  /** nomor BA Verifikasi yang terakhir dibaca (info) */ ba_nomor: string;
}
export interface VerifSigner { jabatan: string; nama: string; nomor: string }
export interface VerifData { tanggal_penerimaan: string | null; tanggal_persetujuan: string | null; forms: VerifForm[]; signers: VerifSigner[] }
export interface VerifBatch { id: string; nama: string; data: VerifData; version: number; updated_by: string; updated_at: string }
export interface VerifBatchItem { id: string; nama: string; forms: number; updated_at: string }

export const DEFAULT_SIGNERS: VerifSigner[] = [
  { jabatan: 'Pemeriksa', nama: '', nomor: '' },
  { jabatan: 'Project Manager', nama: '', nomor: '' },
  { jabatan: 'Kepala Divisi Pengendalian Mutu dan Sistem Informasi', nama: '', nomor: '' }
];
export const emptyData = (): VerifData => ({ tanggal_penerimaan: null, tanggal_persetujuan: null, forms: [], signers: DEFAULT_SIGNERS.map((s) => ({ ...s })) });

/** '2026-12-04' → '04 Desember 2026' (gaya form lama). */
export const tglPanjang = (iso: string | null) => {
  const m = iso && /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]} ${BULAN[Number(m[2]) - 1]} ${m[1]}` : '';
};
/** '2026-12-18' → 'Jumat tanggal 18 Desember 2026'. */
export const hariTanggal = (iso: string | null) => {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '…';
  return `${HARI[new Date(`${iso}T00:00:00Z`).getUTCDay()]} tanggal ${Number(iso.slice(8))} ${BULAN[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;
};
/** '16 Desember 2026' / '4-Dec-26' tidak dikenali → null; '16 Desember 2026' → '2026-12-16'. */
export function isoDariTeks(s: string): string | null {
  const m = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(s);
  if (!m) return /^\d{4}-\d{2}-\d{2}$/.test(s.trim()) ? s.trim() : null;
  const b = BULAN.findIndex((x) => x.toLowerCase() === m[2].toLowerCase()) + 1;
  return b ? `${m[3]}-${String(b).padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}
/** Judul kolom form: "Lampiran SLA Availability 1-10 Desember" / "Harga 1-10 Desember" (periode tanpa tahun). */
export const periodeKolom = (periode: string) => periode.replace(/\s+\d{4}\s*$/, '').trim();

/** Rupiah penuh tanpa singkatan. */
export const rupiahTeks = (n: number) => n.toLocaleString('id-ID');
/** SLA dari angka Excel (0,999653) atau teks ("99.9653%") → "99,9653%". Kosong bila tidak terbaca. */
export function slaTeks(v: string | number | null | undefined): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'number') return `${(v <= 1.0000001 ? v * 100 : v).toFixed(4)}%`; // gaya tabel BA: "99.9653%"
  const m = /(\d{1,3})(?:([.,])(\d{1,6}))?/.exec(v.replace(/\s/g, ''));
  const p = parsePersen(v);
  // Pemisah desimal dipertahankan seperti tertulis di BA ("99.9653%" atau "99,97%").
  return p === null || !m ? '' : `${p.toFixed(m[3]?.length ?? 0).replace('.', m[2] ?? '.')}%`;
}
/** "99.9653%", "99,97%", "100.0000x" (salah baca OCR) → 99.9653. null bila bukan persen wajar (0–100). */
export function parsePersen(s: string): number | null {
  const m = /(\d{1,3})[.,](\d{1,6})|^\D*(\d{1,3})\D*$/.exec(s.replace(/\s/g, ''));
  if (!m) return null;
  const n = m[3] !== undefined ? Number(m[3]) : Number(`${m[1]}.${m[2]}`);
  return n >= 0 && n <= 100 ? n : null;
}
/** "366,459,677" / "366.459.677" → 366459677; null bila tidak ada angka. */
export const parseRupiah = (s: string) => { const d = s.replace(/[^\d]/g, ''); return d && d.length <= 15 ? Number(d) : null; };

// ---------- Impor Excel form lama ----------
type Cell = string | number | null;
const cellText = (v: Cell | undefined) => (v === null || v === undefined ? '' : String(v)).replace(/\s+/g, ' ').trim();

/**
 * Satu file Excel form lama (sheet "FORM VERIF" + "FROM PERSETUJUAN") → satu form.
 * Kolom: A penyedia, B wilayah, C nomor surat, D tanggal surat, E kapasitas, F SLA (Reviu) / harga (Persetujuan).
 */
export function formDariSheets(sheets: Array<{ name: string; rows: Cell[][] }>, id: string): VerifForm {
  const reviu = sheets.find((s) => /verif/i.test(s.name) && !/persetujuan/i.test(s.name)) ?? sheets.find((s) => s.rows.some((r) => /FORM REVIU/i.test(cellText(r[0]))));
  if (!reviu) throw new Error('Sheet "FORM VERIF" tidak ditemukan. Pilih file Excel Form Penerimaan dan Verifikasi Penyedia.');
  const setuju = sheets.find((s) => /persetujuan/i.test(s.name));
  const parse = (rows: Cell[][]) => {
    const head = rows.findIndex((r) => /nama penyedia/i.test(cellText(r[0])));
    if (head < 0) throw new Error(`Tabel "Nama Penyedia" tidak ditemukan di sheet ${reviu.name}.`);
    const title = rows.slice(0, head).map((r) => cellText(r[0])).filter(Boolean);
    const data: Cell[][] = [];
    for (const r of rows.slice(head + 1)) { if (!cellText(r[1])) break; data.push(r); }
    return { title, data, para: title.find((t) => /^Pada hari ini/i.test(t)) ?? '' };
  };
  const a = parse(reviu.rows);
  const b = setuju ? parse(setuju.rows) : null;
  const judul = a.title.find((t, i) => i > 0 && !/^(FORM|BADAN|Periode|Pada hari)/i.test(t)) ?? '';
  const periode = (a.title.find((t) => /^Periode\b/i.test(t)) ?? '').replace(/^Periode\s*/i, '');
  const pekerjaan = /layanan pekerjaan\s+(.+?)\s+Periode/i.exec(a.para)?.[1]?.trim() ?? judul;
  const first = a.data[0] ?? [];
  const tanggal = cellText(first[3]);
  const rows: VerifRow[] = a.data.map((r, i) => {
    const h = b?.data.find((x) => cellText(x[1]).toLowerCase() === cellText(r[1]).toLowerCase())?.[5] ?? b?.data[i]?.[5];
    return { wilayah: cellText(r[1]), kapasitas: cellText(r[4]).replace('.', ','), sla: slaTeks(r[5] ?? null), harga: typeof h === 'number' ? Math.round(h) : parseRupiah(cellText(h)) };
  });
  return { id, judul, pekerjaan, penyedia: cellText(first[0]), periode, nomor_surat: cellText(first[2]), tanggal_surat: isoDariTeks(tanggal), rows, ba_nomor: '' };
}

/** Penandatangan dari sheet Reviu: baris "Pemeriksa | Project Manager | Kepala Divisi", lalu nama dan NIP/NIK di bawahnya. */
export function signersDariSheets(sheets: Array<{ name: string; rows: Cell[][] }>): VerifSigner[] | null {
  const s = sheets.find((x) => /verif/i.test(x.name) && !/persetujuan/i.test(x.name));
  const rows = s?.rows ?? [];
  const i = rows.findIndex((r) => /^Pemeriksa$/i.test(cellText(r[0])));
  if (i < 0) return null;
  const cols = rows[i].map((v, c) => (cellText(v) ? c : -1)).filter((c) => c >= 0).slice(0, 3);
  const nomorRow = rows.findIndex((r, k) => k > i && /^(NIP|NIK)/i.test(cellText(r[0])));
  if (nomorRow < 1) return null;
  return cols.map((c) => ({ jabatan: cellText(rows[i][c]), nama: cellText(rows[nomorRow - 1][c]), nomor: cellText(rows[nomorRow][c]) }));
}

// ---------- BA Verifikasi ----------
export interface BaTableRow { link: string; tercatat: string; final: string; harga: number | null }
export interface BaRead {
  file: string; nomor_ba: string; periode: string; penyedia_teks: string; hub: string; nomor_surat: string; tanggal_surat: string | null;
  rows: BaTableRow[]; total: number | null; warnings: string[];
}

const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s-])([a-z])/g, (_, a: string, b: string) => a + b.toUpperCase());

/** Teks lapisan PDF BA (bukan tabel; tabel berupa gambar dibaca OCR) → nomor BA, periode, surat permohonan penyedia, kode HUB. */
export function parseBaText(text: string, file: string): Omit<BaRead, 'rows' | 'total' | 'warnings'> {
  const t = text.replace(/\s+/g, ' ');
  const nomor_ba = /NOMOR\s*:\s*(\S+)/i.exec(t)?.[1] ?? '';
  const per = /PERIODE\s+((?:\d{1,2}\s*-\s*\d{1,2}\s+)?[A-Z]+\s+\d{4})/.exec(t)?.[1] ?? '';
  const surat = /Surat\s+(?!Keputusan)[\w.&-]+\s+(?:dengan\s+)?Nomor\s+(.+?)\s*Perihal([\s\S]*?)tanggal\s+(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i.exec(t);
  const penyedia_teks = /oleh\s+(PT\s+[^(“"]+?)\s*(?:\(|[“"]|Periode|,)/i.exec(t)?.[1] ?? /Surat\s+([\w.&-]+)\s+(?:dengan\s+)?Nomor/i.exec(t)?.[1] ?? '';
  const hub = /(?:^|[^A-Za-z0-9])H(\d{1,3})(?![0-9])/.exec(file)?.[1] ?? /\bHUB\s+H?(\d{1,3})\b/i.exec(t)?.[1] ?? /\bH(\d{1,3})\b/.exec(t)?.[1] ?? '';
  return {
    file, nomor_ba, periode: per ? titleCase(per.replace(/\s*-\s*/, '-')) : '', penyedia_teks: penyedia_teks.trim(), hub: hub ? `H${hub}` : '',
    nomor_surat: surat ? surat[1].replace(/-\s+/g, '-').replace(/\s+/g, ' ').trim() : '', tanggal_surat: surat ? isoDariTeks(surat[3]) : null
  };
}

const compact = (s: string) => s.toUpperCase().replace(/\bPT\b\.?|\bTBK\b\.?|\(PERSERO\)|[^A-Z0-9]/g, '');
const hubOf = (judul: string) => { const m = /\bH(?:UB)?\s?(\d{1,3})\s*$/i.exec(judul.trim()); return m ? `H${m[1]}` : ''; };
const initials = (s: string) => s.replace(/\bPT\b\.?|\bTBK\b\.?|[,.]/gi, ' ').split(/\s+/).filter(Boolean).map((w) => w[0]!.toUpperCase()).join('');

const tokens = (s: string) => new Set(s.toLowerCase().replace(/[()]/g, ' ').split(/[^a-z0-9]+/).filter(Boolean));
/**
 * Form yang cocok dengan BA: kode HUB sama, lalu nama penyedia (nama lengkap di teks BA, atau singkatan seperti BDI/PSN).
 * Bila nama berbeda (mis. "Telekomunikasi Indonesia" vs "Telkom Indonesia"), dipilih form yang semua barisnya ada di tabel BA.
 */
export function cocokkanForm(forms: VerifForm[], ba: BaRead, baText: string): VerifForm | null {
  const text = compact(baText);
  const sameHub = forms.filter((f) => hubOf(f.judul) === ba.hub);
  const byName = sameHub.filter((f) => text.includes(compact(f.penyedia)) || compact(ba.penyedia_teks).startsWith(initials(f.penyedia)));
  if (byName.length === 1) return byName[0];
  const jaccard = (a: Set<string>, b: Set<string>) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n / (a.size + b.size - n || 1); };
  const ranked = (byName.length ? byName : sameHub).flatMap((f) => {
    const m = f.rows.length === ba.rows.length ? cocokkanBaris(f.rows, ba.rows, false) : [];
    return m.length && m.every(Boolean) ? [{ f, score: f.rows.reduce((a, r, i) => a + jaccard(tokens(r.wilayah), tokens(m[i]!.link)), 0) }] : [];
  }).sort((a, b) => b.score - a.score);
  // "IP Transit Jayapura" lebih cocok dengan form Telkom "IP Transit Jayapura" daripada form BDI "Jayapura".
  return ranked.length && (ranked.length === 1 || ranked[0].score > ranked[1].score) ? ranked[0].f : null;
}

/** Baris BA (link/gateway) untuk tiap baris form, berdasarkan kata nama wilayah; tanpa kecocokan → urutan yang sama. */
export function cocokkanBaris(rows: VerifRow[], ba: BaTableRow[], urutan = true): Array<BaTableRow | null> {
  const used = new Set<number>();
  const score = (w: string, l: string) => { const a = tokens(w); const b = tokens(l); let n = 0; for (const x of a) if (b.has(x)) n++; return a.size ? n / a.size : 0; };
  const out = rows.map((r) => {
    let best = -1; let bs = 0;
    ba.forEach((b, i) => { const s = score(r.wilayah, b.link); if (!used.has(i) && (s > bs || (s === bs && s > 0 && best >= 0 && tokens(b.link).size < tokens(ba[best].link).size))) { best = i; bs = s; } });
    if (bs < 0.99) return null;
    used.add(best); return ba[best];
  });
  return out.map((m, i) => m ?? (urutan && rows.length === ba.length && !used.has(i) ? ba[i] : null));
}

/** Terapkan hasil BA ke form: nomor & tanggal surat, periode, SLA (Tercatat atau Final), harga = Pembayaran. */
export function terapkanBa(f: VerifForm, ba: BaRead, sla: 'tercatat' | 'final'): { form: VerifForm; belum: string[] } {
  const match = cocokkanBaris(f.rows, ba.rows);
  const belum = f.rows.filter((_, i) => !match[i]).map((r) => r.wilayah);
  return {
    belum,
    form: {
      ...f, nomor_surat: ba.nomor_surat || f.nomor_surat, tanggal_surat: ba.tanggal_surat ?? f.tanggal_surat, periode: ba.periode || f.periode, ba_nomor: ba.nomor_ba,
      rows: f.rows.map((r, i) => { const m = match[i]; return m ? { ...r, sla: slaTeks(sla === 'final' ? m.final : m.tercatat) || r.sla, harga: m.harga ?? r.harga } : r; })
    }
  };
}

/** SLA layanan di bawah 50% hampir pasti salah baca OCR (mis. "00.00%" dari "100.00%"). */
export const slaWajar = (s: string) => { const p = parsePersen(s); return p !== null && p >= 50; };

/** Baris tabel BA hasil OCR per sel → peringatan bila angka tidak wajar atau jumlah ≠ Total. */
export function cekTabelBa(rows: BaTableRow[], total: number | null): string[] {
  const w: string[] = [];
  if (!rows.length) return ['Tabel SLA di BA tidak terbaca. Isi SLA dan harga secara manual.'];
  for (const r of rows) {
    if (!slaWajar(r.tercatat)) w.push(`SLA Tercatat ${r.link || '?'} tidak terbaca ("${r.tercatat}").`);
    if (!slaWajar(r.final)) w.push(`SLA Final ${r.link || '?'} tidak terbaca ("${r.final}").`);
    if (r.harga === null) w.push(`Pembayaran ${r.link || '?'} tidak terbaca.`);
  }
  const sum = rows.reduce((a, r) => a + (r.harga ?? 0), 0);
  // Total di BA dibulatkan dari harga per hari; selisih ≤ Rp1 per baris wajar.
  if (total !== null && Math.abs(sum - total) > rows.length) w.push(`Jumlah pembayaran per baris Rp${rupiahTeks(sum)} berbeda dengan Total BA Rp${rupiahTeks(total)}. Cek angka per baris.`);
  if (total === null) w.push('Total pembayaran di BA tidak terbaca; jumlah per baris belum dicocokkan.');
  return w;
}

// ---------- Deteksi garis tabel pada gambar (grayscale) ----------
/** Pusat garis: indeks berurutan yang lolos uji digabung (garis tebal 1–4 piksel). */
function centers(ok: (i: number) => boolean, n: number): number[] {
  const out: number[] = []; let start = -1;
  for (let i = 0; i <= n; i++) {
    if (i < n && ok(i)) { if (start < 0) start = i; } else if (start >= 0) { out.push(Math.round((start + i - 1) / 2)); start = -1; }
  }
  return out;
}

/** Garis vertikal: kolom piksel dengan rangkaian gelap panjang (bukan tangkai huruf). */
export function verticalLines(g: Uint8Array, w: number, h: number): number[] {
  const min = Math.max(25, Math.round(h * 0.2));
  return centers((x) => {
    let run = 0; let best = 0;
    for (let y = 0; y < h; y++) { if (g[y * w + x] < 140) { run++; if (run > best) best = run; } else run = 0; }
    return best >= min;
  }, w);
}

/** Garis horizontal di rentang x (mis. kolom Pembayaran): baris piksel ≥90% gelap. */
export function horizontalLines(g: Uint8Array, w: number, h: number, x0: number, x1: number): number[] {
  const span = x1 - x0;
  return centers((y) => { let n = 0; for (let x = x0; x < x1; x++) if (g[y * w + x] < 140) n++; return n >= span * 0.9; }, h);
}

// ---------- Cetak (HTML → PDF di proses utama) ----------
const h = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function halaman(f: VerifForm, d: VerifData, jenis: 'reviu' | 'setuju', ttd: Array<string | null>): string {
  const reviu = jenis === 'reviu';
  const tgl = reviu ? d.tanggal_penerimaan : (d.tanggal_persetujuan ?? d.tanggal_penerimaan);
  const kol = periodeKolom(f.periode);
  const rows = f.rows.map((r, i) => `<tr>${i === 0 ? `<td class="c b" rowspan="${f.rows.length}">${h(f.penyedia)}</td>` : ''}
    <td class="c">${h(r.wilayah)}</td><td class="c nw">${h(f.nomor_surat)}</td><td class="c nw">${h(tglPanjang(f.tanggal_surat))}</td><td class="c">${h(r.kapasitas)}</td>
    ${reviu ? `<td class="c">${h(r.sla)}</td>` : `<td class="rp"><span>Rp</span>${r.harga === null ? '' : rupiahTeks(r.harga)}</td>`}<td></td></tr>`).join('');
  const sign = d.signers.slice(0, 3).map((s, i) => `<td><div class="jab">${h(s.jabatan)}</div><div class="ttd">${ttd[i] ? `<img src="${h(ttd[i]!)}" alt="">` : ''}</div>
    <div>${h(s.nama)}</div><div class="nip">${h(s.nomor)}</div></td>`).join('');
  return `<section class="page"><div class="head">BADAN AKSESIBILITAS TELEKOMUNIKASI DAN INFORMASI<br>${reviu ? 'FORM REVIU SURAT PERMOHONAN VERIFIKASI' : 'FORM PERSETUJUAN VERIFIKASI DATA SLA'}<br>${h(f.judul)}<br>Periode ${h(f.periode)}</div>
  <p class="para">Pada hari ini, ${h(hariTanggal(tgl))}, telah dilakukan reviu terhadap surat permohonan verifikasi layanan pekerjaan ${h(f.pekerjaan)} Periode ${h(f.periode)}, dengan rincian terlampir.</p>
  <table class="grid"><colgroup><col style="width:15%"><col style="width:15%"><col style="width:21%"><col style="width:12%"><col style="width:11%"><col style="width:16%"><col style="width:10%"></colgroup><thead><tr><th>Nama Penyedia</th><th>Wilayah</th><th>Nomor Surat</th><th>Tanggal Surat</th><th>${reviu ? 'Jumlah Kapasitas yang diajukan (Gbps)' : 'Jumlah Kapasitas (Gbps)'}</th>
  <th>${reviu ? `Lampiran SLA Availability ${h(kol)}` : `Harga ${h(kol)}`}</th><th>Keterangan</th></tr></thead><tbody>${rows}</tbody></table>
  <p>Atas reviu yang telah dilakukan akan ditindaklanjuti dengan diterbitkan Laporan Verifikasi atas Prestasi Pekerjaan untuk Penyedia terkait.</p>
  <table class="sign"><tr>${sign}</tr></table></section>`;
}

/** Satu form = 2 halaman A4 mendatar: Form Reviu (SLA) dan Form Persetujuan (harga). ttd = gambar data URL per kolom penandatangan. */
export function verifFormHtml(f: VerifForm, d: VerifData, ttd: Array<string | null> = []): string {
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>${h(f.judul)}</title><style>
@page { size: A4 landscape; margin: 14mm 14mm; }
body { font-family: Carlito, Calibri, Arial, sans-serif; font-size: 10.5pt; color: #000; margin: 0; }
.page { page-break-after: always; } .page:last-child { page-break-after: auto; }
.head { text-align: center; font-weight: bold; font-size: 9.5pt; line-height: 1.6; margin-top: 8mm; }
.para { text-align: center; margin: 4mm 10mm 7mm; }
table.grid { width: 100%; border-collapse: collapse; font-size: 9pt; }
.grid th, .grid td { border: 1px solid #000; padding: 1.5mm 2mm; } .grid th { font-weight: bold; }
.c { text-align: center; } .b { font-weight: bold; } .nw { white-space: nowrap; } table.grid { table-layout: fixed; }
.rp { text-align: right; white-space: nowrap; } .rp span { float: left; padding-right: 3mm; }
.sign { width: 100%; margin-top: 8mm; text-align: center; } .sign td { width: 33%; vertical-align: top; }
.jab { min-height: 10mm; padding: 0 12mm; } .ttd { height: 24mm; display: flex; align-items: center; justify-content: center; }
.ttd img { max-height: 22mm; max-width: 55mm; } .nip { font-size: 9pt; margin-top: 1mm; }
</style></head><body>${halaman(f, d, 'reviu', ttd)}${halaman(f, d, 'setuju', ttd)}</body></html>`;
}

/** Nama file: Form_Penerimaan_dan_Verifikasi_Penyedia_<judul>_<penyedia>_Periode_<periode>.pdf */
export const verifFileName = (f: VerifForm) =>
  `Form_Verifikasi_${`${f.judul} ${f.penyedia.replace(/\bPT\b\.?|\bTbk\b\.?/gi, ' ')} Periode ${f.periode}`.replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '')}.pdf`;
