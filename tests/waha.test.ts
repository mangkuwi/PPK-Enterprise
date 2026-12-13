// WhatsApp kantor lewat WAHA: pembaca webhook, pesan agenda, tanda tangan, dan alur webhook → Kotak Masuk (SQLite, fetch tiruan).
import { describe, expect, it } from 'vitest';
import { createHmac } from 'node:crypto';
import { agendaWaText, chatDigits, wahaMessage, wantIncoming } from '../shared/ppk/waha';
import { parseAgendaMessage } from '../shared/ppk/agendaMessage';
import { chatIdOf, receiveWaha, validWahaHmac } from '../electron/main/ppk/waha';
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { sqliteStore } from '../electron/main/ppk/store';

const AGENDA = 'AGENDA PPK\nKegiatan: Rapat Koordinasi IP Transit\nTanggal: 15-12-2026\nWaktu: 09.00-11.00\nLokasi: Ruang Rapat';
const ev = (payload: Record<string, unknown>, event = 'message') => ({ event, session: 'default', payload: { id: 'false_111@lid_A1', from: '111@lid', fromMe: false, timestamp: 1797000000, body: '', hasMedia: false, ...payload } });

describe('pembaca webhook WAHA', () => {
  it('membaca chat pribadi, grup, dan menolak pesan sendiri, status, event lain', () => {
    const m = wahaMessage(ev({ body: 'halo', _data: { Info: { PushName: 'Staf A' } } }))!;
    expect([m.chat_id, m.is_group, m.sender, m.sender_name, m.text]).toEqual(['111@lid', false, '111@lid', 'Staf A', 'halo']);
    expect(m.received_at).toBe(new Date(1797000000 * 1000).toISOString());
    const g = wahaMessage(ev({ from: '120363@g.us', participant: '6281234567890@c.us', body: AGENDA }))!;
    expect([g.is_group, chatDigits(g.sender)]).toEqual([true, '6281234567890']);
    expect(wahaMessage(ev({ fromMe: true, body: 'x' }))).toBeNull();
    expect(wahaMessage(ev({ from: 'status@broadcast', body: 'x' }))).toBeNull();
    expect(wahaMessage(ev({ body: 'x' }, 'message.any'))).toBeNull();
    expect(wahaMessage(null)).toBeNull();
  });
  it('grup hanya PDF atau AGENDA PPK; chat pribadi teks atau dokumen', () => {
    const pdf = { url: 'http://localhost:3000/api/files/a.pdf', mimetype: 'application/pdf', filename: 'Undangan.pdf' };
    const want = (p: Record<string, unknown>) => wantIncoming(wahaMessage(ev(p))!);
    expect(want({ from: '1@g.us', body: 'siap pak' })).toBe(false);
    expect(want({ from: '1@g.us', body: AGENDA })).toBe(true);
    expect(want({ from: '1@g.us', hasMedia: true, media: pdf })).toBe(true);
    expect(want({ from: '1@g.us', hasMedia: true, media: { ...pdf, mimetype: 'image/jpeg', filename: 'x.jpg' } })).toBe(false);
    expect(want({ body: 'tolong cek undangan' })).toBe(true);
    expect(want({ hasMedia: true, media: { mimetype: 'audio/ogg', filename: '' } })).toBe(false);
  });
  it('pesan agenda keluar terbaca lagi sebagai AGENDA PPK', () => {
    const t = agendaWaText({ title: 'Rapat Monev', agenda_date: '2026-12-15', start_time: '09:00', end_time: '11:30', location: 'Cikarang', organizer: '', meeting_url: 'https://zoom.us/j/1',
      pic: { id: 'u1', name: 'Budi' }, support: [{ id: 'u2', name: 'Ani' }] });
    expect(t).toContain('PIC: Budi'); expect(t).toContain('Staf ikut: Ani');
    const r = parseAgendaMessage(t)!;
    expect([r.title, r.agenda_date, r.start_time, r.end_time, r.location, r.meeting_url]).toEqual(['Rapat Monev', '2026-12-15', '09:00', '11:30', 'Cikarang', 'https://zoom.us/j/1']);
    expect(r.invalid).toEqual([]);
    expect(parseAgendaMessage(agendaWaText({ title: 'X', agenda_date: '2026-12-15', start_time: '13:00', end_time: '', location: '', organizer: '', meeting_url: '', pic: null, support: [] }))!.start_time).toBe('13:00');
  });
  it('tanda tangan HMAC-SHA512 dan chatId', () => {
    const raw = Buffer.from('{"a":1}');
    const sig = createHmac('sha512', 'k').update(raw).digest('hex');
    expect(validWahaHmac(raw, sig, 'k')).toBe(true);
    expect(validWahaHmac(Buffer.from('{"a":2}'), sig, 'k')).toBe(false);
    expect(validWahaHmac(raw, undefined, 'k')).toBe(false);
    expect(validWahaHmac(raw, 'zz', 'k')).toBe(false);
    expect([chatIdOf('6281234567890'), chatIdOf('120363@g.us')]).toEqual(['6281234567890@c.us', '120363@g.us']);
  });
});

