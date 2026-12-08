import { describe, expect, it } from 'vitest';
import { monthBounds, numberKey, packageChecks, packageCompleteness, pageLines, pageRanges, parseBillPackage, parseRupiahText, type PackagePage } from '@shared/ppk/billPackage';

// Contoh tiruan berpola paket tagihan asli (angka dan nomor dikarang; tanpa rekening/NPWP asli).
const SP = 'Surat Pesanan No.: 9001/PKS/PPK.6/BAKTI.31.9/KOMINFO/07/2026 dan 77/KON/ABC-COM/07/2026';
const pages: PackagePage[] = [
  { file: 'Permohonan.pdf', page: 1, lines: ['ABC', 'Jakarta, 22 Oktober 2026', 'Perihal: Permohonan Pembayaran Pekerjaan Sewa Layanan', 'Periode September 2026',
    `Mengacu kepada ${SP.replace('07/2026 dan 77/KON/ABC-COM/07', '07/2026 dan 77/KON/ABC-COM/VIl')} Tanggal 30 Juli 2026`, 'sebesar Rp 1.110.000.000,- (Terbilang: ...)'] },
  { file: 'Permohonan.pdf', page: 2, lines: ['SURAT PERNYATAAN TANGGUNG JAWAB MUTLAК', 'Nilai Tagihan : Rp 1.110.000.000,- (Terbilang)'] },
  { file: 'Permohonan.pdf', page: 3, lines: ['NPWP/PKP: 0000 1111 2222 3333 No Tagihan / Invoice No 000000123456', 'Blok A 22 Oktober 2026',
    'Tanggal Invoice/Invoice Date', 'Tanggal Jatuh Tempo/Due Date 31 Oktober 2026', 'PERIODE: SEPTEMBER 2026', SP,
    'Sub Tagihan/Amount 1.000.000.000,-', 'Nilai Lain / Dasar Pengenaan Pajak 916.666.667,-', 'PPN 12%/VAT 12% 110.000.000.-',
    'Jumlah Tagihan/Amount Total 1.110.000.000,-', 'Acc. No: 999 888 777 (IDR)'] },
  { file: 'Permohonan.pdf', page: 4, lines: ['KWITANSI/OFFICIAL RECEIPT', 'Sejumlah : Rp 1.110.000.000,-'] },
  { file: 'Permohonan.pdf', page: 5, lines: ['Faktur Pajak', 'Kode dan Nomor Seri Faktur Pajak: 04002600000000001', 'Dasar Pengenaan Pajak 916.666.667,00',
    'Jumlah PPN (Pajak Pertambahan Nilai) 110.000.000,00', '(Referensi: 000000123456)'] },
  { file: 'Permohonan.pdf', page: 6, lines: ['kartu NPWP tanpa judul'] }, // halaman lanjutan: ikut faktur
  { file: 'BA PPHP.pdf', page: 1, lines: ['BERITA ACARA PEMERIKSAAN HASIL PEKERJAAN SEWA LAYANAN', 'NOMOR: 2104/BAST-SATRIA/INFRA/BAKTI/KOMINFO/10/2026',
    'Pada hari ini Rabu tanggal Dua Puluh Satu bulan Oktober (21-10-2026)', 'Kontrak Pembelian Pekerjaan Sewa Nomor:', '9001/PKS/PPK.6/BAKTI.31.9/KOMINFO/07/2026 dan 78/KON/ABC-COM/VII/2026'] },
  { file: 'BA PPHP.pdf', page: 2, lines: ['2. Berdasarkan Berita Acara Verifikasi, maka', 'dengan nilai sebesar Rp1.110.000.000,- sudah termasuk pajak.'] },
  { file: 'BA Bayar.pdf', page: 1, lines: ['BERITA ACARA PEMBAYARAN', 'Nomor: 2101/BA/PPK.6/BAKTI.31.9/KOMINFO/10/2026', '(21-10-2026)',
    '2. Berita Acara Pemeriksaan Hasil Pekerjaan Nomor: 2104/BAST-SATRIA/INFRA/', 'BAKTI/KOMINFO/10/2026 Tanggal 21 Oktober 2026;'] },
  { file: 'BA Bayar.pdf', page: 2, lines: ['Nilai Kontrak : Rp. 2.220.000.000,-', 'Pembayaran saat ini : Rp. 1.110.000.000,-', 'Sisa Kontrak : Rp. 0,-'] },
  { file: 'Foto.pdf', page: 1, lines: ['foto tanpa judul'] }
];

