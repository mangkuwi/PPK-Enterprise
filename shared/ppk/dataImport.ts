/**
 * Impor data lewat template Excel: satu lembar per tabel (master, Penyedia, Anggaran, Kontrak). Murni: definisi kolom dan
 * pembacaan baris; penyimpanan di electron/main/ppk/dataImport.ts lewat fungsi domain yang sama dengan input manual.
 * Hanya menambah: baris yang sudah ada di database dilewati, tidak ditimpa.
 */
import { MASTERS, type MasterKey } from './master';
import { parseIdDate, type Cell, type ImportIssue, type ImportSheet } from './import';
import { parseRupiah as parseRupiahText } from './money';

export type ColType = 'text' | 'money' | 'int' | 'date' | 'bool';
export interface ImportCol { key: string; header: string; type: ColType; required?: boolean; width?: number }
export type DataTable = MasterKey | 'vendors' | 'budget' | 'contracts' | 'spt';
export interface ImportSpec { table: DataTable; sheet: string; cols: ImportCol[] }
export type RowValues = Record<string, string | number | boolean | null>;
export interface ParsedRow { row: number; values: RowValues }

const col = (key: string, header: string, type: ColType = 'text', required = false, width = 22): ImportCol => ({ key, header, type, required, width });

const masterSpecs: ImportSpec[] = (Object.keys(MASTERS) as MasterKey[]).map((k) => {
  const d = MASTERS[k];
  return {
    table: k, sheet: d.label.replace(/\s*\/\s*/g, ' '),
    cols: d.fields.map((f) => f.type === 'ref'
      ? col(f.key, `Kode ${MASTERS[f.ref as MasterKey].label}`, 'text', !!f.required)
      : col(f.key, f.label + (f.type === 'select' ? ` (${f.options!.join('/')})` : f.type === 'bool' ? ' (Ya/Tidak)' : ''),
        f.type === 'number' ? 'int' : f.type === 'date' ? 'date' : f.type === 'bool' ? 'bool' : 'text', !!f.required, f.key === 'name' ? 36 : 22))
  };
});

/** Urutan = urutan simpan: master dulu, lalu penyedia, anggaran, kontrak (agar baris di berkas yang sama bisa saling merujuk). */
export const IMPORT_SPECS: ImportSpec[] = [
  ...masterSpecs,
  { table: 'vendors', sheet: 'Penyedia', cols: [
    col('name', 'Nama Penyedia', 'text', true, 36), col('npwp', 'NPWP'), col('nib', 'NIB'), col('address', 'Alamat', 'text', false, 40), col('contact_person', 'Kontak'),
    col('email', 'Email'), col('phone', 'Telepon'), col('bank_name', 'Bank'), col('account_number', 'No. Rekening'), col('account_holder', 'Atas Nama'),
    col('service_category', 'Kode Kategori Layanan'), col('notes', 'Catatan', 'text', false, 30)] },
  { table: 'budget', sheet: 'Anggaran', cols: [
    col('mak', 'Kode MAK', 'text', true), col('output_detail', 'Detail Rincian Output', 'text', true, 40), col('funding_source', 'Kode Sumber Dana', 'text', true),
    col('kind', 'Jenis (DIPA/Saldo Kas)', 'text', true), col('amount', 'Pagu Awal', 'money', true), col('activity', 'Kode Kegiatan', 'text', true),
    col('program', 'Kode Program'), col('unit', 'Kode Unit PPK'), col('effective_date', 'Tanggal Berlaku', 'date'), col('source_document', 'Dokumen Sumber (No. DIPA)', 'text', false, 30),
    col('description', 'Uraian', 'text', false, 36)] },
  { table: 'contracts', sheet: 'Kontrak', cols: [
    col('contract_number', 'Nomor Kontrak', 'text', true, 30), col('contract_date', 'Tanggal Kontrak', 'date', true), col('vendor', 'Nama Penyedia', 'text', true, 36),
    col('description', 'Uraian Pekerjaan', 'text', true, 40), col('initial_value', 'Nilai Kontrak', 'money', true), col('start_date', 'Mulai', 'date', true), col('end_date', 'Selesai', 'date', true),
    col('activity', 'Kode Kegiatan', 'text', true), col('program', 'Kode Program'), col('unit', 'Kode Unit PPK'), col('service_package', 'Kode Paket Layanan'),
    col('contract_type', 'Jenis (Biasa/KPBU)'), col('vendor_contract_number', 'Nomor Kontrak Penyedia', 'text', false, 30), col('is_multi_year', 'Tahun Jamak (Ya/Tidak)', 'bool'),
    col('term_start', 'Masa Kontrak Mulai', 'date'), col('term_end', 'Masa Kontrak Selesai', 'date'), col('prior_year_paid', 'Dibayar Tahun Sebelumnya', 'money'),
    col('status', 'Status (Draf/Aktif)'), col('notes', 'Catatan', 'text', false, 30)] },
  // SPT perjalanan dinas: satu baris = satu pegawai pada satu surat tugas (mis. salinan daftar kegiatan SPEED BAKTI).
  { table: 'spt', sheet: 'SPT', cols: [
    col('nomor_st', 'Nomor ST', 'text', true, 30), col('pegawai', 'Nama Pegawai', 'text', true, 30), col('kegiatan', 'Kegiatan', 'text', true, 40),
    col('tgl_berangkat', 'Tanggal Berangkat', 'date', true), col('tgl_kembali', 'Tanggal Kembali', 'date', true), col('lokasi', 'Lokasi', 'text', false, 24),
    col('kode_kegiatan', 'Kode Kegiatan SPEED'), col('tanggal_st', 'Tanggal ST', 'date'), col('uang_harian', 'Uang Harian', 'money'), col('uang_rapat', 'Uang Rapat', 'money'), col('uang_penginapan', 'Penginapan', 'money'),
    col('uang_transport', 'Transport', 'money'), col('uang_lain', 'Taksi & Lain-lain', 'money'), col('provinsi', 'Provinsi Tujuan (untuk hitung otomatis)', 'text', false, 24),
    col('cair', 'Sudah Cair (Ya/Tidak)', 'bool'), col('tgl_cair', 'Tanggal Cair', 'date'), col('catatan', 'Catatan', 'text', false, 30)] }
];

