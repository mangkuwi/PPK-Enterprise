import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowDown, ArrowUp, Archive, Bold, Check, Sparkles, Undo2, Download, FileUp, ImagePlus, Minus, Move, PenLine, Plus, RotateCw, Square, Trash2, Type, Upload, X } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Card, Empty, PageHeader } from '@/components/ui/card';
import { Input } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { pageStrings, renderPages } from '@/features/importer/ReportDialog';
import { useActor } from '@/features/numbering/NumberingContext';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { cn } from '@/lib/utils';
import { newNumbers } from '@shared/pdfAi';
import { applyPageOp, drawItems, LINE, paragraphAt, paragraphsOf, removalSafe, replaceParagraph, unchanged, stampedName, TEXT_PAD, type Item, type PageOp, type Frac, type TextRun } from '@shared/pdfStamp';

/** Gambar di tampungan: spesimen pribadi (specimen_id), tampungan bersama (bank_id), atau gambar lain yang hanya ada di halaman ini. */
interface Img { key: string; label: string; sub?: string; data_url: string; ratio: number; specimen_id?: string; bank_id?: string }
type TextItem = Extract<Item, { kind: 'text' }>;
/** PDF yang sedang dikerjakan (hanya di memori). wPt = lebar halaman tampil dalam poin; runs = tulisan asli yang bisa diklik. */
interface Doc { name: string; bytes: Uint8Array; pages: { url: string; ratio: number; wPt: number; rot: number }[]; runs: TextRun[][]; changed: boolean }
type Tool = 'ttd' | 'teks' | 'tutup' | 'ai';
/** Usulan AI untuk satu paragraf; posisinya dicari ulang dari teks lama setiap PDF berubah. */
interface Usulan { page: number; lama: string; baru: string; alasan: string; cek: string[] }
const CHIPS = ['Ganti tanggal dan jam rapat menjadi ', 'Perbaiki ejaan dan tanda baca (PUEBI)', 'Rapikan bahasa agar sesuai naskah dinas', 'Periksa apakah hari dan tanggal sudah cocok'];
const FONT_CSS = { times: '"Times New Roman", Times, "Liberation Serif", serif', helvetica: 'Arial, Helvetica, "Liberation Sans", sans-serif' };
const SCALE = 1.5;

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
  const [items, setItems] = useState<Item[]>([]);
  const [tool, setTool] = useState<Tool>('ttd');
  const [active, setActive] = useState<number | null>(null);
  const [drag, setDrag] = useState(false);
  const [aiPage, setAiPage] = useState(0);
  const [cmd, setCmd] = useState('');
  const [usulan, setUsulan] = useState<Usulan[]>([]);
  const agreed = useRef(false);
  const [undo, setUndo] = useState<{ bytes: Uint8Array; items: Item[] }[]>([]); // langkah sebelum paragraf diterapkan
  const used = useRef(new Map<string, Img>()); // gambar yang ditempel, tetap ada walau tampungan dimuat ulang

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

  const load = async (name: string, bytes: Uint8Array, changed: boolean) => {
    const runs: TextRun[][] = [];
    // shortcut: semua halaman dirender sekaligus, cukup untuk surat/BA puluhan halaman; render per halaman saat digulir bila PDF ratusan halaman jadi umum.
    const canvases = await renderPages(bytes, SCALE, runs);
    setDoc({ name, bytes, runs, changed, pages: canvases.map((c) => ({ url: c.toDataURL('image/png'), ratio: c.height / c.width, wPt: c.width / SCALE, rot: Number(c.dataset.rot) || 0 })) });
  };
  const openPdf = async (f?: File) => {
    if (!f) return;
    setBusy('Membuka PDF…');
    try { await load(f.name, new Uint8Array(await readAs(f, 'readAsArrayBuffer')), false); setItems([]); setUndo([]); setUsulan([]); setAiPage(0); }
    catch (e) { toast(`PDF tidak dapat dibuka: ${errMsg(e)}`, 'error'); }
    finally { setBusy(''); }
  };
  const openLib = async (bytes: Uint8Array) => {
    const { PDFDocument } = await import('pdf-lib');
    try { return await PDFDocument.load(bytes); }
    catch (e) { throw new Error(/encrypt/i.test(String(e)) ? 'PDF ini dikunci kata sandi/enkripsi, tidak dapat diubah.' : errMsg(e)); }
  };

  const pageOp = async (o: PageOp) => {
    if (!doc) return;
    if (o.op === 'remove' && !(await confirm({ title: `Hapus halaman ${o.page + 1}?`, confirmLabel: 'Hapus halaman', destructive: true,
      message: 'Halaman dihapus dari PDF yang sedang dikerjakan, beserta isiannya. File asli Anda tidak berubah.' }))) return;
    setBusy('Mengatur halaman…');
    try {
      const pdf = await openLib(doc.bytes);
      const next = applyPageOp(pdf, items, o);
      if (o.op === 'rotate' && next.length < items.length) toast('Isian di halaman yang diputar dihapus; tempel ulang bila perlu.', 'info');
      await load(doc.name, await pdf.save(), true); setItems(next);
    } catch (e) { toast(errMsg(e), 'error'); }
    finally { setBusy(''); }
  };

  const place = (page: number, ev: React.MouseEvent<HTMLDivElement>) => {
    const r = ev.currentTarget.getBoundingClientRect();
    const fx = (ev.clientX - r.left) / r.width; const fy = (ev.clientY - r.top) / r.height;
    const pg = doc!.pages[page];
    // teks yang sudah ada (tidak aktif = tembus klik): ketuk untuk mengedit lagi
    const own = items.find((t) => t.kind === 'text' && t.page === page && fx >= t.x && fx <= t.x + t.w && fy >= t.y && fy <= t.y + t.h);
    if (own && tool === 'teks') return setActive(own.id);
    if (tool === 'ai') return;
    const id = ++seq;
    if (tool === 'ttd') {
      if (!chosen) return toast('Pilih dulu tanda tangan dari tampungan.', 'info');
      used.current.set(chosen.key, chosen);
      const w = 0.22; const h = w * chosen.ratio / pg.ratio;
      setItems((s) => [...s, { id, kind: 'img', key: chosen.key, page, x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - h / 2, 0, 1 - h), w, h }]);
    } else if (tool === 'tutup') {
      const w = 0.2; const h = 0.03;
      setItems((s) => [...s, { id, kind: 'cover', page, x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - h / 2, 0, 1 - h), w, h }]);
    } else {
      // klik tulisan asli: ketik ulang di tempat; klik area kosong: kotak teks baru
      const ri = doc!.runs[page].findIndex((t) => fx >= t.x && fx <= t.x + t.w && fy >= t.y && fy <= t.y + t.h); const run = doc!.runs[page][ri];
      const hPt = pg.wPt * pg.ratio; const size = 11;
      const para = run && !pg.rot ? paragraphAt(doc!.runs[page], ri, pg.wPt, hPt) : null;
      const it: TextItem = para
        ? { id, kind: 'text', page, ...para.box, text: para.text, size: para.size, font: para.font, bold: para.bold, bg: true, para }
        : run
        ? { id, kind: 'text', page, x: run.x, y: run.y, w: run.w, h: run.h, text: run.str, size: run.size, font: run.font, bold: run.bold, bg: true,
            src: { ...run.pdf, str: run.str, fx: run.x, fy: run.y, font: run.font, bold: run.bold } }
        : { id, kind: 'text', page, x: fx, y: clamp(fy - (size * LINE / 2 + TEXT_PAD) / hPt, 0, 1), w: 0.02, h: (size * LINE + 2 * TEXT_PAD) / hPt, text: '', size, font: 'times', bold: false, bg: false };
      setItems((s) => [...s, it]);
    }
    setActive(id);
  };
  const update = (id: number, patch: Partial<Item>) => setItems((s) => s.map((t) => (t.id === id ? { ...t, ...patch } as Item : t)));
  const remove = (id: number) => setItems((l) => l.filter((t) => t.id !== id));

  /** Terapkan satu paragraf ke PDF (tulisan lama dibuang, baris disusun ulang, isi di bawah bergeser), lalu periksa hasilnya. */
  const bake = async (bytes: Uint8Array, it: TextItem) => {
    const before = (await pageStrings(bytes, [it.page])).get(it.page) ?? [];
    const apply = async (fallback: boolean) => { const pdf = await openLib(bytes); const r = await replaceParagraph(pdf, it.page, it.para!, it, fallback); return { ...r, out: await pdf.save() }; };
    let r = await apply(false); let fallback = !r.hit;
    if (r.hit && !removalSafe(before, (await pageStrings(r.out, [it.page])).get(it.page) ?? [], it.para!.strs, r.lines)) { r = await apply(true); fallback = true; }
    return { out: r.out, fallback, overflow: r.overflow, missing: fallback ? 0 : Math.max(0, r.native) };
  };
  const tell = (fallback: boolean, overflow: boolean, missing = 0) => {
    if (missing) toast(`${missing} huruf tidak ada di huruf asli PDF ini, jadi ditulis dengan huruf standar yang mirip.`, 'info');
    if (fallback) toast('Paragraf ini tidak dapat diubah langsung di file, jadi ditutup kotak putih dan isi di bawahnya tidak digeser. Periksa hasilnya.', 'info');
    else if (overflow) toast('Isi di bawah paragraf terdorong melewati batas bawah halaman. Perpendek teks atau periksa hasilnya.', 'info');
  };
  /** Selesai mengetik: paragraf langsung diterapkan supaya baris di bawahnya terlihat bergeser seperti di Word. */
  const finish = async (id: number) => {
    setActive(null);
    const it = items.find((i): i is TextItem => i.id === id && i.kind === 'text');
    if (!doc || !it?.para) return;
    const rest = items.filter((i) => i.id !== id);
    if (unchanged(it)) return setItems(rest);
    setBusy('Menyusun ulang paragraf…');
    try {
      const r = await bake(doc.bytes, it);
      setUndo((u) => [...u, { bytes: doc.bytes, items }]);
      await load(doc.name, r.out, true); setItems(rest); tell(r.fallback, r.overflow, r.missing);
    } catch (e) { toast(errMsg(e), 'error'); }
    finally { setBusy(''); }
  };
  const undoLast = async () => {
    const u = undo[undo.length - 1]; if (!doc || !u) return;
    setBusy('Mengurungkan…');
    try { await load(doc.name, u.bytes, undo.length > 1 || doc.changed); setItems(u.items); setUndo((l) => l.slice(0, -1)); }
    catch (e) { toast(errMsg(e), 'error'); }
    finally { setBusy(''); }
  };

  const save = async () => {
    if (!doc) return;
    setBusy('Menyimpan PDF…');
    try {
      // paragraf yang belum diterapkan (belum menekan Selesai) diterapkan dulu
      let bytes = doc.bytes;
      for (const it of items) if (it.kind === 'text' && it.para && !unchanged(it)) { const r = await bake(bytes, it); bytes = r.out; tell(r.fallback, r.overflow, r.missing); }
      const build = async (keep: Set<number>) => {
        const pdf = await openLib(bytes);
        const embedded = new Map<string, Awaited<ReturnType<typeof pdf.embedPng>>>();
        const covered = await drawItems(pdf, items.filter((i) => i.kind !== 'text' || i.text.trim() || i.bg || i.src), async (key) => {
          if (!embedded.has(key)) { const u = used.current.get(key)!.data_url; embedded.set(key, await (u.startsWith('data:image/png') ? pdf.embedPng(bytesOf(u)) : pdf.embedJpg(bytesOf(u)))); }
          return embedded.get(key)!;
        }, keep);
        return { out: await pdf.save(), covered };
      };
      let { out, covered } = await build(new Set());
      // Periksa: tulisan lain tidak boleh ikut terhapus. Bila terjadi, halaman itu memakai kotak putih saja.
      const texts = items.filter((i): i is TextItem => i.kind === 'text');
      const pages = [...new Set(texts.filter((t) => t.src && !t.para).map((t) => t.page))];
      if (pages.length) {
        const after = await pageStrings(out, pages); const base = await pageStrings(bytes, pages);
        const bad = pages.filter((p) => {
          const onPage = texts.filter((t) => t.page === p && !t.para && !unchanged(t));
          return !removalSafe(base.get(p) ?? [], after.get(p) ?? [], onPage.flatMap((t) => (t.src ? [t.src.str] : [])), onPage.flatMap((t) => t.text.split('\n').filter(Boolean)));
        });
        if (bad.length) ({ out, covered } = await build(new Set(texts.filter((t) => bad.includes(t.page)).map((t) => t.id))));
      }
      // Pemakaian tanda tangan dicatat dulu (sama seperti di surat); PDF-nya sendiri tidak dikirim atau disimpan.
      const imgs = items.flatMap((i) => (i.kind === 'img' ? [{ ...i, img: used.current.get(i.key)! }] : []));
      if (actor && imgs.length) await api.tandatangan.stamped({ specimen_ids: imgs.flatMap((s) => (s.img.specimen_id ? [s.img.specimen_id] : [])), bank_ids: imgs.flatMap((s) => (s.img.bank_id ? [s.img.bank_id] : [])), other_images: imgs.filter((s) => !s.img.specimen_id && !s.img.bank_id).length, filename: doc.name.slice(0, 300), pages: [...new Set(imgs.map((s) => s.page + 1))].sort((a, b) => a - b) });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([out as BlobPart], { type: 'application/pdf' }));
      a.download = stampedName(doc.name); document.body.append(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
      toast(`PDF disimpan sebagai ${a.download}.${covered ? ` ${covered} tulisan tidak dapat dihapus dari file ini, jadi ditutup kotak putih.` : ''}`, covered ? 'info' : 'success');
    } catch (e) { toast(errMsg(e), 'error'); }
    finally { setBusy(''); }
  };
  const paras = (p: number) => (doc ? paragraphsOf(doc.runs[p], doc.pages[p].wPt, doc.pages[p].wPt * doc.pages[p].ratio) : []);
  const live = usulan.flatMap((u) => { const para = paras(u.page).find((p) => p.text === u.lama); return para ? [{ ...u, para }] : []; });
  const askAi = async () => {
    if (!doc || !cmd.trim()) return;
    if (doc.pages[aiPage].rot) return toast('Halaman yang diputar belum bisa diedit dengan AI.', 'info');
    const list = paras(aiPage).map((p, id) => ({ id, text: p.text }));
    if (!list.length) return toast('Halaman ini tidak punya tulisan yang bisa dibaca (mungkin hasil scan).', 'info');
    if (!agreed.current && !(await confirm({ title: 'Kirim teks ke layanan AI?', confirmLabel: 'Kirim',
      message: `Teks halaman ${aiPage + 1} (bukan berkas PDF-nya) dikirim ke layanan AI di Pengaturan. Pada Gemini versi gratis, Google boleh memakai isinya untuk meningkatkan layanannya, jadi jangan kirim dokumen rahasia.` }))) return;
    agreed.current = true;
    setBusy('AI sedang membaca halaman…');
    try {
      const r = await api.ai.pdfEdit(cmd, list);
      setUsulan(r.map((u) => ({ page: aiPage, lama: list[u.id].text, baru: u.baru, alasan: u.alasan, cek: newNumbers(list[u.id].text, cmd, u.baru) })));
      if (!r.length) toast('AI tidak menemukan bagian yang perlu diubah.', 'info');
    } catch (e) { toast(errMsg(e), 'error'); }
    finally { setBusy(''); }
  };
  /** Terapkan usulan lewat mesin edit paragraf, dari bawah ke atas agar paragraf yang memanjang tidak menggeser paragraf berikutnya yang belum diterapkan. */
  const applyAi = async (list: typeof live) => {
    if (!doc || !list.length) return;
    setBusy('Menerapkan usulan…');
    try {
      let bytes = doc.bytes; let fb = false; let of = false; let miss = 0;
      for (const u of [...list].sort((a, b) => a.page - b.page || b.para.top - a.para.top)) {
        const p = u.para;
        const r = await bake(bytes, { id: 0, kind: 'text', page: u.page, ...p.box, text: u.baru, size: p.size, font: p.font, bold: p.bold, bg: true, para: p });
        bytes = r.out; fb ||= r.fallback; of ||= r.overflow; miss += r.missing;
      }
      setUndo((x) => [...x, { bytes: doc.bytes, items }]);
      await load(doc.name, bytes, true);
      setUsulan((x) => x.filter((u) => !list.some((l) => l.page === u.page && l.lama === u.lama)));
      tell(fb, of, miss);
    } catch (e) { toast(errMsg(e), 'error'); }
    finally { setBusy(''); }
  };
  // seret file ke halaman: PDF = dibuka, gambar PNG/JPG = dipakai sebagai tanda tangan sekali pakai
  const drop = (e: React.DragEvent) => {
    e.preventDefault(); setDrag(false);
    for (const f of Array.from(e.dataTransfer.files)) {
      if (f.type === 'application/pdf' || /\.pdf$/i.test(f.name)) void openPdf(f);
      else if (/^image\/(png|jpeg)$/.test(f.type)) { void addOther(f); setTool('ttd'); }
      else toast(`${f.name}: hanya PDF atau gambar PNG/JPG.`, 'error');
    }
  };
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && active === null && undo.length && !busy) { e.preventDefault(); void undoLast(); } };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  });
  const canSave = !!doc && (items.length > 0 || doc.changed) && !busy;
  const TOOLS: [Tool, string, typeof Type][] = [['ttd', 'Tanda tangan', PenLine], ['teks', 'Edit teks', Type], ['tutup', 'Kotak putih', Square], ['ai', 'Asisten AI', Sparkles]];
  const HINT: Record<Tool, string> = {
    ttd: 'Ketuk lokasi di halaman untuk menempel tanda tangan yang dipilih.',
    teks: 'Ketuk tulisan di PDF untuk mengedit paragrafnya seperti di Word, lalu tekan Selesai. Ketuk area kosong untuk menambah teks baru.',
    tutup: 'Ketuk untuk menaruh kotak putih yang menutup bagian PDF; tarik pojoknya untuk mengubah ukuran.',
    ai: 'Tulis perintah dengan bahasa biasa. AI hanya mengusulkan perubahan; Anda yang memilih mana yang diterapkan.'
  };

  return (
    <Page>
      <PageHeader title="Custom PDF" subtitle="Tempel tanda tangan, ubah tulisan, dan atur halaman PDF, lalu simpan. PDF hanya diproses di perangkat ini dan tidak disimpan di aplikasi." />
      <div className="relative grid gap-4 lg:grid-cols-[260px_1fr]" onDrop={drop}
        onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDrag(true); } }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false); }}>
        {drag && <div className="pointer-events-none absolute inset-0 z-40 grid place-items-center rounded-lg border-2 border-dashed border-navy-500 bg-navy-50/80 text-sm font-medium text-navy-900">Lepas PDF untuk dibuka, atau gambar PNG/JPG untuk ditempel sebagai tanda tangan</div>}
        <div className="space-y-4 lg:sticky lg:top-0 lg:self-start">
          <Card className="space-y-3 p-4 text-sm">
            <div className="font-medium">1. Dokumen PDF</div>
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border px-3 py-1.5 hover:bg-muted">
              <FileUp size={14} /> {doc ? 'Ganti PDF' : 'Pilih PDF'}
              <input type="file" accept="application/pdf" className="sr-only" onChange={(e) => { void openPdf(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
            {doc && <div className="break-all text-xs text-muted-foreground">{doc.name} · {doc.pages.length} halaman · {items.length} isian</div>}
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => void save()} disabled={!canSave}><Download size={14} /> Simpan PDF</Button>
              {!!undo.length && <Button variant="outline" disabled={!!busy} title="Ctrl+Z" onClick={() => void undoLast()}><Undo2 size={14} /> Urungkan</Button>}
              {!!items.length && <Button variant="outline" onClick={() => setItems([])}><Trash2 size={14} /> Hapus semua isian</Button>}
            </div>
            {busy && <p className="text-xs text-muted-foreground" role="status">{busy}</p>}
          </Card>
          <Card className="space-y-3 p-4 text-sm">
            <div className="font-medium">2. Alat</div>
            <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Alat">
              {TOOLS.map(([k, label, Icon]) => (
                <button key={k} type="button" role="radio" aria-checked={tool === k} onClick={() => setTool(k)}
                  className={cn('flex flex-col items-center gap-1 rounded-md border px-1 py-2 text-xs', tool === k ? 'border-navy-600 bg-navy-50 text-navy-900 ring-2 ring-navy-200' : 'hover:bg-muted')}>
                  <Icon size={16} />{label}
                </button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{HINT[tool]}</p>
            {tool === 'teks' && <p className="text-xs text-amber-700">Tulisan lama dihapus dari file. Paragraf disusun ulang selebar aslinya dan isi di bawahnya ikut bergeser bila barisnya bertambah atau berkurang. Huruf pengganti: Times/Arial standar. PDF hasil scan tidak punya tulisan yang bisa diklik.</p>}
          </Card>
          {tool === 'ai' && <Card className="space-y-3 p-4 text-sm">
            <div className="font-medium">3. Asisten AI</div>
            {doc && doc.pages.length > 1 && <label className="flex items-center gap-2 text-xs">Halaman
              <select className="h-8 rounded border px-1" value={aiPage} onChange={(e) => setAiPage(Number(e.target.value))}>{doc.pages.map((_, k) => <option key={k} value={k}>{k + 1}</option>)}</select></label>}
            <label className="block text-xs font-medium" htmlFor="ai-cmd">Perintah</label>
            <textarea id="ai-cmd" rows={3} value={cmd} onChange={(e) => setCmd(e.target.value)} maxLength={1000} placeholder="Mis. undur rapat ke Jumat, 19 Desember 2026 pukul 13.30 WIB"
              className="w-full resize-none rounded-md border px-2 py-1.5 text-sm" />
            <div className="flex flex-wrap gap-1">{CHIPS.map((c) => <button key={c} type="button" onClick={() => setCmd(c)} className="rounded-full border bg-muted/40 px-2 py-1 text-xs hover:bg-muted">{c.replace(/ menjadi $/, '')}</button>)}</div>
            <Button onClick={() => void askAi()} disabled={!doc || !cmd.trim() || !!busy}><Sparkles size={14} /> Kirim ke AI</Button>
            {!!live.length && <div className="space-y-2">
              <div className="flex items-center justify-between"><span className="font-medium">{live.length} usulan</span>
                <Button size="sm" variant="outline" disabled={!!busy} onClick={() => void applyAi(live)}>Terapkan semua</Button></div>
              {live.map((u, k) => (
                <div key={`${u.page}-${u.lama}`} className="space-y-1 rounded-md border bg-white p-2 text-xs">
                  <div className="flex justify-between text-muted-foreground"><span>{k + 1}. {u.alasan || 'Usulan'}</span><span>Hal. {u.page + 1}</span></div>
                  <p className="text-red-800 line-through decoration-red-700">{u.lama}</p>
                  <p className="bg-green-50 text-green-900">{u.baru}</p>
                  {!!u.cek.length && <p className="text-amber-700">Periksa angka baru: {u.cek.join(', ')}</p>}
                  <div className="flex gap-1 pt-1">
                    <Button size="sm" disabled={!!busy} onClick={() => void applyAi([u])}>Terapkan</Button>
                    <Button size="sm" variant="outline" onClick={() => setUsulan((x) => x.filter((w) => !(w.page === u.page && w.lama === u.lama)))}>Lewati</Button>
                  </div>
                </div>
              ))}
            </div>}
            <p className="text-xs text-muted-foreground">Hanya teks halaman yang dikirim, setelah Anda menekan Kirim. Atur layanan AI (Gemini gratis) di <Link className="underline" to="/settings">Pengaturan</Link>.</p>
          </Card>}
          {tool === 'ttd' && <Card className="space-y-3 p-4 text-sm">
            <div className="font-medium">3. Tampungan tanda tangan</div>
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
          </Card>}
        </div>
        <div className="min-w-0 space-y-4">
          {!doc ? <Empty>Pilih PDF atau seret file PDF ke sini untuk mulai.</Empty> : doc.pages.map((p, i) => (
            <div key={i}>
              <div className="mx-auto mb-1 flex max-w-[900px] items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Halaman {i + 1} dari {doc.pages.length}</span>
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" aria-label={`Pindah halaman ${i + 1} ke atas`} title="Pindah ke atas" disabled={i === 0 || !!busy} onClick={() => void pageOp({ op: 'move', page: i, to: i - 1 })}><ArrowUp size={14} /></Button>
                  <Button size="sm" variant="outline" aria-label={`Pindah halaman ${i + 1} ke bawah`} title="Pindah ke bawah" disabled={i === doc.pages.length - 1 || !!busy} onClick={() => void pageOp({ op: 'move', page: i, to: i + 1 })}><ArrowDown size={14} /></Button>
                  <Button size="sm" variant="outline" aria-label={`Putar halaman ${i + 1}`} title="Putar 90°" disabled={!!busy} onClick={() => void pageOp({ op: 'rotate', page: i })}><RotateCw size={14} /></Button>
                  <Button size="sm" variant="outline" aria-label={`Hapus halaman ${i + 1}`} title="Hapus halaman" disabled={doc.pages.length < 2 || !!busy} onClick={() => void pageOp({ op: 'remove', page: i })}><Trash2 size={14} /></Button>
                </span>
              </div>
              <div data-page className={cn('relative mx-auto w-full max-w-[900px] select-none border border-slate-200 bg-white shadow-sm [container-type:inline-size]', tool === 'teks' ? 'cursor-text' : 'cursor-crosshair')} onClick={(e) => place(i, e)}>
                <img src={p.url} alt={`Halaman ${i + 1}`} className="pointer-events-none block h-auto w-full" draggable={false} />
                {tool === 'teks' && doc.runs[i].map((t, k) => <span key={k} aria-hidden className="pointer-events-none absolute rounded-sm bg-sky-300/15 outline outline-1 outline-sky-400/40"
                  style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%`, width: `${t.w * 100}%`, height: `${t.h * 100}%` }} />)}
                {tool === 'ai' && live.filter((u) => u.page === i).map((u) => <span key={u.lama} aria-hidden className="pointer-events-none absolute rounded-sm bg-amber-200/30 outline outline-2 outline-amber-500"
                  style={{ left: `${u.para.box.x * 100}%`, top: `${u.para.box.y * 100}%`, width: `${u.para.box.w * 100}%`, height: `${u.para.box.h * 100}%` }}><span className="absolute -left-6 top-0 grid h-5 w-5 place-items-center rounded-full bg-amber-500 text-[10px] font-bold text-white">{live.indexOf(u) + 1}</span></span>)}
                {items.filter((s) => s.page === i).map((s) => s.kind === 'text'
                  ? <TextBox key={s.id} t={s} wPt={p.wPt} active={active === s.id} onFocus={() => setActive(s.id)} onDone={() => void finish(s.id)} onChange={(patch) => update(s.id, patch)} onRemove={() => remove(s.id)} />
                  : <Placed key={s.id} s={s} lock={s.kind === 'img'} onChange={(patch) => update(s.id, patch)} onRemove={() => remove(s.id)}>
                    {s.kind === 'img' ? <img src={used.current.get(s.key)?.data_url} alt={used.current.get(s.key)?.label} className="pointer-events-none h-full w-full cursor-move" draggable={false} />
                      : <div className="h-full w-full cursor-move bg-white" />}
                  </Placed>)}
              </div>
            </div>
          ))}
          {doc && <div className="flex justify-end"><Button onClick={() => void save()} disabled={!canSave}><Download size={14} /> Simpan PDF</Button></div>}
        </div>
      </div>
    </Page>
  );
}

/** Teks yang bisa diketik di tempat (seperti Word). Ukuran huruf mengikuti lebar halaman (cqw) agar sama dengan PDF. */
function TextBox({ t, wPt, active, onFocus, onDone, onChange, onRemove }: { t: TextItem; wPt: number; active: boolean; onFocus: () => void; onDone: () => void; onChange: (p: Partial<TextItem>) => void; onRemove: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const pt = (v: number) => `${(v / wPt) * 100}cqw`;
  useEffect(() => { ref.current!.innerText = t.text; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = ref.current!; if (active) { el.focus(); getSelection()?.selectAllChildren(el); } else el.blur(); }, [active]);
  // ukuran kotak (dipakai latar putih di PDF) mengikuti teks yang diketik
  const measure = () => { const el = ref.current!; const box = el.closest('[data-page]')!.getBoundingClientRect(); onChange({ text: el.innerText.replace(/\n$/, ''), w: t.para ? t.w : Math.max(t.w, el.offsetWidth / box.width), h: Math.max(t.h, el.offsetHeight / box.height) }); };
  const p = t.para; const lead = p ? p.lead * (t.size / p.size) : t.size * LINE;
  useEffect(() => { measure(); }, [t.size, t.font, t.bold]); // eslint-disable-line react-hooks/exhaustive-deps
  const drag = useDrag(t, onChange, false);
  return (
    // tidak aktif = tembus klik, agar ketukan di HP tidak "ditarik" ke kotak teks di dekatnya
    <div className={cn('absolute', !active && 'pointer-events-none')} style={{ left: `${t.x * 100}%`, top: `${t.y * 100}%` }} onClick={(e) => e.stopPropagation()}>
      <div ref={ref} contentEditable suppressContentEditableWarning role="textbox" aria-multiline aria-label="Teks" spellCheck={false} onFocus={onFocus} onInput={measure}
        className={cn(p ? 'whitespace-pre-wrap' : 'whitespace-pre', 'text-black outline-none', active ? 'outline outline-1 outline-navy-500' : 'hover:outline hover:outline-1 hover:outline-dashed hover:outline-navy-400', t.bg && 'bg-white')}
        style={{ fontFamily: FONT_CSS[t.font], fontWeight: t.bold ? 700 : 400, fontSize: pt(t.size), lineHeight: pt(lead), padding: pt(TEXT_PAD), minHeight: pt(lead + 2 * TEXT_PAD),
          ...(p ? { width: `${t.w * 100}cqw`, textIndent: pt(p.indent), textAlign: p.justify ? 'justify' : 'left' } : { minWidth: `${t.w * 100}cqw` }) }} />
      {active && (
        <div className="fixed inset-x-2 bottom-2 z-30 flex flex-wrap items-center justify-center gap-1 rounded-md border bg-white p-1 text-xs shadow-lg sm:absolute sm:inset-x-auto sm:bottom-full sm:left-0 sm:mb-1 sm:w-max sm:flex-nowrap">
          {!p && <button type="button" className="grid h-7 w-7 cursor-move place-items-center rounded hover:bg-muted touch-none" aria-label="Geser teks" title="Geser" {...drag}><Move size={14} /></button>}
          <select aria-label="Jenis huruf" value={t.font} onChange={(e) => onChange({ font: e.target.value as TextItem['font'] })} className="h-7 rounded border px-1">
            <option value="times">Times</option><option value="helvetica">Arial</option>
          </select>
          <button type="button" className="grid h-7 w-7 place-items-center rounded hover:bg-muted" aria-label="Perkecil huruf" onClick={() => onChange({ size: Math.max(4, t.size - 1) })}><Minus size={14} /></button>
          <span className="w-8 text-center tabular-nums">{t.size}</span>
          <button type="button" className="grid h-7 w-7 place-items-center rounded hover:bg-muted" aria-label="Perbesar huruf" onClick={() => onChange({ size: Math.min(72, t.size + 1) })}><Plus size={14} /></button>
          <button type="button" aria-pressed={t.bold} className={cn('grid h-7 w-7 place-items-center rounded hover:bg-muted', t.bold && 'bg-navy-100')} aria-label="Tebal" onClick={() => onChange({ bold: !t.bold })}><Bold size={14} /></button>
          {!p && <label className="flex items-center gap-1 px-1"><input type="checkbox" checked={t.bg} onChange={(e) => onChange({ bg: e.target.checked })} /> Latar putih</label>}
          <button type="button" className="grid h-7 w-7 place-items-center rounded text-red-700 hover:bg-red-50" aria-label="Hapus teks" onClick={onRemove}><X size={14} /></button>
          <Button size="sm" onClick={onDone}><Check size={14} /> Selesai</Button>
        </div>
      )}
    </div>
  );
}

/** Geser (dan ubah ukuran) dengan mouse/sentuh, dalam pecahan halaman. */
function useDrag(s: Frac, onChange: (p: Partial<Frac>) => void, resize: boolean, lock = true) {
  const start = useRef<{ px: number; py: number; s: Frac; W: number; H: number } | null>(null);
  return {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
      e.stopPropagation(); e.preventDefault();
      const box = e.currentTarget.closest('[data-page]')!.getBoundingClientRect();
      start.current = { px: e.clientX, py: e.clientY, s, W: box.width, H: box.height };
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
      const st = start.current; if (!st) return;
      const dx = (e.clientX - st.px) / st.W; const dy = (e.clientY - st.py) / st.H;
      if (!resize) onChange({ x: clamp(st.s.x + dx, 0, 1 - Math.min(st.s.w, 1)), y: clamp(st.s.y + dy, 0, 1 - Math.min(st.s.h, 1)) });
      else if (lock) { const w = clamp(st.s.w + dx, 0.04, 1 - st.s.x); const h = w * (st.s.h / st.s.w); if (st.s.y + h <= 1) onChange({ w, h }); }
      else onChange({ w: clamp(st.s.w + dx, 0.01, 1 - st.s.x), h: clamp(st.s.h + dy, 0.005, 1 - st.s.y) });
    },
    onPointerUp: () => { start.current = null; }, onPointerCancel: () => { start.current = null; }
  };
}

/** Tanda tangan atau kotak putih: geser, ubah ukuran dari pojok kanan-bawah (tanda tangan: rasio tetap), hapus. */
function Placed({ s, lock, onChange, onRemove, children }: { s: Item; lock: boolean; onChange: (p: Partial<Item>) => void; onRemove: () => void; children: React.ReactNode }) {
  const move = useDrag(s, onChange, false); const size = useDrag(s, onChange, true, lock);
  return (
    <div className="absolute touch-none outline outline-1 outline-dashed outline-navy-500/70 hover:outline-navy-600"
      style={{ left: `${s.x * 100}%`, top: `${s.y * 100}%`, width: `${s.w * 100}%`, height: `${s.h * 100}%` }}
      onClick={(e) => e.stopPropagation()} {...move}>
      {children}
      <button type="button" aria-label="Hapus isian" onPointerDown={(e) => e.stopPropagation()} onClick={onRemove}
        className="absolute right-full top-0 mr-1 grid h-5 w-5 place-items-center rounded-full bg-red-600 text-white shadow"><X size={12} /></button>
      <span aria-label="Ubah ukuran" {...size} className="absolute -bottom-2 -right-2 h-5 w-5 cursor-nwse-resize touch-none rounded-sm border-2 border-white bg-navy-600 shadow" />
    </div>
  );
}
