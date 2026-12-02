import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { matchProgram, parseAgendaMessage, parseInvitationText, strictDate, strictTimes, textLines } from '../shared/ppk/agendaMessage';
import { extractMetrics } from '../electron/main/pdf-metrics';

const MSG = `AGENDA PPK
Kegiatan: Rapat Koordinasi IP Transit
Tanggal: 04-12-2026
Waktu: 09.00-11.00
Lokasi: Ruang Rapat Direktorat
Penyelenggara: Direktorat Infrastruktur
Link: https://zoom.us/j/123
Program: IP Transit`;

describe('pembaca format AGENDA PPK', () => {
  it('membaca semua label dari contoh format', () => {
    const r = parseAgendaMessage(MSG)!;
    expect([r.title, r.agenda_date, r.start_time, r.end_time, r.location, r.organizer, r.meeting_url, r.program]).toEqual(
      ['Rapat Koordinasi IP Transit', '2026-12-04', '09:00', '11:00', 'Ruang Rapat Direktorat', 'Direktorat Infrastruktur', 'https://zoom.us/j/123', 'IP Transit']);
    expect(r.missing).toEqual([]); expect(r.invalid).toEqual([]);
  });
  it('huruf besar/kecil, tanda tebal WhatsApp, dan CRLF tidak berpengaruh', () => {
    const r = parseAgendaMessage('*Agenda PPK*\r\nkegiatan : Rapat\r\nTANGGAL: 4/12/2026\r\nwaktu: 13:30 WIB')!;
    expect([r.title, r.agenda_date, r.start_time, r.end_time]).toEqual(['Rapat', '2026-12-04', '13:30', '']);
    expect(r.missing).toEqual(['lokasi', 'penyelenggara', 'link', 'program']);
  });
  it('bukan format AGENDA PPK = null, teks asli tetap dipakai staf', () => {
    expect(parseAgendaMessage('Undangan rapat besok 09.00')).toBeNull();
    expect(parseAgendaMessage('AGENDA PPK\nTanggal: 04-12-2026')).toBeNull(); // tanpa Kegiatan
    expect(parseAgendaMessage('')).toBeNull();
  });
  it('tanggal dan jam yang hilang atau salah tidak pernah ditebak', () => {
    const r = parseAgendaMessage('AGENDA PPK\nKegiatan: Rapat\nTanggal: 31-02-2026\nWaktu: besok pagi\nLink: zoom.us/j/1')!;
    expect([r.agenda_date, r.start_time, r.end_time, r.meeting_url]).toEqual(['', '', '', '']);
    expect(r.invalid.map((x) => x.field)).toEqual(['tanggal', 'waktu', 'link']);
    const k = parseAgendaMessage('AGENDA PPK\nKegiatan: Rapat')!;
    expect([k.agenda_date, k.start_time]).toEqual(['', '']);
    expect(k.missing).toContain('tanggal');
  });
  it('validasi tanggal dan jam', () => {
    expect(strictDate('04.12.2026')).toBe('2026-12-04');
    expect(strictDate('4 Desember 2026')).toBe('2026-12-04');
    expect(strictDate('29-02-2027')).toBeNull();
    expect(strictDate('31 Februari 2026')).toBeNull();
    expect(strictDate('2026')).toBeNull();
    expect(strictTimes('09.00 - selesai')).toEqual({ start: '09:00', end: '' });
    expect(strictTimes('9.00 s.d. 12.30 WIB')).toEqual({ start: '09:00', end: '12:30' });
    expect(strictTimes('11.00-09.00')).toHaveProperty('error');
    expect(strictTimes('25.00')).toHaveProperty('error');
  });
  it('program dicocokkan persis dengan kode atau nama, selain itu staf memilih', () => {
    const p = [{ id: 'a', code: 'IPT', name: 'IP Transit' }, { id: 'b', code: 'BB', name: 'Backbone' }];
    expect(matchProgram('ip transit', p)).toBe('a');
    expect(matchProgram('BB', p)).toBe('b');
    expect(matchProgram('IP', p)).toBeNull();
    expect(matchProgram('', p)).toBeNull();
  });
});

