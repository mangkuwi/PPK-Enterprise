import { randomUUID } from 'node:crypto';
import type { Actor } from '@shared/numbering';
import { jakartaToday } from '@shared/date';
import { parseSuratTugas, type Spt, type SptInput, type SuratTugasDraft } from '@shared/ppk/spt';
import { textLines } from '@shared/ppk/agendaMessage';
import { extractMetrics } from '../pdf-metrics';
import type { PpkStore } from './store';
import { PpkError, ppkAudit, requirePpk } from './access';
import { date, rupiah, text } from './validate';

const now = () => new Date().toISOString();
const COLS = 'id, nomor_st, tanggal_st, kode_kegiatan, kegiatan, lokasi, tgl_berangkat, tgl_kembali, pegawai, uang_harian, uang_rapat, uang_penginapan, uang_transport, uang_lain, catatan, tgl_cair, cair_by, version, created_by, created_at, updated_at';

function clean(i: SptInput): SptInput {
  const v: SptInput = {
    nomor_st: text(i.nomor_st, 'Nomor ST', { required: true, max: 120 }), tanggal_st: date(i.tanggal_st, 'Tanggal ST', false),
    kode_kegiatan: text(i.kode_kegiatan, 'Kode kegiatan', { max: 40 }), kegiatan: text(i.kegiatan, 'Kegiatan', { required: true, max: 500 }),
    lokasi: text(i.lokasi, 'Lokasi', { max: 200 }), tgl_berangkat: date(i.tgl_berangkat, 'Tanggal berangkat')!, tgl_kembali: date(i.tgl_kembali, 'Tanggal kembali')!,
    pegawai: text(i.pegawai, 'Nama pegawai', { required: true, max: 120 }).replace(/\s+/g, ' '),
    uang_harian: rupiah(i.uang_harian, 'Uang harian'), uang_rapat: rupiah(i.uang_rapat ?? 0, 'Uang rapat'), uang_penginapan: rupiah(i.uang_penginapan, 'Uang penginapan'),
    uang_transport: rupiah(i.uang_transport, 'Uang transport'), uang_lain: rupiah(i.uang_lain, 'Uang lain-lain'), catatan: text(i.catatan, 'Catatan', { max: 1000 })
  };
  if (v.tgl_kembali < v.tgl_berangkat) throw new PpkError('INVALID', 'Tanggal kembali tidak boleh sebelum tanggal berangkat.');
  return v;
}

/** SPT yang belum diarsipkan pada satu tahun (menurut tanggal berangkat), terbaru dulu. */
export async function listSpt(s: PpkStore, actor: Actor, year: number): Promise<Spt[]> {
  await requirePpk(s, actor, 'read');
  return s.all<Spt>(`SELECT ${COLS} FROM ppk_spt WHERE archived_at IS NULL AND tgl_berangkat >= ? AND tgl_berangkat <= ? ORDER BY tgl_berangkat DESC, nomor_st, pegawai`,
    [`${year}-01-01`, `${year}-12-31`]);
}

async function getSpt(s: PpkStore, id: string): Promise<Spt> {
  const r = await s.get<Spt>(`SELECT ${COLS} FROM ppk_spt WHERE id = ?`, [id]);
  if (!r) throw new PpkError('NOT_FOUND', 'SPT tidak ditemukan.');
  return r;
}

