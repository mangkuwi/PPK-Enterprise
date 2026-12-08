import { formatRupiah } from '@shared/ppk/money';
import { MONTH_LABEL, type PpkReport, type ReportTotal } from '@shared/ppk/forecast';

/**
 * Slide visual laporan PowerPoint: kartu angka, grafik batang per program dan per bulan, poin penting.
 * Digambar dengan bentuk DrawingML biasa (bukan objek chart) agar tampil sama di PowerPoint dan LibreOffice.
 * Semua angka dari PpkReport yang sama dengan halaman Monitoring & Prognosis; poin penting disusun aturan, tanpa AI.
 */

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rp = (n: number) => formatRupiah(n);
const month = (m: string | null) => (m ? `${MONTH_LABEL[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : '—');
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1).replace('.', ',')}%` : '—');
const progName = (p: string) => p || 'Belum terbebankan';

// Warna selaras template BAKTI (header teal, nomor halaman kuning).
export const C = { teal: '0E8A84', tealSoft: '9FD3CF', tealBg: 'EAF5F4', amber: 'F2B400', red: 'C62828', green: '2E8B57', grey: '6B7B7B', track: 'E3EAEA', ink: '1F2D2D', card: 'F4F8F8', white: 'FFFFFF' };

// Area isi di bawah header template (EMU, slide 16:9).
const X0 = 457200; const W = 11277600; const Y0 = 800000; const Y1 = 6450000;

interface Run { t: string; sz: number; b?: boolean; c?: string }
interface ShapeOpt { fill?: string; geom?: string; paras?: Array<{ runs: Run[]; algn?: 'l' | 'ctr' | 'r' }>; anchor?: 't' | 'ctr' | 'b'; inset?: number }

