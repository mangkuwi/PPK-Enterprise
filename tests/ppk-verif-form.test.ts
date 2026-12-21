import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { createUser, setPin } from '../electron/main/numbering/users';
import { sqliteStore, type PpkStore } from '../electron/main/ppk/store';
import { setPpkRole } from '../electron/main/ppk/access';
import { archiveVerif, getVerif, listVerif, saveVerif } from '../electron/main/ppk/verifForm';
import { readPnm } from '../electron/main/ppk/verifBa';
import {
  cekTabelBa, cocokkanForm, emptyData, formDariSheets, hariTanggal, horizontalLines, parseBaText, parsePersen, signersDariSheets, slaTeks, terapkanBa, verifFileName,
  verifFormHtml, verticalLines, type BaRead, type VerifForm
} from '@shared/ppk/verifForm';
import type { Actor } from '@shared/numbering';

const form = (over: Partial<VerifForm> = {}): VerifForm => ({
  id: 'f1', judul: 'PEKERJAAN IP TRANSIT H58', pekerjaan: 'IP Transit', penyedia: 'PT Ekamas Mora Republik,Tbk', periode: 'November 2026', nomor_surat: '1674/ENT', tanggal_surat: '2026-12-04', ba_nomor: '',
  rows: [{ wilayah: 'IP Transit Cikarang', kapasitas: '24', sla: '100.0000%', harga: 1 }, { wilayah: 'Metro-E Batam', kapasitas: '12,5', sla: '', harga: null }, { wilayah: 'Metro-E Pontianak', kapasitas: '11,5', sla: '', harga: null }],
  ...over
});
const BA_TEXT = `BERITA ACARA VERIFIKASI LAYANAN IP TRANSIT UNTUK MENDUKUNG SATRIA 1 PERIODE 1-10 DESEMBER 2026 NOMOR: T-1802/BA/BAKTI.31.3/TRANSIT/12/2026
Laporan Pekerjaan Periode 1-10 Desember 2026 oleh PT Ekamas Mora Republik Tbk (MoraRep) (“Penyedia”).
● Surat MoraRep dengan Nomor 1739/ENT-GBO/BAKTI/XII/2026 Perihal Permohonan Verifikasi Prestasi Pekerjaan H58 Cikarang, Batam, dan Pontianak periode 1-10 Desember tanggal 16 Desember 2026.`;
const ba = (over: Partial<BaRead> = {}): BaRead => ({
  ...parseBaText(BA_TEXT, 'MoraRep - 2026-12-1802 BA Verifikasi IP Transit H58 Retroaktif 1-10 Desember.pdf'), total: 807_813_870, warnings: [],
  rows: [
    { link: 'IP Transit Cikarang', tercatat: '100.0000%', final: '99,97%', harga: 366_459_677 },
    { link: 'Metro-E Cikarang - Batam', tercatat: '99.9653%', final: '99,97%', harga: 192_798_386 },
    { link: 'Metro-E Cikarang - Pontianak', tercatat: '99.9653%', final: '99,97%', harga: 248_555_807 }
  ], ...over
});

