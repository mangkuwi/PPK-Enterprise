import { Fragment, useState, type ReactNode } from 'react';
import { Ban, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Badge, Card, Empty, PageHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync, useDebounced } from '@/hooks/useAsync';
import { cn } from '@/lib/utils';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { PpkGate } from '@/features/ppk/PpkGate';
import { ReasonDialog, RupiahInput, rp, useWarnings } from '@/features/ppk/inputs';
import { useFiscalYears } from '@/features/ppk/fiscalYear';
import { api } from '@/services/api';
import { RelatedDocs } from '@/features/ppk/RelatedDocs';
import { Num } from '@/features/ppk/Num';
import { ExportButton, ProjectFilter, SlashWrap, TBL, ImportButton } from '@/features/ppk/table';
import { budgetLabel, strictYear } from '@shared/ppk/budget';
import { FlowSteps, LockedStep, useBudgetFlow } from '@/features/ppk/BudgetFlow';
import { ContinueContractDialog, ContractForm, ContractPaguForm } from '@/features/ppk/ContractForms';
import { apMonthly, formatUsd, parseUsdInput } from '@shared/ppk/apSatria';
import { formatKurs, parseKursInput } from '@shared/jisdor';
import {
  CONTRACT_NEXT, CONTRACT_STATUS_LABEL, CONTRACT_TYPE_LABEL, contractProject, projectMatches, daysUntil, monthsBetween, splitEven,
  type AddendumInput, type AllocationRow, type Contract, type ContractDetail, type ContractStatus, type ScheduleRow, type YearValueRow
} from '@shared/ppk/contracts';

/** Kolom Project sempit agar nomor kontrak dan angka tetap muat di layar. */
const PROJECT_COL = 'w-36 min-w-36 max-w-36';
const TONE: Record<ContractStatus, 'slate' | 'green' | 'navy' | 'red'> = { draft: 'slate', aktif: 'green', selesai: 'navy', dibatalkan: 'red' };

/** Badge sisa waktu untuk kontrak aktif yang berakhir ≤ 30 hari lagi atau sudah lewat. */
function EndBadge({ c }: { c: Contract }) {
  if (c.status !== 'aktif') return null;
  const d = daysUntil(c.effective_end);
  if (d > 30) return null;
  return <Badge tone={d < 0 ? 'red' : 'amber'} className="ml-2">{d < 0 ? `Lewat ${-d} hari` : d === 0 ? 'Berakhir hari ini' : `${d} hari lagi`}</Badge>;
}

