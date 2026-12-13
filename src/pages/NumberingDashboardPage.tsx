import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, ChevronRight, ListChecks, PenLine, Plus, Settings } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Badge, Card, Empty, PageHeader } from '@/components/ui/card';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Select } from '@/components/ui/form';
import { useActor } from '@/features/numbering/NumberingContext';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { REGISTER_PATH, type RegisterSummary } from '@shared/numbering';
import { cn } from '@/lib/utils';

const STATUS = [['available', 'Tersedia', 'navy'], ['assigned', 'Dipakai draf', 'amber'], ['issued', 'Terbit', 'green'], ['void', 'Void', 'red']] as const;

/** Halaman utama Nomor Surat: ringkasan semua kategori, lalu pilih kategori dan jenis nomor yang akan dibuat. */
export default function NumberingDashboardPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const s = useAsync(() => api.numbering.summary(year), [year]);
  const audit = useAsync(() => api.numbering.audit({}), []);
  const { isAdmin } = useActor();
  const [pick, setPick] = useState<RegisterSummary | 'choose' | null>(null);
  const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() + 1 - i);
  const regs = (s.data ?? []).filter((x) => x.register.is_active);
  const total = (k: (typeof STATUS)[number][0]) => (s.data ?? []).reduce((a, x) => a + x[k], 0);
  return (
    <Page>
      <PageHeader title="Nomor Surat" subtitle="Ringkasan nomor semua kategori. Tekan “Buat nomor”, pilih kategorinya, lalu pilih jenis nomornya."
        actions={<>
          <Select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Tahun">{years.map((y) => <option key={y} value={y}>Tahun {y}</option>)}</Select>
          {isAdmin && <Link to="/penomoran/pengaturan"><Button variant="outline" size="sm"><Settings size={14} /> Pengaturan</Button></Link>}
        </>} />
      {s.error && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800">{s.error}</div>}

      <Card className="mb-4 flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
        <div className="grid flex-1 grid-cols-4 gap-2 text-center">
          {STATUS.map(([k, l, t]) => <div key={k}><div className="text-xl font-bold text-navy-900 sm:text-2xl">{s.data ? total(k) : '—'}</div><Badge tone={t} className="whitespace-nowrap max-sm:px-1 max-sm:text-[10px]">{l}</Badge></div>)}
        </div>
        <Button className="h-12 text-base sm:px-8" onClick={() => setPick('choose')}><Plus size={18} /> Buat nomor</Button>
      </Card>

      <div className="grid gap-3 md:grid-cols-2">
        {(s.data ?? []).map((x) => (
          <Card key={x.register.id} className="flex flex-col p-4">
            <div className="flex items-center justify-between gap-2">
              <Link to={`/register/${REGISTER_PATH[x.register.code]}`} className="text-lg font-semibold text-navy-900 hover:underline">{x.register.name}</Link>
              {!x.register.is_active ? <Badge tone="red">Nonaktif</Badge> : <span className="text-xs text-slate-500">{x.year_total} nomor tahun {year}</span>}
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2 text-center">
              {STATUS.map(([k, l, t]) => (
                <Link key={k} to={`/register/${REGISTER_PATH[x.register.code]}?status=${k}`} className="rounded bg-slate-50 p-2 hover:bg-slate-100" title={`Lihat nomor ${l}`}>
                  <div className="text-xl font-bold text-navy-900">{x[k]}</div><Badge tone={t} className="whitespace-nowrap max-sm:px-1 max-sm:text-[10px]">{l}</Badge>
                </Link>
              ))}
            </div>
            <dl className="mt-3 space-y-1 text-sm">
              <div className="flex justify-between gap-3"><dt className="shrink-0 text-slate-500">Terakhir</dt><dd className="truncate font-mono text-xs" title={x.year_last_number ?? ''}>{x.year_last_number ?? '—'}</dd></div>
              <div className="flex justify-between gap-3"><dt className="shrink-0 text-slate-500">Berikutnya ({x.next_date})</dt><dd className="truncate font-mono text-xs" title={x.next_number ?? ''}>{x.next_full ? 'PENUH (01–99)' : x.next_number ?? '—'}</dd></div>
            </dl>
            {x.review > 0 && <div className="mt-2 flex items-center gap-1 text-xs text-amber-800"><AlertTriangle size={14} /> {x.review} nomor hasil migrasi menunggu tinjauan{isAdmin ? ' (buka daftar → Tinjauan migrasi)' : ' administrator'}.</div>}
            {x.needs_confirmation && <div className="mt-2 flex items-center gap-1 text-xs text-amber-800"><AlertTriangle size={14} /> Ada celah/konflik nomor hasil impor; periksa di Pengaturan Penomoran.</div>}
            <div className="mt-auto flex gap-2 pt-3">
              <Link to={`/register/${REGISTER_PATH[x.register.code]}`} className="flex-1"><Button variant="outline" size="sm" className="w-full">Lihat daftar</Button></Link>
              {x.register.is_active && <Button size="sm" className="flex-1" onClick={() => setPick(x)}><Plus size={14} /> Buat nomor</Button>}
            </div>
          </Card>
        ))}
      </div>

      <h2 className="mb-2 mt-6 flex items-center gap-2 text-sm font-semibold text-navy-900"><ListChecks size={16} /> Aktivitas terakhir</h2>
      <Card className="overflow-auto">
        <table className="w-full text-sm"><tbody>
          {(audit.data ?? []).slice(0, 12).map((a) => (
            <tr key={a.id} className="border-t border-slate-100 first:border-0"><td className="whitespace-nowrap px-3 py-1.5 text-xs text-slate-500">{a.at.slice(0, 16).replace('T', ' ')}</td><td className="px-3 py-1.5">{a.actor_name}</td><td className="px-3 py-1.5 font-mono text-xs">{a.action}</td></tr>
          ))}
        </tbody></table>
        {!audit.data?.length && <div className="p-4"><Empty>Belum ada aktivitas.</Empty></div>}
      </Card>

      <CreateChooser value={pick} regs={regs} onChange={setPick} />
    </Page>
  );
}

