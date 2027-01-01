/**
 * Monitoring & prognosis PPK (murni, tanpa DB). Satu kamus angka:
 * - Realisasi = tagihan yang sudah dibayar (SP2D/FO), ditempatkan di bulan layanan.
 * - Tagihan dalam proses = tagihan draf + terverifikasi yang belum dibayar.
 * - Sisa pagu saat ini = pagu − realisasi − proses.
 * - Estimasi = per kontrak aktif, bulan sesudah tagihan terakhir s.d. Desember (termasuk rencana lanjutan bila kontrak selesai sebelum Desember).
 * - Prognosis = realisasi + proses + estimasi; sisa/kurang akhir tahun = pagu − prognosis.
 * Tagihan multi-bulan dibagi rata ke bulan layanannya. Realisasi adalah catatan internal; angka resmi tetap SAKTI/SP2D.
 */

import { strictYear } from './budget';

export const MONTH_LABEL = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

/** Bulan di laporan TA ini: tunggakan bulan layanan tahun lalu yang dibayar pagu TA ini tampil di Januari. */
export const taMonth = (m: string, year: number) => (strictYear(year) && m < `${year}-01` ? `${year}-01` : m);
/** Bulan berikut dari 'YYYY-MM'. */
export function nextMonth(m: string): string {
  const y = Number(m.slice(0, 4)); const n = Number(m.slice(5, 7));
  return n === 12 ? `${y + 1}-01` : `${y}-${String(n + 1).padStart(2, '0')}`;
}
/** Bulan laporan awal: bulan lalu; Januari bila TA baru mulai atau belum mulai; Desember untuk TA yang sudah lewat. */
export function defaultCutoff(year: number, today: string): string {
  const now = Number(today.slice(0, 4));
  if (now !== year) return now > year ? `${year}-12` : `${year}-01`;
  return `${year}-${String(Math.max(1, Number(today.slice(5, 7)) - 1)).padStart(2, '0')}`;
}
/** Daftar bulan dari..s.d. (inklusif), kosong bila dari > s.d. */
export function monthRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let m = from; m <= to && out.length < 1200; m = nextMonth(m)) out.push(m);
  return out;
}
/** Bagi rata ke n bulan dalam rupiah bulat; sisa pembulatan masuk bulan terakhir. */
export function spreadEven(total: number, n: number): number[] {
  if (n <= 0) return [];
  const each = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => (i === n - 1 ? total - each * (n - 1) : each));
}

export interface ForecastContract {
  id: string; contract_number: string; vendor_name: string; status: string;
  start_date: string; effective_end: string; latest_value: number; sisa_kontrak: number;
  /** Kontrak tahun jamak: nilai estimasi tahun ini; bila ada, estimasi memakai nilai ini dikurangi tagihan tahun ini. */
  billed?: number; year_value?: number | null;
  /** Kontrak TA sebelumnya yang hanya ditagih sisanya di TA ini: sisa nilai diperkirakan dibayar bulan berikut, tanpa lanjutan. */
  tunggakan?: boolean;
  /** Jenis project (lihat contractProject), untuk daftar kontrak. */
  project?: string;
  /** KPBU SATRIA: AP sebulan dengan kurs perkiraan PPK (apMonthly) dan sisa BHP Frekuensi tahun ini (BHP setahun − pass-through yang sudah ditagih). */
  ap?: { monthly: number; bhp_left: number } | null;
}

/**
 * Estimasi AP SATRIA: bulan sesudah tagihan terakhir (belum ada tagihan: sesudah bulan laporan) s.d. Desember,
 * masing-masing AP sebulan + sisa BHP dibagi rata. Bulan yang sudah ditagih tetap memakai tagihan nyata.
 */
export function apEstimate(ap: { monthly: number; bhp_left: number }, billedByMonth: Record<string, number> | undefined, startM: string, endM: string, cutoff: string, yearEnd: string) {
  const last = Object.keys(billedByMonth ?? {}).filter((m) => billedByMonth![m] > 0).sort().pop();
  const from = last ? nextMonth(last) : [nextMonth(cutoff), startM, `${yearEnd.slice(0, 4)}-01`].sort().pop()!;
  const ms = monthRange(from, yearEnd);
  const bhp = spreadEven(ap.bhp_left, ms.length);
  return ms.map((month, k) => ({ month, amount: ap.monthly + bhp[k], lanjutan: month > endM }));
}

