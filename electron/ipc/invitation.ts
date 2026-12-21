import { dialog } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { metodeBaru } from '@shared/invitation';
import { handle } from './handle';
import * as S from './schemas';
import { defaultBackupDir, getDb } from '../main/database';
import { addBackupHistory, getSettings } from '../main/repo';
import { backupFileName, createBackup } from '../main/backup';
import { backupPassword } from '../main/backupKey';
import { getMainWindow } from '../main/window';
import { currentActor } from '../main/numbering/session';
import { findSoffice, docxToPdf } from '../main/soffice';
import { readXlsx } from '../main/numbering/xlsx';
import { getDocumentDocx } from '../main/importer-service';
import * as inv from '../main/invitation/service';
import * as sig from '../main/invitation/specimens';
import { agendasFromInvitation, cancelInvitationAgendas } from '../main/invitation/agenda';
import { ppkStore } from '../main/ppk/server';
import { ppkAccess, ppkAudit } from '../main/ppk/access';
import { confirmOwnPassword } from '../main/ppk/accounts';
import { log } from '../main/logger';
import type { Actor } from '@shared/numbering';
import { groupsFromRows } from '@shared/invitation';
import { normalizeWaPhone } from '@shared/whatsapp';

const t = (n: number) => z.string().max(n);
const form = z.object({
  tempat_surat: t(100), klasifikasi: t(100), perihal: t(300), judul: t(500), pembuka: t(3000),
  metode: z.preprocess(metodeBaru, z.enum(['offline', 'online', 'hybrid'])), zona: z.enum(['WIB', 'WITA', 'WIT']), lokasi: t(1000), tautan: t(1000), tautan_pendek: t(200).optional(),
  jadwal: z.array(z.object({ tanggal: t(10), mulai: t(10), selesai: t(10), agenda: t(1000) })).max(60),
  agenda: z.array(t(1000)).max(30),
  penerima: z.array(z.object({ nama: t(500), butir: z.array(t(500)).max(300) })).max(100),
  penerima_di: z.enum(['lampiran', 'badan']), judul_daftar: t(500),
  penanda_jabatan: t(300), penanda_nama: t(200), penanda_user_id: S.id.nullish(),
  paraf: z.array(z.object({ nama: t(200), jabatan: t(300), user_id: S.id.nullish() })).max(10),
  salinan_konsep: z.boolean(), salinan_bersih: z.boolean(), lampiran_jadwal: z.boolean()
});

/** Paraf/tanda tangan hanya dari akun yang sudah berkata sandi (tanpa kata sandi siapa pun di depan komputer bisa memakainya). */
async function signer(a: Actor, password?: string) {
  const acc = await ppkAccess(ppkStore(getDb()), a);
  if (!acc.has_pin) throw new Error('Akun Anda belum punya kata sandi. Atur kata sandi dulu sebelum memakai paraf/tanda tangan.');
  if (password !== undefined) await confirmOwnPassword(ppkStore(getDb()), a, password);
  return acc;
}
/** Agenda di modul PPK (bisa server PostgreSQL): kegagalan tidak membatalkan surat, dilaporkan sebagai peringatan. */
async function agendaStep(fn: () => Promise<number>, what: string): Promise<string | null> {
  try { await fn(); return null; } catch (e) { log('error', `Agenda surat undangan: ${what}`, e); return `Surat tersimpan, tetapi agenda gagal ${what}: ${e instanceof Error ? e.message : String(e)}`; }
}

