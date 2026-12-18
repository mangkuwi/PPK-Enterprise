/**
 * WhatsApp gratis lewat WAHA (WhatsApp HTTP API, dipasang sendiri di VPS). Logika murni: membaca webhook
 * "message" WAHA dan menyusun pesan agenda. Nomor yang dipakai = nomor WhatsApp biasa (bukan API resmi Meta).
 */
import { parseAgendaMessage } from './agendaMessage';
import { dayName, type Agenda } from './agenda';
import { formatDateID } from '../date';

export interface WahaIncoming {
  wa_message_id: string; chat_id: string; is_group: boolean; sender: string; sender_name: string; text: string; received_at: string;
  media: { url: string | null; mimetype: string; filename: string; error: string } | null;
}

const str = (v: unknown) => (typeof v === 'string' ? v : '');
/** "6281234@c.us" → "6281234"; "@lid" (ID tersamar WhatsApp) tidak berisi nomor HP. */
export const chatDigits = (id: string) => (/^(\d{6,20})@(c\.us|s\.whatsapp\.net)$/.exec(id)?.[1] ?? '');

/** Webhook WAHA → pesan masuk. null = bukan pesan baru dari orang lain (status, saluran, pesan sendiri, event lain). */
export function wahaMessage(ev: unknown): WahaIncoming | null {
  const e = ev as { event?: unknown; payload?: Record<string, unknown> } | null;
  const p = e?.payload;
  if (e?.event !== 'message' || !p || p.fromMe === true) return null;
  const chat = str(p.from); const id = str(p.id);
  if (!chat || !id || chat === 'status@broadcast' || chat.endsWith('@newsletter') || chat.endsWith('@broadcast')) return null;
  const is_group = chat.endsWith('@g.us');
  const sender = is_group ? str(p.participant) || str(p.author) : chat;
  const d = (p._data ?? {}) as { Info?: { PushName?: unknown }; notifyName?: unknown; pushName?: unknown };
  const m = p.hasMedia === true && p.media && typeof p.media === 'object' ? p.media as Record<string, unknown> : null;
  const ts = typeof p.timestamp === 'number' ? p.timestamp : 0;
  return {
    wa_message_id: id.slice(0, 200), chat_id: chat, is_group, sender, sender_name: (str(d.Info?.PushName) || str(d.notifyName) || str(d.pushName)).slice(0, 200),
    text: str(p.body).slice(0, 8000), received_at: new Date(ts > 1e12 ? ts : ts ? ts * 1000 : Date.now()).toISOString(),
    media: m ? { url: str(m.url) || null, mimetype: str(m.mimetype), filename: str(m.filename), error: m.error ? JSON.stringify(m.error).slice(0, 300) : '' } : null
  };
}

export const DOC_TYPES = /^(application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.wordprocessingml\.document|image\/jpeg|image\/png)$/;
/** Lampiran yang disimpan: PDF, DOC/DOCX, JPG, PNG (sama dengan unggah manual). Video/suara/stiker tidak diunduh. */
export const isDocMedia = (m: WahaIncoming) => !!m.media && (DOC_TYPES.test(m.media.mimetype) || /\.pdf$/i.test(m.media.filename));
/** Chat pribadi: semua pesan masuk Kotak Masuk. Grup: hanya PDF atau pesan berformat AGENDA PPK, agar obrolan grup tidak ikut. */
export function wantIncoming(m: WahaIncoming): boolean {
  if (!m.is_group) return !!m.text.trim() || isDocMedia(m); // stiker, suara, video tanpa teks dilewati
  return (isDocMedia(m) && !m.media!.mimetype.startsWith('image/')) || !!parseAgendaMessage(m.text);
}

/** Pesan agenda dalam format AGENDA PPK: terbaca orang, dan bila diteruskan kembali ke nomor kantor terbaca aplikasi lagi. */
export function agendaWaText(a: Pick<Agenda, 'title' | 'agenda_date' | 'start_time' | 'end_time' | 'location' | 'organizer' | 'meeting_url' | 'pic' | 'support'>): string {
  const d = a.agenda_date; const dmy = `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;
  const jam = (t: string) => t.replace(':', '.');
  const lines: Array<string | false> = [
    '*AGENDA PPK*',
    `Kegiatan: ${a.title}`,
    `Hari: ${dayName(d)}, ${formatDateID(d)}`,
    `Tanggal: ${dmy}`,
    !!a.start_time && `Waktu: ${jam(a.start_time)}${a.end_time ? `-${jam(a.end_time)}` : ' - selesai'} WIB`,
    !!a.location && `Lokasi: ${a.location}`,
    !!a.organizer && `Penyelenggara: ${a.organizer}`,
    !!a.meeting_url && `Link: ${a.meeting_url}`,
    !!a.pic && `PIC: ${a.pic.name}`,
    a.support.length > 0 && `Staf ikut: ${a.support.map((x) => x.name).join(', ')}`
  ];
  return lines.filter((l): l is string => !!l).join('\n');
}
