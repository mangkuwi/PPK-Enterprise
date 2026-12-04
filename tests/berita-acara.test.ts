import { describe, expect, it } from 'vitest';
import {
  context, emptyBa, fillText, hargaPerHari, pctPpm, pembayaran, periodeDari, richSegments, rupiah, slaFromSheets, terbilang, totalTabel, validateBa, withKategori, type BaForm
} from '../shared/beritaAcara';

const ready = (): BaForm => ({
  ...emptyBa({ tanggal: '2026-11-16', ppk_nama: 'Supriyadi', ppk_jabatan: 'PPK 3' }),
  layanan: 'IP Transit', lokasi: 'Ambon, Timika, dan Manokwari', penyedia: 'PT Telkom Indonesia (Persero) Tbk', penyedia_singkat: 'Telkom',
  surat_pesanan: 'Pekerjaan Sewa Layanan IP Transit dengan nomor 0302/PKS/PPK.3/BAKTI.31.9/KOMINFO/08/2026',
  dasar: ['Data SLA NMS BAKTI'],
  sla: [{ bulan: '2026-10', hub: 'H73', rows: [{ link: 'IP Transit Ambon', kapasitas: '4 Gbps', harga: 770767350, slm: '99,50', tercatat: '100', final: '100', ap: '100' }] }],
  ttd: [{ jabatan: 'BAKTI', nama: 'Harris Sangidun' }, { jabatan: 'PPK 3', nama: 'Supriyadi', ppk: true }, { jabatan: '{penyedia}', nama: '' }]
});

describe('Berita Acara: tanggal & teks', () => {
  it('terbilang tanggal dan tahun seperti contoh BA', () => {
    expect(terbilang(16)).toBe('Enam Belas');
    expect(terbilang(11)).toBe('Sebelas');
    expect(terbilang(21)).toBe('Dua Puluh Satu');
    expect(terbilang(2026)).toBe('Dua Ribu Dua Puluh Enam');
    const c = context(ready());
    expect([c.hari, c.tgl, c.bulan, c.tahun, c.tanggal]).toEqual(['Senin', 'Enam Belas', 'November', 'Dua Ribu Dua Puluh Enam', '16-11-2026']);
  });
  it('periode dari bulan tabel SLA', () => {
    const t = (bulan: string) => ({ bulan, hub: '', rows: [] });
    expect(periodeDari([t('2026-10')])).toBe('Oktober 2026');
    expect(periodeDari([t('2026-07'), t('2026-05'), t('2026-06')])).toBe('Mei, Juni, dan Juli 2026');
    expect(periodeDari([t('2025-12'), t('2026-01')])).toBe('Desember 2025 dan Januari 2026');
  });
  it('penanda dan teks tebal/miring', () => {
    const f = ready();
    expect(fillText('oleh {penyedia} Periode {periode}', context(f))).toBe('oleh PT Telkom Indonesia (Persero) Tbk Periode Oktober 2026');
    expect(richSegments('Pada **Senin**, data *trouble ticket* ok')).toEqual([{ text: 'Pada ' }, { text: 'Senin', b: true }, { text: ', data ' }, { text: 'trouble ticket', i: true }, { text: ' ok' }]);
  });
});

describe('Berita Acara: perhitungan SLA (rupiah bulat)', () => {
  it('persen dibaca tanpa float', () => {
    expect(pctPpm('99,50')).toBe(995000);
    expect(pctPpm('99.4624%')).toBe(994624);
    expect(pctPpm('100')).toBe(1_000_000);
    expect(pctPpm('100,01')).toBeNull();
    expect(pctPpm('abc')).toBeNull();
  });
  it('pembayaran = harga × AP, dibulatkan setengah ke atas', () => {
    expect(pembayaran({ harga: 770522998, ap: '99,46' })).toBe(766362174); // Excel: 766.362.173,8108
    expect(pembayaran({ harga: 1124550000, ap: '99,31' })).toBe(1116790605);
    expect(pembayaran({ harga: 3, ap: '50' })).toBe(2);
    expect(pembayaran({ harga: 99_999_999_999, ap: '99,9999' })).toBe(99_999_899_999); // tidak kehilangan presisi
    expect(totalTabel({ bulan: '2026-10', hub: '', rows: [{ link: 'a', kapasitas: '', harga: 1000, slm: '99,5', tercatat: '100', final: '100', ap: '100' }, { link: 'b', kapasitas: '', harga: 2000, slm: '99,5', tercatat: '100', final: '100', ap: '50' }] })).toBe(2000);
  });
  it('harga per hari dibagi jumlah hari bulan, rupiah penuh', () => {
    expect(hargaPerHari(4343371000, '2026-10')).toBe(140108742);
    expect(hargaPerHari(1485000000, '2026-02')).toBe(53035714);
    expect(rupiah(20471201000)).toBe('20.471.201.000');
  });
});

describe('Berita Acara: validasi & kategori', () => {
  it('isian lengkap lolos; titik-titik dan penanda asing ditolak', () => {
    expect(validateBa(ready())).toEqual([]);
    const f = ready();
    expect(validateBa({ ...f, dasar: ['Surat Nomor … tanggal …'] }).join(' ')).toMatch(/bertanda …/);
    expect(validateBa({ ...f, hasil: ['oleh {vendor}'] }).join(' ')).toMatch(/\{vendor\} tidak dikenal/);
    expect(validateBa({ ...f, ttd: f.ttd.map((c) => ({ ...c, ppk: false })) }).join(' ')).toMatch(/tepat satu kolom/);
    expect(validateBa({ ...f, surat_pesanan: '' }).join(' ')).toMatch(/Surat Pesanan/);
    expect(validateBa({ ...f, sla: [{ ...f.sla[0], rows: [{ ...f.sla[0].rows[0], ap: '101' }] }] }).join(' ')).toMatch(/AP harus persen/);
  });
  it('Retro: teks baku berganti, tanpa Surat Pesanan', () => {
    const r = withKategori(ready(), 'verifikasi_retro');
    expect(r.dasar[0]).toMatch(/Kuasa Pengguna Anggaran/);
    expect(r.pembuka).not.toMatch(/surat_pesanan/);
    expect(validateBa({ ...r, surat_pesanan: '', dasar: ['SK KPA'] })).toEqual([]);
  });
});

