/**
 * WhatsApp gratis lewat WAHA di VPS (kontainer `waha` di deploy/docker-compose.yml, berbagi jaringan dengan aplikasi).
 * Masuk: WAHA mengirim webhook ke /api/wa/masuk → Kotak Masuk (+ agenda "Perlu verifikasi" dari PDF / format AGENDA PPK).
 * Keluar: aplikasi memanggil API WAHA untuk mengirim teks dan PDF. Tanpa WAHA_URL (aplikasi desktop) semua fitur ini nonaktif.
 */
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { PpkStore } from './store';
import { saveIncoming } from './gateway';
import { fileKind, MAX_FILE } from './inbox';
import { chatDigits, isDocMedia, wahaMessage, wantIncoming } from '@shared/ppk/waha';

export const WAHA_SESSION = 'default';
export type WahaConf = { url: string; key: string; fetch?: typeof fetch };
export type WahaStatus = { available: boolean; status: string; me: { id: string; name: string } | null; error: string };

// shortcut: kunci API WAHA = WAHA_API_KEY atau PPK_SECRET_KEY dari .env (port WAHA tidak dibuka ke internet); pisahkan bila WAHA dipindah ke server lain.
export function wahaConf(): WahaConf | null {
  const url = process.env.WAHA_URL?.trim(); const key = (process.env.WAHA_API_KEY ?? '').trim();
  return url && key ? { url: url.replace(/\/+$/, ''), key } : null;
}

async function call(c: WahaConf, path: string, init: { method?: string; body?: unknown; accept?: string } = {}): Promise<Response> {
  const res = await (c.fetch ?? fetch)(`${c.url}${path}`, {
    method: init.method ?? 'GET', signal: AbortSignal.timeout(60_000),
    headers: { 'X-Api-Key': c.key, Accept: init.accept ?? 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}) },
    body: init.body ? JSON.stringify(init.body) : undefined
  });
  if (res.status === 401) throw new Error('Kunci API WAHA ditolak. Samakan WAHA_API_KEY untuk app dan waha di .env VPS.');
  return res;
}
async function json<T>(r: Response): Promise<T> {
  if (!r.ok) {
    const t = await r.text().catch(() => '');
    let msg = t; try { const j = JSON.parse(t) as { error?: unknown; message?: unknown }; msg = String(j.message ?? j.error ?? t); } catch { /* teks biasa */ }
    throw new Error(`WhatsApp (WAHA) menolak: ${msg.slice(0, 300) || `HTTP ${r.status}`}`);
  }
  return r.json() as Promise<T>;
}

type Session = { status: string; me: { id: string; pushName?: string } | null };
export async function wahaStatus(c: WahaConf): Promise<WahaStatus> {
  try {
    const r = await call(c, `/api/sessions/${WAHA_SESSION}`);
    if (r.status === 404) return { available: true, status: 'BELUM', me: null, error: '' };
    const s = await json<Session>(r);
    return { available: true, status: s.status, me: s.me ? { id: chatDigits(s.me.id) || s.me.id, name: s.me.pushName ?? '' } : null, error: '' };
  } catch (e) { return { available: false, status: 'TIDAK_TERSEDIA', me: null, error: e instanceof Error ? e.message : String(e) }; }
}

/** Nyalakan sesi (buat bila belum ada) agar QR bisa dipindai. */
export async function wahaConnect(c: WahaConf): Promise<WahaStatus> {
  const st = await wahaStatus(c);
  if (!st.available) throw new Error(`WAHA tidak bisa dihubungi: ${st.error}`);
  if (st.status === 'BELUM') await json(await call(c, '/api/sessions', { method: 'POST', body: { name: WAHA_SESSION, start: true } }));
  else if (st.status === 'FAILED') await json(await call(c, `/api/sessions/${WAHA_SESSION}/restart`, { method: 'POST' }));
  else if (st.status === 'STOPPED') await json(await call(c, `/api/sessions/${WAHA_SESSION}/start`, { method: 'POST' }));
  return wahaStatus(c);
}

/** QR untuk dipindai dari HP (Perangkat tertaut). PNG base64. */
export async function wahaQr(c: WahaConf): Promise<string> {
  return (await json<{ data: string }>(await call(c, `/api/${WAHA_SESSION}/auth/qr`))).data;
}

