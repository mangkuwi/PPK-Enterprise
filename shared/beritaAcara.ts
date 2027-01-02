/** Generator Berita Acara: model formulir, kategori, teks baku, tabel SLA, dan Excel Summary SLA (murni, tanpa DB). */
import type { DocStatus, DocumentRecord } from './types';
import type { Signoff } from './invitation';
import type { Lampiran } from './baOtomatis';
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
/** tgl_awal/tgl_akhir: periode sebagian bulan (mis. 16 dan 25 Desember); kosong = sebulan penuh. */
export interface SlaTabel extends Periode { hub: string; penyedia?: string; rows: SlaRow[] }
export interface Periode { bulan: string; tgl_awal?: number; tgl_akhir?: number }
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
  /** Halaman lampiran (gambar SLA NMS, chargeable, excluded) dari Excel SLA. */
  lampiran?: Lampiran | null;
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

/** Periode sebagian bulan? (1 s.d. akhir bulan dianggap sebulan penuh) */
export const sebagian = (p: Periode) => p.tgl_awal != null && p.tgl_akhir != null && !(p.tgl_awal === 1 && p.tgl_akhir === daysInMonth(p.bulan));
/** 'Desember 2026' atau '16-25 Desember 2026'. */
export const periodeLabel = (p: Periode) => (sebagian(p) ? `${p.tgl_awal}-${p.tgl_akhir} ${bulanLabel(p.bulan)}` : bulanLabel(p.bulan));
export const samaPeriode = (a: Periode, b: Periode) => periodeLabel(a) === periodeLabel(b);
/** Jumlah hari layanan yang dibayar. */
export const hariLayanan = (p: Periode) => (sebagian(p) ? p.tgl_akhir! - p.tgl_awal! + 1 : daysInMonth(p.bulan));

const gabung = (xs: string[]) => (xs.length < 3 ? xs.join(' dan ') : `${xs.slice(0, -1).join(', ')}, dan ${xs[xs.length - 1]}`);
/** Periode tabel SLA → 'Oktober 2026' / 'Mei, Juni, dan Juli 2026' / 'Desember 2025 dan Januari 2026' / '16-25 Desember 2026'. */
export function periodeDari(sla: SlaTabel[]): string {
  if (sla.some((t) => bulanOf(t.bulan) && sebagian(t))) {
    const urut = sla.filter((t) => bulanOf(t.bulan)).sort((a, b) => a.bulan.localeCompare(b.bulan) || (a.tgl_awal ?? 1) - (b.tgl_awal ?? 1));
    return gabung([...new Set(urut.map(periodeLabel))]);
  }
  const ms = [...new Set(sla.map((t) => t.bulan).filter((x) => bulanOf(x)))].sort();
  if (!ms.length) return '';
  const years = new Set(ms.map((x) => x.slice(0, 4)));
  const names = ms.map((x) => (years.size === 1 ? BULAN[bulanOf(x)!.m - 1] : bulanLabel(x)));
  const joined = gabung(names);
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

/** Pembayaran = Harga sewa × AP; periode sebagian bulan = Harga sewa ÷ hari sebulan × hari layanan × AP.
 *  Dibulatkan sekali di akhir ke rupiah terdekat (setengah ke atas). Integer, tanpa float. */
export function pembayaran(r: Pick<SlaRow, 'harga' | 'ap'>, p?: Periode): number {
  const ap = pctPpm(r.ap);
  if (ap == null || !Number.isSafeInteger(r.harga)) return 0;
  const [hari, sebulan] = p && sebagian(p) ? [BigInt(hariLayanan(p)), BigInt(daysInMonth(p.bulan))] : [1n, 1n];
  const bagi = 1_000_000n * sebulan;
  return Number((BigInt(r.harga) * BigInt(ap) * hari + bagi / 2n) / bagi);
}
export const hargaPerHari = (harga: number, bulan: string) => Math.round(harga / daysInMonth(bulan));
/** Harga sewa per hari di tabel: rupiah bulat; periode sebagian bulan memakai dua desimal karena angka ini dikalikan jumlah hari. */
export function hargaPerHariTeks(harga: number, p: Periode): string {
  if (!sebagian(p) || !Number.isSafeInteger(harga)) return rupiah(hargaPerHari(harga, p.bulan));
  const n = BigInt(daysInMonth(p.bulan)); const sen = (BigInt(harga) * 100n + n / 2n) / n;
  return `${rupiah(Number(sen / 100n))}${sen % 100n ? `,${String(sen % 100n).padStart(2, '0')}` : ''}`;
}
export const totalTabel = (t: SlaTabel) => t.rows.reduce((s, r) => s + pembayaran(r, t), 0);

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

/** Tahun pekerjaan yang dasarnya masih SK "Tahun Anggaran" tahun lain (SK KPA terbit per tahun); null = cocok. Hanya pengingat, tidak menahan surat. */
export function skBedaTahun(f: BaForm): { kerja: number; sk: number } | null {
  const kerja = Math.max(0, ...f.sla.map((t) => Number(t.bulan.slice(0, 4)) || 0));
  const sk = f.dasar.map((d) => /^Surat Keputusan.*Tahun Anggaran (\d{4})/.exec(d)?.[1]).filter(Boolean).map(Number);
  return kerja && sk.length && !sk.includes(kerja) ? { kerja, sk: sk[0]! } : null;
}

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
    else if ((t.tgl_awal == null) !== (t.tgl_akhir == null) || (t.tgl_awal != null && !(t.tgl_awal >= 1 && t.tgl_awal <= t.tgl_akhir! && t.tgl_akhir! <= daysInMonth(t.bulan))))
      e.push(`${n}: tanggal awal dan akhir periode tidak sesuai. Kosongkan keduanya untuk sebulan penuh.`);
    if (!t.rows.length) e.push(`${n}: belum ada baris.`);
    t.rows.forEach((r, i) => {
      if (!r.link.trim()) e.push(`${n} baris ${i + 1}: link/gateway kosong.`);
      if (!Number.isSafeInteger(r.harga) || r.harga <= 0) e.push(`${n} baris ${i + 1}: harga sewa harus rupiah bulat lebih dari 0.`);
      for (const [k, label] of [['slm', 'SLM'], ['tercatat', 'SLA tercatat'], ['final', 'SLA final'], ['ap', 'AP']] as const)
        if (pctPpm(r[k]) == null) e.push(`${n} baris ${i + 1}: ${label} harus persen 0–100, mis. 99,50.`);
    });
  });
  if (f.lampiran?.bulan && f.sla.length && !f.sla.some((t) => samaPeriode(t, f.lampiran!)))
    e.push(`Lampiran untuk periode ${periodeLabel(f.lampiran)}, sedangkan tabel SLA ${periodeDari(f.sla)}. Unggah Excel SLA yang sesuai, perbaiki tanggal tabel, atau hapus lampirannya (tab C).`);
  const hubLain = f.lampiran?.hub && f.sla.map((t) => t.hub).find((h) => hubNo(h) && hubNo(h) !== hubNo(f.lampiran!.hub));
  if (hubLain) e.push(`Lampiran untuk ${f.lampiran!.hub}, sedangkan tabel SLA untuk ${hubLain}.`);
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

