import React, { useState } from 'react';
import { FileItem, Client, Property, Task, DocumentRecord, Addendum, User, Settings, CloseReason } from '../types/index.ts';
import { TransactionRecord, BalanceSummary } from '../utils/money.ts';
import { isOfficeAccountEnabled, isProjectFundEnabled, validateFileCanClose } from '../utils/rules.ts';
import { formatMoney } from '../utils/format.ts';
import { api } from '../services/api.ts';
import { useRoute, navigate } from '../router.tsx';
import { useToast } from './ui/Toast.tsx';
import { ConfirmDialog } from './ui/ConfirmDialog.tsx';
import { Dialog } from './ui/Dialog.tsx';
import { Button } from './ui/Button.tsx';
import { Field, Select, Textarea } from './ui/Field.tsx';
import { Tabs } from './ui/Tabs.tsx';
import { Breadcrumb } from './ui/Breadcrumb.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

import { FileHeader } from './file/FileHeader.tsx';
import { FileSummaryTab } from './file/FileSummaryTab.tsx';
import { FileWorkTab } from './file/FileWorkTab.tsx';
import { FileMoneyTab } from './file/FileMoneyTab.tsx';
import { FileDocsTab } from './file/FileDocsTab.tsx';
import { ProjectFundTab } from './fund/ProjectFundTab.tsx';

interface FileDetailPageProps {
  fileData: {
    file: FileItem;
    client?: Client;
    property?: Property;
    originFile?: { id: string; code: string; title: string } | null;
    tasks: Task[];
    documents: DocumentRecord[];
    addenda: Addendum[];
    transactions: TransactionRecord[];
    balance: BalanceSummary;
    canSeeFinance: boolean;
  };
  currentUser: User | null;
  settings?: Settings;
  users: User[];
  onBack: () => void;
  onRefresh: () => Promise<void> | void;
  onOpenPrintQuote: (fileId: string) => void;
}

type TabKey = 'summary' | 'work' | 'money' | 'docs' | 'fund';

