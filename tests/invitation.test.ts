import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { Zip } from '../electron/main/ooxml/zip';
import { buildInvitationDocx } from '../electron/main/invitation/docx';
import { dayName, shortAlias, tempat, emptyInvitation, groupsFromRows, hariTanggal, lembar, parseInvitation, INVITATION_KEY, tokenValues, validateInvitation, waktu, type InvitationForm } from '../shared/invitation';

const sample = (over: Partial<InvitationForm> = {}): InvitationForm => ({
  ...emptyInvitation({ tanggal: '2026-11-18', penanda_jabatan: 'Pejabat Pembuat Komitmen', penanda_nama: 'Nama PPK', paraf: [{ nama: 'Mangku Widodo', jabatan: 'Staf PPK', user_id: 'u-mangku' }] }),
  judul: 'Pemeriksaan Kontraktual', lokasi: 'Ruang Rapat PT. Satelit Nusantara Tiga,\nKawasan Karyadeka Pancamurni Blok. A Kav. 3, Cikarang',
  jadwal: [
    { tanggal: '2026-11-18', mulai: '10.00', selesai: '', agenda: 'Pemeriksaan Teknis' },
    { tanggal: '2026-11-19', mulai: '10.00', selesai: '', agenda: 'Kunjungan Pemeriksaan Perangkat' },
    { tanggal: '2026-11-20', mulai: '10.00', selesai: '', agenda: 'Lanjutan Kunjungan' }],
  penerima: [{ nama: 'Badan Aksesibilitas Telekomunikasi dan Informasi (BAKTI)', butir: ['Plt. Direktur', 'PPHP', 'Staf Terkait'] }, { nama: 'PMU SMF', butir: [] }, { nama: 'Penyedia', butir: ['PT A & B', 'PT C'] }],
  lampiran_jadwal: true, ...over
});
const text = (buf: Buffer) => (Zip.read(buf).text('word/document.xml') ?? '').replace(/<w:tab\/>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');

describe('logika surat undangan', () => {
  it('nama hari dihitung dari tanggal (rujukan 16 Nov salah menulis Sabtu)', () => {
    expect(dayName('2026-11-20')).toBe('Jumat');
    expect(hariTanggal(['2026-11-18', '2026-11-20', '2026-11-19'])).toBe('Rabu – Jumat, 18 – 20 November 2026');
    expect(hariTanggal(['2026-11-30', '2026-12-01'])).toBe('Senin – Selasa, 30 November – 1 Desember 2026');
    expect(hariTanggal(['2026-11-12'])).toBe('Kamis, 12 November 2026');
    expect(hariTanggal(['2026-12-07', '2026-12-09'])).toBe('Senin, 7 Desember 2026; Rabu, 9 Desember 2026');
  });
  it('format waktu baku dan jumlah lampiran', () => {
    expect(waktu('10.00', '', 'WIB')).toBe('10.00 WIB s.d Selesai');
    expect(waktu('09.00', '12.00', 'WITA')).toBe('09.00 s.d 12.00 WITA');
    expect(lembar(2)).toBe('2 (Dua) lembar');
    expect(tokenValues(sample(), null).LAMPIRAN).toBe('2 (Dua) lembar');
    expect(tokenValues(sample({ lampiran_jadwal: false }), null).LAMPIRAN).toBe('1 (Satu) lembar');
    expect(tokenValues(sample({ penerima_di: 'badan', lampiran_jadwal: false }), null).LAMPIRAN).toBe('-');
  });
  it('agenda tunggal tanpa nomor, beberapa agenda bernomor', () => {
    expect(tokenValues(sample({ agenda: ['Rapat'] }), null).AGENDA).toBe('Rapat');
    expect(tokenValues(sample(), null).AGENDA).toBe('1. Pemeriksaan Teknis\n2. Kunjungan Pemeriksaan Perangkat\n3. Lanjutan Kunjungan');
  });
  it('tautan Zoom dan tautan pendek', () => {
    expect(shortAlias('Monev Cikarang')).toBe('Surat_Undangan_Monev_Cikarang');
    expect(shortAlias('rapat (lanjutan) & evaluasi 2026')).toBe('Surat_Undangan_Rapat_Lanjutan_Evaluasi_2026');
    const on = sample({ metode: 'hybrid', lokasi: 'Ruang Rapat', tautan: 'https://zoom.us/j/123?pwd=x' });
    expect(tempat(on)).toBe('Ruang Rapat\nhttps://zoom.us/j/123?pwd=x');
    expect(tempat({ ...on, tautan_pendek: 's.id/Surat_Undangan_Monev' })).toBe('Ruang Rapat\ns.id/Surat_Undangan_Monev');
    expect(validateInvitation({ ...on, tautan_pendek: 's.id/Surat_Undangan_Monev' })).toEqual([]);
    expect(validateInvitation({ ...on, tautan: 'zoom saja' }).join(' ')).toMatch(/https/);
    expect(validateInvitation({ ...on, paraf: [{ nama: 'Tamu Luar', jabatan: 'Staf' }] }).join(' ')).toMatch(/Tamu Luar.*akun staf/); // tidak ada paraf basah
    expect(validateInvitation({ ...on, tautan_pendek: 'nama tanpa domain' }).join(' ')).toMatch(/s\.id/);
  });
  it('validasi isian', () => {
    expect(validateInvitation(sample())).toEqual([]);
    expect(validateInvitation(sample({ judul: '', metode: 'online', tautan: '' })).join(' ')).toMatch(/Judul.*tautan/);
  });
  it('impor penerima dari baris Excel', () => {
    expect(groupsFromRows([['Grup', 'Butir'], ['BAKTI', 'Direktur'], ['', 'PPHP'], ['PMU SMF', ''], ['Penyedia', 'PT A']]))
      .toEqual([{ nama: 'BAKTI', butir: ['Direktur', 'PPHP'] }, { nama: 'PMU SMF', butir: [] }, { nama: 'Penyedia', butir: ['PT A'] }]);
  });
});

describe('paket DOCX dari template KOMDIGI', () => {
  it('surat paraf + surat bersih + lampiran I + lampiran II, nomor sama di semua halaman', () => {
    const r = buildInvitationDocx(sample(), { number_text: '1602/SRT/PPK.III/BAKTI.31.9/KOMINFO/11/2026', number_date: '2026-11-16' });
    expect(r.pages).toEqual(['Surat (paraf)', 'Surat bersih', 'Lampiran I', 'Lampiran II']);
    const t = text(r.buf);
    if (process.env.INV_OUT) fs.writeFileSync(process.env.INV_OUT, r.buf);
    expect(t).not.toMatch(/\{\{/);
    expect(t.match(/1602\/SRT\/PPK\.III/g)).toHaveLength(4);
    expect(t).toContain('Rabu – Jumat, 18 – 20 November 2026');
    expect(t).toContain('Jumat, 20 November 2026');
    expect(t).toContain('10.00 WIB s.d Selesai');
    expect(t).toContain('2 (Dua) lembar');
    expect(t.match(/Mangku Widodo/g)).toHaveLength(1); // tabel paraf hanya di salinan konsep
    expect(t).toContain('PT A & B');
    const xml = Zip.read(r.buf).text('word/document.xml')!;
    expect(xml.match(/<w:pageBreakBefore\/>/g)).toHaveLength(3);
    expect(xml.match(/w:clear="all"/g)).toHaveLength(1); // nama penanda tangan di bawah tabel paraf yang mengapung, hanya di salinan konsep
    expect(xml.match(/w:line="1020" w:lineRule="atLeast"/g)).toHaveLength(2); // ruang tanda tangan sama di surat paraf dan surat bersih
    const ids = [...xml.matchAll(/<wp:docPr id="(\d+)"/g)].map((m) => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('tanpa paraf dan tanpa lampiran jadwal: satu salinan + lampiran I', () => {
    const r = buildInvitationDocx(sample({ paraf: [], lampiran_jadwal: false }), null);
    expect(r.pages).toEqual(['Surat bersih', 'Lampiran I']);
    expect(text(r.buf)).toContain('(nomor belum dipilih)');
  });
  it('daftar di badan surat: tanpa lampiran I, "Daftar Terlampir" hilang', () => {
    const r = buildInvitationDocx(sample({ penerima_di: 'badan', salinan_konsep: false }), null);
    const t = text(r.buf);
    expect(r.pages).toEqual(['Surat bersih', 'Lampiran II']);
    expect(t).not.toContain('Daftar Terlampir');
    expect(t).toContain('PMU SMF');
  });
});

describe('metode lama luring/daring', () => {
  it('dibaca sebagai offline/online', () => {
    const baca = (m: string) => parseInvitation({ [INVITATION_KEY]: JSON.stringify({ metode: m }) })?.metode;
    expect([baca('luring'), baca('daring'), baca('hybrid'), baca('online')]).toEqual(['offline', 'online', 'hybrid', 'online']);
  });
});
