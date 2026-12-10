import { randomBytes } from 'node:crypto';
import AdmZip from 'adm-zip';
import type { Actor } from '@shared/numbering';
import type { BillInput } from '@shared/ppk/bills';
import { formatRupiah } from '@shared/ppk/money';
import {
  monthBounds, numberKey, packageChecks, packageCompleteness, pageLines, pageRanges, parseBillPackage, REQUIRED_DOCS, SOURCE_FIELD_LABEL,
  type BillPackageResult, type PackageCheck, type PackagePage, type ScannedPages
} from '@shared/ppk/billPackage';
import type { PpkStore } from './store';
import { PpkError, requirePpk } from './access';
import { listContracts } from './contracts';
import { extractMetrics } from '../pdf-metrics';

export const MAX_PACKAGE = 50 * 1024 * 1024; // sama dengan batas unggah mode web
const MAX_PDFS = 40;
const MAX_UNZIPPED = 200 * 1024 * 1024; // cegah ZIP bom

function pdfsOf(filename: string, content: Buffer): Array<{ name: string; data: Buffer }> {
  if (content.subarray(0, 4).toString('latin1') === '%PDF') return [{ name: filename, data: content }];
  if (content.subarray(0, 2).toString('latin1') !== 'PK') throw new PpkError('INVALID', 'Pilih file ZIP paket tagihan atau PDF.');
  let entries;
  try { entries = new AdmZip(content).getEntries(); } catch { throw new PpkError('INVALID', 'File ZIP rusak atau tidak dapat dibuka.'); }
  const pdfs = entries.filter((e) => !e.isDirectory && /\.pdf$/i.test(e.entryName) && !/(^|\/)(__MACOSX\/|\._)/.test(e.entryName))
    .sort((a, b) => a.entryName.localeCompare(b.entryName));
  if (!pdfs.length) throw new PpkError('INVALID', 'Tidak ada PDF di dalam ZIP.');
  if (pdfs.length > MAX_PDFS) throw new PpkError('INVALID', `Paling banyak ${MAX_PDFS} PDF dalam satu paket.`);
  if (pdfs.reduce((a, e) => a + e.header.size, 0) > MAX_UNZIPPED) throw new PpkError('INVALID', 'Isi ZIP terlalu besar (maksimal 200 MB setelah dibuka).');
  return pdfs.map((e) => ({ name: e.entryName.split('/').pop()!, data: e.getData() }));
}

/**
 * PDF paket yang baru dibaca disimpan sementara di memori (bukan di database; file paket tidak disimpan, keputusan pemilik 2026-12-08)
 * agar staf bisa melihat halaman sumber dan meminta AI membaca halaman pindai tanpa mengunggah ulang.
 */
interface Cached { actor_id: string; fiscal_year_id: string; at: number; pdfs: Array<{ name: string; data: Buffer }>; pages: PackagePage[]; unread: string[]; ai: ScannedPages[] }
const CACHE = new Map<string, Cached>();
const TTL = 30 * 60_000;
const MAX_CACHED = 3;
function cached(token: string, actor: Actor): Cached {
  for (const [k, v] of CACHE) if (Date.now() - v.at > TTL) CACHE.delete(k);
  const c = CACHE.get(token);
  if (!c || c.actor_id !== actor.id) throw new PpkError('INVALID', 'Paket sudah kedaluwarsa (30 menit). Baca ulang paket tagihan.');
  return c;
}

const digits = (s: string) => s.replace(/\D/g, '').replace(/^0+/, ''); // NPWP 16 digit = "0" + NPWP 15 digit
/** Nama perusahaan tanpa "PT", "Tbk", "(Persero)", tanda baca dan spasi. */
const company = (s: string) => s.toUpperCase().replace(/\bPT\b\.?|\bTBK\b\.?|\(PERSERO\)|[^A-Z0-9]/g, '');

/** Kemajuan pembacaan paket per pengguna, ditanya halaman tiap detik agar staf melihat persentasenya. */
export interface ReadProgress { file: number; files: number; page: number; pages: number }
const PROGRESS = new Map<string, ReadProgress>();
export async function readProgress(s: PpkStore, actor: Actor): Promise<ReadProgress | null> {
  await requirePpk(s, actor, 'write');
  return PROGRESS.get(actor.id) ?? null;
}

