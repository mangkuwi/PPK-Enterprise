import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { BadgeCheck, Calculator, Check, Minus, Clock, FileSpreadsheet, FileUp, MapPin, Plane, Plus, Search, Trash2, Users, Wallet, X } from 'lucide-react';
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
import { YearSelect, useYear } from '@/features/year/useYear';
import { dasarSbm, hitungSbm, PROVINSI, SBM_HOTEL, SBM_JENIS, tebakJenis, tebakProvinsi, type SbmHasil, type SbmHotel, type SbmJenis } from '@shared/ppk/sbm';

type Hari = Partial<Pick<SbmHasil, 'hari_harian' | 'hari_khusus' | 'malam'>>;
import { SPT_UANG, sptDays, sptRecap, sptTotal, type Spt, type SptInput, type SuratTugasDraft } from '@shared/ppk/spt';

const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const tgl = (d: string) => `${Number(d.slice(8))} ${BULAN[Number(d.slice(5, 7)) - 1]}`;
const rentang = (s: Spt) => (s.tgl_berangkat === s.tgl_kembali ? tgl(s.tgl_berangkat) : `${tgl(s.tgl_berangkat)} – ${tgl(s.tgl_kembali)}`);
const inisial = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('');
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
type Filter = 'semua' | 'belum' | 'cair';

