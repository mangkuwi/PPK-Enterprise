import { useState } from 'react';
import { Badge, Card } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { jakartaToday } from '@shared/date';
import { BUDGET_KIND_LABEL, unfilledLines, type BudgetLine } from '@shared/ppk/budget';
import { formatRupiah } from '@shared/ppk/money';
import { RupiahInput, rp } from './inputs';

/** Isi pagu TA baru: susunan baris dari TA sebelumnya, nilainya diisi dari DIPA. Baris yang dikosongkan bisa diisi kemudian. */
export function FillPagu({ fiscalYearId, year, lineCount, onSaved, onAdd }: { fiscalYearId: string; year: number; lineCount: number; onSaved: () => void; onAdd: () => void }) {
  const { toast } = useFeedback();
  const src = useAsync(async () => {
    const all = await api.ppk.budget.list({ include_inactive: true });
    const from = Math.max(0, ...all.filter((l) => l.year < year && l.is_active).map((l) => l.year));
    const current = all.filter((l) => l.fiscal_year_id === fiscalYearId);
    return { from, empty: !current.some((l) => l.is_active), rows: unfilledLines(all.filter((l) => l.year === from), current) };
  }, [fiscalYearId, year, lineCount]);
  const [opened, setOpened] = useState(false);
  const [doc, setDoc] = useState(''); const [date, setDate] = useState(jakartaToday());
  const [vals, setVals] = useState<Record<string, number | null>>({});
  const [busy, setBusy] = useState(false);
  if (!src.data) return null;
  const { from, rows, empty } = src.data;
  if (!rows.length) return empty ? (
    <Card className="mb-4 p-6 text-center text-sm text-slate-600"><p className="mb-3">Belum ada baris anggaran TA sebelumnya untuk disalin. Tambahkan baris pagu TA {year} satu per satu.</p>
      <Button onClick={onAdd}>Tambah baris pagu</Button></Card>) : null;
  if (!empty && !opened) return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
      <span>{rows.length} baris TA {from} belum punya pagu TA {year}, jadi belum bisa dipakai kontrak.</span>
      <Button size="sm" variant="outline" onClick={() => setOpened(true)}>Isi pagu yang belum ada</Button>
    </div>);
  const filled = rows.filter((l) => (vals[l.id] ?? 0) > 0);
  const total = filled.reduce((a, l) => a + vals[l.id]!, 0);
  const save = async () => {
    setBusy(true);
    try {
      await api.ppk.budget.fill({ fiscal_year_id: fiscalYearId, source_document: doc, effective_date: date, rows: filled.map((l) => ({ from_line_id: l.id, amount: vals[l.id]! })) });
      toast(`Pagu TA ${year} disimpan (${filled.length} baris).`, 'success'); setVals({}); setOpened(false); src.reload(); onSaved();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const name = (l: BudgetLine) => l.output_detail || l.mak_name || l.program_code;
  return (
    <section className="mb-5" aria-label={`Isi pagu TA ${year}`}>
      <Card className="mb-3 grid gap-3 p-4 md:grid-cols-2">
        <Field label="Nomor DIPA / dokumen sumber" required><Input value={doc} onChange={(e) => setDoc(e.target.value)} /></Field>
        <Field label="Tanggal berlaku" required><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </Card>
      <Card>
        <ul>
          <li className="hidden grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_11rem_13rem_9.5rem] gap-3 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-600 md:grid">
            <span>Program / MAK</span><span>Sumber dana</span><span className="text-right">Pagu akhir TA {from}</span><span className="text-right">Pagu TA {year}</span><span>Status</span></li>
          {rows.map((l) => (
            <li key={l.id} className="grid grid-cols-2 items-center gap-x-3 gap-y-1 border-b border-slate-100 px-4 py-3 text-sm last:border-0 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_11rem_13rem_9.5rem]">
              <div className="col-span-2 min-w-0 md:col-span-1"><b className="text-navy-900">{name(l)}</b><div className="font-mono text-xs text-slate-500 [overflow-wrap:anywhere]">{l.mak}</div></div>
              <div>{l.source_code} · {BUDGET_KIND_LABEL[l.kind]}</div>
              <div className="text-right tabular-nums"><span className="block text-xs text-slate-500 md:hidden">Akhir TA {from}</span>{rp(l.pagu_terakhir)}</div>
              <div className="col-span-2 md:col-span-1"><RupiahInput aria-label={`Pagu TA ${year} ${name(l)} ${l.source_code} ${BUDGET_KIND_LABEL[l.kind]}`} placeholder="Belum diisi" value={vals[l.id] ?? null} onChange={(n) => setVals((v) => ({ ...v, [l.id]: n }))} /></div>
              <div className="col-span-2 md:col-span-1">{(vals[l.id] ?? 0) > 0 ? <Badge tone="green">Siap dipakai</Badge> : <Badge tone="amber">Belum bisa dikontrak</Badge>}</div>
            </li>))}
        </ul>
      </Card>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <Button disabled={busy || !filled.length || !doc.trim() || !date} onClick={save}>{busy ? 'Menyimpan…' : `Simpan pagu TA ${year}`}</Button>
        <Button variant="outline" onClick={onAdd}>Tambah baris</Button>
        {!empty && <Button variant="ghost" onClick={() => setOpened(false)}>Tutup</Button>}
        <span className="text-sm text-slate-600">{filled.length} dari {rows.length} baris terisi · <b className="tabular-nums">{formatRupiah(total)}</b>. Susunan baris disalin dari TA {from}; nilainya tidak ikut disalin.</span>
      </div>
    </section>
  );
}
