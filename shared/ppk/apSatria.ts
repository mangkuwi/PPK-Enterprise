/**
 * Prognosis Pembayaran Ketersediaan Layanan (AP) KPBU SATRIA per bulan, dengan kurs perkiraan PPK.
 * Rumus Lampiran 8 Perjanjian Kerjasama (sama dengan BA Rekonsiliasi Tagihan bulanan), dengan NAD = 0 (prognosis tanpa pengurangan SLA):
 *   MAP(USD)'mn = MAP(USD)mn × min(18.000, FX) + max(FX − 18.000, 0) × 50% × MAP(USD)mn   (FXref × FXi = min(18.000, FX))
 *   Sub Total = ROUNDDOWN(MAP(USD)'mn + MaxAP(IDR)n/12); PPN = ROUNDDOWN(11% × Sub Total); Grand Total = Sub Total + PPN.
 * MMAP(USD) tidak dibulatkan (pecahan sen ikut dihitung, seperti BA). Dihitung dengan BigInt agar tepat sampai rupiah.
 */

export interface ApYear { max_ap_usd: string; max_ap_idr: number; fx_estimate: string }

const FX_CAP = 1_800_000n; // 18.000,00 dalam sen
// shortcut: PPN 11% tetap seperti di BA Rekonsiliasi 2026; jadikan isian bila tarif PPN berubah.
const PPN_PERMIL = 110n;

const cents = (dec: string) => { const [i, d = ''] = dec.split('.'); return BigInt(i) * 100n + BigInt((d + '00').slice(0, 2)); };

/** Grand Total AP satu bulan (rupiah bulat, termasuk PPN; belum termasuk pass-through BHP Frekuensi). */
export function apMonthly(y: ApYear): number {
  const usd = cents(y.max_ap_usd); const fx = cents(y.fx_estimate);
  // 2 × faktor kurs (sen): 2 × min(cap, FX) + max(FX − cap, 0) → MAP(USD)' = usd/100/12 × faktor/100/2.
  const f2 = 2n * (fx < FX_CAP ? fx : FX_CAP) + (fx > FX_CAP ? fx - FX_CAP : 0n);
  const sub = (usd * f2 + BigInt(y.max_ap_idr) * 20_000n) / 240_000n;
  return Number(sub + (sub * PPN_PERMIL) / 1000n);
}

/** Isian USD: "60.000.000", "60.000.000,50", "60,000,000.50", "60000000.5", "$ 60000000" → "60000000.50"; null bila tidak wajar. */
export function parseUsdInput(s: string): string | null {
  const t = s.replace(/\s|\$|USD/gi, '');
  let m = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/.exec(t); // format Indonesia
  if (!m) m = /^(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?$/.exec(t); // format Inggris / desimal titik
  if (!m) return null;
  const i = m[1].replace(/[.,]/g, '');
  return i.length <= 13 ? `${BigInt(i)}.${(m[2] ?? '00').padEnd(2, '0')}` : null;
}

/** "60000000.50" → "USD 60.000.000,50". */
export function formatUsd(v: string): string {
  const [i, d = '00'] = v.split('.');
  return `USD ${BigInt(i).toLocaleString('id-ID')},${d.padEnd(2, '0').slice(0, 2)}`;
}
