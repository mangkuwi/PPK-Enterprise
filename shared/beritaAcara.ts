/** Generator Berita Acara: model formulir, kategori, teks baku, tabel SLA, dan Excel Summary SLA (murni, tanpa DB). */
import type { DocStatus, DocumentRecord } from './types';
import type { Signoff } from './invitation';
import { formatDateID } from './date';

/** Penanda di form_values_json agar dokumen dikenali sebagai Berita Acara generator. */
export const BA_KEY = '__berita_acara';

export type BaKategori = 'verifikasi_rutin' | 'verifikasi_retro';
export const KATEGORI_LABEL: Record<BaKategori, string> = {
  verifikasi_rutin: 'BA Verifikasi Rutin (ada kontrak)',
  verifikasi_retro: 'BA Verifikasi Retro (layanan berjalan, belum ada kontrak)'
};

/** Persen ditulis seperti di Excel/BA: '99,50' (tanpa %). AP = persen pembayaran. */
export interface SlaRow { link: string; kapasitas: string; harga: number; slm: string; tercatat: string; final: string; ap: string }
/** Satu tabel per bulan (Retro beberapa bulan = beberapa tabel). bulan = 'YYYY-MM'. */
/** penyedia: isi kolom PENYEDIA tabel; kosong = singkatan penyedia (tab A) huruf besar. */
export interface SlaTabel { bulan: string; hub: string; penyedia?: string; rows: SlaRow[] }
/** Satu kolom tanda tangan. ppk = kolom Pejabat PPK (tanda tangan tersimpan dipasang di sini saat disetujui). */
export interface TtdCell { jabatan: string; nama: string; ppk?: boolean }

export interface BaForm {
  kategori: BaKategori;
  layanan: string; program: string; lokasi: string;
  /** Kosong = dihitung dari bulan tabel SLA. */
  periode: string;
  tanggal: string; media: string;
  penyedia: string; penyedia_singkat: string; surat_pesanan: string;
  /** Surat penyedia dan undangan BAKTI yang dirujuk di Dasar; kosong pada draf lama (sebelum isian ini ada). */
  rujukan?: Rujukan;
  judul: string; pembuka: string;
  dasar: string[]; objek: string[]; pembahasan: string[];
  hasil_pengantar: string; hasil: string[];
  sla_pengantar: string; sla: SlaTabel[];
  penutup: string[];
  ttd: TtdCell[];
}

export const RUJUKAN_KEYS = ['surat_nomor', 'surat_perihal', 'surat_tanggal', 'undangan_nomor', 'undangan_perihal', 'undangan_tanggal'] as const;
export type Rujukan = Record<(typeof RUJUKAN_KEYS)[number], string>;
export const emptyRujukan = (): Rujukan => Object.fromEntries(RUJUKAN_KEYS.map((k) => [k, ''])) as Rujukan;

// ---------- tanggal & terbilang ----------
const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
export const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const SATUAN = ['', 'Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan', 'Sepuluh', 'Sebelas'];
const isIso = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** 16 → 'Enam Belas', 2026 → 'Dua Ribu Dua Puluh Enam' (0 < n < 1.000.000). */
export function terbilang(n: number): string {
  if (n < 12) return SATUAN[n];
  if (n < 20) return `${SATUAN[n - 10]} Belas`;
  if (n < 100) return `${SATUAN[Math.floor(n / 10)]} Puluh ${terbilang(n % 10)}`.trim();
  if (n < 200) return `Seratus ${terbilang(n - 100)}`.trim();
  if (n < 1000) return `${SATUAN[Math.floor(n / 100)]} Ratus ${terbilang(n % 100)}`.trim();
  if (n < 2000) return `Seribu ${terbilang(n - 1000)}`.trim();
  return `${terbilang(Math.floor(n / 1000))} Ribu ${terbilang(n % 1000)}`.trim();
}

const bulanOf = (ym: string) => { const m = /^(\d{4})-(\d{2})$/.exec(ym); return m ? { y: Number(m[1]), m: Number(m[2]) } : null; };
export const bulanLabel = (ym: string) => { const b = bulanOf(ym); return b ? `${BULAN[b.m - 1]} ${b.y}` : ym; };
/** Jumlah hari bulan (pembagi harga sewa per hari). */
export const daysInMonth = (ym: string) => { const b = bulanOf(ym); return b ? new Date(Date.UTC(b.y, b.m, 0)).getUTCDate() : 30; };