export function registerInvitationHandlers() {
  const db = () => getDb();
  const actor = () => currentActor(db());
  handle('undangan:list', S.empty, async () => {
    const a = actor(); const acc = await ppkAccess(ppkStore(db()), a).catch(() => null);
    return inv.listInvitations(db(), { id: a.id, isPpk: acc?.role === 'ppk' });
  });
  handle('undangan:paraf', z.object({ id: S.id, user_id: S.id.optional() }), async ({ id, user_id }) => {
    const a = actor(); const acc = await signer(a);
    return inv.parafInvitation(db(), a, id, user_id ?? null, a.role === 'admin' || acc.role === 'admin');
  });
  // Nomor WhatsApp Pejabat PPK disimpan dari kotak "Kirim ke PPK" agar tidak perlu diketik ulang.
  // doc_id: nomor penanda tangan non-PPK yang dipilih di surat itu (penanda tangan fleksibel).
  handle('undangan:savePpkPhone', z.object({ user_id: S.id, phone: t(30), doc_id: S.id.optional() }), async ({ user_id, phone, doc_id }) => {
    const a = actor(); const acc = await ppkAccess(ppkStore(db()), a);
    if (acc.role === 'pembaca' || !acc.role) throw new Error('Akun Anda tidak dapat mengubah nomor WhatsApp PPK.');
    const e164 = normalizeWaPhone(phone);
    if (!e164) throw new Error('Nomor WhatsApp tidak valid, mis. 0812-3456-7890.');
    const s = ppkStore(db());
    const isSigner = !!doc_id && inv.getInvitation(db(), doc_id).form.penanda_user_id === user_id;
    if (!isSigner && !(await s.get("SELECT 1 FROM ppk_user_roles WHERE user_id=? AND role='ppk'", [user_id]))) throw new Error('Akun tersebut bukan Pejabat PPK.');
    await s.run('INSERT INTO ppk_user_phones (user_id, phone, updated_by, updated_at) VALUES (?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET phone=excluded.phone, updated_by=excluded.updated_by, updated_at=excluded.updated_at',
      [user_id, e164, a.id, new Date().toISOString()]);
    await ppkAudit(s, a, 'ppk.phone.set', 'user', user_id, { phone: e164 });
    return true;
  });
  // gambar: TTD digambar dengan mouse/jari (PNG dari kanvas, batas ukuran sama dengan unggah spesimen).
  handle('undangan:approve', z.object({ id: S.id, mode: z.enum(['tersimpan', 'gambar', 'basah']), data_url: z.string().max(1_500_000).optional(), simpan: z.boolean().default(false), password: z.string().max(128) }), async ({ id, mode, data_url, simpan, password }) => {
    const a = actor(); const acc = await signer(a, password);
    const d = inv.approveInvitation(db(), a, id, mode, acc.role === 'ppk', data_url ? { data_url, simpan } : null);
    const warning = await agendaStep(() => agendasFromInvitation(ppkStore(db()), a, d), 'dibuat');
    return { ...d, warning };
  });
  // doc_id: bila surat memilih penanda tangan selain PPK, kontak yang dikembalikan adalah akun tersebut.
  handle('undangan:ppkContacts', z.object({ doc_id: S.id.optional() }).default({}), ({ doc_id }) => {
    const signer = doc_id ? inv.getInvitation(db(), doc_id).form.penanda_user_id : null;
    return signer
      ? ppkStore(db()).all<{ id: string; name: string; phone: string | null }>('SELECT u.id, u.name, p.phone FROM app_users u LEFT JOIN ppk_user_phones p ON p.user_id = u.id WHERE u.id = ? AND u.is_active = 1', [signer])
      : ppkStore(db()).all<{ id: string; name: string; phone: string | null }>(
        "SELECT u.id, u.name, p.phone FROM app_users u JOIN ppk_user_roles r ON r.user_id = u.id AND r.role = 'ppk' LEFT JOIN ppk_user_phones p ON p.user_id = u.id WHERE u.is_active = 1 ORDER BY u.name", []);
  });
  handle('tandatangan:mine', S.empty, () => sig.mySpecimens(db(), actor()));
  handle('tandatangan:upload', z.object({ kind: z.enum(['paraf', 'ttd']), data_url: z.string().max(1_500_000) }), async (i) => { const a = actor(); await signer(a); return sig.uploadSpecimen(db(), a, i.kind, i.data_url); });
  handle('tandatangan:revoke', z.object({ id: S.id, reason: t(500) }), ({ id, reason }) => { sig.revokeSpecimen(db(), actor(), id, reason); return true; });
  handle('tandatangan:all', S.empty, () => sig.allSpecimens(db(), actor()));
  // Modul Tempel TTD: PDF tidak disimpan, hanya pemakaian spesimen yang dicatat.
  handle('tandatangan:stamped', z.object({ specimen_ids: z.array(S.id).max(100), bank_ids: z.array(S.id).max(100).default([]), other_images: z.number().int().min(0).max(100), filename: t(300), pages: z.array(z.number().int().min(1)).max(100) }),
    (i) => { const a = actor(); if (!a) throw new Error('Masuk dulu.'); sig.logStamp(db(), a, i); return true; });
  const signedIn = () => { const a = actor(); if (!a) throw new Error('Masuk dulu.'); return a; };
  handle('tandatangan:bank', S.empty, () => { signedIn(); return sig.bankList(db()); });
  handle('tandatangan:bankAdd', z.object({ nama: t(200), jabatan: t(300), data_url: z.string().max(1_500_000) }), (i) => sig.bankAdd(db(), signedIn(), i));
  handle('tandatangan:bankArchive', z.object({ id: S.id, reason: t(500) }), ({ id, reason }) => { sig.bankArchive(db(), signedIn(), id, reason); return true; });
  handle('undangan:get', z.object({ id: S.id }), ({ id }) => inv.getInvitation(db(), id));
  handle('undangan:save', z.object({ id: S.id.nullish(), form, number_record_id: S.id.nullable() }), (i) => inv.saveInvitation(db(), actor(), { id: i.id, form: i.form, number_record_id: i.number_record_id }));
  handle('undangan:setStatus', z.object({ id: S.id, status: z.enum(['draft', 'review', 'final']), reason: t(1000).optional() }), async (i) => {
    const a = actor(); const was = inv.getInvitation(db(), i.id).document.status;
    const d = inv.setInvitationStatus(db(), a, i.id, i.status, i.reason);
    const warning = was === 'final' ? await agendaStep(() => cancelInvitationAgendas(ppkStore(db()), a, i.id, `Surat dibuka kembali: ${i.reason ?? ''}`), 'dibatalkan') : null;
    return { ...d, warning };
  });
  handle('undangan:cancel', z.object({ id: S.id, reason: t(1000) }), async (i) => {
    const a = actor(); const d = inv.noteCancellation(db(), a, i.id, i.reason);
    return { ...d, warning: await agendaStep(() => cancelInvitationAgendas(ppkStore(db()), a, i.id, `Surat dibatalkan: ${i.reason}`), 'dibatalkan') };
  });
  handle('undangan:duplicate', z.object({ id: S.id }), ({ id }) => inv.duplicateInvitation(db(), actor(), id));
  handle('undangan:clearAll', z.object({ confirm: z.literal('HAPUS', { errorMap: () => ({ message: 'Ketik HAPUS untuk konfirmasi' }) }) }), async () => {
    const a = actor();
    if (a.role !== 'admin') throw new Error('Hanya administrator yang dapat menghapus data surat undangan.');
    // Backup penuh dulu; bila backup gagal, tidak ada yang dihapus.
    const s = getSettings(db());
    const dir = s.backup_dir && fs.existsSync(s.backup_dir) ? s.backup_dir : defaultBackupDir();
    const dest = path.join(dir, backupFileName('full'));
    const { size } = await createBackup(db(), 'full', dest, backupPassword(db()));
    addBackupHistory(db(), { path: dest, size_bytes: size, type: 'full', note: 'Sebelum hapus data surat undangan' });
    return { ...inv.clearInvitations(db(), a), backup: dest };
  });
  // Dengan form: pratinjau isian yang sedang diketik (belum disimpan). Tanpa form: berkas tersimpan.
  handle('undangan:preview', z.object({ id: S.id.nullish(), form: form.optional(), number_record_id: S.id.nullish() }), async (i) => {
    if (!findSoffice()) throw new Error('Pratinjau PDF membutuhkan LibreOffice. Instal LibreOffice, atau unduh DOCX lalu buka di Word.');
    if (i.form) return (await docxToPdf(inv.previewInvitationDocx(db(), i.id ?? null, i.form, i.number_record_id ?? null))).toString('base64');
    if (!i.id) throw new Error('Surat undangan tidak ditemukan.');
    const d = getDocumentDocx(db(), i.id);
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
