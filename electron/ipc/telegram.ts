import type http from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { safeStorage } from 'electron';
import { z } from 'zod';
import { handle } from './handle';
import * as S from './schemas';
import { getDb } from '../main/database';
import { log } from '../main/logger';
import { deleteSetting, getRawSetting, setSettings } from '../main/repo';
import { ppkAudit, requirePpk } from '../main/ppk/access';
import { getAgenda } from '../main/ppk/agenda';
import { ppkActor, ppkStore } from '../main/ppk/server';
import { receiveTelegram, tgDeleteWebhook, tgGetMe, tgSendPdf, tgSendText, tgSetWebhook, tgWebhookInfo, type TgConf } from '../main/ppk/telegram';
import { TG_HELP, tgGroupEvent, tgMessage, tgReceipt } from '@shared/ppk/telegram';

const store = () => ppkStore(getDb());
const actor = () => ppkActor(getDb());
const TOKEN = 'tg_token_enc', BOT = 'tg_bot', SECRET = 'tg_secret', LINKS = 'tg_links', CODES = 'tg_link_codes', GROUPS = 'tg_groups';
type Links = Record<string, { chat_id: number; name: string }>;
type Codes = Record<string, { user_id: string; exp: number }>;
type Groups = Record<string, string>;
const CODE_DAYS = 7;

// shortcut: tautan staf, kode, dan grup disimpan sebagai JSON di tabel settings (tanpa migrasi, satu proses server); pindah ke tabel bila dipakai banyak server.
const getJson = <T>(key: string): T => { try { return JSON.parse(getRawSetting(getDb(), key) ?? '{}') as T; } catch { return {} as T; } };
const setJson = (key: string, v: unknown) => setSettings(getDb(), { [key]: JSON.stringify(v) });

/** Alamat publik HTTPS server (dari docker-compose: https://DOMAIN). Telegram hanya mengirim webhook ke HTTPS. */
const publicUrl = () => (process.env.PPK_PUBLIC_URL ?? '').replace(/\/+$/, '');
function tgConf(): TgConf | null {
  const enc = getRawSetting(getDb(), TOKEN);
  return enc ? { token: safeStorage.decryptString(Buffer.from(enc, 'base64')) } : null;
}
function ready(): TgConf {
  const c = tgConf();
  if (!c) throw new Error('Bot Telegram belum dihubungkan. Administrator menghubungkannya di Kotak Masuk.');
  return c;
}
const bot = () => getJson<{ id?: number; username?: string; since?: string }>(BOT);

