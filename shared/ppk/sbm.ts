/**
 * Standar Biaya Masukan TA 2026 dan TA 2027 untuk perjalanan dinas dalam negeri. Nomor lampiran di bawah = PMK 32/2025 (TA 2026).
 * TA 2027 (PMK 54/2026, besaran di KMK 296/2026) angkanya sama semua; dicocokkan per angka 2027-01-02, lihat tests/fixtures/sbm2027.ts.
 * Bila suatu tahun tarifnya berubah, jadikan T, UANG_RAPAT, dan SEKITAR per tahun. Isi: uang harian (28.1), penginapan (30),
 * taksi dari/ke terminal/bandara (Lampiran II no. 16), transportasi Jakarta ke kab/kota sekitar (Lampiran II no. 2).
 * Hasil hitung hanya usulan isian; staf tetap bisa mengubahnya sebelum menyimpan.
 */
const SBM_DASAR: Record<number, string> = { 2026: 'PMK 32/2025', 2027: 'KMK 296/2026' };
/** Dasar tarif menurut tahun berangkat, mis. "SBM 2027, KMK 296/2026". Tahun yang belum ada tarifnya memakai yang terdekat dan ditandai. */
export function dasarSbm(tglBerangkat: string): string {
  const y = Number(tglBerangkat.slice(0, 4)) || 2027;
  const pakai = Math.min(2027, Math.max(2026, y));
  return `SBM ${pakai}, ${SBM_DASAR[pakai]}${pakai === y ? '' : `; tarif ${y} belum ada di aplikasi`}`;
}

// [provinsi, harian luar kota, dalam kota > 8 jam, diklat, hotel Eselon I, Eselon II, Eselon III/Gol IV, Eselon IV/Gol III-I, taksi per kali]
// shortcut: taksi Papua Barat Daya/Tengah/Selatan/Pegunungan tidak ada di tabel (0 = isi manual); TA 2027 juga tidak mencantumkannya.
const T: Array<[string, number, number, number, number, number, number, number, number]> = [
  ['Aceh', 360000, 140000, 110000, 5109000, 3526000, 1578000, 770000, 123000],
  ['Sumatra Utara', 370000, 150000, 110000, 4960000, 2195000, 1188000, 699000, 278000],
  ['Riau', 370000, 150000, 110000, 3820000, 3119000, 1650000, 852000, 99000],
  ['Kepulauan Riau', 370000, 150000, 110000, 6177000, 2481000, 1388000, 792000, 159000],
  ['Jambi', 370000, 150000, 110000, 5004000, 4102000, 1252000, 580000, 133000],
  ['Sumatra Barat', 380000, 150000, 110000, 5603000, 3373000, 1353000, 701000, 171000],
  ['Sumatra Selatan', 380000, 150000, 110000, 6298000, 3134000, 1966000, 861000, 162000],
  ['Lampung', 380000, 150000, 110000, 4806000, 2663000, 1539000, 621000, 162000],
  ['Bengkulu', 380000, 150000, 110000, 2140000, 1628000, 1546000, 692000, 106000],
  ['Bangka Belitung', 410000, 160000, 120000, 4424000, 2838000, 1957000, 724000, 94000],
  ['Banten', 370000, 150000, 110000, 5725000, 2373000, 1301000, 775000, 300000],
  ['Jawa Barat', 430000, 170000, 130000, 5812000, 2755000, 1366000, 735000, 180000],
  ['DKI Jakarta', 530000, 210000, 160000, 9331000, 2084000, 1062000, 730000, 250000],
  ['Jawa Tengah', 370000, 150000, 110000, 6129000, 2138000, 1286000, 810000, 105000],
  ['DI Yogyakarta', 420000, 170000, 130000, 5100000, 2695000, 1600000, 845000, 258000],
  ['Jawa Timur', 410000, 160000, 120000, 4449000, 2007000, 1234000, 814000, 225000],
  ['Bali', 480000, 190000, 140000, 7328000, 2433000, 1754000, 1138000, 219000],
  ['Nusa Tenggara Barat', 440000, 180000, 130000, 4682000, 2648000, 1418000, 907000, 224000],
  ['Nusa Tenggara Timur', 430000, 170000, 130000, 4013000, 2283000, 1450000, 737000, 105000],
  ['Kalimantan Barat', 380000, 150000, 110000, 2654000, 1923000, 1125000, 576000, 165000],
  ['Kalimantan Tengah', 360000, 140000, 110000, 4901000, 3391000, 1189000, 706000, 130000],
  ['Kalimantan Selatan', 380000, 150000, 110000, 4797000, 3316000, 1500000, 746000, 174000],
  ['Kalimantan Timur', 430000, 170000, 130000, 4000000, 2342000, 1507000, 804000, 300000],
  ['Kalimantan Utara', 430000, 170000, 130000, 4000000, 2854000, 1507000, 904000, 211000],
  ['Sulawesi Utara', 370000, 150000, 110000, 5264000, 2290000, 1270000, 978000, 134000],
  ['Gorontalo', 370000, 150000, 110000, 4168000, 3107000, 1606000, 955000, 256000],
  ['Sulawesi Barat', 410000, 160000, 120000, 4076000, 3098000, 1344000, 704000, 283000],
  ['Sulawesi Selatan', 430000, 170000, 130000, 4820000, 1938000, 1423000, 745000, 181000],
  ['Sulawesi Tengah', 370000, 150000, 110000, 2309000, 2166000, 1679000, 951000, 149000],
  ['Sulawesi Tenggara', 380000, 150000, 110000, 3089000, 2755000, 1297000, 786000, 154000],
  ['Maluku', 380000, 150000, 110000, 3467000, 3240000, 1059000, 667000, 279000],
  ['Maluku Utara', 430000, 170000, 130000, 4612000, 3843000, 1160000, 654000, 208000],
  ['Papua', 580000, 230000, 170000, 3859000, 3318000, 2521000, 1038000, 462000],
  ['Papua Barat', 480000, 190000, 140000, 3872000, 3575000, 2056000, 967000, 228000],
  ['Papua Barat Daya', 480000, 190000, 140000, 3872000, 3575000, 2056000, 967000, 0],
  ['Papua Tengah', 580000, 230000, 170000, 3859000, 3318000, 2521000, 1038000, 0],
  ['Papua Selatan', 580000, 230000, 170000, 5673000, 4877000, 3706000, 1526000, 0],
  ['Papua Pegunungan', 580000, 230000, 170000, 5711000, 4911000, 3731000, 1536000, 0]
];
export const PROVINSI = T.map((r) => r[0]);

