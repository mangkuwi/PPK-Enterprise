/**
 * Enkripsi berkas backup dengan kata sandi: AES-256-GCM, kunci dari scrypt(kata sandi, salt acak).
 * Format: MAGIC | salt(16) | iv(12) | tag(16) | ciphertext. Berkas tanpa MAGIC = backup lama tanpa enkripsi.
 */
import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from 'node:crypto';
import fs from 'node:fs';

const MAGIC = Buffer.from('PPKENC1\n');
const key = (pw: string, salt: Buffer) => scryptSync(pw, salt, 32);

export const isEncrypted = (buf: Buffer) => buf.subarray(0, MAGIC.length).equals(MAGIC);

export function encryptBackup(data: Buffer, pw: string): Buffer {
  const salt = randomBytes(16); const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(pw, salt), iv);
  const body = Buffer.concat([c.update(data), c.final()]);
  return Buffer.concat([MAGIC, salt, iv, c.getAuthTag(), body]);
}

export function decryptBackup(buf: Buffer, pw: string | null | undefined): Buffer {
  if (!isEncrypted(buf)) return buf;
  if (!pw) throw new Error('Backup ini terenkripsi. Isi kata sandi backup yang sama di Pengaturan → Backup & Restore, lalu ulangi.');
  const o = MAGIC.length;
  try {
    const d = createDecipheriv('aes-256-gcm', key(pw, buf.subarray(o, o + 16)), buf.subarray(o + 16, o + 28));
    d.setAuthTag(buf.subarray(o + 28, o + 44));
    return Buffer.concat([d.update(buf.subarray(o + 44)), d.final()]);
  } catch {
    throw new Error('Kata sandi backup salah atau berkas backup rusak.');
  }
}

export const readBackupFile = (file: string, pw?: string | null) => decryptBackup(fs.readFileSync(file), pw);
export const writeBackupFile = (file: string, data: Buffer, pw?: string | null) => fs.writeFileSync(file, pw ? encryptBackup(data, pw) : data);
