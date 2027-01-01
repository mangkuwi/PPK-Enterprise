import { randomUUID } from 'node:crypto';
import type { Actor } from '@shared/numbering';
import { formatRupiah } from '@shared/ppk/money';
import { parseKursInput } from '@shared/jisdor';
import { parseUsdInput } from '@shared/ppk/apSatria';
import { budgetLabel, strictYear, type Warned } from '@shared/ppk/budget';
import { fundingOrder } from '@shared/ppk/bills';
import {
  CONTRACT_NEXT, CONTRACT_STATUS_LABEL, CONTRACT_TYPE_LABEL, type Addendum, type AddendumInput, type AllocationRow, type AllocationView,
  type Contract, type ContractDetail, type ContractFilter, type ContractInput, type ContractPaguInput, type ContractStatus, type ContractYearInput, type ScheduleRow, type YearValueRow
} from '@shared/ppk/contracts';
import type { PpkStore } from './store';
import { PpkError, ppkAudit, requirePpk } from './access';
import { constraintError, date, rupiah, text } from './validate';

const now = () => new Date().toISOString();
const VALID_ADD = 'a.voided_at IS NULL';

/**
 * Nilai kontrak terakhir, tanggal selesai efektif, pembebanan, dan jadwal dihitung dari riwayat, tidak disimpan.
 * ty = TA yang dilihat; pembebanan, tagihan, dan pembayaran hanya yang memakai baris anggaran TA itu.
 */
const IN_TA = 'EXISTS (SELECT 1 FROM ppk_bill_funding x JOIN ppk_budget_lines xl ON xl.id = x.budget_line_id WHERE x.bill_id = b.id AND xl.fiscal_year_id = ty.id)';
const select = (ta: '?' | 'c.fiscal_year_id') => `SELECT c.*, fy.year, ty.id AS ta_id, ty.year AS ta_year, yv.amount AS year_value, v.name AS vendor_name, p.code AS program_code, act.name AS activity_name, sp.code AS package_code, sp.name AS package_name,
  COALESCE((SELECT SUM(a.value_change) FROM ppk_contract_addendums a WHERE a.contract_id = c.id AND ${VALID_ADD}), 0) AS addendum_total,
  (SELECT COUNT(*) FROM ppk_contract_addendums a WHERE a.contract_id = c.id AND ${VALID_ADD}) AS addendum_count,
  COALESCE((SELECT a.new_end_date FROM ppk_contract_addendums a WHERE a.contract_id = c.id AND ${VALID_ADD} AND a.new_end_date IS NOT NULL
    ORDER BY a.addendum_date DESC, a.created_at DESC LIMIT 1), c.end_date) AS effective_end,
  COALESCE((SELECT SUM(fa.amount) FROM ppk_contract_funding_allocations fa JOIN ppk_budget_lines fl ON fl.id = fa.budget_line_id WHERE fa.contract_id = c.id AND fl.fiscal_year_id = ty.id), 0) AS allocated,
  COALESCE((SELECT SUM(cs.planned_amount) FROM ppk_contract_schedules cs WHERE cs.contract_id = c.id), 0) AS scheduled,
  COALESCE((SELECT SUM(b.amount + b.pass_through) FROM ppk_bills b WHERE b.contract_id = c.id AND b.status <> 'dibatalkan' AND ${IN_TA}), 0) AS billed,
  COALESCE((SELECT SUM(py.amount) FROM ppk_payments py JOIN ppk_bill_funding bf ON bf.id = py.bill_funding_id JOIN ppk_bills b ON b.id = bf.bill_id
    JOIN ppk_budget_lines pl ON pl.id = bf.budget_line_id WHERE b.contract_id = c.id AND py.voided_at IS NULL AND pl.fiscal_year_id = ty.id), 0) AS paid
  FROM ppk_contracts c
  JOIN ppk_fiscal_years fy ON fy.id = c.fiscal_year_id JOIN ppk_vendors v ON v.id = c.vendor_id
  JOIN ppk_programs p ON p.id = c.program_id JOIN ppk_activities act ON act.id = c.activity_id
  LEFT JOIN ppk_service_packages sp ON sp.id = c.service_package_id
  JOIN ppk_fiscal_years ty ON ty.id = ${ta} LEFT JOIN ppk_contract_year_values yv ON yv.contract_id = c.id AND yv.year = ty.year`;
const withLatest = (c: Contract): Contract => {
  const latest_value = c.initial_value + c.addendum_total;
  const continued = c.ta_year > c.year;
  // Kontrak lanjutan dan kontrak tahun jamak (aturan baru) memakai nilai TA; selain itu nilai kontrak terakhir.
  const ta_value = continued ? c.year_value ?? 0 : strictYear(c.ta_year) && c.is_multi_year && c.year_value != null ? c.year_value : latest_value;
  const effective_end = continued && c.is_multi_year && c.term_end && c.term_end > c.effective_end ? c.term_end : c.effective_end;
  return { ...c, latest_value, continued, ta_value, effective_end, sisa_kontrak: ta_value - c.billed };
};
/** Kontrak ikut TA bila itu TA asalnya, atau kontrak dilanjutkan ke TA itu (punya nilai TA sesudah TA asal). */
const MEMBER = '(ty.id = c.fiscal_year_id OR (ty.year > fy.year AND yv.contract_id IS NOT NULL))';

