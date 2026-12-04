import { lazy, Suspense, useState } from 'react';
import { Route, Routes } from 'react-router-dom';
import { Sidebar } from './components/layout/Sidebar';
import { AdminOnly } from './features/AdminOnly';
import { TopBar } from './components/layout/TopBar';
import DashboardPage from './pages/DashboardPage';
const TemplatesPage = lazy(() => import('./pages/TemplatesPage'));
const TemplateEditorPage = lazy(() => import('./pages/TemplateEditorPage'));
const GeneratorPage = lazy(() => import('./pages/GeneratorPage'));
const ArchivePage = lazy(() => import('./pages/ArchivePage'));
const DocumentPage = lazy(() => import('./pages/DocumentPage'));
const InvitationPage = lazy(() => import('./pages/InvitationPage'));
const BeritaAcaraPage = lazy(() => import('./pages/BeritaAcaraPage'));
const SignaturePage = lazy(() => import('./pages/SignaturePage'));
const StampPdfPage = lazy(() => import('./pages/StampPdfPage'));
const SettingsPage = lazy(() => import('./pages/SettingsPage'));
const BankNomorPage = lazy(() => import('./pages/BankNomorPage'));
const ImporterUploadPage = lazy(() => import('./pages/ImporterUploadPage'));
const ImporterReviewPage = lazy(() => import('./pages/ImporterReviewPage'));
const ImportListPage = lazy(() => import('./pages/ImportListPage'));
const ImporterLatestPage = lazy(() => import('./pages/ImporterLatestPage'));
const NumberingDashboardPage = lazy(() => import('./pages/NumberingDashboardPage'));
const NumberingSettingsPage = lazy(() => import('./pages/NumberingSettingsPage'));
const RegisterPage = lazy(() => import('./pages/RegisterPage'));
const RegisterImportPage = lazy(() => import('./pages/RegisterImportPage'));
const VendorsPage = lazy(() => import('./pages/ppk/VendorsPage'));
const PpkSettingsPage = lazy(() => import('./pages/ppk/PpkSettingsPage'));
const BudgetPage = lazy(() => import('./pages/ppk/BudgetPage'));
const ContractsPage = lazy(() => import('./pages/ppk/ContractsPage'));
const BillsPage = lazy(() => import('./pages/ppk/BillsPage'));
const ImportPage = lazy(() => import('./pages/ppk/ImportPage'));
const ReportsPage = lazy(() => import('./pages/ppk/ReportsPage'));
const Sp2dPage = lazy(() => import('./pages/ppk/Sp2dPage'));
const ServerPage = lazy(() => import('./pages/ppk/ServerPage'));
const AgendaPage = lazy(() => import('./pages/ppk/AgendaPage'));
const InboxPage = lazy(() => import('./pages/ppk/InboxPage'));
const AgendaDetailPage = lazy(() => import('./pages/ppk/AgendaDetailPage'));
const InboxDetailPage = lazy(() => import('./pages/ppk/InboxDetailPage'));

export default function App() {
  const [menu, setMenu] = useState(false); // menu lipat di layar HP
  return (
    <div className="flex h-full">
      <Sidebar mobileOpen={menu} onClose={() => setMenu(false)} />
      <main className="flex min-w-0 flex-1 flex-col overflow-clip">
        <TopBar onMenu={() => setMenu(true)} />
        <div className="min-h-0 flex-1">
        {/* Halaman dimuat saat dibuka agar pembukaan pertama (terutama di HP) tidak mengunduh seluruh aplikasi. */}
        <Suspense fallback={<div className="p-6 text-sm text-slate-500">Memuat…</div>}>
        <Routes>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/generator" element={<AdminOnly><GeneratorPage /></AdminOnly>} />
          <Route path="/templates" element={<AdminOnly><TemplatesPage /></AdminOnly>} />
          <Route path="/templates/new" element={<AdminOnly><TemplateEditorPage /></AdminOnly>} />
          <Route path="/templates/:id" element={<AdminOnly><TemplateEditorPage /></AdminOnly>} />
          <Route path="/archive" element={<ArchivePage />} />
          <Route path="/documents/:id" element={<DocumentPage />} />
          <Route path="/undangan" element={<InvitationPage />} />
          <Route path="/undangan/:id" element={<InvitationPage />} />
          <Route path="/berita-acara" element={<BeritaAcaraPage />} />
          <Route path="/berita-acara/:id" element={<BeritaAcaraPage />} />
          <Route path="/tanda-tangan" element={<SignaturePage />} />
          <Route path="/tempel-ttd" element={<StampPdfPage />} />
          <Route path="/importer" element={<AdminOnly><ImporterUploadPage /></AdminOnly>} />
          <Route path="/importer/analyze" element={<AdminOnly><ImporterUploadPage pendingOnly /></AdminOnly>} />
          <Route path="/importer/review" element={<AdminOnly><ImporterLatestPage /></AdminOnly>} />
          <Route path="/importer/review/:id" element={<AdminOnly><ImporterReviewPage /></AdminOnly>} />
          <Route path="/importer/preview" element={<AdminOnly><ImporterLatestPage tab="compare" /></AdminOnly>} />
          <Route path="/importer/templates" element={<AdminOnly><ImportListPage mode="templates" /></AdminOnly>} />
          <Route path="/importer/history" element={<AdminOnly><ImportListPage mode="history" /></AdminOnly>} />
          <Route path="/bank-nomor" element={<BankNomorPage />} />
          <Route path="/penomoran" element={<NumberingDashboardPage />} />
          <Route path="/penomoran/pengaturan" element={<NumberingSettingsPage />} />
          <Route path="/penomoran/impor" element={<RegisterImportPage />} />
          <Route path="/register/:slug" element={<RegisterPage />} />
          <Route path="/ppk/anggaran" element={<BudgetPage />} />
          <Route path="/ppk/kontrak" element={<ContractsPage />} />
          <Route path="/ppk/tagihan" element={<BillsPage />} />
          <Route path="/ppk/impor" element={<ImportPage />} />
          <Route path="/ppk/laporan" element={<ReportsPage />} />
          <Route path="/ppk/rekonsiliasi" element={<Sp2dPage />} />
          <Route path="/ppk/penyedia" element={<VendorsPage />} />
          <Route path="/ppk/pengaturan" element={<PpkSettingsPage />} />
          <Route path="/ppk/server" element={<ServerPage />} />
          <Route path="/ppk/agenda" element={<AgendaPage />} />
          <Route path="/ppk/agenda/:id" element={<AgendaDetailPage />} />
          <Route path="/ppk/kotak-masuk" element={<InboxPage />} />
          <Route path="/ppk/kotak-masuk/:id" element={<InboxDetailPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<DashboardPage />} />
        </Routes>
        </Suspense>
        </div>
      </main>
    </div>
  );
}
