/** BA Verifikasi dari berkas: Excel SLA NMS (tabel SLA, Summary, tiket per gateway) dan surat undangan → isian formulir + lampiran.
 *  Murni aturan teks/kolom, tanpa AI. Hasil selalu ditinjau staf; yang tidak terbaca dilaporkan, tidak ditebak. */
import {
  bacaPeriode, emptyRujukan, hubNo, norm, pctFromCell, pctPpm, pembayaran, periodeLabel, rupiah, samaPeriode, sebagian, withKategori, daysInMonth,
  type BaForm, type Periode, type SlaRow, type SlaTabel, type TabelExcel
} from './beritaAcara';
import { cocokkanBaris, isoDariTeks } from './ppk/verifForm';

type Sel = string | number | null;
export type Lembar = { name: string; rows: Sel[][] };

/** Tiket satu gateway; kepala = judul kolom Excel, tiap baris sudah berupa teks siap cetak. */
export interface TiketGateway { nama: string; kepala: string[]; chargeable: string[][]; excluded: string[][] }
/** Lampiran BA (keputusan pemilik 2026-12-28): gambar tabel SLA NMS, Chargeable Downtime, Excluded Downtime. gambar = data URL. */
export interface Lampiran extends Periode { hub: string; gambar: string; gateway: TiketGateway[] }
export interface BarisSummary { link: string; kapasitas: string; slm: string; tercatat: string; final: string; ap: string }
/** ok = info; perlu = harus diperiksa staf. */
export interface Pesan { jenis: 'ok' | 'perlu'; teks: string }

const teks = (v: Sel | undefined) => String(v ?? '').replace(/\u00a0/g, ' ').replace(/\r/g, '').trim();
const satuBaris = (v: Sel | undefined) => teks(v).replace(/\s+/g, ' ');

/** Daftar satnet/outroute yang panjang ditulis jumlahnya saja ("42 satnet") agar tabel lampiran terbaca. */
function ringkasSatnet(kepala: string, v: string): string {
  if (!/satnet|outroute/i.test(kepala)) return v;
  const n = v.split(/\n|,\s+/).filter((x) => x.trim()).length;
  return n > (v.includes('\n') ? 10 : 1) ? `${n} ${/outroute/i.test(kepala) ? 'outroute' : 'satnet'}` : v;
}

// ---------- Excel SLA NMS ----------
export interface NmsBaca { lampiran: Lampiran | null; summary: BarisSummary[]; layanan: string; penyedia: string; pesan: Pesan[] }

/** Workbook SLA NMS: judul "SLA IP TRANSIT H-58 TELKOM PERIODE 2026-12-16 s/d 2026-12-25", lembar Summary, dan satu lembar per gateway
 *  berisi blok CHARGEABLE DOWNTIME dan EXCLUDED DOWNTIME. Lembar "All Ticket" (gabungan) tidak dipakai. */