async function load(s: PpkStore, id: string, taId?: string): Promise<Contract> {
  const c = taId ? await s.get<Contract>(`${select('?')} WHERE c.id = ?`, [taId, id]) : await s.get<Contract>(`${select('c.fiscal_year_id')} WHERE c.id = ?`, [id]);
  if (!c) throw new PpkError('NOT_FOUND', 'Kontrak tidak ditemukan.');
  return withLatest(c);
}
/** Kontrak dilihat dari satu TA; null bila kontrak bukan bagian TA itu. Dipakai cek tagihan. */
export async function contractInYear(t: PpkStore, id: string, taId: string): Promise<Contract | null> {
  const c = await load(t, id, taId);
  return c.ta_id === c.fiscal_year_id || (c.continued && c.year_value != null) ? c : null;
}

export async function listContracts(s: PpkStore, actor: Actor, f: ContractFilter = {}): Promise<Contract[]> {
  await requirePpk(s, actor, 'read');
  const w: string[] = []; const p: string[] = [];
  if (f.fiscal_year_id) { p.push(f.fiscal_year_id); w.push(MEMBER); }
  if (f.status && f.status !== 'semua') { w.push('c.status = ?'); p.push(f.status); }
  if (f.vendor_id) { w.push('c.vendor_id = ?'); p.push(f.vendor_id); }
  if (f.search?.trim()) {
    const q = `%${f.search.trim().toLowerCase().replace(/[\\%_]/g, (x) => `\\${x}`)}%`;
    w.push(`(lower(c.contract_number) LIKE ? ESCAPE '\\' OR lower(c.description) LIKE ? ESCAPE '\\' OR lower(v.name) LIKE ? ESCAPE '\\'
      OR lower(c.notes) LIKE ? ESCAPE '\\' OR lower(COALESCE(sp.name, '')) LIKE ? ESCAPE '\\' OR lower(COALESCE(sp.code, '')) LIKE ? ESCAPE '\\')`); p.push(q, q, q, q, q, q);
  }
  // shortcut: daftar dibatasi 5000 kontrak per filter tanpa paging, tambah paging bila satu TA melebihi itu.
  return (await s.all<Contract>(`${select(f.fiscal_year_id ? '?' : 'c.fiscal_year_id')} ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY fy.year DESC, v.name, c.start_date LIMIT 5000`, p)).map(withLatest);
}

/** Rincian kontrak; taId = TA yang dilihat (bawaan: TA asal kontrak), menentukan nilai, pembebanan, dan tagihan yang ditampilkan. */
export async function getContract(s: PpkStore, actor: Actor, id: string, taId?: string): Promise<ContractDetail> {
  await requirePpk(s, actor, 'read');
  const contract = await load(s, id, taId);
  const addendums = await s.all<Addendum>('SELECT * FROM ppk_contract_addendums WHERE contract_id = ? ORDER BY addendum_date, created_at', [id]);
  const schedule = await s.all<ScheduleRow>('SELECT month, planned_amount FROM ppk_contract_schedules WHERE contract_id = ? ORDER BY month', [id]);
  const allocations = await s.all<AllocationView>(`SELECT fa.budget_line_id, fa.amount, ba.code AS mak, bl.output_detail, fs.code AS source_code, bl.kind,
    (SELECT bv.amount FROM ppk_budget_versions bv WHERE bv.budget_line_id = bl.id ORDER BY bv.version_no DESC LIMIT 1) AS pagu_terakhir,
    COALESCE((SELECT SUM(bf.amount) FROM ppk_bill_funding bf JOIN ppk_bills b ON b.id = bf.bill_id WHERE b.contract_id = fa.contract_id AND bf.budget_line_id = fa.budget_line_id AND b.status <> 'dibatalkan'), 0) AS billed
    FROM ppk_contract_funding_allocations fa JOIN ppk_budget_lines bl ON bl.id = fa.budget_line_id
    JOIN ppk_budget_accounts ba ON ba.id = bl.budget_account_id JOIN ppk_funding_sources fs ON fs.id = bl.funding_source_id
    WHERE fa.contract_id = ? AND bl.fiscal_year_id = ? ORDER BY ba.code, fs.code`, [id, contract.ta_id]);
  const year_values = await s.all<YearValueRow>('SELECT year, amount, max_ap_usd, max_ap_idr, bhp, fx_estimate FROM ppk_contract_year_values WHERE contract_id = ? ORDER BY year', [id]);
  return { contract, addendums, schedule, allocations, year_values };
}

