/**
 * Pembaca pesan berformat "AGENDA PPK" (tanpa AI): label tetap, regex, dan validasi pasti.
 * Nilai yang tidak lolos validasi dikosongkan dan dilaporkan, tidak pernah ditebak.
 */
import { parseIdDate } from './import';

export type AgendaMessageField = 'kegiatan' | 'tanggal' | 'waktu' | 'lokasi' | 'penyelenggara' | 'link' | 'program';
export const AGENDA_MESSAGE_LABEL: Record<AgendaMessageField, string> = {
  kegiatan: 'Kegiatan', tanggal: 'Tanggal', waktu: 'Waktu', lokasi: 'Lokasi', penyelenggara: 'Penyelenggara', link: 'Link', program: 'Program'
};
const FIELDS = Object.keys(AGENDA_MESSAGE_LABEL) as AgendaMessageField[];

export interface AgendaMessage {
  title: string; agenda_date: string; start_time: string; end_time: string;
  location: string; organizer: string; meeting_url: string; program: string;
  /** Teks asli per label, apa adanya dari pesan. */
  raw: Partial<Record<AgendaMessageField, string>>;
  /** Label yang tidak ada di pesan. */
  missing: AgendaMessageField[];
  /** Label yang ada tapi nilainya ditolak, beserta alasannya. */
  invalid: Array<{ field: AgendaMessageField; reason: string }>;
  /** 'pdf' = dibaca dari teks surat undangan PDF (bukan pesan AGENDA PPK). */
  source?: 'pesan' | 'pdf';
  letter_number?: string; letter_date?: string | null; agenda_text?: string;
}

const two = (n: number) => String(n).padStart(2, '0');

/** "04-12-2026", "4/12/2026", "04.12.2026", "4 Desember 2026" → "2026-12-04". Tanggal yang tidak ada (31-02) ditolak. */
export function strictDate(v: string): string | null {
  const t = v.trim();
  const m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(t);
  if (m) {
    const [d, mo, y] = [+m[1], +m[2], +m[3]];
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d ? `${y}-${two(mo)}-${two(d)}` : null;
  }
  let clamped = false;
  const r = /^\d{1,2}\s+[A-Za-z]+\s+\d{4}$/.test(t) ? parseIdDate(t, () => { clamped = true; }) : null;
  return clamped ? null : r;
}

/** "09.00-11.00", "09:00 - 11:00 WIB", "09.00 - selesai", "13.30" → jam mulai/selesai. */
export function strictTimes(v: string): { start: string; end: string } | { error: string } {
  const m = /^(\d{1,2})[.:](\d{2})(?:\s*(?:-|–|s\.?d\.?|sampai)\s*(?:(\d{1,2})[.:](\d{2})|selesai))?(?:\s*WIB)?$/i.exec(v.trim());
  if (!m) return { error: 'Format jam tidak dikenali. Contoh: 09.00-11.00' };
  const hm = (h: string, mi: string) => (+h <= 23 && +mi <= 59 ? `${two(+h)}:${mi}` : null);
  const start = hm(m[1], m[2]); const end = m[3] ? hm(m[3], m[4]) : '';
  if (!start || end === null) return { error: 'Jam di luar 00.00–23.59.' };
  if (end && end <= start) return { error: 'Jam selesai harus setelah jam mulai.' };
  return { start, end };
}

