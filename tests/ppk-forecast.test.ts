import { describe, expect, it } from 'vitest';
import { buildReport, continueEstimate, contractEstimate, monthRange, splitMonths, spreadEven, type ForecastContract, type ReportInput } from '@shared/ppk/forecast';

const c = (o: Partial<ForecastContract> = {}): ForecastContract => ({ id: 'k1', contract_number: 'KTR-1', vendor_name: 'PT A', status: 'aktif',
  start_date: '2026-01-01', effective_end: '2026-06-30', latest_value: 600, sisa_kontrak: 300, ...o });

describe('estimasi kontrak', () => {
  it('membagi rata dengan sisa pembulatan di bulan terakhir', () => {
    expect(spreadEven(100, 3)).toEqual([33, 33, 34]);
    expect(monthRange('2026-11', '2027-02')).toEqual(['2026-11', '2026-12', '2027-01', '2027-02']);
  });
  it('sisa kontrak dibagi ke bulan sesudah bulan laporan s.d. selesai', () => {
    expect(contractEstimate(c(), {}, '2026-03', '2026-12')).toEqual({ '2026-04': 100, '2026-05': 100, '2026-06': 100 });
  });
  it('kontrak lintas tahun hanya menyumbang bulan tahun ini', () => {
    const e = contractEstimate(c({ effective_end: '2027-06-30', sisa_kontrak: 1200 }), {}, '2026-06', '2026-12');
    expect(Object.values(e)).toEqual([100, 100, 100, 100, 100, 100]);
  });
  it('jadwal bulanan dipakai dan dibatasi sisa kontrak', () => {
    expect(contractEstimate(c(), { '2026-04': 250, '2026-05': 250 }, '2026-03', '2026-12')).toEqual({ '2026-04': 250, '2026-05': 50 });
  });
  it('tagihan multi-bulan dibagi rata per bulan layanan', () => {
    expect(splitMonths('2026-03', '2026-07', 100)).toEqual([['2026-03', 20], ['2026-04', 20], ['2026-05', 20], ['2026-06', 20], ['2026-07', 20]]);
    expect(splitMonths('2026-03', '2026-03', 7)).toEqual([['2026-03', 7]]);
    expect(splitMonths('2026-03', '2026-01', 7)).toEqual([['2026-03', 7]]);
  });
  it('kontrak yang sudah ditagih berlanjut s.d. Desember dengan nilai bulan terakhir atau jadwal', () => {
    expect(continueEstimate({ '2026-01': 100, '2026-02': 90 }, { '2026-05': 70 }, '2026-03', '2026-05'))
      .toEqual([{ month: '2026-03', amount: 90, lanjutan: false }, { month: '2026-04', amount: 90, lanjutan: true }, { month: '2026-05', amount: 70, lanjutan: true }]);
    expect(continueEstimate({ '2026-12': 5 }, {}, '2026-12', '2026-12')).toEqual([]);
    expect(continueEstimate({}, {}, '2026-12', '2026-12')).toEqual([]);
  });
});