describe('pembaca surat undangan PDF (teks, tanpa AI/OCR)', () => {
  it('membaca Nomor, Hal, Hari/Tanggal, Waktu, Tempat, Agenda dari PDF contoh', async () => {
    const pages = await extractMetrics(new Uint8Array(fs.readFileSync('tests/fixtures/undangan-dinas-contoh.pdf')));
    const r = parseInvitationText(textLines(pages.flatMap((p) => p.text.map((t) => ({ ...t, page: p.page })))), 'x.pdf')!;
    expect([r.title, r.agenda_date, r.start_time, r.end_time, r.location, r.letter_number, r.letter_date, r.agenda_text, r.source]).toEqual(
      ['Rapat Penelaahan Usul Revisi Anggaran', '2026-12-03', '09:00', '', 'Ruang Rapat Lantai 5', 'B-1234/UJI.31/KU.01.01/11/2026', '2026-11-28', 'Penelaahan usul revisi anggaran', 'pdf']);
    expect([r.missing, r.invalid]).toEqual([[], []]);
  });
  it('variasi label, jam selesai, tautan Zoom, tanggal surat di baris kota', () => {
    const r = parseInvitationText(['Jakarta, 28 November 2026', 'Perihal : Undangan Sosialisasi', '1. Hari, tanggal : Senin / 07-12-2026',
      'Pukul : 13.30 – 15.00 WIB', 'Tempat : Daring melalui Zoom', 'Tautan : https://zoom.us/j/999', 'Acara : Sosialisasi'])!;
    expect([r.title, r.agenda_date, r.start_time, r.end_time, r.meeting_url, r.letter_date, r.letter_number]).toEqual(
      ['Sosialisasi', '2026-12-07', '13:30', '15:00', 'https://zoom.us/j/999', '2026-11-28', '']);
  });
  it('tanggal salah atau tanpa label waktu/tanggal tidak ditebak', () => {
    const r = parseInvitationText(['Hal : Rapat', 'Hari/Tanggal : Senin, 31 Februari 2026', 'Waktu : pagi'], 'Undangan Rapat X.pdf')!;
    expect([r.agenda_date, r.start_time, r.invalid.map((x) => x.field), r.missing]).toEqual(['', '', ['tanggal', 'waktu'], ['lokasi']]);
    expect(parseInvitationText(['Surat biasa tanpa jadwal'])).toBeNull();
    expect(parseInvitationText(['Hari/Tanggal : Rabu, 3 Desember 2026'], 'Undangan Rapat Kerja.pdf')!.title).toBe('Rapat Kerja'); // tanpa Hal: dari nama file
  });
  it('potongan teks digabung per baris, kata yang terpisah disambung', () => {
    expect(textLines([{ str: 'Waktu', x: 70, y: 10, w: 25 }, { str: ':', x: 150, y: 10.5, w: 2 }, { str: '09.00', x: 160, y: 10, w: 20 },
      { str: 'Ha', x: 70, y: 0, w: 10 }, { str: 'l', x: 80, y: 0, w: 3 }])).toEqual(['Hal', 'Waktu : 09.00']);
  });
  it('tata letak surat Kemenkeu: Hal dan Agenda beberapa baris, media + Meeting ID, tautan tanpa https', () => {
    const row = (y: number, ...b: Array<[string, number]>) => b.map(([str, x]) => ({ str, x, y, w: str.length * 5 }));
    const lines = textLines([
      ...row(150, ['Nomor', 71], [':', 143], ['UND-1/AG.5/2026', 157], ['1 Desember 2026', 434]),
      ...row(191, ['Hal', 71], [':', 143], ['Undangan Rapat Penelaahan Revisi', 157]), ...row(203, ['Anggaran Satker Uji TA 2026', 158]),
      ...row(241, ['Yth.', 71], ['1.', 103], ['Kepala Biro Uji', 120]),
      ...row(412, ['hari, tanggal', 77], [':', 158], ['Rabu, 2 Desember 2026', 169]), ...row(426, ['pukul', 77], [':', 165], ['13.30 WIB s.d. 15.00 WIB', 177]),
      ...row(438, ['media', 77], [':', 165], ['Aplikasi Microsoft Teams', 179]), ...row(453, ['(Meeting ID: 123 456, Passcode: abc)', 179]),
      ...row(467, ['tautan:', 179], ['s.kemenkeu.go.id/RapatUji', 216]),
      ...row(482, ['Agenda', 77], [':', 165], ['Rapat Penelaahan Revisi', 177]), ...row(494, ['Anggaran Satker Uji', 179]),
      ...row(520, ['Selanjutnya, dalam rangka menjaga integritas', 107])]);
    const r = parseInvitationText(lines, 'u.pdf')!;
    expect([r.title, r.agenda_date, r.start_time, r.end_time, r.location, r.meeting_url, r.letter_number, r.letter_date, r.agenda_text]).toEqual(
      ['Rapat Penelaahan Revisi Anggaran Satker Uji TA 2026', '2026-12-02', '13:30', '15:00', 'Aplikasi Microsoft Teams (Meeting ID: 123 456, Passcode: abc)',
        'https://s.kemenkeu.go.id/RapatUji', 'UND-1/AG.5/2026', '2026-12-01', 'Rapat Penelaahan Revisi Anggaran Satker Uji']);
    expect(lines).toContain('Selanjutnya, dalam rangka menjaga integritas');
    expect(parseInvitationText(['Hal : Rapat', 'Tanggal : 2 Desember 2026', 'Tautan : bukan tautan'])!.meeting_url).toBe('');
  });
});
