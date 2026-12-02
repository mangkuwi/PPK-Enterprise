import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ safeStorage: {} }));
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { decryptBackup, encryptBackup, isEncrypted } from '../electron/main/backupCrypt';
import { createBackup, prepareFullRestore, readManifest } from '../electron/main/backup';
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { readServerBackup } from '../electron/main/ppk/server';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ppk-enc-'));

describe('enkripsi backup', () => {
  it('bolak-balik utuh; kata sandi salah atau berkas diubah ditolak; backup lama tanpa enkripsi tetap terbaca', () => {
    const data = Buffer.from('rahasia NPWP 01.234 \u0000ÿ', 'latin1');
    const enc = encryptBackup(data, 'sandi-kuat-1');
    expect(isEncrypted(enc)).toBe(true);
    expect(enc.includes(Buffer.from('NPWP'))).toBe(false);
    expect(decryptBackup(enc, 'sandi-kuat-1')).toEqual(data);
    expect(() => decryptBackup(enc, 'salah-sandi')).toThrow(/salah/);
    expect(() => decryptBackup(enc, null)).toThrow(/terenkripsi/);
    const rusak = Buffer.from(enc); rusak[rusak.length - 1] ^= 1;
    expect(() => decryptBackup(rusak, 'sandi-kuat-1')).toThrow(/salah atau berkas backup rusak/);
    expect(decryptBackup(data, null)).toBe(data);
  });

  it('backup penuh terenkripsi hanya bisa dipulihkan dengan kata sandinya', async () => {
    const dir = tmp();
    const db = openDatabase(path.join(dir, 'a.db')); runMigrations(db);
    const zip = path.join(dir, 'b.zip');
    await createBackup(db, 'full', zip, 'sandi-kuat-1');
    db.close();
    expect(isEncrypted(fs.readFileSync(zip))).toBe(true);
    expect(() => readManifest(zip)).toThrow(/terenkripsi/);
    expect(readManifest(zip, 'sandi-kuat-1').type).toBe('full');
    expect(fs.existsSync(prepareFullRestore(zip, path.join(dir, 'w'), 'sandi-kuat-1'))).toBe(true);
  });

  it('backup server PG terenkripsi terbaca dengan kata sandi dan lampiran tetap Buffer', () => {
    const file = path.join(tmp(), 'ppk-server-20261202-000000.json.gz');
    const pdf = Buffer.from('%PDF-1.7');
    const body = zlib.gzipSync(JSON.stringify({ format: 'ppk-server-backup', schema: 1, created_at: 't', tables: { ppk_files: [{ id: 'f1', content: pdf }] } }));
    fs.writeFileSync(file, encryptBackup(body, 'sandi-kuat-1'));
    expect(() => readServerBackup(file)).toThrow(/terenkripsi/);
    expect(readServerBackup(file, 'sandi-kuat-1').tables.ppk_files[0].content).toEqual(pdf);
  });
});
