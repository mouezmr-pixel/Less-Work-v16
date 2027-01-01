import React, { useState, useMemo } from 'react';
import { Plus, MagnifyingGlass, CheckCircle, CaretLeft, WarningCircle, WhatsappLogo, CalendarCheck } from '@phosphor-icons/react';
import { User, Settings } from '../types/index.ts';
import { getAlgeriaTodayIso } from '../utils/money.ts';
import { buildPaymentWhatsAppUrl } from '../utils/paymentReminders.ts';
import { getSettlementLabel, isOfficeAccountEnabled, isUnagreedQuote } from '../utils/rules.ts';
import { api } from '../services/api.ts';
import { useToast } from './ui/Toast.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { PageHead } from './ui/PageHead.tsx';
import { StatStrip } from './ui/StatStrip.tsx';
import { Panel, PanelHeader, PanelTitle, PanelContent, PanelFooter } from './ui/Panel.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './ui/Table.tsx';
import { Tag } from './ui/Tag.tsx';
import { StatusBadge } from './ui/Badge.tsx';
import { Button } from './ui/Button.tsx';
import { Input } from './ui/Field.tsx';
import { navigate } from '../router.tsx';
import { EmptyState } from './ui/EmptyState.tsx';
import { PageSkeleton } from './ui/Skeleton.tsx';
import { Num, Money, DateText, CodeText } from './ui/Format.tsx';

interface DashboardViewProps {
  overview: {
    activeFilesCount: number;
    lateFilesCount: number;
    blockedTasksCount: number;
    leadsCount: number;
    totalDueMinor: number | null;
    totalPaidMinor: number | null;
    refundsDueMinor: number | null;
    lateFiles: any[];
    blockedTasks: any[];
    paymentDueAlerts?: {
      fileId: string;
      fileCode: string;
      title: string;
      clientId: string;
      clientName?: string;
      clientPhone?: string;
      remainingBalance: number;
      paymentDueDate: string;
      paymentDueNote?: string;
      lastPaymentReminderAt?: string | null;
      dueStatus: 'upcoming_3d' | 'due_today' | 'overdue';
      daysUntil: number;
      dueLabel: string;
    }[];
  } | null;
  files?: any[];
  currentUser: User | null;
  settings?: Settings | null;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpenFileDetail: (fileId: string) => void;
  onOpenFileMoney?: (fileId: string) => void;
  onOpenNewFile: () => void;
  onNavigateTab: (tab: string) => void;
}

type FilterKey = 'attention' | 'all' | 'late' | 'blocked' | 'due' | 'in_progress';