export function nmsDariSheets(sheets: Lembar[]): NmsBaca {
  const pesan: Pesan[] = []; const gateway: TiketGateway[] = []; const summary: BarisSummary[] = [];
  let judul = ''; let penyedia = '';
  for (const sh of sheets) {
    const j = sh.rows.slice(0, 3).flat().map(satuBaris).find((x) => /^SLA\b.*\bPERIODE\b/i.test(x));
    if (j && !judul) judul = j;
    const hr = sh.rows.findIndex((r) => r.some((x) => norm(x) === 'gateway') && r.some((x) => norm(x) === 'sla final'));
    if (hr >= 0 && !summary.length) {
      const k = (re: RegExp) => sh.rows[hr].findIndex((x) => re.test(norm(x)));
      const [g, kap, slm, t, f, ap, p] = [/^gateway$/, /^kapasitas/, /^slm$/, /^sla tercatat$/, /^sla final$/, /^sla ap$/, /^provider$/].map(k);
      for (const r of sh.rows.slice(hr + 1)) {
        if (!satuBaris(r[g])) break;
        const pct = (c: number, d: number) => { const s = pctFromCell(r[c], d); return pctPpm(s) == null ? '' : s; };
        summary.push({ link: satuBaris(r[g]), kapasitas: satuBaris(r[kap]) && `${satuBaris(r[kap]).replace('.', ',')} Gbps`, slm: pct(slm, 2), tercatat: pct(t, 4), final: pct(f, 2), ap: pct(ap, 2) });
        penyedia ||= p >= 0 ? satuBaris(r[p]) : '';
      }
      continue;
    }
    const blok = (label: string) => {
      const r = sh.rows.findIndex((x) => norm(x[0]) === label);
      if (r < 0 || !sh.rows[r + 1]) return null;
      const kepala = sh.rows[r + 1].map(satuBaris);
      const baris: string[][] = [];
      for (const x of sh.rows.slice(r + 2)) { if (['', '-'].includes(teks(x[0]))) break; baris.push(kepala.map((h, c) => ringkasSatnet(h, teks(x[c])))); }
      const n = sh.rows[r].slice(1).find((x) => typeof x === 'number' || /^\d+$/.test(teks(x)));
      if (n != null && Number(n) !== baris.length) pesan.push({ jenis: 'perlu', teks: `Lembar ${sh.name}: ${label} tertulis ${n} tiket, terbaca ${baris.length}. Periksa lampiran.` });
      return { kepala, baris };
    };
    const c = blok('chargeable downtime'); const e = blok('excluded downtime');
    if (!c && !e) continue;
    const gr = sh.rows.findIndex((r) => r.some((x) => norm(x) === 'gateway'));
    const gc = gr >= 0 ? sh.rows[gr].findIndex((x) => norm(x) === 'gateway') : -1;
    gateway.push({ nama: satuBaris(sh.rows[gr + 1]?.[gc]) || sh.name.trim(), kepala: (c ?? e)!.kepala, chargeable: c?.baris ?? [], excluded: e?.baris ?? [] });
  }
  if (!gateway.length) return { lampiran: null, summary, layanan: '', penyedia, pesan };
  const m = /^SLA\s+(.+?)\s+H(?:UB)?\s*-?\s*(\d{1,3})\b/i.exec(judul);
  const periode = bacaPeriode(/PERIODE\s+(.+)$/i.exec(judul)?.[1]);
  if (!periode) pesan.push({ jenis: 'perlu', teks: 'Periode di judul Excel SLA tidak terbaca (atau melewati satu bulan). Isi periode di tabel SLA.' });
  return {
    lampiran: { ...(periode ?? { bulan: '' }), hub: m ? `H${m[2]}` : '', gambar: '', gateway },
    summary, layanan: m ? (/hub/i.test(m[1]) ? 'IP HUB' : /transit/i.test(m[1]) ? 'IP Transit' : m[1]) : '', penyedia, pesan
  };
}

