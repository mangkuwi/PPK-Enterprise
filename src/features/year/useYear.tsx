import { useState } from 'react';
import { Select } from '@/components/ui/form';
import { cn } from '@/lib/utils';
import { jakartaToday } from '@shared/date';

const KEY = 'tahun-surat';
export const yearNow = () => Number(jakartaToday().slice(0, 4));
const read = () => { const [y, at] = (sessionStorage.getItem(KEY) ?? '').split('|').map(Number); return y && at === yearNow() ? y : yearNow(); };

/** Tahun yang ditampilkan di Nomor Surat, Surat Undangan, Berita Acara, Arsip, dan Perjalanan Dinas: bawaan tahun berjalan,
 *  pilihan lain diingat selama aplikasi terbuka dan dilepas begitu tahun berganti. */
export function useYear() {
  const [year, set] = useState(read);
  return [year, (y: number) => { sessionStorage.setItem(KEY, `${y}|${yearNow()}`); set(y); }] as const;
}

export function YearSelect({ value, onChange, all, className }: { value: number | null; onChange: (y: number | null) => void; all?: boolean; className?: string }) {
  const now = yearNow();
  const years = [...new Set([...Array.from({ length: 8 }, (_, i) => now + 1 - i), ...(value ? [value] : [])])].sort((a, b) => b - a);
  return (
    <Select className={cn('w-auto', value !== now && 'border-amber-400 bg-amber-50 font-semibold', className)} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)} aria-label="Tahun">
      {all && <option value="">Semua tahun</option>}
      {years.map((y) => <option key={y} value={y}>Tahun {y}</option>)}
    </Select>
  );
}

/** Petunjuk bahwa ada data di tahun lain, sekali tekan untuk membukanya. */
export function OtherYears({ others, label, onPick }: { others: Array<{ year: number; count: number }>; label: string; onPick: (y: number) => void }) {
  if (!others.length) return null;
  return (
    <p className="mt-3 text-sm text-slate-600">Tahun lain: {others.map((o, i) => (
      <span key={o.year}>{i > 0 && ', '}<button type="button" className="font-medium text-blue-700 hover:underline" onClick={() => onPick(o.year)}>{o.count} {label} tahun {o.year}</button></span>))}
    </p>
  );
}
