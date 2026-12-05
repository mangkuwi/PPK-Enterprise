import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ safeStorage: {} }));
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { createUser, setPin } from '../electron/main/numbering/users';
import { login, resetSessionForTests } from '../electron/main/numbering/session';
import { sqliteStore } from '../electron/main/ppk/store';
import { setPpkRole } from '../electron/main/ppk/access';
import { READER_DENIED, denyReader } from '../electron/main/ppk/server';
import { CHANNELS } from '@shared/channels';
import type { Actor } from '@shared/numbering';

describe('hapus di modul naskah dinas', () => {
  it('akun Pembaca PPK ditolak, Staf dan administrator boleh', async () => {
    resetSessionForTests();
    const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); const s = sqliteStore(db);
    const admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
    setPin(db, admin, admin.id, 'rahasia-admin');
    const baca = createUser(db, admin, { name: 'Baca', role: 'operator', pin: 'rahasia-baca' });
    const staf = createUser(db, admin, { name: 'Staf', role: 'operator', pin: 'rahasia-staf' });
    await setPpkRole(s, admin, baca.id, 'pembaca'); await setPpkRole(s, admin, staf.id, 'staf');
    login(db, admin.id, 'rahasia-admin'); await expect(denyReader(db)).resolves.toBeUndefined();
    login(db, staf.id, 'rahasia-staf'); await expect(denyReader(db)).resolves.toBeUndefined();
    login(db, baca.id, 'rahasia-baca'); await expect(denyReader(db)).rejects.toThrow(/Pembaca/);
  });
});

describe('daftar perintah yang ditolak untuk Pembaca', () => {
  it('semua perintah ubah Surat Undangan dan Berita Acara ada di daftar', () => {
    // Hanya-baca, atau sudah memeriksa peran sendiri (savePpkPhone).
    const READ = /:(list|get|preview|importExcel|ppkContacts|savePpkPhone)$/;
    const writes = CHANNELS.filter((c) => /^(ba|undangan):/.test(c) && !READ.test(c));
    expect(writes.filter((c) => !READER_DENIED.has(c))).toEqual([]);
  });
});

describe('browser di mode server PPK', () => {
  it('tidak dipetakan ke akun lokal tanpa kata sandi (administrator); bekerja sebagai operator atas nama akun server', async () => {
    const { webStore } = await import('../electron/main/webContext');
    const { currentActor } = await import('../electron/main/numbering/session');
    const { setSettings } = await import('../electron/main/repo');
    resetSessionForTests();
    const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db);
    setSettings(db, { ppk_db_mode: 'server' }); // administrator lokal bawaan belum punya kata sandi
    const server: Actor = { id: 'srv-baca', name: 'Baca Server', role: 'admin' };
    const a = webStore.run({ actor: null, server }, () => currentActor(db));
    expect(a).toEqual({ id: 'srv-baca', name: 'Baca Server', role: 'operator' });
    expect(() => webStore.run({ actor: null, server: null }, () => currentActor(db))).toThrow(/Masuk/);
  });
});
