/** Spesimen paraf / tanda tangan milik akun. Hanya pemilik yang mengunggah; unggah ulang menonaktifkan yang lama; tidak pernah dihapus. */
import { createHash, randomUUID } from 'node:crypto';
import type { DB } from '../db';
import type { Actor } from '@shared/numbering';
import type { BankSignature, Specimen } from '@shared/invitation';
import { audit } from '../numbering/audit';
import { parseImage } from '../image';

const MAX = 1024 * 1024;
const MAGIC: Record<string, number[]> = { 'image/png': [0x89, 0x50, 0x4e, 0x47], 'image/jpeg': [0xff, 0xd8, 0xff] };

/** Validasi gambar unggahan (PNG/JPG asli, ≤1 MB, ukuran wajar). */
function checkImage(dataUrl: string) {
  const mime = /^data:(image\/(?:png|jpeg));base64,/i.exec(dataUrl)?.[1]?.toLowerCase();
  const img = mime ? parseImage(dataUrl) : null;
  if (!mime || !img || !MAGIC[mime].every((b, i) => img.data[i] === b)) throw new Error('Berkas harus gambar PNG atau JPG.');
  if (img.data.length > MAX) throw new Error('Gambar terlalu besar (maks. 1 MB).');
  if (img.width < 20 || img.height < 10 || img.width > 4000 || img.height > 4000) throw new Error('Ukuran gambar tidak wajar (20–4000 piksel).');
  return { mime, img, sha: createHash('sha256').update(img.data).digest('hex') };
}

export function uploadSpecimen(db: DB, actor: Actor, kind: 'paraf' | 'ttd', dataUrl: string): Specimen {
  const { mime, img, sha } = checkImage(dataUrl);
  const id = randomUUID(); const ts = new Date().toISOString();
  db.transaction(() => {
    db.prepare("UPDATE signature_specimens SET revoked_at=?, revoked_by=?, revoked_reason='Diganti spesimen baru' WHERE user_id=? AND kind=? AND revoked_at IS NULL").run(ts, actor.name, actor.id, kind);
    db.prepare('INSERT INTO signature_specimens (id, user_id, user_name, kind, mime, image, sha256, created_at) VALUES (?,?,?,?,?,?,?,?)').run(id, actor.id, actor.name, kind, mime, img.data, sha, ts);
    audit(db, actor, 'signature.upload', 'signature', id, { kind, sha256: sha });
  })();
  return { id, user_id: actor.id, user_name: actor.name, kind, created_at: ts };
}

/** TTD gambar manual (mouse/jari) saat menyetujui surat. simpan: jadi TTD tersimpan baru (yang lama nonaktif).
 *  Tanpa simpan: disimpan sebagai spesimen yang langsung nonaktif, hanya untuk surat ini (tanpa migrasi; tabel sudah ada). */
export function drawnSpecimen(db: DB, actor: Actor, dataUrl: string, simpan: boolean): string {
  if (simpan) return uploadSpecimen(db, actor, 'ttd', dataUrl).id;
  const { mime, img, sha } = checkImage(dataUrl);
  const id = randomUUID(); const ts = new Date().toISOString();
  db.prepare("INSERT INTO signature_specimens (id, user_id, user_name, kind, mime, image, sha256, created_at, revoked_at, revoked_by, revoked_reason) VALUES (?,?,?,'ttd',?,?,?,?,?,?,'TTD gambar manual sekali pakai')")
    .run(id, actor.id, actor.name, mime, img.data, sha, ts, ts, actor.name);
  audit(db, actor, 'signature.draw', 'signature', id, { kind: 'ttd', sha256: sha });
  return id;
}

/** Spesimen aktif milik pengguna sendiri, dengan gambar untuk pratinjau. */
export function mySpecimens(db: DB, actor: Actor): Specimen[] {
  return (db.prepare('SELECT id, user_id, user_name, kind, mime, image, created_at FROM signature_specimens WHERE user_id=? AND revoked_at IS NULL').all(actor.id) as Array<Specimen & { mime: string; image: Uint8Array }>)
    .map(({ mime, image, ...r }) => ({ ...r, data_url: `data:${mime};base64,${Buffer.from(image).toString('base64')}` }));
}

/** Daftar untuk administrator (tanpa gambar). */
export function allSpecimens(db: DB, actor: Actor): Specimen[] {
  if (actor.role !== 'admin') throw new Error('Hanya administrator yang dapat melihat daftar spesimen.');
  return db.prepare('SELECT id, user_id, user_name, kind, created_at FROM signature_specimens WHERE revoked_at IS NULL ORDER BY user_name, kind').all() as Specimen[];
}

