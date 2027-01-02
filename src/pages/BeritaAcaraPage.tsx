/** Berita Acara: daftar + ruang kerja (isian kiri, pratinjau PDF kanan). Dibuat dari template DOCX berkop KOMDIGI/BAKTI; alur sama dengan Surat Undangan. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, Check, Copy, Download, FileSpreadsheet, FileText, MessageCircle, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Badge, Card, Empty, PageHeader, STATUS_LABEL, STATUS_TONE } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { OtherYears, YearSelect, useYear, yearNow } from '@/features/year/useYear';
import { splitYear } from '@shared/yearFilter';
import { useAsync, useDebounced } from '@/hooks/useAsync';
import { useSettings } from '@/hooks/useSettings';
import { useActor } from '@/features/numbering/NumberingContext';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { cn } from '@/lib/utils';
import { api, isWeb } from '@/services/api';
import { DraftBanner, useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import { renderPages } from '@/features/importer/ReportDialog';
import { jakartaToday, formatDateID } from '@shared/date';
import { sameForm } from '@shared/invitation';
import {
  KATEGORI_LABEL, context, daysInMonth, emptyBa, fillText, hargaPerHariTeks, pembayaran, periodeDari, periodeLabel, ppkCell, rupiah, totalTabel, skBedaTahun, validateBa, withKategori, emptyRujukan, type Rujukan,
  type BaDetail, type BaForm, type BaKategori, type SlaRow, type SlaTabel, type TtdCell
} from '@shared/beritaAcara';
import { terapkanExcel, terapkanUndangan, type Pesan, type UndanganBa } from '@shared/baOtomatis';
import { formatWaPhone, normalizeWaPhone, waLink } from '@shared/whatsapp';

export default function BeritaAcaraPage() {
  const { id } = useParams();
  return id ? <Workspace key={id} id={id === 'baru' ? null : id} /> : <BaList />;
}

function BaList() {
  const list = useAsync(() => api.beritaAcara.list(), []);
  const [year, setYear] = useYear();
  const { shown, others } = splitYear(list.data ?? [], year, (r) => r.tanggal, (r) => !!r.menunggu);
  return (
    <Page>
      <PageHeader title="Berita Acara" subtitle="Berita acara berkop KOMDIGI/BAKTI: BA Verifikasi Rutin dan Retro, tabel SLA, dan kolom tanda tangan."
        actions={<><YearSelect value={year} onChange={(y) => y && setYear(y)} /><Button asChild><Link to="/berita-acara/baru"><Plus size={16} />Buat Berita Acara</Link></Button></>} />
      {list.error && <Empty>{list.error}</Empty>}
      {list.data && !shown.length && <Empty>Belum ada berita acara tahun {year}. Klik "Buat Berita Acara".</Empty>}
      {!!shown.length && (
        <Card className="overflow-auto">
          <table className="w-full text-sm max-sm:!min-w-0">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>
              <th className="px-3 py-2 text-left">Berita acara</th><th className="hidden px-3 py-2 text-left sm:table-cell">Tanggal</th>
              <th className="hidden px-3 py-2 text-left sm:table-cell">Nomor</th><th className="px-3 py-2 text-left">Status</th>
            </tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2"><Link className="font-medium text-navy-800 hover:underline" to={`/berita-acara/${r.id}`}>{r.judul}</Link>
                  {r.menunggu && <Badge tone="amber" className="ml-2">Menunggu persetujuan Anda</Badge>}
                  <div className="mt-0.5 text-xs text-slate-500">{KATEGORI_LABEL[r.kategori]}{r.hub && ` · ${r.hub}`}<span className="sm:hidden"> · {r.tanggal ? formatDateID(r.tanggal) : '-'} · <span className="font-mono">{r.letter_number || 'belum bernomor'}</span></span></div></td>
                <td className="hidden px-3 py-2 sm:table-cell">{r.tanggal ? formatDateID(r.tanggal) : '-'}</td>
                <td className="hidden px-3 py-2 font-mono text-xs sm:table-cell">{r.letter_number || <span className="text-slate-400">belum bernomor</span>}</td>
                <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></td>
              </tr>))}
            </tbody>
          </table>
        </Card>
      )}
      <OtherYears others={others} label="berita acara" onPick={setYear} />
    </Page>
  );
}

const move = <T,>(xs: T[], i: number, d: number): T[] => {
  const j = i + d; if (j < 0 || j >= xs.length) return xs;
  const out = [...xs]; [out[i], out[j]] = [out[j], out[i]]; return out;
};
const lines = (s: string) => s.split('\n');
const emptyRow = (): SlaRow => ({ link: '', kapasitas: '', harga: 0, slm: '99,50', tercatat: '100', final: '100', ap: '100' });

/** Teks baku dibaca sebagai kalimat jadi (penanda sudah terisi); "Ubah teks" membuka teks mentah untuk disunting. */
function TextBlock({ label, value, onChange, ctx, list, hint }: { label: string; value: string[]; onChange: (v: string[]) => void; ctx: Record<string, string>; list?: boolean; hint?: string }) {
  const [edit, setEdit] = useState(false);
  const view = Object.fromEntries(Object.entries(ctx).map(([k, v]) => [k, v || `⟨${k.replace(/_/g, ' ')} belum diisi⟩`]));
  // Bagian yang belum terisi (penanda kosong atau …) disorot agar mudah dicari.
  const show = (s: string) => fillText(s, view).replace(/\*\*|\*/g, '').split(/(⟨[^⟩]*⟩|…)/).map((p, i) =>
    i % 2 ? <mark key={i} className="rounded bg-amber-100 px-0.5 text-amber-800">{p === '…' ? '… (lengkapi)' : p.slice(1, -1)}</mark> : p);
  const items = value.filter((x) => x.trim());
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-slate-700">{label}</span>
        <Button type="button" size="sm" variant="ghost" onClick={() => setEdit(!edit)}>{edit ? 'Selesai' : 'Ubah teks'}</Button>
      </div>
      {edit
        ? <Field label="" hint={hint ?? (list ? 'Satu butir per baris. Penanda dalam {kurung kurawal} terisi otomatis; **teks** = tebal, *teks* = miring.' : 'Penanda dalam {kurung kurawal} terisi otomatis; **teks** = tebal, *teks* = miring.')}>
            <Textarea rows={Math.max(3, value.length + 2)} value={value.join('\n')} onChange={(e) => onChange(lines(e.target.value))} /></Field>
        : list
          ? <ol className="list-decimal space-y-1 rounded-md border border-slate-200 bg-slate-50 py-2 pl-8 pr-3 text-sm text-slate-700">{items.map((x, i) => <li key={i}>{show(x)}</li>)}</ol>
          : <div className="space-y-1 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-700">{items.map((x, i) => <p key={i}>{show(x)}</p>)}</div>}
    </div>
  );
}