function clean(i: ContractInput) {
  if (!(i.contract_type in CONTRACT_TYPE_LABEL)) throw new PpkError('INVALID', 'Jenis kontrak tidak dikenal.');
  const start = date(i.start_date, 'Tanggal mulai')!; const end = date(i.end_date, 'Tanggal selesai')!;
  if (end < start) throw new PpkError('INVALID', 'Tanggal selesai tidak boleh sebelum tanggal mulai.');
  const term_start = i.is_multi_year ? date(i.term_start, 'Awal masa kontrak') : null;
  const term_end = i.is_multi_year ? date(i.term_end, 'Akhir masa kontrak') : null;
  if (term_start && term_end && term_end < term_start) throw new PpkError('INVALID', 'Akhir masa kontrak tidak boleh sebelum awalnya.');
  return {
    fiscal_year_id: i.fiscal_year_id, unit_id: i.unit_id, vendor_id: i.vendor_id, program_id: i.program_id, activity_id: i.activity_id,
    service_package_id: i.service_package_id || null, contract_type: i.contract_type,
    contract_number: text(i.contract_number, 'Nomor kontrak', { required: true, max: 200 }), vendor_contract_number: text(i.vendor_contract_number, 'Nomor kontrak penyedia', { max: 200 }),
    contract_date: date(i.contract_date, 'Tanggal kontrak')!, description: text(i.description, 'Uraian pekerjaan', { required: true, max: 2000 }),
    initial_value: rupiah(i.initial_value, 'Nilai kontrak awal'), start_date: start, end_date: end,
    is_multi_year: i.is_multi_year ? 1 : 0, term_start, term_end, prior_year_paid: i.is_multi_year ? rupiah(i.prior_year_paid, 'Akumulasi pembayaran tahun lalu') : 0,
    notes: text(i.notes, 'Catatan', { max: 2000 })
  };
}
type Row = ReturnType<typeof clean>;
const COLS = ['fiscal_year_id', 'unit_id', 'vendor_id', 'program_id', 'activity_id', 'service_package_id', 'contract_type', 'contract_number', 'vendor_contract_number',
  'contract_date', 'description', 'initial_value', 'start_date', 'end_date', 'is_multi_year', 'term_start', 'term_end', 'prior_year_paid', 'notes'] as const;

async function checkRefs(t: PpkStore, r: Row, vendorWas?: string) {
  const act = await t.get<{ program_id: string }>('SELECT program_id FROM ppk_activities WHERE id = ?', [r.activity_id]);
  if (!act || act.program_id !== r.program_id) throw new PpkError('INVALID', 'Kegiatan tidak termasuk program yang dipilih.');
  const v = await t.get<{ status: string }>('SELECT status FROM ppk_vendors WHERE id = ?', [r.vendor_id]);
  if (!v) throw new PpkError('INVALID', 'Penyedia tidak ditemukan.');
  if (v.status !== 'aktif' && r.vendor_id !== vendorWas) throw new PpkError('INVALID', 'Penyedia tidak aktif. Aktifkan dulu di Database Penyedia.');
}

export async function createContract(s: PpkStore, actor: Actor, i: ContractInput): Promise<Contract> {
  const r = clean(i);
  const id = randomUUID();
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    await checkRefs(t, r);
    const ts = now();
    try {
      await t.run(`INSERT INTO ppk_contracts (id, ${COLS.join(', ')}, status, version, created_by, created_at, updated_by, updated_at)
        VALUES (?, ${COLS.map(() => '?').join(', ')}, 'draft', 1, ?, ?, ?, ?)`, [id, ...COLS.map((c) => r[c]), actor.name, ts, actor.name, ts]);
    } catch (e) { constraintError(e, 'Kontrak (nomor kontrak)'); }
    await ppkAudit(t, actor, 'contract.create', 'ppk_contracts', id, { after: r });
  });
  return load(s, id);
}

/** Nilai awal terkunci setelah kontrak aktif: perubahan nilai lewat addendum. Versi mencegah saling menimpa. */
export async function updateContract(s: PpkStore, actor: Actor, id: string, version: number, i: ContractInput): Promise<Contract> {
  const r = clean(i);
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    const before = await t.get<Record<string, unknown> & { status: ContractStatus; initial_value: number; vendor_id: string; fiscal_year_id: string }>('SELECT * FROM ppk_contracts WHERE id = ?', [id]);
    if (!before) throw new PpkError('NOT_FOUND', 'Kontrak tidak ditemukan.');
    if (before.status === 'selesai' || before.status === 'dibatalkan') throw new PpkError('INVALID', `Kontrak berstatus ${CONTRACT_STATUS_LABEL[before.status]} tidak dapat diubah.`);
    if (before.status !== 'draft' && r.initial_value !== before.initial_value) throw new PpkError('INVALID', 'Nilai awal kontrak aktif tidak dapat diubah. Catat perubahan nilai sebagai addendum.');
    if (r.fiscal_year_id !== before.fiscal_year_id && (await t.get(`SELECT 1 FROM ppk_contract_funding_allocations WHERE contract_id = ?
      UNION ALL SELECT 1 FROM ppk_bills WHERE contract_id = ?`, [id, id])))
      throw new PpkError('INVALID', 'Tahun anggaran tidak dapat diubah selama kontrak masih dibebankan ke anggaran atau punya tagihan.');
    if (r.fiscal_year_id !== before.fiscal_year_id && before.status !== 'draft') {
      const to = await t.get<{ year: number }>('SELECT year FROM ppk_fiscal_years WHERE id = ?', [r.fiscal_year_id]);
      if (to && strictYear(to.year)) throw new PpkError('INVALID', `Kontrak aktif tidak dapat dipindah ke TA ${to.year}. Gunakan "Lanjutkan ke TA ${to.year}" agar sumber pagunya dipilih.`);
    }
    await checkRefs(t, r, before.vendor_id);
    try {
      const res = await t.run(`UPDATE ppk_contracts SET ${COLS.map((c) => `${c} = ?`).join(', ')}, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?`,
        [...COLS.map((c) => r[c]), actor.name, now(), id, version]);
      if (!res.changes) throw new PpkError('CONFLICT', 'Kontrak sudah diubah pengguna lain. Muat ulang lalu ulangi.');
    } catch (e) { constraintError(e, 'Kontrak (nomor kontrak)'); }
    await ppkAudit(t, actor, 'contract.update', 'ppk_contracts', id, { before, after: r });
    await syncAllocations(t, actor, id, r.fiscal_year_id);
  });
  return load(s, id);
}