describe('webhook WAHA → Kotak Masuk', () => {
  const setup = () => { const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); return { db, s: sqliteStore(db) }; };
  const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n');
  const fetched: string[] = [];
  const c = { url: 'http://127.0.0.1:3000', key: 'kunci', fetch: (async (u: string, init: RequestInit) => {
    fetched.push(`${u} ${(init.headers as Record<string, string>)['X-Api-Key']}`);
    return new Response(PDF, { status: 200 });
  }) as unknown as typeof fetch };

  it('pesan AGENDA PPK jadi agenda "Perlu verifikasi"; pesan sama tidak masuk dua kali', async () => {
    const { s } = setup();
    expect(await receiveWaha(s, c, ev({ body: AGENDA, _data: { Info: { PushName: 'Staf A' } } }))).toBe(true);
    expect(await receiveWaha(s, c, ev({ body: AGENDA }))).toBe(false);
    const inv = await s.get<{ id: string; status: string; sender_name: string; source: string }>('SELECT id, status, sender_name, source FROM ppk_invitations');
    expect(inv).toMatchObject({ status: 'diproses', sender_name: 'Staf A', source: 'whatsapp' });
    const a = await s.get<{ title: string; agenda_date: string; verified_by: string | null }>('SELECT title, agenda_date, verified_by FROM ppk_agendas WHERE invitation_id = ?', [inv!.id]);
    expect(a).toEqual({ title: 'Rapat Koordinasi IP Transit', agenda_date: '2026-12-15', verified_by: null });
  });
  it('PDF dari grup diunduh dari WAHA (path saja, dengan kunci) dan disimpan; obrolan grup diabaikan', async () => {
    const { s } = setup(); fetched.length = 0;
    expect(await receiveWaha(s, c, ev({ id: 'g1', from: '1@g.us', participant: '6281234567890@c.us', body: 'siap' }))).toBe(false);
    expect(await receiveWaha(s, c, ev({ id: 'g2', from: '1@g.us', participant: '6281234567890@c.us', hasMedia: true,
      media: { url: 'http://evil.example/api/files/g2.pdf', mimetype: 'application/pdf', filename: 'Undangan.pdf' } }))).toBe(true);
    expect(fetched).toEqual(['http://127.0.0.1:3000/api/files/g2.pdf kunci']);
    const f = await s.get<{ filename: string; size_bytes: number }>("SELECT filename, size_bytes FROM ppk_files WHERE owner_type = 'undangan'");
    expect(f).toEqual({ filename: 'Undangan.pdf', size_bytes: PDF.length });
    expect((await s.get<{ sender_phone: string; sender_name: string }>('SELECT sender_phone, sender_name FROM ppk_invitations'))).toEqual({ sender_phone: '6281234567890', sender_name: '+6281234567890 (grup)' });
  });
  it('lampiran gagal diunduh: pesan tetap masuk berstatus gagal', async () => {
    const { s } = setup();
    expect(await receiveWaha(s, c, ev({ id: 'x1', hasMedia: true, media: { url: null, mimetype: 'application/pdf', filename: 'a.pdf', error: { message: 'timeout' } } }))).toBe(true);
    const inv = await s.get<{ status: string; error_message: string }>('SELECT status, error_message FROM ppk_invitations');
    expect(inv!.status).toBe('gagal'); expect(inv!.error_message).toMatch(/Lampiran tidak tersimpan/);
  });
});
