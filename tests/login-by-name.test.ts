import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ safeStorage: {} }));
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { createUser, setPin } from '../electron/main/numbering/users';
import { loginByName, resetSessionForTests } from '../electron/main/numbering/session';
import type { Actor } from '@shared/numbering';

describe('masuk dengan nama pengguna yang diketik (VPS)', () => {
  it('nama tanpa beda huruf besar/spasi; nama tak dikenal dan sandi salah dijawab sama', () => {
    resetSessionForTests();
    const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db);
    const admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
    setPin(db, admin, admin.id, 'rahasia-admin');
    createUser(db, admin, { name: 'Sari  Wulandari', role: 'operator', pin: 'rahasia-sari' });
    expect(loginByName(db, '  sari wulandari ', 'rahasia-sari').name).toBe('Sari  Wulandari');
    expect(() => loginByName(db, 'Sari Wulandari', 'salah-sandi')).toThrow('Nama pengguna atau kata sandi salah.');
    expect(() => loginByName(db, 'Budi', 'rahasia-sari')).toThrow('Nama pengguna atau kata sandi salah.');
    createUser(db, admin, { name: 'sari wulandari', role: 'operator', pin: 'rahasia-sari2' });
    expect(() => loginByName(db, 'Sari Wulandari', 'rahasia-sari')).toThrow('Nama pengguna atau kata sandi salah.'); // nama ganda: tidak menebak
  });
});

describe('sesi browser keluar saat kata sandi diganti (seperti Better Auth)', () => {
  it('reset kata sandi mengeluarkan sesi lama; sesi yang mengganti sendiri tetap masuk', async () => {
    const { webStore } = await import('../electron/main/webContext');
    const { currentActor, login } = await import('../electron/main/numbering/session');
    const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db);
    const admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
    setPin(db, admin, admin.id, 'rahasia-admin');
    const sari = createUser(db, admin, { name: 'Sari', role: 'operator', pin: 'rahasia-sari' });
    const hp = { actor: null, server: null } as any, laptop = { actor: null, server: null } as any;
    webStore.run(hp, () => login(db, sari.id, 'rahasia-sari'));
    webStore.run(laptop, () => login(db, sari.id, 'rahasia-sari'));
    webStore.run(laptop, () => setPin(db, { id: sari.id, name: 'Sari', role: 'operator' }, sari.id, 'sandi-baru-sari'));
    expect(webStore.run(laptop, () => currentActor(db)).id).toBe(sari.id);
    expect(() => webStore.run(hp, () => currentActor(db))).toThrow('Masuk dengan akun Anda');
    setPin(db, admin, sari.id, 'direset-admin'); // admin reset dari desktop
    expect(() => webStore.run(laptop, () => currentActor(db))).toThrow('Masuk dengan akun Anda');
  });
});
