import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { setPin } from '../electron/main/numbering/users';
import { sqliteStore, type PpkStore } from '../electron/main/ppk/store';
import { saveMaster } from '../electron/main/ppk/master';
import { runPpkImport } from '../electron/main/ppk/import';
import { ppkReport } from '../electron/main/ppk/reports';
import { payVerifiedBills } from '../electron/main/ppk/bills';
import { parseIdDate, parsePpkWorkbook, splitNumberDate, sppFromNotes } from '@shared/ppk/import';
import type { Actor } from '@shared/numbering';
import { DETAIL, H, MAK, detail, row, summary } from './fixtures/ppkSheets';

describe('parser spreadsheet PPK', () => {
  it('membaca tanggal Indonesia dan menjepit tanggal mustahil', () => {
    const clamped: string[] = [];
    expect(parseIdDate('5 Februari 2026')).toBe('2026-02-05');
    expect(parseIdDate('2026-03-07')).toBe('2026-03-07');
    expect(parseIdDate('31 September 2026', (_, f) => clamped.push(f))).toBe('2026-09-30');
    expect(clamped).toEqual(['2026-09-30']);
    expect(splitNumberDate('000403867 tanggal 06 Maret 2026')).toEqual({ number: '000403867', date: '2026-03-06' });
    expect(sppFromNotes('Impor rekap.xlsx · IP Transit baris 28 · periode SEPTEMBER · SPP 0304592/SPP/10/2026 tanggal 30 Oktober 2026')).toEqual({ number: '0304592/SPP/10/2026', date: '2026-10-30' });
    expect(sppFromNotes('Impor rekap.xlsx · SATRIA 1 baris 8 · periode JANUARI')).toBeNull();
  });

  it('memecah kelompok baris menjadi kontrak, addendum, dan tagihan', () => {
    const p = parsePpkWorkbook([summary, detail()], 2026);
    expect(p.sheets.map((s) => s.kind)).toEqual(['ringkasan', 'rincian']);
    expect(p.budgetLines.map((b) => [b.source, b.kind, b.amount])).toEqual([['RM', 'dipa', 2_000_000_000], ['BLU', 'dipa', 500_000_000], ['BLU', 'saldo_kas', 300_000_000]]);
    const [a, b] = p.chains;
    expect(a.contract).toEqual({ number: 'KTR-001', date: '2026-01-02', value: 1_200_000_000, start: '2026-01-01', end: '2026-03-31' });
    expect(a.addendums).toEqual([{ row: 6, number: 'KTR-001/PKS-2', value: 600_000_000, start: '2026-04-01', end: '2026-06-30' }]);
    expect(a.output_detail).toBe(DETAIL);
    expect(a.bills.map((x) => [x.service_month, x.amount, x.pass_through, x.complete])).toEqual([
      ['2026-01', 400_000_000, 0, true], ['2026-02', 800_000_000, 0, false], ['2026-04', 300_000_000, 0, true], ['2026-04', 0, 50_000_000, true]]);
    expect(a.bills[1]).toMatchObject({ period_start: '2026-02-01', period_end: '2026-03-31', bill_date: '2026-04-30' });
    expect(a.bills[3]).toMatchObject({ pass_row: true, faktur: null });
    expect(b.contract.start).toBe('2026-01-01');
    expect(p.issues.some((i) => i.level === 'peringatan' && /31 April/.test(i.message))).toBe(true);
  });

  it('kolom DENDA ganda memakai yang terakhir', () => {
    const sh = detail(); const hdr = [...H, 'DENDA', 'NILAI DITERIMA', 'DENDA'];
    sh.rows[2] = hdr;
    for (const r of sh.rows.slice(3)) r.push(1_200_000_000, 1, null);
    sh.rows[3][hdr.length - 1] = 5_000;
    const [a] = parsePpkWorkbook([summary, sh], 2026).chains;
    expect(a.bills.map((b) => b.deduction)).toEqual([5_000, 0, 0, 0]);
  });
});

