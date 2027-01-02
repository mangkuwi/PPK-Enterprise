import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Copy, Download, Eye, FileSpreadsheet, FileUp, Pencil, Plus, Save, Trash2 } from 'lucide-react';
import { Page } from '@/components/layout/Page';
import { Badge, Card, Empty, PageHeader } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Field, Input, Select } from '@/components/ui/form';
import { errMsg, useFeedback } from '@/components/ui/feedback';
import { useAsync } from '@/hooks/useAsync';
import { usePpkAccess } from '@/features/ppk/usePpkAccess';
import { PpkGate } from '@/features/ppk/PpkGate';
import { RupiahInput, rp } from '@/features/ppk/inputs';
import { api } from '@/services/api';
import { jakartaToday } from '@shared/date';
import type { BankSignature, Specimen } from '@shared/invitation';
import { emptyData, slaWajar, terapkanBa, verifFormHtml, type BaRead, type VerifData, type VerifForm } from '@shared/ppk/verifForm';

interface Cur { id: string | null; version: number | null; nama: string; data: VerifData }
type BaHasil = { ba: BaRead; form_id: string | null };
const lengkap = (f: VerifForm) => f.rows.filter((r) => slaWajar(r.sla) && r.harga !== null).length;
const newId = () => crypto.randomUUID();

