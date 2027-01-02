import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { createUser, setPin } from '../electron/main/numbering/users';
import { sqliteStore, type PpkStore } from '../electron/main/ppk/store';
import { setPpkRole } from '../electron/main/ppk/access';
import { archiveSpt, listSpt, saveSpt, setSptCair } from '../electron/main/ppk/spt';
import { parseSuratTugas, sptDays, sptRecap, sptTotal, stDateRange, type SptInput } from '@shared/ppk/spt';
import type { Actor } from '@shared/numbering';
import { SBM_2027 } from './fixtures/sbm2027';
import { dasarSbm, hitungSbm, PROVINSI, UANG_RAPAT, tebakJenis, tebakProvinsi } from '@shared/ppk/sbm';

const base: SptInput = { nomor_st: 'ST-001/BAKTI/2026', tanggal_st: '2026-03-01', kode_kegiatan: '26PMSD0016', kegiatan: 'Monitoring BTS', lokasi: 'Kupang',
  tgl_berangkat: '2026-03-03', tgl_kembali: '2026-03-05', pegawai: 'Budi Santoso', uang_harian: 1_290_000, uang_rapat: 0, uang_penginapan: 2_400_000, uang_transport: 4_850_000, uang_lain: 0, catatan: '' };
let db: DB; let s: PpkStore; let admin: Actor; let citra: Actor;

beforeEach(async () => {
  db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); s = sqliteStore(db);
  admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
  setPin(db, admin, admin.id, '12345678');
  citra = createUser(db, admin, { name: 'Citra', role: 'operator', pin: '33333333' }) as Actor; await setPpkRole(s, admin, citra.id, 'pembaca');
});

describe('Rekap SPT', () => {
  it('total, lama hari, dan rekap per pegawai (cair/belum)', async () => {
    expect(sptTotal(base)).toBe(8_540_000);
    expect(sptDays(base)).toBe(3);
    const a = await saveSpt(s, admin, null, null, base);
    await saveSpt(s, admin, null, null, { ...base, pegawai: 'Ani', uang_transport: 1_000_000, uang_penginapan: 0, uang_harian: 0 });
    await saveSpt(s, admin, null, null, { ...base, nomor_st: 'ST-002', pegawai: 'budi santoso', tgl_berangkat: '2026-04-01', tgl_kembali: '2026-04-01', uang_harian: 500_000, uang_penginapan: 0, uang_transport: 0 });
    expect(await setSptCair(s, admin, [a.id], '2026-03-20')).toBe(1);
    const r = sptRecap(await listSpt(s, admin, 2026));
    expect(r).toMatchObject({ spt: 3, total: 10_040_000, cair: 8_540_000, belum: 1_500_000, spt_belum: 2 });
    expect(r.pegawai.map((p) => [p.pegawai, p.spt, p.hari, p.cair, p.belum])).toEqual([['budi santoso', 2, 4, 8_540_000, 500_000], ['Ani', 1, 3, 0, 1_000_000]]);
    expect(await listSpt(s, admin, 2025)).toEqual([]);
    await setSptCair(s, admin, [a.id], null);
    expect((await listSpt(s, admin, 2026)).every((x) => !x.tgl_cair)).toBe(true);
  });
  it('tolak ganda dan tanggal terbalik; arsip menyembunyikan tanpa menghapus; pembaca tidak bisa menulis', async () => {
    const a = await saveSpt(s, admin, null, null, base);
    await expect(saveSpt(s, admin, null, null, { ...base, pegawai: ' budi  SANTOSO ' })).rejects.toMatchObject({ code: 'DUPLICATE' });
    await expect(saveSpt(s, admin, null, null, { ...base, nomor_st: 'X', tgl_kembali: '2026-03-01' })).rejects.toThrow(/sebelum/);
    await expect(saveSpt(s, admin, null, null, { ...base, nomor_st: 'X', uang_harian: -1 })).rejects.toThrow(/kurang/);
    await expect(saveSpt(s, citra, null, null, { ...base, nomor_st: 'X' })).rejects.toThrow(/Peran/);
    await expect(saveSpt(s, admin, a.id, 1, { ...base, lokasi: 'Ende' })).resolves.toMatchObject({ lokasi: 'Ende', version: 2 });
    await expect(saveSpt(s, admin, a.id, 1, base)).rejects.toThrow(/pengguna lain/);
    await archiveSpt(s, admin, a.id);
    expect(await listSpt(s, admin, 2026)).toEqual([]);
    expect(() => db.prepare('DELETE FROM ppk_spt').run()).toThrow(/arsipkan/);
    await expect(saveSpt(s, admin, null, null, base)).resolves.toMatchObject({ pegawai: 'Budi Santoso' }); // boleh dicatat ulang setelah diarsipkan
  });
});