export async function setContractStatus(s: PpkStore, actor: Actor, id: string, status: ContractStatus, reason: string): Promise<Contract> {
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    const c = await t.get<{ status: ContractStatus }>('SELECT status FROM ppk_contracts WHERE id = ?', [id]);
    if (!c) throw new PpkError('NOT_FOUND', 'Kontrak tidak ditemukan.');
    if (!CONTRACT_NEXT[c.status].includes(status)) throw new PpkError('INVALID', `Status ${CONTRACT_STATUS_LABEL[c.status]} tidak dapat diubah menjadi ${CONTRACT_STATUS_LABEL[status] ?? status}.`);
    const why = text(reason, 'Alasan', { required: status === 'dibatalkan', max: 500 });
    if (status === 'dibatalkan' && (await t.get("SELECT 1 FROM ppk_bills WHERE contract_id = ? AND status <> 'dibatalkan'", [id])))
      throw new PpkError('INVALID', 'Kontrak masih punya tagihan. Batalkan tagihannya dulu.');
    if (status === 'aktif') await assertCovered(t, await load(t, id));
    await t.run('UPDATE ppk_contracts SET status = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?', [status, actor.name, now(), id]);
    await ppkAudit(t, actor, 'contract.status', 'ppk_contracts', id, { before: c.status, after: status, reason: why });
  });
  return load(s, id);
}

interface LineInfo { id: string; fiscal_year_id: string; year: number; is_active: number; mak: string; output_detail: string; source_code: string; kind: string; pagu: number; used: number }
/** Baris anggaran dengan pagu terakhir dan komitmen semua kontrak; mulai TA 2027 kontrak draf belum memotong pagu. */
async function lineInfo(t: PpkStore, id: string): Promise<LineInfo> {
  const l = await t.get<Omit<LineInfo, 'used'>>(`SELECT bl.id, bl.fiscal_year_id, fy.year, bl.is_active, ba.code AS mak, bl.output_detail, fs.code AS source_code, bl.kind,
      (SELECT bv.amount FROM ppk_budget_versions bv WHERE bv.budget_line_id = bl.id ORDER BY bv.version_no DESC LIMIT 1) AS pagu
     FROM ppk_budget_lines bl JOIN ppk_fiscal_years fy ON fy.id = bl.fiscal_year_id JOIN ppk_budget_accounts ba ON ba.id = bl.budget_account_id
     JOIN ppk_funding_sources fs ON fs.id = bl.funding_source_id WHERE bl.id = ?`, [id]);
  if (!l) throw new PpkError('INVALID', 'Baris anggaran tidak ditemukan.');
  const used = (await t.get<{ n: number }>(`SELECT COALESCE(SUM(fa.amount), 0) AS n FROM ppk_contract_funding_allocations fa JOIN ppk_contracts c ON c.id = fa.contract_id
    WHERE fa.budget_line_id = ? AND c.status <> 'dibatalkan'${strictYear(l.year) ? " AND c.status <> 'draft'" : ''}`, [id]))!.n;
  return { ...l, used: Number(used) };
}
const allocationsOf = (t: PpkStore, contractId: string, taId: string) => t.all<AllocationRow>(`SELECT fa.budget_line_id, fa.amount FROM ppk_contract_funding_allocations fa
  JOIN ppk_budget_lines bl ON bl.id = fa.budget_line_id WHERE fa.contract_id = ? AND bl.fiscal_year_id = ? ORDER BY fa.budget_line_id`, [contractId, taId]);
/** Tagihan (tidak dibatalkan) kontrak ini pada satu baris anggaran. */
const billedOn = async (t: PpkStore, contractId: string, lineId: string) => Number((await t.get<{ n: number }>(`SELECT COALESCE(SUM(bf.amount), 0) AS n FROM ppk_bill_funding bf
  JOIN ppk_bills b ON b.id = bf.bill_id WHERE b.contract_id = ? AND bf.budget_line_id = ? AND b.status <> 'dibatalkan'`, [contractId, lineId]))!.n);

/** Mulai TA 2027: kontrak hanya aktif bila seluruh nilai TA-nya dibebankan ke pagu yang tersedia. */
async function assertCovered(t: PpkStore, c: Contract) {
  if (!strictYear(c.ta_year)) return;
  const rows = await allocationsOf(t, c.id, c.ta_id);
  if (!rows.length) throw new PpkError('INVALID', `Pilih sumber pagu TA ${c.ta_year} dulu. Kontrak tetap tersimpan sebagai draf.`);
  const total = rows.reduce((a, r) => a + r.amount, 0);
  if (total !== c.ta_value) throw new PpkError('INVALID', `Nilai dari pagu ${formatRupiah(total)} harus sama dengan nilai kontrak TA ${c.ta_year} ${formatRupiah(c.ta_value)}.`);
  for (const r of rows) {
    const l = await lineInfo(t, r.budget_line_id);
    if (!l.is_active) throw new PpkError('INVALID', `Baris anggaran ${budgetLabel(l)} tidak aktif.`);
    // Kontrak yang sudah aktif sudah ikut dihitung di `used`; kontrak draf belum.
    const need = c.status === 'draft' ? l.used + r.amount : l.used;
    if (need > l.pagu) throw new PpkError('INVALID', `Pagu ${budgetLabel(l)} kurang ${formatRupiah(need - l.pagu)}. Kontrak ditahan sebagai draf sampai revisi pagu dicatat.`);
  }
}

