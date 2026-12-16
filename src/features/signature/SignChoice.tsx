import { useState, type ReactNode } from 'react';
import { PenLine } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { cn } from '@/lib/utils';
import type { ApproveMode } from '@shared/invitation';
import { SignaturePad } from './SignaturePad';

const TABS: Array<[ApproveMode, string]> = [['tersimpan', 'TTD tersimpan'], ['gambar', 'Gambar manual'], ['basah', 'TTD basah']];

/** Pilihan cara menandatangani surat (tersimpan / gambar mouse-jari / basah) + kata sandi akun + tombol Setujui. `extra` = tombol lain di sebelahnya (mis. Kembalikan). */
export function SignChoice({ busy, onApprove, extra }: { busy: boolean; onApprove: (mode: ApproveMode, password: string, drawn?: { data_url: string; simpan: boolean }) => void; extra?: ReactNode }) {
  const mine = useAsync(() => api.tandatangan.mine(), []);
  const stored = mine.data?.find((s) => s.kind === 'ttd');
  const [mode, setMode] = useState<ApproveMode | null>(null);
  const [drawn, setDrawn] = useState<string | null>(null);
  const [simpan, setSimpan] = useState(false);
  const [password, setPassword] = useState('');
  const tab = mode ?? (mine.data ? (stored ? 'tersimpan' : 'gambar') : null);
  const ready = tab === 'basah' || (tab === 'tersimpan' && !!stored) || (tab === 'gambar' && !!drawn);

  return (
    <div className="space-y-3">
      <div role="tablist" className="flex rounded-xl bg-amber-50 p-1">
        {TABS.map(([m, label]) => (
          <button key={m} role="tab" type="button" aria-selected={tab === m} onClick={() => setMode(m)}
            className={cn('flex-1 rounded-lg px-2 py-1.5 text-xs font-semibold', tab === m ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500')}>
            {m === 'gambar' && <PenLine size={12} className="mr-1 inline" />}{label}
          </button>))}
      </div>
      {tab === 'tersimpan' && (stored?.data_url
        ? <div className="grid h-28 place-items-center rounded-xl border border-slate-200 bg-white"><img src={stored.data_url} alt="Tanda tangan tersimpan Anda" className="max-h-24 max-w-[80%] object-contain" /></div>
        : <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">Anda belum menyimpan tanda tangan. Pilih <b>Gambar manual</b> lalu centang “Simpan juga”, atau unggah di Pengaturan → Paraf &amp; Tanda Tangan.</p>)}
      {tab === 'gambar' && <>
        <SignaturePad onChange={setDrawn} />
        <label className="flex items-start gap-2 text-xs text-slate-700"><input type="checkbox" className="mt-0.5" checked={simpan} onChange={(e) => setSimpan(e.target.checked)} />Simpan juga sebagai TTD tersimpan saya untuk surat berikutnya{stored ? ' (menggantikan yang lama)' : ''}</label>
      </>}
      {tab === 'basah' && <p className="rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-700">Surat disetujui tanpa gambar tanda tangan. Cetak surat lalu tanda tangani dengan tangan.</p>}
      <label className="block">
        <span className="mb-1 block text-xs font-semibold text-slate-700">Kata sandi akun Anda</span>
        <Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Ketik kata sandi untuk validasi" />
      </label>
      <div className="flex flex-wrap gap-2">
        {extra}
        <Button className="flex-1 bg-[#12245a] text-white hover:bg-[#0a1530]" disabled={busy || !ready || !tab || !password}
          onClick={() => { if (tab) { onApprove(tab, password, tab === 'gambar' && drawn ? { data_url: drawn, simpan } : undefined); setPassword(''); } }}>
          {tab === 'basah' ? 'Setujui, tanda tangan basah' : 'Setujui & Tanda Tangani'}
        </Button>
      </div>
    </div>
  );
}
