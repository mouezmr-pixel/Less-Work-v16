import React, { useState, useEffect, useRef, lazy, Suspense } from 'react';
import { Warning } from '@phosphor-icons/react';
import { Sidebar } from './components/Sidebar.tsx';
import { LoginView } from './components/LoginView.tsx';
import { DashboardView } from './components/DashboardView.tsx';
import { CurrencyUnitProvider } from './contexts/CurrencyUnitContext.tsx';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext.tsx';
import { CurrencyToggle } from './components/ui/CurrencyToggle.tsx';
import { ThemeToggle } from './components/ui/ThemeToggle.tsx';
import { LanguageToggle } from './components/ui/LanguageToggle.tsx';
import { FirstManagerSetup } from './components/FirstManagerSetup.tsx';
import { ToastProvider, useToast } from './components/ui/Toast.tsx';
import { ConfirmDialog } from './components/ui/ConfirmDialog.tsx';
import { AuthShellSkeleton, PageSkeleton } from './components/ui/Skeleton.tsx';
import { NotFoundView } from './components/ui/NotFoundView.tsx';
import { ErrorBoundary } from './components/ui/ErrorBoundary.tsx';
import { navigate } from './router.tsx';
import { setStoredUser } from './services/api.ts';
import { QuickSearch } from './components/QuickSearch.tsx';
import { useAppData } from './hooks/useAppData.ts';

// Screens are downloaded when first needed, then warmed up in the background so navigation stays instant.
const loadFilesListView = () => import('./components/FilesListView.tsx').then((m) => ({ default: m.FilesListView }));
const FilesListView = lazy(loadFilesListView);
const loadFileDetailPage = () => import('./components/FileDetailPage.tsx').then((m) => ({ default: m.FileDetailPage }));
const FileDetailPage = lazy(loadFileDetailPage);
const loadClientsView = () => import('./components/ClientsView.tsx').then((m) => ({ default: m.ClientsView }));
const ClientsView = lazy(loadClientsView);
const loadNewFileModal = () => import('./components/NewFileModal.tsx').then((m) => ({ default: m.NewFileModal }));
const NewFileModal = lazy(loadNewFileModal);
if (typeof window !== 'undefined') {
  window.addEventListener('load', () => setTimeout(() => [loadFilesListView, loadFileDetailPage, loadClientsView, loadNewFileModal].forEach((f) => void f().catch(() => {})), 2500));
}


// Code-splitting: rarely opened screens load on demand to keep the first download small.
const QuotePrintPage = lazy(() => import('./components/QuotePrintPage.tsx').then((m) => ({ default: m.QuotePrintPage })));
const PaymentReceiptPrintPage = lazy(() => import('./components/PaymentReceiptPrintPage.tsx').then((m) => ({ default: m.PaymentReceiptPrintPage })));
const FundReceiptPrintPage = lazy(() => import('./components/fund/FundReceiptPrintPage.tsx').then((m) => ({ default: m.FundReceiptPrintPage })));
const WorkshopReportPrintPage = lazy(() => import('./components/fund/WorkshopReportPrintPage.tsx').then((m) => ({ default: m.WorkshopReportPrintPage })));
const ContractorsView = lazy(() => import('./components/contractors/ContractorsView.tsx').then((m) => ({ default: m.ContractorsView })));
const ContractorStatementPrintPage = lazy(() => import('./components/contractors/ContractorStatementPrintPage.tsx').then((m) => ({ default: m.ContractorStatementPrintPage })));
const ProjectsManagementView = lazy(() => import('./components/pm/ProjectsManagementView.tsx').then((m) => ({ default: m.ProjectsManagementView })));
const TreasuryView = lazy(() => import('./components/treasury/TreasuryView.tsx').then((m) => ({ default: m.TreasuryView })));
const ClientPortalView = lazy(() => import('./components/ClientPortalView.tsx').then((m) => ({ default: m.ClientPortalView })));
const ClientMeView = lazy(() => import('./components/client/ClientMeView.tsx').then((m) => ({ default: m.ClientMeView })));
const DesignSystemPreview = lazy(() => import('./components/DesignSystemPreview.tsx').then((m) => ({ default: m.DesignSystemPreview })));
const SettingsAndUsersView = lazy(() => import('./components/SettingsAndUsersView.tsx').then((m) => ({ default: m.SettingsAndUsersView })));
const InviteAcceptView = lazy(() => import('./components/auth/InviteAcceptView.tsx').then((m) => ({ default: m.InviteAcceptView })));
const ResetPasswordView = lazy(() => import('./components/auth/ResetPasswordView.tsx').then((m) => ({ default: m.ResetPasswordView })));

