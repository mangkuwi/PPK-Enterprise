import { useState } from 'react';
import { CalendarRange, History, Pencil, Plus, Trash2, TrendingUp } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Badge, Card, Empty, PageHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Switch, Textarea } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { PpkGate } from '@/features/ppk/PpkGate';
import { RupiahInput, rp, useWarnings } from '@/features/ppk/inputs';
import { useFiscalYears } from '@/features/ppk/fiscalYear';
import { api } from '@/services/api';
import { cn } from '@/lib/utils';
import { Num } from '@/features/ppk/Num';
import { ExportButton, TBL, ImportButton } from '@/features/ppk/table';
import { soleActiveUnit, type MasterRow } from '@shared/ppk/master';
import { spreadEven, MONTH_LABEL } from '@shared/ppk/forecast';
import { FillPagu } from '@/features/ppk/FillPagu';
import { FlowSteps, useBudgetFlow } from '@/features/ppk/BudgetFlow';
import { BUDGET_KIND_LABEL, strictYear, type BudgetAmountInput, type BudgetKind, type BudgetLine, type BudgetLineInput } from '@shared/ppk/budget';
import { jakartaToday } from '@shared/date';

const today = jakartaToday;
// Nama "Kegiatan 7438" dibuat otomatis oleh impor dari 4 digit awal MAK; tidak menambah informasi, jadi disembunyikan.
const autoActivity = (b: BudgetLine) => b.activity_name === `Kegiatan ${b.activity_code}`;
const AMOUNT: BudgetAmountInput = { amount: 0, effective_date: '', source_document: '', notes: '' };