/** Nonaktifkan: pemilik sendiri, atau administrator (mis. staf pindah tugas) dengan alasan. */
export function revokeSpecimen(db: DB, actor: Actor, id: string, reason: string) {
  const r = db.prepare('SELECT user_id, kind, revoked_at FROM signature_specimens WHERE id=?').get(id) as { user_id: string; kind: string; revoked_at: string | null } | undefined;
  if (!r || r.revoked_at) throw new Error('Spesimen tidak ditemukan atau sudah nonaktif.');
  if (r.user_id !== actor.id && actor.role !== 'admin') throw new Error('Hanya pemilik atau administrator yang dapat menonaktifkan spesimen.');
  if (!reason.trim()) throw new Error('Tuliskan alasan.');
  db.prepare('UPDATE signature_specimens SET revoked_at=?, revoked_by=?, revoked_reason=? WHERE id=?').run(new Date().toISOString(), actor.name, reason.trim(), id);
  audit(db, actor, 'signature.revoke', 'signature', id, { kind: r.kind, owner: r.user_id, reason: reason.trim() });
}

/** Catat pemakaian di modul Tempel TTD. Spesimen pribadi hanya milik sendiri; tanda tangan tampungan harus aktif. */
export function logStamp(db: DB, actor: Actor, i: { specimen_ids: string[]; bank_ids?: string[]; other_images: number; filename: string; pages: number[] }) {
  const specimen_ids = [...new Set(i.specimen_ids)]; const bank_ids = [...new Set(i.bank_ids ?? [])];
  for (const id of specimen_ids) {
    const r = db.prepare('SELECT user_id FROM signature_specimens WHERE id=? AND revoked_at IS NULL').get(id) as { user_id: string } | undefined;
    if (!r || r.user_id !== actor.id) throw new Error('Spesimen tidak ditemukan atau bukan milik Anda.');
  }
  for (const id of bank_ids) if (!db.prepare('SELECT 1 FROM signature_bank WHERE id=? AND archived_at IS NULL').get(id)) throw new Error('Tanda tangan di tampungan tidak ditemukan atau sudah diarsipkan.');
  audit(db, actor, 'signature.stamp', 'signature', specimen_ids[0] ?? bank_ids[0] ?? null, { ...i, specimen_ids, bank_ids });
}

/** Tampungan bersama: aktif, dengan gambar. Semua akun yang masuk boleh memakai; setiap pemakaian dicatat (logStamp). */
export function bankList(db: DB): BankSignature[] {
  return (db.prepare('SELECT id, nama, jabatan, mime, image, created_by_name, created_at FROM signature_bank WHERE archived_at IS NULL ORDER BY nama').all() as Array<Omit<BankSignature, 'data_url'> & { mime: string; image: Uint8Array }>)
    .map(({ mime, image, ...r }) => ({ ...r, data_url: `data:${mime};base64,${Buffer.from(image).toString('base64')}` }));
}

const adminOnly = (actor: Actor) => { if (actor.role !== 'admin') throw new Error('Hanya administrator yang dapat mengelola tampungan tanda tangan.'); };

export function bankAdd(db: DB, actor: Actor, i: { nama: string; jabatan: string; data_url: string }): string {
  adminOnly(actor);
  if (!i.nama.trim()) throw new Error('Tuliskan nama pemilik tanda tangan.');
  const { mime, img, sha } = checkImage(i.data_url);
  const id = randomUUID();
  db.transaction(() => {
    db.prepare('INSERT INTO signature_bank (id, nama, jabatan, mime, image, sha256, created_by, created_by_name, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(id, i.nama.trim(), i.jabatan.trim(), mime, img.data, sha, actor.id, actor.name, new Date().toISOString());
    audit(db, actor, 'signature.bank.add', 'signature_bank', id, { nama: i.nama.trim(), jabatan: i.jabatan.trim(), sha256: sha });
  })();
  return id;
}

export function bankArchive(db: DB, actor: Actor, id: string, reason: string) {
  adminOnly(actor);
  if (!reason.trim()) throw new Error('Tuliskan alasan.');
  const r = db.prepare('UPDATE signature_bank SET archived_at=?, archived_by=?, archive_reason=? WHERE id=? AND archived_at IS NULL').run(new Date().toISOString(), actor.name, reason.trim(), id);
  if (!r.changes) throw new Error('Tanda tangan tidak ditemukan atau sudah diarsipkan.');
  audit(db, actor, 'signature.bank.archive', 'signature_bank', id, { reason: reason.trim() });
}
