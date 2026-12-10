import { beforeEach, describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import type { Actor } from '../shared/numbering';
import { createUser, listUsers, setPin } from '../electron/main/numbering/users';
import { ensureDefaultMappings, getRegister } from '../electron/main/numbering/registers';
import { generateBatch, getRecord } from '../electron/main/numbering/records';
import { sqliteStore } from '../electron/main/ppk/store';
import { setPpkRole } from '../electron/main/ppk/access';
import { listAgendas } from '../electron/main/ppk/agenda';
import { getDocumentDocx } from '../electron/main/importer-service';
import { Zip } from '../electron/main/ooxml/zip';
import { approveInvitation, getInvitation, listInvitations, noteCancellation, parafInvitation, previewInvitationDocx, saveInvitation, setInvitationStatus } from '../electron/main/invitation/service';
import { allSpecimens, bankAdd, bankArchive, bankList, logStamp, mySpecimens, revokeSpecimen, uploadSpecimen } from '../electron/main/invitation/specimens';
import { agendasFromInvitation, cancelInvitationAgendas } from '../electron/main/invitation/agenda';
import { emptyInvitation, icsFor, nameMatches, type InvitationForm } from '../shared/invitation';

/** PNG RGBA w×h valid (untuk spesimen uji). */
function png(w = 40, h = 20): string {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  const buf = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

let db: DB; let admin: Actor; let budi: Actor; let citra: Actor; let ppk: Actor;
beforeEach(async () => {
  db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); ensureDefaultMappings(db);
  const s = sqliteStore(db);
  const a = listUsers(db).find((u) => u.role === 'admin')!; admin = { id: a.id, name: a.name, role: 'admin' }; setPin(db, admin, admin.id, '12345678');
  budi = createUser(db, admin, { name: 'Budi', role: 'operator', pin: '22222222' }) as Actor; await setPpkRole(s, admin, budi.id, 'staf');
  citra = createUser(db, admin, { name: 'Citra', role: 'operator', pin: '33333333' }) as Actor; await setPpkRole(s, admin, citra.id, 'staf');
  ppk = createUser(db, admin, { name: 'Mohamad Sobari', role: 'operator', pin: '44444444' }) as Actor; await setPpkRole(s, admin, ppk.id, 'ppk');
});
const form = (over: Partial<InvitationForm> = {}): InvitationForm => ({
  ...emptyInvitation({ tanggal: '2026-12-09', penanda_nama: 'Ir. Mohamad Sobari, S.T.', paraf: [{ nama: 'Budi', jabatan: 'Staf PPK', user_id: budi.id }] }),
  judul: 'Monev Cikarang', lokasi: 'Cikarang', metode: 'hybrid', tautan: 'https://zoom.us/j/1',
  jadwal: [{ tanggal: '2026-12-09', mulai: '9.00', selesai: '', agenda: 'Hari 1' }, { tanggal: '2026-12-10', mulai: '10.00', selesai: '12.00', agenda: 'Hari 2' }], ...over
});
const err = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as Error).message; } return 'NO_ERROR'; };
const media = (id: string) => Zip.read(getDocumentDocx(db, id).buf as Buffer).names().filter((n) => n.startsWith('word/media/sig-'));

