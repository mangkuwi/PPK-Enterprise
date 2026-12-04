import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { m } from 'motion/react';
import { Activity, ArrowRight, BarChart3, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock, CloudUpload, FilePlus2, FileSignature, FileText, Gauge, Globe, Hash, Layers, ListTodo, Mail, MapPin, MessageCircle, Network, Plus, Receipt, RefreshCw, Satellite, Star, TrendingUp, Video, Wallet, Wifi, Zap } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Button } from '@/components/ui/button';
import { Badge, Empty, STATUS_LABEL, STATUS_TONE } from '@/components/ui/card';
import { PpkGate } from '@/features/ppk/PpkGate';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { useActor } from '@/features/numbering/NumberingContext';
import { useIsAdmin } from '@/features/AdminOnly';
import { AgendaCalendar, shortDate, timeText } from '@/features/ppk/AgendaViews';
import { TodoList } from '@/features/ppk/TodoList';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import { cn, formatDateTime } from '@/lib/utils';
import { addDays, formatDateID, jakartaToday } from '@shared/date';
import { dashboardYear, monitoredPrograms, programProgress } from '@shared/dashboard';
import { calendarDays, dayName, focusAgenda, joinButton, liveState, meetingMode, shiftCursor, startsInText, type Agenda } from '@shared/ppk/agenda';
import { taskStats } from '@shared/ppk/tasks';
import { timeAgo, type ActivityKind } from '@shared/ppk/activity';
import { formatRupiah } from '@shared/ppk/money';
import { MONTH_LABEL } from '@shared/ppk/forecast';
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

/** Kartu ringkasan putih dengan ikon berwarna (komponen bersama untuk empat angka utama). */
function StatCard({ to, icon: Icon, label, value, hint, color, i }: { to?: string; icon: typeof Hash; label: string; value: number | null; hint: ReactNode; color: string; i: number }) {
  const r = rise(i);
  const body = <>
    <div className="flex items-center justify-between gap-2">
      <span className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-600"><span className={cn('grid h-8 w-8 shrink-0 place-items-center rounded-xl text-white shadow-sm', color)}><Icon size={16} /></span><span className="leading-tight max-sm:line-clamp-2 sm:truncate" title={label}>{label}</span></span>
      {to && <ArrowRight size={16} className="shrink-0 text-slate-400 max-sm:hidden transition group-hover:translate-x-0.5 group-hover:text-indigo-600" />}
    </div>
    <div className="mt-2 text-3xl font-bold tracking-tight text-navy-950">{value === null ? '–' : <CountUp value={value} />}</div>
    <div className="truncate text-xs text-slate-500" title={typeof hint === 'string' ? hint : undefined}>{hint}</div>
  </>;
  const cls = cn(GLASS, r.className, 'group block h-full min-w-0 p-4 transition duration-200', 'sm:col-span-3', /* bento: 2x2 di samping Agenda Hari Ini */ to && 'hover:-translate-y-1 hover:bg-white hover:shadow-[0_16px_36px_-14px_rgba(67,56,202,0.35)]');
  return to ? <Link to={to} className={cls} style={r.style}>{body}</Link> : <div className={cls} style={r.style}>{body}</div>;
}

/** Sapaan menurut jam WIB. */
const greet = (now: string) => { const h = Number(now.slice(0, 2)); return h < 11 ? 'Selamat pagi' : h < 15 ? 'Selamat siang' : h < 18 ? 'Selamat sore' : 'Selamat malam'; };

