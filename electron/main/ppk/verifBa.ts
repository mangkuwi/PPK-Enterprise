/**
 * Baca BA Verifikasi SLA (PDF). Teks surat dari lapisan teks PDF; tabel SLA berupa gambar sehingga dibaca per sel dengan
 * OCR Tesseract lokal (gratis, tanpa layanan luar, sama dengan OCR undangan). Di komputer tanpa Tesseract tabel diisi manual.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { cekTabelBa, horizontalLines, parseBaText, parseRupiah, slaWajar, verticalLines, type BaRead, type BaTableRow } from '@shared/ppk/verifForm';
import { textLines } from '@shared/ppk/agendaMessage';
import { extractMetrics } from '../pdf-metrics';

const run = (cmd: string, args: string[]) => new Promise<string>((ok, fail) =>
  execFile(cmd, args, { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }, (e, out) => (e ? fail(e) : ok(out))));

interface Gray { g: Uint8Array; w: number; h: number }
/** PPM (P6) / PGM (P5) keluaran pdfimages → grayscale. Format lain (PBM, CMYK) dilewati. */
export function readPnm(buf: Buffer): Gray | null {
  const head: string[] = []; let i = 0;
  while (head.length < 4 && i < buf.length) {
    while (i < buf.length && /\s/.test(String.fromCharCode(buf[i]))) i++;
    if (buf[i] === 0x23) { while (i < buf.length && buf[i] !== 0x0a) i++; continue; }
    let t = ''; while (i < buf.length && !/\s/.test(String.fromCharCode(buf[i]))) t += String.fromCharCode(buf[i++]);
    head.push(t);
  }
  i++;
  const [magic, ws, hs, max] = head; const w = Number(ws); const h = Number(hs);
  if ((magic !== 'P6' && magic !== 'P5') || Number(max) !== 255 || !w || !h) return null;
  const ch = magic === 'P6' ? 3 : 1;
  if (buf.length < i + w * h * ch) return null;
  const g = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const o = i + p * ch;
    g[p] = ch === 3 ? Math.round(0.299 * buf[o] + 0.587 * buf[o + 1] + 0.114 * buf[o + 2]) : buf[o];
  }
  return { g, w, h };
}

/** Potong sel (tanpa garis tepi), perbesar 3×, hitam-putih, simpan PGM untuk Tesseract. */
function cellPgm(img: Gray, x0: number, x1: number, y0: number, y1: number): Buffer {
  const pad = 3; x0 += pad; x1 -= pad; y0 += pad; y1 -= pad;
  const cw = Math.max(2, x1 - x0); const chh = Math.max(2, y1 - y0);
  // Huruf ±50 piksel tinggi sel paling mudah dibaca Tesseract; gambar BA beresolusi rendah diperbesar lebih banyak.
  const S = Math.min(8, Math.max(3, Math.round(60 / chh)));
  const W = cw * S + 40; const H = chh * S + 40;
  const out = Buffer.alloc(W * H, 255);
  const at = (x: number, y: number) => img.g[Math.min(y1 - 1, y) * img.w + Math.min(x1 - 1, x)];
  for (let y = 0; y < chh * S; y++) for (let x = 0; x < cw * S; x++) {
    const fx = x0 + x / S; const fy = y0 + y / S; const ix = Math.floor(fx); const iy = Math.floor(fy); const dx = fx - ix; const dy = fy - iy;
    const v = at(ix, iy) * (1 - dx) * (1 - dy) + at(ix + 1, iy) * dx * (1 - dy) + at(ix, iy + 1) * (1 - dx) * dy + at(ix + 1, iy + 1) * dx * dy;
    out[(y + 20) * W + x + 20] = v < 160 ? 0 : 255;
  }
  return Buffer.concat([Buffer.from(`P5\n${W} ${H}\n255\n`), out]);
}

async function ocrCell(dir: string, img: Gray, x0: number, x1: number, y0: number, y1: number, kind: 'teks' | 'angka'): Promise<string> {
  const f = path.join(dir, `c${x0}_${y0}_${x1}.pgm`);
  await fs.writeFile(f, cellPgm(img, x0, x1, y0, y1));
  const args = [f, '-', '-l', kind === 'angka' ? 'eng' : 'ind+eng', '--psm', '7'];
  if (kind === 'angka') args.push('-c', 'tessedit_char_whitelist=0123456789.,%');
  return (await run('tesseract', args)).replace(/\s+/g, ' ').trim();
}

