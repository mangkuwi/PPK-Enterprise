import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { Archive, Download, FileUp, ImagePlus, Trash2, Upload, X } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Card, Empty, PageHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { renderPages } from '@/features/importer/ReportDialog';
import { useActor } from '@/features/numbering/NumberingContext';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { cn } from '@/lib/utils';
import { stampedName, toPdfPlacement } from '@shared/pdfStamp';

/** Gambar di tampungan: spesimen pribadi (specimen_id), tampungan bersama (bank_id), atau gambar lain yang hanya ada di halaman ini. */
interface Img { key: string; label: string; sub?: string; data_url: string; ratio: number; specimen_id?: string; bank_id?: string }
/** Satu TTD yang ditempel. Posisi dalam pecahan halaman (0–1), kiri-atas. */
interface Stamp { id: number; img: Img; page: number; x: number; y: number; w: number; h: number }
interface Doc { name: string; bytes: Uint8Array; pages: { url: string; ratio: number }[] }

const readAs = <T extends 'readAsDataURL' | 'readAsArrayBuffer'>(f: File, how: T) =>
  new Promise<T extends 'readAsDataURL' ? string : ArrayBuffer>((ok, fail) => { const r = new FileReader(); r.onload = () => ok(r.result as never); r.onerror = () => fail(r.error); r[how](f); });
const ratioOf = (url: string) => new Promise<number>((ok, fail) => { const i = new Image(); i.onload = () => ok(i.naturalHeight / i.naturalWidth); i.onerror = () => fail(new Error('Gambar tidak dapat dibaca.')); i.src = url; });
const bytesOf = (dataUrl: string) => Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
let seq = 0;

