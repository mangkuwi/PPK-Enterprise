import { describe, expect, it, vi } from 'vitest';
vi.mock('electron', () => ({ safeStorage: {} }));
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { readServerBackup } from '../electron/main/ppk/server';

describe('backup server PPK', () => {
  it('lampiran (BYTEA) kembali utuh sebagai Buffer setelah lewat berkas backup', () => {
    const pdf = Buffer.from('%PDF-1.7 \u0000ÿ', 'latin1');
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'ppk-bk-')), 'ppk-server-20261201-000000.json.gz');
    // Sama dengan writeServerBackup: JSON.stringify isi tabel lalu gzip.
    fs.writeFileSync(file, zlib.gzipSync(JSON.stringify({ format: 'ppk-server-backup', schema: 1, created_at: 't', tables: { ppk_files: [{ id: 'f1', filename: 'u.pdf', content: pdf }] } })));
    const back = readServerBackup(file).tables.ppk_files[0];
    expect(Buffer.isBuffer(back.content)).toBe(true);
    expect(back.content).toEqual(pdf);
    expect(back.filename).toBe('u.pdf');
  });
});
