import { describe, expect, it } from 'vitest';
import zlib from 'node:zlib';
import { openDatabase } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { ensureDefaultMappings } from '../electron/main/numbering/registers';
import { listUsers } from '../electron/main/numbering/users';
import { Zip } from '../electron/main/ooxml/zip';
import { writeXlsx } from '../electron/main/numbering/xlsx';
import { bacaExcelBa } from '../electron/main/beritaAcara/baca';
import { buildBaDocx } from '../electron/main/beritaAcara/docx';
import { baTerakhir, saveBa } from '../electron/main/beritaAcara/service';
import { bacaPeriode, daysInMonth, emptyBa, hargaPerHariTeks, pembayaran, periodeDari, slaFromSheets, totalTabel, validateBa, type BaForm } from '../shared/beritaAcara';
import { cocokkanLink, lokasiDari, nmsDariSheets, terapkanExcel, terapkanUndangan, undanganDariTeks, type ExcelBa, type Lembar } from '../shared/baOtomatis';

// Semua nama, nomor, dan harga di berkas ini contoh (repositori publik).
const P = { bulan: '2026-12', tgl_awal: 16, tgl_akhir: 25 };
const TIC = ['Ticket Type', 'Impacted\nOutroute', 'Ticket Number', 'Ticket Id', 'Uptime', 'Downtime', 'Duration', 'Duration\n(minute)', 'Ticket Created', 'Ticket Closed', 'Response Time', 'Ticket Duration', 'Escalation Time', 'Severity', 'Gateway', 'Category', 'Sub Category', 'Impacted Outroute', 'Problem Side', 'Detail Causes', 'Detail Problem'];
const TKT = ['No Ticket', 'Subject', 'End Time', 'Start Time', 'Duration\n(minute)', 'Provider', 'Demarcation', 'Satnet', 'Category', 'Billing Impact', 'Segment', 'Severity', 'Project', 'Subsystem', 'Created At', 'Description'];
const tic = (no: string) => ['MASSIVE', 'True', no, 'TB1', '2026-12-19 20:35:00', '2026-12-19 18:10:00', '2 hours', 145, '-', '-', '-', '-', '-', 'Major', 'Kota B', 'Network', 'FO', 'N3AAA - BEAM 1, N3AAB - BEAM 2, N3AAC - BEAM 3', 'Penyedia', 'Sebab <A> & B', 'x'];
const tkt = (no: string) => [no, 'GW Kota C', '2026-12-20 02:00:00', '2026-12-20 01:00:00', 60, 'XYZ', 'Kota C', Array.from({ length: 12 }, (_, i) => `SN${i}`).join('\n'), 'Weather', 'FALSE', 'Gateway', 'Minor', 'HUB', 'Lain', '-', 'Baris 1\nBaris 2'];
const gw = (name: string, gateway: string, head: string[], ch: Lembar['rows'], ex: Lembar['rows'], nEx = ex.length): Lembar => ({
  name, rows: [['SLA IP TRANSIT H-77 CONTOH PERIODE 2026-12-16 s/d 2026-12-25'], ['PROVIDER', 'GATEWAY', 'KAPASITAS\n(Gbps)', 'SLM'], ['Contoh', gateway, 24, 99.5], [], [],
    ['CHARGEABLE DOWNTIME', null, 'No of Tickets :', ch.length], head, ...(ch.length ? ch : [head.map(() => '-')]), [], [], [],
    ['EXCLUDED DOWNTIME', null, 'No of Tickets :', nEx], head, ...(ex.length ? ex : [head.map(() => '-')])]
});
const summary: Lembar = { name: 'Summary', rows: [
  ['SLA IP TRANSIT H-77 CONTOH PERIODE 2026-12-16 s/d 2026-12-25'],
  ['NO', 'PROVIDER', 'GATEWAY', 'KAPASITAS\n(Gbps)', 'SLM', 'CHARGEABLE\nDOWNTIME', 'EXCLUDED\nDOWNTIME', 'SLA\nAVAILABILITY', 'SLA\nCAPACITY', 'SLA TERCATAT', 'SLA FINAL', 'SLA AP'],
  [1, 'Contoh', 'IP Transit Kota A', 24, 99.5, 0, 0, 100, 100, 100, 99.17, 99.17],
  [2, 'Contoh', 'Backhaul Kota B', 12, 99.5, 1.6, 0, 98.3681, 100, 98.3681, 98.37, 98.37]
] };
const tabelSla = (label: string, bagi = 31): Lembar => ({ name: 'Tabel SLA', rows: [
  [label],
  ['PENYEDIA', 'IP-HUB', 'LINK', 'KAPASITAS', 'Harga Sewa', 'Harga sewa perhari', 'SLM', 'SLA', null, null, 'Pembayaran'],
  [null, null, null, null, null, null, null, 'Tercatat', 'Final', 'AP', null],
  ['CONTOH', 'H77', 'IP Transit Kota A', 24, 1_000_000_000, 1_000_000_000 / bagi, 0.995, 1, 0.9917, 0.9917, 319903225.8],
  [null, null, 'Metro-E Kota A - Kota B', '12 Gbps', '600.000.000', 600_000_000 / bagi, 0.995, 0.983681, 0.9837, 0.9837, 190393548.4],
  [null, null, null, null, null, null, null, null, null, 'Total', 510296774.2]
] });
const nms = [summary, gw('Kota A', 'IP Transit Kota A', TIC, [], []), gw('Kota B', 'Backhaul Kota B', TIC, [tic('T/1'), tic('T/2')], [tic('T/3')])];
const excel = (sheets: Lembar[], over: Partial<ExcelBa> = {}): ExcelBa => ({ ...nmsDariSheets(sheets), tabel: slaFromSheets(sheets), sebelumnya: null, ...over });
const kosong = () => emptyBa({ tanggal: '2026-12-01', ppk_nama: 'Nama PPK' });
const perlu = (r: { pesan: Array<{ jenis: string; teks: string }> }) => r.pesan.filter((p) => p.jenis === 'perlu').map((p) => p.teks).join('\n');

