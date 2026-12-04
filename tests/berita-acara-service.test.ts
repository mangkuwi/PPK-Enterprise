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
import { getDocumentDocx } from '../electron/main/importer-service';
import { Zip } from '../electron/main/ooxml/zip';
import { uploadSpecimen } from '../electron/main/invitation/specimens';
import { approveBa, duplicateBa, listBa, previewBaDocx, saveBa, setBaStatus } from '../electron/main/beritaAcara/service';
import { emptyBa, type BaForm } from '../shared/beritaAcara';

function png(w = 40, h = 20): string {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) raw[y * (w * 4 + 1) + 4] = 255; // sedikit piksel tidak transparan
  const buf = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
  return `data:image/png;base64,${buf.toString('base64')}`;
}

let db: DB; let admin: Actor; let budi: Actor; let ppk: Actor;
beforeEach(async () => {
  db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); ensureDefaultMappings(db);
  const s = sqliteStore(db);
  const a = listUsers(db).find((u) => u.role === 'admin')!; admin = { id: a.id, name: a.name, role: 'admin' }; setPin(db, admin, admin.id, '12345678');
  budi = createUser(db, admin, { name: 'Budi', role: 'operator', pin: '22222222' }) as Actor; await setPpkRole(s, admin, budi.id, 'staf');
  ppk = createUser(db, admin, { name: 'Supriyadi', role: 'operator', pin: '44444444' }) as Actor; await setPpkRole(s, admin, ppk.id, 'ppk');
});
const form = (over: Partial<BaForm> = {}): BaForm => ({
  ...emptyBa({ tanggal: '2026-11-16', ppk_nama: 'Ir. Supriyadi, M.T.', ppk_jabatan: 'PPK 3' }),
  layanan: 'IP Transit', lokasi: 'Ambon', penyedia: 'PT Telkom Indonesia (Persero) Tbk', penyedia_singkat: 'Telkom', surat_pesanan: 'nomor 0302/PKS/2026',
  dasar: ['Data SLA NMS BAKTI'],
  sla: [{ bulan: '2026-10', hub: 'H73', rows: [{ link: 'IP Transit Ambon', kapasitas: '4 Gbps', harga: 770767350, slm: '99,50', tercatat: '99,4624', final: '99,46', ap: '99,46' }] }],
  ...over
});
const err = (fn: () => unknown) => { try { fn(); } catch (e) { return (e as Error).message; } return 'NO_ERROR'; };
const docText = (id: string) => Zip.read(getDocumentDocx(db, id).buf as Buffer).text('word/document.xml')!.replace(/<[^>]+>/g, '');
const baNumber = () => generateBatch(db, admin, { register_id: getRegister(db, 'BERITA_ACARA').id, number_date: '2026-11-16', quantity: 1 }).records[0];