/** Nilai TA berubah (addendum, nilai per tahun): pembebanan kontrak aktif disesuaikan agar tetap sama dengan nilai TA. Pagu kurang = ditolak. */
async function syncAllocations(t: PpkStore, actor: Actor, contractId: string, taId: string) {
  const c = await load(t, contractId, taId);
  if (!strictYear(c.ta_year) || c.status === 'draft' || c.status === 'dibatalkan') return;
  const before = await allocationsOf(t, contractId, taId);
  if (!before.length && c.continued) return;
  if (c.ta_value < c.billed) throw new PpkError('INVALID', `Nilai kontrak TA ${c.ta_year} tidak boleh lebih kecil dari tagihannya ${formatRupiah(c.billed)}.`);
  let delta = c.ta_value - before.reduce((a, r) => a + r.amount, 0);
  if (!delta) return;
  const rows = (await Promise.all(before.map(async (r) => ({ ...r, l: await lineInfo(t, r.budget_line_id) })))).sort((a, b) => fundingOrder(a.l, b.l));
  for (const r of delta > 0 ? rows : rows.reverse()) {
    const step = delta > 0 ? Math.min(delta, Math.max(0, r.l.pagu - r.l.used)) : -Math.min(-delta, r.amount - await billedOn(t, contractId, r.budget_line_id));
    r.amount += step; delta -= step;
  }
  if (delta) throw new PpkError('INVALID', `Pagu sumber kontrak ini kurang ${formatRupiah(Math.abs(delta))} untuk nilai baru. Catat revisi pagu, atau pindahkan sebagian pembebanan ke sumber pagu lain dulu.`);
  const after = rows.filter((r) => r.amount > 0).map(({ budget_line_id, amount }) => ({ budget_line_id, amount }));
  await replaceAllocations(t, actor, contractId, taId, after);
  await ppkAudit(t, actor, 'allocation.sync', 'ppk_contracts', contractId, { year: c.ta_year, before, after });
}

async function replaceAllocations(t: PpkStore, actor: Actor, contractId: string, taId: string, rows: AllocationRow[]) {
  await t.run('DELETE FROM ppk_contract_funding_allocations WHERE contract_id = ? AND budget_line_id IN (SELECT id FROM ppk_budget_lines WHERE fiscal_year_id = ?)', [contractId, taId]);
  const ts = now();
  for (const r of rows) await t.run('INSERT INTO ppk_contract_funding_allocations (id, contract_id, budget_line_id, amount, updated_by, updated_at) VALUES (?,?,?,?,?,?)',
    [randomUUID(), contractId, r.budget_line_id, r.amount, actor.name, ts]);
}

/** Nilai satu TA; parameter AP SATRIA yang sudah ada dipertahankan. */
async function putYearValue(t: PpkStore, actor: Actor, contractId: string, year: number, amount: number) {
  const r = await t.run('UPDATE ppk_contract_year_values SET amount = ?, updated_by = ?, updated_at = ? WHERE contract_id = ? AND year = ?', [amount, actor.name, now(), contractId, year]);
  if (!r.changes) await t.run('INSERT INTO ppk_contract_year_values (contract_id, year, amount, updated_by, updated_at) VALUES (?,?,?,?,?)', [contractId, year, amount, actor.name, now()]);
}

/** Alur TA 2027: simpan kontrak, sumber pagunya, dan (bila diminta) aktifkan. Satu transaksi: gagal di tengah = tidak ada yang berubah. */
export async function saveContractWithPagu(s: PpkStore, actor: Actor, id: string | null, version: number | null, i: ContractInput, p: ContractPaguInput): Promise<Warned<Contract>> {
  return s.tx(async (t) => {
    if (!p.allocations.length) throw new PpkError('INVALID', 'Pilih sumber pagu dulu.');
    const c = id ? await updateContract(t, actor, id, version ?? 0, i) : await createContract(t, actor, i);
    if (i.is_multi_year && p.year_amount != null) {
      await putYearValue(t, actor, c.id, c.year, rupiah(p.year_amount, `Nilai TA ${c.year}`));
      await ppkAudit(t, actor, 'contract.year_value', 'ppk_contracts', c.id, { before: c.year_value, after: p.year_amount, year: c.year });
    }
    const r = await setAllocations(t, actor, c.id, p.allocations);
    return p.activate && c.status === 'draft' ? { data: await setContractStatus(t, actor, c.id, 'aktif', ''), warnings: r.warnings } : r;
  });
}

/**
 * Lanjutkan kontrak ke TA berikutnya (SATRIA tahun jamak, atau tunggakan yang dibayar dari pagu TA baru): nomor kontrak tetap,
 * nilai, pagu, dan tagihan TA baru dihitung terpisah. Dipanggil lagi = ubah nilai/pagu TA itu. Data TA asal tidak berubah.
 */