/** Langkah 1: pilih kategori. Langkah 2: siapkan (Tersedia) atau catat (Terbit); lalu buka daftar kategori dengan dialognya terbuka. */
function CreateChooser({ value, regs, onChange }: { value: RegisterSummary | 'choose' | null; regs: RegisterSummary[]; onChange: (v: RegisterSummary | 'choose' | null) => void }) {
  const nav = useNavigate();
  const go = (x: RegisterSummary, aksi: 'siapkan' | 'catat') => { onChange(null); nav(`/register/${REGISTER_PATH[x.register.code]}?aksi=${aksi}`); };
  const x = value && value !== 'choose' ? value : null;
  return (
    <Dialog open={!!value} onOpenChange={(o) => { if (!o) onChange(null); }}>
      {value && <DialogContent title={x ? `Buat nomor ${x.register.name}` : 'Buat nomor: pilih kategori'}
        description={x ? 'Pilih jenis nomor yang akan dibuat.' : 'Angka di tiap kategori = nomor Tersedia yang masih bisa dipakai.'}>
        {!x ? (
          <div className="grid gap-2 sm:grid-cols-2">
            {regs.map((r) => (
              <button key={r.register.id} type="button" onClick={() => onChange(r)}
                className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-left hover:border-navy-400 hover:bg-slate-50">
                <span><span className="block font-semibold text-navy-900">{r.register.name}</span><span className="text-xs text-slate-500">{r.available} tersedia · berikutnya <span className="font-mono">{r.next_full ? 'PENUH' : r.next_number ?? '—'}</span></span></span>
                <ChevronRight size={18} className="shrink-0 text-slate-400" />
              </button>
            ))}
          </div>
        ) : (
          <div className="space-y-2">
            <Choice icon={<Plus size={20} />} tone="navy" title="Siapkan nomor baru" onClick={() => go(x, 'siapkan')}
              text="Untuk surat yang akan dibuat di aplikasi. Nomor berstatus Tersedia, lalu dipilih saat membuat surat." />
            <Choice icon={<PenLine size={20} />} tone="green" title="Catat nomor yang sudah dipakai" onClick={() => go(x, 'catat')}
              text="Untuk surat yang dibuat di luar aplikasi. Nomor berikutnya diambil otomatis dan langsung berstatus Terbit." />
            <Button variant="ghost" size="sm" onClick={() => onChange('choose')}><ArrowLeft size={14} /> Ganti kategori</Button>
          </div>
        )}
      </DialogContent>}
    </Dialog>
  );
}

function Choice({ icon, title, text, tone, onClick }: { icon: React.ReactNode; title: string; text: string; tone: 'navy' | 'green'; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 text-left hover:border-navy-400 hover:bg-slate-50">
      <span className={cn('grid h-10 w-10 shrink-0 place-items-center rounded-lg text-white', tone === 'navy' ? 'bg-navy-700' : 'bg-emerald-600')}>{icon}</span>
      <span><span className="block font-semibold text-navy-900">{title}</span><span className="mt-0.5 block text-sm text-slate-600">{text}</span></span>
    </button>
  );
}
