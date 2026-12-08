import { useEffect, useState } from 'react';
import { Eye, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { pageRanges, type BillPackageResult, type CheckStatus } from '@shared/ppk/billPackage';

const CHECK_TONE: Record<CheckStatus, { mark: string; cls: string }> = {
  ok: { mark: '✓', cls: 'text-green-700' }, beda: { mark: '!', cls: 'text-red-700' }, kosong: { mark: '–', cls: 'text-amber-700' }
};
// pdfjs dimuat hanya saat pratinjau/AI dipakai, agar halaman Tagihan tetap ringan.
const render = async (data: string, scale: number) => (await import('@/features/importer/ReportDialog')).renderPages(data, scale);

interface View { file: string; page: number }

/** Satu halaman PDF paket, dirender di aplikasi (tanpa URL file). */
function PagePreview({ token, view, onClose }: { token: string; view: View; onClose: () => void }) {
  const [img, setImg] = useState<{ key: string; src: string; pages: number } | null>(null);
  const [err, setErr] = useState('');
  const key = `${view.file}#${view.page}`;
  useEffect(() => {
    let live = true; setErr('');
    api.ppk.bills.packagePdf(token, view.file).then(async ({ data }) => {
      const pages = await render(data, 1.3);
      const c = pages[view.page - 1];
      if (live) setImg(c ? { key, src: c.toDataURL('image/png'), pages: pages.length } : null);
    }).catch((e) => { if (live) setErr(errMsg(e)); });
    return () => { live = false; };
  }, [token, view.file, view.page, key]);
  return (
    <div className="rounded-md border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-200 px-2 py-1 text-xs">
        <span className="truncate font-medium" title={view.file}>{view.file} · hal. {view.page}{img?.key === key ? ` dari ${img.pages}` : ''}</span>
        <button type="button" onClick={onClose} aria-label="Tutup pratinjau" className="rounded p-1 hover:bg-slate-100"><X size={14} /></button>
      </div>
      <div className="max-h-[70vh] overflow-auto p-1">
        {err ? <p className="p-2 text-sm text-red-700">{err}</p>
          : img?.key === key ? <img src={img.src} alt={`Halaman ${view.page} ${view.file}`} className="w-full" />
          : <p className="p-2 text-sm text-slate-500">Memuat halaman…</p>}
      </div>
    </div>
  );
}

/**
 * Hasil baca paket: kelengkapan, asal isian (bisa dilihat halamannya), halaman pindai (isi manual atau baca AI atas pilihan staf), cek silang.
 * Semua isian tetap wajib diperiksa staf.
 */
export function PackageReport({ r, onResult }: { r: BillPackageResult; onResult: (r: BillPackageResult) => void }) {
  const { toast } = useFeedback();
  const [view, setView] = useState<View | null>(null);
  const [askAi, setAskAi] = useState(false);
  const [aiBusy, setAiBusy] = useState('');
  const scannedCount = r.scanned.reduce((a, x) => a + x.pages.length, 0);
  const show = (file: string, page: number) => setView({ file, page });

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
    <div className={cn('mt-3 gap-4 text-sm', view && 'grid lg:grid-cols-2')}>
      <div className="space-y-2">
        <p className="font-medium text-amber-800">Perlu verifikasi: isian terbaca otomatis dari teks dokumen.</p>
        <div>
          <p className="font-medium text-slate-700">Kelengkapan dokumen</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {r.completeness.filter((d) => d.required || d.present).map((d) => {
              const at = r.docs.filter((x) => x.kind === d.kind).map((x) => `${x.file}, hal. ${x.pages.join(', ')}`).join('; ');
              // Kuning: dikenali dari nama file saja, atau belum terbaca tapi mungkin ada di halaman hasil pindai.
              const unsure = d.present ? d.by_name : d.maybe_scanned;
              return (
                <li key={d.kind} title={at || undefined} className={cn('rounded-full border px-2 py-0.5 text-xs',
                  unsure ? 'border-amber-200 bg-amber-50 text-amber-800'
                    : d.present ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800')}>
                  <span aria-hidden>{d.present ? '✓ ' : unsure ? '? ' : '✗ '}</span>{d.label}
                  <span className="sr-only">{d.present ? ' ada' : unsure ? ' belum terbaca' : ' belum ada'}</span>
                  {d.present && d.by_name && ' (dari nama file)'}{!d.present && unsure && ' (cek halaman pindai)'}{!d.required && ' (tidak wajib)'}
                </li>
              );
            })}
          </ul>
        </div>
        {!!r.sources.length && (
          <div>
            <p className="font-medium text-slate-700">Asal isian</p>
            <ul className="mt-1 space-y-0.5">
              {r.sources.map((s) => (
                <li key={s.field} className="flex flex-wrap items-center gap-x-2">
                  <span className="w-32 shrink-0 text-slate-600">{s.label}</span>
                  <span>{s.doc}, hal. {pageRanges(s.pages)}</span>
                  <button type="button" className="inline-flex items-center gap-1 text-xs text-sky-700 hover:underline" onClick={() => show(s.file, s.pages[0])}>
                    <Eye size={12} />Lihat<span className="sr-only"> halaman {s.label}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!!r.unread.length && <p className="text-red-700">Tidak bisa dibuka: {r.unread.join('; ')}.</p>}
        {!!r.ai_pages.length && <p className="text-violet-800">Dibaca AI (cek ulang angkanya): {r.ai_pages.map((x) => `${x.file} hal. ${pageRanges(x.pages)}`).join('; ')}.</p>}
        {!!scannedCount && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-900">
            <p className="font-medium">{scannedCount} halaman hasil pindai tidak terbaca.</p>
            <ul className="mt-1 text-xs">
              {r.scanned.map((x) => <li key={x.file}>{x.file}: hal. {x.pages.map((n, i) => <span key={n}>{i ? ', ' : ''}
                <button type="button" className="text-sky-700 hover:underline" onClick={() => show(x.file, n)}>{n}</button></span>)}</li>)}
            </ul>
            <p className="mt-1 text-xs">Pilih cara mengisinya: isi manual di formulir di bawah, atau minta AI menyalin teks halaman itu lalu aplikasi membacanya lagi.</p>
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
        <ul className="space-y-1">
          {r.checks.map((c, i) => (
            <li key={i} className="flex gap-2">
              <span aria-hidden className={cn('w-4 shrink-0 text-center font-bold', CHECK_TONE[c.status].cls)}>{CHECK_TONE[c.status].mark}</span>
              <span><span className={cn('font-medium', c.status === 'beda' && 'text-red-700')}>{c.label}</span>
                <span className="sr-only"> ({c.status === 'ok' ? 'sesuai' : c.status === 'beda' ? 'perlu dicek' : 'tidak ada data'})</span>: <span className="text-slate-600">{c.detail}</span></span>
            </li>
          ))}
        </ul>
      </div>
      {view && <PagePreview token={r.token} view={view} onClose={() => setView(null)} />}
    </div>
  );
}