describe('paraf & tanda tangan elektronik', () => {
  it('spesimen: format dicek, unggah ulang menonaktifkan yang lama, tidak bisa dihapus, hanya pemilik/admin yang menonaktifkan', () => {
    expect(err(() => uploadSpecimen(db, budi, 'paraf', 'data:image/png;base64,AAAA'))).toMatch(/PNG atau JPG/);
    expect(err(() => uploadSpecimen(db, budi, 'paraf', png().replace('image/png', 'image/jpeg')))).toMatch(/PNG atau JPG/);
    const s1 = uploadSpecimen(db, budi, 'paraf', png());
    uploadSpecimen(db, budi, 'paraf', png(60, 30));
    expect(mySpecimens(db, budi)).toHaveLength(1);
    expect(mySpecimens(db, citra)).toHaveLength(0);
    expect(err(() => db.prepare('DELETE FROM signature_specimens WHERE id=?').run(s1.id))).toMatch(/tidak boleh dihapus/);
    expect(err(() => db.prepare("UPDATE signature_specimens SET image=x'00' WHERE id=?").run(mySpecimens(db, budi)[0].id))).toMatch(/dinonaktifkan sekali/);
    const cur = mySpecimens(db, budi)[0].id;
    expect(err(() => revokeSpecimen(db, citra, cur, 'iseng'))).toMatch(/pemilik atau administrator/);
    expect(err(() => allSpecimens(db, budi))).toMatch(/administrator/);
    revokeSpecimen(db, admin, cur, 'Pindah tugas');
    expect(mySpecimens(db, budi)).toHaveLength(0);
  });

  it('administrator membubuhkan paraf tersimpan staf lain atas namanya; tercatat siapa pembubuhnya', () => {
    const n = generateBatch(db, admin, { register_id: getRegister(db, 'SURAT_KELUAR').id, number_date: '2026-12-01', quantity: 1 }).records[0];
    const id = saveInvitation(db, admin, { form: form(), number_record_id: n.id }).document.id;
    setInvitationStatus(db, admin, id, 'review');
    expect(err(() => parafInvitation(db, citra, id, budi.id, false))).toMatch(/Hanya administrator/);
    expect(err(() => parafInvitation(db, admin, id, budi.id, true))).toMatch(/Budi belum menyimpan gambar paraf/);
    expect(err(() => parafInvitation(db, admin, id, citra.id, true))).toMatch(/tidak ada di tabel paraf/);
    uploadSpecimen(db, budi, 'paraf', png());
    expect(getInvitation(db, id).paraf_ready).toEqual([budi.id]);
    const d = parafInvitation(db, admin, id, budi.id, true);
    expect(d.signoffs).toMatchObject([{ user_id: budi.id, user_name: 'Budi', kind: 'paraf', by: admin.name }]);
    expect(media(id)).toEqual(['word/media/sig-p0.png']);
    expect(err(() => parafInvitation(db, budi, id))).toMatch(/sudah membubuhkan/);
  });

  it('penanda tangan fleksibel: akun lain (bukan PPK) yang dipilih menyetujui; PPK tidak lagi berhak', () => {
    const n = generateBatch(db, admin, { register_id: getRegister(db, 'SURAT_KELUAR').id, number_date: '2026-12-01', quantity: 1 }).records[0];
    const id = saveInvitation(db, budi, { form: form({ penanda_jabatan: 'Kepala Divisi', penanda_nama: 'Citra', penanda_user_id: citra.id }), number_record_id: n.id }).document.id;
    uploadSpecimen(db, budi, 'paraf', png()); uploadSpecimen(db, citra, 'ttd', png(120, 40));
    parafInvitation(db, budi, id); setInvitationStatus(db, budi, id, 'review');
    expect(listInvitations(db, { id: citra.id, isPpk: false })[0].menunggu).toBe('ttd');
    expect(listInvitations(db, { id: ppk.id, isPpk: true })[0].menunggu).toBeNull();
    expect(err(() => approveInvitation(db, ppk, id, 'tersimpan', true))).toMatch(/Hanya akun tersebut/);
    const d = approveInvitation(db, citra, id, 'tersimpan', false);
    expect(d.document.status).toBe('final');
    expect(d.signoffs.map((x) => [x.kind, x.user_name])).toEqual([['paraf', 'Budi'], ['ttd', 'Citra']]);
    expect(media(id).sort()).toEqual(['word/media/sig-p0.png', 'word/media/sig-ttd.png']);
  });

  it('paraf bisa dibubuhkan sejak draf dan tetap berlaku saat diajukan; surat Final menolak paraf', () => {
    const n = generateBatch(db, admin, { register_id: getRegister(db, 'SURAT_KELUAR').id, number_date: '2026-12-01', quantity: 1 }).records[0];
    const id = saveInvitation(db, budi, { form: form(), number_record_id: n.id }).document.id;
    uploadSpecimen(db, budi, 'paraf', png()); uploadSpecimen(db, ppk, 'ttd', png(120, 40));
    expect(parafInvitation(db, budi, id).signoffs).toHaveLength(1);
    expect(setInvitationStatus(db, budi, id, 'review').signoffs).toHaveLength(1);
    approveInvitation(db, ppk, id, 'tersimpan', true);
    expect(err(() => parafInvitation(db, admin, id, budi.id, true))).toMatch(/Final/);
  });

  it('alur: ajukan → paraf staf sendiri → PPK setujui dengan tanda tangan → final, gambar di DOCX; isian berubah = paraf gugur', async () => {
    const n = generateBatch(db, admin, { register_id: getRegister(db, 'SURAT_KELUAR').id, number_date: '2026-12-01', quantity: 1 }).records[0];
    const id = saveInvitation(db, budi, { form: form(), number_record_id: n.id }).document.id;
    uploadSpecimen(db, budi, 'paraf', png()); uploadSpecimen(db, ppk, 'ttd', png(120, 40)); uploadSpecimen(db, citra, 'paraf', png());
    setInvitationStatus(db, budi, id, 'review');
    expect(listInvitations(db, { id: budi.id, isPpk: false })[0].menunggu).toBe('paraf');
    expect(listInvitations(db, { id: ppk.id, isPpk: true })[0].menunggu).toBe('ttd');
    expect(err(() => approveInvitation(db, ppk, id, 'tersimpan', true))).toMatch(/Paraf belum lengkap: Budi/);
    expect(err(() => parafInvitation(db, citra, id))).toMatch(/tidak ada di tabel paraf/);
    parafInvitation(db, budi, id);
    expect(err(() => parafInvitation(db, budi, id))).toMatch(/sudah membubuhkan/);
    expect(media(id)).toEqual(['word/media/sig-p0.png']);
    const pv = (f: InvitationForm) => Zip.read(previewInvitationDocx(db, id, f, n.id)).names().filter((x) => x.startsWith('word/media/sig-'));
    expect(pv(getInvitation(db, id).form)).toEqual(['word/media/sig-p0.png']); // pratinjau isian sama: paraf ikut
    expect(pv({ ...getInvitation(db, id).form, judul: 'Diubah' })).toEqual([]); // isian diketik berubah: paraf tidak ikut
    expect(pv(Object.fromEntries(Object.entries(getInvitation(db, id).form).reverse()) as unknown as InvitationForm)).toEqual(['word/media/sig-p0.png']); // urutan kunci lain: tetap ikut
    expect(Zip.read(previewInvitationDocx(db, null, form({ paraf: [{ nama: 'Erwin', jabatan: 'Staf' }] }), null)).text('word/document.xml')).toContain('Erwin');
    expect(listInvitations(db, { id: budi.id, isPpk: false })[0].menunggu).toBeNull();

    // isian diubah → paraf gugur, gambar hilang, harus diparaf ulang
    saveInvitation(db, budi, { id, form: form({ judul: 'Monev Cikarang (revisi)' }), number_record_id: n.id });
    expect(getInvitation(db, id).signoffs).toEqual([]);
    expect(media(id)).toEqual([]);
    expect(db.prepare('SELECT void_reason FROM document_signoffs WHERE document_id=?').get(id)).toEqual({ void_reason: 'Isian surat diubah setelah diparaf' });
    parafInvitation(db, budi, id);

    expect(err(() => approveInvitation(db, budi, id, 'tersimpan', false))).toMatch(/Hanya Pejabat PPK/);
    expect(err(() => approveInvitation(db, citra, id, 'tersimpan', true))).toMatch(/bukan nama akun Anda/);
    const d = approveInvitation(db, ppk, id, 'tersimpan', true);
    expect(d.document.status).toBe('final');
    expect(getRecord(db, n.id).status).toBe('issued');
    expect(d.signoffs.map((x) => x.kind)).toEqual(['paraf', 'ttd']);
    const z = Zip.read(getDocumentDocx(db, id).buf as Buffer);
    expect(z.names().filter((x) => x.startsWith('word/media/sig-')).sort()).toEqual(['word/media/sig-p0.png', 'word/media/sig-ttd.png']);
    const xml = z.text('word/document.xml')!;
    expect(xml).not.toContain('§');
    expect((xml.match(/r:embed="rIdSigttd"/g) ?? []).length).toBe(2); // salinan konsep + bersih
    expect((xml.match(/r:embed="rIdSigp0"/g) ?? []).length).toBe(1); // tabel paraf hanya di salinan konsep
    const ids = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(z.text('word/_rels/document.xml.rels')).toContain('media/sig-ttd.png');
    expect(z.text('[Content_Types].xml')).toMatch(/Extension="png"/i);

    // agenda: satu per tanggal, tidak dobel; pembatalan membatalkan agenda
    const s = sqliteStore(db);
    expect(await agendasFromInvitation(s, ppk, d)).toBe(2);
    expect(await agendasFromInvitation(s, ppk, d)).toBe(0);
    const ag = await listAgendas(s, ppk, {});
    expect(ag.map((x) => [x.agenda_date, x.start_time, x.end_time, x.meeting_url, x.letter_number])).toEqual(expect.arrayContaining([
      ['2026-12-09', '09:00', '', 'https://zoom.us/j/1', n.number_text], ['2026-12-10', '10:00', '12:00', 'https://zoom.us/j/1', n.number_text]]));
    expect(ag[0].pic?.id).toBe(budi.id);
    noteCancellation(db, ppk, id, 'Ditunda');
    expect(await cancelInvitationAgendas(s, ppk, id, 'Surat dibatalkan: Ditunda')).toBe(2);
  });

  it('PPK mengembalikan: paraf gugur; tanda tangan basah tanpa gambar; nama bergelar cocok', () => {
    expect(nameMatches('Ir. Mohamad Sobari, S.T.', 'Mohamad Sobari')).toBe(true);
    expect(nameMatches('Mohamad Sobariyanto', 'Mohamad Sobari')).toBe(false);
    const n = generateBatch(db, admin, { register_id: getRegister(db, 'SURAT_KELUAR').id, number_date: '2026-12-01', quantity: 1 }).records[0];
    const id = saveInvitation(db, budi, { form: form(), number_record_id: n.id }).document.id;
    uploadSpecimen(db, budi, 'paraf', png());
    setInvitationStatus(db, budi, id, 'review'); parafInvitation(db, budi, id);
    setInvitationStatus(db, ppk, id, 'draft', 'Perbaiki tempat');
    expect(getInvitation(db, id).signoffs).toEqual([]);
    setInvitationStatus(db, budi, id, 'review'); parafInvitation(db, budi, id);
    expect(err(() => approveInvitation(db, ppk, id, 'tersimpan', true))).toMatch(/belum menyimpan gambar tanda tangan/);
    const d = approveInvitation(db, ppk, id, 'basah', true);
    expect(d.signoffs.map((x) => x.kind)).toEqual(['paraf', 'ttd_basah']);
    expect(media(id)).toEqual(['word/media/sig-p0.png']);
  });

  it('TTD gambar manual: sekali pakai (TTD tersimpan tidak berubah) atau disimpan jadi TTD tersimpan baru; daftar menyebut paraf yang kurang', () => {
    const reg = getRegister(db, 'SURAT_KELUAR').id;
    const [n1, n2] = generateBatch(db, admin, { register_id: reg, number_date: '2026-12-01', quantity: 2 }).records;
    const id1 = saveInvitation(db, budi, { form: form(), number_record_id: n1.id }).document.id;
    const id2 = saveInvitation(db, budi, { form: form({ judul: 'Rapat Dua' }), number_record_id: n2.id }).document.id;
    uploadSpecimen(db, budi, 'paraf', png());
    setInvitationStatus(db, budi, id1, 'review'); setInvitationStatus(db, budi, id2, 'review');
    const waiting = listInvitations(db, { id: ppk.id, isPpk: true }).find((x) => x.id === id1)!;
    expect(waiting).toMatchObject({ menunggu: 'ttd', paraf_kurang: ['Budi'] });
    parafInvitation(db, budi, id1); parafInvitation(db, budi, id2);
    expect(listInvitations(db, { id: ppk.id, isPpk: true }).find((x) => x.id === id1)!.paraf_kurang).toEqual([]);
    expect(err(() => approveInvitation(db, ppk, id1, 'gambar', true))).toMatch(/Gambar tanda tangan dulu/);
    expect(err(() => approveInvitation(db, ppk, id1, 'gambar', true, { data_url: 'data:text/plain;base64,AA==', simpan: false }))).toMatch(/PNG atau JPG/);
    const d1 = approveInvitation(db, ppk, id1, 'gambar', true, { data_url: png(60, 20), simpan: false });
    expect(d1.document.status).toBe('final');
    expect(d1.signoffs.map((x) => x.kind)).toEqual(['paraf', 'ttd']);
    expect(media(id1)).toContain('word/media/sig-ttd.png');
    expect(mySpecimens(db, ppk).filter((x) => x.kind === 'ttd')).toEqual([]);
    approveInvitation(db, ppk, id2, 'gambar', true, { data_url: png(80, 20), simpan: true });
    expect(mySpecimens(db, ppk).filter((x) => x.kind === 'ttd')).toHaveLength(1);
  });

  it('kalender .ics: satu acara per tanggal, zona waktu surat', () => {
    const ics = icsFor(form(), '0901/SRT');
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(2);
    expect(ics).toContain('DTSTART:20261209T020000Z'); // 09.00 WIB
    expect(ics).toContain('DTEND:20261209T030000Z'); // s.d Selesai = 1 jam
    expect(ics).toContain('DTEND:20261210T050000Z');
    expect(ics).toContain('SUMMARY:Monev Cikarang');
  });
});

