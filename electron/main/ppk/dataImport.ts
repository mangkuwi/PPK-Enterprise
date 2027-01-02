import type { Actor } from '@shared/numbering';
import { MASTERS, soleActiveUnit, type MasterKey, type MasterRow } from '@shared/ppk/master';
import { vendorNameKey } from '@shared/ppk/vendors';
import type { ImportIssue, ImportSheet } from '@shared/ppk/import';
import { IMPORT_MODUL, headerOf, matchSheets, specsOf, type ImportModul, readSheet, type DataImportReport, type DataImportTable, type RowValues } from '@shared/ppk/dataImport';
import type { Param, PpkStore } from './store';
import { PpkError, ppkAudit, requirePpk } from './access';
import { saveMaster } from './master';
import { createVendor } from './vendors';
import { strictYear } from '@shared/ppk/budget';
import { createBudgetLine } from './budget';
import { createContract, setContractStatus } from './contracts';
import { saveSpt, setSptCair } from './spt';
import { isDate } from './validate';
import { SPT_UANG, sptDays, type SptInput } from '@shared/ppk/spt';
import { hitungSbm, dasarSbm, PROVINSI, tebakJenis, tebakProvinsi } from '@shared/ppk/sbm';
import { jakartaToday } from '@shared/date';

export interface DataImportOptions { fiscal_year_id: string; program_id: string; file_name: string; modul?: ImportModul }
class DryRun extends Error {}
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));
const str = (v: RowValues[string]) => (v == null ? '' : String(v));

/**
 * Impor template data. Sama seperti impor rekap: setiap baris lewat fungsi domain (validasi + audit), commit=false
 * menjalankan semuanya lalu membatalkan, jadi pratinjau = hasil sebenarnya. Hanya menambah; data yang sudah ada dilewati.
 */