/** Nama wilayah saja, untuk mencocokkan "Backhaul Manado" (NMS) dengan "Metro-E Cikarang - Manado" (tabel SLA). */
const wilayah = (s: string) => s.toLowerCase().replace(/i-direct/g, 'idirect').replace(/metro-e/g, ' ').replace(/\b(ip|transit|hub|backhaul|gw|gateway)\b/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
/** Untuk tiap nama di a: indeks pasangannya di b, atau -1. */
export function cocokkanLink(a: string[], b: string[]): number[] {
  const B = b.map((x, i) => ({ link: wilayah(x), tercatat: String(i), final: '', harga: null }));
  return cocokkanBaris(a.map((x) => ({ wilayah: wilayah(x), kapasitas: '', sla: '', harga: null })), B).map((x) => (x ? Number(x.tercatat) : -1));
}
/** Usulan Lokasi dari nama gateway: "Ambon", "Timika HNS", "Timika I-Direct" → "Ambon dan Timika". */
export function lokasiDari(nama: string[]): string {
  const xs = [...new Set(nama.map((n) => wilayah(n).replace(/\b(hns|idirect)\b/g, ' ').trim().replace(/\s+/g, ' ')).filter(Boolean))].map((x) => x.replace(/\b[a-z]/g, (c) => c.toUpperCase()));
  return xs.length < 3 ? xs.join(' dan ') : `${xs.slice(0, -1).join(', ')}, dan ${xs[xs.length - 1]}`;
}

export interface ExcelBa extends NmsBaca {
  tabel: TabelExcel[];
  /** BA terakhir untuk IP-HUB yang sama: sumber kontrak, lokasi, penyedia, harga, dan kolom tanda tangan. */
  sebelumnya: { judul: string; form: BaForm } | null;
}

/** Angka Excel vs hitungan aplikasi: harga per hari dan pembayaran. */
function cekAngka(t: TabelExcel): Pesan[] {
  const out: Pesan[] = []; const n = daysInMonth(t.bulan);
  if (!t.bulan) return out;
  const beda = t.rows.flatMap((r, i) => (t.cek[i].perhari != null && Math.abs(t.cek[i].perhari! - r.harga / n) > 1 ? [{ r, x: t.cek[i].perhari! }] : []));
  if (beda.length) {
    const bagi = beda.map(({ r, x }) => Math.round(r.harga / x)); const sama = bagi.every((b) => b === bagi[0]) && Math.abs(beda[0].r.harga / bagi[0] - beda[0].x) <= 1;
    out.push({ jenis: 'perlu', teks: `Harga sewa per hari di Excel ${sama ? `dibagi ${bagi[0]} hari` : 'berbeda'}, sedangkan bulan ini ${n} hari (${beda.map(({ r }) => r.link).join(', ')}). BA memakai harga ÷ ${n}.` });
  }
  t.rows.forEach((r, i) => {
    const x = t.cek[i].bayar;
    if (x != null && Math.abs(x - pembayaran(r, t)) > 1) out.push({ jenis: 'perlu', teks: `Pembayaran ${r.link}: Excel Rp${rupiah(x)}, hitungan aplikasi Rp${rupiah(pembayaran(r, t))}. Periksa periode, harga, atau AP.` });
  });
  return out;
}

const polos = ({ sumber: _s, cek: _c, ...t }: TabelExcel): SlaTabel => t;
const bertumpuk = (a: SlaTabel, b: SlaTabel) => a.bulan === b.bulan && hubNo(a.hub) === hubNo(b.hub) && (samaPeriode(a, b) || !sebagian(a) || !sebagian(b));

/** Terapkan hasil baca Excel ke formulir. Isian yang sudah ada tidak ditimpa, kecuali tabel SLA dan lampiran. */
export function terapkanExcel(f0: BaForm, x: ExcelBa): { form: BaForm; pesan: Pesan[] } {
  const pesan = [...x.pesan]; let f = { ...f0 }; const L = x.lampiran;
  const prev = x.sebelumnya?.form;
  // 1. Identitas dari BA terakhir hub yang sama, lalu dari Excel.
  if (prev) {
    const kosong = !f.penyedia.trim() && !f.surat_pesanan.trim() && !f.lokasi.trim();
    if (kosong && prev.kategori !== f.kategori) f = withKategori(f, prev.kategori);
    const salin = (['lokasi', 'penyedia', 'penyedia_singkat', 'surat_pesanan'] as const).filter((k) => !f[k].trim() && prev[k].trim());
    for (const k of salin) f[k] = prev[k];
    if (kosong) { f.layanan = prev.layanan; f.program = prev.program; f.media = prev.media; }
    const ttd = !f.ttd.some((c) => !c.ppk && c.nama.trim());
    if (ttd) f.ttd = prev.ttd.map((c) => ({ ...c }));
    if (salin.length || ttd) pesan.push({ jenis: 'perlu', teks: `Kontrak, lokasi, penyedia, dan tanda tangan yang masih kosong disalin dari "${x.sebelumnya!.judul}". Periksa nomor kontraknya.` });
  }
  if (!f.lokasi.trim() && L) { f.lokasi = lokasiDari(L.gateway.map((g) => g.nama)); if (f.lokasi) pesan.push({ jenis: 'perlu', teks: `Lokasi diisi dari nama gateway: ${f.lokasi}. Periksa urutannya.` }); }
  if (!f.penyedia_singkat.trim()) f.penyedia_singkat = x.penyedia;
  if (!prev && x.layanan) f.layanan = x.layanan;
  // 2. Tabel SLA.
  let tabel = x.tabel.map((t) => (t.bulan || !L?.bulan ? t : { ...t, bulan: L.bulan, tgl_awal: L.tgl_awal, tgl_akhir: L.tgl_akhir }));
  const target = L ?? f.lampiran;
  if (L?.bulan) { const pas = tabel.filter((t) => t.bulan === L.bulan && (!hubNo(t.hub) || !hubNo(L.hub) || hubNo(t.hub) === hubNo(L.hub))); if (pas.length) tabel = pas; }
  if (!tabel.length && L && x.summary.length) {
    // Tabel harga belum ada: SLA dari Summary NMS, harga dari tabel yang sudah ada atau BA terakhir.
    const harga = [...f.sla, ...(prev?.sla ?? [])].filter((t) => hubNo(t.hub) === hubNo(L.hub)).pop()?.rows ?? [];
    const idx = harga.length === x.summary.length ? cocokkanLink(x.summary.map((s) => s.link), harga.map((h) => h.link)) : x.summary.map(() => -1);
    const rows: SlaRow[] = x.summary.map((s, i) => ({ ...s, link: harga[idx[i]]?.link ?? s.link, harga: harga[idx[i]]?.harga ?? 0 }));
    f.sla = [{ bulan: L.bulan, tgl_awal: L.tgl_awal, tgl_akhir: L.tgl_akhir, hub: L.hub, rows }];
    pesan.push({ jenis: 'perlu', teks: rows.every((r) => r.harga) ? 'Tabel SLA (harga) tidak ada di Excel. SLA diambil dari Summary dan harga dari BA sebelumnya. Periksa harganya di tab C.'
      : 'Tabel SLA (harga) tidak ada di Excel. SLA diambil dari Summary; isi Harga sewa di tab C atau unggah Excel yang memuat tabel SLA.' });
  } else if (tabel.length) {
    tabel.forEach((t) => pesan.push(...cekAngka(t)));
    const baru = tabel.map((t) => { const p = polos(t); return { ...p, hub: p.hub || target?.hub || '' }; });
    f.sla = L ? baru : [...f.sla.filter((a) => !baru.some((b) => bertumpuk(a, b))), ...baru];
    pesan.push({ jenis: 'ok', teks: `Tabel SLA: ${tabel.map((t) => `${periodeLabel(t)}, ${t.rows.length} link`).join('; ')}.` });
    if (tabel.some((t) => !t.bulan)) pesan.push({ jenis: 'perlu', teks: 'Periode di atas tabel SLA tidak terbaca. Tulis mis. "16-25 Desember 2026" di atas kolom PENYEDIA, atau isi di tab C.' });
    // 3. SLA tabel vs Summary NMS.
    const t = f.sla.find((a) => L && samaPeriode(a, L));
    if (t && x.summary.length) {
      if (t.rows.length !== x.summary.length) pesan.push({ jenis: 'perlu', teks: `Tabel SLA memuat ${t.rows.length} link, Summary NMS ${x.summary.length} gateway.` });
      else cocokkanLink(x.summary.map((s) => s.link), t.rows.map((r) => r.link)).forEach((k, i) => {
        const s = x.summary[i]; const r = t.rows[k]; if (!r) return;
        for (const [c, label] of [['tercatat', 'SLA Tercatat'], ['final', 'SLA Final'], ['ap', 'AP']] as const)
          if (s[c] && pctPpm(s[c]) !== pctPpm(r[c])) pesan.push({ jenis: 'perlu', teks: `${r.link}: ${label} di tabel ${r[c]}%, di Summary NMS ${s[c]}%.` });
      });
    }
  }
  if (L) {
    f.lampiran = L;
    const n = (k: 'chargeable' | 'excluded') => L.gateway.reduce((a, g) => a + g[k].length, 0);
    pesan.push({ jenis: 'ok', teks: `Lampiran ${L.hub}: ${L.gateway.length} gateway, ${n('chargeable')} tiket chargeable, ${n('excluded')} tiket excluded.` });
    if (!L.gambar) pesan.push({ jenis: 'perlu', teks: 'Gambar tabel SLA NMS tidak ditemukan di Excel (lembar NMT). Lampiran dibuat tanpa gambar.' });
  }
  return { form: f, pesan };
}

// ---------- undangan BAKTI ----------
export interface SuratPenyedia { hub: string; nomor: string; perihal: string; tanggal: string }
export interface UndanganBa { nomor: string; perihal: string; tanggal: string; /** tanggal rapat */ rapat: string; surat: SuratPenyedia[] }

const TGL = '\\d{1,2}\\s+[A-Za-z]+\\s+\\d{4}';
const iso = (s: string | undefined) => (s ? isoDariTeks(s) ?? '' : '');
const rapikan = (s: string) => s.replace(/[\s,;.]+$/, '').trim();

/** Teks surat undangan BAKTI (baris) → nomor, hal, tanggal undangan, tanggal rapat, dan surat penyedia yang dirujuk per HUB. null = bukan undangan. */
export function undanganDariTeks(lines: string[]): UndanganBa | null {
  const t = lines.join(' ').replace(/\s+/g, ' ').replace(/(?<=[/\w])-\s+(?=[A-Z0-9]*\d)/g, '-');
  const nomor = /Nomor\s*:\s*(\S+)/i.exec(t)?.[1] ?? '';
  const hal = lines.map((l) => /^\s*(?:Hal|Perihal)\s*:\s*(.+)$/i.exec(l)?.[1]).find(Boolean) ?? '';
  const awal = t.search(/Sehubungan|Menindak\s?lanjuti|Sebagai\s+tindak\s?lanjut|Berdasarkan|Dengan hormat/i);
  if (!nomor || awal < 0) return null;
  const sisa = t.slice(awal); const akhir = sisa.search(/(?:bersama|dengan)\s+(?:ini|hormat)|kami\s+(?:mengundang|mengharapkan)|Hari\s*[/,]?\s*tanggal/i);
  const isi = akhir > 0 ? sisa.slice(0, akhir) : sisa;
  const surat: SuratPenyedia[] = [];
  const tambah = (perihal: string, no: string, tanggal: string) => {
    const p = rapikan(perihal); const h = /\bH(?:UB)?\s*-?\s*(\d{1,3})\b/i.exec(p)?.[1];
    surat.push({ hub: h ? `H${h}` : '', nomor: rapikan(no), perihal: p, tanggal: iso(tanggal) });
  };
  const iNomor = isi.search(/\bNomor\b/i); const iHal = isi.search(/\bPerihal\b/i);
  if (iHal >= 0 && iHal < iNomor) {
    // "Surat X tanggal D Perihal A Nomor : N1, B Nomor : N2, dan C Nomor : N3"
    let tgl = new RegExp(`tanggal\\s+(${TGL})`, 'i').exec(isi.slice(0, iHal))?.[1] ?? '';
    for (const m of isi.slice(iHal).matchAll(new RegExp(`(?:Perihal\\s*:?\\s*)?(.+?)\\s*Nomor\\s*:?\\s*(\\S+)(?:\\s+tanggal\\s+(${TGL}))?[\\s,;]*(?:dan\\s+)?`, 'gi'))) { tgl = m[3] ?? tgl; tambah(m[1], m[2], tgl); }
  } else {
    // "Surat X Nomor N1 [tanggal D] perihal A [tanggal D] dan Surat X Nomor N2 ..."
    for (const p of isi.split(/\bNomor\s*:?\s*/i).slice(1)) {
      const m = new RegExp(`^(\\S+)\\s*(?:tanggal\\s+(${TGL}))?\\s*,?\\s*(?:Perihal|Hal)\\s*:?\\s*(.+?)(?:\\s+tanggal\\s+(${TGL})|,?\\s+(?:dan|serta)\\s+Surat\\b|$)`, 'i').exec(p.trim());
      if (m) tambah(m[3], m[1], m[2] ?? m[4] ?? '');
    }
  }
  return {
    nomor, perihal: rapikan(hal), tanggal: iso(new RegExp(TGL).exec(t.slice(0, awal))?.[0]),
    rapat: iso(new RegExp(`Hari\\s*[/,]?\\s*tanggal\\s*:?\\s*(?:[A-Za-z]+\\s*,?\\s*)?(${TGL})`, 'i').exec(t)?.[1]), surat
  };
}

/** Isi Surat rujukan dari undangan. Surat penyedia dipilih menurut IP-HUB BA ini. */
export function terapkanUndangan(f: BaForm, u: UndanganBa): { form: BaForm; pesan: Pesan[] } {
  const pesan: Pesan[] = []; const hub = hubNo(f.lampiran?.hub || f.sla.find((t) => hubNo(t.hub))?.hub || '');
  const s = u.surat.length === 1 && (!hub || !u.surat[0].hub || hubNo(u.surat[0].hub) === hub) ? u.surat[0] : hub ? u.surat.find((x) => hubNo(x.hub) === hub) : undefined;
  const rj = { ...emptyRujukan(), ...f.rujukan, undangan_nomor: u.nomor, undangan_perihal: u.perihal, undangan_tanggal: u.tanggal };
  pesan.push({ jenis: 'ok', teks: `Undangan BAKTI ${u.nomor}.` });
  if (s) {
    Object.assign(rj, { surat_nomor: s.nomor, surat_perihal: s.perihal, surat_tanggal: s.tanggal });
    pesan.push({ jenis: 'ok', teks: `Surat penyedia${s.hub ? ` untuk ${s.hub}` : ''}: ${s.nomor}.` });
  } else pesan.push({ jenis: 'perlu', teks: !u.surat.length ? 'Nomor surat penyedia tidak terbaca di undangan. Isi di tab B.'
    : hub ? `Surat penyedia untuk H${hub} tidak ada di undangan ini (yang ada: ${u.surat.map((x) => x.hub || x.nomor).join(', ')}). Isi di tab B.`
      : `Undangan merujuk ${u.surat.length} surat penyedia (${u.surat.map((x) => x.hub || x.nomor).join(', ')}). Unggah Excel SLA agar surat yang sesuai dipilih.` });
  const kurang = [!u.perihal && 'perihal undangan', !u.tanggal && 'tanggal undangan', s && !s.tanggal && 'tanggal surat penyedia'].filter(Boolean);
  if (kurang.length) pesan.push({ jenis: 'perlu', teks: `Belum terbaca: ${kurang.join(', ')}. Isi di tab B.` });
  if (u.rapat) pesan.push({ jenis: 'ok', teks: `Tanggal verifikasi mengikuti hari rapat di undangan.` });
  return { form: { ...f, rujukan: rj, tanggal: u.rapat || f.tanggal }, pesan };
}