/**
 * Tabel ringkasan SLA BAKTI: 11 kolom (Penyedia, IP-HUB, Link/Gateway, Kapasitas, Harga sewa, Harga per hari, SLM,
 * SLA Tercatat, Final, AP, Pembayaran). Baris = garis horizontal di kolom Pembayaran. null bila bukan tabel itu.
 */
async function readTable(dir: string, img: Gray): Promise<{ rows: BaTableRow[]; total: number | null; penyedia: string; hub: string } | null> {
  const xs = verticalLines(img.g, img.w, img.h);
  if (xs.length !== 12) return null;
  const ys = horizontalLines(img.g, img.w, img.h, xs[10] + 3, xs[11] - 2);
  const rows: BaTableRow[] = []; let total: number | null = null; let first = -1; let last = -1;
  for (let k = 0; k + 1 < ys.length; k++) {
    const y0 = ys[k]; const y1 = ys[k + 1];
    if (y1 - y0 < 10) continue;
    const bayar = await ocrCell(dir, img, xs[10], xs[11], y0, y1, 'angka');
    const nilai = parseRupiah(bayar);
    if (nilai === null || nilai < 1000) continue; // judul / kepala kolom
    const label = await ocrCell(dir, img, xs[8], xs[10], y0, y1, 'teks');
    if (/total/i.test(label)) { total = nilai; continue; }
    if (first < 0) first = y0;
    last = y1;
    rows.push({
      link: await ocrCell(dir, img, xs[2], xs[3], y0, y1, 'teks'),
      tercatat: await ocrCell(dir, img, xs[7], xs[8], y0, y1, 'angka'),
      final: await ocrCell(dir, img, xs[8], xs[9], y0, y1, 'angka'),
      harga: nilai
    });
  }
  if (!rows.length) return null;
  // Kolom Penyedia & IP-HUB digabung untuk semua baris data.
  return { rows, total, penyedia: await ocrCell(dir, img, xs[0], xs[1], first, last, 'teks'), hub: await ocrCell(dir, img, xs[1], xs[2], first, last, 'teks') };
}

/** Satu PDF BA → isian. Tabel dicari di gambar halaman 1–4. */
export async function readBaPdf(name: string, data: Buffer): Promise<{ ba: BaRead; text: string }> {
  let text = '';
  try { text = textLines((await extractMetrics(new Uint8Array(data))).flatMap((p) => p.text.map((t) => ({ ...t, page: p.page })))).join('\n'); } catch { /* PDF rusak: tetap coba gambar */ }
  const base = parseBaText(text, name);
  const ba: BaRead = { ...base, rows: [], total: null, warnings: [] };
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'ppk-ba-'));
  try {
    await fs.writeFile(path.join(dir, 'in.pdf'), data);
    await run('pdfimages', ['-f', '1', '-l', '4', path.join(dir, 'in.pdf'), path.join(dir, 'img')]).catch(() => '');
    const files = (await fs.readdir(dir)).filter((f) => /^img-\d+\.(ppm|pgm)$/.test(f)).sort();
    for (const f of files) {
      const img = readPnm(await fs.readFile(path.join(dir, f)));
      if (!img || img.w < 600) continue;
      const t = await readTable(dir, img);
      if (!t) continue;
      ba.rows = t.rows; ba.total = t.total;
      if (!ba.hub) ba.hub = /H\s?(\d{1,3})/.exec(t.hub)?.[0].replace(/\s/g, '') ?? '';
      if (!ba.penyedia_teks) ba.penyedia_teks = t.penyedia;
      break;
    }
    ba.warnings = cekTabelBa(ba.rows, ba.total);
  } catch (e) {
    const missing = (e as NodeJS.ErrnoException).code === 'ENOENT';
    ba.warnings = [missing ? 'OCR (Tesseract) tidak terpasang di komputer ini; tabel SLA tidak bisa dibaca. Pakai aplikasi web di server, atau isi manual.' : 'Tabel SLA di BA gagal dibaca. Isi SLA dan harga secara manual.'];
    if (!missing) console.warn('Baca BA verifikasi gagal:', e);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
  if (!ba.nomor_surat) ba.warnings.unshift('Nomor/tanggal surat permohonan penyedia tidak ditemukan di teks BA.');
  for (const r of ba.rows) { if (!slaWajar(r.tercatat)) r.tercatat = ''; if (!slaWajar(r.final)) r.final = ''; }
  return { ba, text };
}
