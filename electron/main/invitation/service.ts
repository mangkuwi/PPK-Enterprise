/** Surat Undangan keluar: simpan (DOCX dari template berkop), nomor dari Bank Nomor, paraf staf + persetujuan PPK, kunci Final, duplikat, hapus data lama. */
import { createHash, randomUUID } from 'node:crypto';
import type { DB } from '../db';
import type { Actor } from '@shared/numbering';
import type { DocStatus } from '@shared/types';
import { DEFAULT_SETTINGS, layoutFromSettings } from '@shared/settings';
import { INVITATION_KEY, canSignInvitation, cleanGroups, outputs, parafRows, parseInvitation, sameForm, validateInvitation, type ApproveMode, type InvitationForm, type SignKind, type Signoff, type UndanganDetail, type UndanganSummary } from '@shared/invitation';
import * as repo from '../repo';
import { audit } from '../numbering/audit';
import { getRegister } from '../numbering/registers';
import { assignNumber, getRecord, linkDocument, recordForDocument, releaseNumber } from '../numbering/records';
import { onDocumentDeleting, onDocumentStatus } from '../numbering/integration';
import { renditionFrom } from '../importer-service';
import { drawnSpecimen } from './specimens';
import { Zip } from '../ooxml/zip';
import { buildInvitationDocx, type SignImage, type Signs } from './docx';
import { trimSign } from './trim';
import { parseImage } from '../image';

const register = (db: DB) => getRegister(db, 'SURAT_KELUAR');
const undCategory = (db: DB) => (db.prepare("SELECT id FROM categories WHERE code='UND'").get() as { id: string } | undefined)?.id ?? null;

/** me: pengguna yang sedang masuk, untuk penanda "menunggu paraf/persetujuan saya". */
export function listInvitations(db: DB, me: { id: string; isPpk: boolean } | null = null): UndanganSummary[] {
  const rows = db.prepare(`SELECT id, title, letter_number, doc_date, status, updated_at, form_values_json FROM documents
    WHERE form_values_json LIKE '%"${INVITATION_KEY}"%' ORDER BY updated_at DESC LIMIT 1000`).all() as Array<UndanganSummary & { form_values_json: string }>;
  return rows.flatMap(({ form_values_json, ...r }) => {
    const f = parseInvitation(JSON.parse(form_values_json));
    if (!f) return [];
    let menunggu: UndanganSummary['menunggu'] = null;
    let paraf_kurang: string[] = [];
    if (me && r.status === 'review') {
      const done = validSignoffs(db, r.id);
      paraf_kurang = parafRows(f).filter((p) => p.user_id && !done.some((x) => x.kind === 'paraf' && x.user_id === p.user_id)).map((p) => p.nama.trim());
      if (parafRows(f).some((p) => p.user_id === me.id) && !done.some((x) => x.kind === 'paraf' && x.user_id === me.id)) menunggu = 'paraf';
      else if (f.penanda_user_id ? f.penanda_user_id === me.id : me.isPpk) menunggu = 'ttd';
    }
    return [{ ...r, judul: f.judul, tanggal: [...f.jadwal.map((j) => j.tanggal)].sort()[0] ?? '', menunggu, paraf_kurang }];
  });
}

export function getInvitation(db: DB, id: string): UndanganDetail {
  const document = repo.getDocument(db, id);
  const form = document && parseInvitation(document.form_values);
  if (!document || !form) throw new Error('Surat undangan tidak ditemukan.');
  const rec = recordForDocument(db, id, register(db).id);
  const o = outputs(form);
  const pages = [o.konsep && 'Surat (paraf)', o.bersih && 'Surat bersih', o.lampiranI && 'Lampiran I', o.lampiranII && 'Lampiran II'].filter((x): x is string => !!x);
  // Paraf yang dibubuhkan administrator atas nama staf: pembubuhnya dicatat di log audit (tanpa kolom baru).
  const by = new Map<string, string>();
  for (const r of db.prepare("SELECT actor_name, detail_json FROM audit_log WHERE action='invitation.paraf' AND entity_id=?").all(id) as Array<{ actor_name: string; detail_json: string }>) {
    const x = JSON.parse(r.detail_json) as { signoff?: string; atas_nama?: string };
    if (x.signoff && x.atas_nama) by.set(x.signoff, r.actor_name);
  }
  const signoffs: Signoff[] = validSignoffs(db, id).map(({ id: sid, user_id, user_name, kind, created_at }) => ({ user_id, user_name, kind, created_at, ...(by.has(sid) ? { by: by.get(sid) } : {}) }));
  const paraf_ready = parafRows(form).map((p) => p.user_id).filter((u): u is string => !!u && !!activeSpecimen(db, u, 'paraf'));
  return { document, form, number: rec && { id: rec.id, number_text: rec.number_text, number_date: rec.number_date, status: rec.status, source: rec.source }, pages, signoffs, paraf_ready };
}

