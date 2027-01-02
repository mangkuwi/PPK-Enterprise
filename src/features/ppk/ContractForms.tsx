import { useEffect, useState, type ReactNode } from 'react';
import { Card, Empty } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Switch, Textarea } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { soleActiveUnit, type MasterRow } from '@shared/ppk/master';
import type { BudgetLine } from '@shared/ppk/budget';
import { CONTRACT_TYPE_LABEL, contractProject, type AllocationRow, type Contract, type ContractInput, type ContractType } from '@shared/ppk/contracts';
import { RupiahInput, rp, useWarnings } from './inputs';
import { useLockFiscalYear } from './fiscalYear';
import { PaguCheck, PaguPicker, checkPagu, paguFree } from './BudgetFlow';

const opts = (rows: MasterRow[] | undefined, label = (r: MasterRow) => [r.code, r.name].filter(Boolean).join(' — ')) =>
  rows?.map((r) => <option key={r.id} value={r.id}>{label(r)}</option>);

/** Nilai awal formulir dari kontrak yang ada. */
const toInput = (c: Contract): ContractInput => ({
  fiscal_year_id: c.fiscal_year_id, unit_id: c.unit_id, vendor_id: c.vendor_id, program_id: c.program_id, activity_id: c.activity_id, service_package_id: c.service_package_id,
  contract_type: c.contract_type, contract_number: c.contract_number, vendor_contract_number: c.vendor_contract_number, contract_date: c.contract_date, description: c.description,
  initial_value: c.initial_value, start_date: c.start_date, end_date: c.end_date, is_multi_year: !!c.is_multi_year, term_start: c.term_start, term_end: c.term_end,
  prior_year_paid: c.prior_year_paid, notes: c.notes
});

/** Isian kontrak: data master, nilai, dan kelengkapan. Dipakai dialog TA 2026 dan halaman kontrak TA 2027. */
function useContractValues(fiscalYearId: string, contract: Contract | null) {
  const m = useAsync(async () => {
    const [years, units, programs, activities, packages, vendors] = await Promise.all([
      api.ppk.masterList('fiscal_years'), api.ppk.masterList('units'), api.ppk.masterList('programs'), api.ppk.masterList('activities'),
      api.ppk.masterList('service_packages'), api.ppk.vendors.list({ status: 'aktif' })
    ]);
    return { years, units, programs, activities, packages, vendors };
  }, []);
  const [v, setV] = useState<ContractInput>(() => contract ? toInput(contract) : {
    fiscal_year_id: fiscalYearId, unit_id: '', vendor_id: '', program_id: '', activity_id: '', service_package_id: null, contract_type: 'biasa',
    contract_number: '', vendor_contract_number: '', contract_date: '', description: '', initial_value: NaN, start_date: '', end_date: '',
    is_multi_year: false, term_start: null, term_end: null, prior_year_paid: 0, notes: ''
  });
  // Satu PPK: unit terisi otomatis. Kontrak lama milik unit lain tetap menampilkan pilihan unitnya.
  const sole = m.data && soleActiveUnit(m.data.units);
  const autoUnit = !!sole && (!v.unit_id || v.unit_id === sole.id);
  const unitId = v.unit_id || String(sole?.id ?? '');
  const ready = !!unitId && v.vendor_id && v.activity_id && v.contract_number.trim() && v.contract_date && v.description.trim()
    && Number.isSafeInteger(v.initial_value) && v.start_date && v.end_date && Number.isSafeInteger(v.prior_year_paid);
  return { m: m.data, v, setV, autoUnit, ready, input: { ...v, unit_id: unitId } };
}

