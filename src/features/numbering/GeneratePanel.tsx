import { useEffect, useState } from 'react';
import { AlertTriangle, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, Empty } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { todayISO } from '@shared/date';
import { REGISTER_LABEL, type BatchPreview } from '@shared/numbering';

const LONG_MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const longDate = (iso: string) => { const [y, m, d] = iso.split('-').map(Number); return m >= 1 && m <= 12 ? `${d} ${LONG_MONTHS[m - 1]} ${y}` : iso; };
const isIso = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Siapkan nomor (status Tersedia) untuk surat yang dibuat di aplikasi. `bare` = tanpa kartu/judul, untuk di dalam dialog. */
export function GeneratePanel({ registerId, registerName, onDone, bare }: { registerId: string; registerName: string; onDone: (date: string) => void; bare?: boolean }) {
  const { toast } = useFeedback();
  const [date, setDate] = useState(todayISO());
  const [qty, setQty] = useState('1');
  const [meta, setMeta] = useState({ subject: '', counterparty: '', notes: '' });
  const [pv, setPv] = useState<BatchPreview | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { setPv(null); setError(''); }, [registerId, date, qty]);
  const n = Number(qty);
  const preview = async () => {
    setError(''); setPv(null); setBusy(true);
    try { setPv(await api.numbering.previewBatch(registerId, date, n)); } catch (e) { setError(errMsg(e)); } finally { setBusy(false); }
  };
  const commit = async () => {
    if (!pv) return;
    setBusy(true);
    try {
      const r = await api.numbering.generateBatch({ register_id: registerId, number_date: date, quantity: n, expect_first: pv.first, expect_last: pv.last, ...meta });
      toast(`${r.records.length} nomor terdaftar (${r.batch.first_number}–${r.batch.last_number}), status Tersedia.`, 'success');
      setPv(null); setMeta({ subject: '', counterparty: '', notes: '' }); onDone(date);
    } catch (e) { setError(errMsg(e)); setPv(null); } finally { setBusy(false); }
  };
  const ok = isIso(date) && Number.isInteger(n) && n >= 1 && n <= 500;
  const Wrap = bare ? 'div' : Card;
  return (
    <Wrap className={bare ? undefined : 'mb-4 p-4'}>
      {!bare && <h2 className="mb-2 flex items-center gap-2 font-semibold text-navy-900"><Plus size={16} /> Siapkan nomor {registerName}</h2>}
      <div className="grid items-start gap-3 md:grid-cols-4">
        <Field label="Tanggal penomoran" hint={isIso(date) ? longDate(date) : undefined}><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Jumlah nomor" hint="1–500; maks. 99 per kategori per tanggal (format DDSS)."><Input type="number" min={1} max={500} value={qty} onChange={(e) => setQty(e.target.value)} /></Field>
        <Button className="md:mt-5" variant={pv ? 'outline' : 'default'} onClick={preview} disabled={!ok || busy}><Plus size={15} /> Lihat nomor</Button>
        {pv ? <Button className="md:mt-5" onClick={commit} disabled={busy}>Simpan nomor</Button> : <span />}
        <Field label="Perihal"><Input value={meta.subject} maxLength={500} onChange={(e) => setMeta({ ...meta, subject: e.target.value })} placeholder="Contoh: Undangan rapat pembahasan kontrak" /></Field>
        <Field label="Tujuan / pihak"><Input value={meta.counterparty} maxLength={300} onChange={(e) => setMeta({ ...meta, counterparty: e.target.value })} placeholder="Contoh: PT Telkom Indonesia" /></Field>
        <Field label="Keterangan" className="md:col-span-2" hint={n > 1 ? 'Diisi sama ke semua nomor; bisa diubah per nomor di Register.' : 'Boleh kosong; bisa diubah nanti di Register.'}><Input value={meta.notes} maxLength={1000} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></Field>
      </div>
      {error && <div className="mt-3 flex items-start gap-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{error}</div>}
      {pv && (
        <div className="mt-3 rounded border border-navy-200 bg-navy-50/40 p-3 text-sm">
          <div className="mb-1 font-medium text-navy-900">{pv.quantity} nomor akan ditambahkan ({pv.format_label}) — {longDate(pv.date)}: {pv.first}{pv.quantity > 1 ? ` s.d. ${pv.last}` : ''} · sisa kapasitas tanggal ini {pv.remaining}</div>
          <div className="flex max-h-28 flex-wrap gap-1 overflow-auto">{pv.numbers.map((t) => <span key={t} className="rounded bg-white px-1.5 py-0.5 font-mono text-xs ring-1 ring-slate-300">{t}</span>)}</div>
          <p className="mt-2 text-xs text-slate-600">Belum tersimpan. Periksa nomornya, lalu tekan “Simpan nomor” untuk menyimpan semuanya sekaligus; status awal Tersedia.</p>
        </div>
      )}
    </Wrap>
  );
}

