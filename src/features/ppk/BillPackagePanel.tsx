import { useEffect, useState } from 'react';
import { CheckCircle2, ChevronLeft, ChevronRight, FileText, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { pageRanges, type BillPackageResult, type PackageCheck } from '@shared/ppk/billPackage';

// pdfjs dimuat hanya saat pratinjau/AI dipakai, agar halaman Tagihan tetap ringan.
const render = async (data: string, scale: number) => (await import('@/features/importer/ReportDialog')).renderPages(data, scale);
// shortcut: gambar halaman disimpan di memori selama aplikasi terbuka; batasi ukurannya bila paket sangat besar membuat memori penuh.
const pageCache = new Map<string, Promise<string[]>>();
const pagesOf = (token: string, file: string) => {
  const key = `${token}\n${file}`;
  if (!pageCache.has(key)) {
    const p = api.ppk.bills.packagePdf(token, file).then(async ({ data }) => (await render(data, 1.3)).map((c) => c.toDataURL('image/png')));
    p.catch(() => pageCache.delete(key));
    pageCache.set(key, p);
  }
  return pageCache.get(key)!;
};

export interface PageView { file: string; page: number }

/** Pratinjau satu halaman PDF paket (dirender di aplikasi, tanpa URL file), dengan pilihan dokumen dan halaman. */
export function PackagePreview({ r, view, onView, onClose }: { r: BillPackageResult; view: PageView; onView: (v: PageView) => void; onClose?: () => void }) {
  const [img, setImg] = useState<{ key: string; pages: string[] } | null>(null);
  const [err, setErr] = useState('');
  const key = `${r.token}\n${view.file}`;
  useEffect(() => {
    let live = true; setErr('');
    pagesOf(r.token, view.file).then((pages) => { if (live) setImg({ key, pages }); }).catch((e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [r.token, view.file, key]);
  const pages = img?.key === key ? img.pages : null;
  const current = r.docs.find((d) => d.file === view.file && d.pages.includes(view.page));
  return (
    <div className="flex h-full min-h-0 flex-col rounded-lg border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center gap-2 border-b border-slate-200 p-2">
        <Select aria-label="Berkas yang ditampilkan" className="min-w-0 flex-1" value={view.file} onChange={(e) => onView({ file: e.target.value, page: 1 })}>
          {r.files.map((f) => <option key={f.name} value={f.name} disabled={!f.pages}>{f.name} · {f.pages ? `${f.pages} hal.` : 'tidak bisa dibuka'}</option>)}
        </Select>
        {onClose && <button type="button" onClick={onClose} aria-label="Tutup pratinjau" className="rounded p-1.5 hover:bg-slate-100 lg:hidden"><X size={18} /></button>}
      </div>
      <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-slate-600">
        <Button size="sm" variant="ghost" disabled={view.page <= 1} onClick={() => onView({ ...view, page: view.page - 1 })}><ChevronLeft size={14} />Sebelumnya</Button>
        <span className="truncate text-center" title={view.file}>{current ? `${current.label} · ` : ''}hal. {view.page}{pages ? ` dari ${pages.length}` : ''}</span>
        <Button size="sm" variant="ghost" disabled={!pages || view.page >= pages.length} onClick={() => onView({ ...view, page: view.page + 1 })}>Berikutnya<ChevronRight size={14} /></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-2">
        {err ? <p className="p-2 text-sm text-red-700">{err}</p>
          : pages ? (pages[view.page - 1] ? <img src={pages[view.page - 1]} alt={`Halaman ${view.page} ${view.file}`} className="w-full bg-white shadow" /> : <p className="p-2 text-sm text-slate-500">Halaman tidak ada.</p>)
          : <p className="p-2 text-sm text-slate-500">Memuat halaman…</p>}
      </div>
    </div>
  );
}

/** Perbedaan antar dokumen yang wajib dicocokkan staf (selain kelengkapan, yang tampil di kotak sendiri). */
export const packageDiffs = (r: BillPackageResult) => r.checks.filter((c) => c.status === 'beda' && c.label !== 'Dokumen belum lengkap');

/**
 * Langkah 1 "Periksa dokumen": kelengkapan, perbedaan antar dokumen (ditandai sudah dicek oleh staf),
 * halaman pindai (isi manual atau baca AI atas pilihan staf), lalu cek yang sudah sesuai diringkas.
 */
export function PackageReview({ r, onResult, show, checked, onCheck }: {
  r: BillPackageResult; onResult: (r: BillPackageResult) => void; show: (v: PageView) => void; checked: Set<string>; onCheck: (label: string) => void;
}) {
  const { toast } = useFeedback();
  const [askAi, setAskAi] = useState(false);
  const [aiBusy, setAiBusy] = useState('');
  const [docList, setDocList] = useState(false);
  const [okList, setOkList] = useState(false);
  const scannedCount = r.scanned.reduce((a, x) => a + x.pages.length, 0);
  const required = r.completeness.filter((d) => d.required);
  const missing = required.filter((d) => !d.present);
  const diffs = packageDiffs(r);
  const empty = r.checks.filter((c) => c.status === 'kosong');
  const fine = r.checks.filter((c) => c.status === 'ok' && c.label !== 'Dokumen wajib lengkap');

  const runAi = async () => {
    setAskAi(false);
    let cur = r; let done = 0;
    try {
      for (const s of r.scanned) {
        const { data } = await api.ppk.bills.packagePdf(r.token, s.file);
        const pages = await render(data, 1.6);
        for (const n of s.pages) {
          setAiBusy(`AI membaca halaman ${done + 1} dari ${scannedCount}…`);
          const c = pages[n - 1]; if (!c) continue;
          // Batas isi permintaan mode web 2 MB: turunkan kualitas bila gambar terlalu besar.
          let image = c.toDataURL('image/jpeg', 0.75);
          if (image.length > 1_800_000) image = c.toDataURL('image/jpeg', 0.45);
          cur = await api.ppk.bills.aiPage(r.token, s.file, n, image);
          done++;
        }
      }
      toast(`${done} halaman dibaca AI. Periksa isian dan hasil cek sebelum menyimpan.`, 'success');
    } catch (e) { toast(`${done ? `${done} halaman sudah dibaca. ` : ''}${errMsg(e)}`, 'error'); }
    finally { setAiBusy(''); if (done) onResult(cur); }
  };

  return (
    <div className="space-y-4 text-sm">
      <div>
        <h3 className="mb-1 font-semibold text-navy-900">Berkas yang diunggah ({r.files.length} PDF, {r.files.reduce((a, f) => a + f.pages, 0)} halaman)</h3>
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
          {r.files.map((f) => {
            const kinds = [...new Set(r.docs.filter((d) => d.file === f.name).map((d) => d.label))];
            return (
              <li key={f.name}>
                <button type="button" disabled={!f.pages} onClick={() => show({ file: f.name, page: 1 })}
                  className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-slate-50 disabled:cursor-default disabled:hover:bg-transparent">
                  <FileText size={16} className="shrink-0 text-slate-400" aria-hidden />
                  <span className="min-w-0 flex-1"><span className="block break-words font-medium">{f.name}</span>
                    <span className={cn('block text-xs', f.pages ? 'text-slate-500' : 'text-red-700')}>
                      {f.pages ? `${f.pages} halaman · ${kinds.length ? kinds.join(', ') : 'jenis dokumen tidak dikenali'}` : 'Tidak bisa dibuka (rusak atau terkunci)'}</span></span>
                  {!!f.pages && <span className="shrink-0 text-xs text-sky-700">Lihat ›</span>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <div className={cn('rounded-lg border p-3', missing.length ? 'border-red-200 bg-red-50' : 'border-green-200 bg-green-50')}>
        <div className="flex flex-wrap items-center gap-3">
          <CheckCircle2 size={22} className={missing.length ? 'text-red-600' : 'text-green-600'} aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{missing.length ? `${missing.length} dokumen wajib belum ada` : 'Dokumen lengkap'}</p>
            <p className="text-slate-600">{required.length - missing.length} dari {required.length} dokumen wajib ada{missing.length ? `. Belum ada: ${missing.map((d) => d.label + (d.maybe_scanned ? ' (cek halaman pindai)' : '')).join(', ')}` : ''}.</p>
          </div>
          <button type="button" className="text-sky-700 hover:underline" onClick={() => setDocList(!docList)} aria-expanded={docList}>{docList ? 'Sembunyikan daftar' : 'Lihat daftar'}</button>
        </div>
        {docList && (
          <ul className="mt-2 divide-y divide-slate-200 rounded-md border border-slate-200 bg-white">
            {r.completeness.filter((d) => d.required || d.present).map((d) => {
              const at = r.docs.find((x) => x.kind === d.kind && x.pages.length);
              return (
                <li key={d.kind} className="flex items-center gap-2 px-3 py-1.5">
                  <span aria-hidden className={cn('w-4 font-bold', d.present ? (d.by_name ? 'text-amber-600' : 'text-green-700') : 'text-red-700')}>{d.present ? (d.by_name ? '?' : '✓') : '✗'}</span>
                  <span className={cn('flex-1', !d.required && 'text-slate-500')}>{d.label}{!d.required && ' (tidak wajib)'}{d.present && d.by_name && ' (dari nama file)'}
                    <span className="sr-only">{d.present ? ' ada' : ' belum ada'}</span></span>
                  {at && <button type="button" className="text-xs text-sky-700 hover:underline" onClick={() => show({ file: at.file, page: at.pages[0] })}>hal. {pageRanges(at.pages)} ›</button>}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {!!r.ai_pages.length && <p className="text-violet-800">Dibaca AI (cek ulang angkanya): {r.ai_pages.map((x) => `${x.file} hal. ${pageRanges(x.pages)}`).join('; ')}.</p>}
      {!!scannedCount && (
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-amber-900">
          <p className="font-medium">{scannedCount} halaman hasil pindai tidak terbaca.</p>
          <ul className="mt-1 text-xs">
            {r.scanned.map((x) => <li key={x.file}>{x.file}: hal. {x.pages.map((n, i) => <span key={n}>{i ? ', ' : ''}
              <button type="button" className="text-sky-700 hover:underline" onClick={() => show({ file: x.file, page: n })}>{n}</button></span>)}</li>)}
          </ul>
          <p className="mt-1 text-xs">Pilih cara mengisinya: isi manual di langkah 2, atau minta AI menyalin teks halaman itu lalu aplikasi membacanya lagi.</p>
          {aiBusy ? <p className="mt-2 text-xs font-medium">{aiBusy}</p> : askAi ? (
            <div className="mt-2 rounded border border-amber-300 bg-white p-2 text-xs">
              <p>Gambar {scannedCount} halaman akan dikirim ke layanan AI yang diatur di Pengaturan. Kirim hanya bila kebijakan kantor mengizinkan dokumen ini dibaca layanan tersebut.</p>
              <div className="mt-2 flex gap-2">
                <Button size="sm" onClick={runAi}>Ya, kirim ke AI</Button>
                <Button size="sm" variant="outline" onClick={() => setAskAi(false)}>Batal</Button>
              </div>
            </div>
          ) : <Button size="sm" variant="outline" className="mt-2" onClick={() => setAskAi(true)}><Sparkles size={14} />Baca dengan AI</Button>}
        </div>
      )}

      {!!diffs.length && <div>
        <h3 className="mb-2 font-semibold text-navy-900">{diffs.length} perbedaan, cocokkan dengan dokumennya</h3>
        <div className="space-y-2">{diffs.map((c) => <Diff key={c.label} c={c} done={checked.has(c.label)} onCheck={() => onCheck(c.label)} />)}</div>
      </div>}

      {!!empty.length && <div className="rounded-lg border border-amber-200 bg-amber-50 p-3">
        <p className="font-medium text-amber-900">Tidak terbaca, periksa manual</p>
        <ul className="mt-1 space-y-0.5 text-amber-900">{empty.map((c) => <li key={c.label}><span className="font-medium">{c.label}:</span> {c.detail}</li>)}</ul>
      </div>}

      {!!fine.length && <div>
        <button type="button" className="flex w-full items-center gap-2 text-left text-green-800" onClick={() => setOkList(!okList)} aria-expanded={okList}>
          <span aria-hidden>✓</span><span className="flex-1">{fine.length} cek lain sudah sesuai</span><span className="text-sky-700">{okList ? 'Sembunyikan' : 'Lihat'}</span>
        </button>
        {okList && <ul className="mt-2 space-y-1">{fine.map((c) => <li key={c.label} className="flex gap-2"><span aria-hidden className="w-4 text-center font-bold text-green-700">✓</span>
          <span><span className="font-medium">{c.label}:</span> <span className="text-slate-600">{c.detail}</span></span></li>)}</ul>}
      </div>}
    </div>
  );
}

function Diff({ c, done, onCheck }: { c: PackageCheck; done: boolean; onCheck: () => void }) {
  return (
    <div className={cn('overflow-hidden rounded-lg border', done ? 'border-green-200' : 'border-red-200')}>
      <div className={cn('flex items-center justify-between gap-2 px-3 py-2 font-semibold', done ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800')}>
        <span>{c.label}</span>
        <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-xs font-medium text-slate-600">{done ? 'sudah dicek' : 'belum dicek'}</span>
      </div>
      <ul className="divide-y divide-slate-100">{c.detail.split('; ').map((v, i) => <li key={i} className="break-words px-3 py-1.5 tabular-nums">{v}</li>)}</ul>
      <div className="border-t border-slate-100 bg-slate-50 px-3 py-2">
        <Button size="sm" variant={done ? 'outline' : 'default'} className={done ? '' : 'bg-green-600 hover:bg-green-700'} onClick={onCheck}>
          {done ? 'Batalkan tanda sudah dicek' : '✓ Sudah dicek'}
        </Button>
      </div>
    </div>
  );
}
