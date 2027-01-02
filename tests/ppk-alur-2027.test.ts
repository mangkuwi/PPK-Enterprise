// Alur TA 2027: Pagu → Kontrak → Tagihan. Aturan disetujui pemilik 2027-01-01; TA 2026 tetap memakai aturan lama.
// Dengan PPK_TEST_PG seluruh alur dijalankan di PostgreSQL asli (data awal disalin dari SQLite).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { randomBytes } from 'node:crypto';
import type pg from 'pg';
import { copyIntoServer, createPool, installPgSchema, pgStore, sqliteSource } from '../electron/main/ppk/pg';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { setPin } from '../electron/main/numbering/users';
import { sqliteStore, type PpkStore } from '../electron/main/ppk/store';
import { saveMaster } from '../electron/main/ppk/master';
import { createVendor } from '../electron/main/ppk/vendors';
import { addBudgetRevision, createBudgetLine, fillPagu, getBudgetLine, listBudgetLines } from '../electron/main/ppk/budget';
import { addAddendum, createContract, getContract, listContracts, saveContractWithPagu, setAllocations, setContractStatus, setContractYear, setYearValues, updateContract, voidAddendum } from '../electron/main/ppk/contracts';
import { addPayment, getBill, listBills, listPayments, payVerifiedBills, saveBill, setBillStatus } from '../electron/main/ppk/bills';
import { ppkReport } from '../electron/main/ppk/reports';
import { sp2dReport } from '../electron/main/ppk/sp2d';
import { runPpkImport } from '../electron/main/ppk/import';
import { addContractRow, contractRows, unfilledLines } from '@shared/ppk/budget';
import { defaultCutoff } from '@shared/ppk/forecast';
import { pickYear } from '@shared/ppk/fiscalYear';
import { billMatrix } from '@shared/ppk/matrix';
import type { BillInput } from '@shared/ppk/bills';
import type { ContractInput } from '@shared/ppk/contracts';
import type { Actor } from '@shared/numbering';
import { detail, summary } from './fixtures/ppkSheets';

