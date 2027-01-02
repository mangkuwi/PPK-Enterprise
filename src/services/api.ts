import type { Channel } from '@shared/channels';
import type {
  BackupRecord, BackupType, Category, DocumentFilter, DocumentInput, DocumentRecord, DocumentSummary, DocStatus, ExportDoc,
  ImportedTemplate, Settings, Stats, Template, TemplateFilter, TemplateInput, TemplateSummary, VersionRecord, VersionSummary
} from '@shared/types';
import type { ValidationReport, VisualCompareResult } from '@shared/importer';
import type { CompareView, DocxTemplateInfo, ImportReview, ImportSaveInput, ImportSummary } from '@shared/importer';
import type { AiAction } from '@shared/ai-guard';
import type { PpkAccess, PpkRole, PpkUserRow } from '@shared/ppk/access';
import type { MasterKey, MasterRow } from '@shared/ppk/master';
import type { PpkImportReport } from '@shared/ppk/import';
import type { DataImportReport, ImportModul } from '@shared/ppk/dataImport';
import type { PpkReport } from '@shared/ppk/forecast';
import type { RelatedDocument } from '@shared/ppk/documents';
import type { ReconRow, Sp2dInput, Sp2dRecord } from '@shared/ppk/sp2d';
import type { Bill, BulkPayRow, BillDetail, BillFilter, BillInput, PaymentInput, PaymentRow } from '@shared/ppk/bills';
import type { BillPackageResult } from '@shared/ppk/billPackage';
import type { JisdorState } from '@shared/jisdor';
import type { BudgetAmountInput, BudgetLine, BudgetLineInput, BudgetVersion, FillPaguInput, PlanRow, Warned } from '@shared/ppk/budget';
import type { AddendumInput, AllocationRow, Contract, ContractDetail, ContractFilter, ContractInput, ContractPaguInput, ContractYearInput, ContractStatus, ScheduleRow, YearValueRow } from '@shared/ppk/contracts';
import type { Vendor, VendorFilter, VendorInput, VendorStatus } from '@shared/ppk/vendors';
import type { Task, TaskInput } from '@shared/ppk/tasks';
import type { Spt, SptInput, SuratTugasDraft } from '@shared/ppk/spt';
import type { BaRead, VerifBatch, VerifBatchItem, VerifData, VerifForm, VerifSigner } from '@shared/ppk/verifForm';
import type { ActivityItem } from '@shared/ppk/activity';
import type { AgendaMessage } from '@shared/ppk/agendaMessage';
import type { Agenda, AssignStatus, AgendaConflict, AgendaFilter, AgendaHistoryRow, AgendaHome, AgendaInput, InboxCategory, InvitationDetail, InvitationFile, InvitationRow, InvitationStatus } from '@shared/ppk/agenda';
import type { DeliveryLog, Recipient } from '@shared/whatsapp';
import type { ApproveMode, BankSignature, InvitationForm, PenerimaGroup, Specimen, UndanganDetail, UndanganSummary } from '@shared/invitation';
import type { ZoomMeeting, ZoomMeetingInput } from '@shared/zoom';
import type { BaDetail, BaForm, BaSummary } from '@shared/beritaAcara';
import type { ExcelBa, UndanganBa } from '@shared/baOtomatis';

export interface PpkServerConf { host: string; port: number; database: string; user: string; password: string }
export interface PpkServerState { schema: number | null; users: number; data_rows: number; owner: boolean }
export interface PpkServerStatus {
  mode: 'lokal' | 'server'; conf: Omit<PpkServerConf, 'password'> | null; server: PpkServerState | null; error: string | null; app_schema: number;
  session: { id: string; name: string; role: string } | null;
}
import type {
  Actor, AppUser, AuditRow, CategoryMapRow, ConfigHistoryRow, DocNumbering, ImportCommitInput, ImportPreview, ImportRecordRow, ImportReport, ImportResult, NextInfo,
  AvailableQuery, BatchPreview, MigrationReview, NumberBatch, NumberEvent, NumberRecord, NumberRef, NumberingContext, RecordPage, RecordQuery, Register, RegisterSummary, Role, TemplateMapRow
} from '@shared/numbering';

export type WebStatus = { enabled: boolean; running: boolean; port: number; urls: string[]; https: boolean; tls_dir: string; error: string | null; sessions: number; needs_password: boolean };
export type GatewaySync = { at: string; ok: boolean; added: number; error: string };
export type GatewayState = { url: string; has_key: boolean; last: GatewaySync | null };
export type WaKantor = { available: boolean; status: string; me: { id: string; name: string } | null; error: string };
export type TgStatus = { available: boolean; connected: boolean; username: string; since: string; groups: number; linked: number; last_message_at: string | null; webhook_error: string };
export type TgTargets = { people: Array<{ id: string; name: string; role: string; linked: boolean }>; groups: Array<{ id: string; name: string }>; pdf: string | null };
export type WaTargets = { people: Array<{ id: string; name: string; role: string; phone: string | null }>; groups: Array<{ id: string; name: string }>; pdf: string | null };

declare global {
  interface Window {
    api: { invoke(channel: string, payload?: unknown): Promise<{ ok: true; data: unknown } | { ok: false; error: string }> };
  }
}