export default function ContractsPage() {
  const { can } = usePpkAccess();
  const { id: fyId, year } = useFiscalYears();
  const strict = strictYear(year);
  const flow = useBudgetFlow(fyId, strict);
  const [status, setStatus] = useState<ContractStatus | 'semua'>('semua');
  const [search, setSearch] = useState(''); const q = useDebounced(search);
  const [project, setProject] = useState('');
  const list = useAsync(() => (fyId ? api.ppk.contracts.list({ fiscal_year_id: fyId, status, search: q }) : Promise.resolve([])), [fyId, status, q]);
  const shown = list.data?.filter((c) => projectMatches(contractProject(c), project));
  const [form, setForm] = useState<Contract | 'new' | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  // Lanjutan TA sebelumnya: id kontrak yang diubah, atau '' = pilih dulu.
  const [cont, setCont] = useState<string | null>(null);
  const reload = () => { list.reload(); flow.reload(); before.reload(); };
  const before = useAsync(async () => {
    if (!strict || !fyId) return [];
    const [all, here] = await Promise.all([api.ppk.contracts.list(), api.ppk.contracts.list({ fiscal_year_id: fyId })]);
    const have = new Set(here.map((c) => c.id));
    return all.filter((c) => c.year < year && !have.has(c.id) && (c.status === 'aktif' || c.status === 'selesai'));
  }, [fyId, strict, year]);
  const locked = !!flow.data && !flow.data.pagu;
  // Kontrak tahun jamak dan KPBU hampir pasti berlanjut, jadi ditawarkan langsung.
  const ongoing = (before.data ?? []).filter((c) => c.status === 'aktif' && (c.contract_type === 'kpbu' || (c.is_multi_year && (c.term_end ?? '') >= `${year}-01-01`)));

  if (strict && flow.data && form && (form === 'new' || (form.status === 'draft' && !form.continued))) return (
    <Page><PpkGate>
      <ContractPaguForm fiscalYearId={fyId} year={year} lines={flow.data.lines} contract={form === 'new' ? null : form} onClose={() => setForm(null)}
        onSaved={(c) => { setForm(null); reload(); setOpen(c.id); }} />
    </PpkGate></Page>
  );

  return (
    <Page>
      <PpkGate>
        <PageHeader title={strict ? `Kontrak TA ${year}` : 'Database Kontrak'} subtitle={strict ? 'Kontrak dibuat dari pagu yang tersedia.' : 'Kontrak induk, addendum, jadwal nilai per bulan, dan pembebanan ke anggaran.'}
          actions={<>
            <ExportButton run={() => api.ppk.contracts.exportXlsx({ fiscal_year_id: fyId, status, search: q, project })} disabled={!shown?.length} />
            {can('master') && <ImportButton modul="kontrak" />}
            {strict && can('write') && <Button variant="outline" disabled={!flow.data?.pagu || !before.data?.length} onClick={() => setCont('')}>Lanjutkan kontrak lama</Button>}
            {can('write') && <Button onClick={() => setForm('new')} disabled={!fyId || (strict && !flow.data?.pagu)}><Plus size={16} />Tambah Kontrak</Button>}
          </>} />
        {flow.data && <FlowSteps at={2} flow={flow.data} />}
        {locked && <LockedStep title={`Isi pagu TA ${year} dulu`} text="Kontrak baru membutuhkan pagu sebagai dasar. Setelah pagu disimpan, tombol Tambah Kontrak aktif di halaman ini." to="/ppk/anggaran" action={`Isi pagu TA ${year}`} />}
        {strict && !!ongoing.length && (
          <Card className="mb-4 p-4">
            <h2 className="mb-1 font-semibold text-navy-900">Kontrak tahun jamak dari TA sebelumnya</h2>
            <p className="mb-2 text-sm text-slate-500">Nomor kontrak tetap sama. Nilai TA {year} dan pagunya diisi terpisah.</p>
            <ul className="divide-y divide-slate-100">{ongoing.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 [overflow-wrap:anywhere]"><b className="text-navy-900">{contractProject(c) || c.contract_number}</b> ({CONTRACT_TYPE_LABEL[c.contract_type]})<span className="block text-xs text-slate-500">{c.contract_number} · {c.vendor_name}</span></span>
                {can('write') && <Button size="sm" variant="outline" disabled={locked} onClick={() => setCont(c.id)}>Lanjutkan ke TA {year}</Button>}
              </li>))}</ul>
          </Card>)}
        <div className={cn('mb-4 flex flex-wrap gap-3', locked && !list.data?.length && status === 'semua' && !search && 'hidden')}>
          <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value as ContractStatus | 'semua')} aria-label="Filter status">
            <option value="semua">Semua status</option>
            {Object.entries(CONTRACT_STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
          <ProjectFilter projects={list.data?.map(contractProject) ?? []} value={project} onChange={setProject} />
          <Input className="max-w-sm" placeholder="Cari nomor, uraian, project, atau penyedia" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Cari kontrak" />
        </div>
        {list.error && <Empty>{list.error}</Empty>}
        {shown && !shown.length && !locked && <Empty>Belum ada kontrak{search || project ? ' yang cocok' : ''} untuk tahun ini.</Empty>}
        {!!shown?.length && (() => {
          const rows = shown; const live = rows.filter((c) => c.status !== 'dibatalkan');
          const sum = (k: 'ta_value' | 'billed' | 'paid' | 'sisa_kontrak') => live.reduce((a, c) => a + c[k], 0);
          return <>
            <p className="mb-2 text-xs text-slate-500">{rows.length} kontrak · angka dalam Rupiah penuh · klik baris untuk detail.</p>
            <Card className={TBL.card}>
              <table className={TBL.table}>
                <thead className={TBL.head}><tr>
                  <th className={cn(TBL.th, TBL.first, PROJECT_COL, 'z-30 bg-slate-50')}>Project</th><th className={TBL.th}>Nomor kontrak</th><th className={TBL.th}>Penyedia</th><th className={TBL.th}>Uraian</th>
                  <th className={TBL.thNum}>{strict ? `Nilai TA ${year}` : 'Nilai terakhir'}</th><th className={TBL.thNum}>Tertagih</th><th className={TBL.thNum}>Dibayar</th><th className={cn(TBL.thNum, 'bg-sky-100 text-navy-900')}>Sisa kontrak</th>
                  <th className={TBL.th}>Status / selesai</th>
                </tr></thead>
                <tbody>{rows.map((c) => (
                  <tr key={c.id} className={cn(TBL.row, 'cursor-pointer', c.status === 'dibatalkan' && 'text-slate-400')} onClick={() => setOpen(c.id)}>
                    <td className={cn(TBL.td, TBL.first, PROJECT_COL, 'font-semibold text-navy-900')}>{contractProject(c) || <span className="font-normal text-slate-400">—</span>}</td>
                    <td className={cn(TBL.td, 'min-w-56 max-w-64 [overflow-wrap:anywhere] font-medium text-navy-900')}><button className="text-left hover:underline" onClick={() => setOpen(c.id)}><SlashWrap text={c.contract_number} /></button>
                      {c.contract_type === 'kpbu' && <Badge className="ml-2">KPBU</Badge>}{c.continued && <Badge tone="navy" className="ml-2">Lanjutan TA {c.year}</Badge>}</td>
                    <td className={cn(TBL.td, 'min-w-40')}>{c.vendor_name}</td>
                    <td className={cn(TBL.td, 'min-w-72 max-w-md')}>{c.description}</td>
                    <td className={TBL.num}><Num n={c.ta_value} unit={1} />{c.addendum_count > 0 && <div className="text-xs text-slate-500">{c.addendum_count} addendum</div>}</td>
                    <td className={TBL.num}><Num n={c.billed} unit={1} /></td>
                    <td className={TBL.num}><Num n={c.paid} unit={1} /></td>
                    <td className={cn(TBL.num, 'bg-sky-50/60 font-medium', c.sisa_kontrak < 0 && 'text-red-700')}><Num n={c.sisa_kontrak} unit={1} /></td>
                    <td className={cn(TBL.td, 'whitespace-nowrap')}><Badge tone={TONE[c.status]}>{CONTRACT_STATUS_LABEL[c.status]}</Badge>
                      <div className="mt-1 text-xs text-slate-500">{c.effective_end}</div><div className="-ml-2"><EndBadge c={c} /></div></td>
                  </tr>))}
                </tbody>
                <tfoot><tr>
                  <td className={cn(TBL.foot, TBL.first, PROJECT_COL, 'z-30 bg-slate-100')}>Total {live.length} kontrak</td><td className={TBL.foot} colSpan={3}>tidak termasuk yang dibatalkan</td>
                  {(['ta_value', 'billed', 'paid', 'sisa_kontrak'] as const).map((k) => <td key={k} className={cn(TBL.foot, 'whitespace-nowrap text-right tabular-nums')}><Num n={sum(k)} unit={1} /></td>)}
                  <td className={TBL.foot} />
                </tr></tfoot>
              </table>
            </Card>
          </>;
        })()}
        {form && <ContractForm fiscalYearId={fyId} contract={form === 'new' ? null : form} onClose={() => setForm(null)}
          onSaved={(c) => { setForm(null); reload(); setOpen(c.id); }} />}
        {cont !== null && flow.data && <ContinueContractDialog fiscalYearId={fyId} year={year} lines={flow.data.lines} contractId={cont} candidates={before.data ?? []} onClose={() => setCont(null)}
          onSaved={(c) => { setCont(null); reload(); setOpen(c.id); }} />}
        {open && !form && cont === null && <ContractDetailDialog id={open} fyId={fyId} canWrite={can('write')} onClose={() => setOpen(null)} onEdit={(c) => setForm(c)} onChanged={reload} onContinue={setCont} />}
      </PpkGate>
    </Page>
  );
}