/** 'H58' / 'H-58' / 'HUB 58' → '58'. */
export const hubNo = (s: string) => /\d+/.exec(s)?.[0]?.replace(/^0+/, '') ?? '';

export interface BaSummary { hub: string; id: string; letter_number: string; status: DocStatus; updated_at: string; judul: string; kategori: BaKategori; penyedia: string; tanggal: string; menunggu: 'ttd' | null }
export interface BaDetail { document: DocumentRecord; form: BaForm; number: { id: string; number_text: string; number_date: string; status: string; source?: string } | null; signoffs: Signoff[] }

// ---------- Excel Summary SLA ----------
export const norm = (v: unknown) => String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
export const pctFromCell = (v: unknown, dec: number): string => {
  if (typeof v === 'number') return (v <= 1.5 ? v * 100 : v).toFixed(dec).replace(/\.?0+$/, '').replace('.', ',');
  return String(v ?? '').trim().replace(/%$/, '');
};
const BULAN_LC = BULAN.map((b) => b.toLowerCase());

const isoPeriode = (a: string, b: string): Periode | null => {
  if (a.slice(0, 7) !== b.slice(0, 7) || !isIso(a) || !isIso(b) || a > b) return null;
  const p = { bulan: a.slice(0, 7), tgl_awal: Number(a.slice(8)), tgl_akhir: Number(b.slice(8)) };
  return sebagian(p) ? p : { bulan: p.bulan };
};
/** 'Desember 2026', '16-25 Desember 2026', '16 Desember 2026 s/d 25 Desember 2026', '2026-12-16 s/d 2026-12-25', atau sel tanggal → periode. null = bukan periode sebulan. */
export function bacaPeriode(v: unknown): Periode | null {
  const s = norm(v).replace(/^periode\s*:?\s*/, '');
  if (isIso(s)) return { bulan: s.slice(0, 7) }; // sel tanggal berformat "Desember 2026"
  const sd = '\\s*(?:-|–|s\\.?\\s*\\/?\\s*d\\.?|sampai(?: dengan)?)\\s*';
  const iso = new RegExp(`(\\d{4}-\\d{2}-\\d{2})${sd}(\\d{4}-\\d{2}-\\d{2})`).exec(s);
  if (iso) return isoPeriode(iso[1], iso[2]);
  const m = new RegExp(`^(?:(\\d{1,2})(?:\\s+([a-z]+)(?:\\s+(\\d{4}))?)?${sd}(\\d{1,2})\\s+)?([a-z]+)\\s+(\\d{4})$`).exec(s);
  const b = m ? BULAN_LC.indexOf(m[5]) + 1 : 0;
  if (!m || !b || (m[2] && m[2] !== m[5]) || (m[3] && m[3] !== m[6])) return null;
  const bulan = `${m[6]}-${String(b).padStart(2, '0')}`;
  return m[1] ? isoPeriode(`${bulan}-${m[1].padStart(2, '0')}`, `${bulan}-${m[4].padStart(2, '0')}`) : { bulan };
}
const angka = (v: unknown): number | null => {
  if (typeof v === 'number') return v;
  const d = String(v ?? '').replace(/[.,]\d{1,2}$/, '').replace(/\D/g, '');
  return d ? Number(d) : null;
};
const kapasitas = (v: unknown) => (typeof v === 'number' ? `${String(v).replace('.', ',')} Gbps` : String(v ?? '').trim());

