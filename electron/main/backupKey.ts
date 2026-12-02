import { safeStorage } from 'electron';
import type { DB } from './db';
import { getRawSetting } from './repo';

export const BACKUP_PW_KEY = 'backup_pw_enc';

/** Kata sandi enkripsi backup komputer ini (null = backup tanpa enkripsi). Server VPS tanpa layar memakai PPK_BACKUP_PASSWORD. */
export function backupPassword(db: DB | null): string | null {
  if (process.env.PPK_BACKUP_PASSWORD) return process.env.PPK_BACKUP_PASSWORD;
  const enc = db && getRawSetting(db, BACKUP_PW_KEY);
  return enc ? safeStorage.decryptString(Buffer.from(enc, 'base64')) : null;
}
