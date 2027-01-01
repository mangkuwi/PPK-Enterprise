import { app, dialog, shell } from 'electron';
import { changeOwnPassword, createAccount, resetAccountPassword, setAccountActive, setAccountPhone } from '../main/ppk/accounts';
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { handle } from './handle';
import * as S from './schemas';
import { saveFile } from './numbering';
import { getDb } from '../main/database';
import { restampSelf } from '../main/numbering/session';
import { readXlsx, writeXlsx, type Sheet } from '../main/numbering/xlsx';
import { getMainWindow } from '../main/window';
import { runPpkImport } from '../main/ppk/import';
import { dataImportTemplate, runDataImport } from '../main/ppk/dataImport';
import { IMPORT_MODUL, type ImportModul } from '@shared/ppk/dataImport';
import { ppkReport, reportSheets } from '../main/ppk/reports';
import { pptReportFile, setReportTemplate, templateStatus } from '../main/ppk/pptReport';
import { dataDir } from '../main/database';
import { docxToPdf } from '../main/soffice';
import { jisdorState, refreshJisdor, setJisdorManual } from '../main/jisdor';
import { parseKursInput } from '@shared/jisdor';
import { addSp2d, sp2dReport, voidSp2d } from '../main/ppk/sp2d';
import { agendaConflicts, agendaHistory, agendaPeople, createAgenda, deleteAgenda, getAgenda, restoreAgenda, listAgendas, setAgendaArchived, setAgendaStatus, setAssignment, updateAgenda, verifyAgenda } from '../main/ppk/agenda';
import { MAX_PACKAGE, packagePdf, readBillPackage, readProgress, transcribePackagePages } from '../main/ppk/billPackage';
import { aiComplete } from './settings';
import { TRANSCRIBE_PROMPT } from '@shared/ppk/billPackage';
import { MAX_FILE, agendaReports, deleteInvitation, fileContent, getInvitation, invitationFiles, markInvitation, readInvitationPdf, restoreInvitation, uploadInvitation, uploadReport } from '../main/ppk/inbox';
import { relatedDocuments } from '../main/ppk/documents';
import { archiveTask, listTasks, saveTask, setTaskDone } from '../main/ppk/tasks';
import { archiveSpt, listSpt, readSuratTugasPdf, saveSpt, setSptCair } from '../main/ppk/spt';
import { archiveVerif, getVerif, importVerifExcel, listVerif, readVerifBa, saveVerif, unpack } from '../main/ppk/verifForm';
import { verifFileName, verifFormHtml } from '@shared/ppk/verifForm';
import { renderHtmlPdf } from '../main/pdf';
import { bankList, logStamp, mySpecimens } from '../main/invitation/specimens';
import AdmZip from 'adm-zip';
import { recentActivity } from '../main/ppk/activity';
import { TASK_PRIORITIES } from '@shared/ppk/tasks';
import { agendaHome, invitationCounts, listInvitations } from '../main/ppk/agendaHome';
import { sqliteStore } from '../main/ppk/store';
import { peekPpkActor, ppkActor, ppkStore } from '../main/ppk/server';
import { registerPpkServerHandlers } from './ppkServer';
import { registerPpkGatewayHandlers } from './ppkGateway';
import { registerWahaHandlers } from './waha';
import { registerTelegramHandlers } from './telegram';
import { listPpkUsers, ppkAccess, requirePpk, setPpkRole } from '../main/ppk/access';
import { listMaster, listTaxRates, saveMaster } from '../main/ppk/master';
import { VENDOR_EXPORT_HEADER, createVendor, getVendor, listVendors, setVendorStatus, similarVendors, updateVendor, vendorExportRow } from '../main/ppk/vendors';
import { addBudgetRevision, createBudgetLine, fillPagu, getBudgetPlan, listBudgetLines, listBudgetVersions, setBudgetPlan, updateBudgetLine } from '../main/ppk/budget';
import { addAddendum, createContract, getContract, listContracts, saveContractWithPagu, setAllocations, setContractStatus, setContractYear, setSchedule, setYearValues, updateContract, voidAddendum } from '../main/ppk/contracts';
import { BUDGET_KIND_LABEL, type BudgetKind } from '@shared/ppk/budget';
import { CONTRACT_STATUS_LABEL, CONTRACT_TYPE_LABEL, contractProject, projectMatches, type ContractStatus, type ContractType } from '@shared/ppk/contracts';
import { budgetSheets, billSheets, contractSheets } from '../main/ppk/exports';
import { addPayment, payVerifiedBills, getBill, listBills, listPayments, saveBill, setBillStatus, voidPayment } from '../main/ppk/bills';
import { BILL_STATUS_LABEL, PAYMENT_CHANNELS, type BillStatus } from '@shared/ppk/bills';
import { MASTER_KEYS, type MasterKey } from '@shared/ppk/master';
import { PPK_ROLES } from '@shared/ppk/access';
import { VENDOR_STATUS } from '@shared/ppk/vendors';
import { jakartaToday } from '@shared/date';

