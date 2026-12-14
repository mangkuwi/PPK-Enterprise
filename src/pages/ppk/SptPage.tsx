import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Check, Clock, FileSpreadsheet, MapPin, Plane, Plus, Search, Users, Wallet, X } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Card, Empty, PageHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { cn } from '@/lib/utils';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { PpkGate } from '@/features/ppk/PpkGate';
import { RupiahInput, rp } from '@/features/ppk/inputs';
import { api } from '@/services/api';
import { jakartaToday } from '@shared/date';
import { SPT_UANG, sptDays, sptRecap, sptTotal, type Spt, type SptInput } from '@shared/ppk/spt';

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tgl = (d: string) => `${Number(d.slice(8))} ${BULAN[Number(d.slice(5, 7)) - 1]}`;
const rentang = (s: Spt) => (s.tgl_berangkat === s.tgl_kembali ? tgl(s.tgl_berangkat) : `${tgl(s.tgl_berangkat)} – ${tgl(s.tgl_kembali)}`);
const inisial = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
type Filter = 'semua' | 'belum' | 'cair';

export default function SptPage() {
  const { can } = usePpkAccess();
  const { toast } = useFeedback();
  const thisYear = Number(jakartaToday().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const q = useAsync(() => api.ppk.spt.list(year), [year]);
  const [filter, setFilter] = useState<Filter>('semua');
  const [who, setWho] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<Spt | 'baru' | null>(null);
  const list = useMemo(() => q.data ?? [], [q.data]);
  const recap = useMemo(() => sptRecap(list), [list]);
  const shown = list.filter((s) => (filter === 'semua' || (filter === 'cair') === !!s.tgl_cair)
    && (!who || s.pegawai.toLowerCase() === who.toLowerCase())
    && (!search || `${s.nomor_st} ${s.kode_kegiatan} ${s.kegiatan} ${s.lokasi} ${s.pegawai}`.toLowerCase().includes(search.toLowerCase())));
  const toggle = async (s: Spt) => {
    try { await api.ppk.spt.setCair([s.id], s.tgl_cair ? null : jakartaToday()); q.reload(); } catch (e) { toast(errMsg(e), 'error'); }
  };

  const kpi = [
    { label: 'Jumlah SPT', value: `${recap.spt}`, sub: `${recap.pegawai.length} pegawai`, icon: Plane, tone: 'from-blue-600 to-sky-500' },
    { label: 'Total Uang Perjalanan Dinas', value: rp(recap.total), sub: `TA ${year}`, icon: Wallet, tone: 'from-indigo-600 to-violet-500' },
    { label: 'Sudah Cair', value: rp(recap.cair), sub: `${pct(recap.cair, recap.total)}% dari total`, icon: BadgeCheck, tone: 'from-emerald-600 to-teal-500', bar: pct(recap.cair, recap.total) },
    { label: 'Belum Cair', value: rp(recap.belum), sub: `${recap.spt_belum} SPT menunggu`, icon: Clock, tone: 'from-amber-500 to-orange-500' }
  ];

  return (
    <Page>
      <PpkGate>
        <PageHeader title="Rekap SPT & Perjalanan Dinas" subtitle="Surat tugas per pegawai, uang perjalanan dinas yang didapat, dan tanda sudah cair atau belum."
          actions={<>
            <Select className="w-32" value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Tahun">
              {[thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map((y) => <option key={y} value={y}>TA {y}</option>)}
            </Select>
            {can('master') && <Button variant="outline" asChild><Link to="/ppk/impor"><FileSpreadsheet size={16} />Impor Excel</Link></Button>}
            {can('write') && <Button className="bg-blue-600 hover:bg-blue-700" onClick={() => setEdit('baru')}><Plus size={16} />Tambah SPT</Button>}
          </>} />

        <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {kpi.map((k) => (
            <div key={k.label} className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="flex items-start gap-3">
                <span className={cn('grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br text-white shadow-md', k.tone)}><k.icon size={20} /></span>
                <div className="min-w-0">
                  <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{k.label}</div>
                  <div className="mt-0.5 truncate text-lg font-bold tabular-nums text-navy-900" title={k.value}>{k.value}</div>
                  <div className="text-xs text-slate-500">{k.sub}</div>
                </div>
              </div>
              {k.bar !== undefined && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400" style={{ width: `${k.bar}%` }} /></div>}
            </div>))}
        </div>

        {q.error && <Empty>{q.error}</Empty>}
        {!!recap.pegawai.length && <>
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy-900"><Users size={16} />Rekap per pegawai
            {who && <button onClick={() => setWho(null)} className="ml-2 inline-flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700 hover:bg-blue-100"><X size={12} />Tampilkan semua pegawai</button>}
          </div>
          <div className="mb-5 grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {recap.pegawai.map((p) => {
              const on = who?.toLowerCase() === p.pegawai.toLowerCase(); const c = pct(p.cair, p.total);
              return (
                <button key={p.pegawai} onClick={() => setWho(on ? null : p.pegawai)} aria-pressed={on}
                  className={cn('rounded-2xl border bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md', on ? 'border-blue-500 ring-2 ring-blue-200' : 'border-slate-200')}>
                  <div className="flex items-center gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-navy-800 to-blue-600 text-sm font-bold text-white">{inisial(p.pegawai)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-navy-900">{p.pegawai}</div>
                      <div className="text-xs text-slate-500">{p.spt} SPT · {p.hari} hari</div>
                    </div>
                    <div className="text-right"><div className="text-sm font-bold tabular-nums text-navy-900">{rp(p.total)}</div><div className="text-[11px] text-slate-500">total</div></div>
                  </div>
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-amber-100" title={`Sudah cair ${c}%`}><div className="h-full rounded-full bg-emerald-500" style={{ width: `${c}%` }} /></div>
                  <div className="mt-1.5 flex justify-between text-xs tabular-nums">
                    <span className="text-emerald-700">Cair {rp(p.cair)}</span>
                    <span className={p.belum ? 'font-medium text-amber-700' : 'text-slate-400'}>Belum {rp(p.belum)}</span>
                  </div>
                </button>);
            })}
          </div>
        </>}

        <div className="mb-3 flex flex-wrap items-center gap-2">
          {([['semua', `Semua (${list.length})`], ['belum', `Belum cair (${recap.spt_belum})`], ['cair', `Sudah cair (${list.length - recap.spt_belum})`]] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k}
              className={cn('rounded-full px-3 py-1 text-sm', filter === k ? 'bg-blue-600 font-semibold text-white' : 'bg-slate-100 text-slate-700 hover:bg-slate-200')}>{l}</button>))}
          <div className="relative ml-auto w-full sm:w-72">
            <Search size={15} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <Input className="pl-8" placeholder="Cari nomor ST, kegiatan, lokasi, pegawai" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Cari SPT" />
          </div>
        </div>

        {!q.loading && !shown.length && <Empty>{list.length ? 'Tidak ada SPT pada pilihan ini.' : `Belum ada SPT untuk TA ${year}. Tekan Tambah SPT atau impor dari Excel.`}</Empty>}
        {!!shown.length && (
          <Card className="overflow-auto rounded-2xl">
            <table className="w-full min-w-[860px] text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>
                <th className="w-14 px-3 py-2.5 text-center">Cair</th><th className="px-3 py-2.5 text-left">Surat Tugas</th><th className="px-3 py-2.5 text-left">Kegiatan</th>
                <th className="px-3 py-2.5 text-left">Tanggal</th><th className="px-3 py-2.5 text-left">Pegawai</th><th className="px-3 py-2.5 text-right">Uang Perjadin</th><th className="px-3 py-2.5 text-left">Status</th>
              </tr></thead>
              <tbody>{shown.map((s) => {
                const done = !!s.tgl_cair;
                return (
                  <tr key={s.id} className={cn('border-t border-slate-100 align-top transition-colors hover:bg-blue-50/40', done && 'bg-emerald-50/40')}>
                    <td className="px-3 py-3 text-center">
                      <button role="checkbox" aria-checked={done} aria-label={`${done ? 'Batalkan tanda cair' : 'Tandai sudah cair'}: ${s.nomor_st} ${s.pegawai}`} disabled={!can('write')} onClick={() => void toggle(s)}
                        className={cn('grid h-6 w-6 place-items-center rounded-md border-2 transition', done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 bg-white hover:border-emerald-500')}>{done && <Check size={15} />}</button>
                    </td>
                    <td className="px-3 py-3"><button onClick={() => setEdit(s)} className="text-left font-semibold text-navy-900 hover:underline">{s.nomor_st}</button>
                      {s.kode_kegiatan && <div className="font-mono text-[11px] text-slate-500">{s.kode_kegiatan}</div>}</td>
                    <td className="max-w-xs px-3 py-3"><div className="line-clamp-2 text-slate-800">{s.kegiatan}</div>
                      {s.lokasi && <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} />{s.lokasi}</div>}</td>
                    <td className="whitespace-nowrap px-3 py-3"><div>{rentang(s)}</div><div className="text-xs text-slate-500">{sptDays(s)} hari</div></td>
                    <td className="whitespace-nowrap px-3 py-3 font-medium text-slate-800">{s.pegawai}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-navy-900" title={SPT_UANG.map(([k, l]) => `${l}: ${rp(s[k])}`).join('\n')}>{rp(sptTotal(s))}</td>
                    <td className="whitespace-nowrap px-3 py-3">{done
                      ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800"><BadgeCheck size={13} />Cair {tgl(s.tgl_cair!)}</span>
                      : <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"><Clock size={13} />Belum cair</span>}</td>
                  </tr>);
              })}</tbody>
              <tfoot><tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={5} className="px-3 py-2.5 text-right text-slate-600">Jumlah {shown.length} SPT</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-navy-900">{rp(shown.reduce((n, s) => n + sptTotal(s), 0))}</td><td />
              </tr></tfoot>
            </table>
          </Card>
        )}
        <p className="mt-3 text-xs text-slate-500">Centang kotak Cair saat uang perjalanan dinas sudah diterima (tanggal cair = hari ini; ubah lewat rincian SPT). SPT yang salah dicatat diarsipkan, tidak dihapus.</p>

        <Dialog open={!!edit} onOpenChange={(o) => { if (!o) setEdit(null); }}>
          {edit && <SptForm spt={edit === 'baru' ? null : edit} names={recap.pegawai.map((p) => p.pegawai)} canEdit={can('write')} onDone={() => { q.reload(); }} onClose={() => setEdit(null)} />}
        </Dialog>
      </PpkGate>
    </Page>
  );
}

const EMPTY: SptInput = { nomor_st: '', tanggal_st: null, kode_kegiatan: '', kegiatan: '', lokasi: '', tgl_berangkat: '', tgl_kembali: '', pegawai: '',
  uang_harian: 0, uang_penginapan: 0, uang_transport: 0, uang_lain: 0, catatan: '' };
const pick = (s: Spt): SptInput => ({ nomor_st: s.nomor_st, tanggal_st: s.tanggal_st, kode_kegiatan: s.kode_kegiatan, kegiatan: s.kegiatan, lokasi: s.lokasi, tgl_berangkat: s.tgl_berangkat,
  tgl_kembali: s.tgl_kembali, pegawai: s.pegawai, uang_harian: s.uang_harian, uang_penginapan: s.uang_penginapan, uang_transport: s.uang_transport, uang_lain: s.uang_lain, catatan: s.catatan });

function SptForm({ spt, names, canEdit, onDone, onClose }: { spt: Spt | null; names: string[]; canEdit: boolean; onDone: () => void; onClose: () => void }) {
  const { toast, confirm } = useFeedback();
  const people = useAsync(() => api.ppk.agendas.people(), []);
  const [v, setV] = useState<SptInput>(spt ? pick(spt) : EMPTY);
  const [cair, setCair] = useState(spt?.tgl_cair ?? '');
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<SptInput>) => setV({ ...v, ...p });
  const ok = v.nomor_st.trim() && v.kegiatan.trim() && v.pegawai.trim() && v.tgl_berangkat && v.tgl_kembali && v.tgl_kembali >= v.tgl_berangkat;
  const save = async (lagi: boolean) => {
    setBusy(true);
    try {
      const r = await api.ppk.spt.save(spt?.id ?? null, spt?.version ?? null, v);
      if ((spt?.tgl_cair ?? '') !== cair) await api.ppk.spt.setCair([r.id], cair || null);
      toast(spt ? 'SPT diperbarui.' : `SPT ${v.nomor_st} untuk ${v.pegawai} ditambahkan.`, 'success'); onDone();
      // Satu surat tugas sering untuk beberapa pegawai: data surat dipertahankan, pegawai dan uang dikosongkan.
      if (lagi) { setV({ ...v, pegawai: '', uang_harian: 0, uang_penginapan: 0, uang_transport: 0, uang_lain: 0, catatan: '' }); setCair(''); } else onClose();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const archive = async () => {
    if (!spt || !await confirm({ title: 'Arsipkan SPT', message: `Arsipkan SPT ${spt.nomor_st} untuk ${spt.pegawai}? Data hilang dari rekap, riwayatnya tetap tersimpan.`, confirmLabel: 'Arsipkan' })) return;
    try { await api.ppk.spt.archive(spt.id); toast('SPT diarsipkan.', 'success'); onDone(); onClose(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const allNames = [...new Set([...(people.data ?? []).map((p) => p.name), ...names])].sort();
  return (
    <DialogContent wide title={spt ? 'Rincian SPT' : 'Tambah SPT'} description={spt ? `Dicatat ${spt.created_by}${spt.cair_by ? ` · ditandai cair oleh ${spt.cair_by}` : ''}` : 'Satu isian = satu pegawai pada satu surat tugas.'}
      footer={<>{spt && canEdit && <Button variant="outline" className="mr-auto" disabled={busy} onClick={() => void archive()}>Arsipkan</Button>}
        {!spt && canEdit && <Button variant="outline" disabled={busy || !ok} onClick={() => void save(true)}>Simpan & tambah pegawai lain</Button>}
        {canEdit && <Button disabled={busy || !ok} onClick={() => void save(false)}>Simpan</Button>}</>}>
      <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <Field label="Nomor ST" required className="sm:col-span-2"><Input value={v.nomor_st} maxLength={120} autoFocus onChange={(e) => set({ nomor_st: e.target.value })} /></Field>
        <Field label="Tanggal ST" className="sm:col-span-2"><Input type="date" value={v.tanggal_st ?? ''} onChange={(e) => set({ tanggal_st: e.target.value || null })} /></Field>
        <Field label="Kode SPEED" className="sm:col-span-2"><Input value={v.kode_kegiatan} maxLength={40} placeholder="26PMSD0016" onChange={(e) => set({ kode_kegiatan: e.target.value })} /></Field>
        <Field label="Kegiatan" required className="sm:col-span-6"><Input value={v.kegiatan} maxLength={500} onChange={(e) => set({ kegiatan: e.target.value })} /></Field>
        <Field label="Lokasi" className="sm:col-span-2"><Input value={v.lokasi} maxLength={200} onChange={(e) => set({ lokasi: e.target.value })} /></Field>
        <Field label="Berangkat" required className="sm:col-span-2"><Input type="date" value={v.tgl_berangkat} onChange={(e) => set({ tgl_berangkat: e.target.value, tgl_kembali: v.tgl_kembali || e.target.value })} /></Field>
        <Field label="Kembali" required className="sm:col-span-2"><Input type="date" value={v.tgl_kembali} min={v.tgl_berangkat} onChange={(e) => set({ tgl_kembali: e.target.value })} /></Field>
        <Field label="Nama pegawai" required className="sm:col-span-6"><Input list="spt-pegawai" value={v.pegawai} maxLength={120} onChange={(e) => set({ pegawai: e.target.value })} />
          <datalist id="spt-pegawai">{allNames.map((n) => <option key={n} value={n} />)}</datalist></Field>
        {SPT_UANG.map(([k, l]) => (
          <Field key={k} label={l} className="sm:col-span-3"><RupiahInput aria-label={l} value={v[k] || null} onChange={(n) => set({ [k]: n ?? 0 } as Partial<SptInput>)} /></Field>))}
        <div className="flex items-center justify-between rounded-xl bg-gradient-to-r from-navy-900 to-blue-700 px-4 py-3 text-white sm:col-span-6">
          <span className="text-sm">Total uang perjalanan dinas</span><span className="text-lg font-bold tabular-nums">{rp(sptTotal(v))}</span>
        </div>
        <Field label="Tanggal cair (kosong = belum cair)" className="sm:col-span-3"><Input type="date" value={cair} onChange={(e) => setCair(e.target.value)} /></Field>
        <Field label="Catatan" className="sm:col-span-6"><Textarea value={v.catatan} maxLength={1000} onChange={(e) => set({ catatan: e.target.value })} /></Field>
      </fieldset>
    </DialogContent>
  );
}