describe('periode sebagian bulan', () => {
  it('pembayaran = harga ÷ hari sebulan × hari layanan × AP, dibulatkan sekali, tanpa float', () => {
    expect(pembayaran({ harga: 1_000_000_000, ap: '99,17' }, P)).toBe(319_903_226); // 319.903.225,806…
    expect(pembayaran({ harga: 310_000_000, ap: '100' }, P)).toBe(100_000_000);
    expect(pembayaran({ harga: 999_999_999_999_999, ap: '100' }, { ...P, tgl_awal: 1, tgl_akhir: 30 })).toBe(967_741_935_483_870);
    // Sebulan penuh tetap harga × AP.
    expect(pembayaran({ harga: 1_000_001, ap: '100' }, { bulan: '2026-12', tgl_awal: 1, tgl_akhir: 31 })).toBe(1_000_001);
    expect(pembayaran({ harga: 1_000_001, ap: '100' }, { bulan: '2026-12' })).toBe(1_000_001);
    expect(hargaPerHariTeks(1_000_000_000, P)).toBe('32.258.064,52');
    expect(hargaPerHariTeks(310_000_000, P)).toBe('10.000.000');
    expect(hargaPerHariTeks(1_000_000_000, { bulan: '2026-12' })).toBe('32.258.065');
    expect(daysInMonth('2026-02')).toBe(28);
  });
  it('tulisan periode dan pembacaannya', () => {
    const t = (x: object) => ({ hub: '', rows: [], bulan: '2026-12', ...x });
    expect(periodeDari([t(P)])).toBe('16-25 Desember 2026');
    expect(periodeDari([t(P), t({ bulan: '2026-11' })])).toBe('November 2026 dan 16-25 Desember 2026');
    for (const s of ['16-25 Desember 2026', 'Periode 16 - 25 Desember 2026', '16 Desember 2026 s/d 25 Desember 2026', '16 s.d. 25 Desember 2026', '2026-12-16 s/d 2026-12-25']) expect(bacaPeriode(s), s).toEqual(P);
    expect(bacaPeriode('1-31 Desember 2026')).toEqual({ bulan: '2026-12' });
    expect(bacaPeriode('2026-12-01')).toEqual({ bulan: '2026-12' });
    for (const s of ['25-16 Desember 2026', '16-32 Desember 2026', '20 November 2026 - 5 Desember 2026', 'Total', null]) expect(bacaPeriode(s), String(s)).toBeNull();
  });
  it('tanggal yang tidak masuk akal ditolak saat menyimpan', () => {
    const f = (x: object) => validateBa({ ...kosong(), sla: [{ bulan: '2026-12', hub: 'H77', rows: [], ...x }] }).join(' ');
    expect(f({ tgl_awal: 16 })).toMatch(/tanggal awal dan akhir/);
    expect(f({ tgl_awal: 25, tgl_akhir: 16 })).toMatch(/tanggal awal dan akhir/);
    expect(f({ tgl_awal: 16, tgl_akhir: 32 })).toMatch(/tanggal awal dan akhir/);
    expect(f(P)).not.toMatch(/tanggal awal/);
  });
});

