import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
/*
 * Pengaman mode web bila dibuka dari luar komputer server (internet/VPS): alamat IP klien,
 * batas percobaan login per IP, dan cek Origin. Murni (tanpa Electron) agar bisa diuji.
 */

const LOGIN_MAX = 20; // gagal per IP dalam satu jendela waktu; kunci per akun (5x) tetap berlaku terpisah
const LOGIN_WINDOW_MS = 15 * 60_000;
const fails = new Map<string, { n: number; since: number }>();

export function loginBlocked(ip: string, now = Date.now()): boolean {
  const f = fails.get(ip);
  return !!f && now - f.since < LOGIN_WINDOW_MS && f.n >= LOGIN_MAX;
}

export function loginFailed(ip: string, now = Date.now()) {
  for (const [k, v] of fails) if (now - v.since >= LOGIN_WINDOW_MS) fails.delete(k);
  const f = fails.get(ip) ?? { n: 0, since: now };
  f.n += 1;
  fails.set(ip, f);
}

export const loginSucceeded = (ip: string) => { fails.delete(ip); };
export const LOGIN_BLOCKED_MSG = 'Terlalu banyak percobaan masuk dari perangkat/jaringan ini. Coba lagi dalam 15 menit.';

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

/**
 * IP klien dan apakah sambungannya HTTPS. Header X-Forwarded-* hanya dipercaya bila datang dari
 * reverse proxy di komputer yang sama (loopback), agar klien dari luar tidak bisa memalsukan IP.
 */
export function clientInfo(remote: string | undefined, headers: Record<string, string | string[] | undefined>): { ip: string; https: boolean } {
  const ip = remote ?? '';
  const fwd = headers['x-forwarded-for'];
  if (!LOOPBACK.has(ip) || typeof fwd !== 'string' || !fwd) return { ip, https: false };
  return { ip: fwd.split(',')[0].trim(), https: headers['x-forwarded-proto'] === 'https' };
}

/** Permintaan API dari halaman situs lain ditolak (CSRF). Tanpa header Origin = bukan dari browser lintas situs. */
export function sameOrigin(origin: string | undefined, host: string | undefined): boolean {
  if (!origin) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}

/** Nama berkas aman untuk disimpan sementara di server (tanpa folder, tanpa karakter aneh). */
export function safeFileName(name: string): string {
  const base = name.split(/[\\/]/).pop()!.replace(/[^\p{L}\p{N}._\- ()]+/gu, '_').replace(/^\.+/, '').slice(0, 150);
  return base || 'berkas';
}

/** Perintah yang boleh dipanggil browser sebelum masuk: hanya yang dibutuhkan layar masuk. Selain ini wajib login. */
export const WEB_PUBLIC = new Set([
  'app:info', 'settings:get', 'numbering:whoami', 'numbering:login', 'numbering:logout',
  'ppk:access', 'ppk:server:status', 'ppk:server:users', 'ppk:server:login', 'ppk:server:logout'
]);
export const webAllowed = (channel: string, loggedIn: boolean) => loggedIn || WEB_PUBLIC.has(channel);

/** Kunci sesi = hash token cookie: berkas sesi yang bocor tidak bisa dipakai sebagai cookie. */
export const sessionKey = (token: string) => createHash('sha256').update(token).digest('hex');

/**
 * Sesi browser disimpan ke berkas agar staf tidak keluar setiap kali aplikasi diperbarui/di-restart.
 * Isi: hash token, akun (id/nama/peran; dicek ulang ke database setiap permintaan), waktu terakhir dipakai.
 */
export function writeSessions<T>(file: string, sessions: Map<string, T>) {
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify([...sessions]), { mode: 0o600 });
  renameSync(tmp, file);
}

export function readSessions<T extends { seen: number }>(file: string, idleMs: number, now = Date.now()): Array<[string, T]> {
  try {
    const rows = JSON.parse(readFileSync(file, 'utf8')) as Array<[string, T]>;
    return rows.filter(([k, v]) => /^[a-f0-9]{64}$/.test(k) && typeof v?.seen === 'number' && now - v.seen < idleMs);
  } catch { return []; } // belum ada atau rusak: semua staf masuk ulang
}