/** Baca paket tagihan (ZIP berisi PDF, atau satu PDF) → isian Tagihan + cek silang. Tidak menyimpan apa pun ke database. */
export async function readBillPackage(s: PpkStore, actor: Actor, fiscalYearId: string, file: { filename: string; content: Buffer }): Promise<BillPackageResult> {
  await requirePpk(s, actor, 'write');
  if (file.content.length > MAX_PACKAGE) throw new PpkError('INVALID', 'Ukuran file maksimal 50 MB.');
  const pages: PackagePage[] = []; const unread: string[] = [];
  const pdfs = pdfsOf(file.filename, file.content);
  try {
    for (const [i, f] of pdfs.entries()) {
      PROGRESS.set(actor.id, { file: i + 1, files: pdfs.length, page: 0, pages: 0 });
      try {
        // Halaman tanpa teks (hasil pindai) tetap dikirim: parser melaporkannya dan mengenali berkasnya dari nama file.
        const metrics = await extractMetrics(new Uint8Array(f.data), (page, total) => PROGRESS.set(actor.id, { file: i + 1, files: pdfs.length, page, pages: total }));
        for (const p of metrics) pages.push({ file: f.name, page: p.page, lines: pageLines(p.text) });
      } catch { unread.push(`${f.name} (rusak atau terkunci)`); }
    }
  } finally { PROGRESS.delete(actor.id); }
  const token = randomBytes(16).toString('hex');
  CACHE.set(token, { actor_id: actor.id, fiscal_year_id: fiscalYearId, at: Date.now(), pdfs, pages, unread, ai: [] });
  while (CACHE.size > MAX_CACHED) CACHE.delete(CACHE.keys().next().value!);
  return analyze(s, actor, token, CACHE.get(token)!);
}

/** Isi satu PDF paket (base64) untuk pratinjau dan untuk dirender jadi gambar sebelum dibaca AI. */
export async function packagePdf(s: PpkStore, actor: Actor, token: string, file: string): Promise<{ data: string }> {
  await requirePpk(s, actor, 'write');
  const f = cached(token, actor).pdfs.find((x) => x.name === file);
  if (!f) throw new PpkError('INVALID', 'File tidak ada di paket ini.');
  return { data: f.data.toString('base64') };
}

export type Transcribe = (image: string) => Promise<string>;
export const MAX_AI_PAGES = 20;
/**
 * Halaman hasil pindai dibaca AI atas permintaan staf (keputusan pemilik 2026-12-08: beri tahu dulu, AI hanya bila staf memilih).
 * AI hanya menyalin teks halaman; pembacaan isian dan cek silang tetap aturan yang sama, dan hasilnya tetap draf yang wajib diverifikasi.
 */
export async function transcribePackagePages(s: PpkStore, actor: Actor, token: string, images: Array<{ file: string; page: number; image: string }>, transcribe: Transcribe): Promise<BillPackageResult> {
  await requirePpk(s, actor, 'write');
  const c = cached(token, actor);
  if (!images.length || images.length > MAX_AI_PAGES) throw new PpkError('INVALID', `Pilih 1–${MAX_AI_PAGES} halaman.`);
  for (const im of images) {
    const pg = c.pages.find((x) => x.file === im.file && x.page === im.page);
    if (!pg || pg.lines.some((l) => l.trim())) throw new PpkError('INVALID', `Halaman ${im.page} ${im.file} bukan halaman pindai paket ini.`);
  }
  for (const im of images) {
    const text = await transcribe(im.image);
    c.pages.find((x) => x.file === im.file && x.page === im.page)!.lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const done = c.ai.find((x) => x.file === im.file);
    if (done) done.pages = [...new Set([...done.pages, im.page])].sort((a, b) => a - b); else c.ai.push({ file: im.file, pages: [im.page] });
  }
  c.at = Date.now();
  return analyze(s, actor, token, c);
}

