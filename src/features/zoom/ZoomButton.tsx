import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { api } from '@/services/api';
import type { ZoomMeeting, ZoomMeetingInput } from '@shared/zoom';

/**
 * Tombol "Buat Zoom": membuat meeting di akun Zoom kantor lalu mengembalikan link lewat onCreated.
 * Bila Zoom belum dihubungkan administrator, tombol tetap tampil dan menjelaskan cara menghubungkannya. Dipakai formulir agenda dan surat undangan.
 */
export function ZoomButton({ input, onCreated, hasLink }: { input: ZoomMeetingInput; onCreated: (m: ZoomMeeting) => void; hasLink?: boolean }) {
  const { toast, confirm } = useFeedback();
  const st = useAsync(() => api.zoom.status(), []);
  const [busy, setBusy] = useState(false);
  if (st.loading) return null;
  if (!st.data?.enabled) return (
    <Button variant="outline" className="shrink-0 text-slate-500" onClick={() => toast('Zoom belum dihubungkan. Administrator mengisi Account ID, Client ID, Client Secret, dan email host di Pengaturan → Zoom, lalu mengaktifkannya. Sementara itu, tempel link Zoom secara manual.', 'info')}
      title="Zoom belum dihubungkan (Pengaturan → Zoom)">Buat Zoom</Button>
  );
  const missing = !input.topic.trim() ? 'judul kegiatan' : !input.date ? 'tanggal kegiatan' : !input.start_time ? 'jam mulai' : null;
  const create = async () => {
    if (hasLink && !(await confirm({ title: 'Ganti link meeting?', message: 'Link meeting sudah terisi. Buat meeting Zoom baru dan ganti link-nya? Meeting lama tidak dihapus dari Zoom.', confirmLabel: 'Buat Zoom baru' }))) return;
    setBusy(true);
    try { const m = await api.zoom.create(input); onCreated(m); toast(`Meeting Zoom dibuat (ID ${m.id.replace(/(\d{3})(\d{4})(\d+)/, '$1 $2 $3')}). Link sudah diisi.`, 'success'); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(false); }
  };
  return (
    <Button variant="outline" className="shrink-0" disabled={busy || !!missing} onClick={create} title={missing ? `Isi ${missing} dulu` : 'Buat meeting di akun Zoom kantor'}>
      {busy ? 'Membuat Zoom…' : 'Buat Zoom'}
    </Button>
  );
}