describe('migrasi 21 (SPT)', () => {
  it('ikut di skema server PostgreSQL dengan trigger anti-hapus', async () => {
    const { pgSchemaSql } = await import('../electron/main/ppk/pg');
    expect(pgSchemaSql()).toContain('uang_harian BIGINT NOT NULL DEFAULT 0');
    expect(pgSchemaSql()).toContain('trg_ppk_spt_nodel');
  });
  it('migrasi 22: kolom uang rapat (bawaan 0, tidak boleh negatif), ikut di PostgreSQL dan disimpan', async () => {
    const { pgSchemaSql } = await import('../electron/main/ppk/pg');
    expect(pgSchemaSql()).toContain('ADD COLUMN uang_rapat BIGINT NOT NULL DEFAULT 0');
    const x = await saveSpt(s, admin, null, null, { ...base, uang_rapat: 260000 });
    expect(x.uang_rapat).toBe(260000);
    expect(() => db.prepare('UPDATE ppk_spt SET uang_rapat = -1').run()).toThrow(/CHECK/);
  });
});

describe('baca PDF Surat Tugas (teks, tanpa AI)', () => {
  // Contoh tiruan dengan susunan sama seperti Surat Tugas kolektif SPEED BAKTI (nama fiktif).
  const lines = ['SURAT TUGAS', 'Nomor: 61/BAKTI.31.4/KP.01.06/12/2026', 'Kepada : (daftar terlampir)',
    'Untuk : 1. Menghadiri dan Melaksanakan Rapat Uji Coba Sistem pada tanggal 10 s.d. 11 Desember 2026 di Kabupaten Cianjur. 2. Melaksanakan seluruh penugasan ini.',
    'DKI Jakarta, 9 Desember 2026', 'Pit. Direktur Operasi', 'Lampiran Surat Tugas Kolektif', 'Nomor : 61/BAKTI.31.4/KP.01.06/12/2026',
    'No. Nama NIP Pangkat Jabatan', 'Gol./Ruang', '1. Andi Saputra - Pembina / IV/A Eksternal', '(Peserta Eksternal)',
    '2. Bunga Lestari 198712202025211047 Pegawai PPPK Staf', '3. Cahya Dewi Kusuma 191997031 Pegawai Outsourcing Staf', 'Ramadhani',
    '4. Dedi Gunawan 241996160 Pegawai Outsourcing Staf', 'Pit. Direktur Operasi', 'Lampiran Surat Tugas Kolektif', 'No. Nama NIP Pangkat Jabatan',
    '2. Bunga Lestari 198712202025211047 Pegawai PPPK Staf'];
  it('nomor, tanggal, kegiatan, lokasi, kode dari nama berkas, dan pegawai tanpa ganda', () => {
    expect(parseSuratTugas(lines, 'SuratTugas_26PIID0040_Rapat.pdf')).toEqual({
      nomor_st: '61/BAKTI.31.4/KP.01.06/12/2026', tanggal_st: '2026-12-09', kode_kegiatan: '26PIID0040', kegiatan: 'Rapat Uji Coba Sistem', lokasi: 'Kabupaten Cianjur',
      tgl_berangkat: '2026-12-10', tgl_kembali: '2026-12-11', pegawai: ['Andi Saputra', 'Bunga Lestari', 'Cahya Dewi Kusuma Ramadhani', 'Dedi Gunawan'] });
  });
  it('ST dengan daftar "1. Nama :" dan judul Untuk di baris terpisah', () => {
    const st = ['SURAT TUGAS', 'Nomor: 2704/BAKTI.31.3/KP.01.04/10/2026', 'ditugaskan pada :', '1. Nama : Andi Saputra (Peserta Eksternal)', 'NIK/NIP : -', 'Jabatan : Eksternal',
      '2. Nama : Bunga Lestari', 'NIK/NIP : 861003', 'Jabatan : Staf Untuk', '1. Menghadiri Kunjungan Infrastruktur Stasiun Bumi Cikarang, pada',
      'tanggal 28 Oktober 2026 di Kabupaten Bekasi.', '2. Melaksanakan seluruh penugasan ini.', 'Dikeluarkan di: Jakarta Selatan', 'Tanggal: 27 Oktober 2026 #'];
    expect(parseSuratTugas(st, 'SuratTugas_26SATD0105_Kunjungan.pdf')).toEqual({
      nomor_st: '2704/BAKTI.31.3/KP.01.04/10/2026', tanggal_st: '2026-10-27', kode_kegiatan: '26SATD0105', kegiatan: 'Kunjungan Infrastruktur Stasiun Bumi Cikarang',
      lokasi: 'Kabupaten Bekasi', tgl_berangkat: '2026-10-28', tgl_kembali: '2026-10-28', pegawai: ['Andi Saputra', 'Bunga Lestari'] });
    expect(tebakJenis('Jawa Barat', 'Kunjungan Infrastruktur Stasiun Bumi')).toBe('luar_kota');
  });
  it('rentang tanggal lintas bulan/tahun dan satu hari', () => {
    expect(stDateRange('30 November s.d. 2 Desember 2026')).toEqual(['2026-11-30', '2026-12-02']);
    expect(stDateRange('30 Desember s.d. 2 Januari 2027')).toEqual(['2026-12-30', '2027-01-02']);
    expect(stDateRange('5 Agustus 2026 di Bandung')).toEqual(['2026-08-05', '2026-08-05']);
    // Kegiatan yang sudah memuat "Tahun 2027 ... di Hotel": lokasi = "di" terakhir setelah tanggal.
    expect(parseSuratTugas(['Untuk : 1. Melaksanakan Kegiatan Persiapan Rencana Kerja Tahun 2027 Tanggal 4-5 Desember 2026 di Novotel Karawang pada tanggal 4 s.d. 5 Desember 2026 di Kabupaten Karawang.'], 'x.pdf'))
      .toMatchObject({ lokasi: 'Kabupaten Karawang', tgl_berangkat: '2026-12-04', tgl_kembali: '2026-12-05' });
    expect(parseSuratTugas(['Untuk : 1. Mengikuti Bimtek'], 'x.pdf')).toMatchObject({ kegiatan: 'Bimtek', tgl_berangkat: null, pegawai: [] });
  });
});