/** Bulan tabel SLA → 'Oktober 2026' / 'Mei, Juni, dan Juli 2026' / 'Desember 2025 dan Januari 2026'. */
export function periodeDari(sla: SlaTabel[]): string {
  const ms = [...new Set(sla.map((t) => t.bulan).filter((x) => bulanOf(x)))].sort();
  if (!ms.length) return '';
  const years = new Set(ms.map((x) => x.slice(0, 4)));
  const names = ms.map((x) => (years.size === 1 ? BULAN[bulanOf(x)!.m - 1] : bulanLabel(x)));
  const joined = names.length === 1 ? names[0] : names.length === 2 ? `${names[0]} dan ${names[1]}` : `${names.slice(0, -1).join(', ')}, dan ${names[names.length - 1]}`;
  return years.size === 1 ? `${joined} ${ms[0].slice(0, 4)}` : joined;
}

// ---------- angka ----------
/** '99,50' / '99.5%' / '100' → bagian per sejuta (995000). Maks. 4 desimal. null = tidak valid. */
export function pctPpm(s: string): number | null {
  const m = /^(\d{1,3})(?:[.,](\d{1,4}))?$/.exec(s.trim().replace(/%$/, '').trim());
  if (!m) return null;
  const v = Number(m[1]) * 10000 + Number((m[2] ?? '').padEnd(4, '0'));
  return v <= 1_000_000 ? v : null;
}
/** 995000 → '99,50%' (desimal tetap). */
export const fmtPct = (s: string, dec: number) => { const p = pctPpm(s); return p == null ? s : `${(p / 10000).toFixed(dec).replace('.', ',')}%`; };
/** Rupiah penuh dengan titik ribuan (tidak pernah disingkat). */
export const rupiah = (n: number) => Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Pembayaran = Harga sewa × AP, dibulatkan ke rupiah terdekat (setengah ke atas). Integer, tanpa float. */
export function pembayaran(r: Pick<SlaRow, 'harga' | 'ap'>): number {
  const ap = pctPpm(r.ap);
  if (ap == null || !Number.isSafeInteger(r.harga)) return 0;
  return Number((BigInt(r.harga) * BigInt(ap) + 500_000n) / 1_000_000n);
}
export const hargaPerHari = (harga: number, bulan: string) => Math.round(harga / daysInMonth(bulan));
export const totalTabel = (t: SlaTabel) => t.rows.reduce((s, r) => s + pembayaran(r), 0);

// ---------- teks baku per kategori ----------
/** Penanda yang dapat dipakai di semua teks: {layanan} {program} {lokasi} {periode} {penyedia} {singkat} {surat_pesanan} {pekerjaan} {layanan_lengkap}.
 *  **tebal** dan *miring* dapat dipakai di semua teks. */
export const PENANDA = ['layanan', 'program', 'lokasi', 'periode', 'penyedia', 'singkat', 'surat_pesanan', 'pekerjaan', 'layanan_lengkap'] as const;

const TANGGAL_KALIMAT = 'Pada hari ini **{hari}**, tanggal **{tgl}** bulan **{bulan}** tahun **{tahun} ({tanggal})** {media}, telah dilaksanakan verifikasi pembahasan pekerjaan {pekerjaan}';
const BELUM = '…';