type Tab = 'ringkas' | 'addendum' | 'jadwal' | 'beban' | 'tahunan';

function ContractDetailDialog({ id, fyId, canWrite, onClose, onEdit, onChanged, onContinue }: { id: string; fyId: string; canWrite: boolean; onClose: () => void; onEdit: (c: Contract) => void; onChanged: () => void; onContinue: (id: string) => void }) {
  const { toast } = useFeedback();
  const d = useAsync(() => api.ppk.contracts.get(id, fyId), [id, fyId]);
  const [tab, setTab] = useState<Tab>('ringkas');
  const [cancel, setCancel] = useState(false);
  const refresh = () => { d.reload(); onChanged(); };
  const c = d.data?.contract;
  const editable = canWrite && !!c && (c.status === 'draft' || c.status === 'aktif');
  const move = async (to: ContractStatus, reason = '') => {
    try { await api.ppk.contracts.setStatus(id, to, reason); toast(`Status kontrak: ${CONTRACT_STATUS_LABEL[to]}.`, 'success'); setCancel(false); refresh(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const tabs: Array<[Tab, string]> = [['ringkas', 'Ringkasan'], ['addendum', `Addendum (${c?.addendum_count ?? 0})`], ['jadwal', 'Jadwal nilai'], ['beban', 'Pembebanan anggaran'], ...(c?.is_multi_year ? [['tahunan', 'Nilai per tahun'] as [Tab, string]] : [])];

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title={c ? `Kontrak ${c.contract_number}` : 'Kontrak'} description={c ? `${c.vendor_name} · TA ${c.ta_year}${c.continued ? ` (lanjutan TA ${c.year})` : ''}` : undefined}
        footer={c && canWrite && <>
          {c.continued && <Button variant="outline" onClick={() => onContinue(c.id)}>Ubah nilai dan pagu TA {c.ta_year}</Button>}
          {editable && <Button variant="outline" onClick={() => onEdit(c)}><Pencil size={15} />Ubah</Button>}
          {CONTRACT_NEXT[c.status].includes('dibatalkan') && <Button variant="outline" onClick={() => setCancel(true)}><Ban size={15} />Batalkan Kontrak</Button>}
          {c.status === 'draft' && <Button onClick={() => move('aktif')}>Aktifkan</Button>}
          {c.status === 'aktif' && <Button onClick={() => move('selesai')}>Tandai Selesai</Button>}
        </>}>
        {d.error && <Empty>{d.error}</Empty>}
        {c && d.data && <>
          <div className="mb-4 flex flex-wrap gap-1 border-b border-slate-200" role="tablist">
            {tabs.map(([k, label]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                className={cn('-mb-px border-b-2 px-3 py-2 text-sm font-medium', tab === k ? 'border-navy-800 text-navy-900' : 'border-transparent text-slate-500 hover:text-slate-800')}>{label}</button>
            ))}
          </div>
          {tab === 'ringkas' && <Summary c={c} />}
          {tab === 'addendum' && <Addendums detail={d.data} canWrite={editable} onChanged={refresh} />}
          {tab === 'jadwal' && <Schedule detail={d.data} canWrite={editable} onChanged={refresh} />}
          {tab === 'beban' && <Allocations detail={d.data} canWrite={editable && !c.continued} onChanged={refresh} />}
          {tab === 'tahunan' && <YearValues detail={d.data} canWrite={editable} onChanged={refresh} />}
        </>}
        {cancel && <ReasonDialog title="Batalkan kontrak?" message="Kontrak yang dibatalkan tidak dihitung sebagai komitmen anggaran dan tidak dapat diaktifkan lagi."
          confirmLabel="Batalkan Kontrak" onClose={() => setCancel(false)} onSubmit={(r) => move('dibatalkan', r)} />}
      </DialogContent>
    </Dialog>
  );
}

function Summary({ c }: { c: Contract }) {
  const row = (label: ReactNode, value: ReactNode) => <div className="flex justify-between gap-4 border-b border-slate-100 py-1.5"><dt className="text-slate-500">{label}</dt><dd className="text-right">{value}</dd></div>;
  return (
    <dl className="grid gap-x-8 text-sm md:grid-cols-2">
      <div>
        {row('Status', <><Badge tone={TONE[c.status]}>{CONTRACT_STATUS_LABEL[c.status]}</Badge><EndBadge c={c} /></>)}
        {row('Jenis', CONTRACT_TYPE_LABEL[c.contract_type])}
        {row('Program / kegiatan', `${c.program_code} · ${c.activity_name}`)}
        {row('Project', contractProject(c) || '—')}
        {row('Paket layanan', c.package_code ?? '—')}
        {row('Tanggal kontrak', c.contract_date)}
        {row('Masa pelaksanaan', `${c.start_date} s.d. ${c.effective_end}${c.effective_end !== c.end_date ? ` (awal ${c.end_date})` : ''}`)}
        {!!c.is_multi_year && row('Tahun jamak', `${c.term_start} s.d. ${c.term_end}`)}
      </div>
      <div>
        {row('Nilai kontrak awal', rp(c.initial_value))}
        {row('Perubahan addendum', rp(c.addendum_total))}
        {row(<strong>Nilai kontrak terakhir</strong>, <strong>{rp(c.latest_value)}</strong>)}
        {c.ta_value !== c.latest_value && row(<strong>Nilai TA {c.ta_year}</strong>, <strong>{rp(c.ta_value)}</strong>)}
        {row('Dibebankan ke anggaran', rp(c.allocated))}
        {row('Total jadwal', rp(c.scheduled))}
        {row('Tertagih', rp(c.billed))}
        {row('Terbayar', rp(c.paid))}
        {row(<strong>Sisa kontrak</strong>, <strong>{rp(c.sisa_kontrak)}</strong>)}
        {!!c.is_multi_year && row('Dibayar tahun lalu', rp(c.prior_year_paid))}
      </div>
      <div className="mt-3 md:col-span-2"><dt className="text-slate-500">Uraian</dt><dd className="whitespace-pre-wrap">{c.description}</dd></div>
      {c.notes && <div className="mt-3 md:col-span-2"><dt className="text-slate-500">Catatan</dt><dd className="whitespace-pre-wrap">{c.notes}</dd></div>}
      <div className="md:col-span-2"><RelatedDocs numbers={[c.contract_number, c.vendor_contract_number]} /></div>
      <p className="mt-3 text-xs text-slate-400 md:col-span-2">Dibuat {c.created_by}, {c.created_at.slice(0, 10)} · diubah {c.updated_by}, {c.updated_at.slice(0, 10)}</p>
    </dl>
  );
}

const EMPTY_ADD: AddendumInput = { addendum_number: '', addendum_date: '', value_change: 0, period_start: null, period_end: null, new_end_date: null, description: '' };

function Addendums({ detail, canWrite, onChanged }: { detail: ContractDetail; canWrite: boolean; onChanged: () => void }) {
  const { toast } = useFeedback(); const warn = useWarnings();
  const [a, setA] = useState<AddendumInput | null>(null);
  const [voiding, setVoiding] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api.ppk.contracts.addAddendum(detail.contract.id, a!); warn('Addendum dicatat.', r.warnings); setA(null); onChanged(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const d = (k: 'period_start' | 'period_end' | 'new_end_date') => ({ value: a?.[k] ?? '', onChange: (e: { target: { value: string } }) => setA({ ...a!, [k]: e.target.value || null }) });
  return <>
    {!detail.addendums.length && <p className="text-sm text-slate-500">Belum ada addendum.</p>}
    {!!detail.addendums.length && (
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600"><tr>
          <th className="px-3 py-2 text-left">Nomor</th><th className="px-3 py-2 text-left">Tanggal</th><th className="px-3 py-2 text-right">Perubahan nilai</th>
          <th className="px-3 py-2 text-left">Selesai baru</th><th className="px-3 py-2 text-left">Uraian</th><th />
        </tr></thead>
        <tbody>{detail.addendums.map((x) => (
          <tr key={x.id} className={cn('border-t border-slate-100', x.voided_at && 'text-slate-400 line-through')}>
            <td className="px-3 py-2">{x.addendum_number}</td><td className="px-3 py-2">{x.addendum_date}</td>
            <td className="px-3 py-2 text-right tabular-nums">{rp(x.value_change)}</td><td className="px-3 py-2">{x.new_end_date ?? '—'}</td>
            <td className="px-3 py-2">{x.description || '—'}{x.voided_at && <div className="text-xs no-underline">Dibatalkan {x.voided_by}: {x.void_reason}</div>}</td>
            <td className="px-3 py-2 text-right">{canWrite && !x.voided_at && (
              <Button size="icon" variant="ghost" title="Batalkan addendum" aria-label={`Batalkan addendum ${x.addendum_number}`} onClick={() => setVoiding(x.id)}><Trash2 size={15} /></Button>)}</td>
          </tr>))}</tbody>
      </table>
    )}
    {canWrite && !a && <Button className="mt-3" variant="outline" onClick={() => setA(EMPTY_ADD)}><Plus size={15} />Catat Addendum</Button>}
    {a && (
      <Card className="mt-4 p-4">
        <div className="grid gap-3 md:grid-cols-3">
          <Field label="Nomor addendum" required><Input value={a.addendum_number} onChange={(e) => setA({ ...a, addendum_number: e.target.value })} autoFocus /></Field>
          <Field label="Tanggal addendum" required><Input type="date" value={a.addendum_date} onChange={(e) => setA({ ...a, addendum_date: e.target.value })} /></Field>
          <Field label="Perubahan nilai" hint="Minus untuk pengurangan; 0 bila hanya waktu"><RupiahInput allowNegative value={a.value_change} onChange={(n) => setA({ ...a, value_change: n ?? NaN })} /></Field>
          <Field label="Awal periode"><Input type="date" {...d('period_start')} /></Field>
          <Field label="Akhir periode"><Input type="date" {...d('period_end')} /></Field>
          <Field label="Tanggal selesai baru"><Input type="date" {...d('new_end_date')} /></Field>
          <Field label="Uraian" className="md:col-span-3"><Textarea value={a.description} onChange={(e) => setA({ ...a, description: e.target.value })} /></Field>
        </div>
        <div className="mt-3 flex justify-end gap-2">
          <Button variant="outline" onClick={() => setA(null)}>Batal</Button>
          <Button disabled={busy || !a.addendum_number.trim() || !a.addendum_date || !Number.isSafeInteger(a.value_change)} onClick={save}>Simpan Addendum</Button>
        </div>
      </Card>
    )}
    {voiding && <ReasonDialog title="Batalkan addendum?" message="Addendum tetap tercatat dengan tanda dibatalkan dan tidak lagi dihitung dalam nilai kontrak."
      confirmLabel="Batalkan Addendum" onClose={() => setVoiding(null)}
      onSubmit={async (reason) => {
        try { const r = await api.ppk.contracts.voidAddendum(voiding, reason); warn('Addendum dibatalkan.', r.warnings); setVoiding(null); onChanged(); } catch (e) { toast(errMsg(e), 'error'); }
      }} />}
  </>;
}

function Schedule({ detail, canWrite, onChanged }: { detail: ContractDetail; canWrite: boolean; onChanged: () => void }) {
  const { toast } = useFeedback(); const warn = useWarnings();
  const c = detail.contract;
  const [rows, setRows] = useState<ScheduleRow[]>(detail.schedule);
  const [busy, setBusy] = useState(false);
  const total = rows.reduce((a, r) => a + (Number.isSafeInteger(r.planned_amount) ? r.planned_amount : 0), 0);
  const ok = rows.every((r) => Number.isSafeInteger(r.planned_amount) && r.planned_amount >= 0);
  const save = async () => {
    setBusy(true);
    try { const r = await api.ppk.contracts.setSchedule(c.id, rows); warn('Jadwal disimpan.', r.warnings); onChanged(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return <>
    {canWrite && <div className="mb-3 flex flex-wrap items-center gap-2">
      <Button variant="outline" onClick={() => setRows(splitEven(c.latest_value, monthsBetween(c.start_date, c.effective_end)))}>Bagi rata {c.start_date.slice(0, 7)} s.d. {c.effective_end.slice(0, 7)}</Button>
      <span className="text-xs text-slate-500">Sisa pembagian masuk bulan terakhir agar total sama persis.</span>
    </div>}
    {!rows.length && <p className="text-sm text-slate-500">Belum ada jadwal nilai.</p>}
    {!!rows.length && (
      <table className="w-full max-w-xl text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-3 py-2 text-left">Bulan</th><th className="px-3 py-2 text-right">Rencana nilai</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.month} className="border-t border-slate-100">
            <td className="px-3 py-1.5">{r.month}</td>
            <td className="px-3 py-1.5">{canWrite
              ? <RupiahInput aria-label={`Rencana ${r.month}`} value={r.planned_amount} onChange={(n) => setRows(rows.map((x, j) => (j === i ? { ...x, planned_amount: n ?? NaN } : x)))} />
              : <div className="text-right tabular-nums">{rp(r.planned_amount)}</div>}</td>
          </tr>))}</tbody>
        <tfoot className="border-t-2 border-slate-200 font-semibold"><tr>
          <td className="px-3 py-2">Total</td>
          <td className={cn('px-3 py-2 text-right tabular-nums', total !== c.latest_value && 'text-amber-700')}>{rp(total)}{total !== c.latest_value && <div className="text-xs font-normal">Nilai kontrak {rp(c.latest_value)}</div>}</td>
        </tr></tfoot>
      </table>
    )}
    {canWrite && <Button className="mt-3" disabled={busy || !ok} onClick={save}>Simpan Jadwal</Button>}
  </>;
}

function Allocations({ detail, canWrite, onChanged }: { detail: ContractDetail; canWrite: boolean; onChanged: () => void }) {
  const { toast } = useFeedback(); const warn = useWarnings();
  const c = detail.contract;
  const lines = useAsync(() => api.ppk.budget.list({ fiscal_year_id: c.ta_id, include_inactive: true }), [c.ta_id]);
  const [rows, setRows] = useState<AllocationRow[]>(detail.allocations.map(({ budget_line_id, amount }) => ({ budget_line_id, amount })));
  const [busy, setBusy] = useState(false);
  // TA 2027 dst.: kontrak aktif wajib dibebankan tepat sebesar nilai TA-nya, dan draf belum memotong pagu.
  const strict = strictYear(c.ta_year); const limit = strict ? c.ta_value : c.latest_value;
  const total = rows.reduce((a, r) => a + (Number.isSafeInteger(r.amount) ? r.amount : 0), 0);
  const ok = rows.every((r) => r.budget_line_id && Number.isSafeInteger(r.amount) && r.amount > 0) && (strict && c.status !== 'draft' ? total === limit : total <= limit);
  const byId = new Map((lines.data ?? []).map((l) => [l.id, l]));
  const save = async () => {
    setBusy(true);
    try { const r = await api.ppk.contracts.setAllocations(c.id, rows); warn('Pembebanan disimpan.', r.warnings); onChanged(); lines.reload(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const used = new Set(rows.map((r) => r.budget_line_id));
  const own = new Map(detail.allocations.map((a) => [a.budget_line_id, strict && c.status === 'draft' ? 0 : a.amount]));
  return <>
    <p className="mb-3 text-sm text-slate-600">Bebankan nilai kontrak ke baris anggaran (MAK + sumber dana) TA {c.ta_year}. {strict ? <>Totalnya harus sama dengan nilai TA {c.ta_year} {rp(limit)}{c.continued && '; ubah lewat tombol di bawah'}.</> : <>Total tidak boleh melebihi nilai kontrak terakhir {rp(limit)}.</>}</p>
    {!rows.length && <p className="text-sm text-slate-500">Belum dibebankan ke anggaran.</p>}
    {!!rows.length && (
      <table className="w-full text-sm">
        <thead className="bg-slate-50 text-xs text-slate-600"><tr>
          <th className="px-3 py-2 text-left">Baris anggaran</th><th className="px-3 py-2 text-right">Sisa pagu (di luar kontrak ini)</th><th className="px-3 py-2 text-right">Nilai dibebankan</th><th />
        </tr></thead>
        <tbody>{rows.map((r, i) => {
          const l = byId.get(r.budget_line_id);
          const free = l ? l.sisa + (own.get(l.id) ?? 0) : null;
          return (
            <tr key={i} className="border-t border-slate-100">
              <td className="px-3 py-1.5">{canWrite
                ? <Select value={r.budget_line_id} aria-label="Baris anggaran" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, budget_line_id: e.target.value } : x)))}>
                    <option value="">— Pilih baris anggaran —</option>
                    {lines.data?.filter((x) => (x.is_active || own.has(x.id)) && (x.id === r.budget_line_id || !used.has(x.id))).map((x) => <option key={x.id} value={x.id}>{budgetLabel(x)}</option>)}
                  </Select>
                : l ? budgetLabel(l) : '…'}</td>
              <td className={cn('px-3 py-1.5 text-right tabular-nums', free != null && Number.isSafeInteger(r.amount) && r.amount > free && 'text-red-700')}>{rp(free)}</td>
              <td className="px-3 py-1.5">{canWrite
                ? <RupiahInput aria-label="Nilai dibebankan" value={r.amount} onChange={(n) => setRows(rows.map((x, j) => (j === i ? { ...x, amount: n ?? NaN } : x)))} />
                : <div className="text-right tabular-nums">{rp(r.amount)}</div>}</td>
              <td className="px-1 text-right">{canWrite && <Button size="icon" variant="ghost" aria-label="Hapus baris" title="Hapus baris" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={15} /></Button>}</td>
            </tr>);
        })}</tbody>
        <tfoot className="border-t-2 border-slate-200 font-semibold"><tr>
          <td className="px-3 py-2" colSpan={2}>Total dibebankan</td>
          <td className={cn('px-3 py-2 text-right tabular-nums', total > limit && 'text-red-700')}>{rp(total)}</td><td />
        </tr></tfoot>
      </table>
    )}
    {canWrite && <div className="mt-3 flex gap-2">
      <Button variant="outline" onClick={() => setRows([...rows, { budget_line_id: '', amount: Math.max(0, limit - total) }])}><Plus size={15} />Tambah Baris</Button>
      <Button disabled={busy || !ok} onClick={save}><FileText size={15} />Simpan Pembebanan</Button>
    </div>}
    {!lines.data?.length && lines.data && <p className="mt-2 text-xs text-amber-700">Belum ada baris anggaran TA {c.ta_year}. Tambahkan di Database Anggaran.</p>}
  </>;
}