describe('Tempel TTD: catatan pemakaian', () => {
  it('hanya spesimen aktif milik sendiri; pemakaian masuk audit', () => {
    const s = uploadSpecimen(db, budi, 'ttd', png());
    const i = { specimen_ids: [s.id, s.id], other_images: 1, filename: 'BA.pdf', pages: [2] };
    expect(() => logStamp(db, citra, i)).toThrow(/bukan milik Anda/);
    logStamp(db, budi, i);
    const row = db.prepare("SELECT actor_id, detail_json FROM audit_log WHERE action='signature.stamp'").get() as { actor_id: string; detail_json: string };
    expect(row.actor_id).toBe(budi.id);
    expect(JSON.parse(row.detail_json)).toMatchObject({ specimen_ids: [s.id], filename: 'BA.pdf', pages: [2] });
    revokeSpecimen(db, budi, s.id, 'ganti');
    expect(() => logStamp(db, budi, i)).toThrow(/tidak ditemukan/);
  });
});

describe('Tempel TTD: tampungan bersama (v19)', () => {
  it('hanya administrator yang menambah/mengarsipkan; semua dapat memakai; tidak bisa dihapus atau diubah', () => {
    expect(() => bankAdd(db, budi, { nama: 'Mohamad Sobari', jabatan: 'PPK', data_url: png() })).toThrow(/administrator/);
    expect(() => bankAdd(db, admin, { nama: ' ', jabatan: '', data_url: png() })).toThrow(/nama/);
    expect(() => bankAdd(db, admin, { nama: 'X', jabatan: '', data_url: 'data:image/png;base64,AAAA' })).toThrow(/PNG atau JPG/);
    const id = bankAdd(db, admin, { nama: 'Mohamad Sobari', jabatan: 'PPK', data_url: png() });
    expect(bankList(db)).toMatchObject([{ id, nama: 'Mohamad Sobari', jabatan: 'PPK' }]);
    expect(bankList(db)[0].data_url).toMatch(/^data:image\/png;base64,/);
    logStamp(db, citra, { specimen_ids: [], bank_ids: [id], other_images: 0, filename: 'BA.pdf', pages: [1] });
    expect(JSON.parse((db.prepare("SELECT detail_json FROM audit_log WHERE action='signature.stamp'").get() as { detail_json: string }).detail_json)).toMatchObject({ bank_ids: [id] });
    expect(() => db.prepare('DELETE FROM signature_bank WHERE id=?').run(id)).toThrow(/tidak boleh dihapus/);
    expect(() => db.prepare("UPDATE signature_bank SET nama='Lain' WHERE id=?").run(id)).toThrow(/diarsipkan sekali/);
    expect(() => bankArchive(db, budi, id, 'pindah')).toThrow(/administrator/);
    expect(() => bankArchive(db, admin, id, ' ')).toThrow(/alasan/);
    bankArchive(db, admin, id, 'pindah tugas');
    expect(bankList(db)).toEqual([]);
    expect(() => bankArchive(db, admin, id, 'lagi')).toThrow(/sudah diarsipkan/);
    expect(() => logStamp(db, citra, { specimen_ids: [], bank_ids: [id], other_images: 0, filename: 'BA.pdf', pages: [1] })).toThrow(/diarsipkan/);
  });
});