export async function runDataImport(s: PpkStore, actor: Actor, sheets: ImportSheet[], o: DataImportOptions, commit: boolean): Promise<DataImportReport> {
  await requirePpk(s, actor, 'master');
  const fy = await s.get<{ year: number }>('SELECT year FROM ppk_fiscal_years WHERE id = ?', [o.fiscal_year_id]);
  if (!fy) throw new PpkError('INVALID', 'Tahun anggaran tidak ditemukan.');
  const matched = matchSheets(sheets, o.modul);
  const known = new Set(matched.map((m) => m.sheet.name));
  const r: DataImportReport = { committed: commit, tables: [], issues: [], ignored: sheets.map((x) => x.name).filter((n) => !known.has(n) && !/^petunjuk/i.test(n)) };
  if (!matched.length) throw new PpkError('INVALID', `Tidak ada lembar yang dikenali. Nama lembar harus sama dengan template: ${specsOf(o.modul).map((x) => x.sheet).join(', ')}.`);
  const doc = `Impor ${o.file_name}`;

  try {
    await s.tx(async (t) => {
      const idBy = async (table: string, code: string, label: string, extra = '', params: Param[] = []) => {
        const row = await t.get<{ id: string }>(`SELECT id FROM ${table} WHERE upper(code) = upper(?)${extra}`, [code, ...params]);
        if (!row) throw new PpkError('INVALID', `${label} dengan kode "${code}" tidak ditemukan. Tambahkan di Pengaturan PPK atau di lembar ${label} pada berkas ini.`);
        return row.id;
      };
      const programId = async (v: RowValues) => (v.program ? idBy('ppk_programs', str(v.program), 'Program') : o.program_id);
      const unitId = async (v: RowValues) => {
        if (v.unit) return idBy('ppk_units', str(v.unit), 'Unit PPK');
        const u = soleActiveUnit(await t.all<MasterRow>('SELECT * FROM ppk_units'));
        if (!u) throw new PpkError('INVALID', 'Kode Unit PPK wajib diisi karena ada lebih dari satu unit aktif (atau belum ada unit).');
        return u.id;
      };

      for (const { sheet, spec } of matched) {
        const { rows, issues } = readSheet(sheet, spec);
        r.issues.push(...issues);
        const tab: DataImportTable = { table: spec.table, sheet: sheet.name, added: 0, skipped: 0, failed: issues.filter((i) => i.level === 'galat' && i.row > 0).length };
        r.tables.push(tab);
        for (const { row, values: v } of rows) {
          const note = (level: ImportIssue['level'], message: string) => r.issues.push({ sheet: sheet.name, row, level, message });
          try {
            await t.tx(async () => {
              if (spec.table in MASTERS) await saveMasterRow(t, actor, spec.table as MasterKey, v, idBy);
              else if (spec.table === 'vendors') {
                await createVendor(t, actor, { name: str(v.name), npwp: str(v.npwp), nib: str(v.nib), address: str(v.address), contact_person: str(v.contact_person),
                  email: str(v.email), phone: str(v.phone), bank_name: str(v.bank_name), account_number: str(v.account_number), account_holder: str(v.account_holder),
                  service_category_id: v.service_category ? await idBy('ppk_service_categories', str(v.service_category), 'Kategori Layanan') : null, notes: str(v.notes) });
              } else if (spec.table === 'budget') {
                const kind = /saldo/i.test(str(v.kind)) ? 'saldo_kas' : /dipa/i.test(str(v.kind)) ? 'dipa' : null;
                if (!kind) throw new PpkError('INVALID', `Jenis "${str(v.kind)}" tidak dikenal; isi DIPA atau Saldo Kas.`);
                const program_id = await programId(v);
                await createBudgetLine(t, actor, { fiscal_year_id: o.fiscal_year_id, unit_id: await unitId(v), program_id,
                  activity_id: await idBy('ppk_activities', str(v.activity), 'Kegiatan', ' AND program_id = ?', [program_id]),
                  budget_account_id: await idBy('ppk_budget_accounts', str(v.mak).replace(/\s/g, ''), 'Akun MAK'),
                  funding_source_id: await idBy('ppk_funding_sources', str(v.funding_source), 'Sumber Dana'), output_detail: str(v.output_detail), kind, description: str(v.description) },
                { amount: Number(v.amount), effective_date: str(v.effective_date) || `${fy.year}-01-01`, source_document: str(v.source_document) || `${doc} · ${sheet.name} baris ${row}`, notes: '' });
              } else if (spec.table === 'spt') {
                const base = { nomor_st: str(v.nomor_st), tanggal_st: (v.tanggal_st as string | null) ?? null, kode_kegiatan: str(v.kode_kegiatan),
                  kegiatan: str(v.kegiatan), lokasi: str(v.lokasi), tgl_berangkat: str(v.tgl_berangkat), tgl_kembali: str(v.tgl_kembali), pegawai: str(v.pegawai) };
                const uangKosong = SPT_UANG.every(([k]) => v[k] == null);
                const notes = [str(v.catatan)];
                let uang = Object.fromEntries(SPT_UANG.map(([k]) => [k, Number(v[k] ?? 0)])) as Pick<SptInput, (typeof SPT_UANG)[number][0]>;
                if (uangKosong) {
                  // Semua kolom uang kosong: isi otomatis dari SBM (staf bisa mengubahnya setelah impor).
                  const where = `${base.lokasi} ${base.kegiatan}`;
                  const prov = PROVINSI.find((p) => p.toLowerCase() === str(v.provinsi).toLowerCase()) ?? tebakProvinsi(`${str(v.provinsi)} ${where}`);
                  if (prov && isDate(base.tgl_berangkat) && isDate(base.tgl_kembali) && base.tgl_kembali >= base.tgl_berangkat) {
                    const { rincian: _r, hari_harian: _a, hari_khusus: _b, malam: _c, ...h } = hitungSbm({ provinsi: prov, hari: sptDays(base), jenis: tebakJenis(prov, base.kegiatan), hotel: 'e4', lokasi: where });
                    uang = h; notes.push(`Uang dihitung otomatis ${dasarSbm(base.tgl_berangkat)} (${prov})`);
                  } else note('info', `Provinsi tujuan tidak dikenali; uang dibiarkan 0 untuk ${base.pegawai}.`);
                }
                const cairTgl = str(v.tgl_cair) || (v.cair === true ? jakartaToday() : '');
                if (v.cair === true && !v.tgl_cair) notes.push('Tanggal cair tidak tercatat di rekap asal');
                const x = await saveSpt(t, actor, null, null, { ...base, ...uang, catatan: notes.filter(Boolean).join(' · ') });
                if (cairTgl) await setSptCair(t, actor, [x.id], cairTgl);
              } else {
                const type = str(v.contract_type);
                if (type && !/^(biasa|kpbu)$/i.test(type)) throw new PpkError('INVALID', `Jenis kontrak "${type}" tidak dikenal; isi Biasa atau KPBU.`);
                const status = str(v.status);
                if (status && !/^(draf|draft|aktif)$/i.test(status)) throw new PpkError('INVALID', `Status "${status}" tidak dikenal; isi Draf atau Aktif.`);
                const vendor = await t.get<{ id: string }>('SELECT id FROM ppk_vendors WHERE name_key = ?', [vendorNameKey(str(v.vendor))]);
                if (!vendor) throw new PpkError('INVALID', `Penyedia "${str(v.vendor)}" belum ada. Tambahkan di menu Penyedia atau di lembar Penyedia pada berkas ini.`);
                const program_id = await programId(v);
                const c = await createContract(t, actor, { fiscal_year_id: o.fiscal_year_id, unit_id: await unitId(v), vendor_id: vendor.id, program_id,
                  activity_id: await idBy('ppk_activities', str(v.activity), 'Kegiatan', ' AND program_id = ?', [program_id]),
                  service_package_id: v.service_package ? await idBy('ppk_service_packages', str(v.service_package), 'Paket Layanan') : null,
                  contract_type: /kpbu/i.test(type) ? 'kpbu' : 'biasa', contract_number: str(v.contract_number), vendor_contract_number: str(v.vendor_contract_number),
                  contract_date: str(v.contract_date), description: str(v.description), initial_value: Number(v.initial_value), start_date: str(v.start_date), end_date: str(v.end_date),
                  is_multi_year: v.is_multi_year === true, term_start: (v.term_start as string | null) ?? null, term_end: (v.term_end as string | null) ?? null,
                  prior_year_paid: Number(v.prior_year_paid ?? 0), notes: [str(v.notes), `${doc} · baris ${row}`].filter(Boolean).join(' · ') });
                if (/aktif/i.test(status)) {
                  if (strictYear(fy.year)) note('info', `Kontrak ${c.contract_number} disimpan sebagai draf. Pilih sumber pagu TA ${fy.year} di menu Kontrak untuk mengaktifkannya.`);
                  else await setContractStatus(t, actor, c.id, 'aktif', '');
                }
              }
            });
            tab.added++;
          } catch (e) {
            if (e instanceof PpkError && e.code === 'DUPLICATE') { tab.skipped++; note('info', `Sudah ada, dilewati (tidak ditimpa): ${e.message}`); }
            else { tab.failed++; note('galat', errText(e)); }
          }
        }
      }
      await ppkAudit(t, actor, 'import.data', 'ppk_import', o.file_name, { file: o.file_name, tables: r.tables });
      if (!commit) throw new DryRun();
    });
  } catch (e) { if (!(e instanceof DryRun)) throw e; }
  return r;
}

