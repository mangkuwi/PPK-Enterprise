/** Draf isian formulir di penyimpanan browser (lihat src/hooks/useUnsavedDraft.tsx). */
const MAX_AGE = 14 * 24 * 3600_000; // draf yang lebih tua dari 14 hari tidak ditawarkan lagi

export interface Draft<T> { at: number; value: T }
type Store = { getItem(k: string): string | null; removeItem(k: string): void };

export function readDraft<T>(store: Store, key: string, now = Date.now()): Draft<T> | null {
  try {
    const d = JSON.parse(store.getItem(key) ?? 'null') as Draft<T> | null;
    if (d && typeof d.at === 'number' && now - d.at < MAX_AGE && d.value) return d;
  } catch { /* rusak: dibuang */ }
  try { store.removeItem(key); } catch { /* penyimpanan tidak tersedia */ }
  return null;
}