export const DashboardView: React.FC<DashboardViewProps> = ({
  overview,
  files = [],
  currentUser,
  settings,
  isLoading = false,
  error = null,
  onRetry,
  onOpenFileDetail,
  onOpenFileMoney,
  onOpenNewFile,
  onNavigateTab,
}) => {
  const toast = useToast();
  const { t, lang, dir } = useLanguage();
  const isFR = typeof document !== 'undefined' && document.documentElement.lang.startsWith('fr');
  const canSeeFinance = currentUser?.role === 'manager' || currentUser?.role === 'finance';
  const canCreateFile = currentUser?.role !== 'viewer';
  const isWorkshopLead = currentUser?.role === 'workshop_lead';
  const [searchQuery, setSearchQuery] = useState('');
  const [activeFilter, setActiveFilter] = useState<FilterKey>('attention');

  const attentionFiles = useMemo(() => {
    const today = getAlgeriaTodayIso();
    const blockedFileIds = new Set((overview?.blockedTasks || []).map((task) => task.fileId));

    if (files && files.length > 0) {
      return files
        .filter((f) => f.status !== 'closed' && f.status !== 'disputed')
        .map((f) => {
          const isLate = Boolean(f.dueDate && f.dueDate < today && f.status !== 'delivered');
          const hasBlockedTask = blockedFileIds.has(f.id);
          // Same definition as the total due above the list
          const hasRemaining =
            isOfficeAccountEnabled(f) &&
            (f.balance?.remainingBalance ?? 0) > 0 &&
            !isUnagreedQuote(f, f.balance?.totalPaid);
          return {
            ...f,
            isLate,
            hasBlockedTask,
            hasRemaining,
            refundDue: Number(f.balance?.overpaidAmount ?? 0),
            nextStepText:
              f.nextStep ||
              (isLate
                ? t.dashboard.fallbackNextStepLate
                : hasBlockedTask
                ? t.dashboard.fallbackNextStepBlocked
                : t.dashboard.fallbackNextStepDocs),
          };
        });
    }

    return (overview?.lateFiles || [])
      .filter((f) => f.status !== 'closed' && f.status !== 'disputed')
      .map((f) => ({
        ...f,
        isLate: true,
        hasBlockedTask: false,
        hasRemaining: true,
        refundDue: 0,
        balance: { remainingBalance: 0 },
        nextStepText: f.nextStep || t.dashboard.fallbackNextStepLate,
      }));
  }, [files, overview, t]);

  const inProgressCount = useMemo(
    () => attentionFiles.filter((f) => f.status === 'in_progress').length,
    [attentionFiles]
  );

  const workshopActiveCount = useMemo(
    () => attentionFiles.filter((f) => f.kind === 'workshop').length,
    [attentionFiles]
  );

  const urgentAttentionCount = useMemo(
    () =>
      attentionFiles.filter(
        (f) =>
          f.status !== 'delivered' &&
          (f.isLate || f.hasBlockedTask || f.status === 'blocked' || f.hasRemaining || f.refundDue > 0)
      ).length,
    [attentionFiles]
  );

  const filteredFiles = useMemo(() => {
    let result = attentionFiles;
    if (activeFilter === 'attention') {
      result = result.filter(
        (f) =>
          f.status !== 'delivered' &&
          (f.isLate || f.hasBlockedTask || f.status === 'blocked' || f.hasRemaining || f.refundDue > 0)
      );
    } else if (activeFilter === 'late') result = result.filter((f) => f.isLate);
    else if (activeFilter === 'blocked') result = result.filter((f) => f.hasBlockedTask || f.status === 'blocked');
    else if (activeFilter === 'due') result = result.filter((f) => f.hasRemaining);
    else if (activeFilter === 'in_progress') result = result.filter((f) => f.status === 'in_progress');

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (f) =>
          f.code?.toLowerCase().includes(q) ||
          f.title?.toLowerCase().includes(q) ||
          f.clientName?.toLowerCase().includes(q) ||
          f.nextStepText?.toLowerCase().includes(q)
      );
    }
    return result;
  }, [attentionFiles, activeFilter, searchQuery]);

  const filterChips = [
    {
      id: 'attention',
      label: lang === 'fr' ? 'À suivre aujourd’hui' : 'تتطلب المتابعة',
      count: urgentAttentionCount,
      show: true,
    },
    { id: 'all', label: t.dashboard.filterAll, count: attentionFiles.length, show: true },
    { id: 'late', label: t.dashboard.filterLate, count: overview?.lateFilesCount, show: true },
  ].filter((c) => c.show);

  const fourthStat = canSeeFinance
    ? {
        label: t.dashboard.statDueAmount,
        value: <Money amount={overview?.totalDueMinor ?? 0} />,
        prominent: true,
        subtext: t.dashboard.statDueAmountSub,
      }
    : isWorkshopLead
    ? {
        label: t.dashboard.statActiveWorkshops,
        value: <Num value={workshopActiveCount} />,
        prominent: true,
        subtext: t.dashboard.statActiveWorkshopsSub,
      }
    : {
        label: t.dashboard.statInProgress,
        value: <Num value={inProgressCount} />,
        prominent: true,
        subtext: t.dashboard.statInProgressSub,
      };

  const getLocalizedDueLabel = (
    alertItem: NonNullable<NonNullable<DashboardViewProps['overview']>['paymentDueAlerts']>[number]
  ) => {
    if (lang === 'ar' && alertItem.dueLabel) return alertItem.dueLabel;
    if (alertItem.dueStatus === 'overdue') return t.dashboard.dueStatusOverdue;
    if (alertItem.dueStatus === 'due_today') return t.dashboard.dueStatusToday;
    return t.dashboard.dueStatusUpcoming;
  };

  if (isLoading && !overview && files.length === 0) {
    return <PageSkeleton rows={4} />;
  }

  return (
    <div className="app-today space-y-6" dir={dir}>
      <PageHead
        title={t.dashboard.title}
        meta={t.dashboard.meta}
        action={
          canCreateFile ? (
            <Button
              variant="primary"
              onClick={onOpenNewFile}
              icon={<Plus className="w-4 h-4" weight="regular" />}
            >
              {t.dashboard.newFile}
            </Button>
          ) : undefined
        }
      />

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <WarningCircle className="w-4 h-4 shrink-0" weight="fill" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              {t.common.retry}
            </Button>
          )}
        </div>
      )}


      {canSeeFinance && (overview?.refundsDueMinor ?? 0) > 0 && (
        <button
          type="button"
          onClick={() => onNavigateTab('treasury')}
          className="w-full p-3.5 rounded-xl bg-[var(--info-bg)] border border-[var(--info-line)] text-xs font-semibold text-[var(--info)] flex flex-wrap items-center justify-between gap-3 text-start cursor-pointer"
        >
          <span>
            {lang === 'fr' ? 'Remboursements dus aux clients :' : 'مبالغ مستحقة للزبائن لم تُرجع:'}{' '}
            <Money amount={overview?.refundsDueMinor ?? 0} />
          </span>
          <CaretLeft className="w-4 h-4 shrink-0 ltr:rotate-180" weight="regular" aria-hidden="true" />
        </button>
      )}

      {canSeeFinance && overview?.paymentDueAlerts && (() => {
        const visibleDueAlerts = overview.paymentDueAlerts.filter((alertItem) => {
          const matchedFile = files.find((f) => f.id === alertItem.fileId);
          return matchedFile ? isOfficeAccountEnabled(matchedFile) : true;
        });
        if (visibleDueAlerts.length === 0) return null;
        return (
          <Panel>
            <PanelHeader>
              <div className="flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-[var(--brand-text)] shrink-0" weight="regular" aria-hidden="true" />
                <PanelTitle>{t.dashboard.dueAlertsTitle}</PanelTitle>
              </div>
              <Tag variant="warn">
                <Num value={visibleDueAlerts.length} /> {t.dashboard.dueAlertsCount}
              </Tag>
            </PanelHeader>
            <PanelContent className="p-0 divide-y divide-[var(--line)]">
              {visibleDueAlerts.map((alertItem) => {
                const waUrl = buildPaymentWhatsAppUrl({
                  phone: alertItem.clientPhone,
                  clientName: alertItem.clientName,
                  projectTitle: alertItem.title,
                  fileCode: alertItem.fileCode,
                  remainingAmount: alertItem.remainingBalance,
                  dueDate: alertItem.paymentDueDate,
                  dueStatus: alertItem.dueStatus,
                  officeName: settings?.officeName,
                  lang,
                });
                return (
                  <div
                    key={alertItem.fileId}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--surface-subtle)]/60 transition-colors"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)]">
                          <CodeText value={alertItem.fileCode} />
                        </span>
                        <Tag variant={alertItem.dueStatus === 'overdue' ? 'bad' : 'warn'}>
                          {getLocalizedDueLabel(alertItem)}
                        </Tag>
                        <span className="text-xs text-[var(--mute)]">
                          {t.dashboard.dueDatePrefix} <DateText value={alertItem.paymentDueDate} />
                        </span>
                      </div>
                      <p className="text-sm font-bold text-[var(--ink)] truncate">{alertItem.title}</p>
                      <p className="text-xs text-[var(--mute)]">
                        {t.dashboard.clientPrefix} <strong className="text-[var(--ink)]">{alertItem.clientName || '—'}</strong> ·{' '}
                        {t.dashboard.remainingPrefix}{' '}
                        <strong className="font-mono tabular-nums text-[var(--brand-text)]">
                          <Money amount={alertItem.remainingBalance} />
                        </strong>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {waUrl && (
                        <Button
                          type="button"
                          size="sm"
                          variant="primary"
                          icon={<WhatsappLogo className="w-4 h-4" weight="fill" />}
                          onClick={async () => {
                            window.open(waUrl, '_blank', 'noopener,noreferrer');
                            try {
                              await api.logPaymentReminder(alertItem.fileId);
                              toast.info(t.dashboard.whatsAppOpenedToast);
                              onRetry?.();
                            } catch {}
                          }}
                        >
                          {t.dashboard.sendWhatsAppReminder}
                        </Button>
                      )}
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          onOpenFileMoney
                            ? onOpenFileMoney(alertItem.fileId)
                            : onOpenFileDetail(alertItem.fileId)
                        }
                      >
                        {t.dashboard.officeAccountBtn}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </PanelContent>
          </Panel>
        );
      })()}

      {canCreateFile && overview && overview.activeFilesCount === 0 && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 space-y-2">
          <h2 className="font-bold text-[var(--ink)]">{isFR ? 'Pour commencer' : 'ابدأ من هنا'}</h2>
          <div className="flex flex-wrap gap-2">
            {currentUser?.role === 'manager' && (
              <Button variant="secondary" onClick={() => navigate('/settings')}>{isFR ? '1. Vérifier les tarifs' : '1. راجع الأسعار'}</Button>
            )}
            <Button variant="secondary" onClick={() => navigate('/clients')}>{isFR ? '2. Ajouter un client' : '2. أضف زبوناً'}</Button>
            <Button onClick={onOpenNewFile}>{isFR ? '3. Créer un dossier' : '3. افتح أول ملف'}</Button>
          </div>
        </div>
      )}

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none" role="group" aria-label={t.dashboard.filterGroupAria}>
          {filterChips.map((chip) => {
            const isSelected = activeFilter === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setActiveFilter(chip.id as FilterKey)}
                className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-2 whitespace-nowrap transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] border cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
                    : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <span>{chip.label}</span>
                {typeof chip.count === 'number' && chip.count > 0 && (
                  <span className="text-xs px-1.5 py-0.5 rounded-md bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] tabular-nums">
                    <Num value={chip.count} />
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-72">
          <Input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={t.dashboard.searchPlaceholder}
            aria-label={t.dashboard.searchAria}
            className="ps-9 min-h-[38px]"
          />
          <MagnifyingGlass className="w-4 h-4 text-[var(--mute)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" weight="regular" />
        </div>
      </div>

      <Panel>
        <PanelHeader>
          <PanelTitle>{t.dashboard.tableTitle}</PanelTitle>
          <span className="text-xs font-medium text-[var(--mute)]">
            {t.dashboard.countPrefix} <Num value={filteredFiles.length} />
          </span>
        </PanelHeader>

        <PanelContent className="p-0">
          {filteredFiles.length > 0 ? (
            <>
              {/* Mobile card layout */}
              <div className="md:hidden divide-y divide-[var(--line)]">
                {filteredFiles.map((file) => (
                  <button
                    key={file.id}
                    type="button"
                    onClick={() => onOpenFileDetail(file.id)}
                    className="w-full text-start p-4 hover:bg-[var(--surface-subtle)]/70 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer space-y-2.5 block"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--ink)]">
                            <CodeText value={file.code} />
                          </span>
                          <StatusBadge status={file.isLate ? 'late' : file.status} />
                        </div>
                        <p className="text-sm font-bold text-[var(--ink)] truncate pt-1">
                          {file.title}
                        </p>
                        {file.clientName && (
                          <p className="text-xs text-[var(--mute)]">{file.clientName}</p>
                        )}
                      </div>
                      <CaretLeft className="w-4 h-4 text-[var(--mute)] shrink-0 mt-1 ltr:rotate-180" weight="regular" />
                    </div>

                    <div className="text-xs text-[var(--ink)] bg-[var(--surface-subtle)] px-3 py-2 rounded-lg border border-[var(--line)]">
                      <span className="text-[var(--mute)]">{t.dashboard.nextStepLabel} </span>
                      <span className="font-semibold">{file.nextStepText}</span>
                    </div>

                    <div className="flex items-center justify-between text-xs text-[var(--mute)] pt-0.5">
                      <span className={file.isLate ? 'text-[var(--bad)] font-semibold' : ''}>
                        {t.dashboard.dueLabel} <DateText value={file.dueDate} />
                      </span>
                      {canSeeFinance && file.balance?.remainingBalance !== undefined && (
                        file.refundDue > 0 ? (
                          <span className="font-semibold text-[var(--info)]">
                            {getSettlementLabel('refund_due', lang)}: <Money amount={file.refundDue} />
                          </span>
                        ) : (
                          <span className="font-semibold text-[var(--ink)]">
                            {t.dashboard.remainingPrefix} <Money amount={file.balance.remainingBalance} />
                          </span>
                        )
                      )}
                    </div>
                  </button>
                ))}
              </div>

              {/* Desktop table layout */}
              <div className="hidden md:block">
                <Table className="border-0 rounded-none">
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.dashboard.colCode}</TableHead>
                      <TableHead>{t.dashboard.colProjectClient}</TableHead>
                      <TableHead>{t.dashboard.colNextStep}</TableHead>
                      <TableHead>{t.dashboard.colDue}</TableHead>
                      <TableHead>{t.dashboard.colStatus}</TableHead>
                      {canSeeFinance && <TableHead align="end">{t.dashboard.colRemaining}</TableHead>}
                      <TableHead align="center">{t.dashboard.colAction}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredFiles.map((file) => (
                      <TableRow
                        key={file.id}
                        onClick={() => onOpenFileDetail(file.id)}
                        className="cursor-pointer"
                      >
                        <TableCell className="whitespace-nowrap">
                          <span className="px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold whitespace-nowrap inline-block">
                            <CodeText value={file.code} />
                          </span>
                        </TableCell>
                        <TableCell className="min-w-[140px]">
                          <div className="flex flex-col">
                            <span className="font-semibold text-sm text-[var(--ink)]">{file.title}</span>
                            {file.clientName && (
                              <span className="text-xs text-[var(--mute)]">{file.clientName}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="min-w-[130px]">
                          <span className="text-xs font-medium text-[var(--ink)]">
                            {file.nextStepText}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <span className={file.isLate ? 'text-[var(--bad)] font-semibold' : 'text-[var(--mute)]'}>
                            <DateText value={file.dueDate} />
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <StatusBadge status={file.isLate ? 'late' : file.status} />
                        </TableCell>
                        {canSeeFinance && (
                          <TableCell numeric className="font-semibold whitespace-nowrap">
                            {file.refundDue > 0 ? (
                              <span className="text-[var(--info)]">
                                <span className="block text-xs">{getSettlementLabel('refund_due', lang)}</span>
                                <Money amount={file.refundDue} />
                              </span>
                            ) : file.balance?.remainingBalance !== undefined ? (
                              <Money amount={file.balance.remainingBalance} />
                            ) : (
                              '—'
                            )}
                          </TableCell>
                        )}
                        <TableCell align="center" className="whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenFileDetail(file.id);
                            }}
                            icon={<CaretLeft className="w-3.5 h-3.5 ltr:rotate-180" weight="regular" />}
                          >
                            {t.common.view}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          ) : (
            <div className="p-6 sm:p-8">
              <EmptyState
                icon={<CheckCircle className="w-6 h-6 text-[var(--ok)]" weight="regular" />}
                title={t.dashboard.emptyTitle}
                description={
                  searchQuery
                    ? t.dashboard.emptyFilteredDesc
                    : activeFilter === 'attention'
                    ? lang === 'fr'
                      ? 'Aucun dossier urgent à traiter aujourd’hui.'
                      : 'لا توجد ملفات تتطلب تدخلاً عاجلاً اليوم.'
                    : activeFilter !== 'all'
                    ? t.dashboard.emptyFilteredDesc
                    : t.dashboard.emptyCleanDesc
                }
                action={
                  searchQuery || activeFilter !== 'all' ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setSearchQuery('');
                        setActiveFilter('all');
                      }}
                    >
                      {activeFilter === 'attention' && !searchQuery
                        ? lang === 'fr'
                          ? 'Afficher tout'
                          : 'عرض الكل'
                        : t.dashboard.resetFilters}
                    </Button>
                  ) : undefined
                }
              />
            </div>
          )}
        </PanelContent>
        {canSeeFinance && (
          <PanelFooter>
            <span className="text-xs text-[var(--mute)]">
              {t.dashboard.financeFooterNote}
            </span>
          </PanelFooter>
        )}
      </Panel>
      <div className="app-stats">
      <StatStrip
        stats={[
          {
            label: t.dashboard.statActiveFiles,
            value: <Num value={overview?.activeFilesCount ?? 0} />,
            subtext: t.dashboard.statActiveFilesSub,
          },
          {
            label: t.dashboard.statLateFiles,
            value: <Num value={overview?.lateFilesCount ?? 0} />,
            tag: (
              <Tag variant={overview?.lateFilesCount ? 'bad' : 'ok'}>
                {overview?.lateFilesCount ? t.dashboard.statLateTag : t.dashboard.statOnTrackTag}
              </Tag>
            ),
          },
          {
            label: t.dashboard.statBlocked,
            value: <Num value={overview?.blockedTasksCount ?? 0} />,
            tag: (
              <Tag variant={overview?.blockedTasksCount ? 'warn' : 'ok'}>
                {overview?.blockedTasksCount ? t.dashboard.statBlockedTag : t.dashboard.statUnblockedTag}
              </Tag>
            ),
          },
          fourthStat,
        ]}
      />
      </div>
    </div>
  );
};
