import { dialog } from 'electron';
import fs from 'node:fs';
import { z } from 'zod';
import { handle } from './handle';
import * as S from './schemas';
import { getDb } from '../main/database';
import { getMainWindow } from '../main/window';
import { currentActor } from '../main/numbering/session';
import { findSoffice, docxToPdf } from '../main/soffice';
import { getDocumentDocx } from '../main/importer-service';
import * as ba from '../main/beritaAcara/service';
import { ppkStore } from '../main/ppk/server';
import { ppkAccess } from '../main/ppk/access';
import { confirmOwnPassword } from '../main/ppk/accounts';
import { bacaExcelBa, bacaUndanganBa } from '../main/beritaAcara/baca';

const t = (n: number) => z.string().max(n);
const lines = z.array(t(3000)).max(30);
const tgl = z.number().int().min(0).max(99).optional(); // rentang yang benar diperiksa validateBa (pratinjau boleh setengah terisi)
const tiket = z.array(z.array(t(20000)).max(40)).max(1000);
const form = z.object({
  kategori: z.enum(['verifikasi_rutin', 'verifikasi_retro']),
  layanan: t(200), program: t(200), lokasi: t(500), periode: t(200), tanggal: t(10), media: t(300),
  penyedia: t(300), penyedia_singkat: t(100), surat_pesanan: t(1000),
  rujukan: z.object({ surat_nomor: t(300), surat_perihal: t(500), surat_tanggal: t(50), undangan_nomor: t(300), undangan_perihal: t(500), undangan_tanggal: t(50) }).optional(),
  judul: t(1000), pembuka: t(5000), dasar: lines, objek: lines, pembahasan: lines, hasil_pengantar: t(1000), hasil: lines,
  sla_pengantar: t(1000),
  sla: z.array(z.object({
    bulan: t(7), tgl_awal: tgl, tgl_akhir: tgl, hub: t(50), penyedia: t(100).optional(),
    rows: z.array(z.object({ link: t(300), kapasitas: t(50), harga: z.number().int().min(0).max(1e15), slm: t(12), tercatat: t(12), final: t(12), ap: t(12) })).max(100)
  })).max(24),
  penutup: lines,
  ttd: z.array(z.object({ jabatan: t(300), nama: t(200), ppk: z.boolean().optional() })).max(18),
  lampiran: z.object({
    bulan: t(7), tgl_awal: tgl, tgl_akhir: tgl, hub: t(50), gambar: z.string().max(1_500_000).regex(/^(data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+)?$/),
    gateway: z.array(z.object({ nama: t(200), kepala: z.array(t(200)).max(40), chargeable: tiket, excluded: tiket })).max(40)
  }).nullish()
});

/** Tanda tangan tersimpan hanya dari akun berkata sandi (tanpa kata sandi siapa pun di depan komputer bisa memakainya). */
async function signer(password: string) {
  const a = currentActor(getDb());
  const acc = await ppkAccess(ppkStore(getDb()), a);
  if (!acc.has_pin) throw new Error('Akun Anda belum punya kata sandi. Atur kata sandi dulu sebelum memakai tanda tangan.');
  await confirmOwnPassword(ppkStore(getDb()), a, password);
  return { a, acc };
}

export function registerBeritaAcaraHandlers() {
  const db = () => getDb();
  const actor = () => currentActor(db());
  handle('ba:list', S.empty, async () => {
    const a = actor(); const acc = await ppkAccess(ppkStore(db()), a).catch(() => null);
    return ba.listBa(db(), { name: a.name, isPpk: acc?.role === 'ppk' });
  });
  handle('ba:get', z.object({ id: S.id }), ({ id }) => ba.getBa(db(), id));
  handle('ba:save', z.object({ id: S.id.nullish(), form, number_record_id: S.id.nullable() }), (i) => ba.saveBa(db(), actor(), { id: i.id, form: i.form, number_record_id: i.number_record_id }));
  handle('ba:setStatus', z.object({ id: S.id, status: z.enum(['draft', 'review']), reason: t(1000).optional() }), (i) => ba.setBaStatus(db(), actor(), i.id, i.status, i.reason));
  handle('ba:approve', z.object({ id: S.id, mode: z.enum(['tersimpan', 'basah']), password: z.string().max(128) }), async ({ id, mode, password }) => {
    const { a, acc } = await signer(password);
    return ba.approveBa(db(), a, id, mode, acc.role === 'ppk');
  });
  handle('ba:cancel', z.object({ id: S.id, reason: t(1000) }), (i) => ba.noteBaCancellation(db(), actor(), i.id, i.reason));
  handle('ba:duplicate', z.object({ id: S.id }), ({ id }) => ba.duplicateBa(db(), actor(), id));
  // Dengan form: pratinjau isian yang sedang diketik (belum disimpan). Tanpa form: berkas tersimpan.
  handle('ba:preview', z.object({ id: S.id.nullish(), form: form.optional(), number_record_id: S.id.nullish() }), async (i) => {
    if (!findSoffice()) throw new Error('Pratinjau PDF membutuhkan LibreOffice. Instal LibreOffice, atau unduh DOCX lalu buka di Word.');
    if (i.form) return (await docxToPdf(ba.previewBaDocx(db(), i.id ?? null, i.form, i.number_record_id ?? null))).toString('base64');
    if (!i.id) throw new Error('Berita acara tidak ditemukan.');
    const d = getDocumentDocx(db(), i.id);
    if (!d.buf) throw new Error('Berita acara belum memiliki berkas Word.');
    return (await docxToPdf(d.buf)).toString('base64');
  });
  handle('ba:importExcel', S.empty, async () => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    if (fs.statSync(res.filePaths[0]).size > 10 * 1024 * 1024) throw new Error('Berkas terlalu besar (maks. 10 MB).');
    return bacaExcelBa(db(), fs.readFileSync(res.filePaths[0]));
  });
  handle('ba:readUndangan', S.empty, async () => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Surat undangan', extensions: ['pdf', 'jpg', 'jpeg', 'png'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    if (fs.statSync(res.filePaths[0]).size > 20 * 1024 * 1024) throw new Error('Berkas terlalu besar (maks. 20 MB).');
    return bacaUndanganBa(fs.readFileSync(res.filePaths[0]), /\.pdf$/i.test(res.filePaths[0]));
  });
}
