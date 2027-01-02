/** Pisahkan surat menurut tahun. Yang belum bertanggal atau menunggu tindakan pengguna selalu ikut, supaya tidak terlewat saat tahun berganti. */
export function splitYear<T>(rows: T[], year: number, dateOf: (r: T) => string, keep: (r: T) => boolean = () => false): { shown: T[]; others: Array<{ year: number; count: number }> } {
  const yearOf = (r: T) => { const m = /^(\d{4})-/.exec(dateOf(r) ?? ''); return m ? Number(m[1]) : null; };
  const inYear = (r: T) => { const y = yearOf(r); return y === null || y === year || keep(r); };
  const rest = new Map<number, number>();
  for (const r of rows) if (!inYear(r)) { const y = yearOf(r)!; rest.set(y, (rest.get(y) ?? 0) + 1); }
  return { shown: rows.filter(inYear), others: [...rest].map(([y, count]) => ({ year: y, count })).sort((a, b) => b.year - a.year) };
}