// ---------- paraf & tanda tangan ----------
/** Sidik isi surat: isian + nomor. Paraf/tanda tangan hanya berlaku untuk sidik saat dibubuhkan. */
const contentHash = (formJson: string, numberId: string | null) => createHash('sha256').update(`${formJson}|${numberId ?? ''}`).digest('hex');
function hashOf(db: DB, id: string): string {
  const r = db.prepare('SELECT form_values_json FROM documents WHERE id=?').get(id) as { form_values_json: string } | undefined;
  if (!r) throw new Error('Surat undangan tidak ditemukan.');
  const v = JSON.parse(r.form_values_json)[INVITATION_KEY] as string;
  return contentHash(v, recordForDocument(db, id, register(db).id)?.id ?? null);
}
interface SignoffRow { id: string; user_id: string; user_name: string; kind: SignKind; specimen_id: string | null; content_sha256: string; created_at: string }
function validSignoffs(db: DB, id: string): SignoffRow[] {
  const rows = db.prepare('SELECT * FROM document_signoffs WHERE document_id=? AND voided_at IS NULL ORDER BY created_at').all(id) as SignoffRow[];
  if (!rows.length) return [];
  const h = hashOf(db, id);
  return rows.filter((r) => r.content_sha256 === h);
}
function voidSignoffs(db: DB, id: string, reason: string, keepHash: string | null = null) {
  db.prepare('UPDATE document_signoffs SET voided_at=?, void_reason=? WHERE document_id=? AND voided_at IS NULL AND content_sha256 IS NOT ?').run(new Date().toISOString(), reason, id, keepHash);
}
const specimenImage = (db: DB, specimenId: string | null): SignImage | null => {
  const r = specimenId ? db.prepare('SELECT mime, image FROM signature_specimens WHERE id=?').get(specimenId) as { mime: string; image: Uint8Array } | undefined : undefined;
  const img = r && parseImage(`data:${r.mime};base64,${Buffer.from(r.image).toString('base64')}`);
  return img && (img.type === 'png' || img.type === 'jpg') ? trimSign({ data: img.data, type: img.type, width: img.width, height: img.height }) : null;
};
function signsFor(db: DB, f: InvitationForm, valid: SignoffRow[]): Signs {
  const paraf = parafRows(f).map((p) => { const s = p.user_id && valid.find((x) => x.kind === 'paraf' && x.user_id === p.user_id); return s ? specimenImage(db, s.specimen_id) : null; });
  return { paraf, ttd: specimenImage(db, valid.find((x) => x.kind === 'ttd')?.specimen_id ?? null) };
}
/** Bangun ulang DOCX dari isian + nomor + paraf/tanda tangan yang masih berlaku (teks tidak berubah: tanpa versi baru). */
function rebuildDocx(db: DB, id: string) {
  const d = getInvitation(db, id);
  const built = buildInvitationDocx(d.form, d.number, signsFor(db, d.form, validSignoffs(db, id)));
  db.prepare('UPDATE documents SET docx_blob=?, docx_state=\'pristine\', validation_json=?, updated_at=? WHERE id=?').run(built.buf, JSON.stringify(built.report), new Date().toISOString(), id);
}
const activeSpecimen = (db: DB, userId: string, kind: 'paraf' | 'ttd') =>
  db.prepare('SELECT id FROM signature_specimens WHERE user_id=? AND kind=? AND revoked_at IS NULL').get(userId, kind) as { id: string } | undefined;

/** Staf membubuhkan parafnya sendiri pada baris paraf yang terikat ke akunnya.
 *  forUserId: administrator/Admin PPK membubuhkan paraf tersimpan staf lain atas namanya (keputusan pemilik 2026-12-02); pembubuhnya dicatat di audit. */
