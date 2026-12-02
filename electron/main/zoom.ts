/**
 * Klien Zoom API (Server-to-Server OAuth). Nonaktif sampai administrator mengisi Account ID, Client ID, Client Secret
 * dan email host. Tidak bergantung pada Electron (fetch disuntikkan) agar bisa diuji dengan tiruan.
 */
import { zoomMeetingBody, type ZoomMeeting, type ZoomMeetingInput } from '@shared/zoom';

export interface ZoomConfig { account_id: string; client_id: string; client_secret: string; host_email: string }
type Res = { ok: boolean; status: number; json(): Promise<unknown> };
export type Fetch = (url: string, init: { method: string; headers: Record<string, string>; body?: string; signal?: AbortSignal }) => Promise<Res>;

export const ZOOM_TIMEOUT_MS = 15_000;
const API = 'https://api.zoom.us/v2';

let cached: { key: string; token: string; until: number } | null = null;
/** Lupakan token tersimpan di memori (dipanggil saat kredensial diganti/dihapus). */
export const resetZoomToken = () => { cached = null; };

/** fetch + timeout + JSON; dipakai klien Zoom dan s.id. */
export async function fetchJson(f: Fetch, url: string, init: Omit<Parameters<Fetch>[1], 'signal'>, timeoutMs: number, service = 'Zoom'): Promise<{ res: Res; json: Record<string, unknown> }> {
  let res: Res;
  try { res = await f(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }); }
  catch (e) {
    const name = (e as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new Error(`${service} tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik. Periksa koneksi internet lalu coba lagi.`);
    throw new Error(`Tidak dapat menghubungi ${service}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return { res, json: ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
}

function fail(status: number, j: Record<string, unknown>, what: string): never {
  const msg = String(j.message ?? j.reason ?? j.error ?? 'tanpa keterangan');
  if (status === 429) throw new Error('Batas permintaan Zoom tercapai. Coba lagi beberapa menit lagi.');
  throw new Error(`Zoom menolak ${what} (${(j.code as string | number | undefined) ?? status}): ${msg}`);
}

async function token(c: ZoomConfig, f: Fetch, timeoutMs: number): Promise<string> {
  const key = `${c.account_id}:${c.client_id}`;
  if (cached && cached.key === key && cached.until > Date.now()) return cached.token;
  const { res, json } = await fetchJson(f, `https://zoom.us/oauth/token?grant_type=account_credentials&account_id=${encodeURIComponent(c.account_id)}`, {
    method: 'POST', headers: { Authorization: `Basic ${Buffer.from(`${c.client_id}:${c.client_secret}`).toString('base64')}` }
  }, timeoutMs);
  if (!res.ok || typeof json.access_token !== 'string') {
    if (res.status === 400 || res.status === 401) throw new Error('Kredensial Zoom ditolak. Periksa Account ID, Client ID, dan Client Secret, serta pastikan aplikasi Zoom sudah diaktifkan (Activate).');
    fail(res.status, json, 'permintaan token');
  }
  cached = { key, token: json.access_token, until: Date.now() + (Number(json.expires_in) || 3600) * 1000 - 60_000 };
  return json.access_token;
}

/** Panggil API dengan token; 401 (token kedaluwarsa) diulang sekali dengan token baru — aman karena 401 berarti belum diproses. */
async function api(c: ZoomConfig, f: Fetch, method: string, path: string, body: unknown, what: string, timeoutMs: number) {
  for (let attempt = 0; ; attempt++) {
    const t = await token(c, f, timeoutMs);
    const { res, json } = await fetchJson(f, `${API}${path}`, { method, headers: { Authorization: `Bearer ${t}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }, timeoutMs);
    if (res.status === 401 && attempt === 0) { cached = null; continue; }
    if (res.status === 404 && path.startsWith('/users/')) throw new Error(`Akun host Zoom "${c.host_email}" tidak ditemukan di akun Zoom ini.`);
    if (!res.ok) fail(res.status, json, what);
    return json;
  }
}

const hostPath = (c: ZoomConfig) => `/users/${encodeURIComponent(c.host_email)}`;

/** Cek koneksi: kredensial benar dan email host ada di akun. Tidak membuat apa pun. */
export async function zoomTest(c: ZoomConfig, f: Fetch, timeoutMs = ZOOM_TIMEOUT_MS): Promise<{ host: string; type: number }> {
  const u = await api(c, f, 'GET', hostPath(c), null, 'cek akun host', timeoutMs);
  return { host: String(u.email ?? c.host_email), type: Number(u.type ?? 0) };
}

/** Buat satu meeting terjadwal. Tidak diulang otomatis (kecuali 401 di atas) agar tidak tercipta meeting ganda. */
export async function zoomCreateMeeting(c: ZoomConfig, f: Fetch, i: ZoomMeetingInput, timeoutMs = ZOOM_TIMEOUT_MS): Promise<ZoomMeeting> {
  const body = zoomMeetingBody(i);
  const m = await api(c, f, 'POST', `${hostPath(c)}/meetings`, body, 'pembuatan meeting', timeoutMs);
  if (typeof m.join_url !== 'string' || !m.id) throw new Error('Zoom tidak mengembalikan link meeting.');
  return { id: String(m.id), join_url: m.join_url, password: String(m.password ?? ''), start_time: body.start_time, duration: body.duration };
}
