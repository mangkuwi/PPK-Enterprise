/** Surat Undangan keluar: daftar + ruang kerja (isian kiri, pratinjau PDF kanan). Surat dibuat dari template DOCX berkop KOMDIGI. */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowUp, CalendarPlus, Check, Copy, Download, FileSpreadsheet, MessageCircle, PenLine, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Badge, Card, Empty, PageHeader, STATUS_LABEL, STATUS_TONE } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Field, Input, Select, Switch, Textarea } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { OtherYears, YearSelect, useYear, yearNow } from '@/features/year/useYear';
import { splitYear } from '@shared/yearFilter';
import { useAsync, useDebounced } from '@/hooks/useAsync';
import { useSettings } from '@/hooks/useSettings';
import { useActor } from '@/features/numbering/NumberingContext';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { ZoomButton } from '@/features/zoom/ZoomButton';
import { cn } from '@/lib/utils';
import { DraftBanner, useUnsavedDraft } from '@/hooks/useUnsavedDraft';
import { api, isWeb } from '@/services/api';
import { SignChoice } from '@/features/signature/SignChoice';
import { renderPages } from '@/features/importer/ReportDialog';
import { jakartaToday, formatDateID } from '@shared/date';
import {
  agendaTime, dayName, emptyInvitation, icsFor, parafRows, sameForm, shortAlias, hariTanggal, outputs, tokenValues, validateInvitation, waktu,
  type UndanganDetail, type InvitationForm, type JadwalRow, type PenerimaGroup, type ParafRow, type Specimen
} from '@shared/invitation';
import { formatWaPhone, normalizeWaPhone, waLink } from '@shared/whatsapp';

export default function InvitationPage() {
  const { id } = useParams();
  return id ? <Workspace key={id} id={id === 'baru' ? null : id} /> : <InvitationList />;
}

