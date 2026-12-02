import { docNumberKey } from './documents';
import { formatRupiah as rpFull } from './money';
import type { BillInput } from './bills';

/**
 * Baca paket tagihan penyedia (invoice, kwitansi, faktur, SPTJM, permohonan) dan berita acara BAKTI dari teks PDF,
 * tanpa AI/OCR (aturan CLAUDE.md). Hasil hanya mengisi formulir Tagihan yang wajib diverifikasi staf.
 * Satu PDF bisa berisi beberapa dokumen, jadi jenis dikenali per halaman dari judul di bagian atas halaman.
 */

export const PACKAGE_DOC_LABEL = {
  permohonan: 'Surat permohonan pembayaran', sptjm: 'SPTJM', invoice: 'Invoice', kwitansi: 'Kwitansi', faktur: 'Faktur pajak',
  ba_verifikasi: 'BA Verifikasi', ba_pphp: 'BA Pemeriksaan Hasil Pekerjaan', ba_sthp: 'BA Serah Terima', ba_pembayaran: 'BA Pembayaran',
  ringkasan: 'Ringkasan Kontrak'
} as const;
export type PackageDocKind = keyof typeof PACKAGE_DOC_LABEL;

/**
 * Dokumen wajib bawaan, dari paket IP HUB: berkas penyedia + berita acara pemeriksaan BAKTI.
 * BA Pembayaran dan Ringkasan Kontrak dibuat PPK sendiri, jadi tidak wajib ada di paket.
 * shortcut: daftar sama untuk semua kontrak, jadikan pengaturan per jenis kontrak bila contoh penyedia lain berbeda.
 */
export const REQUIRED_DOCS: readonly PackageDocKind[] = ['permohonan', 'sptjm', 'invoice', 'kwitansi', 'faktur', 'ba_verifikasi', 'ba_pphp', 'ba_sthp'];
export interface DocPresence { kind: PackageDocKind; label: string; required: boolean; present: boolean }

/** Daftar periksa kelengkapan: semua jenis dokumen, wajib atau tidak, ada atau belum. */
export function packageCompleteness(docs: Array<{ kind: PackageDocKind }>, required: readonly PackageDocKind[] = REQUIRED_DOCS): DocPresence[] {
  const have = new Set(docs.map((d) => d.kind));
  return (Object.keys(PACKAGE_DOC_LABEL) as PackageDocKind[])
    .map((kind) => ({ kind, label: PACKAGE_DOC_LABEL[kind], required: required.includes(kind), present: have.has(kind) }));
}

/** Urutan penting: halaman BA Pembayaran juga menyebut BA PPHP/STHP, jadi diuji lebih dulu. */
const TITLES: Array<[PackageDocKind, RegExp]> = [
  ['faktur', /Kode dan Nomor Seri Faktur Pajak/i],
  ['kwitansi', /KWITANSI|OFFICIAL RECEIPT/i],
  ['invoice', /Invoice No/i],
  ['sptjm', /TANGGUNG JAWAB MUTLAK/i],
  ['permohonan', /Perihal\s*:?\s*Permohonan Pembayaran/i],
  // Judul berita acara ditulis huruf besar; isi halaman lain menyebutnya huruf campuran ("Berdasarkan Berita Acara Verifikasi").
  ['ba_pembayaran', /BERITA ACARA\s+PEMBAYARAN/],
  ['ringkasan', /RINGKASAN KONTRAK/],
  ['ba_verifikasi', /BERITA ACARA\s+VERIFIKASI/],
  ['ba_sthp', /BERITA ACARA\s+SERAH TERIMA PEKERJAAN/],
  ['ba_pphp', /BERITA ACARA\s+PEMERIKSAAN HASIL PEKERJAAN/]
];
const HEAD_LINES = 15;