describe('Excel SLA → formulir', () => {
  it('tabel SLA, periode, dan lampiran terisi; angka cocok tanpa peringatan', () => {
    const r = terapkanExcel(kosong(), excel([tabelSla('16-25 Desember 2026'), ...nms]));
    expect(r.form.sla).toHaveLength(1);
    expect(r.form.sla[0]).toMatchObject({ ...P, hub: 'H77', penyedia: 'CONTOH' });
    expect(r.form.sla[0]).not.toHaveProperty('cek');
    expect(r.form.sla[0].rows[1]).toEqual({ link: 'Metro-E Kota A - Kota B', kapasitas: '12 Gbps', harga: 600_000_000, slm: '99,5', tercatat: '98,3681', final: '98,37', ap: '98,37' });
    expect(r.form.sla[0].rows[0].kapasitas).toBe('24 Gbps');
    expect(totalTabel(r.form.sla[0])).toBe(510_296_774);
    expect(r.form.lampiran).toMatchObject({ ...P, hub: 'H77' });
    expect(r.form.lampiran!.gateway.map((g) => [g.nama, g.chargeable.length, g.excluded.length])).toEqual([['IP Transit Kota A', 0, 0], ['Backhaul Kota B', 2, 1]]);
    expect(perlu(r)).not.toMatch(/Pembayaran|per hari|SLA Final|AP di/);
  });
  it('melaporkan pembagi hari yang salah, pembayaran yang berbeda, dan SLA yang tidak sama dengan Summary', () => {
    const t = tabelSla('16-25 Desember 2026', 30); t.rows[3][8] = 0.9927; t.rows[4][10] = 200_000_000;
    const p = perlu(terapkanExcel(kosong(), excel([t, ...nms])));
    expect(p).toMatch(/dibagi 30 hari, sedangkan bulan ini 31 hari/);
    expect(p).toMatch(/Pembayaran Metro-E Kota A - Kota B: Excel Rp200\.000\.000, hitungan aplikasi Rp190\.393\.548/);
    expect(p).toMatch(/IP Transit Kota A: SLA Final di tabel 99,27%, di Summary NMS 99,17%/);
  });
  it('tabel sebulan penuh dengan lampiran 16-25 ditolak sampai diperbaiki', () => {
    const r = terapkanExcel(kosong(), excel([tabelSla('Desember 2026'), ...nms]));
    expect(perlu(r)).toMatch(/Pembayaran IP Transit Kota A/);
    expect(validateBa(r.form).join(' ')).toMatch(/Lampiran untuk periode 16-25 Desember 2026, sedangkan tabel SLA Desember 2026/);
    // Periode lampiran tidak terbaca: staf mengisi tanggal di tabel, tidak terhalang.
    expect(validateBa({ ...r.form, lampiran: { ...r.form.lampiran!, bulan: '', tgl_awal: undefined, tgl_akhir: undefined } }).join(' ')).not.toMatch(/Lampiran untuk periode/);
  });
  it('jumlah tiket yang tidak sama dengan "No of Tickets" dilaporkan', () => {
    expect(perlu(nmsDariSheets([gw('Kota B', 'Kota B', TIC, [], [tic('T/3')], 4)]))).toMatch(/Kota B: excluded downtime tertulis 4 tiket, terbaca 1/);
  });
  it('tanpa tabel harga: SLA dari Summary, harga/kontrak/tanda tangan dari BA terakhir hub yang sama', () => {
    const lama: BaForm = { ...kosong(), penyedia: 'PT Contoh', penyedia_singkat: 'Contoh', lokasi: 'Kota A dan Kota B', surat_pesanan: 'nomor 1/PKS/2026',
      ttd: [{ jabatan: 'BAKTI', nama: 'Ani' }, { jabatan: 'PPK 3', nama: 'Nama PPK', ppk: true }],
      sla: [{ bulan: '2026-11', hub: 'H77', rows: [{ link: 'Metro-E Kota A - Kota B', kapasitas: '', harga: 600_000_000, slm: '99,50', tercatat: '100', final: '100', ap: '100' }, { link: 'IP Transit Kota A', kapasitas: '', harga: 1_000_000_000, slm: '99,50', tercatat: '100', final: '100', ap: '100' }] }] };
    const r = terapkanExcel(kosong(), excel(nms, { sebelumnya: { judul: 'BA lama', form: lama } }));
    expect(r.form.sla[0].rows.map((x) => [x.link, x.harga, x.ap])).toEqual([['IP Transit Kota A', 1_000_000_000, '99,17'], ['Metro-E Kota A - Kota B', 600_000_000, '98,37']]);
    expect(r.form).toMatchObject({ surat_pesanan: 'nomor 1/PKS/2026', penyedia: 'PT Contoh', ttd: lama.ttd });
    expect(perlu(r)).toMatch(/BA lama.*Periksa nomor kontraknya/);
    // Isian staf tidak ditimpa.
    expect(terapkanExcel({ ...kosong(), surat_pesanan: 'nomor 2' }, excel(nms, { sebelumnya: { judul: 'BA lama', form: lama } })).form.surat_pesanan).toBe('nomor 2');
    // Tanpa BA lama harga kosong dan simpan ditolak.
    const b = terapkanExcel(kosong(), excel(nms));
    expect(validateBa(b.form).join(' ')).toMatch(/harga sewa harus/);
    // Tabel harga yang menyusul di berkas lain menggantikan tabel sementara, lampiran tetap.
    const c = terapkanExcel(b.form, excel([tabelSla('16-25 Desember 2026')]));
    expect(c.form.sla).toHaveLength(1); expect(c.form.sla[0].rows[0].harga).toBe(1_000_000_000); expect(c.form.lampiran).toBeTruthy();
  });
  it('Excel tabel saja (Retro) menambah bulan lain', () => {
    const a = terapkanExcel(kosong(), excel([tabelSla('Oktober 2026')])).form;
    expect(terapkanExcel(a, excel([tabelSla('November 2026')])).form.sla.map((t) => t.bulan)).toEqual(['2026-10', '2026-11']);
  });
  it('nama gateway', () => {
    expect(lokasiDari(['Ambon', 'Timika HNS', 'Timika I-Direct', 'Manokwari'])).toBe('Ambon, Timika, dan Manokwari');
    expect(cocokkanLink(['Timika I-Direct', 'Timika HNS'], ['IP Transit Timika (HNS)', 'IP Transit Timika (iDirect)'])).toEqual([1, 0]);
  });
});

