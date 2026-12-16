import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays, CheckCircle2, FileSignature, LayoutGrid, PenLine, X } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { SignChoice } from '@/features/signature/SignChoice';
import { shortDate, timeText } from '@/features/ppk/AgendaViews';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { cn } from '@/lib/utils';
import { formatDateID } from '@shared/date';
import { formatRupiah } from '@shared/ppk/money';
import type { Agenda } from '@shared/ppk/agenda';
import type { ApproveMode, UndanganSummary } from '@shared/invitation';

export interface ExecData {
  name?: string; today: string; now: string; year: number;
  total: { billed: number; pagu: number; pct: number } | null;
  unpaid: { count: number; sum: number } | null; contracts: number | null; agendas: Agenda[];
}

const CARD = 'rounded-2xl border border-[#e7e1d3] bg-white p-4 sm:p-5';
const daysTo = (today: string, d: string) => Math.round((Date.parse(d) - Date.parse(today)) / 86_400_000);

/** Dashboard eksekutif Pejabat PPK: Meja Tanda Tangan surat undangan lebih dulu, lalu ringkasan anggaran dan agenda. Navy + emas agar beda dari dashboard staf. */
export function ExecutiveDashboard({ d, onStaffView }: { d: ExecData; onStaffView: () => void }) {
  const { toast, confirm } = useFeedback();
  const list = useAsync(() => api.undangan.list(), []);
  const mine = (list.data ?? []).filter((x) => x.menunggu === 'ttd');
  const ready = mine.filter((x) => !x.paraf_kurang.length).sort((a, b) => (a.tanggal || '9').localeCompare(b.tanggal || '9'));
  const waitingParaf = mine.filter((x) => x.paraf_kurang.length);
  const signed = (list.data ?? []).filter((x) => x.status === 'final').slice(0, 4);
  const [selId, setSelId] = useState<string | null>(null);
  const [sheet, setSheet] = useState(false); // HP: panel tanda tangan muncul dari bawah
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const sel = ready.find((x) => x.id === selId) ?? ready[0];

  const act = async (fn: () => Promise<{ warning: string | null }>, msg: string) => {
    setBusy(true);
    try { const r = await fn(); toast(r.warning ?? msg, r.warning ? 'error' : 'success'); setSheet(false); setReason(''); list.reload(); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const approve = (mode: ApproveMode, password: string, drawn?: { data_url: string; simpan: boolean }) => sel && act(() => api.undangan.approve(sel.id, mode, password, drawn),
    mode === 'basah' ? 'Disetujui. Cetak lalu tanda tangani basah. Agenda dibuat.' : 'Ditandatangani. Nomor terbit, surat Final, agenda dibuat.');
  const giveBack = async () => {
    if (!sel || !(await confirm({ title: 'Kembalikan ke staf?', message: 'Surat kembali menjadi draf dan semua paraf gugur. Staf perlu memperbaiki lalu mengajukan ulang.', confirmLabel: 'Kembalikan' }))) return;
    await act(() => api.undangan.setStatus(sel.id, 'draft', reason), 'Surat dikembalikan ke staf.');
  };
  const pick = (x: UndanganSummary) => { setSelId(x.id); setSheet(true); };

  return (
    <Page className="bg-[#f3f0e8]">
      <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl bg-[#0a1530] px-4 py-3 text-white sm:px-5">
        <span className="grid h-10 w-10 place-items-center rounded-full border-2 border-[#c9a24a] bg-[#1b3477] font-bold">{(d.name ?? 'P').slice(0, 1)}</span>
        <div className="min-w-0 flex-1">
          <h1 className="text-base font-bold sm:text-lg">Dashboard Eksekutif PPK</h1>
          <p className="text-xs text-[#e9cf8a]">{d.name ?? 'Pejabat PPK'} · {formatDateID(d.today)} · {d.now} WIB</p>
        </div>
        <Button variant="outline" size="sm" className="border-white/30 bg-transparent text-white hover:bg-white/10" onClick={onStaffView}><LayoutGrid size={14} /><span className="max-sm:sr-only">Dashboard staf</span></Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-12">
        {/* Meja Tanda Tangan */}
        <section className="relative col-span-2 overflow-hidden rounded-2xl bg-gradient-to-br from-[#0a1530] via-[#12245a] to-[#203d86] p-4 text-white sm:p-6 xl:col-span-8">
          <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-[#e9cf8a]">Meja Tanda Tangan · Surat Undangan</p>
          <h2 className="mt-1 text-2xl font-bold leading-tight sm:text-3xl">
            {list.data ? (ready.length ? <><span className="text-[#e9cf8a]">{ready.length} surat</span> menunggu tanda tangan Anda</> : 'Tidak ada surat yang menunggu tanda tangan') : 'Memuat…'}
          </h2>
          <p className="mt-1 text-sm text-[#c3cbe3]">Paraf staf sudah lengkap. Setelah ditandatangani, nomor terbit, surat menjadi Final, dan kegiatan masuk ke Agenda.</p>
          {list.error && <p role="alert" className="mt-3 rounded bg-red-500/20 p-2 text-sm">{list.error}</p>}
          <ul className="mt-4 space-y-2.5">
            {ready.map((x) => {
              const n = x.tanggal ? daysTo(d.today, x.tanggal) : null; const on = sel?.id === x.id;
              return <li key={x.id} className={cn('grid grid-cols-[36px_1fr] items-center gap-3 rounded-xl border p-3 sm:grid-cols-[40px_1fr_auto]', on ? 'border-[#e9cf8a]/60 bg-[#e9cf8a]/10' : 'border-white/10 bg-white/5')}>
                <span className="grid h-11 w-9 place-items-center rounded-md bg-white text-[#12245a] shadow sm:w-10"><FileSignature size={18} /></span>
                <div className="min-w-0">
                  <Link to={`/undangan/${x.id}`} className="block font-semibold leading-snug hover:underline">{x.title || x.judul}</Link>
                  <div className="mt-0.5 text-xs text-[#b9c2dc]">{x.tanggal ? formatDateID(x.tanggal) : 'Tanggal kegiatan belum diisi'}
                    {n !== null && n >= 0 && n <= 7 && <span className="font-semibold text-[#ffb4a8]"> · kegiatan {n === 0 ? 'hari ini' : `${n} hari lagi`}</span>}</div>
                  <div className="mt-1 text-[11px] text-[#9fe0bf]">Paraf lengkap</div>
                </div>
                <Button className={cn('col-span-2 sm:col-span-1', on ? 'bg-gradient-to-b from-[#e9cf8a] to-[#c9a24a] text-[#1a1405] hover:opacity-90' : 'border border-white/30 bg-transparent text-white hover:bg-white/10')} onClick={() => pick(x)}>
                  <PenLine size={15} />Tanda tangani
                </Button>
              </li>;
            })}
          </ul>
          {!!waitingParaf.length && <div className="mt-4 border-t border-dashed border-white/20 pt-3 text-xs text-[#c3cbe3]">
            <p className="mb-2">Masih menunggu paraf staf (belum bisa ditandatangani):</p>
            <div className="flex flex-wrap gap-2">{waitingParaf.map((x) => (
              <Link key={x.id} to={`/undangan/${x.id}`} className="rounded-lg bg-white/10 px-2.5 py-1.5 hover:bg-white/15"><b className="font-semibold text-white">{x.title || x.judul}</b> · menunggu {x.paraf_kurang.join(', ')}</Link>))}</div>
          </div>}
        </section>

        {/* Panel tanda tangan; di HP menjadi lembar dari bawah layar */}
        {sheet && <button aria-label="Tutup panel tanda tangan" className="fixed inset-0 z-40 bg-[#0a1530]/50 sm:hidden" onClick={() => setSheet(false)} />}
        <section className={cn(CARD, 'col-span-2 border-[#c9a24a]/60 xl:col-span-4', sheet ? 'max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-50 max-sm:max-h-[92vh] max-sm:overflow-auto max-sm:rounded-b-none max-sm:rounded-t-3xl' : 'max-sm:hidden')}>
          {sel ? <>
            <div className="mb-3 flex items-start gap-2">
              <div className="min-w-0 flex-1"><p className="text-xs text-slate-500">Menandatangani</p><p className="font-semibold leading-snug text-[#0a1530]">{sel.title || sel.judul}</p></div>
              <span className="rounded-full bg-green-100 px-2 py-0.5 text-[11px] font-bold text-green-700">Paraf lengkap</span>
              <button className="sm:hidden" aria-label="Tutup" onClick={() => setSheet(false)}><X size={18} /></button>
            </div>
            <Link to={`/undangan/${sel.id}`} className="mb-3 flex items-center gap-1 text-xs font-semibold text-[#1b3477] hover:underline">Baca surat lengkap sebelum menandatangani<ArrowRight size={12} /></Link>
            <SignChoice key={sel.id} busy={busy} onApprove={approve} />
            <div className="mt-3 flex gap-2 border-t border-slate-100 pt-3">
              <input className="h-8 min-w-0 flex-1 rounded-md border border-slate-200 px-2 text-xs" placeholder="Catatan bila dikembalikan" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Catatan pengembalian" />
              <Button size="sm" variant="outline" disabled={busy} onClick={giveBack}>Kembalikan ke staf</Button>
            </div>
          </> : <div className="grid h-full place-items-center py-8 text-center text-sm text-slate-500"><CheckCircle2 className="mx-auto mb-2 text-green-600" />Semua surat sudah ditandatangani.</div>}
        </section>

        {/* Ringkasan anggaran: rupiah penuh */}
        <div className="col-span-2 rounded-2xl bg-[#0a1530] p-4 text-white sm:col-span-1 xl:col-span-3">
          <p className="text-xs font-semibold text-[#aeb7d3]">Realisasi TA {d.year}</p>
          <p className="mt-1 break-words text-lg font-bold sm:text-xl">{d.total ? formatRupiah(d.total.billed) : '…'}</p>
          <p className="text-xs text-[#aeb7d3]">{d.total?.pagu ? `dari pagu ${formatRupiah(d.total.pagu)} · ${d.total.pct.toLocaleString('id-ID')}%` : `Belum ada pagu TA ${d.year}`}</p>
          {!!d.total?.pagu && <div className="mt-2 h-2 overflow-hidden rounded-full bg-white/15"><i className="block h-full rounded-full bg-gradient-to-r from-[#1b3477] to-[#c9a24a]" style={{ width: `${Math.min(100, d.total.pct)}%` }} /></div>}
        </div>
        <Link to="/ppk/tagihan" className={cn(CARD, 'col-span-1 xl:col-span-3')}><p className="text-xs font-semibold text-slate-500">Tagihan belum dibayar</p><p className="mt-1 break-words text-lg font-bold text-[#0a1530] sm:text-xl">{d.unpaid ? formatRupiah(d.unpaid.sum) : '…'}</p><p className="text-xs text-slate-500">{d.unpaid ? `${d.unpaid.count} tagihan` : ''}</p></Link>
        <Link to="/ppk/kontrak" className={cn(CARD, 'col-span-1 xl:col-span-3')}><p className="text-xs font-semibold text-slate-500">Kontrak aktif</p><p className="mt-1 text-lg font-bold text-[#0a1530] sm:text-xl">{d.contracts ?? '…'} kontrak</p></Link>
        <Link to="/ppk/laporan" className={cn(CARD, 'col-span-1 xl:col-span-3')}><p className="text-xs font-semibold text-slate-500">Sisa pagu</p><p className="mt-1 break-words text-lg font-bold text-[#0a1530] sm:text-xl">{d.total?.pagu ? formatRupiah(d.total.pagu - d.total.billed) : '…'}</p><p className="text-xs text-slate-500">Lihat prognosis →</p></Link>

        <section className={cn(CARD, 'col-span-2 xl:col-span-7')}>
          <div className="mb-2 flex items-center gap-2"><CalendarDays size={18} className="text-[#1b3477]" /><h3 className="font-bold text-[#0a1530]">Agenda PPK mendatang</h3><Link to="/ppk/agenda" className="ml-auto text-xs font-semibold text-[#1b3477]">Lihat semua →</Link></div>
          {d.agendas.length ? <ul className="divide-y divide-[#e7e1d3]">{d.agendas.slice(0, 4).map((a) => (
            <li key={a.id} className="grid grid-cols-[56px_1fr] items-center gap-3 py-2.5">
              <span className="rounded-xl bg-[#f4f0e4] py-1 text-center"><small className="block text-[10px] font-bold uppercase text-slate-500">{shortDate(a.agenda_date).slice(0, 3)}</small><b className="text-lg">{Number(a.agenda_date.slice(8))}</b></span>
              <div className="min-w-0"><p className="truncate font-semibold">{a.title}</p><p className="truncate text-xs text-slate-500">{timeText(a)}{a.location ? ` · ${a.location}` : ''}{a.pic ? ` · PIC: ${a.pic.name}` : ''}</p></div>
            </li>))}</ul> : <p className="py-4 text-sm text-slate-500">Belum ada agenda mendatang.</p>}
        </section>
        <section className={cn(CARD, 'col-span-2 xl:col-span-5')}>
          <div className="mb-2 flex items-center gap-2"><CheckCircle2 size={18} className="text-green-700" /><h3 className="font-bold text-[#0a1530]">Surat undangan Final terbaru</h3><Link to="/undangan" className="ml-auto text-xs font-semibold text-[#1b3477]">Semua →</Link></div>
          {signed.length ? <ul className="divide-y divide-[#e7e1d3]">{signed.map((x) => (
            <li key={x.id} className="py-2.5 text-sm"><Link to={`/undangan/${x.id}`} className="font-medium hover:underline">{x.title || x.judul}</Link><p className="text-xs text-slate-500">{x.letter_number || 'tanpa nomor'} · {new Date(x.updated_at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}</p></li>))}</ul>
            : <p className="py-4 text-sm text-slate-500">Belum ada surat Final.</p>}
        </section>
      </div>
    </Page>
  );
}