// Huruf Kiril yang mirip Latin muncul di teks PDF hasil pindai (mis. "PPК", "ВАКТI").
const HOMOGLYPH: Record<string, string> = {
  А: 'A', В: 'B', Е: 'E', К: 'K', М: 'M', Н: 'H', О: 'O', Р: 'P', С: 'C', Т: 'T', Х: 'X', І: 'I', Ѕ: 'S',
  а: 'a', е: 'e', о: 'o', р: 'p', с: 'c', у: 'y', х: 'x', і: 'i'
};
export const normalizeText = (s: string) => s.replace(/[А-яІіЅ]/g, (c) => HOMOGLYPH[c] ?? c);

export interface PackagePage { file: string; page: number; lines: string[] }

/** Potongan teks pdfjs satu halaman → baris (posisi y sama ±3 pt), kiri ke kanan. */
export function pageLines(boxes: Array<{ str: string; x: number; y: number }>): string[] {
  const rows: Array<{ y: number; items: typeof boxes }> = [];
  for (const b of [...boxes].sort((a, c) => a.y - c.y)) {
    const r = rows.find((x) => Math.abs(x.y - b.y) <= 3);
    if (r) r.items.push(b); else rows.push({ y: b.y, items: [b] });
  }
  return rows.map((r) => r.items.sort((a, c) => a.x - c.x).map((b) => b.str.trim()).join(' ').trim()).filter(Boolean);
}
export interface PackageDoc { kind: PackageDocKind; label: string; file: string; pages: number[] }
export type CheckStatus = 'ok' | 'beda' | 'kosong';
export interface PackageCheck { status: CheckStatus; label: string; detail: string }

/** Hasil baca murni (tanpa data aplikasi). Rekening/NPWP hanya untuk dicocokkan di server, tidak dikirim ke layar. */
export interface ParsedPackage {
  docs: PackageDoc[];
  bill_number: string | null; bill_date: string | null; service_month: string | null;
  /** Nilai tagihan termasuk PPN (invoice). */
  total: number | null;
  harga_jual: number | null; dpp: number | null; ppn: number | null;
  faktur_code: '02' | '04' | null; faktur_number: string | null; faktur_kode_transaksi: string | null; faktur_ref: string | null;
  contract_numbers: string[]; vendor_contract_numbers: string[];
  ba_pphp: { number: string; date: string | null } | null;
  ba_sthp: string | null; ba_verifikasi: string | null; ba_pembayaran: { number: string; date: string | null } | null;
  nilai_kontrak: number | null; sisa_kontrak_bap: number | null;
  /** Nilai tagihan yang disebut tiap dokumen, untuk cek silang. */
  totals: Array<{ source: string; amount: number }>;
  periods: string[];
  bank_account: string | null; npwp: string | null;
}

export interface BillPackageResult {
  docs: PackageDoc[];
  /** File yang tidak bisa dibaca (rusak, terkunci, atau hasil pindai tanpa teks). */
  unread: string[];
  /** Isian formulir Tagihan; staf memeriksa sebelum menyimpan. */
  values: Partial<BillInput>;
  contract_label: string | null;
  checks: PackageCheck[];
  completeness: DocPresence[];
}

const MONTHS = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];
const MONTH_RE = '(Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember)';
const pad = (n: number) => String(n).padStart(2, '0');

/** "22 Oktober 2026" → "2026-10-22". */
export function parseIndoDate(s: string): string | null {
  const m = new RegExp(`(\\d{1,2})\\s+${MONTH_RE}\\s+(\\d{4})`, 'i').exec(s);
  if (!m) return null;
  const d = Number(m[1]); const mo = MONTHS.indexOf(m[2].toLowerCase()) + 1;
  return d >= 1 && d <= 31 ? `${m[3]}-${pad(mo)}-${pad(d)}` : null;
}

/** "34.401.793.000,-", "30.992.606.306,00", "3.409.186.694.-", "30.992.606.306.00" → bilangan bulat rupiah; null bila bentuknya tidak wajar. */
export function parseRupiahText(s: string): number | null {
  const t = s.trim().replace(/[.,]-+$/, '').replace(/-+$/, '').replace(/[.,]\d{2}$/, '');
  if (!/^\d{1,3}([.,]\d{3})*$/.test(t)) return null;
  const n = Number(t.replace(/[.,]/g, ''));
  return Number.isSafeInteger(n) ? n : null;
}

