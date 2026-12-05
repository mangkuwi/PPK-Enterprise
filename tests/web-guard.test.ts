import { describe, expect, it } from 'vitest';
import { clientInfo, loginBlocked, loginFailed, loginSucceeded, safeFileName, sameOrigin, WEB_PUBLIC, webAllowed } from '../electron/main/webGuard';
import { CHANNELS } from '../shared/channels';

describe('pengaman mode web', () => {
  it('memblokir IP setelah 20 login gagal selama 15 menit, IP lain tidak terpengaruh', () => {
    const t = 1_000_000;
    for (let i = 0; i < 19; i++) loginFailed('10.0.0.9', t);
    expect(loginBlocked('10.0.0.9', t)).toBe(false);
    loginFailed('10.0.0.9', t);
    expect(loginBlocked('10.0.0.9', t + 60_000)).toBe(true);
    expect(loginBlocked('10.0.0.8', t)).toBe(false);
    expect(loginBlocked('10.0.0.9', t + 15 * 60_000)).toBe(false);
    loginFailed('10.0.0.7', t); loginSucceeded('10.0.0.7');
    expect(loginBlocked('10.0.0.7', t)).toBe(false);
  });

  it('header X-Forwarded hanya dipercaya dari proxy di komputer yang sama', () => {
    const h = { 'x-forwarded-for': '203.0.113.5, 10.0.0.1', 'x-forwarded-proto': 'https' };
    expect(clientInfo('127.0.0.1', h)).toEqual({ ip: '203.0.113.5', https: true });
    expect(clientInfo('198.51.100.7', h)).toEqual({ ip: '198.51.100.7', https: false });
    expect(clientInfo('::1', {})).toEqual({ ip: '::1', https: false });
  });

  it('menolak Origin situs lain', () => {
    expect(sameOrigin(undefined, 'ppk.kantor.go.id')).toBe(true);
    expect(sameOrigin('https://ppk.kantor.go.id', 'ppk.kantor.go.id')).toBe(true);
    expect(sameOrigin('https://jahat.example', 'ppk.kantor.go.id')).toBe(false);
    expect(sameOrigin('null', 'ppk.kantor.go.id')).toBe(false);
  });

  it('nama berkas unggahan tanpa folder dan karakter berbahaya', () => {
    expect(safeFileName('..\\..\\Windows\\evil.xlsx')).toBe('evil.xlsx');
    expect(safeFileName('../../etc/passwd')).toBe('passwd');
    expect(safeFileName('Undangan Rapat – Ñ (1).pdf')).toBe('Undangan Rapat _ Ñ (1).pdf');
    expect(safeFileName('...')).toBe('berkas');
  });
  it('browser belum masuk hanya boleh memakai perintah layar masuk', () => {
    for (const c of ['documents:list', 'documents:delete', 'templates:delete', 'numbering:records', 'numbering:audit', 'wa:cloudSend', 'importer:list', 'ppk:bills:list'])
      expect(webAllowed(c, false)).toBe(false);
    expect(webAllowed('numbering:login', false)).toBe(true);
    expect(webAllowed('ppk:server:login', false)).toBe(true);
    expect(webAllowed('documents:list', true)).toBe(true);
    for (const c of WEB_PUBLIC) expect(CHANNELS as readonly string[]).toContain(c);
  });
});

describe('sesi web tersimpan ke berkas', () => {
  it('bertahan setelah restart; token asli tidak tersimpan; sesi kedaluwarsa dan berkas rusak dibuang', async () => {
    const fs = await import('node:fs'); const os = await import('node:os'); const path = await import('node:path');
    const { readSessions, sessionKey, writeSessions } = await import('../electron/main/webGuard');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sesi-')), 'web-sessions.json');
    const token = 'a'.repeat(64); const now = 1_000_000_000;
    const ctx = { actor: { id: 'u1', name: 'Sari', role: 'operator' }, server: null };
    writeSessions(file, new Map([[sessionKey(token), { ctx, seen: now }], [sessionKey('b'.repeat(64)), { ctx, seen: now - 13 * 3600_000 }]]));
    expect(fs.readFileSync(file, 'utf8')).not.toContain(token);
    expect(readSessions(file, 12 * 3600_000, now)).toEqual([[sessionKey(token), { ctx, seen: now }]]);
    fs.writeFileSync(file, '{rusak');
    expect(readSessions(file, 12 * 3600_000, now)).toEqual([]);
    expect(readSessions(path.join(path.dirname(file), 'tidak-ada.json'), 1, now)).toEqual([]);
  });
});
