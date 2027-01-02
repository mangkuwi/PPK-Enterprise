import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useAsync } from '@/hooks/useAsync';
import { useActor } from '@/features/numbering/NumberingContext';
import { useFeedback, errMsg } from '@/components/ui/feedback';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { api } from '@/services/api';
import { jakartaToday } from '@shared/date';
import { pickYear, type SavedYear } from '@shared/ppk/fiscalYear';
import type { MasterRow } from '@shared/ppk/master';
import { usePpkAccess, PPK_SESSION_EVENT } from './usePpkAccess';

const KEY = 'ppk-ta';
const readSaved = (): SavedYear | null => { try { return JSON.parse(localStorage.getItem(KEY) ?? 'null') as SavedYear | null; } catch { return null; } };

interface FiscalYears { years: MasterRow[]; id: string; year: number; current: number; setId: (id: string) => void; reload: () => void; canOpen: boolean; locked: boolean; setLocked: (b: boolean) => void }
const Ctx = createContext<FiscalYears>({ years: [], id: '', year: 0, current: 0, setId: () => undefined, reload: () => undefined, canOpen: false, locked: false, setLocked: () => undefined });

/** Satu pilihan Tahun Anggaran untuk Dashboard, Anggaran, Kontrak, Tagihan, Rekonsiliasi, dan Monitoring. */
export function FiscalYearProvider({ children }: { children: ReactNode }) {
  const { actor } = useActor();
  const { access, can } = usePpkAccess();
  const read = !!access?.perms.includes('read');
  const fy = useAsync(() => (read ? api.ppk.masterList('fiscal_years') : Promise.resolve([])), [read, actor?.id]);
  const { reload } = fy;
  useEffect(() => { window.addEventListener(PPK_SESSION_EVENT, reload); return () => window.removeEventListener(PPK_SESSION_EVENT, reload); }, [reload]);
  const [saved, setSaved] = useState(readSaved);
  const current = Number(jakartaToday().slice(0, 4));
  const canOpen = can('master');
  const [locked, setLocked] = useState(false);
  const value = useMemo<FiscalYears>(() => {
    const years = [...(fy.data ?? [])].sort((a, b) => Number(b.year) - Number(a.year));
    const year = pickYear(years.map((y) => ({ year: Number(y.year), is_active: !!y.is_active })), saved, current);
    return {
      years, year: year ?? current, current, reload, canOpen, locked, setLocked,
      id: String(years.find((y) => Number(y.year) === year)?.id ?? ''),
      setId: (id) => {
        const y = years.find((x) => String(x.id) === id); if (!y) return;
        const next = { year: Number(y.year), in: current };
        localStorage.setItem(KEY, JSON.stringify(next)); setSaved(next);
      }
    };
  }, [fy.data, saved, current, reload, canOpen, locked]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useFiscalYears = () => useContext(Ctx);

/** Kunci pilihan TA selama formulir terbuka supaya isian tidak tersimpan ke tahun lain. */
export function useLockFiscalYear() {
  const { setLocked } = useFiscalYears();
  useEffect(() => { setLocked(true); return () => setLocked(false); }, [setLocked]);
}

/** Pemilih TA di kepala aplikasi. Kuning bila bukan tahun berjalan; tombol buka tahun bila tahun berjalan belum ada. */
export function FiscalYearPicker() {
  const { years, id, year, current, setId, reload, canOpen, locked } = useFiscalYears();
  const { confirm, toast } = useFeedback();
  const [busy, setBusy] = useState(false);
  if (!years.length) return null;
  const other = year !== current;
  const missing = !years.some((y) => Number(y.year) === current);
  const open = async () => {
    if (!(await confirm({ title: `Buka Tahun Anggaran ${current}?`, message: `TA ${current} ditambahkan ke daftar tahun. Data TA sebelumnya tidak berubah. Setelah dibuka, isi pagu TA ${current} dulu, lalu kontrak, lalu tagihan.`, confirmLabel: `Buka TA ${current}` }))) return;
    setBusy(true);
    try {
      await api.ppk.masterSave('fiscal_years', { year: current, is_active: true });
      // Pilihan lama dilepas supaya langsung pindah ke tahun yang baru dibuka.
      localStorage.removeItem(KEY); toast(`TA ${current} dibuka. Lanjutkan dengan mengisi pagu.`, 'success'); reload();
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <div className="order-last flex basis-full flex-wrap items-center gap-2 md:order-none md:basis-auto">
      <label className={cn('flex h-9 items-center gap-1 rounded-lg pl-3 text-sm font-bold text-navy-900', other ? 'bg-amber-300' : 'bg-white')}>
        Tahun Anggaran
        <select value={id} disabled={locked} title={locked ? 'Tutup formulir dulu untuk mengganti tahun' : undefined} onChange={(e) => setId(e.target.value)} className="h-full cursor-pointer rounded-lg disabled:cursor-not-allowed disabled:opacity-60 bg-transparent pl-1 pr-2 font-bold focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-400">
          {years.map((y) => <option key={y.id} value={y.id}>{String(y.year)}</option>)}
        </select>
      </label>
      {other && !missing && <span className="text-xs font-semibold text-amber-200">Bukan tahun berjalan</span>}
      {missing && canOpen && <Button size="sm" disabled={busy} onClick={open} className="bg-blue-600 hover:bg-blue-500">Buka TA {current}</Button>}
      {missing && !canOpen && <span className="text-xs font-semibold text-amber-200">TA {current} belum dibuka admin</span>}
    </div>
  );
}