const ROMAN: Record<string, number> = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10, XI: 11, XII: 12 };
/** Kunci pembanding nomor: tanpa spasi, huruf besar, bulan romawi (juga salah baca "VIl") jadi angka dua digit. */
export const numberKey = (n: string) => docNumberKey(normalizeText(n)).split('/')
  .map((seg) => { const r = seg.replace(/[L1]/g, 'I'); return /^[IVX]+$/.test(r) && ROMAN[r] ? pad(ROMAN[r]) : seg; }).join('/');

// Huruf kecil diizinkan karena salah baca pindai ("VIl" untuk VII).
const NUM = '[A-Z0-9][A-Za-z0-9.\\-]*(?:\\/[A-Za-z0-9][A-Za-z0-9.\\-]*)+';
const AMOUNT = '(\\d{1,3}(?:[.,]\\d{3})*(?:[.,]\\d{2}|[.,]-)?)';

/** Teks satu kelompok dokumen sebagai satu baris; nomor yang terpotong di akhir baris ("2104/BAST-SATRIA/INFRA/ BAKTI/...") disambung. */
const flat = (lines: string[]) => lines.join(' ').replace(/\s+/g, ' ').replace(/\s*\/\s*(?=[A-Z0-9])/g, '/')
  .replace(/([A-Z0-9])- (?=[A-Z0-9.-]+\/)/g, '$1-');

