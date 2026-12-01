import { useState } from 'react';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Badge, Card, Empty, PageHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useActor } from '@/features/numbering/NumberingContext';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { formatDateTime } from '@/lib/utils';
import type { Specimen } from '@shared/invitation';

const KINDS = [['paraf', 'Paraf', 'Dipasang di kolom paraf surat (salinan konsep).'], ['ttd', 'Tanda tangan', 'Dipasang di atas nama penanda tangan bila Pejabat PPK memilih "tanda tangan tersimpan".']] as const;

const readFile = (f: File) => new Promise<string>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => fail(r.error); r.readAsDataURL(f); });

export default function SignaturePage() {
  const { actor, isAdmin } = useActor();
  const { toast } = useFeedback();
  const mine = useAsync(() => (actor ? api.tandatangan.mine() : Promise.resolve([])), [actor?.id]);
  const all = useAsync(() => (isAdmin ? api.tandatangan.all() : Promise.resolve([])), [isAdmin]);
  const reload = () => { mine.reload(); all.reload(); };

  const upload = async (kind: 'paraf' | 'ttd', f?: File) => {
    if (!f) return;
    try { await api.tandatangan.upload(kind, await readFile(f)); toast('Spesimen disimpan. Spesimen lama dicabut otomatis.', 'success'); reload(); }
    catch (e) { toast(errMsg(e), 'error'); }
  };

  if (!actor) return <Page><PageHeader title="Paraf & Tanda Tangan" /><Empty>Masuk dulu untuk menyimpan paraf atau tanda tangan Anda.</Empty></Page>;
  return (
    <Page>
      <PageHeader title="Paraf & Tanda Tangan" subtitle={`Spesimen milik ${actor.name}. Gambar PNG/JPG berlatar putih atau transparan, maks. 1 MB. Hanya Anda yang dapat memakainya, dan setiap pemakaian dicatat.`} />
      <div className="grid gap-4 md:grid-cols-2">
        {KINDS.map(([kind, label, hint]) => {
          const cur = mine.data?.find((s) => s.kind === kind);
          return (
            <Card key={kind} className="space-y-3 p-4 text-sm">
              <div className="font-medium">{label}</div>
              <p className="text-muted-foreground">{hint}</p>
              <div className="flex h-28 items-center justify-center rounded border bg-white">
                {cur?.data_url ? <img src={cur.data_url} alt={`${label} ${actor.name}`} className="max-h-24 max-w-full object-contain" /> : <span className="text-muted-foreground">Belum ada</span>}
              </div>
              {cur && <div className="text-xs text-muted-foreground">Disimpan {formatDateTime(cur.created_at)}</div>}
              <div className="flex flex-wrap gap-2">
                <label className="inline-flex cursor-pointer items-center rounded-md border px-3 py-1.5 text-sm hover:bg-muted">
                  {cur ? 'Ganti gambar' : 'Unggah gambar'}
                  <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => { void upload(kind, e.target.files?.[0]); e.target.value = ''; }} />
                </label>
                {cur && <Revoke s={cur} onDone={reload} />}
              </div>
            </Card>
          );
        })}
      </div>
      {isAdmin && (
        <Card className="mt-6 p-4 text-sm">
          <div className="mb-3 font-medium">Semua spesimen aktif (administrator)</div>
          {!all.data?.length ? <Empty>Belum ada spesimen.</Empty> : (
            <div className="divide-y">
              {all.data.map((s) => (
                <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div>{s.user_name} <Badge>{s.kind === 'ttd' ? 'Tanda tangan' : 'Paraf'}</Badge> <span className="text-xs text-muted-foreground">{formatDateTime(s.created_at)}</span></div>
                  <Revoke s={s} onDone={reload} />
                </div>
              ))}
            </div>
          )}
        </Card>
      )}
    </Page>
  );
}

function Revoke({ s, onDone }: { s: Specimen; onDone: () => void }) {
  const { toast } = useFeedback();
  const [open, setOpen] = useState(false); const [reason, setReason] = useState('');
  if (!open) return <Button size="sm" variant="outline" onClick={() => setOpen(true)}>Cabut</Button>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input className="h-8 w-48" placeholder="Alasan pencabutan" value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
      <Button size="sm" variant="destructive" disabled={!reason.trim()} onClick={async () => {
        try { await api.tandatangan.revoke(s.id, reason.trim()); toast('Spesimen dicabut.', 'success'); setOpen(false); onDone(); }
        catch (e) { toast(errMsg(e), 'error'); }
      }}>Cabut</Button>
      <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>Batal</Button>
    </div>
  );
}