/** Kontrak tahun jamak: nilai estimasi per tahun anggaran (dipakai prognosis tahun itu). KPBU: parameter AP SATRIA + kurs perkiraan PPK. */
function YearValues({ detail, canWrite, onChanged }: { detail: ContractDetail; canWrite: boolean; onChanged: () => void }) {
  const { toast } = useFeedback(); const warn = useWarnings();
  const c = detail.contract; const kpbu = c.contract_type === 'kpbu';
  const [rows, setRows] = useState<YearValueRow[]>(detail.year_values.length
    ? detail.year_values.map((r) => ({ ...r, max_ap_usd: r.max_ap_usd && formatUsd(r.max_ap_usd).slice(4), fx_estimate: r.fx_estimate && formatKurs(r.fx_estimate).slice(2) }))
    : [{ year: c.year, amount: NaN }]);
  const [busy, setBusy] = useState(false);
  const usd = (r: YearValueRow) => (r.max_ap_usd?.trim() ? parseUsdInput(r.max_ap_usd) : '');
  const fx = (r: YearValueRow) => (r.fx_estimate?.trim() ? parseKursInput(r.fx_estimate) : '');
  const ok = rows.every((r) => Number.isSafeInteger(r.amount) && r.amount >= 0 && usd(r) !== null && fx(r) !== null) && new Set(rows.map((r) => r.year)).size === rows.length;
  const set = (i: number, p: Partial<YearValueRow>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const apOf = (r: YearValueRow) => { const u = usd(r); const k = fx(r); return u && k ? apMonthly({ max_ap_usd: u, max_ap_idr: r.max_ap_idr ?? 0, fx_estimate: k }) : null; };
  const save = async () => {
    setBusy(true);
    try { const r = await api.ppk.contracts.setYearValues(c.id, rows); warn('Nilai per tahun disimpan.', r.warnings); onChanged(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const th = 'px-3 py-2 text-left'; const td = 'px-3 py-1.5';
  return <>
    <p className="mb-3 text-sm text-slate-600">Masa kontrak {c.term_start ?? c.start_date} s.d. {c.term_end ?? c.effective_end}. Nilai tahun anggaran berjalan dipakai laporan prognosis sebagai pengganti nilai kontrak keseluruhan.</p>
    {kpbu && <p className="mb-3 max-w-3xl text-sm text-slate-600">
      <b>Prognosis AP SATRIA.</b> Bila MaxAP(USD) dan kurs perkiraan diisi, bulan yang belum ditagih dihitung dengan rumus AP (tanpa pengurangan SLA, batas kurs Rp18.000, kelebihan dibagi 50%, PPN 11%) ditambah sisa BHP Frekuensi tahun itu.
      Bulan yang sudah ditagih tetap memakai tagihan nyata. Kurs perkiraan boleh diubah kapan saja.</p>}
    <div className="overflow-x-auto">
    <table className="w-full max-w-5xl text-sm">
      <thead className="bg-slate-50 text-xs text-slate-600"><tr>
        <th className={th}>Tahun</th><th className={`${th} text-right`}>Nilai estimasi</th>
        {kpbu && <><th className={th}>MaxAP(USD)n</th><th className={th}>MaxAP(IDR)n</th><th className={th}>BHP Frekuensi setahun</th><th className={th}>Kurs perkiraan PPK</th></>}
        <th /></tr></thead>
      <tbody>{rows.map((r, i) => { const ap = kpbu ? apOf(r) : null; return <Fragment key={i}>
        <tr className="border-t border-slate-100">
          <td className={td}>{canWrite
            ? <Input type="number" className="w-24" aria-label="Tahun" value={r.year} onChange={(e) => set(i, { year: Number(e.target.value) })} />
            : r.year}</td>
          <td className={td}>{canWrite
            ? <RupiahInput className="min-w-44" aria-label={`Nilai ${r.year}`} value={Number.isNaN(r.amount) ? null : r.amount} onChange={(n) => set(i, { amount: n ?? NaN })} />
            : <div className="text-right tabular-nums">{rp(r.amount)}</div>}</td>
          {kpbu && <>
            <td className={td}>{canWrite
              ? <Input className="min-w-36" aria-label={`MaxAP USD ${r.year}`} aria-invalid={usd(r) === null} placeholder="60.000.000" inputMode="decimal" value={r.max_ap_usd ?? ''} onChange={(e) => set(i, { max_ap_usd: e.target.value })} />
              : <span className="tabular-nums">{r.max_ap_usd ? `USD ${r.max_ap_usd}` : '—'}</span>}</td>
            <td className={td}>{canWrite
              ? <RupiahInput className="min-w-44" aria-label={`MaxAP IDR ${r.year}`} value={r.max_ap_idr || null} onChange={(n) => set(i, { max_ap_idr: n ?? 0 })} />
              : <span className="tabular-nums">{rp(r.max_ap_idr ?? 0)}</span>}</td>
            <td className={td}>{canWrite
              ? <RupiahInput className="min-w-44" aria-label={`BHP Frekuensi ${r.year}`} value={r.bhp || null} onChange={(n) => set(i, { bhp: n ?? 0 })} />
              : <span className="tabular-nums">{rp(r.bhp ?? 0)}</span>}</td>
            <td className={td}>{canWrite
              ? <Input className="min-w-28" aria-label={`Kurs perkiraan ${r.year}`} aria-invalid={fx(r) === null} placeholder="18.404" inputMode="decimal" value={r.fx_estimate ?? ''} onChange={(e) => set(i, { fx_estimate: e.target.value })} />
              : <span className="tabular-nums">{r.fx_estimate ? `Rp${r.fx_estimate}` : '—'}</span>}</td>
          </>}
          <td className="px-1">{canWrite && <Button size="icon" variant="ghost" aria-label={`Hapus tahun ${r.year}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 size={15} /></Button>}</td>
        </tr>
        {kpbu && (usd(r) === null || fx(r) === null || ap !== null) && <tr><td />
          <td colSpan={6} className="px-3 pb-2 text-xs">{usd(r) === null ? <span className="text-red-600">MaxAP(USD) tidak wajar. Contoh: 60.000.000</span>
            : fx(r) === null ? <span className="text-red-600">Kurs perkiraan tidak wajar. Contoh: 18.404</span>
            : <span className="text-slate-600">Perkiraan AP per bulan (termasuk PPN): <b className="tabular-nums">{rp(ap!)}</b> · setahun <span className="tabular-nums">{rp(ap! * 12)}</span>, belum termasuk BHP Frekuensi.</span>}</td></tr>}
      </Fragment>; })}</tbody>
    </table>
    </div>
    {canWrite && <div className="mt-3 flex gap-2">
      <Button variant="outline" onClick={() => setRows([...rows, { year: Math.max(c.year - 1, ...rows.map((r) => r.year)) + 1, amount: NaN }])}><Plus size={15} />Tambah tahun</Button>
      <Button disabled={busy || !ok} onClick={save}>Simpan Nilai per Tahun</Button>
    </div>}
  </>;
}