export async function setContractYear(s: PpkStore, actor: Actor, contractId: string, i: ContractYearInput): Promise<Warned<Contract>> {
  const amount = rupiah(i.amount, 'Nilai kontrak TA', { min: 1 });
  const end = date(i.end_date, 'Akhir masa kontrak', false);
  return s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    const was = await load(t, contractId, i.fiscal_year_id);
    if (!was.continued || !strictYear(was.ta_year)) throw new PpkError('INVALID', 'Kontrak hanya dapat dilanjutkan ke tahun anggaran sesudah tahun asalnya.');
    if (was.status !== 'aktif' && was.status !== 'selesai') throw new PpkError('INVALID', 'Hanya kontrak berstatus Aktif atau Selesai yang dapat dilanjutkan.');
    if (end) {
      if (end < `${was.ta_year}-01-01`) throw new PpkError('INVALID', `Akhir masa kontrak harus di tahun ${was.ta_year} atau sesudahnya.`);
      if (was.status === 'selesai') throw new PpkError('INVALID', 'Kontrak yang sudah Selesai hanya dapat dilanjutkan untuk tunggakan.');
      await t.run('UPDATE ppk_contracts SET is_multi_year = 1, term_start = COALESCE(term_start, start_date), term_end = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?',
        [end, actor.name, now(), contractId]);
    }
    await putYearValue(t, actor, contractId, was.ta_year, amount);
    const before = await allocationsOf(t, contractId, was.ta_id);
    const r = await allocate(t, actor, await load(t, contractId, was.ta_id), i.allocations);
    await ppkAudit(t, actor, 'contract.continue', 'ppk_contracts', contractId, { year: was.ta_year, before: { amount: was.year_value, term_end: was.term_end, allocations: before },
      after: { amount, term_end: end ?? was.term_end, allocations: i.allocations } });
    return { data: await load(t, contractId, was.ta_id), warnings: r };
  });
}

async function writable(t: PpkStore, id: string) {
  const c = await t.get<{ status: ContractStatus }>('SELECT status FROM ppk_contracts WHERE id = ?', [id]);
  if (!c) throw new PpkError('NOT_FOUND', 'Kontrak tidak ditemukan.');
  if (c.status === 'dibatalkan' || c.status === 'selesai') throw new PpkError('INVALID', `Kontrak berstatus ${CONTRACT_STATUS_LABEL[c.status]} tidak dapat diubah.`);
}

export async function addAddendum(s: PpkStore, actor: Actor, contractId: string, i: AddendumInput): Promise<Warned<Contract>> {
  const r = {
    addendum_number: text(i.addendum_number, 'Nomor addendum', { required: true, max: 200 }), addendum_date: date(i.addendum_date, 'Tanggal addendum')!,
    value_change: rupiah(i.value_change, 'Perubahan nilai', { min: null }), period_start: date(i.period_start, 'Awal periode', false),
    period_end: date(i.period_end, 'Akhir periode', false), new_end_date: date(i.new_end_date, 'Tanggal selesai baru', false), description: text(i.description, 'Uraian', { max: 2000 })
  };
  if (r.period_start && r.period_end && r.period_end < r.period_start) throw new PpkError('INVALID', 'Akhir periode tidak boleh sebelum awal periode.');
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    await writable(t, contractId);
    const c = await load(t, contractId);
    if (c.latest_value + r.value_change < 0) throw new PpkError('INVALID', 'Nilai kontrak setelah addendum tidak boleh negatif.');
    if (c.latest_value + r.value_change < c.billed) throw new PpkError('INVALID', `Nilai kontrak setelah addendum lebih kecil dari total tagihan ${formatRupiah(c.billed)}.`);
    const id = randomUUID();
    try {
      await t.run(`INSERT INTO ppk_contract_addendums (id, contract_id, addendum_number, addendum_date, value_change, period_start, period_end, new_end_date, description, created_by, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`, [id, contractId, r.addendum_number, r.addendum_date, r.value_change, r.period_start, r.period_end, r.new_end_date, r.description, actor.name, now()]);
    } catch (e) { constraintError(e, 'Addendum (nomor addendum pada kontrak ini)'); }
    await ppkAudit(t, actor, 'addendum.create', 'ppk_contract_addendums', id, { contract_id: contractId, after: r, latest_value_before: c.latest_value });
    await syncAllocations(t, actor, contractId, c.fiscal_year_id);
  });
  return checked(s, actor, contractId);
}

export async function voidAddendum(s: PpkStore, actor: Actor, addendumId: string, reason: string): Promise<Warned<Contract>> {
  const why = text(reason, 'Alasan pembatalan', { required: true, max: 500 });
  let contractId = '';
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    const a = await t.get<Addendum>('SELECT * FROM ppk_contract_addendums WHERE id = ?', [addendumId]);
    if (!a) throw new PpkError('NOT_FOUND', 'Addendum tidak ditemukan.');
    if (a.voided_at) throw new PpkError('INVALID', 'Addendum sudah dibatalkan.');
    contractId = a.contract_id;
    await writable(t, contractId);
    const c = await load(t, contractId);
    if (c.latest_value - a.value_change < 0) throw new PpkError('INVALID', 'Membatalkan addendum ini membuat nilai kontrak negatif.');
    if (c.latest_value - a.value_change < c.billed) throw new PpkError('INVALID', `Membatalkan addendum ini membuat nilai kontrak lebih kecil dari total tagihan ${formatRupiah(c.billed)}.`);
    await t.run('UPDATE ppk_contract_addendums SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?', [now(), actor.name, why, addendumId]);
    await ppkAudit(t, actor, 'addendum.void', 'ppk_contract_addendums', addendumId, { contract_id: contractId, reason: why, value_change: a.value_change });
    await syncAllocations(t, actor, contractId, c.fiscal_year_id);
  });
  return checked(s, actor, contractId);
}