const TEKS: Record<BaKategori, Pick<BaForm, 'pembuka' | 'dasar' | 'objek' | 'pembahasan' | 'hasil'>> = {
  verifikasi_rutin: {
    pembuka: `${TANGGAL_KALIMAT} berdasarkan NMS BAKTI serta bukti dukung dalam bentuk Laporan Pekerjaan Periode {periode} (“**Laporan**”) oleh {penyedia} (“**Penyedia**”) sesuai Surat Pesanan {surat_pesanan}.`,
    dasar: [
      'Data *Service Level Agreement* (SLA) sistem Network Management System (NMS) BAKTI',
      'Surat dari {penyedia} dengan Nomor {surat_nomor} Perihal {surat_perihal} tanggal {surat_tanggal}.',
      'Laporan Prestasi Pekerjaan Periode {periode}.',
      'Undangan BAKTI Nomor {undangan_nomor} perihal {undangan_perihal} tanggal {undangan_tanggal}.'
    ],
    objek: ['Data SLA yang dihasilkan dari sistem NMS BAKTI', 'Bukti dukung yang disampaikan oleh Penyedia atas capaian SLA dalam rapat verifikasi', 'Laporan Periode {periode}'],
    pembahasan: [
      'Proses verifikasi menggunakan data SLA oleh sistem NMS BAKTI sebagai dasar perhitungan. Dalam hal terdapat perbedaan atau klarifikasi atas data tersebut, Penyedia menyampaikan bukti dukung (*evidence*) berupa log gangguan, berita acara insiden, maupun dokumen teknis lainnya untuk dilakukan pembahasan dan konfirmasi bersama.',
      'Pekerjaan {pekerjaan}.',
      'Data detail perhitungan kapasitas, *SLA*, dan *trouble ticket* sebagai bukti dukung disampaikan dalam Laporan.'
    ],
    hasil: [
      'Data SLA yang digunakan dalam verifikasi bersumber dari NMS BAKTI dan telah dikonfirmasi bersama dengan bukti dukung yang disampaikan oleh Penyedia dalam verifikasi.',
      'BAKTI dan Penyedia sepakat atas hasil verifikasi SLA.',
      'Permasalahan gangguan layanan (*trouble ticket*) telah dijelaskan oleh {singkat} dan disertai bukti pendukung.'
    ]
  },
  verifikasi_retro: {
    pembuka: `${TANGGAL_KALIMAT} berdasarkan NMS BAKTI serta bukti dukung dalam bentuk Laporan Pekerjaan Periode {periode} oleh {penyedia} ({singkat}) (“**Penyedia**”).`,
    dasar: [
      'Surat Keputusan Kuasa Pengguna Anggaran BAKTI Nomor 40 Tahun 2026 tentang Pelaksanaan Kontraktual Program Penyediaan Infrastruktur Tahun Anggaran 2026 tanggal 6 Agustus 2026.',
      'Surat {singkat} dengan Nomor {surat_nomor} Perihal {surat_perihal} tanggal {surat_tanggal}.',
      'Laporan Prestasi Pekerjaan Periode {periode}.',
      'Undangan BAKTI Nomor {undangan_nomor} perihal {undangan_perihal} tanggal {undangan_tanggal}.'
    ],
    objek: ['Laporan Periode {periode} beserta lampiran pendukung', 'Diskusi antara BAKTI dan Penyedia'],
    pembahasan: ['Pekerjaan {pekerjaan}.', 'Data detail perhitungan Kapasitas, *SLA Availability*, dan *trouble ticket* disampaikan dalam lampiran dokumen terverifikasi.'],
    hasil: ['Laporan SLA untuk Layanan {layanan} telah sesuai dengan metode penghitungan SLA.', 'Laporan Pekerjaan Layanan {layanan} Periode {periode} telah dijelaskan oleh {singkat} dan disertai bukti pendukung.']
  }
};

/** Ganti kategori: teks baku kategori itu menggantikan teks kategori sebelumnya; isian lain tetap. */
export const withKategori = (f: BaForm, k: BaKategori): BaForm => ({ ...f, kategori: k, ...structuredClone(TEKS[k]) });

export function emptyBa(o: { tanggal: string; kategori?: BaKategori; ppk_nama?: string; ppk_jabatan?: string }): BaForm {
  const k = o.kategori ?? 'verifikasi_rutin';
  return {
    kategori: k, layanan: 'IP Transit', program: 'SATRIA 1', lokasi: '', periode: '', tanggal: o.tanggal, media: 'secara virtual via Zoom Meeting',
    penyedia: '', penyedia_singkat: '', surat_pesanan: '', rujukan: emptyRujukan(),
    judul: 'BERITA ACARA VERIFIKASI\nLAYANAN {layanan} UNTUK MENDUKUNG {program}\n{lokasi}\nPERIODE {periode}',
    ...structuredClone(TEKS[k]),
    hasil_pengantar: 'Setelah dilakukan pembahasan dan pemeriksaan dokumen oleh Tim Verifikasi BAKTI bersama perwakilan dari {singkat}, disimpulkan bahwa:',
    sla_pengantar: 'Hasil pembahasan dan verifikasi SLA adalah sebagai berikut:',
    sla: [],
    penutup: [
      'Berdasarkan hal-hal tersebut di atas, BAKTI dan PENYEDIA telah melakukan pembahasan dan menyepakati hasil verifikasi atas {layanan_lengkap} oleh {penyedia} Periode {periode}, serta mendokumentasikannya dalam Berita Acara Verifikasi.',
      'Demikian Berita Acara Verifikasi atas Laporan {layanan_lengkap} oleh {penyedia} Periode {periode} ini dibuat dengan sebenarnya dan ditandatangani oleh para pihak untuk dipergunakan sebagaimana mestinya.'
    ],
    ttd: [
      { jabatan: 'BAKTI', nama: '' }, { jabatan: 'Tenaga Ahli', nama: '' }, { jabatan: 'Tenaga Ahli', nama: '' },
      { jabatan: o.ppk_jabatan || 'PPK', nama: o.ppk_nama ?? '', ppk: true }, { jabatan: '{penyedia}', nama: '' }, { jabatan: '{penyedia}', nama: '' }
    ]
  };
}