const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%` : '—');

export default function BudgetPage() {
  const { can } = usePpkAccess();
  const { id: fyId, year } = useFiscalYears();
  const strict = strictYear(year);
  const flow = useBudgetFlow(fyId, strict);
  const [inactive, setInactive] = useState(false);
  const list = useAsync(() => (fyId ? api.ppk.budget.list({ fiscal_year_id: fyId, include_inactive: inactive }) : Promise.resolve([])), [fyId, inactive]);
  const [dlg, setDlg] = useState<{ kind: 'new' } | { kind: 'revise' | 'history' | 'edit' | 'plan'; line: BudgetLine } | null>(null);
  const done = () => { setDlg(null); reload(); };
  const reload = () => { list.reload(); flow.reload(); };
  const { confirm, toast } = useFeedback();
  // Hapus = nonaktifkan: baris anggaran dan riwayat pagu tidak dihapus permanen (trigger DB), jadi baris disembunyikan dari daftar.
  const remove = async (b: BudgetLine) => {
    if (b.allocated || b.billed) { toast(`Baris ${b.mak} sudah dipakai kontrak atau tagihan, tidak dapat dihapus.`, 'error'); return; }
    if (!(await confirm({ title: `Hapus baris ${b.mak}?`, message: `${b.output_detail || b.mak_name} (${b.source_code}, ${BUDGET_KIND_LABEL[b.kind]}). Baris disembunyikan dari daftar dan total; riwayat tetap tersimpan dan bisa dipulihkan lewat "Tampilkan baris nonaktif".`,
      destructive: true, confirmLabel: 'Hapus' }))) return;
    try { await api.ppk.budget.update(b.id, b.version, { description: b.description, is_active: false }); toast('Baris anggaran dihapus.', 'success'); reload(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const rows = list.data ?? [];
  const sum = (k: 'pagu_terakhir' | 'allocated' | 'sisa' | 'paid' | 'proses' | 'sisa_realisasi') => rows.filter((r) => r.is_active).reduce((a, r) => a + (k === 'proses' ? r.billed - r.paid : r[k]), 0);

  return (
    <Page>
      <PpkGate>
        <PageHeader title={strict ? `Pagu TA ${year}` : 'Database Anggaran'} subtitle={strict ? `Isi pagu DIPA terbaru dulu. Kontrak TA ${year} hanya bisa memakai baris yang sudah berisi pagu.` : 'Pagu per MAK dan sumber dana, riwayat revisi, realisasi (dibayar), dan tagihan dalam proses.'}
          actions={<>
            <ExportButton run={() => api.ppk.budget.exportXlsx({ fiscal_year_id: fyId, include_inactive: inactive })} disabled={!rows.length} />
            {can('master') && <ImportButton modul="anggaran" />}
            {can('write') && <Button onClick={() => setDlg({ kind: 'new' })} disabled={!fyId}><Plus size={16} />Tambah Baris Anggaran</Button>}
          </>} />
        {flow.data && <FlowSteps at={1} flow={flow.data} />}
        {strict && fyId && can('write') && <FillPagu key={fyId} lineCount={rows.length} fiscalYearId={fyId} year={year} onSaved={reload} onAdd={() => setDlg({ kind: 'new' })} />}
        <div className="mb-4 flex flex-wrap items-center gap-4">
          <Switch checked={inactive} onChange={setInactive} label="Tampilkan baris nonaktif" />
        </div>
        {list.error && <Empty>{list.error}</Empty>}
        {list.data && !rows.length && !(strict && can('write')) && <Empty>Belum ada baris anggaran untuk tahun ini.</Empty>}
        {!!rows.length && (<>
          <p className="mb-2 text-xs text-slate-500">{rows.length} baris anggaran · angka dalam Rupiah penuh.</p>
          <Card className={TBL.card}>
            <table className={TBL.table}>
              <thead className={TBL.head}><tr>
                <th className={cn(TBL.th, TBL.first, 'z-30 bg-slate-50')}>MAK / detail output</th><th className={TBL.th}>Program / Kegiatan</th>
                <th className={TBL.th}>Sumber / jenis</th><th className={TBL.thNum}>Pagu terakhir</th>
                {strict && <><th className={TBL.thNum}>Dipakai kontrak</th><th className={TBL.thNum}>Tersedia untuk kontrak</th></>}
                <th className={TBL.thNum}>Realisasi (dibayar)</th><th className={TBL.thNum}>Tagihan dalam proses</th>
                <th className={cn(TBL.thNum, 'bg-sky-100 text-navy-900')}>Sisa pagu saat ini</th><th className={TBL.thNum}>Terpakai</th>
                <th className={cn(TBL.thNum, 'sticky right-0 z-30')}>Aksi</th>
              </tr></thead>
              <tbody>{rows.map((b) => (
                <tr key={b.id} className={cn(TBL.row, !b.is_active && 'text-slate-400')}>
                  <td className={cn(TBL.td, TBL.first)}><span className="font-mono text-xs" title={b.mak_name}>{b.mak}</span>{!b.is_active && <Badge className="ml-2">Nonaktif</Badge>}
                    {b.output_detail && <div className="truncate text-xs text-slate-500" title={b.output_detail}>{b.output_detail}</div>}</td>
                  <td className={cn(TBL.td, 'min-w-48')}><div className="font-medium">{b.program_code}</div>
                    {b.program_name && b.program_name !== b.program_code && <div className="text-xs text-slate-500">{b.program_name}</div>}
                    {!autoActivity(b) && <div className="text-xs text-slate-500">{b.activity_name}</div>}</td>
                  <td className={cn(TBL.td, 'whitespace-nowrap')}>{b.source_code}<div className="text-xs text-slate-500">{BUDGET_KIND_LABEL[b.kind]}</div></td>
                  <td className={TBL.num}><Num n={b.pagu_terakhir} unit={1} />
                    {b.revisions > 0 && <div className="text-xs text-slate-500">awal {rp(b.pagu_awal)} · {b.revisions}× revisi</div>}</td>
                  {strict && <><td className={TBL.num}><Num n={b.allocated} unit={1} /></td>
                    <td className={cn(TBL.num, 'font-medium', b.sisa < 0 && 'text-red-700')}><Num n={b.sisa} unit={1} />{b.sisa < 0 && <div><Badge tone="red">Kurang</Badge></div>}</td></>}
                  <td className={TBL.num}><Num n={b.paid} unit={1} /></td>
                  <td className={cn(TBL.num, b.billed > b.paid && 'text-orange-700')}><Num n={b.billed - b.paid} unit={1} /></td>
                  <td className={cn(TBL.num, 'bg-sky-50/60 font-medium', b.sisa_realisasi < 0 && 'text-red-700')}><Num n={b.sisa_realisasi} unit={1} />
                    {b.sisa_realisasi < 0 && <div className="text-xs">lebih dari pagu</div>}</td>
                  <td className={TBL.num}>{pct(b.billed, b.pagu_terakhir)}</td>
                  <td className={cn(TBL.td, 'sticky right-0 whitespace-nowrap border-l border-slate-200 bg-white text-right group-hover:bg-slate-50')}>
                    <Button size="icon" variant="ghost" title="Riwayat pagu" aria-label={`Riwayat pagu ${b.mak}`} onClick={() => setDlg({ kind: 'history', line: b })}><History size={15} /></Button>
                    <Button size="icon" variant="ghost" title="RPD (rencana penarikan dana)" aria-label={`RPD ${b.mak}`} onClick={() => setDlg({ kind: 'plan', line: b })}><CalendarRange size={15} /></Button>
                    {can('write') && <>
                      <Button size="icon" variant="ghost" title="Revisi pagu" aria-label={`Revisi pagu ${b.mak}`} onClick={() => setDlg({ kind: 'revise', line: b })}><TrendingUp size={15} /></Button>
                      <Button size="icon" variant="ghost" title="Ubah program, kegiatan, uraian, status" aria-label={`Ubah ${b.mak}`} onClick={() => setDlg({ kind: 'edit', line: b })}><Pencil size={15} /></Button>
                      {!!b.is_active && <Button size="icon" variant="ghost" title="Hapus baris" aria-label={`Hapus ${b.mak}`} onClick={() => remove(b)}><Trash2 size={15} className="text-red-600" /></Button>}
                    </>}
                  </td>
                </tr>))}
              </tbody>
              <tfoot><tr>
                <td className={cn(TBL.foot, TBL.first, 'z-30 bg-slate-100')}>Total baris aktif</td><td className={TBL.foot} colSpan={2} />
                {([...(strict ? ['pagu_terakhir', 'allocated', 'sisa'] as const : ['pagu_terakhir'] as const), 'paid', 'proses', 'sisa_realisasi'] as const).map((k) => <td key={k} className={cn(TBL.foot, 'whitespace-nowrap text-right tabular-nums')}><Num n={sum(k)} unit={1} /></td>)}
                <td className={cn(TBL.foot, 'text-right tabular-nums')}>{pct(sum('paid') + sum('proses'), sum('pagu_terakhir'))}</td>
                <td className={cn(TBL.foot, 'right-0 z-30')} />
              </tr></tfoot>
            </table>
          </Card>
        </>)}
        <p className="mt-3 text-xs text-slate-500">Realisasi = tagihan yang sudah dibayar. Tagihan dalam proses = draf + terverifikasi yang belum dibayar. Sisa pagu saat ini = pagu − realisasi − proses; terpakai = (realisasi + proses) ÷ pagu. Catatan internal; angka resmi di SAKTI/SP2D dan FO.{strict && ' Tersedia untuk kontrak = pagu − kontrak aktif; kontrak draf belum memotong pagu.'}</p>
        {dlg?.kind === 'new' && <NewLineDialog fiscalYearId={fyId} onClose={() => setDlg(null)} onSaved={done} />}
        {dlg?.kind === 'revise' && <ReviseDialog line={dlg.line} onClose={() => setDlg(null)} onSaved={done} />}
        {dlg?.kind === 'edit' && <EditLineDialog line={dlg.line} onClose={() => setDlg(null)} onSaved={done} />}
        {dlg?.kind === 'history' && <HistoryDialog line={dlg.line} onClose={() => setDlg(null)} />}
        {dlg?.kind === 'plan' && <PlanDialog line={dlg.line} canWrite={can('write')} onClose={() => setDlg(null)} />}
      </PpkGate>
    </Page>
  );
}

function AmountFields({ a, set, label }: { a: BudgetAmountInput; set: (a: BudgetAmountInput) => void; label: string }) {
  return <>
    <Field label={label} required><RupiahInput value={a.amount} onChange={(v) => set({ ...a, amount: v ?? NaN })} /></Field>
    <Field label="Tanggal berlaku" required><Input type="date" value={a.effective_date} onChange={(e) => set({ ...a, effective_date: e.target.value })} /></Field>
    <Field label="Dokumen sumber" required hint="Nomor DIPA atau surat revisi" className="md:col-span-2"><Input value={a.source_document} onChange={(e) => set({ ...a, source_document: e.target.value })} /></Field>
    <Field label="Catatan" className="md:col-span-2"><Textarea value={a.notes} onChange={(e) => set({ ...a, notes: e.target.value })} /></Field>
  </>;
}
const amountReady = (a: BudgetAmountInput) => Number.isSafeInteger(a.amount) && a.amount >= 0 && !!a.effective_date && !!a.source_document.trim();

function NewLineDialog({ fiscalYearId, onClose, onSaved }: { fiscalYearId: string; onClose: () => void; onSaved: () => void }) {
  const { toast } = useFeedback();
  const m = useAsync(async () => {
    const [units, programs, activities, accounts, sources] = await Promise.all((['units', 'programs', 'activities', 'budget_accounts', 'funding_sources'] as const).map((k) => api.ppk.masterList(k)));
    const on = (r: MasterRow[]) => r.filter((x) => x.is_active);
    return { units: on(units), programs: on(programs), activities: on(activities), accounts: on(accounts), sources: on(sources) };
  }, []);
  const [l, setL] = useState<BudgetLineInput>({ fiscal_year_id: fiscalYearId, unit_id: '', program_id: '', activity_id: '', budget_account_id: '', output_detail: '', funding_source_id: '', kind: 'dipa', description: '' });
  const [a, setA] = useState<BudgetAmountInput>({ ...AMOUNT, effective_date: today() });
  const [busy, setBusy] = useState(false);
  const set = (k: keyof BudgetLineInput) => (e: { target: { value: string } }) => setL({ ...l, [k]: e.target.value, ...(k === 'program_id' ? { activity_id: '' } : {}) });
  // Satu PPK: unit terisi otomatis dan pilihannya disembunyikan.
  const sole = m.data && soleActiveUnit(m.data.units);
  const unitId = l.unit_id || sole?.id || '';
  const ready = unitId && l.program_id && l.activity_id && l.budget_account_id && l.funding_source_id && amountReady(a);
  const save = async () => {
    setBusy(true);
    try { await api.ppk.budget.create({ ...l, unit_id: unitId }, a); toast('Baris anggaran ditambahkan.', 'success'); onSaved(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const opts = (rows: MasterRow[] | undefined) => rows?.map((r) => <option key={r.id} value={r.id}>{[r.code, r.name].filter(Boolean).join(' — ')}</option>);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title="Tambah Baris Anggaran" description="Satu baris = TA + MAK + detail output + sumber dana + jenis pagu. Data master diatur di Pengaturan PPK."
        footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={busy || !ready} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</Button></>}>
        <div className="grid gap-3 md:grid-cols-2">
          {!sole && <Field label="Unit PPK" required><Select value={l.unit_id} onChange={set('unit_id')}><option value="">— Pilih —</option>{opts(m.data?.units)}</Select></Field>}
          <Field label="Jenis pagu" required>
            <Select value={l.kind} onChange={(e) => setL({ ...l, kind: e.target.value as BudgetKind })}>
              {Object.entries(BUDGET_KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          <Field label="Program" required><Select value={l.program_id} onChange={set('program_id')}><option value="">— Pilih —</option>{opts(m.data?.programs)}</Select></Field>
          <Field label="Kegiatan" required>
            <Select value={l.activity_id} onChange={set('activity_id')} disabled={!l.program_id}><option value="">— Pilih —</option>{opts(m.data?.activities.filter((x) => x.program_id === l.program_id))}</Select>
          </Field>
          <Field label="Akun / MAK" required><Select value={l.budget_account_id} onChange={set('budget_account_id')}><option value="">— Pilih —</option>{opts(m.data?.accounts)}</Select></Field>
          <Field label="Sumber dana" required><Select value={l.funding_source_id} onChange={set('funding_source_id')}><option value="">— Pilih —</option>{opts(m.data?.sources)}</Select></Field>
          <Field label="Detail rincian output" hint="Pembeda bila MAK yang sama dipakai untuk beberapa output" className="md:col-span-2"><Input value={l.output_detail} onChange={set('output_detail')} /></Field>
          <Field label="Uraian" className="md:col-span-2"><Textarea value={l.description} onChange={set('description')} /></Field>
          <AmountFields a={a} set={setA} label="Pagu awal" />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ReviseDialog({ line, onClose, onSaved }: { line: BudgetLine; onClose: () => void; onSaved: () => void }) {
  const { toast } = useFeedback(); const warn = useWarnings();
  const [a, setA] = useState<BudgetAmountInput>({ ...AMOUNT, amount: line.pagu_terakhir, effective_date: today() });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api.ppk.budget.revise(line.id, a); warn('Revisi pagu dicatat.', r.warnings); onSaved(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={`Revisi Pagu — ${line.mak}${line.output_detail ? ` · ${line.output_detail}` : ''}`}
        description={`Pagu terakhir ${rp(line.pagu_terakhir)}, komitmen ${rp(line.allocated)}. Versi lama tetap tersimpan.`}
        footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={busy || !amountReady(a)} onClick={save}>{busy ? 'Menyimpan…' : 'Catat Revisi'}</Button></>}>
        <div className="grid gap-3 md:grid-cols-2"><AmountFields a={a} set={setA} label="Pagu baru" /></div>
      </DialogContent>
    </Dialog>
  );
}

function EditLineDialog({ line, onClose, onSaved }: { line: BudgetLine; onClose: () => void; onSaved: () => void }) {
  const { toast } = useFeedback();
  const m = useAsync(async () => {
    const [programs, activities] = await Promise.all([api.ppk.masterList('programs'), api.ppk.masterList('activities')]);
    return { programs: programs.filter((x) => x.is_active || x.id === line.program_id), activities: activities.filter((x) => x.is_active || x.id === line.activity_id) };
  }, []);
  const [desc, setDesc] = useState(line.description); const [active, setActive] = useState(!!line.is_active); const [busy, setBusy] = useState(false);
  const [programId, setProgramId] = useState(line.program_id); const [activityId, setActivityId] = useState(line.activity_id);
  const acts = m.data?.activities.filter((x) => x.program_id === programId) ?? [];
  const save = async () => {
    setBusy(true);
    try {
      await api.ppk.budget.update(line.id, line.version, { description: desc, is_active: active, program_id: programId, activity_id: activityId || undefined });
      toast('Baris anggaran diperbarui.', 'success'); onSaved();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent title={`Ubah Baris Anggaran — ${line.mak}`} description="MAK, sumber dana, dan tahun tidak dapat diubah. Bila salah, buat baris baru lalu nonaktifkan baris ini."
        footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={busy || !programId} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</Button></>}>
        <div className="grid gap-3">
          <Field label="Program" hint="Kelompok/paket pekerjaan baris ini, mis. IP Transit, SATRIA 1, IP HUB. Daftar program diatur di Pengaturan PPK.">
            <Select value={programId} onChange={(e) => { setProgramId(e.target.value); setActivityId(e.target.value === line.program_id ? line.activity_id : ''); }}>
              {m.data?.programs.map((r) => <option key={r.id} value={r.id}>{[r.code, r.name].filter(Boolean).join(' — ')}</option>)}
            </Select>
          </Field>
          <Field label="Kegiatan" hint="Kode kegiatan DIPA = 4 digit awal MAK.">
            <Select value={activityId} onChange={(e) => setActivityId(e.target.value)}>
              {programId !== line.program_id && <option value="">Kode {line.activity_code} (sama dengan MAK)</option>}
              {acts.map((r) => <option key={r.id} value={r.id}>{[r.code, r.name].filter(Boolean).join(' — ')}</option>)}
            </Select>
          </Field>
          <Field label="Uraian"><Textarea value={desc} onChange={(e) => setDesc(e.target.value)} /></Field>
          <Switch checked={active} onChange={setActive} label="Aktif (dapat dipakai untuk pembebanan kontrak)" />
        </div>
      </DialogContent>
    </Dialog>
  );
}

function HistoryDialog({ line, onClose }: { line: BudgetLine; onClose: () => void }) {
  const v = useAsync(() => api.ppk.budget.versions(line.id), [line.id]);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title={`Riwayat Pagu — ${line.mak}${line.output_detail ? ` · ${line.output_detail}` : ''}`} description={`${line.source_code} · ${BUDGET_KIND_LABEL[line.kind]}`}>
        {v.error && <Empty>{v.error}</Empty>}
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr>
            <th className="px-3 py-2 text-left">Versi</th><th className="px-3 py-2 text-left">Berlaku</th><th className="px-3 py-2 text-right">Pagu</th>
            <th className="px-3 py-2 text-left">Dokumen sumber</th><th className="px-3 py-2 text-left">Catatan</th><th className="px-3 py-2 text-left">Dicatat</th>
          </tr></thead>
          <tbody>{v.data?.map((x) => (
            <tr key={x.id} className="border-t border-slate-100">
              <td className="px-3 py-2">{x.version_no === 1 ? 'Awal' : `Revisi ${x.version_no - 1}`}</td><td className="px-3 py-2">{x.effective_date}</td>
              <td className="px-3 py-2 text-right tabular-nums">{rp(x.amount)}</td><td className="px-3 py-2">{x.source_document}</td>
              <td className="px-3 py-2">{x.notes || '—'}</td><td className="px-3 py-2 text-xs text-slate-500">{x.created_by}, {x.created_at.slice(0, 10)}</td>
            </tr>))}</tbody>
        </table>
      </DialogContent>
    </Dialog>
  );
}

/** RPD per bulan untuk satu baris anggaran; kosong = 0. */
function PlanDialog({ line, canWrite, onClose }: { line: BudgetLine; canWrite: boolean; onClose: () => void }) {
  const { toast } = useFeedback(); const warn = useWarnings();
  const months = MONTH_LABEL.map((_, i) => `${line.year}-${String(i + 1).padStart(2, '0')}`);
  const plan = useAsync(() => api.ppk.plans.get(line.id), [line.id]);
  const [vals, setVals] = useState<Record<string, number | null> | null>(null);
  const cur = vals ?? Object.fromEntries((plan.data ?? []).map((r) => [r.month, r.amount]));
  const [busy, setBusy] = useState(false);
  const ok = Object.values(cur).every((v) => v == null || (Number.isSafeInteger(v) && v >= 0));
  const total = Object.values(cur).reduce<number>((a, v) => a + (v ?? 0), 0);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.ppk.plans.set(line.id, months.map((month) => ({ month, amount: cur[month] ?? 0 })));
      warn('RPD disimpan.', r.warnings); onClose();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title={`RPD — ${line.mak}${line.output_detail ? ` · ${line.output_detail}` : ''}`}
        description={`Rencana penarikan dana per bulan · ${line.source_code} · ${BUDGET_KIND_LABEL[line.kind]} · pagu ${rp(line.pagu_terakhir)}`}
        footer={canWrite && <>
          <Button variant="outline" onClick={() => setVals(Object.fromEntries(spreadEven(line.pagu_terakhir, 12).map((v, i) => [months[i], v])))}>Bagi rata pagu ke 12 bulan</Button>
          <Button disabled={busy || !ok || !plan.data} onClick={save}>Simpan RPD</Button>
        </>}>
        {plan.error && <Empty>{plan.error}</Empty>}
        <div className="grid grid-cols-2 gap-x-6 gap-y-2 md:grid-cols-3">
          {months.map((m, i) => (
            <Field key={m} label={`${MONTH_LABEL[i]} ${line.year}`}>
              {canWrite ? <RupiahInput aria-label={`RPD ${MONTH_LABEL[i]}`} value={cur[m] ?? null} onChange={(n) => setVals({ ...cur, [m]: n })} />
                : <div className="text-right tabular-nums">{rp(cur[m] ?? 0)}</div>}
            </Field>))}
        </div>
        <div className={`mt-4 text-right text-sm font-semibold tabular-nums ${total > line.pagu_terakhir ? 'text-red-700' : ''}`}>
          Total RPD {rp(total)} {total !== line.pagu_terakhir && <span className="font-normal text-slate-500">({total > line.pagu_terakhir ? 'lebih' : 'kurang'} {rp(Math.abs(line.pagu_terakhir - total))} dari pagu)</span>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
