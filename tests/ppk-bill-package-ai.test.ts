import { beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type DB } from '../electron/main/db';
import { runMigrations } from '../electron/main/migrations';
import { seedDefaults } from '../electron/main/seed';
import { sqliteStore, type PpkStore } from '../electron/main/ppk/store';
import { packagePdf, readBillPackage, readProgress, transcribePackagePages } from '../electron/main/ppk/billPackage';
import { setPin } from '../electron/main/numbering/users';
import type { Actor } from '@shared/numbering';

/** PDF satu halaman tanpa teks = halaman hasil pindai. */
function blankPdf(): Buffer {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>'];
  let out = '%PDF-1.4\n'; const at: number[] = [];
  objs.forEach((o, i) => { at.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(out, 'latin1');
}

let db: DB; let s: PpkStore; let admin: Actor; let fy: string;
beforeEach(() => {
  db = openDatabase(':memory:'); runMigrations(db); seedDefaults(db); s = sqliteStore(db);
  admin = db.prepare("SELECT id, name, role FROM app_users WHERE role='admin'").get() as Actor;
  setPin(db, admin, admin.id, '12345678');
  fy = (db.prepare('SELECT id FROM ppk_fiscal_years WHERE year = 2026').get() as { id: string }).id;
});

describe('kemajuan membaca paket', () => {
  it('per berkas dan halaman selama dibaca, kosong lagi setelah selesai', async () => {
    const seen: unknown[] = [];
    const read = readBillPackage(s, admin, fy, { filename: 'a.pdf', content: blankPdf() });
    let done = false; void read.finally(() => { done = true; });
    while (!done) { const p = await readProgress(s, admin); if (p) seen.push(p); await new Promise((r) => setImmediate(r)); }
    await read;
    expect(seen[0]).toMatchObject({ file: 1, files: 1 });
    expect(await readProgress(s, admin)).toBeNull();
  });
});

describe('baca halaman pindai dengan AI (atas pilihan staf)', () => {
  it('halaman pindai dibaca ulang dari teks salinan AI dan ditandai', async () => {
    const r = await readBillPackage(s, admin, fy, { filename: 'Invoice Periode September 2026.pdf', content: blankPdf() });
    expect(r.scanned).toEqual([{ file: 'Invoice Periode September 2026.pdf', pages: [1] }]);
    expect(r.files).toEqual([{ name: 'Invoice Periode September 2026.pdf', pages: 1 }]);
    expect((await packagePdf(s, admin, r.token, 'Invoice Periode September 2026.pdf')).data.length).toBeGreaterThan(100);

    const sent: string[] = [];
    const after = await transcribePackagePages(s, admin, r.token, [{ file: 'Invoice Periode September 2026.pdf', page: 1, image: 'data:image/jpeg;base64,AAAA' }],
      async (img) => { sent.push(img); return 'INVOICE\nInvoice No INV-0099\nPERIODE: SEPTEMBER 2026\nJumlah Tagihan/Amount Total 1.110.000.000,-'; });
    expect(sent).toEqual(['data:image/jpeg;base64,AAAA']);
    expect(after.scanned).toEqual([]);
    expect(after.ai_pages).toEqual([{ file: 'Invoice Periode September 2026.pdf', pages: [1] }]);
    expect(after.values).toMatchObject({ bill_number: 'INV-0099', amount: 1_110_000_000, service_month: '2026-09' });
    expect(after.values.notes).toContain('dibaca AI');
    expect(after.sources.find((x) => x.field === 'amount')).toMatchObject({ doc: 'Invoice', pages: [1] });
  });

  it('halaman yang sudah bertek, paket orang lain, atau token salah ditolak', async () => {
    const r = await readBillPackage(s, admin, fy, { filename: 'a.pdf', content: blankPdf() });
    const ai = async () => 'x';
    await expect(transcribePackagePages(s, admin, r.token, [{ file: 'a.pdf', page: 2, image: 'data:image/jpeg;base64,AA' }], ai)).rejects.toThrow('bukan halaman pindai');
    await expect(transcribePackagePages(s, { ...admin, id: 'lain' }, r.token, [{ file: 'a.pdf', page: 1, image: 'data:image/jpeg;base64,AA' }], ai)).rejects.toThrow();
    await expect(packagePdf(s, admin, 'f'.repeat(32), 'a.pdf')).rejects.toThrow('kedaluwarsa');
  });
});