export default function StampPdfPage() {
  const { actor, isAdmin } = useActor();
  const { toast, confirm } = useFeedback();
  const mine = useAsync(() => (actor ? api.tandatangan.mine() : Promise.resolve([])), [actor?.id]);
  const shared = useAsync(() => (actor ? api.tandatangan.bank() : Promise.resolve([])), [actor?.id]);
  const [others, setOthers] = useState<Img[]>([]);
  const [saved, setSaved] = useState<Img[]>([]);
  const [pick, setPick] = useState<string | null>(null);
  const [doc, setDoc] = useState<Doc | null>(null);
  const [busy, setBusy] = useState('');
  const [stamps, setStamps] = useState<Stamp[]>([]);

  useEffect(() => {
    let live = true;
    const own: Omit<Img, 'ratio'>[] = (mine.data ?? []).filter((s) => s.data_url).map((s) => ({ key: s.id, specimen_id: s.id, label: s.kind === 'ttd' ? 'Tanda tangan saya' : 'Paraf saya', data_url: s.data_url! }));
    const bank: Omit<Img, 'ratio'>[] = (shared.data ?? []).map((b) => ({ key: b.id, bank_id: b.id, label: b.nama, sub: b.jabatan, data_url: b.data_url }));
    Promise.all([...own, ...bank].map(async (i) => ({ ...i, ratio: await ratioOf(i.data_url) })))
      .then((l) => { if (live) { setSaved(l); setPick((p) => (p && (p.startsWith('lain-') || l.some((i) => i.key === p)) ? p : l.find((i) => i.label.startsWith('Tanda'))?.key ?? l[0]?.key ?? null)); } }, () => undefined);
    return () => { live = false; };
  }, [mine.data, shared.data]);
  const bank = [...saved, ...others];
  const chosen = bank.find((i) => i.key === pick) ?? null;

  const addOther = async (f?: File) => {
    if (!f) return;
    if (!/^image\/(png|jpeg)$/.test(f.type)) return toast('Gambar harus PNG atau JPG.', 'error');
    try { const data_url = await readAs(f, 'readAsDataURL'); const img = { key: `lain-${++seq}`, label: f.name, data_url, ratio: await ratioOf(data_url) }; setOthers((o) => [...o, img]); setPick(img.key); }
    catch (e) { toast(errMsg(e), 'error'); }
  };

  const form = useRef({ nama: '', jabatan: '', reason: '' });
  const addShared = async (f?: File) => {
    if (!f) return;
    form.current = { nama: '', jabatan: '', reason: '' };
    try {
      const data_url = await readAs(f, 'readAsDataURL');
      const ok = await confirm({ title: 'Simpan ke tampungan bersama?', confirmLabel: 'Simpan', message: <div className="space-y-2">
        <img src={data_url} alt="Pratinjau tanda tangan" className="mx-auto h-20 max-w-full rounded border bg-white object-contain" />
        <Input autoFocus placeholder="Nama pemilik tanda tangan (wajib)" onChange={(e) => { form.current.nama = e.target.value; }} />
        <Input placeholder="Jabatan (boleh kosong)" onChange={(e) => { form.current.jabatan = e.target.value; }} />
        <p className="text-xs text-muted-foreground">Semua akun yang masuk dapat memakainya, dan setiap pemakaian dicatat.</p></div> });
      if (!ok) return;
      const id = await api.tandatangan.bankAdd(form.current.nama, form.current.jabatan, data_url);
      toast('Tanda tangan disimpan di tampungan bersama.', 'success'); setPick(id); shared.reload();
    } catch (e) { toast(errMsg(e), 'error'); }
  };
  const archiveShared = async (i: Img) => {
    form.current.reason = '';
    const ok = await confirm({ title: `Arsipkan tanda tangan ${i.label}?`, confirmLabel: 'Arsipkan', destructive: true, message: <div className="space-y-2">
      <p>Tanda tangan tidak muncul lagi di tampungan. Datanya tetap tersimpan untuk riwayat.</p>
      <Input autoFocus placeholder="Alasan (wajib), mis. pejabat sudah pindah" onChange={(e) => { form.current.reason = e.target.value; }} /></div> });
    if (!ok) return;
    try { await api.tandatangan.bankArchive(i.bank_id!, form.current.reason); toast('Tanda tangan diarsipkan.', 'success'); shared.reload(); }
    catch (e) { toast(errMsg(e), 'error'); }
  };

  const openPdf = async (f?: File) => {
    if (!f) return;
    setBusy('Membuka PDF…');
    try {
      const bytes = new Uint8Array(await readAs(f, 'readAsArrayBuffer'));
      // shortcut: semua halaman dirender sekaligus, cukup untuk surat/BA puluhan halaman; render per halaman saat digulir bila PDF ratusan halaman jadi umum.
      const canvases = await renderPages(bytes, 1.5);
      setDoc({ name: f.name, bytes, pages: canvases.map((c) => ({ url: c.toDataURL('image/png'), ratio: c.height / c.width })) });
      setStamps([]);
    } catch (e) { toast(`PDF tidak dapat dibuka: ${errMsg(e)}`, 'error'); }
    finally { setBusy(''); }
  };

  const place = (page: number, ev: React.MouseEvent<HTMLDivElement>) => {
    if (!chosen) return toast('Pilih dulu tanda tangan dari tampungan.', 'info');
    const r = ev.currentTarget.getBoundingClientRect();
    const w = 0.22; const h = w * chosen.ratio / doc!.pages[page].ratio;
    const x = clamp((ev.clientX - r.left) / r.width - w / 2, 0, 1 - w); const y = clamp((ev.clientY - r.top) / r.height - h / 2, 0, 1 - h);
    setStamps((s) => [...s, { id: ++seq, img: chosen, page, x, y, w, h }]);
  };
  const update = (id: number, patch: Partial<Stamp>) => setStamps((s) => s.map((t) => (t.id === id ? { ...t, ...patch } : t)));

  const save = async () => {
    if (!doc || !stamps.length) return;
    setBusy('Menyimpan PDF…');
    try {
      const { PDFDocument, degrees } = await import('pdf-lib');
      let pdf;
      try { pdf = await PDFDocument.load(doc.bytes); }
      catch (e) { throw new Error(/encrypt/i.test(String(e)) ? 'PDF ini dikunci kata sandi/enkripsi, tidak dapat ditempeli.' : errMsg(e)); }
      const embedded = new Map<string, Awaited<ReturnType<typeof pdf.embedPng>>>();
      for (const s of stamps) {
        if (!embedded.has(s.img.key)) embedded.set(s.img.key, await (s.img.data_url.startsWith('data:image/png') ? pdf.embedPng(bytesOf(s.img.data_url)) : pdf.embedJpg(bytesOf(s.img.data_url))));
        const page = pdf.getPage(s.page);
        const p = toPdfPlacement(s, page.getCropBox(), page.getRotation().angle);
        page.drawImage(embedded.get(s.img.key)!, { ...p, rotate: degrees(p.rotate) });
      }
      const out = await pdf.save();
      // Pemakaian spesimen dicatat dulu (sama seperti di surat); PDF-nya sendiri tidak dikirim atau disimpan.
      if (actor) await api.tandatangan.stamped({ specimen_ids: stamps.flatMap((s) => (s.img.specimen_id ? [s.img.specimen_id] : [])), bank_ids: stamps.flatMap((s) => (s.img.bank_id ? [s.img.bank_id] : [])), other_images: stamps.filter((s) => !s.img.specimen_id && !s.img.bank_id).length, filename: doc.name.slice(0, 300), pages: [...new Set(stamps.map((s) => s.page + 1))].sort((a, b) => a - b) });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out as BlobPart], { type: 'application/pdf' }));
      a.download = stampedName(doc.name); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      toast(`PDF disimpan sebagai ${a.download}.`, 'success');
    } catch (e) { toast(errMsg(e), 'error'); }
    finally { setBusy(''); }
  };

  return (
    <Page>
      <PageHeader title="Tempel Tanda Tangan" subtitle="Pilih tanda tangan, buka PDF, ketuk lokasi di halaman, geser bila perlu, lalu simpan. PDF hanya diproses di perangkat ini dan tidak disimpan di aplikasi." />
      <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
        <div className="space-y-4 lg:sticky lg:top-0 lg:self-start">
          <Card className="space-y-3 p-4 text-sm">
            <div className="font-medium">1. Tampungan tanda tangan</div>
            <div className="flex gap-2 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible">
              {bank.map((i) => (
                <div key={i.key} className="relative w-40 shrink-0 lg:w-auto">
                  <button type="button" onClick={() => setPick(i.key)} aria-pressed={pick === i.key}
                    className={cn('flex w-full flex-col items-center gap-1 rounded-md border bg-white p-2 text-xs', pick === i.key ? 'border-navy-600 ring-2 ring-navy-200' : 'hover:bg-muted')}>
                    <img src={i.data_url} alt={i.label} className="h-14 max-w-full object-contain" />
                    <span className="max-w-full truncate font-medium">{i.label}</span>
                    {i.sub && <span className="max-w-full truncate text-muted-foreground">{i.sub}</span>}
                  </button>
                  {isAdmin && i.bank_id && <button type="button" aria-label={`Arsipkan tanda tangan ${i.label}`} title="Arsipkan" onClick={() => void archiveShared(i)}
                    className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded text-slate-500 hover:bg-muted hover:text-red-700"><Archive size={14} /></button>}
                </div>
              ))}
              {!bank.length && <p className="text-muted-foreground">Belum ada tanda tangan.</p>}
            </div>
            {isAdmin && <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 hover:bg-muted">
              <Upload size={14} /> Unggah ke tampungan bersama
              <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => { void addShared(e.target.files?.[0]); e.target.value = ''; }} />
            </label>}
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 hover:bg-muted">
              <ImagePlus size={14} /> Pakai gambar sekali
              <input type="file" accept="image/png,image/jpeg" className="sr-only" onChange={(e) => { void addOther(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            <p className="text-xs text-muted-foreground">
              {isAdmin ? 'Tampungan bersama dipakai semua akun; hanya administrator yang menambah atau mengarsipkan. ' : 'Tampungan bersama diisi administrator. '}
              "Pakai gambar sekali" tidak disimpan. {actor ? <>Tanda tangan dan paraf Anda sendiri dikelola di <Link className="underline" to="/tanda-tangan">Paraf &amp; Tanda Tangan</Link>.</> : 'Masuk untuk memakai tanda tangan tersimpan Anda.'}
            </p>
          </Card>
          <Card className="space-y-3 p-4 text-sm">
            <div className="font-medium">2. Dokumen PDF</div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 hover:bg-muted">
              <FileUp size={14} /> {doc ? 'Ganti PDF' : 'Pilih PDF'}
              <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => { void openPdf(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {doc && <div className="break-all text-xs text-muted-foreground">{doc.name} · {doc.pages.length} halaman · {stamps.length} tempelan</div>}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void save()} disabled={!doc || !stamps.length || !!busy}><Download size={14} /> Simpan PDF</Button>
              {!!stamps.length && <Button variant="outline" onClick={() => setStamps([])}><Trash2 size={14} /> Hapus semua tempelan</Button>}
            </div>
            {busy && <p className="text-xs text-muted-foreground" role="status">{busy}</p>}
          </Card>
        </div>
        <div className="min-w-0 space-y-4">
          {!doc ? <Empty>Pilih PDF untuk mulai menempel tanda tangan.</Empty> : doc.pages.map((p, i) => (
            <div key={i}>
              <div className="mb-1 text-xs text-muted-foreground">Halaman {i + 1} dari {doc.pages.length}</div>
              <div className="relative mx-auto w-full max-w-[900px] cursor-crosshair select-none border border-slate-200 bg-white shadow-sm" onClick={(e) => place(i, e)}>
                <img src={p.url} alt={`Halaman ${i + 1}`} className="pointer-events-none block h-auto w-full" draggable={false} />
                {stamps.filter((s) => s.page === i).map((s) => <Placed key={s.id} s={s} onChange={(patch) => update(s.id, patch)} onRemove={() => setStamps((l) => l.filter((t) => t.id !== s.id))} />)}
              </div>
            </div>
          ))}
          {doc && <div className="flex justify-end"><Button onClick={() => void save()} disabled={!stamps.length || !!busy}><Download size={14} /> Simpan PDF</Button></div>}
        </div>
      </div>
    </Page>
  );
}

/** Tempelan yang bisa digeser (mouse/sentuh) dan diubah ukurannya dari pojok kanan-bawah (rasio gambar tetap). */
function Placed({ s, onChange, onRemove }: { s: Stamp; onChange: (p: Partial<Stamp>) => void; onRemove: () => void }) {
  const start = useRef<{ px: number; py: number; s: Stamp; W: number; H: number; resize: boolean } | null>(null);
  const down = (resize: boolean) => (e: ReactPointerEvent<HTMLElement>) => {
    e.stopPropagation(); e.preventDefault();
    const box = (e.currentTarget.closest('[data-stamp]')!.parentElement as HTMLElement).getBoundingClientRect();
    start.current = { px: e.clientX, py: e.clientY, s, W: box.width, H: box.height, resize };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: ReactPointerEvent<HTMLElement>) => {
    const st = start.current; if (!st) return;
    const dx = (e.clientX - st.px) / st.W; const dy = (e.clientY - st.py) / st.H;
    if (st.resize) {
      const w = clamp(st.s.w + dx, 0.04, 1 - st.s.x); const h = w * (st.s.h / st.s.w);
      if (st.s.y + h <= 1) onChange({ w, h });
    } else onChange({ x: clamp(st.s.x + dx, 0, 1 - st.s.w), y: clamp(st.s.y + dy, 0, 1 - st.s.h) });
  };
  const up = () => { start.current = null; };
  return (
    <div data-stamp className="group absolute touch-none outline outline-1 outline-dashed outline-navy-500/70 hover:outline-navy-600"
      style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${s.w * 100}%`, height: `${s.h * 100}%` }}
      onClick={(e) => e.stopPropagation()} onPointerDown={down(false)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <img src={s.img.data_url} alt={s.img.label} className="pointer-events-none h-full w-full cursor-move" draggable={false} />
      <button type="button" aria-label="Hapus tempelan" onPointerDown={(e) => e.stopPropagation()} onClick={onRemove}
        className="absolute right-full top-0 mr-1 grid h-5 w-5 place-items-center rounded-full bg-red-600 text-white shadow"><X size={12} /></button>
      <span aria-label="Ubah ukuran" onPointerDown={down(true)}
        className="absolute -bottom-2 -right-2 h-5 w-5 cursor-nwse-resize rounded-sm border-2 border-white bg-navy-600 shadow" />
    </div>
  );
}
