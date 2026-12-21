import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { loginButton } from '@/features/numbering/LoginShell';
import { Field, Input, Select } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { api, insecureWeb } from '@/services/api';
import { notifyPpkSession } from './usePpkAccess';

/** Masuk ke server PPK bersama. Semua pengguna server wajib ber-PIN. */
export function ServerLogin({ host }: { host: string }) {
  const { toast } = useFeedback();
  const users = useAsync(() => api.ppk.server.users(), []);
  const [userId, setUserId] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await api.ppk.server.login(userId, pin); setPin(''); notifyPpkSession(); } catch (err) { toast(errMsg(err), 'error'); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} className="space-y-3 text-left">
      <p className="text-sm text-slate-600">Data PPK disimpan di server <b>{host}</b>. Masuk dengan akun Anda di server.</p>
      {users.error && <p className="text-sm text-red-700" role="alert">{users.error}</p>}
      <Field label="Pengguna" required>
        <Select value={userId} onChange={(e) => setUserId(e.target.value)} required><option value="">— Pilih —</option>
          {users.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
      </Field>
      <Field label="Kata sandi" required><Input type="password" autoComplete="current-password" value={pin} onChange={(e) => setPin(e.target.value)} required /></Field>
      {insecureWeb() && <p className="rounded bg-amber-50 px-3 py-2 text-xs text-amber-800" role="note">Sambungan ini tidak terenkripsi (HTTP). Masuk hanya dari Wi-Fi/LAN internal kantor, bukan Wi-Fi tamu atau publik.</p>}
      <Button type="submit" className={loginButton} disabled={busy || !userId || !pin}><span>Masuk</span><ArrowRight size={18} /></Button>
      <p className="text-center"><Link to="/ppk/server" className="text-xs text-slate-500 underline">Pengaturan server</Link></p>
    </form>
  );
}
