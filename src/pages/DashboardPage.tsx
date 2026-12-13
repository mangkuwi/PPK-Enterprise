import { useEffect, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { m } from 'motion/react';
import { Activity, ArrowRight, BarChart3, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock, CloudUpload, FilePlus2, FileSignature, FileText, Gauge, Globe, Hash, Layers, ListTodo, Mail, MapPin, MessageCircle, Network, Plus, Receipt, RefreshCw, Satellite, TrendingUp, Video, Wallet, Wifi, Zap } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Badge, Empty, STATUS_LABEL, STATUS_TONE } from '@/components/ui/card';
import { PpkGate } from '@/features/ppk/PpkGate';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { useActor } from '@/features/numbering/NumberingContext';
import { AgendaCalendar, timeText } from '@/features/ppk/AgendaViews';
import { TodoList } from '@/features/ppk/TodoList';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { cn, formatDateTime } from '@/lib/utils';
import { addDays, formatDateID, isoWeek, jakartaToday } from '@shared/date';
import { dashboardYear, monitoredPrograms, programProgress } from '@shared/dashboard';
import { calendarDays, dayName, joinButton, liveState, meetingMode, shiftCursor, type Agenda } from '@shared/ppk/agenda';
import { taskStats } from '@shared/ppk/tasks';
import { timeAgo, type ActivityKind } from '@shared/ppk/activity';
import { formatRupiah } from '@shared/ppk/money';
import { MONTH_LABEL } from '@shared/ppk/forecast';
import { ExecutiveDashboard } from './ExecutiveDashboard';
import networkAccent from '@/assets/branding/aksen-jaringan-indonesia.svg';