// ---------- penanda & teks kaya ----------
export const periodeOf = (f: BaForm) => f.periode.trim() || periodeDari(f.sla);

export function context(f: BaForm): Record<string, string> {
  const layanan_lengkap = `Layanan ${f.layanan.trim()} untuk Mendukung ${f.program.trim()}`;
  const d = isIso(f.tanggal) ? f.tanggal.split('-').map(Number) : null;
  return {
    layanan: f.layanan.trim(), program: f.program.trim(), lokasi: f.lokasi.trim(), periode: periodeOf(f),
    penyedia: f.penyedia.trim(), singkat: f.penyedia_singkat.trim(), surat_pesanan: f.surat_pesanan.trim(),
    layanan_lengkap, pekerjaan: f.lokasi.trim() ? `${layanan_lengkap} di ${f.lokasi.trim()}` : layanan_lengkap,
    media: f.media.trim(),
    ...Object.fromEntries(RUJUKAN_KEYS.map((k) => { const v = f.rujukan?.[k]?.trim() ?? ''; return [k, k.endsWith('_tanggal') ? (isIso(v) ? formatDateID(v) : v) : v]; })),
    hari: d ? HARI[new Date(`${f.tanggal}T00:00:00Z`).getUTCDay()] : '', tgl: d ? terbilang(d[2]) : '', bulan: d ? BULAN[d[1] - 1] : '',
    tahun: d ? terbilang(d[0]) : '', tanggal: d ? `${String(d[2]).padStart(2, '0')}-${String(d[1]).padStart(2, '0')}-${d[0]}` : ''
  };
}

/** Ganti {penanda}; penanda yang tidak dikenal dibiarkan apa adanya (ditandai oleh validasi). */
export const fillText = (s: string, ctx: Record<string, string>) => s.replace(/\{([a-z_]+)\}/g, (m, k: string) => (k in ctx ? ctx[k] : m));
const unknownTokens = (s: string, ctx: Record<string, string>) => [...s.matchAll(/\{([a-z_]+)\}/g)].map((m) => m[1]).filter((k) => !(k in ctx));

export interface Seg { text: string; b?: boolean; i?: boolean }
/** '**tebal** dan *miring*' → potongan teks bergaya. */
export function richSegments(s: string): Seg[] {
  const out: Seg[] = [];
  for (const part of s.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/)) {
    if (!part) continue;
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) out.push({ text: part.slice(2, -2), b: true });
    else if (part.startsWith('*') && part.endsWith('*') && part.length > 2) out.push({ text: part.slice(1, -1), i: true });
    else out.push({ text: part });
  }
  return out;
}

const textFields = (f: BaForm): Array<[string, string]> => [
  ['Judul', f.judul], ['Kalimat pembuka', f.pembuka], ['Pengantar hasil', f.hasil_pengantar], ['Pengantar tabel SLA', f.sla_pengantar],
  ...f.dasar.map((x, i): [string, string] => [`Dasar kegiatan ${i + 1}`, x]), ...f.objek.map((x, i): [string, string] => [`Objek verifikasi ${i + 1}`, x]),
  ...f.pembahasan.map((x, i): [string, string] => [`Pembahasan ${i + 1}`, x]), ...f.hasil.map((x, i): [string, string] => [`Hasil verifikasi ${i + 1}`, x]),
  ...f.penutup.map((x, i): [string, string] => [`Penutup ${i + 1}`, x]), ...f.ttd.map((x, i): [string, string] => [`Jabatan kolom tanda tangan ${i + 1}`, x.jabatan])
];