// Dibuka dari browser (mode web): panggilan yang sama dikirim ke komputer server lewat HTTP.
// Perintah yang memilih berkas: browser membuka pemilih berkas dulu lalu mengunggahnya bersama perintah.
const DOC = '.pdf,.doc,.docx,.jpg,.jpeg,.png';
const PICK: Record<string, { accept: string; canceled: unknown }> = {
  'templates:import': { accept: '.json', canceled: { canceled: true } },
  'templates:importDocx': { accept: '.docx,.dotx', canceled: { canceled: true } },
  'importer:upload': { accept: '.docx,.dotx', canceled: { canceled: true } },
  'numbering:importPick': { accept: '.xlsx', canceled: { canceled: true } },
  'ppk:import:pick': { accept: '.xlsx', canceled: { canceled: true } },
  'ppk:invitations:upload': { accept: DOC, canceled: null },
  'ppk:agendas:uploadReport': { accept: DOC, canceled: null },
  'ppk:bills:readPackage': { accept: '.zip,.pdf', canceled: null },
  'ppk:spt:readPdf': { accept: '.pdf', canceled: null },
  'ppk:verif:importExcel': { accept: '.xlsx,.zip', canceled: null },
  'ppk:verif:readBa': { accept: '.pdf,.zip', canceled: null },
  'ppk:reports:setTemplate': { accept: '.pptx', canceled: null },
  'undangan:importExcel': { accept: '.xlsx', canceled: null },
  'ba:importExcel': { accept: '.xlsx', canceled: null },
  'ba:readUndangan': { accept: '.pdf,.jpg,.jpeg,.png', canceled: null }
};

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}

/** Persen unggahan berkas mode web, dikirim sebagai event agar halaman bisa menampilkannya (fetch tidak punya kemajuan unggah). */
export const UPLOAD_EVENT = 'ppk-upload-progress';
function postWithProgress(headers: Record<string, string>, body: BodyInit): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/api/invoke-file');
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable) window.dispatchEvent(new CustomEvent(UPLOAD_EVENT, { detail: Math.round((e.loaded / e.total) * 100) })); };
    x.onload = () => { try { resolve(JSON.parse(x.responseText)); } catch { reject(new Error('Jawaban server tidak valid.')); } };
    x.onerror = () => reject(new Error('Jaringan terputus.'));
    x.send(body as XMLHttpRequestBodyInit);
  });
}

type WebReply = { ok: true; data: unknown } | { ok: false; error: string };
async function webInvoke(channel: string, payload: unknown): Promise<WebReply> {
  const pick = PICK[channel];
  const file = pick ? await pickFile(pick.accept) : null;
  if (pick && !file) return { ok: true, data: pick.canceled };
  try {
    const headers: Record<string, string> = { 'X-PPK': '1' };
    let body: BodyInit;
    if (file) {
      Object.assign(headers, { 'X-Channel': channel, 'X-Payload': encodeURIComponent(JSON.stringify(payload ?? {})), 'X-File-Name': encodeURIComponent(file.name) });
      body = file;
    } else { headers['Content-Type'] = 'application/json'; body = JSON.stringify({ channel, payload }); }
    const res = (file ? await postWithProgress(headers, body) : await (await fetch('/api/invoke', { method: 'POST', credentials: 'same-origin', headers, body })).json()) as WebReply & { download?: { url: string; name: string }; open?: string };
    if (res.download) { const a = document.createElement('a'); a.href = res.download.url; a.download = res.download.name; document.body.append(a); a.click(); a.remove(); }
    if (res.open && !window.open(res.open, '_blank', 'noopener')) location.href = res.open;
    return res;
  } catch { return { ok: false, error: 'Tidak terhubung ke komputer server PPK. Pastikan satu jaringan dan aplikasi di server menyala.' }; }
}

if (typeof window !== 'undefined' && !window.api && location.protocol.startsWith('http') && !import.meta.env.DEV) {
  window.api = { invoke: webInvoke };
}

/** true bila halaman dibuka dari browser (HP/laptop lain), bukan dari aplikasi desktop. */
export const isWeb = () => location.protocol.startsWith('http') && !import.meta.env.DEV;
/** Browser rekan kerja tersambung lewat HTTP polos: kata sandi bisa disadap di Wi-Fi bersama. */
export const insecureWeb = () => isWeb() && location.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(location.hostname);

async function call<T>(channel: Channel, payload?: unknown): Promise<T> {
  if (!window.api) throw new Error('Jembatan IPC tidak tersedia. Jalankan aplikasi melalui Electron.');
  const r = await window.api.invoke(channel, payload);
  if (!r.ok) throw new Error(r.error);
  return r.data as T;
}

export interface SaveResult { canceled: boolean; path?: string }

