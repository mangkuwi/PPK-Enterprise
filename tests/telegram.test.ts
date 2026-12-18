// Bot Telegram: pembaca update webhook, filter grup, balasan bot, dan alur pesan → Kotak Masuk (SQLite, fetch tiruan).
import { describe, expect, it, vi } from 'vitest';
import { isTelegramInbox, tgGroupEvent, tgMessage, tgReceipt, tgWant } from '../shared/ppk/telegram';
import { receiveTelegram, tgSendPdf } from '../electron/main/ppk/telegram';
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { sqliteStore } from '../electron/main/ppk/store';

const AGENDA = 'AGENDA PPK\nKegiatan: Rapat Koordinasi IP Transit\nTanggal: 22-12-2026\nWaktu: 13.30-15.00\nLokasi: Ruang Rapat';
const PRIVATE = { id: 555, type: 'private' };
const GROUP = { id: -1001234567890, type: 'supergroup', title: 'PPK Satelit' };
const upd = (msg: Record<string, unknown>, chat: Record<string, unknown> = PRIVATE) =>
  ({ update_id: 1, message: { message_id: 7, date: 1797000000, chat, from: { id: 555, is_bot: false, first_name: 'Budi', last_name: 'Santoso' }, ...msg } });
const PDF_DOC = { file_id: 'F1', file_name: 'Undangan Rapat.pdf', mime_type: 'application/pdf', file_size: 4000 };

describe('pembaca update Telegram', () => {
  it('membaca pesan pribadi, grup, dokumen, dan /start', () => {
    const m = tgMessage(upd({ text: 'halo' }))!;
    expect([m.id, m.chat_id, m.is_group, m.sender_name, m.text, m.start]).toEqual(['tg:555:7', 555, false, 'Budi Santoso', 'halo', null]);
    expect(m.received_at).toBe(new Date(1797000000 * 1000).toISOString());
    expect(isTelegramInbox(m.id)).toBe(true); expect(isTelegramInbox('false_1@c.us_A')).toBe(false); expect(isTelegramInbox(null)).toBe(false);
    const g = tgMessage(upd({ caption: 'undangan', document: PDF_DOC }, GROUP))!;
    expect([g.is_group, g.chat_title, g.text, g.doc?.file_name]).toEqual([true, 'PPK Satelit', 'undangan', 'Undangan Rapat.pdf']);
    expect(tgMessage(upd({ text: '/start Ab_9-x' }))!.start).toBe('Ab_9-x');
    expect(tgMessage(upd({ text: '/start' }))!.start).toBe('');
    expect(tgMessage(upd({ text: '/start abc' }, GROUP))!.start).toBeNull(); // kode hanya di chat pribadi
    expect(tgMessage({ update_id: 1, message: { message_id: 1, chat: PRIVATE, from: { id: 9, is_bot: true }, text: 'x' } })).toBeNull();
    expect(tgMessage({ update_id: 1, edited_message: {} })).toBeNull();
    expect(tgMessage(null)).toBeNull();
  });
  it('grup hanya PDF atau AGENDA PPK; chat pribadi teks atau dokumen; /start tidak disimpan', () => {
    const want = (msg: Record<string, unknown>, chat?: Record<string, unknown>) => tgWant(tgMessage(upd(msg, chat))!);
    expect(want({ text: 'siap pak' }, GROUP)).toBe(false);
    expect(want({ text: AGENDA }, GROUP)).toBe(true);
    expect(want({ document: PDF_DOC }, GROUP)).toBe(true);
    expect(want({ document: { ...PDF_DOC, mime_type: 'image/jpeg', file_name: 'x.jpg' } }, GROUP)).toBe(false);
    expect(want({ text: 'tolong cek undangan' })).toBe(true);
    expect(want({ document: { ...PDF_DOC, mime_type: 'audio/ogg', file_name: 'x.ogg' } })).toBe(false);
    expect(want({ text: '/start kode' })).toBe(false);
  });
  it('bot masuk / keluar grup', () => {
    const ev = (status: string) => ({ update_id: 2, my_chat_member: { chat: GROUP, new_chat_member: { status } } });
    expect(tgGroupEvent(ev('member'))).toEqual({ chat_id: -1001234567890, title: 'PPK Satelit', left: false });
    expect(tgGroupEvent(ev('kicked'))!.left).toBe(true);
    expect(tgGroupEvent({ my_chat_member: { chat: PRIVATE, new_chat_member: { status: 'kicked' } } })).toBeNull();
  });
  it('balasan bot menyebut agenda dan tautannya', () => {
    const t = tgReceipt({ id: 'a1', title: 'Rapat Monev', agenda_date: '2026-12-21', start_time: '09:00', end_time: '', location: 'Cikarang' }, 'https://ppk.example');
    expect(t).toContain('📌 Rapat Monev'); expect(t).toContain('Senin, 21 Desember 2026'); expect(t).toContain('09.00 – selesai WIB');
    expect(t).toContain('https://ppk.example/#/ppk/agenda/a1');
    expect(tgReceipt(null, '')).toContain('Kotak Masuk');
  });
});

