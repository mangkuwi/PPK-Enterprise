export const BUDGET_KIND_LABEL = { dipa: 'Pagu DIPA', saldo_kas: 'Saldo Kas' } as const;
/** Mulai TA ini urutan Pagu → Kontrak → Tagihan diwajibkan (keputusan pemilik 2027-01-01). TA sebelumnya memakai aturan lama. */
export const STRICT_FROM = 2027;
export const strictYear = (year: number) => year >= STRICT_FROM;
export type BudgetKind = keyof typeof BUDGET_KIND_LABEL;

export interface BudgetLineInput {
  fiscal_year_id: string; unit_id: string; program_id: string; activity_id: string; budget_account_id: string;
  output_detail: string; funding_source_id: string; kind: BudgetKind; description: string;
}
/** Pagu awal dicatat bersama baris anggaran baru, selalu dengan dokumen sumber. */
export interface BudgetAmountInput { amount: number; effective_date: string; source_document: string; notes: string }

/** Isi pagu TA baru: susunan baris disalin dari baris TA sebelumnya, nilainya diisi pengguna. */
export interface FillPaguInput { fiscal_year_id: string; source_document: string; effective_date: string; rows: Array<{ from_line_id: string; amount: number }> }

export interface BudgetLine extends BudgetLineInput {
  id: string; is_active: number; version: number;
  year: number; unit_name: string; program_code: string; program_name: string; activity_code: string; activity_name: string;
  mak: string; mak_name: string; source_code: string; source_name: string;
  pagu_awal: number; pagu_terakhir: number; revisions: number;
  /** Komitmen kontraktual: jumlah pembebanan kontrak yang tidak dibatalkan. Mulai TA 2027 kontrak draf belum dihitung. */
  allocated: number; sisa: number;
  /** billed = semua tagihan tidak dibatalkan; paid = realisasi (dibayar); billed − paid = tagihan dalam proses.
   *  sisa_realisasi = sisa pagu saat ini (pagu − realisasi − proses). Catatan internal; resmi di SAKTI/SP2D. */
  billed: number; paid: number; sisa_realisasi: number;
}
export interface BudgetVersion { id: string; version_no: number; kind: 'awal' | 'revisi'; amount: number; effective_date: string; source_document: string; notes: string; created_by: string; created_at: string }

export interface Warned<T> { data: T; warnings: string[] }

export const budgetLabel = (b: Pick<BudgetLine, 'mak' | 'output_detail' | 'source_code'> & { kind: string }) =>
  `${b.mak}${b.output_detail ? ` · ${b.output_detail}` : ''} · ${b.source_code} · ${BUDGET_KIND_LABEL[b.kind as BudgetKind] ?? b.kind}`;

type LineKey = Pick<BudgetLine, 'budget_account_id' | 'output_detail' | 'funding_source_id' | 'kind'>;
const lineKey = (l: LineKey) => [l.budget_account_id, l.output_detail, l.funding_source_id, l.kind].join('|');
/** Baris TA sebelumnya yang belum punya pagu di TA ini. */
export const unfilledLines = (prev: BudgetLine[], current: BudgetLine[]) => {
  const have = new Set(current.map(lineKey));
  return prev.filter((l) => l.is_active && !have.has(lineKey(l)));
};

/** Tambah baris pagu untuk kontrak: baris pertama diisi sampai pagunya habis, sisanya ke baris baru. Satu baris saja = seluruh nilai kontrak. */
export const contractRows = (rows: FundRow[], need: number): FundRow[] => (rows.length === 1 ? [{ ...rows[0], amount: need }] : rows);
export function addContractRow(rows: FundRow[], id: string, need: number, free: (id: string) => number): FundRow[] {
  const base = rows.length === 1 ? [{ ...rows[0], amount: Math.min(need, Math.max(0, free(rows[0].budget_line_id))) }] : rows;
  return [...base, { budget_line_id: id, amount: Math.max(0, need - base.reduce((a, r) => a + r.amount, 0)) }];
}
type FundRow = { budget_line_id: string; amount: number };

/** RPD: rencana penarikan dana per bulan untuk satu baris anggaran. */
export interface PlanRow { month: string; amount: number }
