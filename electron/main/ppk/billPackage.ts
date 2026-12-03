import AdmZip from 'adm-zip';
import type { Actor } from '@shared/numbering';
import type { BillInput } from '@shared/ppk/bills';
import { formatRupiah } from '@shared/ppk/money';
import {
  monthBounds, numberKey, packageChecks, packageCompleteness, pageLines, parseBillPackage, REQUIRED_DOCS,
  type BillPackageResult, type PackageCheck, type PackagePage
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

const digits = (s: string) => s.replace(/\D/g, '').replace(/^0+/, ''); // NPWP 16 digit = "0" + NPWP 15 digit
/** Nama perusahaan tanpa "PT", "Tbk", "(Persero)", tanda baca dan spasi. */
const company = (s: string) => s.toUpperCase().replace(/\bPT\b\.?|\bTBK\b\.?|\(PERSERO\)|[^A-Z0-9]/g, '');

/** Baca paket tagihan (ZIP berisi PDF, atau satu PDF) → isian Tagihan + cek silang. Tidak menyimpan apa pun. */
export async function readBillPackage(s: PpkStore, actor: Actor, fiscalYearId: string, file: { filename: string; content: Buffer }): Promise<BillPackageResult> {
  await requirePpk(s, actor, 'write');
  if (file.content.length > MAX_PACKAGE) throw new PpkError('INVALID', 'Ukuran file maksimal 50 MB.');
  const pages: PackagePage[] = []; const unread: string[] = [];
  for (const f of pdfsOf(file.filename, file.content)) {
    try {
      // Halaman tanpa teks (hasil pindai) tetap dikirim: parser melaporkannya dan mengenali berkasnya dari nama file.
      for (const p of await extractMetrics(new Uint8Array(f.data))) pages.push({ file: f.name, page: p.page, lines: pageLines(p.text) });
    } catch { unread.push(`${f.name} (rusak atau terkunci)`); }
  }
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
  if (note) values.notes = `Dibaca dari paket tagihan. ${note}.`.slice(0, 2000);
  return { docs: p.docs, unread, scanned: p.scanned, values, contract_label: contract ? `${contract.contract_number} · ${contract.vendor_name}` : null, checks,
    completeness: packageCompleteness(p.docs, REQUIRED_DOCS, p.scanned.length > 0) };
}