function ContractFields({ f, contract, strict, children }: { f: ReturnType<typeof useContractValues>; contract: Contract | null; strict?: boolean; children?: ReactNode }) {
  const { m, v, setV, autoUnit } = f;
  const locked = !!contract && contract.status !== 'draft';
  const set = (k: keyof ContractInput) => (e: { target: { value: string } }) =>
    setV({ ...v, [k]: k === 'service_package_id' ? e.target.value || null : e.target.value, ...(k === 'program_id' ? { activity_id: '' } : {}) });
  // Penyedia yang sudah dipakai tetap tampil walau kini tidak aktif.
  const vendors = m?.vendors.map((x) => ({ id: x.id, name: x.name })) ?? [];
  if (contract && !vendors.some((x) => x.id === contract.vendor_id)) vendors.unshift({ id: contract.vendor_id, name: `${contract.vendor_name} (tidak aktif)` });
  const active = (rows: MasterRow[] | undefined, keep: string | null) => rows?.filter((r) => r.is_active || r.id === keep);

  return (
    <div className="grid gap-3 md:grid-cols-3">
      <Field label="Nomor kontrak" required><Input value={v.contract_number} onChange={set('contract_number')} autoFocus={!strict} /></Field>
      <Field label="Nomor kontrak penyedia"><Input value={v.vendor_contract_number} onChange={set('vendor_contract_number')} /></Field>
      <Field label="Tanggal kontrak" required><Input type="date" value={v.contract_date} onChange={set('contract_date')} /></Field>
      <Field label="Penyedia" required className="md:col-span-2">
        <Select value={v.vendor_id} onChange={set('vendor_id')}><option value="">— Pilih —</option>{vendors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
      </Field>
      <Field label="Jenis kontrak" required>
        <Select value={v.contract_type} onChange={(e) => setV({ ...v, contract_type: e.target.value as ContractType })}>
          {Object.entries(CONTRACT_TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </Select>
      </Field>
      {!strict && <Field label="Tahun anggaran" required><Select value={v.fiscal_year_id} onChange={set('fiscal_year_id')}>{opts(m?.years, (r) => `TA ${r.year}`)}</Select></Field>}
      {!autoUnit && <Field label="Unit PPK" required><Select value={v.unit_id} onChange={set('unit_id')}><option value="">— Pilih —</option>{opts(active(m?.units, v.unit_id))}</Select></Field>}
      <Field label="Paket layanan"><Select value={v.service_package_id ?? ''} onChange={set('service_package_id')}><option value="">— Tidak ada —</option>{opts(active(m?.packages, v.service_package_id))}</Select></Field>
      <Field label="Program" required><Select value={v.program_id} onChange={set('program_id')}><option value="">— Pilih —</option>{opts(active(m?.programs, v.program_id))}</Select></Field>
      <Field label="Kegiatan" required className="md:col-span-2">
        <Select value={v.activity_id} onChange={set('activity_id')} disabled={!v.program_id}><option value="">— Pilih —</option>{opts(active(m?.activities, v.activity_id)?.filter((a) => a.program_id === v.program_id))}</Select>
      </Field>
      <Field label="Uraian pekerjaan" required className="md:col-span-3"><Textarea value={v.description} onChange={set('description')} /></Field>
      <Field label="Nilai kontrak awal" required hint={locked ? 'Terkunci; gunakan addendum' : undefined}>
        {locked ? <Input value={rp(v.initial_value)} disabled className="text-right" /> : <RupiahInput value={Number.isNaN(v.initial_value) ? null : v.initial_value} onChange={(n) => setV({ ...v, initial_value: n ?? NaN })} />}
      </Field>
      <Field label="Tanggal mulai" required><Input type="date" value={v.start_date} onChange={set('start_date')} /></Field>
      <Field label="Tanggal selesai" required><Input type="date" value={v.end_date} onChange={set('end_date')} /></Field>
      {children}
      <div className="md:col-span-3"><Switch checked={v.is_multi_year} onChange={(b) => setV({ ...v, is_multi_year: b })} label="Kontrak tahun jamak" /></div>
      {v.is_multi_year && <>
        <Field label="Awal masa kontrak" required><Input type="date" value={v.term_start ?? ''} onChange={(e) => setV({ ...v, term_start: e.target.value || null })} /></Field>
        <Field label="Akhir masa kontrak" required><Input type="date" value={v.term_end ?? ''} onChange={(e) => setV({ ...v, term_end: e.target.value || null })} /></Field>
        <Field label="Akumulasi bayar tahun lalu"><RupiahInput value={v.prior_year_paid} onChange={(n) => setV({ ...v, prior_year_paid: n ?? NaN })} /></Field>
      </>}
      <Field label="Catatan" className="md:col-span-3"><Textarea value={v.notes} onChange={set('notes')} /></Field>
    </div>
  );
}

export function ContractForm({ fiscalYearId, contract, onClose, onSaved }: { fiscalYearId: string; contract: Contract | null; onClose: () => void; onSaved: (c: Contract) => void }) {
  const { toast } = useFeedback();
  const f = useContractValues(fiscalYearId, contract);
  const [busy, setBusy] = useState(false);
  const locked = !!contract && contract.status !== 'draft';
  const save = async () => {
    setBusy(true);
    try {
      const c = contract ? await api.ppk.contracts.update(contract.id, contract.version, f.input) : await api.ppk.contracts.create(f.input);
      toast(contract ? 'Kontrak diperbarui.' : 'Kontrak ditambahkan sebagai draf.', 'success'); onSaved(c);
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title={contract ? `Ubah Kontrak — ${contract.contract_number}` : 'Tambah Kontrak'}
        description={locked ? 'Nilai awal terkunci karena kontrak sudah aktif. Perubahan nilai dicatat sebagai addendum.' : 'Kontrak baru tersimpan sebagai draf.'}
        footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={busy || !f.ready} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</Button></>}>
        <ContractFields f={f} contract={contract} />
      </DialogContent>
    </Dialog>
  );
}

/** Kontrak TA 2027 dst.: pilih pagu, isi kontrak, lalu aktifkan. Nilai yang melebihi pagu hanya bisa disimpan sebagai draf. */
export function ContractPaguForm({ fiscalYearId, year, lines, contract, onClose, onSaved }: { fiscalYearId: string; year: number; lines: BudgetLine[]; contract: Contract | null; onClose: () => void; onSaved: (c: Contract) => void }) {
  useLockFiscalYear();
  const { toast } = useFeedback(); const warn = useWarnings();
  const f = useContractValues(fiscalYearId, contract); const { v, setV } = f;
  const detail = useAsync(() => (contract ? api.ppk.contracts.get(contract.id) : Promise.resolve(null)), [contract?.id]);
  const [picked, setPicked] = useState<AllocationRow[] | null>(null);
  const rows = picked ?? detail.data?.allocations.map(({ budget_line_id, amount }) => ({ budget_line_id, amount })) ?? [];
  const [yearAmount, setYearAmount] = useState<number | null>(contract?.year_value ?? null);
  const [busy, setBusy] = useState(false);
  const need = v.is_multi_year ? yearAmount ?? NaN : v.initial_value + (contract?.addendum_total ?? 0);
  // Kontrak di formulir ini selalu draf, jadi porsinya belum memotong pagu.
  const free = paguFree(lines, new Map());
  const check = checkPagu(rows, need, free);
  const usable = lines.filter((l) => l.pagu_terakhir > 0 || rows.some((r) => r.budget_line_id === l.id));
  const pick = (next: AllocationRow[], added?: BudgetLine) => {
    setPicked(next);
    // Program dan kegiatan mengikuti baris pagu pertama; masih bisa diganti.
    if (added && !v.activity_id) setV((x) => ({ ...x, unit_id: x.unit_id || added.unit_id, program_id: added.program_id, activity_id: added.activity_id }));
  };
  const save = async (activate: boolean) => {
    setBusy(true);
    try {
      const r = await api.ppk.contracts.saveWithPagu(contract?.id ?? null, contract?.version ?? null, f.input, { allocations: check.rows, activate, year_amount: v.is_multi_year ? yearAmount : null });
      warn(activate ? 'Kontrak aktif.' : 'Kontrak disimpan sebagai draf.', r.warnings); onSaved(r.data);
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const draftOk = f.ready && check.valid && check.total <= need;
  return <>
    <button type="button" onClick={onClose} className="text-sm text-navy-700 hover:underline">← Daftar kontrak</button>
    <h1 className="mt-1 text-xl font-bold text-navy-900">{contract ? `Ubah Kontrak ${contract.contract_number}` : `Tambah Kontrak TA ${year}`}</h1>
    <p className="mb-4 text-sm text-slate-500">Pilih pagu, isi kontrak, lalu aktifkan.</p>
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="grid gap-4">
        <Card className="p-4"><h2 className="mb-3 font-semibold text-navy-900">A. Sumber pagu</h2>
          <PaguPicker lines={usable} rows={rows} need={need} free={free} onChange={pick} /></Card>
        <Card className="p-4"><h2 className="mb-3 font-semibold text-navy-900">B. Data kontrak</h2>
          <ContractFields f={f} contract={contract} strict>
            {v.is_multi_year && <Field label={`Nilai TA ${year}`} required hint="Bagian nilai kontrak yang dibebankan tahun ini"><RupiahInput value={yearAmount} onChange={setYearAmount} /></Field>}
          </ContractFields></Card>
      </div>
      <div className="grid gap-3 lg:sticky lg:top-0">
        <PaguCheck lines={lines} rows={rows} need={need} free={free} />
        <Button disabled={busy || !f.ready || !check.ok} onClick={() => save(true)}>Simpan & aktifkan</Button>
        <Button variant="outline" disabled={busy || !draftOk} onClick={() => save(false)}>Simpan draf</Button>
        {!f.ready && <p className="text-xs text-slate-500">Lengkapi isian bertanda bintang untuk menyimpan.</p>}
        <p className="text-xs text-slate-500">Bila nilai kontrak melebihi pagu tersedia, kontrak hanya bisa disimpan sebagai draf sampai revisi pagu dicatat.</p>
      </div>
    </div>
  </>;
}

/** Lanjutkan kontrak TA sebelumnya ke TA ini, atau ubah nilai dan pagunya. Nomor kontrak dan data TA asal tetap. */
export function ContinueContractDialog({ fiscalYearId, year, lines, contractId, candidates, onClose, onSaved }: {
  fiscalYearId: string; year: number; lines: BudgetLine[]; contractId: string; candidates: Contract[]; onClose: () => void; onSaved: (c: Contract) => void;
}) {
  const { toast } = useFeedback(); const warn = useWarnings();
  const [id, setId] = useState(contractId);
  const d = useAsync(() => (id ? api.ppk.contracts.get(id, fiscalYearId) : Promise.resolve(null)), [id]);
  const c = d.data?.contract.id === id ? d.data.contract : null;
  const [amount, setAmount] = useState<number | null>(null);
  const [mode, setMode] = useState<'lanjut' | 'tunggakan'>('lanjut');
  const [end, setEnd] = useState('');
  const [rows, setRows] = useState<AllocationRow[]>([]);
  const [busy, setBusy] = useState(false);
  const starts = `${year}-01-01`;
  useEffect(() => {
    if (!c || !d.data) return;
    const reaches = (c.term_end ?? '') >= starts ? c.term_end! : c.effective_end >= starts ? c.effective_end : '';
    setAmount(c.year_value); setEnd(reaches); setRows(d.data.allocations.map(({ budget_line_id, amount: n }) => ({ budget_line_id, amount: n })));
    setMode(c.status === 'selesai' || (c.year_value != null && !reaches) ? 'tunggakan' : 'lanjut');
  }, [c, d.data, starts]);
  const own = new Map(d.data?.allocations.map((a) => [a.budget_line_id, a.amount]) ?? []);
  const free = paguFree(lines, own);
  const need = amount ?? NaN;
  const check = checkPagu(rows, need, free);
  const ongoing = !!c && (c.term_end ?? '') >= starts;
  const ready = !!c && check.ok && (mode === 'tunggakan' || end >= starts);
  const save = async () => {
    setBusy(true);
    try {
      const r = await api.ppk.contracts.setYear(id, { fiscal_year_id: fiscalYearId, amount: need, end_date: mode === 'lanjut' ? end : null, allocations: check.rows });
      warn(`Kontrak ${r.data.contract_number} dilanjutkan ke TA ${year}.`, r.warnings); onSaved(r.data);
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title={`Lanjutkan kontrak ke TA ${year}`} description={`Nomor kontrak tetap sama. Nilai, pagu, dan tagihan TA ${year} dihitung terpisah dari TA sebelumnya.`}
        footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={busy || !ready} onClick={save}>{busy ? 'Menyimpan…' : `Simpan nilai TA ${year}`}</Button></>}>
        {d.error && <Empty>{d.error}</Empty>}
        <div className="grid gap-3 md:grid-cols-2">
          {contractId ? <div className="text-sm md:col-span-2">{c ? <><b className="text-navy-900">{c.contract_number}</b><div className="text-slate-600">{c.vendor_name} · {c.description}</div></> : 'Memuat…'}</div>
            : <Field label="Kontrak TA sebelumnya" required className="md:col-span-2"><Select value={id} onChange={(e) => setId(e.target.value)}><option value="">— Pilih —</option>
              {candidates.map((x) => <option key={x.id} value={x.id}>{[contractProject(x), x.contract_number, x.vendor_name].filter(Boolean).join(' · ')}</option>)}</Select></Field>}
          {c && <>
            <fieldset className="text-sm md:col-span-2"><legend className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-600">Yang dibayar dari TA {year}</legend>
              <label className={cn('mr-5 inline-flex items-center gap-2 py-1', c.status === 'selesai' && 'text-slate-400')}><input type="radio" name="mode" checked={mode === 'lanjut'} disabled={c.status === 'selesai'} onChange={() => setMode('lanjut')} />Pekerjaan berlanjut di TA {year}</label>
              {!ongoing && <label className="inline-flex items-center gap-2 py-1"><input type="radio" name="mode" checked={mode === 'tunggakan'} onChange={() => setMode('tunggakan')} />Hanya tunggakan TA sebelumnya</label>}
            </fieldset>
            <Field label={`Nilai TA ${year}`} required><RupiahInput value={amount} onChange={setAmount} /></Field>
            {mode === 'lanjut' && <Field label="Akhir masa kontrak" required hint={end && end < starts ? `Harus di tahun ${year} atau sesudahnya` : undefined}><Input type="date" min={starts} value={end} onChange={(e) => setEnd(e.target.value)} /></Field>}
          </>}
        </div>
        {c && <div className="mt-4 grid items-start gap-4 md:grid-cols-[minmax(0,1fr)_18rem]">
          <div><h3 className="mb-2 text-sm font-semibold text-navy-900">Sumber pagu TA {year}</h3>
            <PaguPicker lines={lines.filter((l) => l.pagu_terakhir > 0 || own.has(l.id))} rows={rows} need={need} free={free} onChange={setRows} /></div>
          <PaguCheck lines={lines} rows={rows} need={need} free={free} />
        </div>}
      </DialogContent>
    </Dialog>
  );
}
