import { createHash } from 'node:crypto';
import type { DB } from '../db';
import type { Actor } from '@shared/numbering';
import { NumberingError } from './errors';
import { authenticate, hash, toActor } from './users';
import { getRawSetting, setSettings } from '../repo';
import { webCtx } from '../webContext';

let current: Actor | null = null;

const anyPassword = (db: DB) => !!db.prepare('SELECT 1 FROM app_users WHERE is_active=1 AND pin_hash IS NOT NULL').get();
/** Belum ada satu pun kata sandi: aplikasi baru/lama, administrator diminta membuat kata sandi dulu. */
export const needsSetup = (db: DB) => getRawSetting(db, 'ppk_db_mode') !== 'server' && !anyPassword(db);
/** Masuk otomatis tanpa kata sandi hanya saat pertama kali, atau di mode server (staf masuk lewat akun server; dokumen tetap seperti dulu). */
const autoAllowed = (db: DB) => getRawSetting(db, 'ppk_db_mode') === 'server' || !anyPassword(db);

/** Pengguna aktif. Mode lokal: wajib masuk dengan kata sandi, kecuali saat belum ada kata sandi sama sekali. */
export function currentActor(db: DB): Actor {
  const w = webCtx(); // browser: sesi per browser, bukan pengguna yang sedang memakai laptop server
  const me = w ? w.actor : current;
  const keep = (a: Actor | null) => { if (w) w.actor = a; else current = a; return a; };
  if (me) {
    const r = db.prepare('SELECT id, name, role, is_active, pin_hash FROM app_users WHERE id=?').get(me.id) as any;
    if (w && r) w.pw ??= stamp(r.pin_hash); // sesi lama (sebelum pembaruan ini) mulai dijaga dari sekarang
    if (r && r.is_active && (!w || w.pw === stamp(r.pin_hash))) return keep(toActor(r))!;
    keep(null);
  }
  // Browser tidak pernah masuk otomatis ke akun lokal. Di mode server, browser yang sudah masuk ke akun server PPK
  // bekerja atas nama akun itu dengan peran operator (bukan akun lokal tanpa kata sandi, yang bisa administrator).
  if (w) {
    if (getRawSetting(db, 'ppk_db_mode') === 'server' && w.server) return { id: w.server.id, name: w.server.name, role: 'operator' };
    throw new NumberingError('LOGIN_REQUIRED', 'Masuk dengan akun Anda terlebih dahulu.');
  }
  if (!autoAllowed(db)) throw new NumberingError('LOGIN_REQUIRED', 'Masuk dengan akun Anda terlebih dahulu.');
  const last = getRawSetting(db, 'active_user_id');
  // Saat pertama kali, selalu administrator agar dialah yang membuat kata sandi pertama.
  const order = needsSetup(db) ? 'role ASC, (id = ?) DESC' : '(id = ?) DESC, role ASC';
  const rows = db.prepare(`SELECT id, name, role, pin_hash FROM app_users WHERE is_active=1 ORDER BY ${order}, name`).all(last ?? '') as any[];
  const open = rows.find((r) => !r.pin_hash);
  if (!open) throw new NumberingError('LOGIN_REQUIRED', 'Masuk sebagai pengguna terlebih dahulu (PIN diperlukan).');
  return keep(toActor(open))!;
}

export function peekActor(db: DB): Actor | null { try { return currentActor(db); } catch { return null; } }

export function login(db: DB, userId: string, pin?: string | null): Actor {
  const w = webCtx();
  if (w) { w.actor = authenticate(db, userId, pin, false); restampSelf(db); return w.actor; } // browser: kata sandi selalu wajib
  current = authenticate(db, userId, pin, autoAllowed(db));
  setSettings(db, { active_user_id: current.id });
  return current;
}
const stamp = (h: string | null) => createHash('sha256').update(h ?? '').digest('hex').slice(0, 16);
/** Setelah masuk / mengganti kata sandi sendiri: sesi browser ini tetap berlaku, sesi lain akun ini keluar. */
export function restampSelf(db: DB) {
  const w = webCtx();
  if (w?.actor) w.pw = stamp((db.prepare('SELECT pin_hash FROM app_users WHERE id=?').get(w.actor.id) as any)?.pin_hash ?? null);
}
export function logout() { const w = webCtx(); if (w) w.actor = null; else current = null; }
export function resetSessionForTests() { current = null; }

const BAD_LOGIN = 'Nama pengguna atau kata sandi salah.';
const normName = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Masuk dengan nama pengguna yang diketik (VPS: daftar nama staf tidak ditampilkan ke internet).
 * Nama tidak dikenal dan kata sandi salah dijawab sama, agar nama staf tidak bisa ditebak dari pesan galat.
 */
export function loginByName(db: DB, name: string, pin?: string | null): Actor {
  const want = normName(name);
  const ids = (db.prepare('SELECT id, name FROM app_users WHERE is_active=1').all() as Array<{ id: string; name: string }>)
    .filter((u) => normName(u.name) === want).map((u) => u.id);
  if (ids.length !== 1) { hash(pin ?? '', 'x'.repeat(32)); throw new NumberingError('FORBIDDEN', BAD_LOGIN); } // waktu jawab sama: nama tak dikenal tidak bisa ditebak dari lamanya
  try { return login(db, ids[0], pin); } catch (e) {
    if (e instanceof NumberingError && (e.code === 'NOT_FOUND' || e.message === 'Kata sandi salah.')) throw new NumberingError('FORBIDDEN', BAD_LOGIN);
    throw e;
  }
}
