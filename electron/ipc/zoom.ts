import { net, safeStorage } from 'electron';
import { z } from 'zod';
import { handle } from './handle';
import * as S from './schemas';
import { getDb } from '../main/database';
import { currentActor } from '../main/numbering/session';
import { requireAdmin } from '../main/numbering/users';
import { audit } from '../main/numbering/audit';
import { denyReader } from '../main/ppk/server';
import { deleteSetting, getRawSetting, setSettings } from '../main/repo';
import { resetZoomToken, zoomCreateMeeting, zoomTest, type Fetch, type ZoomConfig } from '../main/zoom';

// Kunci privat (bukan DEFAULT_SETTINGS: tidak ikut settings:get, tidak bisa diubah lewat settings:set). Secret dienkripsi safeStorage.
// shortcut: tersimpan di database lokal komputer ini (seperti WhatsApp API); di mode server PG tiap komputer yang membuat Zoom perlu diisi, pindahkan ke server bila banyak komputer memakainya.
const CONF = 'zoom_config'; const SECRET = 'zoom_secret_enc';
type Conf = { enabled: boolean; account_id: string; client_id: string; host_email: string };
const conf = (): Conf | null => { const r = getRawSetting(getDb(), CONF); return r ? (JSON.parse(r) as Conf) : null; };
const fetcher: Fetch = (u, init) => net.fetch(u, init as RequestInit);

function ready(requireEnabled: boolean): ZoomConfig {
  const c = conf(); const enc = getRawSetting(getDb(), SECRET);
  if (!c?.account_id || !c.client_id || !c.host_email || !enc) throw new Error('Akun Zoom belum dihubungkan. Administrator mengisinya di Pengaturan → Zoom.');
  if (requireEnabled && !c.enabled) throw new Error('Pembuatan Zoom otomatis sedang dinonaktifkan administrator.');
  return { account_id: c.account_id, client_id: c.client_id, host_email: c.host_email, client_secret: safeStorage.decryptString(Buffer.from(enc, 'base64')) };
}

const idLike = (label: string) => z.string().trim().max(100).regex(/^[A-Za-z0-9_-]*$/, `${label} hanya huruf, angka, - atau _.`);

export function registerZoomHandlers() {
  const db = () => getDb();

  // Semua pengguna yang masuk boleh tahu apakah tombol "Buat Zoom" tersedia; secret tidak pernah dikembalikan.
  handle('zoom:status', S.empty, () => {
    currentActor(db());
    const c = conf();
    return { enabled: !!c?.enabled, account_id: c?.account_id ?? '', client_id: c?.client_id ?? '', host_email: c?.host_email ?? '', secret_set: !!getRawSetting(db(), SECRET) };
  });

  handle('zoom:configure', z.object({ enabled: z.boolean(), account_id: idLike('Account ID'), client_id: idLike('Client ID'),
    host_email: z.union([z.literal(''), z.string().trim().email('Email host Zoom tidak valid.').max(200)]), client_secret: z.string().max(500) }), (i) => {
    const a = currentActor(db()); requireAdmin(a);
    const secret = i.client_secret.trim();
    if (secret) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Penyimpanan aman sistem operasi tidak tersedia; Client Secret tidak disimpan.');
      setSettings(db(), { [SECRET]: safeStorage.encryptString(secret).toString('base64') });
    }
    if (i.enabled && (!i.account_id || !i.client_id || !i.host_email || !getRawSetting(db(), SECRET))) throw new Error('Isi Account ID, Client ID, Client Secret, dan email host sebelum mengaktifkan.');
    setSettings(db(), { [CONF]: JSON.stringify({ enabled: i.enabled, account_id: i.account_id, client_id: i.client_id, host_email: i.host_email }) });
    resetZoomToken();
    audit(db(), a, 'zoom.config', 'settings', null, { enabled: i.enabled, account_id: i.account_id, client_id: i.client_id, host_email: i.host_email, secret_changed: !!secret });
    return true;
  });

  handle('zoom:forget', S.empty, () => {
    const a = currentActor(db()); requireAdmin(a);
    deleteSetting(db(), SECRET); resetZoomToken();
    const c = conf(); if (c) setSettings(db(), { [CONF]: JSON.stringify({ ...c, enabled: false }) });
    audit(db(), a, 'zoom.forget', 'settings', null, {});
    return true;
  });

  // Hanya administrator: menguji kredensial tersimpan ke Zoom (tidak membuat meeting, tidak menerima alamat lain dari renderer).
  handle('zoom:test', S.empty, async () => { requireAdmin(currentActor(db())); return zoomTest(ready(false), fetcher); });

  handle('zoom:create', z.object({ topic: z.string().max(300), date: z.string().max(10), start_time: z.string().max(5), end_time: z.string().max(5).optional(), agenda: z.string().max(4000).optional() }), async (i) => {
    const a = currentActor(db()); // akun Pembaca PPK hanya melihat
    await denyReader(db()).catch(() => { throw new Error('Peran Pembaca hanya dapat melihat, tidak dapat membuat Zoom.'); });
    const m = await zoomCreateMeeting(ready(true), fetcher, i);
    audit(db(), a, 'zoom.create', 'zoom_meeting', m.id, { topic: i.topic.slice(0, 200), start_time: m.start_time, duration: m.duration, join_url: m.join_url });
    return m;
  });
}