export default function VerifFormPage() {
  const { can } = usePpkAccess();
  const edit = can('write');
  const { toast, confirm } = useFeedback();
  const list = useAsync(() => api.ppk.verif.list(), []);
  const [cur, setCur] = useState<Cur | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pilih, setPilih] = useState<Set<string>>(new Set());
  const [periodeSemua, setPeriodeSemua] = useState('');
  const [sla, setSla] = useState<'tercatat' | 'final'>('tercatat');
  const [ubah, setUbah] = useState<VerifForm | null>(null);
  const [lihat, setLihat] = useState<VerifForm | null>(null);
  const [baHasil, setBaHasil] = useState<BaHasil[] | null>(null);
  const [ttd, setTtd] = useState<string[]>(['', '', '']);
  const mine = useAsync(() => api.tandatangan.mine().catch(() => [] as Specimen[]), []);
  const bank = useAsync(() => api.tandatangan.bank().catch(() => [] as BankSignature[]), []);

  const open = async (id: string) => {
    try { const b = await api.ppk.verif.get(id); setCur({ id: b.id, version: b.version, nama: b.nama, data: b.data }); setPilih(new Set(b.data.forms.map((f) => f.id))); setDirty(false); }
    catch (e) { toast(errMsg(e), 'error'); }
  };
  useEffect(() => { if (!cur && list.data?.[0]) void open(list.data[0].id); }, [list.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const change = (fn: (d: VerifData) => VerifData) => { setCur((c) => (c ? { ...c, data: fn(c.data) } : c)); setDirty(true); };
  const setForm = (f: VerifForm) => change((d) => ({ ...d, forms: d.forms.map((x) => (x.id === f.id ? f : x)) }));

  const save = async (): Promise<Cur | null> => {
    if (!cur) return null;
    setBusy('save');
    try {
      const b = await api.ppk.verif.save(cur.id, cur.version, cur.nama, cur.data);
      const next = { id: b.id, version: b.version, nama: b.nama, data: b.data };
      setCur(next); setDirty(false); list.reload(); toast('Form verifikasi disimpan.', 'success');
      return next;
    } catch (e) { toast(errMsg(e), 'error'); return null; } finally { setBusy(null); }
  };
  const saved = async () => (dirty || !cur?.id ? save() : cur);

  // Periode baru = salinan form periode ini (judul, penyedia, wilayah, kapasitas, penandatangan); isian per periode dikosongkan.
  const baru = async () => {
    if (dirty && !await confirm({ title: 'Perubahan belum disimpan', message: 'Buat periode baru tanpa menyimpan perubahan di periode ini?', confirmLabel: 'Lanjutkan' })) return;
    const base = cur?.data ?? emptyData();
    const data: VerifData = { ...base, tanggal_penerimaan: null, tanggal_persetujuan: null,
      forms: base.forms.map((f) => ({ ...f, id: newId(), nomor_surat: '', tanggal_surat: null, ba_nomor: '', rows: f.rows.map((r) => ({ ...r, sla: '', harga: null })) })) };
    setCur({ id: null, version: null, nama: 'Periode baru', data }); setPilih(new Set(data.forms.map((f) => f.id))); setDirty(true);
  };
  const impor = async () => {
    setBusy('impor');
    try {
      const r = await api.ppk.verif.importExcel();
      if (!r) return;
      for (const e of r.errors) toast(e, 'error');
      if (!r.forms.length) return;
      const ids = r.forms.map((f) => f.id);
      if (!cur) setCur({ id: null, version: null, nama: r.forms[0].periode || 'Periode baru', data: { ...emptyData(), forms: r.forms, signers: r.signers ?? emptyData().signers } });
      else change((d) => ({ ...d, forms: [...d.forms, ...r.forms], signers: d.signers.some((s) => s.nama) ? d.signers : (r.signers ?? d.signers) }));
      setPilih((p) => new Set([...p, ...ids])); setDirty(true);
      toast(`${r.forms.length} form ditambahkan dari Excel. Periksa lalu simpan.`, 'success');
    } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(null); }
  };
  const bacaBa = async () => {
    const c = await saved();
    if (!c?.id) return;
    setBusy('ba');
    try { const r = await api.ppk.verif.readBa(c.id); if (r) setBaHasil(r); } catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(null); }
  };
  const terapkan = (hasil: BaHasil[]) => {
    const pesan: string[] = []; let n = 0;
    change((d) => ({ ...d, forms: d.forms.map((f) => {
      const h = hasil.find((x) => x.form_id === f.id);
      if (!h) return f;
      const { form, belum } = terapkanBa(f, h.ba, sla);
      n++; if (belum.length) pesan.push(`${f.judul}: baris ${belum.join(', ')} tidak ada di BA.`);
      return form;
    }) }));
    setBaHasil(null);
    toast(`${n} form diisi dari BA. ${pesan.join(' ')} Periksa lalu simpan.`, pesan.length ? 'info' : 'success');
  };
  const unduh = async () => {
    const c = await saved();
    if (!c?.id) return;
    const ids = c.data.forms.filter((f) => pilih.has(f.id)).map((f) => f.id);
    if (!ids.length) { toast('Centang minimal satu form.', 'error'); return; }
    const refs = ttd.map((v) => (!v ? null : v.startsWith('s:') ? { specimen_id: v.slice(2) } : { bank_id: v.slice(2) }));
    setBusy('unduh');
    try { const r = await api.ppk.verif.export(c.id, refs, ids); if (!r.canceled) toast(`${ids.length} form diunduh dalam ZIP${refs.some(Boolean) ? ' dengan tanda tangan' : ''}.`, 'success'); }
    catch (e) { toast(errMsg(e), 'error'); } finally { setBusy(null); }
  };
  const arsip = async () => {
    if (!cur?.id || !await confirm({ title: 'Hapus periode', message: `Hapus "${cur.nama}" dari daftar? Riwayatnya tetap tersimpan.`, confirmLabel: 'Hapus', destructive: true })) return;
    try { await api.ppk.verif.archive(cur.id); setCur(null); list.reload(); } catch (e) { toast(errMsg(e), 'error'); }
  };

  const ttdOpsi = useMemo(() => [
    ...(mine.data ?? []).filter((s) => s.kind === 'ttd').map((s) => ({ v: `s:${s.id}`, label: `TTD saya (${s.user_name})`, url: s.data_url })),
    ...(bank.data ?? []).map((b) => ({ v: `b:${b.id}`, label: `${b.nama}${b.jabatan ? ` · ${b.jabatan}` : ''}`, url: b.data_url }))
  ], [mine.data, bank.data]);
  const ttdUrl = (v: string) => ttdOpsi.find((o) => o.v === v)?.url ?? null;
  const forms = cur?.data.forms ?? [];

  return (
    <Page>
      <PpkGate>
        <PageHeader title="Form Verifikasi Penyedia" subtitle="Form Reviu dan Form Persetujuan per periode: isi SLA dan harga dari BA Verifikasi, lalu unduh semua PDF sekaligus dengan tanda tangan."
          actions={<>
            <Select className="w-56" value={cur?.id ?? ''} onChange={(e) => void open(e.target.value)} aria-label="Periode">
              {!cur?.id && <option value="">{cur ? `${cur.nama} (belum disimpan)` : 'Pilih periode'}</option>}
              {(list.data ?? []).map((b) => <option key={b.id} value={b.id}>{b.nama} · {b.forms} form</option>)}
            </Select>
            {edit && <Button variant="outline" onClick={() => void baru()}><Copy size={16} />Periode baru</Button>}
            {edit && <Button variant="outline" disabled={!!busy} onClick={() => void impor()}><FileSpreadsheet size={16} />{busy === 'impor' ? 'Membaca…' : 'Impor Excel form'}</Button>}
            {edit && cur && <Button className="bg-blue-600 hover:bg-blue-700" disabled={!!busy || !dirty} onClick={() => void save()}><Save size={16} />{dirty ? 'Simpan' : 'Tersimpan'}</Button>}
          </>} />

        {list.error && <Empty>{list.error}</Empty>}
        {!cur && !list.loading && <Empty>Belum ada form. Mulai dengan <b>Impor Excel form</b> (boleh pilih beberapa file sekaligus, atau satu ZIP).</Empty>}
        {cur && <>
          <Card className="mb-4 grid gap-3 p-4 md:grid-cols-4">
            <Field label="Nama periode" required><Input value={cur.nama} disabled={!edit} onChange={(e) => { setCur({ ...cur, nama: e.target.value }); setDirty(true); }} /></Field>
            <Field label="Tanggal Form Penerimaan (Reviu)"><Input type="date" disabled={!edit} value={cur.data.tanggal_penerimaan ?? ''} onChange={(e) => change((d) => ({ ...d, tanggal_penerimaan: e.target.value || null }))} /></Field>
            <Field label="Tanggal Form Persetujuan" hint="Kosong = sama dengan tanggal penerimaan."><Input type="date" disabled={!edit} value={cur.data.tanggal_persetujuan ?? ''} onChange={(e) => change((d) => ({ ...d, tanggal_persetujuan: e.target.value || null }))} /></Field>
            <Field label="Ubah periode form yang dicentang" hint={`Contoh: "1-10 Desember ${jakartaToday().slice(0, 4)}".`}>
              <div className="flex gap-2"><Input value={periodeSemua} disabled={!edit} onChange={(e) => setPeriodeSemua(e.target.value)} placeholder={`1-10 Desember ${jakartaToday().slice(0, 4)}`} />
                <Button variant="outline" disabled={!edit || !periodeSemua.trim() || !pilih.size} onClick={() => change((d) => ({ ...d, forms: d.forms.map((f) => (pilih.has(f.id) ? { ...f, periode: periodeSemua.trim() } : f)) }))}>Terapkan</Button></div>
            </Field>
          </Card>

          <Card className="mb-4 overflow-x-auto p-0">
            <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 px-4 py-3">
              <div className="mr-auto font-semibold text-navy-900">{forms.length} form · {pilih.size} dicentang</div>
              {edit && <>
                <Select className="w-44" value={sla} onChange={(e) => setSla(e.target.value as 'tercatat' | 'final')} aria-label="SLA yang dipakai"><option value="tercatat">SLA: nilai Tercatat</option><option value="final">SLA: nilai Final</option></Select>
                <Button variant="outline" disabled={!!busy || !forms.length} onClick={() => void bacaBa()}><FileUp size={16} />{busy === 'ba' ? 'Membaca BA… (±5 detik per BA)' : 'Unggah BA Verifikasi (PDF/ZIP)'}</Button>
                <Button variant="outline" onClick={() => { const f: VerifForm = { id: newId(), judul: '', pekerjaan: '', penyedia: '', periode: forms[0]?.periode ?? '', nomor_surat: '', tanggal_surat: null, ba_nomor: '', rows: [{ wilayah: '', kapasitas: '', sla: '', harga: null }] }; setUbah(f); }}><Plus size={16} />Form</Button>
              </>}
            </div>
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr>
                <th className="w-8 px-3 py-2"><input type="checkbox" aria-label="Centang semua" checked={!!forms.length && pilih.size === forms.length} onChange={(e) => setPilih(new Set(e.target.checked ? forms.map((f) => f.id) : []))} /></th>
                <th className="px-3 py-2">Pekerjaan / Penyedia</th><th className="px-3 py-2">Periode</th><th className="px-3 py-2">Surat penyedia</th><th className="px-3 py-2">SLA & harga</th><th className="px-3 py-2 text-right">Total harga</th><th className="px-3 py-2" />
              </tr></thead>
              <tbody>{forms.map((f) => {
                const ok = lengkap(f); const total = f.rows.reduce((a, r) => a + (r.harga ?? 0), 0);
                return (<tr key={f.id} className="border-t border-slate-100 align-top">
                  <td className="px-3 py-2"><input type="checkbox" aria-label={`Centang ${f.judul}`} checked={pilih.has(f.id)} onChange={(e) => setPilih((p) => { const n = new Set(p); if (e.target.checked) n.add(f.id); else n.delete(f.id); return n; })} /></td>
                  <td className="px-3 py-2"><div className="font-medium text-navy-900">{f.judul || '(tanpa judul)'}</div><div className="text-xs text-slate-500">{f.penyedia}{f.ba_nomor && ` · BA ${f.ba_nomor}`}</div></td>
                  <td className="px-3 py-2">{edit ? <Input className="h-8 w-44" value={f.periode} onChange={(e) => setForm({ ...f, periode: e.target.value })} aria-label={`Periode ${f.judul}`} /> : f.periode}</td>
                  <td className="px-3 py-2 text-xs">{f.nomor_surat || <span className="text-amber-700">Belum ada</span>}<div className="text-slate-500">{f.tanggal_surat ?? ''}</div></td>
                  <td className="px-3 py-2">{ok === f.rows.length ? <Badge tone="green"><CheckCircle2 size={12} className="mr-1 inline" />{ok}/{f.rows.length} lengkap</Badge> : <Badge tone="amber">{ok}/{f.rows.length} baris terisi</Badge>}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{rp(total)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    <Button size="sm" variant="ghost" onClick={() => setLihat(f)} aria-label="Pratinjau"><Eye size={15} /></Button>
                    {edit && <Button size="sm" variant="ghost" onClick={() => setUbah(f)} aria-label="Ubah"><Pencil size={15} /></Button>}
                    {edit && <Button size="sm" variant="ghost" aria-label="Hapus form" onClick={() => void confirm({ title: 'Hapus form', message: `Hapus ${f.judul} (${f.penyedia}) dari periode ini?`, confirmLabel: 'Hapus', destructive: true }).then((y) => { if (y) change((d) => ({ ...d, forms: d.forms.filter((x) => x.id !== f.id) })); })}><Trash2 size={15} /></Button>}
                  </td>
                </tr>);
              })}</tbody>
            </table>
            {!forms.length && <div className="p-4"><Empty>Belum ada form di periode ini. Klik <b>Impor Excel form</b>.</Empty></div>}
          </Card>

          <Card className="mb-4 p-4">
            <div className="mb-3 font-semibold text-navy-900">Penandatangan & TTD massal</div>
            <div className="grid gap-4 md:grid-cols-3">
              {cur.data.signers.map((s, i) => (
                <div key={i} className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <Field label="Jabatan"><Input value={s.jabatan} disabled={!edit} onChange={(e) => change((d) => ({ ...d, signers: d.signers.map((x, k) => (k === i ? { ...x, jabatan: e.target.value } : x)) }))} /></Field>
                  <Field label="Nama"><Input value={s.nama} disabled={!edit} onChange={(e) => change((d) => ({ ...d, signers: d.signers.map((x, k) => (k === i ? { ...x, nama: e.target.value } : x)) }))} /></Field>
                  <Field label="NIP / NIK"><Input value={s.nomor} disabled={!edit} placeholder="NIP : 123" onChange={(e) => change((d) => ({ ...d, signers: d.signers.map((x, k) => (k === i ? { ...x, nomor: e.target.value } : x)) }))} /></Field>
                  <Field label="Tanda tangan di semua form">
                    <Select value={ttd[i]} onChange={(e) => setTtd((t) => t.map((x, k) => (k === i ? e.target.value : x)))}>
                      <option value="">Tanpa tanda tangan</option>
                      {ttdOpsi.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
                    </Select>
                  </Field>
                  {ttd[i] && <img src={ttdUrl(ttd[i]) ?? ''} alt="Tanda tangan" className="mx-auto h-14 object-contain" />}
                </div>))}
            </div>
            {!ttdOpsi.length && <p className="mt-2 text-xs text-slate-500">Belum ada tanda tangan. Unggah TTD Anda di Pengaturan → Paraf & Tanda Tangan.</p>}
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <Button className="bg-blue-600 hover:bg-blue-700" disabled={!!busy || !pilih.size} onClick={() => void unduh()}><Download size={16} />{busy === 'unduh' ? 'Membuat PDF…' : `Unduh ${pilih.size} form (PDF dalam ZIP)`}</Button>
              {edit && cur.id && <Button variant="outline" className="ml-auto" onClick={() => void arsip()}><Trash2 size={15} />Hapus periode</Button>}
            </div>
          </Card>
        </>}

        {ubah && <FormDialog form={ubah} onClose={() => setUbah(null)} onSave={(f) => { if (forms.some((x) => x.id === f.id)) setForm(f); else { change((d) => ({ ...d, forms: [...d.forms, f] })); setPilih((p) => new Set([...p, f.id])); } setUbah(null); }} />}
        {lihat && cur && <Dialog open onOpenChange={(o) => { if (!o) setLihat(null); }}>
          <DialogContent wide title={`Pratinjau ${lihat.judul}`} description="Halaman 1 Form Reviu, halaman 2 Form Persetujuan.">
            <iframe title="Pratinjau form" className="h-[70vh] w-full rounded border border-slate-200 bg-white" srcDoc={verifFormHtml(forms.find((f) => f.id === lihat.id) ?? lihat, cur.data, ttd.map((v) => (v ? ttdUrl(v) : null)))} />
          </DialogContent></Dialog>}
        {baHasil && <BaDialog hasil={baHasil} forms={forms} sla={sla} onClose={() => setBaHasil(null)} onApply={terapkan} />}
      </PpkGate>
    </Page>
  );
}

function FormDialog({ form, onClose, onSave }: { form: VerifForm; onClose: () => void; onSave: (f: VerifForm) => void }) {
  const [f, setF] = useState(form);
  const setRow = (i: number, patch: Partial<VerifForm['rows'][number]>) => setF({ ...f, rows: f.rows.map((r, k) => (k === i ? { ...r, ...patch } : r)) });
  const badSla = f.rows.some((r) => r.sla && !slaWajar(r.sla));
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title={form.judul ? `Ubah ${form.judul}` : 'Form baru'} footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={!f.judul.trim() || !f.penyedia.trim() || badSla} onClick={() => onSave(f)}>Pakai</Button></>}>
        <div className="grid gap-3 md:grid-cols-2">
          <Field label="Judul (baris ke-3 form)" required><Input value={f.judul} onChange={(e) => setF({ ...f, judul: e.target.value })} placeholder="PEKERJAAN IP TRANSIT H58" /></Field>
          <Field label="Pekerjaan (di kalimat pembuka)"><Input value={f.pekerjaan} onChange={(e) => setF({ ...f, pekerjaan: e.target.value })} placeholder="IP Transit" /></Field>
          <Field label="Nama penyedia" required><Input value={f.penyedia} onChange={(e) => setF({ ...f, penyedia: e.target.value })} /></Field>
          <Field label="Periode"><Input value={f.periode} onChange={(e) => setF({ ...f, periode: e.target.value })} placeholder={`1-10 Desember ${jakartaToday().slice(0, 4)}`} /></Field>
          <Field label="Nomor surat permohonan penyedia"><Input value={f.nomor_surat} onChange={(e) => setF({ ...f, nomor_surat: e.target.value })} /></Field>
          <Field label="Tanggal surat"><Input type="date" value={f.tanggal_surat ?? ''} onChange={(e) => setF({ ...f, tanggal_surat: e.target.value || null })} /></Field>
        </div>
        <table className="mt-4 w-full text-sm">
          <thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-1">Wilayah</th><th className="py-1">Kapasitas (Gbps)</th><th className="py-1">SLA</th><th className="py-1">Harga (Rp)</th><th /></tr></thead>
          <tbody>{f.rows.map((r, i) => (<tr key={i}>
            <td className="py-1 pr-2"><Input value={r.wilayah} onChange={(e) => setRow(i, { wilayah: e.target.value })} aria-label="Wilayah" /></td>
            <td className="w-28 py-1 pr-2"><Input value={r.kapasitas} onChange={(e) => setRow(i, { kapasitas: e.target.value })} aria-label="Kapasitas" /></td>
            <td className="w-32 py-1 pr-2"><Input value={r.sla} aria-invalid={!!r.sla && !slaWajar(r.sla)} onChange={(e) => setRow(i, { sla: e.target.value })} placeholder="99,9653%" aria-label="SLA" /></td>
            <td className="w-48 py-1 pr-2"><RupiahInput value={r.harga} onChange={(v) => setRow(i, { harga: v })} aria-label="Harga" /></td>
            <td className="py-1"><Button size="sm" variant="ghost" aria-label="Hapus baris" disabled={f.rows.length < 2} onClick={() => setF({ ...f, rows: f.rows.filter((_, k) => k !== i) })}><Trash2 size={14} /></Button></td>
          </tr>))}</tbody>
        </table>
        <Button size="sm" variant="outline" className="mt-2" onClick={() => setF({ ...f, rows: [...f.rows, { wilayah: '', kapasitas: '', sla: '', harga: null }] })}><Plus size={14} />Baris</Button>
      </DialogContent>
    </Dialog>
  );
}

