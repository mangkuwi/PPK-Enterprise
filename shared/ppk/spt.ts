/** Rekap SPT (surat tugas perjalanan dinas) per pegawai dan uang perjalanan dinas yang sudah/belum cair. Murni. */

export interface SptInput {
  nomor_st: string; tanggal_st: string | null; kode_kegiatan: string; kegiatan: string; lokasi: string;
  tgl_berangkat: string; tgl_kembali: string; pegawai: string;
  uang_harian: number; uang_penginapan: number; uang_transport: number; uang_lain: number; catatan: string;
}
export interface Spt extends SptInput {
  id: string; tgl_cair: string | null; cair_by: string | null; version: number; created_by: string; created_at: string; updated_at: string;
}

export const SPT_UANG = [['uang_harian', 'Uang harian'], ['uang_penginapan', 'Penginapan'], ['uang_transport', 'Transport'], ['uang_lain', 'Lain-lain']] as const;

export const sptTotal = (s: Pick<SptInput, 'uang_harian' | 'uang_penginapan' | 'uang_transport' | 'uang_lain'>) => s.uang_harian + s.uang_penginapan + s.uang_transport + s.uang_lain;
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