describe('undangan BAKTI', () => {
  const surat = ['Nomor : B-1/BAKTI.31.4/12/2026 Jakarta, 28 Desember 2026', 'Hal : Undangan Rapat', 'Kepada Yth.',
    'Sebagai tindaklanjut atas Surat PT Contoh Penyedia tanggal 27 Desember 2026 Perihal', 'Permohonan Verifikasi Layanan IP Transit HUB 77 Periode 16-25 Desember', 'Tahun 2026 Nomor : C.1/YN.000/DGS-',
    '0A000000/2026, dan Permohonan Verifikasi Layanan IP Transit HUB 9 Periode 16-25 Desember Tahun 2026 Nomor :', 'C.2/YN.000/2026, bersama ini kami mengundang', 'Hari/tanggal : Selasa, 29 Desember 2026'];
  it('memisah surat penyedia per HUB dan memilih yang sesuai', () => {
    const u = undanganDariTeks(surat)!;
    expect(u).toMatchObject({ nomor: 'B-1/BAKTI.31.4/12/2026', perihal: 'Undangan Rapat', tanggal: '2026-12-28', rapat: '2026-12-29' });
    expect(u.surat).toEqual([
      { hub: 'H77', nomor: 'C.1/YN.000/DGS-0A000000/2026', perihal: 'Permohonan Verifikasi Layanan IP Transit HUB 77 Periode 16-25 Desember Tahun 2026', tanggal: '2026-12-27' },
      { hub: 'H9', nomor: 'C.2/YN.000/2026', perihal: 'Permohonan Verifikasi Layanan IP Transit HUB 9 Periode 16-25 Desember Tahun 2026', tanggal: '2026-12-27' }]);
    const f = terapkanExcel(kosong(), excel(nms)).form;
    const r = terapkanUndangan(f, u);
    expect(r.form.tanggal).toBe('2026-12-29');
    expect(r.form.rujukan).toMatchObject({ surat_nomor: 'C.1/YN.000/DGS-0A000000/2026', surat_tanggal: '2026-12-27', undangan_nomor: 'B-1/BAKTI.31.4/12/2026' });
    // HUB belum diketahui atau tidak ada di undangan: tidak ditebak.
    expect(terapkanUndangan(kosong(), u).form.rujukan!.surat_nomor).toBe('');
    const lain = terapkanUndangan({ ...f, lampiran: null, sla: [{ ...f.sla[0], hub: 'H7' }] }, u);
    expect(lain.form.rujukan!.surat_nomor).toBe(''); expect(perlu(lain)).toMatch(/H7 tidak ada di undangan ini \(yang ada: H77, H9\)/);
  });
  it('susunan "Nomor ... tanggal ... perihal ..." dan bukan undangan', () => {
    const u = undanganDariTeks(['Nomor : B-2/2026 Jakarta, 5 Januari 2027', 'Hal : Undangan', 'Menindaklanjuti Surat PT Contoh Nomor C.3/2027 tanggal 4 Januari 2027 perihal Permohonan Verifikasi H77 dan Surat PT Contoh Nomor C.4/2027 tanggal 3 Januari 2027 perihal Permohonan Verifikasi H9, bersama ini kami mengundang'])!;
    expect(u.surat).toEqual([{ hub: 'H77', nomor: 'C.3/2027', perihal: 'Permohonan Verifikasi H77', tanggal: '2027-01-04' }, { hub: 'H9', nomor: 'C.4/2027', perihal: 'Permohonan Verifikasi H9', tanggal: '2027-01-03' }]);
    expect(undanganDariTeks(['Laporan bulanan', 'Isi laporan'])).toBeNull();
  });
});

