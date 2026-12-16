import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { setPin } from '../electron/main/numbering/users';
import { sqliteStore, type PpkStore } from '../electron/main/ppk/store';
import { saveMaster } from '../electron/main/ppk/master';
import { dataImportTemplate, runDataImport } from '../electron/main/ppk/dataImport';
import { readXlsx, writeXlsx } from '../electron/main/numbering/xlsx';
import { IMPORT_SPECS, headerOf, parseDate, parseRupiah, readSheet } from '@shared/ppk/dataImport';
import type { ImportSheet } from '@shared/ppk/import';
import type { Actor } from '@shared/numbering';

const hdr = (sheet: string) => IMPORT_SPECS.find((s) => s.sheet === sheet)!.cols.map(headerOf);
/** Lembar sesuai template: baris diisi per judul kolom (tanpa tanda *). */
const sheet = (name: string, rows: Array<Record<string, string | number>>): ImportSheet => {
  const h = hdr(name);
  return { name, rows: [h, ...rows.map((r) => h.map((c) => r[c.replace(/ \*$/, '')] ?? null))] };
};

describe('pembaca template', () => {
  it('rupiah penuh dan tanggal', () => {
    expect(parseRupiah('Rp 1.250.000.000')).toBe(1_250_000_000);
    expect(parseRupiah('1.250.000,00')).toBe(1_250_000);
    expect(parseRupiah(1250.5)).toBeNaN();
    expect(parseRupiah('1,5 M')).toBeNaN();
    expect(parseRupiah('1.5')).toBeNaN(); // dulu terbaca Rp15
    expect(parseRupiah('1.2.3')).toBeNaN();
    expect(parseRupiah('1.250.000,50')).toBeNaN();
    expect(parseRupiah('  ')).toBeNull();
    expect(parseDate('31/12/2026')).toBe('2026-12-31');
    expect(parseDate('5 Januari 2026')).toBe('2026-01-05');
    expect(parseDate(46023)).toBe('2026-01-01');
    expect(parseDate('31/09/2026')).toBeUndefined();
  });

  it('galat per baris, kolom bebas urutan, baris kosong dilewati', () => {
    const spec = IMPORT_SPECS.find((s) => s.table === 'vendors')!;
    const r = readSheet({ name: 'Penyedia', rows: [['catatan'], ['NPWP', 'nama penyedia'], ['01.234', 'PT A'], [null, null], ['02', '']] }, spec);
    expect(r.rows).toEqual([{ row: 3, values: expect.objectContaining({ name: 'PT A', npwp: '01.234' }) }]);
    expect(r.issues).toEqual([expect.objectContaining({ row: 5, level: 'galat' })]);
  });
});

