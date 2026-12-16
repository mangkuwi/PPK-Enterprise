/** Rekap SPT (surat tugas perjalanan dinas) per pegawai dan uang perjalanan dinas yang sudah/belum cair. Murni. */

export interface SptInput {
  nomor_st: string; tanggal_st: string | null; kode_kegiatan: string; kegiatan: string; lokasi: string;
  tgl_berangkat: string; tgl_kembali: string; pegawai: string;
  uang_harian: number; uang_rapat: number; uang_penginapan: number; uang_transport: number; uang_lain: number; catatan: string;
}
export interface Spt extends SptInput {
  id: string; tgl_cair: string | null; cair_by: string | null; version: number; created_by: string; created_at: string; updated_at: string;
}

export const SPT_UANG = [['uang_harian', 'Uang harian'], ['uang_rapat', 'Uang rapat / diklat'], ['uang_penginapan', 'Penginapan'], ['uang_transport', 'Transport'], ['uang_lain', 'Taksi & lain-lain']] as const;

export const sptTotal = (s: Pick<SptInput, (typeof SPT_UANG)[number][0]>) => SPT_UANG.reduce((n, [k]) => n + s[k], 0);
/** Lama perjalanan, hari berangkat dan hari kembali ikut dihitung. */
export const sptDays = (s: Pick<SptInput, 'tgl_berangkat' | 'tgl_kembali'>) => Math.round((Date.parse(s.tgl_kembali) - Date.parse(s.tgl_berangkat)) / 864e5) + 1;

export interface SptPegawai { pegawai: string; spt: number; hari: number; total: number; cair: number; belum: number }
export interface SptRecap { spt: number; total: number; cair: number; belum: number; spt_belum: number; pegawai: SptPegawai[] }

/** Ringkasan kartu + rekap per pegawai (urut total terbesar). Nama pegawai dikelompokkan tanpa peduli huruf besar/kecil. */
export function sptRecap(list: Spt[]): SptRecap {
  const by = new Map<string, SptPegawai>();
  const r: SptRecap = { spt: list.length, total: 0, cair: 0, belum: 0, spt_belum: 0, pegawai: [] };
  for (const s of list) {
    const t = sptTotal(s); const done = !!s.tgl_cair;
    const k = s.pegawai.trim().toLowerCase();
    const p = by.get(k) ?? { pegawai: s.pegawai.trim(), spt: 0, hari: 0, total: 0, cair: 0, belum: 0 };
    p.spt++; p.hari += sptDays(s); p.total += t; if (done) p.cair += t; else p.belum += t;
    by.set(k, p);
    r.total += t; if (done) r.cair += t; else { r.belum += t; r.spt_belum++; }
  }
  r.pegawai = [...by.values()].sort((a, b) => b.total - a.total || a.pegawai.localeCompare(b.pegawai));
  return r;
}

/** Isian SPT yang terbaca dari PDF Surat Tugas; semua wajib diperiksa staf sebelum disimpan. */
export interface SuratTugasDraft {
  nomor_st: string; tanggal_st: string | null; kode_kegiatan: string; kegiatan: string; lokasi: string;
  tgl_berangkat: string | null; tgl_kembali: string | null; pegawai: string[];
}

const MON = ['jan', 'feb', 'mar', 'apr', 'mei', 'jun', 'jul', 'agu', 'sep', 'okt', 'nov', 'des'];
const mon = (w: string) => { const i = MON.indexOf(w.slice(0, 3).toLowerCase().replace('ags', 'agu')); return i < 0 ? null : i + 1; };
const iso = (y: number, m: number, d: number) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