/**
 * Estimasi kontrak yang belum punya tagihan: jadwal bulanan kontrak bila diisi (dibatasi sisa kontrak),
 * selain itu sisa kontrak dibagi rata ke bulan sesudah bulan laporan s.d. tanggal selesai (hanya bulan tahun ini).
 */
export function contractEstimate(c: ForecastContract, schedule: Record<string, number>, cutoff: string, yearEnd: string): Record<string, number> {
  const out: Record<string, number> = {};
  const startM = c.start_date.slice(0, 7); const endM = c.effective_end.slice(0, 7);
  const first = nextMonth(cutoff) > startM ? nextMonth(cutoff) : startM;
  const rest = monthRange(first, endM);
  if (c.sisa_kontrak > 0 && rest.length) {
    if (Object.keys(schedule).length) {
      let left = c.sisa_kontrak;
      for (const m of rest) { const v = Math.min(left, schedule[m] ?? 0); if (v > 0) { out[m] = v; left -= v; } }
    } else spreadEven(c.sisa_kontrak, rest.length).forEach((v, i) => { if (v > 0) out[rest[i]] = v; });
  }
  for (const m of Object.keys(out)) if (m > yearEnd) delete out[m];
  return out;
}

/** Tagihan dibagi rata ke bulan layanan from..to ('YYYY-MM'); to sebelum from = satu bulan. */
export function splitMonths(from: string, to: string, amount: number): Array<[string, number]> {
  const ms = to > from ? monthRange(from, to) : [from];
  return spreadEven(amount, ms.length).map((v, i) => [ms[i], v]);
}

/**
 * Estimasi kontrak yang sudah ditagih: bulan sesudah bulan layanan tagihan terakhir s.d. Desember,
 * memakai jadwal bulanan kontrak bila ada, selain itu nilai tagihan bulan terakhir.
 * Bulan sesudah tanggal selesai kontrak = rencana lanjutan (kontrak/PKS baru diasumsikan dengan nilai sama).
 * shortcut: nilai bulan terakhir dipakai apa adanya (prorata bulan pertama/terakhir ikut terbawa), ganti dengan jadwal kontrak bila perlu.
 */
export function continueEstimate(billedByMonth: Record<string, number>, schedule: Record<string, number>, endM: string, yearEnd: string): Array<{ month: string; amount: number; lanjutan: boolean }> {
  const last = Object.keys(billedByMonth).filter((m) => billedByMonth[m] > 0).sort().pop();
  if (!last) return [];
  return monthRange(nextMonth(last), yearEnd).map((month) => ({ month, amount: schedule[month] ?? billedByMonth[last], lanjutan: month > endM })).filter((e) => e.amount > 0);
}

export interface ForecastLine { id: string; label: string; mak: string; detail: string; source_code: string; kind: string; program: string; pagu_terakhir: number; billed: number; paid: number }
/** Satu baris pendanaan tagihan (tidak dibatalkan) beserta pembayarannya. */
export interface BillPart { budget_line_id: string; contract_id: string | null; from: string; to: string; amount: number; paid: number }

