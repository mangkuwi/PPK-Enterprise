import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { BASE, applyPageOp, drawItems, stampedName, textRun, toPdfPlacement, type Item } from '@shared/pdfStamp';

const box = { x: 0, y: 0, width: 600, height: 800 };

describe('tempel TTD: posisi layar → koordinat PDF', () => {
  it('halaman tegak: kiri-atas layar = kiri-atas halaman', () => {
    expect(toPdfPlacement({ x: 0.5, y: 0.25, w: 0.2, h: 0.1 }, box, 0)).toEqual({ x: 300, y: 520, width: 120, height: 80, rotate: 0 });
  });
  it('CropBox bergeser ikut dihitung', () => {
    expect(toPdfPlacement({ x: 0, y: 0, w: 0.1, h: 0.1 }, { x: 10, y: 20, width: 600, height: 800 }, 0)).toMatchObject({ x: 10, y: 740 });
  });
  it('halaman diputar 90°: ukuran tampil tertukar, gambar ikut diputar', () => {
    // tampil 800×600; gambar di pojok kiri-atas layar, 80×60 poin
    expect(toPdfPlacement({ x: 0, y: 0, w: 0.1, h: 0.1 }, box, 90)).toEqual({ x: 60, y: 0, width: 80, height: 60, rotate: 90 });
    expect(toPdfPlacement({ x: 0, y: 0, w: 0.1, h: 0.1 }, box, 270)).toMatchObject({ x: 540, y: 800, rotate: 270 });
    expect(toPdfPlacement({ x: 0, y: 0, w: 0.1, h: 0.1 }, box, 180)).toMatchObject({ x: 600, y: 80, rotate: 180 });
  });
  it('nama berkas hasil', () => {
    expect(stampedName('Surat BA.PDF')).toBe('Surat BA-ttd.pdf');
  });
  it('pdf-lib dapat menempel gambar PNG lalu PDF tetap terbaca', async () => {
    const src = await PDFDocument.create(); src.addPage([600, 800]);
    const doc = await PDFDocument.load(await src.save());
    const png = await doc.embedPng(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='), (c) => c.charCodeAt(0)));
    const p = toPdfPlacement({ x: 0.1, y: 0.1, w: 0.2, h: 0.1 }, box, 0);
    doc.getPage(0).drawImage(png, { ...p, rotate: degrees(p.rotate) });
    const out = await PDFDocument.load(await doc.save());
    expect(out.getPageCount()).toBe(1);
  });
});

describe('Edit PDF: klik tulisan asli lalu ketik ulang', () => {
  const runsOf = async (bytes: Uint8Array) => {
    const lib: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const d = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    const page = await d.getPage(1); const v = page.getViewport({ scale: 1 }); const tc = await page.getTextContent();
    return tc.items.map((it: any) => textRun(it.str, it.transform, it.width, v.transform, v.width, v.height, 'TimesNewRomanPS-BoldMT')).filter(Boolean);
  };
  it('tulisan asli dikenali (posisi, ukuran, gaya) lalu diganti di tempat yang sama', async () => {
    const src = await PDFDocument.create(); const pg = src.addPage([600, 800]);
    pg.drawText('Nilai Rp 1.000.000', { x: 100, y: 700, size: 12, font: await src.embedFont(StandardFonts.TimesRoman) });
    const [r] = await runsOf(await src.save());
    expect(r).toMatchObject({ str: 'Nilai Rp 1.000.000', size: 12, font: 'times', bold: true });
    expect(r.x * 600).toBeCloseTo(98, 0); expect(r.y * 800 + 2 + BASE * 12).toBeCloseTo(100, 0); // garis dasar 100 pt dari atas

    const doc = await PDFDocument.load(await src.save());
    await drawItems(doc, [{ id: 1, page: 0, kind: 'text', ...r, text: 'Nilai Rp 2.500.000', bold: false, bg: true }], async () => { throw new Error('tidak dipakai'); });
    const after = await runsOf(await doc.save());
    const baru = after.find((x: any) => x.str === 'Nilai Rp 2.500.000');
    expect(baru.x).toBeCloseTo(r.x, 3); expect(baru.y).toBeCloseTo(r.y, 3); expect(baru.size).toBe(12);
  });
  it('teks miring/vertikal tidak ditawarkan; huruf di luar Latin ditolak dengan pesan jelas', async () => {
    expect(textRun('x', [0, 12, -12, 0, 100, 100], 10, [1, 0, 0, -1, 0, 800], 600, 800)).toBeNull();
    const doc = await PDFDocument.create(); doc.addPage([600, 800]);
    await expect(drawItems(doc, [{ id: 1, page: 0, kind: 'text', x: 0.1, y: 0.1, w: 0.2, h: 0.05, text: 'Tanda ✓', size: 12, font: 'times', bold: false, bg: false }], async () => { throw new Error(); }))
      .rejects.toThrow(/tidak didukung/);
  });
});

describe('Edit PDF: atur halaman', () => {
  const sized = async () => { const d = await PDFDocument.create(); [100, 200, 300].forEach((w) => d.addPage([w, 500])); return d; };
  const item = (page: number) => ({ id: page, page, kind: 'img' as const, key: 'k', x: 0, y: 0, w: 0.1, h: 0.1 });
  // seperti di aplikasi: setiap langkah = muat ulang PDF (cache halaman pdf-lib tidak ikut basi)
  const step = async (d: PDFDocument, items: Item[], o: Parameters<typeof applyPageOp>[2]) => { const n = await PDFDocument.load(await d.save()); return { d: n, items: applyPageOp(n, items, o) }; };
  const widths = async (d: PDFDocument) => (await PDFDocument.load(await d.save())).getPages().map((p) => p.getWidth());
  it('pindah, hapus, putar; isian ikut halaman', async () => {
    let s: { d: PDFDocument; items: Item[] } = { d: await sized(), items: [item(0), item(1), item(2)] };
    s = await step(s.d, s.items, { op: 'move', page: 2, to: 0 });
    expect(await widths(s.d)).toEqual([300, 100, 200]); expect(s.items.map((i) => [i.id, i.page])).toEqual([[0, 1], [1, 2], [2, 0]]);
    s = await step(s.d, s.items, { op: 'remove', page: 1 });
    expect(await widths(s.d)).toEqual([300, 200]); expect(s.items.map((i) => [i.id, i.page])).toEqual([[1, 1], [2, 0]]);
    s = await step(s.d, s.items, { op: 'rotate', page: 0 });
    const re = await PDFDocument.load(await s.d.save());
    expect(re.getPage(0).getRotation().angle).toBe(90); expect(s.items.map((i) => i.id)).toEqual([1]);
    applyPageOp(re, [], { op: 'remove', page: 0 });
    expect(() => applyPageOp(re, [], { op: 'remove', page: 0 })).toThrow(/minimal satu/);
  });
});