/** "10 s.d. 11 Desember 2026", "30 November s.d. 2 Desember 2026", "10 Desember 2026" → [berangkat, kembali]. */
export function stDateRange(t: string): [string, string] | null {
  const m = /(\d{1,2})(?:\s+([A-Za-z]+))?(?:\s+(\d{4}))?\s*(?:s\.?\s*d\.?|sampai(?: dengan)?|-|–)\s*(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/i.exec(t);
  if (m) {
    const m2 = mon(m[5]); const y2 = +m[6]; const m1 = m[2] ? mon(m[2]) : m2;
    if (!m1 || !m2) return null;
    return [iso(m[3] ? +m[3] : m1 > m2 ? y2 - 1 : y2, m1, +m[1]), iso(y2, m2, +m[4])];
  }
  const one = /(\d{1,2})\s+([A-Za-z]+)\s+(\d{4})/.exec(t);
  const mm = one && mon(one[2]);
  return one && mm ? [iso(+one[3], mm, +one[1]), iso(+one[3], mm, +one[1])] : null;
}

/**
 * Baca teks PDF Surat Tugas SPEED BAKTI (tanpa AI/OCR): nomor, tanggal surat, kegiatan, tanggal, lokasi, dan nama pegawai
 * dari "Lampiran Surat Tugas Kolektif" (atau baris "Nama :" pada ST perorangan). Kode kegiatan diambil dari nama berkas.
 */
export function parseSuratTugas(lines: string[], filename: string): SuratTugasDraft {
  const all = lines.map((l) => l.replace(/\s+/g, ' ').trim());
  const nomor = all.map((l) => /^Nomor\s*:\s*(.+)$/i.exec(l)?.[1]).find(Boolean) ?? '';
  // Tanggal surat: "Jakarta, 2 Desember 2026" (kolektif) atau "Tanggal: 27 Oktober 2026" (perorangan/daftar nama).
  const signed = all.map((l) => /^[A-Za-z .]+,\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})$/.exec(l)?.[1] ?? /^Tanggal\s*:\s*(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i.exec(l)?.[1]).find(Boolean);
  // "Untuk : 1. …" satu baris, atau judul "Untuk" (kadang menempel di ujung baris sebelumnya) dengan butir 1 terpotong ke beberapa baris.
  const ui = all.findIndex((l) => /^Untuk\b|\sUntuk$/i.test(l));
  const untuk = ui < 0 ? '' : all.slice(ui).join(' ').replace(/^.*?\bUntuk\b/i, 'Untuk');
  const first = /^Untuk\s*:?\s*(?:1\.\s*)?(.+?)(?=\s+2\.\s|$)/i.exec(untuk)?.[1] ?? '';
  const kegiatan = first.split(/\s+pada tanggal\s+|\s+tanggal\s+/i)[0]!
    .replace(/^(menghadiri|melaksanakan|mengikuti)(\s+dan\s+(menghadiri|melaksanakan|mengikuti))?\s+/i, '').replace(/[.,;]\s*$/, '').trim();
  const range = stDateRange(/tanggal\s+(.+)/i.exec(first)?.[1] ?? '');
  const lokasi = /^.*\d{4}\s+di\s+(.+?)\.?$/i.exec(first)?.[1]?.trim() ?? '';
  const pegawai: string[] = [];
  const start = all.findIndex((l) => /^No\.?\s+Nama\b/i.test(l));
  if (start >= 0) {
    let afterRow = false;
    for (const l of all.slice(start + 1)) {
      const row = /^\d{1,3}\.\s+(.+?)\s+(?:\d{6,}|-)(?:\s|$)/.exec(l);
      if (row) { pegawai.push(row[1]!); afterRow = true; continue; }
      // Nama panjang yang terpotong ke baris tepat di bawahnya.
      if (/Direktur|Kepala|^(Pit|Plt|Catatan)\b/i.test(l)) break;
      if (afterRow && /^[A-Z][A-Za-z.' ]+$/.test(l)) pegawai[pegawai.length - 1] += ` ${l}`;
      afterRow = false;
    }
  } else {
    // ST dengan daftar "1. Nama : …" (tanpa lampiran); keterangan dalam kurung, mis. "(Peserta Eksternal)", dibuang.
    for (const l of all) { const n = /^(?:\d{1,3}\.\s*)?Nama\s*:\s*(.+)$/i.exec(l)?.[1]; if (n) pegawai.push(n.replace(/\s*\(.*\)\s*$/, '').trim()); }
  }
  const seen = new Set<string>();
  return {
    nomor_st: nomor.trim(), tanggal_st: signed ? stDateRange(signed)?.[0] ?? null : null,
    kode_kegiatan: /(?<![A-Za-z0-9])(\d{2}[A-Z]{4}\d{4})(?![A-Za-z0-9])/.exec(filename)?.[1] ?? '', kegiatan, lokasi,
    tgl_berangkat: range?.[0] ?? null, tgl_kembali: range?.[1] ?? null,
    pegawai: pegawai.filter((p) => { const k = p.toLowerCase(); if (seen.has(k)) return false; seen.add(k); return true; })
  };
}