export interface LineMonth { month: string; paid: number; proses: number; /** RPD bulan ini. */ plan: number }
export interface ReportLine {
  id: string; label: string; mak: string; detail: string; source_code: string; kind: string; program: string;
  pagu: number; billed: number; paid: number; proses: number; sisa: number; months: LineMonth[];
  /** Total RPD setahun dan s.d. bulan laporan; realisasi (dibayar) s.d. bulan laporan. */
  plan: number; plan_to_cutoff: number; actual_to_cutoff: number;
}
export interface ProgramMonth { month: string; paid: number; proses: number; estimate: number }
/** Ringkasan satu program (atau Total). akhir = pagu − prognosis: negatif = kurang. */
export interface ReportTotal {
  program: string; pagu: number; paid: number; proses: number; sisa: number; estimate: number; lanjutan: number; prognosis: number; akhir: number; months: ProgramMonth[];
  /**
   * Ketersediaan anggaran (pembelian parsial). komitmen = dibayar + proses + sisa kontrak berjalan s.d. tanggal selesainya;
   * sisa_beli = pagu − komitmen; sisa_bayar = pagu − dibayar; per_bulan = biaya layanan sebulan kontrak aktif;
   * cukup_bulan = berapa bulan lagi sisa_beli cukup sesudah kontrak berjalan selesai (cukup_mulai), s.d. cukup_sampai.
   */
  komitmen: number; sisa_beli: number; sisa_bayar: number; per_bulan: number; cukup_bulan: number | null; cukup_mulai: string | null; cukup_sampai: string | null;
}
export interface PpkReport {
  /** until = akhir periode prognosis ('YYYY-MM'); estimasi hanya s.d. bulan ini. */
  year: number; cutoff: string; until: string;
  lines: ReportLine[]; programs: ReportTotal[]; total: ReportTotal;
  bills: { draft: number; draft_amount: number; unpaid: number; unpaid_amount: number };
  /** Kontrak aktif yang sudah atau akan selesai dalam 2 bulan sesudah bulan laporan. */
  ending: Array<{ id: string; contract_number: string; project: string; vendor_name: string; effective_end: string; sisa_kontrak: number }>;
  /** Pembelian parsial: kontrak aktif yang selesai sebelum Desember (anggaran belum cukup setahun). */
  partial: Array<{ id: string; contract_number: string; project: string; program: string; vendor_name: string; effective_end: string; per_bulan: number }>;
  /** Kontrak yang estimasinya melewati tanggal selesai (diasumsikan berlanjut s.d. Desember). */
  lanjutan: Array<{ id: string; contract_number: string; project: string; program: string; vendor_name: string; effective_end: string; last_billed: string; monthly: number; amount: number }>;
}

export interface ReportInput {
  year: number; cutoff: string; until?: string;
  lines: ForecastLine[];
  parts: BillPart[];
  contracts: ForecastContract[];
  schedules: Array<{ contract_id: string; month: string; planned_amount: number }>;
  plans: Array<{ budget_line_id: string; month: string; amount: number }>;
  /** Baris anggaran yang pernah dipakai kontrak (tagihan atau pembebanan); menentukan program kontrak. */
  contractLines: Array<{ contract_id: string; budget_line_id: string }>;
  bills: Array<{ status: string; total: number; paid: number }>;
}

