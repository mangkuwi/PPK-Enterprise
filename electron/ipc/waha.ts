import type http from 'node:http';
import { z } from 'zod';
import { handle } from './handle';
import * as S from './schemas';
import { getDb } from '../main/database';
import { log } from '../main/logger';
import { ppkAudit, requirePpk } from '../main/ppk/access';
import { getAgenda } from '../main/ppk/agenda';
import { ppkActor, ppkStore } from '../main/ppk/server';
import { receiveWaha, validWahaHmac, wahaConf, wahaConnect, wahaGroups, wahaLogout, wahaQr, wahaSendPdf, wahaSendText, wahaStatus, type WahaConf } from '../main/ppk/waha';

const store = () => ppkStore(getDb());
const actor = () => ppkActor(getDb());
function conf(): WahaConf {
  const c = wahaConf();
  if (!c) throw new Error('WhatsApp kantor (WAHA) hanya tersedia di server VPS.');
  return c;
}
async function ready(): Promise<WahaConf> {
  const c = conf(); const st = await wahaStatus(c);
  if (st.status !== 'WORKING') throw new Error('Nomor WhatsApp kantor belum terhubung. Administrator menghubungkannya di Kotak Masuk WhatsApp.');
  return c;
}

/** Webhook dari WAHA. Hanya dari kontainer WAHA di jaringan yang sama (tanpa X-Forwarded-For dari Caddy) dan bertanda tangan HMAC. */
export async function wahaWebhook(req: http.IncomingMessage, res: http.ServerResponse) {
  const c = wahaConf();
  const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress ?? '') && !req.headers['x-forwarded-for'];
  const chunks: Buffer[] = []; let size = 0;
  for await (const ch of req) { size += (ch as Buffer).length; if (size > 1024 * 1024) { res.writeHead(413); res.end(); return; } chunks.push(ch as Buffer); }
  const raw = Buffer.concat(chunks);
  if (!c || !local || !validWahaHmac(raw, req.headers['x-webhook-hmac'] as string | undefined, c.key)) { res.writeHead(404); res.end(); return; }
  try {
    if (await receiveWaha(store(), c, JSON.parse(raw.toString('utf8')))) log('info', 'Pesan WhatsApp baru masuk Kotak Masuk');
    res.writeHead(200); res.end();
  } catch (e) {
    log('error', 'Webhook WAHA', e); // 500 = WAHA mengirim ulang; pesan yang sama tidak tersimpan dua kali
    res.writeHead(500); res.end();
  }
}

export function registerWahaHandlers() {
  handle('ppk:wa:status', S.empty, async () => {
    await requirePpk(store(), actor(), 'read');
    const c = wahaConf();
    return c ? wahaStatus(c) : { available: false, status: 'TIDAK_TERSEDIA', me: null, error: '' };
  });
  handle('ppk:wa:connect', S.empty, async () => {
    await requirePpk(store(), actor(), 'roles');
    const st = await wahaConnect(conf());
    await ppkAudit(store(), actor(), 'whatsapp.connect', 'settings', null, { status: st.status });
    return st;
  });
  handle('ppk:wa:qr', S.empty, async () => { await requirePpk(store(), actor(), 'roles'); return wahaQr(conf()); });
  handle('ppk:wa:logout', S.empty, async () => {
    await requirePpk(store(), actor(), 'roles');
    await wahaLogout(conf());
    await ppkAudit(store(), actor(), 'whatsapp.logout', 'settings', null, {});
    return true;
  });

  /** Penerima untuk satu agenda: PIC dan staf ikut (nomor dari Akun Staf) + grup yang diikuti nomor kantor. */
  handle('ppk:wa:targets', z.object({ agenda_id: S.id }), async ({ agenda_id }) => {
    const s = store(); const a = await getAgenda(s, actor(), agenda_id);
    await requirePpk(s, actor(), 'write');
    const ids = [...(a.pic ? [a.pic.id] : []), ...a.support.map((x) => x.id)];
    const phones = ids.length ? await s.all<{ user_id: string; phone: string }>(`SELECT user_id, phone FROM ppk_user_phones WHERE user_id IN (${ids.map(() => '?').join(',')})`, ids) : [];
    const people = [...(a.pic ? [{ ...a.pic, role: 'PIC' }] : []), ...a.support.map((x) => ({ ...x, role: 'Ikut rapat' }))]
      .map((p) => ({ id: p.id, name: p.name, role: p.role, phone: phones.find((x) => x.user_id === p.id)?.phone ?? null }));
    const pdf = a.invitation_id ? await s.get<{ filename: string }>("SELECT filename FROM ppk_files WHERE owner_type = 'undangan' AND owner_id = ? AND mime_type = 'application/pdf' ORDER BY created_at LIMIT 1", [a.invitation_id]) : null;
    return { people, groups: await wahaGroups(await ready()), pdf: pdf?.filename ?? null };
  });

  // Kirim satu per satu; yang gagal dilaporkan, tidak ada kirim ulang otomatis. Nomor penerima dari database, bukan dari browser.
  handle('ppk:wa:sendAgenda', z.object({ agenda_id: S.id, text: z.string().trim().min(1).max(4000), user_ids: z.array(S.id).max(50), group_ids: z.array(z.string().regex(/^[\w.-]{5,60}@g\.us$/)).max(20), attach_pdf: z.boolean() }), async (i) => {
    const s = store(); const who = actor();
    await requirePpk(s, who, 'write');
    const a = await getAgenda(s, who, i.agenda_id);
    if (!i.user_ids.length && !i.group_ids.length) throw new Error('Pilih minimal satu penerima.');
    const c = await ready();
    const people = i.user_ids.length ? await s.all<{ user_id: string; phone: string; name: string }>(
      `SELECT p.user_id, p.phone, u.name FROM ppk_user_phones p JOIN app_users u ON u.id = p.user_id WHERE p.user_id IN (${i.user_ids.map(() => '?').join(',')})`, i.user_ids) : [];
    const pdf = i.attach_pdf && a.invitation_id ? await s.get<{ filename: string; content: Buffer }>("SELECT filename, content FROM ppk_files WHERE owner_type = 'undangan' AND owner_id = ? AND mime_type = 'application/pdf' ORDER BY created_at LIMIT 1", [a.invitation_id]) : null;
    const targets = [...people.map((p) => ({ to: p.phone, label: p.name })), ...i.group_ids.map((g) => ({ to: g, label: 'grup' }))];
    const sent: string[] = []; const failed: Array<{ label: string; error: string }> = [];
    for (const t of targets) {
      try {
        if (pdf) await wahaSendPdf(c, t.to, Buffer.from(pdf.content), pdf.filename, i.text); else await wahaSendText(c, t.to, i.text);
        sent.push(t.label);
      } catch (e) { failed.push({ label: t.label, error: e instanceof Error ? e.message : String(e) }); }
    }
    await ppkAudit(s, who, 'agenda.whatsapp', 'ppk_agendas', a.id, { sent, failed, groups: i.group_ids.length, pdf: pdf?.filename ?? null });
    return { sent: sent.length, failed };
  });
}