export default function SptPage() {
  const { can } = usePpkAccess();
  const { toast, confirm } = useFeedback();
  const [year, setYear] = useYear();
  const q = useAsync(() => api.ppk.spt.list(year), [year]);
  // Nama pegawai tahun sebelumnya ikut dikenali, supaya saran nama tidak kosong di awal tahun.
  const prev = useAsync(() => api.ppk.spt.list(year - 1), [year]);
  const reload = (berangkat: string) => { const y = Number(berangkat.slice(0, 4)); if (y && y !== year) setYear(y); q.reload(); };
  const [filter, setFilter] = useState<Filter>('semua');
  const [who, setWho] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [edit, setEdit] = useState<Spt | 'baru' | null>(null);
  const [fromPdf, setFromPdf] = useState<SuratTugasDraft | null>(null);
  const list = useMemo(() => q.data ?? [], [q.data]);
  const recap = useMemo(() => sptRecap(list), [list]);
  const names = useMemo(() => [...new Map([...list, ...(prev.data ?? [])].map((s) => [s.pegawai.toLowerCase(), s.pegawai])).values()].sort(), [list, prev.data]);
  const shown = list.filter((s) => (filter === 'semua' || (filter === 'cair') === !!s.tgl_cair)
    && (!who || s.pegawai.toLowerCase() === who.toLowerCase())
    && (!search || `${s.nomor_st} ${s.kode_kegiatan} ${s.kegiatan} ${s.lokasi} ${s.pegawai}`.toLowerCase().includes(search.toLowerCase())));
  const readPdf = async () => {
    try {
      const r = await api.ppk.spt.readPdf();
      if (!r) return;
      if (!r.draft) toast(`${r.filename}: teks Surat Tugas tidak terbaca (mungkin hasil pindai). Isi lewat Tambah SPT.`, 'error');
      else setFromPdf(r.draft);
    } catch (e) { toast(errMsg(e), 'error'); }
  };
  const setCair = async (s: Spt, tgl: string | null) => {
    try { await api.ppk.spt.setCair([s.id], tgl); q.reload(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  // Hapus = diarsipkan (trigger DB melarang DELETE); hilang dari rekap, riwayat audit tetap ada.
  const hapus = async (items: Spt[]) => {
    const s = items[0]!;
    const msg = items.length > 1 ? `Hapus SPT ${s.nomor_st} beserta ${items.length} pegawainya?` : `Hapus ${s.pegawai} dari SPT ${s.nomor_st}?`;
    if (!await confirm({ title: 'Hapus SPT', message: `${msg} Data hilang dari rekap; riwayatnya tetap tersimpan.`, confirmLabel: 'Hapus' })) return;
    try { for (const x of items) await api.ppk.spt.archive(x.id); toast('SPT dihapus.', 'success'); } catch (e) { toast(errMsg(e), 'error'); }
    q.reload();
  };
  // Satu kelompok = satu surat tugas (urutan tanggal berangkat terbaru), pegawainya di bawahnya.
  const groups = [...shown.reduce((m, s) => m.set(s.nomor_st.toLowerCase(), [...(m.get(s.nomor_st.toLowerCase()) ?? []), s]), new Map<string, Spt[]>()).values()];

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
            <YearSelect value={year} onChange={(y) => y && setYear(y)} />
            {can('master') && <Button variant="outline" asChild><Link to="/ppk/impor?modul=spt"><FileSpreadsheet size={16} />Impor Excel</Link></Button>}
            {can('write') && <Button variant="outline" onClick={() => void readPdf()}><FileUp size={16} />Unggah PDF Surat Tugas</Button>}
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
          <Card className="relative overflow-auto rounded-2xl">
            <table className="w-full min-w-[980px] border-collapse text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr>
                <th className="w-12 px-3 py-2.5 text-center">No</th><th className="px-3 py-2.5 text-left">Tanggal SPT</th><th className="px-3 py-2.5 text-left">No SPT</th>
                <th className="px-3 py-2.5 text-left">Kegiatan</th><th className="px-3 py-2.5 text-left">Nama</th><th className="px-3 py-2.5 text-right">SPJ Didapat</th>
                <th className="w-20 px-3 py-2.5 text-center">Status Cair</th><th className="px-3 py-2.5 text-left">Tanggal Cair</th>{can('write') && <th className="w-10 px-2 py-2.5"><span className="sr-only">Hapus</span></th>}
              </tr></thead>
              {groups.map((g, gi) => (
                <tbody key={g[0]!.nomor_st} className="border-t-2 border-slate-200">{g.map((s, i) => {
                  const done = !!s.tgl_cair; const top = i === 0;
                  const head = 'px-3 py-3 align-middle';
                  return (
                    <tr key={s.id} className={cn('transition-colors hover:bg-blue-50/40', i > 0 && 'border-t border-slate-100', done && 'bg-emerald-50/50')}>
                      {top && <>
                        <td rowSpan={g.length} className={cn(head, 'bg-white text-center font-semibold text-slate-500')}>{gi + 1}</td>
                        <td rowSpan={g.length} className={cn(head, 'whitespace-nowrap bg-white')}>{rentang(s)} {s.tgl_kembali.slice(0, 4)}<div className="text-xs text-slate-500">{sptDays(s)} hari</div></td>
                        <td rowSpan={g.length} className={cn(head, 'bg-white')}><div className="font-semibold text-navy-900">{s.nomor_st}</div>
                          {s.kode_kegiatan && <div className="font-mono text-[11px] text-slate-500">{s.kode_kegiatan}</div>}
                          {can('write') && g.length > 1 && <button onClick={() => void hapus(g)} className="mt-1 inline-flex items-center gap-1 text-xs text-slate-400 hover:text-red-600"><Trash2 size={12} />Hapus SPT ini</button>}</td>
                        <td rowSpan={g.length} className={cn(head, 'max-w-sm bg-white')}><div className="text-slate-800">{s.kegiatan}</div>
                          {s.lokasi && <div className="mt-0.5 inline-flex items-center gap-1 text-xs text-slate-500"><MapPin size={12} />{s.lokasi}</div>}</td>
                      </>}
                      <td className="whitespace-nowrap border-l border-slate-100 px-3 py-2"><button onClick={() => setEdit(s)} className="font-medium text-slate-800 hover:text-blue-700 hover:underline" title="Rincian / ubah">{s.pegawai}</button></td>
                      <td className="whitespace-nowrap px-3 py-2 text-right font-semibold tabular-nums text-navy-900" title={SPT_UANG.map(([k, l]) => `${l}: ${rp(s[k])}`).join('\n')}>{sptTotal(s) ? rp(sptTotal(s)) : <span className="font-normal text-slate-400">belum diisi</span>}</td>
                      <td className="px-3 py-2 text-center">
                        <button role="checkbox" aria-checked={done} aria-label={`${done ? 'Batalkan tanda cair' : 'Tandai sudah cair'}: ${s.nomor_st} ${s.pegawai}`} disabled={!can('write')} onClick={() => void setCair(s, done ? null : jakartaToday())}
                          className={cn('mx-auto grid h-6 w-6 place-items-center rounded-md border-2 transition', done ? 'border-emerald-600 bg-emerald-600 text-white' : 'border-slate-300 bg-white hover:border-emerald-500')}>{done && <Check size={15} />}</button>
                      </td>
                      <td className="whitespace-nowrap px-3 py-2">{done
                        ? <Input type="date" aria-label={`Tanggal cair ${s.pegawai}`} className="h-8 w-36 border-emerald-200 text-xs" value={s.tgl_cair!} disabled={!can('write')} onChange={(e) => e.target.value && void setCair(s, e.target.value)} />
                        : <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800"><Clock size={13} />Belum cair</span>}</td>
                      {can('write') && <td className="px-2 py-2 text-center"><button onClick={() => void hapus([s])} aria-label={`Hapus ${s.pegawai} dari ${s.nomor_st}`} title="Hapus"
                        className="grid h-7 w-7 place-items-center rounded-md text-slate-400 transition hover:bg-red-50 hover:text-red-600"><Trash2 size={15} /></button></td>}
                    </tr>);
                })}</tbody>))}
              <tfoot><tr className="border-t-2 border-slate-200 bg-slate-50 font-semibold">
                <td colSpan={5} className="px-3 py-2.5 text-right text-slate-600">{groups.length} SPT · {shown.length} pegawai</td>
                <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums text-navy-900">{rp(shown.reduce((n, s) => n + sptTotal(s), 0))}</td><td colSpan={can('write') ? 3 : 2} />
              </tr></tfoot>
            </table>
          </Card>
        )}
        <p className="mt-3 text-xs text-slate-500">Centang Status Cair saat SPJ sudah diterima (tanggal cair otomatis hari ini dan bisa diubah). Klik nama untuk mengubah rincian uang. Tombol tempat sampah menghapus SPT dari rekap; riwayatnya tetap tersimpan.</p>

        <Dialog open={!!edit} onOpenChange={(o) => { if (!o) setEdit(null); }}>
          {edit && <SptForm spt={edit === 'baru' ? null : edit} names={names} canEdit={can('write')} onDone={reload} onClose={() => setEdit(null)} />}
        </Dialog>
        <Dialog open={!!fromPdf} onOpenChange={(o) => { if (!o) setFromPdf(null); }}>
          {fromPdf && <FromPdfForm draft={fromPdf} known={names} onDone={(d) => { setFromPdf(null); reload(d); }} />}
        </Dialog>
      </PpkGate>
    </Page>
  );
}

const EMPTY: SptInput = { nomor_st: '', tanggal_st: null, kode_kegiatan: '', kegiatan: '', lokasi: '', tgl_berangkat: '', tgl_kembali: '', pegawai: '',
  uang_harian: 0, uang_rapat: 0, uang_penginapan: 0, uang_transport: 0, uang_lain: 0, catatan: '' };
const pick = (s: Spt): SptInput => ({ nomor_st: s.nomor_st, tanggal_st: s.tanggal_st, kode_kegiatan: s.kode_kegiatan, kegiatan: s.kegiatan, lokasi: s.lokasi, tgl_berangkat: s.tgl_berangkat,
  tgl_kembali: s.tgl_kembali, pegawai: s.pegawai, uang_harian: s.uang_harian, uang_rapat: s.uang_rapat, uang_penginapan: s.uang_penginapan, uang_transport: s.uang_transport, uang_lain: s.uang_lain, catatan: s.catatan });

function SptForm({ spt, names, canEdit, onDone, onClose }: { spt: Spt | null; names: string[]; canEdit: boolean; onDone: (berangkat: string) => void; onClose: () => void }) {
  const { toast, confirm } = useFeedback();
  const people = useAsync(() => api.ppk.agendas.people(), []);
  const [v, setV] = useState<SptInput>(spt ? pick(spt) : EMPTY);
  const [cair, setCair] = useState(spt?.tgl_cair ?? '');
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<SptInput>) => setV({ ...v, ...p });
  // Isian uang digambar ulang setelah Hitung: kolom yang menjadi 0 harus ikut kosong.
  const [rev, setRev] = useState(0);
  const ok = v.nomor_st.trim() && v.kegiatan.trim() && v.pegawai.trim() && v.tgl_berangkat && v.tgl_kembali && v.tgl_kembali >= v.tgl_berangkat;
  const save = async (lagi: boolean) => {
    setBusy(true);
    try {
      const r = await api.ppk.spt.save(spt?.id ?? null, spt?.version ?? null, v);
      if ((spt?.tgl_cair ?? '') !== cair) await api.ppk.spt.setCair([r.id], cair || null);
      toast(spt ? 'SPT diperbarui.' : `SPT ${v.nomor_st} untuk ${v.pegawai} ditambahkan.`, 'success'); onDone(v.tgl_berangkat);
      // Satu surat tugas sering untuk beberapa pegawai: data surat dan uang (tarif sama) dipertahankan, nama dikosongkan.
      if (lagi) { setV({ ...v, pegawai: '', catatan: '' }); setCair(''); } else onClose();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const archive = async () => {
    if (!spt || !await confirm({ title: 'Hapus SPT', message: `Hapus ${spt.pegawai} dari SPT ${spt.nomor_st}? Data hilang dari rekap; riwayatnya tetap tersimpan.`, confirmLabel: 'Hapus' })) return;
    try { await api.ppk.spt.archive(spt.id); toast('SPT dihapus.', 'success'); onDone(v.tgl_berangkat); onClose(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const allNames = [...new Set([...(people.data ?? []).map((p) => p.name), ...names])].sort();
  return (
    <DialogContent wide title={spt ? 'Rincian SPT' : 'Tambah SPT'} description={spt ? `Dicatat ${spt.created_by}${spt.cair_by ? ` · ditandai cair oleh ${spt.cair_by}` : ''}` : 'Satu isian = satu pegawai pada satu surat tugas.'}
      footer={<>{spt && canEdit && <Button variant="outline" className="mr-auto" disabled={busy} onClick={() => void archive()}><Trash2 size={15} />Hapus</Button>}
        {!spt && canEdit && <Button variant="outline" disabled={busy || !ok} onClick={() => void save(true)}>Simpan & tambah pegawai lain</Button>}
        {canEdit && <Button disabled={busy || !ok} onClick={() => void save(false)}>Simpan</Button>}</>}>
      <fieldset disabled={!canEdit} className="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <Field label="Nomor ST" required className="sm:col-span-2"><Input value={v.nomor_st} maxLength={120} autoFocus onChange={(e) => set({ nomor_st: e.target.value })} /></Field>
        <Field label="Tanggal ST" className="sm:col-span-2"><Input type="date" value={v.tanggal_st ?? ''} onChange={(e) => set({ tanggal_st: e.target.value || null })} /></Field>
        <Field label="Kode SPEED" className="sm:col-span-2"><Input value={v.kode_kegiatan} maxLength={40} placeholder={`${jakartaToday().slice(2, 4)}PMSD0016`} onChange={(e) => set({ kode_kegiatan: e.target.value })} /></Field>
        <Field label="Kegiatan" required className="sm:col-span-6"><Input value={v.kegiatan} maxLength={500} onChange={(e) => set({ kegiatan: e.target.value })} /></Field>
        <Field label="Lokasi" className="sm:col-span-2"><Input value={v.lokasi} maxLength={200} onChange={(e) => set({ lokasi: e.target.value })} /></Field>
        <Field label="Berangkat" required className="sm:col-span-2"><Input type="date" value={v.tgl_berangkat} onChange={(e) => set({ tgl_berangkat: e.target.value, tgl_kembali: v.tgl_kembali || e.target.value })} /></Field>
        <Field label="Kembali" required className="sm:col-span-2"><Input type="date" value={v.tgl_kembali} min={v.tgl_berangkat} onChange={(e) => set({ tgl_kembali: e.target.value })} /></Field>
        <Field label="Nama pegawai" required className="sm:col-span-6"><Input list="spt-pegawai" value={v.pegawai} maxLength={120} onChange={(e) => set({ pegawai: e.target.value })} />
          <datalist id="spt-pegawai">{allNames.map((n) => <option key={n} value={n} />)}</datalist></Field>
        {canEdit && <SbmPanel v={v} auto={!spt} onApply={(p) => { set(p); setRev((n) => n + 1); }} />}
        {SPT_UANG.map(([k, l]) => (
          <Field key={`${k}${rev}`} label={l} className="sm:col-span-3"><RupiahInput aria-label={l} value={v[k] || null} onChange={(n) => set({ [k]: n ?? 0 } as Partial<SptInput>)} /></Field>))}
        <div className="flex items-center justify-between rounded-xl bg-gradient-to-r from-navy-900 to-blue-700 px-4 py-3 text-white sm:col-span-6">
          <span className="text-sm">Total uang perjalanan dinas</span><span className="text-lg font-bold tabular-nums">{rp(sptTotal(v))}</span>
        </div>
        <Field label="Tanggal cair (kosong = belum cair)" className="sm:col-span-3"><Input type="date" value={cair} onChange={(e) => setCair(e.target.value)} /></Field>
        <Field label="Catatan" className="sm:col-span-6"><Textarea value={v.catatan} maxLength={1000} onChange={(e) => set({ catatan: e.target.value })} /></Field>
      </fieldset>
    </DialogContent>
  );
}

/** Hasil baca PDF Surat Tugas: data surat bisa dibetulkan, pegawai dipilih, uang diisi sekali untuk semua yang dicentang. */
function FromPdfForm({ draft, known, onDone }: { draft: SuratTugasDraft; known: string[]; onDone: (berangkat: string) => void }) {
  const { toast } = useFeedback();
  const { access } = usePpkAccess();
  const [v, setV] = useState<SptInput>({ ...EMPTY, nomor_st: draft.nomor_st, tanggal_st: draft.tanggal_st, kode_kegiatan: draft.kode_kegiatan, kegiatan: draft.kegiatan,
    lokasi: draft.lokasi, tgl_berangkat: draft.tgl_berangkat ?? '', tgl_kembali: draft.tgl_kembali ?? '' });
  // Bawaan: nama yang sudah pernah direkap atau nama akun yang masuk; bila tidak ada, semua.
  const mine = (n: string) => [...known, access?.user_name ?? ''].some((k) => k && k.toLowerCase() === n.toLowerCase());
  const [chosen, setChosen] = useState<Set<string>>(() => new Set(draft.pegawai.some(mine) ? draft.pegawai.filter(mine) : draft.pegawai));
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<SptInput>) => setV({ ...v, ...p });
  // Isian uang digambar ulang setelah Hitung: kolom yang menjadi 0 harus ikut kosong.
  const [rev, setRev] = useState(0);
  const flip = (n: string) => { const x = new Set(chosen); if (x.has(n)) x.delete(n); else x.add(n); setChosen(x); };
  const ok = v.nomor_st.trim() && v.kegiatan.trim() && v.tgl_berangkat && v.tgl_kembali && v.tgl_kembali >= v.tgl_berangkat && chosen.size;
  const save = async () => {
    setBusy(true); let added = 0; const skipped: string[] = [];
    try {
      for (const p of draft.pegawai.filter((n) => chosen.has(n))) {
        try { await api.ppk.spt.save(null, null, { ...v, pegawai: p }); added++; } catch (e) { if (/sudah ada/.test(errMsg(e))) skipped.push(p); else throw e; }
      }
      toast(`${added} SPT ditambahkan${skipped.length ? `; ${skipped.length} sudah ada, dilewati` : ''}.`, 'success'); onDone(v.tgl_berangkat);
    } catch (e) { toast(`${added} SPT tersimpan, lalu gagal: ${errMsg(e)}`, 'error'); if (added) onDone(v.tgl_berangkat); } finally { setBusy(false); }
  };
  return (
    <DialogContent wide title="Dari PDF Surat Tugas" description="Hasil baca otomatis dari teks PDF. Periksa dulu sebelum menyimpan; PDF tidak disimpan."
      footer={<Button disabled={busy || !ok} onClick={() => void save()}>Simpan {chosen.size} SPT</Button>}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-6">
        <Field label="Nomor ST" required className="sm:col-span-2"><Input value={v.nomor_st} maxLength={120} onChange={(e) => set({ nomor_st: e.target.value })} /></Field>
        <Field label="Tanggal ST" className="sm:col-span-2"><Input type="date" value={v.tanggal_st ?? ''} onChange={(e) => set({ tanggal_st: e.target.value || null })} /></Field>
        <Field label="Kode SPEED" className="sm:col-span-2"><Input value={v.kode_kegiatan} maxLength={40} onChange={(e) => set({ kode_kegiatan: e.target.value })} /></Field>
        <Field label="Kegiatan" required className="sm:col-span-6"><Input value={v.kegiatan} maxLength={500} onChange={(e) => set({ kegiatan: e.target.value })} /></Field>
        <Field label="Lokasi" className="sm:col-span-2"><Input value={v.lokasi} maxLength={200} onChange={(e) => set({ lokasi: e.target.value })} /></Field>
        <Field label="Berangkat" required className="sm:col-span-2"><Input type="date" value={v.tgl_berangkat} onChange={(e) => set({ tgl_berangkat: e.target.value })} /></Field>
        <Field label="Kembali" required className="sm:col-span-2"><Input type="date" value={v.tgl_kembali} min={v.tgl_berangkat} onChange={(e) => set({ tgl_kembali: e.target.value })} /></Field>
        <div className="sm:col-span-6">
          <div className="mb-1.5 flex items-center text-xs font-semibold uppercase tracking-wide text-slate-600">Pegawai di surat tugas ({draft.pegawai.length})
            <button type="button" className="ml-auto text-xs font-medium normal-case text-blue-700 hover:underline" onClick={() => setChosen(new Set(chosen.size === draft.pegawai.length ? [] : draft.pegawai))}>
              {chosen.size === draft.pegawai.length ? 'Kosongkan pilihan' : 'Pilih semua'}</button></div>
          {!draft.pegawai.length && <p className="text-sm text-amber-700">Daftar nama tidak terbaca. Simpan lewat Tambah SPT.</p>}
          <div className="grid max-h-56 grid-cols-1 gap-1.5 overflow-auto rounded-xl border border-slate-200 p-2 sm:grid-cols-2">
            {draft.pegawai.map((n) => (
              <label key={n} className={cn('flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm', chosen.has(n) ? 'bg-blue-50 font-medium text-navy-900' : 'text-slate-600 hover:bg-slate-50')}>
                <input type="checkbox" className="h-4 w-4 accent-blue-600" checked={chosen.has(n)} onChange={() => flip(n)} />{n}</label>))}
          </div>
        </div>
        <p className="text-xs text-slate-500 sm:col-span-6">Uang per pegawai (sama untuk semua yang dicentang; bisa diubah per orang setelah disimpan):</p>
        <SbmPanel v={v} auto onApply={(p) => { set(p); setRev((n) => n + 1); }} />
        {SPT_UANG.map(([k, l]) => (
          <Field key={`${k}${rev}`} label={l} className="sm:col-span-3"><RupiahInput aria-label={l} value={v[k] || null} onChange={(n) => set({ [k]: n ?? 0 } as Partial<SptInput>)} /></Field>))}
        <div className="flex items-center justify-between rounded-xl bg-gradient-to-r from-navy-900 to-blue-700 px-4 py-3 text-white sm:col-span-6">
          <span className="text-sm">{chosen.size} pegawai × {rp(sptTotal(v))}</span><span className="text-lg font-bold tabular-nums">{rp(sptTotal(v) * chosen.size)}</span>
        </div>
      </div>
    </DialogContent>
  );
}

/**
 * Hitung otomatis uang perjalanan dinas dari SBM tahun berangkat. Hasilnya mengisi kolom uang yang tetap bisa diubah.
 * auto = hitung sekali begitu tujuan dan tanggal terisi (isian baru); setelah itu hanya lewat tombol, agar ubahan manual tidak tertimpa.
 */
function SbmPanel({ v, auto, onApply }: { v: SptInput; auto: boolean; onApply: (p: Partial<SptInput>) => void }) {
  const [prov, setProv] = useState(() => tebakProvinsi(`${v.lokasi} ${v.kegiatan}`) ?? '');
  const [jenis, setJenis] = useState<SbmJenis>(() => tebakJenis(prov || null, v.kegiatan));
  const [hotel, setHotel] = useState<SbmHotel>('e4');
  const [done, setDone] = useState(false);
  const hari = v.tgl_berangkat && v.tgl_kembali && v.tgl_kembali >= v.tgl_berangkat ? sptDays(v) : 0;
  // Tambah/kurang hari = isian manual; berganti tujuan, jenis, golongan, atau tanggal kembali ke aturan bawaan.
  const [adj, setAdj] = useState<Hari>({});
  useEffect(() => setAdj({}), [prov, jenis, hari]);
  const base = { provinsi: prov, hari, jenis, hotel, lokasi: `${v.lokasi} ${v.kegiatan}` };
  const hasil = prov && hari ? hitungSbm({ ...base, ...adj }) : null;
  const uangOf = (h: SbmHasil) => { const { rincian: _r, hari_harian: _a, hari_khusus: _b, malam: _c, ...uang } = h; return uang; };
  const apply = () => { if (hasil) { onApply(uangOf(hasil)); setDone(true); } };
  const step = (k: keyof Hari, d: number) => {
    if (!hasil) return;
    const next = { ...adj, [k]: Math.max(0, hasil[k] + d) };
    setAdj(next); onApply(uangOf(hitungSbm({ ...base, ...next }))); setDone(true);
  };
  const khusus = jenis === 'rapat' || jenis === 'diklat';
  const steppers: Array<[keyof Hari, string, boolean]> = [['hari_harian', 'Hari uang harian', true], ['hari_khusus', jenis === 'diklat' ? 'Hari diklat' : 'Hari uang rapat', khusus],
    ['malam', 'Malam penginapan', jenis !== 'dalam_kota']];
  useEffect(() => { if (auto && !done && hasil && !sptTotal(v)) apply(); }, [auto, done, hasil, v]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-3 sm:col-span-6">
      <div className="mb-2 flex items-center gap-2 text-sm font-semibold text-navy-900"><Calculator size={16} className="text-blue-600" />Hitung otomatis ({dasarSbm(v.tgl_berangkat || jakartaToday())})</div>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1.3fr_1fr_1.3fr_auto] sm:items-end">
        <Field label="Provinsi tujuan"><Select value={prov} onChange={(e) => setProv(e.target.value)}><option value="">Pilih provinsi</option>{PROVINSI.map((p) => <option key={p}>{p}</option>)}</Select></Field>
        <Field label="Jenis"><Select value={jenis} onChange={(e) => setJenis(e.target.value as SbmJenis)}>{SBM_JENIS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Golongan (tarif hotel)"><Select value={hotel} onChange={(e) => setHotel(e.target.value as SbmHotel)}>{SBM_HOTEL.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Button type="button" variant="outline" disabled={!hasil} onClick={apply}><Calculator size={15} />Hitung</Button>
      </div>
      {hasil && <div className="mt-2 flex flex-wrap gap-2">{steppers.filter(([, , on]) => on).map(([k, l]) => (
        <div key={k} className="flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2 py-1 text-xs text-slate-700">
          <span>{l}</span>
          <Button type="button" size="sm" variant="ghost" className="h-6 w-6 p-0" aria-label={`Kurangi ${l.toLowerCase()}`} disabled={!hasil[k]} onClick={() => step(k, -1)}><Minus size={13} /></Button>
          <span className="w-5 text-center font-semibold tabular-nums text-navy-900" aria-live="polite">{hasil[k]}</span>
          <Button type="button" size="sm" variant="ghost" className="h-6 w-6 p-0" aria-label={`Tambah ${l.toLowerCase()}`} onClick={() => step(k, 1)}><Plus size={13} /></Button>
        </div>))}</div>}
      {hasil && <ul className="mt-2 grid gap-x-4 text-xs text-slate-600 sm:grid-cols-2">{hasil.rincian.map((r) => <li key={r}>• {r}</li>)}</ul>}
      {!hari && <p className="mt-2 text-xs text-slate-500">Isi tanggal berangkat dan kembali dulu.</p>}
    </div>
  );
}
