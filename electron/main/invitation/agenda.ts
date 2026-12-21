/** Agenda otomatis dari surat undangan yang disetujui PPK: satu agenda per tanggal jadwal, tertaut ke surat (tidak dibuat dua kali). */
import type { Actor } from '@shared/numbering';
import type { PpkStore } from '../ppk/store';
import { createAgenda, setAgendaStatus } from '../ppk/agenda';
import { agendaList, agendaTime, cleanGroups, parafRows, type UndanganDetail } from '@shared/invitation';

export async function agendasFromInvitation(s: PpkStore, actor: Actor, d: UndanganDetail): Promise<number> {
  const f = d.form; const docId = d.document.id;
  const have = new Set((await s.all<{ agenda_date: string }>("SELECT agenda_date FROM ppk_agendas WHERE source_document_id = ? AND deleted_at IS NULL AND status <> 'dibatalkan'", [docId])).map((r) => r.agenda_date));
  const staff = [...new Set(parafRows(f).map((p) => p.user_id).filter((x): x is string => !!x))];
  let n = 0;
  for (const j of [...f.jadwal].sort((a, b) => a.tanggal.localeCompare(b.tanggal))) {
    if (have.has(j.tanggal)) continue;
    await createAgenda(s, actor, {
      title: f.judul.trim(), letter_number: d.number?.number_text ?? '', source_document_id: docId, letter_date: d.number?.number_date ?? null,
      agenda_date: j.tanggal, start_time: agendaTime(j.mulai), end_time: agendaTime(j.selesai),
      location: f.lokasi.trim(), meeting_url: f.metode !== 'offline' ? (f.tautan_pendek?.trim() || f.tautan.trim()) : '',
      organizer: f.penanda_jabatan.trim(), agenda_text: j.agenda.trim() || agendaList(f).join('\n'),
      participants: cleanGroups(f.penerima).map((g) => g.nama).join('; '),
      notes: 'Dibuat otomatis saat Surat Undangan disetujui PPK.', pic_user_id: staff[0] ?? null, support_user_ids: staff.slice(1)
    });
    have.add(j.tanggal); n++;
  }
  return n;
}

/** Surat dibuka kembali/dibatalkan → agenda terjadwal dari surat ini dibatalkan dengan alasan yang sama (agenda tidak dihapus). */
export async function cancelInvitationAgendas(s: PpkStore, actor: Actor, docId: string, reason: string): Promise<number> {
  const rows = await s.all<{ id: string }>("SELECT id FROM ppk_agendas WHERE source_document_id = ? AND status = 'terjadwal' AND deleted_at IS NULL", [docId]);
  for (const r of rows) await setAgendaStatus(s, actor, r.id, 'dibatalkan', reason.slice(0, 500));
  return rows.length;
}
