/**
 * Bot Telegram resmi (gratis, tanpa nomor HP) untuk agenda PPK. Logika murni: membaca update webhook Telegram dan
 * menyusun balasan bot. Pesan Telegram disimpan di Kotak Masuk dengan ID "tg:<chat>:<pesan>".
 */
import { parseAgendaMessage } from './agendaMessage';
import { dayName } from './agenda';
import { DOC_TYPES } from './waha';
import { formatDateID } from '../date';

export interface TgIncoming {
  id: string; chat_id: number; chat_title: string; is_group: boolean; sender_id: number; sender_name: string; text: string; received_at: string;
  doc: { file_id: string; file_name: string; mime_type: string; file_size: number } | null;
  /** Kode dari tombol "Tautkan Telegram" (/start <kode>) di chat pribadi; '' = /start tanpa kode. null = bukan /start. */
  start: string | null;
}
export type TgGroupEvent = { chat_id: number; title: string; left: boolean };

/** ID Kotak Masuk untuk pesan Telegram; awalan ini juga yang membedakan Telegram dari WhatsApp di tampilan. */
export const tgInboxId = (chat: number, msg: number) => `tg:${chat}:${msg}`;
export const isTelegramInbox = (waMessageId: string | null | undefined) => !!waMessageId?.startsWith('tg:');

type U = { message?: Record<string, unknown>; my_chat_member?: Record<string, unknown> };
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const num = (v: unknown) => (typeof v === 'number' ? v : 0);

/** Bot ditambahkan ke / dikeluarkan dari grup. */
export function tgGroupEvent(update: unknown): TgGroupEvent | null {
  const m = (update as U | null)?.my_chat_member as { chat?: Record<string, unknown>; new_chat_member?: { status?: string } } | undefined;
  if (!m?.chat || !['group', 'supergroup'].includes(str(m.chat.type))) return null;
  return { chat_id: num(m.chat.id), title: str(m.chat.title), left: ['left', 'kicked'].includes(m.new_chat_member?.status ?? '') };
}

/** Update webhook → pesan masuk. null = bukan pesan (edit, kanal, bot lain). */
export function tgMessage(update: unknown): TgIncoming | null {
  const m = (update as U | null)?.message;
  if (!m) return null;
  const chat = (m.chat ?? {}) as Record<string, unknown>; const from = (m.from ?? {}) as Record<string, unknown>;
  const type = str(chat.type);
  if (!['private', 'group', 'supergroup'].includes(type) || from.is_bot === true) return null;
  // Foto (bukan file) dikirim Telegram dalam beberapa ukuran; ambil yang terbesar untuk dibaca OCR.
  const photo = Array.isArray(m.photo) ? m.photo[m.photo.length - 1] as Record<string, unknown> : undefined;
  const d = (m.document as Record<string, unknown> | undefined) ?? (photo ? { ...photo, file_name: 'foto-undangan.jpg', mime_type: 'image/jpeg' } : undefined);
  const text = str(m.text) || str(m.caption);
  const start = type === 'private' ? /^\/start(?:@\w+)?(?:\s+([A-Za-z0-9_-]{1,64}))?\s*$/.exec(str(m.text))?.[1] ?? (/^\/start\b/.test(str(m.text)) ? '' : null) : null;
  return {
    id: tgInboxId(num(chat.id), num(m.message_id)), chat_id: num(chat.id), chat_title: str(chat.title), is_group: type !== 'private',
    sender_id: num(from.id), sender_name: [str(from.first_name), str(from.last_name)].filter(Boolean).join(' ').slice(0, 200) || (str(from.username) ? `@${str(from.username)}` : 'Telegram'),
    text: text.slice(0, 8000), received_at: new Date((num(m.date) || Date.now() / 1000) * 1000).toISOString(),
    doc: d ? { file_id: str(d.file_id), file_name: str(d.file_name).slice(0, 255) || 'lampiran', mime_type: str(d.mime_type), file_size: num(d.file_size) } : null,
    start
  };
}

/** Dokumen yang disimpan: PDF, DOC/DOCX, JPG, PNG (sama dengan unggah manual). */
export const tgIsDoc = (m: TgIncoming) => !!m.doc && (DOC_TYPES.test(m.doc.mime_type) || /\.pdf$/i.test(m.doc.file_name));

/** Chat pribadi: teks atau dokumen. Grup: hanya PDF/DOC atau pesan AGENDA PPK, agar obrolan grup tidak ikut. */
export function tgWant(m: TgIncoming): boolean {
  if (m.start !== null) return false;
  if (!m.is_group) return !!m.text.trim() || tgIsDoc(m);
  return (tgIsDoc(m) && !m.doc!.mime_type.startsWith('image/')) || !!parseAgendaMessage(m.text);
}

/** Balasan bot setelah pesan tersimpan. */
export function tgReceipt(a: { id: string; title: string; agenda_date: string; start_time: string; end_time: string; location: string } | null, link: string): string {
  if (!a) return '📥 Diterima dan masuk Kotak Masuk PPK. Staf akan memeriksanya.';
  return ['✅ Undangan diterima. Agenda dibuat dan perlu verifikasi:', '', `📌 ${a.title}`, `📅 ${dayName(a.agenda_date)}, ${formatDateID(a.agenda_date)}`,
    a.start_time ? `🕘 ${a.start_time.replace(':', '.')}${a.end_time ? `–${a.end_time.replace(':', '.')}` : ' – selesai'} WIB` : '',
    a.location ? `📍 ${a.location}` : '', link ? `\nBuka: ${link}/#/ppk/agenda/${a.id}` : ''].filter(Boolean).join('\n');
}

export const TG_HELP = 'Halo! Ini bot PPK. Teruskan PDF surat undangan atau pesan berformat AGENDA PPK ke sini, dan agendanya langsung masuk ke PPK Management.\n\nContoh:\nAGENDA PPK\nKegiatan: Rapat Koordinasi\nTanggal: 22-12-2026\nWaktu: 13.30-15.00\nLokasi: Ruang Rapat';