describe('berkas Excel asli → DOCX', () => {
  const png = () => {
    const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
    const chunk = (t: string, d: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(80, 0); h.writeUInt32BE(16, 4); h[8] = 8; h[9] = 6;
    return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', h), chunk('IDAT', zlib.deflateSync(Buffer.alloc((80 * 4 + 1) * 16))), chunk('IEND', Buffer.alloc(0))]);
  };
  /** Workbook dengan lembar NMT berisi dua gambar; gambar SLA (atas) sengaja ditulis kedua di drawing. */
  const berkas = (sheets: Lembar[], ns = 'xdr:') => {
    const z = Zip.read(writeXlsx([{ name: 'NMT', header: ['x'], rows: [] }, ...sheets.map((s) => ({ name: s.name, header: (s.rows[0] ?? []).map((x) => String(x ?? '')), rows: s.rows.slice(1) }))]));
    const s1 = 'xl/worksheets/sheet1.xml';
    z.set(s1, z.text(s1)!.replace('</worksheet>', '<drawing xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:id="rId1"/></worksheet>'));
    const rel = (t: string[]) => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${t.map((x, i) => `<Relationship Id="rId${i + 1}" Type="x" Target="${x}"/>`).join('')}</Relationships>`;
    z.set('xl/worksheets/_rels/sheet1.xml.rels', rel(['../drawings/drawing1.xml']));
    z.set('xl/drawings/_rels/drawing1.xml.rels', rel(['../media/grafik.png', '../media/sla.png']));
    const a = (row: number, id: string) => `<${ns}oneCellAnchor><${ns}from><${ns}row>${row}</${ns}row></${ns}from><a:blip r:embed="${id}"/></${ns}oneCellAnchor>`;
    z.set('xl/drawings/drawing1.xml', `<${ns}wsDr>${a(20, 'rId1')}${a(1, 'rId2')}</${ns}wsDr>`);
    z.set('xl/media/grafik.png', Buffer.concat([png(), Buffer.from('grafik')])); z.set('xl/media/sla.png', png());
    return z.toBuffer();
  };
  const db = () => { const d = openDatabase(':memory:'); runMigrations(d); seedDefaults(d); ensureDefaultMappings(d); return d; };
  const lengkap = (f: BaForm): BaForm => ({ ...f, penyedia: 'PT Contoh', surat_pesanan: 'nomor 1/PKS/2026', dasar: ['Data SLA NMS BAKTI'] });

  it('lampiran mendatar berisi gambar SLA, chargeable, dan excluded; bagian tegak tidak berubah', () => {
    const d = db();
    const x = bacaExcelBa(d, berkas([tabelSla('16-25 Desember 2026'), ...nms, gw('Kota C', 'Kota C', TKT, [], [tkt('K-1')])]));
    expect(x.sebelumnya).toBeNull();
    expect(Buffer.from(x.lampiran!.gambar.split(',')[1], 'base64').equals(png())).toBe(true);
    // Drawing tanpa awalan xdr: (Excel yang disimpan ulang aplikasi lain) tetap terbaca.
    expect(bacaExcelBa(d, berkas(nms, '')).lampiran!.gambar).toBe(x.lampiran!.gambar);
    const f = lengkap(terapkanExcel(kosong(), x).form);
    expect(validateBa(f)).toEqual([]);
    const z = Zip.read(buildBaDocx(f, null).buf); const xml = z.text('word/document.xml')!;
    const t = xml.replace(/<w:br\/>/g, ' ').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '');
    for (const s of ['16-25 Desember 2026', '319.903.226', '510.296.774', '32.258.064,52', 'LAMPIRAN', 'SLA IP Transit H77 Contoh Periode 16-25 Desember 2026', 'CHARGEABLE DOWNTIME – No of Tickets : 2', 'EXCLUDED DOWNTIME – No of Tickets : 2',
      'Backhaul Kota B – No of Tickets : 2', 'T/1', 'T/3', 'K-1', '3 outroute', '12 satnet', 'Sebab &lt;A&gt; &amp; B', 'Baris 1 Baris 2']) expect(t, s).toContain(s);
    expect(z.names()).toContain('word/media/sig-nms.png');
    expect(xml).not.toContain('§');
    expect(xml.match(/w:orient="landscape"/g)).toHaveLength(1);
    const tanpa = Zip.read(buildBaDocx({ ...f, lampiran: null }, null).buf).text('word/document.xml')!;
    const potong = tanpa.lastIndexOf('</w:pPr></w:p><w:sectPr');
    expect(potong).toBeGreaterThan(0);
    expect(xml.startsWith(tanpa.slice(0, potong))).toBe(true);
    expect(xml.match(/<w:sectPr/g)!.length).toBe(tanpa.match(/<w:sectPr/g)!.length + 1);
  });

  it('BA tersimpan menjadi sumber BA berikutnya untuk hub yang sama saja', () => {
    const d = db(); const a = listUsers(d).find((u) => u.role === 'admin')!; const admin = { id: a.id, name: a.name, role: 'admin' as const };
    saveBa(d, admin, { form: lengkap(terapkanExcel(kosong(), bacaExcelBa(d, berkas([tabelSla('16-25 Desember 2026'), ...nms]))).form), number_record_id: null });
    expect(baTerakhir(d, 'HUB 77')!.form).toMatchObject({ surat_pesanan: 'nomor 1/PKS/2026', lampiran: null });
    expect(baTerakhir(d, 'H7')).toBeNull();
    expect(bacaExcelBa(d, berkas(nms)).sebelumnya?.judul).toBe('BA Verifikasi IP Transit Contoh 16-25 Desember 2026');
  });

  it('Excel tanpa tabel yang dikenal ditolak', () => {
    expect(() => bacaExcelBa(db(), berkas([{ name: 'Lain', rows: [['a'], ['b']] }]))).toThrow(/Tidak ada tabel SLA/);
  });
});
