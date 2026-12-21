/** Surat Undangan keluar: model formulir dan nilai turunan (murni, tanpa DB). */
import { addDays, formatDateID } from './date';
import type { DocStatus, DocumentRecord } from './types';

export type Metode = 'offline' | 'online' | 'hybrid';
export interface JadwalRow { tanggal: string; mulai: string; selesai: string; agenda: string }
export interface PenerimaGroup { nama: string; butir: string[] }
/** user_id terisi bila nama dipilih dari akun staf: hanya baris ini yang dapat diparaf elektronik oleh pemiliknya. */
export interface ParafRow { nama: string; jabatan: string; user_id?: string | null }

export interface InvitationForm {
  tempat_surat: string; klasifikasi: string; perihal: string;
  judul: string; pembuka: string;
  metode: Metode; zona: 'WIB' | 'WITA' | 'WIT'; lokasi: string; tautan: string;
  /** Tautan pendek buatan staf (mis. s.id/…); bila diisi, ini yang dicetak di surat. Opsional: data lama tidak memilikinya. */
  tautan_pendek?: string;
  jadwal: JadwalRow[];
  /** Agenda di surat utama; kosong = diambil dari agenda jadwal. */
  agenda: string[];
  penerima: PenerimaGroup[]; penerima_di: 'lampiran' | 'badan'; judul_daftar: string;
  penanda_jabatan: string; penanda_nama: string;
  /** Akun penanda tangan bila bukan Pejabat PPK (mis. pejabat/staf lain); kosong = Pejabat PPK. Opsional: data lama tidak memilikinya. */
  penanda_user_id?: string | null;
  paraf: ParafRow[];
  salinan_konsep: boolean; salinan_bersih: boolean; lampiran_jadwal: boolean;
}

/** Penanda di form_values_json agar dokumen dikenali sebagai Surat Undangan generator. */
export const INVITATION_KEY = '__undangan';

export const DEFAULT_PEMBUKA = 'Sehubungan dengan pelaksanaan kegiatan, bersama ini kami mengundang Bapak/Ibu untuk hadir dalam rapat yang akan dilaksanakan pada:';

export function emptyInvitation(o: { tanggal: string; penanda_jabatan?: string; penanda_nama?: string; paraf?: ParafRow[] }): InvitationForm {
  return {
    tempat_surat: 'Jakarta', klasifikasi: 'Segera', perihal: 'Undangan', judul: '', pembuka: DEFAULT_PEMBUKA,
    metode: 'offline', zona: 'WIB', lokasi: '', tautan: '', tautan_pendek: '',
    jadwal: [{ tanggal: o.tanggal, mulai: '10.00', selesai: '', agenda: '' }], agenda: [],
    penerima: [{ nama: 'Badan Aksesibilitas Telekomunikasi dan Informasi (BAKTI)', butir: [] }], penerima_di: 'lampiran', judul_daftar: '',
    penanda_jabatan: o.penanda_jabatan ?? 'Pejabat Pembuat Komitmen', penanda_nama: o.penanda_nama ?? '',
    paraf: o.paraf ?? [], salinan_konsep: true, salinan_bersih: true, lampiran_jadwal: false
  };
}

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const ANGKA = ['Nol', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh'];
const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** '2026-11-20' → 'Jumat' (dihitung, tidak pernah diketik). */
export const dayName = (iso: string) => (isIso(iso) ? HARI[new Date(`${iso}T00:00:00Z`).getUTCDay()] : '');
export const fullDate = (iso: string) => (isIso(iso) ? `${dayName(iso)}, ${formatDateID(iso)}` : iso);

/** Tanggal kegiatan untuk surat utama: satu hari, rentang hari berurutan, atau daftar. */
export function hariTanggal(dates: string[]): string {
  const d = [...new Set(dates.filter(isIso))].sort();
  if (!d.length) return '';
  if (d.length === 1) return fullDate(d[0]);
  const consecutive = d.every((x, i) => !i || addDays(d[i - 1], 1) === x);
  if (!consecutive) return d.map(fullDate).join('; ');
  const [a, b] = [d[0], d[d.length - 1]];
  const [ya, ma, da] = a.split('-').map(Number); const [yb, mb, db] = b.split('-').map(Number);
  const hari = `${dayName(a)} – ${dayName(b)}`;
  if (ya === yb && ma === mb) return `${hari}, ${da} – ${db} ${BULAN[ma - 1]} ${ya}`;
  if (ya === yb) return `${hari}, ${da} ${BULAN[ma - 1]} – ${db} ${BULAN[mb - 1]} ${ya}`;
  return `${hari}, ${formatDateID(a)} – ${formatDateID(b)}`;
}

/** '10.00' + '' → '10.00 WIB s.d Selesai'; dengan jam selesai → '10.00 s.d 12.00 WIB' (format baku pemilik 2026-12-01). */
export const waktu = (mulai: string, selesai: string, zona: string) =>
  selesai.trim() ? `${mulai.trim()} s.d ${selesai.trim()} ${zona}` : `${mulai.trim()} ${zona} s.d Selesai`;

/** Usulan nama tautan pendek dari judul: 'Monev Cikarang' → 'Surat_Undangan_Monev_Cikarang' (huruf/angka saja, dipisah _). */
export const shortAlias = (judul: string) =>
  ['Surat', 'Undangan', ...judul.normalize('NFKD').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))].join('_').slice(0, 60).replace(/_+$/, '');

