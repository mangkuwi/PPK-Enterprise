import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { BarChart3, Building2, CalendarDays, Database, ChevronDown, ChevronsLeft, ChevronsRight, FilePlus2, FileSignature, Files, FileText, Hash, LayoutDashboard, Layers, Library, Receipt, Settings, Wallet, X, type LucideIcon, MailOpen, PenTool, ClipboardCheck, ClipboardList, Plane } from 'lucide-react';
import { GROUPS, sectionByKey, sectionFor } from '@shared/nav';
import { useActor } from '@/features/numbering/NumberingContext';
import { cn } from '@/lib/utils';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { BrandLogos } from './Brand';
import satelliteArt from '@/assets/branding/ilustrasi-satelit-sidebar.svg';

const ICON: Record<string, LucideIcon> = {
  dashboard: LayoutDashboard, agenda: CalendarDays, perjadin: Plane, buat: FilePlus2, undangan: MailOpen, beritaacara: ClipboardCheck, verifpenyedia: ClipboardList, tempel: PenTool, dokumen: Files, template: FileText, bank: Hash, register: Library,
  kontrak: FileSignature, tagihan: Receipt, anggaran: Wallet, penyedia: Building2, prognosis: BarChart3, pengaturan: Settings
};

const GROUP_ICON: Record<string, LucideIcon> = { 'Administrasi Dokumen': FileText, 'Nomor Surat': Hash, Kontraktual: FileSignature, Database };

const KEY = 'nd.sidebar.collapsed';
const OPEN_KEY = 'nd.sidebar.open';
const read = () => { try { const v = localStorage.getItem(KEY); return v === null ? window.innerWidth < 1100 : v === '1'; } catch { return false; } };
const readOpen = (): Record<string, boolean> => { try { return JSON.parse(localStorage.getItem(OPEN_KEY) ?? '{}') as Record<string, boolean>; } catch { return {}; } };

/** Angka pekerjaan di samping menu (agenda hari ini, dokumen dalam proses, tagihan belum dibayar); dimuat ulang tiap pindah halaman. */
function useMenuCounts(path: string): Record<string, number> {
  const { access } = usePpkAccess();
  const ppk = !!access?.perms.includes('read');
  const q = useAsync(async () => {
    const [st, home, bills] = await Promise.all([api.stats(), ppk ? api.ppk.agendas.home() : null, ppk ? api.ppk.bills.list({ status: 'diverifikasi' }) : null]);
    return { agenda: home?.today_agendas.filter((a) => a.status !== 'dibatalkan').length ?? 0, dokumen: st.activeDrafts + st.inReview, tagihan: bills?.filter((b) => b.paid < b.total).length ?? 0 };
  }, [ppk, path]);
  return q.data ?? {};
}

const Count = ({ n, red }: { n?: number; red?: boolean }) => (n ? <span className={cn('ml-auto mr-1 shrink-0 rounded-full px-1.5 text-[11px] font-bold leading-[18px] text-white', red ? 'bg-red-500' : 'bg-white/20')}>{n}</span> : null);

const PHONE = '(max-width: 767px)';
const usePhone = () => useSyncExternalStore((cb) => { const m = matchMedia(PHONE); m.addEventListener('change', cb); return () => m.removeEventListener('change', cb); }, () => matchMedia(PHONE).matches);

