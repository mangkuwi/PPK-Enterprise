/**
 * Bot Telegram resmi (Bot API, gratis). Telegram mengirim pesan ke webhook /api/tg/masuk di VPS (HTTPS lewat Caddy);
 * aplikasi membalas dan mengirim agenda lewat https://api.telegram.org. Token bot hanya ada di server (terenkripsi).
 */
import { createHash } from 'node:crypto';
import type { PpkStore } from './store';
import { saveIncoming } from './gateway';
import { fileKind, MAX_FILE } from './inbox';
import { tgIsDoc, tgWant, type TgIncoming } from '@shared/ppk/telegram';

export type TgConf = { token: string; fetch?: typeof fetch };
const API = 'https://api.telegram.org';

/** Galat dari Telegram tanpa token (token ada di URL; jangan pernah masuk pesan galat atau log). */
async function call<T>(c: TgConf, method: string, body?: Record<string, unknown> | FormData): Promise<T> {
  let res: Response;
  try {
    res = await (c.fetch ?? fetch)(`${API}/bot${c.token}/${method}`, {
      method: 'POST', signal: AbortSignal.timeout(60_000),
      ...(body instanceof FormData ? { body } : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) })
    });
  } catch { throw new Error('Telegram tidak bisa dihubungi dari server. Coba lagi sebentar lagi.'); }
  const j = await res.json().catch(() => ({})) as { ok?: boolean; result?: T; description?: string };
  if (res.status === 401 || res.status === 404) throw new Error('Token bot Telegram tidak valid. Salin ulang token dari @BotFather.');
  if (!j.ok) throw new Error(`Telegram menolak: ${(j.description ?? `HTTP ${res.status}`).slice(0, 300)}`);
  return j.result as T;
}

export const tgGetMe = (c: TgConf) => call<{ id: number; username: string; first_name: string }>(c, 'getMe');
/** allowed_updates: hanya pesan dan perubahan keanggotaan bot di grup. */
export const tgSetWebhook = (c: TgConf, url: string, secret: string) =>
  call<boolean>(c, 'setWebhook', { url, secret_token: secret, allowed_updates: ['message', 'my_chat_member'], drop_pending_updates: false });
export const tgDeleteWebhook = (c: TgConf) => call<boolean>(c, 'deleteWebhook', {});
export const tgWebhookInfo = (c: TgConf) => call<{ url: string; pending_update_count: number; last_error_message?: string; last_error_date?: number }>(c, 'getWebhookInfo');

export const tgSendText = (c: TgConf, chat: number | string, text: string, reply_to?: number) =>
  call<{ message_id: number }>(c, 'sendMessage', { chat_id: chat, text: text.slice(0, 4096), link_preview_options: { is_disabled: true }, ...(reply_to ? { reply_parameters: { message_id: reply_to, allow_sending_without_reply: true } } : {}) });

/** Kirim PDF. Keterangan dokumen maksimal 1.024 karakter; pesan yang lebih panjang dikirim terpisah sesudahnya. */
export async function tgSendPdf(c: TgConf, chat: number | string, pdf: Buffer, filename: string, caption: string): Promise<void> {
  const f = new FormData();
  f.set('chat_id', String(chat));
  f.set('document', new Blob([new Uint8Array(pdf)], { type: 'application/pdf' }), filename);
  if (caption.length <= 1024) f.set('caption', caption);
  await call(c, 'sendDocument', f);
  if (caption.length > 1024) await tgSendText(c, chat, caption);
}

/** Unduh dokumen yang dikirim ke bot (Bot API membatasi 20 MB). */
async function download(c: TgConf, fileId: string): Promise<Buffer> {
  const f = await call<{ file_path?: string; file_size?: number }>(c, 'getFile', { file_id: fileId });
  if (!f.file_path) throw new Error('file tidak tersedia');
  const res = await (c.fetch ?? fetch)(`${API}/file/bot${c.token}/${f.file_path}`, { signal: AbortSignal.timeout(60_000) });
  if (!res.ok) throw new Error(`unduh gagal (HTTP ${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

/** Satu pesan Telegram → Kotak Masuk (+ agenda "Perlu verifikasi" dari PDF / AGENDA PPK). Kembalikan ID undangan baru, null bila dilewati/sudah ada. */
export async function receiveTelegram(s: PpkStore, c: TgConf, m: TgIncoming): Promise<string | null> {
  if (!tgWant(m)) return null;
  if (await s.get('SELECT id FROM ppk_invitations WHERE wa_message_id = ?', [m.id])) return null;
  let file: { content: Buffer; mime: string; sha: string } | null = null; let error = '';
  const doc = tgIsDoc(m) ? m.doc : null;
  if (doc) {
    try {
      if (doc.file_size > MAX_FILE) throw new Error('lebih dari 20 MB');
      const content = await download(c, doc.file_id);
      if (!content.length || content.length > MAX_FILE) throw new Error('kosong atau lebih dari 20 MB');
      file = { content, mime: fileKind(content, doc.file_name), sha: createHash('sha256').update(content).digest('hex') };
    } catch (e) { error = `Lampiran tidak tersimpan: ${e instanceof Error ? e.message : String(e)}`; }
  }
  // shortcut: sumber disimpan 'whatsapp' (CHECK tabel lama hanya whatsapp/unggah); Telegram dikenali dari awalan ID "tg:". Tambah nilai 'telegram' bila tabel diubah lewat migrasi.
  return saveIncoming(s, { wa_message_id: m.id, from_phone: '', sender_name: m.sender_name + (m.is_group ? ` (grup ${m.chat_title || 'Telegram'})` : ''),
    text: m.text, received_at: m.received_at, file_name: doc ? doc.file_name : null }, file, error);
}