const key = (s: string) => s.toLowerCase().replace(/\*/g, '').replace(/\s+/g, ' ').trim();
/** Header template: kolom wajib diberi tanda *. */
export const headerOf = (c: ImportCol) => (c.required ? `${c.header} *` : c.header);

/** Rupiah penuh: angka bulat, atau teks "Rp 1.250.000" / "1.250.000,00" (pembaca ketat yang sama dengan isian manual). */
export function parseRupiah(v: Cell): number | null {
  if (typeof v === 'number') return Number.isSafeInteger(v) ? v : NaN;
  const t = String(v ?? '').trim();
  if (!t) return null;
  try { return parseRupiahText(t); } catch { return NaN; }
}

/** Tanggal: ISO dari pembaca XLSX, serial Excel, "dd/mm/yyyy", atau "1 Januari 2026". */
export function parseDate(v: Cell): string | null | undefined {
  if (v === null || v === '') return null;
  if (typeof v === 'number') return v > 20000 && v < 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000).toISOString().slice(0, 10) : undefined;
  const t = String(v).trim();
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(t);
  const iso = dmy ? `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}` : t;
  let bad = false;
  const r = parseIdDate(iso, () => { bad = true; });
  return r && !bad ? r : undefined;
}

export function parseBool(v: Cell): boolean | null | undefined {
  const t = String(v ?? '').trim().toLowerCase();
  if (!t) return null;
  if (['ya', 'y', 'yes', 'true', '1', 'aktif'].includes(t)) return true;
  if (['tidak', 't', 'no', 'false', '0', 'nonaktif'].includes(t)) return false;
  return undefined;
}

const text = (v: Cell) => (typeof v === 'number' ? String(v) : String(v ?? '').replace(/\s+/g, ' ').trim());

/**
 * Baca satu lembar sesuai spesifikasi. Header dicari di 10 baris pertama dari nama kolom (tanda * dan huruf besar diabaikan),
 * jadi urutan kolom bebas. Baris kosong dilewati; galat tipe dilaporkan per baris dan barisnya tidak diimpor.
 */