/** Tabel hasil baca Excel + angka asli Excel untuk pemeriksaan silang (null = kolom tidak ada). */
export type TabelExcel = SlaTabel & { sumber: string; cek: Array<{ bayar: number | null; perhari: number | null }> };

/** Tabel SLA dari lembar "Summary SLA" (kolom PENYEDIA, IP-HUB, LINK/GATEWAY, KAPASITAS, Harga sewa, SLM, SLA Tercatat/Final/AP).
 *  Satu lembar bisa memuat beberapa blok bulan berdampingan; tiap blok menjadi satu tabel. */
export function slaFromSheets(sheets: Array<{ name: string; rows: Array<Array<string | number | null>> }>): TabelExcel[] {
  const out: TabelExcel[] = [];
  for (const sh of sheets) {
    const R = sh.rows;
    R.forEach((row, r) => row.forEach((cell, c) => {
      if (norm(cell) !== 'penyedia') return;
      // Blok berikutnya di baris yang sama (bulan pembanding) tidak ikut terbaca.
      const next = row.findIndex((x, k) => k > c && norm(x) === 'penyedia');
      const end = next > 0 ? next : c + 14;
      const periode = [r - 1, r - 2, r - 3].flatMap((k) => (R[k] ?? []).slice(c, end)).map(bacaPeriode).find(Boolean) ?? { bulan: '' };
      const find = (names: string[], rows = [r]) => {
        for (const rr of rows) for (let k = c; k < end; k++) if (names.includes(norm(R[rr]?.[k]))) return { r: rr, c: k };
        return null;
      };
      const hub = find(['ip-hub', 'ip hub', 'hub']); const link = find(['link', 'gateway']); const kap = find(['kapasitas']);
      const harga = find(['harga sewa']); const hari = find(['harga sewa perhari', 'harga sewa per hari']); const slm = find(['slm']);
      const sub = [r, r + 1];
      const terc = find(['tercatat', 'verifikasi'], sub); const fin = find(['final'], sub); const ap = find(['ap'], sub); const bayar = find(['pembayaran'], sub);
      if (!link || !harga || !ap) return;
      const start = Math.max(r, terc?.r ?? r, fin?.r ?? r, ap.r) + 1;
      const rows: SlaRow[] = []; const cek: TabelExcel['cek'] = []; let hubVal = ''; let penyediaVal = '';
      for (let rr = start; rr < R.length; rr++) {
        const x = R[rr] ?? [];
        if (norm(x[link.c]) === '' && typeof x[harga.c] !== 'number') break;
        if (x[c] != null && String(x[c]).trim()) penyediaVal = String(x[c]).trim();
        if (hub && x[hub.c] != null && String(x[hub.c]).trim()) hubVal = String(x[hub.c]).trim();
        const finV = fin ? x[fin.c] : terc ? x[terc.c] : null;
        rows.push({
          link: String(x[link.c] ?? '').trim(), kapasitas: kap ? kapasitas(x[kap.c]) : '',
          harga: Math.round(angka(x[harga.c]) ?? 0),
          slm: slm ? pctFromCell(x[slm.c], 2) : '99,50',
          tercatat: pctFromCell(terc ? x[terc.c] : finV, 4), final: pctFromCell(finV, 2), ap: pctFromCell(x[ap.c], 2)
        });
        cek.push({ bayar: bayar ? angka(x[bayar.c]) : null, perhari: hari ? angka(x[hari.c]) : null });
      }
      if (rows.length) out.push({ ...periode, hub: hubVal, penyedia: penyediaVal, rows, cek, sumber: `${sh.name} · ${periode.bulan ? periodeLabel(periode) : 'periode tidak terbaca'}` });
    }));
  }
  return out;
}
