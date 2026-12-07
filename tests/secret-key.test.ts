import { describe, expect, it } from 'vitest';
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { setSettings, getRawSetting } from '../electron/main/repo';
import { applySecretKey } from '../electron/main/secretKey';

// Tiruan safeStorage mode basic_text: "enkripsi" yang bisa dibaca siapa saja.
const fakeStorage = () => ({
  encryptString: (t: string) => Buffer.from(`v10${t}`),
  decryptString: (b: Buffer) => { const s = b.toString(); if (!s.startsWith('v10')) throw new Error('bukan v10'); return s.slice(3); },
  isEncryptionAvailable: () => true
});

describe('PPK_SECRET_KEY untuk rahasia di VPS', () => {
  it('mengenkripsi ulang rahasia lama, rahasia baru tidak terbaca tanpa kunci, kunci salah ditolak', () => {
    const db = openDatabase(':memory:'); runMigrations(db);
    const old = fakeStorage();
    setSettings(db, {
      wa_cloud_token_enc: old.encryptString('TOKEN-WA-RAHASIA').toString('base64'),
      zoom_secret_enc: Buffer.from('dpapi-laptop').toString('base64'), // dari Windows: tidak bisa dibuka di VPS
      institution_name: 'bukan rahasia'
    });

    const s = fakeStorage();
    const r = applySecretKey(s, db, 'kunci-rahasia-panjang-1');
    expect(r).toEqual({ converted: 1, failed: ['zoom_secret_enc'] });
    const stored = Buffer.from(getRawSetting(db, 'wa_cloud_token_enc')!, 'base64');
    expect(stored.includes(Buffer.from('TOKEN-WA'))).toBe(false);
    expect(s.decryptString(stored)).toBe('TOKEN-WA-RAHASIA');
    expect(getRawSetting(db, 'institution_name')).toBe('bukan rahasia');

    // Simpan baru lewat safeStorage (seperti handler Pengaturan) lalu baca lagi.
    expect(s.decryptString(s.encryptString('kunci s.id'))).toBe('kunci s.id');
    // Nilai lama yang belum dikonversi tetap terbaca.
    expect(s.decryptString(old.encryptString('lama'))).toBe('lama');

    // Start berikutnya: tidak ada yang dikonversi dua kali.
    expect(applySecretKey(fakeStorage(), db, 'kunci-rahasia-panjang-1').converted).toBe(0);
    // .env diganti kunci lain: pesan jelas, bukan data rusak.
    const wrong = fakeStorage(); applySecretKey(wrong, db, 'kunci-lain-yang-salah');
    expect(() => wrong.decryptString(stored)).toThrow(/tidak cocok dengan PPK_SECRET_KEY/);
  });
});