describe('BA Verifikasi', () => {
  it('teks BA → nomor BA, periode, surat penyedia, kode HUB (juga nomor Telkom bersepasi)', () => {
    expect(parseBaText(BA_TEXT, 'x H58.pdf')).toEqual({ file: 'x H58.pdf', nomor_ba: 'T-1802/BA/BAKTI.31.3/TRANSIT/12/2026', periode: '1-10 Desember 2026', penyedia_teks: 'PT Ekamas Mora Republik Tbk',
      hub: 'H58', nomor_surat: '1739/ENT-GBO/BAKTI/XII/2026', tanggal_surat: '2026-12-16' });
    const t = parseBaText('PERIODE 1-15 DESEMBER 2026 Surat Telkom dengan Nomor Tel.413/UM 000/DGS- A0400000/2026perihal Permohonan Verifikasi IP Transit HUB 73 tanggal 04 Desember 2026', 'BDI_-_2026-11-1602_BA_Verifikasi_OM_H9_x.pdf');
    expect(t).toMatchObject({ periode: '1-15 Desember 2026', nomor_surat: 'Tel.413/UM 000/DGS-A0400000/2026', tanggal_surat: '2026-12-04', hub: 'H9' });
  });
  it('persen dan cek tabel: salah baca OCR ditandai, jumlah dicocokkan dengan Total (toleransi Rp1/baris)', () => {
    expect([parsePersen('99.9653%'), parsePersen('99,97%'), parsePersen('100.0000x'), parsePersen('abc')]).toEqual([99.9653, 99.97, 100, null]);
    expect([slaTeks(1), slaTeks(0.999653), slaTeks('99,97%'), slaTeks('99.9421.%')]).toEqual(['100.0000%', '99.9653%', '99,97%', '99.9421%']);
    expect(cekTabelBa(ba().rows, 807_813_870)).toEqual([]);
    expect(cekTabelBa(ba().rows, 807_813_880)[0]).toMatch(/berbeda dengan Total/);
    expect(cekTabelBa([{ link: 'Timika', tercatat: '00.00%', final: '100%', harga: 5 }], 5)[0]).toMatch(/Tercatat Timika tidak terbaca/);
  });
  it('cocokkan BA ke form (HUB + penyedia; nama beda → baris) lalu isi SLA, harga, surat, periode', () => {
    const telkom = form({ id: 'f2', penyedia: 'PT Telekomunikasi Indonesia,Tbk', rows: [{ wilayah: 'IP Transit Jayapura', kapasitas: '9', sla: '', harga: null }], judul: 'PEKERJAAN IP TRANSIT H9' });
    const bdi = form({ id: 'f3', penyedia: 'PT Bis Data Indonesia', rows: [{ wilayah: 'Jayapura', kapasitas: '9', sla: '', harga: null }], judul: 'OPERATIONAL AND MAINTENANCE IP HUB 9' });
    const forms = [form(), telkom, bdi];
    expect(cocokkanForm(forms, ba(), BA_TEXT)?.id).toBe('f1');
    const tba = ba({ hub: 'H9', penyedia_teks: 'PT Telkom Indonesia', rows: [{ link: 'IP Transit Jayapura', tercatat: '100.0000%', final: '100.00%', harga: 848_939_995 }] });
    expect(cocokkanForm(forms, tba, 'oleh PT Telkom Indonesia')?.id).toBe('f2');
    expect(cocokkanForm(forms, ba({ hub: 'H9', penyedia_teks: 'BDI', rows: [{ link: 'Jayapura', tercatat: '1', final: '1', harga: 1 }] }), 'PT Bis Data Indonesia')?.id).toBe('f3');
    const { form: f, belum } = terapkanBa(form(), ba(), 'tercatat');
    expect(belum).toEqual([]);
    expect(f).toMatchObject({ periode: '1-10 Desember 2026', nomor_surat: '1739/ENT-GBO/BAKTI/XII/2026', tanggal_surat: '2026-12-16', ba_nomor: 'T-1802/BA/BAKTI.31.3/TRANSIT/12/2026' });
    expect(f.rows.map((r) => [r.sla, r.harga])).toEqual([['100.0000%', 366_459_677], ['99.9653%', 192_798_386], ['99.9653%', 248_555_807]]);
    expect(terapkanBa(form(), ba(), 'final').form.rows[0].sla).toBe('99,97%');
  });
  it('garis tabel dari gambar: 3 kolom × 2 baris', () => {
    const w = 300; const h = 120; const g = new Uint8Array(w * h).fill(255);
    for (const x of [10, 100, 200, 290]) for (let y = 10; y <= 110; y++) g[y * w + x] = 0;
    for (const y of [10, 60, 110]) for (let x = 10; x <= 290; x++) g[y * w + x] = 0;
    for (let y = 30; y < 40; y++) g[y * w + 50] = 0; // tangkai huruf pendek bukan garis
    expect(verticalLines(g, w, h)).toEqual([10, 100, 200, 290]);
    expect(horizontalLines(g, w, h, 203, 288)).toEqual([10, 60, 110]);
    const ppm = Buffer.concat([Buffer.from('P6\n# c\n2 1\n255\n'), Buffer.from([255, 255, 255, 0, 0, 0])]);
    expect(readPnm(ppm)).toEqual({ w: 2, h: 1, g: new Uint8Array([255, 0]) });
  });
});

