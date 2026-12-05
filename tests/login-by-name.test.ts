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
