import { describe, expect, it } from 'vitest';
import { PDFDocument, degrees } from 'pdf-lib';
import { stampedName, toPdfPlacement } from '@shared/pdfStamp';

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