function first(text: string, re: RegExp): string | null { return re.exec(text)?.[1] ?? null; }
function amountAfter(text: string, label: string): number | null {
  const v = first(text, new RegExp(`${label}\\s*:?\\s*(?:Rp\\.?\\s*)?${AMOUNT}`, 'i'));
  return v ? parseRupiahText(v) : null;
}
/** Tanggal "(21-10-2026)" di kalimat pembuka berita acara. */
function baDate(text: string): string | null {
  const m = /\((\d{2})-(\d{2})-(\d{4})\)/.exec(text);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

export function parseBillPackage(pages: PackagePage[]): ParsedPackage {
  const docs: PackageDoc[] = [];
  const groups = new Map<PackageDocKind, string[]>();
  let prev = null as { file: string; kind: PackageDocKind } | null;
  for (const p of pages) {
    const lines = p.lines.map(normalizeText);
    const head = lines.slice(0, HEAD_LINES).join('\n');
    // Halaman lanjutan tanpa judul (lampiran, halaman tanda tangan) ikut dokumen sebelumnya di file yang sama.
    const kind: PackageDocKind | null = TITLES.find(([, re]) => re.test(head))?.[0] ?? (prev?.file === p.file ? prev.kind : null);
    if (!kind) { prev = null; continue; }
    const last = docs[docs.length - 1];
    if (last && last.kind === kind && last.file === p.file) last.pages.push(p.page);
    else docs.push({ kind, label: PACKAGE_DOC_LABEL[kind], file: p.file, pages: [p.page] });
    groups.set(kind, [...(groups.get(kind) ?? []), ...lines]);
    prev = { file: p.file, kind };
  }
  const g = (k: PackageDocKind) => flat(groups.get(k) ?? []);
  const inv = g('invoice'), kw = g('kwitansi'), fk = g('faktur'), sp = g('sptjm'), pm = g('permohonan');
  const ver = g('ba_verifikasi'), pphp = g('ba_pphp'), sthp = g('ba_sthp'), bap = g('ba_pembayaran'), rk = g('ringkasan');
  // Ringkasan Kontrak dilewati untuk nomor: tata letak kolomnya memotong nomor Surat Pesanan.
  const all = [inv, kw, fk, sp, pm, ver, pphp, sthp, bap].join(' ');

  const totals: ParsedPackage['totals'] = [];
  const add = (source: string, n: number | null) => { if (n !== null) totals.push({ source, amount: n }); };
  const total = amountAfter(inv, 'Amount Total');
  add('Invoice', total);
  add('Kwitansi', amountAfter(kw, 'Sejumlah'));
  add('SPTJM', amountAfter(sp, 'Nilai Tagihan'));
  add('Surat permohonan', amountAfter(pm, 'sebesar'));
  add('BA Verifikasi', amountAfter(ver, 'Total'));
  add('BA Pemeriksaan Hasil Pekerjaan', amountAfter(pphp, 'nilai sebesar'));
  add('BA Pembayaran', amountAfter(bap, 'Pembayaran saat ini'));

  const seri = first(fk, /Nomor Seri Faktur Pajak\s*:?\s*([\d.-]{13,25})/i)?.replace(/\D/g, '') ?? null;
  const kode = seri ? seri.slice(0, 2) : null;
  const pairs = [...all.matchAll(new RegExp(`(?:Surat Pesanan|Kontrak Pembelian)[^:;"()]{0,120}?(?:No\\.?|Nomor|nomor|NOMOR)\\s*:?\\s*(${NUM})(?:\\s+dan\\s+(${NUM}))?`, 'g'))];
  const uniq = (xs: string[]) => [...new Set(xs.map((x) => x.replace(/\.$/, '')))];
  const pphpNo = first(pphp, new RegExp(`NOMOR\\s*:\\s*(${NUM})`, 'i'));
  const bapNo = first(bap, new RegExp(`Nomor\\s*:\\s*(${NUM})`, 'i'));
  const periods = uniq([...all.matchAll(new RegExp(`PERIODE\\s*:?\\s*${MONTH_RE}\\s+(?:TAHUN\\s+)?(\\d{4})\\b`, 'gi'))]
    .map((m) => `${m[2]}-${pad(MONTHS.indexOf(m[1].toLowerCase()) + 1)}`));

  return {
    docs,
    bill_number: first(inv, /Invoice No\.?\s*:?\s*(\d{4,})/i),
    bill_date: parseIndoDate(inv.split(/Due Date/i)[0]),
    service_month: periods[0] ?? null,
    total,
    harga_jual: amountAfter(inv, 'Sub Tagihan/Amount') ?? amountAfter(fk, 'Harga Jual/Penggantian/Uang Muka/Termin'),
    dpp: amountAfter(inv, 'Dasar Pengenaan Pajak') ?? amountAfter(fk, 'Dasar Pengenaan Pajak'),
    ppn: amountAfter(inv, 'PPN \\d{1,2}%/VAT \\d{1,2}%') ?? amountAfter(fk, 'Jumlah PPN \\(Pajak Pertambahan Nilai\\)'),
    faktur_code: kode === '02' || kode === '04' ? kode : null,
    faktur_number: seri, faktur_kode_transaksi: kode,
    faktur_ref: first(fk, /Referensi\s*:?\s*(\d{4,})/i),
    contract_numbers: uniq(pairs.map((m) => m[1])),
    vendor_contract_numbers: uniq(pairs.map((m) => m[2]).filter((x) => !!x)),
    ba_pphp: pphpNo ? { number: pphpNo, date: baDate(pphp) } : null,
    ba_sthp: first(sthp, new RegExp(`NOMOR\\s*:\\s*(${NUM})`, 'i')),
    ba_verifikasi: first(ver, new RegExp(`NOMOR\\s*:\\s*(${NUM})`, 'i')),
    ba_pembayaran: bapNo ? { number: bapNo, date: baDate(bap) } : null,
    nilai_kontrak: amountAfter(bap, 'Nilai Kontrak') ?? amountAfter(rk, 'Nilai'),
    sisa_kontrak_bap: amountAfter(bap, 'Sisa Kontrak'),
    totals, periods,
    bank_account: first(inv + ' ' + kw, /Acc\.?\s*No\.?\s*:?\s*([\d][\d -]{5,})/i)?.replace(/\D/g, '') ?? null,
    npwp: first(inv, /NPWP\/PKP\s*:?\s*([\d][\d .-]{14,22})/i)?.replace(/\D/g, '') ?? null
  };
}

/** Cek silang isi paket sendiri (tanpa data aplikasi). */
export function packageChecks(p: ParsedPackage): PackageCheck[] {
  const out: PackageCheck[] = [];
  const c = (status: CheckStatus, label: string, detail: string) => out.push({ status, label, detail });
  const missing = packageCompleteness(p.docs).filter((d) => d.required && !d.present);
  c(missing.length ? 'beda' : 'ok', missing.length ? 'Dokumen belum lengkap' : 'Dokumen wajib lengkap',
    missing.length ? `Belum ada: ${missing.map((d) => d.label).join(', ')}.` : `${REQUIRED_DOCS.length} dokumen wajib ada.`);
  const amounts = uniqNum(p.totals.map((t) => t.amount));
  if (!p.totals.length) c('kosong', 'Nilai tagihan', 'Nilai tagihan tidak terbaca.');
  else if (amounts.length === 1) c('ok', 'Nilai tagihan sama di semua dokumen', `${rpFull(amounts[0])} (${p.totals.map((t) => t.source).join(', ')})`);
  else c('beda', 'Nilai tagihan berbeda antar dokumen', p.totals.map((t) => `${t.source} ${rpFull(t.amount)}`).join('; '));

  if (p.total !== null && p.harga_jual !== null && p.ppn !== null)
    c(p.harga_jual + p.ppn === p.total ? 'ok' : 'beda', 'Harga jual + PPN = nilai tagihan', `${rpFull(p.harga_jual)} + ${rpFull(p.ppn)} = ${rpFull(p.harga_jual + p.ppn)}`);
  if (p.dpp !== null && p.ppn !== null) {
    // PPN 12% × DPP nilai lain (11/12 × harga jual) atau PPN 11% × DPP; selisih pembulatan ≤ Rp1.
    const okRate = [11, 12].find((r) => Math.abs(p.dpp! * r / 100 - p.ppn!) <= 1);
    c(okRate ? 'ok' : 'beda', 'PPN sesuai DPP', okRate ? `${okRate}% × DPP ${rpFull(p.dpp)} = ${rpFull(p.ppn)}` : `PPN ${rpFull(p.ppn)} tidak sama dengan 11% atau 12% × DPP ${rpFull(p.dpp)}`);
  }
  if (p.faktur_number) {
    if (!p.faktur_code) c('beda', 'Kode faktur', `Kode transaksi ${p.faktur_kode_transaksi} bukan 02/04; pilih kode faktur manual.`);
    if (p.faktur_ref && p.bill_number) c(p.faktur_ref === p.bill_number ? 'ok' : 'beda', 'Referensi faktur = nomor invoice', `${p.faktur_ref} / ${p.bill_number}`);
  } else c('kosong', 'Faktur pajak', 'Nomor seri faktur tidak terbaca.');

  for (const [label, list] of [['Nomor Surat Pesanan/kontrak', p.contract_numbers], ['Nomor kontrak penyedia', p.vendor_contract_numbers]] as const) {
    // Satu ejaan per nomor: "07" dan "VII" dianggap sama.
    const byKey = [...new Map(list.map((n) => [numberKey(n), n])).values()];
    if (!list.length) c('kosong', label, 'Tidak terbaca.');
    else c(byKey.length === 1 ? 'ok' : 'beda', byKey.length === 1 ? `${label} sama di semua dokumen` : `${label} berbeda antar dokumen`, byKey.join('; '));
  }
  if (p.periods.length > 1) c('beda', 'Periode berbeda antar dokumen', p.periods.join(', '));
  return out;
}

const uniqNum = (xs: number[]) => [...new Set(xs)];

/** Awal dan akhir bulan layanan "2026-09" → ["2026-09-01", "2026-09-30"]. */
export function monthBounds(month: string): [string, string] {
  const [y, m] = month.split('-').map(Number);
  return [`${month}-01`, `${month}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`];
}