/** null bila pesan bukan format AGENDA PPK (perlu judul "AGENDA PPK" dan label Kegiatan). */
export function parseAgendaMessage(text: string): AgendaMessage | null {
  const lines = (text ?? '').split(/\r?\n/).map((l) => l.replace(/[*_~]/g, '').trim()); // WhatsApp: *tebal* _miring_
  if (!lines.some((l) => /^agenda\s+ppk\s*:?$/i.test(l))) return null;
  const raw: AgendaMessage['raw'] = {};
  for (const l of lines) {
    const m = /^([A-Za-z]+)\s*:\s*(.*)$/.exec(l);
    const f = m && FIELDS.find((x) => x === m[1].toLowerCase());
    if (f && raw[f] === undefined) raw[f] = m[2].trim(); // label ganda: yang pertama dipakai
  }
  if (!raw.kegiatan) return null;
  const out: AgendaMessage = { title: raw.kegiatan, agenda_date: '', start_time: '', end_time: '', location: raw.lokasi ?? '', organizer: raw.penyelenggara ?? '',
    meeting_url: '', program: raw.program ?? '', raw, missing: FIELDS.filter((f) => !raw[f]), invalid: [] };
  if (raw.tanggal) {
    const d = strictDate(raw.tanggal);
    if (d) out.agenda_date = d; else out.invalid.push({ field: 'tanggal', reason: 'Tanggal tidak valid. Contoh: 04-12-2026' });
  }
  if (raw.waktu) {
    const t = strictTimes(raw.waktu);
    if ('error' in t) out.invalid.push({ field: 'waktu', reason: t.error }); else { out.start_time = t.start; out.end_time = t.end; }
  }
  if (raw.link) {
    if (/^https?:\/\/\S+$/i.test(raw.link)) out.meeting_url = raw.link; else out.invalid.push({ field: 'link', reason: 'Tautan harus diawali http:// atau https://' });
  }
  return out;
}

/** Cocokkan teks Program dengan master program (kode atau nama, tanpa beda huruf besar/kecil). Tidak cocok = null, staf memilih sendiri. */
export function matchProgram(text: string, programs: Array<{ id: string; code?: unknown; name?: unknown }>): string | null {
  const t = text.trim().toLowerCase();
  if (!t) return null;
  const hit = programs.filter((p) => [p.code, p.name].some((x) => String(x ?? '').trim().toLowerCase() === t));
  return hit.length === 1 ? hit[0].id : null;
}

const LABEL_ROW = /^(?:\d+[.)]\s*)?[A-Za-z][A-Za-z ,/]{0,25}\s*:/;

/**
 * Potongan teks PDF (posisi dari atas halaman) → baris teks, urut atas-bawah lalu kiri-kanan.
 * Baris lanjutan nilai label (mis. "Hal :" dua-tiga baris) yang menjorok sejajar nilainya disambung ke baris label.
 */
export function textLines(boxes: Array<{ str: string; x: number; y: number; w: number; page?: number }>): string[] {
  const rows: Array<{ page: number; y: number; items: typeof boxes }> = [];
  for (const b of [...boxes].sort((a, c) => (a.page ?? 0) - (c.page ?? 0) || a.y - c.y || a.x - c.x)) {
    const r = rows.find((x) => x.page === (b.page ?? 0) && Math.abs(x.y - b.y) <= 3);
    if (r) r.items.push(b); else rows.push({ page: b.page ?? 0, y: b.y, items: [b] });
  }
  const out: string[] = []; let vx: number | undefined; // x awal nilai pada baris label terakhir
  for (const r of rows) {
    const items = r.items.sort((a, c) => a.x - c.x);
    const text = items.reduce((acc, b, i, arr) => acc + (i && b.x - (arr[i - 1].x + arr[i - 1].w) > 1.5 ? ' ' : '') + b.str, '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (LABEL_ROW.test(text)) {
      const i = items.findIndex((b) => b.str.includes(':'));
      vx = items[i].str.trim().endsWith(':') ? items[i + 1]?.x : items[i].x;
      out.push(text);
    } else if (vx !== undefined && items[0].x >= vx - 5 && out.length) out[out.length - 1] += ` ${text}`;
    else { vx = undefined; out.push(text); }
  }
  return out;
}

