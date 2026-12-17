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

describe('Edit paragraf seperti Word', () => {
  const runsOf = async (bytes: Uint8Array) => {
    const lib: any = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const d = await lib.getDocument({ data: bytes.slice(), isEvalSupported: false }).promise;
    const page = await d.getPage(1); const v = page.getViewport({ scale: 1 }); const tc = await page.getTextContent();
    return tc.items.map((it: any) => textRun(it.str, it.transform, it.width, v.transform, v.width, v.height, 'Times')).filter(Boolean) as TextRun[];
  };
  it('isi di bawah garis bergeser: teks lewat Ts, garis/kotak ditulis ulang (termasuk jalur pemotong), gambar dibungkus q cm Q', () => {
    const c = 'BT 50 700 Td (Atas) Tj ET BT 50 600 Td (Bawah) Tj ET 50 500 m 200 500 l S 10 10 100 100 re W n q 100 0 0 50 50 400 cm /Im1 Do Q';
    const out = dec(removeTextOps(enc(c), [], { below: 650, dy: 20 }).content);
    expect(out).toContain('(Atas) Tj ET'); expect(out).toContain('-20 Ts (Bawah) Tj 0 Ts');
    expect(out).toContain('50 480 m 200 480 l S'); expect(out).toContain('10 -10 100 100 re W n');
    expect(out).toContain('q 1 0 0 1 0 -0.4 cm /Im1 Do Q');
  });
  it('dua baris bersambung = satu paragraf; teks lebih panjang membuat baris bertambah dan isi bawah turun', async () => {
    const { paragraphAt, replaceParagraph } = await import('@shared/pdfStamp');
    const src = await PDFDocument.create(); const pg = src.addPage([595, 842]); const f = await src.embedFont(StandardFonts.TimesRoman);
    const l1 = 'Sehubungan dengan pelaksanaan pekerjaan pada tahun anggaran ini, maka kami'; const x = 60;
    pg.drawText(l1, { x, y: 700, size: 12, font: f }); pg.drawText('mengundang Bapak/Ibu.', { x, y: 686, size: 12, font: f });
    pg.drawText('Kamis', { x, y: 640, size: 12, font: f }); pg.drawText('Paragraf penutup.', { x, y: 600, size: 12, font: f });
    const right = x + f.widthOfTextAtSize(l1, 12);
    pg.drawText('|', { x: right - 3, y: 760, size: 12, font: f }); // batas kanan halaman = ujung baris pertama
    const bytes = await src.save(); const runs = await runsOf(bytes);
    const p = paragraphAt(runs, runs.findIndex((r) => r.str.startsWith('mengundang')), 595, 842);
    expect(p.lines).toBe(2); expect(p.text).toBe(`${l1} mengundang Bapak/Ibu.`);
    expect(paragraphAt(runs, runs.findIndex((r) => r.str === 'Kamis'), 595, 842).lines).toBe(1); // baris pendek = paragraf sendiri
    const doc = await PDFDocument.load(bytes);
    const r = await replaceParagraph(doc, 0, p, { text: `${p.text} Mohon hadir tepat waktu dan membawa bahan paparan yang diperlukan.`, size: 12, font: 'times', bold: false });
    expect(r.hit).toBe(true); expect(r.lines.length).toBe(3);
    const after = await runsOf(await doc.save());
    expect(after.find((a) => a.str === 'Kamis')!.pdf.y).toBeCloseTo(640 - 14, 0);
    expect(after.find((a) => a.str === 'Paragraf penutup.')!.pdf.y).toBeCloseTo(600 - 14, 0);
    expect(after.filter((a) => a.str.includes('mengundang')).length).toBe(1);
  });
});

describe('Huruf asli PDF', () => {
  it('ToUnicode (bfchar + bfrange) dibaca; font tulisan yang dibuang dicatat', async () => {
    const { parseToUnicode } = await import('@shared/pdfFont');
    const m = parseToUnicode('2 beginbfchar <21> <004E> <22> <006F> endbfchar 1 beginbfrange <30> <32> <0061> <40> <41> [<0020> <0049>] endbfrange');
    expect([m.get(0x21), m.get(0x22), m.get(0x30), m.get(0x32), m.get(0x40), m.get(0x41)]).toEqual(['N', 'o', 'a', 'c', ' ', 'I']);
    const r = removeTextOps(enc('BT /TT4 12 Tf 50 700 Td <2122> Tj ET'), [{ x: 50, y: 700, w: 20, size: 12 }]);
    expect(r.font).toEqual(['TT4']);
  });
});

describe('Asisten AI Custom PDF', () => {
  it('jawaban AI dibaca aman: pagar ```json, id asing/duplikat/tidak berubah dibuang; angka baru ditandai', async () => {
    const { parsePdfAi, newNumbers, buildPdfAiPrompt } = await import('@shared/pdfAi');
    const paras = [{ id: 0, text: 'Kamis, 12 November 2026' }, { id: 1, text: 'Agenda rapat' }];
    expect(buildPdfAiPrompt('ganti', paras)).toContain('[1] Agenda rapat');
    const out = '```json\n[{"id":0,"baru":"Jumat, 19 Desember 2026","alasan":"tanggal"},{"id":0,"baru":"x"},{"id":9,"baru":"y"},{"id":1,"baru":"Agenda rapat"}]\n```';
    expect(parsePdfAi(out, paras)).toEqual([{ id: 0, baru: 'Jumat, 19 Desember 2026', alasan: 'tanggal' }]);
    expect(() => parsePdfAi('maaf', paras)).toThrow(/tidak berisi/);
    expect(newNumbers('Kamis, 12 November 2026', 'undur ke 19 Desember', 'Jumat, 19 Desember 2027')).toEqual(['2027']);
  });
});
