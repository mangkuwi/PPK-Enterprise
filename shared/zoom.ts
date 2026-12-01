/** Zoom Meeting otomatis (Server-to-Server OAuth). Logika murni: isi permintaan "buat meeting" dari formulir agenda/undangan. */

export interface ZoomMeetingInput { topic: string; date: string; start_time: string; end_time?: string; agenda?: string }
export interface ZoomMeeting { id: string; join_url: string; password: string; start_time: string; duration: number }

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const minutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Durasi menit dari jam mulai–selesai (WIB). Tanpa jam selesai, atau selesai ≤ mulai ("s.d. Selesai"): 60 menit. */
export function zoomDuration(start: string, end?: string): number {
  const d = end && TIME.test(end) ? minutes(end) - minutes(start) : 0;
  return d > 0 ? d : 60;
}

/** Badan POST /users/{host}/meetings. Waktu lokal + timezone Asia/Jakarta, jadi tidak ada konversi UTC yang bisa meleset. */
export function zoomMeetingBody(i: ZoomMeetingInput) {
  const topic = i.topic.trim().replace(/\s+/g, ' ');
  if (!topic) throw new Error('Isi judul kegiatan sebelum membuat Zoom.');
  if (!DATE.test(i.date)) throw new Error('Isi tanggal kegiatan sebelum membuat Zoom.');
  if (!TIME.test(i.start_time)) throw new Error('Isi jam mulai (WIB) sebelum membuat Zoom.');
  return {
    topic: topic.slice(0, 200), // batas Zoom 200 karakter
    type: 2, // meeting terjadwal
    start_time: `${i.date}T${i.start_time}:00`,
    timezone: 'Asia/Jakarta',
    duration: zoomDuration(i.start_time, i.end_time),
    ...(i.agenda?.trim() ? { agenda: i.agenda.trim().slice(0, 2000) } : {}),
    settings: { join_before_host: false, waiting_room: true, mute_upon_entry: true, approval_type: 2 }
  };
}