describe('pesan Telegram → Kotak Masuk', () => {
  const setup = () => { const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); return { db, s: sqliteStore(db) }; };
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
  const calls: string[] = [];
  const c = { token: '123:TOKEN', fetch: (async (u: string) => {
    calls.push(u.replace('123:TOKEN', 'T'));
    if (u.endsWith('/getFile')) return Response.json({ ok: true, result: { file_path: 'documents/file_1.pdf', file_size: PDF.length } });
    if (u.includes('/file/bot')) return new Response(PDF, { status: 200 });
    return Response.json({ ok: true, result: true });
  }) as unknown as typeof fetch };

  it('pesan AGENDA PPK jadi agenda "Perlu verifikasi"; pesan sama tidak masuk dua kali', async () => {
    const { s } = setup();
    const id = await receiveTelegram(s, c, tgMessage(upd({ text: AGENDA }))!);
    expect(id).toBeTruthy();
    expect(await receiveTelegram(s, c, tgMessage(upd({ text: AGENDA }))!)).toBeNull();
    const inv = await s.get<{ status: string; sender_name: string; wa_message_id: string }>('SELECT status, sender_name, wa_message_id FROM ppk_invitations WHERE id = ?', [id]);
    expect(inv).toMatchObject({ status: 'diproses', sender_name: 'Budi Santoso', wa_message_id: 'tg:555:7' });
    const a = await s.get<{ title: string; agenda_date: string; verified_by: string | null }>('SELECT title, agenda_date, verified_by FROM ppk_agendas WHERE invitation_id = ?', [id]);
    expect(a).toEqual({ title: 'Rapat Koordinasi IP Transit', agenda_date: '2026-12-22', verified_by: null });
  });
  it('PDF dari grup diunduh lewat getFile dan disimpan; obrolan grup diabaikan', async () => {
    const { s } = setup(); calls.length = 0;
    expect(await receiveTelegram(s, c, tgMessage(upd({ message_id: 8, text: 'siap' }, GROUP))!)).toBeNull();
    const id = await receiveTelegram(s, c, tgMessage(upd({ message_id: 9, document: PDF_DOC }, GROUP))!);
    expect(calls).toEqual(['https://api.telegram.org/botT/getFile', 'https://api.telegram.org/file/botT/documents/file_1.pdf']);
    const inv = await s.get<{ sender_name: string; error_message: string }>('SELECT sender_name, error_message FROM ppk_invitations WHERE id = ?', [id]);
    expect(inv).toEqual({ sender_name: 'Budi Santoso (grup PPK Satelit)', error_message: '' });
    expect(await s.get('SELECT filename, mime_type FROM ppk_files WHERE owner_id = ?', [id])).toEqual({ filename: 'Undangan Rapat.pdf', mime_type: 'application/pdf' });
  });
  it('lampiran di atas 20 MB tidak diunduh, pesan tetap masuk dengan keterangan', async () => {
    const { s } = setup(); calls.length = 0;
    const id = await receiveTelegram(s, c, tgMessage(upd({ document: { ...PDF_DOC, file_size: 30 * 1024 * 1024 } }))!);
    expect(calls).toEqual([]);
    expect((await s.get<{ error_message: string }>('SELECT error_message FROM ppk_invitations WHERE id = ?', [id]))!.error_message).toContain('20 MB');
  });
  it('token tidak bocor di pesan galat; keterangan PDF panjang dikirim terpisah', async () => {
    const bad = { token: '123:RAHASIA', fetch: (async () => Response.json({ ok: false, description: 'Bad Request: chat not found' }, { status: 400 })) as unknown as typeof fetch };
    await expect(tgSendPdf(bad, 1, PDF, 'a.pdf', 'x')).rejects.toThrow(/chat not found/);
    await expect(tgSendPdf(bad, 1, PDF, 'a.pdf', 'x')).rejects.not.toThrow(/RAHASIA/);
    calls.length = 0;
    await tgSendPdf(c, 1, PDF, 'a.pdf', 'x'.repeat(1500));
    expect(calls).toEqual(['https://api.telegram.org/botT/sendDocument', 'https://api.telegram.org/botT/sendMessage']);
  });
});

