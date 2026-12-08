/**
 * Kurs JISDOR (USD/IDR) dari halaman Bank Indonesia. BI tidak menyediakan API resmi; halaman memuat tabel
 * "Tanggal | Kurs" berisi baris seperti "7 Desember 2026 | Rp 18.404,00". Teks HTML dibaca tanpa bergantung pada id/kelas tabel.
 * Kurs disimpan sebagai teks desimal ("18404.00"), sesuai aturan kurs/valas di aplikasi.
 */
export const JISDOR_URL = 'https://www.bi.go.id/id/statistik/informasi-kurs/jisdor/default.aspx';
export interface Jisdor { date: string; rate: string }
export interface JisdorState extends Partial<Jisdor> { source: 'bi' | 'manual' | null; checked_at: string | null; error: string | null }

const MONTHS = ['januari', 'februari', 'maret', 'april', 'mei', 'juni', 'juli', 'agustus', 'september', 'oktober', 'november', 'desember'];

/** Baris terbaru tabel JISDOR, atau null bila tidak ada baris yang wajar (halaman berubah). */
export function parseJisdor(html: string): Jisdor | null {
  const text = html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const rows: Jisdor[] = [];
  for (const m of text.matchAll(/(\d{1,2}) (Januari|Februari|Maret|April|Mei|Juni|Juli|Agustus|September|Oktober|November|Desember) (\d{4}) Rp ?(\d{1,3}(?:\.\d{3})+),(\d{2})/gi)) {
    const rate = Number(m[4].replace(/\./g, ''));
    // Batas kewajaran rupiah per dolar: menolak angka lain yang kebetulan berpola sama.
    if (rate < 5_000 || rate > 100_000) continue;
    rows.push({ date: `${m[3]}-${String(MONTHS.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`, rate: `${rate}.${m[5]}` });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date))[0] ?? null;
}

/** "18404.00" → "Rp18.404,00" (rupiah penuh, dua desimal seperti BI). */
export function formatKurs(rate: string): string {
  const [i, d = '00'] = rate.split('.');
  return `Rp${Number(i).toLocaleString('id-ID')},${d.padEnd(2, '0').slice(0, 2)}`;
}

/** Isian manual admin: "18.404,00", "18404", "18404.5" → "18404.00"/"18404.50"; null bila tidak wajar. */
export function parseKursInput(s: string): string | null {
  const t = s.replace(/\s|Rp/gi, '');
  const m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:[,.](\d{1,2}))?$/.exec(t);
  if (!m) return null;
  const i = Number(m[1].replace(/\./g, ''));
  return i >= 5_000 && i <= 100_000 ? `${i}.${(m[2] ?? '00').padEnd(2, '0')}` : null;
}
