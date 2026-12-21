import { randomUUID } from 'node:crypto';
import AdmZip from 'adm-zip';
import type { Actor } from '@shared/numbering';
import { cocokkanForm, formDariSheets, signersDariSheets, type BaRead, type VerifBatch, type VerifBatchItem, type VerifData, type VerifForm, type VerifSigner } from '@shared/ppk/verifForm';
import type { PpkStore } from './store';
import { PpkError, ppkAudit, requirePpk } from './access';
import { text } from './validate';
import { readBaPdf } from './verifBa';

const now = () => new Date().toISOString();
const parse = (r: { id: string; nama: string; data: string; version: number; updated_by: string; updated_at: string }): VerifBatch => ({ ...r, data: JSON.parse(r.data) as VerifData });

export async function listVerif(s: PpkStore, actor: Actor): Promise<VerifBatchItem[]> {
  await requirePpk(s, actor, 'read');
  const rows = await s.all<{ id: string; nama: string; data: string; updated_at: string }>('SELECT id, nama, data, updated_at FROM ppk_verif_batches WHERE archived_at IS NULL ORDER BY created_at DESC');
  return rows.map((r) => ({ id: r.id, nama: r.nama, forms: (JSON.parse(r.data) as VerifData).forms.length, updated_at: r.updated_at }));
}

export async function getVerif(s: PpkStore, actor: Actor, id: string): Promise<VerifBatch> {
  await requirePpk(s, actor, 'read');
  const r = await s.get<{ id: string; nama: string; data: string; version: number; updated_by: string; updated_at: string }>(
    'SELECT id, nama, data, version, updated_by, updated_at FROM ppk_verif_batches WHERE id = ? AND archived_at IS NULL', [id]);
  if (!r) throw new PpkError('NOT_FOUND', 'Form verifikasi tidak ditemukan.');
  return parse(r);
}

/** Simpan satu periode (nama + semua form). id null = periode baru. Bentrok versi ditolak agar ubahan rekan tidak tertimpa. */
export async function saveVerif(s: PpkStore, actor: Actor, id: string | null, version: number | null, nama: string, data: VerifData): Promise<VerifBatch> {
  const n = text(nama, 'Nama periode', { required: true, max: 120 });
  const json = JSON.stringify(data);
  const sid = id ?? randomUUID();
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    if (!id) {
      await t.run('INSERT INTO ppk_verif_batches (id, nama, data, created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?)', [sid, n, json, actor.name, now(), actor.name, now()]);
      await ppkAudit(t, actor, 'verif.create', 'ppk_verif_batches', sid, { nama: n, forms: data.forms.length });
      return;
    }
    const before = await t.get<{ nama: string; data: string }>('SELECT nama, data FROM ppk_verif_batches WHERE id = ? AND archived_at IS NULL', [id]);
    if (!before) throw new PpkError('NOT_FOUND', 'Form verifikasi tidak ditemukan.');
    const r = await t.run('UPDATE ppk_verif_batches SET nama = ?, data = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?', [n, json, actor.name, now(), id, version]);
    if (!r.changes) throw new PpkError('CONFLICT', 'Form verifikasi sudah diubah pengguna lain. Muat ulang lalu coba lagi.');
    await ppkAudit(t, actor, 'verif.update', 'ppk_verif_batches', id, { before: { nama: before.nama, data: JSON.parse(before.data) }, after: { nama: n, data } });
  });
  return getVerif(s, actor, sid);
}

export async function archiveVerif(s: PpkStore, actor: Actor, id: string): Promise<void> {
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    const r = await t.run('UPDATE ppk_verif_batches SET archived_at = ?, archived_by = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL', [now(), actor.name, actor.name, now(), id]);
    if (!r.changes) throw new PpkError('NOT_FOUND', 'Form verifikasi tidak ditemukan.');
    await ppkAudit(t, actor, 'verif.archive', 'ppk_verif_batches', id, {});
  });
}

/** File Excel form lama → form (+ penandatangan dari file pertama). File tidak disimpan. */
export async function importVerifExcel(s: PpkStore, actor: Actor, files: Array<{ name: string; sheets: Array<{ name: string; rows: Array<Array<string | number | null>> }> }>):
Promise<{ forms: VerifForm[]; signers: VerifSigner[] | null; errors: string[] }> {
  await requirePpk(s, actor, 'write');
  const forms: VerifForm[] = []; const errors: string[] = []; let signers: VerifSigner[] | null = null;
  for (const f of files) {
    try { forms.push(formDariSheets(f.sheets, randomUUID())); signers ??= signersDariSheets(f.sheets); } catch (e) { errors.push(`${f.name}: ${(e as Error).message}`); }
  }
  return { forms, signers, errors };
}

export interface BaResult { ba: BaRead; form_id: string | null }
/** PDF BA Verifikasi → isian per BA + form yang cocok (null = pilih sendiri). Tidak menyimpan apa pun; staf meninjau lalu menyimpan. */
export async function readVerifBa(s: PpkStore, actor: Actor, forms: VerifForm[], pdfs: Array<{ name: string; data: Buffer }>): Promise<BaResult[]> {
  await requirePpk(s, actor, 'write');
  const out: BaResult[] = [];
  for (const p of pdfs) {
    const { ba, text: t } = await readBaPdf(p.name, p.data);
    out.push({ ba, form_id: cocokkanForm(forms, ba, t)?.id ?? null });
  }
  return out;
}

const MAX_FILES = 40;
/** Satu PDF/XLSX, atau ZIP berisi beberapa (mode web hanya bisa mengunggah satu berkas sekaligus). */
export function unpack(name: string, buf: Buffer, ext: 'pdf' | 'xlsx'): Array<{ name: string; data: Buffer }> {
  if (buf.subarray(0, 2).toString('latin1') !== 'PK' || (ext === 'xlsx' && /\.xlsx$/i.test(name))) return [{ name, data: buf }];
  let entries;
  try { entries = new AdmZip(buf).getEntries(); } catch { throw new PpkError('INVALID', 'File ZIP rusak atau tidak dapat dibuka.'); }
  const picked = entries.filter((e) => !e.isDirectory && e.entryName.toLowerCase().endsWith(`.${ext}`) && !/(^|\/)(__MACOSX\/|\._|~\$)/.test(e.entryName));
  if (!picked.length) throw new PpkError('INVALID', `Tidak ada file .${ext} di dalam ZIP.`);
  if (picked.length > MAX_FILES || picked.reduce((a, e) => a + e.header.size, 0) > 200 * 1024 * 1024) throw new PpkError('INVALID', `Isi ZIP terlalu banyak (maks. ${MAX_FILES} file, 200 MB).`);
  return picked.sort((a, b) => a.entryName.localeCompare(b.entryName)).map((e) => ({ name: e.entryName.split('/').pop()!, data: e.getData() }));
}
