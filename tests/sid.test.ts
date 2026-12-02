import { describe, expect, it } from 'vitest';
import { sidShorten, sidTest } from '../electron/main/sid';
import type { Fetch } from '../electron/main/zoom';

const conf = { api_key: 'sk_live_abc' };
const json = (status: number, body: unknown) => ({ ok: status < 300, status, json: async () => body });
function fake(...answers: Array<ReturnType<typeof json> | Error>) {
  const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
  const f: Fetch = async (url, init) => { calls.push({ url, ...init }); const a = answers.shift(); if (!a) throw new Error('tak terduga'); if (a instanceof Error) throw a; return a; };
  return { f, calls };
}
const zoomUrl = 'https://us06web.zoom.us/j/855?pwd=abc';
const created = (short: string) => json(200, { message: 'link_created', data: { id: 1, short, short_url: `https://s.id/${short}` } });

describe('s.id API v2', () => {
  it('cek nama → buat dengan custom_slug; Bearer API key terkirim', async () => {
    const { f, calls } = fake(json(200, {}), created('Surat_Undangan_Monev'));
    expect(await sidShorten(conf, f, { long_url: zoomUrl, alias: 'Surat_Undangan_Monev' })).toEqual({ short_url: 's.id/Surat_Undangan_Monev', alias_applied: true });
    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual(['POST https://api.s.id/v2/links/available', 'POST https://api.s.id/v2/links']);
    expect(calls[1].headers.Authorization).toBe('Bearer sk_live_abc');
    expect(JSON.parse(calls[1].body!)).toEqual({ long_url: zoomUrl, custom_slug: 'Surat_Undangan_Monev' });
  });
  it('nama sudah dipakai: ditolak sebelum tautan dibuat', async () => {
    const { f, calls } = fake(json(422, { message: 'Slug is taken or invalid' }));
    await expect(sidShorten(conf, f, { long_url: zoomUrl, alias: 'Rapat' })).rejects.toThrow(/s.id\/Rapat" sudah dipakai/);
    expect(calls).toHaveLength(1);
  });
  it('tanpa alias: kode dari s.id', async () => {
    expect(await sidShorten(conf, fake(created('1JTi')).f, { long_url: zoomUrl })).toEqual({ short_url: 's.id/1JTi', alias_applied: false });
  });
  it('validasi, key salah, scope kurang, timeout', async () => {
    await expect(sidShorten(conf, fake().f, { long_url: 'zoom.us/j/1' })).rejects.toThrow(/https:\/\//);
    await expect(sidShorten(conf, fake().f, { long_url: zoomUrl, alias: 'ada spasi' })).rejects.toThrow(/huruf, angka/);
    await expect(sidTest(conf, fake(json(401, { message: 'invalid key' })).f)).rejects.toThrow(/menolak API key \(401: invalid key\)/);
    await expect(sidTest(conf, fake(json(403, {})).f)).rejects.toThrow(/links:read dan links:write/);
    expect(await sidTest(conf, fake(json(422, {})).f)).toEqual({ ok: true }); // nama uji terpakai pun berarti key diterima
    const hang: Fetch = (_u, init) => new Promise((_, rej) => init.signal!.addEventListener('abort', () => rej(init.signal!.reason)));
    await expect(sidTest(conf, hang, 50)).rejects.toThrow(/s.id tidak merespons/);
  });
});