describe('webhook /api/tg/masuk', () => {
  it('menolak rahasia salah, menautkan staf dengan kode, mendaftar grup, dan membalas tanda terima', async () => {
    vi.resetModules();
    const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db);
    vi.doMock('electron', () => ({ safeStorage: { encryptString: (t: string) => Buffer.from(t), decryptString: (b: Buffer) => b.toString() } }));
    vi.doMock('../electron/main/database', () => ({ getDb: () => db }));
    vi.doMock('../electron/main/logger', () => ({ log: () => undefined }));
    const sent: Array<{ method: string; body: Record<string, unknown> }> = [];
    vi.stubGlobal('fetch', async (u: string, init: RequestInit) => {
      const method = u.split('/').pop()!;
      sent.push({ method, body: typeof init?.body === 'string' ? JSON.parse(init.body) : {} });
      return Response.json({ ok: true, result: { message_id: 1 } });
    });
    const { setSettings, getRawSetting } = await import('../electron/main/repo');
    const { telegramWebhook } = await import('../electron/ipc/telegram');
    const staff = db.prepare("SELECT id, name FROM app_users WHERE role = 'admin'").get() as { id: string; name: string };
    setSettings(db, { tg_token_enc: Buffer.from('123:T').toString('base64'), tg_secret: 'rahasia', tg_link_codes: JSON.stringify({ KODE1: { user_id: staff.id, exp: Date.now() + 60_000 } }) });
    const post = async (body: unknown, secret = 'rahasia') => {
      let status = 0;
      const req = Object.assign([Buffer.from(JSON.stringify(body))], { headers: { 'x-telegram-bot-api-secret-token': secret }, socket: {} });
      await telegramWebhook(req as never, { writeHead: (s: number) => { status = s; }, end: () => undefined } as never);
      await new Promise((r) => setTimeout(r, 0)); // balasan bot dikirim setelah 200
      return status;
    };
    expect(await post(upd({ text: '/start KODE1' }), 'salah')).toBe(404);
    expect(sent).toEqual([]);
    expect(await post(upd({ text: '/start KODE1' }))).toBe(200);
    expect(JSON.parse(getRawSetting(db, 'tg_links')!)).toEqual({ [staff.id]: { chat_id: 555, name: 'Budi Santoso' } });
    expect(String(sent.pop()!.body.text)).toContain(`tertaut ke ${staff.name}`);
    expect(await post(upd({ text: '/start KODE1' }))).toBe(200); // sekali pakai
    expect(String(sent.pop()!.body.text)).toContain('kedaluwarsa');
    expect(await post({ update_id: 3, my_chat_member: { chat: GROUP, new_chat_member: { status: 'member' } } })).toBe(200);
    expect(JSON.parse(getRawSetting(db, 'tg_groups')!)).toEqual({ '-1001234567890': 'PPK Satelit' });
    expect(await post(upd({ message_id: 11, text: AGENDA }))).toBe(200);
    const r = sent.pop()!;
    expect([r.method, r.body.chat_id, (r.body.reply_parameters as { message_id: number }).message_id]).toEqual(['sendMessage', 555, 11]);
    expect(String(r.body.text)).toContain('📌 Rapat Koordinasi IP Transit');
    expect(await post(upd({ message_id: 12, text: 'siap' }, GROUP))).toBe(200); // obrolan grup: tidak disimpan, tidak dibalas
    expect(sent).toEqual([]);
    vi.unstubAllGlobals(); vi.doUnmock('electron'); vi.doUnmock('../electron/main/database'); vi.doUnmock('../electron/main/logger');
  });
});
