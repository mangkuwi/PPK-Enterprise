import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarPlus, ClipboardPaste, Eye, RotateCcw, Trash2, FileUp, MessageCircle, Paperclip, QrCode, RefreshCw, Send, Settings2, Unplug, Upload } from 'lucide-react';
import { Input, Textarea } from '@/components/ui/form';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { AgendaForm, agendaDraft, agendaFromMessage, useUploadInvitation } from '@/features/ppk/AgendaForm';
import { parseAgendaMessage } from '@shared/ppk/agendaMessage';
import { Page } from '@/components/layout/Page';
import { Badge, Card, Empty, PageHeader } from '@/components/ui/card';
import { useAsync } from '@/hooks/useAsync';
import { PpkGate } from '@/features/ppk/PpkGate';
import { api, type TgStatus, type WaKantor } from '@/services/api';
import { isTelegramInbox } from '@shared/ppk/telegram';
import { cn, formatDateTime } from '@/lib/utils';
import { INBOX_CATEGORY, INVITATION_STATUS_LABEL, type InboxCategory, type InvitationStatus } from '@shared/ppk/agenda';

const CATEGORIES = Object.entries(INBOX_CATEGORY) as Array<[InboxCategory, (typeof INBOX_CATEGORY)[InboxCategory]]>;
export const INVITATION_TONE: Record<InvitationStatus, 'navy' | 'amber' | 'green' | 'red' | 'slate'> = {
  baru: 'navy', diproses: 'slate', menunggu_verifikasi: 'amber', dikonversi: 'green', gagal: 'red', ditolak: 'slate', diarsipkan: 'slate'
};