export const SBM_JENIS = [['luar_kota', 'Luar kota'], ['dalam_kota', 'Dalam kota > 8 jam'], ['diklat', 'Diklat'], ['rapat', 'Rapat fullboard']] as const;
/** Uang harian kegiatan rapat/pertemuan di luar kantor, fullboard (Lampiran I no. 31.2), sama untuk semua provinsi. */
export const UANG_RAPAT = 130000;
export type SbmJenis = (typeof SBM_JENIS)[number][0];
export const SBM_HOTEL = [['e1', 'Eselon I'], ['e2', 'Eselon II'], ['e3', 'Eselon III / Gol. IV'], ['e4', 'Eselon IV / Gol. III, II, I']] as const;
export type SbmHotel = (typeof SBM_HOTEL)[number][0];

// Transportasi dari DKI Jakarta ke kab/kota sekitar, sekali jalan (Lampiran II no. 2). Taksi bandara tidak dipakai untuk tujuan ini.
const SEKITAR: Array<[RegExp, number]> = [[/kepulauan seribu/i, 386000], [/kab(upaten|\.)?\s*tangerang/i, 279000], [/tangerang/i, 258000],
  [/bogor/i, 270000], [/depok/i, 248000], [/bekasi|cikarang/i, 256000]];

const KOTA: Array<[RegExp, string]> = [
  [/jakarta/i, 'DKI Jakarta'], [/bandung|bekasi|cikarang|bogor|depok|cianjur|karawang|sukabumi|cirebon|tasikmalaya|garut|purwakarta|subang|sumedang/i, 'Jawa Barat'],
  [/tangerang|serang|cilegon|banten/i, 'Banten'], [/semarang|solo|surakarta|magelang|tegal|purwokerto|cilacap/i, 'Jawa Tengah'],
  [/yogyakarta|jogja|sleman|bantul/i, 'DI Yogyakarta'], [/surabaya|gresik|tuban|malang|sidoarjo|kediri|madiun|banyuwangi|jember/i, 'Jawa Timur'],
  [/padang|bukittinggi/i, 'Sumatra Barat'], [/palembang|\boku\b|prabumulih/i, 'Sumatra Selatan'], [/medan|deli serdang/i, 'Sumatra Utara'],
  [/pekanbaru|dumai/i, 'Riau'], [/batam|tanjung ?pinang|natuna/i, 'Kepulauan Riau'], [/lampung/i, 'Lampung'], [/pangkal ?pinang|belitung/i, 'Bangka Belitung'],
  [/denpasar|badung|gianyar/i, 'Bali'], [/mataram|lombok|sumbawa/i, 'Nusa Tenggara Barat'], [/kupang|labuan bajo|flores|sumba/i, 'Nusa Tenggara Timur'],
  [/pontianak/i, 'Kalimantan Barat'], [/palangka ?raya/i, 'Kalimantan Tengah'], [/banjarmasin|banjarbaru/i, 'Kalimantan Selatan'],
  [/balikpapan|samarinda|\bikn\b/i, 'Kalimantan Timur'], [/tarakan|tanjung selor/i, 'Kalimantan Utara'], [/manado|bitung/i, 'Sulawesi Utara'],
  [/makassar/i, 'Sulawesi Selatan'], [/palu\b/i, 'Sulawesi Tengah'], [/kendari/i, 'Sulawesi Tenggara'], [/mamuju/i, 'Sulawesi Barat'],
  [/ambon/i, 'Maluku'], [/ternate|sofifi/i, 'Maluku Utara'], [/jayapura/i, 'Papua'], [/manokwari/i, 'Papua Barat'], [/sorong/i, 'Papua Barat Daya'],
  [/nabire|timika|mimika/i, 'Papua Tengah'], [/merauke/i, 'Papua Selatan'], [/wamena|jayawijaya/i, 'Papua Pegunungan']
];
const flat = (s: string) => s.toLowerCase().replace(/sumatera/g, 'sumatra').replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ');

