import { useState } from 'react';
import { DollarSign, RefreshCw } from 'lucide-react';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { formatDateID, jakartaToday } from '@shared/date';
import { formatKurs } from '@shared/jisdor';

/** Kurs JISDOR terakhir (Bank Indonesia) di dashboard; admin bisa mengisi manual bila pengambilan otomatis gagal. */
export function KursJisdor({ canRefresh, canSet }: { canRefresh: boolean; canSet: boolean }) {
  const { toast } = useFeedback();
  const k = useAsync(() => api.ppk.reports.jisdor(), []);
  const [edit, setEdit] = useState<{ date: string; rate: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (f: () => Promise<unknown>) => { setBusy(true); try { k.setData(await f() as never); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); } };
  const d = k.data;
  return (
    <div className="mt-3 rounded-2xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <DollarSign size={15} aria-hidden />
        <span className="font-semibold">Kurs JISDOR</span>
        {d?.rate && d.date ? <span><span className="font-bold tabular-nums">{formatKurs(d.rate)}</span> per USD · {formatDateID(d.date)}{d.source === 'manual' && ' (isian manual)'}</span>
          : <span className="text-emerald-800">{k.loading ? 'Memuat…' : 'Belum ada data'}</span>}
        <span className="ml-auto flex gap-2 text-xs">
          {canRefresh && <button type="button" disabled={busy} onClick={() => run(api.ppk.reports.jisdorRefresh)} className="inline-flex items-center gap-1 hover:underline"><RefreshCw size={12} />Perbarui</button>}
          {canSet && !edit && <button type="button" onClick={() => setEdit({ date: jakartaToday(), rate: '' })} className="hover:underline">Isi manual</button>}
        </span>
      </div>
      {d?.error && <p className="mt-1 text-xs text-amber-800">Pengambilan otomatis dari Bank Indonesia gagal: {d.error}</p>}
      {edit && (
        <form className="mt-2 flex flex-wrap items-end gap-2 text-xs" onSubmit={(e) => { e.preventDefault(); void run(async () => { const x = await api.ppk.reports.jisdorSet(edit.date, edit.rate); setEdit(null); return x; }); }}>
          <label className="flex flex-col">Tanggal<input type="date" required value={edit.date} onChange={(e) => setEdit({ ...edit, date: e.target.value })} className="rounded border border-emerald-200 px-2 py-1" /></label>
          <label className="flex flex-col">Kurs (Rp per USD)<input required inputMode="decimal" placeholder="18.404,00" value={edit.rate} onChange={(e) => setEdit({ ...edit, rate: e.target.value })} className="w-32 rounded border border-emerald-200 px-2 py-1" /></label>
          <button type="submit" disabled={busy} className="rounded bg-emerald-700 px-3 py-1 font-semibold text-white">Simpan</button>
          <button type="button" onClick={() => setEdit(null)} className="rounded px-2 py-1 hover:underline">Batal</button>
        </form>
      )}
    </div>
  );
}