function sameSecret(got: string | undefined, want: string | null) {
  if (!got || !want) return false;
  const a = Buffer.from(got), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Satu update dari Telegram. Kembalikan teks balasan (atau null) untuk dikirim ke chat asal. */
async function onUpdate(c: TgConf, update: unknown): Promise<{ chat: number; text: string; reply_to?: number } | null> {
  const g = tgGroupEvent(update);
  if (g) {
    const groups = getJson<Groups>(GROUPS);
    if (g.left) delete groups[g.chat_id]; else groups[g.chat_id] = g.title || 'Grup Telegram';
    setJson(GROUPS, groups);
    return null;
  }
  const m = tgMessage(update);
  if (!m) return null;
  const msgId = Number(m.id.split(':')[2]);
  if (m.is_group) {
    const groups = getJson<Groups>(GROUPS);
    if (groups[m.chat_id] !== (m.chat_title || 'Grup Telegram')) { groups[m.chat_id] = m.chat_title || 'Grup Telegram'; setJson(GROUPS, groups); }
  }
  if (m.start !== null) {
    if (!m.start) return { chat: m.chat_id, text: TG_HELP };
    const codes = getJson<Codes>(CODES); const code = codes[m.start];
    if (!code || code.exp < Date.now()) return { chat: m.chat_id, text: 'Kode tautan sudah dipakai atau kedaluwarsa. Minta administrator membuat tautan baru di Pengaturan PPK → Akun Staf.' };
    delete codes[m.start]; setJson(CODES, codes);
    const user = await store().get<{ name: string }>('SELECT name FROM app_users WHERE id = ?', [code.user_id]);
    if (!user) return { chat: m.chat_id, text: 'Akun staf untuk kode ini tidak ditemukan.' };
    const links = getJson<Links>(LINKS);
    for (const [uid, l] of Object.entries(links)) if (l.chat_id === m.chat_id) delete links[uid]; // satu akun Telegram = satu staf
    links[code.user_id] = { chat_id: m.chat_id, name: m.sender_name };
    setJson(LINKS, links);
    log('info', 'Akun Telegram staf ditautkan');
    return { chat: m.chat_id, text: `✅ Akun Telegram tertaut ke ${user.name} di PPK Management. Agenda untuk Anda akan dikirim ke sini.\n\n${TG_HELP.split('\n\n').slice(1).join('\n\n')}` };
  }
  const s = store();
  const invId = await receiveTelegram(s, c, m);
  if (!invId) return m.is_group || (await s.get('SELECT 1 FROM ppk_invitations WHERE wa_message_id = ?', [m.id])) ? null : { chat: m.chat_id, text: TG_HELP };
  const a = await s.get<{ id: string; title: string; agenda_date: string; start_time: string; end_time: string; location: string }>(
    'SELECT id, title, agenda_date, start_time, end_time, location FROM ppk_agendas WHERE invitation_id = ? AND deleted_at IS NULL ORDER BY created_at LIMIT 1', [invId]);
  return { chat: m.chat_id, text: tgReceipt(a ?? null, publicUrl()), reply_to: msgId };
}

/** Webhook Telegram (lewat Caddy, HTTPS). Hanya diterima dengan rahasia yang kita daftarkan saat setWebhook. */
export async function telegramWebhook(req: http.IncomingMessage, res: http.ServerResponse) {
  const chunks: Buffer[] = []; let size = 0;
  for await (const ch of req) { size += (ch as Buffer).length; if (size > 1024 * 1024) { res.writeHead(413); res.end(); return; } chunks.push(ch as Buffer); }
  const c = tgConf();
  if (!c || !sameSecret(req.headers['x-telegram-bot-api-secret-token'] as string | undefined, getRawSetting(getDb(), SECRET))) { res.writeHead(404); res.end(); return; }
  let reply: Awaited<ReturnType<typeof onUpdate>>;
  try { reply = await onUpdate(c, JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) {
    log('error', 'Webhook Telegram', e); // 500 = Telegram mengirim ulang; pesan yang sama tidak tersimpan dua kali
    res.writeHead(500); res.end(); return;
  }
  res.writeHead(200); res.end();
  if (reply) tgSendText(c, reply.chat, reply.text, reply.reply_to).catch((e) => log('error', 'Balasan bot Telegram gagal', e));
}

export function registerTelegramHandlers() {
  handle('ppk:tg:status', S.empty, async () => {
    await requirePpk(store(), actor(), 'read');
    const c = tgConf(); const b = bot();
    const last = await store().get<{ at: string | null }>("SELECT MAX(received_at) AS at FROM ppk_invitations WHERE wa_message_id LIKE 'tg:%'", []);
    let webhook_error = '';
    if (c) { try { const w = await tgWebhookInfo(c); webhook_error = w.url ? (w.last_error_message ?? '') : 'Webhook belum terpasang. Tekan Ganti token lalu simpan ulang.'; } catch (e) { webhook_error = e instanceof Error ? e.message : String(e); } }
    return { available: !!publicUrl(), connected: !!c, username: c ? b.username ?? '' : '', since: c ? b.since ?? '' : '', groups: Object.keys(getJson<Groups>(GROUPS)).length,
      linked: Object.keys(getJson<Links>(LINKS)).length, last_message_at: last?.at ?? null, webhook_error };
  });

  handle('ppk:tg:configure', z.object({ token: z.string().trim().regex(/^\d{5,15}:[\w-]{30,60}$/, 'Format token tidak dikenali. Salin token lengkap dari @BotFather.') }), async ({ token }) => {
    await requirePpk(store(), actor(), 'roles');
    const url = publicUrl();
    if (!url) throw new Error('Bot Telegram hanya bisa dihubungkan di server VPS (butuh alamat HTTPS publik).');
    const c = { token }; const me = await tgGetMe(c);
    const secret = randomBytes(24).toString('hex');
    await tgSetWebhook(c, `${url}/api/tg/masuk`, secret);
    setSettings(getDb(), { [TOKEN]: safeStorage.encryptString(token).toString('base64'), [SECRET]: secret,
      [BOT]: JSON.stringify({ id: me.id, username: me.username, since: new Date().toISOString() }) });
    await ppkAudit(store(), actor(), 'telegram.connect', 'settings', null, { bot: me.username });
    return { username: me.username };
  });

  handle('ppk:tg:disconnect', S.empty, async () => {
    await requirePpk(store(), actor(), 'roles');
    const c = tgConf();
    if (c) await tgDeleteWebhook(c).catch(() => undefined); // token mungkin sudah dicabut di BotFather; tetap hapus dari server
    deleteSetting(getDb(), TOKEN); deleteSetting(getDb(), SECRET);
    await ppkAudit(store(), actor(), 'telegram.disconnect', 'settings', null, { bot: bot().username ?? '' });
    return true;
  });

  /** Tautan t.me sekali pakai (7 hari) untuk satu staf; staf membuka lalu menekan Start. */
  handle('ppk:tg:linkCode', z.object({ user_id: S.id }), async ({ user_id }) => {
    await requirePpk(store(), actor(), 'accounts');
    const b = bot();
    if (!tgConf() || !b.username) throw new Error('Hubungkan bot Telegram dulu di Kotak Masuk.');
    if (!await store().get('SELECT 1 FROM app_users WHERE id = ? AND is_active = 1', [user_id])) throw new Error('Akun staf tidak ditemukan atau nonaktif.');
    const now = Date.now(); const codes = Object.fromEntries(Object.entries(getJson<Codes>(CODES)).filter(([, v]) => v.exp > now && v.user_id !== user_id));
    const code = randomBytes(12).toString('base64url');
    codes[code] = { user_id, exp: now + CODE_DAYS * 86_400_000 };
    setJson(CODES, codes);
    return { url: `https://t.me/${b.username}?start=${code}`, days: CODE_DAYS };
  });

  handle('ppk:tg:links', S.empty, async () => {
    await requirePpk(store(), actor(), 'accounts');
    return Object.fromEntries(Object.entries(getJson<Links>(LINKS)).map(([uid, l]) => [uid, l.name]));
  });

  handle('ppk:tg:unlink', z.object({ user_id: S.id }), async ({ user_id }) => {
    await requirePpk(store(), actor(), 'accounts');
    const links = getJson<Links>(LINKS); delete links[user_id]; setJson(LINKS, links);
    await ppkAudit(store(), actor(), 'telegram.unlink', 'app_users', user_id, {});
    return true;
  });

  /** Penerima untuk satu agenda: PIC dan staf ikut (yang sudah menautkan Telegram) + grup yang berisi bot. */
  handle('ppk:tg:targets', z.object({ agenda_id: S.id }), async ({ agenda_id }) => {
    const s = store(); const a = await getAgenda(s, actor(), agenda_id);
    await requirePpk(s, actor(), 'write');
    ready();
    const links = getJson<Links>(LINKS);
    const people = [...(a.pic ? [{ ...a.pic, role: 'PIC' }] : []), ...a.support.map((x) => ({ ...x, role: 'Ikut rapat' }))]
      .map((p) => ({ id: p.id, name: p.name, role: p.role, linked: !!links[p.id] }));
    const groups = Object.entries(getJson<Groups>(GROUPS)).map(([id, name]) => ({ id, name }));
    const pdf = a.invitation_id ? await s.get<{ filename: string }>("SELECT filename FROM ppk_files WHERE owner_type = 'undangan' AND owner_id = ? AND mime_type = 'application/pdf' ORDER BY created_at LIMIT 1", [a.invitation_id]) : null;
    return { people, groups, pdf: pdf?.filename ?? null };
  });

  // Kirim satu per satu; yang gagal dilaporkan. Chat tujuan diambil dari server (tautan staf / grup terdaftar), bukan dari browser.
  handle('ppk:tg:sendAgenda', z.object({ agenda_id: S.id, text: z.string().trim().min(1).max(4000), user_ids: z.array(S.id).max(50), group_ids: z.array(z.string().regex(/^-?\d{5,20}$/)).max(20), attach_pdf: z.boolean() }), async (i) => {
    const s = store(); const who = actor();
    await requirePpk(s, who, 'write');
    const a = await getAgenda(s, who, i.agenda_id);
    if (!i.user_ids.length && !i.group_ids.length) throw new Error('Pilih minimal satu penerima.');
    const c = ready(); const links = getJson<Links>(LINKS); const groups = getJson<Groups>(GROUPS);
    const text = i.text.replace(/\*/g, ''); // tanda tebal WhatsApp tidak berlaku di Telegram teks biasa
    const pdf = i.attach_pdf && a.invitation_id ? await s.get<{ filename: string; content: Buffer }>("SELECT filename, content FROM ppk_files WHERE owner_type = 'undangan' AND owner_id = ? AND mime_type = 'application/pdf' ORDER BY created_at LIMIT 1", [a.invitation_id]) : null;
    const names = new Map((i.user_ids.length ? await s.all<{ id: string; name: string }>(`SELECT id, name FROM app_users WHERE id IN (${i.user_ids.map(() => '?').join(',')})`, i.user_ids) : []).map((u) => [u.id, u.name]));
    const targets = [...i.user_ids.map((u) => ({ to: links[u]?.chat_id, label: names.get(u) ?? 'staf' })), ...i.group_ids.map((g) => ({ to: groups[g] ? Number(g) : undefined, label: groups[g] ?? 'grup' }))];
    const sent: string[] = []; const failed: Array<{ label: string; error: string }> = [];
    for (const t of targets) {
      if (!t.to) { failed.push({ label: t.label, error: 'belum menautkan Telegram / grup tidak terdaftar' }); continue; }
      try {
        if (pdf) await tgSendPdf(c, t.to, Buffer.from(pdf.content), pdf.filename, text); else await tgSendText(c, t.to, text);
        sent.push(t.label);
      } catch (e) { failed.push({ label: t.label, error: e instanceof Error ? e.message : String(e) }); }
    }
    await ppkAudit(s, who, 'agenda.telegram', 'ppk_agendas', a.id, { sent, failed, groups: i.group_ids.length, pdf: pdf?.filename ?? null });
    return { sent: sent.length, failed };
  });
}
