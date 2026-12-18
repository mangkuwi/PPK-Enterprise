/**
 * OCR gratis untuk undangan hasil scan atau foto (keputusan pemilik 2026-12-18): Tesseract + pdftoppm yang terpasang di server
 * (image Docker VPS), berjalan lokal tanpa layanan luar dan tanpa AI. Di komputer tanpa Tesseract (desktop Windows) hasilnya null.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const run = (cmd: string, args: string[]) => new Promise<string>((ok, fail) =>
  execFile(cmd, args, { timeout: 60_000, maxBuffer: 8 * 1024 * 1024 }, (e, out) => (e ? fail(e) : ok(out))));

// Foto beresolusi rendah sering kehilangan titik dua setelah label ("Waktu 08:00"); pulihkan agar pembaca undangan mengenalinya.
const LABEL_NO_COLON = /^(Hari\s*\/\s*Tanggal|Hari,?\s*Tanggal|Tanggal|Waktu|Pukul|Tempat|Lokasi|Acara|Perihal|Nomor)\s+(?=[^\s:])/i;
export const ocrLineFix = (l: string) => l.replace(/\s+/g, ' ').trim().replace(LABEL_NO_COLON, '$1 : ');

/** Teks per baris dari PDF hasil scan (halaman 1–3) atau foto JPG/PNG. null = OCR tidak terpasang atau gagal (staf mengisi manual). */
export async function ocrLines(file: Buffer, kind: 'pdf' | 'image', pages = 3): Promise<string[] | null> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppk-ocr-'));
  try {
    let imgs: string[];
    if (kind === 'pdf') {
      await fs.writeFile(path.join(dir, 'in.pdf'), file);
      await run('pdftoppm', ['-r', '300', '-gray', '-png', '-f', '1', '-l', String(pages), path.join(dir, 'in.pdf'), path.join(dir, 'p')]);
      imgs = (await fs.readdir(dir)).filter((f) => f.endsWith('.png')).sort().map((f) => path.join(dir, f));
    } else {
      imgs = [path.join(dir, 'foto')];
      await fs.writeFile(imgs[0], file);
    }
    const lines: string[] = [];
    // psm 4 = satu kolom teks dengan ukuran beragam; cocok untuk surat dinas ("Label : nilai" tetap satu baris).
    for (const f of imgs) lines.push(...(await run('tesseract', [f, '-', '-l', 'ind+eng', '--psm', '4'])).split('\n'));
    const out = lines.map(ocrLineFix).filter(Boolean);
    return out.length ? out : null;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT') console.warn('OCR undangan gagal:', e);
    return null;
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
}