describe('paket tagihan', () => {
  const p = parseBillPackage(pages);

  it('mengenali dokumen per halaman, termasuk halaman lanjutan dan huruf Kiril', () => {
    expect(p.docs.map((d) => d.kind).sort()).toEqual(['ba_pembayaran', 'ba_pphp', 'faktur', 'invoice', 'kwitansi', 'permohonan', 'sptjm']);
    expect(p.docs.find((d) => d.kind === 'faktur')!.pages).toEqual([5, 6]);
    expect(p.docs.find((d) => d.kind === 'ba_pphp')!.pages).toEqual([1, 2]); // "Berita Acara Verifikasi" huruf campuran bukan judul
  });

  it('membaca isian tagihan', () => {
    expect(p).toMatchObject({
      bill_number: '000000123456', bill_date: '2026-10-22', service_month: '2026-09', total: 1_110_000_000,
      harga_jual: 1_000_000_000, dpp: 916_666_667, ppn: 110_000_000, faktur_code: '04', faktur_number: '04002600000000001', faktur_ref: '000000123456',
      ba_pphp: { number: '2104/BAST-SATRIA/INFRA/BAKTI/KOMINFO/10/2026', date: '2026-10-21' },
      ba_pembayaran: { number: '2101/BA/PPK.6/BAKTI.31.9/KOMINFO/10/2026', date: '2026-10-21' },
      nilai_kontrak: 2_220_000_000, sisa_kontrak_bap: 0, bank_account: '999888777', npwp: '0000111122223333'
    });
    expect(p.contract_numbers).toEqual(['9001/PKS/PPK.6/BAKTI.31.9/KOMINFO/07/2026']);
    expect(p).toMatchObject({ bap_lalu: null, bap_saat_ini: 1_110_000_000, scanned: [] });
    expect([...p.vendor_contract_numbers].sort()).toEqual(['77/KON/ABC-COM/07/2026', '77/KON/ABC-COM/VIl/2026', '78/KON/ABC-COM/VII/2026']);
  });

  it('cek silang: nilai, PPN 12% × DPP nilai lain, nomor kontrak berbeda', () => {
    const c = Object.fromEntries(packageChecks(p).map((x) => [x.label, x.status]));
    expect(c['Nilai tagihan sama di semua dokumen']).toBe('ok');
    expect(c['Harga jual + PPN = nilai tagihan']).toBe('ok');
    expect(c['PPN sesuai DPP']).toBe('ok');
    expect(c['Referensi faktur = nomor invoice']).toBe('ok');
    expect(c['Nomor Surat Pesanan/kontrak sama di semua dokumen']).toBe('ok');
    expect(c['Nomor kontrak penyedia berbeda antar dokumen']).toBe('beda'); // 77 vs 78
  });

  it('kelengkapan: dokumen wajib yang belum ada disebut', () => {
    const wajibBelum = packageCompleteness(p.docs).filter((d) => d.required && !d.present).map((d) => d.kind);
    expect(wajibBelum).toEqual(['ba_verifikasi', 'ba_sthp', 'ringkasan']);
    expect(packageCompleteness(p.docs).find((d) => d.kind === 'spp')).toMatchObject({ required: false, present: false });
    const c = packageChecks(p).find((x) => x.label === 'Dokumen belum lengkap');
    expect(c).toMatchObject({ status: 'beda', detail: 'Belum ada: BA Verifikasi, BA Serah Terima, Ringkasan Kontrak.' });
  });

  it('nilai berbeda antar dokumen ditandai', () => {
    const bad = parseBillPackage(pages.map((x) => x.page === 4 && x.file === 'Permohonan.pdf' ? { ...x, lines: ['KWITANSI', 'Sejumlah : Rp 1.100.000.000,-'] } : x));
    expect(packageChecks(bad).find((x) => x.label.startsWith('Nilai tagihan'))?.status).toBe('beda');
  });

  it('paket kosong tidak error', () => {
    const e = parseBillPackage([]);
    expect(e.docs).toEqual([]);
    expect(packageChecks(e).filter((x) => x.label !== 'Dokumen belum lengkap').every((x) => x.status === 'kosong')).toBe(true);
  });
});

