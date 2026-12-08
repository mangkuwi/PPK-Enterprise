import { describe, expect, it } from 'vitest';
import { formatKurs, parseJisdor, parseKursInput } from '@shared/jisdor';

describe('kurs JISDOR', () => {
  it('membaca baris terbaru dari tabel halaman BI', () => {
    const html = `<h3>Informasi Kurs JISDOR</h3><table><tr><th>Tanggal</th><th>Kurs</th></tr>
      <tr><td>4 Desember 2026</td><td>Rp 18.417,00</td></tr><tr><td>7 Desember 2026</td><td>Rp&nbsp;18.404,00</td></tr>
      <tr><td>24 November 2026</td><td>Rp 18.204,00</td></tr></table><p>Penetapan JISDOR tanggal 26 November 2021 menggunakan data H-1</p>`;
    expect(parseJisdor(html)).toEqual({ date: '2026-12-07', rate: '18404.00' });
  });
  it('halaman tanpa tabel atau angka tidak wajar = null', () => {
    expect(parseJisdor('<p>Please enable scripts</p>')).toBeNull();
    expect(parseJisdor('<td>7 Desember 2026</td><td>Rp 1.000,00</td>')).toBeNull();
  });
  it('format dan isian manual', () => {
    expect(formatKurs('18404.00')).toBe('Rp18.404,00');
    expect(parseKursInput('Rp 18.404,50')).toBe('18404.50');
    expect(parseKursInput('18404')).toBe('18404.00');
    expect(parseKursInput('18,4')).toBeNull();
    expect(parseKursInput('abc')).toBeNull();
  });
});
