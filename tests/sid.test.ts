import { describe, expect, it } from 'vitest';
import { sidShorten, sidTest } from '../electron/main/sid';
import type { Fetch } from '../electron/main/zoom';

const conf = { auth_id: 'id1', auth_key: 'key1' };
const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
function fake(...answers: Array<ReturnType<typeof json> | Error>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const f: Fetch = async (url, init) => { calls.push({ url, ...init }); const a = answers.shift(); if (!a) throw new Error('tak terduga'); if (a instanceof Error) throw a; return a; };
  return { f, calls };
}
const created = json(200, { code: 200, message: 'link_created', data: { id: 777, short: '1JTi' } });
const zoomUrl = 'https://us06web.zoom.us/j/855?pwd=abc';

describe('s.id', () => {
  it('alias tersedia → buat link → ganti kode ke alias; header kredensial terkirim', async () => {
    const { f, calls } = fake(json(200, { message: 'available' }), created, json(200, { message: 'link_updated', data: { short: 'Surat_Undangan_Monev' } }));
    expect(await sidShorten(conf, f, { long_url: zoomUrl, alias: 'Surat_Undangan_Monev' })).toEqual({ short_url: 's.id/Surat_Undangan_Monev', alias_applied: true });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST https://api.s.id/v1/links/available', 'POST https://api.s.id/v1/links', 'POST https://api.s.id/v1/links/777']);
    expect(calls[1].headers).toMatchObject({ 'X-Auth-Id': 'id1', 'X-Auth-Key': 'key1' });
    expect(JSON.parse(calls[2].body!)).toEqual({ long_url: zoomUrl, short: 'Surat_Undangan_Monev' });
  });
  it('nama sudah dipakai: ditolak sebelum link dibuat', async () => {
    const { f, calls } = fake(json(422, { message: 'Name Not Available' }));
    await expect(sidShorten(conf, f, { long_url: zoomUrl, alias: 'Rapat' })).rejects.toThrow(/s.id\/Rapat" sudah dipakai/);
    expect(calls).toHaveLength(1);
  });
  it('alias gagal dipasang: link kode acak tetap dikembalikan', async () => {
    expect(await sidShorten(conf, fake(json(200, {}), created, json(500, {})).f, { long_url: zoomUrl, alias: 'Rapat' })).toEqual({ short_url: 's.id/1JTi', alias_applied: false });
    expect(await sidShorten(conf, fake(created).f, { long_url: zoomUrl })).toEqual({ short_url: 's.id/1JTi', alias_applied: false });
  });
  it('validasi masukan, kredensial salah, dan timeout', async () => {
    await expect(sidShorten(conf, fake().f, { long_url: 'zoom.us/j/1' })).rejects.toThrow(/https:\/\//);
    await expect(sidShorten(conf, fake().f, { long_url: zoomUrl, alias: 'ada spasi' })).rejects.toThrow(/huruf, angka/);
    await expect(sidTest(conf, fake(json(401, {})).f)).rejects.toThrow(/menolak kredensial \(401\)/);
    await expect(sidTest(conf, fake(json(403, { message: 'API access disabled' })).f)).rejects.toThrow(/\(403: API access disabled\).*API v1/);
    const hang: Fetch = (_u, init) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason)));
    await expect(sidTest(conf, hang, 50)).rejects.toThrow(/s.id tidak merespons/);
  });
});