/** Tinjauan migrasi (admin): catatan yang statusnya tidak dapat dipastikan (dipesan tanpa dokumen) tidak diasumsikan tersedia. */
export function MigrationReviewDialog({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) {
  const { toast } = useFeedback();
  const rv = useAsync(() => (open ? api.numbering.migrationReview() : Promise.resolve(null)), [open]);
  const [sel, setSel] = useState<Record<string, boolean>>({});
  const [why, setWhy] = useState('');
  useEffect(() => { setSel({}); setWhy(''); }, [open, rv.data]);
  const ids = Object.keys(sel).filter((k) => sel[k]);
  const run = async (action: 'release' | 'void') => {
    try { const n = await api.numbering.resolveLegacy(ids, action, why); toast(`${n} nomor ${action === 'release' ? 'dijadikan tersedia' : 'di-void'}.`, 'success'); rv.reload(); onDone(); }
    catch (e) { toast(errMsg(e), 'error'); }
  };
  const c = rv.data?.counts;
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title="Tinjauan migrasi bank nomor" description="Pratinjau pemetaan data lama. Tidak ada nomor, tanggal, atau urutan yang diubah.">
        {c && <div className="mb-3 grid grid-cols-2 gap-2 text-sm md:grid-cols-4">
          <Card className="p-2 text-center"><b>{c.issued}</b><div className="text-xs text-slate-500">Terbit (tetap)</div></Card>
          <Card className="p-2 text-center"><b>{c.void}</b><div className="text-xs text-slate-500">Void (dari “dibatalkan”)</div></Card>
          <Card className="p-2 text-center"><b>{c.assigned_with_document}</b><div className="text-xs text-slate-500">Dipakai draf (punya dokumen)</div></Card>
          <Card className="p-2 text-center"><b>{c.pending_review}</b><div className="text-xs text-slate-500">Menunggu tinjauan</div></Card>
        </div>}
        <p className="mb-2 text-xs text-slate-600">Nomor “dipesan tanpa dokumen” dari versi lama tidak diasumsikan tersedia. Periksa pemakaian sebenarnya, lalu jadikan tersedia atau void.</p>
        <div className="max-h-[38dvh] overflow-auto rounded border border-slate-200">
          <table className="w-full text-sm"><tbody>
            {(rv.data?.pending ?? []).map((r) => (
              <tr key={r.id} className="border-t border-slate-100 first:border-0">
                <td className="px-2 py-1"><input type="checkbox" aria-label={`Pilih ${r.number_text}`} checked={!!sel[r.id]} onChange={(e) => setSel({ ...sel, [r.id]: e.target.checked })} /></td>
                <td className="px-2 py-1 font-mono text-xs">{r.number_text}</td><td className="px-2 py-1">{REGISTER_LABEL[r.register_code]}</td><td className="px-2 py-1">{r.number_date}</td><td className="px-2 py-1 text-slate-600">{r.creator}</td>
              </tr>
            ))}
          </tbody></table>
          {rv.data && !rv.data.pending.length && <div className="p-4"><Empty>Tidak ada catatan yang menunggu tinjauan.</Empty></div>}
        </div>
        <div className="mt-3 grid items-end gap-2 md:grid-cols-[1fr_auto_auto]">
          <Field label="Alasan peninjauan (wajib)"><Input value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
          <Button variant="outline" disabled={!ids.length || why.trim().length < 3} onClick={() => run('release')}>Jadikan tersedia</Button>
          <Button variant="destructive" disabled={!ids.length || why.trim().length < 3} onClick={() => run('void')}>Void</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