function Workspace({ id }: { id: string | null }) {
  const nav = useNavigate();
  const { settings } = useSettings();
  const { actor, isAdmin } = useActor();
  const { toast } = useFeedback();
  const [detail, setDetail] = useState<BaDetail | null>(null);
  const [f, setF] = useState<BaForm | null>(null);
  const [numberId, setNumberId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState<HTMLCanvasElement[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pdfErr, setPdfErr] = useState('');
  const [reason, setReason] = useState('');
  const [tab, setTab] = useState<'A' | 'B' | 'C' | 'D'>('A');
  const latest = useRef(f); latest.current = f; // isian terbaru saat berkas selesai dibaca
  const [reading, setReading] = useState<'excel' | 'undangan' | null>(null);
  const [undangan, setUndangan] = useState<UndanganBa | null>(null);
  const [pesan, setPesan] = useState<{ excel: Pesan[]; undangan: Pesan[] }>({ excel: [], undangan: [] });

  useEffect(() => {
    if (id) api.beritaAcara.get(id).then((d) => { setDetail(d); setF(d.form); setNumberId(d.number?.id ?? null); }).catch((e) => toast(errMsg(e), 'error'));
    else setF(emptyBa({ tanggal: jakartaToday(), ppk_nama: settings.official_name || undefined }));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const registers = useAsync(() => api.numbering.registers(), []);
  const regId = registers.data?.find((r) => r.code === 'BERITA_ACARA')?.id;
  const available = useAsync(() => (regId ? api.numbering.available({ register_id: regId, limit: 500, include_manual: true, date_from: `${yearNow() - 1}-01-01` }).then((r) => r.reverse()) : Promise.resolve([])), [regId]);
  const others = useAsync(() => api.beritaAcara.list(), []);
  const vendors = useAsync(() => api.ppk.vendors.list({ status: 'aktif' }).catch(() => []), []);

  const docId = detail?.document.id ?? null;
  // Pratinjau mengikuti isian yang sedang diketik (jeda 1,5 detik); satu konversi LibreOffice sekaligus, permintaan terbaru menggantikan yang menunggu.
  const want = useRef<[BaForm, string | null, string | null] | null>(null);
  const running = useRef(false);
  const [previewing, setPreviewing] = useState(false);
  const loadPreview = async (form = f, target = docId, num = numberId) => {
    if (!form) return;
    want.current = [form, target, num];
    if (running.current) return;
    running.current = true; setPreviewing(true);
    try {
      while (want.current) {
        const [ff, t, n]: [BaForm, string | null, string | null] = want.current;
        try {
          const pg = await renderPages(await api.beritaAcara.preview(t, ff, n), 1.3);
          if (want.current?.[0] === ff) { setPages(pg); setPdfErr(''); }
        } catch (e) { if (want.current?.[0] === ff) setPdfErr(errMsg(e)); }
        if (want.current?.[0] === ff) want.current = null;
      }
    } finally { running.current = false; setPreviewing(false); }
  };
  const draftKey = useDebounced(f ? JSON.stringify([f, numberId]) : '', 1500);
  useEffect(() => { if (draftKey) void loadPreview(); }, [draftKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { box.current?.replaceChildren(...(pages ?? []).map((c) => Object.assign(c, { className: 'mb-3 h-auto w-full border border-slate-200 bg-white shadow-sm' }))); }, [pages]);

  const errors = useMemo(() => (f ? validateBa(f) : []), [f]);
  const unsaved = !!f && (!sameForm(f, detail?.form) || numberId !== (detail?.number?.id ?? null));
  const draft = useUnsavedDraft(actor ? `draf:ba:${id ?? 'baru'}:${actor.id}` : null, f && { f, numberId }, unsaved);
  if (!f) return <Page><Empty>Memuat…</Empty></Page>;
  const status = detail?.document.status ?? 'draft';
  const locked = status === 'final';
  const set = (p: Partial<BaForm>) => setF({ ...f, ...p });
  const dirty = unsaved;
  const current = detail?.number;
  const numberChoices = [...(current && current.status !== 'available' ? [current] : []), ...(available.data ?? []).filter((n) => n.id !== current?.id)];
  const ctx = context(f); const beda = skBedaTahun(f);
  const rj = { ...emptyRujukan(), ...f.rujukan };
  const setRj = (p: Partial<Rujukan>) => set({ rujukan: { ...rj, ...p } });

  const run = async (fn: () => Promise<BaDetail>, msg: string) => {
    setBusy(true);
    try {
      const d = await fn();
      if (sameForm(d.form, f)) draft.clear(); // isian sudah tersimpan di server
      setDetail(d); setF(d.form); setNumberId(d.number?.id ?? null);
      toast(msg, 'success');
      if (!id || d.document.id !== id) nav(`/berita-acara/${d.document.id}`, { replace: !id });
      else void loadPreview(d.form, d.document.id, d.number?.id ?? null);
      available.reload();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const save = () => run(() => api.beritaAcara.save(docId, f, numberId), 'Berita acara disimpan.');
  const setStatus = async (s: 'draft' | 'review') => {
    if (s === 'review' && dirty) { toast('Simpan perubahan dulu sebelum diajukan.', 'error'); return; }
    await run(() => api.beritaAcara.setStatus(docId!, s, reason), s === 'review' ? 'Diajukan ke PPK.' : 'Berita acara kembali menjadi draf; persetujuan yang ada gugur.');
    setReason('');
  };
  const exportFile = async (kind: 'docx' | 'pdf') => {
    if (dirty) { toast('Simpan perubahan dulu agar berkas yang diunduh sesuai isian.', 'error'); return; }
    try { const r = kind === 'docx' ? await api.importer.exportDocx(docId!) : await api.importer.exportPdf(docId!); if (!r.canceled) toast(`Tersimpan: ${r.path}`, 'success'); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const changeKategori = (k: BaKategori) => {
    if (k === f.kategori) return;
    set(withKategori(f, k));
    toast('Teks baku diganti sesuai kategori. Periksa lagi Dasar Kegiatan dan isian bertanda …', 'success');
  };
  // Susunan kolom tanda tangan disalin dari BA lain (mis. BA bulan lalu penyedia yang sama).
  const copyTtd = async (otherId: string) => {
    if (!otherId) return;
    try { const d = await api.beritaAcara.get(otherId); set({ ttd: d.form.ttd }); toast('Kolom tanda tangan disalin.', 'success'); } catch (e) { toast(errMsg(e), 'error'); }
  };

  // ---- tabel SLA ----
  const setSla = (sla: SlaTabel[]) => set({ sla });
  const upTable = (i: number, p: Partial<SlaTabel>) => setSla(f.sla.map((t, k) => (k === i ? { ...t, ...p } : t)));
  // ---- isi otomatis dari berkas: hasil baca mengisi formulir, staf memeriksa lalu menyimpan ----
  const importExcel = async () => {
    setReading('excel');
    try {
      const x = await api.beritaAcara.importExcel();
      if (!x) return;
      const a = terapkanExcel(latest.current!, x);
      // Undangan yang sudah dibaca lebih dulu: pilih surat penyedia setelah IP-HUB diketahui.
      const b = undangan && a.form.lampiran ? terapkanUndangan(a.form, undangan) : null;
      setPesan((p) => ({ excel: a.pesan, undangan: b ? b.pesan : p.undangan }));
      setF(b?.form ?? a.form);
      toast('Excel SLA dibaca. Periksa hasilnya sebelum menyimpan.', 'success');
    } catch (e) { toast(errMsg(e), 'error'); } finally { setReading(null); }
  };
  const importUndangan = async () => {
    setReading('undangan');
    try {
      const u = await api.beritaAcara.readUndangan();
      if (!u) return;
      setUndangan(u);
      const r = terapkanUndangan(latest.current!, u);
      setPesan((p) => ({ ...p, undangan: r.pesan }));
      setF(r.form);
      toast('Surat undangan dibaca. Periksa hasilnya sebelum menyimpan.', 'success');
    } catch (e) { toast(errMsg(e), 'error'); } finally { setReading(null); }
  };
  const setTtd = (ttd: TtdCell[]) => set({ ttd });

  const tabs = [['A', 'A. Identitas'], ['B', 'B. Isi'], ['C', `C. Tabel SLA (${f.sla.length})`], ['D', 'D. Tanda Tangan']] as const;

  return (
    <Page>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Button variant="ghost" size="icon" onClick={() => nav('/berita-acara')} aria-label="Kembali"><ArrowLeft size={18} /></Button>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">{f.penyedia_singkat ? `BA ${f.layanan} ${f.penyedia_singkat} ${ctx.periode}` : 'Berita acara baru'}</h1>
            <p className="text-sm text-slate-500"><Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>{' '}
              {current ? <>nomor <span className="font-mono">{current.number_text}</span></> : 'belum bernomor'}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && <Button onClick={save} disabled={busy || errors.length > 0}>Simpan</Button>}
          {docId && status === 'draft' && <Button variant="outline" disabled={busy} onClick={() => setStatus('review')}>Ajukan ke PPK</Button>}
          {docId && <Button variant="outline" disabled={busy} onClick={() => run(() => api.beritaAcara.duplicate(docId), 'Salinan dibuat (tanpa nomor).')}><Copy size={16} />Duplikat</Button>}
        </div>
      </div>

      {draft.saved && !locked && <DraftBanner at={draft.saved.at} onRestore={() => { const v = draft.restore(); if (v) { setF(v.f); setNumberId(v.numberId); } }} onDiscard={draft.discard} />}

      {locked && (
        <Card className="mb-4 flex flex-wrap items-end gap-3 border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="flex-1 text-amber-900">Berita acara Final terkunci. {isAdmin ? 'Administrator dapat membukanya kembali sebagai draf dengan alasan.' : 'Perubahan hanya melalui administrator.'} Pembatalan dicatat di riwayat; nomor tetap tercatat.</p>
          <Input className="max-w-xs" placeholder="Alasan" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Alasan" />
          {isAdmin && <Button variant="outline" size="sm" disabled={busy || !reason.trim()} onClick={() => setStatus('draft')}>Buka kembali</Button>}
          <Button variant="outline" size="sm" disabled={busy || !reason.trim()} onClick={() => run(() => api.beritaAcara.cancel(docId!, reason), 'Pembatalan dicatat di riwayat.').then(() => setReason(''))}>Catat pembatalan</Button>
        </Card>
      )}

      {detail && status !== 'draft' && <ApprovePanel d={detail} busy={busy} run={run} reason={reason} setReason={setReason} />}

      <div className="grid gap-4 xl:grid-cols-2">
        <fieldset disabled={locked} className="min-w-0 space-y-4">
          {!locked && <Card className="space-y-3 p-4">
            <div><h2 className="text-sm font-semibold text-slate-900">Isi otomatis dari berkas</h2>
              <p className="text-xs text-slate-500">Excel SLA mengisi tabel SLA dan lampiran. Undangan mengisi surat rujukan dan tanggal verifikasi. Setelah itu tinggal periksa, pilih nomor, lalu simpan.</p></div>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" disabled={!!reading} onClick={importExcel}><FileSpreadsheet size={16} />{reading === 'excel' ? 'Membaca Excel…' : 'Unggah Excel SLA'}</Button>
              <Button type="button" variant="outline" disabled={!!reading} onClick={importUndangan}><FileText size={16} />{reading === 'undangan' ? 'Membaca undangan…' : 'Unggah surat undangan'}</Button>
            </div>
            {pesan.excel.length + pesan.undangan.length > 0 && <ul className="space-y-1 text-sm" role="status">
              {[...pesan.excel, ...pesan.undangan].sort((a, b) => Number(a.jenis === 'perlu') - Number(b.jenis === 'perlu')).map((p, i) => (
                <li key={i} className={cn('flex gap-2', p.jenis === 'perlu' ? 'text-amber-800' : 'text-slate-700')}>
                  {p.jenis === 'perlu' ? <span className="mt-0.5 shrink-0 self-start rounded bg-amber-100 px-1.5 text-xs font-medium leading-5">Periksa</span> : <Check size={16} className="mt-0.5 shrink-0 text-emerald-700" aria-hidden />}
                  <span>{p.teks}</span></li>))}
            </ul>}
          </Card>}
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap">{tabs.map(([k, l]) => (
            <Button key={k} size="sm" className="shrink-0" variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>{l}</Button>))}
          </div>

          {tab === 'A' && <Card className="grid gap-3 p-4 sm:grid-cols-2">
            <Field label="Kategori" className="sm:col-span-2" hint="Mengganti kategori mengganti teks baku (pembuka, dasar, objek, pembahasan, hasil).">
              <Select value={f.kategori} onChange={(e) => changeKategori(e.target.value as BaKategori)}>
                {(Object.keys(KATEGORI_LABEL) as BaKategori[]).map((k) => <option key={k} value={k}>{KATEGORI_LABEL[k]}</option>)}
              </Select></Field>
            <Field label="Nomor (Nomor Surat · Berita Acara)" className="sm:col-span-2"
              hint="Nomor Tersedia di register Berita Acara (atau nomor yang dicatat manual). Nomor disiapkan di menu Nomor Surat. Boleh dikosongkan untuk draf.">
              <div className="flex gap-2">
                <Select value={numberId ?? ''} onChange={(e) => setNumberId(e.target.value || null)} disabled={current?.status === 'issued' && current.source !== 'manual'}>
                  <option value="">— belum dipilih —</option>
                  {[...new Set(numberChoices.map((n) => n.number_date.slice(0, 4)))].map((y) => <optgroup key={y} label={`Tahun ${y}`}>{numberChoices.filter((n) => n.number_date.startsWith(y)).map((n) => <option key={n.id} value={n.id}>{n.number_text} · {formatDateID(n.number_date)}{n.status === 'issued' && n.id !== current?.id ? ' (dicatat manual)' : ''}{n.id === current?.id ? ' (dipakai BA ini)' : ''}</option>)}</optgroup>)}
                </Select>
                <Button type="button" variant="outline" size="icon" title="Muat ulang daftar nomor" aria-label="Muat ulang daftar nomor" onClick={available.reload}><RefreshCw size={14} /></Button>
              </div>
            </Field>
            <Field label="Tanggal verifikasi" required hint={ctx.hari ? `${ctx.hari}, tanggal ${ctx.tgl} bulan ${ctx.bulan} tahun ${ctx.tahun} (${ctx.tanggal})` : undefined}>
              <Input type="date" value={f.tanggal} onChange={(e) => set({ tanggal: e.target.value })} /></Field>
            <Field label="Cara/tempat rapat"><Input value={f.media} onChange={(e) => set({ media: e.target.value })} placeholder="secara virtual via Zoom Meeting" /></Field>
            <Field label="Layanan" required><Input list="ba-layanan" value={f.layanan} onChange={(e) => set({ layanan: e.target.value })} />
              <datalist id="ba-layanan"><option value="IP Transit" /><option value="IP HUB" /></datalist></Field>
            <Field label="Program"><Input value={f.program} onChange={(e) => set({ program: e.target.value })} /></Field>
            <Field label="Lokasi" required className="sm:col-span-2"><Input value={f.lokasi} onChange={(e) => set({ lokasi: e.target.value })} placeholder="Ambon, Timika, dan Manokwari" /></Field>
            <Field label="Penyedia (nama lengkap)" required>
              <Input list="ba-vendors" value={f.penyedia} onChange={(e) => set({ penyedia: e.target.value })} placeholder="PT Telkom Indonesia (Persero) Tbk" />
              <datalist id="ba-vendors">{(vendors.data ?? []).map((v) => <option key={v.id} value={v.name} />)}</datalist></Field>
            <Field label="Singkatan penyedia" required hint="Dipakai di kalimat dan kolom PENYEDIA tabel SLA."><Input value={f.penyedia_singkat} onChange={(e) => set({ penyedia_singkat: e.target.value })} placeholder="Telkom" /></Field>
            <Field label="Periode" hint={`Kosongkan untuk mengikuti bulan tabel SLA (${periodeDari(f.sla) || 'belum ada tabel'}).`}><Input value={f.periode} onChange={(e) => set({ periode: e.target.value })} placeholder={periodeDari(f.sla)} /></Field>
            {f.kategori === 'verifikasi_rutin' && <Field label="Surat Pesanan / kontrak" required className="sm:col-span-2" hint="Disambung setelah kata &quot;sesuai Surat Pesanan&quot;.">
              <Textarea rows={2} value={f.surat_pesanan} onChange={(e) => set({ surat_pesanan: e.target.value })} placeholder="Pekerjaan Sewa Layanan IP Transit Untuk Mendukung Layanan SATRIA 1 dengan nomor 0302/PKS/…" /></Field>}
          </Card>}

          {tab === 'B' && <div className="space-y-3">
            <Card className="grid gap-3 p-4 sm:grid-cols-2">
              <div className="sm:col-span-2"><h3 className="text-sm font-semibold text-slate-900">Surat rujukan</h3>
                <p className="text-xs text-slate-500">Dipakai di bagian I. Dasar. Isi sesuai surat aslinya.</p></div>
              {([['surat', `Surat dari ${f.penyedia_singkat || 'penyedia'}`], ['undangan', 'Undangan rapat verifikasi dari BAKTI']] as const).map(([p, judul]) => <div key={p} className="contents">
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 sm:col-span-2">{judul}</p>
                <Field label="Nomor surat" required><Input value={rj[`${p}_nomor`]} onChange={(e) => setRj({ [`${p}_nomor`]: e.target.value })} /></Field>
                <Field label="Tanggal surat" required><Input type="date" value={rj[`${p}_tanggal`]} onChange={(e) => setRj({ [`${p}_tanggal`]: e.target.value })} /></Field>
                <Field label="Perihal" required className="sm:col-span-2"><Input value={rj[`${p}_perihal`]} onChange={(e) => setRj({ [`${p}_perihal`]: e.target.value })} /></Field>
              </div>)}
            </Card>
            <Card className="space-y-4 p-4">
              <div><h3 className="text-sm font-semibold text-slate-900">Isi Berita Acara</h3>
                <p className="text-xs text-slate-500">Teks baku sesuai kategori, sudah terisi dari tab A dan surat rujukan. Bagian <mark className="rounded bg-amber-100 px-0.5 text-amber-800">berwarna</mark> belum lengkap. Tekan &quot;Ubah teks&quot; hanya bila kalimatnya perlu diganti.</p></div>
              <TextBlock label="Judul" ctx={ctx} value={lines(f.judul)} onChange={(v) => set({ judul: v.join('\n') })} hint="Satu baris judul per baris." />
              <TextBlock label="Kalimat pembuka" ctx={ctx} value={[f.pembuka]} onChange={(v) => set({ pembuka: v.join(' ') })} />
              {beda && <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-sm text-amber-900">Pekerjaan tahun {beda.kerja}, tetapi bagian Dasar masih memakai Surat Keputusan KPA Tahun Anggaran {beda.sk}. Ganti nomor dan tanggalnya lewat &quot;Ubah teks&quot; bila SK {beda.kerja} sudah terbit.</p>}
              <TextBlock label="I. Dasar" ctx={ctx} list value={f.dasar} onChange={(dasar) => set({ dasar })} />
              <TextBlock label="II. Objek verifikasi" ctx={ctx} list value={f.objek} onChange={(objek) => set({ objek })} />
              <TextBlock label="III. Pembahasan" ctx={ctx} list value={f.pembahasan} onChange={(pembahasan) => set({ pembahasan })} />
              <TextBlock label="IV. Hasil verifikasi (kalimat pengantar)" ctx={ctx} value={[f.hasil_pengantar]} onChange={(v) => set({ hasil_pengantar: v.join(' ') })} />
              <TextBlock label="IV. Hasil verifikasi" ctx={ctx} list value={f.hasil} onChange={(hasil) => set({ hasil })} />
              <TextBlock label="Kalimat sebelum tabel SLA" ctx={ctx} value={[f.sla_pengantar]} onChange={(v) => set({ sla_pengantar: v.join(' ') })} />
              <TextBlock label="Penutup" ctx={ctx} value={f.penutup} onChange={(penutup) => set({ penutup })} hint="Satu paragraf per baris." />
            </Card>
          </div>}

          {tab === 'C' && <Card className="space-y-3 p-4">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" disabled={!!reading} onClick={importExcel}><FileSpreadsheet size={14} />Unggah Excel SLA</Button>
              <Button size="sm" variant="ghost" onClick={() => setSla([...f.sla, { bulan: f.tanggal.slice(0, 7), hub: f.sla[f.sla.length - 1]?.hub ?? '', penyedia: f.sla[f.sla.length - 1]?.penyedia ?? '', rows: [emptyRow()] }])}><Plus size={14} />Tambah tabel bulan</Button>
            </div>
            <p className="text-xs text-slate-500">Satu tabel per bulan (Retro beberapa bulan = beberapa tabel). Pembayaran = Harga sewa × AP, dibulatkan ke rupiah. Isi tanggal awal dan akhir bila hanya sebagian bulan: Harga sewa ÷ jumlah hari bulan itu × jumlah hari layanan × AP. Persen ditulis seperti 99,50.</p>
            {f.sla.map((t, ti) => (
              <div key={ti} className="rounded border border-slate-200 p-2">
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Input type="month" className="w-40" value={t.bulan} onChange={(e) => upTable(ti, { bulan: e.target.value })} aria-label="Bulan" />
                  {(['tgl_awal', 'tgl_akhir'] as const).map((k) => <Input key={k} className="w-20" inputMode="numeric" value={t[k] ?? ''} placeholder={k === 'tgl_awal' ? 'tgl 1' : `s/d ${daysInMonth(t.bulan)}`}
                    onChange={(e) => upTable(ti, { [k]: Number(e.target.value.replace(/\D/g, '').slice(0, 2)) || undefined })} aria-label={k === 'tgl_awal' ? 'Tanggal awal' : 'Tanggal akhir'} title="Kosongkan kedua tanggal untuk sebulan penuh" />)}
                  <Input className="w-28" value={t.hub} onChange={(e) => upTable(ti, { hub: e.target.value })} placeholder="IP-HUB, mis. H73" aria-label="IP-HUB" />
                  <Input className="w-36" value={t.penyedia ?? ''} onChange={(e) => upTable(ti, { penyedia: e.target.value })} placeholder={f.penyedia_singkat.trim().toUpperCase() || 'PENYEDIA'} aria-label="Kolom PENYEDIA" title="Isi kolom PENYEDIA di tabel. Kosongkan untuk memakai singkatan penyedia dari tab A." />
                  <span className="flex-1 text-sm font-semibold text-slate-700">{periodeLabel(t)} · Total Rp{rupiah(totalTabel(t))}</span>
                  <Button variant="ghost" size="icon" onClick={() => setSla(move(f.sla, ti, -1))} aria-label="Naik"><ArrowUp size={14} /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setSla(move(f.sla, ti, 1))} aria-label="Turun"><ArrowDown size={14} /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setSla(f.sla.filter((_, k) => k !== ti))} aria-label="Hapus tabel"><Trash2 size={14} /></Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[56rem] border-collapse text-xs">
                    <thead><tr className="bg-slate-100">{['Link / Gateway', 'Kapasitas', 'Harga sewa (Rp)', 'Per hari', 'SLM %', 'Tercatat %', 'Final %', 'AP %', 'Pembayaran', ''].map((h) => <th key={h} className="border px-1 py-1 text-left">{h}</th>)}</tr></thead>
                    <tbody>{t.rows.map((r, ri) => {
                      const up = (p: Partial<SlaRow>) => upTable(ti, { rows: t.rows.map((x, k) => (k === ri ? { ...x, ...p } : x)) });
                      return (
                        <tr key={ri}>
                          <td className="border p-0.5"><Input className="h-8" value={r.link} onChange={(e) => up({ link: e.target.value })} aria-label="Link" /></td>
                          <td className="border p-0.5"><Input className="h-8 w-20" value={r.kapasitas} onChange={(e) => up({ kapasitas: e.target.value })} aria-label="Kapasitas" /></td>
                          <td className="border p-0.5"><Input className="h-8 w-32 text-right" inputMode="numeric" value={r.harga ? rupiah(r.harga) : ''} onChange={(e) => up({ harga: Number(e.target.value.replace(/\D/g, '')) || 0 })} aria-label="Harga sewa" /></td>
                          <td className="border px-1 text-right text-slate-500">{hargaPerHariTeks(r.harga, t)}</td>
                          {(['slm', 'tercatat', 'final', 'ap'] as const).map((k) => <td key={k} className="border p-0.5"><Input className="h-8 w-[4.5rem]" value={r[k]} onChange={(e) => up({ [k]: e.target.value })} aria-label={k} /></td>)}
                          <td className="border px-1 text-right font-medium">{rupiah(pembayaran(r, t))}</td>
                          <td className="border p-0.5"><Button variant="ghost" size="icon" onClick={() => upTable(ti, { rows: t.rows.filter((_, k) => k !== ri) })} aria-label="Hapus baris"><Trash2 size={14} /></Button></td>
                        </tr>);
                    })}</tbody>
                  </table>
                </div>
                <Button size="sm" variant="ghost" onClick={() => upTable(ti, { rows: [...t.rows, emptyRow()] })}><Plus size={14} />Tambah baris</Button>
              </div>))}
            <div className="border-t border-slate-100 pt-3">
              <h3 className="text-sm font-semibold text-slate-900">Lampiran</h3>
              {f.lampiran ? <div className="mt-1 space-y-2">
                {f.lampiran.gambar && <img src={f.lampiran.gambar} alt={`Tabel SLA NMS ${f.lampiran.hub}`} className="w-full rounded border border-slate-200" />}
                <ul className="text-sm text-slate-700">{f.lampiran.gateway.map((g, i) => <li key={i}>{g.nama}: {g.chargeable.length} tiket chargeable, {g.excluded.length} tiket excluded</li>)}</ul>
                <Button size="sm" variant="ghost" onClick={() => set({ lampiran: null })}><Trash2 size={14} />Hapus lampiran</Button>
              </div> : <p className="text-xs text-slate-500">Belum ada. Unggah Excel SLA dari NMS untuk melampirkan tabel SLA, Chargeable Downtime, dan Excluded Downtime.</p>}
            </div>
          </Card>}

          {tab === 'D' && <Card className="space-y-3 p-4">
            <div className="flex flex-wrap items-center gap-2">
              <Select className="h-8 w-72 text-xs" value="" onChange={(e) => copyTtd(e.target.value)} aria-label="Salin kolom tanda tangan dari BA lain">
                <option value="">Salin kolom tanda tangan dari BA lain…</option>
                {(others.data ?? []).filter((x) => x.id !== docId).map((x) => <option key={x.id} value={x.id}>{x.judul}</option>)}
              </Select>
              <Button size="sm" variant="ghost" onClick={() => setTtd([...f.ttd, { jabatan: '', nama: '' }])}><Plus size={14} />Tambah kolom</Button>
            </div>
            <p className="text-xs text-slate-500">Tiga kolom per baris, urut kiri ke kanan: jabatan/pihak di atas, ruang tanda tangan, nama di bawah. Jabatan boleh memakai {'{penyedia}'} atau {'{singkat}'}, yang diisi otomatis dari Nama penyedia dan Singkatan di tab A Identitas. Tandai satu kolom sebagai Pejabat PPK: namanya harus sama dengan nama akun PPK yang menyetujui. Pihak lain menandatangani basah.</p>
            {f.ttd.map((c, i) => {
              const up = (p: Partial<TtdCell>) => setTtd(f.ttd.map((x, k) => (k === i ? { ...x, ...p } : x)));
              return (
                <div key={i} className="flex flex-wrap items-center gap-1 rounded border border-slate-200 p-2 sm:flex-nowrap">
                  <span className="w-6 text-xs text-slate-500">{i + 1}.</span>
                  <Input className="min-w-0 flex-1 basis-0" value={c.jabatan} onChange={(e) => up({ jabatan: e.target.value })} placeholder="Jabatan / pihak" aria-label="Jabatan" />
                  <Input className="min-w-0 flex-1 basis-0" value={c.nama} onChange={(e) => up({ nama: e.target.value })} placeholder="Nama (boleh kosong)" aria-label="Nama" />
                  <label className="flex shrink-0 items-center gap-1 text-xs"><input type="radio" name="ba-ppk" checked={!!c.ppk} onChange={() => setTtd(f.ttd.map((x, k) => ({ ...x, ppk: k === i })))} />PPK</label>
                  <Button variant="ghost" size="icon" onClick={() => setTtd(move(f.ttd, i, -1))} aria-label="Naik"><ArrowUp size={14} /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setTtd(move(f.ttd, i, 1))} aria-label="Turun"><ArrowDown size={14} /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setTtd(f.ttd.filter((_, k) => k !== i))} aria-label="Hapus kolom"><Trash2 size={14} /></Button>
                </div>);
            })}
          </Card>}

          {errors.length > 0 && !locked && (
            <Card className="border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Card>)}
        </fieldset>

        <Card className="flex min-h-[70vh] min-w-0 flex-col p-2">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="basis-full text-xs text-slate-500 sm:flex-1 sm:basis-auto">{KATEGORI_LABEL[f.kategori]}
              {dirty && <span className="ml-1 text-amber-700">· pratinjau isian belum disimpan</span>}</span>
            {previewing && <span className="text-xs text-blue-700" role="status">Memperbarui pratinjau…</span>}
            <Button size="sm" variant="ghost" disabled={previewing} onClick={() => loadPreview()}><RefreshCw size={14} className={cn(previewing && 'animate-spin')} />Perbarui</Button>
            {docId && <>
              <Button size="sm" variant="outline" onClick={() => exportFile('docx')}><Download size={14} />DOCX</Button>
              <Button size="sm" variant="outline" onClick={() => exportFile('pdf')}><Download size={14} />PDF</Button>
            </>}
          </div>
          {pdfErr && <Empty>{pdfErr}</Empty>}
          <div ref={box} aria-label="Pratinjau berita acara" aria-busy={previewing} className={cn('max-h-[80dvh] flex-1 overflow-auto bg-slate-100 p-2 transition-opacity', pdfErr && 'hidden', previewing && 'opacity-40')} />
        </Card>
      </div>
    </Page>
  );
}

const KIND_LABEL = { paraf: 'paraf', ttd: 'disetujui, tanda tangan tersimpan', ttd_basah: 'disetujui, tanda tangan basah' } as const;

/** Kirim ke PPK lewat WhatsApp dan persetujuan PPK. Server tetap memeriksa siapa boleh menyetujui. */
function ApprovePanel({ d, busy, run, reason, setReason }: { d: BaDetail; busy: boolean; run: (fn: () => Promise<BaDetail>, msg: string) => Promise<void>; reason: string; setReason: (s: string) => void }) {
  const { access } = usePpkAccess();
  const { toast } = useFeedback();
  const contacts = useAsync(() => api.undangan.ppkContacts().catch(() => []), []);
  const [phone, setPhone] = useState('');
  const [pw, setPw] = useState('');
  const id = d.document.id; const review = d.document.status === 'review';
  const isPpk = access?.role === 'ppk';
  const nama = ppkCell(d.form)?.nama.trim() || 'Pejabat PPK';
  const ppk = contacts.data?.[0];
  const ppkMessage = async () => {
    const base = isWeb() ? location.origin : (await api.web.status()).urls[0];
    if (!base) throw new Error('Nyalakan Akses dari HP / Browser (Pengaturan → Umum) agar PPK bisa membuka tautan.');
    return `Yth. ${ppk?.name ?? 'Bapak/Ibu PPK'}, mohon persetujuan Berita Acara "${d.document.title}" (${d.number?.number_text ?? 'belum bernomor'}). Buka: ${base}/#/berita-acara/${id}`;
  };
  const sendToPpk = async () => {
    const tab = window.open('', '_blank'); // dibuka sebelum await agar tidak diblokir browser
    try {
      if (!ppk) throw new Error('Belum ada akun Pejabat PPK. Administrator mengatur peran "Pejabat PPK" di Pengaturan PPK → Akun Staf.');
      const e164 = normalizeWaPhone(phone || ppk.phone || '');
      if (!e164) throw new Error(`Nomor WhatsApp ${ppk.name} belum tersimpan. Ketik nomornya di kolom "Nomor WhatsApp PPK", lalu tekan Kirim lagi.`);
      if (phone.trim() && e164 !== ppk.phone) await api.undangan.savePpkPhone(ppk.id, phone).then(() => contacts.reload()).catch((err) => toast(`Nomor tidak tersimpan: ${errMsg(err)}`, 'error'));
      const url = waLink(e164, await ppkMessage(), /Android|iPhone|iPad/i.test(navigator.userAgent) ? 'mobile' : 'web');
      if (tab) tab.location.href = url; else window.open(url, '_blank');
    } catch (e) { tab?.close(); toast(errMsg(e), 'error'); }
  };
  const copyMessage = async () => {
    try { await navigator.clipboard.writeText(await ppkMessage()); toast('Pesan disalin. Tempel di chat WhatsApp PPK.', 'success'); }
    catch (e) { toast(errMsg(e), 'error'); }
  };
  return (
    <Card className="mb-4 space-y-3 p-4 text-sm">
      <h2 className="font-semibold text-slate-900">Persetujuan PPK</h2>
      {review && <div className="rounded-lg border border-green-200 bg-green-50 p-3">
        <div className="mb-2 flex items-center gap-2 font-semibold text-green-900"><MessageCircle size={16} />Kirim ke PPK lewat WhatsApp</div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="sm:w-80">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-600">Nomor WhatsApp PPK{ppk ? ` · ${ppk.name}` : ''}</span>
            <Input className="bg-white" inputMode="tel" placeholder={ppk?.phone ? formatWaPhone(ppk.phone) : '0812-3456-7890'} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <Button className="bg-green-600 text-white hover:bg-green-700" onClick={sendToPpk}><MessageCircle size={16} />Kirim tautan ke PPK</Button>
          <Button variant="outline" className="bg-white" onClick={copyMessage}><Copy size={16} />Salin pesan</Button>
        </div>
      </div>}
      {d.signoffs.map((x) => <p key={x.kind} className="flex items-center gap-2"><Check size={14} className="text-green-700" /><span className="font-medium">{x.user_name}</span><span className="text-slate-500">{KIND_LABEL[x.kind]} {new Date(x.created_at).toLocaleString('id-ID')}</span></p>)}
      <p className="text-xs text-slate-500">{d.signoffs.length ? 'Berita acara sudah disetujui Pejabat PPK.' : `Tanda tangan ${nama} masuk ke kolom PPK setelah ia, dari akunnya sendiri, menekan "Setujui dengan tanda tangan tersimpan". Pihak lain menandatangani basah setelah dicetak.`}</p>
      {review && <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        {isPpk && <>
          <Input type="password" autoComplete="current-password" className="h-8 max-w-[14rem] text-xs" placeholder="Kata sandi akun Anda" aria-label="Kata sandi akun untuk validasi" value={pw} onChange={(e) => setPw(e.target.value)} />
          <Button size="sm" disabled={busy || !pw} onClick={() => run(() => api.beritaAcara.approve(id, 'tersimpan', pw), 'Disetujui dan ditandatangani. Nomor terbit.').finally(() => setPw(''))}>Setujui dengan tanda tangan tersimpan</Button>
          <Button size="sm" variant="outline" disabled={busy || !pw} onClick={() => run(() => api.beritaAcara.approve(id, 'basah', pw), 'Disetujui. Cetak lalu tanda tangani basah.').finally(() => setPw(''))}>Setujui, tanda tangan basah</Button>
        </>}
        <Input className="h-8 max-w-xs text-xs" placeholder="Catatan bila dikembalikan" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Catatan pengembalian" />
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api.beritaAcara.setStatus(id, 'draft', reason), 'Berita acara dikembalikan ke draf.').then(() => setReason(''))}>{isPpk ? 'Kembalikan' : 'Tarik ke draf'}</Button>
      </div>}
    </Card>
  );
}
