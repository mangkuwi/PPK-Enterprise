import { describe, expect, it } from 'vitest';
import { Zip } from '../electron/main/ooxml/zip';
import { buildPptx, reportSlides } from '../electron/main/ppk/pptReport';
import { keyPoints, status } from '../electron/main/ppk/pptVisual';
import { buildReport, type ReportInput } from '@shared/ppk/forecast';

const input: ReportInput = {
  year: 2026, cutoff: '2026-03',
  lines: [{ id: 'rm', label: 'RM', mak: 'M', detail: 'D', source_code: 'RM', kind: 'dipa', program: 'SATRIA', pagu_terakhir: 1_000_000, billed: 300_000, paid: 150_000 }],
  parts: [{ budget_line_id: 'rm', contract_id: 'k1', from: '2026-01', to: '2026-03', amount: 300_000, paid: 150_000 }],
  contracts: [{ id: 'k1', contract_number: 'KTR-1', vendor_name: 'PT A', status: 'aktif', start_date: '2026-01-01', effective_end: '2026-06-30', latest_value: 600_000, sisa_kontrak: 300_000 }],
  schedules: [], plans: [], contractLines: [{ contract_id: 'k1', budget_line_id: 'rm' }], bills: [{ status: 'diverifikasi', total: 300_000, paid: 150_000 }]
};

/** Template tiruan berpola template resmi: sampul, 2 halaman isi, penutup. */
function template(): Buffer {
  const z = new Zip();
  const sp = (inner: string) => `<p:sp>${inner}</p:sp>`;
  const slide = (body: string) => `<?xml version="1.0"?><p:sld xmlns:a="a" xmlns:r="r" xmlns:p="p"><p:cSld><p:spTree>${body}</p:spTree></p:cSld></p:sld>`;
  const para = (t: string) => `<a:p><a:r><a:rPr lang="en-US" b="1"><a:latin typeface="Yu Gothic"/></a:rPr><a:t>${t}</a:t></a:r></a:p>`;
  const content = slide(sp(`<p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/>${para('JUDUL')}</p:txBody>`)
    + sp(`<p:nvSpPr><p:cNvPr id="3" name="TextBox"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="1898248" y="1250066"/><a:ext cx="9" cy="9"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/>${para('Isi presentasi')}</p:txBody>`));
  z.set('[Content_Types].xml', '<Types>' + [1, 2, 3, 4].map((n) => `<Override PartName="/ppt/slides/slide${n}.xml" ContentType="s"/>`).join('') + '<Override PartName="/ppt/notesSlides/notesSlide2.xml" ContentType="n"/></Types>');
  z.set('ppt/presentation.xml', '<p:presentation><p:sldIdLst>' + [1, 2, 3, 4].map((n) => `<p:sldId id="${255 + n}" r:id="rId${n}"/>`).join('') + '</p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>');
  z.set('ppt/_rels/presentation.xml.rels', '<Relationships>' + [1, 2, 3, 4].map((n) => `<Relationship Id="rId${n}" Type="x/slide" Target="slides/slide${n}.xml"/>`).join('') + '<Relationship Id="rId9" Type="x/theme" Target="theme/theme1.xml"/></Relationships>');
  z.set('ppt/slides/slide1.xml', slide(sp(`<p:txBody>${para('JUDUL PRESENTASI ...')}<a:p><a:r><a:rPr b="1"/><a:t>Rapat</a:t></a:r><a:r><a:rPr/><a:t> ….</a:t></a:r></a:p>${para('Tanggal : …')}</p:txBody>`)));
  z.set('ppt/slides/slide2.xml', content); z.set('ppt/slides/slide3.xml', content); z.set('ppt/slides/slide4.xml', slide(sp(`<p:txBody>${para('Terima Kasih')}</p:txBody>`)));
  z.set('ppt/slides/_rels/slide2.xml.rels', '<Relationships><Relationship Id="rId2" Type="x/notesSlide" Target="../notesSlides/notesSlide2.xml"/><Relationship Id="rId1" Type="http://x/slideLayout" Target="../slideLayouts/slideLayout12.xml"/></Relationships>');
  z.set('ppt/notesSlides/notesSlide2.xml', '<n/>');
  return z.toBuffer();
}

