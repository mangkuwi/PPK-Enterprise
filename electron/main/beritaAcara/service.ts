/** Berita Acara keluar: simpan (DOCX dari template berkop), nomor dari Bank Nomor register Berita Acara, persetujuan PPK, kunci Final, duplikat.
 *  Alur sama dengan Surat Undangan (electron/main/invitation/service.ts); tanpa tabel paraf dan tanpa agenda. */
import { createHash, randomUUID } from 'node:crypto';
import type { DB } from '../db';
import type { Actor } from '@shared/numbering';
import type { DocStatus } from '@shared/types';
import { DEFAULT_SETTINGS, layoutFromSettings } from '@shared/settings';
import { nameMatches, sameForm, type SignKind, type Signoff } from '@shared/invitation';
import { BA_KEY, baTitle, hubNo, parseBa, ppkCell, validateBa, type BaDetail, type BaForm, type BaSummary } from '@shared/beritaAcara';
import * as repo from '../repo';
import { audit } from '../numbering/audit';
import { getRegister } from '../numbering/registers';
import { assignNumber, getRecord, linkDocument, recordForDocument, releaseNumber } from '../numbering/records';
import { onDocumentStatus } from '../numbering/integration';
import { renditionFrom } from '../importer-service';
import { Zip } from '../ooxml/zip';
import { parseImage } from '../image';
import { trimSign } from '../invitation/trim';
import type { SignImage } from '../invitation/docx';
import { buildBaDocx } from './docx';

const register = (db: DB) => getRegister(db, 'BERITA_ACARA');
const baCategory = (db: DB) => (db.prepare("SELECT id FROM categories WHERE code='BA'").get() as { id: string } | undefined)?.id ?? null;

/** me: pengguna yang masuk; BA "menunggu persetujuan saya" bila ia PPK dan namanya ada di kolom PPK. */
export function listBa(db: DB, me: { name: string; isPpk: boolean } | null = null): BaSummary[] {
  const rows = db.prepare(`SELECT id, letter_number, status, updated_at, form_values_json FROM documents
    WHERE form_values_json LIKE '%"${BA_KEY}"%' ORDER BY updated_at DESC LIMIT 1000`).all() as Array<Omit<BaSummary, 'judul' | 'kategori' | 'penyedia' | 'tanggal' | 'hub' | 'menunggu'> & { form_values_json: string }>;
  return rows.flatMap(({ form_values_json, ...r }) => {
    const f = parseBa(JSON.parse(form_values_json));
    if (!f) return [];
    const menunggu = me?.isPpk && r.status === 'review' && nameMatches(ppkCell(f)?.nama ?? '', me.name) ? 'ttd' as const : null;
    return [{ ...r, judul: baTitle(f), kategori: f.kategori, penyedia: f.penyedia_singkat || f.penyedia, tanggal: f.tanggal, hub: [...new Set(f.sla.map((t) => t.hub.trim()).filter(Boolean))].join(', '), menunggu }];
  });
}

export function getBa(db: DB, id: string): BaDetail {
  const document = repo.getDocument(db, id);
  const form = document && parseBa(document.form_values);
  if (!document || !form) throw new Error('Berita acara tidak ditemukan.');
  const rec = recordForDocument(db, id, register(db).id);
  const signoffs: Signoff[] = validSignoffs(db, id).map(({ user_id, user_name, kind, created_at }) => ({ user_id, user_name, kind, created_at }));
  return { document, form, number: rec && { id: rec.id, number_text: rec.number_text, number_date: rec.number_date, status: rec.status, source: rec.source }, signoffs };
}