function InvitationList() {
  const list = useAsync(() => api.undangan.list(), []);
  const [year, setYear] = useYear();
  const { shown, others } = splitYear(list.data ?? [], year, (r) => r.doc_date || r.tanggal, (r) => !!r.menunggu);
  const { isAdmin } = useActor();
  const { toast, confirm } = useFeedback();
  const clear = async () => {
    if (!(await confirm({ title: 'Hapus semua data surat undangan?', message: 'Semua surat undangan keluar (kategori Undangan) beserta versi dan daftar penerima WhatsApp-nya dihapus. Backup penuh dibuat otomatis lebih dulu. Nomor draf kembali Tersedia; nomor yang sudah terbit tetap tercatat di menu Nomor Surat. Log pengiriman WhatsApp tetap tersimpan.' }))) return;
    try { const r = await api.undangan.clearAll(); toast(`${r.documents} surat undangan dihapus. Backup: ${r.backup}`, 'success'); list.reload(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  return (
    <Page>
      <PageHeader title="Surat Undangan" subtitle="Undangan keluar berkop KOMDIGI: surat, salinan paraf, daftar undangan, dan jadwal."
        actions={<>
          <YearSelect value={year} onChange={(y) => y && setYear(y)} />
          {isAdmin && <Button variant="outline" onClick={clear}><Trash2 size={16} />Hapus data undangan lama</Button>}
          <Button asChild><Link to="/undangan/baru"><Plus size={16} />Buat Undangan</Link></Button>
        </>} />
      {list.error && <Empty>{list.error}</Empty>}
      {list.data && !shown.length && <Empty>Belum ada surat undangan tahun {year}. Klik "Buat Undangan".</Empty>}
      {!!shown.length && (
        <Card className="overflow-auto">
          <table className="w-full text-sm max-sm:!min-w-0">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr>
              <th className="px-3 py-2 text-left">Kegiatan</th><th className="hidden px-3 py-2 text-left sm:table-cell">Tanggal kegiatan</th>
              <th className="hidden px-3 py-2 text-left sm:table-cell">Nomor surat</th><th className="px-3 py-2 text-left">Status</th>
            </tr></thead>
            <tbody>{shown.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 hover:bg-slate-50">
                <td className="px-3 py-2"><Link className="font-medium text-navy-800 hover:underline" to={`/undangan/${r.id}`}>{r.judul}</Link>
                  {r.menunggu && <Badge tone="amber" className="ml-2">{r.menunggu === 'paraf' ? 'Menunggu paraf Anda' : 'Menunggu persetujuan Anda'}</Badge>}
                  <div className="mt-0.5 text-xs text-slate-500 sm:hidden">{r.tanggal ? formatDateID(r.tanggal) : '-'} · <span className="font-mono">{r.letter_number || 'belum bernomor'}</span></div></td>
                <td className="hidden px-3 py-2 sm:table-cell">{r.tanggal ? formatDateID(r.tanggal) : '-'}</td>
                <td className="hidden px-3 py-2 font-mono text-xs sm:table-cell">{r.letter_number || <span className="text-slate-400">belum bernomor</span>}</td>
                <td className="px-3 py-2"><Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge></td>
              </tr>))}
            </tbody>
          </table>
        </Card>
      )}
      <OtherYears others={others} label="surat undangan" onPick={setYear} />
    </Page>
  );
}

/** Keterangan per baris paraf: siapa membubuhkan, kapan, dan tombol untuk pemilik baris. */
function ParafStatus({ row, me, spec, detail, busy, canProxy, onParaf }: { row: ParafRow; me: string | null; spec: Specimen | null; detail: UndanganDetail | null; busy: boolean; canProxy: boolean; onParaf: (userId?: string) => void }) {
  const done = row.user_id && detail?.signoffs.find((x) => x.kind === 'paraf' && x.user_id === row.user_id);
  const mine = !!row.user_id && row.user_id === me;
  let body: React.ReactNode;
  if (!row.user_id) body = <span className="text-amber-700">Pilih nama dari daftar akun staf: semua paraf dibubuhkan secara digital.</span>;
  else if (done) body = <span className="text-green-700"><Check size={12} className="mr-1 inline" />Paraf elektronik dibubuhkan {new Date(done.created_at).toLocaleString('id-ID')}{done.by && ` oleh ${done.by} atas nama ${row.nama.trim()}`}</span>;
  // Tombol langsung muncul saat baris ditambahkan; bila isian belum disimpan, menekannya menyimpan dulu lalu membubuhkan paraf.
  else if (!mine && canProxy) body = <Button size="sm" variant="outline" disabled={busy} onClick={() => onParaf(row.user_id!)}><PenLine size={14} />Bubuhkan paraf {row.nama.trim()}</Button>;
  else if (!mine) body = <span className="text-slate-500">Paraf digital: dibubuhkan oleh {row.nama.trim() || 'pemilik akun'} dari akunnya (tombol "Bubuhkan paraf saya").</span>;
  else if (!spec) body = <span className="text-amber-700">Anda belum menyimpan gambar paraf. <Link className="underline" to="/tanda-tangan">Unggah di Paraf &amp; Tanda Tangan</Link>.</span>;
  else body = <Button size="sm" disabled={busy} onClick={() => onParaf()}><PenLine size={14} />Bubuhkan paraf saya</Button>;
  return (
    <div className="mt-1 flex items-center gap-2 text-xs">
      {mine && spec?.data_url && <img src={spec.data_url} alt="Paraf tersimpan Anda" className="h-8 w-16 shrink-0 rounded border bg-white object-contain" />}
      {body}
    </div>
  );
}

const move = <T,>(xs: T[], i: number, d: number): T[] => {
  const j = i + d; if (j < 0 || j >= xs.length) return xs;
  const out = [...xs]; [out[i], out[j]] = [out[j], out[i]]; return out;
};
const lines = (s: string) => s.split('\n');

function Workspace({ id }: { id: string | null }) {
  const nav = useNavigate();
  const { settings } = useSettings();
  const { actor, users, isAdmin } = useActor();
  const { access } = usePpkAccess();
  const canProxy = isAdmin || access?.role === 'admin';
  const { toast } = useFeedback();
  const [detail, setDetail] = useState<UndanganDetail | null>(null);
  const [f, setF] = useState<InvitationForm | null>(null);
  const [numberId, setNumberId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pages, setPages] = useState<HTMLCanvasElement[] | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const [pdfErr, setPdfErr] = useState('');
  const [reason, setReason] = useState('');
  const [tab, setTab] = useState<'A' | 'B' | 'C' | 'D'>('A');

  useEffect(() => {
    if (id) api.undangan.get(id).then((d) => { setDetail(d); setF(d.form); setNumberId(d.number?.id ?? null); }).catch((e) => toast(errMsg(e), 'error'));
    else setF(emptyInvitation({ tanggal: jakartaToday(), penanda_jabatan: settings.official_title || undefined, penanda_nama: settings.official_name, paraf: actor ? [{ nama: actor.name, jabatan: '', user_id: actor.id }] : [] }));
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const registers = useAsync(() => api.numbering.registers(), []);
  const regId = registers.data?.find((r) => r.code === 'SURAT_KELUAR')?.id;
  // Nomor terbaru dulu: daftar lama (urut naik, 100 pertama) bisa menyembunyikan nomor yang baru dibuat di Bank Nomor.
  const available = useAsync(() => (regId ? api.numbering.available({ register_id: regId, limit: 500, include_manual: true, date_from: `${yearNow() - 1}-01-01` }).then((r) => r.reverse()) : Promise.resolve([])), [regId]);
  const others = useAsync(() => api.undangan.list(), []);
  const vendors = useAsync(() => api.ppk.vendors.list({ status: 'aktif' }).catch(() => []), []);
  const sid = useAsync(() => api.sid.status().catch(() => null), []);
  const mySpec = useAsync(() => (actor ? api.tandatangan.mine().catch(() => []) : Promise.resolve([])), [actor?.id]);
  const [shortBusy, setShortBusy] = useState(false);

  const docId = detail?.document.id ?? null;
  // Pratinjau mengikuti isian yang sedang diketik (jeda 1,5 detik). Satu konversi LibreOffice sekaligus:
  // permintaan yang datang saat konversi berjalan diganti yang terbaru, lalu dijalankan setelahnya (server kecil tidak antre panjang).
  const want = useRef<[InvitationForm, string | null, string | null] | null>(null);
  const running = useRef(false);
  const [previewing, setPreviewing] = useState(false);
  const loadPreview = async (form = f, target = docId, num = numberId) => {
    if (!form) return;
    want.current = [form, target, num];
    if (running.current) return;
    running.current = true; setPreviewing(true);
    try {
      while (want.current) {
        const [ff, t, n]: [InvitationForm, string | null, string | null] = want.current;
        try {
          const pg = await renderPages(await api.undangan.preview(t, ff, n), 1.3);
          if (want.current?.[0] === ff) { setPages(pg); setPdfErr(''); }
        } catch (e) { if (want.current?.[0] === ff) setPdfErr(errMsg(e)); }
        if (want.current?.[0] === ff) want.current = null;
      }
    } finally { running.current = false; setPreviewing(false); }
  };
  const draftKey = useDebounced(f ? JSON.stringify([f, numberId]) : '', 1500);
  useEffect(() => { if (draftKey) void loadPreview(); }, [draftKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { box.current?.replaceChildren(...(pages ?? []).map((c) => Object.assign(c, { className: 'mb-3 h-auto w-full border border-slate-200 bg-white shadow-sm' }))); }, [pages]);

  const errors = useMemo(() => (f ? validateInvitation(f) : []), [f]);
  const unsaved = !!f && (!sameForm(f, detail?.form) || numberId !== (detail?.number?.id ?? null));
  const draft = useUnsavedDraft(actor ? `draf:undangan:${id ?? 'baru'}:${actor.id}` : null, f && { f, numberId }, unsaved);
  if (!f) return <Page><Empty>Memuat…</Empty></Page>;
  const status = detail?.document.status ?? 'draft';
  const locked = status === 'final';
  const set = (p: Partial<InvitationForm>) => setF({ ...f, ...p });
  const o = outputs(f);
  const v = tokenValues(f, null);
  const dirty = unsaved;
  const current = detail?.number;
  const numberChoices = [...(current && current.status !== 'available' ? [current] : []), ...(available.data ?? []).filter((n) => n.id !== current?.id)];

  const run = async (fn: () => Promise<UndanganDetail>, msg: string) => {
    setBusy(true);
    try {
      const d = await fn();
      if (sameForm(d.form, f)) draft.clear(); // isian sudah tersimpan di server
      setDetail(d); setF(d.form); setNumberId(d.number?.id ?? null);
      const warning = (d as { warning?: string | null }).warning;
      toast(warning ?? msg, warning ? 'error' : 'success');
      if (!id || d.document.id !== id) nav(`/undangan/${d.document.id}`, { replace: !id });
      else void loadPreview(d.form, d.document.id, d.number?.id ?? null);
      available.reload();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const save = () => run(() => api.undangan.save(docId, f, numberId), 'Surat undangan disimpan.');
  const setStatus = async (s: 'draft' | 'review') => {
    if (s === 'review' && dirty) { toast('Simpan perubahan dulu sebelum diajukan.', 'error'); return; }
    await run(() => api.undangan.setStatus(docId!, s, reason), s === 'review' ? 'Diajukan ke PPK. Staf di tabel paraf dapat membubuhkan paraf.' : 'Surat kembali menjadi draf; paraf yang ada gugur.');
    setReason('');
  };
  const downloadIcs = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([icsFor(f, current?.number_text ?? '')], { type: 'text/calendar' }));
    a.download = `${shortAlias(f.judul)}.ics`; document.body.append(a); a.click(); a.remove();
  };
  const exportFile = async (kind: 'docx' | 'pdf') => {
    if (dirty) { toast('Simpan perubahan dulu agar berkas yang diunduh sesuai isian.', 'error'); return; }
    try { const r = kind === 'docx' ? await api.importer.exportDocx(docId!) : await api.importer.exportPdf(docId!); if (!r.canceled) toast(`Tersimpan: ${r.path}`, 'success'); } catch (e) { toast(errMsg(e), 'error'); }
  };

  // Dengan akun s.id terhubung: dibuat otomatis lewat API. Tanpa itu: cara manual (tautan disalin, situs s.id dibuka).
  const makeShort = async () => {
    const typed = f.tautan_pendek?.trim().match(/^(?:https?:\/\/)?s\.id\/([A-Za-z0-9_-]+)$/)?.[1];
    const alias = typed ?? shortAlias(f.judul);
    if (sid.data?.enabled) {
      setShortBusy(true);
      try {
        const r = await api.sid.shorten(f.tautan.trim(), alias);
        set({ tautan_pendek: r.short_url });
        toast(r.alias_applied ? `Tautan pendek dibuat: ${r.short_url}` : `Tautan pendek dibuat: ${r.short_url}. Nama "${alias}" tidak dapat dipasang, jadi s.id memakai kode acak.`, 'success');
      } catch (e) { toast(errMsg(e), 'error'); } finally { setShortBusy(false); }
      return;
    }
    try { await navigator.clipboard.writeText(f.tautan.trim()); } catch { /* papan klip tidak tersedia: staf menyalin manual */ }
    if (!f.tautan_pendek?.trim()) set({ tautan_pendek: `s.id/${alias}` });
    window.open('https://s.id/', '_blank', 'noopener');
    toast(`Tautan Zoom disalin. Di s.id, tempel tautan lalu isi nama "${alias}". Pastikan nama itu belum dipakai orang lain. (Agar otomatis, administrator menghubungkan akun s.id di Pengaturan → s.id.)`, 'success');
  };

  // ---- penerima ----
  const setGroups = (g: PenerimaGroup[]) => set({ penerima: g });
  const importExcel = async () => {
    try { const g = await api.undangan.importExcel(); if (g) { setGroups([...f.penerima.filter((x) => x.nama.trim()), ...g]); toast(`${g.length} grup ditambahkan dari Excel.`, 'success'); } } catch (e) { toast(errMsg(e), 'error'); }
  };
  const copyFrom = async (otherId: string) => {
    if (!otherId) return;
    try { const d = await api.undangan.get(otherId); set({ penerima: d.form.penerima, judul_daftar: d.form.judul_daftar }); toast('Daftar penerima disalin.', 'success'); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const addVendor = (name: string) => {
    if (!name) return;
    const i = f.penerima.findIndex((g) => g.nama === 'Penyedia');
    setGroups(i < 0 ? [...f.penerima, { nama: 'Penyedia', butir: [name] }] : f.penerima.map((g, k) => (k === i ? { ...g, butir: [...g.butir, name] } : g)));
  };

  const tabs = [['A', 'A. Identitas'], ['B', 'B. Kegiatan'], ['C', `C. Penerima (${f.penerima.length})`], ['D', 'D. Penanda Tangan']] as const;

  return (
    <Page>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <Button variant="ghost" size="icon" onClick={() => nav('/undangan')} aria-label="Kembali"><ArrowLeft size={18} /></Button>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">{f.judul || 'Undangan baru'}</h1>
            <p className="text-sm text-slate-500"><Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>{' '}
              {current ? <>nomor <span className="font-mono">{current.number_text}</span></> : 'belum bernomor'}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked && <Button onClick={save} disabled={busy || errors.length > 0}>Simpan</Button>}
          {docId && status === 'draft' && <Button variant="outline" disabled={busy} onClick={() => setStatus('review')}>Ajukan ke PPK</Button>}
          {docId && locked && <Button variant="outline" onClick={downloadIcs}><CalendarPlus size={16} />Tambahkan ke kalender</Button>}
          {docId && <Button variant="outline" disabled={busy} onClick={() => run(() => api.undangan.duplicate(docId), 'Salinan dibuat (tanpa nomor).')}><Copy size={16} />Duplikat</Button>}
        </div>
      </div>

      {draft.saved && !locked && <DraftBanner at={draft.saved.at} onRestore={() => { const v = draft.restore(); if (v) { setF(v.f); setNumberId(v.numberId); } }} onDiscard={draft.discard} />}

      {locked && (
        <Card className="mb-4 flex flex-wrap items-end gap-3 border-amber-200 bg-amber-50 p-3 text-sm">
          <p className="flex-1 text-amber-900">Surat Final terkunci. {isAdmin ? 'Administrator dapat membukanya kembali sebagai draf dengan alasan.' : 'Perubahan hanya melalui administrator.'} Pembatalan dicatat di riwayat; nomor tetap tercatat.</p>
          <Input className="max-w-xs" placeholder="Alasan" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Alasan" />
          {isAdmin && <Button variant="outline" size="sm" disabled={busy || !reason.trim()} onClick={() => setStatus('draft')}>Buka kembali</Button>}
          <Button variant="outline" size="sm" disabled={busy || !reason.trim()} onClick={() => run(() => api.undangan.cancel(docId!, reason), 'Pembatalan dicatat di riwayat.').then(() => setReason(''))}>Catat pembatalan</Button>
        </Card>
      )}

      {detail && status !== 'draft' && <SignPanel d={detail} busy={busy} run={run} reason={reason} setReason={setReason} />}

      <div className="grid gap-4 xl:grid-cols-2">
        <fieldset disabled={locked} className="min-w-0 space-y-4">
          <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap">{tabs.map(([k, l]) => (
            <Button key={k} size="sm" className="shrink-0" variant={tab === k ? 'default' : 'outline'} onClick={() => setTab(k)}>{l}</Button>))}
          </div>

          {tab === 'A' && <Card className="grid gap-3 p-4 sm:grid-cols-2">
            <Field label="Nomor (Nomor Surat · Surat Keluar)" className="sm:col-span-2"
              hint="Muncul: nomor Tersedia di register Surat Keluar dan nomor yang dicatat manual yang belum dipakai surat lain. Tanggal surat mengikuti tanggal nomor; boleh dikosongkan untuk draf. Belum ada? Buka menu Nomor Surat, tab Surat Keluar, tekan “Siapkan nomor baru”, lalu tekan tombol muat ulang di samping.">
              <div className="flex gap-2">
                <Select value={numberId ?? ''} onChange={(e) => { const id = e.target.value || null; setNumberId(id); const n = available.data?.find((x) => x.id === id); if (n?.subject && !f.perihal.trim()) set({ perihal: n.subject }); }} disabled={current?.status === 'issued' && current.source !== 'manual'}>
                  <option value="">— belum dipilih —</option>
                  {[...new Set(numberChoices.map((n) => n.number_date.slice(0, 4)))].map((y) => <optgroup key={y} label={`Tahun ${y}`}>{numberChoices.filter((n) => n.number_date.startsWith(y)).map((n) => <option key={n.id} value={n.id}>{n.number_text} · {formatDateID(n.number_date)}{'subject' in n && n.subject ? ` · ${n.subject}` : ''}{n.status === 'issued' && n.id !== current?.id ? ' (dicatat manual)' : ''}{n.id === current?.id ? ' (dipakai surat ini)' : ''}</option>)}</optgroup>)}
                </Select>
                <Button type="button" variant="outline" size="icon" title="Muat ulang daftar nomor" aria-label="Muat ulang daftar nomor" onClick={available.reload} disabled={current?.status === 'issued' && current.source !== 'manual'}><RefreshCw size={14} /></Button>
              </div>
            </Field>
            <Field label="Tempat surat"><Input value={f.tempat_surat} onChange={(e) => set({ tempat_surat: e.target.value })} /></Field>
            <Field label="Klasifikasi"><Select value={f.klasifikasi} onChange={(e) => set({ klasifikasi: e.target.value })}>
              {['Segera', 'Biasa', 'Penting', 'Sangat Segera', 'Rahasia'].map((k) => <option key={k}>{k}</option>)}</Select></Field>
            <Field label="Perihal"><Input value={f.perihal} onChange={(e) => set({ perihal: e.target.value })} /></Field>
            <Field label="Lampiran (otomatis)"><Input value={v.LAMPIRAN} readOnly /></Field>
          </Card>}

          {tab === 'B' && <Card className="space-y-3 p-4">
            <Field label="Judul kegiatan" required hint="Untuk daftar dan judul arsip."><Input value={f.judul} onChange={(e) => set({ judul: e.target.value })} /></Field>
            <Field label="Kalimat pembuka" required><Textarea rows={3} value={f.pembuka} onChange={(e) => set({ pembuka: e.target.value })} /></Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Metode"><Select value={f.metode} onChange={(e) => set({ metode: e.target.value as InvitationForm['metode'] })}>
                <option value="luring">Luring</option><option value="daring">Daring</option><option value="hybrid">Hybrid</option></Select></Field>
              <Field label="Zona waktu"><Select value={f.zona} onChange={(e) => set({ zona: e.target.value as InvitationForm['zona'] })}>
                <option>WIB</option><option>WITA</option><option>WIT</option></Select></Field>
            </div>
            <Field label="Tempat" hint="Satu baris per baris alamat."><Textarea rows={2} value={f.lokasi} onChange={(e) => set({ lokasi: e.target.value })} /></Field>
            {f.metode !== 'luring' && <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Tautan Zoom" required hint="Tempel tautan Zoom lengkap (https://…), atau tekan Buat Zoom.">
                <div className="flex gap-1">
                  <Input value={f.tautan} onChange={(e) => set({ tautan: e.target.value })} placeholder="https://zoom.us/j/…" />
                  <ZoomButton hasLink={!!f.tautan.trim()} onCreated={(m) => set({ tautan: m.join_url })}
                    input={{ topic: f.judul, date: f.jadwal[0]?.tanggal ?? '', start_time: agendaTime(f.jadwal[0]?.mulai ?? ''), end_time: agendaTime(f.jadwal[0]?.selesai ?? '') || undefined, agenda: f.agenda.join('\n') || undefined }} />
                </div>
              </Field>
              <Field label="Tautan pendek (opsional)" hint="Bila diisi, tautan ini yang dicetak di surat.">
                <div className="flex gap-1">
                  <Input value={f.tautan_pendek ?? ''} onChange={(e) => set({ tautan_pendek: e.target.value })} placeholder={`s.id/${shortAlias(f.judul)}`} />
                  <Button variant="outline" size="sm" className="h-9 shrink-0" disabled={!f.tautan.trim() || shortBusy} onClick={makeShort}>{shortBusy ? 'Membuat…' : sid.data?.enabled ? 'Buat s.id' : 'Buat di s.id'}</Button>
                </div>
              </Field>
            </div>}
            <div>
              <div className="mb-1 flex items-center justify-between"><span className="text-xs font-semibold uppercase text-slate-600">Jadwal kegiatan ({f.jadwal.length} hari){f.lampiran_jadwal ? ' · isi tabel Lampiran II' : ''}</span>
                <Button size="sm" variant="ghost" onClick={() => set({ jadwal: [...f.jadwal, { ...f.jadwal[f.jadwal.length - 1] ?? { tanggal: jakartaToday(), mulai: '10.00', selesai: '', agenda: '' } }] })}><Plus size={14} />Tambah hari</Button></div>
              {f.jadwal.map((j, i) => {
                const up = (p: Partial<JadwalRow>) => set({ jadwal: f.jadwal.map((x, k) => (k === i ? { ...x, ...p } : x)) });
                return (
                  <div key={i} className="mb-2 flex flex-wrap items-center gap-1 rounded border border-slate-200 p-2 text-sm">
                    <Input className="w-[9.5rem]" type="date" value={j.tanggal} onChange={(e) => up({ tanggal: e.target.value })} aria-label="Tanggal" />
                    <span className="flex-1 text-slate-500 sm:w-14 sm:flex-none">{dayName(j.tanggal)}</span><span className="basis-full sm:hidden" />
                    <Input className="w-[4.5rem]" value={j.mulai} onChange={(e) => up({ mulai: e.target.value })} placeholder="10.00" aria-label="Mulai" />
                    <Input className="w-[4.5rem]" value={j.selesai} onChange={(e) => up({ selesai: e.target.value })} placeholder="Selesai" aria-label="Selesai" />
                    <span className="flex-1" /><Button variant="ghost" size="icon" disabled={f.jadwal.length < 2} onClick={() => set({ jadwal: f.jadwal.filter((_, k) => k !== i) })} aria-label="Hapus hari"><Trash2 size={14} /></Button>
                    <Input className="w-full" value={j.agenda} onChange={(e) => up({ agenda: e.target.value })} placeholder={`Agenda hari ke-${i + 1} (kolom AGENDA di Lampiran II)`} aria-label="Agenda" />
                  </div>);
              })}
              <p className="text-xs text-slate-500">Di surat: Hari/ Tanggal: <b>{hariTanggal(f.jadwal.map((j) => j.tanggal)) || '-'}</b> · Waktu: <b>{v.WAKTU || waktu('', '', f.zona)}</b></p>
            </div>
            <Field label="Agenda di surat" hint="Kosongkan untuk memakai agenda jadwal. Satu agenda per baris; lebih dari satu otomatis bernomor.">
              <Textarea rows={2} value={f.agenda.join('\n')} onChange={(e) => set({ agenda: lines(e.target.value) })} /></Field>
            <Switch checked={f.lampiran_jadwal} onChange={(x) => set({ lampiran_jadwal: x })} label="Lampiran II: tabel jadwal kegiatan" />
            {f.lampiran_jadwal && <div className="overflow-x-auto">
              <p className="mb-1 text-xs text-slate-500">Isi tabel Lampiran II diambil dari Jadwal kegiatan di atas (satu baris per hari). Tambah hari atau ubah agenda di sana.</p>
              <table className="w-full border-collapse text-xs">
                <thead><tr className="bg-slate-100">{['HARI, TANGGAL', 'WAKTU PELAKSANAAN', 'AGENDA'].map((h) => <th key={h} className="border px-2 py-1 text-left">{h}</th>)}</tr></thead>
                <tbody>{(JSON.parse(v['@JADWAL'] || '[]') as Array<Record<string, string>>).map((r, i) => (
                  <tr key={i}><td className="border px-2 py-1">{r.HARI_TANGGAL}</td><td className="border px-2 py-1">{r.WAKTU}</td>
                    <td className={cn('border px-2 py-1', !r.AGENDA && 'bg-red-50 text-red-700')}>{r.AGENDA || 'Agenda belum diisi'}</td></tr>))}</tbody>
              </table>
            </div>}
          </Card>}

          {tab === 'C' && <Card className="space-y-3 p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Daftar penerima di"><Select value={f.penerima_di} onChange={(e) => set({ penerima_di: e.target.value as InvitationForm['penerima_di'] })}>
                <option value="lampiran">Lampiran I (Kepada Yth. Para Undangan)</option><option value="badan">Badan surat (di bawah Kepada Yth.)</option></Select></Field>
              {f.penerima_di === 'lampiran' && <Field label="Judul daftar (opsional)"><Input value={f.judul_daftar} onChange={(e) => set({ judul_daftar: e.target.value })} /></Field>}
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="outline" onClick={importExcel}><FileSpreadsheet size={14} />Impor Excel</Button>
              <Select className="h-8 w-56 text-xs" value="" onChange={(e) => copyFrom(e.target.value)} aria-label="Salin dari undangan lain">
                <option value="">Salin dari undangan lain…</option>
                {(others.data ?? []).filter((x) => x.id !== docId).map((x) => <option key={x.id} value={x.id}>{x.judul}</option>)}
              </Select>
              <Select className="h-8 w-56 text-xs" value="" onChange={(e) => addVendor(e.target.value)} aria-label="Tambah dari Penyedia">
                <option value="">Tambah dari Penyedia…</option>
                {(vendors.data ?? []).map((x) => <option key={x.id} value={x.name}>{x.name}</option>)}
              </Select>
            </div>
            <p className="text-xs text-slate-500">Excel: kolom A nama grup, kolom B butir (baris dengan kolom A kosong ikut grup di atasnya). Grup bernomor romawi, butir bernomor angka.</p>
            {f.penerima.map((g, i) => (
              <div key={i} className="rounded border border-slate-200 p-2">
                <div className="flex items-center gap-1">
                  <span className="w-8 text-sm font-semibold text-slate-500">{['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][i] ?? i + 1}.</span>
                  <Input className="min-w-0 flex-1" value={g.nama} onChange={(e) => setGroups(f.penerima.map((x, k) => (k === i ? { ...x, nama: e.target.value } : x)))} placeholder="Nama grup / instansi" aria-label="Nama grup" />
                  <Button variant="ghost" size="icon" onClick={() => setGroups(move(f.penerima, i, -1))} aria-label="Naik"><ArrowUp size={14} /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setGroups(move(f.penerima, i, 1))} aria-label="Turun"><ArrowDown size={14} /></Button>
                  <Button variant="ghost" size="icon" onClick={() => setGroups(f.penerima.filter((_, k) => k !== i))} aria-label="Hapus grup"><Trash2 size={14} /></Button>
                </div>
                <Textarea className="mt-1 text-sm" rows={Math.max(1, g.butir.length)} value={g.butir.join('\n')} placeholder="Butir (satu per baris), boleh kosong"
                  onChange={(e) => setGroups(f.penerima.map((x, k) => (k === i ? { ...x, butir: lines(e.target.value) } : x)))} aria-label="Butir" />
              </div>))}
            <Button size="sm" variant="ghost" onClick={() => setGroups([...f.penerima, { nama: '', butir: [] }])}><Plus size={14} />Tambah grup</Button>
          </Card>}

          {tab === 'D' && <Card className="space-y-3 p-4">
            <Field label="Penanda tangan">
              <Select value={f.penanda_user_id ?? ''} aria-label="Penanda tangan" onChange={(e) => {
                const u = users.find((x) => x.id === e.target.value);
                set(u ? { penanda_user_id: u.id, penanda_nama: u.name, penanda_jabatan: '' }
                  : { penanda_user_id: null, penanda_nama: settings.official_name, penanda_jabatan: settings.official_title || 'Pejabat Pembuat Komitmen' });
              }}>
                <option value="">Pejabat PPK (bawaan)</option>
                {users.filter((u) => u.is_active || u.id === f.penanda_user_id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </Select>
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Jabatan penanda tangan" required><Input value={f.penanda_jabatan} onChange={(e) => set({ penanda_jabatan: e.target.value })} placeholder="mis. Kepala Divisi …" /></Field>
              <Field label="Nama penanda tangan (boleh bergelar)" required><Input value={f.penanda_nama} onChange={(e) => set({ penanda_nama: e.target.value })} /></Field>
            </div>
            <p className="text-xs text-slate-500">{f.penanda_user_id
              ? `Surat ini ditandatangani ${f.penanda_nama.trim() || 'akun yang dipilih'}, bukan Pejabat PPK. Gambar tanda tangan masuk otomatis setelah semua paraf lengkap dan ${f.penanda_nama.trim() || 'penanda tangan'}, dari akunnya sendiri, menekan "Setujui & Tanda Tangani" (dengan tanda tangan tersimpan, atau digambar dengan mouse/jari).`
              : `Tanda tangan ${f.penanda_nama.trim() || 'Pejabat PPK'} tidak dipasang saat menyusun surat. Gambar tanda tangan masuk otomatis setelah semua paraf lengkap dan Pejabat PPK, dari akunnya sendiri, menekan "Setujui & Tanda Tangani" (tanda tangan tersimpan atau digambar dengan mouse/jari). Nama di sini harus sama dengan nama akun Pejabat PPK. Pilih akun lain di atas bila surat ditandatangani pejabat/staf selain PPK.`}</p>
            <div>
              <div className="mb-1 flex items-center justify-between"><span className="text-xs font-semibold uppercase text-slate-600">Tabel paraf</span>
                <Button size="sm" variant="ghost" onClick={() => set({ paraf: [...f.paraf, { nama: '', jabatan: '' }] })}><Plus size={14} />Tambah baris</Button></div>
              {f.paraf.map((p, i) => {
                const up = (x: Partial<ParafRow>) => set({ paraf: f.paraf.map((r, k) => (k === i ? { ...r, ...x } : r)) });
                return (
                  <div key={i} className="mb-2 rounded border border-slate-200 p-2">
                    <div className="flex flex-wrap items-center gap-1 sm:flex-nowrap">
                      <Select className="min-w-0 basis-full sm:flex-1 sm:basis-0" value={p.user_id ?? ''} onChange={(e) => { const u = users.find((x) => x.id === e.target.value); up({ nama: u?.name ?? '', user_id: u?.id ?? null }); }} aria-label="Nama paraf">
                        <option value="">{p.nama.trim() && !p.user_id ? `${p.nama.trim()} (bukan akun, pilih ulang)` : 'Pilih akun staf…'}</option>
                        {users.filter((u) => u.is_active || u.id === p.user_id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </Select>
                      <Input className="min-w-0 flex-1 basis-0" value={p.jabatan} onChange={(e) => up({ jabatan: e.target.value })} placeholder="Jabatan" aria-label="Jabatan paraf" />
                      <Button variant="ghost" size="icon" onClick={() => set({ paraf: move(f.paraf, i, -1) })} aria-label="Naik"><ArrowUp size={14} /></Button>
                      <Button variant="ghost" size="icon" onClick={() => set({ paraf: move(f.paraf, i, 1) })} aria-label="Turun"><ArrowDown size={14} /></Button>
                      <Button variant="ghost" size="icon" onClick={() => set({ paraf: f.paraf.filter((_, k) => k !== i) })} aria-label="Hapus baris"><Trash2 size={14} /></Button>
                    </div>
                    <ParafStatus row={p} me={actor?.id ?? null} spec={mySpec.data?.find((s) => s.kind === 'paraf') ?? null} detail={detail} busy={busy || locked} canProxy={canProxy}
                      onParaf={(u) => run(async () => api.undangan.paraf(dirty || !docId ? (await api.undangan.save(docId, f, numberId)).document.id : docId, u),
                        `${dirty || !docId ? 'Surat disimpan. ' : ''}${u ? `Paraf ${p.nama.trim()} dibubuhkan atas namanya.` : 'Paraf Anda dibubuhkan.'}`)} />
                  </div>);
              })}
            </div>
            <div className="flex flex-col gap-2">
              <Switch checked={f.salinan_konsep} onChange={(x) => set({ salinan_konsep: x })} label="Salinan dengan tabel paraf (konsep)" />
              <Switch checked={f.salinan_bersih} onChange={(x) => set({ salinan_bersih: x })} label="Salinan bersih (tanpa paraf)" />
            </div>
            <p className="text-xs text-slate-500">Halaman yang dibuat: {[o.konsep && 'Surat (paraf)', o.bersih && 'Surat bersih', o.lampiranI && 'Lampiran I', o.lampiranII && 'Lampiran II'].filter(Boolean).join(', ')}. Semua paraf digital: pilih nama dari daftar akun staf, lalu tekan "Bubuhkan paraf" di baris itu (surat disimpan otomatis). Mengubah isian setelah diparaf menggugurkan paraf. Cap dibubuhkan setelah dicetak.</p>
          </Card>}

          {errors.length > 0 && !locked && (
            <Card className="border-amber-200 bg-amber-50 p-3 text-sm text-amber-900"><ul className="list-disc pl-5">{errors.map((e) => <li key={e}>{e}</li>)}</ul></Card>)}
        </fieldset>

        <Card className="flex min-h-[70vh] min-w-0 flex-col p-2">
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <span className="basis-full text-xs text-slate-500 sm:flex-1 sm:basis-auto">{[o.konsep && 'Surat (paraf)', o.bersih && 'Surat bersih', o.lampiranI && 'Lampiran I', o.lampiranII && 'Lampiran II'].filter(Boolean).join(' · ')}
              {dirty && <span className="ml-1 text-amber-700">· pratinjau isian belum disimpan{detail?.signoffs.length ? '; paraf tidak ditampilkan karena isian berubah dan akan gugur bila disimpan' : ''}</span>}</span>
            {previewing && <span className="text-xs text-blue-700" role="status">Memperbarui pratinjau…</span>}
            <Button size="sm" variant="ghost" disabled={previewing} onClick={() => loadPreview()}><RefreshCw size={14} className={cn(previewing && 'animate-spin')} />Perbarui</Button>
            {docId && <>
              <Button size="sm" variant="outline" onClick={() => exportFile('docx')}><Download size={14} />DOCX</Button>
              <Button size="sm" variant="outline" onClick={() => exportFile('pdf')}><Download size={14} />PDF</Button>
            </>}
          </div>
          {pdfErr && <Empty>{pdfErr}</Empty>}
          {/* Selalu terpasang (disembunyikan saat galat) agar halaman tidak hilang; pudar selama pratinjau lama sedang diganti. */}
          <div ref={box} aria-label="Pratinjau surat undangan" aria-busy={previewing} className={cn('max-h-[80dvh] flex-1 overflow-auto bg-slate-100 p-2 transition-opacity', pdfErr && 'hidden', previewing && 'opacity-40')} />
        </Card>
      </div>
    </Page>
  );
}

const KIND_LABEL = { paraf: 'paraf', ttd: 'tanda tangan', ttd_basah: 'disetujui, tanda tangan basah' } as const;

/** Paraf staf dan persetujuan PPK. Server tetap memeriksa siapa boleh membubuhkan apa. */
function SignPanel({ d, busy, run, reason, setReason }: { d: UndanganDetail; busy: boolean; run: (fn: () => Promise<UndanganDetail>, msg: string) => Promise<void>; reason: string; setReason: (s: string) => void }) {
  const { actor } = useActor();
  const { access } = usePpkAccess();
  const { toast } = useFeedback();
  const contacts = useAsync(() => api.undangan.ppkContacts(d.document.id).catch(() => []), [d.document.id, d.form.penanda_user_id]);
  const [phone, setPhone] = useState('');
  const id = d.document.id; const review = d.document.status === 'review';
  const isPpk = access?.role === 'ppk';
  // Penanda tangan fleksibel: akun yang dipilih di surat; bila tidak dipilih, Pejabat PPK.
  const other = !!d.form.penanda_user_id;
  const isSigner = other ? d.form.penanda_user_id === actor?.id : isPpk;
  const who = other ? d.form.penanda_nama.trim() : 'Pejabat PPK';
  const { isAdmin } = useActor();
  const canProxy = isAdmin || access?.role === 'admin';
  const rows = parafRows(d.form);
  const mineDone = d.signoffs.some((x) => x.kind === 'paraf' && x.user_id === actor?.id);
  const pending = rows.filter((p) => p.user_id && !d.signoffs.some((x) => x.kind === 'paraf' && x.user_id === p.user_id));
  const others = pending.filter((p) => p.user_id !== actor?.id);
  const inTable = rows.some((p) => p.user_id === actor?.id);
  const parafMe = () => run(() => api.undangan.paraf(id), 'Paraf Anda dibubuhkan.');
  const parafFor = (p: ParafRow) => run(() => api.undangan.paraf(id, p.user_id!), `Paraf ${p.nama.trim()} dibubuhkan atas namanya.`);
  const ppk = contacts.data?.[0];
  const ppkMessage = async () => {
    const base = isWeb() ? location.origin : (await api.web.status()).urls[0];
    if (!base) throw new Error('Nyalakan Akses dari HP / Browser (Pengaturan → Umum) agar PPK bisa membuka tautan.');
    return `Yth. ${ppk?.name ?? 'Bapak/Ibu PPK'}, mohon persetujuan Surat Undangan "${d.form.judul}" (${d.number?.number_text ?? 'belum bernomor'}). Buka: ${base}/#/undangan/${id}`;
  };
  const sendToPpk = async () => {
    // Tab dibuka sebelum await agar tidak diblokir browser; wa:open tidak dipakai karena di mode browser membuka WA di komputer server.
    const tab = window.open('', '_blank');
    try {
      if (!ppk) throw new Error(other ? `Akun ${who} tidak ditemukan atau tidak aktif.` : 'Belum ada akun Pejabat PPK. Administrator mengatur peran "Pejabat PPK" di Pengaturan PPK → Akun Staf.');
      const e164 = normalizeWaPhone(phone || ppk.phone || '');
      if (!e164) throw new Error(`Nomor WhatsApp ${ppk.name} belum tersimpan. Ketik nomornya di kolom "Nomor WhatsApp" di kotak hijau ini (mis. 0812-3456-7890), lalu tekan Kirim lagi. Nomor itu disimpan untuk pengiriman berikutnya.`);
      if (phone.trim() && e164 !== ppk.phone) await api.undangan.savePpkPhone(ppk.id, phone, id).then(() => contacts.reload()).catch((err) => toast(`Nomor tidak tersimpan: ${errMsg(err)}`, 'error'));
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Paraf dan persetujuan {who}</h2>
      </div>
      {review && <div className="rounded-lg border border-green-200 bg-green-50 p-3">
        <div className="mb-2 flex items-center gap-2 font-semibold text-green-900"><MessageCircle size={16} />Kirim ke {other ? who : 'PPK'} lewat WhatsApp</div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="sm:w-80">
            <span className="mb-1 block text-xs font-semibold uppercase text-slate-600">Nomor WhatsApp {other ? 'penanda tangan' : 'PPK'}{ppk ? ` · ${ppk.name}` : ''}</span>
            <Input className="bg-white" inputMode="tel" placeholder={ppk?.phone ? formatWaPhone(ppk.phone) : '0812-3456-7890'} value={phone} onChange={(e) => setPhone(e.target.value)} />
          </label>
          <Button className="bg-green-600 text-white hover:bg-green-700" onClick={sendToPpk}><MessageCircle size={16} />Kirim tautan ke {other ? who : 'PPK'}</Button>
          <Button variant="outline" className="bg-white" onClick={copyMessage}><Copy size={16} />Salin pesan</Button>
        </div>
        <p className="mt-2 text-xs text-slate-600">Membuka WhatsApp Web (komputer) atau aplikasi WhatsApp (HP) dengan pesan berisi tautan surat ini. Tekan Kirim di WhatsApp. {ppk?.phone ? 'Kosongkan nomor untuk memakai nomor yang tersimpan.' : 'Nomor yang diketik disimpan untuk pengiriman berikutnya.'}</p>
      </div>}
      <ul className="space-y-1">
        {rows.map((p, i) => {
          const s = p.user_id ? d.signoffs.find((x) => x.kind === 'paraf' && x.user_id === p.user_id) : null;
          return <li key={i} className="flex items-center gap-2">
            {s ? <Check size={14} className="text-green-700" /> : <PenLine size={14} className="text-slate-400" />}
            <span className="font-medium">{p.nama}</span>
            {p.user_id === actor?.id && <Badge tone="navy">Anda</Badge>}
            <span className="text-slate-500">{s ? `paraf ${new Date(s.created_at).toLocaleString('id-ID')}` : 'menunggu paraf'}</span>
            {s?.by && <span className="text-xs text-slate-500">dibubuhkan oleh {s.by} atas nama {p.nama.trim()}</span>}
            {review && !s && !mineDone && p.user_id === actor?.id && <Button size="sm" disabled={busy} onClick={parafMe}><PenLine size={14} />Bubuhkan paraf saya</Button>}
            {review && !s && canProxy && p.user_id && p.user_id !== actor?.id && d.paraf_ready?.includes(p.user_id) && <Button size="sm" variant="outline" disabled={busy} onClick={() => parafFor(p)}><PenLine size={14} />Bubuhkan paraf {p.nama.trim()}</Button>}
          </li>;
        })}
        {d.signoffs.filter((x) => x.kind !== 'paraf').map((x) => <li key={x.kind} className="flex items-center gap-2"><Check size={14} className="text-green-700" /><span className="font-medium">{x.user_name}</span><span className="text-slate-500">{KIND_LABEL[x.kind]} {new Date(x.created_at).toLocaleString('id-ID')}</span></li>)}
      </ul>
      {review && !!others.length && <p className="rounded border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">
        {!inTable && <>Anda masuk sebagai <b>{actor?.name ?? 'tamu'}</b>, yang tidak ada di tabel paraf. </>}
        Menunggu paraf: <b>{others.map((p) => p.nama.trim()).join(', ')}</b>. Paraf elektronik dibubuhkan pemilik akunnya: minta mereka membuka surat ini lalu menekan "Bubuhkan paraf saya".
        {canProxy && ' Sebagai administrator, Anda juga dapat membubuhkan paraf tersimpan mereka dengan tombol di baris namanya (tercatat atas nama Anda di log audit). Tombol tidak muncul bila staf itu belum mengunggah gambar paraf.'}</p>}
      <p className="text-xs text-slate-500">{d.signoffs.some((x) => x.kind !== 'paraf') ? `Surat sudah disetujui ${who}.` : `Tanda tangan ${d.form.penanda_nama.trim() || 'Pejabat PPK'} masuk otomatis setelah semua paraf lengkap dan ${who}, dari akunnya sendiri, menekan "Setujui & Tanda Tangani" (tanda tangan tersimpan atau digambar dengan mouse/jari).`}</p>
      {review && isSigner && <div className="max-w-md border-t border-slate-100 pt-3">
        <SignChoice busy={busy} onApprove={(mode, password, drawn) => run(() => api.undangan.approve(id, mode, password, drawn), mode === 'basah' ? 'Disetujui. Cetak lalu tanda tangani basah. Agenda dibuat.' : 'Disetujui dan ditandatangani. Nomor terbit; agenda dibuat.')} />
      </div>}
      {review && <div className="flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
        <Input className="h-8 max-w-xs text-xs" placeholder="Catatan bila dikembalikan" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Catatan pengembalian" />
        <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => api.undangan.setStatus(id, 'draft', reason), 'Surat dikembalikan ke draf; paraf gugur.').then(() => setReason(''))}>{isSigner ? 'Kembalikan' : 'Tarik ke draf'}</Button>
      </div>}
    </Card>
  );
}