// Pola penyedia lain (Papatel, Telkom, Morarep, BDI): judul dan angka berspasi, koma ribuan, SPP, berkas hasil pindai.
const other: PackagePage[] = [
  { file: 'Permohonan.pdf', page: 1, lines: ['Makassar, 23 November 2026', 'Perihal : Permohonan Pembayaran Pekerjaan Sewa Layanan IP Transit Periode Oktober',
    'Berdasarkan Surat Pesanan antara PT Contoh (CTH) dengan Badan Aksesibilitas (BAKTI) Nomor: 9003 /PKS/PPK.3/BAKTI.31.9/KOMINFO/07/2026 dan',
    'Nomor: 55/PKS - Legal/CTH/2026 tanggal 30 Juli 2026 yaitu sebesar Rp 48 8.400.000 , - ( Empat Ratus )', 'No. Rekening : 111222333'] },
  { file: 'Permohonan.pdf', page: 2, lines: ['SURAT PER N YATAA N TA N GGU N G JAWAB MUTLAK', 'Nomor Perjanjian : 9003 /PKS/PPK.3/BAKTI.31.9/KOMINFO/07/2026 dan',
    '55/PKS - Legal/CTH/2026 tanggal 30 Juli 2026', 'Nilai Tagihan : Rp 488.400.000,- (Empat Ratus)'] },
  { file: 'Permohonan.pdf', page: 3, lines: ['I N V O I C E', 'NPWP : 00.000.000.0-000.000 Nomor Invoice : 15/Inv/XI/2026',
    'No Uraian Kapasitas Harga sewa Subtotal', '1 Internet Periode Oktober 2026 2 Gbps Rp 440.000.000 Rp 440.000.000',
    'Subtotal Rp 440.000.000', 'DPP Rp 403.333.333', 'PPN 11% Rp 48.400.000', 'Jumlah dibayarkan Rp 488.400.000', 'Detail Pembayaran: Makassar, 23 November 2026'] },
  { file: 'Permohonan.pdf', page: 4, lines: ['O F F I C I A L R E C E I P T', 'Uang sejumlah Empat Ratus Delapan Puluh Delapan Juta Rupiah', 'GRAND TOT AL (IDR) 488,400,000'] },
  { file: 'Permohonan.pdf', page: 5, lines: [] }, // faktur hasil pindai
  { file: 'BA PPHP Contoh.pdf', page: 1, lines: ['BERITA ACARA PEMERIKSAAN HASIL PE KERJAAN IP TRANSIT', 'NOMOR : 2 302 /BAST - SATRIA/INFRA/BAKTI/KOM DIGI / 1 1 / 2026',
    'Pada hari ini Senin ( 2 3 - 1 1 - 202 6 ) , bertempat di Jakarta', 'Surat Pesanan antara BAKTI dan Penyedia Nomor: 9003', '/PKS/PPK.3/BAKTI.31.9/KOMINFO/07/2026 dan Nomor: 55/PKS-Legal/CTH/2026',
    'senilai Rp 4 88 . 400 .000 , - ( Empat )'] },
  { file: 'BA PPHP Contoh.pdf', page: 2, lines: ['BERITA ACARA SERAH TERIMA PEKERJAAN IP TRANSIT', 'NOMOR: 2 302 /STHP - SATRIA/ INFRA/BAKTI/KOM DIGI / 1 1 /2026'] },
  { file: 'BA Verif Contoh.pdf', page: 1, lines: ['BERITA ACARA VERIFIKASI', 'PERIODE OKTOBER 202 6', 'NOMOR: T - 1201/BA/BAKTI.31.3/TRANSIT/11/2026', 'Total 488.400.000'] },
  { file: 'BA Pembayaran Contoh.pdf', page: 1, lines: [] }, { file: 'BA Pembayaran Contoh.pdf', page: 2, lines: [] },
  { file: 'Ringkasan Kontrak Contoh.pdf', page: 1, lines: ['RINGKASAN KONTRAK', '6. Nilai : Rp.2.442.000.000,-'] },
  { file: 'SPP-0001.pdf', page: 1, lines: ['SURAT PERMINTAAN PEMBAYARAN', 'Nomor SPP : 0000001/SPP/12/2026', 'Sebesar : Rp. 488.400.000', '3 . Kuitansi'] }
];

