/** Surat Undangan keluar: simpan (DOCX dari template berkop), nomor dari Bank Nomor, status, kunci Final, duplikat, hapus data lama. */
import type { DB } from '../db';
import type { Actor } from '@shared/numbering';
import type { DocStatus } from '@shared/types';
import { DEFAULT_SETTINGS, layoutFromSettings } from '@shared/settings';
import { INVITATION_KEY, cleanGroups, type UndanganDetail, type UndanganSummary, outputs, parseInvitation, validateInvitation, type InvitationForm } from '@shared/invitation';
import * as repo from '../repo';
import { audit } from '../numbering/audit';
import { getRegister } from '../numbering/registers';
import { assignNumber, getRecord, recordForDocument, releaseNumber } from '../numbering/records';
import { onDocumentDeleting, onDocumentStatus } from '../numbering/integration';
import { renditionFrom } from '../importer-service';
import { Zip } from '../ooxml/zip';
import { buildInvitationDocx } from './docx';

const register = (db: DB) => getRegister(db, 'SURAT_KELUAR');
const undCategory = (db: DB) => (db.prepare("SELECT id FROM categories WHERE code='UND'").get() as { id: string } | undefined)?.id ?? null;

export function listInvitations(db: DB): UndanganSummary[] {
  const rows = db.prepare(`SELECT id, title, letter_number, doc_date, status, updated_at, form_values_json FROM documents
    WHERE form_values_json LIKE '%"${INVITATION_KEY}"%' ORDER BY updated_at DESC LIMIT 1000`).all() as Array<UndanganSummary & { form_values_json: string }>;
  return rows.flatMap(({ form_values_json, ...r }) => {
    const f = parseInvitation(JSON.parse(form_values_json));
    return f ? [{ ...r, judul: f.judul, tanggal: [...f.jadwal.map((j) => j.tanggal)].sort()[0] ?? '' }] : [];
  });
}

export function getInvitation(db: DB, id: string): UndanganDetail {
  const document = repo.getDocument(db, id);
  const form = document && parseInvitation(document.form_values);
  if (!document || !form) throw new Error('Surat undangan tidak ditemukan.');
  const rec = recordForDocument(db, id, register(db).id);
  const o = outputs(form);
  const pages = [o.konsep && 'Surat (paraf)', o.bersih && 'Surat bersih', o.lampiranI && 'Lampiran I', o.lampiranII && 'Lampiran II'].filter((x): x is string => !!x);
  return { document, form, number: rec && { id: rec.id, number_text: rec.number_text, number_date: rec.number_date, status: rec.status }, pages };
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
    if (prev?.status === 'issued' && prev.id !== i.number_record_id) throw new Error(`Nomor ${prev.number_text} sudah terbit dan tidak dapat diganti.`);
    if (i.number_record_id && getRecord(db, i.number_record_id).register_id !== reg.id) throw new Error('Nomor harus dari register Surat Keluar.');

    const f = i.form; const o = outputs(f);
    const base = {
      template_id: null, template_name: 'Surat Undangan (KOMDIGI)', category_id: undCategory(db), title: `Undangan ${f.judul.trim()}`,
      recipient: o.lampiranI ? 'Para Undangan (Daftar Terlampir)' : cleanGroups(f.penerima).map((g) => g.nama).join('; ').slice(0, 500),
      subject: `${f.perihal.trim() || 'Undangan'} ${f.judul.trim()}`, status: (cur?.status ?? 'draft') as DocStatus,
      header_text: '', footer_text: '', layout: layoutFromSettings(repo.getSettings(db) ?? DEFAULT_SETTINGS), form_values: { [INVITATION_KEY]: JSON.stringify(f) }, use_kop: false
    };
    const want = i.number_record_id ? getRecord(db, i.number_record_id) : null;
    const built = buildInvitationDocx(f, want && { number_text: want.number_text, number_date: want.number_date });
    const doc = repo.saveDocument(db, {
      ...base, id: cur?.id, content: renditionFrom(Zip.read(built.buf), false), letter_number: want?.number_text ?? '', doc_date: want?.number_date ?? '',
      note: cur ? 'Diperbarui dari formulir undangan' : 'Dibuat dari generator Surat Undangan'
    });
    // Nomor diikat setelah dokumen ada (FK); bila nomor sudah diambil orang lain, seluruh penyimpanan dibatalkan.
    if (prev && prev.id !== want?.id && prev.status === 'assigned') releaseNumber(db, actor, prev.id, 'Nomor surat undangan diganti/dikosongkan');
    const rec = want && prev?.id !== want.id ? assignNumber(db, actor, want.id, { document_id: doc.id }) : want;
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
    if (d.document.status === 'final') {
      if (actor.role !== 'admin') throw new Error('Hanya administrator yang dapat membuka kembali surat undangan Final.');
      if (!reason.trim()) throw new Error('Tuliskan alasan membuka kembali surat Final.');
      audit(db, actor, 'invitation.reopen', 'document', id, { reason: reason.trim(), to: status });
    }
    if (status !== 'draft' && !d.number) throw new Error('Pilih nomor surat dari Bank Nomor sebelum diajukan atau difinalkan.');
    repo.setDocumentStatus(db, id, status);
    onDocumentStatus(db, actor, id, status);
    audit(db, actor, 'invitation.status', 'document', id, { from: d.document.status, to: status });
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
