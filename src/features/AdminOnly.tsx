import type { ReactNode } from 'react';
import { ShieldAlert } from 'lucide-react';
import { useActor } from '@/features/numbering/NumberingContext';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';

/** Administrator = admin aplikasi (mode lokal) atau Admin PPK (mode server/web), sama seperti di Surat Undangan. */
export function useIsAdmin() {
  const { isAdmin } = useActor();
  const { access, loading } = usePpkAccess();
  return { admin: isAdmin || access?.role === 'admin', loading: !isAdmin && loading };
}

/** Penjaga rute: halaman tetap tertutup walau alamatnya diketik langsung. */
export function AdminOnly({ children }: { children: ReactNode }) {
  const { admin, loading } = useIsAdmin();
  if (admin) return <>{children}</>;
  if (loading) return <div className="p-6 text-sm text-slate-500">Memuat…</div>;
  return (
    <div className="m-6 flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
      <ShieldAlert size={20} className="shrink-0" />
      <div><b>Halaman ini hanya untuk Administrator.</b><br />Minta administrator bila perlu membuat surat dari template atau mengubah template.</div>
    </div>
  );
}