let db: DB; let s: PpkStore; let admin: Actor; let fy26: string; let fy27: string;
const PG = process.env.PPK_TEST_PG; const pools: Array<[pg.Pool, string]> = []; let root: pg.Pool | null = null;
const cfg = (database: string) => { const u = new URL(PG!); return { host: u.hostname, port: Number(u.port || 5432), user: decodeURIComponent(u.username), password: decodeURIComponent(u.password), database }; };
afterAll(async () => { for (const [p, n] of pools) { await p.end(); await root!.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`); } await root?.end(); });

let old: { rm: string; blu: string }; let base: ContractInput;

const kontrak = (o: Partial<ContractInput> = {}): ContractInput => ({ ...base, ...o });
const bill = (contract_id: string, line: string, amount: number, o: Partial<BillInput> = {}): BillInput => ({
  contract_id, bill_number: `INV-${amount}`, bill_date: '2027-02-05', received_date: null, service_month: '2027-01', period_start: null, period_end: null,
  amount, pass_through: 0, faktur_code: null, faktur_number: '', ppn: null, pph23: null, deduction: 0, deduction_reason: '', fx_rate: '', fx_amount: '',
  ba_number: '', ba_date: null, official_id: null, notes: '', funding: [{ budget_line_id: line, amount }], ...o });
/** Isi pagu TA 2027 dari susunan 2026: RM 1000, BLU 500. */
const isiPagu = async (rm = 1000, blu = 500) => {
  await fillPagu(s, admin, { fiscal_year_id: fy27, source_document: 'DIPA 2027', effective_date: '2027-01-04', rows: [{ from_line_id: old.rm, amount: rm }, { from_line_id: old.blu, amount: blu }] });
  const l = await listBudgetLines(s, admin, { fiscal_year_id: fy27 });
  return { rm: l.find((x) => x.source_code === 'RM')!.id, blu: l.find((x) => x.source_code === 'BLU')!.id };
};
const aktif = async (line: string, value: number, number = 'K27-1') =>
  (await saveContractWithPagu(s, admin, null, null, kontrak({ contract_number: number, initial_value: value }), { allocations: [{ budget_line_id: line, amount: value }], activate: true })).data;
const revisi = (line: string, amount: number) => addBudgetRevision(s, admin, line, { amount, effective_date: '2027-02-01', source_document: 'Revisi DIPA', notes: '' });

beforeEach(async () => {
  db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); s = sqliteStore(db);
  admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
  setPin(db, admin, admin.id, '12345678');
  const id = (sql: string) => (db.prepare(sql).get() as { id: string }).id;
  fy26 = id('SELECT id FROM ppk_fiscal_years WHERE year = 2026');
  fy27 = String((await saveMaster(s, admin, 'fiscal_years', { year: 2027, is_active: true })).id);
  const unit = await saveMaster(s, admin, 'units', { code: 'PPK', name: 'PPK', is_active: true });
  const prog = await saveMaster(s, admin, 'programs', { code: 'PRG', name: 'Program', is_active: true });
  const act = await saveMaster(s, admin, 'activities', { program_id: prog.id, code: 'K1', name: 'Layanan', is_active: true });
  const mak = await saveMaster(s, admin, 'budget_accounts', { code: '521111', name: 'Belanja', is_active: true });
  const vendor = await createVendor(s, admin, { name: 'PT Contoh', npwp: '', nib: '', address: '', contact_person: '', email: '', phone: '', bank_name: '', account_number: '', account_holder: '', service_category_id: null, notes: '' });
  const ref = { unit_id: String(unit.id), program_id: String(prog.id), activity_id: String(act.id) };
  const line = async (src: string) => (await createBudgetLine(s, admin, { ...ref, fiscal_year_id: fy26, budget_account_id: String(mak.id), output_detail: 'Layanan', kind: 'dipa', description: '',
    funding_source_id: id(`SELECT id FROM ppk_funding_sources WHERE code='${src}'`) }, { amount: 5000, effective_date: '2026-01-02', source_document: 'DIPA 2026', notes: '' })).id;
  old = { rm: await line('RM'), blu: await line('BLU') };
  base = { ...ref, fiscal_year_id: fy27, vendor_id: vendor.id, service_package_id: null, contract_type: 'biasa', contract_number: 'K27-1', vendor_contract_number: '', contract_date: '2027-01-05',
    description: 'Layanan', initial_value: 600, start_date: '2027-01-01', end_date: '2027-12-31', is_multi_year: false, term_start: null, term_end: null, prior_year_paid: 0, notes: '' };
  if (PG) {
    root ??= createPool(cfg(new URL(PG).pathname.slice(1) || 'postgres'));
    const name = `ppk_alur_${randomBytes(4).toString('hex')}`; await root.query(`CREATE DATABASE ${name}`);
    const pool = createPool(cfg(name)); pools.push([pool, name]);
    await installPgSchema(pool); await copyIntoServer(pool, sqliteSource(db)); s = pgStore(pool);
  }
}, 30_000);

describe('1. pagu', () => {
  it('susunan disalin dari 2026 tanpa nilai; baris 2026 tidak berubah; isi sebagian boleh', async () => {
    const prev = await listBudgetLines(s, admin, { fiscal_year_id: fy26 });
    expect(unfilledLines(prev, [])).toHaveLength(2);
    await fillPagu(s, admin, { fiscal_year_id: fy27, source_document: 'DIPA 2027', effective_date: '2027-01-04', rows: [{ from_line_id: old.rm, amount: 1000 }] });
    const now = await listBudgetLines(s, admin, { fiscal_year_id: fy27, include_inactive: true });
    expect(now.map((l) => [l.source_code, l.pagu_terakhir, l.mak, l.program_code])).toEqual([['RM', 1000, '521111', 'PRG']]);
    expect(unfilledLines(prev, now).map((l) => l.source_code)).toEqual(['BLU']);
    expect(await listBudgetLines(s, admin, { fiscal_year_id: fy26 })).toEqual(prev);
  });
  it('menolak tanpa dokumen, nilai 0, dan isi dua kali; gagal satu = tidak ada yang tersimpan', async () => {
    const r = (rows: Array<{ from_line_id: string; amount: number }>, doc = 'DIPA') => fillPagu(s, admin, { fiscal_year_id: fy27, source_document: doc, effective_date: '2027-01-04', rows });
    await expect(r([{ from_line_id: old.rm, amount: 1 }], ' ')).rejects.toThrow(/Dokumen sumber/);
    await expect(r([{ from_line_id: old.rm, amount: 10 }, { from_line_id: old.blu, amount: 0 }])).rejects.toThrow(/tidak boleh kurang dari 1/);
    expect(await listBudgetLines(s, admin, { fiscal_year_id: fy27 })).toHaveLength(0);
    await r([{ from_line_id: old.rm, amount: 10 }]);
    await expect(r([{ from_line_id: old.rm, amount: 10 }])).rejects.toThrow(/sudah ada/);
  });
});

describe('2. kontrak dari pagu', () => {
  it('aktif bila pagu cukup; pagu tersedia berkurang; pas habis tetap boleh', async () => {
    const l = await isiPagu();
    expect((await aktif(l.rm, 600)).status).toBe('aktif');
    expect((await getBudgetLine(s, admin, l.rm)).sisa).toBe(400);
    expect((await aktif(l.rm, 400, 'K27-2')).status).toBe('aktif');
    expect((await getBudgetLine(s, admin, l.rm)).sisa).toBe(0);
  });
  it('melebihi pagu: Simpan & aktifkan ditolak utuh, simpan draf boleh, aktif setelah revisi pagu', async () => {
    const l = await isiPagu();
    await aktif(l.rm, 600);
    const v = kontrak({ contract_number: 'K27-2', initial_value: 500 }); const allocations = [{ budget_line_id: l.rm, amount: 500 }];
    await expect(saveContractWithPagu(s, admin, null, null, v, { allocations, activate: true })).rejects.toThrow(/kurang Rp100/);
    expect(await listContracts(s, admin, { fiscal_year_id: fy27 })).toHaveLength(1);
    const d = await saveContractWithPagu(s, admin, null, null, v, { allocations, activate: false });
    expect(d.data.status).toBe('draft'); expect(d.warnings.join()).toMatch(/belum bisa diaktifkan/);
    // Draf belum memotong pagu untuk kontrak lain.
    expect((await getBudgetLine(s, admin, l.rm)).sisa).toBe(400);
    await expect(setContractStatus(s, admin, d.data.id, 'aktif', '')).rejects.toThrow(/ditahan sebagai draf/);
    await revisi(l.rm, 1100);
    expect((await setContractStatus(s, admin, d.data.id, 'aktif', '')).status).toBe('aktif');
  });
  it('tanpa pagu, pagu kurang dari nilai kontrak, atau baris TA lain: tidak bisa aktif', async () => {
    const l = await isiPagu();
    const c = await createContract(s, admin, kontrak());
    await expect(setContractStatus(s, admin, c.id, 'aktif', '')).rejects.toThrow(/Pilih sumber pagu/);
    await setAllocations(s, admin, c.id, [{ budget_line_id: l.rm, amount: 500 }]);
    await expect(setContractStatus(s, admin, c.id, 'aktif', '')).rejects.toThrow(/harus sama/);
    await expect(setAllocations(s, admin, c.id, [{ budget_line_id: old.rm, amount: 600 }])).rejects.toThrow(/bukan tahun anggaran/);
    await setAllocations(s, admin, c.id, [{ budget_line_id: l.rm, amount: 400 }, { budget_line_id: l.blu, amount: 200 }]);
    expect((await setContractStatus(s, admin, c.id, 'aktif', '')).allocated).toBe(600);
    await expect(setAllocations(s, admin, c.id, [{ budget_line_id: l.rm, amount: 400 }])).rejects.toThrow(/harus sama/);
  });
  it('kontrak aktif 2026 tidak bisa dipindah ke 2027 untuk melewati cek pagu', async () => {
    const c = await createContract(s, admin, kontrak({ fiscal_year_id: fy26, contract_number: 'K26' }));
    await setContractStatus(s, admin, c.id, 'aktif', '');
    await expect(updateContract(s, admin, c.id, 2, kontrak({ contract_number: 'K26' }))).rejects.toThrow(/Lanjutkan ke TA 2027/);
  });
  it('addendum tambah nilai memakai sisa pagu, ditolak bila kurang; addendum kurang melepas pagu', async () => {
    const l = await isiPagu(); const c = await aktif(l.rm, 600);
    const add = (n: string, value_change: number) => addAddendum(s, admin, c.id, { addendum_number: n, addendum_date: '2027-03-01', value_change, period_start: null, period_end: null, new_end_date: null, description: '' });
    expect((await add('A1', 300)).data).toMatchObject({ latest_value: 900, allocated: 900 });
    await expect(add('A2', 101)).rejects.toThrow(/kurang Rp1 /);
    expect((await getContract(s, admin, c.id)).contract.latest_value).toBe(900);
    await add('A3', -500);
    expect((await getBudgetLine(s, admin, l.rm)).sisa).toBe(600);
    const a1 = (await getContract(s, admin, c.id)).addendums.find((a) => a.addendum_number === 'A1')!;
    expect((await voidAddendum(s, admin, a1.id, 'salah')).data.allocated).toBe(100);
  });
  it('pagu direvisi turun di bawah komitmen: tercatat, baris minus, kontrak baru ditahan, porsi boleh dikurangi', async () => {
    const l = await isiPagu(); const c = await aktif(l.rm, 600);
    expect((await revisi(l.rm, 500)).warnings).toHaveLength(1);
    expect((await getBudgetLine(s, admin, l.rm)).sisa).toBe(-100);
    await expect(aktif(l.rm, 1, 'K27-2')).rejects.toThrow(/kurang/);
    expect((await setAllocations(s, admin, c.id, [{ budget_line_id: l.rm, amount: 500 }, { budget_line_id: l.blu, amount: 100 }])).warnings).toEqual([]);
  });
  it('kontrak tahun jamak baru: yang dicek pagu hanya nilai TA 2027', async () => {
    const l = await isiPagu();
    const v = kontrak({ initial_value: 3000, is_multi_year: true, term_start: '2027-01-01', term_end: '2029-12-31', end_date: '2029-12-31' });
    const c = (await saveContractWithPagu(s, admin, null, null, v, { allocations: [{ budget_line_id: l.rm, amount: 900 }], activate: true, year_amount: 900 })).data;
    expect(c).toMatchObject({ status: 'aktif', latest_value: 3000, ta_value: 900, sisa_kontrak: 900 });
    await expect(saveBill(s, admin, null, null, bill(c.id, l.rm, 901))).rejects.toThrow(/melebihi sisa kontrak/);
  });
  it('TA 2026 memakai aturan lama: aktif tanpa pagu, kelebihan pagu hanya peringatan', async () => {
    const c = await createContract(s, admin, kontrak({ fiscal_year_id: fy26, contract_number: 'K26', initial_value: 9000 }));
    expect((await setContractStatus(s, admin, c.id, 'aktif', '')).status).toBe('aktif');
    const r = await setAllocations(s, admin, c.id, [{ budget_line_id: old.rm, amount: 9000 }]);
    expect(r.warnings[0]).toMatch(/melebihi pagu terakhir/);
    expect((await saveBill(s, admin, null, null, bill(c.id, old.blu, 6000, { service_month: '2026-06', bill_date: '2026-07-01' }))).warnings[0]).toMatch(/melebihi pagu/);
  });
});

describe('3. tagihan dari kontrak', () => {
  it('sumber dana hanya dari pembebanan kontrak dan maksimal sisa porsinya', async () => {
    const l = await isiPagu(); const c = await aktif(l.rm, 600);
    await expect(saveBill(s, admin, null, null, bill(c.id, l.blu, 100))).rejects.toThrow(/bukan sumber pagu kontrak/);
    await expect(saveBill(s, admin, null, null, bill(c.id, old.rm, 100))).rejects.toThrow(/bukan tahun anggaran kontrak/);
    await setAllocations(s, admin, c.id, [{ budget_line_id: l.rm, amount: 400 }, { budget_line_id: l.blu, amount: 200 }]);
    await expect(saveBill(s, admin, null, null, bill(c.id, l.blu, 201))).rejects.toThrow(/sisa porsi kontrak Rp200/);
    const b = (await saveBill(s, admin, null, null, bill(c.id, l.blu, 200))).data;
    expect(b.year).toBe(2027);
    // Ubah draf: nilainya sendiri tidak dihitung dua kali.
    expect((await saveBill(s, admin, b.id, 1, bill(c.id, l.blu, 200))).data.total).toBe(200);
    await expect(setAllocations(s, admin, c.id, [{ budget_line_id: l.rm, amount: 600 }])).rejects.toThrow(/lebih kecil dari tagihannya/);
  });
  it('kontrak draf tidak bisa ditagih; tagihan melebihi pagu tertahan sebagai draf sampai pagu direvisi', async () => {
    const l = await isiPagu(); const c = await aktif(l.rm, 600);
    const d = (await saveContractWithPagu(s, admin, null, null, kontrak({ contract_number: 'D', initial_value: 10 }), { allocations: [{ budget_line_id: l.rm, amount: 10 }], activate: false })).data;
    await expect(saveBill(s, admin, null, null, bill(d.id, l.rm, 10))).rejects.toThrow(/Aktif atau Selesai/);
    await revisi(l.rm, 300);
    const r = await saveBill(s, admin, null, null, bill(c.id, l.rm, 400));
    expect(r.warnings.join()).toMatch(/belum bisa diverifikasi/);
    await expect(setBillStatus(s, admin, r.data.id, 'diverifikasi', '')).rejects.toThrow(/kurang Rp100/);
    await revisi(l.rm, 400);
    expect((await setBillStatus(s, admin, r.data.id, 'diverifikasi', '')).status).toBe('diverifikasi');
  });
});

describe('4. lanjutkan kontrak 2026 ke TA 2027', () => {
  let c26: string; let l: { rm: string; blu: string };
  const lanjut = (amount: number, end_date: string | null = '2030-12-31', line = l.rm) =>
    setContractYear(s, admin, c26, { fiscal_year_id: fy27, amount, end_date, allocations: [{ budget_line_id: line, amount }] });
  beforeEach(async () => {
    l = await isiPagu();
    c26 = (await createContract(s, admin, kontrak({ fiscal_year_id: fy26, contract_number: 'SATRIA', contract_type: 'kpbu', initial_value: 3000, contract_date: '2026-01-02', start_date: '2026-01-01', end_date: '2026-12-31' }))).id;
    await setContractStatus(s, admin, c26, 'aktif', '');
    await saveBill(s, admin, null, null, bill(c26, old.rm, 2500, { service_month: '2026-11', bill_date: '2026-12-01' }));
  });
  it('nilai, pagu, dan tagihan 2027 terpisah; angka 2026 tidak berubah', async () => {
    const before = (await listContracts(s, admin, { fiscal_year_id: fy26 }))[0]; const rep26 = await ppkReport(s, admin, fy26, '2026-12');
    expect(await listContracts(s, admin, { fiscal_year_id: fy27 })).toHaveLength(0);
    await lanjut(800);
    const k = (await listContracts(s, admin, { fiscal_year_id: fy27 }))[0];
    expect(k).toMatchObject({ contract_number: 'SATRIA', continued: true, year: 2026, ta_year: 2027, ta_value: 800, allocated: 800, billed: 0, sisa_kontrak: 800, effective_end: '2030-12-31' });
    const b = (await saveBill(s, admin, null, null, bill(c26, l.rm, 300))).data;
    await expect(saveBill(s, admin, null, null, bill(c26, l.rm, 501))).rejects.toThrow(/melebihi sisa kontrak Rp500/);
    // Tagihan TA 2026 tetap memakai sisa 2026 (500), tidak terpengaruh tagihan 2027.
    await saveBill(s, admin, null, null, bill(c26, old.rm, 500, { bill_number: 'DES', service_month: '2026-12', bill_date: '2026-12-31' }));
    expect((await listContracts(s, admin, { fiscal_year_id: fy26 }))[0]).toMatchObject({ ta_value: before.ta_value, billed: 3000, sisa_kontrak: 0, effective_end: before.effective_end });
    expect((await listBills(s, admin, { fiscal_year_id: fy27 })).map((x) => x.id)).toEqual([b.id]);
    expect((await listBills(s, admin, { fiscal_year_id: fy26 })).map((x) => x.year)).toEqual([2026, 2026]);
    expect(rep26.total.pagu).toBe((await ppkReport(s, admin, fy26, '2026-12')).total.pagu);
    expect((await getContract(s, admin, c26, fy27)).allocations).toHaveLength(1);
    expect((await getContract(s, admin, c26)).allocations).toHaveLength(0);
  });
  it('pagu kurang ditolak tanpa mengubah kontrak; nilai bisa diubah; tidak boleh di bawah tagihan', async () => {
    await expect(lanjut(1001)).rejects.toThrow(/kurang Rp1\./);
    expect((await getContract(s, admin, c26)).contract.is_multi_year).toBe(0);
    await lanjut(800); await saveBill(s, admin, null, null, bill(c26, l.rm, 300));
    expect((await lanjut(1000)).data.ta_value).toBe(1000);
    await expect(lanjut(299)).rejects.toThrow(/lebih kecil dari tagihannya/);
    await expect(setYearValues(s, admin, c26, [])).rejects.toThrow(/sudah ada tagihannya/);
  });
  it('nilai per tahun (AP SATRIA) menyesuaikan pembebanan; hapus tahun melepas pagu', async () => {
    await lanjut(800);
    await setYearValues(s, admin, c26, [{ year: 2027, amount: 950, max_ap_usd: '60.000.000', fx_estimate: '16.500' }]);
    expect((await getBudgetLine(s, admin, l.rm)).allocated).toBe(950);
    await expect(setYearValues(s, admin, c26, [{ year: 2027, amount: 1200 }])).rejects.toThrow(/kurang Rp200/);
    await lanjut(900);
    expect((await getContract(s, admin, c26)).year_values[0]).toMatchObject({ amount: 900, max_ap_usd: '60000000.00' });
    await setYearValues(s, admin, c26, []);
    expect((await getBudgetLine(s, admin, l.rm)).allocated).toBe(0);
    expect(await listContracts(s, admin, { fiscal_year_id: fy27 })).toHaveLength(0);
  });
  it('tunggakan Desember 2026 dari kontrak Selesai: tampil di Januari, pembayaran masuk TA 2027, tanpa estimasi lanjutan', async () => {
    await setContractStatus(s, admin, c26, 'selesai', '');
    await expect(lanjut(200)).rejects.toThrow(/hanya dapat dilanjutkan untuk tunggakan/);
    await lanjut(200, null);
    const r0 = await ppkReport(s, admin, fy27, '2027-01');
    expect(r0.total).toMatchObject({ estimate: 200, lanjutan: 0, per_bulan: 0 }); expect(r0.ending).toEqual([]); expect(r0.partial).toEqual([]);
    const b = (await saveBill(s, admin, null, null, bill(c26, l.rm, 200, { service_month: '2026-12' }))).data;
    await setBillStatus(s, admin, b.id, 'diverifikasi', '');
    await addPayment(s, admin, (await getBill(s, admin, b.id)).funding[0].id, { channel: 'SAKTI', reference_number: 'SP2D-1', payment_date: '2027-02-10', amount: 200, notes: '' });
    const r = await ppkReport(s, admin, fy27, '2027-02');
    expect(r.total.months[0]).toMatchObject({ month: '2027-01', paid: 200 }); expect(r.total).toMatchObject({ paid: 200, estimate: 0, prognosis: 200 });
    expect((await sp2dReport(s, admin, fy27)).rows).toHaveLength(1); expect((await sp2dReport(s, admin, fy26)).rows).toHaveLength(0);
    expect(await listPayments(s, admin, fy27)).toHaveLength(1); expect(await listPayments(s, admin, fy26)).toHaveLength(0);
    expect((await payVerifiedBills(s, admin, fy27, null, false)).rows).toHaveLength(0);
    const m = billMatrix(await listContracts(s, admin, { fiscal_year_id: fy27 }), await listBills(s, admin, { fiscal_year_id: fy27 }), 2027);
    expect(m[0]).toMatchObject({ latest_value: 200 }); expect(m[0].months[0]?.total).toBe(200);
  });
  it('kontrak berlanjut: tagihan Desember tidak dianggap pola bulanan 2027', async () => {
    await lanjut(800);
    await saveBill(s, admin, null, null, bill(c26, l.rm, 250, { service_month: '2026-12' }));
    const t = (await ppkReport(s, admin, fy27, '2027-01')).total;
    expect(t).toMatchObject({ proses: 250, estimate: 550, lanjutan: 0, prognosis: 800 });
  });
});

describe('5. impor Excel TA 2027', () => {
  it('kontrak masuk sebagai draf, tagihan menunggu sampai kontrak aktif; TA 2026 seperti biasa', async () => {
    const run = (fy: string) => runPpkImport(s, admin, [summary, detail()], { fiscal_year_id: fy, program_id: base.program_id, file_name: 'uji.xlsx' }, true);
    const r = await run(fy27);
    expect(r.counts.contracts).toBeGreaterThan(0); expect(r.counts.bills_verified + r.counts.bills_draft).toBe(0);
    expect((await listContracts(s, admin, { fiscal_year_id: fy27 })).every((c) => c.status === 'draft')).toBe(true);
    expect(r.issues.some((i) => /tagihan belum diimpor/.test(i.message))).toBe(true);
  });
});

describe('6. pilihan tahun dan pembagian pagu (murni)', () => {
  const years = [{ year: 2026, is_active: true }, { year: 2027, is_active: true }];
  it('membuka tahun berjalan; pilihan lama hanya berlaku di tahun kalender yang sama', () => {
    expect(pickYear(years, null, 2027)).toBe(2027);
    expect(pickYear(years, { year: 2026, in: 2027 }, 2027)).toBe(2026);
    expect(pickYear(years, { year: 2026, in: 2026 }, 2027)).toBe(2027);
    expect(pickYear([years[0]], null, 2027)).toBe(2026);
    expect(pickYear([...years, { year: 2028, is_active: true }], null, 2027)).toBe(2027);
    expect(pickYear([], null, 2027)).toBeNull();
  });
  it('bulan laporan awal: Januari di awal tahun, bulan lalu sesudahnya, Desember untuk TA lewat', () => {
    expect(['2027-01-02', '2027-03-31', '2028-01-01', '2026-12-31'].map((d) => defaultCutoff(2027, d))).toEqual(['2027-01', '2027-02', '2027-12', '2027-01']);
  });
  it('satu baris = seluruh nilai; baris kedua menerima sisanya', () => {
    const free = (id: string) => ({ a: 300, b: 1000 })[id] ?? 0;
    const one = addContractRow([], 'a', 500, free);
    expect(contractRows(one, 700)).toEqual([{ budget_line_id: 'a', amount: 700 }]);
    expect(addContractRow(one, 'b', 500, free)).toEqual([{ budget_line_id: 'a', amount: 300 }, { budget_line_id: 'b', amount: 200 }]);
  });
});
