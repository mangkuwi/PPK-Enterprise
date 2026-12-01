/**
 * Klien s.id Public API (beta): https://api.s.id/v1, header X-Auth-Id + X-Auth-Key dari home.s.id/dashboard/api.
 * Alur alias: cek nama tersedia → buat link (kode acak) → ganti kode menjadi alias. Fetch disuntikkan agar bisa diuji.
 */
import { fetchJson, type Fetch } from './zoom';

export interface SidConfig { auth_id: string; auth_key: string }
export const SID_TIMEOUT_MS = 15_000;
const API = 'https://api.s.id/v1';

async function call(c: SidConfig, f: Fetch, method: string, path: string, body: unknown, timeoutMs: number) {
  return fetchJson(f, `${API}${path}`, { method, headers: { 'X-Auth-Id': c.auth_id, 'X-Auth-Key': c.auth_key, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) }, timeoutMs, 's.id');
}

function fail(status: number, j: Record<string, unknown>, what: string): never {
  // Sertakan jawaban asli s.id agar penyebab (kunci salah, akses API v1 belum aktif, diblokir) bisa dibedakan.
  const said = String(j.message ?? j.error ?? '').slice(0, 200);
  if (status === 401 || status === 403) throw new Error(`s.id menolak kredensial (${status}${said ? `: ${said}` : ''}). Pastikan akses API v1 sudah diaktifkan di akun s.id, lalu salin ulang X-Auth-Id dan X-Auth-Key dari home.s.id/dashboard/api (keduanya tidak tertukar).`);
  if (status === 429) throw new Error('Batas permintaan s.id tercapai. Coba lagi sebentar lagi.');
  throw new Error(`s.id menolak ${what} (${status}): ${String(j.message ?? 'tanpa keterangan')}`);
}

/** Cek kredensial tanpa membuat link. */
export async function sidTest(c: SidConfig, f: Fetch, timeoutMs = SID_TIMEOUT_MS): Promise<{ user: string }> {
  const { res, json } = await call(c, f, 'GET', '/me', null, timeoutMs);
  if (!res.ok) fail(res.status, json, 'cek akun');
  const d = (json.data ?? {}) as Record<string, unknown>;
  return { user: String(d.email ?? d.username ?? d.name ?? 'akun s.id') };
}

/**
 * Buat tautan pendek. Alias dipakai bila tersedia; nama yang sudah dipakai orang lain ditolak sebelum link dibuat.
 * Bila mengganti ke alias gagal, link berkode acak tetap dikembalikan (alias_applied=false) agar tidak hilang.
 */
export async function sidShorten(c: SidConfig, f: Fetch, i: { long_url: string; alias?: string }, timeoutMs = SID_TIMEOUT_MS): Promise<{ short_url: string; alias_applied: boolean }> {
  if (!/^https:\/\/\S+$/i.test(i.long_url.trim())) throw new Error('Tautan yang dipendekkan harus lengkap, diawali https://');
  const alias = i.alias?.trim();
  if (alias) {
    if (!/^[A-Za-z0-9_-]{1,100}$/.test(alias)) throw new Error('Nama tautan pendek hanya huruf, angka, - atau _.');
    const a = await call(c, f, 'POST', '/links/available', { short: alias }, timeoutMs);
    if (a.res.status === 422) throw new Error(`Nama "s.id/${alias}" sudah dipakai. Ubah nama tautan pendek lalu coba lagi.`);
    if (!a.res.ok) fail(a.res.status, a.json, 'cek nama tautan');
  }
  const made = await call(c, f, 'POST', '/links', { long_url: i.long_url.trim() }, timeoutMs);
  if (!made.res.ok) fail(made.res.status, made.json, 'pembuatan tautan');
  const d = (made.json.data ?? {}) as { id?: unknown; short?: unknown };
  if (typeof d.short !== 'string' || d.id == null) throw new Error('s.id tidak mengembalikan tautan pendek.');
  if (!alias) return { short_url: `s.id/${d.short}`, alias_applied: false };
  const up = await call(c, f, 'POST', `/links/${encodeURIComponent(String(d.id))}`, { long_url: i.long_url.trim(), short: alias }, timeoutMs).catch(() => null);
  const s = (up?.json.data as { short?: unknown } | undefined)?.short;
  return up?.res.ok && s === alias ? { short_url: `s.id/${alias}`, alias_applied: true } : { short_url: `s.id/${d.short}`, alias_applied: false };
}
