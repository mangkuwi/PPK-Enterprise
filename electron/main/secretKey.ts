/**
 * VPS/Docker (Linux tanpa keyring): safeStorage hanya mengaburkan rahasia dengan kunci bawaan Chromium yang diketahui umum.
 * Dengan PPK_SECRET_KEY, token/kunci API (WhatsApp, Zoom, s.id, Gateway, AI) dienkripsi AES-256-GCM memakai kata sandi itu,
 * yang hanya ada di .env VPS, sehingga salinan database atau backup saja tidak cukup untuk membacanya.
 */
import type { DB } from './db';
import { decryptBackup, encryptBackup, isEncrypted } from './backupCrypt';

type Storage = { encryptString(t: string): Buffer; decryptString(b: Buffer): string; isEncryptionAvailable(): boolean };

/** Ganti enkripsi safeStorage dan enkripsi ulang rahasia lama di tabel settings. Mengembalikan jumlah yang dienkripsi ulang + yang gagal. */
export function applySecretKey(storage: Storage, db: DB, pw: string): { converted: number; failed: string[] } {
  const oldDecrypt = storage.decryptString.bind(storage);
  storage.encryptString = (t) => encryptBackup(Buffer.from(t, 'utf8'), pw);
  storage.decryptString = (b) => {
    if (!isEncrypted(b)) return oldDecrypt(b); // disimpan sebelum PPK_SECRET_KEY diisi
    try { return decryptBackup(b, pw).toString('utf8'); } catch {
      throw new Error('Kunci rahasia tersimpan tidak cocok dengan PPK_SECRET_KEY di .env. Kembalikan nilai lama, atau isi ulang token/kunci API di Pengaturan.');
    }
  };
  storage.isEncryptionAvailable = () => true;
  if (!isEncrypted(storage.encryptString('uji'))) throw new Error('safeStorage tidak bisa diganti; PPK_SECRET_KEY tidak dipakai.');

  const rows = db.prepare("SELECT key, value FROM settings WHERE key LIKE '%\\_enc' ESCAPE '\\'").all() as Array<{ key: string; value: string }>;
  const up = db.prepare('UPDATE settings SET value = ? WHERE key = ?');
  let converted = 0; const failed: string[] = [];
  for (const r of rows) {
    const b = Buffer.from(r.value, 'base64');
    if (isEncrypted(b)) continue;
    // Gagal = dienkripsi di komputer lain (mis. DPAPI laptop Windows): dibiarkan, isi ulang dari Pengaturan.
    try { up.run(storage.encryptString(oldDecrypt(b)).toString('base64'), r.key); converted++; } catch { failed.push(r.key); }
  }
  return { converted, failed };
}