export function buildReport(i: ReportInput): PpkReport {
  const months = monthRange(`${i.year}-01`, `${i.year}-12`);
  const yearEnd = `${i.year}-12`;
  const until = i.until && i.until <= yearEnd && i.until >= `${i.year}-01` ? i.until : yearEnd;
  const idx = (m: string) => months.indexOf(m);
  const lines: ReportLine[] = i.lines.map((l) => ({
    id: l.id, label: l.label, mak: l.mak, detail: l.detail, source_code: l.source_code, kind: l.kind, program: l.program,
    pagu: l.pagu_terakhir, billed: l.billed, paid: l.paid, proses: l.billed - l.paid, sisa: l.pagu_terakhir - l.billed,
    months: months.map((month) => ({ month, paid: 0, proses: 0, plan: 0 })), plan: 0, plan_to_cutoff: 0, actual_to_cutoff: 0
  }));
  const byId = new Map(lines.map((l) => [l.id, l]));
  const contractMonths = new Map<string, Record<string, number>>();
  for (const p of i.parts) {
    const l = byId.get(p.budget_line_id);
    const paid = splitMonths(p.from, p.to, p.paid); const proses = splitMonths(p.from, p.to, p.amount - p.paid);
    paid.forEach(([m, v], k) => {
      const n = idx(taMonth(m, i.year)); if (n < 0) return;
      if (l) { l.months[n].paid += v; l.months[n].proses += proses[k][1]; }
      if (p.contract_id && idx(m) >= 0) { const cm = contractMonths.get(p.contract_id) ?? {}; cm[m] = (cm[m] ?? 0) + v + proses[k][1]; contractMonths.set(p.contract_id, cm); }
    });
  }
  for (const p of i.plans) { const l = byId.get(p.budget_line_id); const k = idx(p.month); if (l && k >= 0) l.months[k].plan += p.amount; }
  for (const l of lines) {
    l.plan = l.months.reduce((a, m) => a + m.plan, 0);
    l.plan_to_cutoff = l.months.filter((m) => m.month <= i.cutoff).reduce((a, m) => a + m.plan, 0);
    l.actual_to_cutoff = l.months.filter((m) => m.month <= i.cutoff).reduce((a, m) => a + m.paid, 0);
  }

  const empty = (program: string): ReportTotal => ({ program, pagu: 0, paid: 0, proses: 0, sisa: 0, estimate: 0, lanjutan: 0, prognosis: 0, akhir: 0, months: months.map((month) => ({ month, paid: 0, proses: 0, estimate: 0 })),
    komitmen: 0, sisa_beli: 0, sisa_bayar: 0, per_bulan: 0, cukup_bulan: null, cukup_mulai: null, cukup_sampai: null });
  /** Estimasi sisa kontrak berjalan (bukan rencana lanjutan) s.d. Desember, dan bulan selesai kontrak terakhir per program. */
  const running = new Map<string, number>(); const lastEnd = new Map<string, string>();
  const progs = new Map<string, ReportTotal>();
  const prog = (code: string) => { let t = progs.get(code); if (!t) progs.set(code, (t = empty(code))); return t; };
  for (const l of lines) {
    const t = prog(l.program);
    t.pagu += l.pagu; t.paid += l.paid; t.proses += l.proses;
    l.months.forEach((m, k) => { t.months[k].paid += m.paid; t.months[k].proses += m.proses; });
  }

  // Estimasi per kontrak, dibebankan ke program kontrak (bukan ke baris DIPA/Saldo Kas: pembagian itu ditentukan saat tagihan datang).
  const lanjutan: PpkReport['lanjutan'] = []; const partial: PpkReport['partial'] = [];
  for (const raw of i.contracts.filter((x) => x.status === 'aktif' || x.tunggakan)) {
    const program = i.contractLines.filter((x) => x.contract_id === raw.id).map((x) => byId.get(x.budget_line_id)?.program).find((x) => x !== undefined) ?? '';
    const sched = Object.fromEntries(i.schedules.filter((s) => s.contract_id === raw.id).map((s) => [s.month, s.planned_amount]));
    const billed = contractMonths.get(raw.id);
    let est: Array<{ month: string; amount: number; lanjutan: boolean }>;
    if (raw.tunggakan) {
      const next = nextMonth(i.cutoff);
      est = raw.sisa_kontrak > 0 ? [{ month: next > yearEnd ? yearEnd : next, amount: raw.sisa_kontrak, lanjutan: false }] : [];
    } else if (raw.ap) {
      est = apEstimate(raw.ap, billed, raw.start_date.slice(0, 7), raw.effective_end.slice(0, 7), i.cutoff, yearEnd);
    } else if (billed && Object.values(billed).some((v) => v > 0)) {
      est = continueEstimate(billed, sched, raw.effective_end.slice(0, 7), yearEnd);
      const extra = est.filter((e) => e.lanjutan);
      if (extra.length) lanjutan.push({ id: raw.id, contract_number: raw.contract_number, project: raw.project ?? '', program, vendor_name: raw.vendor_name, effective_end: raw.effective_end,
        last_billed: Object.keys(billed).sort().pop()!, monthly: extra[0].amount, amount: extra.reduce((a, e) => a + e.amount, 0) });
    } else {
      const c = raw.year_value == null ? raw : { ...raw, latest_value: raw.year_value, sisa_kontrak: Math.max(0, raw.year_value - (raw.billed ?? 0)),
        start_date: raw.start_date < `${i.year}-01-01` ? `${i.year}-01-01` : raw.start_date, effective_end: raw.effective_end > `${i.year}-12-31` ? `${i.year}-12-31` : raw.effective_end };
      est = Object.entries(contractEstimate(c, sched, i.cutoff, yearEnd)).map(([month, amount]) => ({ month, amount, lanjutan: false }));
    }
    const t = prog(program);
    for (const e of est) {
      const k = idx(e.month); if (k < 0) continue;
      if (!e.lanjutan) running.set(program, (running.get(program) ?? 0) + e.amount);
      if (e.month > until) continue;
      t.months[k].estimate += e.amount; t.estimate += e.amount; if (e.lanjutan) t.lanjutan += e.amount;
    }
    if (raw.tunggakan) continue;
    // Biaya sebulan: tagihan bulan terakhir, selain itu estimasi pertama (jadwal atau sisa kontrak dibagi rata).
    const lastBilled = billed && Object.keys(billed).filter((m) => billed[m] > 0).sort().pop();
    const perBulan = lastBilled ? (sched[nextMonth(lastBilled)] ?? billed![lastBilled]) : est[0]?.amount ?? 0;
    t.per_bulan += perBulan;
    const endM = raw.effective_end.slice(0, 7);
    if ((lastEnd.get(program) ?? '') < endM) lastEnd.set(program, endM);
    if (endM < yearEnd) partial.push({ id: raw.id, contract_number: raw.contract_number, project: raw.project ?? '', program, vendor_name: raw.vendor_name, effective_end: raw.effective_end, per_bulan: perBulan });
  }

  const finish = (t: ReportTotal, run: number, end: string | undefined) => {
    t.sisa = t.pagu - t.paid - t.proses; t.prognosis = t.paid + t.proses + t.estimate; t.akhir = t.pagu - t.prognosis;
    t.komitmen = t.paid + t.proses + run; t.sisa_beli = t.pagu - t.komitmen; t.sisa_bayar = t.pagu - t.paid;
    if (t.per_bulan > 0 && end) {
      // Bulan sesudah kontrak berjalan terakhir selesai (paling awal bulan sesudah bulan laporan).
      const mulai = nextMonth(end > i.cutoff ? end : i.cutoff);
      t.cukup_bulan = Math.max(0, Math.floor(t.sisa_beli / t.per_bulan)); t.cukup_mulai = mulai;
      t.cukup_sampai = t.cukup_bulan ? monthRange(mulai, '9999-12')[t.cukup_bulan - 1] : null;
    }
    return t;
  };
  const programs = [...progs.values()].sort((a, b) => (a.program ? 0 : 1) - (b.program ? 0 : 1) || a.program.localeCompare(b.program))
    .map((t) => finish(t, running.get(t.program) ?? 0, lastEnd.get(t.program)));
  const total = empty('Total');
  for (const p of programs) {
    for (const k of ['pagu', 'paid', 'proses', 'estimate', 'lanjutan', 'per_bulan'] as const) total[k] += p[k];
    p.months.forEach((m, k) => { total.months[k].paid += m.paid; total.months[k].proses += m.proses; total.months[k].estimate += m.estimate; });
  }

  const soon = nextMonth(nextMonth(i.cutoff));
  const live = i.bills.filter((b) => b.status !== 'dibatalkan');
  const drafts = live.filter((b) => b.status === 'draft'); const unpaid = live.filter((b) => b.status === 'diverifikasi' && b.paid < b.total);
  return {
    year: i.year, cutoff: i.cutoff, until, lines, programs,
    total: finish(total, [...running.values()].reduce((a, b) => a + b, 0), [...lastEnd.values()].sort().pop()),
    partial: partial.sort((a, b) => a.program.localeCompare(b.program) || a.effective_end.localeCompare(b.effective_end)),
    bills: { draft: drafts.length, draft_amount: drafts.reduce((a, b) => a + b.total, 0), unpaid: unpaid.length, unpaid_amount: unpaid.reduce((a, b) => a + b.total - b.paid, 0) },
    ending: i.contracts.filter((c) => c.status === 'aktif' && !c.tunggakan && c.effective_end.slice(0, 7) <= soon).sort((a, b) => a.effective_end.localeCompare(b.effective_end))
      .map(({ id, contract_number, project = '', vendor_name, effective_end, sisa_kontrak }) => ({ id, contract_number, project, vendor_name, effective_end, sisa_kontrak })),
    lanjutan: lanjutan.sort((a, b) => a.program.localeCompare(b.program) || a.contract_number.localeCompare(b.contract_number))
  };
}