function AppContent() {
  const toast = useToast();
  const { t, dir, lang } = useLanguage();
  const app = useAppData(toast);
  const { route } = app;

  const [printQuoteFileId, setPrintQuoteFileId] = useState<string | null>(null);
  const [portalToken, setPortalToken] = useState<string | null>(null);
  const [isNewFileModalOpen, setIsNewFileModalOpen] = useState(false);
  const [newFileKey, setNewFileKey] = useState(0); // remount after a save = empty form
  const [modalUsed, setModalUsed] = useState(false); // stay mounted after first use to keep the draft
  const [isDisplayMenuOpen, setIsDisplayMenuOpen] = useState(false);
  const displayMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (isNewFileModalOpen) setModalUsed(true); }, [isNewFileModalOpen]);

  useEffect(() => {
    setPrintQuoteFileId(null);
    setIsDisplayMenuOpen(false);
  }, [route.path, app.currentUser?.id]);

  useEffect(() => {
    if (!isDisplayMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (displayMenuRef.current && !displayMenuRef.current.contains(e.target as Node)) {
        setIsDisplayMenuOpen(false);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDisplayMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [isDisplayMenuOpen]);

  useEffect(() => {
    const path = window.location.pathname;
    if (path.startsWith('/portal/')) {
      const tok = path.replace('/portal/', '').trim();
      if (tok) setPortalToken(tok);
    } else if (route.name === 'portal') {
      setPortalToken(route.params.token || null);
    } else {
      setPortalToken(null);
    }
  }, [route.name, route.params.token]);

  useEffect(() => {
    if (route.name === 'marketing') {
      navigate('/settings/marketing');
    }
  }, [route.name]);

  if (app.isLoadingAuth && app.hasManager === null) {
    return <AuthShellSkeleton />;
  }

  // /setup works ONLY while no manager exists; afterwards redirects to /login
  if (route.name === 'setup' && app.hasManager) {
    navigate('/login');
    return null;
  }

  if (app.hasManager === false) {
    return (
      <FirstManagerSetup
        onManagerCreated={(u) => {
          app.setCurrentUser(u);
          setStoredUser(u);
          app.setHasManager(true);
          app.checkAuthAndInit();
        }}
      />
    );
  }

  if (route.name === 'portal' || window.location.pathname.startsWith('/portal/') || (portalToken && route.name !== 'today')) {
    return (
      <ClientPortalView
        initialToken={portalToken || route.params.token || ''}
        onExitPortal={() => {
          setPortalToken(null);
          if (window.location.pathname.startsWith('/portal/')) {
            window.history.replaceState(null, '', '/');
          }
          navigate('/today');
        }}
      />
    );
  }

  if (route.name === 'invite') {
    return <InviteAcceptView token={route.params.token || ''} onLoginSuccess={app.handleLoginSuccess} />;
  }
  if (route.name === 'request-access') {
    return (
      <LoginView
        tab="register"
        onLoginSuccess={app.handleLoginSuccess}
        allowAccountRequests={app.settings?.allowAccountRequests}
      />
    );
  }
  if (route.name === 'reset-password') return <ResetPasswordView token={route.params.token || ''} />;

  if (!app.currentUser || route.name === 'login') {
    return (
      <LoginView
        onLoginSuccess={app.handleLoginSuccess}
        allowAccountRequests={app.settings?.allowAccountRequests}
      />
    );
  }

  if (app.currentUser.role === 'client') {
    return (
      <ClientMeView
        currentUser={app.currentUser}
        onLogout={app.handleLogout}
        selectedFileId={route.params.id || null}
      />
    );
  }

  if (route.name === 'me') {
    navigate('/today');
    return null;
  }

  if (printQuoteFileId && app.selectedFileData && app.settings) {
    return (
      <QuotePrintPage
        file={app.selectedFileData.file}
        client={app.selectedFileData.client}
        property={app.selectedFileData.property}
        settings={app.settings}
        onBack={() => setPrintQuoteFileId(null)}
      />
    );
  }

  if (route.name === 'payment-receipt-print' && route.params.paymentId) {
    const canPrintReceipt =
      app.currentUser?.role === 'manager' || app.currentUser?.role === 'finance';
    if (!canPrintReceipt) {
      return (
        <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center p-6 text-center gap-4" dir={dir}>
          <p className="text-sm font-bold text-[var(--bad)]">
            {t.shell.noPermissionReceipt}
          </p>
          <button
            type="button"
            onClick={() => navigate(`/files/${route.params.id}`)}
            className="px-4 py-2 rounded-lg bg-[var(--brand)] text-white text-sm font-semibold cursor-pointer"
          >
            {t.shell.backToFile}
          </button>
        </div>
      );
    }
    if (
      app.isLoadingFileDetail ||
      !app.selectedFileData ||
      !app.settings ||
      app.selectedFileData.file?.id !== route.params.id
    ) {
      return (
        <div className="max-w-3xl mx-auto p-6" dir={dir}>
          <PageSkeleton rows={4} />
        </div>
      );
    }
    return (
      <PaymentReceiptPrintPage
        file={app.selectedFileData.file}
        client={app.selectedFileData.client}
        property={app.selectedFileData.property}
        settings={app.settings}
        transactions={app.selectedFileData.transactions || []}
        balance={app.selectedFileData.balance}
        paymentId={route.params.paymentId}
        onBack={() => navigate(`/files/${route.params.id}/money`)}
      />
    );
  }

  if (route.name === 'fund-receipt-print' && route.params.id && route.params.paymentId) {
    const canPrintReceipt =
      app.currentUser?.role === 'manager' || app.currentUser?.role === 'finance';
    if (!canPrintReceipt) {
      return (
        <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center p-6 text-center gap-4" dir={dir}>
          <p className="text-sm font-bold text-[var(--bad)]">{t.shell.noPermissionReceipt}</p>
          <button
            type="button"
            onClick={() => navigate(`/files/${route.params.id}/fund`)}
            className="px-4 py-2 rounded-lg bg-[var(--brand)] text-white text-sm font-semibold cursor-pointer"
          >
            {t.shell.backToFile}
          </button>
        </div>
      );
    }
    if (!app.selectedFileData || !app.settings || app.selectedFileData.file.id !== route.params.id) {
      return <PageSkeleton rows={4} />;
    }
    return (
      <FundReceiptPrintPage
        file={app.selectedFileData.file}
        client={app.selectedFileData.client}
        property={app.selectedFileData.property}
        settings={app.settings}
        entryId={route.params.paymentId}
        onBack={() => navigate(`/files/${route.params.id}/fund`)}
      />
    );
  }

  if (route.name === 'workshop-report-print' && route.params.id) {
    const canViewWorkshopReport =
      app.currentUser?.role === 'manager' ||
      app.currentUser?.role === 'finance' ||
      app.currentUser?.role === 'workshop_lead';
    if (!canViewWorkshopReport) {
      return (
        <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center p-6 text-center gap-4" dir={dir}>
          <p className="text-sm font-bold text-[var(--bad)]">
            {t.shell.noPermissionWorkshopReport}
          </p>
          <button
            type="button"
            onClick={() => navigate(`/files/${route.params.id}`)}
            className="px-4 py-2 rounded-lg bg-[var(--brand)] text-white text-sm font-semibold cursor-pointer"
          >
            {t.shell.backToFile}
          </button>
        </div>
      );
    }
    if (
      app.isLoadingFileDetail ||
      !app.selectedFileData ||
      !app.settings ||
      app.selectedFileData.file?.id !== route.params.id
    ) {
      return (
        <div className="max-w-4xl mx-auto p-6" dir={dir}>
          <PageSkeleton rows={5} />
        </div>
      );
    }
    return (
      <WorkshopReportPrintPage
        file={app.selectedFileData.file}
        client={app.selectedFileData.client}
        property={app.selectedFileData.property}
        settings={app.settings}
        tasks={app.selectedFileData.tasks || []}
        onBack={() => navigate(`/files/${route.params.id}/fund`)}
      />
    );
  }

  if (route.name === 'contractor-print' && route.params.id) {
    const canViewContractors =
      app.currentUser?.role === 'manager' ||
      app.currentUser?.role === 'workshop_lead' ||
      app.currentUser?.role === 'finance';
    if (!canViewContractors) {
      return (
        <div className="min-h-screen bg-[var(--bg)] flex flex-col items-center justify-center p-6 text-center gap-4" dir={dir}>
          <p className="text-sm font-bold text-[var(--bad)]">
            {t.shell.noPermissionContractors}
          </p>
          <button
            type="button"
            onClick={() => navigate('/today')}
            className="px-4 py-2 rounded-lg bg-[var(--brand)] text-white text-sm font-semibold cursor-pointer"
          >
            {t.shell.backToHome}
          </button>
        </div>
      );
    }
    if (!app.settings) {
      return (
        <div className="max-w-4xl mx-auto p-6" dir={dir}>
          <PageSkeleton rows={4} />
        </div>
      );
    }
    return (
      <ContractorStatementPrintPage
        contractorId={route.params.id}
        settings={app.settings}
        onBack={() => navigate(`/contractors/${route.params.id}`)}
      />
    );
  }

  const officeFilesForSelect = app.filesList
    .filter((f) => f.kind === 'office')
    .map((f) => ({ id: f.id, code: f.code, title: f.title, clientName: f.clientName }));

  return (
    <div className="min-h-dvh bg-[var(--bg)] text-[var(--ink)]" dir={dir}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-[var(--z-toast)] focus:px-4 focus:py-2 focus:rounded-lg focus:bg-[var(--brand)] focus:text-[var(--brand-ink)] focus:text-sm focus:font-semibold"
      >
        {t.nav.skipToMain}
      </a>

      <QuickSearch files={app.filesList} mobile />
      <Sidebar
        currentPath={route.path}
        currentUser={app.currentUser}
        onLogout={app.handleLogout}
      />

      <div className="app-content md:ms-60 print:ms-0 flex flex-col min-h-dvh">
        {app.currentUser?.role === 'manager' && app.storageStatus?.showWarningBanner && (
          <div
            role="status"
            className="print:hidden bg-[var(--warn-bg)] text-[var(--warn)] px-4 py-2 text-center text-xs font-semibold border-b border-[var(--warn-line)] flex items-center justify-center gap-2"
          >
            <Warning className="w-4 h-4 shrink-0" weight="fill" />
            <span>{t.shell.ephemeralStorageWarning}</span>
          </div>
        )}

        <div className="app-toolbar hidden md:block print:hidden bg-[var(--surface)]/80 border-b border-[var(--line)] px-4 sm:px-6 py-2">
          <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[var(--mute)] font-medium">
              {(lang === 'fr' && app.settings?.officeNameFr?.trim()) || app.settings?.officeName || t.brand.defaultOfficeName}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <QuickSearch files={app.filesList} />
              <div className="relative" ref={displayMenuRef}>
                <button
                  type="button"
                  aria-expanded={isDisplayMenuOpen}
                  aria-haspopup="true"
                  onClick={() => setIsDisplayMenuOpen((v) => !v)}
                  className="cursor-pointer min-h-[36px] px-3 flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink)] transition-colors"
                >
                  <span>{lang === 'fr' ? 'Affichage' : 'العرض'}</span>
                  <span aria-hidden="true" className={`inline-block transition-transform duration-200 ${isDisplayMenuOpen ? 'rotate-180' : ''}`}>▾</span>
                </button>
                {isDisplayMenuOpen && (
                  <div className="absolute end-0 mt-1 z-[var(--z-overlay)] flex flex-col items-start gap-2 p-3 w-max rounded-lg border border-[var(--line)] bg-[var(--surface)] shadow-tinted">
                    <LanguageToggle />
                    <ThemeToggle />
                    <CurrencyToggle compact />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 pt-4 pb-24 md:py-6 w-full flex-1">
          <Suspense fallback={<PageSkeleton rows={5} />}>
          {route.name === 'today' && (
            <DashboardView
              overview={app.dashboardOverview}
              files={app.filesList}
              currentUser={app.currentUser}
              settings={app.settings}
              isLoading={app.isLoadingAppData}
              error={app.appDataError}
              onRetry={app.loadAppData}
              onOpenFileDetail={(id) => navigate(`/files/${id}`)}
              onOpenFileMoney={(id) => navigate(`/files/${id}/money`)}
              onOpenNewFile={() => setIsNewFileModalOpen(true)}
              onNavigateTab={(t) =>
                navigate(
                  t === 'files'
                    ? '/files'
                    : t === 'clients'
                    ? '/clients'
                    : t === 'marketing'
                    ? '/settings/marketing'
                    : t === 'settings'
                    ? '/settings'
                    : '/today'
                )
              }
            />
          )}

          {route.name === 'files' && (
            <FilesListView
              files={app.filesList}
              currentUser={app.currentUser}
              isLoading={app.isLoadingAppData}
              error={app.appDataError}
              onRetry={app.loadAppData}
              onOpenFileDetail={(id) => navigate(`/files/${id}`)}
              onOpenNewFile={() => setIsNewFileModalOpen(true)}
            />
          )}

          {route.name === 'file-detail' &&
            (app.isLoadingFileDetail && !app.selectedFileData ? (
              <PageSkeleton rows={5} />
            ) : app.selectedFileData ? (
              <FileDetailPage
                fileData={app.selectedFileData}
                settings={app.settings || undefined}
                currentUser={app.currentUser}
                users={app.allUsers}
                onBack={() => {
                  navigate('/files');
                  app.loadAppData();
                }}
                onRefresh={app.refreshFileDetail}
                onOpenPrintQuote={(fid) => setPrintQuoteFileId(fid)}
              />
            ) : (
              <PageSkeleton rows={4} />
            ))}

          {(route.name === 'clients' || route.name === 'client-detail') && (
            <ClientsView
              clients={app.clientsList}
              selectedClientId={route.params.id || null}
              onSelectClient={(id) => navigate(id ? `/clients/${id}` : '/clients')}
              currentUser={app.currentUser}
              onOpenFileDetail={(id) => navigate(`/files/${id}`)}
              onOpenClientPortal={(tok) => setPortalToken(tok || '')}
              onRefreshClients={app.loadAppData}
            />
          )}

          {(route.name === 'settings' ||
            route.name === 'settings-users' ||
            route.name === 'settings-audit' ||
            route.name === 'marketing') &&
            app.settings && (
              <SettingsAndUsersView
                settings={app.settings}
                users={app.allUsers}
                currentUser={app.currentUser}
                auditLogs={app.auditLogs}
                isLoadingAudit={app.isLoadingAuditLogs}
                initialTab={route.name === 'marketing' ? 'marketing' : route.params.tab}
                onRefreshSettings={app.loadAppData}
                onRefreshUsers={() => app.refreshUsersOnly()}
                onRefreshAudit={app.refreshAuditLogs}
                onResetSeed={app.handleResetSeed}
                onClearDemo={app.handleClearDemo}
                onOpenClient={(id) => navigate(`/clients/${id}`)}
                onOpenFile={(id) => navigate(`/files/${id}`)}
              />
            )}

          {route.name === 'projects-management' &&
            (app.currentUser?.role === 'manager' ||
            app.currentUser?.role === 'architect' ||
            app.currentUser?.role === 'workshop_lead' ||
            app.currentUser?.role === 'finance' ? (
              <ProjectsManagementView currentUser={app.currentUser} />
            ) : (
              <div className="p-8 text-center bg-[var(--surface)] border border-[var(--line)] rounded-xl space-y-2">
                <p className="text-sm font-bold text-[var(--bad)]">
                  {t.shell.projectsManagementRestricted}
                </p>
              </div>
            ))}

          {(route.name === 'contractors' || route.name === 'contractor-detail') &&
            (app.currentUser?.role === 'manager' ||
            app.currentUser?.role === 'workshop_lead' ||
            app.currentUser?.role === 'finance' ? (
              <ContractorsView
                selectedContractorId={route.name === 'contractor-detail' ? route.params.id : null}
                currentUser={app.currentUser}
                onOpenFileDetail={(id) => navigate(`/files/${id}`)}
              />
            ) : (
              <div className="p-8 text-center bg-[var(--surface)] border border-[var(--line)] rounded-xl space-y-2">
                <p className="text-sm font-bold text-[var(--bad)]">
                  {t.shell.contractorsRestricted}
                </p>
              </div>
            ))}

          {route.name === 'treasury' && (
            <TreasuryView
              currentUser={app.currentUser}
              settings={app.settings}
              onOpenFileDetail={(id) => navigate(`/files/${id}`)}
              onNavigateFiles={() => navigate('/files')}
            />
          )}

          {route.name === 'design' && <DesignSystemPreview onBack={() => navigate('/today')} />}

          {route.name === 'unknown' && <NotFoundView homePath="/today" />}
          </Suspense>
        </main>
      </div>

      {app.settings && app.currentUser?.role !== 'viewer' && (isNewFileModalOpen || modalUsed) && (
        <Suspense fallback={null}>
        <NewFileModal
          key={newFileKey}
          isOpen={isNewFileModalOpen}
          onClose={() => setIsNewFileModalOpen(false)}
          clients={app.clientsList}
          settings={app.settings}
          users={app.allUsers}
          currentUser={app.currentUser}
          allOfficeFiles={officeFilesForSelect}
          onFileCreated={(fileId) => {
            setIsNewFileModalOpen(false);
            setNewFileKey((k) => k + 1);
            app.loadAppData();
            navigate(`/files/${fileId}`);
            toast.success(t.shell.fileCreatedToast);
          }}
        />
        </Suspense>
      )}

      <ConfirmDialog
        isOpen={app.confirmState.isOpen}
        title={app.confirmState.title}
        message={app.confirmState.message}
        variant={app.confirmState.variant}
        onConfirm={app.confirmState.onConfirm}
        onClose={() => app.setConfirmState((prev) => ({ ...prev, isOpen: false }))}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ThemeProvider>
        <LanguageProvider>
          <CurrencyUnitProvider>
            <ToastProvider>
              <Suspense fallback={<AuthShellSkeleton />}>
                <AppContent />
              </Suspense>
            </ToastProvider>
          </CurrencyUnitProvider>
        </LanguageProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
