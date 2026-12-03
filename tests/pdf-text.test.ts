import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { removeTextOps } from '@shared/pdfText';
import { drawItems, textRun, type TextRun } from '@shared/pdfStamp';

const enc = (s: string) => new TextEncoder().encode(s);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

describe('Edit seperti Word: buang perintah teks dari isi halaman', () => {
  it('hanya baris sasaran yang dibuang; lanjutan di baris sama ikut; CTM dan Td dihitung', () => {
    const c = 'q 1 0 0 1 50 0 cm BT /F1 12 Tf 50 700 Td (Nilai Rp) Tj [( 1.000)-20(.000)] TJ 0 -20 Td (Baris lain) Tj ET Q BT 100 650 Td (Bawah) Tj ET';
    const r = removeTextOps(enc(c), [{ x: 100, y: 700, w: 120, size: 12 }]);
    expect(r.hit).toEqual([true]);
    const out = dec(r.content);
    expect(out).not.toContain('Nilai'); expect(out).not.toContain('1.000');
    expect(out).toContain('(Baris lain) Tj'); expect(out).toContain('(Bawah) Tj'); expect(out).toContain('50 700 Td');
  });
  it('string berisi kurung/escape, hex, TJ, inline image tidak merusak pembacaan; sasaran tak kena = isi utuh', () => {
    const c = 'BT 10 10 Td (a \\) b (c)) Tj <48656c6c6f> Tj ET BI /W 1 /H 1 ID \x00\xffEI x EI Q BT 1 0 0 1 300 400 Tm [(Ganti)] TJ ET';
    const miss = removeTextOps(enc(c), [{ x: 0, y: 500, w: 10, size: 10 }]);
    expect(miss.hit).toEqual([false]); expect(dec(miss.content)).toBe(c);
    const r = removeTextOps(enc(c), [{ x: 300, y: 400, w: 40, size: 10 }]);
    expect(r.hit).toEqual([true]); expect(dec(r.content)).not.toContain('Ganti'); expect(dec(r.content)).toContain('<48656c6c6f> Tj');
  });
  it("operator ' dan T* memakai TL", () => {
    const c = "BT 14 TL 50 700 Td (satu) Tj (dua) ' T* (tiga) Tj ET";
    const r = removeTextOps(enc(c), [{ x: 50, y: 686, w: 30, size: 12 }]);
    expect(dec(r.content)).not.toContain('dua'); expect(dec(r.content)).toContain('(satu)'); expect(dec(r.content)).toContain('(tiga)');
  });
});

describe('Edit seperti Word: hasil akhir PDF', () => {
  const runs = async (bytes: Uint8Array) => {
    const lib: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const d = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    const page = await d.getPage(1); const v = page.getViewport({ scale: 1 }); const tc = await page.getTextContent();
    return tc.items.map((it: any) => textRun(it.str, it.transform, it.width, v.transform, v.width, v.height, 'Times')).filter(Boolean) as TextRun[];
  };
  it('tulisan lama hilang dari file (tidak tersalin), tulisan baru di tempatnya, baris lain utuh', async () => {
    const src = await PDFDocument.create(); const pg = src.addPage([595, 842]); const f = await src.embedFont(StandardFonts.TimesRoman);
    pg.drawText('Nomor: BA-123/BAKTI/PPK/12/2026', { x: 190, y: 750, size: 11, font: f });
    pg.drawText('Pada hari ini Rabu', { x: 60, y: 700, size: 11, font: f });
    const [r] = await runs(await src.save());
    const doc = await PDFDocument.load(await src.save());
    const covered = await drawItems(doc, [{ id: 1, page: 0, kind: 'text', x: r.x, y: r.y, w: r.w, h: r.h, text: 'Nomor: BA-456/BAKTI/PPK/12/2026', size: r.size, font: r.font, bold: false, bg: true,
      src: { ...r.pdf, str: r.str, fx: r.x, fy: r.y, font: r.font, bold: false } }], async () => { throw new Error(); });
    expect(covered).toBe(0);
    const after = await runs(await doc.save());
    expect(after.map((x) => x.str)).toEqual(expect.arrayContaining(['Nomor: BA-456/BAKTI/PPK/12/2026', 'Pada hari ini Rabu']));
    expect(after.map((x) => x.str).join('|')).not.toContain('BA-123');
    const baru = after.find((x) => x.str.includes('BA-456'))!;
    expect(baru.pdf.x).toBeCloseTo(190, 0); expect(baru.pdf.y).toBeCloseTo(750, 0);
  });
  it('tulisan yang diklik tapi tidak diubah tidak disentuh', async () => {
    const src = await PDFDocument.create(); const pg = src.addPage([595, 842]);
    pg.drawText('Tetap', { x: 100, y: 700, size: 11, font: await src.embedFont(StandardFonts.TimesRoman) });
    const before = await src.save(); const [r] = await runs(before);
    const doc = await PDFDocument.load(before);
    await drawItems(doc, [{ id: 1, page: 0, kind: 'text', x: r.x, y: r.y, w: r.w, h: r.h, text: 'Tetap', size: r.size, font: r.font, bold: false, bg: true,
      src: { ...r.pdf, str: r.str, fx: r.x, fy: r.y, font: r.font, bold: false } }], async () => { throw new Error(); });
    expect((await runs(await doc.save())).map((x) => x.str)).toEqual(['Tetap']);
  });
});

describe('Edit seperti Word: pemeriksaan hasil', () => {
  it('aman bila hanya tulisan yang diedit berganti; tidak aman bila tulisan lain ikut hilang atau tulisan lama tersisa', async () => {
    const { removalSafe } = await import('@shared/pdfStamp');
    expect(removalSafe(['Klasifikasi', ': Segera', 'Isi'], [': Segera', 'Isi', 'Sifat'], ['Klasifikasi'], ['Sifat'])).toBe(true);
    expect(removalSafe(['Klasifikasi', ': Segera', 'Isi'], ['Isi', 'Sifat'], ['Klasifikasi'], ['Sifat'])).toBe(false);
    expect(removalSafe(['Klasifikasi', 'Isi'], ['Klasifikasi', 'Isi', 'Sifat'], ['Klasifikasi'], ['Sifat'])).toBe(false);
    expect(removalSafe(['A', 'A'], ['A', 'B'], ['A'], ['B'])).toBe(true);
  });
});
