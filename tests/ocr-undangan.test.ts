// OCR lokal (Tesseract) untuk PDF undangan hasil scan, dan tanggal berupa rentang.
import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { parseInvitationText } from '../shared/ppk/agendaMessage';
import { ocrLineFix, ocrLines } from '../electron/main/ppk/ocr';
import { receiveTelegram } from '../electron/main/ppk/telegram';
import { tgMessage } from '../shared/ppk/telegram';
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { sqliteStore } from '../electron/main/ppk/store';

const hasOcr = (() => { try { execFileSync('pdftoppm', ['-v'], { stdio: 'pipe' }); return execFileSync('tesseract', ['--list-langs'], { stdio: 'pipe' }).toString().includes('ind'); } catch { return false; } })();
const SCAN = fs.readFileSync(new URL('./fixtures/undangan-scan-contoh.pdf', import.meta.url));

describe('tanggal rentang di undangan', () => {
  it('"17 s.d. 19 Desember 2026" dan "17-19 Desember 2026" → tanggal pertama', () => {
    const at = (t: string) => parseInvitationText(['Perihal : Undangan Rapat', `Hari/Tanggal : ${t}`, 'Waktu : 08:00 WIB'])!.agenda_date;
    expect(at('Kamis s.d. Sabtu/ 17 s.d. 19 Desember 2026')).toBe('2026-12-17');
    expect(at('17-19 Desember 2026')).toBe('2026-12-17');
    expect(at('17 sampai dengan 19 Desember 2026')).toBe('2026-12-17');
    expect(at('Senin, 21 Desember 2026')).toBe('2026-12-21');
  });
});

describe('baris OCR', () => {
  it('memulihkan titik dua label yang hilang di foto', () => {
    expect(ocrLineFix('Waktu  08:00 WIB s.d. Selesai')).toBe('Waktu : 08:00 WIB s.d. Selesai');
    expect(ocrLineFix('Hari/Tanggal Kamis s.d. Sabtu / 17 s.d. 19 Desember 2026')).toBe('Hari/Tanggal : Kamis s.d. Sabtu / 17 s.d. 19 Desember 2026');
    expect(ocrLineFix('Tempat : Hotel')).toBe('Tempat : Hotel');
  });
  it('foto Telegram dibaca sebagai dokumen JPG ukuran terbesar', () => {
    const m = tgMessage({ message: { message_id: 2, date: 1, chat: { id: 5, type: 'private' }, from: { id: 5, first_name: 'A' },
      photo: [{ file_id: 'kecil', file_size: 10 }, { file_id: 'besar', file_size: 99 }] } })!;
    expect(m.doc).toMatchObject({ file_id: 'besar', mime_type: 'image/jpeg', file_size: 99 });
  });
});

describe.skipIf(!hasOcr)('OCR PDF hasil scan (butuh tesseract-ocr-ind + poppler-utils, ada di image VPS)', () => {
  it('membaca baris "Label : nilai" dari gambar', async () => {
    const m = parseInvitationText((await ocrLines(SCAN, 'pdf'))!, 'scan.pdf')!;
    expect([m.agenda_date, m.start_time, m.location]).toEqual(['2026-12-21', '09:00', 'Ruang Rapat Lantai 5']);
    expect(m.title).toContain('Rapat Koordinasi Contoh');
  }, 60_000);
  it('PDF scan dari bot Telegram → agenda "Perlu verifikasi"', async () => {
    const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); const s = sqliteStore(db);
    const c = { token: '1:T', fetch: (async (u: string) => u.endsWith('/getFile') ? Response.json({ ok: true, result: { file_path: 'd/1.pdf' } }) : new Response(SCAN)) as unknown as typeof fetch };
    const id = await receiveTelegram(s, c, tgMessage({ message: { message_id: 1, date: 1797000000, chat: { id: 5, type: 'private' }, from: { id: 5, first_name: 'Budi' },
      document: { file_id: 'F', file_name: 'Undangan scan.pdf', mime_type: 'application/pdf', file_size: SCAN.length } } })!);
    expect(await s.get('SELECT agenda_date, start_time, location, verified_by FROM ppk_agendas WHERE invitation_id = ?', [id]))
      .toEqual({ agenda_date: '2026-12-21', start_time: '09:00', location: 'Ruang Rapat Lantai 5', verified_by: null });
  }, 60_000);
  it('foto undangan (JPG, resolusi Telegram) → agenda', async () => {
    const dir = fs.mkdtempSync('/tmp/ppk-foto-');
    execFileSync('pdftoppm', ['-r', '110', '-jpeg', '-singlefile', new URL('./fixtures/undangan-scan-contoh.pdf', import.meta.url).pathname, `${dir}/f`]);
    const JPG = fs.readFileSync(`${dir}/f.jpg`); fs.rmSync(dir, { recursive: true });
    const db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); const s = sqliteStore(db);
    const c = { token: '1:T', fetch: (async (u: string) => u.endsWith('/getFile') ? Response.json({ ok: true, result: { file_path: 'p/1.jpg' } }) : new Response(JPG)) as unknown as typeof fetch };
    const id = await receiveTelegram(s, c, tgMessage({ message: { message_id: 3, date: 1797000000, chat: { id: 5, type: 'private' }, from: { id: 5, first_name: 'Budi' },
      photo: [{ file_id: 'P', file_size: JPG.length }] } })!);
    expect(await s.get('SELECT agenda_date, start_time FROM ppk_agendas WHERE invitation_id = ?', [id])).toEqual({ agenda_date: '2026-12-21', start_time: '09:00' });
  }, 60_000);
});