const text = (max: number) => z.string().max(max);
const vendorInput = z.object({
  name: text(200), npwp: text(30), nib: text(30), address: text(500), contact_person: text(120), email: text(120), phone: text(40),
  bank_name: text(120), account_number: text(40), account_holder: text(200), service_category_id: S.id.nullable(), notes: text(2000)
});
const day = z.string().max(10);
const money = z.number().int();
const keys = <T extends string>(o: Record<T, string>) => z.enum(Object.keys(o) as [T, ...T[]]);
const budgetAmount = z.object({ amount: money, effective_date: day, source_document: text(300), notes: text(1000) });
const budgetLine = z.object({
  fiscal_year_id: S.id, unit_id: S.id, program_id: S.id, activity_id: S.id, budget_account_id: S.id, output_detail: text(300), funding_source_id: S.id,
  kind: keys<BudgetKind>(BUDGET_KIND_LABEL), description: text(1000)
});
const contractStatus = keys<ContractStatus>(CONTRACT_STATUS_LABEL);
const contractInput = z.object({
  fiscal_year_id: S.id, unit_id: S.id, vendor_id: S.id, program_id: S.id, activity_id: S.id, service_package_id: S.id.nullable(),
  contract_type: keys<ContractType>(CONTRACT_TYPE_LABEL), contract_number: text(200), vendor_contract_number: text(200), contract_date: day, description: text(2000),
  initial_value: money, start_date: day, end_date: day, is_multi_year: z.boolean(), term_start: day.nullable(), term_end: day.nullable(), prior_year_paid: money, notes: text(2000)
});
const addendumInput = z.object({
  addendum_number: text(200), addendum_date: day, value_change: money, period_start: day.nullable(), period_end: day.nullable(), new_end_date: day.nullable(), description: text(2000)
});
const billInput = z.object({
  contract_id: S.id, bill_number: text(200), bill_date: day, received_date: day.nullable(), service_month: z.string().max(7), period_start: day.nullable(), period_end: day.nullable(),
  amount: money, pass_through: money, faktur_code: z.enum(['02', '04']).nullable(), faktur_number: text(100), ppn: money.nullable(), pph23: money.nullable(),
  deduction: money, deduction_reason: text(500), fx_rate: text(40), fx_amount: text(40), ba_number: text(200), ba_date: day.nullable(), official_id: S.id.nullable(),
  notes: text(2000), funding: z.array(z.object({ budget_line_id: S.id, amount: money })).max(50)
});
const billStatus = keys<BillStatus>(BILL_STATUS_LABEL);
const masterKey = z.enum(MASTER_KEYS as [MasterKey, ...MasterKey[]]);