/** Banner sapaan: ringkasan hari ini dalam satu kalimat, tombol utama, dan strip 7 hari minggu ini. */
function Hero({ name, today, now, late, near, todayCount, pending, agendaDays, canAdd }: { name?: string; today: string; now: string; late: number; near: number; todayCount: number; pending: number; agendaDays: Map<string, number>; canAdd: boolean }) {
  const parts = [`${todayCount} agenda hari ini`, near ? `${near} tugas mendekati deadline` : '', late ? `${late} tugas terlambat` : '', pending ? `${pending} pesan WhatsApp menunggu diproses` : ''].filter(Boolean);
  return (
    <section className="relative mb-5 grid animate-rise gap-5 overflow-hidden rounded-3xl bg-gradient-to-br from-[#1e1b4b] via-[#27235f] to-[#0b2a6b] p-5 text-white shadow-[0_18px_40px_-18px_rgba(30,27,75,0.7)] motion-reduce:animate-none sm:p-6 lg:grid-cols-[1fr_auto]">
      <div aria-hidden className="pointer-events-none absolute -right-20 -top-24 h-72 w-72 rounded-full bg-violet-500/30 blur-3xl" />
      <div aria-hidden className="pointer-events-none absolute -bottom-28 left-1/3 h-64 w-64 rounded-full bg-lime-300/10 blur-3xl" />
      <div className="relative min-w-0">
        <div className="text-sm text-indigo-200">{greet(now)}{name && `, ${name}`}</div>
        <h1 className="mt-1 text-2xl font-semibold leading-tight sm:text-3xl">Minggu ini {late ? <>perlu <em className="font-serif font-normal text-lime-300">perhatian</em></> : <>berjalan <em className="font-serif font-normal text-lime-300">lancar</em></>}</h1>
        <p className="mt-2 max-w-xl text-sm text-indigo-100/90">{parts.join(', ')}.{!late && ' Selebihnya sesuai jadwal.'}</p>
        <div className="mt-4 flex flex-wrap gap-2">
          {canAdd && <Link to="/ppk/agenda?baru=1" className="inline-flex items-center gap-1.5 rounded-full bg-lime-300 px-4 py-2 text-sm font-semibold text-[#1e1b4b] shadow-sm transition hover:bg-lime-200"><Plus size={16} /> Tambah Agenda</Link>}
          <Link to="/ppk/agenda" className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white ring-1 ring-white/20 transition hover:bg-white/20">Lihat semua agenda <ArrowRight size={15} /></Link>
        </div>
      </div>
      <div className="relative grid grid-cols-7 gap-1 self-center rounded-2xl bg-white/5 p-2 ring-1 ring-white/10 sm:gap-1.5" aria-label="Agenda minggu ini">
        {calendarDays('minggu', today).map((d) => {
          const on = d === today; const n = agendaDays.get(d) ?? 0;
          return (
            <Link key={d} to="/ppk/agenda" title={`${dayName(d)}, ${formatDateID(d)}${n ? ` · ${n} agenda` : ''}`}
              className={cn('flex min-w-0 sm:min-w-[2.6rem] flex-col items-center gap-0.5 rounded-xl px-1 py-2 text-center transition', on ? 'bg-white text-[#1e1b4b] shadow-md' : 'text-indigo-100 hover:bg-white/10', d < today && !on && 'opacity-50')}>
              <span className="text-[11px] font-medium">{dayName(d).slice(0, 3)}</span>
              <span className="text-lg font-bold leading-none">{Number(d.slice(8))}</span>
              <span className="flex h-1.5 gap-0.5">{Array.from({ length: Math.min(3, n) }, (_, k) => <span key={k} className={cn('h-1.5 w-1.5 rounded-full', on ? 'bg-indigo-600' : 'bg-lime-300')} />)}</span>
            </Link>);
        })}
      </div>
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

/** Baris agenda: jam | garis | judul, jenis rapat, aplikasi, PIC | tombol Join (hanya bila tautan valid).
 *  Judul memakai sisa lebar dan baris terbungkus bila kolom sempit, agar judul tidak pecah per kata. */
function AgendaItems({ list, today, now, me }: { list: Agenda[]; today: string; now: string; me?: string }) {
  return (
    <ul className="space-y-2">{list.map((a) => {
      const live = liveState(a, today, now); const past = a.agenda_date < today || (a.agenda_date === today && !!a.end_time && a.end_time <= now); // HH:MM sebanding sebagai teks
      const mode = meetingMode(a); const join = a.meeting_url ? joinButton(a.meeting_url) : null;
      const mine = a.pic?.id === me ? 'Anda PIC' : a.support.some((p) => p.id === me) ? 'Anda ikut' : null;
      return (
        <li key={a.id} className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-slate-50 p-3', live === 'berlangsung' ? 'bg-green-50 ring-1 ring-green-300' : past && 'opacity-60')}>
          <div className="w-[6.5rem] shrink-0 text-[15px] font-bold leading-tight text-navy-900">{a.agenda_date !== today && <div className="text-[11px] font-semibold text-blue-700">{shortDate(a.agenda_date)}</div>}{timeText(a)}
            {live === 'berlangsung' ? <div className="text-[11px] font-semibold text-green-700">● Berlangsung</div> : <div className="text-[11px] font-normal text-slate-500">{startsInText(a, today, now) ?? ''}</div>}</div>
          <span className={cn('w-1 self-stretch rounded-full', live === 'berlangsung' ? 'bg-green-500' : mode === 'Hybrid' ? 'bg-violet-600' : 'bg-blue-600')} aria-hidden />
          <Link to={`/ppk/agenda/${a.id}`} className="min-w-[11rem] flex-1">
            <div className="text-[15px] font-semibold leading-snug text-navy-900 hover:underline">{a.title}</div>
            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-600">
              <span className={cn('inline-flex items-center gap-1 font-medium', MODE_TONE[mode])}>{mode === 'Offline' ? <MapPin size={12} /> : <Video size={12} />}{mode}</span>
              {join && <><span className="text-slate-300">|</span><span className="font-medium text-blue-700">{join.startsWith('Join ') ? join.slice(5) : 'Tautan rapat'}</span></>}
              {a.location && <><span className="text-slate-300">|</span><span className="truncate">{a.location}</span></>}
              {a.pic && <><span className="text-slate-300">|</span><span>PIC: {a.pic.name}</span></>}
              {mine && <Badge tone="navy">{mine}</Badge>}
            </div>
            {a.support.length > 0 && <div className="line-clamp-1 text-xs text-slate-500">Ikut: {a.support.map((x) => x.name).join(', ')}</div>}</Link>
          {join && <a href={a.meeting_url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700 max-md:w-full max-md:py-3 max-md:text-base"><Video size={15} /> {join}</a>}
        </li>);
    })}</ul>
  );
}

/** Agenda Hari Ini: panel tersendiri di kolom kanan (dan paling atas di HP). */
function TodayAgendaPanel({ list, focus, today, now, me, className }: { list: Agenda[]; focus: Agenda | null; today: string; now: string; me?: string; className?: string }) {
  return (
    <Panel className={className} icon={CalendarDays} title="Agenda Hari Ini" action={<span className="hidden text-sm font-medium text-navy-900 sm:inline">{dayName(today)}, {formatDateID(today)}</span>}>
      {!list.length && <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">Tidak ada agenda hari ini.
        {focus && <> Berikutnya: <Link className="font-semibold text-blue-700 hover:underline" to={`/ppk/agenda/${focus.id}`}>{focus.title}</Link> · {shortDate(focus.agenda_date)} {timeText(focus)}.</>}</div>}
      <AgendaItems list={list} today={today} now={now} me={me} />
    </Panel>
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
  const navigate = useNavigate();
  const { access } = usePpkAccess();
  const ppk = !!access?.perms.includes('read');
  const o = usePpkOverview(ppk);
  const stats = useAsync(() => api.stats(), []);
  const today = o.home.data?.today ?? jakartaToday();
  const now = useJakartaClock();

  const h = o.home.data;
  const { focus } = focusAgenda(h?.today_agendas ?? [], h?.upcoming ?? [], today, now);
  const todayList = (h?.today_agendas ?? []).filter((a) => a.status !== 'dibatalkan');
  const t = o.tasks.data ? taskStats(o.tasks.data, today) : null;
  const mine = o.tasks.data?.filter((x) => x.status === 'berjalan' && x.assignee_user_id === access?.user_id);
  const s = stats.data;
  const { actor } = useActor();
  const { admin } = useIsAdmin();
  const agendaDays = new Map<string, number>();
  for (const a of [...todayList, ...(h?.upcoming ?? [])]) if (a.status !== 'dibatalkan') agendaDays.set(a.agenda_date, (agendaDays.get(a.agenda_date) ?? 0) + 1);

  return (
    <Page className="bg-gradient-to-br from-violet-200/70 via-indigo-50 to-lime-100/70">
      {ppk && <Hero name={actor?.name} today={today} now={now} late={t?.late ?? 0} near={t?.near ?? 0} todayCount={todayList.length}
        pending={h ? h.inbox.belum_pdf + h.inbox.belum_teks + h.inbox.gagal : 0} agendaDays={agendaDays} canAdd={!!access?.perms.includes('write')} />}

      <PpkGate>{null}</PpkGate>
      {o.error && <div className="mb-3 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800" role="alert">{o.error}</div>}

      {/* Bento grid: satu grid 12 kolom (6 di tablet, 2 di HP: angka ringkas 2x2, panel selebar layar); ubin besar = isi utama, ubin kecil = angka ringkas.
          Urutan DOM = urutan di HP, jadi Agenda Hari Ini tetap paling atas. `dense` menutup celah bila ubin PPK disembunyikan. */}
      <div className="grid grid-flow-row-dense grid-cols-2 gap-3 sm:gap-4 sm:grid-cols-6 xl:grid-cols-12 xl:gap-5">
        {ppk && <TodayAgendaPanel className="col-span-2 sm:col-span-6 xl:row-span-2" list={todayList} focus={focus} today={today} now={now} me={access?.user_id} />}
        {ppk && <>
          <StatCard i={1} icon={CheckCircle2} color="bg-gradient-to-br from-blue-500 to-indigo-600" label="Tugas Saya" value={mine ? mine.length : null}
            hint={t ? (t.near ? `${t.near} mendekati deadline${t.late ? ` · ${t.late} terlambat` : ''}` : 'Perlu ditindaklanjuti') : 'Memuat…'} />
          {/* Semua angka dari agendaHome (query ppk_invitations); belum_pdf dan belum_teks tidak beririsan. */}
          <StatCard i={2} to="/ppk/kotak-masuk" icon={MessageCircle} color="bg-gradient-to-br from-violet-500 to-purple-700" label="Pesan WhatsApp" value={h ? h.inbox.belum_pdf + h.inbox.belum_teks + h.inbox.gagal : null}
            hint={h ? `${h.inbox.baru} baru · ${h.inbox.belum_pdf} PDF · ${h.inbox.belum_teks} teks${h.inbox.gagal ? ` · ${h.inbox.gagal} gagal` : ''}` : 'Memuat…'} />
          <StatCard i={3} to="/archive?status=draft" icon={FileText} color="bg-gradient-to-br from-amber-400 to-orange-600" label="Dokumen Proses" value={s ? s.activeDrafts + s.inReview : null}
            hint={s ? `${s.inReview} verifikasi · ${s.activeDrafts} draf` : 'Memuat…'} />
          <StatCard i={4} to="/ppk/kontrak" icon={Layers} color="bg-gradient-to-br from-emerald-500 to-teal-700" label="Kontrak Aktif" value={o.contracts.data ? o.contracts.data.length : null}
            hint={o.contracts.data?.length ? [...new Set(o.contracts.data.map((c) => c.program_code))].join(', ') : 'Belum ada kontrak aktif'} />
        </>}
        {ppk && <m.div {...REVEAL} className={cn(GLASS_BASE, 'h-full min-w-0 p-4 col-span-2 sm:col-span-6 sm:p-5 xl:col-span-5')}><TodoList today={today} tasks={o.tasks} title={<h2 className="flex items-center gap-2 text-lg font-bold text-navy-900"><span className="grid h-8 w-8 place-items-center rounded-xl bg-indigo-50 text-indigo-600"><ListTodo size={18} /></span> To Do List</h2>} /></m.div>}
        {ppk && h && <KalenderMendatangPanel className="col-span-2 sm:col-span-6 xl:col-span-7" upcoming={h.upcoming} today={today} canAdd={!!access?.perms.includes('write')} />}
        {ppk && <MonitoringPanel className="col-span-2 sm:col-span-6 xl:col-span-7 xl:row-span-2" o={o} today={today} />}
        <Panel className={ppk ? 'col-span-2 sm:col-span-6 xl:col-span-5' : 'col-span-2 sm:col-span-6'} icon={Zap} title="Quick Access">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-2">
            {([['/generator?cat=ND', FileText, 'Buat Nota Dinas', 'bg-blue-50 text-blue-700'], ['/generator', Mail, 'Buat Surat', 'bg-violet-50 text-violet-700'],
              ['/ppk/rekonsiliasi', TrendingUp, 'Input SAKTI', 'bg-emerald-50 text-emerald-700'], ['/ppk/laporan', Gauge, 'Prognosis', 'bg-orange-50 text-orange-700']] as const).filter(([to]) => admin || !to.startsWith('/generator')).map(([to, Icon, label, c]) => (
              <Link key={label} to={to} className={cn('flex flex-col items-center gap-1.5 rounded-2xl px-2 py-3 text-center text-sm font-semibold transition hover:-translate-y-1 hover:shadow-md', c)}><Icon size={24} />{label}</Link>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-2 text-sm">
            {([['/bank-nomor', Hash, 'Tambahkan Nomor'], ['/ppk/tagihan', Receipt, 'Catat Tagihan'], ['/ppk/laporan', TrendingUp, 'Prognosis']] as const).map(([to, Icon, label]) => (
              <Link key={label} to={to} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 font-medium text-slate-700 hover:bg-slate-200"><Icon size={14} />{label}</Link>))}
          </div>
        </Panel>
        <ActivityPanel className={ppk ? 'col-span-2 sm:col-span-6 xl:col-span-5' : 'col-span-2 sm:col-span-6'} ppk={ppk} docs={s?.recentDocuments ?? []} />
        <Panel className={ppk ? 'col-span-2 sm:col-span-6 xl:col-span-12' : 'col-span-2 sm:col-span-6'} icon={FilePlus2} title="Dokumen Terbaru" to="/archive">
          {s?.recentDocuments.length ? <ul className="divide-y divide-slate-100">{s.recentDocuments.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2">
              <Link to={`/documents/${d.id}`} className="min-w-0 flex-1"><div className="truncate text-sm font-medium hover:underline">{d.title}</div><div className="text-xs text-slate-500">{d.category_name} · {formatDateTime(d.created_at)}</div></Link>
              <Badge tone={STATUS_TONE[d.status]}>{STATUS_LABEL[d.status]}</Badge>
            </li>))}</ul> : <Empty>Belum ada dokumen. Mulai dari “Buat Surat”.</Empty>}
          {admin && !!s?.favoriteTemplates.length && <div className="mt-3 border-t border-slate-100 pt-3">
            <div className="mb-2 flex items-center gap-1 text-xs font-semibold uppercase tracking-wide text-slate-500"><Star size={13} className="text-amber-500" /> Template favorit</div>
            <div className="flex flex-wrap gap-2">{s.favoriteTemplates.map((f) => <Button key={f.id} size="sm" variant="outline" onClick={() => navigate(`/generator?template=${f.id}`)}>{f.name}</Button>)}</div>
          </div>}
        </Panel>
      </div>
    </Page>
  );
}