/** Provinsi tujuan dari teks lokasi/kegiatan: nama provinsi (yang terpanjang lebih dulu, mis. Papua Barat Daya) atau kota yang dikenal. */
export function tebakProvinsi(lokasi: string): string | null {
  const t = flat(lokasi);
  const byName = [...PROVINSI].sort((a, b) => b.length - a.length).find((p) => t.includes(flat(p).trim()));
  return byName ?? KOTA.find(([re]) => re.test(lokasi))?.[1] ?? null;
}

/** hari_harian / hari_khusus / malam: isian manual staf (tombol tambah/kurang hari); kosong = aturan bawaan. */
export interface SbmInput { provinsi: string; hari: number; jenis: SbmJenis; hotel: SbmHotel; lokasi: string; hari_harian?: number; hari_khusus?: number; malam?: number }
export interface SbmHasil { uang_harian: number; uang_rapat: number; uang_penginapan: number; uang_transport: number; uang_lain: number; rincian: string[]; hari_harian: number; hari_khusus: number; malam: number }

const rpTeks = (n: number) => `Rp${n.toLocaleString('id-ID')}`;

/** Rapat/diklat: hari check-in + hari check-out = 2 hari uang harian (pemilik 2026-12-16); kegiatan 1–2 hari = 1 hari uang harian (2 hari = 1 harian + 1 rapat, pemilik 2026-12-14). Sisanya uang rapat/diklat. */
export const hariHarianBawaan = (jenis: SbmJenis, hari: number) => (jenis === 'rapat' || jenis === 'diklat' ? Math.min(hari, hari <= 2 ? 1 : 2) : hari);