/** Semua channel ppk:* memeriksa izin di lapisan domain (requirePpk), bukan hanya menyembunyikan menu. */
export function registerPpkHandlers() {
  const st = () => ppkStore(getDb());
  const actor = () => ppkActor(getDb());
  registerPpkServerHandlers();
  registerPpkGatewayHandlers();
  registerWahaHandlers();
  registerTelegramHandlers();

  handle('ppk:access', S.empty, async () => { const a = peekPpkActor(getDb()); return a ? ppkAccess(st(), a) : null; });
  handle('ppk:users', S.empty, () => listPpkUsers(st(), actor()));
  const password = z.string().max(64);
  handle('ppk:accounts:create', z.object({ name: z.string().max(80), password, ppk_role: z.enum(PPK_ROLES) }), (i) => createAccount(st(), actor(), i));
  handle('ppk:accounts:setActive', z.object({ user_id: S.id, active: z.boolean() }), async ({ user_id, active }) => { await setAccountActive(st(), actor(), user_id, active); return true; });
  handle('ppk:accounts:setPhone', z.object({ user_id: S.id, phone: z.string().max(30) }), async ({ user_id, phone }) => { await setAccountPhone(st(), actor(), user_id, phone); return true; });
  handle('ppk:accounts:resetPassword', z.object({ user_id: S.id, password }), async ({ user_id, password: p }) => { await resetAccountPassword(st(), actor(), user_id, p); return true; });
  handle('ppk:accounts:changeOwn', z.object({ old_password: password, password }), async (i) => { await changeOwnPassword(st(), actor(), i.old_password, i.password); restampSelf(getDb()); return true; });
  handle('ppk:setRole', z.object({ user_id: S.id, role: z.enum(PPK_ROLES).nullable() }), async ({ user_id, role }) => { await setPpkRole(st(), actor(), user_id, role); return true; });

  handle('ppk:master:list', z.object({ key: masterKey }), ({ key }) => listMaster(st(), actor(), key));
  handle('ppk:master:save', z.object({ key: masterKey, values: z.record(z.union([z.string().max(300), z.number(), z.boolean(), z.null()])) }),
    ({ key, values }) => saveMaster(st(), actor(), key, values as Record<string, unknown> & { id?: string }));
  handle('ppk:taxRates', S.empty, () => listTaxRates(st(), actor()));

  handle('ppk:vendors:list', z.object({ search: text(200).optional(), status: z.enum([...VENDOR_STATUS, 'semua']).optional(), service_category_id: S.id.optional() }),
    (f) => listVendors(st(), actor(), f));
  handle('ppk:vendors:get', z.object({ id: S.id }), ({ id }) => getVendor(st(), actor(), id));
  handle('ppk:vendors:similar', z.object({ name: text(200), npwp: text(30), except_id: S.id.optional() }), ({ name, npwp, except_id }) => similarVendors(st(), actor(), name, npwp, except_id));
  handle('ppk:vendors:create', vendorInput, (i) => createVendor(st(), actor(), i));
  handle('ppk:vendors:update', z.object({ id: S.id, version: z.number().int().min(1), values: vendorInput }), ({ id, version, values }) => updateVendor(st(), actor(), id, version, values));
  handle('ppk:vendors:setStatus', z.object({ id: S.id, status: z.enum(VENDOR_STATUS), reason: text(500) }), ({ id, status, reason }) => setVendorStatus(st(), actor(), id, status, reason));
  handle('ppk:vendors:export', z.object({ status: z.enum([...VENDOR_STATUS, 'semua']).optional() }), async ({ status }) => {
    const rows = await listVendors(st(), actor(), { status: status ?? 'semua' });
    const buf = writeXlsx([{ name: 'Penyedia', header: VENDOR_EXPORT_HEADER, rows: rows.map(vendorExportRow), widths: [36, 20, 18, 40, 22, 26, 16, 18, 20, 28, 20, 12, 30] }]);
    return saveFile(buf, `Database-Penyedia-${jakartaToday()}.xlsx`, 'xlsx');
  });

  handle('ppk:budget:list', z.object({ fiscal_year_id: S.id.optional(), include_inactive: z.boolean().optional() }), (f) => listBudgetLines(st(), actor(), f));
  handle('ppk:budget:create', z.object({ line: budgetLine, pagu: budgetAmount }), ({ line, pagu }) => createBudgetLine(st(), actor(), line, pagu));
  handle('ppk:budget:update', z.object({ id: S.id, version: z.number().int().min(1), description: text(1000), is_active: z.boolean(), program_id: S.id.optional(), activity_id: S.id.optional() }),
    ({ id, version, ...p }) => updateBudgetLine(st(), actor(), id, version, p));
  handle('ppk:budget:revise', z.object({ id: S.id, revision: budgetAmount }), ({ id, revision }) => addBudgetRevision(st(), actor(), id, revision));
  handle('ppk:budget:fill', z.object({ fiscal_year_id: S.id, source_document: text(300), effective_date: day, rows: z.array(z.object({ from_line_id: S.id, amount: money })).max(500) }),
    (i) => fillPagu(st(), actor(), i));
  handle('ppk:budget:versions', z.object({ id: S.id }), ({ id }) => listBudgetVersions(st(), actor(), id));

  handle('ppk:contracts:list', z.object({ fiscal_year_id: S.id.optional(), status: z.union([contractStatus, z.literal('semua')]).optional(), vendor_id: S.id.optional(), search: text(200).optional() }),
    (f) => listContracts(st(), actor(), f));
  handle('ppk:contracts:get', z.object({ id: S.id, fiscal_year_id: S.id.optional() }), ({ id, fiscal_year_id }) => getContract(st(), actor(), id, fiscal_year_id));
  const allocations = z.array(z.object({ budget_line_id: S.id, amount: money })).max(200);
  handle('ppk:contracts:saveWithPagu', z.object({ id: S.id.nullable(), version: z.number().int().min(1).nullable(), values: contractInput,
    pagu: z.object({ allocations, activate: z.boolean(), year_amount: money.nullable().optional() }) }), ({ id, version, values, pagu }) => saveContractWithPagu(st(), actor(), id, version, values, pagu));
  handle('ppk:contracts:setYear', z.object({ id: S.id, values: z.object({ fiscal_year_id: S.id, amount: money, end_date: day.nullable(), allocations }) }), ({ id, values }) => setContractYear(st(), actor(), id, values));
  handle('ppk:contracts:create', contractInput, (i) => createContract(st(), actor(), i));
  handle('ppk:contracts:update', z.object({ id: S.id, version: z.number().int().min(1), values: contractInput }), ({ id, version, values }) => updateContract(st(), actor(), id, version, values));
  handle('ppk:contracts:setStatus', z.object({ id: S.id, status: contractStatus, reason: text(500) }), ({ id, status, reason }) => setContractStatus(st(), actor(), id, status, reason));
  handle('ppk:contracts:addAddendum', z.object({ id: S.id, addendum: addendumInput }), ({ id, addendum }) => addAddendum(st(), actor(), id, addendum));
  handle('ppk:contracts:voidAddendum', z.object({ id: S.id, reason: text(500) }), ({ id, reason }) => voidAddendum(st(), actor(), id, reason));
  handle('ppk:contracts:setSchedule', z.object({ id: S.id, rows: z.array(z.object({ month: z.string().max(7), planned_amount: money })).max(600) }),
    ({ id, rows }) => setSchedule(st(), actor(), id, rows));
  handle('ppk:contracts:setAllocations', z.object({ id: S.id, rows: z.array(z.object({ budget_line_id: S.id, amount: money })).max(200) }),
    ({ id, rows }) => setAllocations(st(), actor(), id, rows));

  handle('ppk:bills:list', z.object({ fiscal_year_id: S.id.optional(), contract_id: S.id.optional(), status: z.union([billStatus, z.literal('semua')]).optional(), search: text(200).optional() }),
    (f) => listBills(st(), actor(), f));
  handle('ppk:bills:get', z.object({ id: S.id }), ({ id }) => getBill(st(), actor(), id));
  handle('ppk:bills:save', z.object({ id: S.id.nullable(), version: z.number().int().min(1).nullable(), values: billInput }), ({ id, version, values }) => saveBill(st(), actor(), id, version, values));
  handle('ppk:bills:setStatus', z.object({ id: S.id, status: z.enum(['diverifikasi', 'dibatalkan']), reason: text(500) }), ({ id, status, reason }) => setBillStatus(st(), actor(), id, status, reason));
  handle('ppk:bills:addPayment', z.object({ bill_funding_id: S.id, payment: z.object({ channel: z.enum(PAYMENT_CHANNELS), reference_number: text(100), payment_date: day, amount: money, notes: text(1000) }) }),
    ({ bill_funding_id, payment }) => addPayment(st(), actor(), bill_funding_id, payment));
  handle('ppk:bills:payVerified', z.object({ fiscal_year_id: S.id, fallback: z.object({ reference_number: text(100), payment_date: day }).nullable(), commit: z.boolean(),
    per_bill: z.record(S.id, z.object({ reference_number: text(100), payment_date: day })).optional() }),
    ({ fiscal_year_id, fallback, commit, per_bill }) => payVerifiedBills(st(), actor(), fiscal_year_id, fallback, commit, per_bill));
  handle('ppk:bills:readPackage', z.object({ fiscal_year_id: S.id }), async ({ fiscal_year_id }) => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Paket tagihan', extensions: ['zip', 'pdf'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    const f = res.filePaths[0];
    if (fs.statSync(f).size > MAX_PACKAGE) throw new Error('Ukuran file maksimal 50 MB.');
    return readBillPackage(st(), actor(), fiscal_year_id, { filename: path.basename(f), content: fs.readFileSync(f) });
  });
  handle('ppk:bills:readProgress', z.object({}), () => readProgress(st(), actor()));
  handle('ppk:bills:packagePdf', z.object({ token: z.string().regex(/^[0-9a-f]{32}$/), file: text(300) }), ({ token, file }) => packagePdf(st(), actor(), token, file));
  // Satu halaman per panggilan: batas isi permintaan mode web 2 MB.
  handle('ppk:bills:aiPage', z.object({ token: z.string().regex(/^[0-9a-f]{32}$/), file: text(300), page: z.number().int().min(1).max(2000),
    image: z.string().max(1_900_000).regex(/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/) }),
    ({ token, file, page, image }) => transcribePackagePages(st(), actor(), token, [{ file, page, image }], (img) => aiComplete(TRANSCRIBE_PROMPT, 'Salin teks halaman ini.', [img])));
  handle('ppk:bills:payments', z.object({ fiscal_year_id: S.id }), ({ fiscal_year_id }) => listPayments(st(), actor(), fiscal_year_id));

  // Ekspor Excel memakai filter yang sama dengan halaman, jadi isi berkas = yang tampil di layar.
  const stamp = jakartaToday;
  handle('ppk:budget:export', z.object({ fiscal_year_id: S.id, include_inactive: z.boolean().optional() }), async (f) =>
    saveFile(writeXlsx(budgetSheets(await listBudgetLines(st(), actor(), f))), `Database-Anggaran-${stamp()}.xlsx`, 'xlsx'));
  handle('ppk:contracts:export', z.object({ fiscal_year_id: S.id, vendor_id: S.id.optional(), status: z.union([contractStatus, z.literal('semua')]).optional(), search: text(200).optional(), project: text(200).optional() }), async (f) =>
    saveFile(writeXlsx(contractSheets((await listContracts(st(), actor(), f)).filter((c) => projectMatches(contractProject(c), f.project)))), `Database-Kontrak-${stamp()}.xlsx`, 'xlsx'));
  handle('ppk:bills:export', z.object({ fiscal_year_id: S.id, status: z.union([billStatus, z.literal('semua')]).optional(), search: text(200).optional(), project: text(200).optional() }), async (f) => {
    const [all, payments, contracts] = await Promise.all([listBills(st(), actor(), f), listPayments(st(), actor(), f.fiscal_year_id), listContracts(st(), actor(), { fiscal_year_id: f.fiscal_year_id })]);
    const projectOf = new Map(contracts.map((c) => [c.id, contractProject(c)]));
    const bills = all.filter((b) => projectMatches(projectOf.get(b.contract_id) ?? '', f.project));
    return saveFile(writeXlsx(billSheets(bills, payments)), `Tagihan-dan-Pembayaran-${stamp()}.xlsx`, 'xlsx');
  });
  handle('ppk:bills:voidPayment', z.object({ id: S.id, reason: text(500) }), ({ id, reason }) => voidPayment(st(), actor(), id, reason));

  // Impor spreadsheet PPK lama: pilih berkas → pratinjau (commit=false, semua dibatalkan) → simpan.
  handle('ppk:import:pick', S.empty, async () => {
    await ppkAccess(st(), actor());
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Excel', extensions: ['xlsx'] }] });
    if (res.canceled || !res.filePaths[0]) return { canceled: true as const };
    const file = res.filePaths[0];
    if (fs.statSync(file).size > 25 * 1024 * 1024) throw new Error('Berkas terlalu besar (maks. 25 MB).');
    const sheets = readXlsx(fs.readFileSync(file));
    const token = randomUUID();
    importFiles.set(token, { sheets, name: path.basename(file) });
    while (importFiles.size > 3) importFiles.delete(importFiles.keys().next().value as string);
    return { canceled: false as const, token, file_name: path.basename(file) };
  });
  handle('ppk:import:run', z.object({ token: S.id, fiscal_year_id: S.id, program_id: S.id, commit: z.boolean() }), async ({ token, fiscal_year_id, program_id, commit }) => {
    const f = importFiles.get(token);
    if (!f) throw new Error('Berkas impor sudah tidak tersedia. Pilih ulang berkas Excel.');
    const r = await runPpkImport(st(), actor(), f.sheets, { fiscal_year_id, program_id, file_name: f.name }, commit);
    if (commit) importFiles.delete(token);
    return r;
  });

  // Impor template data (Penyedia, Anggaran, Kontrak, master): berkas dipilih lewat ppk:import:pick yang sama.
  const modul = z.enum(Object.keys(IMPORT_MODUL) as [ImportModul, ...ImportModul[]]);
  handle('ppk:import:template', z.object({ modul }), async (a) =>
    saveFile(writeXlsx(await dataImportTemplate(st(), actor(), a.modul)), `Template-Impor-${IMPORT_MODUL[a.modul].label.replace(/\s+/g, '-')}.xlsx`, 'xlsx'));
  handle('ppk:import:data', z.object({ token: S.id, fiscal_year_id: S.id, program_id: S.id, commit: z.boolean(), modul }), async ({ token, fiscal_year_id, program_id, commit, modul }) => {
    const f = importFiles.get(token);
    if (!f) throw new Error('Berkas impor sudah tidak tersedia. Pilih ulang berkas Excel.');
    const r = await runDataImport(st(), actor(), f.sheets, { fiscal_year_id, program_id, file_name: f.name, modul }, commit);
    if (commit) importFiles.delete(token);
    return r;
  });

  const reportArgs = z.object({ fiscal_year_id: S.id, cutoff: z.string().regex(/^\d{4}-\d{2}$/), until: z.string().regex(/^\d{4}-\d{2}$/).optional() });
  handle('ppk:reports:get', reportArgs, (a) => ppkReport(st(), actor(), a.fiscal_year_id, a.cutoff, a.until));
  handle('ppk:reports:export', reportArgs, async (a) => {
    const r = await ppkReport(st(), actor(), a.fiscal_year_id, a.cutoff, a.until);
    return saveFile(writeXlsx(reportSheets(r)), `Prognosis-PPK-${r.year}-sd-${r.cutoff}${r.until < `${r.year}-12` ? `-periode-sd-${r.until}` : ''}.xlsx`, 'xlsx');
  });

  handle('ppk:jisdor:get', S.empty, async () => { await requirePpk(st(), actor(), 'read'); return jisdorState(getDb()); });
  handle('ppk:jisdor:refresh', S.empty, async () => { await requirePpk(st(), actor(), 'write'); return refreshJisdor(getDb()); });
  handle('ppk:jisdor:setManual', z.object({ date: day.regex(/^\d{4}-\d{2}-\d{2}$/), rate: text(30) }), async ({ date, rate }) => {
    await requirePpk(st(), actor(), 'master');
    const r = parseKursInput(rate);
    if (!r) throw new Error('Kurs tidak wajar. Contoh: 18.404,00');
    setJisdorManual(getDb(), date, r);
    return jisdorState(getDb());
  });
  handle('ppk:reports:templateStatus', S.empty, () => templateStatus(dataDir()));
  handle('ppk:reports:setTemplate', S.empty, async () => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'PowerPoint', extensions: ['pptx'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    const f = res.filePaths[0];
    return setReportTemplate(st(), actor(), dataDir(), { filename: path.basename(f), content: fs.readFileSync(f) });
  });
  handle('ppk:reports:ppt', reportArgs.extend({ program: text(100).nullable(), title: text(200), meeting: text(200), date: text(60), format: z.enum(['pptx', 'pdf']) }), async (a) => {
    const r = await ppkReport(st(), actor(), a.fiscal_year_id, a.cutoff, a.until);
    const pptx = await pptReportFile(st(), actor(), dataDir(), r, { title: a.title, meeting: a.meeting, date: a.date, program: a.program });
    const name = `Laporan-PPK-${r.year}-sd-${r.cutoff}${a.program ? `-${a.program.replace(/[^A-Za-z0-9]+/g, '-')}` : ''}`;
    return a.format === 'pdf' ? saveFile(await docxToPdf(pptx, 'pptx'), `${name}.pdf`, 'pdf') : saveFile(pptx, `${name}.pptx`, 'pptx');
  });

  handle('ppk:budget:plan', z.object({ id: S.id }), ({ id }) => getBudgetPlan(st(), actor(), id));
  handle('ppk:budget:setPlan', z.object({ id: S.id, rows: z.array(z.object({ month: z.string().max(7), amount: money })).max(12) }), ({ id, rows }) => setBudgetPlan(st(), actor(), id, rows));
  handle('ppk:contracts:setYearValues', z.object({ id: S.id, rows: z.array(z.object({ year: z.number().int(), amount: money, max_ap_usd: text(40).optional(), max_ap_idr: money.optional(), bhp: money.optional(), fx_estimate: text(40).optional() })).max(60) }), ({ id, rows }) => setYearValues(st(), actor(), id, rows));
  handle('ppk:sp2d:report', z.object({ fiscal_year_id: S.id }), ({ fiscal_year_id }) => sp2dReport(st(), actor(), fiscal_year_id));
  handle('ppk:sp2d:add', z.object({ fiscal_year_id: S.id, record: z.object({ sp2d_number: text(100), sp2d_date: day, amount: money, notes: text(1000) }) }),
    ({ fiscal_year_id, record }) => addSp2d(st(), actor(), fiscal_year_id, record));
  handle('ppk:documents:related', z.object({ numbers: z.array(text(300)).max(20) }), ({ numbers }) => relatedDocuments(st(), sqliteStore(getDb()), actor(), numbers));
  const agendaInput = z.object({
    title: text(300), letter_number: text(200), source_document_id: S.id.nullable(), agenda_date: day, start_time: z.string().max(5), end_time: z.string().max(5),
    location: text(500), meeting_url: text(500), organizer: text(300), agenda_text: text(4000), notes: text(2000), pic_user_id: S.id.nullable(), support_user_ids: z.array(S.id).max(30),
    letter_date: day.or(z.literal('')).nullish(), program_id: S.id.nullish(), participants: text(2000).optional(), invitation_id: S.id.nullish()
  });
  handle('ppk:agendas:list', z.object({ from: day.optional(), to: day.optional(), include_cancelled: z.boolean().optional(), q: text(200).optional(), program_id: S.id.optional(),
    user_id: S.id.optional(), organizer: text(300).optional(), status: z.enum(['aktif', 'belum_ditugaskan', 'ditugaskan', 'selesai', 'dibatalkan', 'diarsipkan', 'terhapus', 'semua']).optional() }), (f) => listAgendas(st(), actor(), f));
  handle('ppk:agendas:delete', z.object({ id: S.id, reason: text(500) }), ({ id, reason }) => deleteAgenda(st(), actor(), id, reason));
  handle('ppk:agendas:verify', z.object({ id: S.id }), ({ id }) => verifyAgenda(st(), actor(), id));
  handle('ppk:agendas:restore', z.object({ id: S.id }), ({ id }) => restoreAgenda(st(), actor(), id));
  handle('ppk:agendas:archive', z.object({ id: S.id, archived: z.boolean() }), ({ id, archived }) => setAgendaArchived(st(), actor(), id, archived));
  handle('ppk:agendas:conflicts', z.object({ agenda_date: day, start_time: z.string().max(5), end_time: z.string().max(5), exclude_id: S.id.optional(), user_ids: z.array(S.id).max(31).optional() }),
    (q) => agendaConflicts(st(), actor(), q));
  handle('ppk:agendas:history', z.object({ id: S.id }), ({ id }) => agendaHistory(st(), actor(), id));
  handle('ppk:invitations:upload', z.object({ note: text(2000).optional() }), async ({ note }) => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Surat undangan', extensions: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    const f = res.filePaths[0];
    if (fs.statSync(f).size > MAX_FILE) throw new Error('Ukuran file maksimal 20 MB.');
    return uploadInvitation(st(), actor(), { filename: path.basename(f), content: fs.readFileSync(f), note });
  });
  handle('ppk:invitations:files', z.object({ id: S.id }), ({ id }) => invitationFiles(st(), actor(), id));
  handle('ppk:invitations:readPdf', z.object({ id: S.id }), ({ id }) => readInvitationPdf(st(), actor(), id));
  handle('ppk:agendas:reports', z.object({ id: S.id }), ({ id }) => agendaReports(st(), actor(), id));
  handle('ppk:agendas:uploadReport', z.object({ id: S.id }), async ({ id }) => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Laporan rapat', extensions: ['pdf', 'doc', 'docx', 'jpg', 'jpeg', 'png'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    const f = res.filePaths[0];
    if (fs.statSync(f).size > MAX_FILE) throw new Error('Ukuran file maksimal 20 MB.');
    return uploadReport(st(), actor(), id, { filename: path.basename(f), content: fs.readFileSync(f) });
  });
  handle('ppk:agendas:assignment', z.object({ id: S.id, user_id: S.id, duty: text(300).optional(), status: z.enum(['ditugaskan', 'diterima', 'selesai']) }),
    ({ id, user_id, duty, status }) => setAssignment(st(), actor(), id, user_id, { duty, status }));
  handle('ppk:files:open', z.object({ id: S.id }), async ({ id }) => {
    const f = await fileContent(st(), actor(), id);
    // Salinan sementara di folder data aplikasi (bukan URL), dibuka dengan aplikasi bawaan OS.
    const dir = path.join(app.getPath('userData'), 'lihat-undangan');
    fs.mkdirSync(dir, { recursive: true });
    for (const old of fs.readdirSync(dir)) { const p = path.join(dir, old); if (Date.now() - fs.statSync(p).mtimeMs > 864e5) fs.rmSync(p, { force: true }); }
    const out = path.join(dir, `${id.slice(0, 8)}-${path.basename(f.filename).replace(/[^\w.\- ]+/g, '_')}`);
    fs.writeFileSync(out, f.content);
    const err = await shell.openPath(out);
    if (err) throw new Error(`File tidak dapat dibuka: ${err}`);
    return true;
  });
  handle('ppk:agendas:get', z.object({ id: S.id }), ({ id }) => getAgenda(st(), actor(), id));
  handle('ppk:agendas:create', agendaInput, (i) => createAgenda(st(), actor(), i));
  handle('ppk:agendas:update', z.object({ id: S.id, version: z.number().int().min(1), values: agendaInput }), ({ id, version, values }) => updateAgenda(st(), actor(), id, version, values));
  handle('ppk:agendas:setStatus', z.object({ id: S.id, status: z.enum(['selesai', 'dibatalkan']), reason: text(500) }), ({ id, status, reason }) => setAgendaStatus(st(), actor(), id, status, reason));
  handle('ppk:agendas:people', S.empty, () => agendaPeople(st(), actor()));
  const taskInput = z.object({ title: text(300), notes: text(2000), due_date: day.nullable(), priority: z.enum(TASK_PRIORITIES), category: text(60), assignee_user_id: S.id.nullable() });
  handle('ppk:tasks:list', z.object({ include_old: z.boolean().optional() }), (f) => listTasks(st(), actor(), f));
  handle('ppk:tasks:save', z.object({ id: S.id.nullable(), version: z.number().int().min(1).nullable(), values: taskInput }), ({ id, version, values }) => saveTask(st(), actor(), id, version, values));
  handle('ppk:tasks:setDone', z.object({ id: S.id, done: z.boolean() }), ({ id, done }) => setTaskDone(st(), actor(), id, done));
  handle('ppk:tasks:archive', z.object({ id: S.id }), async ({ id }) => { await archiveTask(st(), actor(), id); return true; });
  const sptInput = z.object({ nomor_st: text(120), tanggal_st: day.nullable(), kode_kegiatan: text(40), kegiatan: text(500), lokasi: text(200), tgl_berangkat: day, tgl_kembali: day,
    pegawai: text(120), uang_harian: money, uang_rapat: money.default(0), uang_penginapan: money, uang_transport: money, uang_lain: money, catatan: text(1000) });
  handle('ppk:spt:list', z.object({ year: z.number().int().min(2000).max(2100) }), ({ year }) => listSpt(st(), actor(), year));
  handle('ppk:spt:save', z.object({ id: S.id.nullable(), version: z.number().int().min(1).nullable(), values: sptInput }), ({ id, version, values }) => saveSpt(st(), actor(), id, version, values));
  handle('ppk:spt:setCair', z.object({ ids: z.array(S.id).min(1).max(500), tgl_cair: day.nullable() }), ({ ids, tgl_cair }) => setSptCair(st(), actor(), ids, tgl_cair));
  handle('ppk:spt:archive', z.object({ id: S.id }), async ({ id }) => { await archiveSpt(st(), actor(), id); return true; });
  handle('ppk:spt:readPdf', S.empty, async () => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile'], filters: [{ name: 'Surat Tugas', extensions: ['pdf'] }] });
    if (res.canceled || !res.filePaths[0]) return null;
    const f = res.filePaths[0];
    if (fs.statSync(f).size > 20 * 1024 * 1024) throw new Error('Ukuran PDF maksimal 20 MB.');
    return { filename: path.basename(f), draft: await readSuratTugasPdf(st(), actor(), { filename: path.basename(f), content: fs.readFileSync(f) }) };
  });
  // ----- Form Penerimaan & Verifikasi Penyedia -----
  const verifData = z.object({
    tanggal_penerimaan: day.nullable(), tanggal_persetujuan: day.nullable(),
    signers: z.array(z.object({ jabatan: text(200), nama: text(120), nomor: text(80) })).max(3),
    forms: z.array(z.object({ id: S.id, judul: text(300), pekerjaan: text(300), penyedia: text(200), periode: text(80), nomor_surat: text(200), tanggal_surat: day.nullable(), ba_nomor: text(200),
      rows: z.array(z.object({ wilayah: text(200), kapasitas: text(40), sla: text(20), harga: money.min(0).nullable() })).max(50) })).max(60)
  });
  handle('ppk:verif:list', S.empty, () => listVerif(st(), actor()));
  handle('ppk:verif:get', z.object({ id: S.id }), ({ id }) => getVerif(st(), actor(), id));
  handle('ppk:verif:save', z.object({ id: S.id.nullable(), version: z.number().int().min(1).nullable(), nama: text(120), data: verifData }),
    ({ id, version, nama, data }) => saveVerif(st(), actor(), id, version, nama, data));
  handle('ppk:verif:archive', z.object({ id: S.id }), async ({ id }) => { await archiveVerif(st(), actor(), id); return true; });
  const pickMany = async (name: string, ext: string[]) => {
    const res = await dialog.showOpenDialog(getMainWindow()!, { properties: ['openFile', 'multiSelections'], filters: [{ name, extensions: ext }] });
    if (res.canceled || !res.filePaths.length) return null;
    if (res.filePaths.some((f) => fs.statSync(f).size > MAX_PACKAGE)) throw new Error('Ukuran file maksimal 50 MB.');
    return res.filePaths.map((f) => ({ name: path.basename(f), data: fs.readFileSync(f) }));
  };
  handle('ppk:verif:importExcel', S.empty, async () => {
    const picked = await pickMany('Form Excel', ['xlsx', 'zip']);
    if (!picked) return null;
    const files = picked.flatMap((f) => unpack(f.name, f.data, 'xlsx')).map((f) => ({ name: f.name, sheets: readXlsx(f.data) }));
    return importVerifExcel(st(), actor(), files);
  });
  handle('ppk:verif:readBa', z.object({ id: S.id }), async ({ id }) => {
    const forms = (await getVerif(st(), actor(), id)).data.forms;
    const picked = await pickMany('BA Verifikasi', ['pdf', 'zip']);
    if (!picked) return null;
    return readVerifBa(st(), actor(), forms, picked.flatMap((f) => unpack(f.name, f.data, 'pdf')));
  });
  // TTD massal: gambar diambil di server (spesimen milik sendiri atau tampungan bersama), dicatat sebagai signature.stamp.
  const ttdRef = z.object({ specimen_id: S.id.optional(), bank_id: S.id.optional() }).nullable();
  handle('ppk:verif:export', z.object({ id: S.id, form_ids: z.array(S.id).max(60).optional(), ttd: z.array(ttdRef).max(3) }), async ({ id, form_ids, ttd }) => {
    const b = await getVerif(st(), actor(), id);
    const forms = b.data.forms.filter((f) => !form_ids || form_ids.includes(f.id));
    if (!forms.length) throw new Error('Belum ada form untuk diunduh.');
    const a = actor();
    const mine = ttd.some((t) => t?.specimen_id) ? mySpecimens(getDb(), a) : [];
    const bank = ttd.some((t) => t?.bank_id) ? bankList(getDb()) : [];
    const images = ttd.map((t) => {
      if (!t) return null;
      const img = t.specimen_id ? mine.find((x) => x.id === t.specimen_id && x.kind === 'ttd')?.data_url : bank.find((x) => x.id === t.bank_id)?.data_url;
      if (!img) throw new Error('Tanda tangan tidak ditemukan, bukan milik Anda, atau sudah nonaktif.');
      return img;
    });
    const zip = new AdmZip();
    const used = new Set<string>();
    for (const f of forms) {
      let name = verifFileName(f);
      for (let n = 2; used.has(name); n++) name = verifFileName(f).replace(/\.pdf$/, `_${n}.pdf`);
      used.add(name);
      zip.addFile(name, await renderHtmlPdf(verifFormHtml(f, b.data, images)));
    }
    const specimen_ids = ttd.flatMap((t) => (t?.specimen_id ? [t.specimen_id] : [])); const bank_ids = ttd.flatMap((t) => (t?.bank_id ? [t.bank_id] : []));
    const zipName = `Form_Verifikasi_Penyedia_${b.nama.replace(/[^\w-]+/g, '_')}.zip`;
    if (specimen_ids.length || bank_ids.length) logStamp(getDb(), a, { specimen_ids, bank_ids, other_images: 0, filename: zipName, pages: [] });
    return saveFile(zip.toBuffer(), zipName, 'zip');
  });
  handle('ppk:agendas:home', S.empty, () => agendaHome(st(), actor()));
  handle('ppk:activity', S.empty, () => recentActivity(st(), actor()));
  handle('ppk:invitations:list', z.object({ status: z.enum(['baru', 'diproses', 'menunggu_verifikasi', 'dikonversi', 'gagal', 'ditolak', 'diarsipkan']).optional(),
    category: z.enum(['baru', 'belum', 'sudah', 'arsip', 'gagal', 'terhapus']).optional() }), (f) => listInvitations(st(), actor(), f));
  handle('ppk:invitations:counts', S.empty, () => invitationCounts(st(), actor()));
  handle('ppk:invitations:get', z.object({ id: S.id }), ({ id }) => getInvitation(st(), actor(), id));
  handle('ppk:invitations:mark', z.object({ id: S.id, action: z.enum(['diproses', 'arsip']), reason: text(500) }), async ({ id, action, reason }) => { await markInvitation(st(), actor(), id, action, reason); return true; });
  handle('ppk:invitations:delete', z.object({ id: S.id, reason: text(500) }), async ({ id, reason }) => { await deleteInvitation(st(), actor(), id, reason); return true; });
  handle('ppk:invitations:restore', z.object({ id: S.id }), async ({ id }) => { await restoreInvitation(st(), actor(), id); return true; });
  handle('ppk:files:preview', z.object({ id: S.id }), async ({ id }) => {
    const f = await fileContent(st(), actor(), id);
    // Pratinjau hanya PDF dan foto; isi dikirim ke renderer sebagai base64 (tanpa URL file).
    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(f.mime_type)) throw new Error('Pratinjau hanya untuk PDF dan foto. Buka file ini dengan aplikasinya.');
    return { mime_type: f.mime_type, data: Buffer.from(f.content).toString('base64') };
  });
  handle('ppk:sp2d:void', z.object({ id: S.id, reason: text(500) }), ({ id, reason }) => voidSp2d(st(), actor(), id, reason));
}

const importFiles = new Map<string, { sheets: Sheet[]; name: string }>();