/** Pesan kesalahan isian (kosong = siap dibuat). */
export function validateBa(f: BaForm): string[] {
  const e: string[] = [];
  const ctx = context(f);
  if (!isIso(f.tanggal)) e.push('Tanggal verifikasi wajib diisi.');
  if (!f.layanan.trim()) e.push('Layanan wajib diisi (mis. IP Transit / IP HUB).');
  if (!f.lokasi.trim()) e.push('Lokasi wajib diisi (mis. Ambon, Timika, dan Manokwari).');
  if (!f.penyedia.trim() || !f.penyedia_singkat.trim()) e.push('Nama penyedia dan singkatannya wajib diisi.');
  if (!periodeOf(f)) e.push('Periode wajib diisi, atau tambahkan tabel SLA bulanan.');
  if (f.kategori === 'verifikasi_rutin' && f.pembuka.includes('{surat_pesanan}') && !f.surat_pesanan.trim()) e.push('BA Rutin: isi Surat Pesanan/kontrak (nama dan nomor).');
  if (!f.sla.length) e.push('Tambahkan minimal satu tabel SLA.');
  f.sla.forEach((t, ti) => {
    const n = `Tabel SLA ${ti + 1}`;
    if (!bulanOf(t.bulan)) e.push(`${n}: bulan belum dipilih.`);
    if (!t.rows.length) e.push(`${n}: belum ada baris.`);
    t.rows.forEach((r, i) => {
      if (!r.link.trim()) e.push(`${n} baris ${i + 1}: link/gateway kosong.`);
      if (!Number.isSafeInteger(r.harga) || r.harga <= 0) e.push(`${n} baris ${i + 1}: harga sewa harus rupiah bulat lebih dari 0.`);
      for (const [k, label] of [['slm', 'SLM'], ['tercatat', 'SLA tercatat'], ['final', 'SLA final'], ['ap', 'AP']] as const)
        if (pctPpm(r[k]) == null) e.push(`${n} baris ${i + 1}: ${label} harus persen 0–100, mis. 99,50.`);
    });
  });
  const named = f.ttd.filter((c) => c.jabatan.trim() || c.nama.trim());
  if (!named.length) e.push('Tambahkan minimal satu kolom tanda tangan.');
  const ppk = f.ttd.filter((c) => c.ppk);
  if (ppk.length !== 1) e.push('Tandai tepat satu kolom tanda tangan sebagai Pejabat PPK.');
  else if (!ppk[0].nama.trim()) e.push('Nama Pejabat PPK di kolom tanda tangan wajib diisi.');
  const kosong = RUJUKAN_KEYS.filter((k) => !ctx[k] && textFields(f).some(([, s]) => s.includes(`{${k}}`)));
  if (kosong.some((k) => k.startsWith('surat_'))) e.push('Surat penyedia: lengkapi nomor, perihal, dan tanggal (tab B).');
  if (kosong.some((k) => k.startsWith('undangan_'))) e.push('Undangan BAKTI: lengkapi nomor, perihal, dan tanggal (tab B).');
  for (const [label, s] of textFields(f)) {
    if (s.includes(BELUM)) e.push(`${label}: lengkapi bagian bertanda ${BELUM}.`);
    const u = unknownTokens(s, ctx);
    if (u.length) e.push(`${label}: penanda {${u.join('}, {')}} tidak dikenal.`);
  }
  return e;
}

export function parseBa(json: unknown): BaForm | null {
  const v = (json as Record<string, unknown> | null)?.[BA_KEY];
  if (typeof v !== 'string') return null;
  try { return JSON.parse(v) as BaForm; } catch { return null; }
}

/** Kolom Pejabat PPK (yang menyetujui). */
export const ppkCell = (f: BaForm) => f.ttd.find((c) => c.ppk) ?? null;
/** Judul arsip: 'BA Verifikasi Rutin IP Transit Telkom Oktober 2026'. */
export const baTitle = (f: BaForm) =>
  [f.kategori === 'verifikasi_retro' ? 'BA Verifikasi Retro' : 'BA Verifikasi', f.layanan.trim(), f.penyedia_singkat.trim(), periodeOf(f)].filter(Boolean).join(' ');

