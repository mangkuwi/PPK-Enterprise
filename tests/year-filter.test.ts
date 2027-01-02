import { describe, expect, it } from 'vitest';
import { splitYear } from '@shared/yearFilter';
import { emptyBa, skBedaTahun } from '@shared/beritaAcara';

describe('surat per tahun', () => {
  it('tahun terpilih, yang belum bertanggal, dan yang menunggu tindakan tampil; sisanya dihitung per tahun', () => {
    const rows = [{ id: 'a', d: '2027-01-04' }, { id: 'b', d: '2026-12-30' }, { id: 'c', d: '' }, { id: 'd', d: '2026-12-31', w: true }, { id: 'e', d: '2025-02-01' }];
    const r = splitYear(rows, 2027, (x) => x.d, (x) => !!x.w);
    expect(r.shown.map((x) => x.id)).toEqual(['a', 'c', 'd']);
    expect(r.others).toEqual([{ year: 2026, count: 1 }, { year: 2025, count: 1 }]);
  });
  it('BA 2027 dengan SK KPA TA 2026 diingatkan; BA retro 2026 tidak', () => {
    const ba = (bulan: string) => ({ ...emptyBa({ tanggal: '2027-02-02', kategori: 'verifikasi_retro' }), sla: [{ bulan, hub: 'X', rows: [] }] });
    expect(skBedaTahun(ba('2027-01'))).toEqual({ kerja: 2027, sk: 2026 });
    expect(skBedaTahun(ba('2026-12'))).toBeNull();
    expect(skBedaTahun(emptyBa({ tanggal: '2027-02-02' }))).toBeNull();
  });
});