/** Baris master: rujukan (mis. Kode Program untuk Kegiatan) diganti id; pejabat tanpa kunci unik dicek manual agar impor ulang tidak menggandakan. */
async function saveMasterRow(t: PpkStore, actor: Actor, key: MasterKey, v: RowValues,
  idBy: (table: string, code: string, label: string) => Promise<string>) {
  const d = MASTERS[key];
  const raw: Record<string, Param | boolean> = {};
  for (const f of d.fields) {
    if (f.type === 'ref') { const ref = MASTERS[f.ref as MasterKey]; raw[f.key] = v[f.key] == null ? '' : await idBy(ref.table, str(v[f.key]), ref.label); }
    else if (f.type === 'bool') raw[f.key] = v[f.key] !== false;
    else raw[f.key] = v[f.key] ?? (f.type === 'number' ? null : '');
  }
  if (key === 'budget_accounts') raw.code = str(v.code).replace(/\s/g, '');
  if (key === 'officials' && await t.get('SELECT 1 FROM ppk_officials WHERE unit_id = ? AND name = ? AND start_date = ?', [str(raw.unit_id as string), str(raw.name as string), str(raw.start_date as string)]))
    throw new PpkError('DUPLICATE', `Pejabat ${str(v.name)} dengan tanggal mulai yang sama sudah ada.`);
  await saveMaster(t, actor, key, raw);
}

