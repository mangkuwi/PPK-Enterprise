import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import * as repo from '../electron/main/repo';
import type { Actor } from '../shared/numbering';
import { createUser, listUsers } from '../electron/main/numbering/users';
import { ensureDefaultMappings, getRegister } from '../electron/main/numbering/registers';
import { createManual, generateBatch, getRecord, listAvailable } from '../electron/main/numbering/records';
import { approveInvitation, assertEditable, clearInvitations, duplicateInvitation, getInvitation, listInvitations, noteCancellation, saveInvitation, setInvitationStatus } from '../electron/main/invitation/service';
import { emptyInvitation, type InvitationForm } from '../shared/invitation';

let db: DB; let admin: Actor; let op: Actor; let ppk: Actor;
beforeEach(() => {
  db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); ensureDefaultMappings(db);
  const a = listUsers(db).find((u) => u.role === 'admin')!; admin = { id: a.id, name: a.name, role: 'admin' };
  const u = createUser(db, admin, { name: 'Budi', role: 'operator' }); op = { id: u.id, name: u.name, role: 'operator' };
  const p = createUser(db, admin, { name: 'Nama PPK', role: 'operator' }); ppk = { id: p.id, name: p.name, role: 'operator' };
});
afterEach(() => db.close());

const form = (over: Partial<InvitationForm> = {}): InvitationForm => ({
  ...emptyInvitation({ tanggal: '2026-11-18', penanda_nama: 'Nama PPK', paraf: [{ nama: 'Budi', jabatan: 'Staf PPK' }] }),
  judul: 'Rapat Pembahasan Kontrak', lokasi: 'Ruang Rapat BAKTI', jadwal: [{ tanggal: '2026-11-18', mulai: '10.00', selesai: '', agenda: 'Pembahasan' }], ...over
});
const newNumber = () => generateBatch(db, admin, { register_id: getRegister(db, 'SURAT_KELUAR').id, number_date: '2026-11-16', quantity: 1 }).records[0];
const err = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as Error).message; } return 'NO_ERROR'; };