describe('Berita Acara: simpan, nomor, persetujuan PPK, kunci Final', () => {
  it('DOCX berisi kalimat baku, tabel SLA, pembayaran rupiah penuh, dan nomor dari register Berita Acara', () => {
    const n = baNumber();
    const d = saveBa(db, budi, { form: form(), number_record_id: n.id });
    const t = docText(d.document.id);
    expect(t).toContain('BERITA ACARA VERIFIKASI');
    expect(t).toContain(`NOMOR: ${n.number_text}`);
    expect(t).toContain('Pada hari ini Senin, tanggal Enam Belas bulan November tahun Dua Ribu Dua Puluh Enam (16-11-2026)');
    expect(t).toContain('766.605.206'); // 770.767.350 × 99,46% = 766.605.206,31
    expect(t).toContain('99,4624%');
    expect(t).toContain('PT Telkom Indonesia (Persero) Tbk'); // kolom tanda tangan {penyedia}
    expect(getRecord(db, n.id).status).toBe('assigned');
    expect(d.document.title).toBe('BA Verifikasi IP Transit Telkom Oktober 2026');
    expect(err(() => saveBa(db, budi, { form: form(), number_record_id: generateBatch(db, admin, { register_id: getRegister(db, 'SURAT_KELUAR').id, number_date: '2026-11-16', quantity: 1 }).records[0].id }))).toMatch(/register Berita Acara/);
    expect(err(() => saveBa(db, budi, { form: form({ dasar: ['Surat Nomor …'] }), number_record_id: null }))).toMatch(/bertanda …/);
  });

  it('hanya PPK yang namanya di kolom PPK menyetujui; tanda tangan tersimpan masuk, nomor terbit, Final terkunci', async () => {
    const n = baNumber();
    const id = saveBa(db, budi, { form: form(), number_record_id: n.id }).document.id;
    expect(err(() => approveBa(db, ppk, id, 'tersimpan', true))).toMatch(/diajukan ke PPK/);
    setBaStatus(db, budi, id, 'review');
    expect(listBa(db, { name: 'Supriyadi', isPpk: true })[0].menunggu).toBe('ttd');
    expect(err(() => approveBa(db, budi, id, 'basah', false))).toMatch(/Hanya Pejabat PPK/);
    const other = { ...ppk, name: 'Mohamad Sobari' };
    expect(err(() => approveBa(db, other, id, 'basah', true))).toMatch(/bukan nama akun Anda/);
    expect(err(() => approveBa(db, ppk, id, 'tersimpan', true))).toMatch(/belum menyimpan gambar tanda tangan/);
    uploadSpecimen(db, ppk, 'ttd', png());
    const d = approveBa(db, ppk, id, 'tersimpan', true);
    expect(d.document.status).toBe('final');
    expect(d.signoffs).toMatchObject([{ user_id: ppk.id, kind: 'ttd' }]);
    expect(getRecord(db, n.id).status).toBe('issued');
    expect(Zip.read(getDocumentDocx(db, id).buf as Buffer).names()).toContain('word/media/sig-ttd.png');
    expect(err(() => saveBa(db, budi, { id, form: form({ lokasi: 'Timika' }), number_record_id: n.id }))).toMatch(/Final terkunci/);
    expect(err(() => setBaStatus(db, budi, id, 'draft', 'salah'))).toMatch(/Hanya administrator/);
    // Pratinjau isian yang berubah tidak membawa tanda tangan; isian sama tetap membawa.
    expect(Zip.read(previewBaDocx(db, id, form(), n.id)).names()).toContain('word/media/sig-ttd.png');
    expect(Zip.read(previewBaDocx(db, id, form({ lokasi: 'Timika' }), n.id)).names()).not.toContain('word/media/sig-ttd.png');
    // Administrator membuka kembali: persetujuan gugur, gambar hilang.
    const r = setBaStatus(db, admin, id, 'draft', 'Salah lokasi');
    expect(r.signoffs).toEqual([]);
    expect(Zip.read(getDocumentDocx(db, id).buf as Buffer).names()).not.toContain('word/media/sig-ttd.png');
    // Duplikat tanpa nomor.
    expect(duplicateBa(db, budi, id).number).toBeNull();
  });

  it('Retro: teks retro dan beberapa bulan menjadi beberapa tabel', () => {
    const f = form({ kategori: 'verifikasi_retro', ...{ dasar: ['SK KPA'] } });
    f.pembuka = emptyBa({ tanggal: '2026-08-21', kategori: 'verifikasi_retro' }).pembuka;
    f.sla = ['2026-05', '2026-06', '2026-07'].map((bulan) => ({ ...form().sla[0], bulan }));
    const id = saveBa(db, budi, { form: f, number_record_id: null }).document.id;
    const t = docText(id);
    expect(t).toContain('PERIODE MEI, JUNI, DAN JULI 2026');
    expect(t).toContain('(Telkom) (“Penyedia”)');
    expect(t.match(/Total/g)).toHaveLength(3);
    expect(t).toContain('(nomor belum dipilih)');
  });
});