/** Status Gateway WhatsApp di VPS. Admin PPK mengatur alamat dan kunci API; pesan ditarik otomatis tiap 60 detik. */
function GatewayPanel({ admin, onSynced }: { admin: boolean; onSynced: () => void }) {
  const st = useAsync(() => api.ppk.gateway.status(), []);
  const { toast } = useFeedback();
  const [edit, setEdit] = useState(false);
  const [url, setUrl] = useState(''); const [key, setKey] = useState(''); const [busy, setBusy] = useState(false);
  const run = async (fn: () => Promise<string>) => {
    setBusy(true);
    try { toast(await fn(), 'success'); st.reload(); onSynced(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const save = () => run(async () => { const r = await api.ppk.gateway.configure(url, key); setEdit(false); setKey('');
    return `Gateway tersambung. ${r.messages} pesan tersimpan di Gateway${r.last_webhook ? '' : '; belum pernah menerima webhook dari Meta'}.`; });
  const sync = () => run(async () => { const r = await api.ppk.gateway.sync(); if (!r.ok) throw new Error(r.error); return r.added ? `${r.added} undangan baru dari WhatsApp.` : 'Tidak ada pesan baru.'; });
  const g = st.data; const ready = !!g?.url && g.has_key;
  return (
    <div className={cn('mb-3 rounded-md border p-3 text-sm', ready && g?.last?.ok !== false ? 'border-slate-200 bg-white' : 'border-amber-300 bg-amber-50 text-amber-900')} role="status">
      {!edit && <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          {!ready ? 'Gateway WhatsApp belum diatur, jadi belum ada pesan yang masuk otomatis. Setelah Gateway terpasang di VPS dan nomor WhatsApp Business dihubungkan, isi alamat dan kunci API-nya di sini.'
            : <>Gateway: <b>{g.url}</b> · ditarik otomatis tiap 60 detik{g.last && <> · terakhir {formatDateTime(g.last.at)}{g.last.ok ? '' : <span className="text-red-700"> · gagal: {g.last.error}</span>}</>}</>}
        </div>
        {ready && <Button size="sm" variant="outline" disabled={busy} onClick={sync}><RefreshCw size={14} /> Tarik sekarang</Button>}
        {admin && <Button size="sm" variant="ghost" onClick={() => { setUrl(g?.url ?? ''); setEdit(true); }}><Settings2 size={14} /> {ready ? 'Ubah' : 'Atur Gateway'}</Button>}
      </div>}
      {edit && <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto]">
        <Input aria-label="Alamat Gateway" placeholder="https://gateway.kantor.go.id" value={url} onChange={(e) => setUrl(e.target.value)} />
        <Input aria-label="Kunci API" type="password" autoComplete="off" placeholder={g?.has_key ? 'Kunci tersimpan (kosongkan bila tetap)' : 'Kunci API (GATEWAY_API_KEY)'} value={key} onChange={(e) => setKey(e.target.value)} />
        <Button disabled={busy || !url} onClick={save}>Uji dan simpan</Button>
        <Button variant="ghost" onClick={() => setEdit(false)}>Batal</Button>
      </div>}
    </div>
  );
}

/**
 * Nomor WhatsApp kantor (WAHA di VPS, gratis). Staf meneruskan PDF undangan atau pesan AGENDA PPK ke nomor ini dan pesan langsung masuk ke sini.
 * Administrator menghubungkan nomor dengan memindai QR dari HP (WhatsApp → Perangkat tertaut).
 */
function WaKantorPanel({ st, admin, reload }: { st: WaKantor; admin: boolean; reload: () => void }) {
  const { toast, confirm } = useFeedback();
  const [qr, setQr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const scanning = st.status === 'SCAN_QR_CODE' || st.status === 'STARTING';
  useEffect(() => { // QR WhatsApp berganti tiap 20 detik; status dicek sampai nomor terhubung
    if (!admin || !scanning) { setQr(null); return; }
    const tick = () => { reload(); if (st.status === 'SCAN_QR_CODE') api.ppk.wa.qr().then(setQr).catch(() => setQr(null)); };
    tick(); const t = setInterval(tick, 5000); return () => clearInterval(t);
  }, [admin, scanning, st.status]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (fn: () => Promise<unknown>, ok: string) => { setBusy(true); try { await fn(); toast(ok, 'success'); reload(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); } };
  const logout = async () => {
    if (await confirm({ title: 'Putuskan nomor WhatsApp kantor?', destructive: true, confirmLabel: 'Putuskan', message: 'Pesan baru tidak akan masuk lagi sampai nomor dihubungkan ulang dengan scan QR. Pesan yang sudah masuk tetap tersimpan.' }))
      await run(() => api.ppk.wa.logout(), 'Nomor WhatsApp kantor diputuskan.');
  };
  const on = st.status === 'WORKING';
  return (
    <div className={cn('mb-3 rounded-md border p-3 text-sm', on ? 'border-green-300 bg-green-50 text-green-900' : 'border-amber-300 bg-amber-50 text-amber-900')} role="status">
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1">
          {!st.available ? <>WhatsApp kantor (WAHA) di server tidak bisa dihubungi: {st.error}</>
            : on ? <>WhatsApp kantor terhubung{st.me && <>: <b>{st.me.id ? `+${st.me.id}` : ''}</b>{st.me.name && ` (${st.me.name})`}</>}. Teruskan PDF undangan atau pesan berformat AGENDA PPK ke nomor ini; pesan langsung masuk ke sini, dan yang terbaca menjadi agenda &quot;Perlu verifikasi&quot;. Di grup, hanya PDF dan pesan AGENDA PPK yang diambil.</>
            : scanning ? 'Buka WhatsApp di HP nomor kantor → Perangkat tertaut → Tautkan perangkat, lalu pindai QR di bawah.'
            : <>WhatsApp kantor belum terhubung.{admin ? ' Tekan Hubungkan, lalu pindai QR dari HP yang memakai nomor kantor (sebaiknya nomor kedua, bukan nomor pribadi).' : ' Minta administrator menghubungkannya.'}{st.status === 'FAILED' && ' Percobaan sebelumnya gagal atau QR kedaluwarsa.'}</>}
        </div>
        {admin && st.available && !on && !scanning && <Button size="sm" disabled={busy} onClick={() => run(() => api.ppk.wa.connect(), 'Pindai QR dari HP nomor kantor.')}><QrCode size={14} /> Hubungkan</Button>}
        {admin && on && <Button size="sm" variant="ghost" disabled={busy} onClick={logout}><Unplug size={14} /> Putuskan</Button>}
      </div>
      {scanning && admin && <div className="mt-3 flex justify-center">{qr ? <img src={`data:image/png;base64,${qr}`} alt="QR untuk menautkan WhatsApp kantor" className="h-56 w-56 rounded bg-white p-2" /> : <span className="text-xs">Menyiapkan QR…</span>}</div>}
    </div>
  );
}

/**
 * Bot Telegram kantor (resmi, gratis, tanpa nomor HP). Administrator membuat bot di @BotFather lalu menempel tokennya;
 * server memasang webhook sendiri. Hanya tersedia di server VPS (butuh alamat HTTPS publik).
 */
function TelegramPanel({ st, admin, reload }: { st: TgStatus; admin: boolean; reload: () => void }) {
  const { toast, confirm } = useFeedback();
  const [edit, setEdit] = useState(false); const [token, setToken] = useState(''); const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api.ppk.tg.configure(token); toast(`Bot @${r.username} terhubung.`, 'success'); setToken(''); setEdit(false); reload(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  const disconnect = async () => {
    if (!await confirm({ title: 'Putuskan bot Telegram?', destructive: true, confirmLabel: 'Putuskan', message: 'Pesan ke bot tidak akan masuk lagi sampai token disimpan ulang. Pesan yang sudah masuk dan tautan akun staf tetap tersimpan.' })) return;
    setBusy(true); try { await api.ppk.tg.disconnect(); toast('Bot Telegram diputuskan.', 'success'); reload(); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  if (!st.connected && !admin) return null;
  return (
    <div className={cn('mb-3 rounded-md border p-3 text-sm', st.connected && !st.webhook_error ? 'border-sky-300 bg-sky-50 text-sky-900' : 'border-amber-300 bg-amber-50 text-amber-900')} role="status">
      <div className="flex flex-wrap items-center gap-2">
        <Send size={16} className="shrink-0" aria-hidden />
        <div className="min-w-0 flex-1">
          {st.connected ? <>Telegram kantor terhubung: <b>@{st.username}</b>{st.since && ` · aktif sejak ${formatDateTime(st.since)}`}. Teruskan PDF undangan atau pesan AGENDA PPK ke bot; di grup yang berisi bot, hanya PDF dan pesan AGENDA PPK yang diambil.
            {' '}Grup terdaftar: {st.groups} · staf tertaut: {st.linked}{st.last_message_at && ` · pesan terakhir ${formatDateTime(st.last_message_at)}`}.
            {st.webhook_error && <div className="mt-1 text-red-700">Telegram melaporkan: {st.webhook_error}</div>}</>
            : <>Telegram kantor belum terhubung. Bot Telegram resmi gratis dan tidak butuh nomor HP baru.</>}
        </div>
        {admin && !edit && st.available && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEdit(true)}><Settings2 size={14} /> {st.connected ? 'Ganti token' : 'Hubungkan bot'}</Button>}
        {admin && st.connected && <Button size="sm" variant="ghost" disabled={busy} onClick={disconnect}><Unplug size={14} /> Putuskan</Button>}
      </div>
      {admin && !st.available && !st.connected && <p className="mt-1 text-xs">Bot hanya bisa dihubungkan dari aplikasi di server VPS (alamat HTTPS publik).</p>}
      {edit && <div className="mt-3 space-y-2">
        <ol className="list-decimal space-y-0.5 pl-5 text-xs">
          <li>Buka Telegram, cari <b>@BotFather</b>, ketik <code>/newbot</code>.</li>
          <li>Beri nama, mis. <i>PPK Bakti Satelit</i>, dan username yang berakhiran <code>_bot</code>.</li>
          <li>Salin token dari BotFather dan tempel di bawah. Agar bot bisa membaca PDF di grup, ketik <code>/setprivacy</code> di BotFather → pilih bot → <b>Disable</b>.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <Input className="min-w-0 flex-1 font-mono" type="password" autoComplete="off" aria-label="Token bot Telegram" placeholder="7412345678:AAH…" value={token} onChange={(e) => setToken(e.target.value)} />
          <Button size="sm" disabled={busy || !token.trim()} onClick={save}>Uji dan simpan</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setEdit(false); setToken(''); }}>Batal</Button>
        </div>
        <p className="text-xs">Token disimpan terenkripsi di server dan tidak pernah ditampilkan lagi.</p>
      </div>}
    </div>
  );
}

/** Tempel pesan yang disalin dari WhatsApp: format AGENDA PPK langsung mengisi formulir agenda (tanpa nomor kantor). */
function PasteDialog({ onDraft }: { onDraft: (d: ReturnType<typeof agendaFromMessage>) => void }) {
  const [text, setText] = useState('');
  const parsed = !!text.trim() && !!agendaFromMessage('', text).parsed;
  return (
    <DialogContent title="Tempel pesan WhatsApp" description="Salin pesan dari WhatsApp (tekan lama → Salin), tempel di sini. Pesan berformat AGENDA PPK langsung mengisi formulir agenda."
      footer={<Button disabled={!text.trim()} onClick={() => { const d = agendaFromMessage('', text); onDraft({ ...d, input: { ...d.input, invitation_id: null } }); }}><CalendarPlus size={14} /> Buat agenda</Button>}>
      <Textarea aria-label="Isi pesan WhatsApp" rows={10} autoFocus value={text} onChange={(e) => setText(e.target.value)}
        placeholder={'AGENDA PPK\nKegiatan: Rapat Koordinasi\nTanggal: 15-12-2026\nWaktu: 09.00-11.00\nLokasi: Ruang Rapat\nLink: https://zoom.us/j/...'} />
      {text.trim() && <p className={cn('mt-2 text-xs', parsed ? 'text-green-700' : 'text-slate-500')}>{parsed ? 'Format AGENDA PPK terbaca.' : 'Bukan format AGENDA PPK: teks masuk ke kolom Agenda rapat, kolom lain diisi sendiri.'}</p>}
    </DialogContent>
  );
}

/** Inbox undangan (WhatsApp, Telegram, dan unggah manual). Verifikasi dan penerimaan webhook dibangun di fase berikutnya. */
export default function InboxPage() {
  const [q, setQ] = useSearchParams();
  const cat = (q.get('kategori') ?? '') as InboxCategory | '';
  const list = useAsync(() => api.ppk.invitations.byCategory(cat || undefined), [cat]);
  const counts = useAsync(() => api.ppk.invitations.counts(), [list.data]);
  const total = (c: InboxCategory | '') => c === 'terhapus' ? counts.data?.terhapus ?? 0
    : Object.entries(counts.data ?? {}).reduce((n, [k, v]) => n + (k !== 'terhapus' && (!c || INBOX_CATEGORY[c].statuses.includes(k as InvitationStatus)) ? v ?? 0 : 0), 0);
  const { toast, confirm } = useFeedback();
  const reason = useRef('');
  const remove = async (id: string) => {
    reason.current = '';
    if (!await confirm({ title: 'Hapus pesan ini?', destructive: true, confirmLabel: 'Hapus', message: <div><p className="mb-2">Pesan pindah ke tab "Terhapus" dan bisa dikembalikan. Agenda yang sudah dibuat dari pesan ini tidak ikut terhapus.</p>
      <Input autoFocus placeholder="Alasan (boleh kosong), mis. spam" onChange={(e) => { reason.current = e.target.value; }} /></div> })) return;
    try { await api.ppk.invitations.remove(id, reason.current); toast('Pesan dihapus.', 'success'); list.reload(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const restore = async (id: string) => {
    try { await api.ppk.invitations.restore(id); toast('Pesan dikembalikan.', 'success'); list.reload(); } catch (e) { toast(errMsg(e), 'error'); }
  };
  const navigate = useNavigate();
  const { can } = usePpkAccess();
  const [form, setForm] = useState<ReturnType<typeof agendaFromMessage> | null>(null);
  const upload = useUploadInvitation(setForm, list.reload);
  const wa = useAsync(() => api.ppk.wa.status(), []);
  const tg = useAsync(() => api.ppk.tg.status(), []);
  const [paste, setPaste] = useState(false);
  const waOn = wa.data?.status === 'WORKING';
  useEffect(() => { if (!waOn && !tg.data?.connected) return; const t = setInterval(list.reload, 30_000); return () => clearInterval(t); }, [waOn, tg.data?.connected, list.reload]); // pesan WhatsApp/Telegram baru tampil sendiri
  return (
    <Page>
      <PpkGate>
        <PageHeader title="Inbox" subtitle="Undangan yang diteruskan staf ke nomor WhatsApp kantor atau bot Telegram, pesan yang ditempel, dan undangan yang diunggah manual."
          actions={can('write') && <><Button variant="outline" onClick={() => setPaste(true)}><ClipboardPaste size={16} /> Tempel pesan WhatsApp</Button><Button variant="outline" onClick={upload}><FileUp size={16} /> Unggah surat undangan</Button></>} />
        {wa.data && (wa.data.available || wa.data.error) ? <WaKantorPanel st={wa.data} admin={can('roles')} reload={() => { wa.reload(); list.reload(); }} /> : (wa.data || wa.error) && <GatewayPanel admin={can('roles')} onSynced={list.reload} />}
        {tg.data && <TelegramPanel st={tg.data} admin={can('roles')} reload={() => { tg.reload(); list.reload(); }} />}
        <div className="mb-4 flex flex-wrap gap-1" role="tablist" aria-label="Kategori pesan">
          {([['', 'Semua'], ...CATEGORIES.map(([k, c]) => [k, c.label])] as Array<[InboxCategory | '', string]>).map(([v, l]) => (
            <button key={v || 'semua'} role="tab" aria-selected={cat === v} onClick={() => setQ(v ? { kategori: v } : {})}
              className={cn('rounded-full border px-3 py-1 text-sm', cat === v ? 'border-navy-800 bg-navy-800 text-white' : 'border-slate-200 text-slate-600 hover:bg-slate-100')}>
              {l}{counts.data && <span className={cn('ml-1.5 tabular-nums', cat === v ? 'text-navy-100' : 'text-slate-400')}>{total(v)}</span>}</button>))}
        </div>
        {list.error && <Empty>{list.error}</Empty>}
        {list.data && !list.data.length && <Empty>Tidak ada pesan{cat ? ` di "${INBOX_CATEGORY[cat].label}"` : ''}.</Empty>}
        <div className="space-y-2">{list.data?.map((i) => (
          <Card key={i.id} className="flex flex-wrap items-start gap-3 p-3 text-sm">
            <div className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-navy-100 text-navy-800">{isTelegramInbox(i.wa_message_id) ? <Send size={16} aria-label="Telegram" /> : i.source === 'whatsapp' ? <MessageCircle size={16} aria-label="WhatsApp" /> : <Upload size={16} aria-label="Unggah manual" />}</div>
            <div className="min-w-0 flex-1">
              <Link to={`/ppk/kotak-masuk/${i.id}`} className="font-medium text-navy-900 hover:underline">{i.sender_name || i.sender_phone || 'Unggah manual'}</Link>{isTelegramInbox(i.wa_message_id) && <Badge tone="navy" className="ml-2">Telegram</Badge>}
              <div className="text-xs text-slate-500">Diterima {formatDateTime(i.received_at)}{i.file_count > 0 && <> · <Paperclip size={11} className="inline" /> {i.file_count} lampiran</>}</div>
              {i.message_text && <div className="mt-1 line-clamp-2 whitespace-pre-line text-slate-700">{i.message_text}</div>}
              {parseAgendaMessage(i.message_text) && <Badge tone="green" className="mt-1">Format AGENDA PPK</Badge>}
              {i.error_message && <div className="mt-1 text-red-700">{i.error_message}</div>}
            </div>
            <div className="flex flex-col items-end gap-2">
              <Badge tone={INVITATION_TONE[i.status]}>{INVITATION_STATUS_LABEL[i.status]}</Badge>
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" onClick={() => navigate(`/ppk/kotak-masuk/${i.id}`)}><Eye size={14} /> Buka</Button>
                {can('write') && cat === 'terhapus' && <Button size="sm" variant="outline" onClick={() => restore(i.id)}><RotateCcw size={14} /> Kembalikan</Button>}
                {can('write') && cat !== 'terhapus' && <Button size="sm" variant="ghost" className="text-red-700" aria-label="Hapus pesan" onClick={() => remove(i.id)}><Trash2 size={14} /> Hapus</Button>}
                {can('write') && cat !== 'terhapus' && ['baru', 'menunggu_verifikasi'].includes(i.status) && <Button size="sm" onClick={async () => setForm(await agendaDraft(i.id, i.message_text))}><CalendarPlus size={14} /> Buat agenda</Button>}
              </div>
            </div>
          </Card>))}
        </div>
        <Dialog open={paste} onOpenChange={setPaste}>{paste && <PasteDialog onDraft={(d) => { setPaste(false); setForm(d); }} />}</Dialog>
        <Dialog open={!!form} onOpenChange={(o) => { if (!o) setForm(null); }}>
          {form && <AgendaForm initial={form.input} parsed={form.parsed} onSaved={(a) => { setForm(null); navigate(`/ppk/agenda/${a.id}`); }} />}
        </Dialog>
      </PpkGate>
    </Page>
  );
}