// ---------- tanda tangan PPK (tabel document_signoffs, migrasi v18) ----------
/** Sidik isi: isian + nomor. Persetujuan hanya berlaku untuk sidik saat disetujui. */
const contentHash = (formJson: string, numberId: string | null) => createHash('sha256').update(`${formJson}|${numberId ?? ''}`).digest('hex');
function hashOf(db: DB, id: string): string {
  const r = db.prepare('SELECT form_values_json FROM documents WHERE id=?').get(id) as { form_values_json: string } | undefined;
  if (!r) throw new Error('Berita acara tidak ditemukan.');
  return contentHash(JSON.parse(r.form_values_json)[BA_KEY] as string, recordForDocument(db, id, register(db).id)?.id ?? null);
}
interface SignoffRow { id: string; user_id: string; user_name: string; kind: SignKind; specimen_id: string | null; content_sha256: string; created_at: string }
function validSignoffs(db: DB, id: string): SignoffRow[] {
  const rows = db.prepare('SELECT * FROM document_signoffs WHERE document_id=? AND voided_at IS NULL ORDER BY created_at').all(id) as SignoffRow[];
  if (!rows.length) return [];
  const h = hashOf(db, id);
  return rows.filter((r) => r.content_sha256 === h);
}
const voidSignoffs = (db: DB, id: string, reason: string, keepHash: string | null = null) =>
  db.prepare('UPDATE document_signoffs SET voided_at=?, void_reason=? WHERE document_id=? AND voided_at IS NULL AND content_sha256 IS NOT ?').run(new Date().toISOString(), reason, id, keepHash);
function ttdImage(db: DB, valid: SignoffRow[]): SignImage | null {
  const sid = valid.find((x) => x.kind === 'ttd')?.specimen_id;
  const r = sid ? db.prepare('SELECT mime, image FROM signature_specimens WHERE id=?').get(sid) as { mime: string; image: Uint8Array } | undefined : undefined;
  const img = r && parseImage(`data:${r.mime};base64,${Buffer.from(r.image).toString('base64')}`);
  return img && (img.type === 'png' || img.type === 'jpg') ? trimSign({ data: img.data, type: img.type, width: img.width, height: img.height }) : null;
}
function rebuildDocx(db: DB, id: string) {
  const d = getBa(db, id);
  const built = buildBaDocx(d.form, d.number, ttdImage(db, validSignoffs(db, id)));
  db.prepare('UPDATE documents SET docx_blob=?, docx_state=\'pristine\', validation_json=?, updated_at=? WHERE id=?').run(built.buf, JSON.stringify(built.report), new Date().toISOString(), id);
}