describe('layanan surat undangan', () => {
  it('draf tanpa nomor, lalu nomor dipilih, diganti (nomor lama kembali Tersedia), final menerbitkan nomor dan mengunci', () => {
    const d0 = saveInvitation(db, op, { form: form(), number_record_id: null });
    expect(d0.number).toBeNull();
    expect(d0.document.category_code).toBe('UND');
    expect(d0.pages).toEqual(['Surat (paraf)', 'Surat bersih', 'Lampiran I']);
    expect(err(() => setInvitationStatus(db, op, d0.document.id, 'review'))).toMatch(/Pilih nomor/);
    expect(err(() => setInvitationStatus(db, op, d0.document.id, 'final'))).toMatch(/persetujuan Pejabat PPK/);

    const n1 = newNumber(); const n2 = newNumber();
    const d1 = saveInvitation(db, op, { id: d0.document.id, form: form(), number_record_id: n1.id });
    expect(d1.document.letter_number).toBe(n1.number_text);
    expect(JSON.stringify(d1.document.content)).toContain(n1.number_text);
    expect(getRecord(db, n1.id).status).toBe('assigned');

    saveInvitation(db, op, { id: d0.document.id, form: form({ judul: 'Rapat Lanjutan' }), number_record_id: n2.id });
    expect(getRecord(db, n1.id).status).toBe('available');
    expect(getRecord(db, n2.id).status).toBe('assigned');

    setInvitationStatus(db, op, d0.document.id, 'review');
    expect(err(() => approveInvitation(db, op, d0.document.id, 'basah', false))).toMatch(/Hanya Pejabat PPK/);
    const f = approveInvitation(db, ppk, d0.document.id, 'basah', true);
    expect(f.number!.status).toBe('issued');
    expect(err(() => saveInvitation(db, op, { id: d0.document.id, form: form(), number_record_id: n2.id }))).toMatch(/terkunci/);
    expect(err(() => assertEditable(db, op, d0.document.id))).toMatch(/administrator/);
    expect(err(() => setInvitationStatus(db, op, d0.document.id, 'draft', 'salah'))).toMatch(/administrator/);
    expect(err(() => setInvitationStatus(db, admin, d0.document.id, 'draft'))).toMatch(/alasan/);
    const r = setInvitationStatus(db, admin, d0.document.id, 'draft', 'Salah tanggal');
    expect(r.document.status).toBe('draft');
    expect(err(() => saveInvitation(db, op, { id: d0.document.id, form: form(), number_record_id: n1.id }))).toMatch(/sudah terbit/);

    noteCancellation(db, op, d0.document.id, 'Rapat ditunda');
    expect(repo.listVersions(db, d0.document.id)[0].note).toMatch(/DIBATALKAN: Rapat ditunda/);
  });

  it('nomor dari Catat Nomor (terbit, belum dipakai) bisa dipilih, ditautkan, dan dilepas saat diganti', () => {
    const reg = getRegister(db, 'SURAT_KELUAR').id;
    const m = createManual(db, admin, { register_id: reg, number_date: '2026-11-16', subject: 'Undangan' });
    expect(listAvailable(db, { register_id: reg }).map((r) => r.id)).not.toContain(m.id);
    expect(listAvailable(db, { register_id: reg, include_manual: true }).map((r) => r.id)).toContain(m.id);
    const d = saveInvitation(db, op, { form: form(), number_record_id: m.id });
    expect(d.number?.id).toBe(m.id); expect(d.document.letter_number).toBe(m.number_text);
    expect(getRecord(db, m.id)).toMatchObject({ status: 'issued', document_id: d.document.id });
    expect(listAvailable(db, { register_id: reg, include_manual: true }).map((r) => r.id)).not.toContain(m.id);
    expect(err(() => saveInvitation(db, op, { form: form(), number_record_id: m.id }))).toMatch(/sudah dipakai surat lain/);
    const n = newNumber();
    saveInvitation(db, op, { id: d.document.id, form: form(), number_record_id: n.id });
    expect(getRecord(db, m.id)).toMatchObject({ status: 'issued', document_id: null });
    expect(getRecord(db, n.id).status).toBe('assigned');
  });
  it('nomor yang sudah dipakai dokumen lain ditolak tanpa menyimpan apa pun', () => {
    const n = newNumber();
    saveInvitation(db, op, { form: form(), number_record_id: n.id });
    expect(err(() => saveInvitation(db, op, { form: form({ judul: 'Lain' }), number_record_id: n.id }))).toMatch(/tidak tersedia/);
    expect(listInvitations(db)).toHaveLength(1);
  });

  it('duplikat tanpa nomor; hapus data undangan hanya administrator, nomor draf kembali Tersedia, nomor terbit tetap', () => {
    const a = newNumber(); const b = newNumber();
    const d1 = saveInvitation(db, op, { form: form(), number_record_id: a.id });
    setInvitationStatus(db, op, d1.document.id, 'review'); approveInvitation(db, ppk, d1.document.id, 'basah', true);
    const d2 = saveInvitation(db, op, { form: form({ judul: 'Dua' }), number_record_id: b.id });
    const copy = duplicateInvitation(db, op, d2.document.id);
    expect(copy.number).toBeNull();
    expect(getInvitation(db, copy.document.id).form.judul).toBe('Dua');
    const other = repo.saveDocument(db, { template_id: null, template_name: '', category_id: null, title: 'Nota lain', letter_number: '', recipient: '', subject: '', doc_date: '', status: 'draft', content: { type: 'doc', content: [] }, header_text: '', footer_text: '', layout: repo.getDocument(db, d1.document.id)!.layout, form_values: {}, use_kop: false });

    expect(err(() => clearInvitations(db, op))).toMatch(/administrator/);
    expect(clearInvitations(db, admin).documents).toBe(3);
    expect(listInvitations(db)).toHaveLength(0);
    expect(repo.getDocument(db, other.id)).not.toBeNull();
    expect(getRecord(db, a.id).status).toBe('issued');
    expect(getRecord(db, b.id).status).toBe('available');
  });
});