/** Template kosong satu modul: lembar Petunjuk (aturan + kode yang dirujuk modul itu) lalu lembar datanya. */
export async function dataImportTemplate(s: PpkStore, actor: Actor, modul: ImportModul) {
  await requirePpk(s, actor, 'read');
  const m = IMPORT_MODUL[modul];
  const codes: Array<Array<string | number | null>> = [];
  for (const k of m.codes as readonly MasterKey[]) {
    const rows = await s.all<{ code: string; name: string }>(`SELECT code, name FROM ${MASTERS[k].table} WHERE is_active = 1 ORDER BY code`);
    for (const x of rows) codes.push([MASTERS[k].label, x.code, x.name]);
  }
  const rules = [
    'Jangan ubah nama lembar dan judul kolom. Kolom bertanda * wajib diisi. Satu baris = satu data. Baris kosong dilewati.',
    'Rupiah ditulis penuh sebagai angka bulat, mis. 1250000000 atau 1.250.000.000 (tanpa singkatan Juta/M).',
    'Tanggal: format tanggal Excel, 31/12/2026, 2026-12-31, atau 31 Desember 2026.',
    'Hanya menambah: data yang sudah ada dilewati, tidak ditimpa. Selalu ada pratinjau sebelum disimpan.',
    ...(modul === 'kontrak' || modul === 'anggaran' ? [
      'Rujukan memakai KODE (lihat daftar di bawah). Kode Program kosong = program yang dipilih di halaman impor. Kode Unit PPK kosong = unit PPK aktif (bila hanya satu).'] : []),
    ...(modul === 'kontrak' ? ['Nama Penyedia harus persis sama dengan penyedia yang sudah ada (impor Penyedia dulu bila belum ada).'] : []),
    ...(modul === 'master' ? ['Isi lembar yang diperlukan saja; lembar kosong atau dihapus tidak diproses. Kode yang dirujuk lembar lain di berkas ini bisa langsung dipakai.'] : []),
    ...(modul === 'spt' ? ['Satu baris = satu pegawai pada satu surat tugas. Nomor ST + Nama Pegawai yang sudah ada dilewati. Kolom uang kosong semua = dihitung otomatis dari SBM tahun berangkat menurut Provinsi Tujuan (atau lokasi). Sudah Cair = Ya atau isi Tanggal Cair.'] : [])
  ];
  return [
    { name: 'Petunjuk', header: ['Petunjuk / Jenis', 'Kode', 'Nama'], widths: [70, 24, 50],
      rows: [...rules.map((x) => [x, null, null]), ...(codes.length ? [[null, null, null], ['KODE YANG SUDAH ADA', null, null], ...codes] : [])] },
    ...specsOf(modul).map((sp) => ({ name: sp.sheet, header: sp.cols.map(headerOf), rows: [],
      widths: sp.cols.map((c) => c.width ?? 22), money: sp.cols.flatMap((c, i) => (c.type === 'money' ? [i] : [])) }))
  ];
}