describe('impor template ke database', () => {
  let db: DB; let s: PpkStore; let admin: Actor; let fy: string; let prog: string;
  const n = (t: string) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
  beforeEach(async () => {
    db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); s = sqliteStore(db);
    admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
    setPin(db, admin, admin.id, '12345678');
    fy = (db.prepare('SELECT id FROM ppk_fiscal_years WHERE year = 2026').get() as { id: string }).id;
    prog = String((await saveMaster(s, admin, 'programs', { code: 'SATRIA', name: 'SATRIA-1', is_active: true })).id);
  });

  const book = () => [
    sheet('Kontrak', [
      { 'Nomor Kontrak': 'KTR-01', 'Tanggal Kontrak': '2026-01-02', 'Nama Penyedia': 'PT Satelit Nusantara', 'Uraian Pekerjaan': 'Sewa kapasitas', 'Nilai Kontrak': '1.200.000.000',
        Mulai: '1 Januari 2026', Selesai: '31/12/2026', 'Kode Kegiatan': '1234', 'Status (Draf/Aktif)': 'Aktif' },
      { 'Nomor Kontrak': 'KTR-02', 'Tanggal Kontrak': '2026-01-02', 'Nama Penyedia': 'PT Tidak Ada', 'Uraian Pekerjaan': 'x', 'Nilai Kontrak': 1, Mulai: '2026-01-01', Selesai: '2026-02-01', 'Kode Kegiatan': '1234' }]),
    sheet('Anggaran', [{ 'Kode MAK': '1234.ABC.001.525113', 'Detail Rincian Output': 'Sewa satelit', 'Kode Sumber Dana': 'BLU', 'Jenis (DIPA/Saldo Kas)': 'DIPA',
      'Pagu Awal': 5_000_000_000, 'Kode Kegiatan': '1234' }]),
    sheet('Penyedia', [{ 'Nama Penyedia': 'PT Satelit Nusantara', NPWP: '01.111.222.3-444.000' }]),
    sheet('Unit PPK', [{ Kode: 'PPK6', Nama: 'PPK 6' }]),
    sheet('Kegiatan', [{ 'Kode Program': 'satria', Kode: '1234', 'Nama kegiatan': 'Penyediaan Satelit' }]),
    sheet('Akun MAK', [{ 'Kode MAK': '1234.ABC.001. 525113', Uraian: 'Belanja sewa' }]),
    { name: 'Petunjuk', rows: [['abaikan']] }
  ];
  const run = (commit: boolean, b = book()) => runDataImport(s, admin, b, { fiscal_year_id: fy, program_id: prog, file_name: 'data.xlsx' }, commit);

  it('pratinjau tidak menulis apa pun; master diproses sebelum data yang merujuknya', async () => {
    const before = n('audit_log');
    const r = await run(false);
    expect(r.tables.map((t) => [t.sheet, t.added, t.skipped, t.failed])).toEqual([
      ['Unit PPK', 1, 0, 0], ['Kegiatan', 1, 0, 0], ['Akun MAK', 1, 0, 0], ['Penyedia', 1, 0, 0], ['Anggaran', 1, 0, 0], ['Kontrak', 1, 0, 1]]);
    expect(r.issues.find((i) => i.level === 'galat')?.message).toMatch(/PT Tidak Ada/);
    expect(r.ignored).toEqual([]);
    expect([n('ppk_contracts'), n('ppk_vendors'), n('ppk_budget_lines'), n('ppk_units'), n('audit_log')]).toEqual([0, 0, 0, 0, before]);
  });

  it('simpan lalu impor ulang: hanya menambah, yang sudah ada dilewati', async () => {
    await run(true);
    expect(db.prepare('SELECT contract_number, status, initial_value, start_date, end_date FROM ppk_contracts').all())
      .toEqual([{ contract_number: 'KTR-01', status: 'aktif', initial_value: 1_200_000_000, start_date: '2026-01-01', end_date: '2026-12-31' }]);
    expect(db.prepare('SELECT code FROM ppk_budget_accounts').all()).toEqual([{ code: '1234.ABC.001.525113' }]);
    const again = await run(true);
    expect(again.tables.map((t) => [t.sheet, t.added, t.skipped])).toEqual([
      ['Unit PPK', 0, 1], ['Kegiatan', 0, 1], ['Akun MAK', 0, 1], ['Penyedia', 0, 1], ['Anggaran', 0, 1], ['Kontrak', 0, 1]]);
    expect([n('ppk_contracts'), n('ppk_vendors'), n('ppk_budget_lines')]).toEqual([1, 1, 1]);
  });

  it('lembar SPT: tanggal cair terisi = sudah cair; nomor ST + pegawai yang sama dilewati', async () => {
    const spt = sheet('SPT', [
      { 'Nomor ST': 'ST-9/2026', 'Nama Pegawai': 'Budi', Kegiatan: 'Monitoring BTS', 'Tanggal Berangkat': '03/03/2026', 'Tanggal Kembali': '05/03/2026', 'Uang Harian': '1.290.000', 'Tanggal Cair': '2026-03-20' },
      { 'Nomor ST': 'ST-9/2026', 'Nama Pegawai': 'Ani', Kegiatan: 'Monitoring BTS', 'Tanggal Berangkat': '03/03/2026', 'Tanggal Kembali': '05/03/2026', Transport: 4850000 }]);
    const r = await run(true, [spt]);
    expect(r.tables).toEqual([expect.objectContaining({ sheet: 'SPT', added: 2, failed: 0 })]);
    expect(db.prepare('SELECT pegawai, uang_harian, uang_transport, tgl_cair FROM ppk_spt ORDER BY pegawai').all()).toEqual([
      { pegawai: 'Ani', uang_harian: 0, uang_transport: 4850000, tgl_cair: null }, { pegawai: 'Budi', uang_harian: 1290000, uang_transport: 0, tgl_cair: '2026-03-20' }]);
    expect((await run(true, [spt])).tables[0]).toMatchObject({ added: 0, skipped: 2 });
    // Kolom uang kosong semua → SBM 2026: rapat di Kota Bandung 3 hari = 1 hari harian + 2 hari uang rapat; Sudah Cair tanpa tanggal = tanggal impor.
    await run(true, [sheet('SPT', [{ 'Nomor ST': 'ST-10/2026', 'Nama Pegawai': 'Citra', Kegiatan: 'Rapat koordinasi', Lokasi: 'Kota Bandung', 'Tanggal Berangkat': '25/06/2026', 'Tanggal Kembali': '27/06/2026', 'Sudah Cair (Ya/Tidak)': 'Ya' }])]);
    expect(db.prepare("SELECT uang_harian, uang_rapat, uang_penginapan, uang_transport, uang_lain, tgl_cair IS NOT NULL cair FROM ppk_spt WHERE pegawai = 'Citra'").get())
      .toEqual({ uang_harian: 2 * 430000, uang_rapat: 130000, uang_penginapan: 0, uang_transport: 0, uang_lain: 2 * 250000 + 2 * 180000, cair: 1 });
  });

  it('template per modul: hanya lembar modul itu, dibaca ulang, dan dikenali', async () => {
    const back = readXlsx(writeXlsx(await dataImportTemplate(s, admin, 'kontrak')));
    expect(back.map((x) => x.name)).toEqual(['Petunjuk', 'Kontrak']);
    expect(back[1].rows[0]).toEqual(hdr('Kontrak'));
    await expect(run(false, back)).resolves.toMatchObject({ tables: [expect.objectContaining({ sheet: 'Kontrak', added: 0, failed: 0 })] });
    expect(readXlsx(writeXlsx(await dataImportTemplate(s, admin, 'spt'))).map((x) => x.name)).toEqual(['Petunjuk', 'SPT']);
  });

  it('impor per modul melewati lembar modul lain', async () => {
    const r = await runDataImport(s, admin, book(), { fiscal_year_id: fy, program_id: prog, file_name: 'data.xlsx', modul: 'penyedia' }, false);
    expect(r.tables.map((t) => t.sheet)).toEqual(['Penyedia']);
    expect(r.ignored).toContain('Kontrak');
  });
});
