/**
 * OCR gratis untuk PDF undangan hasil scan (keputusan pemilik 2026-12-18): Tesseract + pdftoppm yang terpasang di server
 * (image Docker VPS), berjalan lokal tanpa layanan luar dan tanpa AI. Di komputer tanpa Tesseract (desktop Windows) hasilnya null.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const run = (cmd: string, args: string[]) => new Promise<string>((ok, fail) =>
  execFile(cmd, args, { timeout: 60_000, maxBuffer: 8 * 1024 * 1024 }, (e, out) => (e ? fail(e) : ok(out))));

/** Teks per baris dari halaman 1–3 PDF hasil scan. null = OCR tidak terpasang atau gagal (staf mengisi manual). */
export async function ocrPdfLines(pdf: Buffer, pages = 3): Promise<string[] | null> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppk-ocr-'));
  try {
    await fs.writeFile(path.join(dir, 'in.pdf'), pdf);
    await run('pdftoppm', ['-r', '300', '-gray', '-png', '-f', '1', '-l', String(pages), path.join(dir, 'in.pdf'), path.join(dir, 'p')]);
    const imgs = (await fs.readdir(dir)).filter((f) => f.endsWith('.png')).sort();
    const lines: string[] = [];
    // psm 4 = satu kolom teks dengan ukuran beragam; cocok untuk surat dinas ("Label : nilai" tetap satu baris).
    for (const f of imgs) lines.push(...(await run('tesseract', [path.join(dir, f), '-', '-l', 'ind+eng', '--psm', '4'])).split('\n'));
    const out = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
    return out.length ? out : null;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('OCR undangan gagal:', e);
    return null;
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