/** 1 → '1 (Satu) lembar'. */
export const lembar = (n: number) => (n > 0 ? `${n} (${ANGKA[n] ?? n}) lembar` : '-');

export function agendaList(f: InvitationForm): string[] {
  const own = f.agenda.map((a) => a.trim()).filter(Boolean);
  if (own.length) return own;
  return [...new Set(f.jadwal.map((j) => j.agenda.trim()).filter(Boolean))];
}

export function tempat(f: InvitationForm): string {
  const lines = [f.lokasi.trim(), f.metode !== 'offline' ? (f.tautan_pendek?.trim() || f.tautan.trim()) : ''].filter(Boolean);
  return lines.join('\n');
}

export interface Outputs { konsep: boolean; bersih: boolean; lampiranI: boolean; lampiranII: boolean; daftarDiBadan: boolean }
export function outputs(f: InvitationForm): Outputs {
  return {
    konsep: f.salinan_konsep && f.paraf.some((p) => p.nama.trim()),
    bersih: f.salinan_bersih || !f.salinan_konsep || !f.paraf.some((p) => p.nama.trim()),
    lampiranI: f.penerima_di === 'lampiran',
    lampiranII: f.lampiran_jadwal,
    daftarDiBadan: f.penerima_di === 'badan'
  };
}

/** Pesan kesalahan isian (kosong = siap dibuat). */
export function validateInvitation(f: InvitationForm): string[] {
  const e: string[] = [];
  if (!f.judul.trim()) e.push('Judul kegiatan wajib diisi.');
  if (!f.pembuka.trim()) e.push('Kalimat pembuka wajib diisi.');
  if (!f.jadwal.length) e.push('Tambahkan minimal satu tanggal kegiatan.');
  f.jadwal.forEach((j, i) => {
    if (!isIso(j.tanggal)) e.push(`Tanggal kegiatan baris ${i + 1} belum diisi.`);
    if (!/^\d{1,2}[.:]\d{2}$/.test(j.mulai.trim())) e.push(`Jam mulai baris ${i + 1} harus berformat 10.00.`);
    if (j.selesai.trim() && !/^\d{1,2}[.:]\d{2}$/.test(j.selesai.trim())) e.push(`Jam selesai baris ${i + 1} harus berformat 12.00 atau dikosongkan (s.d Selesai).`);
  });
  if (!tempat(f)) e.push('Tempat atau tautan rapat wajib diisi.');
  if (f.metode !== 'offline' && !f.tautan.trim()) e.push('Rapat online/hybrid wajib mencantumkan tautan rapat (Zoom).');
  if (f.metode !== 'offline' && f.tautan.trim() && !/^https?:\/\/\S+$/i.test(f.tautan.trim())) e.push('Tautan rapat harus diawali https:// dan tanpa spasi.');
  if (f.tautan_pendek?.trim() && !/^(https?:\/\/)?[a-z0-9.-]+\.[a-z]{2,}\/\S+$/i.test(f.tautan_pendek.trim())) e.push('Tautan pendek harus berbentuk seperti s.id/Nama_Tautan (tanpa spasi).');
  if (!agendaList(f).length) e.push('Isi agenda kegiatan.');
  if (f.lampiran_jadwal && f.jadwal.some((j) => !j.agenda.trim())) e.push('Lampiran jadwal dipilih: isi agenda tiap tanggal.');
  if (!f.penerima.some((g) => g.nama.trim())) e.push('Tambahkan minimal satu grup penerima.');
  if (!f.penanda_jabatan.trim() || !f.penanda_nama.trim()) e.push('Jabatan dan nama penanda tangan wajib diisi.');
  if (f.salinan_konsep && !f.paraf.some((p) => p.nama.trim()) && !f.salinan_bersih) e.push('Salinan konsep memerlukan minimal satu baris paraf.');
  // Semua paraf digital (keputusan pemilik 2026-12-02): tiap baris harus terikat ke akun staf, tidak ada paraf basah.
  for (const p of f.paraf) if (p.nama.trim() && !p.user_id) e.push(`Paraf "${p.nama.trim()}": pilih nama dari daftar akun staf (paraf digital).`);
  return e;
}

