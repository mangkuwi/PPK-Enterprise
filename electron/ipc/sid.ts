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

// Kunci privat seperti Zoom: API key dienkripsi safeStorage, tidak pernah dikirim ke renderer.
// shortcut: tersimpan per komputer (database lokal), sama seperti Zoom dan WhatsApp API.
// API v2 (Bearer). Kunci v1 lama (sid_key_enc, X-Auth-Id/Key) tidak dipakai lagi.
const CONF = 'sid_config'; const KEY = 'sid_api_key_enc';
type Conf = { enabled: boolean };
const conf = (): Conf | null => { const r = getRawSetting(getDb(), CONF); return r ? (JSON.parse(r) as Conf) : null; };
const fetcher: Fetch = (u, init) => net.fetch(u, init as RequestInit);

function ready(requireEnabled: boolean): SidConfig {
  const c = conf(); const enc = getRawSetting(getDb(), KEY);
  if (!enc) throw new Error('Akun s.id belum dihubungkan. Administrator mengisi API key di Pengaturan → s.id.');
  if (requireEnabled && !c?.enabled) throw new Error('Tautan pendek otomatis sedang dinonaktifkan administrator.');
  return { api_key: safeStorage.decryptString(Buffer.from(enc, 'base64')) };
}

export function registerSidHandlers() {
  const db = () => getDb();

  handle('sid:status', S.empty, () => {
    currentActor(db());
    const c = conf();
    return { enabled: !!c?.enabled, key_set: !!getRawSetting(db(), KEY) };
  });

  handle('sid:configure', z.object({ enabled: z.boolean(), api_key: z.string().max(500) }), (i) => {
    const a = currentActor(db()); requireAdmin(a);
    const key = i.api_key.replace(/\s+/g, ''); // salinan dari dasbor kadang membawa spasi/baris baru
    if (key) {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Penyimpanan aman sistem operasi tidak tersedia; API key tidak disimpan.');
      setSettings(db(), { [KEY]: safeStorage.encryptString(key).toString('base64') });
    }
    if (i.enabled && !getRawSetting(db(), KEY)) throw new Error('Isi API key s.id sebelum mengaktifkan.');
    setSettings(db(), { [CONF]: JSON.stringify({ enabled: i.enabled }) });
    audit(db(), a, 'sid.config', 'settings', null, { enabled: i.enabled, key_changed: !!key });
    return true;
  });

  handle('sid:forget', S.empty, () => {
    const a = currentActor(db()); requireAdmin(a);
    deleteSetting(db(), KEY); deleteSetting(db(), 'sid_key_enc'); // juga kunci v1 lama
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
