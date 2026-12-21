import { describe, expect, it } from 'vitest';
import { apMonthly, formatUsd, parseUsdInput } from '@shared/ppk/apSatria';
import { apEstimate } from '@shared/ppk/forecast';

// Angka contoh (bukan nilai kontrak sebenarnya; repo publik). Rumus sudah dicocokkan dengan BA Rekonsiliasi asli di luar repo.
const y2026 = { max_ap_usd: '60000006.00', max_ap_idr: 300_000_000_000 };

describe('AP SATRIA', () => {
  it('rumus Lampiran 8: kurs di atas 18.000 (kelebihan dibagi 50%), USD bulanan tidak dibulatkan', () => {
    // MMAP USD = 5.000.000,5; MAP' = 5.000.000,5 × 18.000 + 404 × 50% × 5.000.000,5 = 91.010.009.101 (dibulatkan di Sub Total).
    expect(apMonthly({ ...y2026, fx_estimate: '18404.00' })).toBe(128_771_110_102);
    expect(apMonthly({ ...y2026, fx_estimate: '19000.00' })).toBe(130_425_010_267);
  });
  it('kurs di bawah 18.000 ditanggung penuh (tanpa komponen 50%)', () => {
    // Sub Total = 5.000.000,5 × 17.000 + 25.000.000.000 = 110.000.008.500; PPN 12.100.000.935.
    expect(apMonthly({ ...y2026, fx_estimate: '17000.00' })).toBe(122_100_009_435);
  });
  it('membaca isian USD', () => {
    for (const s of ['70.407.594', '70407594', '$ 70,407,594.00', 'USD 70.407.594,00']) expect(parseUsdInput(s)).toBe('70407594.00');
    expect(parseUsdInput('70407594.5')).toBe('70407594.50');
    expect(parseUsdInput('7O jt')).toBeNull();
    expect(formatUsd('70407594.50')).toBe('USD 70.407.594,50');
  });
  it('estimasi mulai sesudah tagihan terakhir, BHP sisa dibagi rata', () => {
    const e = apEstimate({ monthly: 100, bhp_left: 10 }, { '2026-09': 500 }, '2026-01', '2026-12', '2026-11', '2026-12');
    expect(e).toEqual([{ month: '2026-10', amount: 103, lanjutan: false }, { month: '2026-11', amount: 103, lanjutan: false }, { month: '2026-12', amount: 104, lanjutan: false }]);
    expect(apEstimate({ monthly: 100, bhp_left: 0 }, undefined, '2026-01', '2026-12', '2026-10', '2026-12').map((x) => x.month)).toEqual(['2026-11', '2026-12']);
  });
});

describe('migrasi 20 (parameter AP SATRIA)', () => {
  it('menambah kolom tanpa mengubah nilai per tahun lama, dan ikut di skema server', async () => {
    const { openDatabase } = await import('../electron/main/db');
    const { runMigrations, LATEST_SCHEMA } = await import('../electron/main/migrations');
    const { pgSchemaSql } = await import('../electron/main/ppk/pg');
    const db = openDatabase(':memory:');
    runMigrations(db);
    for (const c of ['deleted_at', 'deleted_by', 'delete_reason']) db.exec(`ALTER TABLE ppk_invitations DROP COLUMN ${c}`); // v23 dijalankan ulang
    for (const c of ['max_ap_usd', 'max_ap_idr', 'bhp', 'fx_estimate']) db.exec(`ALTER TABLE ppk_contract_year_values DROP COLUMN ${c}`);
    db.exec('DROP TABLE ppk_spt; DROP TABLE ppk_verif_batches'); // v21, v24 dijalankan ulang
    db.pragma('user_version = 19');
    db.pragma('foreign_keys = OFF');
    db.prepare("INSERT INTO ppk_contract_year_values (contract_id, year, amount, updated_by, updated_at) VALUES ('k1', 2026, 5, 'x', 't')").run();
    expect(runMigrations(db)).toBe(LATEST_SCHEMA);
    expect(db.prepare('SELECT amount, max_ap_usd, max_ap_idr, bhp, fx_estimate FROM ppk_contract_year_values').get())
      .toEqual({ amount: 5, max_ap_usd: '', max_ap_idr: 0, bhp: 0, fx_estimate: '' });
    expect(pgSchemaSql()).toContain('ALTER TABLE ppk_contract_year_values ADD COLUMN max_ap_idr BIGINT');
  });
});