/** Nilai penanda template. Nomor dan tanggal surat dari Bank Nomor (null = draf belum bernomor). */
export function tokenValues(f: InvitationForm, nomor: { number_text: string; number_date: string } | null): Record<string, string> {
  const o = outputs(f);
  const ag = agendaList(f);
  const mulai = [...new Set(f.jadwal.map((j) => waktu(j.mulai, j.selesai, f.zona)))];
  // shortcut: tiap lampiran dihitung 1 lembar; daftar/jadwal yang melewati satu halaman perlu dikoreksi manual di Word.
  const nLamp = (o.lampiranI ? 1 : 0) + (o.lampiranII ? 1 : 0);
  return {
    NOMOR_SURAT: nomor?.number_text || '(nomor belum dipilih)',
    TANGGAL_SURAT: nomor ? formatDateID(nomor.number_date) : '(tanggal mengikuti nomor)',
    TEMPAT_SURAT: f.tempat_surat.trim() || 'Jakarta',
    KLASIFIKASI: f.klasifikasi.trim() || 'Biasa',
    LAMPIRAN: lembar(nLamp),
    PERIHAL: f.perihal.trim() || 'Undangan',
    KEPADA: o.lampiranI ? 'Para Undangan' : '',
    KEPADA_KET: o.lampiranI ? '(Daftar Terlampir)' : '',
    PEMBUKA: f.pembuka.trim(),
    HARI_TANGGAL: hariTanggal(f.jadwal.map((j) => j.tanggal)),
    WAKTU: mulai.length === 1 ? mulai[0] : o.lampiranII ? 'Sesuai jadwal terlampir' : mulai.join('; '),
    TEMPAT: tempat(f),
    AGENDA: ag.length === 1 ? ag[0] : ag.map((a, i) => `${i + 1}. ${a}`).join('\n'),
    JABATAN_PENANDA: f.penanda_jabatan.trim(),
    NAMA_PENANDA: f.penanda_nama.trim(),
    JUDUL_DAFTAR: f.judul_daftar.trim(),
    '@PARAF': JSON.stringify(f.paraf.filter((p) => p.nama.trim()).map((p) => ({ NAMA: p.nama.trim(), JABATAN: p.jabatan.trim() }))),
    '@JADWAL': JSON.stringify([...f.jadwal].sort((a, b) => a.tanggal.localeCompare(b.tanggal))
      .map((j) => ({ HARI_TANGGAL: fullDate(j.tanggal), WAKTU: waktu(j.mulai, j.selesai, f.zona), AGENDA: j.agenda.trim() })))
  };
}

/** Grup penerima yang dicetak (nama grup wajib, butir kosong dibuang). */
export const cleanGroups = (g: PenerimaGroup[]): PenerimaGroup[] =>
  g.filter((x) => x.nama.trim()).map((x) => ({ nama: x.nama.trim(), butir: x.butir.map((b) => b.trim()).filter(Boolean) }));

/** Baris Excel (kolom A grup, kolom B butir) → grup penerima. Baris dengan kolom A kosong ikut grup sebelumnya. */
export function groupsFromRows(rows: string[][]): PenerimaGroup[] {
  const out: PenerimaGroup[] = [];
  for (const r of rows) {
    const g = (r[0] ?? '').trim(); const b = (r[1] ?? '').trim();
    if (!g && !b) continue;
    if (g && /^grup$/i.test(g) && /^(butir|nama|penerima)$/i.test(b)) continue; // baris judul
    const last = out[out.length - 1];
    if (g && (!last || last.nama !== g)) out.push({ nama: g, butir: [] });
    const cur = out[out.length - 1];
    if (!cur) throw new Error('Baris pertama harus berisi nama grup di kolom A.');
    if (b) cur.butir.push(b);
  }
  return out;
}

export function parseInvitation(json: unknown): InvitationForm | null {
  const v = (json as Record<string, unknown> | null)?.[INVITATION_KEY];
  if (typeof v !== 'string') return null;
  try { const f = JSON.parse(v) as InvitationForm; return { ...f, metode: metodeBaru(f.metode) as Metode }; } catch { return null; }
}

/** Surat lama menyimpan 'luring'/'daring' (diganti 'offline'/'online' 2026-12-21). Tidak ditulis ulang di DB agar paraf/TTD tetap sah; ikut berganti saat surat disimpan lagi. */
export const metodeBaru = (m: unknown) => (m === 'luring' ? 'offline' : m === 'daring' ? 'online' : m);