describe('paket tagihan penyedia lain', () => {
  const p = parseBillPackage(other);
  it('judul berspasi, SPP, dan berkas hasil pindai dikenali dari nama file', () => {
    expect(p.docs.map((d) => `${d.kind}${d.by_name ? '*' : ''}`).sort()).toEqual(
      ['ba_pembayaran*', 'ba_pphp', 'ba_sthp', 'ba_verifikasi', 'invoice', 'kwitansi', 'permohonan', 'ringkasan', 'spp', 'sptjm']);
    expect(p.scanned).toEqual([{ file: 'Permohonan.pdf', pages: [5] }, { file: 'BA Pembayaran Contoh.pdf', pages: [1, 2] }]);
    const faktur = packageCompleteness(p.docs, undefined, true).find((d) => d.kind === 'faktur');
    expect(faktur).toMatchObject({ present: false, maybe_scanned: true });
    expect(packageChecks(p)[0]).toMatchObject({ status: 'kosong', label: 'Dokumen belum lengkap' });
  });
  it('membaca angka berspasi, koma ribuan, dan nomor berspasi', () => {
    expect(p).toMatchObject({
      bill_number: '15/Inv/XI/2026', bill_date: '2026-11-23', service_month: '2026-10', total: 488_400_000,
      harga_jual: 440_000_000, dpp: 403_333_333, ppn: 48_400_000, spp_number: '0000001/SPP/12/2026', nilai_kontrak: 2_442_000_000,
      ba_pphp: { number: '2302/BAST-SATRIA/INFRA/BAKTI/KOMDIGI/11/2026', date: '2026-11-23' },
      ba_sthp: '2302/STHP-SATRIA/INFRA/BAKTI/KOMDIGI/11/2026', ba_verifikasi: 'T-1201/BA/BAKTI.31.3/TRANSIT/11/2026',
      contract_numbers: ['9003/PKS/PPK.3/BAKTI.31.9/KOMINFO/07/2026'], vendor_contract_numbers: ['55/PKS-Legal/CTH/2026'], npwp: null
    });
    expect(new Set(p.totals.map((t) => t.amount))).toEqual(new Set([488_400_000]));
    expect(p.totals.map((t) => t.source)).toEqual(['Invoice', 'Kwitansi', 'SPTJM', 'Surat permohonan', 'SPP', 'BA Verifikasi', 'BA Pemeriksaan Hasil Pekerjaan']);
  });
  it('hitungan BA Pembayaran diperiksa', () => {
    const bap: PackagePage = { file: 'BAP.pdf', page: 1, lines: ['BERITA ACARA PEMBAYARAN', 'Nomor: 1/BA/PPK.3/2026', 'atas nama PT Contoh Satu untuk selanjutnya disebut PIHAK KEDUA.',
      'Nilai Kontrak : Rp. 3.264.817.048,-', 'Pembayaran s.d BAP Lalu : Rp. 2.171.412.664,-', 'Pembayaran saat ini : Rp. 1.080.957.939,-', 'Sisa Kontrak : Rp. 12,446,445 ,-'] };
    const q = parseBillPackage([bap]);
    expect(q.bap_pihak_kedua).toBe('PT Contoh Satu');
    expect(packageChecks(q).find((x) => x.label.startsWith('Hitungan BA'))?.status).toBe('ok');
    const salah = parseBillPackage([{ ...bap, lines: bap.lines.map((l) => l.replace('12,446,445', '12,446,444')) }]);
    expect(packageChecks(salah).find((x) => x.label.startsWith('Hitungan BA'))?.status).toBe('beda');
  });
});

