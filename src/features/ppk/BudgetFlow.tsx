import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { useAsync } from '@/hooks/useAsync';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { BUDGET_KIND_LABEL, addContractRow, contractRows, type BudgetLine } from '@shared/ppk/budget';
import type { AllocationRow } from '@shared/ppk/contracts';
import { formatRupiah } from '@shared/ppk/money';
import { RupiahInput, rp } from './inputs';

/** Ringkasan alur satu TA: pagu → kontrak → tagihan. Dihitung dari query yang sama dengan halamannya. */
export function useBudgetFlow(fyId: string, enabled: boolean) {
  return useAsync(async () => {
    if (!enabled || !fyId) return null;
    const [lines, contracts, bills] = await Promise.all([api.ppk.budget.list({ fiscal_year_id: fyId }), api.ppk.contracts.list({ fiscal_year_id: fyId }), api.ppk.bills.list({ fiscal_year_id: fyId })]);
    const live = contracts.filter((c) => c.status === 'aktif' || c.status === 'selesai'); const sent = bills.filter((b) => b.status !== 'dibatalkan');
    const filled = lines.filter((l) => l.pagu_terakhir > 0);
    return {
      fyId, lines, filled: filled.length, pagu: filled.reduce((a, l) => a + l.pagu_terakhir, 0), free: filled.reduce((a, l) => a + l.sisa, 0), short: lines.filter((l) => l.sisa < 0).length,
      contracts: live.length, drafts: contracts.filter((c) => c.status === 'draft').length, value: live.reduce((a, c) => a + c.ta_value, 0),
      bills: sent.length, billed: sent.reduce((a, b) => a + b.total, 0)
    };
  }, [fyId, enabled]);
}
export type BudgetFlow = NonNullable<ReturnType<typeof useBudgetFlow>['data']>;

/** Tiga langkah di atas halaman Anggaran, Kontrak, dan Tagihan. Langkah yang belum terbuka menjelaskan syaratnya. */
export function FlowSteps({ at, flow, onNavigate }: { at: 1 | 2 | 3; flow: BudgetFlow; onNavigate?: () => void }) {
  const steps = [
    { to: '/ppk/anggaran', label: 'Pagu', open: true, done: flow.pagu > 0, text: flow.pagu ? [formatRupiah(flow.pagu), `tersedia ${formatRupiah(flow.free)}`] : ['Belum ada pagu'] },
    { to: '/ppk/kontrak', label: 'Kontrak', open: flow.pagu > 0, done: flow.contracts > 0,
      text: !flow.pagu ? ['Terbuka setelah pagu diisi'] : [flow.contracts ? `${flow.contracts} kontrak · ${formatRupiah(flow.value)}` : 'Belum ada kontrak aktif', ...(flow.drafts ? [`${flow.drafts} draf belum aktif`] : [])] },
    { to: '/ppk/tagihan', label: 'Tagihan', open: flow.contracts > 0, done: false,
      text: !flow.contracts ? ['Terbuka setelah ada kontrak aktif'] : [flow.bills ? `${flow.bills} tagihan · ${formatRupiah(flow.billed)}` : 'Belum ada tagihan'] }
  ];
  return (
    <ol className="mb-4 grid gap-2 md:grid-cols-3 md:gap-3" aria-label="Urutan pengisian">
      {steps.map((s, i) => {
        const on = at === i + 1;
        return (
          <li key={s.to}>
            <Link to={s.to} onClick={on ? onNavigate : undefined} aria-current={on ? 'step' : undefined}
              className={cn('flex h-full items-start gap-3 rounded-lg border p-3', on ? 'border-2 border-blue-700 bg-blue-50' : s.open ? 'border-slate-200 bg-white hover:bg-slate-50' : 'border-slate-200 bg-slate-50')}>
              <span className={cn('grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold', on ? 'bg-blue-700 text-white' : s.done ? 'bg-green-700 text-white' : 'bg-slate-200 text-slate-600')}>{s.done && !on ? <Check size={16} /> : i + 1}</span>
              <span className={cn('min-w-0 text-sm', s.open ? 'text-slate-700' : 'text-slate-500')}><b className="block text-navy-900">{s.label}</b>
                {s.text.map((t) => <span key={t} className="block tabular-nums">{t}</span>)}</span>
            </Link>
          </li>);
      })}
    </ol>
  );
}

/** Keadaan terkunci: langkah sebelumnya belum selesai. */
export function LockedStep({ title, text, to, action }: { title: string; text: string; to: string; action: string }) {
  return (
    <Card className="mb-4 px-6 py-10 text-center">
      <h2 className="text-lg font-bold text-navy-900">{title}</h2>
      <p className="mx-auto mb-4 mt-2 max-w-lg text-sm text-slate-600">{text}</p>
      <Button asChild><Link to={to}>{action}</Link></Button>
    </Card>
  );
}

/** Pagu yang masih bisa dipakai kontrak ini: sisa pagu ditambah porsi kontrak ini sendiri (bila sudah dihitung). */
export type FreeOf = (id: string) => number;
export const paguFree = (lines: BudgetLine[], own: Map<string, number>): FreeOf => (id) => (lines.find((l) => l.id === id)?.sisa ?? 0) + (own.get(id) ?? 0);
const lineName = (l: BudgetLine) => l.output_detail || l.mak_name || l.program_code;