function BaDialog({ hasil, forms, sla, onClose, onApply }: { hasil: BaHasil[]; forms: VerifForm[]; sla: 'tercatat' | 'final'; onClose: () => void; onApply: (h: BaHasil[]) => void }) {
  const [h, setH] = useState(hasil);
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent wide title={`Hasil baca ${h.length} BA Verifikasi`} description={`SLA diambil dari kolom ${sla === 'final' ? 'Final' : 'Tercatat'}, harga dari kolom Pembayaran. Periksa angka yang ditandai sebelum menerapkan.`}
        footer={<><Button variant="outline" onClick={onClose}>Batal</Button><Button disabled={!h.some((x) => x.form_id)} onClick={() => onApply(h)}>Terapkan ke {h.filter((x) => x.form_id).length} form</Button></>}>
        <div className="space-y-4">{h.map((x, i) => (
          <div key={i} className="rounded-lg border border-slate-200 p-3 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <div className="mr-auto min-w-0"><div className="truncate font-medium text-navy-900">{x.ba.file}</div>
                <div className="text-xs text-slate-500">BA {x.ba.nomor_ba || '?'} · Periode {x.ba.periode || '?'} · Surat {x.ba.nomor_surat || '?'} tgl {x.ba.tanggal_surat ?? '?'}</div></div>
              <Select className="w-72" value={x.form_id ?? ''} onChange={(e) => setH(h.map((y, k) => (k === i ? { ...y, form_id: e.target.value || null } : y)))} aria-label="Form tujuan">
                <option value="">Jangan terapkan</option>
                {forms.map((f) => <option key={f.id} value={f.id}>{f.judul} · {f.penyedia}</option>)}
              </Select>
            </div>
            {!!x.ba.rows.length && <table className="mt-2 w-full text-xs"><thead className="text-left text-slate-500"><tr><th>Link / gateway</th><th>Tercatat</th><th>Final</th><th className="text-right">Pembayaran</th></tr></thead>
              <tbody>{x.ba.rows.map((r, k) => <tr key={k} className="border-t border-slate-100"><td>{r.link}</td><td className={r.tercatat ? '' : 'text-red-600'}>{r.tercatat || 'tidak terbaca'}</td><td className={r.final ? '' : 'text-red-600'}>{r.final || 'tidak terbaca'}</td><td className="text-right tabular-nums">{rp(r.harga)}</td></tr>)}
                <tr className="border-t border-slate-200 font-semibold"><td colSpan={3}>Total di BA</td><td className="text-right tabular-nums">{rp(x.ba.total)}</td></tr></tbody></table>}
            {x.ba.warnings.map((w, k) => <div key={k} className="mt-1 flex gap-1 text-xs text-amber-700"><AlertTriangle size={13} className="shrink-0" />{w}</div>)}
          </div>))}</div>
      </DialogContent>
    </Dialog>
  );
}
