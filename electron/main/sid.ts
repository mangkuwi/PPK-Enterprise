/**
 * Klien s.id API v2: https://api.s.id/v2, header "Authorization: Bearer sk_live_…" (API key dari dasbor s.id →
 * Developer → API Keys, scope links:read + links:write). Fetch disuntikkan agar bisa diuji.
 */
import { fetchJson, type Fetch } from './zoom';

export interface SidConfig { api_key: string }
export const SID_TIMEOUT_MS = 15_000;
const API = 'https://api.s.id/v2';

const call = (c: SidConfig, f: Fetch, path: string, body: unknown, timeoutMs: number) =>
  fetchJson(f, `${API}${path}`, { method: 'POST', headers: { Authorization: `Bearer ${c.api_key}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }, timeoutMs, 's.id');

function fail(status: number, j: Record<string, unknown>, what: string): never {
  // Sertakan jawaban asli s.id agar penyebabnya bisa dibedakan.
  const said = String(j.message ?? j.error ?? '').slice(0, 200);
  if (status === 401) throw new Error(`s.id menolak API key (401${said ? `: ${said}` : ''}). Salin ulang API key (diawali sk_live_) dari dasbor s.id → Developer → API Keys; key hanya ditampilkan sekali saat dibuat.`);
  if (status === 403) throw new Error(`API key s.id tidak punya izin (403${said ? `: ${said}` : ''}). Beri scope links:read dan links:write pada key tersebut.`);
  if (status === 429) throw new Error('Batas permintaan s.id tercapai. Coba lagi sebentar lagi.');
  throw new Error(`s.id menolak ${what} (${status})${said ? `: ${said}` : ''}`);
}

/** Cek nama; true = tersedia. Juga dipakai uji koneksi (butuh links:read, tidak membuat apa pun). */
async function available(c: SidConfig, f: Fetch, short: string, timeoutMs: number) {
  const { res, json } = await call(c, f, '/links/available', { short }, timeoutMs);
  if (res.status === 422) return false;
  if (!res.ok) fail(res.status, json, 'cek nama tautan');
  return true;
}

export async function sidTest(c: SidConfig, f: Fetch, timeoutMs = SID_TIMEOUT_MS): Promise<{ ok: true }> {
  await available(c, f, `uji-ppk-${Date.now().toString(36)}`, timeoutMs);
  return { ok: true };
}

/** Buat tautan pendek dengan alias (custom_slug). Nama yang sudah dipakai ditolak sebelum tautan dibuat. */
export async function sidShorten(c: SidConfig, f: Fetch, i: { long_url: string; alias?: string }, timeoutMs = SID_TIMEOUT_MS): Promise<{ short_url: string; alias_applied: boolean }> {
  const long_url = i.long_url.trim();
  if (!/^https:\/\/\S+$/i.test(long_url)) throw new Error('Tautan yang dipendekkan harus lengkap, diawali https://');
  const alias = i.alias?.trim();
  if (alias) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(alias)) throw new Error('Nama tautan pendek hanya huruf, angka, - atau _.');
    if (!(await available(c, f, alias, timeoutMs))) throw new Error(`Nama "s.id/${alias}" sudah dipakai. Ubah nama tautan pendek lalu coba lagi.`);
  }
  const { res, json } = await call(c, f, '/links', alias ? { long_url, custom_slug: alias } : { long_url }, timeoutMs);
  if (!res.ok) fail(res.status, json, 'pembuatan tautan');
  const short = (json.data as { short?: unknown } | undefined)?.short;
  if (typeof short !== 'string' || !short) throw new Error('s.id tidak mengembalikan tautan pendek.');
  return { short_url: `s.id/${short}`, alias_applied: !!alias && short === alias };
}