describe('Form dari Excel lama dan cetak', () => {
  const sheets = [
    { name: 'FORM VERIF', rows: [[], ['BADAN AKSESIBILITAS TELEKOMUNIKASI DAN INFORMASI'], ['FORM REVIU SURAT PERMOHONAN VERIFIKASI'], ['PEKERJAAN IP TRANSIT H58'], ['Periode November 2026'],
      ['Pada hari ini, Rabu tanggal 16 Desember 2026, telah dilakukan reviu terhadap surat permohonan verifikasi layanan pekerjaan IP Transit  Periode November 2026, dengan rincian terlampir.'], [],
      ['Nama Penyedia', 'Wilayah', 'Nomor Surat', 'Tanggal Surat'], ['PT Ekamas Mora \nRepublik,Tbk', 'IP Transit Cikarang', '1674/ENT', '04 Desember 2026', 24, 1], [null, 'Metro-E Batam', '1674/ENT', '04 Desember 2026', 12.5, 0.999421],
      ['Atas reviu ...'], [], ['Pemeriksa', null, 'Project Manager', null, 'Kepala Divisi'], [], ['Andi', null, 'Budi', null, 'Citra'], ['NIP : 1', null, 'NIK : 2', null, 'NIP : 3']] },
    { name: 'FROM PERSETUJUAN', rows: [['BADAN'], ['FORM PERSETUJUAN'], ['PEKERJAAN IP TRANSIT H58'], ['Periode November 2026'], [], [], ['Nama Penyedia'], ['PT Ekamas', 'IP Transit Cikarang', 'x', 'x', 24, 1136025000], [null, 'Metro-E Batam', 'x', 'x', 12.5, 597674998]] }
  ];
  it('impor form + penandatangan', () => {
    const f = formDariSheets(sheets, 'a');
    expect(f).toMatchObject({ judul: 'PEKERJAAN IP TRANSIT H58', pekerjaan: 'IP Transit', penyedia: 'PT Ekamas Mora Republik,Tbk', periode: 'November 2026', nomor_surat: '1674/ENT', tanggal_surat: '2026-12-04' });
    expect(f.rows).toEqual([{ wilayah: 'IP Transit Cikarang', kapasitas: '24', sla: '100.0000%', harga: 1136025000 }, { wilayah: 'Metro-E Batam', kapasitas: '12,5', sla: '99.9421%', harga: 597674998 }]);
    expect(signersDariSheets(sheets)).toEqual([{ jabatan: 'Pemeriksa', nama: 'Andi', nomor: 'NIP : 1' }, { jabatan: 'Project Manager', nama: 'Budi', nomor: 'NIK : 2' }, { jabatan: 'Kepala Divisi', nama: 'Citra', nomor: 'NIP : 3' }]);
    expect(() => formDariSheets([{ name: 'Sheet1', rows: [] }], 'b')).toThrow(/FORM VERIF/);
  });
  it('HTML: dua halaman, tanggal penerimaan/persetujuan terpisah, rupiah penuh, TTD hanya di kolom yang dipilih', () => {
    const d = { ...emptyData(), tanggal_penerimaan: '2026-12-18', tanggal_persetujuan: '2026-12-21', forms: [form({ periode: '1-10 Desember 2026' })] };
    expect(hariTanggal('2026-12-18')).toBe('Jumat tanggal 18 Desember 2026');
    const html = verifFormHtml(d.forms[0], d, ['data:image/png;base64,AAAA', null, null]);
    expect(html.match(/class="page"/g)).toHaveLength(2);
    expect(html).toContain('Pada hari ini, Jumat tanggal 18 Desember 2026');
    expect(html).toContain('Pada hari ini, Senin tanggal 21 Desember 2026');
    expect(html).toContain('Lampiran SLA Availability 1-10 Desember</th>');
    expect(html).toContain('Harga 1-10 Desember</th>');
    expect(html.match(/<img /g)).toHaveLength(2);
    expect(html).not.toContain('<script');
    expect(verifFormHtml(form({ penyedia: '<b>x</b>' }), d)).toContain('&lt;b&gt;x&lt;/b&gt;');
    expect(verifFileName(d.forms[0])).toBe('Form_Verifikasi_PEKERJAAN_IP_TRANSIT_H58_Ekamas_Mora_Republik_Periode_1-10_Desember_2026.pdf');
  });
});

describe('Simpan periode (migrasi v24)', () => {
  let db: DB; let s: PpkStore; let admin: Actor; let citra: Actor;
  beforeEach(async () => {
    db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); s = sqliteStore(db);
    admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
    setPin(db, admin, admin.id, '12345678');
    citra = createUser(db, admin, { name: 'Citra', role: 'operator', pin: '33333333' }) as Actor; await setPpkRole(s, admin, citra.id, 'pembaca');
  });
  it('simpan, ubah dengan versi, tolak bentrok, arsip tanpa hapus, pembaca tidak bisa menulis', async () => {
    const a = await saveVerif(s, admin, null, null, 'Desember 2026 tahap 1', { ...emptyData(), forms: [form()] });
    expect(await listVerif(s, admin)).toMatchObject([{ id: a.id, nama: 'Desember 2026 tahap 1', forms: 1 }]);
    const b = await saveVerif(s, admin, a.id, a.version, 'Desember 2026 tahap 1', { ...a.data, tanggal_penerimaan: '2026-12-18' });
    expect((await getVerif(s, admin, a.id)).data.tanggal_penerimaan).toBe('2026-12-18');
    await expect(saveVerif(s, admin, a.id, a.version, 'x', a.data)).rejects.toThrow(/diubah pengguna lain/);
    await expect(saveVerif(s, citra, a.id, b.version, 'x', a.data)).rejects.toThrow();
    await expect(saveVerif(s, admin, null, null, '  ', a.data)).rejects.toThrow(/Nama periode/);
    await archiveVerif(s, admin, a.id);
    expect(await listVerif(s, admin)).toEqual([]);
    expect(() => db.prepare('DELETE FROM ppk_verif_batches').run()).toThrow(/tidak boleh dihapus/);
    expect((db.prepare("SELECT count(*) n FROM audit_log WHERE action LIKE 'ppk.verif.%'").get() as { n: number }).n).toBe(3);
  });
});