/** Jam WIB 'HH:MM', diperbarui tiap 30 detik. */
function useJakartaClock() {
  const read = () => new Date().toLocaleTimeString('sv-SE', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' });
  const [t, setT] = useState(read);
  useEffect(() => { const id = setInterval(() => setT(read()), 30000); return () => clearInterval(id); }, []);
  return t;
}

/** Angka yang naik dari 0 saat pertama tampil (0,7 detik). Dimatikan bila pengguna memilih kurangi gerakan. */
function CountUp({ value }: { value: number }) {
  const [n, setN] = useState(value);
  useEffect(() => {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || value === 0) { setN(value); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => { const p = Math.min(1, (t - t0) / 700); setN(Math.round(value * (1 - (1 - p) ** 3))); if (p < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{n.toLocaleString('id-ID')}</>;
}

/** Kelas kartu kaca bersama: putih tembus pandang, sudut besar, bayangan ungu lembut. */
const GLASS_BASE = 'rounded-3xl border border-white/80 bg-white/75 shadow-[0_10px_30px_-14px_rgba(67,56,202,0.25)] backdrop-blur-md';
const GLASS = `animate-rise motion-reduce:animate-none ${GLASS_BASE}`;
/** Panel besar muncul naik saat digulir masuk layar (sekali saja); MotionConfig di App mematikan geraknya bila kurangi gerakan. */
const REVEAL = { initial: { opacity: 0, y: 16 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, amount: 0.1 }, transition: { duration: 0.5, ease: [0.2, 0.7, 0.2, 1] } } as const;
/** Muncul naik bertahap; `i` = urutan kartu. */
const rise = (i: number) => ({ className: 'animate-rise motion-reduce:animate-none', style: { animationDelay: `${i * 60}ms` } });

/** Kartu ringkasan kaca: ikon, label kecil kanan atas (badge), angka besar. `accent` = kartu biru penuh (dipakai untuk realisasi). */
function StatCard({ to, icon: Icon, label, value, text, hint, badge, accent, i }: { to?: string; icon: typeof Hash; label: string; value?: number | null; text?: string; hint: ReactNode; badge?: [string, 'merah' | 'hijau'] | null; accent?: boolean; i: number }) {
  const r = rise(i);
  const body = <>
    <div className="flex items-center justify-between gap-2">
      <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-xl shadow-sm', accent ? 'bg-white/15 text-white' : 'bg-white text-blue-700')}><Icon size={17} /></span>
      {badge && <span className={cn('truncate rounded-full px-2 py-0.5 text-[11px] font-bold', accent ? 'bg-white/20 text-white' : badge[1] === 'merah' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700')}>{badge[0]}</span>}
    </div>
    <div className={cn('mt-3 font-bold tracking-tight', accent ? 'text-xl text-white sm:text-2xl' : 'text-3xl text-navy-950')}>{text ?? (value == null ? '–' : <CountUp value={value} />)}</div>
    <div className={cn('text-sm font-semibold leading-tight', accent ? 'text-white' : 'text-slate-700')}>{label}</div>
    <div className={cn('truncate text-xs', accent ? 'text-blue-100' : 'text-slate-500')} title={typeof hint === 'string' ? hint : undefined}>{hint}</div>
  </>;
  const cls = cn(accent ? 'animate-rise motion-reduce:animate-none rounded-3xl border border-white/20 bg-gradient-to-br from-blue-600 to-[#0b2a6b] shadow-[0_16px_34px_-16px_rgba(29,78,216,0.7)]' : GLASS, r.className,
    'group block h-full min-w-0 p-4 transition duration-200 sm:col-span-3', accent && 'col-span-2', to && 'hover:-translate-y-1 hover:shadow-[0_16px_36px_-14px_rgba(29,78,216,0.4)]', to && !accent && 'hover:bg-white');
  return to ? <Link to={to} className={cls} style={r.style}>{body}</Link> : <div className={cls} style={r.style}>{body}</div>;
}

/** Sapaan menurut jam WIB. */
const greet = (now: string) => { const h = Number(now.slice(0, 2)); return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam'; };

const quickActs = (inbox: number | null) => [['/undangan', Mail, 'Buat Surat Undangan', 'Susun & kirim undangan rapat', null], ['/ppk/kotak-masuk', MessageCircle, 'Cek Kotak Masuk', 'Pesan WhatsApp & surat masuk', inbox],
  ['/berita-acara', FileText, 'Buat Berita Acara', 'BA rutin / retro & tanda tangan', null], ['/register/surat-keluar', Hash, 'Nomor Surat', 'Siapkan atau catat nomor', null]] as const;

/** Spanduk biru pendek selebar layar: sapaan + satu-satunya tanggal hari ini | 4 aksi harian | agenda hari ini (maks 2). */
function BannerE({ name, now, today, list, me, inbox, late }: { name?: string; now: string; today: string; list: Agenda[]; me?: string; inbox: number | null; late: number }) {
  return (
    <section className="col-span-2 grid grid-cols-1 gap-4 overflow-hidden rounded-3xl bg-gradient-to-br from-[#0b2a6b] via-[#1e40af] to-[#2563eb] p-5 text-white shadow-[0_22px_44px_-20px_rgba(29,78,216,0.6)] sm:col-span-6 xl:col-span-12 xl:grid-cols-[15rem_1fr_24rem] xl:items-center">
      <div className="min-w-0"><span className="text-xs text-blue-100">{greet(now)}{name && `, ${name}`}</span>
        <b className="mt-1 block text-2xl leading-tight">{dayName(today)}, {formatDateID(today)}</b>
        <span className="text-xs text-blue-100">Minggu ke-{isoWeek(today)} · {now} WIB</span>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[11px] font-semibold">{late > 0 && <span className="rounded-full bg-red-500/90 px-2 py-0.5">{late} tugas terlambat</span>}<span className="rounded-full bg-white/15 px-2 py-0.5">{list.length} agenda hari ini</span></div></div>
      <div className="grid min-w-0 grid-cols-2 gap-2 xl:grid-cols-4">{quickActs(inbox).map(([to, Icon, label, , n]) => (
        <Link key={to} to={to} className="relative flex flex-col items-center gap-2 rounded-2xl bg-white/10 px-2 py-3 text-center text-sm font-semibold ring-1 ring-white/20 transition hover:-translate-y-0.5 hover:bg-white/20">
          <span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-[#1e40af]"><Icon size={20} /></span>{label}
          {!!n && <span className="absolute right-2 top-2 rounded-full bg-red-500 px-1.5 text-[11px] font-bold">{n}</span>}</Link>))}</div>
      <div className="min-w-0 rounded-2xl bg-white p-3 text-slate-700"><div className="mb-1.5 flex items-center justify-between text-xs font-semibold text-blue-700"><span>AGENDA HARI INI</span><Link to="/ppk/agenda" className="hover:underline">Semua →</Link></div>
        {list.length ? <AgendaCompact list={list} today={today} now={now} me={me} max={2} /> : <p className="text-sm text-slate-500">Tidak ada agenda hari ini.</p>}</div>
    </section>
  );
}

/** Panel kartu kaca dengan judul, ikon, tautan "Lihat semua", dan tombol tambahan di kanan. */
function Panel({ icon: Icon, title, to, action, children, className }: { icon: typeof Hash; title: ReactNode; to?: string; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <m.div {...REVEAL} className={cn(GLASS_BASE, 'h-full min-w-0 p-4 sm:p-5', className)}>
      <div className="mb-3 flex items-center justify-between gap-2"><h2 className="flex items-center gap-2 text-lg font-bold text-navy-900"><span className="grid h-8 w-8 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><Icon size={18} /></span> {title}</h2>
        <div className="flex items-center gap-3">{action}{to && <Link to={to} className="flex items-center gap-1 whitespace-nowrap text-sm font-semibold text-blue-700 hover:underline">Lihat Semua <ArrowRight size={14} /></Link>}</div></div>
      {children}
    </m.div>
  );
}

const MODE_TONE = { Online: 'text-blue-700', Offline: 'text-slate-600', Hybrid: 'text-violet-700' } as const;

/** Baris agenda ringkas (2 baris per agenda): jam + judul, lalu jenis rapat · lokasi · tanda Anda PIC. Tombol Join tetap ada. */
function AgendaCompact({ list, today, now, me, max }: { list: Agenda[]; today: string; now: string; me?: string; max: number }) {
  const rest = list.length - max;
  // Yang sedang/akan berlangsung tampil dulu; yang sudah selesai turun ke bawah (sort stabil).
  const done = (a: Agenda) => !!a.end_time && a.end_time <= now;
  list = [...list].sort((a, b) => Number(done(a)) - Number(done(b)));
  return (
    <ul className="space-y-1.5">{list.slice(0, max).map((a) => {
      const live = liveState(a, today, now); const past = done(a);
      const mode = meetingMode(a); const join = a.meeting_url ? joinButton(a.meeting_url) : null;
      const mine = a.pic?.id === me ? 'Anda PIC' : a.support.some((p) => p.id === me) ? 'Anda ikut' : null;
      return (
        <li key={a.id} className={cn('flex items-center gap-2.5 rounded-xl bg-white/70 px-3 py-2', live === 'berlangsung' ? 'bg-green-50 ring-1 ring-green-300' : past && 'opacity-60')}>
          <span className={cn('w-1 self-stretch rounded-full', live === 'berlangsung' ? 'bg-green-500' : mode === 'Hybrid' ? 'bg-violet-600' : 'bg-blue-600')} aria-hidden />
          <Link to={`/ppk/agenda/${a.id}`} className="min-w-0 flex-1" title={a.title}>
            <div className="flex items-baseline gap-2"><b className="shrink-0 text-sm tabular-nums text-navy-900">{a.start_time || timeText(a)}</b><span className="truncate text-sm font-semibold text-navy-900 hover:underline">{a.title}</span></div>
            <div className="flex items-center gap-1.5 text-xs text-slate-600">
              <span className={cn('inline-flex shrink-0 items-center gap-1 font-medium', MODE_TONE[mode])}>{mode === 'Offline' ? <MapPin size={11} /> : <Video size={11} />}{mode}</span>
              {a.location && <span className="truncate">· {a.location}</span>}
              {live === 'berlangsung' ? <span className="shrink-0 font-semibold text-green-700">· Berlangsung</span> : mine && <span className="shrink-0 rounded-full bg-indigo-100 px-1.5 font-semibold text-indigo-800">{mine}</span>}
            </div>
          </Link>
          {join && <a href={a.meeting_url} target="_blank" rel="noreferrer" title={join} className="shrink-0 rounded-lg bg-blue-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"><Video size={14} className="inline" /> Join</a>}
        </li>);
    })}
    {rest > 0 && <li><Link to="/ppk/agenda" className="block rounded-xl px-3 py-1.5 text-center text-xs font-semibold text-blue-700 hover:bg-white/70">+{rest} agenda lainnya hari ini →</Link></li>}
    </ul>
  );
}

/** Kalender & Agenda Mendatang: kalender bulan ringkas di kiri, daftar mendatang (atau agenda tanggal yang diklik) di kanan. */
function KalenderMendatangPanel({ upcoming, today, canAdd, className }: { upcoming: Agenda[]; today: string; canAdd: boolean; className?: string }) {
  const [sel, setSel] = useState<string | null>(null);
  const [cursor, setCursor] = useState(today);
  const days = calendarDays('bulan', cursor);
  const cal = useAsync(() => api.ppk.agendas.list({ from: days[0], to: days.at(-1)!, status: 'aktif' }), [days[0], days.at(-1)]);
  const month = (cal.data ?? []).filter((a) => !a.archived_at);
  const list = sel ? month.filter((a) => a.agenda_date === sel) : upcoming.filter((a) => a.status === 'terjadwal').slice(0, 4);
  return (
    <Panel className={className} icon={CalendarDays} title="Kalender & Agenda Mendatang" action={canAdd && <Link to="/ppk/agenda?baru=1" aria-label="Tambah Agenda" title="Tambah Agenda" className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-2.5 py-1.5 text-sm font-semibold text-white hover:bg-blue-700"><Plus size={15} /><span className="max-sm:hidden">Tambah</span></Link>}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-1">
            <button className="rounded p-1 text-slate-600 hover:bg-slate-100" aria-label="Bulan sebelumnya" onClick={() => setCursor(shiftCursor('bulan', cursor, -1))}><ChevronLeft size={18} /></button>
            <button className="rounded p-1 text-slate-600 hover:bg-slate-100" aria-label="Bulan berikutnya" onClick={() => setCursor(shiftCursor('bulan', cursor, 1))}><ChevronRight size={18} /></button>
            <span className="ml-1 text-sm font-bold text-navy-900">{formatDateID(`${cursor.slice(0, 8)}01`).replace(/^\d+\s/, '')}</span>
            {cursor.slice(0, 7) !== today.slice(0, 7) && <button className="ml-auto text-xs font-semibold text-blue-700 hover:underline" onClick={() => { setCursor(today); setSel(null); }}>Hari ini</button>}
          </div>
          <AgendaCalendar view="bulan" setView={() => undefined} cursor={cursor} setCursor={setCursor} today={today} agendas={month} selected={sel} onSelect={setSel} onOpen={() => undefined} compact hideHeader />
          {cal.error && <p className="mt-2 text-sm text-red-700">{cal.error}</p>}
        </div>
        <div className="min-w-0">
          <div className="mb-2 flex items-center justify-between gap-2"><b className="text-sm text-navy-900">{sel ? `${dayName(sel)}, ${formatDateID(sel)}` : 'Agenda Mendatang'}</b>
            {sel ? <button className="text-xs font-semibold text-blue-700 hover:underline" onClick={() => setSel(null)}>Tutup</button>
              : <Link to="/ppk/agenda" className="flex items-center gap-1 whitespace-nowrap text-xs font-semibold text-blue-700 hover:underline">Lihat Semua <ArrowRight size={13} /></Link>}</div>
          {!list.length && <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">{sel ? 'Tidak ada agenda pada tanggal ini.' : 'Tidak ada agenda dalam 7 hari ke depan.'}</p>}
          <ul className="divide-y divide-slate-100">{list.map((a) => {
            const mode = meetingMode(a);
            return (
              <li key={a.id}><Link to={`/ppk/agenda/${a.id}`} className="flex items-center gap-3 py-2 hover:bg-slate-50">
                <div className="w-12 shrink-0 rounded-lg bg-slate-100 py-1 text-center leading-tight text-navy-900"><div className="text-xs">{dayName(a.agenda_date).slice(0, 3)}</div><b className="text-sm">{Number(a.agenda_date.slice(8))}</b><div className="text-[10px]">{MONTH_LABEL[Number(a.agenda_date.slice(5, 7)) - 1]}</div></div>
                <div className="min-w-0 flex-1"><div className="line-clamp-2 text-sm font-semibold leading-snug text-navy-900">{a.title}</div>
                  <div className="flex flex-wrap gap-x-3 text-xs text-slate-600"><span className="inline-flex items-center gap-1"><Clock size={12} />{timeText(a)}</span><span className={cn('inline-flex items-center gap-1 font-medium', MODE_TONE[mode])}>{mode === 'Offline' ? <MapPin size={12} /> : <Video size={12} />}{mode}</span></div></div>
                <ChevronRight size={16} className="shrink-0 text-blue-600" />
              </Link></li>);
          })}</ul>
        </div>
      </div>
    </Panel>
  );
}

const ACT_ICON: Record<ActivityKind, [typeof Hash, string]> = {
  dokumen: [FileText, 'bg-green-100 text-green-700'], unggah: [CloudUpload, 'bg-blue-100 text-blue-700'], tugas: [CheckCircle2, 'bg-violet-100 text-violet-700'],
  agenda: [CalendarDays, 'bg-indigo-100 text-indigo-700'], status: [RefreshCw, 'bg-amber-100 text-amber-700']
};

/** Aktivitas Terbaru: log audit PPK + naskah dinas terbaru, digabung dan diurutkan waktu. */
function ActivityPanel({ ppk, docs, className }: { ppk: boolean; className?: string; docs: Array<{ id: string; title: string; category_name: string; created_at: string }> }) {
  const act = useAsync(() => (ppk ? api.ppk.activity() : Promise.resolve([])), [ppk]);
  const items = [...(act.data ?? []), ...docs.map((d) => ({ at: d.created_at, actor: '', kind: 'dokumen' as const, text: `${d.category_name || 'Naskah'} dibuat: ${d.title}` }))]
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 6);
  return (
    <Panel className={className} icon={Activity} title="Aktivitas Terbaru" to={ppk ? undefined : '/archive'}>
      {act.error && <p className="text-sm text-red-700">{act.error}</p>}
      {!items.length && !act.loading && <Empty>Belum ada aktivitas.</Empty>}
      <ul className="space-y-2">{items.map((x, i) => {
        const [Icon, tone] = ACT_ICON[x.kind];
        return (
          <li key={`${x.at}${i}`} className="flex gap-3">
            <span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-lg', tone)}><Icon size={16} /></span>
            <div className="min-w-0"><div className="truncate text-sm font-medium text-navy-900" title={x.text}>{x.text}</div>
              <div className="text-xs text-slate-500">{timeAgo(x.at)}{x.actor && ` · ${x.actor}`}</div></div>
          </li>);
      })}</ul>
    </Panel>
  );
}

const PROGRAM_ICON: Record<string, [typeof Hash, string]> = {
  satria: [Satellite, 'bg-green-600'], iphub: [Network, 'bg-blue-600'], iptransit: [Globe, 'bg-violet-600'], akses: [Wifi, 'bg-amber-500']
};

/** Monitoring Program: realisasi anggaran nyata per program dipantau (+ program lain), dan ringkasan kontrak/tagihan. */
function MonitoringPanel({ o, today, className }: { o: ReturnType<typeof usePpkOverview>; today: string; className?: string }) {
  const lines = o.budget.data ?? [];
  const years = [...new Set(lines.map((l) => l.year))].sort((a, b) => b - a);
  const [chosen, setYear] = useState<number | null>(null);
  const year = chosen ?? dashboardYear(lines, Number(today.slice(0, 4)));
  const prog = programProgress(lines, year);
  const { rows, others } = monitoredPrograms(prog.programs);
  const unpaid = (o.bills.data ?? []).filter((b) => b.paid < b.total);
  const active = o.contracts.data ?? [];
  const ending = active.filter((c) => c.effective_end >= today && c.effective_end <= addDays(today, 30)).length;
  const bar = (p: { name: string; pct: number; pagu: number; billed: number }, color: string, icon?: [typeof Hash, string], sub?: string) => (
    <li key={p.name} className="flex items-center gap-3 py-2.5">
      {icon && <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-lg text-white', icon[1])}>{(() => { const I = icon[0]; return <I size={18} />; })()}</span>}
      <div className="w-32 shrink-0 font-bold text-navy-900" title={sub}>{p.name}</div>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-slate-600">Realisasi Anggaran: {p.pagu ? `${p.pct.toLocaleString('id-ID')}%` : 'belum ada pagu'}</div>
        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200"><div className={cn('h-full rounded-full', color)} style={{ width: `${Math.min(100, p.pct)}%` }} /></div>
        <div className="mt-0.5 truncate text-[11px] text-slate-500" title={sub}>{p.pagu ? `${formatRupiah(p.billed)} dari pagu ${formatRupiah(p.pagu)}` : 'Belum ada baris anggaran yang cocok'}{sub && ` · ${sub}`}</div>
      </div>
      <b className="w-16 shrink-0 text-right text-navy-900">{p.pagu ? `${p.pct.toLocaleString('id-ID')}%` : '–'}</b>
      <Link to="/ppk/laporan" aria-label={`Rincian ${p.name}`} className="shrink-0 text-slate-400 hover:text-navy-900"><ChevronRight size={18} /></Link>
    </li>);
  const COLORS = ['bg-green-600', 'bg-blue-600', 'bg-violet-600', 'bg-amber-500'];
  return (
    <Panel icon={BarChart3} title="Monitoring Program" className={cn('relative overflow-hidden', className)}
      action={years.length > 1 ? <select aria-label="Tahun anggaran" value={year} onChange={(e) => setYear(Number(e.target.value))} className="rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm font-medium">
        {years.map((y) => <option key={y} value={y}>Tahun Anggaran {y}</option>)}</select> : <span className="rounded-lg border border-slate-200 px-2 py-1 text-sm font-medium text-slate-700">Tahun Anggaran {year}</span>}>
      <img src={networkAccent} alt="" aria-hidden loading="lazy" className="pointer-events-none absolute -right-6 top-2 w-64 select-none opacity-40" />
      <div className="relative mb-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {([['/ppk/laporan', Wallet, 'Total realisasi', o.budget.data ? `${prog.total.pct.toLocaleString('id-ID')}%` : '–', prog.total.pagu ? `${formatRupiah(prog.total.billed)} dari ${formatRupiah(prog.total.pagu)}` : `Belum ada pagu TA ${year}`],
          ['/ppk/kontrak', FileSignature, 'Kontrak aktif', o.contracts.data ? active.length : '–', ending ? `${ending} berakhir ≤ 30 hari` : 'Tidak ada yang segera berakhir'],
          ['/ppk/tagihan', Receipt, 'Tagihan belum dibayar', o.bills.data ? unpaid.length : '–', unpaid.length ? formatRupiah(unpaid.reduce((a, b) => a + (b.total - b.paid), 0)) : 'Semua sudah dibayar']] as const).map(([to, Icon, l, v, h]) => (
          <Link key={to} to={to} className="rounded-2xl border border-white bg-white/90 p-3 shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-200">
            <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500"><Icon size={13} />{l}</div><div className="text-lg font-bold text-navy-900">{v}</div><div className="truncate text-[11px] text-slate-500" title={String(h)}>{h}</div></Link>))}
      </div>
      <ul className="relative divide-y divide-slate-100">
        {rows.map((r, i) => bar(r, COLORS[i], PROGRAM_ICON[r.key], r.sources.length > 1 || (r.sources[0] && r.sources[0] !== r.name) ? `dari ${r.sources.join(', ')}` : undefined))}
        {others.map((p) => bar(p, 'bg-cyan-600', [Layers, 'bg-slate-500']))}
      </ul>
      <p className="relative mt-1 text-xs text-slate-400">Capaian KPI dan SLA belum tersedia karena aplikasi belum menyimpan data KPI/SLA. Realisasi = tagihan tercatat terhadap pagu terakhir (catatan internal; resmi di SAKTI/SP2D).</p>
    </Panel>
  );
}

/** Data PPK untuk Dashboard: semua dari query yang sudah ada (agenda, kontrak, tagihan, anggaran, tugas). */
function usePpkOverview(enabled: boolean) {
  const home = useAsync(() => (enabled ? api.ppk.agendas.home() : Promise.resolve(null)), [enabled]);
  const contracts = useAsync(() => (enabled ? api.ppk.contracts.list({ status: 'aktif' }) : Promise.resolve(null)), [enabled]);
  const bills = useAsync(() => (enabled ? api.ppk.bills.list({ status: 'diverifikasi' }) : Promise.resolve(null)), [enabled]);
  const budget = useAsync(() => (enabled ? api.ppk.budget.list() : Promise.resolve(null)), [enabled]);
  const tasks = useAsync(() => (enabled ? api.ppk.tasks.list() : Promise.resolve(undefined)), [enabled]);
  return { home, contracts, bills, budget, tasks, error: home.error ?? contracts.error ?? bills.error ?? budget.error };
}

export default function DashboardPage() {
  const { access } = usePpkAccess();
  const ppk = !!access?.perms.includes('read');
  const o = usePpkOverview(ppk);
  const stats = useAsync(() => api.stats(), []);
  const today = o.home.data?.today ?? jakartaToday();
  const now = useJakartaClock();

  const h = o.home.data;
  const todayList = (h?.today_agendas ?? []).filter((a) => a.status !== 'dibatalkan');
  const t = o.tasks.data ? taskStats(o.tasks.data, today) : null;
  const mine = o.tasks.data?.filter((x) => x.status === 'berjalan' && x.assignee_user_id === access?.user_id);
  const s = stats.data;
  const { actor } = useActor();
  const year = dashboardYear(o.budget.data ?? [], Number(today.slice(0, 4)));
  const total = o.budget.data ? programProgress(o.budget.data, year).total : null;
  const unpaidBills = o.bills.data?.filter((b) => b.paid < b.total);
  // Pejabat PPK melihat dashboard eksekutif; pilihan "Dashboard staf" diingat di perangkat ini.
  const [staffView, setStaffView] = useState(() => localStorage.getItem('ppk-dashboard') === 'staf');
  const showView = (staf: boolean) => { localStorage.setItem('ppk-dashboard', staf ? 'staf' : 'eksekutif'); setStaffView(staf); };

  if (access?.role === 'ppk' && !staffView) return <ExecutiveDashboard onStaffView={() => showView(true)} d={{
    name: actor?.name, today, now, year, total: total ? { billed: total.billed, pagu: total.pagu, pct: total.pct } : null,
    unpaid: unpaidBills ? { count: unpaidBills.length, sum: unpaidBills.reduce((n, b) => n + b.total - b.paid, 0) } : null,
    contracts: o.contracts.data?.length ?? null,
    agendas: [...todayList, ...(h?.upcoming ?? [])].filter((a) => a.status !== 'dibatalkan' && a.status !== 'selesai')
  }} />;

  return (
    // Latar biru lembut berbercak buram: kartu kaca di atasnya jadi terlihat tembus pandang.
    <Page className="bg-[#eef3fb] bg-[radial-gradient(40rem_30rem_at_0%_0%,rgba(56,189,248,0.35),transparent_70%),radial-gradient(45rem_35rem_at_100%_20%,rgba(37,99,235,0.28),transparent_70%),radial-gradient(40rem_30rem_at_40%_100%,rgba(99,102,241,0.22),transparent_70%)] bg-fixed">
      <PpkGate>{null}</PpkGate>
      {access?.role === 'ppk' && <button type="button" onClick={() => showView(false)} className="mb-3 inline-flex items-center gap-1.5 rounded-full bg-[#0a1530] px-3 py-1.5 text-xs font-semibold text-[#e9cf8a]"><FileSignature size={14} />Kembali ke Dashboard Eksekutif PPK</button>}
      {o.error && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800" role="alert">{o.error}</div>}

      {/* Bento grid: satu grid 12 kolom (6 di tablet, 2 di HP: angka ringkas 2x2, panel selebar layar); ubin besar = isi utama, ubin kecil = angka ringkas.
          Urutan DOM = urutan di HP, jadi Agenda Hari Ini tetap paling atas. `dense` menutup celah bila ubin PPK disembunyikan. */}
      <div className="grid grid-flow-row-dense grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-6 xl:grid-cols-12 xl:gap-5">
        {ppk && <BannerE name={actor?.name} now={now} today={today} list={todayList} me={access?.user_id} inbox={h ? h.inbox.belum_pdf + h.inbox.belum_teks + h.inbox.gagal : null} late={t?.late ?? 0} />}
        {ppk && <>
          <StatCard i={1} icon={CheckCircle2} label="Tugas Saya" value={mine ? mine.length : null} badge={t?.late ? [`${t.late} terlambat`, 'merah'] : t?.near ? [`${t.near} dekat deadline`, 'merah'] : null}
            hint={t ? (t.near ? `${t.near} mendekati deadline${t.late ? ` · ${t.late} terlambat` : ''}` : 'Perlu ditindaklanjuti') : 'Memuat…'} />
          {/* Semua angka dari agendaHome (query ppk_invitations); belum_pdf dan belum_teks tidak beririsan. */}
          <StatCard i={2} to="/ppk/kotak-masuk" icon={MessageCircle} label="Pesan WhatsApp" badge={h?.inbox.baru ? [`+${h.inbox.baru} baru`, 'hijau'] : null} value={h ? h.inbox.belum_pdf + h.inbox.belum_teks + h.inbox.gagal : null}
            hint={h ? `${h.inbox.baru} baru · ${h.inbox.belum_pdf} PDF · ${h.inbox.belum_teks} teks${h.inbox.gagal ? ` · ${h.inbox.gagal} gagal` : ''}` : 'Memuat…'} />
          <StatCard i={3} to="/archive?status=draft" icon={FileText} label="Dokumen Proses" badge={s?.inReview ? [`${s.inReview} perlu verifikasi`, 'hijau'] : null} value={s ? s.activeDrafts + s.inReview : null}
            hint={s ? `${s.inReview} verifikasi · ${s.activeDrafts} draf` : 'Memuat…'} />
          <StatCard i={4} to="/ppk/laporan" accent icon={Wallet} label={`Realisasi TA ${year}`} text={total ? formatRupiah(total.billed) : undefined} value={null}
            badge={total?.pagu ? [`${total.pct.toLocaleString('id-ID')}% dari pagu`, 'hijau'] : null} hint={total?.pagu ? `Pagu ${formatRupiah(total.pagu)}` : `Belum ada pagu TA ${year}`} />
        </>}
        {ppk && <m.div {...REVEAL} className={cn(GLASS_BASE, 'h-full min-w-0 p-4 col-span-2 sm:col-span-6 sm:p-5 xl:col-span-5')}><TodoList today={today} tasks={o.tasks} title={<h2 className="flex items-center gap-2 text-lg font-bold text-navy-900"><span className="grid h-8 w-8 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><ListTodo size={18} /></span> To Do List</h2>} /></m.div>}
        {ppk && h && <KalenderMendatangPanel className="col-span-2 sm:col-span-6 xl:col-span-7" upcoming={h.upcoming} today={today} canAdd={!!access?.perms.includes('write')} />}
        {ppk && <MonitoringPanel className="col-span-2 sm:col-span-6 xl:col-span-7 xl:row-span-2" o={o} today={today} />}
        <Panel className={ppk ? 'col-span-2 sm:col-span-6 xl:col-span-5' : 'col-span-2 sm:col-span-6'} icon={Zap} title="Quick Access">
          {/* Surat Undangan, Kotak Masuk, Berita Acara, dan Nomor Surat sudah ada di spanduk atas. */}
          <div className="grid grid-cols-3 gap-3">
            {([['/ppk/rekonsiliasi', TrendingUp, 'Input SAKTI', 'bg-emerald-50 text-emerald-700'], ['/ppk/laporan', Gauge, 'Prognosis', 'bg-orange-50 text-orange-700'], ['/ppk/tagihan', Receipt, 'Catat Tagihan', 'bg-blue-50 text-blue-700']] as const).map(([to, Icon, label, c]) => (
              <Link key={label} to={to} className={cn('flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-center text-sm font-semibold transition hover:-translate-y-1 hover:shadow-md', c)}><Icon size={24} />{label}</Link>
            ))}
          </div>
        </Panel>
        <ActivityPanel className={ppk ? 'col-span-2 sm:col-span-6 xl:col-span-5' : 'col-span-2 sm:col-span-6'} ppk={ppk} docs={s?.recentDocuments ?? []} />
        <Panel className={ppk ? 'col-span-2 sm:col-span-6 xl:col-span-12' : 'col-span-2 sm:col-span-6'} icon={FilePlus2} title="Dokumen Terbaru" to="/archive">
          {s?.recentDocuments.length ? <ul className="divide-y divide-slate-100">{s.recentDocuments.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2">
              <Link to={`/documents/${d.id}`} className="min-w-0 flex-1"><div className="truncate text-sm font-medium hover:underline">{d.title}</div><div className="text-xs text-slate-500">{d.category_name} · {formatDateTime(d.created_at)}</div></Link>
              <Badge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
            </li>))}</ul> : <Empty>Belum ada dokumen. Mulai dari “Surat Undangan” atau “Berita Acara”.</Empty>}
        </Panel>
      </div>
    </Page>
  );
}