/** Satu bentuk dengan teks opsional; id unik per slide dari penghitung. */
function shapeXml(id: number, x: number, y: number, w: number, h: number, o: ShapeOpt): string {
  const geom = o.geom ?? 'rect';
  const adj = geom === 'roundRect' ? '<a:gd name="adj" fmla="val 6000"/>' : '';
  const ins = o.inset ?? 91440;
  const paras = (o.paras ?? [{ runs: [] }]).map((p) => `<a:p><a:pPr algn="${p.algn ?? 'l'}"/>${p.runs.map((r) =>
    `<a:r><a:rPr lang="id-ID" sz="${Math.round(r.sz * 100)}"${r.b ? ' b="1"' : ''} dirty="0"><a:solidFill><a:srgbClr val="${r.c ?? C.ink}"/></a:solidFill></a:rPr><a:t>${esc(r.t)}</a:t></a:r>`).join('')}</a:p>`).join('');
  return `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="Visual ${id}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>`
    + `<p:spPr><a:xfrm><a:off x="${Math.round(x)}" y="${Math.round(y)}"/><a:ext cx="${Math.max(1, Math.round(w))}" cy="${Math.max(1, Math.round(h))}"/></a:xfrm>`
    + `<a:prstGeom prst="${geom}"><a:avLst>${adj}</a:avLst></a:prstGeom>${o.fill ? `<a:solidFill><a:srgbClr val="${o.fill}"/></a:solidFill>` : '<a:noFill/>'}<a:ln><a:noFill/></a:ln></p:spPr>`
    + `<p:txBody><a:bodyPr wrap="square" lIns="${ins}" rIns="${ins}" tIns="${ins / 2}" bIns="${ins / 2}" anchor="${o.anchor ?? 't'}"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
}

/** Pengumpul bentuk satu slide. */
function canvas() {
  let id = 900; const parts: string[] = [];
  const add = (x: number, y: number, w: number, h: number, o: ShapeOpt) => { parts.push(shapeXml(id++, x, y, w, h, o)); };
  const text = (x: number, y: number, w: number, h: number, runs: Run[], algn: 'l' | 'ctr' | 'r' = 'l', anchor: 't' | 'ctr' | 'b' = 'ctr') =>
    add(x, y, w, h, { paras: [{ runs, algn }], anchor, inset: 0 });
  return { add, text, xml: () => parts.join('') };
}

/** Status program: kurang (merah), hampir habis ≥ 90% (kuning), aman (hijau). */
export function status(t: ReportTotal): { label: string; color: string } {
  if (t.akhir < 0) return { label: 'Diperkirakan kurang', color: C.red };
  if (t.pagu > 0 && t.prognosis / t.pagu >= 0.9) return { label: 'Hampir habis', color: C.amber };
  return { label: 'Aman', color: C.green };
}

/** Poin penting, disusun dari angka laporan (tanpa AI). */
export function keyPoints(r: PpkReport, tot: ReportTotal, progs: ReportTotal[]): string[] {
  const out = [`Realisasi dibayar s.d. ${month(r.cutoff)} ${rp(tot.paid)} (${pct(tot.paid, tot.pagu)} dari pagu).`];
  out.push(tot.akhir < 0
    ? `Prognosis s.d. ${month(r.until)} ${rp(tot.prognosis)}, melebihi pagu ${rp(-tot.akhir)}.`
    : `Prognosis s.d. ${month(r.until)} ${rp(tot.prognosis)}, masih tersisa ${rp(tot.akhir)}.`);
  for (const p of progs.filter((p) => p.akhir < 0).slice(0, 2)) out.push(`${progName(p.program)} diperkirakan kurang ${rp(-p.akhir)}.`);
  const short = progs.filter((p) => p.cukup_bulan !== null && (p.cukup_bulan === 0 || (p.cukup_sampai ?? '') < `${r.year}-12`));
  for (const p of short.slice(0, 2)) out.push(p.cukup_bulan === 0
    ? `Sisa anggaran ${progName(p.program)} tidak cukup untuk ${month(p.cukup_mulai)}.`
    : `Sisa anggaran ${progName(p.program)} cukup s.d. ${month(p.cukup_sampai)}, belum sampai Desember.`);
  const nBill = r.bills.draft + r.bills.unpaid;
  if (nBill) out.push(`${nBill} tagihan belum dibayar senilai ${rp(r.bills.draft_amount + r.bills.unpaid_amount)}.`);
  return out.slice(0, 6);
}

const bullet = (t: string) => ({ runs: [{ t: `•  ${t}`, sz: 12 }] });

/** Slide 1: kartu angka utama + batang penyerapan per program + poin penting. */
export function summarySlide(r: PpkReport, tot: ReportTotal, progs: ReportTotal[]): string {
  const c = canvas();
  const gap = 182880; const cw = (W - 3 * gap) / 4; const ch = 1100000;
  const st = status(tot);
  const cards: Array<[string, string, string, string]> = [
    ['Pagu TA ' + r.year, rp(tot.pagu), progs.length > 1 ? `${progs.length} program` : progName(tot.program), C.teal],
    [`Dibayar s.d. ${month(r.cutoff)}`, rp(tot.paid), `${pct(tot.paid, tot.pagu)} dari pagu`, C.teal],
    [`Prognosis s.d. ${month(r.until)}`, rp(tot.prognosis), `${pct(tot.prognosis, tot.pagu)} dari pagu`, C.amber],
    [tot.akhir < 0 ? 'Kekurangan anggaran' : 'Sisa anggaran', rp(Math.abs(tot.akhir)), st.label, st.color]
  ];
  cards.forEach(([label, value, sub, color], i) => {
    const x = X0 + i * (cw + gap);
    c.add(x, Y0, cw, ch, { fill: C.card, geom: 'roundRect' });
    c.add(x, Y0, 64000, ch, { fill: color });
    c.text(x + 182880, Y0 + 90000, cw - 260000, 300000, [{ t: label, sz: 11, c: C.grey }]);
    c.text(x + 182880, Y0 + 380000, cw - 260000, 400000, [{ t: value, sz: 18, b: true, c: i === 3 ? color : C.ink }]);
    c.text(x + 182880, Y0 + 770000, cw - 260000, 260000, [{ t: sub, sz: 10, c: i === 3 ? color : C.grey }]);
  });

  // Batang penyerapan per program (kiri bawah).
  const top = Y0 + ch + 300000; const leftW = 7200000;
  c.text(X0, top, leftW, 300000, [{ t: `Penyerapan pagu per program s.d. ${month(r.until)}`, sz: 13, b: true, c: C.teal }]);
  const legendY = Y1 - 260000;
  const rows = progs.length ? progs : [tot];
  const rowH = Math.min(560000, (legendY - (top + 400000)) / rows.length);
  const nameW = 1750000; const valW = 1050000; const barX = X0 + nameW; const barW = leftW - nameW - valW;
  rows.forEach((p, i) => {
    const y = top + 400000 + i * rowH; const bh = Math.min(260000, rowH * 0.5); const by = y + (rowH - bh) / 2;
    c.text(X0, y, nameW - 91440, rowH, [{ t: progName(p.program), sz: 11, b: true }]);
    c.add(barX, by, barW, bh, { fill: C.track });
    const scale = barW / Math.max(p.pagu, p.prognosis, 1);
    let x = barX;
    for (const [v, col] of [[p.paid, C.teal], [p.proses, C.amber], [p.estimate, C.tealSoft]] as const) {
      if (v > 0) { c.add(x, by, v * scale, bh, { fill: col }); x += v * scale; }
    }
    if (p.prognosis > p.pagu && p.pagu > 0) c.add(barX + p.pagu * scale - 12000, by - 50000, 24000, bh + 100000, { fill: C.red }); // garis pagu
    c.text(barX + barW + 91440, y, valW - 91440, rowH, [{ t: pct(p.prognosis, p.pagu), sz: 11, b: true, c: status(p).color }], 'r');
  });
  const legend: Array<[string, string]> = [[C.teal, 'Dibayar'], [C.amber, 'Tagihan dalam proses'], [C.tealSoft, 'Estimasi']];
  legend.forEach(([col, t], i) => {
    const x = barX + i * 1700000;
    c.add(x, legendY + 70000, 140000, 140000, { fill: col });
    c.text(x + 200000, legendY, 1450000, 280000, [{ t, sz: 10, c: C.grey }]);
  });

  // Poin penting (kanan bawah).
  const px = X0 + leftW + 300000; const pw = W - leftW - 300000;
  c.add(px, top, pw, Y1 - top, { fill: C.tealBg, geom: 'roundRect', inset: 137160,
    paras: [{ runs: [{ t: 'Poin penting', sz: 13, b: true, c: C.teal }] }, ...keyPoints(r, tot, progs).map(bullet)] });
  return c.xml();
}

/** Slide 2: ketersediaan anggaran per program, satu kartu per program dengan lencana status. */
export function availabilitySlide(r: PpkReport, progs: ReportTotal[]): string {
  const c = canvas();
  const rows = progs.slice(0, 6);
  const gap = 120000; const rh = Math.min(1000000, (Y1 - Y0 - gap * (rows.length - 1)) / Math.max(rows.length, 1));
  const cols: Array<[string, number]> = [['Sisa setelah pembelian', 2350000], ['Sisa pagu setelah pembayaran', 2350000], ['Biaya per bulan', 2100000]];
  rows.forEach((p, i) => {
    const y = Y0 + i * (rh + gap);
    const full = p.cukup_bulan !== null && p.cukup_bulan > 0 && (p.cukup_sampai ?? '') >= `${r.year}-12`;
    const [badge, color] = p.cukup_bulan === null ? ['Belum ada kontrak aktif', C.grey]
      : p.cukup_bulan === 0 ? [`Tidak cukup untuk ${month(p.cukup_mulai)}`, C.red]
        : full ? [`Cukup s.d. ${month(p.cukup_sampai)}`, C.green]
          : [`Cukup ${p.cukup_bulan} bulan, s.d. ${month(p.cukup_sampai)}`, C.amber];
    c.add(X0, y, W, rh, { fill: C.card, geom: 'roundRect' });
    c.add(X0, y, 64000, rh, { fill: color });
    c.text(X0 + 182880, y, 2000000, rh, [{ t: progName(p.program), sz: 13, b: true }]);
    c.add(X0 + 2250000, y + rh / 2 - 190000, 2300000, 380000, { fill: color, geom: 'roundRect', anchor: 'ctr', paras: [{ runs: [{ t: badge, sz: 10, b: true, c: C.white }], algn: 'ctr' }] });
    let x = X0 + 4750000;
    for (const [label, w] of cols) {
      const v = label.startsWith('Biaya') ? (p.per_bulan ? rp(p.per_bulan) : '—') : rp(label.includes('pembelian') ? p.sisa_beli : p.sisa_bayar);
      const neg = !label.startsWith('Biaya') && (label.includes('pembelian') ? p.sisa_beli : p.sisa_bayar) < 0;
      c.text(x, y + rh / 2 - 300000, w - 91440, 260000, [{ t: label, sz: 9, c: C.grey }], 'r', 'b');
      c.text(x, y + rh / 2 - 30000, w - 91440, 320000, [{ t: v, sz: 13, b: true, c: neg ? C.red : C.ink }], 'r', 't');
      x += w;
    }
  });
  return c.xml();
}

/** Slide 3: grafik batang per bulan layanan (dibayar, proses, estimasi), jumlah rupiah penuh di atas batang. */
export function monthlySlide(r: PpkReport, tot: ReportTotal): string {
  const c = canvas();
  const legendY = Y1 - 260000; const labelH = 300000;
  const baseY = legendY - labelH - 80000; const topY = Y0 + 700000; // ruang judul + label nilai di atas batang
  const sums = tot.months.map((m) => m.paid + m.proses + m.estimate);
  const max = Math.max(...sums, 1);
  const slot = W / Math.max(tot.months.length, 1); const bw = slot * 0.56;
  c.add(X0, baseY, W, 12000, { fill: C.grey });
  tot.months.forEach((m, i) => {
    const x = X0 + i * slot + (slot - bw) / 2; let y = baseY;
    for (const [v, col] of [[m.paid, C.teal], [m.proses, C.amber], [m.estimate, C.tealSoft]] as const) {
      if (v <= 0) continue;
      const h = (v / max) * (baseY - topY); y -= h; c.add(x, y, bw, h, { fill: col });
    }
    if (sums[i] > 0) c.text(X0 + i * slot, y - 260000, slot, 240000, [{ t: rp(sums[i]), sz: 8, b: true, c: C.ink }], 'ctr', 'b');
    c.text(X0 + i * slot, baseY + 40000, slot, labelH, [{ t: MONTH_LABEL[Number(m.month.slice(5)) - 1], sz: 10, b: m.month === r.cutoff, c: m.month <= r.cutoff ? C.ink : C.grey }], 'ctr');
  });
  const legend: Array<[string, string]> = [[C.teal, 'Dibayar'], [C.amber, 'Tagihan dalam proses'], [C.tealSoft, `Estimasi (sesudah ${month(r.cutoff)})`]];
  legend.forEach(([col, t], i) => {
    const x = X0 + i * 2400000;
    c.add(x, legendY + 70000, 140000, 140000, { fill: col });
    c.text(x + 200000, legendY, 2150000, 280000, [{ t, sz: 10, c: C.grey }]);
  });
  c.text(X0, Y0, W, 300000, [{ t: `Jumlah s.d. ${month(r.until)}: ${rp(tot.prognosis)} dari pagu ${rp(tot.pagu)}`, sz: 13, b: true, c: C.teal }]);
  return c.xml();
}
