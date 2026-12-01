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
import { sidShorten, sidTest, type SidConfig } from '../main/sid';
import type { Fetch } from '../main/zoom';

// Kunci privat seperti Zoom: X-Auth-Key dienkripsi safeStorage, tidak pernah dikirim ke renderer.
// shortcut: tersimpan per komputer (database lokal), sama seperti Zoom dan WhatsApp API.
const CONF = 'sid_config'; const KEY = 'sid_key_enc';
type Conf = { enabled: boolean; auth_id: string };
const conf = (): Conf | null => { const r = getRawSetting(getDb(), CONF); return r ? (JSON.parse(r) as Conf) : null; };
const fetcher: Fetch = (u, init) => net.fetch(u, init as RequestInit);

function ready(requireEnabled: boolean): SidConfig {
  const c = conf(); const enc = getRawSetting(getDb(), KEY);
  if (!c?.auth_id || !enc) throw new Error('Akun s.id belum dihubungkan. Administrator mengisinya di Pengaturan → s.id.');
  if (requireEnabled && !c.enabled) throw new Error('Tautan pendek otomatis sedang dinonaktifkan administrator.');
  return { auth_id: c.auth_id, auth_key: safeStorage.decryptString(Buffer.from(enc, 'base64')) };
}

export function registerSidHandlers() {
  const db = () => getDb();

  handle('sid:status', S.empty, () => {
    currentActor(db());
    const c = conf();
    return { enabled: !!c?.enabled, auth_id: c?.auth_id ?? '', key_set: !!getRawSetting(db(), KEY) };
  });

  handle('sid:configure', z.object({ enabled: z.boolean(), auth_id: z.string().trim().max(200).regex(/^[A-Za-z0-9_.-]*$/, 'X-Auth-Id hanya huruf, angka, ., - atau _.'), auth_key: z.string().max(500) }), (i) => {
    const a = currentActor(db()); requireAdmin(a);
    const key = i.auth_key.replace(/\s+/g, ''); // salinan dari dasbor kadang membawa spasi/baris baru
    if (key) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Penyimpanan aman sistem operasi tidak tersedia; X-Auth-Key tidak disimpan.');
      setSettings(db(), { [KEY]: safeStorage.encryptString(key).toString('base64') });
    }
    if (i.enabled && (!i.auth_id || !getRawSetting(db(), KEY))) throw new Error('Isi X-Auth-Id dan X-Auth-Key sebelum mengaktifkan.');
    setSettings(db(), { [CONF]: JSON.stringify({ enabled: i.enabled, auth_id: i.auth_id }) });
    audit(db(), a, 'sid.config', 'settings', null, { enabled: i.enabled, auth_id: i.auth_id, key_changed: !!key });
    return true;
  });

  handle('sid:forget', S.empty, () => {
    const a = currentActor(db()); requireAdmin(a);
    deleteSetting(db(), KEY);
    const c = conf(); if (c) setSettings(db(), { [CONF]: JSON.stringify({ ...c, enabled: false }) });
    audit(db(), a, 'sid.forget', 'settings', null, {});
    return true;
  });

  handle('sid:test', S.empty, async () => { requireAdmin(currentActor(db())); return sidTest(ready(false), fetcher); });

  handle('sid:shorten', z.object({ long_url: z.string().max(2000), alias: z.string().max(100).optional() }), async (i) => {
    const a = currentActor(db());
    await denyReader(db()).catch(() => { throw new Error('Peran Pembaca hanya dapat melihat, tidak dapat membuat tautan pendek.'); });
    const r = await sidShorten(ready(true), fetcher, i);
    audit(db(), a, 'sid.shorten', 'short_link', r.short_url, { long_url: i.long_url.slice(0, 500), alias_applied: r.alias_applied });
    return r;
  });
}