const DATE_WORD = /\b\d{1,2}\s+[A-Za-z]+\s+\d{4}\b/; const DATE_NUM = /\b\d{1,2}[-/.]\d{1,2}[-/.]\d{4}\b/;
// Rentang "17 s.d. 19 Desember 2026" / "17-19 Desember 2026": agenda dimulai di tanggal pertama.
const firstOfRange = (v: string) => v.replace(/\b(\d{1,2})\s*(?:s\.?\s*d\.?|sampai(?:\s+dengan)?|[-–])\s*\d{1,2}(\s+[A-Za-z]+\s+\d{4})/i, '$1$2');
const dateIn = (v: string) => { const t = firstOfRange(v); const m = DATE_WORD.exec(t) ?? DATE_NUM.exec(t); return m ? strictDate(m[0]) : null; };
const URL_IN = /https?:\/\/[^\s]*(zoom\.us|teams\.microsoft\.com|teams\.live\.com|meet\.google\.com)[^\s]*/i;
// Nilai label Tautan boleh tanpa https:// (mis. "s.kemenkeu.go.id/Rapat"); hanya bentuk domain/jalur yang diterima.
const linkOf = (v: string) => /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}\/\S+$/i.test(v) ? (/^https?:\/\//i.test(v) ? v : `https://${v}`) : URL_IN.exec(v)?.[0] ?? '';
const LABEL = (names: string) => new RegExp(`^(?:\\d+[.)]\\s*|[a-z][.)]\\s*)?(?:${names})\\s*:\\s*(.*)$`, 'i');
const L = {
  nomor: LABEL('Nomor'), hal: LABEL('Hal|Perihal'), tanggal: LABEL('Hari\\s*[/,]?\\s*(?:Tanggal|Tgl\\.?)|Tanggal'),
  waktu: LABEL('Waktu|Pukul|Jam'), tempat: LABEL('Tempat|Lokasi|Media'), acara: LABEL('Agenda|Acara'), link: LABEL('Tautan|Link|Zoom')
};

/**
 * Surat undangan dinas (Nomor, Hal, Hari/Tanggal, Waktu, Tempat, Agenda) dari teks PDF → usulan agenda, tanpa AI.
 * null bila tidak ada Hari/Tanggal maupun Waktu (bukan undangan, atau PDF hasil pindai tanpa teks).
 * Nilai yang tidak lolos validasi dikosongkan dan dilaporkan, tidak pernah ditebak.
 */
export function parseInvitationText(lines: string[], filename = ''): AgendaMessage | null {
  const get = (re: RegExp) => { for (const l of lines) { const m = re.exec(l); if (m && m[1].trim()) return m[1].trim(); } return ''; };
  const raw = { nomor: get(L.nomor), hal: get(L.hal), tanggal: get(L.tanggal), waktu: get(L.waktu), tempat: get(L.tempat), acara: get(L.acara), link: get(L.link) };
  if (!raw.tanggal && !raw.waktu) return null;
  const invalid: AgendaMessage['invalid'] = [];
  const agenda_date = raw.tanggal ? dateIn(raw.tanggal) ?? '' : '';
  if (raw.tanggal && !agenda_date) invalid.push({ field: 'tanggal', reason: 'Tanggal tidak terbaca.' });
  const times = [...raw.waktu.matchAll(/(\d{1,2})[.:](\d{2})/g)].filter((m) => +m[1] <= 23 && +m[2] <= 59).map((m) => `${two(+m[1])}:${m[2]}`);
  if (raw.waktu && !times.length) invalid.push({ field: 'waktu', reason: 'Jam tidak terbaca.' });
  const start_time = times[0] ?? ''; const end_time = times[1] && times[1] > start_time ? times[1] : '';
  const meeting_url = linkOf(raw.link) || (URL_IN.exec(lines.join(' '))?.[0] ?? '');
  // Tanggal surat: baris "Jakarta, 28 November 2026", atau tanggal di ujung baris Nomor.
  const tail = /\d{1,2}\s+[A-Za-z]+\s+\d{4}\s*$/.exec(raw.nomor);
  const letter_date = (tail ? strictDate(tail[0]) : null) ?? dateIn(lines.find((l) => /^[A-Z][A-Za-z ]+,\s*\d{1,2}\s+[A-Za-z]+\s+\d{4}$/.test(l)) ?? '');
  const title = (raw.hal || filename.replace(/\.[^.]+$/, '')).replace(/^undangan\s+/i, '').trim();
  const out: AgendaMessage = {
    title, agenda_date, start_time, end_time, location: raw.tempat.replace(URL_IN, '').trim(), organizer: '', meeting_url, program: '',
    raw: { kegiatan: raw.hal || undefined, tanggal: raw.tanggal || undefined, waktu: raw.waktu || undefined, lokasi: raw.tempat || undefined, link: meeting_url || undefined },
    missing: [], invalid, source: 'pdf',
    letter_number: (tail ? raw.nomor.slice(0, tail.index) : raw.nomor).trim(), letter_date, agenda_text: raw.acara
  };
  out.missing = (['kegiatan', 'tanggal', 'waktu', 'lokasi'] as const).filter((f) => !out.raw[f]);
  return out;
}