/** menunggu: tindakan yang menunggu pengguna yang sedang masuk (paraf / tanda tangan PPK). */
export interface UndanganSummary { id: string; title: string; letter_number: string; doc_date: string; status: DocStatus; updated_at: string; judul: string; tanggal: string; menunggu: 'paraf' | 'ttd' | null; /** nama baris paraf yang belum diparaf (hanya surat Dalam Pemeriksaan) */ paraf_kurang: string[] }
/** tersimpan = spesimen TTD aktif; gambar = digambar saat itu (mouse/jari); basah = cetak lalu tanda tangan tangan. */
export type ApproveMode = 'tersimpan' | 'gambar' | 'basah';
export type SignKind = 'paraf' | 'ttd' | 'ttd_basah';
/** by: akun yang membubuhkan atas nama pemilik paraf (administrator); kosong bila dibubuhkan sendiri. */
export interface Signoff { user_id: string; user_name: string; kind: SignKind; created_at: string; by?: string }
/** Tanda tangan di tampungan bersama (modul Tempel TTD). */
export interface BankSignature { id: string; nama: string; jabatan: string; created_by_name: string; created_at: string; data_url: string }
export interface Specimen { id: string; user_id: string; user_name: string; kind: 'paraf' | 'ttd'; created_at: string; data_url?: string }
export interface UndanganDetail { document: DocumentRecord; form: InvitationForm; number: { id: string; number_text: string; number_date: string; status: string; source?: string } | null; pages: string[]; signoffs: Signoff[]; paraf_ready?: string[] }

/** Isian sama secara isi: urutan kunci dan nilai null/undefined diabaikan (isian lama bisa tersimpan dengan urutan kunci lain). */
export const sameForm = (a: unknown, b: unknown) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const canon = (v: unknown): unknown => Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x != null).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, canon(x)])) : v;

/** Baris paraf yang dicetak (nama terisi), urut seperti di surat. */
export const parafRows = (f: InvitationForm) => f.paraf.filter((p) => p.nama.trim());

/** '9.00' → '09:00' (format jam Agenda). */
export const agendaTime = (t: string) => { const m = /^(\d{1,2})[.:](\d{2})$/.exec(t.trim()); return m ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };

/** Siapa boleh menyetujui + menandatangani: akun yang dipilih sebagai penanda tangan, atau (bila tidak dipilih) Pejabat PPK yang namanya tercetak di surat. */
export const canSignInvitation = (f: InvitationForm, me: { id: string; name: string } | null, isPpk: boolean) =>
  !!me && (f.penanda_user_id ? f.penanda_user_id === me.id : isPpk && nameMatches(f.penanda_nama, me.name));

/** Nama di surat boleh bergelar: cocok bila memuat nama akun (huruf/angka saja, tanpa beda besar-kecil). */
export const nameMatches = (printed: string, account: string) => {
  const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  return !!n(account) && ` ${n(printed)} `.includes(` ${n(account)} `);
};

/** Berkas kalender (.ics) satu acara per tanggal jadwal, zona waktu surat. */
export function icsFor(f: InvitationForm, nomor: string): string {
  const off = { WIB: '+0700', WITA: '+0800', WIT: '+0900' }[f.zona];
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/[,;]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const at = (d: string, t: string) => new Date(`${d}T${agendaTime(t) || '00:00'}:00${off.slice(0, 3)}:${off.slice(3)}`);
  const fmt = (z: Date) => z.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const link = f.metode !== 'offline' ? (f.tautan_pendek?.trim() || f.tautan.trim()) : '';
  const ev = f.jadwal.filter((j) => /^\d{4}-\d{2}-\d{2}$/.test(j.tanggal)).map((j, i) => {
    const start = at(j.tanggal, j.mulai);
    const end = j.selesai.trim() ? at(j.tanggal, j.selesai) : new Date(start.getTime() + 3600_000); // "s.d Selesai": dianggap 1 jam
    return ['BEGIN:VEVENT', `UID:${nomor || 'undangan'}-${j.tanggal}-${i}@ppk-management`, `DTSTAMP:${fmt(start)}`,
      `DTSTART:${fmt(start)}`, `DTEND:${fmt(end)}`, `SUMMARY:${esc(f.judul.trim())}`, `LOCATION:${esc([f.lokasi.trim().replace(/\n/g, ', '), link].filter(Boolean).join(' '))}`,
      `DESCRIPTION:${esc([nomor && `Surat ${nomor}`, j.agenda.trim() || agendaList(f).join('; '), link].filter(Boolean).join('\n'))}`, 'END:VEVENT'].join('\r\n');
  });
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//PPK Management//Surat Undangan//ID', ...ev, 'END:VCALENDAR', ''].join('\r\n');
}