/** Peringatan (bukan penolakan) agar pengguna tahu bila jadwal atau pembebanan tidak lagi sama dengan nilai kontrak. */
async function checked(s: PpkStore, actor: Actor, id: string, extra: string[] = []): Promise<Warned<Contract>> {
  const c = (await getContract(s, actor, id)).contract;
  const w = [...extra];
  if (c.scheduled && c.scheduled !== c.latest_value) w.push(`Total jadwal ${formatRupiah(c.scheduled)} berbeda dari nilai kontrak terakhir ${formatRupiah(c.latest_value)}.`);
  if (c.allocated > c.ta_value) w.push(`Pembebanan anggaran ${formatRupiah(c.allocated)} melebihi nilai kontrak ${formatRupiah(c.ta_value)}.`);
  return { data: c, warnings: w };
}

export async function setSchedule(s: PpkStore, actor: Actor, contractId: string, rows: ScheduleRow[]): Promise<Warned<Contract>> {
  const seen = new Set<string>();
  const clean = rows.map((r) => {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(r.month)) throw new PpkError('INVALID', `Bulan "${r.month}" tidak valid (format YYYY-MM).`);
    if (seen.has(r.month)) throw new PpkError('INVALID', `Bulan ${r.month} tercantum dua kali.`);
    seen.add(r.month);
    return { month: r.month, planned_amount: rupiah(r.planned_amount, `Nilai bulan ${r.month}`) };
  });
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    await writable(t, contractId);
    const before = await t.all<ScheduleRow>('SELECT month, planned_amount FROM ppk_contract_schedules WHERE contract_id = ? ORDER BY month', [contractId]);
    await t.run('DELETE FROM ppk_contract_schedules WHERE contract_id = ?', [contractId]);
    const ts = now();
    for (const r of clean) await t.run('INSERT INTO ppk_contract_schedules (contract_id, month, planned_amount, updated_by, updated_at) VALUES (?,?,?,?,?)', [contractId, r.month, r.planned_amount, actor.name, ts]);
    await ppkAudit(t, actor, 'schedule.set', 'ppk_contracts', contractId, { before, after: clean });
  });
  return checked(s, actor, contractId);
}

/** Kontrak tahun jamak: nilai estimasi per tahun anggaran, dipakai prognosis tahun itu. Diganti utuh, tercatat di audit. */
export async function setYearValues(s: PpkStore, actor: Actor, contractId: string, rows: YearValueRow[]): Promise<Warned<Contract>> {
  const seen = new Set<number>();
  const clean = rows.map((r) => {
    if (!Number.isInteger(r.year) || r.year < 2000 || r.year > 2100) throw new PpkError('INVALID', `Tahun "${r.year}" tidak valid.`);
    if (seen.has(r.year)) throw new PpkError('INVALID', `Tahun ${r.year} tercantum dua kali.`);
    seen.add(r.year);
    const usd = r.max_ap_usd?.trim() ? parseUsdInput(r.max_ap_usd) : '';
    if (usd === null) throw new PpkError('INVALID', `MaxAP(USD) tahun ${r.year} tidak wajar. Contoh: 60.000.000`);
    const fx = r.fx_estimate?.trim() ? parseKursInput(r.fx_estimate) : '';
    if (fx === null) throw new PpkError('INVALID', `Kurs perkiraan tahun ${r.year} tidak wajar. Contoh: 18.404`);
    return { year: r.year, amount: rupiah(r.amount, `Nilai tahun ${r.year}`), max_ap_usd: usd, max_ap_idr: rupiah(r.max_ap_idr ?? 0, `MaxAP(IDR) tahun ${r.year}`),
      bhp: rupiah(r.bhp ?? 0, `BHP Frekuensi tahun ${r.year}`), fx_estimate: fx };
  });
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    await writable(t, contractId);
    const c = await load(t, contractId);
    if (clean.length && !c.is_multi_year) throw new PpkError('INVALID', 'Nilai per tahun hanya untuk kontrak tahun jamak. Tandai kontrak sebagai tahun jamak dulu.');
    const before = await t.all<YearValueRow>('SELECT year, amount, max_ap_usd, max_ap_idr, bhp, fx_estimate FROM ppk_contract_year_values WHERE contract_id = ? ORDER BY year', [contractId]);
    await t.run('DELETE FROM ppk_contract_year_values WHERE contract_id = ?', [contractId]);
    const ts = now();
    for (const r of clean) await t.run('INSERT INTO ppk_contract_year_values (contract_id, year, amount, max_ap_usd, max_ap_idr, bhp, fx_estimate, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
      [contractId, r.year, r.amount, r.max_ap_usd, r.max_ap_idr, r.bhp, r.fx_estimate, actor.name, ts]);
    await ppkAudit(t, actor, 'contract.year_values', 'ppk_contracts', contractId, { before, after: clean });
    // TA baru: pembebanan ikut nilai TA; TA lanjutan yang dihapus melepas pagunya (ditolak bila sudah ada tagihan).
    for (const fy of await t.all<{ id: string; year: number }>('SELECT id, year FROM ppk_fiscal_years ORDER BY year')) {
      if (!strictYear(fy.year) || fy.year < c.year) continue;
      if (fy.year === c.year || clean.some((r) => r.year === fy.year)) { await syncAllocations(t, actor, contractId, fy.id); continue; }
      if (!before.some((r) => r.year === fy.year)) continue;
      if ((await load(t, contractId, fy.id)).billed) throw new PpkError('INVALID', `Nilai TA ${fy.year} tidak dapat dihapus karena sudah ada tagihannya.`);
      await replaceAllocations(t, actor, contractId, fy.id, []);
    }
  });
  return checked(s, actor, contractId);
}