describe('Berita Acara: impor Excel Summary SLA', () => {
  // Struktur sama dengan "Rev.2 Summary SLA IP Transit 2026_AP_Morarep.xlsx": dua blok bulan berdampingan.
  const sheet = {
    name: 'SLA 2026_H58',
    rows: [
      [],
      [null, 'Oktober 2026', null, null, null, null, null, null, null, null, null, null, null, 'Februari 2026'],
      [null, 'PENYEDIA', 'IP-HUB', 'LINK', 'KAPASITAS', 'Harga sewa', 'Harga sewa perhari', 'SLM', 'SLA', null, null, 'Pembayaran', null, 'PENYEDIA', 'IP-HUB', 'LINK', 'KAPASITAS', 'Harga sewa', 'Harga sewa perhari', 'SLM', 'SLA', null, 'Pembayaran'],
      [null, null, null, null, null, null, null, null, 'Tercatat', 'Final', 'AP', null, null, null, null, null, null, null, null, null, 'Verifikasi', 'AP', null],
      [null, 'MORAREP', 'H58', 'IP Transit Cikarang', '24 Gbps', 1136025000, 36645967.7, '99,50%', 1, 0.9971, 1, 1136025000, null, 'MORATEL', 'H58', 'IP Transit Cikarang', '24 Gbps', 1136025000, 40572321.4, '99,50%', 0.9747, 0.9747, 1107283567.5],
      [null, null, null, 'Metro-E Cikarang - Pontianak', '11.5 Gbps', 770522998, 24855580.5, '99,50%', 0.994624, 0.9946, 0.9946, 766362173.81, null, null, null, 'Metro-E Cikarang - Pontianak', '11.5 Gbps', 770522998, 27518678.5, '99,50%', 0.9516, 0.9516, 733229684.9],
      [null, null, null, null, null, null, null, null, null, null, 'Total', 1902387173.81, null, null, null, null, null, null, null, null, null, 'Total', 1840513252.4]
    ]
  };
  it('membaca tiap blok bulan sebagai tabel', () => {
    const t = slaFromSheets([sheet]);
    expect(t.map((x) => x.bulan)).toEqual(['2026-10', '2026-02']);
    expect(t[0].hub).toBe('H58');
    expect(t[0].rows[1]).toEqual({ link: 'Metro-E Cikarang - Pontianak', kapasitas: '11.5 Gbps', harga: 770522998, slm: '99,50', tercatat: '99,4624', final: '99,46', ap: '99,46' });
    expect(t[1].rows[0]).toMatchObject({ tercatat: '97,47', final: '97,47', ap: '97,47' });
    expect(pembayaran(t[1].rows[0])).toBe(1107283568);
  });
});

describe('kolom tanda tangan', () => {
  it('baris terakhir hanya selebar kolom sisa; {penyedia} kosong tampil sebagai pengingat', async () => {
    const { ttdTableXml } = await import('../electron/main/beritaAcara/docx');
    const cols = (x: string) => [...x.matchAll(/<w:tblGrid>(.*?)<\/w:tblGrid>/g)].map((m) => (m[1].match(/gridCol/g) ?? []).length);
    const f = ready();
    f.ttd = [...f.ttd, ...f.ttd, { jabatan: 'DIREKTUR UTAMA', nama: 'Erwin' }];
    const xml = ttdTableXml(f, false);
    expect(cols(xml)).toEqual([3, 3, 1]);
    expect(xml).toContain('PT Telkom Indonesia (Persero) Tbk');
    expect(ttdTableXml({ ...f, penyedia: '' }, false)).toContain('(penyedia belum diisi)');
  });
});

describe('surat rujukan', () => {
  it('Dasar terisi dari isian surat; yang kosong ditolak', () => {
    const f = { ...ready(), dasar: emptyBa({ tanggal: '2026-11-16' }).dasar };
    expect(validateBa(f).join(' ')).toMatch(/Surat penyedia: lengkapi.*Undangan BAKTI: lengkapi/);
    f.rujukan = { surat_nomor: 'TEL.123/2026', surat_perihal: 'Laporan SLA', surat_tanggal: '2026-11-03', undangan_nomor: 'U-9/BAKTI', undangan_perihal: 'Rapat Verifikasi', undangan_tanggal: '2026-11-10' };
    expect(validateBa(f).filter((e) => /Surat penyedia|Undangan BAKTI/.test(e))).toEqual([]);
    expect(fillText(f.dasar[1], context(f))).toBe('Surat dari PT Telkom Indonesia (Persero) Tbk dengan Nomor TEL.123/2026 Perihal Laporan SLA tanggal 3 November 2026.');
  });
});

describe('kolom PENYEDIA tabel SLA', () => {
  it('memakai isian tabel, atau singkatan penyedia bila kosong', async () => {
    const { slaTableXml } = await import('../electron/main/beritaAcara/docx');
    const f = ready();
    expect(slaTableXml(f.sla[0], f)).toContain('>TELKOM<');
    expect(slaTableXml({ ...f.sla[0], penyedia: 'TELKOMSAT' }, f)).toContain('>TELKOMSAT<');
  });
});