/** Desktop: sidebar tetap (bisa diciutkan). HP (<768 px): laci menu yang dibuka dari tombol di TopBar. */
export function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const phone = usePhone();
  const [saved, setCollapsed] = useState(read);
  const collapsed = saved && !phone;
  const [open, setOpen] = useState(readOpen);
  const loc = useLocation();
  const { serverUser } = useActor();
  const current = sectionFor(loc.pathname)?.key;
  const counts = useMenuCounts(loc.pathname);
  const navRef = useRef<HTMLElement>(null);
  // Menu aktif selalu terlihat (layar pendek / laci HP), tanpa menggeser halaman.
  useEffect(() => { navRef.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }); }, [current, mobileOpen]);
  useEffect(() => { onClose(); }, [loc.pathname, loc.search]); // eslint-disable-line react-hooks/exhaustive-deps -- tutup laci setelah pindah halaman
  useEffect(() => { try { localStorage.setItem(KEY, collapsed ? '1' : '0'); localStorage.setItem(OPEN_KEY, JSON.stringify(open)); } catch { /* penyimpanan tidak tersedia */ } }, [collapsed, open]);

  const link = (key: string, sub: boolean) => {
    const s = sectionByKey(key); const Icon = ICON[key] ?? Layers; const on = current === key;
    return (
      <NavLink key={key} to={s.to} title={collapsed ? s.label : undefined} aria-label={s.label} aria-current={on ? 'page' : undefined}
        className={cn('group/l relative flex items-center gap-3 rounded-lg px-3 text-sm transition-all duration-200', sub && !collapsed ? 'py-1.5 pl-4' : 'py-2.5 font-medium', collapsed && 'justify-center px-0',
          on ? 'bg-gradient-to-r from-blue-600 to-sky-500 font-semibold text-white shadow-lg shadow-blue-900/40' : 'text-slate-300 hover:translate-x-0.5 hover:bg-white/10 hover:text-white')}>
        {sub && !collapsed && <span aria-hidden className={cn('h-1.5 w-1.5 shrink-0 rounded-full transition-colors', on ? 'bg-white' : 'bg-slate-500 group-hover/l:bg-sky-300')} />}
        {(!sub || collapsed) && <Icon size={18} className={cn('shrink-0 transition-colors', on ? 'text-white' : 'text-slate-400 group-hover/l:text-sky-300')} />}{!collapsed && <span className="truncate">{s.label}</span>}{!collapsed && <Count n={counts[key]} red={key !== 'agenda'} />}
      </NavLink>
    );
  };

  const toggle = (
    <button onClick={() => setCollapsed(!collapsed)} className="shrink-0 rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white" aria-label={collapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'} title={collapsed ? 'Perluas' : 'Ciutkan'}>
      {collapsed ? <ChevronsRight size={18} /> : <ChevronsLeft size={18} />}
    </button>);

  return (<>
    {phone && mobileOpen && <div className="fixed inset-0 z-40 bg-slate-900/50" onClick={onClose} aria-hidden />}
    <aside className={cn('flex shrink-0 flex-col bg-gradient-to-b from-[#0b1d4a] to-[#0a2a6b] text-slate-200 transition-[width,transform] duration-150', collapsed ? 'w-16' : 'w-64', !phone && 'relative', 'overflow-hidden',
      phone && 'fixed inset-y-0 left-0 z-50 w-72 max-w-[85vw] shadow-2xl', phone && !mobileOpen && 'invisible -translate-x-full')} aria-label="Navigasi utama">
      <div className={cn('relative z-10 flex items-center gap-1 py-4', collapsed ? 'flex-col px-2' : 'px-3')}>
        <BrandLogos compact={collapsed} />
        {collapsed && toggle}
        {phone && <button onClick={onClose} className="ml-auto rounded p-1.5 text-slate-300 hover:bg-white/10 hover:text-white" aria-label="Tutup menu"><X size={20} /></button>}
      </div>
      <nav ref={navRef} className="sidebar-scroll relative z-10 min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain px-2 pb-3 pt-1">
        {GROUPS.map((g, i) => {
          if (!g.label) return <div key={i} className="space-y-1">{g.sections.map((k) => link(k, false))}</div>;
          const label = g.label;
          const hasCurrent = g.sections.includes(current ?? '');
          // Grup berisi halaman aktif terbuka bawaan, tapi tetap bisa ditutup (dulu tombolnya dinonaktifkan sehingga tidak bisa diklik).
          const isOpen = collapsed || (open[label] ?? hasCurrent);
          return (
            <div key={label}>
              {collapsed ? <div className="mx-3 my-2 border-t border-white/10" />
                : <button onClick={() => setOpen({ ...open, [label]: !isOpen })} aria-expanded={isOpen}
                  className={cn('group/g flex w-full items-center justify-between rounded-lg px-3 py-2.5 text-sm font-medium transition-colors', hasCurrent ? 'bg-white/5 text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white')}>
                  <span className="flex min-w-0 items-center gap-3">{(() => { const Icon = GROUP_ICON[label] ?? Layers; const n = isOpen ? 0 : g.sections.reduce((t, k) => t + (counts[k] ?? 0), 0); return <span className="relative"><Icon size={18} className={cn('transition-colors', hasCurrent ? 'text-sky-300' : 'text-slate-400 group-hover/g:text-sky-300')} />{n > 0 && <span className="absolute -right-2 -top-2 rounded-full bg-red-500 px-1 text-[10px] font-bold leading-4 text-white">{n}</span>}</span>; })()}{label}</span>
                  <ChevronDown size={15} className={cn('transition-transform duration-300', isOpen && 'rotate-180')} />
                </button>}
              {/* Buka/tutup beranimasi (grid 0fr→1fr); isi yang tertutup tidak bisa difokus/diklik. */}
              <div className={cn('grid transition-[grid-template-rows,opacity] duration-300 ease-out', isOpen ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')} {...(!isOpen && { inert: '' })}>
                <div className="min-h-0 overflow-hidden">
                  <div className={cn('space-y-0.5', !collapsed && 'mb-1 ml-[1.35rem] mt-0.5 border-l border-white/10 pl-2')}>{g.sections.map((k) => link(k, true))}</div>
                </div>
              </div>
            </div>
          );
        })}
      </nav>
      {/* Ilustrasi jadi latar transparan di belakang menu: tidak memakan tinggi, jadi menu tidak perlu digulir. Redup supaya tulisan tetap jelas. */}
      {!collapsed && <img src={satelliteArt} alt="" aria-hidden decoding="async" className="pointer-events-none absolute inset-x-0 bottom-7 h-[clamp(120px,30vh,260px)] w-full select-none object-contain object-bottom opacity-25 [mask-image:linear-gradient(to_right,transparent,#000_22%,#000_78%,transparent)]" />}
      {!collapsed && <div className="relative z-10 flex items-center justify-between border-t border-white/10 py-1 pl-5 pr-2 text-[11px] text-slate-400">{serverUser ? 'Terhubung ke server PPK' : 'Data tersimpan lokal · offline'}{!phone && toggle}</div>}
    </aside>
  </>);
}