async function analyze(s: PpkStore, actor: Actor, token: string, cache: Cached): Promise<BillPackageResult> {
  const { pages, unread, fiscal_year_id: fiscalYearId } = cache;
  const p = parseBillPackage(pages);
  const checks = packageChecks(p);
  const c = (status: PackageCheck['status'], label: string, detail: string) => checks.push({ status, label, detail });

  const contracts = await listContracts(s, actor, { fiscal_year_id: fiscalYearId });
  const sp = new Set(p.contract_numbers.map(numberKey)); const vn = new Set(p.vendor_contract_numbers.map(numberKey));
  const contract = contracts.find((x) => sp.has(numberKey(x.contract_number)))
    ?? contracts.find((x) => x.vendor_contract_number && vn.has(numberKey(x.vendor_contract_number)));
  if (!contract) c('beda', 'Kontrak di aplikasi', 'Nomor kontrak dari paket tidak ditemukan di tahun anggaran ini; pilih kontrak manual.');
  else {
    c('ok', 'Kontrak di aplikasi', `${contract.contract_number} · ${contract.vendor_name}`);
    if (p.total !== null) c(p.total <= contract.sisa_kontrak ? 'ok' : 'beda', 'Nilai tagihan dan sisa kontrak',
      `Tagihan ${formatRupiah(p.total)}, sisa kontrak ${formatRupiah(contract.sisa_kontrak)}`);
    if (p.nilai_kontrak !== null) c(p.nilai_kontrak === contract.latest_value ? 'ok' : 'beda', 'Nilai kontrak (BA Pembayaran/Ringkasan) sama dengan aplikasi',
      `Dokumen ${formatRupiah(p.nilai_kontrak)}, aplikasi ${formatRupiah(contract.latest_value)}`);
    const dup = await s.get<{ bill_number: string; service_month: string }>(
      "SELECT bill_number, service_month FROM ppk_bills WHERE contract_id = ? AND status <> 'dibatalkan' AND (bill_number = ? OR service_month = ?) LIMIT 1",
      [contract.id, p.bill_number ?? '', p.service_month ?? '']);
    if (p.bap_pihak_kedua) {
      const same = company(p.bap_pihak_kedua) === company(contract.vendor_name);
      c(same ? 'ok' : 'beda', 'Nama PIHAK KEDUA di BA Pembayaran', same ? `${p.bap_pihak_kedua}, sama dengan penyedia kontrak.`
        : `BA Pembayaran menulis "${p.bap_pihak_kedua}", penyedia kontrak "${contract.vendor_name}".`);
    }
    c(dup ? 'beda' : 'ok', 'Tagihan ganda', dup ? `Sudah ada tagihan ${dup.bill_number} bulan ${dup.service_month} untuk kontrak ini.` : 'Belum ada tagihan dengan nomor atau bulan layanan ini.');
    if (p.bill_number) {
      const other = await s.get<{ contract_number: string }>(
        `SELECT c.contract_number FROM ppk_bills b JOIN ppk_contracts c ON c.id = b.contract_id
         WHERE c.vendor_id = ? AND b.contract_id <> ? AND b.bill_number = ? AND b.status <> 'dibatalkan' LIMIT 1`, [contract.vendor_id, contract.id, p.bill_number]);
      if (other) c('beda', 'Nomor invoice sudah dipakai di kontrak lain', `Invoice ${p.bill_number} penyedia ini sudah tercatat di kontrak ${other.contract_number}.`);
    }
    if (p.service_month) {
      const [from, to] = monthBounds(p.service_month);
      const inside = to >= contract.start_date && from <= contract.effective_end;
      c(inside ? 'ok' : 'beda', 'Bulan layanan dalam masa kontrak', `${p.service_month}; kontrak ${contract.start_date} s.d. ${contract.effective_end}.`);
      const plan = await s.get<{ planned_amount: number }>('SELECT planned_amount FROM ppk_contract_schedules WHERE contract_id = ? AND month = ?', [contract.id, p.service_month]);
      if (plan && p.total !== null) c(p.total <= plan.planned_amount ? 'ok' : 'beda', 'Nilai tagihan dan jadwal bulanan kontrak',
        `Tagihan ${formatRupiah(p.total)}, jadwal ${p.service_month} ${formatRupiah(plan.planned_amount)}`);
      const prev = await s.get<{ bill_number: string; service_month: string; amount: number; pass_through: number }>(
        `SELECT bill_number, service_month, amount, pass_through FROM ppk_bills WHERE contract_id = ? AND status <> 'dibatalkan' AND service_month < ?
         ORDER BY service_month DESC LIMIT 1`, [contract.id, p.service_month]);
      if (prev && p.total !== null) {
        const last = prev.amount + prev.pass_through; const diff = p.total - last;
        // Selisih kecil wajar (potongan SLA, prorata); ditandai agar staf melihat alasannya di BA Verifikasi.
        c(diff === 0 ? 'ok' : 'beda', 'Dibanding tagihan sebelumnya', diff === 0 ? `Sama dengan ${prev.bill_number} (${prev.service_month}).`
          : `${prev.bill_number} (${prev.service_month}) ${formatRupiah(last)}; selisih ${diff > 0 ? '+' : '−'}${formatRupiah(Math.abs(diff))}. Cek potongan SLA di BA Verifikasi.`);
      }
    }
    // Rekening dan NPWP hanya dicocokkan; angkanya tidak dikirim ke layar.
    const v = await s.get<{ npwp: string; account_number: string }>('SELECT npwp, account_number FROM ppk_vendors WHERE id = ?', [contract.vendor_id]);
    for (const [label, got, master] of [['Rekening', p.bank_account, v?.account_number ?? ''], ['NPWP', p.npwp, v?.npwp ?? '']] as const) {
      if (!got) c('kosong', label, `${label} tidak terbaca dari paket.`);
      else if (!digits(master)) c('kosong', label, `${label} belum diisi di master penyedia.`);
      else c(digits(got) === digits(master) ? 'ok' : 'beda', label, digits(got) === digits(master) ? `${label} sama dengan master penyedia.` : `${label} di paket berbeda dengan master penyedia.`);
    }
  }

  const values: Partial<BillInput> = {};
  if (contract) values.contract_id = contract.id;
  if (p.bill_number) values.bill_number = p.bill_number;
  if (p.bill_date) values.bill_date = p.bill_date;
  if (p.service_month) { values.service_month = p.service_month; [values.period_start, values.period_end] = monthBounds(p.service_month); }
  if (p.total !== null) { values.amount = p.total; values.pass_through = 0; }
  if (p.faktur_code) values.faktur_code = p.faktur_code;
  if (p.faktur_number) values.faktur_number = p.faktur_number;
  if (p.ba_pphp) { values.ba_number = p.ba_pphp.number; values.ba_date = p.ba_pphp.date; }
  const note = [
    p.spp_number && `SPP ${p.spp_number}`, p.ba_verifikasi && `BA Verifikasi ${p.ba_verifikasi}`, p.ba_sthp && `BA Serah Terima ${p.ba_sthp}`,
    p.ba_pembayaran && `BA Pembayaran ${p.ba_pembayaran.number}${p.ba_pembayaran.date ? ` (${p.ba_pembayaran.date})` : ''}`,
    p.harga_jual !== null && `faktur: harga jual ${formatRupiah(p.harga_jual)}`, p.dpp !== null && `DPP ${formatRupiah(p.dpp)}`, p.ppn !== null && `PPN ${formatRupiah(p.ppn)}`
  ].filter(Boolean).join('; ');
  const aiNote = cache.ai.length ? ` Teks halaman pindai dibaca AI: ${cache.ai.map((x) => `${x.file} hal. ${pageRanges(x.pages)}`).join('; ')}.` : '';
  if (note || aiNote) values.notes = `Dibaca dari paket tagihan.${note ? ` ${note}.` : ''}${aiNote}`.slice(0, 2000);
  const sources = (Object.entries(p.sources) as Array<[keyof typeof SOURCE_FIELD_LABEL, string]>).flatMap(([field, kind]) => {
    const d = p.docs.find((x) => x.kind === kind);
    return d ? [{ field, label: SOURCE_FIELD_LABEL[field], doc: d.label, file: d.file, pages: d.pages }] : [];
  });
  const files = cache.pdfs.map((f) => ({ name: f.name, pages: pages.filter((x) => x.file === f.name).length }));
  return { token, sources, ai_pages: cache.ai, docs: p.docs, files, unread, scanned: p.scanned, values, contract_label: contract ? `${contract.contract_number} · ${contract.vendor_name}` : null, checks,
    completeness: packageCompleteness(p.docs, REQUIRED_DOCS, p.scanned.length > 0) };
}