/** Pilih satu atau beberapa baris pagu. Satu baris = seluruh nilai kontrak; lebih dari satu = nilai per baris diisi. */
export function PaguPicker({ lines, rows, need, free, onChange }: { lines: BudgetLine[]; rows: AllocationRow[]; need: number; free: FreeOf; onChange: (rows: AllocationRow[], added?: BudgetLine) => void }) {
  const shown = contractRows(rows, need);
  return (
    <div className="grid gap-2">
      {lines.map((l) => {
        const r = shown.find((x) => x.budget_line_id === l.id); const left = free(l.id);
        return (
          <div key={l.id} className={cn('rounded-lg border p-3', r ? 'border-2 border-blue-700 bg-blue-50' : 'border-slate-300 bg-white')}>
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-1 h-4 w-4 accent-blue-700" checked={!!r}
                onChange={() => (r ? onChange(rows.filter((x) => x.budget_line_id !== l.id)) : onChange(addContractRow(rows, l.id, need || 0, free), l))} />
              <span className="min-w-0 flex-1 text-sm"><b className="text-navy-900">{lineName(l)}</b> <span className="font-mono text-xs text-slate-600 [overflow-wrap:anywhere]">{l.mak}</span>
                <span className="block text-xs text-slate-500">{l.source_code} · {BUDGET_KIND_LABEL[l.kind]}</span></span>
              <span className="shrink-0 text-right text-sm">{left > 0 ? <><span className="block text-xs text-slate-500">Tersedia</span><b className="tabular-nums">{formatRupiah(left)}</b></> : <Badge tone="red">Pagu habis</Badge>}</span>
            </label>
            {r && rows.length > 1 && (
              <div className="mt-2 flex items-center justify-end gap-2 text-sm"><span className="text-slate-600">Dipakai</span>
                <div className="w-52"><RupiahInput aria-label={`Nilai dari ${lineName(l)}`} value={Number.isSafeInteger(r.amount) ? r.amount : null}
                  onChange={(n) => onChange(rows.map((x) => (x.budget_line_id === l.id ? { ...x, amount: n ?? NaN } : x)))} /></div></div>)}
          </div>);
      })}
    </div>
  );
}

/** Hasil cek: cocok dengan nilai kontrak dan tidak melebihi pagu. */
export function checkPagu(rows: AllocationRow[], need: number, free: FreeOf) {
  const shown = contractRows(rows, need);
  const total = shown.reduce((a, r) => a + (Number.isSafeInteger(r.amount) ? r.amount : 0), 0);
  const short = shown.reduce((a, r) => a + Math.max(0, (r.amount || 0) - Math.max(0, free(r.budget_line_id))), 0);
  const valid = Number.isSafeInteger(need) && need > 0 && !!shown.length && shown.every((r) => Number.isSafeInteger(r.amount) && r.amount > 0);
  return { rows: shown, total, short, valid, equal: total === need, ok: valid && total === need && !short };
}

/** Panel "Cek pagu": hitungan pagu per baris yang dipilih. */
export function PaguCheck({ lines, rows, need, free }: { lines: BudgetLine[]; rows: AllocationRow[]; need: number; free: FreeOf }) {
  const c = checkPagu(rows, need, free);
  const item = (label: string, n: number, minus = false, strong = false) => (
    <div className={cn('flex justify-between gap-4 py-1', strong && 'border-t border-slate-300 font-bold text-navy-900')}><dt>{label}</dt><dd className="tabular-nums">{minus && n > 0 ? '−' : ''}{rp(n)}</dd></div>);
  return (
    <Card className="p-4">
      <h3 className="mb-2 font-semibold text-navy-900">Cek pagu</h3>
      {!rows.length && <p className="text-sm text-slate-500">Pilih sumber pagu dulu.</p>}
      {c.rows.map((r) => {
        const l = lines.find((x) => x.id === r.budget_line_id); if (!l) return null;
        const left = free(l.id); const mine = Number.isSafeInteger(r.amount) ? r.amount : 0;
        return <dl key={l.id} className="mb-3 text-sm">
          {item(`Pagu ${lineName(l)} (${l.source_code})`, l.pagu_terakhir)}{item('Kontrak lain', l.pagu_terakhir - left, true)}{item('Kontrak ini', mine, true)}{item('Sisa pagu', left - mine, false, true)}
        </dl>;
      })}
      {!!rows.length && c.valid && (!c.equal ? <Badge tone="amber">Total dari pagu {formatRupiah(c.total)}, harus {formatRupiah(need)}</Badge>
        : c.short ? <Badge tone="red">Pagu kurang {formatRupiah(c.short)}</Badge> : <Badge tone="green">Pagu cukup</Badge>)}
      {!!rows.length && !c.valid && <p className="text-sm text-slate-500">{need > 0 ? 'Isi rupiah yang dipakai di tiap pagu yang dicentang.' : 'Isi nilai kontrak untuk mengecek pagu.'}</p>}
    </Card>
  );
}