/** Persetujuan Pejabat PPK (nama di kolom PPK = nama akun): tanda tangan tersimpan/basah, nomor terbit, BA Final. isPpk dicek pemanggil. */
export function approveBa(db: DB, actor: Actor, id: string, mode: 'tersimpan' | 'basah', isPpk: boolean): BaDetail {
  if (!isPpk) throw new Error('Hanya Pejabat PPK yang dapat menyetujui dan menandatangani berita acara.');
  db.transaction(() => {
    const d = getBa(db, id);
    if (d.document.status !== 'review') throw new Error('Berita acara harus diajukan ke PPK (Dalam Pemeriksaan) sebelum disetujui.');
    if (!d.number) throw new Error('Berita acara belum bernomor. Pilih nomor dari Bank Nomor.');
    const nama = ppkCell(d.form)?.nama ?? '';
    if (!nameMatches(nama, actor.name)) throw new Error(`Nama di kolom PPK (${nama || 'kosong'}) bukan nama akun Anda (${actor.name}). Kembalikan berita acara agar staf memperbaikinya.`);
    const sp = mode === 'tersimpan' ? db.prepare("SELECT id FROM signature_specimens WHERE user_id=? AND kind='ttd' AND revoked_at IS NULL").get(actor.id) as { id: string } | undefined : undefined;
    if (mode === 'tersimpan' && !sp) throw new Error('Anda belum menyimpan gambar tanda tangan. Unggah di Pengaturan → Paraf & Tanda Tangan, atau pilih tanda tangan basah.');
    const h = hashOf(db, id);
    db.prepare('INSERT INTO document_signoffs (id, document_id, user_id, user_name, kind, specimen_id, content_sha256, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(randomUUID(), id, actor.id, actor.name, mode === 'tersimpan' ? 'ttd' : 'ttd_basah', sp?.id ?? null, h, new Date().toISOString());
    rebuildDocx(db, id);
    repo.setDocumentStatus(db, id, 'final');
    onDocumentStatus(db, actor, id, 'final');
    audit(db, actor, 'ba.approve', 'document', id, { mode, specimen: sp?.id ?? null, content_sha256: h, number: d.number.number_text });
  })();
  return getBa(db, id);
}

/** DOCX pratinjau dari isian yang belum disimpan. Tanda tangan hanya ikut bila isian + nomor sama persis dengan saat disetujui. */
export function previewBaDocx(db: DB, id: string | null, f: BaForm, numberId: string | null): Buffer {
  const want = numberId ? getRecord(db, numberId) : null;
  const d = id ? getBa(db, id) : null;
  const valid = d && sameForm(f, d.form) && (want?.id ?? null) === (d.number?.id ?? null) ? validSignoffs(db, d.document.id) : [];
  return buildBaDocx(f, want, ttdImage(db, valid)).buf;
}

export function saveBa(db: DB, actor: Actor, i: { id?: string | null; form: BaForm; number_record_id: string | null }): BaDetail {
  const errors = validateBa(i.form);
  if (errors.length) throw new Error(errors.join(' '));
  const reg = register(db);
  const id = db.transaction(() => {
    const cur = i.id ? repo.getDocument(db, i.id) : null;
    if (i.id && (!cur || !parseBa(cur.form_values))) throw new Error('Berita acara tidak ditemukan.');
    if (cur?.status === 'final') throw new Error('Berita acara Final terkunci. Administrator dapat membukanya kembali sebagai draf.');
    const prev = cur ? recordForDocument(db, cur.id, reg.id) : null;
    if (prev?.status === 'issued' && prev.source !== 'manual' && prev.id !== i.number_record_id) throw new Error(`Nomor ${prev.number_text} sudah terbit dan tidak dapat diganti.`);
    const want = i.number_record_id ? getRecord(db, i.number_record_id) : null;
    if (want && want.register_id !== reg.id) throw new Error('Nomor harus dari register Berita Acara.');

    const f = i.form;
    const h = contentHash(JSON.stringify(f), want?.id ?? null);
    if (cur) voidSignoffs(db, cur.id, 'Isian berita acara diubah setelah disetujui', h); // isian/nomor berubah → persetujuan lama gugur
    const built = buildBaDocx(f, want);
    const doc = repo.saveDocument(db, {
      template_id: null, template_name: 'Berita Acara (KOMDIGI/BAKTI)', category_id: baCategory(db), title: baTitle(f),
      recipient: f.penyedia.trim().slice(0, 500), subject: baTitle(f), status: (cur?.status ?? 'draft') as DocStatus,
      header_text: '', footer_text: '', layout: layoutFromSettings(repo.getSettings(db) ?? DEFAULT_SETTINGS), form_values: { [BA_KEY]: JSON.stringify(f) }, use_kop: false,
      id: cur?.id, content: renditionFrom(Zip.read(built.buf), false), letter_number: want?.number_text ?? '', doc_date: want?.number_date ?? '',
      note: cur ? 'Diperbarui dari formulir berita acara' : 'Dibuat dari generator Berita Acara'
    });
    // Nomor diikat setelah dokumen ada (FK); bila nomor sudah diambil orang lain, seluruh penyimpanan dibatalkan.
    if (prev && prev.id !== want?.id && prev.status === 'assigned') releaseNumber(db, actor, prev.id, 'Nomor berita acara diganti/dikosongkan');
    if (prev && prev.id !== want?.id && prev.status === 'issued') linkDocument(db, actor, prev.id, null);
    const manual = want && want.status === 'issued' && want.source === 'manual';
    if (manual && prev?.id !== want.id && want.document_id) throw new Error(`Nomor ${want.number_text} sudah dipakai dokumen lain.`);
    const rec = want && prev?.id !== want.id ? (manual ? (linkDocument(db, actor, want.id, doc.id), getRecord(db, want.id)) : assignNumber(db, actor, want.id, { document_id: doc.id })) : want;
    db.prepare("UPDATE documents SET source_kind='docx', docx_blob=?, docx_state='pristine', validation_json=? WHERE id=?").run(built.buf, JSON.stringify(built.report), doc.id);
    audit(db, actor, cur ? 'ba.update' : 'ba.create', 'document', doc.id, { number: rec?.number_text ?? null, kategori: f.kategori });
    return doc.id;
  })();
  return getBa(db, id);
}

export function setBaStatus(db: DB, actor: Actor, id: string, status: DocStatus, reason = ''): BaDetail {
  db.transaction(() => {
    const d = getBa(db, id);
    if (d.document.status === status) return;
    if (status === 'final') throw new Error('Berita acara menjadi Final melalui persetujuan Pejabat PPK.');
    if (d.document.status === 'final') {
      if (actor.role !== 'admin') throw new Error('Hanya administrator yang dapat membuka kembali berita acara Final.');
      if (!reason.trim()) throw new Error('Tuliskan alasan membuka kembali berita acara Final.');
      audit(db, actor, 'ba.reopen', 'document', id, { reason: reason.trim(), to: status });
    }
    if (status !== 'draft' && !d.number) throw new Error('Pilih nomor berita acara dari Bank Nomor sebelum diajukan.');
    repo.setDocumentStatus(db, id, status);
    onDocumentStatus(db, actor, id, status);
    if (status === 'draft' && d.signoffs.length) {
      voidSignoffs(db, id, `Dikembalikan ke draf oleh ${actor.name}${reason.trim() ? `: ${reason.trim()}` : ''}`);
      rebuildDocx(db, id);
    }
    audit(db, actor, 'ba.status', 'document', id, { from: d.document.status, to: status, note: reason.trim() || null });
  })();
  return getBa(db, id);
}

/** Pembatalan BA bernomor terbit: dicatat di riwayat, nomor tetap tercatat (tanpa status baru). */
export function noteBaCancellation(db: DB, actor: Actor, id: string, reason: string): BaDetail {
  if (!reason.trim()) throw new Error('Tuliskan alasan pembatalan.');
  db.transaction(() => {
    const { document: d } = getBa(db, id);
    const { id: _i, category_name: _a, category_code: _b, created_at: _c, updated_at: _u, ...rest } = d;
    repo.saveDocument(db, { ...rest, id, note: `DIBATALKAN: ${reason.trim()} (${actor.name})` });
    audit(db, actor, 'ba.cancel', 'document', id, { reason: reason.trim(), number: d.letter_number });
  })();
  return getBa(db, id);
}

/** BA terakhir dengan IP-HUB yang sama (sumber kontrak, lokasi, penyedia, harga, dan kolom tanda tangan untuk BA berikutnya). */
export function baTerakhir(db: DB, hub: string): { judul: string; form: BaForm } | null {
  const n = hubNo(hub);
  if (!n) return null;
  const rows = db.prepare('SELECT form_values_json FROM documents WHERE form_values_json LIKE ? ORDER BY created_at DESC LIMIT 200').all(`%"${BA_KEY}"%`) as Array<{ form_values_json: string }>;
  for (const r of rows) {
    const f = parseBa(JSON.parse(r.form_values_json));
    if (f?.sla.some((t) => hubNo(t.hub) === n)) return { judul: baTitle(f), form: { ...f, lampiran: null } };
  }
  return null;
}

/** Salinan tanpa nomor (nomor tidak pernah ikut tersalin). */
export const duplicateBa = (db: DB, actor: Actor, id: string) => saveBa(db, actor, { form: getBa(db, id).form, number_record_id: null });