export async function wahaLogout(c: WahaConf): Promise<void> {
  await json(await call(c, `/api/sessions/${WAHA_SESSION}/logout`, { method: 'POST' }));
}

/** Grup yang diikuti nomor kantor (100 chat terakhir). */
export async function wahaGroups(c: WahaConf): Promise<Array<{ id: string; name: string }>> {
  const chats = await json<Array<{ id: string; name: string | null }>>(await call(c, `/api/${WAHA_SESSION}/chats/overview?limit=100`));
  return chats.filter((x) => x.id.endsWith('@g.us')).map((x) => ({ id: x.id, name: x.name || 'Grup tanpa nama' })).sort((a, b) => a.name.localeCompare(b.name, 'id'));
}

/** Nomor HP (628…) atau ID grup (…@g.us) → chatId WAHA. */
export const chatIdOf = (to: string) => (to.endsWith('@g.us') ? to : `${to.replace(/\D/g, '')}@c.us`);

export async function wahaSendText(c: WahaConf, to: string, text: string): Promise<string> {
  const r = await json<{ id?: string; key?: { id?: string } }>(await call(c, '/api/sendText', { method: 'POST', body: { session: WAHA_SESSION, chatId: chatIdOf(to), text } }));
  return r.id ?? r.key?.id ?? '';
}

export async function wahaSendPdf(c: WahaConf, to: string, pdf: Buffer, filename: string, caption: string): Promise<string> {
  const r = await json<{ id?: string; key?: { id?: string } }>(await call(c, '/api/sendFile', { method: 'POST', body: {
    session: WAHA_SESSION, chatId: chatIdOf(to), caption, file: { mimetype: 'application/pdf', filename, data: pdf.toString('base64') } } }));
  return r.id ?? r.key?.id ?? '';
}

/** Tanda tangan webhook WAHA: X-Webhook-Hmac = HMAC-SHA512(isi mentah, kunci). */
export function validWahaHmac(raw: Buffer, sig: string | undefined, key: string): boolean {
  if (!sig || !/^[0-9a-f]{128}$/i.test(sig)) return false;
  return timingSafeEqual(createHmac('sha512', key).update(raw).digest(), Buffer.from(sig, 'hex'));
}

/** Satu webhook WAHA → Kotak Masuk. Kembalikan true bila pesan baru tersimpan. Gagal unduh lampiran = pesan tetap masuk dengan galat. */
export async function receiveWaha(s: PpkStore, c: WahaConf, ev: unknown): Promise<boolean> {
  const m = wahaMessage(ev);
  if (!m || !wantIncoming(m)) return false;
  if (await s.get('SELECT id FROM ppk_invitations WHERE wa_message_id = ?', [m.wa_message_id])) return false;
  let file: { content: Buffer; mime: string; sha: string } | null = null; let error = '';
  const doc = isDocMedia(m) ? m.media : null;
  if (doc) {
    try {
      if (!doc.url) throw new Error(doc.error || 'lampiran tidak diunduh WAHA');
      const r = await call(c, new URL(doc.url).pathname, { accept: '*/*' }); // hanya path: unduh selalu dari WAHA sendiri
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const content = Buffer.from(await r.arrayBuffer());
      if (!content.length || content.length > MAX_FILE) throw new Error('lampiran kosong atau lebih dari 20 MB');
      file = { content, mime: fileKind(content, doc.filename || 'lampiran'), sha: createHash('sha256').update(content).digest('hex') };
    } catch (e) { error = `Lampiran tidak tersimpan: ${e instanceof Error ? e.message : String(e)}`; }
  }
  const phone = chatDigits(m.sender);
  return !!await saveIncoming(s, { wa_message_id: m.wa_message_id, from_phone: phone || m.sender.split('@')[0], sender_name: (m.sender_name || (phone ? `+${phone}` : 'WhatsApp')) + (m.is_group ? ' (grup)' : ''),
    text: m.text, received_at: m.received_at, file_name: doc ? (doc.filename || 'lampiran').slice(0, 255) : null }, file, error);
}
