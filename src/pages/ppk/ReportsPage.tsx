import { Fragment, useState } from 'react';
import { ChevronDown, ChevronRight, Download, Presentation } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Card, Empty, PageHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Switch } from '@/components/ui/form';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { formatDateID, jakartaToday } from '@shared/date';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { cn } from '@/lib/utils';
import { PpkGate } from '@/features/ppk/PpkGate';
import { rp, useFiscalYears } from '@/features/ppk/inputs';
import { Num } from '@/features/ppk/Num';
import { api } from '@/services/api';
import { BUDGET_KIND_LABEL, type BudgetKind } from '@shared/ppk/budget';
import { daysUntil } from '@shared/ppk/contracts';
import { MONTH_LABEL, type PpkReport, type ReportTotal } from '@shared/ppk/forecast';

/** Bulan laporan awal: bulan lalu bila masih di tahun anggaran, selain itu Desember. */
const defaultCutoff = (year: number) => {
  const d = new Date(); d.setMonth(d.getMonth() - 1);
  return d.getFullYear() === year ? `${year}-${String(d.getMonth() + 1).padStart(2, '0')}` : `${year}-12`;
};
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%` : '—');
const full = (n: number) => n.toLocaleString('id-ID');
const progName = (p: string) => p || 'Belum terbebankan';
/** Sisa (+) hijau, kurang (−) merah. */
const Akhir = ({ n }: { n: number }) => <Num n={n} unit={1} className={n < 0 ? 'font-semibold text-red-700' : 'text-emerald-700'} />;

const TONE = {
  pagu: 'border-l-indigo-500 bg-indigo-50/60 text-indigo-700',
  paid: 'border-l-sky-500 bg-sky-50/60 text-sky-700',
  proses: 'border-l-orange-500 bg-orange-50/60 text-orange-700',
  sisa: 'border-l-emerald-500 bg-emerald-50/60 text-emerald-700',
  estimate: 'border-l-amber-500 bg-amber-50/60 text-amber-700',
  prognosis: 'border-l-violet-500 bg-violet-50/60 text-violet-700',
  short: 'border-l-red-500 bg-red-50/60 text-red-700',
  muted: 'border-l-slate-400 bg-slate-50 text-slate-600'
} as const;
const SOURCE_TONE: Record<string, string> = { RM: 'bg-blue-100 text-blue-900', PNBP: 'bg-teal-100 text-teal-900', BLU: 'bg-fuchsia-100 text-fuchsia-900' };

function Tile({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint?: React.ReactNode; tone: keyof typeof TONE }) {
  return <Card className={cn('border-l-4 p-4', TONE[tone])}>
    <div className="text-xs font-semibold uppercase tracking-wide">{label}</div>
    <div className="mt-1 text-xl font-bold tabular-nums text-navy-900">{value}</div>
    {hint && <div className="mt-1 text-xs text-slate-600">{hint}</div>}
  </Card>;
}

export default function ReportsPage() {
  const { toast } = useFeedback();
  const { years, id: fyId, setId: setFy } = useFiscalYears();
  const year = Number(years.find((y) => String(y.id) === fyId)?.year ?? 0);
  const [picked, setCutoff] = useState('');
  const cutoff = picked.startsWith(String(year)) ? picked : year ? defaultCutoff(year) : '';
  const [showPlan, setShowPlan] = useState(false);
  const [ppt, setPpt] = useState(false);
  // Periode prognosis Januari s.d. bulan ini (keputusan pemilik 2026-12-08: Jan–Mar, Jan–Jun, Jan–Des, dll.).
  const [pickedUntil, setUntil] = useState('');
  const until = pickedUntil.startsWith(String(year)) ? pickedUntil : year ? `${year}-12` : '';
  const rep = useAsync(() => (fyId && cutoff ? api.ppk.reports.get(fyId, cutoff, until) : Promise.resolve(null)), [fyId, cutoff, until]);
  const r = rep.data;
  const exportXlsx = async () => {
    try { const x = await api.ppk.reports.exportXlsx(fyId, cutoff, until); if (!x.canceled) toast(`Tersimpan: ${x.path}`, 'success'); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const t = r?.total;
  const untilLabel = r ? `${MONTH_LABEL[Number(r.until.slice(5)) - 1]}${r.until.endsWith('-12') ? '' : ` ${r.year}`}` : '';

  return (
    <Page>
      <PpkGate>
        <PageHeader title="Monitoring & Prognosis" subtitle="Realisasi = tagihan yang sudah dibayar, per bulan layanan. Catatan internal; angka resmi tetap SAKTI/FO."
          actions={<><Button variant="outline" onClick={() => setPpt(true)} disabled={!r}><Presentation size={16} />Laporan PowerPoint</Button>
            <Button variant="outline" onClick={exportXlsx} disabled={!r}><Download size={16} />Ekspor Excel</Button></>} />
        {ppt && r && <PptDialog r={r} fyId={fyId} onClose={() => setPpt(false)} />}
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Select className="w-40" value={fyId} onChange={(e) => setFy(e.target.value)} aria-label="Tahun anggaran">
            {years.map((y) => <option key={y.id} value={y.id}>TA {y.year}</option>)}
          </Select>
          <Select className="w-56" value={cutoff} onChange={(e) => setCutoff(e.target.value)} aria-label="Bulan laporan">
            {MONTH_LABEL.map((m, i) => { const v = `${year}-${String(i + 1).padStart(2, '0')}`; return <option key={v} value={v}>Bulan laporan {m} {year}</option>; })}
          </Select>
          <Select className="w-56" value={until} onChange={(e) => setUntil(e.target.value)} aria-label="Periode prognosis">
            {MONTH_LABEL.map((m, i) => { const v = `${year}-${String(i + 1).padStart(2, '0')}`; return <option key={v} value={v}>Prognosis Jan – {m} {year}</option>; })}
          </Select>
          <Switch checked={showPlan} onChange={setShowPlan} label="Tampilkan RPD vs realisasi" />
        </div>
        {rep.error && <Empty>{rep.error}</Empty>}
        {r && !r.lines.length && <Empty>Belum ada baris anggaran untuk tahun ini.</Empty>}
        {r && t && !!r.lines.length && <>
          <div className="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
            <Tile tone="pagu" label="Pagu terakhir" value={rp(t.pagu)} hint={`${r.programs.filter((p) => p.program).length} program · ${r.lines.length} baris anggaran`} />
            <Tile tone="paid" label="Realisasi (dibayar)" value={rp(t.paid)} hint={`Serapan ${pct(t.paid, t.pagu)} dari pagu`} />
            <Tile tone="proses" label="Tagihan dalam proses" value={rp(t.proses)} hint={`${r.bills.draft} draf · ${r.bills.unpaid} terverifikasi belum dibayar`} />
            <Tile tone="sisa" label="Sisa pagu saat ini" value={<span className={cn(t.sisa < 0 && 'text-red-700')}>{rp(t.sisa)}</span>} hint="Pagu − realisasi − tagihan dalam proses" />
            <Tile tone="estimate" label={`Estimasi s.d. ${untilLabel}`} value={rp(t.estimate)} hint={t.lanjutan ? `Termasuk rencana lanjutan ${rp(t.lanjutan)}` : 'Dari kontrak aktif'} />
            <Tile tone="prognosis" label={`Prognosis Jan – ${untilLabel}`} value={rp(t.prognosis)} hint="Realisasi + proses + estimasi" />
            <Tile tone={t.akhir < 0 ? 'short' : 'sisa'} label={t.akhir < 0 ? `Kurang s.d. ${untilLabel}` : `Sisa s.d. ${untilLabel}`} value={<span className={cn(t.akhir < 0 && 'text-red-700')}>{rp(t.akhir)}</span>} hint="Pagu − prognosis" />
            <Tile tone="muted" label="Belum dicatat dibayar" value={`${r.bills.unpaid} tagihan`} hint={`${rp(r.bills.unpaid_amount)} terverifikasi; catat di menu Tagihan`} />
          </div>

          <Availability r={r} />
          {!!r.partial.length && <Partial r={r} />}
          <Summary r={r} />
          <Monthly r={r} />
          {showPlan && <Rpd r={r} />}
          {!!r.lanjutan.length && <Lanjutan r={r} />}
          {!!r.ending.length && <Ending r={r} />}
        </>}
      </PpkGate>
    </Page>
  );
}

const cellR = 'whitespace-nowrap px-3 py-2 text-right tabular-nums';
const monthName = (m: string | null) => (m ? `${MONTH_LABEL[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : '—');

/** Ketersediaan anggaran per program: sisa setelah pembelian (kontrak), sisa pagu setelah pembayaran, dan cukup untuk berapa bulan lagi. */
function Availability({ r }: { r: PpkReport }) {
  const rows = [...r.programs, r.total];
  return <>
    <h2 className="mb-1 text-sm font-semibold text-slate-700">Ketersediaan anggaran</h2>
    <p className="mb-2 text-xs text-slate-500">Sisa setelah pembelian = pagu − (dibayar + tagihan dalam proses + sisa nilai kontrak berjalan s.d. tanggal selesainya). Cukup untuk = sisa setelah pembelian ÷ biaya layanan per bulan, dihitung sesudah kontrak berjalan selesai.</p>
    <Card className="mb-6 overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700"><tr>
          <th className="px-3 py-2 text-left">Program</th><th className="px-3 py-2 text-right">Pagu</th><th className="px-3 py-2 text-right">Komitmen kontrak</th>
          <th className="px-3 py-2 text-right">Sisa setelah pembelian</th><th className="px-3 py-2 text-right">Sisa pagu setelah pembayaran</th>
          <th className="px-3 py-2 text-right">Biaya per bulan</th><th className="px-3 py-2 text-left">Cukup untuk</th>
        </tr></thead>
        <tbody>{rows.map((p) => { const tot = p === r.total; return (
          <tr key={tot ? 'Total' : p.program} className={cn('border-t border-slate-100', tot && 'border-t-2 border-slate-300 font-bold')}>
            <td className="px-3 py-2 font-semibold">{tot ? 'Total' : progName(p.program)}</td>
            <td className={cellR}><Num n={p.pagu} unit={1} /></td><td className={cellR}><Num n={p.komitmen} unit={1} /></td>
            <td className={cellR}><Akhir n={p.sisa_beli} /></td><td className={cellR}><Num n={p.sisa_bayar} unit={1} /></td>
            <td className={cellR}><Num n={p.per_bulan} unit={1} /></td>
            <td className="whitespace-nowrap px-3 py-2">{p.cukup_bulan === null ? <span className="text-slate-400">—</span>
              : p.cukup_bulan === 0 ? <span className="font-semibold text-red-700">Tidak cukup untuk {monthName(p.cukup_mulai)}</span>
              : <span>{p.cukup_bulan} bulan <span className="text-slate-500">({monthName(p.cukup_mulai)} – {monthName(p.cukup_sampai)})</span></span>}</td>
          </tr>); })}</tbody>
      </table>
    </Card>
  </>;
}

function Partial({ r }: { r: PpkReport }) {
  return <>
    <h2 className="mb-1 text-sm font-semibold text-slate-700">Pembelian parsial</h2>
    <p className="mb-2 text-xs text-slate-500">Kontrak aktif yang selesai sebelum Desember {r.year}. Layanannya perlu pembelian lanjutan bila anggaran tersedia.</p>
    <Card className="mb-6 overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700"><tr>
          <th className="px-3 py-2 text-left">Program</th><th className="px-3 py-2 text-left">Nomor kontrak</th><th className="px-3 py-2 text-left">Penyedia</th>
          <th className="px-3 py-2 text-left">Selesai</th><th className="px-3 py-2 text-right">Biaya per bulan</th>
        </tr></thead>
        <tbody>{r.partial.map((c) => <tr key={c.id} className="border-t border-slate-100">
          <td className="px-3 py-1.5">{progName(c.program)}</td><td className="px-3 py-1.5">{c.contract_number}</td><td className="px-3 py-1.5">{c.vendor_name}</td>
          <td className="px-3 py-1.5">{c.effective_end}</td><td className={cellR}>{rp(c.per_bulan)}</td>
        </tr>)}</tbody>
      </table>
    </Card>
  </>;
}

function Summary({ r }: { r: PpkReport }) {
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (p: string) => setOpen((s) => { const n = new Set(s); if (n.has(p)) n.delete(p); else n.add(p); return n; });
  const nums = (t: Pick<ReportTotal, 'pagu' | 'paid' | 'proses' | 'sisa'>) => [t.pagu, t.paid, t.proses].map((v, i) => <td key={i} className={cellR}><Num n={v} unit={1} /></td>)
    .concat(<td key="s" className={cn(cellR, t.sisa < 0 && 'font-semibold text-red-700')}>{full(t.sisa)}</td>);
  return <>
    <h2 className="mb-2 text-sm font-semibold text-slate-700">Ringkasan per program × mata anggaran <span className="font-normal text-slate-400">(Rupiah; negatif = kurang)</span></h2>
    <Card className="mb-2 overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700"><tr>
          <th className="px-3 py-2 text-left">Program / mata anggaran</th><th className="px-3 py-2 text-right">Pagu</th><th className="px-3 py-2 text-right">Realisasi (dibayar)</th>
          <th className="px-3 py-2 text-right">Tagihan dalam proses</th><th className="px-3 py-2 text-right">Sisa pagu saat ini</th><th className="px-3 py-2 text-right">Estimasi</th>
          <th className="px-3 py-2 text-right">Prognosis s.d. {MONTH_LABEL[Number(r.until.slice(5)) - 1]}</th><th className="px-3 py-2 text-right">Sisa / kurang s.d. {MONTH_LABEL[Number(r.until.slice(5)) - 1]}</th>
        </tr></thead>
        <tbody>
          {r.programs.map((p) => {
            const ls = r.lines.filter((l) => l.program === p.program); const isOpen = open.has(p.program);
            return <Fragment key={p.program}>
              <tr className="cursor-pointer border-t border-slate-200 bg-indigo-50/50 font-semibold hover:bg-indigo-50" onClick={() => toggle(p.program)}>
                <td className="px-3 py-2"><button className="flex items-center gap-1" aria-expanded={isOpen}>{isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{progName(p.program)}
                  <span className="font-normal text-slate-500">· {ls.length} baris</span></button></td>
                {nums(p)}
                <td className={cn(cellR, 'bg-amber-50/60')}><Num n={p.estimate} unit={1} /></td>
                <td className={cn(cellR, 'bg-violet-50 text-violet-900')}><Num n={p.prognosis} unit={1} /></td>
                <td className={cellR}><Akhir n={p.akhir} /></td>
              </tr>
              {isOpen && ls.map((l) => <tr key={l.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="py-1.5 pl-9 pr-3" title={l.label}><div className="max-w-[36rem] truncate">
                  <span className={cn('mr-2 rounded px-1.5 py-0.5 text-[11px] font-semibold', SOURCE_TONE[l.source_code] ?? 'bg-slate-100 text-slate-800')}>{l.source_code}{l.kind === 'saldo_kas' ? ` ${BUDGET_KIND_LABEL[l.kind as BudgetKind]}` : ''}</span>
                  <span className="font-mono text-xs text-slate-500">{l.mak}</span> <span className="text-slate-700">{l.detail}</span>
                </div></td>
                {nums(l)}
                <td className={cellR}><span className="text-slate-300">–</span></td><td className={cellR}><span className="text-slate-300">–</span></td><td className={cellR}><span className="text-slate-300">–</span></td>
              </tr>)}
            </Fragment>;
          })}
          <tr className="border-t-2 border-slate-300 bg-navy-900 font-bold text-white">
            <td className="px-3 py-2">Total</td>{[r.total.pagu, r.total.paid, r.total.proses, r.total.sisa, r.total.estimate, r.total.prognosis, r.total.akhir].map((v, i) => <td key={i} className={cellR}>{full(v)}</td>)}
          </tr>
        </tbody>
      </table>
    </Card>
    <p className="mb-6 text-xs text-slate-500">Estimasi dihitung per kontrak lalu dijumlah per program; pembagian ke DIPA atau Saldo Kas ditentukan saat tagihan datang. Klik program untuk melihat baris anggarannya.</p>
  </>;
}

function Monthly({ r }: { r: PpkReport }) {
  const rows = [...r.programs, r.total];
  const cell = (m: ReportTotal['months'][number]) => {
    const real = m.paid + m.proses;
    return <td key={m.month} className={cn('min-w-[8.5rem] px-2 py-1.5 text-right tabular-nums',
      !real && m.estimate ? 'bg-amber-50 italic text-amber-900' : m.proses ? 'bg-orange-50' : real ? 'bg-sky-50/70' : '')}>
      <Num n={real || m.estimate} unit={1} />
      {!!m.proses && <div className="text-[10px] text-orange-700">proses {full(m.proses)}</div>}
      {!!real && !!m.estimate && <div className="text-[10px] italic text-amber-800">+ est. {full(m.estimate)}</div>}
    </td>;
  };
  return <>
    <h2 className="mb-1 text-sm font-semibold text-slate-700">Per bulan layanan <span className="font-normal text-slate-400">(tagihan multi-bulan dibagi rata per bulan)</span></h2>
    <div className="mb-2 flex gap-2 text-xs"><span className="rounded bg-sky-100 px-2 py-0.5">dibayar</span><span className="rounded bg-orange-100 px-2 py-0.5">ada tagihan dalam proses</span><span className="rounded bg-amber-100 px-2 py-0.5 italic">estimasi</span></div>
    <Card className="mb-6 overflow-auto">
      <table className="w-full text-[13px]">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700"><tr>
          <th className="sticky left-0 bg-slate-50 px-3 py-2 text-left">Program</th>{MONTH_LABEL.map((m) => <th key={m} className="px-2 py-2 text-right">{m}</th>)}<th className="px-3 py-2 text-right">Total s.d. {MONTH_LABEL[Number(r.until.slice(5)) - 1]}</th>
        </tr></thead>
        <tbody>{rows.map((p) => <tr key={p === r.total ? 'Total' : p.program} className={cn('border-t border-slate-100', p === r.total && 'font-bold')}>
          <td className="sticky left-0 whitespace-nowrap bg-white px-3 py-1.5 font-semibold">{p === r.total ? 'Total' : progName(p.program)}</td>
          {p.months.map(cell)}
          <td className={cn(cellR, 'font-semibold')}><Num n={p.prognosis} unit={1} /></td>
        </tr>)}</tbody>
      </table>
    </Card>
  </>;
}

function Rpd({ r }: { r: PpkReport }) {
  const k = Number(r.cutoff.slice(5)) - 1;
  return <>
    <h2 className="mb-2 text-sm font-semibold text-slate-700">RPD vs realisasi s.d. {MONTH_LABEL[k]} <span className="font-normal text-slate-400">(deviasi + = realisasi di atas rencana)</span></h2>
    <Card className="mb-6 overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700"><tr>
          <th className="px-3 py-2 text-left">Baris anggaran</th><th className="px-3 py-2 text-right">Total RPD</th><th className="px-3 py-2 text-right">RPD s.d. {MONTH_LABEL[k]}</th>
          <th className="px-3 py-2 text-right">Realisasi s.d. {MONTH_LABEL[k]}</th><th className="px-3 py-2 text-right">Deviasi</th>
        </tr></thead>
        <tbody>{r.lines.map((l) => <tr key={l.id} className="border-t border-slate-100">
          <td className="px-3 py-1.5"><span className="mr-1 text-xs font-semibold text-slate-500">{progName(l.program)}</span>{l.label}</td>
          {l.plan ? <><td className={cellR}><Num n={l.plan} unit={1} /></td><td className={cellR}><Num n={l.plan_to_cutoff} unit={1} /></td></> : <td colSpan={2} className="px-3 py-1.5 text-right text-xs italic text-slate-400">RPD belum diisi</td>}
          <td className={cellR}><Num n={l.actual_to_cutoff} unit={1} /></td><td className={cellR}><Num n={l.actual_to_cutoff - l.plan_to_cutoff} unit={1} signed /></td>
        </tr>)}</tbody>
      </table>
    </Card>
  </>;
}

function Lanjutan({ r }: { r: PpkReport }) {
  return <>
    <h2 className="mb-1 text-sm font-semibold text-slate-700">Rencana lanjutan dalam estimasi</h2>
    <p className="mb-2 text-xs text-slate-500">Kontrak ini selesai sebelum Desember; estimasi menganggapnya berlanjut dengan nilai tagihan bulan terakhir. Bila tidak berlanjut, ubah status kontrak menjadi Selesai.</p>
    <Card className="mb-6 overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700"><tr>
          <th className="px-3 py-2 text-left">Program</th><th className="px-3 py-2 text-left">Nomor kontrak</th><th className="px-3 py-2 text-left">Penyedia</th><th className="px-3 py-2 text-left">Selesai</th>
          <th className="px-3 py-2 text-left">Tagihan terakhir</th><th className="px-3 py-2 text-right">Nilai per bulan</th><th className="px-3 py-2 text-right">Estimasi lanjutan</th>
        </tr></thead>
        <tbody>{r.lanjutan.map((c) => <tr key={c.id} className="border-t border-slate-100">
          <td className="px-3 py-1.5">{progName(c.program)}</td><td className="px-3 py-1.5">{c.contract_number}</td><td className="px-3 py-1.5">{c.vendor_name}</td>
          <td className="px-3 py-1.5">{c.effective_end}</td><td className="px-3 py-1.5">{MONTH_LABEL[Number(c.last_billed.slice(5)) - 1]} {c.last_billed.slice(0, 4)}</td>
          <td className={cellR}>{rp(c.monthly)}</td><td className={cn(cellR, 'font-semibold')}>{rp(c.amount)}</td>
        </tr>)}</tbody>
      </table>
    </Card>
  </>;
}

function Ending({ r }: { r: PpkReport }) {
  return <>
    <h2 className="mb-2 text-sm font-semibold text-slate-700">Kontrak aktif yang selesai s.d. 2 bulan ke depan</h2>
    <Card className="overflow-auto">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs font-semibold text-slate-700"><tr>
          <th className="px-3 py-2 text-left">Nomor kontrak</th><th className="px-3 py-2 text-left">Project</th><th className="px-3 py-2 text-left">Penyedia</th><th className="px-3 py-2 text-left">Selesai</th><th className="px-3 py-2 text-right">Sisa kontrak</th>
        </tr></thead>
        <tbody>{r.ending.map((c) => { const d = daysUntil(c.effective_end); return (
          <tr key={c.id} className="border-t border-slate-100 hover:bg-slate-50">
            <td className="px-3 py-2">{c.contract_number}</td>
            <td className="px-3 py-2">{c.project ? <span className="whitespace-nowrap rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-semibold text-indigo-800">{c.project}</span> : <span className="text-slate-400">—</span>}</td>
            <td className="px-3 py-2">{c.vendor_name}</td>
            <td className="whitespace-nowrap px-3 py-2">{c.effective_end}{' '}
              <span className={cn('ml-1 rounded-full px-2 py-0.5 text-xs font-semibold', d < 0 ? 'bg-slate-200 text-slate-700' : d <= 30 ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900')}>{d < 0 ? `lewat ${-d} hari` : `${d} hari lagi`}</span></td>
            <td className={cn(cellR, c.sisa_kontrak > 0 ? 'font-semibold text-navy-900' : 'text-slate-400')}>{rp(c.sisa_kontrak)}</td>
          </tr>); })}
        </tbody>
      </table>
    </Card>
  </>;
}

/** Laporan PowerPoint/PDF dari template resmi BAKTI; angka = laporan yang sedang tampil (tahun, bulan laporan, periode). */
function PptDialog({ r, fyId, onClose }: { r: PpkReport; fyId: string; onClose: () => void }) {
  const { toast } = useFeedback();
  const tpl = useAsync(() => api.ppk.reports.templateStatus(), []);
  const [o, setO] = useState({ title: `LAPORAN MONITORING ANGGARAN PPK TA ${r.year}`, meeting: '', date: formatDateID(jakartaToday()), program: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof o) => (e: { target: { value: string } }) => setO((x) => ({ ...x, [k]: e.target.value }));
  const upload = async () => {
    try { const x = await api.ppk.reports.setTemplate(); if (x) { tpl.reload(); toast('Template PowerPoint disimpan.', 'success'); } } catch (e) { toast(errMsg(e), 'error'); }
  };
  const make = async (format: 'pptx' | 'pdf') => {
    setBusy(true);
    try {
      const x = await api.ppk.reports.ppt({ fiscal_year_id: fyId, cutoff: r.cutoff, until: r.until, program: o.program === '' ? null : o.program, title: o.title, meeting: o.meeting, date: o.date, format });
      if (!x.canceled) toast(`Tersimpan: ${x.path}`, 'success');
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent title="Laporan PowerPoint" description={`Angka sama dengan halaman ini: TA ${r.year}, realisasi s.d. ${MONTH_LABEL[Number(r.cutoff.slice(5)) - 1]}, prognosis s.d. ${MONTH_LABEL[Number(r.until.slice(5)) - 1]}.`}
        footer={<><Button variant="outline" onClick={onClose}>Tutup</Button>
          <Button variant="outline" disabled={busy || !tpl.data?.set} onClick={() => make('pdf')}>{busy ? 'Membuat…' : 'Unduh PDF'}</Button>
          <Button disabled={busy || !tpl.data?.set} onClick={() => make('pptx')}>{busy ? 'Membuat…' : 'Unduh PowerPoint'}</Button></>}>
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 p-2 text-sm">
            <span>{tpl.data?.set ? `Template resmi terpasang (${tpl.data.updated_at?.slice(0, 10)}).` : 'Template resmi belum diunggah.'}</span>
            <Button size="sm" variant="outline" onClick={upload}>{tpl.data?.set ? 'Ganti template' : 'Unggah template (.pptx)'}</Button>
          </div>
          <Field label="Judul presentasi"><Input value={o.title} onChange={set('title')} maxLength={200} /></Field>
          <Field label="Rapat"><Input value={o.meeting} onChange={set('meeting')} maxLength={200} placeholder="mis. Koordinasi PPK" /></Field>
          <Field label="Tanggal"><Input value={o.date} onChange={set('date')} maxLength={60} /></Field>
          <Field label="Program">
            <Select value={o.program} onChange={set('program')}>
              <option value="">Semua program</option>
              {r.programs.filter((p) => p.program).map((p) => <option key={p.program} value={p.program}>{p.program}</option>)}
            </Select>
          </Field>
        </div>
      </DialogContent>
    </Dialog>
  );
}
