import { net } from 'electron';
import type { DB } from './db';
import { getRawSetting, setSettings } from './repo';
import { log } from './logger';
import { JISDOR_URL, parseJisdor, type JisdorState } from '@shared/jisdor';

/** Disimpan di tabel settings komputer ini (VPS mengambil sendiri dari BI). */
const K = { rate: 'jisdor_rate', date: 'jisdor_date', source: 'jisdor_source', checked: 'jisdor_checked_at', error: 'jisdor_error' } as const;

export function jisdorState(db: DB): JisdorState {
  const g = (k: string) => getRawSetting(db, k) || null;
  return { rate: g(K.rate) ?? undefined, date: g(K.date) ?? undefined, source: g(K.source) as JisdorState['source'], checked_at: g(K.checked), error: g(K.error) };
}

export function setJisdorManual(db: DB, date: string, rate: string) {
  setSettings(db, { [K.rate]: rate, [K.date]: date, [K.source]: 'manual', [K.error]: '' });
}

/**
 * Ambil kurs terbaru dari halaman BI. Gagal (jaringan, halaman berubah) dicatat dan ditampilkan; kurs terakhir tetap dipakai.
 * Kurs isian manual yang lebih baru dari data BI tidak ditimpa.
 */
export async function refreshJisdor(db: DB): Promise<JisdorState> {
  const now = new Date().toISOString();
  try {
    const res = await net.fetch(JISDOR_URL, { signal: AbortSignal.timeout(30_000), headers: { 'User-Agent': 'Mozilla/5.0 (PPK Management)' } });
    if (!res.ok) throw new Error(`BI menjawab ${res.status}`);
    const got = parseJisdor(await res.text());
    if (!got) throw new Error('Tabel kurs tidak ditemukan di halaman BI (tampilan halaman mungkin berubah).');
    const cur = jisdorState(db);
    if (!(cur.source === 'manual' && (cur.date ?? '') > got.date)) setSettings(db, { [K.rate]: got.rate, [K.date]: got.date, [K.source]: 'bi' });
    setSettings(db, { [K.checked]: now, [K.error]: '' });
  } catch (e) {
    const msg = e instanceof Error ? (e.name === 'TimeoutError' ? 'Halaman BI tidak menjawab dalam 30 detik.' : e.message) : String(e);
    log('info', `Kurs JISDOR gagal diambil: ${msg}`);
    setSettings(db, { [K.checked]: now, [K.error]: msg });
  }
  return jisdorState(db);
}