/**
 * Usulan uang per pegawai, berangkat dari Jakarta. Luar kota/dalam kota: uang harian × hari; penginapan × (hari − 1) kecuali dalam kota.
 * Rapat fullboard/diklat: hari check-in/check-out = uang harian luar kota, sisanya uang rapat (Rp130.000) atau uang harian diklat
 * (kolom Uang rapat / diklat); hotel rapat masuk paket fullboard. Tujuan kab/kota sekitar Jakarta = transportasi darat PP;
 * tujuan lain = taksi 2 kali di Jakarta + 2 kali di tujuan (tiket pesawat/kereta diisi manual di Transport).
 */
export function hitungSbm(i: SbmInput): SbmHasil {
  const r = T.find((x) => x[0] === i.provinsi);
  if (!r || i.hari < 1) return { uang_harian: 0, uang_rapat: 0, uang_penginapan: 0, uang_transport: 0, uang_lain: 0, rincian: [], hari_harian: 0, hari_khusus: 0, malam: 0 };
  const dalam = i.jenis === 'dalam_kota';
  const rapat = i.jenis === 'rapat'; const diklat = i.jenis === 'diklat';
  const harian = dalam ? r[2] : r[1];
  const tarifKhusus = rapat ? UANG_RAPAT : r[3];
  const hariHarian = Math.max(0, i.hari_harian ?? hariHarianBawaan(i.jenis, i.hari));
  const hariKhusus = rapat || diklat ? Math.max(0, i.hari_khusus ?? i.hari - hariHarianBawaan(i.jenis, i.hari)) : 0;
  const malam = Math.max(0, i.malam ?? (dalam || rapat ? 0 : i.hari - 1));
  const hotel = r[{ e1: 4, e2: 5, e3: 6, e4: 7 }[i.hotel] as 4 | 5 | 6 | 7];
  const rincian = [`Uang harian ${hariHarian} hari × ${rpTeks(harian)}`];
  if (hariKhusus) rincian.push(`${rapat ? 'Uang rapat fullboard' : 'Uang harian diklat'} ${hariKhusus} hari × ${rpTeks(tarifKhusus)}`);
  if (malam) rincian.push(`Penginapan ${malam} malam × ${rpTeks(hotel)}`);
  else if (rapat) rincian.push('Penginapan termasuk paket fullboard; tambah malam bila perlu');
  let transport = 0; let taksi = 0;
  const dekat = SEKITAR.find(([re]) => re.test(i.lokasi));
  if (dekat && i.provinsi !== 'DKI Jakarta') { transport = dekat[1] * 2; rincian.push(`Transport Jakarta–tujuan PP 2 × ${rpTeks(dekat[1])}`); }
  else if (!dalam && i.provinsi !== 'DKI Jakarta') {
    const asal = T.find((x) => x[0] === 'DKI Jakarta')![8];
    taksi = asal * 2 + r[8] * 2;
    rincian.push(`Taksi Jakarta 2 × ${rpTeks(asal)}`, r[8] ? `Taksi ${i.provinsi} 2 × ${rpTeks(r[8])}` : `Taksi ${i.provinsi}: isi manual`, 'Tiket pesawat/kereta: isi manual di Transport');
  }
  return { uang_harian: harian * hariHarian, uang_rapat: tarifKhusus * hariKhusus, uang_penginapan: hotel * malam, uang_transport: transport, uang_lain: taksi, rincian,
    hari_harian: hariHarian, hari_khusus: hariKhusus, malam };
}

// Aturan pemilik 2026-12-16: selain monitoring/evaluasi atau kunjungan lapangan (termasuk pendampingan), kegiatan di luar kota kemungkinan besar rapat.
// shortcut: tebakan dari judul, staf tetap bisa mengganti Jenis; tambah kata bila ada jenis dinas lapangan lain.
const LAPANGAN = /monitoring|evaluasi|\bmonev\b|lapangan|\bkunjungan\b/i;
/** Jenis bawaan dari tujuan dan judul kegiatan. */
export const tebakJenis = (provinsi: string | null, kegiatan: string): SbmJenis =>
  provinsi === 'DKI Jakarta' ? 'dalam_kota' : /pelatihan|diklat|bimtek|bimbingan teknis/i.test(kegiatan) ? 'diklat' : LAPANGAN.test(kegiatan) ? 'luar_kota' : 'rapat';