/**
 * Ganti seluruh pembebanan kontrak (TA asalnya) ke baris anggaran. Ditolak bila total melebihi nilai kontrak atau baris anggaran
 * beda tahun/nonaktif. TA 2026: pagu yang terlampaui hanya diperingatkan (keputusan PPK, jawaban no. 4).
 * Mulai TA 2027: kontrak aktif wajib tertutup penuh oleh pagu (keputusan pemilik 2027-01-01); kontrak draf cukup diperingatkan.
 */
// shortcut: jadwal dan pembebanan diganti utuh tanpa kunci versi (simpan terakhir menang, tercatat di audit); tambah versi bila multiuser PostgreSQL.
export async function setAllocations(s: PpkStore, actor: Actor, contractId: string, rows: AllocationRow[]): Promise<Warned<Contract>> {
  let warnings: string[] = [];
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    await writable(t, contractId);
    const c = await load(t, contractId);
    const before = await allocationsOf(t, contractId, c.ta_id);
    warnings = await allocate(t, actor, c, rows);
    await ppkAudit(t, actor, 'allocation.set', 'ppk_contracts', contractId, { before, after: rows });
  });
  return checked(s, actor, contractId, warnings);
}

/** Validasi dan ganti pembebanan kontrak untuk TA c.ta_id; mengembalikan peringatan pagu. */
async function allocate(t: PpkStore, actor: Actor, c: Contract, input: AllocationRow[]): Promise<string[]> {
  const ids = new Set<string>();
  const rows = input.map((r) => {
    if (ids.has(r.budget_line_id)) throw new PpkError('INVALID', 'Satu baris anggaran hanya boleh muncul sekali.');
    ids.add(r.budget_line_id);
    return { budget_line_id: r.budget_line_id, amount: rupiah(r.amount, 'Nilai pembebanan', { min: 1 }) };
  });
  const strict = strictYear(c.ta_year); const live = c.status !== 'draft';
  const total = rows.reduce((a, r) => a + r.amount, 0);
  if (total > c.ta_value) throw new PpkError('INVALID', `Total pembebanan ${formatRupiah(total)} melebihi nilai kontrak terakhir ${formatRupiah(c.ta_value)}.`);
  if (strict && live && total !== c.ta_value) throw new PpkError('INVALID', `Nilai dari pagu ${formatRupiah(total)} harus sama dengan nilai kontrak TA ${c.ta_year} ${formatRupiah(c.ta_value)}.`);
  const before = new Map((await allocationsOf(t, c.id, c.ta_id)).map((r) => [r.budget_line_id, r.amount]));
  if (strict) for (const [lineId] of before) {
    const billed = await billedOn(t, c.id, lineId);
    if ((rows.find((r) => r.budget_line_id === lineId)?.amount ?? 0) < billed)
      throw new PpkError('INVALID', `Pembebanan ${budgetLabel(await lineInfo(t, lineId))} tidak boleh lebih kecil dari tagihannya ${formatRupiah(billed)}.`);
  }
  await replaceAllocations(t, actor, c.id, c.ta_id, rows);
  const warnings: string[] = [];
  for (const r of rows) {
    const bl = await lineInfo(t, r.budget_line_id);
    const was = before.get(r.budget_line_id) ?? 0;
    if (bl.fiscal_year_id !== c.ta_id) throw new PpkError('INVALID', `Baris anggaran ${budgetLabel(bl)} bukan tahun anggaran kontrak.`);
    if (!bl.is_active && !was) throw new PpkError('INVALID', `Baris anggaran ${budgetLabel(bl)} tidak aktif.`);
    const used = strict && !live ? bl.used + r.amount : bl.used;
    if (used <= bl.pagu) continue;
    // Menurunkan porsi di baris yang pagunya sudah kurang tetap boleh: itu memperbaiki keadaan.
    if (strict && live && r.amount > was) throw new PpkError('INVALID', `Pagu ${budgetLabel(bl)} kurang ${formatRupiah(used - bl.pagu)}. Catat revisi pagu atau kurangi nilainya.`);
    warnings.push(strict ? `Pagu ${budgetLabel(bl)} kurang ${formatRupiah(used - bl.pagu)}.${live ? '' : ' Kontrak belum bisa diaktifkan.'}`
      : `Komitmen pada ${budgetLabel(bl)} menjadi ${formatRupiah(used)}, melebihi pagu terakhir ${formatRupiah(bl.pagu)}.`);
  }
  return warnings;
}