export function readSheet(sh: ImportSheet, spec: ImportSpec): { rows: ParsedRow[]; issues: ImportIssue[] } {
  const issues: ImportIssue[] = [];
  const need = spec.cols.filter((c) => c.required).map((c) => key(c.header));
  let at = -1; let names: string[] = [];
  for (let r = 0; r < Math.min(sh.rows.length, 10); r++) {
    names = (sh.rows[r] ?? []).map((c) => key(text(c)));
    if (need.every((n) => names.includes(n))) { at = r; break; }
  }
  if (at < 0) {
    issues.push({ sheet: sh.name, row: 0, level: 'galat', message: `Kolom wajib tidak ditemukan (${spec.cols.filter((c) => c.required).map((c) => c.header).join(', ')}). Pakai template terbaru.` });
    return { rows: [], issues };
  }
  const idx = new Map(spec.cols.map((c) => [c.key, names.indexOf(key(c.header))]));
  const rows: ParsedRow[] = [];
  for (let r = at + 1; r < sh.rows.length; r++) {
    const raw = sh.rows[r] ?? [];
    if (raw.every((c) => text(c) === '')) continue;
    const values: RowValues = {}; const errs: string[] = [];
    for (const c of spec.cols) {
      const i = idx.get(c.key)!;
      const v = i < 0 ? null : raw[i] ?? null;
      let out: string | number | boolean | null | undefined;
      if (c.type === 'money' || c.type === 'int') { out = parseRupiah(v); if (Number.isNaN(out)) out = undefined; }
      else if (c.type === 'date') out = parseDate(v);
      else if (c.type === 'bool') out = parseBool(v);
      else out = text(v) || null;
      if (out === undefined) errs.push(`${c.header} "${text(v)}" tidak valid${c.type === 'money' ? ' (angka rupiah bulat)' : c.type === 'date' ? ' (tanggal)' : c.type === 'bool' ? ' (isi Ya/Tidak)' : ''}`);
      else if (out === null && c.required) errs.push(`${c.header} wajib diisi`);
      values[c.key] = out ?? null;
    }
    if (errs.length) issues.push({ sheet: sh.name, row: r + 1, level: 'galat', message: `${errs.join('; ')}. Baris dilewati.` });
    else rows.push({ row: r + 1, values });
  }
  return { rows, issues };
}

/** Impor dipisah per modul: tiap modul punya template dan lembar sendiri. */
export const IMPORT_MODUL = {
  kontrak: { label: 'Kontrak', tables: ['contracts'], codes: ['units', 'programs', 'activities', 'service_packages'] },
  anggaran: { label: 'Anggaran', tables: ['budget'], codes: ['units', 'programs', 'activities', 'funding_sources', 'budget_accounts'] },
  penyedia: { label: 'Penyedia', tables: ['vendors'], codes: ['service_categories'] },
  spt: { label: 'SPT Perjalanan Dinas', tables: ['spt'], codes: [] },
  master: { label: 'Data master', tables: Object.keys(MASTERS) as MasterKey[], codes: [] }
} as const satisfies Record<string, { label: string; tables: readonly DataTable[]; codes: readonly MasterKey[] }>;
export type ImportModul = keyof typeof IMPORT_MODUL;
export const specsOf = (m?: ImportModul) => (m ? IMPORT_SPECS.filter((sp) => (IMPORT_MODUL[m].tables as readonly DataTable[]).includes(sp.table)) : IMPORT_SPECS);

/** Lembar berkas → spesifikasi (nama lembar tidak peka huruf besar/kecil). Lembar lain (atau modul lain) dilewati. */
export function matchSheets(sheets: ImportSheet[], modul?: ImportModul): Array<{ sheet: ImportSheet; spec: ImportSpec }> {
  const byName = new Map(sheets.map((s) => [key(s.name), s]));
  return specsOf(modul).flatMap((spec) => { const s = byName.get(key(spec.sheet)); return s ? [{ sheet: s, spec }] : []; });
}

export interface DataImportTable { table: DataTable; sheet: string; added: number; skipped: number; failed: number }
export interface DataImportReport { committed: boolean; tables: DataImportTable[]; issues: ImportIssue[]; ignored: string[] }