describe('hitung otomatis SBM 2026 (PMK 32/2025)', () => {
  it('tebak provinsi dari lokasi', () => {
    expect(tebakProvinsi('Kabupaten Cianjur')).toBe('Jawa Barat');
    expect(tebakProvinsi('Kota Gresik dan Tuban')).toBe('Jawa Timur');
    expect(tebakProvinsi('Sorong, Papua Barat Daya')).toBe('Papua Barat Daya');
    expect(tebakProvinsi('Kota Administrasi Jakarta Barat')).toBe('DKI Jakarta');
    expect(tebakProvinsi('entah di mana')).toBeNull();
    expect(tebakJenis('Jawa Barat', 'Pelatihan Lanjutan Operasi')).toBe('diklat');
  });
  it('luar kota jauh: harian, hotel per malam, taksi Jakarta + tujuan', () => {
    expect(hitungSbm({ provinsi: 'Sumatra Barat', hari: 3, jenis: 'luar_kota', hotel: 'e4', lokasi: 'Kota Padang' }))
      .toMatchObject({ uang_harian: 1140000, uang_penginapan: 1402000, uang_transport: 0, uang_lain: 842000 });
  });
  it('sekitar Jakarta: transport darat PP tanpa taksi; dalam kota Jakarta: tanpa hotel', () => {
    expect(hitungSbm({ provinsi: 'Jawa Barat', hari: 3, jenis: 'luar_kota', hotel: 'e4', lokasi: 'Gateway Cikarang, Kabupaten Bekasi' }))
      .toMatchObject({ uang_harian: 1290000, uang_penginapan: 1470000, uang_transport: 512000, uang_lain: 0 });
    expect(hitungSbm({ provinsi: 'DKI Jakarta', hari: 2, jenis: 'dalam_kota', hotel: 'e4', lokasi: 'Jakarta Barat' }))
      .toMatchObject({ uang_harian: 420000, uang_penginapan: 0, uang_transport: 0, uang_lain: 0 });
  });
  it('rapat fullboard: 1–2 hari 1 hari harian, 3 hari ke atas 2 hari harian (check-in + check-out), sisanya uang rapat; hotel masuk paket', () => {
    expect(tebakJenis('Jawa Barat', 'Rapat Konsinyering Rekonsiliasi')).toBe('rapat');
    const rapat = (hari: number) => hitungSbm({ provinsi: 'Jawa Barat', hari, jenis: 'rapat', hotel: 'e4', lokasi: 'Kota Bandung' });
    expect(tebakJenis('Jawa Barat', 'Persiapan Rencana Kerja 2027 di Novotel Karawang')).toBe('rapat');
    expect(rapat(3)).toMatchObject({ uang_harian: 2 * 430000, uang_rapat: 130000, uang_penginapan: 0 });
    expect(rapat(2)).toMatchObject({ uang_harian: 430000, uang_rapat: 130000 });
    expect(rapat(4)).toMatchObject({ uang_harian: 2 * 430000, uang_rapat: 2 * 130000 });
    expect(rapat(5)).toMatchObject({ uang_harian: 2 * 430000, uang_rapat: 3 * 130000 });
    expect(rapat(1)).toMatchObject({ uang_harian: 430000, uang_rapat: 0 });
  });
  it('jenis bawaan: selain monitoring/evaluasi/kunjungan lapangan = rapat', () => {
    expect(tebakJenis('Jawa Barat', 'Koordinasi Teknis Layanan Satelit')).toBe('rapat');
    expect(tebakJenis('Jawa Barat', 'Monitoring dan Evaluasi Layanan Akses Internet')).toBe('luar_kota');
    expect(tebakJenis('Papua', 'Pendampingan Kunjungan Lapangan Menteri')).toBe('luar_kota');
    expect(tebakJenis('Jawa Barat', 'Bimbingan Teknis Operator')).toBe('diklat');
    expect(tebakJenis('DKI Jakarta', 'Rapat Koordinasi')).toBe('dalam_kota');
  });
  it('diklat: hari check-in/out uang harian luar kota, sisanya uang harian diklat; tombol hari mengubah jumlah', () => {
    const b = { provinsi: 'Jawa Barat', hari: 3, hotel: 'e4' as const, lokasi: 'Kota Bandung' };
    expect(hitungSbm({ ...b, jenis: 'diklat' })).toMatchObject({ uang_harian: 2 * 430000, uang_rapat: 130000, hari_harian: 2, hari_khusus: 1, malam: 2 });
    // Staf menambah 1 hari uang harian (mis. datang sehari lebih awal): 2 → 3 hari, uang dihitung ulang.
    expect(hitungSbm({ ...b, hari: 2, jenis: 'luar_kota', hari_harian: 3 })).toMatchObject({ uang_harian: 3 * 430000, malam: 1 });
    expect(hitungSbm({ ...b, jenis: 'rapat', hari_khusus: 3, malam: 1 })).toMatchObject({ uang_rapat: 3 * 130000, uang_penginapan: 735000 });
  });
  it('SBM TA 2027 (KMK 296/2026): semua angka aplikasi sama dengan salinan tabel 2027', () => {
    expect(SBM_2027.map((r) => r[0])).toEqual(PROVINSI);
    expect(UANG_RAPAT).toBe(130000); // KMK 296/2026 Lampiran I 29.2
    for (const [provinsi, luar, dalam, diklat, e1, e2, e3, e4, taksi] of SBM_2027 as Array<[string, number, number, number, number, number, number, number, number]>) {
      const h = (jenis: 'luar_kota' | 'dalam_kota' | 'diklat', hotel: 'e1' | 'e2' | 'e3' | 'e4', hari = 2) => hitungSbm({ provinsi, hari, jenis, hotel, lokasi: '' });
      expect([provinsi, h('luar_kota', 'e1').uang_harian, h('dalam_kota', 'e1').uang_harian, h('diklat', 'e1').uang_rapat]).toEqual([provinsi, 2 * luar, 2 * dalam, diklat]);
      expect([provinsi, ...(['e1', 'e2', 'e3', 'e4'] as const).map((g) => h('luar_kota', g).uang_penginapan)]).toEqual([provinsi, e1, e2, e3, e4]);
      if (provinsi !== 'DKI Jakarta') expect([provinsi, h('luar_kota', 'e1').uang_lain]).toEqual([provinsi, 2 * 250000 + 2 * taksi]);
    }
    const jkt = (lokasi: string) => hitungSbm({ provinsi: 'Jawa Barat', hari: 1, jenis: 'luar_kota', hotel: 'e4', lokasi }).uang_transport / 2;
    expect(['Kepulauan Seribu', 'Kabupaten Tangerang', 'Kota Tangerang Selatan', 'Kota Bogor', 'Depok', 'Bekasi'].map(jkt)).toEqual([386000, 279000, 258000, 270000, 248000, 256000]);
  });
  it('dasar tarif mengikuti tahun berangkat', () => {
    expect(dasarSbm('2026-12-30')).toBe('SBM 2026, PMK 32/2025');
    expect(dasarSbm('2027-01-04')).toBe('SBM 2027, KMK 296/2026');
    expect(dasarSbm('2028-01-04')).toBe('SBM 2027, KMK 296/2026; tarif 2028 belum ada di aplikasi');
  });
});