describe('laporan prognosis', () => {
  const base: ReportInput = {
    year: 2026, cutoff: '2026-03',
    lines: [
      { id: 'blu', label: 'BLU', mak: 'M', detail: 'D', source_code: 'BLU', kind: 'dipa', program: 'IP HUB', pagu_terakhir: 1000, billed: 0, paid: 0 },
      { id: 'rm', label: 'RM', mak: 'M', detail: 'D', source_code: 'RM', kind: 'dipa', program: 'SATRIA 1', pagu_terakhir: 350, billed: 300, paid: 200 }
    ],
    parts: [
      { budget_line_id: 'rm', contract_id: 'k1', from: '2026-01', to: '2026-01', amount: 100, paid: 100 },
      { budget_line_id: 'rm', contract_id: 'k1', from: '2026-02', to: '2026-03', amount: 200, paid: 100 }
    ],
    contracts: [c(), c({ id: 'k2', contract_number: 'KTR-2', project: 'SATRIA 1', sisa_kontrak: 50, effective_end: '2026-04-30' })],
    schedules: [], plans: [{ budget_line_id: 'rm', month: '2026-01', amount: 120 }, { budget_line_id: 'rm', month: '2026-05', amount: 80 }], contractLines: [{ contract_id: 'k1', budget_line_id: 'rm' }],
    bills: [{ status: 'diverifikasi', total: 300, paid: 200 }, { status: 'draft', total: 10, paid: 0 }, { status: 'dibatalkan', total: 99, paid: 0 }]
  };
  const r = buildReport(base);
  it('realisasi = dibayar per bulan layanan, sisanya tagihan dalam proses', () => {
    const rm = r.lines.find((l) => l.id === 'rm')!;
    expect(rm.months.slice(0, 4).map((m) => [m.paid, m.proses])).toEqual([[100, 0], [50, 50], [50, 50], [0, 0]]);
    expect([rm.proses, rm.sisa, rm.plan, rm.plan_to_cutoff, rm.actual_to_cutoff]).toEqual([100, 50, 200, 120, 200]);
  });
  it('estimasi per kontrak masuk ke programnya, termasuk rencana lanjutan sesudah kontrak selesai', () => {
    expect(r.programs.map((p) => p.program)).toEqual(['IP HUB', 'SATRIA 1', '']);
    const sat = r.programs[1];
    expect(sat).toMatchObject({ pagu: 350, paid: 200, proses: 100, sisa: 50, estimate: 900, lanjutan: 600, prognosis: 1200, akhir: -850 });
    expect(sat.months.slice(2, 5).map((m) => m.estimate)).toEqual([0, 100, 100]);
    expect(r.programs[2]).toMatchObject({ pagu: 0, estimate: 50, akhir: -50 }); // KTR-2 tanpa tagihan dan baris anggaran
    expect(r.total).toMatchObject({ pagu: 1350, paid: 200, proses: 100, sisa: 1050, estimate: 950, prognosis: 1250, akhir: 100 });
    expect(r.lanjutan).toEqual([{ id: 'k1', contract_number: 'KTR-1', project: '', program: 'SATRIA 1', vendor_name: 'PT A', effective_end: '2026-06-30', last_billed: '2026-03', monthly: 100, amount: 600 }]);
    expect(r.bills).toEqual({ draft: 1, draft_amount: 10, unpaid: 1, unpaid_amount: 100 });
    expect(r.ending.map((e) => [e.contract_number, e.project])).toEqual([['KTR-2', 'SATRIA 1']]);
  });
  it('prognosis = jumlah bulan (dibayar + proses + estimasi)', () => {
    for (const p of [...r.programs, r.total]) expect(p.months.reduce((a, m) => a + m.paid + m.proses + m.estimate, 0)).toBe(p.prognosis);
  });
  it('periode prognosis: estimasi hanya s.d. bulan akhir periode', () => {
    const q = buildReport({ ...base, until: '2026-06' });
    expect(q.until).toBe('2026-06');
    expect(q.programs[1]).toMatchObject({ estimate: 300, lanjutan: 0, prognosis: 600, akhir: -250 });
    expect(buildReport({ ...base, until: '2026-03' }).programs[1]).toMatchObject({ estimate: 0, prognosis: 300, akhir: 50 });
    expect(buildReport({ ...base, until: '2027-01' }).until).toBe('2026-12'); // di luar tahun = Desember
  });
  it('ketersediaan anggaran: sisa setelah pembelian, setelah pembayaran, dan cukup berapa bulan', () => {
    const sat = r.programs[1];
    expect(sat).toMatchObject({ komitmen: 600, sisa_beli: -250, sisa_bayar: 150, per_bulan: 100, cukup_bulan: 0, cukup_mulai: '2026-07', cukup_sampai: null });
    expect(r.programs[0]).toMatchObject({ komitmen: 0, sisa_beli: 1000, per_bulan: 0, cukup_bulan: null });
    const more = buildReport({ ...base, until: '2026-03', lines: base.lines.map((l) => (l.id === 'rm' ? { ...l, pagu_terakhir: 1100 } : l)) }).programs[1];
    expect(more).toMatchObject({ sisa_beli: 500, cukup_bulan: 5, cukup_mulai: '2026-07', cukup_sampai: '2026-11' }); // tidak bergantung periode
  });
  it('pembelian parsial = kontrak aktif yang selesai sebelum Desember', () => {
    expect(r.partial.map((x) => [x.contract_number, x.effective_end, x.per_bulan])).toEqual([['KTR-2', '2026-04-30', 50], ['KTR-1', '2026-06-30', 100]]);
  });
});