describe('pembantu', () => {
  it('rupiah dari teks', () => {
    expect(parseRupiahText('34.401.793.000,-')).toBe(34_401_793_000);
    expect(parseRupiahText('30.992.606.306,00')).toBe(30_992_606_306);
    expect(parseRupiahText('30.992.606.306.00')).toBe(30_992_606_306);
    expect(parseRupiahText('3.409.186.694.-')).toBe(3_409_186_694);
    expect(parseRupiahText('0,-')).toBe(0);
    expect(parseRupiahText('2.747.566.00')).toBe(2_747_566); // salah baca pindai tetap jadi angka; cek silang yang menangkap
    expect(parseRupiahText('12,5%')).toBeNull();
    expect(parseRupiahText('2,734,418,400')).toBe(2_734_418_400);
    expect(parseRupiahText('12,446,445 ,-')).toBe(12_446_445);
    expect(parseRupiahText('4 88 . 400 .000')).toBe(488_400_000);
  });
  it('kunci nomor: bulan romawi dan salah baca', () => {
    expect(numberKey('143/KON/PSN-COM/VII/2026')).toBe(numberKey('143/KON/PSN-COM/07/2026'));
    expect(numberKey('143/KON/PSN-COM/VIl/2026')).toBe(numberKey('143/KON/PSN-COM/07/2026'));
    expect(numberKey('3001/PKS/PPК.2/ВАКТI.31.9/KOMINFO/07/2026')).toBe(numberKey('3001/PKS/PPK.2/BAKTI.31.9/KOMINFO/07/2026'));
    expect(numberKey('144/KON/PSN-COM/VII/2026')).not.toBe(numberKey('143/KON/PSN-COM/VII/2026'));
  });
  it('baris dari potongan teks pdfjs', () => {
    expect(pageLines([{ str: 'B', x: 50, y: 10 }, { str: 'A', x: 10, y: 11 }, { str: 'C', x: 10, y: 30 }])).toEqual(['A B', 'C']);
  });
  it('rentang halaman', () => { expect(pageRanges([1, 2, 3, 5, 7, 8])).toBe('1–3, 5, 7–8'); });
  it('batas bulan', () => {
    expect(monthBounds('2026-09')).toEqual(['2026-09-01', '2026-09-30']);
    expect(monthBounds('2028-02')).toEqual(['2028-02-01', '2028-02-29']);
  });
});

describe('asal isian dan DPP nilai lain', () => {
  it('setiap isian menunjuk jenis dokumen asalnya', () => {
    expect(parseBillPackage(pages).sources).toEqual({
      contract_id: 'invoice', bill_number: 'invoice', bill_date: 'invoice', amount: 'invoice', faktur_number: 'faktur', ba_number: 'ba_pphp'
    });
  });
  it('DPP harus harga jual atau 11/12 × harga jual', () => {
    const c = (dpp: number) => packageChecks({ ...parseBillPackage(pages), dpp }).find((x) => x.label === 'DPP sesuai harga jual');
    expect(c(916_666_667)?.status).toBe('ok');
    expect(c(1_000_000_000)).toBeUndefined(); // DPP = harga jual: tidak perlu dicek
    expect(c(900_000_000)?.status).toBe('beda');
  });
});
