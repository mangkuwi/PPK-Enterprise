import { describe, expect, it, vi } from 'vitest';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';

const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ppk-web-test-'));
vi.mock('electron', () => ({ safeStorage: {}, ipcMain: { handle: () => {} }, dialog: {}, shell: {}, app: { getPath: () => dir } }));
vi.mock('../electron/main/database', () => ({ getDb: () => db, dataDir: () => dir }));

describe('keluar dan ganti akun dari browser', () => {
  it('keluar menghapus sesi; masuk lagi atau ganti akun selalu memberi token baru', async () => {
    const { createUser, setPin } = await import('../electron/main/numbering/users');
    const { registerNumberingHandlers } = await import('../electron/ipc/numbering');
    const { invokeFromWeb } = await import('../electron/ipc/web');
    registerNumberingHandlers();
    const admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as any;
    setPin(db, admin, admin.id, 'rahasia-admin');
    const sari = createUser(db, admin, { name: 'Sari', role: 'operator', pin: 'rahasia-sari' });
    const budi = createUser(db, admin, { name: 'Budi', role: 'operator', pin: 'rahasia-budi' });
    const who = async (t: string | null) => ((await invokeFromWeb(t, 'numbering:whoami', {})).result as any).data.actor?.name ?? null;

    const a = await invokeFromWeb(null, 'numbering:login', { user_id: sari.id, pin: 'rahasia-sari' });
    expect(a.token).toMatch(/^[a-f0-9]{64}$/);
    expect(await who(a.token)).toBe('Sari');

    // Ganti akun tanpa keluar: token baru, token lama tidak berlaku lagi.
    const b = await invokeFromWeb(a.token, 'numbering:login', { user_id: budi.id, pin: 'rahasia-budi' });
    expect(b.token).not.toBe(a.token);
    expect(await who(b.token)).toBe('Budi');
    expect(await who(a.token)).toBeNull();

    // Keluar: sesi dihapus di server, token lama (cookie yang dicuri/tertinggal) tidak bisa dipakai lagi.
    const out = await invokeFromWeb(b.token, 'numbering:logout', {});
    expect(out.result.ok).toBe(true);
    expect(out.token).toBeNull();
    expect(await who(b.token)).toBeNull();
    expect((await invokeFromWeb(b.token, 'numbering:users', {})).result.ok).toBe(false);

    expect(JSON.parse(fs.readFileSync(path.join(dir, 'web-sessions.json'), 'utf8'))).toEqual([]); // juga tidak tersisa di berkas sesi (bertahan restart)
  });
});