/** Satu baris = satu pegawai pada satu surat tugas. Nomor ST + nama pegawai yang sama ditolak (DUPLICATE; impor melewatinya). */
export async function saveSpt(s: PpkStore, actor: Actor, id: string | null, version: number | null, input: SptInput): Promise<Spt> {
  const v = clean(input);
  const sid = id ?? randomUUID();
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    const dup = await t.get('SELECT id FROM ppk_spt WHERE archived_at IS NULL AND lower(nomor_st) = lower(?) AND lower(pegawai) = lower(?) AND id <> ?', [v.nomor_st, v.pegawai, sid]);
    if (dup) throw new PpkError('DUPLICATE', `SPT ${v.nomor_st} untuk ${v.pegawai} sudah ada.`);
    const vals = [v.nomor_st, v.tanggal_st, v.kode_kegiatan, v.kegiatan, v.lokasi, v.tgl_berangkat, v.tgl_kembali, v.pegawai, v.uang_harian, v.uang_rapat, v.uang_penginapan, v.uang_transport, v.uang_lain, v.catatan];
    if (!id) {
      await t.run(`INSERT INTO ppk_spt (id, nomor_st, tanggal_st, kode_kegiatan, kegiatan, lokasi, tgl_berangkat, tgl_kembali, pegawai, uang_harian, uang_rapat, uang_penginapan, uang_transport, uang_lain, catatan,
        created_by, created_at, updated_by, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, [sid, ...vals, actor.name, now(), actor.name, now()]);
      await ppkAudit(t, actor, 'spt.create', 'ppk_spt', sid, { after: v });
      return;
    }
    const before = await t.get<SptInput & { archived_at: string | null }>(`SELECT ${COLS}, archived_at FROM ppk_spt WHERE id = ?`, [id]);
    if (!before || before.archived_at) throw new PpkError('NOT_FOUND', 'SPT tidak ditemukan.');
    const r = await t.run(`UPDATE ppk_spt SET nomor_st = ?, tanggal_st = ?, kode_kegiatan = ?, kegiatan = ?, lokasi = ?, tgl_berangkat = ?, tgl_kembali = ?, pegawai = ?,
      uang_harian = ?, uang_rapat = ?, uang_penginapan = ?, uang_transport = ?, uang_lain = ?, catatan = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND version = ?`,
    [...vals, actor.name, now(), id, version]);
    if (!r.changes) throw new PpkError('CONFLICT', 'SPT sudah diubah pengguna lain. Muat ulang lalu coba lagi.');
    await ppkAudit(t, actor, 'spt.update', 'ppk_spt', id, { before, after: v });
  });
  return getSpt(s, sid);
}

/** Centang cair (tanggal cair, bawaan hari ini) atau batalkan centang (tgl_cair = null). */
export async function setSptCair(s: PpkStore, actor: Actor, ids: string[], tglCair: string | null): Promise<number> {
  const tgl = tglCair === null ? null : date(tglCair || jakartaToday(), 'Tanggal cair');
  let n = 0;
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    for (const id of ids) {
      const b = await t.get<{ tgl_cair: string | null; archived_at: string | null }>('SELECT tgl_cair, archived_at FROM ppk_spt WHERE id = ?', [id]);
      if (!b || b.archived_at) throw new PpkError('NOT_FOUND', 'SPT tidak ditemukan.');
      if (b.tgl_cair === tgl) continue;
      await t.run('UPDATE ppk_spt SET tgl_cair = ?, cair_by = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ?', [tgl, tgl ? actor.name : null, actor.name, now(), id]);
      await ppkAudit(t, actor, tgl ? 'spt.cair' : 'spt.belum_cair', 'ppk_spt', id, { before: { tgl_cair: b.tgl_cair }, after: { tgl_cair: tgl } });
      n++;
    }
  });
  return n;
}

export async function archiveSpt(s: PpkStore, actor: Actor, id: string): Promise<void> {
  await s.tx(async (t) => {
    await requirePpk(t, actor, 'write');
    const r = await t.run('UPDATE ppk_spt SET archived_at = ?, archived_by = ?, version = version + 1, updated_by = ?, updated_at = ? WHERE id = ? AND archived_at IS NULL', [now(), actor.name, actor.name, now(), id]);
    if (!r.changes) throw new PpkError('NOT_FOUND', 'SPT tidak ditemukan.');
    await ppkAudit(t, actor, 'spt.archive', 'ppk_spt', id, {});
  });
}

/** Baca PDF Surat Tugas (lapisan teks, tanpa AI/OCR) → usulan isian. PDF tidak disimpan. null = PDF hasil pindai / bukan surat tugas. */
export async function readSuratTugasPdf(s: PpkStore, actor: Actor, f: { filename: string; content: Buffer }): Promise<SuratTugasDraft | null> {
  await requirePpk(s, actor, 'write');
  let lines: string[];
  try {
    const pages = await extractMetrics(new Uint8Array(f.content));
    lines = textLines(pages.flatMap((p) => p.text.map((t) => ({ ...t, page: p.page }))));
  } catch { throw new PpkError('INVALID', 'PDF tidak bisa dibaca (rusak atau terkunci).'); }
  const d = parseSuratTugas(lines, f.filename);
  return d.nomor_st || d.pegawai.length ? d : null;
}
