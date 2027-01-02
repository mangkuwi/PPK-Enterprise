/** Pilihan Tahun Anggaran bersama. Pilihan hanya diingat selama tahun kalender yang sama: 1 Januari kembali ke tahun berjalan. */
export interface SavedYear { year: number; in: number }
type YearRow = { year: number; is_active: boolean };

/** Tahun yang dibuka: pilihan terakhir di tahun ini, lalu tahun berjalan, lalu tahun aktif terbaru. */
export function pickYear(years: YearRow[], saved: SavedYear | null, current: number): number | null {
  const has = (y: number) => years.some((x) => x.year === y);
  if (saved && saved.in === current && has(saved.year)) return saved.year;
  if (years.some((x) => x.year === current && x.is_active)) return current;
  const pool = years.some((x) => x.is_active) ? years.filter((x) => x.is_active) : years;
  return pool.length ? Math.max(...pool.map((x) => x.year)) : null;
}
