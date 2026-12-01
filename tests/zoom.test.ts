import { afterEach, describe, expect, it } from 'vitest';
import { zoomDuration, zoomMeetingBody } from '@shared/zoom';
import { resetZoomToken, zoomCreateMeeting, zoomTest, type Fetch } from '../electron/main/zoom';

const conf = { account_id: 'acc1', client_id: 'cid', client_secret: 'sec', host_email: 'zoom@kantor.go.id' };
const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });

/** Zoom tiruan: mencatat panggilan, menjawab dari antrean. */
function fake(...answers: Array<ReturnType<typeof json> | Error>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const f: Fetch = async (url, init) => { calls.push({ url, ...init }); const a = answers.shift(); if (!a) throw new Error('tak terduga'); if (a instanceof Error) throw a; return a; };
  return { f, calls };
}
const token = json(200, { access_token: 'tok1', expires_in: 3600 });
const meeting = json(201, { id: 85512345678, join_url: 'https://us06web.zoom.us/j/85512345678?pwd=abc', password: 'x1Y2' });

afterEach(() => resetZoomToken());

describe('Zoom: isi meeting', () => {
  it('waktu lokal WIB, durasi dari jam selesai, default 60 menit', () => {
    const b = zoomMeetingBody({ topic: '  Rapat   Pembahasan Kontrak ', date: '2026-12-07', start_time: '10:00', end_time: '12:30' });
    expect(b).toMatchObject({ topic: 'Rapat Pembahasan Kontrak', type: 2, start_time: '2026-12-07T10:00:00', timezone: 'Asia/Jakarta', duration: 150 });
    expect(zoomDuration('10:00')).toBe(60);
    expect(zoomDuration('10:00', '09:00')).toBe(60); // "s.d. Selesai" / jam salah
    expect(zoomMeetingBody({ topic: 'x'.repeat(300), date: '2026-12-07', start_time: '08:00' }).topic).toHaveLength(200);
  });
  it('menolak isian kosong sebelum menghubungi Zoom', () => {
    expect(() => zoomMeetingBody({ topic: ' ', date: '2026-12-07', start_time: '10:00' })).toThrow(/judul/);
    expect(() => zoomMeetingBody({ topic: 'R', date: '', start_time: '10:00' })).toThrow(/tanggal/);
    expect(() => zoomMeetingBody({ topic: 'R', date: '2026-12-07', start_time: '25:00' })).toThrow(/jam mulai/);
  });
});

describe('Zoom: klien API', () => {
  it('token Server-to-Server lalu buat meeting di akun host; token dipakai ulang', async () => {
    const { f, calls } = fake(token, meeting, meeting);
    const m = await zoomCreateMeeting(conf, f, { topic: 'Rapat', date: '2026-12-07', start_time: '10:00' });
    expect(m).toEqual({ id: '85512345678', join_url: 'https://us06web.zoom.us/j/85512345678?pwd=abc', password: 'x1Y2', start_time: '2026-12-07T10:00:00', duration: 60 });
    expect(calls[0].url).toBe('https://zoom.us/oauth/token?grant_type=account_credentials&account_id=acc1');
    expect(calls[0].headers.Authorization).toBe(`Basic ${Buffer.from('cid:sec').toString('base64')}`);
    expect(calls[1].url).toBe('https://api.zoom.us/v2/users/zoom%40kantor.go.id/meetings');
    expect(calls[1].headers.Authorization).toBe('Bearer tok1');
    expect(JSON.parse(calls[1].body!).timezone).toBe('Asia/Jakarta');
    await zoomCreateMeeting(conf, f, { topic: 'Rapat 2', date: '2026-12-08', start_time: '09:00' });
    expect(calls.filter((c) => c.url.includes('oauth'))).toHaveLength(1);
  });
  it('token kedaluwarsa (401) diulang sekali dengan token baru', async () => {
    const { f, calls } = fake(token, json(401, { code: 124, message: 'Invalid access token.' }), json(200, { access_token: 'tok2', expires_in: 3600 }), meeting);
    await zoomCreateMeeting(conf, f, { topic: 'Rapat', date: '2026-12-07', start_time: '10:00' });
    expect(calls[3].headers.Authorization).toBe('Bearer tok2');
  });
  it('pesan jelas untuk kredensial salah, host tidak ada, batas permintaan, dan timeout', async () => {
    await expect(zoomTest(conf, fake(json(400, { reason: 'Invalid client_id or client_secret' })).f)).rejects.toThrow(/Kredensial Zoom ditolak/);
    await expect(zoomTest(conf, fake(token, json(404, { code: 1001, message: 'User does not exist' })).f)).rejects.toThrow(/zoom@kantor.go.id" tidak ditemukan/);
    resetZoomToken();
    await expect(zoomCreateMeeting(conf, fake(token, json(429, {})).f, { topic: 'R', date: '2026-12-07', start_time: '10:00' })).rejects.toThrow(/Batas permintaan/);
    resetZoomToken();
    const timeout = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
    await expect(zoomCreateMeeting(conf, fake(timeout).f, { topic: 'R', date: '2026-12-07', start_time: '10:00' })).rejects.toThrow(/tidak merespons dalam 15 detik/);
  });
  it('timeout sungguhan membatalkan permintaan yang menggantung', async () => {
    const hang: Fetch = (_u, init) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason)));
    await expect(zoomTest(conf, hang, 50)).rejects.toThrow(/tidak merespons/);
  });
  it('meeting tidak dibuat ulang otomatis bila Zoom gagal (hindari meeting ganda)', async () => {
    const { f, calls } = fake(token, json(500, { message: 'server error' }));
    await expect(zoomCreateMeeting(conf, f, { topic: 'R', date: '2026-12-07', start_time: '10:00' })).rejects.toThrow(/Zoom menolak pembuatan meeting \(500\)/);
    expect(calls).toHaveLength(2);
  });
});
