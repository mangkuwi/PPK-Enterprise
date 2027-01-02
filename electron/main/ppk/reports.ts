import type { Actor } from '@shared/numbering';
import { budgetLabel } from '@shared/ppk/budget';
import { contractProject } from '@shared/ppk/contracts';
import { apMonthly, type ApYear } from '@shared/ppk/apSatria';
import { MONTH_LABEL, buildReport, type PpkReport, type ReportTotal } from '@shared/ppk/forecast';
import type { WriteSheet } from '../numbering/xlsx';
import type { PpkStore } from './store';
import { PpkError, requirePpk } from './access';
import { listBudgetLines } from './budget';
import { listContracts } from './contracts';
import { listBills } from './bills';

/** Laporan realisasi + prognosis satu tahun anggaran; cutoff = bulan laporan terakhir yang dianggap aktual ('YYYY-MM'). */
export async function ppkReport(s: PpkStore, actor: Actor, fiscal_year_id: string, cutoff: string, until?: string): Promise<PpkReport> {
  await requirePpk(s, actor, 'read');
  const fy = await s.get<{ year: number }>('SELECT year FROM ppk_fiscal_years WHERE id = ?', [fiscal_year_id]);
  if (!fy) throw new PpkError('INVALID', 'Tahun anggaran tidak ditemukan.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cutoff) || cutoff.slice(0, 4) !== String(fy.year)) throw new PpkError('INVALID', `Bulan laporan harus di tahun ${fy.year}.`);
  const lines = await listBudgetLines(s, actor, { fiscal_year_id, include_inactive: true });
  const contracts = await listContracts(s, actor, { fiscal_year_id });
  const bills = await listBills(s, actor, { fiscal_year_id });
  // Bulan layanan: service_month s.d. bulan period_end (tagihan multi-bulan dibagi rata di buildReport).
  const parts = await s.all<{ budget_line_id: string; contract_id: string | null; month_from: string; month_to: string | null; amount: number; paid: number }>(
    `SELECT bf.budget_line_id, b.contract_id, b.service_month AS month_from, b.period_end AS month_to, bf.amount,
       COALESCE((SELECT SUM(py.amount) FROM ppk_payments py WHERE py.bill_funding_id = bf.id AND py.voided_at IS NULL), 0) AS paid
     FROM ppk_bill_funding bf JOIN ppk_bills b ON b.id = bf.bill_id JOIN ppk_budget_lines bl ON bl.id = bf.budget_line_id
     WHERE bl.fiscal_year_id = ? AND b.status <> 'dibatalkan'`, [fiscal_year_id]);
  const schedules = await s.all<{ contract_id: string; month: string; planned_amount: number }>(
    `SELECT cs.contract_id, cs.month, cs.planned_amount FROM ppk_contract_schedules cs JOIN ppk_contracts c ON c.id = cs.contract_id
     WHERE c.fiscal_year_id = ? OR EXISTS (SELECT 1 FROM ppk_contract_year_values yv WHERE yv.contract_id = c.id AND yv.year = ?)`, [fiscal_year_id, fy.year]);
  const contractLines = await s.all<{ contract_id: string; budget_line_id: string }>(
    `SELECT b.contract_id, bf.budget_line_id FROM ppk_bill_funding bf JOIN ppk_bills b ON b.id = bf.bill_id JOIN ppk_budget_lines bl ON bl.id = bf.budget_line_id
       WHERE bl.fiscal_year_id = ? AND b.status <> 'dibatalkan'
     UNION SELECT fa.contract_id, fa.budget_line_id FROM ppk_contract_funding_allocations fa JOIN ppk_budget_lines bl ON bl.id = fa.budget_line_id WHERE bl.fiscal_year_id = ?`,
    [fiscal_year_id, fiscal_year_id]);
  const plans = await s.all<{ budget_line_id: string; month: string; amount: number }>(
    'SELECT bp.budget_line_id, bp.month, bp.amount FROM ppk_budget_plans bp JOIN ppk_budget_lines bl ON bl.id = bp.budget_line_id WHERE bl.fiscal_year_id = ?', [fiscal_year_id]);
  const yv = await s.all<ApYear & { contract_id: string; amount: number; bhp: number }>(
    `SELECT yv.contract_id, yv.amount, yv.max_ap_usd, yv.max_ap_idr, yv.bhp, yv.fx_estimate FROM ppk_contract_year_values yv JOIN ppk_contracts c ON c.id = yv.contract_id
     WHERE yv.year = ? AND ((c.fiscal_year_id = ? AND c.is_multi_year = 1) OR c.fiscal_year_id IN (SELECT id FROM ppk_fiscal_years WHERE year < ?))`, [fy.year, fiscal_year_id, fy.year]);
  const yearValues = new Map(yv.map((r) => [r.contract_id, r.amount]));
  // KPBU SATRIA: rumus AP dengan kurs perkiraan PPK bila MaxAP(USD) dan kurs terisi.
  const passBilled = new Map((await s.all<{ contract_id: string; n: number }>(
    `SELECT b.contract_id, SUM(b.pass_through) AS n FROM ppk_bills b
     WHERE EXISTS (SELECT 1 FROM ppk_bill_funding bf JOIN ppk_budget_lines bl ON bl.id = bf.budget_line_id WHERE bf.bill_id = b.id AND bl.fiscal_year_id = ?) AND b.status <> 'dibatalkan' GROUP BY b.contract_id`, [fiscal_year_id])).map((r) => [r.contract_id, Number(r.n)]));
  const ap = new Map(yv.filter((r) => r.max_ap_usd && r.fx_estimate)
    .map((r) => [r.contract_id, { monthly: apMonthly(r), bhp_left: Math.max(0, r.bhp - (passBilled.get(r.contract_id) ?? 0)) }]));
  return buildReport({
    year: fy.year, cutoff, until, schedules,
    parts: parts.map(({ month_from, month_to, ...p }) => ({ ...p, from: month_from, to: (month_to ?? month_from).slice(0, 7) })), contractLines, plans,
    // Baris nonaktif (dihapus) tidak ditampilkan, kecuali masih punya tagihan; total pagu sama dengan Database Anggaran.
    lines: lines.filter((l) => l.is_active || l.billed).map((l) => ({ id: l.id, label: budgetLabel(l), mak: l.mak, detail: l.output_detail, source_code: l.source_code, kind: l.kind, program: l.program_code, pagu_terakhir: l.pagu_terakhir, billed: l.billed, paid: l.paid })),
    contracts: contracts.map((c) => ({ ...c, project: contractProject(c), year_value: yearValues.get(c.id) ?? null, ap: ap.get(c.id) ?? null,
      tunggakan: c.continued && c.effective_end < `${fy.year}-01-01` })), bills
  });
}

/** Lembar Excel: ringkasan per program, per bulan layanan, per baris anggaran, RPD, dan kontrak yang diasumsikan berlanjut. */
export function reportSheets(r: PpkReport): WriteSheet[] {
  const ml = r.total.months.map((m) => MONTH_LABEL[Number(m.month.slice(5)) - 1]);
  const name = (p: string) => p || 'Belum terbebankan';
  const sum = (t: ReportTotal) => [t.pagu, t.paid, t.proses, t.sisa, t.estimate, t.prognosis, t.akhir];
  const all = [...r.programs, r.total];
  return [
    { name: 'Ringkasan', header: ['Program', 'Pagu', 'Realisasi (dibayar)', 'Tagihan dalam proses', 'Sisa pagu saat ini', `Estimasi s.d. ${r.until}`, `Prognosis s.d. ${r.until}`, `Sisa (+) / kurang (−) s.d. ${r.until}`],
      rows: all.map((t) => [t === r.total ? 'Total' : name(t.program), ...sum(t)]), widths: [28, 20, 20, 20, 20, 20, 20, 24], money: [1, 2, 3, 4, 5, 6, 7] },
    { name: 'Per bulan layanan', header: ['Program', 'Jenis', ...ml, 'Setahun'],
      rows: all.flatMap((t) => (['paid', 'proses', 'estimate'] as const).map((k) => [t === r.total ? 'Total' : name(t.program), { paid: 'Dibayar', proses: 'Dalam proses', estimate: 'Estimasi' }[k],
        ...t.months.map((m) => m[k]), t.months.reduce((a, m) => a + m[k], 0)])),
      widths: [28, 14, ...ml.map(() => 16), 18], money: Array.from({ length: ml.length + 1 }, (_, i) => i + 2) },
    { name: 'Per baris anggaran', header: ['Program', 'Baris anggaran', 'Sumber dana', 'Jenis', 'Pagu terakhir', 'Realisasi (dibayar)', 'Tagihan dalam proses', 'Sisa pagu saat ini'],
      rows: r.lines.map((l) => [name(l.program), l.label, l.source_code, l.kind, l.pagu, l.paid, l.proses, l.sisa]), widths: [24, 48, 10, 10, 18, 18, 18, 18], money: [4, 5, 6, 7] },
    { name: 'RPD vs realisasi', header: ['Baris anggaran', 'Sumber dana', 'Pagu terakhir', ...ml.map((m) => `RPD ${m}`), 'Total RPD', `RPD s.d. ${r.cutoff}`, `Realisasi s.d. ${r.cutoff}`, 'Deviasi (realisasi − RPD)'],
      rows: r.lines.map((l) => [l.label, l.source_code, l.pagu, ...l.months.map((m) => m.plan), l.plan, l.plan_to_cutoff, l.actual_to_cutoff, l.actual_to_cutoff - l.plan_to_cutoff]),
      widths: [48, 10, 18, ...ml.map(() => 14), 18, 18, 18, 20], money: Array.from({ length: ml.length + 5 }, (_, i) => i + 2) },
    { name: 'Ketersediaan anggaran', header: ['Program', 'Pagu', 'Komitmen (dibayar + proses + sisa kontrak berjalan)', 'Sisa setelah pembelian', 'Sisa pagu setelah pembayaran',
      'Biaya layanan per bulan', 'Cukup untuk (bulan)', 'Mulai', 'Sampai'],
      rows: all.map((t) => [t === r.total ? 'Total' : name(t.program), t.pagu, t.komitmen, t.sisa_beli, t.sisa_bayar, t.per_bulan, t.cukup_bulan ?? '', t.cukup_mulai ?? '', t.cukup_sampai ?? '']),
      widths: [28, 20, 24, 20, 20, 20, 12, 10, 10], money: [1, 2, 3, 4, 5] },
    { name: 'Pembelian parsial', header: ['Program', 'Nomor kontrak', 'Penyedia', 'Selesai', 'Biaya per bulan'],
      rows: r.partial.map((c) => [name(c.program), c.contract_number, c.vendor_name, c.effective_end, c.per_bulan]), widths: [24, 30, 30, 14, 18], money: [4] },
    { name: 'Rencana lanjutan', header: ['Program', 'Nomor kontrak', 'Penyedia', 'Selesai', 'Tagihan terakhir (bulan layanan)', 'Nilai per bulan', 'Estimasi lanjutan s.d. Desember'],
      rows: r.lanjutan.map((c) => [name(c.program), c.contract_number, c.vendor_name, c.effective_end, c.last_billed, c.monthly, c.amount]), widths: [24, 30, 30, 14, 16, 18, 20], money: [5, 6] }
  ];
}