describe('laporan PowerPoint', () => {
  const r = buildReport(input);
  it('isi slide memakai angka laporan yang sama, rupiah penuh', () => {
    const s = reportSlides(r, null);
    expect(s.map((x) => x.title)).toEqual(['Ringkasan Anggaran TA 2026', 'Ketersediaan Anggaran per Program', 'Realisasi dan Prognosis per Bulan — Total',
      'Lampiran: Ringkasan Anggaran TA 2026 (realisasi s.d. Mar 2026)', 'Lampiran: Ketersediaan Anggaran', 'Lampiran: Realisasi dan Prognosis per Bulan Layanan — Total', 'Lampiran: Tagihan Belum Dibayar', 'Lampiran: Pembelian Parsial (kontrak selesai sebelum Desember)']);
    const t = s[3].table!;
    expect(t.rows[0].slice(0, 6)).toEqual(['SATRIA', 'Rp1.000.000', 'Rp150.000', 'Rp150.000', 'Rp700.000', 'Rp1.200.000']);
    expect(t.rows[0][6]).toMatch(/^[-−]Rp200\.000$/);
    expect(t.rows.at(-1)![0]).toBe('Total');
    // Slide visual: kartu angka memakai rupiah penuh dari laporan yang sama.
    expect(s[0].shapes).toContain('Rp1.000.000'); expect(s[0].shapes).toContain('Rp1.200.000'); expect(s[0].shapes).not.toMatch(/Juta|Miliar/);
  });
  it('poin penting dan status disusun dari angka, tanpa AI', () => {
    expect(status(r.total)).toEqual({ label: 'Diperkirakan kurang', color: 'C62828' });
    const p = keyPoints(r, r.total, r.programs);
    expect(p[0]).toBe('Realisasi dibayar s.d. Mar 2026 Rp150.000 (15,0% dari pagu).');
    expect(p[1]).toMatch(/melebihi pagu Rp200\.000\.$/);
    expect(p).toContain('SATRIA diperkirakan kurang Rp200.000.');
    expect(p.at(-1)).toBe('1 tagihan belum dibayar senilai Rp150.000.');
  });
  it('data kosong = peringatan, bukan angka', () => {
    const s = reportSlides(buildReport({ ...input, lines: [] }), null);
    expect(s).toHaveLength(1);
    expect(s[0].note).toContain('tidak diisi angka');
    expect(reportSlides(r, 'IP HUB')[0].note).toContain('IP HUB');
  });
  it('PPTX: sampul diisi, slide isi dari contoh template, slide contoh lain dan catatannya dibuang', () => {
    const z = Zip.read(buildPptx(template(), reportSlides(r, null), { title: 'Laporan PPK', meeting: 'Koordinasi', date: '8 Desember 2026', program: null }));
    const cover = z.text('ppt/slides/slide1.xml')!;
    expect(cover).toContain('<a:t>Laporan PPK</a:t>'); expect(cover).toContain('<a:t>Rapat Koordinasi</a:t>'); expect(cover).toContain('<a:t>Tanggal : 8 Desember 2026</a:t>');
    expect(cover).toContain('<a:rPr lang="en-US" b="1"><a:latin typeface="Yu Gothic"/></a:rPr>'); // format asli dipakai
    const ids = [...z.text('ppt/presentation.xml')!.matchAll(/r:id="([^"]+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['rId1', ...[0, 1, 2, 3, 4, 5, 6, 7].map((i) => `rIdLap${i}`), 'rId4']);
    expect(z.has('ppt/slides/slide2.xml') || z.has('ppt/slides/slide3.xml') || z.has('ppt/notesSlides/notesSlide2.xml')).toBe(false);
    const first = z.text('ppt/slides/slide1000.xml')!;
    expect(first).toContain('<a:t>Ringkasan Anggaran TA 2026</a:t>'); expect(first).toContain('Poin penting'); expect(first).not.toContain('Isi presentasi');
    expect(z.text('ppt/slides/slide1003.xml')).toContain('<a:tbl>');
    expect(z.text('ppt/slides/_rels/slide1000.xml.rels')).toContain('slideLayout12.xml');
    expect(z.text('ppt/slides/_rels/slide1000.xml.rels')).not.toContain('notesSlide');
    const types = z.text('[Content_Types].xml')!;
    expect(types).toContain('/ppt/slides/slide1007.xml'); expect(types).not.toContain('slide2.xml'); expect(types).not.toContain('notesSlide2');
  });
  it('template yang bukan PPTX ditolak', () => {
    const z = new Zip(); z.set('a.txt', 'x');
    expect(() => buildPptx(z.toBuffer(), [], { title: '', meeting: '', date: '', program: null })).toThrow('bukan berkas PowerPoint');
  });
});
