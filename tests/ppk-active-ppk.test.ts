import { describe, expect, it } from 'vitest';
import { activePpk, soleActiveUnit, type MasterRow } from '@shared/ppk/master';

const row = (o: Record<string, string | number | null>): MasterRow => ({ id: '', created_at: '', updated_at: '', ...o }) as MasterRow;
const u6 = row({ id: 'u6', code: 'PPK.6', name: 'PPK 6', is_active: 1 });
const u3 = row({ id: 'u3', code: 'PPK.3', name: 'PPK 3', is_active: 0 });
const lama = row({ id: 'o1', unit_id: 'u6', name: 'Pejabat Lama', nip: '1', start_date: '2025-01-01', end_date: '2026-12-31' });
const baru = row({ id: 'o2', unit_id: 'u6', name: 'Pejabat Baru', nip: '2', start_date: '2027-01-01', end_date: null });

describe('PPK aktif', () => {
  it('memakai satu-satunya unit aktif; unit nonaktif (riwayat) diabaikan', () => {
    expect(soleActiveUnit([u6, u3])?.id).toBe('u6');
  });
  it('tidak otomatis bila unit aktif lebih dari satu atau tidak ada', () => {
    expect(soleActiveUnit([u6, { ...u3, is_active: 1 }])).toBeNull();
    expect(activePpk([u3], [], '2027-01-02')).toBeNull();
  });
  it('memilih pejabat yang menjabat pada tanggal itu', () => {
    expect(activePpk([u6, u3], [lama, baru], '2026-12-01')?.official?.name).toBe('Pejabat Lama');
    expect(activePpk([u6, u3], [lama, baru], '2027-01-02')?.official?.name).toBe('Pejabat Baru');
    expect(activePpk([u6], [{ ...baru, unit_id: 'u3' }], '2027-01-02')).toEqual({ unit: u6, official: null });
  });
});
