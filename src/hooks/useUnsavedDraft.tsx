import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { isWeb } from '@/services/api';
import { readDraft } from '@shared/draft';

const LEAVE_MSG = 'Ada isian yang belum disimpan. Tinggalkan halaman ini?\n\nIsian tetap bisa dipulihkan saat formulir ini dibuka lagi.';

/**
 * Isian formulir yang belum disimpan disalin ke penyimpanan browser setiap kali berubah, agar bisa dipulihkan setelah
 * halaman dimuat ulang, menu lain diklik, atau sesi habis. Selama ada perubahan, pindah menu (dan menutup tab di browser) diperingatkan.
 * key: unik per formulir dan per akun; value: isian saat ini; dirty: berbeda dari yang tersimpan di server.
 */
export function useUnsavedDraft<T>(key: string | null, value: T | null, dirty: boolean) {
  const [saved, setSaved] = useState(() => (key ? readDraft<T>(localStorage, key) : null));
  const first = useRef<string | null>(null);
  const json = value === null ? null : JSON.stringify(value);
  if (first.current === null && json !== null) first.current = json;
  // Formulir baru yang belum disentuh tidak dianggap berubah.
  const changed = dirty && json !== null && json !== first.current;

  useEffect(() => {
    if (!key) return;
    try {
      if (changed) localStorage.setItem(key, JSON.stringify({ at: Date.now(), value: JSON.parse(json!) }));
      else if (!dirty && !saved) localStorage.removeItem(key); // tersimpan ke server; draf yang belum dipilih (Pulihkan/Buang) dibiarkan
    } catch { /* penyimpanan penuh/tidak tersedia: hanya kehilangan pemulihan */ }
  }, [key, json, changed, dirty, saved]);

  useEffect(() => {
    if (!changed) return;
    const unload = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    const click = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.('a[href^="#/"]');
      if (a && a.getAttribute('href') !== location.hash && !window.confirm(LEAVE_MSG)) { e.preventDefault(); e.stopPropagation(); }
    };
    // Di aplikasi desktop (Electron) beforeunload diam-diam membatalkan penutupan jendela; di sana cukup draf yang tersimpan.
    if (isWeb()) addEventListener('beforeunload', unload);
    document.addEventListener('click', click, true);
    return () => { removeEventListener('beforeunload', unload); document.removeEventListener('click', click, true); };
  }, [changed]);

  return {
    /** Draf yang ditawarkan untuk dipulihkan; tidak ditawarkan bila isinya sama dengan isian sekarang. */
    saved: saved && json !== null && JSON.stringify(saved.value) === json ? null : saved,
    /** Pilih Pulihkan: kembalikan isian draf (lalu tersimpan lagi sebagai draf sampai disimpan ke server). */
    restore: () => { setSaved(null); return saved?.value ?? null; },
    discard: () => { setSaved(null); try { if (key) localStorage.removeItem(key); } catch { /* abaikan */ } },
    /** Setelah berhasil disimpan ke server. */
    clear: () => { setSaved(null); try { if (key) localStorage.removeItem(key); } catch { /* abaikan */ } }
  };
}

export function DraftBanner({ at, onRestore, onDiscard }: { at: number; onRestore: () => void; onDiscard: () => void }) {
  const when = new Date(at).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Card role="status" className="mb-4 flex flex-wrap items-center justify-between gap-3 border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
      <span>Ada isian yang belum disimpan dari <b>{when}</b>. Pulihkan untuk melanjutkan, lalu tekan Simpan.</span>
      <span className="flex gap-2">
        <Button size="sm" onClick={onRestore}>Pulihkan</Button>
        <Button size="sm" variant="outline" onClick={onDiscard}>Buang</Button>
      </span>
    </Card>
  );
}
