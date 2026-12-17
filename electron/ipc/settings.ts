import { dialog, net, safeStorage } from 'electron';
import fs from 'node:fs';
import { z } from 'zod';
import { handle } from './handle';
import * as S from './schemas';
import { getDb } from '../main/database';
import { deleteSetting, getRawSetting, getSettings, setSettings } from '../main/repo';
import { getMainWindow } from '../main/window';
import { AI_ACTIONS, AI_SYSTEM_PROMPT, checkAiOutput } from '@shared/ai-guard';
import { buildPdfAiPrompt, parsePdfAi, PDF_AI_SYSTEM } from '@shared/pdfAi';
import { requireLocalAdmin } from '../main/ppk/server';
import { BACKUP_PW_KEY } from '../main/backupKey';

const KEY = 'ai_api_key_enc';

const publicSettings = () => ({ ...getSettings(getDb()), ai_key_set: getRawSetting(getDb(), KEY) ? 'true' : 'false', backup_pw_set: getRawSetting(getDb(), BACKUP_PW_KEY) ? 'true' : 'false' });

function allowedEndpoint(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('Alamat endpoint AI tidak valid.'); }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('Endpoint AI harus HTTPS (HTTP hanya untuk localhost).');
  return u;
}

/**
 * Panggilan ke layanan AI yang dikonfigurasi pengguna (opsional). Hanya teks (dan gambar, bila diberikan) yang dikirim.
 * Gambar memakai format pesan OpenAI-compatible (image_url data URL); model harus bisa membaca gambar.
 */
export async function aiComplete(system: string, user: string, images: string[] = []): Promise<string> {
  const s = getSettings(getDb());
  if (s.ai_enabled !== 'true') throw new Error('Fitur AI belum diaktifkan di Pengaturan.');
  if (!s.ai_endpoint || !s.ai_model) throw new Error('Endpoint dan model AI belum dikonfigurasi.');
  const url = allowedEndpoint(s.ai_endpoint);
  const enc = getRawSetting(getDb(), KEY);
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (enc) headers.Authorization = `Bearer ${safeStorage.decryptString(Buffer.from(enc, 'base64'))}`;
  const res = await net.fetch(url.toString(), {
    method: 'POST', headers,
    body: JSON.stringify({ model: s.ai_model, temperature: 0.2, messages: [{ role: 'system', content: system }, { role: 'user', content: images.length
      ? [{ type: 'text', text: user }, ...images.map((url) => ({ type: 'image_url', image_url: { url } }))] : user }] }),
    signal: AbortSignal.timeout(90_000)
  }).catch((e) => { throw new Error(e?.name === 'TimeoutError' ? 'Layanan AI tidak menjawab dalam 90 detik.' : `Layanan AI tidak dapat dihubungi: ${e instanceof Error ? e.message : e}`); });
  if (!res.ok) throw new Error(`Layanan AI menjawab ${res.status}.`);
  const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
  const out = json.choices?.[0]?.message?.content?.trim();
  if (!out) throw new Error('Layanan AI tidak mengembalikan teks.');
  return out;
}

export function registerSettingsHandlers() {
  handle('settings:get', S.empty, () => publicSettings());
  handle('settings:set', S.settingsInput, async (values) => {
    // Kunci API AI dikirim ke endpoint ini, jadi hanya administrator yang boleh mengubah pengaturan AI.
    const cur = getSettings(getDb());
    if (Object.entries(values).some(([k, v]) => k.startsWith('ai_') && v !== cur[k])) await requireLocalAdmin(getDb());
    setSettings(getDb(), values); return publicSettings();
  });

  handle('settings:chooseDir', z.object({ purpose: z.enum(['export', 'backup']) }), async ({ purpose }) => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openDirectory', 'createDirectory'] });
    if (res.canceled || !res.filePaths[0]) return { canceled: true };
    const dir = res.filePaths[0];
    if (!fs.statSync(dir).isDirectory()) throw new Error('Bukan folder.');
    setSettings(getDb(), { [purpose === 'export' ? 'export_dir' : 'backup_dir']: dir });
    return { canceled: false, path: dir };
  });

  // Kunci API disimpan terenkripsi lewat safeStorage OS (DPAPI di Windows) dan tidak pernah dikirim balik ke renderer.
  handle('settings:setAiKey', z.object({ key: z.string().max(500) }), async ({ key }) => {
    await requireLocalAdmin(getDb());
    if (!key.trim()) { deleteSetting(getDb(), KEY); return publicSettings(); }
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Penyimpanan aman sistem operasi tidak tersedia; kunci API tidak disimpan.');
    setSettings(getDb(), { [KEY]: safeStorage.encryptString(key.trim()).toString('base64') });
    return publicSettings();
  });

  // Kata sandi backup: berkas backup berikutnya dienkripsi. Backup lama tetap terbaca tanpa kata sandi.
  handle('settings:setBackupPassword', z.object({ password: z.string().max(200) }), async ({ password }) => {
    await requireLocalAdmin(getDb());
    if (!password) { deleteSetting(getDb(), BACKUP_PW_KEY); return publicSettings(); }
    if (password.length < 8 || password.length > 64) throw new Error('Kata sandi backup minimal 8 karakter (maks. 64).');
    if (!safeStorage.isEncryptionAvailable()) throw new Error('Penyimpanan aman sistem operasi tidak tersedia; kata sandi backup tidak disimpan.');
    setSettings(getDb(), { [BACKUP_PW_KEY]: safeStorage.encryptString(password).toString('base64') });
    return publicSettings();
  });

  handle('ai:run', S.aiRun, async ({ action, text }) => {
    const out = await aiComplete(AI_SYSTEM_PROMPT, `${AI_ACTIONS[action]}\n\n${text}`);
    return { text: out, warnings: checkAiOutput(text, out) };
  });
  // Custom PDF: hanya teks paragraf + perintah yang dikirim; PDF tidak dikirim dan tidak disimpan.
  handle('ai:pdfEdit', S.aiPdfEdit, async ({ instruction, paragraphs }) =>
    parsePdfAi(await aiComplete(PDF_AI_SYSTEM, buildPdfAiPrompt(instruction, paragraphs)), paragraphs));
}