export const FileDetailPage: React.FC<FileDetailPageProps> = ({
  fileData,
  currentUser,
  settings,
  users,
  onBack,
  onRefresh,
  onOpenPrintQuote,
}) => {
  const { file, client, property, originFile, tasks, documents, addenda, transactions, balance, canSeeFinance } = fileData;
  const route = useRoute();
  const toast = useToast();
  const { t, lang, dir } = useLanguage();

  const [isCloseDialogOpen, setIsCloseDialogOpen] = useState(false);
  const [closeBlockers, setCloseBlockers] = useState<string[]>([]);
  const [isClosingFile, setIsClosingFile] = useState(false);
  const [isCancelDialogOpen, setIsCancelDialogOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState<CloseReason>('quote_rejected');
  const [cancelNote, setCancelNote] = useState('');
  const [settleFeeToPaid, setSettleFeeToPaid] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancellingFile, setIsCancellingFile] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [isDeletingFile, setIsDeletingFile] = useState(false);
  const [isAcceptQuoteDialogOpen, setIsAcceptQuoteDialogOpen] = useState(false);
  const [isAcceptingQuote, setIsAcceptingQuote] = useState(false);
  const [isReopenDialogOpen, setIsReopenDialogOpen] = useState(false);
  const [isReopeningFile, setIsReopeningFile] = useState(false);

  const isViewer = currentUser?.role === 'viewer';

  // Money owed to the client keeps the tab open even if the office account was switched off: it is where to refund it
  const showOfficeTab = Boolean(canSeeFinance && (isOfficeAccountEnabled(file) || balance.overpaidAmount > 0));
  const isFundAllowed =
    currentUser?.role === 'manager' ||
    currentUser?.role === 'finance' ||
    currentUser?.role === 'workshop_lead';
  const showFundTab = Boolean(isProjectFundEnabled(file) && isFundAllowed);

  const currentTabParam = route.params.tab as TabKey;
  const validTabs: TabKey[] = [
    'summary',
    'work',
    ...(showOfficeTab ? (['money'] as TabKey[]) : []),
    'docs',
    ...(showFundTab ? (['fund'] as TabKey[]) : []),
  ];
  const activeTab: TabKey = validTabs.includes(currentTabParam) ? currentTabParam : 'summary';

  const handleTabChange = (tabId: string) => {
    navigate(`/files/${file.id}/${tabId}`);
  };

  const handleAcceptQuote = async () => {
    if (isViewer) return;
    setIsAcceptingQuote(true);
    try {
      await api.updateFile(file.id, { quoteStatus: 'accepted' });
      toast.success(t.fileDetail.quoteAcceptedToast);
      setIsAcceptQuoteDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.common.errorGeneric);
    } finally {
      setIsAcceptingQuote(false);
    }
  };

  const handleReopenFileConfirm = async () => {
    if (currentUser?.role !== 'manager') return;
    setIsReopeningFile(true);
    try {
      await api.updateFile(file.id, { status: 'delivered' });
      toast.success(t.fileDetail.reopenSuccessToast);
      setIsReopenDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.common.errorGeneric);
    } finally {
      setIsReopeningFile(false);
    }
  };

  const openCloseModal = () => {
    const openTasksCount = tasks.filter((item) => item.status !== 'done').length;
    const precheck = validateFileCanClose(
      balance.remainingBalance,
      file.qualityChecklist,
      openTasksCount,
      balance.overpaidAmount
    );
    if (lang === 'fr') {
      const frReasons: string[] = [];
      if (balance.remainingBalance > 0) {
        frReasons.push(`Solde honoraires impayé : ${formatMoney(balance.remainingBalance, true, 'fr')}`);
      }
      if (balance.overpaidAmount > 0) {
        frReasons.push(`Remboursement dû au client : ${formatMoney(balance.overpaidAmount, true, 'fr')}`);
      }
      const uncompletedQ = (file.qualityChecklist || []).filter((q) => !q.isCompleted).length;
      if (uncompletedQ > 0) {
        frReasons.push(`Contrôle qualité incomplet (${uncompletedQ} point(s) restant(s))`);
      }
      if (openTasksCount > 0) {
        frReasons.push(`${openTasksCount} tâche(s) encore ouverte(s)`);
      }
      setCloseBlockers(frReasons);
    } else {
      setCloseBlockers(precheck.reasons);
    }
    setIsCloseDialogOpen(true);
  };

  // Open fund balances block closing; only the manager may knowingly close anyway
  const closeFile = async (payload: Record<string, unknown>) => {
    try {
      await api.updateFile(file.id, payload);
    } catch (err: any) {
      const question = lang === 'fr' ? 'Fermer quand même ?' : 'هل تريد الإغلاق رغم ذلك؟';
      if (err.code !== 'FUND_BALANCES_OPEN' || currentUser?.role !== 'manager' || !window.confirm(`${err.message}\n\n${question}`)) {
        throw err;
      }
      await api.updateFile(file.id, { ...payload, acknowledgeFundBalances: true });
    }
  };

  const handleCloseFileConfirm = async () => {
    if (isViewer) return;
    setIsClosingFile(true);
    try {
      await closeFile({ status: 'closed', closeReason: 'completed' });
      toast.success(t.fileDetail.toastClosedSuccess);
      setIsCloseDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      if (Array.isArray(err.reasons) && err.reasons.length > 0) {
        setCloseBlockers(err.reasons);
      } else {
        toast.error(err.message || t.fileDetail.closeBlockersDesc);
      }
    } finally {
      setIsClosingFile(false);
    }
  };

  const handleCancelFileConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewer) return;
    setCancelError(null);
    setIsCancellingFile(true);
    try {
      await closeFile({
        status: 'closed',
        closeReason: cancelReason,
        closeNote: cancelNote.trim() || undefined,
        settleOfficeFeeToPaid: settleFeeToPaid,
      });
      toast.success(t.fileDetail.toastCancelledSuccess);
      setIsCancelDialogOpen(false);
      onRefresh();
    } catch (err: any) {
      setCancelError(err.message || t.common.errorGeneric);
    } finally {
      setIsCancellingFile(false);
    }
  };

  const handleDeleteFileConfirm = async () => {
    if (currentUser?.role !== 'manager') return;
    setDeleteError(null);
    setIsDeletingFile(true);
    try {
      await api.deleteFile(file.id);
      toast.success(t.fileDetail.toastDeletedSuccess);
      setIsDeleteDialogOpen(false);
      onBack();
    } catch (err: any) {
      setDeleteError(err.message || t.common.errorGeneric);
    } finally {
      setIsDeletingFile(false);
    }
  };

  const tabItems = [
    { id: 'summary', label: t.fileTabs.summary },
    { id: 'work', label: t.fileTabs.work, count: tasks.length },
    ...(showOfficeTab ? [{ id: 'money', label: t.fileTabs.money, count: transactions.length }] : []),
    { id: 'docs', label: t.fileTabs.docs, count: documents.length },
    ...(showFundTab ? [{ id: 'fund', label: t.fileTabs.fund }] : []),
  ];

  return (
    <div className="space-y-5 text-start" dir={dir}>
      <Breadcrumb
        items={[
          { label: t.files.title, to: '/files' },
          ...(client ? [{ label: client.name, to: `/clients/${client.id}` }] : []),
          { label: file.title, active: true },
        ]}
      />

      <FileHeader
        file={file}
        client={client}
        tasks={tasks}
        currentUser={currentUser}
        onBack={onBack}
        onRefresh={onRefresh}
        onOpenPrintQuote={onOpenPrintQuote}
        onCloseFile={openCloseModal}
        onCancelFile={() => {
          setCancelReason('quote_rejected');
          setCancelNote('');
          setSettleFeeToPaid(false);
          setCancelError(null);
          setIsCancelDialogOpen(true);
        }}
        onDeleteFile={() => {
          setDeleteError(null);
          setIsDeleteDialogOpen(true);
        }}
        onReopenFile={() => setIsReopenDialogOpen(true)}
        onAcceptQuote={() => setIsAcceptQuoteDialogOpen(true)}
      />

      <div className="bg-[var(--surface)] rounded-xl border border-[var(--line)] px-2">
        <Tabs tabs={tabItems} activeTab={activeTab} onChange={handleTabChange} />
      </div>

      {activeTab === 'summary' && (
        <FileSummaryTab
          file={file}
          client={client}
          property={property}
          originFile={originFile}
          tasks={tasks}
          addenda={addenda}
          transactions={transactions}
          currentUser={currentUser}
          settings={settings}
          onRefresh={onRefresh}
          onOpenPrintQuote={onOpenPrintQuote}
        />
      )}

      {activeTab === 'work' && (
        <FileWorkTab
          file={file}
          tasks={tasks}
          users={users}
          currentUser={currentUser}
          settings={settings}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'money' && showOfficeTab && (
        <FileMoneyTab
          file={file}
          client={client}
          settings={settings}
          transactions={transactions}
          addenda={addenda}
          balance={balance}
          canSeeFinance={canSeeFinance}
          currentUser={currentUser}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'docs' && (
        <FileDocsTab
          file={file}
          documents={documents}
          currentUser={currentUser}
          onRefresh={onRefresh}
        />
      )}

      {activeTab === 'fund' && showFundTab && (
        <ProjectFundTab
          file={file}
          tasks={tasks}
          settings={settings}
          currentUser={currentUser}
          onRefresh={onRefresh}
        />
      )}

      {/* Close File Dialog with Blockers */}
      <Dialog
        isOpen={isCloseDialogOpen}
        onClose={() => setIsCloseDialogOpen(false)}
        title={t.fileDetail.closeBlockersTitle}
        description={t.fileDetail.closeConfirmMsg}
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsCloseDialogOpen(false)}>
              {t.common.cancel}
            </Button>
            {closeBlockers.length > 0 && (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setIsCloseDialogOpen(false);
                  setIsCancelDialogOpen(true);
                }}
              >
                {t.fileDetail.cancelFileAction}
              </Button>
            )}
            <Button
              variant="primary"
              size="sm"
              loading={isClosingFile}
              disabled={closeBlockers.length > 0}
              onClick={handleCloseFileConfirm}
            >
              {t.fileDetail.closeConfirmBtn}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {closeBlockers.length > 0 ? (
            <div className="p-3.5 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] space-y-2">
              <p className="font-bold">{t.fileDetail.closeBlockersDesc}</p>
              <ul className="list-disc ps-5 space-y-1">
                {closeBlockers.map((reason, idx) => (
                  <li key={idx}>{reason}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-[var(--ink)] leading-relaxed">
              {t.fileDetail.closeConfirmMsg}
            </p>
          )}
        </div>
      </Dialog>

      {/* Cancel / Archive Without Execution Modal */}
      <Dialog
        isOpen={isCancelDialogOpen}
        onClose={() => setIsCancelDialogOpen(false)}
        title={t.fileDetail.cancelModalTitle}
        description={t.fileDetail.cancelModalDesc}
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsCancelDialogOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="cancel-file-form"
              variant="danger"
              size="sm"
              loading={isCancellingFile}
            >
              {t.fileDetail.cancelConfirmBtn}
            </Button>
          </>
        }
      >
        <form id="cancel-file-form" onSubmit={handleCancelFileConfirm} className="space-y-4">
          {cancelError && (
            <div className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)]">
              {cancelError}
            </div>
          )}

          <Field label={t.fileDetail.cancelReasonLabel} htmlFor="cancel-reason" required>
            <Select
              id="cancel-reason"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value as CloseReason)}
            >
              <option value="quote_rejected">{t.closeReasons.quote_rejected}</option>
              <option value="client_no_response">{t.closeReasons.client_no_response}</option>
              <option value="project_stopped">{t.closeReasons.project_stopped}</option>
              <option value="duplicate_or_error">{t.closeReasons.duplicate_or_error}</option>
              <option value="other">{t.closeReasons.other}</option>
            </Select>
          </Field>

          <Field label={t.fileDetail.cancelNoteLabel} htmlFor="cancel-note">
            <Textarea
              id="cancel-note"
              rows={2}
              value={cancelNote}
              onChange={(e) => setCancelNote(e.target.value)}
              placeholder={t.fileDetail.cancelNotePlaceholder}
            />
          </Field>

          {balance.overpaidAmount > 0 && (
            <p className="p-3 rounded-lg border border-[var(--info-line)] bg-[var(--info-bg)] text-xs text-[var(--info)] leading-relaxed">
              {lang === 'fr'
                ? `Le cabinet doit ${formatMoney(balance.overpaidAmount, true, 'fr')} au client. L’annulation n’efface pas cette dette : le remboursement reste possible après.`
                : `المكتب مدين للزبون بـ ${formatMoney(balance.overpaidAmount, true, 'ar')}. الإلغاء لا يُسقط هذا الدين، ويمكن إرجاعه بعده.`}
            </p>
          )}

          {balance.totalPaid > 0 && balance.remainingBalance > 0 && (
            <label className="flex items-start gap-2.5 p-3 rounded-lg border border-[var(--warn-line)] bg-[var(--warn-bg)] text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={settleFeeToPaid}
                onChange={(e) => setSettleFeeToPaid(e.target.checked)}
                className="w-4 h-4 mt-0.5 accent-[var(--brand)]"
              />
              <span className="text-[var(--ink)] leading-relaxed">
                <strong>
                  {t.fileDetail.cancelSettleCheckbox.replace('{paid}', formatMoney(balance.totalPaid, true, lang))}
                </strong>
                <span className="block text-[var(--mute)] mt-0.5">
                  {t.fileDetail.cancelSettleHint} ({t.fileDetail.moneyRemainingLabel}: {formatMoney(balance.remainingBalance, true, lang)})
                </span>
              </span>
            </label>
          )}
        </form>
      </Dialog>

      {/* Permanent Delete Modal (Manager ONLY) */}
      <Dialog
        isOpen={isDeleteDialogOpen}
        onClose={() => setIsDeleteDialogOpen(false)}
        title={t.fileDetail.deleteModalTitle}
        description={t.fileDetail.deleteModalDesc}
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setIsDeleteDialogOpen(false)}>
              {t.common.cancel}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={isDeletingFile}
              onClick={handleDeleteFileConfirm}
            >
              {t.fileDetail.deleteConfirmBtn}
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs">
          {deleteError && (
            <div className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] font-semibold text-[var(--bad)]">
              {deleteError}
            </div>
          )}
          <p className="text-[var(--ink)] leading-relaxed">
            {t.fileDetail.deleteModalWarning} (<strong>{file.title}</strong>)
          </p>
        </div>
      </Dialog>

      <ConfirmDialog
        isOpen={isAcceptQuoteDialogOpen}
        title={t.fileDetail.quoteAcceptConfirmTitle}
        message={t.fileDetail.quoteAcceptConfirmMsg}
        confirmText={t.fileDetail.quoteAcceptBtn}
        cancelText={t.common.cancel}
        variant="primary"
        loading={isAcceptingQuote}
        onConfirm={handleAcceptQuote}
        onClose={() => setIsAcceptQuoteDialogOpen(false)}
      />

      <ConfirmDialog
        isOpen={isReopenDialogOpen}
        title={t.fileDetail.reopenFileAction}
        message={t.fileDetail.reopenFileAction}
        confirmText={t.fileDetail.reopenFileAction}
        cancelText={t.common.cancel}
        variant="primary"
        loading={isReopeningFile}
        onConfirm={handleReopenFileConfirm}
        onClose={() => setIsReopenDialogOpen(false)}
      />
    </div>
  );
};