export interface BaSummary { id: string; letter_number: string; status: DocStatus; updated_at: string; judul: string; kategori: BaKategori; penyedia: string; tanggal: string; menunggu: 'ttd' | null }
export interface BaDetail { document: DocumentRecord; form: BaForm; number: { id: string; number_text: string; number_date: string; status: string; source?: string } | null; signoffs: Signoff[] }

// ---------- Excel Summary SLA ----------
const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
const pctFromCell = (v: unknown, dec: number): string => {
  if (typeof v === 'number') return (v <= 1.5 ? v * 100 : v).toFixed(dec).replace(/\.?0+$/, '').replace('.', ',');
  return String(v ?? '').trim().replace(/%$/, '');
};
const BULAN_LC = BULAN.map((b) => b.toLowerCase());

/** Tabel SLA dari lembar "Summary SLA" (kolom PENYEDIA, IP-HUB, LINK/GATEWAY, KAPASITAS, Harga sewa, SLM, SLA Tercatat/Final/AP).
 *  Satu lembar bisa memuat beberapa blok bulan berdampingan; tiap blok menjadi satu tabel. */
export function slaFromSheets(sheets: Array<{ name: string; rows: Array<Array<string | number | null>> }>): Array<SlaTabel & { sumber: string }> {
  const out: Array<SlaTabel & { sumber: string }> = [];
  for (const sh of sheets) {
    const R = sh.rows;
    R.forEach((row, r) => row.forEach((cell, c) => {
      if (norm(cell) !== 'penyedia') return;
      const label = norm(R[r - 1]?.[c]).split(' ');
      const mi = BULAN_LC.indexOf(label[0]); const y = Number(label[1]);
      const bulan = mi >= 0 && y > 2000 ? `${y}-${String(mi + 1).padStart(2, '0')}` : '';
      // Blok berikutnya di baris yang sama (bulan pembanding) tidak ikut terbaca.
      const next = row.findIndex((x, k) => k > c && norm(x) === 'penyedia');
      const end = next > 0 ? next : c + 14;
      const find = (names: string[], rows = [r]) => {
        for (const rr of rows) for (let k = c; k < end; k++) if (names.includes(norm(R[rr]?.[k]))) return { r: rr, c: k };
        return null;
      };
      const hub = find(['ip-hub', 'ip hub', 'hub']); const link = find(['link', 'gateway']); const kap = find(['kapasitas']);
      const harga = find(['harga sewa']); const slm = find(['slm']);
      const sub = [r, r + 1];
      const terc = find(['tercatat', 'verifikasi'], sub); const fin = find(['final'], sub); const ap = find(['ap'], sub);
      if (!link || !harga || !ap) return;
      const start = Math.max(r, terc?.r ?? r, fin?.r ?? r, ap.r) + 1;
      const rows: SlaRow[] = []; let hubVal = ''; let penyediaVal = '';
      for (let rr = start; rr < R.length; rr++) {
        const x = R[rr] ?? [];
        if (norm(x[link.c]) === '' && typeof x[harga.c] !== 'number') break;
        if (x[c] != null && String(x[c]).trim()) penyediaVal = String(x[c]).trim();
        if (hub && x[hub.c] != null && String(x[hub.c]).trim()) hubVal = String(x[hub.c]).trim();
        const h = x[harga.c];
        const finV = fin ? x[fin.c] : terc ? x[terc.c] : null;
        rows.push({
          link: String(x[link.c] ?? '').trim(), kapasitas: kap ? String(x[kap.c] ?? '').trim() : '',
          harga: typeof h === 'number' ? Math.round(h) : Number(String(h ?? '').replace(/\D/g, '')) || 0,
          slm: slm ? pctFromCell(x[slm.c], 2) : '99,50',
          tercatat: pctFromCell(terc ? x[terc.c] : finV, 4), final: pctFromCell(finV, 2), ap: pctFromCell(x[ap.c], 2)
        });
      }
      if (rows.length) out.push({ bulan, hub: hubVal, penyedia: penyediaVal, rows, sumber: `${sh.name} · ${bulan ? bulanLabel(bulan) : 'bulan tidak terbaca'}` });
    }));
  }
  return out;
}
