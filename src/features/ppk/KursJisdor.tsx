import { useState } from 'react';
import { ChevronDown, DollarSign, RefreshCw } from 'lucide-react';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { formatDateID } from '@shared/date';
import { formatKurs } from '@shared/jisdor';

/** Kurs JISDOR terakhir (Bank Indonesia) sebagai chip kaca di kepala Dashboard; klik untuk rincian,
 *  dan tombol Perbarui. Hanya pemberitahuan; sumbernya situs JISDOR Bank Indonesia. */
export function KursJisdor({ canRefresh }: { canRefresh: boolean }) {
  const { toast } = useFeedback();
  const k = useAsync(() => api.ppk.reports.jisdor(), []);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { k.setData(await f() as never); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); } };
  const d = k.data;
  const has = !!(d?.rate && d.date);
  return (
    <details className="group relative ml-auto shrink-0">
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-2.5 py-1.5 leading-tight shadow-[0_8px_20px_-8px_rgba(16,185,129,0.9)] ring-1 ring-emerald-200/70 transition hover:brightness-110 md:gap-2.5 md:px-3 [&::-webkit-details-marker]:hidden"
        title="Kurs JISDOR Bank Indonesia (klik untuk rincian)">
        <span className="hidden h-8 w-8 place-items-center rounded-lg bg-white text-emerald-600 sm:grid"><DollarSign size={17} aria-hidden /></span>
        <span className="text-right sm:text-left">
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-emerald-50">Kurs JISDOR<span className="max-sm:hidden"> · USD</span></span>
          <b className="block text-base tabular-nums text-white drop-shadow-sm">{has ? formatKurs(d!.rate!) : k.loading ? 'Memuat…' : 'Belum ada'}</b>
        </span>
        {has && <span className="hidden border-l border-white/40 pl-2.5 text-[11px] text-emerald-50 lg:block">per 1 USD<br />{formatDateID(d!.date!)}</span>}
        <ChevronDown size={14} className="hidden text-white transition group-open:rotate-180 sm:block" aria-hidden />
      </summary>
      <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-2xl max-sm:fixed max-sm:inset-x-3 max-sm:top-16 max-sm:w-auto bg-white p-3 text-sm text-slate-700 shadow-xl ring-1 ring-slate-200">
        <div className="font-semibold text-navy-900">Kurs JISDOR (Bank Indonesia)</div>
        {has ? <p className="mt-1"><b className="tabular-nums text-navy-900">{formatKurs(d!.rate!)}</b> per USD · {formatDateID(d!.date!)}</p>
          : <p className="mt-1 text-slate-500">{k.loading ? 'Memuat…' : 'Belum ada data.'}</p>}
        <p className="mt-1 text-xs text-slate-500">Diambil otomatis dari situs Bank Indonesia tiap 3 jam.</p>
        {d?.error && <p className="mt-1 text-xs text-amber-800">Pengambilan otomatis dari Bank Indonesia gagal: {d.error}</p>}
        {canRefresh && <button type="button" disabled={busy} onClick={() => run(api.ppk.reports.jisdorRefresh)} className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"><RefreshCw size={12} />Perbarui dari Bank Indonesia</button>}
      </div>
    </details>
  );
}
