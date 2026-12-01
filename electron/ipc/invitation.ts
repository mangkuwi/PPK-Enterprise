import { dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { handle } from './handle';
import * as S from './schemas';
import { defaultBackupDir, getDb } from '../main/database';
import { addBackupHistory, getSettings } from '../main/repo';
import { backupFileName, createBackup } from '../main/backup';
import { getMainWindow } from '../main/window';
import { currentActor } from '../main/numbering/session';
import { denyReader } from '../main/ppk/server';
import { findSoffice, docxToPdf } from '../main/soffice';
import { readXlsx } from '../main/numbering/xlsx';
import { getDocumentDocx } from '../main/importer-service';
import * as inv from '../main/invitation/service';
import { groupsFromRows } from '@shared/invitation';

const t = (n: number) => z.string().max(n);
const form = z.object({
  tempat_surat: t(100), klasifikasi: t(100), perihal: t(300), judul: t(500), pembuka: t(3000),
  metode: z.enum(['luring', 'daring', 'hybrid']), zona: z.enum(['WIB', 'WITA', 'WIT']), lokasi: t(1000), tautan: t(1000), tautan_pendek: t(200).optional(),
  jadwal: z.array(z.object({ tanggal: t(10), mulai: t(10), selesai: t(10), agenda: t(1000) })).max(60),
  agenda: z.array(t(1000)).max(30),
  penerima: z.array(z.object({ nama: t(500), butir: z.array(t(500)).max(300) })).max(100),
  penerima_di: z.enum(['lampiran', 'badan']), judul_daftar: t(500),
  penanda_jabatan: t(300), penanda_nama: t(200),
  paraf: z.array(z.object({ nama: t(200), jabatan: t(300) })).max(10),
  salinan_konsep: z.boolean(), salinan_bersih: z.boolean(), lampiran_jadwal: z.boolean()
});

export function registerInvitationHandlers() {
  const db = () => getDb();
  const actor = () => currentActor(db());
  handle('undangan:list', S.empty, () => inv.listInvitations(db()));
  handle('undangan:get', z.object({ id: S.id }), ({ id }) => inv.getInvitation(db(), id));
  handle('undangan:save', z.object({ id: S.id.nullish(), form, number_record_id: S.id.nullable() }), async (i) => {
    await denyReader(db());
    return inv.saveInvitation(db(), actor(), { id: i.id, form: i.form, number_record_id: i.number_record_id });
  });
  handle('undangan:setStatus', z.object({ id: S.id, status: z.enum(['draft', 'review', 'final']), reason: t(1000).optional() }), async (i) => {
    await denyReader(db());
    return inv.setInvitationStatus(db(), actor(), i.id, i.status, i.reason);
  });
  handle('undangan:cancel', z.object({ id: S.id, reason: t(1000) }), async (i) => { await denyReader(db()); return inv.noteCancellation(db(), actor(), i.id, i.reason); });
  handle('undangan:duplicate', z.object({ id: S.id }), async ({ id }) => { await denyReader(db()); return inv.duplicateInvitation(db(), actor(), id); });
  handle('undangan:clearAll', z.object({ confirm: z.literal('HAPUS', { errorMap: () => ({ message: 'Ketik HAPUS untuk konfirmasi' }) }) }), async () => {
    const a = actor();
    if (a.role !== 'admin') throw new Error('Hanya administrator yang dapat menghapus data surat undangan.');
    // Backup penuh dulu; bila backup gagal, tidak ada yang dihapus.
    const s = getSettings(db());
    const dir = s.backup_dir && fs.existsSync(s.backup_dir) ? s.backup_dir : defaultBackupDir();
    const dest = path.join(dir, backupFileName('full'));
    const { size } = await createBackup(db(), 'full', dest);
    addBackupHistory(db(), { path: dest, size_bytes: size, type: 'full', note: 'Sebelum hapus data surat undangan' });
    return { ...inv.clearInvitations(db(), a), backup: dest };
  });
  handle('undangan:preview', z.object({ id: S.id }), async ({ id }) => {
    if (!findSoffice()) throw new Error('Pratinjau PDF membutuhkan LibreOffice. Instal LibreOffice, atau unduh DOCX lalu buka di Word.');
    const d = getDocumentDocx(db(), id);
    if (!d.buf) throw new Error('Surat undangan belum memiliki berkas Word.');
    return (await docxToPdf(d.buf)).toString('base64');
  });
  handle('undangan:importExcel', S.empty, async () => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    if (fs.statSync(res.filePaths[0]).size > 10 * 1024 * 1024) throw new Error('Berkas terlalu besar (maks. 10 MB).');
    const sheet = readXlsx(fs.readFileSync(res.filePaths[0]))[0];
    if (!sheet) throw new Error('Berkas Excel tidak memiliki lembar kerja.');
    return groupsFromRows(sheet.rows.map((r) => r.map((c) => (c == null ? '' : String(c)))));
  });
}
