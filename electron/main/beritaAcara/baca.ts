/** Berkas untuk BA Verifikasi: Excel SLA dan surat undangan → data siap diterapkan ke formulir (tidak ada yang disimpan di sini). */
import type { DB } from '../db';
import { slaFromSheets } from '@shared/beritaAcara';
import { nmsDariSheets, undanganDariTeks, type ExcelBa, type UndanganBa } from '@shared/baOtomatis';
import { textLines } from '@shared/ppk/agendaMessage';
import { readXlsx, xlsxImages } from '../numbering/xlsx';
import { extractMetrics } from '../pdf-metrics';
import { ocrLines } from '../ppk/ocr';
import { baTerakhir } from './service';

const MAX_GAMBAR = 1024 * 1024;

export function bacaExcelBa(db: DB, file: Buffer): ExcelBa {
  const sheets = readXlsx(file);
  const nms = nmsDariSheets(sheets); const tabel = slaFromSheets(sheets);
  if (!tabel.length && !nms.lampiran) throw new Error('Tidak ada tabel SLA maupun data tiket yang terbaca. Pastikan ada tabel berkolom PENYEDIA, LINK/GATEWAY, Harga sewa, dan AP, atau unggah Excel SLA dari NMS.');
  if (nms.lampiran) {
    // Gambar tabel SLA NMS = gambar teratas di lembar NMT (gambar berikutnya grafik).
    const imgs = xlsxImages(file); const g = imgs.find((x) => /^nm/i.test(x.sheet.trim())) ?? imgs[0];
    if (g && g.data.length <= MAX_GAMBAR) nms.lampiran.gambar = `data:image/${g.type === 'png' ? 'png' : 'jpeg'};base64,${g.data.toString('base64')}`;
    else if (g) nms.pesan.push({ jenis: 'perlu', teks: 'Gambar tabel SLA di Excel lebih dari 1 MB sehingga tidak dimasukkan. Kecilkan gambarnya lalu unggah lagi.' });
  }
  return { ...nms, tabel, sebelumnya: baTerakhir(db, nms.lampiran?.hub || tabel.find((t) => t.hub)?.hub || '') };
}

export async function bacaUndanganBa(file: Buffer, pdf: boolean): Promise<UndanganBa> {
  let u: UndanganBa | null = null;
  if (pdf) try { u = undanganDariTeks(textLines((await extractMetrics(new Uint8Array(file))).flatMap((p) => p.text.map((t) => ({ ...t, page: p.page }))))); } catch { /* PDF rusak atau hasil pindai: coba OCR */ }
  if (!u) { const l = await ocrLines(file, pdf ? 'pdf' : 'image'); u = l && undanganDariTeks(l); }
  if (!u) throw new Error('Surat undangan tidak terbaca. Pastikan berkasnya surat undangan BAKTI, atau isi Surat rujukan di tab B.');
  return u;
}