export const api = {
  web: {
    status: () => call<WebStatus>('web:status'),
    set: (enabled: boolean, port: number) => call<WebStatus>('web:set', { enabled, port })
  },
  info: () => call<{ name: string; version: string; platform: string; dbPath: string; userData: string }>('app:info'),
  showInFolder: (path: string) => call<boolean>('app:showInFolder', { path }),
  stats: () => call<Stats>('stats:get'),
  categories: () => call<Category[]>('categories:list'),
  templates: {
    list: (f: TemplateFilter = {}) => call<TemplateSummary[]>('templates:list', f),
    get: (id: string) => call<Template>('templates:get', { id }),
    save: (t: TemplateInput) => call<Template>('templates:save', t),
    remove: (id: string) => call<boolean>('templates:delete', { id }),
    duplicate: (id: string) => call<Template>('templates:duplicate', { id }),
    favorite: (id: string, value: boolean) => call<boolean>('templates:favorite', { id, value }),
    export: (ids: string[]) => call<{ canceled: boolean; path?: string; count?: number }>('templates:export', { ids }),
    import: () => call<{ canceled: boolean; imported?: number }>('templates:import'),
    importDocx: () => call<{ canceled: boolean; template?: ImportedTemplate }>('templates:importDocx')
  },
  documents: {
    list: (f: DocumentFilter = {}) => call<DocumentSummary[]>('documents:list', f),
    get: (id: string) => call<DocumentRecord>('documents:get', { id }),
    save: (d: DocumentInput & { number_record_id?: string | null; number_refs?: NumberRef[] }) => call<DocumentRecord & { numbering: DocNumbering | null }>('documents:save', d),
    remove: (id: string) => call<boolean>('documents:delete', { id }),
    duplicate: (id: string) => call<DocumentRecord>('documents:duplicate', { id }),
    setStatus: (id: string, status: DocStatus) => call<boolean>('documents:setStatus', { id, status }),
    versions: (id: string) => call<VersionSummary[]>('documents:versions', { id }),
    version: (id: string) => call<VersionRecord>('documents:version', { id }),
    restoreVersion: (id: string) => call<DocumentRecord>('documents:restoreVersion', { id })
  },
  export: {
    docx: (doc: ExportDoc) => call<SaveResult>('export:docx', { doc }),
    pdf: (doc: ExportDoc) => call<SaveResult>('export:pdf', { doc }),
    print: (doc: ExportDoc) => call<{ printed: boolean }>('export:print', { doc })
  },
  backup: {
    create: (type: BackupType) => call<{ path: string; size: number }>('backup:create', { type }),
    restore: () => call<{ canceled: boolean; type?: BackupType; imported?: number; safetyBackup?: string }>('backup:restore'),
    history: () => call<BackupRecord[]>('backup:history')
  },
  settings: {
    get: () => call<Settings>('settings:get'),
    set: (v: Record<string, string>) => call<Settings>('settings:set', v),
    chooseDir: (purpose: 'export' | 'backup') => call<{ canceled: boolean; path?: string }>('settings:chooseDir', { purpose }),
    setAiKey: (key: string) => call<Settings>('settings:setAiKey', { key }),
    setBackupPassword: (password: string) => call<Settings>('settings:setBackupPassword', { password })
  },
  beritaAcara: {
    list: () => call<BaSummary[]>('ba:list'),
    get: (id: string) => call<BaDetail>('ba:get', { id }),
    save: (id: string | null, form: BaForm, number_record_id: string | null) => call<BaDetail>('ba:save', { id, form, number_record_id }),
    setStatus: (id: string, status: 'draft' | 'review', reason?: string) => call<BaDetail>('ba:setStatus', { id, status, reason }),
    approve: (id: string, mode: 'tersimpan' | 'basah', password: string) => call<BaDetail>('ba:approve', { id, mode, password }),
    cancel: (id: string, reason: string) => call<BaDetail>('ba:cancel', { id, reason }),
    duplicate: (id: string) => call<BaDetail>('ba:duplicate', { id }),
    preview: (id: string | null, form?: BaForm, number_record_id?: string | null) => call<string>('ba:preview', { id, form, number_record_id }),
    importExcel: () => call<ExcelBa | null>('ba:importExcel'),
    readUndangan: () => call<UndanganBa | null>('ba:readUndangan')
  },
  undangan: {
    list: () => call<UndanganSummary[]>('undangan:list'),
    get: (id: string) => call<UndanganDetail>('undangan:get', { id }),
    save: (id: string | null, form: InvitationForm, number_record_id: string | null) => call<UndanganDetail>('undangan:save', { id, form, number_record_id }),
    setStatus: (id: string, status: DocStatus, reason?: string) => call<UndanganDetail & { warning: string | null }>('undangan:setStatus', { id, status, reason }),
    cancel: (id: string, reason: string) => call<UndanganDetail & { warning: string | null }>('undangan:cancel', { id, reason }),
    paraf: (id: string, user_id?: string) => call<UndanganDetail>('undangan:paraf', { id, user_id }),
    savePpkPhone: (user_id: string, phone: string, doc_id?: string) => call<boolean>('undangan:savePpkPhone', { user_id, phone, doc_id }),
    approve: (id: string, mode: ApproveMode, password: string, drawn?: { data_url: string; simpan: boolean }) => call<UndanganDetail & { warning: string | null }>('undangan:approve', { id, mode, password, ...drawn }),
    ppkContacts: (doc_id?: string) => call<Array<{ id: string; name: string; phone: string | null }>>('undangan:ppkContacts', { doc_id }),
    duplicate: (id: string) => call<UndanganDetail>('undangan:duplicate', { id }),
    clearAll: () => call<{ documents: number; backup: string }>('undangan:clearAll', { confirm: 'HAPUS' }),
    preview: (id: string | null, form?: InvitationForm, number_record_id?: string | null) => call<string>('undangan:preview', { id, form, number_record_id }),
    importExcel: () => call<PenerimaGroup[] | null>('undangan:importExcel')
  },
  tandatangan: {
    mine: () => call<Specimen[]>('tandatangan:mine'),
    upload: (kind: 'paraf' | 'ttd', data_url: string) => call<Specimen>('tandatangan:upload', { kind, data_url }),
    revoke: (id: string, reason: string) => call<boolean>('tandatangan:revoke', { id, reason }),
    all: () => call<Specimen[]>('tandatangan:all'),
    stamped: (i: { specimen_ids: string[]; bank_ids: string[]; other_images: number; filename: string; pages: number[] }) => call<boolean>('tandatangan:stamped', i),
    bank: () => call<BankSignature[]>('tandatangan:bank'),
    bankAdd: (nama: string, jabatan: string, data_url: string) => call<string>('tandatangan:bankAdd', { nama, jabatan, data_url }),
    bankArchive: (id: string, reason: string) => call<boolean>('tandatangan:bankArchive', { id, reason })
  },
  numbering: {
    whoami: () => call<{ actor: Actor | null; users: AppUser[]; setup: boolean; typed_login?: boolean }>('numbering:whoami'),
    login: (user_id: string, pin?: string) => call<Actor>('numbering:login', { user_id, pin }),
    loginByName: (name: string, pin: string) => call<Actor>('numbering:login', { name, pin }),
    logout: () => call<boolean>('numbering:logout'),
    users: () => call<AppUser[]>('numbering:users'),
    createUser: (i: { name: string; role: Role; pin?: string | null }) => call<AppUser>('numbering:createUser', i),
    updateUser: (i: { id: string; name?: string; role?: Role; is_active?: boolean }) => call<AppUser>('numbering:updateUser', i),
    setPin: (id: string, pin: string | null) => call<boolean>('numbering:setPin', { id, pin }),
    summary: (year: number, all_years = false) => call<RegisterSummary[]>('numbering:summary', { year, all_years }),
    registers: () => call<Register[]>('numbering:registers'),
    updateRegister: (id: string, patch: Partial<Pick<Register, 'name' | 'format' | 'prefix' | 'suffix' | 'seq_length' | 'initial_sequence' | 'ttl_hours' | 'placeholder_keys' | 'is_active'>>, reason?: string) => call<Register>('numbering:updateRegister', { id, patch, reason }),
    configHistory: (register_id: string) => call<ConfigHistoryRow[]>('numbering:configHistory', { register_id }),
    next: (register_id: string, date: string) => call<NextInfo>('numbering:next', { register_id, date }),
    setNext: (register_id: string, date: string, next: number, confirm: boolean) => call<NextInfo>('numbering:setNext', { register_id, date, next, confirm }),
    mappings: () => call<{ categories: CategoryMapRow[]; templates: TemplateMapRow[] }>('numbering:mappings'),
    setCategoryMap: (category_id: string, register_id: string | null) => call<boolean>('numbering:setCategoryMap', { category_id, register_id }),
    setTemplateMap: (template_id: string, register_id: string | null) => call<boolean>('numbering:setTemplateMap', { template_id, register_id }),
    audit: (f: { search?: string; action?: string } = {}) => call<AuditRow[]>('numbering:audit', f),
    records: (q: RecordQuery) => call<RecordPage>('numbering:records', q),
    record: (id: string) => call<{ record: NumberRecord; events: NumberEvent[]; referenced_by: Array<{ document_id: string; title: string; key: string }> }>('numbering:record', { id }),
    createManual: (i: { register_id: string; number_date: string; subject?: string; counterparty?: string; notes?: string; creator?: string; seq?: number; number_text?: string }) => call<NumberRecord>('numbering:createManual', i),
    updateMeta: (i: { id: string; subject?: string; counterparty?: string; notes?: string; creator?: string }) => call<NumberRecord>('numbering:updateMeta', i),
    void: (id: string, reason: string, confirm: boolean) => call<NumberRecord>('numbering:void', { id, reason, confirm }),
    release: (id: string, reason: string) => call<NumberRecord>('numbering:release', { id, reason }),
    issue: (id: string) => call<NumberRecord>('numbering:issue', { id }),
    search: (register_id: string, q: string) => call<NumberRecord[]>('numbering:search', { register_id, q }),
    forTemplate: (template_id: string) => call<NumberingContext>('numbering:forTemplate', { template_id }),
    assign: (template_id: string, record_id: string, previous_id?: string | null) => call<NumberRecord>('numbering:assign', { template_id, record_id, previous_id }),
    available: (q: AvailableQuery) => call<NumberRecord[]>('numbering:available', q),
    previewBatch: (register_id: string, number_date: string, quantity: number) => call<BatchPreview>('numbering:previewBatch', { register_id, number_date, quantity }),
    generateBatch: (i: { register_id: string; number_date: string; quantity: number; expect_first?: string; expect_last?: string; note?: string; subject?: string; counterparty?: string; notes?: string }) => call<{ batch: NumberBatch; records: NumberRecord[] }>('numbering:generateBatch', i),
    batches: (register_id: string) => call<NumberBatch[]>('numbering:batches', { register_id }),
    migrationReview: () => call<MigrationReview>('numbering:migrationReview', {}),
    resolveLegacy: (ids: string[], action: 'release' | 'void', reason: string) => call<number>('numbering:resolveLegacy', { ids, action, reason }),
    releaseDraft: (record_id: string) => call<NumberRecord>('numbering:releaseDraft', { record_id }),
    documentInfo: (document_id: string) => call<{ record: NumberRecord | null; refs: Array<{ key: string; record: NumberRecord }> }>('numbering:documentInfo', { document_id }),
    importPick: () => call<{ canceled: true } | { canceled: false; token: string; file_name: string; preview: ImportPreview }>('numbering:importPick'),
    importPreview: (token: string, sheet?: string, header_row?: number) => call<ImportPreview>('numbering:importPreview', { token, sheet, header_row }),
    importValidate: (token: string, input: ImportCommitInput) => call<ImportReport>('numbering:importValidate', { token, input }),
    importCommit: (token: string, input: ImportCommitInput) => call<ImportResult>('numbering:importCommit', { token, input }),
    imports: (register_id?: string) => call<ImportRecordRow[]>('numbering:imports', { register_id }),
    exportXlsx: (q: RecordQuery) => call<SaveResult>('numbering:exportXlsx', q),
    exportPdf: (q: RecordQuery) => call<SaveResult>('numbering:exportPdf', q)
  },
  importer: {
    upload: () => call<{ canceled: boolean; id?: string }>('importer:upload'),
    list: () => call<ImportSummary[]>('importer:list'),
    review: (id: string) => call<ImportReview>('importer:review', { id }),
    saveReview: (i: ImportSaveInput) => call<boolean>('importer:saveReview', i),
    reanalyze: (id: string) => call<ImportReview>('importer:reanalyze', { id }),
    saveTemplate: (i: ImportSaveInput) => call<{ templateId: string }>('importer:saveTemplate', i),
    compare: (id: string) => call<CompareView>('importer:compare', { id }),
    restoreSource: (id: string) => call<ImportReview>('importer:restoreSource', { id }),
    remove: (id: string, withTemplate: boolean) => call<boolean>('importer:delete', { id, withTemplate }),
    saveOriginal: (id: string) => call<SaveResult>('importer:saveOriginal', { id }),
    docxInfo: (templateId: string) => call<DocxTemplateInfo | null>('importer:docxInfo', { templateId }),
    generate: (i: { templateId: string; title: string; values: Record<string, string>; categoryId: string | null; templateName: string; docDate: string; letterNumber: string; recipient: string; subject: string; number_record_id?: string | null; number_refs?: NumberRef[] }) => call<DocumentRecord>('importer:generate', i),
    regenerate: (id: string, values: Record<string, string>) => call<DocumentRecord>('importer:regenerate', { id, values }),
    exportDocx: (id: string) => call<SaveResult & { state?: 'pristine' | 'edited' }>('importer:exportDocx', { id }),
    exportPdf: (id: string) => call<SaveResult>('importer:exportPdf', { id }),
    restoreVersion: (id: string, versionId: string) => call<{ templateId: string }>('importer:restoreVersion', { id, versionId }),
    visualCompare: (id: string) => call<VisualCompareResult>('importer:visualCompare', { id }),
    aiDraft: (i: { templateId: string; title: string; recipient: string; subject: string; instructions: string; references: string }) => call<{ values: Record<string, string>; missing: string[]; dropped: string[]; warnings: string[] }>('importer:aiDraft', { ...i, consent: true }),
    validation: (id: string) => call<ValidationReport | null>('importer:validation', { id }),
    variantDecision: (id: string, groupNo: number, decision: 'confirm' | 'reject') => call<ImportReview>('importer:variantDecision', { id, groupNo, decision }),
    variantPdf: (id: string, variantId: string) => call<{ pdf: string }>('importer:variantPdf', { id, variantId }),
    variantRegistry: (id: string) => call<{ master_templates: number; document_categories: number; template_variants: number; shared_placeholder_configurations: number; mappings: number; duplicated_in_variants: number }>('importer:variantRegistry', { id }),
    capabilities: () => call<{ libreoffice: boolean }>('importer:capabilities')
  },
  ppk: {
    access: () => call<PpkAccess | null>('ppk:access'),
    users: () => call<PpkUserRow[]>('ppk:users'),
    setRole: (user_id: string, role: PpkRole | null) => call<boolean>('ppk:setRole', { user_id, role }),
    accounts: {
      create: (name: string, password: string, ppk_role: PpkRole) => call<{ id: string; name: string }>('ppk:accounts:create', { name, password, ppk_role }),
      setActive: (user_id: string, active: boolean) => call<boolean>('ppk:accounts:setActive', { user_id, active }),
      setPhone: (user_id: string, phone: string) => call<boolean>('ppk:accounts:setPhone', { user_id, phone }),
      resetPassword: (user_id: string, password: string) => call<boolean>('ppk:accounts:resetPassword', { user_id, password }),
      changeOwn: (old_password: string, password: string) => call<boolean>('ppk:accounts:changeOwn', { old_password, password })
    },
    masterList: (key: MasterKey) => call<MasterRow[]>('ppk:master:list', { key }),
    masterSave: (key: MasterKey, values: Record<string, string | number | boolean | null>) => call<MasterRow>('ppk:master:save', { key, values }),
    taxRates: () => call<Array<{ id: string; valid_from: string; ppn_bp: number; pph23_bp: number; note: string }>>('ppk:taxRates'),
    vendors: {
      list: (f: VendorFilter = {}) => call<Vendor[]>('ppk:vendors:list', f),
      get: (id: string) => call<Vendor>('ppk:vendors:get', { id }),
      similar: (name: string, npwp: string, except_id?: string) => call<Array<{ id: string; name: string; npwp: string; status: VendorStatus; score: number }>>('ppk:vendors:similar', { name, npwp, except_id }),
      create: (v: VendorInput) => call<Vendor>('ppk:vendors:create', v),
      update: (id: string, version: number, values: VendorInput) => call<Vendor>('ppk:vendors:update', { id, version, values }),
      setStatus: (id: string, status: VendorStatus, reason: string) => call<Vendor>('ppk:vendors:setStatus', { id, status, reason }),
      exportXlsx: (status: VendorStatus | 'semua' = 'semua') => call<SaveResult>('ppk:vendors:export', { status })
    },
    budget: {
      list: (f: { fiscal_year_id?: string; include_inactive?: boolean } = {}) => call<BudgetLine[]>('ppk:budget:list', f),
      create: (line: BudgetLineInput, pagu: BudgetAmountInput) => call<BudgetLine>('ppk:budget:create', { line, pagu }),
      update: (id: string, version: number, p: { description: string; is_active: boolean; program_id?: string; activity_id?: string }) => call<BudgetLine>('ppk:budget:update', { id, version, ...p }),
      revise: (id: string, revision: BudgetAmountInput) => call<Warned<BudgetLine>>('ppk:budget:revise', { id, revision }),
      fill: (i: FillPaguInput) => call<{ added: number }>('ppk:budget:fill', i),
      versions: (id: string) => call<BudgetVersion[]>('ppk:budget:versions', { id }),
      exportXlsx: (f: { fiscal_year_id: string; include_inactive?: boolean }) => call<SaveResult>('ppk:budget:export', f)
    },
    contracts: {
      list: (f: ContractFilter = {}) => call<Contract[]>('ppk:contracts:list', f),
      get: (id: string, fiscal_year_id?: string) => call<ContractDetail>('ppk:contracts:get', { id, fiscal_year_id }),
      saveWithPagu: (id: string | null, version: number | null, values: ContractInput, pagu: ContractPaguInput) => call<Warned<Contract>>('ppk:contracts:saveWithPagu', { id, version, values, pagu }),
      setYear: (id: string, values: ContractYearInput) => call<Warned<Contract>>('ppk:contracts:setYear', { id, values }),
      create: (v: ContractInput) => call<Contract>('ppk:contracts:create', v),
      update: (id: string, version: number, values: ContractInput) => call<Contract>('ppk:contracts:update', { id, version, values }),
      setStatus: (id: string, status: ContractStatus, reason: string) => call<Contract>('ppk:contracts:setStatus', { id, status, reason }),
      addAddendum: (id: string, addendum: AddendumInput) => call<Warned<Contract>>('ppk:contracts:addAddendum', { id, addendum }),
      voidAddendum: (id: string, reason: string) => call<Warned<Contract>>('ppk:contracts:voidAddendum', { id, reason }),
      setSchedule: (id: string, rows: ScheduleRow[]) => call<Warned<Contract>>('ppk:contracts:setSchedule', { id, rows }),
      setAllocations: (id: string, rows: AllocationRow[]) => call<Warned<Contract>>('ppk:contracts:setAllocations', { id, rows }),
      setYearValues: (id: string, rows: YearValueRow[]) => call<Warned<Contract>>('ppk:contracts:setYearValues', { id, rows }),
      exportXlsx: (f: ContractFilter & { fiscal_year_id: string; project?: string }) => call<SaveResult>('ppk:contracts:export', f)
    },
    bills: {
      list: (f: BillFilter = {}) => call<Bill[]>('ppk:bills:list', f),
      get: (id: string) => call<BillDetail>('ppk:bills:get', { id }),
      save: (id: string | null, version: number | null, values: BillInput) => call<Warned<Bill>>('ppk:bills:save', { id, version, values }),
      setStatus: (id: string, status: 'diverifikasi' | 'dibatalkan', reason = '') => call<Bill>('ppk:bills:setStatus', { id, status, reason }),
      addPayment: (bill_funding_id: string, payment: PaymentInput) => call<Warned<Bill>>('ppk:bills:addPayment', { bill_funding_id, payment }),
      payVerified: (fiscal_year_id: string, fallback: { reference_number: string; payment_date: string } | null, commit: boolean, per_bill?: Record<string, { reference_number: string; payment_date: string }>) =>
        call<{ rows: BulkPayRow[]; paid: number; skipped: number }>('ppk:bills:payVerified', { fiscal_year_id, fallback, commit, per_bill }),
      voidPayment: (id: string, reason: string) => call<Bill>('ppk:bills:voidPayment', { id, reason }),
      payments: (fiscal_year_id: string) => call<PaymentRow[]>('ppk:bills:payments', { fiscal_year_id }),
      /** Pilih ZIP/PDF paket tagihan lalu baca isinya (tanpa AI/OCR); null bila batal. */
      readPackage: (fiscal_year_id: string) => call<BillPackageResult | null>('ppk:bills:readPackage', { fiscal_year_id }),
      readProgress: () => call<{ file: number; files: number; page: number; pages: number } | null>('ppk:bills:readProgress', {}),
      packagePdf: (token: string, file: string) => call<{ data: string }>('ppk:bills:packagePdf', { token, file }),
      aiPage: (token: string, file: string, page: number, image: string) => call<BillPackageResult>('ppk:bills:aiPage', { token, file, page, image }),
      exportXlsx: (f: BillFilter & { fiscal_year_id: string; project?: string }) => call<SaveResult>('ppk:bills:export', f)
    },
    import: {
      pick: () => call<{ canceled: true } | { canceled: false; token: string; file_name: string }>('ppk:import:pick', {}),
      run: (token: string, fiscal_year_id: string, program_id: string, commit: boolean) => call<PpkImportReport>('ppk:import:run', { token, fiscal_year_id, program_id, commit }),
      template: (modul: ImportModul) => call<SaveResult>('ppk:import:template', { modul }),
      data: (token: string, fiscal_year_id: string, program_id: string, commit: boolean, modul: ImportModul) => call<DataImportReport>('ppk:import:data', { token, fiscal_year_id, program_id, commit, modul })
    },
    reports: {
      get: (fiscal_year_id: string, cutoff: string, until?: string) => call<PpkReport>('ppk:reports:get', { fiscal_year_id, cutoff, until }),
      exportXlsx: (fiscal_year_id: string, cutoff: string, until?: string) => call<SaveResult>('ppk:reports:export', { fiscal_year_id, cutoff, until }),
      jisdor: () => call<JisdorState>('ppk:jisdor:get', {}),
      jisdorRefresh: () => call<JisdorState>('ppk:jisdor:refresh', {}),
      jisdorSet: (date: string, rate: string) => call<JisdorState>('ppk:jisdor:setManual', { date, rate }),
      templateStatus: () => call<{ set: boolean; updated_at: string | null }>('ppk:reports:templateStatus', {}),
      setTemplate: () => call<{ set: boolean; updated_at: string | null } | null>('ppk:reports:setTemplate', {}),
      ppt: (a: { fiscal_year_id: string; cutoff: string; until?: string; program: string | null; title: string; meeting: string; date: string; format: 'pptx' | 'pdf' }) =>
        call<SaveResult>('ppk:reports:ppt', a)
    },
    plans: {
      get: (id: string) => call<PlanRow[]>('ppk:budget:plan', { id }),
      set: (id: string, rows: PlanRow[]) => call<Warned<PlanRow[]>>('ppk:budget:setPlan', { id, rows })
    },
    sp2d: {
      report: (fiscal_year_id: string) => call<{ records: Sp2dRecord[]; rows: ReconRow[] }>('ppk:sp2d:report', { fiscal_year_id }),
      add: (fiscal_year_id: string, record: Sp2dInput) => call<Sp2dRecord>('ppk:sp2d:add', { fiscal_year_id, record }),
      void: (id: string, reason: string) => call<void>('ppk:sp2d:void', { id, reason })
    },
    relatedDocuments: (numbers: string[]) => call<RelatedDocument[]>('ppk:documents:related', { numbers }),
    invitations: {
      list: (status?: InvitationStatus) => call<InvitationRow[]>('ppk:invitations:list', status ? { status } : {}),
      byCategory: (category?: InboxCategory) => call<InvitationRow[]>('ppk:invitations:list', category ? { category } : {}),
      counts: () => call<Partial<Record<InvitationStatus | 'terhapus', number>>>('ppk:invitations:counts', {}),
      get: (id: string) => call<InvitationDetail>('ppk:invitations:get', { id }),
      mark: (id: string, action: 'diproses' | 'arsip', reason: string) => call<boolean>('ppk:invitations:mark', { id, action, reason }),
      remove: (id: string, reason: string) => call<boolean>('ppk:invitations:delete', { id, reason }),
      restore: (id: string) => call<boolean>('ppk:invitations:restore', { id }),
      preview: (id: string) => call<{ mime_type: string; data: string }>('ppk:files:preview', { id }),
      upload: (note = '') => call<{ id: string; duplicate_of: string | null; agenda_id: string | null } | null>('ppk:invitations:upload', { note }),
      files: (id: string) => call<InvitationFile[]>('ppk:invitations:files', { id }),
      readPdf: (id: string) => call<AgendaMessage | null>('ppk:invitations:readPdf', { id }),
      openFile: (id: string) => call<boolean>('ppk:files:open', { id })
    },
    gateway: {
      status: () => call<GatewayState>('ppk:gateway:status', {}),
      configure: (url: string, api_key: string) => call<{ messages: number; last_webhook: string | null }>('ppk:gateway:configure', { url, api_key }),
      sync: () => call<GatewaySync>('ppk:gateway:sync', {})
    },
    /** Nomor WhatsApp kantor lewat WAHA di VPS (gratis). */
    wa: {
      status: () => call<WaKantor>('ppk:wa:status', {}),
      connect: () => call<WaKantor>('ppk:wa:connect', {}),
      qr: () => call<string>('ppk:wa:qr', {}),
      logout: () => call<boolean>('ppk:wa:logout', {}),
      targets: (agenda_id: string) => call<WaTargets>('ppk:wa:targets', { agenda_id }),
      sendAgenda: (i: { agenda_id: string; text: string; user_ids: string[]; group_ids: string[]; attach_pdf: boolean }) => call<{ sent: number; failed: Array<{ label: string; error: string }> }>('ppk:wa:sendAgenda', i)
    },
    tg: {
      status: () => call<TgStatus>('ppk:tg:status', {}),
      configure: (token: string) => call<{ username: string }>('ppk:tg:configure', { token }),
      disconnect: () => call<boolean>('ppk:tg:disconnect', {}),
      linkCode: (user_id: string) => call<{ url: string; days: number }>('ppk:tg:linkCode', { user_id }),
      links: () => call<Record<string, string>>('ppk:tg:links', {}),
      unlink: (user_id: string) => call<boolean>('ppk:tg:unlink', { user_id }),
      targets: (agenda_id: string) => call<TgTargets>('ppk:tg:targets', { agenda_id }),
      sendAgenda: (i: { agenda_id: string; text: string; user_ids: string[]; group_ids: string[]; attach_pdf: boolean }) => call<{ sent: number; failed: Array<{ label: string; error: string }> }>('ppk:tg:sendAgenda', i)
    },
    tasks: {
      list: (include_old = false) => call<Task[]>('ppk:tasks:list', { include_old }),
      save: (id: string | null, version: number | null, values: TaskInput) => call<Task>('ppk:tasks:save', { id, version, values }),
      setDone: (id: string, done: boolean) => call<Task>('ppk:tasks:setDone', { id, done }),
      archive: (id: string) => call<boolean>('ppk:tasks:archive', { id })
    },
    spt: {
      list: (year: number) => call<Spt[]>('ppk:spt:list', { year }),
      save: (id: string | null, version: number | null, values: SptInput) => call<Spt>('ppk:spt:save', { id, version, values }),
      setCair: (ids: string[], tgl_cair: string | null) => call<number>('ppk:spt:setCair', { ids, tgl_cair }),
      archive: (id: string) => call<boolean>('ppk:spt:archive', { id }),
      readPdf: () => call<{ filename: string; draft: SuratTugasDraft | null } | null>('ppk:spt:readPdf', {})
    },
    verif: {
      list: () => call<VerifBatchItem[]>('ppk:verif:list', {}),
      get: (id: string) => call<VerifBatch>('ppk:verif:get', { id }),
      save: (id: string | null, version: number | null, nama: string, data: VerifData) => call<VerifBatch>('ppk:verif:save', { id, version, nama, data }),
      archive: (id: string) => call<boolean>('ppk:verif:archive', { id }),
      importExcel: () => call<{ forms: VerifForm[]; signers: VerifSigner[] | null; errors: string[] } | null>('ppk:verif:importExcel', {}),
      readBa: (id: string) => call<Array<{ ba: BaRead; form_id: string | null }> | null>('ppk:verif:readBa', { id }),
      export: (id: string, ttd: Array<{ specimen_id?: string; bank_id?: string } | null>, form_ids?: string[]) =>
        call<{ canceled: boolean; path?: string }>('ppk:verif:export', { id, ttd, form_ids })
    },
    activity: () => call<ActivityItem[]>('ppk:activity', {}),
    agendas: {
      list: (f: AgendaFilter & { include_cancelled?: boolean } = {}) => call<Agenda[]>('ppk:agendas:list', f),
      get: (id: string) => call<Agenda>('ppk:agendas:get', { id }),
      create: (v: AgendaInput) => call<Agenda>('ppk:agendas:create', v),
      update: (id: string, version: number, values: AgendaInput) => call<Agenda>('ppk:agendas:update', { id, version, values }),
      setStatus: (id: string, status: 'selesai' | 'dibatalkan', reason = '') => call<Agenda>('ppk:agendas:setStatus', { id, status, reason }),
      people: () => call<Array<{ id: string; name: string }>>('ppk:agendas:people'),
      home: () => call<AgendaHome>('ppk:agendas:home'),
      archive: (id: string, archived: boolean) => call<Agenda>('ppk:agendas:archive', { id, archived }),
      remove: (id: string, reason: string) => call<Agenda>('ppk:agendas:delete', { id, reason }),
      restore: (id: string) => call<Agenda>('ppk:agendas:restore', { id }),
      verify: (id: string) => call<Agenda>('ppk:agendas:verify', { id }),
      conflicts: (q: { agenda_date: string; start_time: string; end_time: string; exclude_id?: string; user_ids?: string[] }) => call<AgendaConflict[]>('ppk:agendas:conflicts', q),
      history: (id: string) => call<AgendaHistoryRow[]>('ppk:agendas:history', { id }),
      reports: (id: string) => call<InvitationFile[]>('ppk:agendas:reports', { id }),
      uploadReport: (id: string) => call<InvitationFile | null>('ppk:agendas:uploadReport', { id }),
      assignment: (id: string, user_id: string, status: AssignStatus, duty?: string) => call<Agenda>('ppk:agendas:assignment', { id, user_id, status, ...(duty === undefined ? {} : { duty }) })
    },
    server: {
      status: () => call<PpkServerStatus>('ppk:server:status'),
      test: (c: PpkServerConf) => call<PpkServerState>('ppk:server:test', c),
      configure: (c: PpkServerConf) => call<PpkServerState>('ppk:server:configure', c),
      setup: (action: 'copy' | 'fresh' | 'join', pin?: string) => call<{ copied: Array<{ table: string; rows: number; rupiah: number }> }>('ppk:server:setup', { action, pin }),
      useLocal: () => call<boolean>('ppk:server:useLocal'),
      users: () => call<Array<{ id: string; name: string }>>('ppk:server:users'),
      login: (user_id: string, pin: string) => call<{ id: string; name: string; role: string }>('ppk:server:login', { user_id, pin }),
      logout: () => call<boolean>('ppk:server:logout'),
      createUser: (name: string, pin: string) => call<{ id: string; name: string }>('ppk:server:createUser', { name, pin }),
      setPin: (user_id: string, pin: string) => call<boolean>('ppk:server:setPin', { user_id, pin }),
      setActive: (user_id: string, active: boolean) => call<boolean>('ppk:server:setActive', { user_id, active }),
      backup: () => call<{ path: string; size: number; rows: number }>('ppk:server:backup'),
      restore: () => call<{ canceled: true } | { canceled: false; tables: Array<{ table: string; rows: number; rupiah: number }> }>('ppk:server:restore')
    }
  },
  whatsapp: {
    preparePdf: (doc: ExportDoc) => call<{ path: string; name: string; size: number; sha256: string }>('wa:preparePdf', { doc }),
    openPdf: (path: string) => call<boolean>('wa:openPdf', { path }),
    open: (i: { phone: string; text: string; target: 'desktop' | 'web'; recipient: string; document_id: string; pdf_sha256: string | null }) => call<DeliveryLog>('wa:open', i),
    recipients: (document_id: string) => call<{ recipients: Recipient[]; history: DeliveryLog[] }>('wa:recipients', { document_id }),
    saveRecipients: (document_id: string, rows: Array<{ name: string; organization: string; phone: string }>) => call<Recipient[]>('wa:saveRecipients', { document_id, rows }),
    delivered: (document_id: string, phone: string) => call<boolean>('wa:delivered', { document_id, phone }),
    cloudStatus: () => call<{ enabled: boolean; phone_number_id: string; api_version: string; token_set: boolean }>('wa:cloudStatus'),
    cloudConfigure: (c: { enabled: boolean; phone_number_id: string; api_version: string; token: string }) => call<boolean>('wa:cloudConfigure', c),
    cloudForget: () => call<boolean>('wa:cloudForget'),
    cloudSend: (i: { document_id: string; phone: string; recipient: string; caption: string; pdf_path: string }) => call<DeliveryLog>('wa:cloudSend', i)
  },
  zoom: {
    status: () => call<{ enabled: boolean; account_id: string; client_id: string; host_email: string; secret_set: boolean }>('zoom:status'),
    configure: (c: { enabled: boolean; account_id: string; client_id: string; host_email: string; client_secret: string }) => call<boolean>('zoom:configure', c),
    forget: () => call<boolean>('zoom:forget'),
    test: () => call<{ host: string; type: number }>('zoom:test'),
    create: (i: ZoomMeetingInput) => call<ZoomMeeting>('zoom:create', i)
  },
  sid: {
    status: () => call<{ enabled: boolean; key_set: boolean }>('sid:status'),
    configure: (c: { enabled: boolean; api_key: string }) => call<boolean>('sid:configure', c),
    forget: () => call<boolean>('sid:forget'),
    test: () => call<{ ok: true }>('sid:test'),
    shorten: (long_url: string, alias?: string) => call<{ short_url: string; alias_applied: boolean }>('sid:shorten', { long_url, alias })
  },
  ai: {
    run: (action: AiAction, text: string) => call<{ text: string; warnings: string[] }>('ai:run', { action, text, consent: true })
  }
};