describe('impor ke database', () => {
  let db: DB; let s: PpkStore; let admin: Actor; let fy: string; let prog: string;
  const n = (t: string) => (db.prepare(`SELECT COUNT(*) n FROM ${t}`).get() as { n: number }).n;
  beforeEach(async () => {
    db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); s = sqliteStore(db);
    admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
    setPin(db, admin, admin.id, '12345678');
    fy = (db.prepare('SELECT id FROM ppk_fiscal_years WHERE year = 2026').get() as { id: string }).id;
    prog = String((await saveMaster(s, admin, 'programs', { code: 'SATRIA', name: 'SATRIA-1', is_active: true })).id);
  });
  const run = (commit: boolean, sheets = [summary, detail()]) => runPpkImport(s, admin, sheets, { fiscal_year_id: fy, program_id: prog, file_name: 'rekap.xlsx' }, commit);

  it('pratinjau menghitung hasil tanpa menulis apa pun', async () => {
    const before = n('audit_log');
    const r = await run(false);
    expect(r.committed).toBe(false);
    expect(r.counts).toMatchObject({ budget_lines: 3, vendors: 2, contracts: 2, addendums: 1, bills_verified: 4, bills_draft: 1, bills_failed: 0, billed: 1_650_000_000 });
    expect([n('ppk_contracts'), n('ppk_bills'), n('ppk_budget_lines'), n('ppk_vendors'), n('audit_log')]).toEqual([0, 0, 0, 0, before]);
  });

  it('simpan mencatat kontrak, addendum, tagihan terverifikasi, dan pembagian dana', async () => {
    const r = await run(true);
    expect(r.counts).toMatchObject({ contracts: 2, bills_verified: 4, bills_draft: 1 });
    expect(db.prepare("SELECT status, COUNT(*) n FROM ppk_bills GROUP BY status ORDER BY status").all()).toEqual([{ status: 'diverifikasi', n: 4 }, { status: 'draft', n: 1 }]);
    expect(n('ppk_contract_addendums')).toBe(1);
    // Tagihan BLU masuk ke baris DIPA dulu, bukan saldo kas.
    expect(db.prepare(`SELECT bl.kind, f.amount FROM ppk_bill_funding f JOIN ppk_bills b ON b.id = f.bill_id JOIN ppk_budget_lines bl ON bl.id = f.budget_line_id
      JOIN ppk_contracts c ON c.id = b.contract_id WHERE c.contract_number = 'KTR-002'`).all()).toEqual([{ kind: 'dipa', amount: 100_000_000 }]);
    expect(n("audit_log WHERE action = 'ppk.import.excel'")).toBe(1);
  });

  it('impor ulang tidak menimpa atau menggandakan data', async () => {
    await run(true);
    const bills = n('ppk_bills');
    const r = await run(true);
    expect(r.counts).toMatchObject({ contracts: 0, contracts_existing: 2, budget_lines: 0, budget_lines_existing: 3, bills_verified: 0 });
    expect([n('ppk_bills'), n('ppk_vendors'), n('ppk_budget_lines')]).toEqual([bills, 2, 3]);
  });

  it('rekap baru: pagu direvisi naik/turun, tambahan "(DIPA 8)" dijumlah, sumber "PNBP Sektor" = PNBP, tagihan baru di kontrak lama ditambah', async () => {
    await run(true);
    const bills = n('ppk_bills');
    const sum2: typeof summary = { name: 'SUMMARY', rows: [
      ['UNIT', 'MATA ANGGARAN', 'MAK', 'DETAIL RKA-KL', 'PAGU AWAL (DIPA 8)', 'SALDO KAS TAHAP 1'],
      ['PPK 6', 'RM', MAK, DETAIL, 1_900_000_000, null],
      ['PPK 6', 'BLU', MAK, DETAIL, 500_000_000, null],
      ['PPK 6', 'BLU (DIPA 8)', MAK, DETAIL, 40_000_000, null],
      ['PPK 6', 'BLU (DIPA 8)', MAK, DETAIL, 60_000_000, null],
      ['PPK 6', 'BLU', MAK, DETAIL, null, 300_000_000],
      ['PPK 6', 'PNBP Sektor', MAK, DETAIL, 700_000_000, null],
      ['TOTAL']
    ] };
    const extra = row({ 'PERIODE TAGIHAN': 'JUNI', 'NILAI TAGIHAN': 70_000_000, 'NOMOR & TANGGAL INVOICE': 'INV-10 tanggal 1 Juli 2026', 'SUMBER DANA': 'PNBP Sektor', MAK });
    const sheet = detail(); sheet.rows.splice(7, 0, extra); // di bawah KTR-001 (masih ada sisa kontrak)
    const r = await run(true, [sum2, sheet]);
    expect(r.counts).toMatchObject({ budget_lines: 1, budget_lines_existing: 3, budget_lines_revised: 2, contracts: 0, contracts_existing: 2, bills_existing: 5, bills_failed: 0 });
    expect(n('ppk_bills')).toBe(bills + 1);
    const lines = (await ppkReport(s, admin, fy, '2026-06')).lines;
    expect(lines.map((l) => [l.source_code, l.kind, l.pagu]).sort()).toEqual([['BLU', 'dipa', 600_000_000], ['BLU', 'saldo_kas', 300_000_000], ['PNBP', 'dipa', 700_000_000], ['RM', 'dipa', 1_900_000_000]]);
    expect(lines.find((l) => l.source_code === 'PNBP')!.billed).toBe(70_000_000);
    expect((await run(true, [sum2, sheet])).counts).toMatchObject({ budget_lines: 0, budget_lines_revised: 0, bills_existing: 6, bills_verified: 0, bills_draft: 0 });
  });

  it('laporan prognosis dari data impor: aktual + sisa kontrak dibagi ke bulan tersisa', async () => {
    await run(true);
    const r = await ppkReport(s, admin, fy, '2026-03');
    // Belum ada pembayaran: semua tagihan = dalam proses. KTR-001 (PKS s.d. Juni) berlanjut Jul–Des dengan nilai April.
    expect(r.total).toMatchObject({ pagu: 2_800_000_000, paid: 0, proses: 1_650_000_000, estimate: 3_500_000_000, lanjutan: 2_100_000_000, prognosis: 5_150_000_000, akhir: -2_350_000_000 });
    expect(r.total.months.slice(0, 6).map((m) => m.paid + m.proses + m.estimate)).toEqual([400_000_000, 400_000_000, 400_000_000, 350_000_000, 450_000_000, 450_000_000]);
    expect(r.lanjutan.map((c) => [c.contract_number, c.last_billed, c.monthly, c.amount])).toEqual([['KTR-001', '2026-04', 350_000_000, 2_100_000_000]]);
    expect(r.bills).toMatchObject({ draft: 1, unpaid: 4 });
    await expect(ppkReport(s, admin, fy, '2025-12')).rejects.toThrow(/tahun 2026/);
  });

  it('catat dibayar massal: hanya tagihan terverifikasi tanpa pembayaran, tanpa SPP butuh referensi cadangan', async () => {
    await run(true);
    const pre = await payVerifiedBills(s, admin, fy, null, false);
    expect(pre.rows).toHaveLength(4);
    expect(n('ppk_payments')).toBe(0);
    const withSpp = pre.rows.filter((r) => r.from_spp).length;
    expect(pre.skipped).toBe(4 - withSpp);
    const done = await payVerifiedBills(s, admin, fy, { reference_number: 'FO-123', payment_date: '2026-06-30' }, true);
    expect([done.paid, done.skipped]).toEqual([4, 0]);
    const verified = done.rows.reduce((a, r) => a + r.amount, 0);
    const r = await ppkReport(s, admin, fy, '2026-03');
    expect([r.total.paid, r.total.paid + r.total.proses]).toEqual([verified, 1_650_000_000]);
    expect((await payVerifiedBills(s, admin, fy, null, true)).rows).toEqual([]);
  });

  it('catat dibayar massal: referensi + tanggal per tagihan menang atas cadangan', async () => {
    await run(true);
    const pre = await payVerifiedBills(s, admin, fy, null, false);
    const [a, b] = pre.rows.filter((r) => !r.from_spp);
    const per = { [a.bill_id]: { reference_number: 'SP2D-9', payment_date: '2026-09-15' }, [b.bill_id]: { reference_number: '', payment_date: '2026-09-16' } };
    const done = await payVerifiedBills(s, admin, fy, { reference_number: 'FO-1', payment_date: '2026-06-30' }, true, per);
    expect(done.rows.find((r) => r.bill_id === a.bill_id)).toMatchObject({ reference_number: 'SP2D-9', payment_date: '2026-09-15' });
    expect(done.rows.find((r) => r.bill_id === b.bill_id)).toMatchObject({ reference_number: 'Tanpa referensi', payment_date: '2026-09-16' });
  });

  it('tagihan yang gagal tidak membatalkan sisa impor', async () => {
    const bad = row({ 'PERIODE TAGIHAN': 'JUNI', 'NILAI TAGIHAN': 10_000_000, 'NOMOR & TANGGAL INVOICE': 'INV-X tanggal 1 Juli 2026', 'SUMBER DANA': 'PNBP', MAK });
    const r = await run(true, [summary, detail([bad])]);
    expect(r.counts).toMatchObject({ bills_failed: 1, bills_verified: 4, bills_draft: 1 });
    expect(r.issues.some((i) => i.level === 'galat' && /PNBP/.test(i.message))).toBe(true);
    expect(n('ppk_bills')).toBe(5);
  });
});

describe('savepoint PpkStore', () => {
  it('kegagalan transaksi dalam hanya membatalkan bagiannya', async () => {
    const db = openDatabase(':memory:'); const s = sqliteStore(db);
    db.exec('CREATE TABLE t (v INTEGER)');
    await s.tx(async (o) => {
      await o.run('INSERT INTO t VALUES (1)');
      await o.tx(async (i) => { await i.run('INSERT INTO t VALUES (2)'); throw new Error('x'); }).catch(() => {});
      await o.run('INSERT INTO t VALUES (3)');
    });
    expect(db.prepare('SELECT v FROM t ORDER BY v').all()).toEqual([{ v: 1 }, { v: 3 }]);
  });
});