export function parafInvitation(db: DB, actor: Actor, id: string, forUserId: string | null = null, canProxy = false): UndanganDetail {
  const target = forUserId ?? actor.id; const proxy = target !== actor.id;
  if (proxy && !canProxy) throw new Error('Hanya administrator atau Admin PPK yang dapat membubuhkan paraf staf lain.');
  db.transaction(() => {
    const d = getInvitation(db, id);
    if (d.document.status === 'final') throw new Error('Surat sudah Final; paraf tidak dapat ditambahkan.');
    const row = parafRows(d.form).find((p) => p.user_id === target);
    if (!row) throw new Error(proxy ? 'Staf tersebut tidak ada di tabel paraf surat ini.' : 'Nama Anda tidak ada di tabel paraf surat ini (baris paraf harus dipilih dari akun staf).');
    if (d.signoffs.some((x) => x.kind === 'paraf' && x.user_id === target)) throw new Error(proxy ? `${row.nama.trim()} sudah diparaf pada surat ini.` : 'Anda sudah membubuhkan paraf pada surat ini.');
    const sp = activeSpecimen(db, target, 'paraf');
    if (!sp) throw new Error(proxy ? `${row.nama.trim()} belum menyimpan gambar paraf. Ia perlu mengunggahnya di Paraf & Tanda Tangan dari akunnya.` : 'Anda belum menyimpan gambar paraf. Unggah di Pengaturan → Paraf & Tanda Tangan.');
    const name = proxy ? ((db.prepare('SELECT name FROM app_users WHERE id=?').get(target) as { name: string } | undefined)?.name ?? row.nama.trim()) : actor.name;
    const h = hashOf(db, id); const sid = randomUUID();
    db.prepare('INSERT INTO document_signoffs (id, document_id, user_id, user_name, kind, specimen_id, content_sha256, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(sid, id, target, name, 'paraf', sp.id, h, new Date().toISOString());
    rebuildDocx(db, id);
    audit(db, actor, 'invitation.paraf', 'document', id, { specimen: sp.id, content_sha256: h, signoff: sid, ...(proxy ? { atas_nama: target, atas_nama_name: name } : {}) });
  })();
  return getInvitation(db, id);
}

/** Persetujuan penanda tangan (Pejabat PPK, atau akun lain yang dipilih di surat): semua paraf elektronik lengkap → tanda tangan (tersimpan/basah), nomor terbit, surat Final. isPpk dicek pemanggil (peran PPK). */
export function approveInvitation(db: DB, actor: Actor, id: string, mode: ApproveMode, isPpk: boolean, drawn: { data_url: string; simpan: boolean } | null = null): UndanganDetail {
  if (mode === 'gambar' && !drawn) throw new Error('Gambar tanda tangan dulu di kotak tanda tangan.');
  db.transaction(() => {
    const d = getInvitation(db, id);
    if (d.document.status !== 'review') throw new Error('Surat harus diajukan ke PPK (Dalam Pemeriksaan) sebelum disetujui.');
    if (!d.number) throw new Error('Surat belum bernomor. Pilih nomor dari Bank Nomor.');
    const missing = parafRows(d.form).filter((p) => p.user_id && !d.signoffs.some((x) => x.kind === 'paraf' && x.user_id === p.user_id)).map((p) => p.nama.trim());
    if (missing.length) throw new Error(`Paraf belum lengkap: ${missing.join(', ')}.`);
    if (!canSignInvitation(d.form, actor, isPpk)) {
      if (d.form.penanda_user_id) throw new Error(`Surat ini ditandatangani ${d.form.penanda_nama.trim()}. Hanya akun tersebut yang dapat menyetujuinya.`);
      if (!isPpk) throw new Error('Hanya Pejabat PPK yang dapat menyetujui dan menandatangani surat.');
      throw new Error(`Nama penanda tangan di surat (${d.form.penanda_nama}) bukan nama akun Anda (${actor.name}). Kembalikan surat agar staf memperbaikinya.`);
    }
    const sp = mode === 'gambar' ? { id: drawnSpecimen(db, actor, drawn!.data_url, drawn!.simpan) } : mode === 'tersimpan' ? activeSpecimen(db, actor.id, 'ttd') : null;
    if (mode === 'tersimpan' && !sp) throw new Error('Anda belum menyimpan gambar tanda tangan. Unggah di Pengaturan → Paraf & Tanda Tangan, atau pilih tanda tangan basah.');
    const h = hashOf(db, id);
    db.prepare('INSERT INTO document_signoffs (id, document_id, user_id, user_name, kind, specimen_id, content_sha256, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(randomUUID(), id, actor.id, actor.name, mode === 'basah' ? 'ttd_basah' : 'ttd', sp?.id ?? null, h, new Date().toISOString());
    rebuildDocx(db, id);
    repo.setDocumentStatus(db, id, 'final');
    onDocumentStatus(db, actor, id, 'final');
    audit(db, actor, 'invitation.approve', 'document', id, { mode, specimen: sp?.id ?? null, content_sha256: h, number: d.number.number_text });
  })();
  return getInvitation(db, id);
}

/** DOCX pratinjau dari isian yang belum disimpan. Paraf/tanda tangan hanya ikut bila isian + nomor sama persis dengan saat dibubuhkan. */
export function previewInvitationDocx(db: DB, id: string | null, f: InvitationForm, numberId: string | null): Buffer {
  const want = numberId ? getRecord(db, numberId) : null;
  const d = id ? getInvitation(db, id) : null;
  // Dibandingkan secara isi, bukan sidik JSON: isian dari layar bisa berbeda urutan kunci dengan yang tersimpan.
  const valid = d && sameForm(f, d.form) && (want?.id ?? null) === (d.number?.id ?? null) ? validSignoffs(db, d.document.id) : [];
  return buildInvitationDocx(f, want && { number_text: want.number_text, number_date: want.number_date }, signsFor(db, f, valid)).buf;
}

/** Dokumen Final hanya dapat diubah administrator (keputusan pemilik 2026-12-01). */
export function assertEditable(db: DB, actor: Actor, id: string | null | undefined) {
  if (!id) return;
  const s = (db.prepare('SELECT status FROM documents WHERE id=?').get(id) as { status: string } | undefined)?.status;
  if (s === 'final' && actor.role !== 'admin') throw new Error('Dokumen Final terkunci. Hanya administrator yang dapat mengubahnya (buka kembali sebagai draf dengan alasan).');
}

export function saveInvitation(db: DB, actor: Actor, i: { id?: string | null; form: InvitationForm; number_record_id: string | null }): UndanganDetail {
  const errors = validateInvitation(i.form);
  if (errors.length) throw new Error(errors.join(' '));
  const reg = register(db);
  const id = db.transaction(() => {
    const cur = i.id ? repo.getDocument(db, i.id) : null;
    if (i.id && !cur) throw new Error('Surat undangan tidak ditemukan.');
    if (cur?.status === 'final') throw new Error('Surat undangan Final terkunci. Administrator dapat membukanya kembali sebagai draf.');
    const prev = cur ? recordForDocument(db, cur.id, reg.id) : null;
    if (prev?.status === 'issued' && prev.source !== 'manual' && prev.id !== i.number_record_id) throw new Error(`Nomor ${prev.number_text} sudah terbit dan tidak dapat diganti.`);
    if (i.number_record_id && getRecord(db, i.number_record_id).register_id !== reg.id) throw new Error('Nomor harus dari register Surat Keluar.');

    const f = i.form; const o = outputs(f);
    const base = {
      template_id: null, template_name: 'Surat Undangan (KOMDIGI)', category_id: undCategory(db), title: `Undangan ${f.judul.trim()}`,
      recipient: o.lampiranI ? 'Para Undangan (Daftar Terlampir)' : cleanGroups(f.penerima).map((g) => g.nama).join('; ').slice(0, 500),
      subject: `${f.perihal.trim() || 'Undangan'} ${f.judul.trim()}`, status: (cur?.status ?? 'draft') as DocStatus,
      header_text: '', footer_text: '', layout: layoutFromSettings(repo.getSettings(db) ?? DEFAULT_SETTINGS), form_values: { [INVITATION_KEY]: JSON.stringify(f) }, use_kop: false
    };
    const want = i.number_record_id ? getRecord(db, i.number_record_id) : null;
    // Isian atau nomor berubah → paraf/tanda tangan lama gugur (harus dibubuhkan ulang).
    const h = contentHash(JSON.stringify(f), want?.id ?? null);
    if (cur) voidSignoffs(db, cur.id, 'Isian surat diubah setelah diparaf', h);
    const valid = cur ? (db.prepare('SELECT * FROM document_signoffs WHERE document_id=? AND voided_at IS NULL').all(cur.id) as SignoffRow[]) : [];
    const built = buildInvitationDocx(f, want && { number_text: want.number_text, number_date: want.number_date }, signsFor(db, f, valid));
    const doc = repo.saveDocument(db, {
      ...base, id: cur?.id, content: renditionFrom(Zip.read(built.buf), false), letter_number: want?.number_text ?? '', doc_date: want?.number_date ?? '',
      note: cur ? 'Diperbarui dari formulir undangan' : 'Dibuat dari generator Surat Undangan'
    });
    // Nomor diikat setelah dokumen ada (FK); bila nomor sudah diambil orang lain, seluruh penyimpanan dibatalkan.
    if (prev && prev.id !== want?.id && prev.status === 'assigned') releaseNumber(db, actor, prev.id, 'Nomor surat undangan diganti/dikosongkan');
    if (prev && prev.id !== want?.id && prev.status === 'issued') linkDocument(db, actor, prev.id, null); // nomor Catat Nomor dilepas dari surat, tetap terbit
    // Nomor dari Catat Nomor sudah terbit: cukup ditautkan, asal belum dipakai surat lain.
    const manual = want && want.status === 'issued' && want.source === 'manual';
    if (manual && prev?.id !== want.id && want.document_id) throw new Error(`Nomor ${want.number_text} sudah dipakai surat lain.`);
    const rec = want && prev?.id !== want.id ? (manual ? (linkDocument(db, actor, want.id, doc.id), getRecord(db, want.id)) : assignNumber(db, actor, want.id, { document_id: doc.id })) : want;
    db.prepare("UPDATE documents SET source_kind='docx', docx_blob=?, docx_state='pristine', validation_json=? WHERE id=?").run(built.buf, JSON.stringify(built.report), doc.id);
    audit(db, actor, cur ? 'invitation.update' : 'invitation.create', 'document', doc.id, { number: rec?.number_text ?? null, pages: built.pages });
    return doc.id;
  })();
  return getInvitation(db, id);
}

export function setInvitationStatus(db: DB, actor: Actor, id: string, status: DocStatus, reason = ''): UndanganDetail {
  db.transaction(() => {
    const d = getInvitation(db, id);
    if (d.document.status === status) return;
    if (status === 'final') throw new Error('Surat undangan menjadi Final melalui persetujuan Pejabat PPK.');
    if (d.document.status === 'final') {
      if (actor.role !== 'admin') throw new Error('Hanya administrator yang dapat membuka kembali surat undangan Final.');
      if (!reason.trim()) throw new Error('Tuliskan alasan membuka kembali surat Final.');
      audit(db, actor, 'invitation.reopen', 'document', id, { reason: reason.trim(), to: status });
    }
    if (status !== 'draft' && !d.number) throw new Error('Pilih nomor surat dari Bank Nomor sebelum diajukan atau difinalkan.');
    repo.setDocumentStatus(db, id, status);
    onDocumentStatus(db, actor, id, status);
    if (status === 'draft' && d.signoffs.length) {
      voidSignoffs(db, id, `Dikembalikan ke draf oleh ${actor.name}${reason.trim() ? `: ${reason.trim()}` : ''}`);
      rebuildDocx(db, id);
    }
    audit(db, actor, 'invitation.status', 'document', id, { from: d.document.status, to: status, note: reason.trim() || null });
  })();
  return getInvitation(db, id);
}

/** Pembatalan surat bernomor terbit: dicatat di riwayat, nomor tetap tercatat (tanpa status baru). */
export function noteCancellation(db: DB, actor: Actor, id: string, reason: string): UndanganDetail {
  if (!reason.trim()) throw new Error('Tuliskan alasan pembatalan.');
  db.transaction(() => {
    const { document: d } = getInvitation(db, id);
    const { id: _i, category_name: _a, category_code: _b, created_at: _c, updated_at: _u, ...rest } = d;
    repo.saveDocument(db, { ...rest, id, note: `DIBATALKAN: ${reason.trim()} (${actor.name})` });
    audit(db, actor, 'invitation.cancel', 'document', id, { reason: reason.trim(), number: d.letter_number });
  })();
  return getInvitation(db, id);
}

/** Salinan tanpa nomor (nomor tidak pernah ikut tersalin). */
export function duplicateInvitation(db: DB, actor: Actor, id: string): UndanganDetail {
  const { form } = getInvitation(db, id);
  return saveInvitation(db, actor, { form, number_record_id: null });
}

/** Hapus semua surat undangan keluar (kategori UND). Nomor draf kembali Tersedia; nomor terbit tetap tercatat; log kirim WhatsApp tetap (append-only). */
export function clearInvitations(db: DB, actor: Actor): { documents: number } {
  if (actor.role !== 'admin') throw new Error('Hanya administrator yang dapat menghapus data surat undangan.');
  return db.transaction(() => {
    const ids = (db.prepare(`SELECT d.id FROM documents d JOIN categories c ON c.id=d.category_id WHERE c.code='UND'
      UNION SELECT id FROM documents WHERE form_values_json LIKE '%"${INVITATION_KEY}"%'`).all() as { id: string }[]).map((r) => r.id);
    for (const id of ids) { onDocumentDeleting(db, actor, id); repo.deleteDocument(db, id); }
    audit(db, actor, 'invitation.clear_all', 'document', null, { documents: ids.length });
    return { documents: ids.length };
  })();
}
