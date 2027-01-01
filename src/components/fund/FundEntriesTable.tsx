import React, { useState } from 'react';
import { Image as ImageIcon, ArrowUUpLeft, PencilSimple, Eye, EyeSlash, Printer, HandCoins } from '@phosphor-icons/react';
import { FundEntry, FundChapter, Worker } from '../../types/index.ts';
import { getLocalizedWorkerTradeLabel } from '../../utils/fund.ts';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Money, DateText, CodeText, RecordedOn } from '../ui/Format.tsx';
import { ActionMenu } from '../ui/ActionMenu.tsx';
import { FundReversalModal } from './FundReversalModal.tsx';
import { FundEntryCorrectionModal, FundEntryCorrectionPayload } from './FundEntryCorrectionModal.tsx';
import { ReceiptPhotoModal } from './ReceiptPhotoModal.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { formatTemplate } from '../../i18n/types.ts';

interface FundEntriesTableProps {
  entries: FundEntry[];
  workers: Worker[];
  chapters?: FundChapter[];
  canReverse: boolean;
  canSpend?: boolean;
  lockedSection?: 'deposits' | 'office_withdrawals' | null;
  entryDebtStatus?: Record<string, { agreedTotalAmount: number; paidOnCommitment: number; remainingOnCommitment: number }>;
  onPrintReceipt?: (entryId: string) => void;
  onSettleDebt?: (entry: FundEntry, remainingAmount: number) => void;
  onReverse: (entryId: string, reason: string) => Promise<void>;
  onCorrect?: (entryId: string, payload: FundEntryCorrectionPayload) => Promise<void>;
}

export const FundEntriesTable: React.FC<FundEntriesTableProps> = ({
  entries,
  workers,
  chapters,
  canReverse,
  canSpend = false,
  lockedSection = null,
  entryDebtStatus = {},
  onPrintReceipt,
  onSettleDebt,
  onReverse,
  onCorrect,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';

  const SECTION_TITLES: Record<string, string> = {
    deposits: t.fund.filterDeposits,
    owner_refunds: isFr ? 'Remboursements client' : 'إرجاع فائض للمالك',
    office_withdrawals: isFr ? 'Prélèvements bureau' : 'اقتطاعات المكتب',
    works: isFr ? 'Travaux forfaitaires' : 'أشغال جزافية',
    materials: t.fund.expenseMaterials,
    labor: t.fund.expenseLabor,
    other: isFr ? 'Autres dépenses' : 'مصاريف أخرى',
  };
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [reversalTarget, setReversalTarget] = useState<FundEntry | null>(null);
  const [correctTarget, setCorrectTarget] = useState<FundEntry | null>(null);
  const [showVoided, setShowVoided] = useState(false);
  const [activeSectionFilter, setActiveSectionFilter] = useState<string>('all');

  const workersMap = new Map<string, Worker>();
  workers.forEach((w) => workersMap.set(w.id, w));

  const reversedTargetIds = new Set<string>();
  entries.forEach((e) => {
    if (e.type === 'reversal' && e.reversalOfId) {
      reversedTargetIds.add(e.reversalOfId);
    }
  });

  const isVoidedEntry = (e: FundEntry) =>
    e.type === 'reversal' || reversedTargetIds.has(e.id) || Boolean(e.isVoidedPair);
  const voidedCount = entries.filter(isVoidedEntry).length;

  const sections = ['deposits', 'owner_refunds', 'office_withdrawals', 'works', 'materials', 'labor', 'other'];

  const getAllSectionEntries = (sec: string) => {
    if (sec === 'deposits') {
      return entries.filter((e) => e.type === 'deposit');
    }
    if (sec === 'owner_refunds') {
      return entries.filter((e) => e.type === 'owner_refund');
    }
    if (sec === 'office_withdrawals') {
      return entries.filter((e) => e.type === 'office_withdrawal');
    }
    return entries.filter(
      (e) => (e.type === 'expense' || e.type === 'refund') && (e.category || 'other') === sec
    );
  };

  const getSectionEntries = (sec: string) => {
    const base = getAllSectionEntries(sec);
    return showVoided ? base : base.filter((e) => !isVoidedEntry(e));
  };

  const getSectionSubtotal = (sec: string) => {
    const secEntries = getAllSectionEntries(sec);
    return secEntries.reduce((sum, e) => {
      if (reversedTargetIds.has(e.id) || e.type === 'reversal') return sum;
      if (e.type === 'refund') return sum - e.amountMinor;
      return sum + e.amountMinor;
    }, 0);
  };

  const visibleSections = lockedSection
    ? lockedSection === 'deposits'
      ? entries.some((e) => e.type === 'owner_refund')
        ? ['deposits', 'owner_refunds']
        : ['deposits']
      : [lockedSection]
    : activeSectionFilter === 'all'
    ? sections
    : sections.filter((s) => s === activeSectionFilter);

  const renderEntryTag = (e: FundEntry) => {
    if (e.type === 'deposit') return <Tag variant="info">{t.fund.typeDeposit}</Tag>;
    if (e.type === 'owner_refund') {
      return <Tag variant="warn">{isFr ? 'Remboursement client' : 'إرجاع فائض للمالك'}</Tag>;
    }
    if (e.type === 'office_withdrawal') {
      return <Tag variant="warn">{isFr ? 'Prélèvement bureau' : 'اقتطاع أتعاب المكتب'}</Tag>;
    }
    if (e.type === 'refund') return <Tag variant="ok">{t.fund.typeRefund}</Tag>;
    if (e.type === 'reversal') return <Tag variant="bad">{t.fund.typeReversal}</Tag>;
    return (
      <Tag variant="neutral">
        {e.category === 'labor'
          ? t.fund.expenseLabor
          : e.category === 'materials'
          ? t.fund.expenseMaterials
          : e.category === 'works'
          ? isFr ? 'Travaux forfaitaires' : 'أشغال جزافية'
          : t.fund.typeExpense}
      </Tag>
    );
  };

  return (
    <div className="space-y-4 text-start" dir={dir}>
      {/* Section Filter Tabs + Hide/Show Voided Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {!lockedSection ? (
          <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[var(--surface)] border border-[var(--line)] rounded-lg">
            <button
              type="button"
              onClick={() => setActiveSectionFilter('all')}
              className={`min-h-[34px] px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
                activeSectionFilter === 'all'
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              {t.fund.filterAll} (
              <span className="font-mono tabular-nums">
                {showVoided ? entries.length : entries.filter((e) => !isVoidedEntry(e)).length}
              </span>
              )
            </button>
            {sections.map((sec) => {
              const count = getSectionEntries(sec).length;
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => setActiveSectionFilter(sec)}
                  className={`min-h-[34px] px-3 py-1.5 rounded-md text-xs font-semibold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer flex items-center gap-1.5 ${
                    activeSectionFilter === sec
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : 'text-[var(--mute)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span>{SECTION_TITLES[sec]}</span>
                  <span className="text-xs opacity-80 font-mono tabular-nums">({count})</span>
                </button>
              );
            })}
          </div>
        ) : (
          <div />
        )}

        {voidedCount > 0 && (
          <button
            type="button"
            onClick={() => setShowVoided((v) => !v)}
            className="min-h-[34px] px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-xs font-semibold text-[var(--mute)] hover:text-[var(--ink)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
          >
            {showVoided ? <EyeSlash className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            <span>
              {showVoided
                ? t.fileDetail.hideVoidedEntriesToggle
                : formatTemplate(t.fileDetail.showVoidedEntriesToggle, { count: voidedCount })}
            </span>
          </button>
        )}
      </div>

      {/* Sections Table & Mobile Cards View */}
      {visibleSections.map((sec) => {
        const secEntries = getSectionEntries(sec);
        const subtotal = getSectionSubtotal(sec);

        return (
          <div
            key={sec}
            className="bg-[var(--surface)] border border-[var(--line)] rounded-xl overflow-hidden shadow-xs"
          >
            <div className="px-4 py-3 bg-[var(--surface-subtle)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                  {SECTION_TITLES[sec]}
                </h3>
                <span className="text-xs text-[var(--mute)] font-medium">
                  (<span className="font-mono tabular-nums">{secEntries.length}</span>{' '}
                  {isFr ? 'écritures' : 'حركة'})
                </span>
              </div>
              <div className="text-xs font-bold flex items-center gap-1.5">
                <span className="text-[var(--mute)]">
                  {isFr ? 'Total net section :' : 'المجموع الصافي للقسم:'}
                </span>
                <span
                  className={`font-bold font-mono tabular-nums ${
                    sec === 'deposits' ? 'text-[var(--brand-text)]' : 'text-[var(--ink)]'
                  }`}
                >
                  <Money amount={subtotal} />
                </span>
              </div>
            </div>

            {/* Mobile card list */}
            <div className="divide-y divide-[var(--line)] md:hidden">
              {secEntries.map((e) => {
                const isReversal = e.type === 'reversal';
                const isReversed = reversedTargetIds.has(e.id);
                const isRefund = e.type === 'refund';
                const worker = e.workerId ? workersMap.get(e.workerId) : undefined;

                return (
                  <div
                    key={e.id}
                    className={`p-3.5 space-y-2 ${
                      isReversal ? 'bg-[var(--bad-bg)]' : ''
                    } ${isReversed ? 'opacity-55 line-through' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        {renderEntryTag(e)}
                        {e.voucherNo && (
                          <span className="text-xs font-mono text-[var(--mute)]">
                            {t.fund.colVoucher}: <CodeText value={e.voucherNo} />
                          </span>
                        )}
                      </div>
                      <span className="font-mono tabular-nums font-bold text-sm text-[var(--ink)]">
                        {isRefund ? (
                          <span className="text-[var(--ok)]">
                            − <Money amount={e.amountMinor} />
                          </span>
                        ) : isReversal ? (
                          <span className="text-[var(--bad)]">
                            − <Money amount={e.amountMinor} />
                          </span>
                        ) : (
                          <Money amount={e.amountMinor} />
                        )}
                      </span>
                    </div>

                    <p className="text-xs font-medium text-[var(--ink)]">{e.description}</p>
                    {worker && (
                      <p className="text-xs text-[var(--brand-text)] font-semibold">
                        {worker.partyType === 'store'
                          ? isFr
                            ? 'Magasin :'
                            : 'المحل:'
                          : isFr
                          ? 'Intervenant :'
                          : 'الحرفي:'}{' '}
                        {worker.name} ({getLocalizedWorkerTradeLabel(worker.trade, lang, worker.customSpecialty)})
                      </p>
                    )}
                    {!isReversal && !isReversed && entryDebtStatus[e.id] && entryDebtStatus[e.id].remainingOnCommitment > 0 && (
                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <Tag variant="warn">
                          {isFr ? 'Reste dû :' : 'متبقي له:'}{' '}
                          <Money amount={entryDebtStatus[e.id].remainingOnCommitment} />
                        </Tag>
                        {canSpend && onSettleDebt && (
                          <button
                            type="button"
                            onClick={() => onSettleDebt(e, entryDebtStatus[e.id].remainingOnCommitment)}
                            className="px-2 py-0.5 rounded bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] text-xs font-bold hover:underline cursor-pointer"
                          >
                            {isFr ? 'Régler un solde' : 'تسديد دفعة من المتبقي'}
                          </button>
                        )}
                      </div>
                    )}
                    {e.reversalReason && (
                      <p className="text-xs text-[var(--bad)]">
                        {t.fund.reversalReasonLabel}: {e.reversalReason}
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mute)] pt-1">
                      <span>
                        <DateText value={e.date} /> · {e.createdBy}<RecordedOn entry={e} />
                      </span>
                      <div className="flex items-center gap-3">
                        {!isReversal && !isReversed && (e.type === 'deposit' || e.type === 'owner_refund') && onPrintReceipt && (
                          <button
                            type="button"
                            onClick={() => onPrintReceipt(e.id)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                            <span>
                              {e.type === 'owner_refund'
                                ? isFr
                                  ? 'Reçu remboursement'
                                  : 'وصل إرجاع فائض للمالك'
                                : isFr
                                ? 'Reçu versement'
                                : 'وصل استلام'}
                            </span>
                          </button>
                        )}
                        {e.receiptPhotoUrl && (
                          <button
                            type="button"
                            onClick={() => setSelectedPhoto(e.receiptPhotoUrl || null)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                            <span>{t.fund.viewReceiptBtn}</span>
                          </button>
                        )}
                        {!isReversal && !isReversed && canReverse && onCorrect && (
                          <button
                            type="button"
                            onClick={() => setCorrectTarget(e)}
                            className="text-xs font-semibold text-[var(--ink)] hover:underline cursor-pointer"
                          >
                            {t.fund.correctEntryBtn}
                          </button>
                        )}
                        {!isReversal && !isReversed && canReverse && (
                          <button
                            type="button"
                            onClick={() => setReversalTarget(e)}
                            className="text-xs font-semibold text-[var(--bad)] hover:underline transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer"
                          >
                            {t.fund.typeReversal}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {secEntries.length === 0 && (
                <p className="py-6 text-center text-xs text-[var(--mute)]">
                  {t.fund.noEntriesYet}
                </p>
              )}
            </div>

            {/* Desktop table */}
            <div className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t.common.date}</TableHead>
                    <TableHead>{`${t.fund.colType} / ${t.fund.colVoucher}`}</TableHead>
                    <TableHead>{t.fund.colDescription}</TableHead>
                    <TableHead align="end">{t.fund.colAmount}</TableHead>
                    <TableHead>{t.fund.colReceipt}</TableHead>
                    <TableHead>{isFr ? 'Opérateur' : 'المسؤول'}</TableHead>
                    <TableHead align="center">{t.common.actions}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {secEntries.map((e) => {
                    const isReversal = e.type === 'reversal';
                    const isReversed = reversedTargetIds.has(e.id);
                    const isRefund = e.type === 'refund';
                    const worker = e.workerId ? workersMap.get(e.workerId) : undefined;

                    return (
                      <TableRow
                        key={e.id}
                        className={
                          isReversal
                            ? 'bg-[var(--bad-bg)] text-[var(--bad)]'
                            : isReversed
                            ? 'opacity-50 line-through'
                            : ''
                        }
                      >
                        <TableCell className="whitespace-nowrap text-xs">
                          <DateText value={e.date} />
                          <RecordedOn entry={e} />
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col gap-1 items-start">
                            {renderEntryTag(e)}
                            {e.voucherNo && (
                              <span className="text-xs font-mono text-[var(--mute)]">
                                {t.fund.colVoucher}: <CodeText value={e.voucherNo} />
                              </span>
                            )}
                            {e.paymentMethod && (
                              <span className="text-xs text-[var(--mute)]">
                                {e.paymentMethod}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          <div className="space-y-0.5">
                            <p className="font-medium text-[var(--ink)]">{e.description}</p>
                            {worker && (
                              <span className="text-xs text-[var(--brand-text)] font-semibold block">
                                {worker.partyType === 'store'
                                  ? isFr
                                    ? 'Magasin :'
                                    : 'المحل:'
                                  : isFr
                                  ? 'Intervenant :'
                                  : 'الحرفي:'}{' '}
                                {worker.name} ({getLocalizedWorkerTradeLabel(worker.trade, lang, worker.customSpecialty)})
                              </span>
                            )}
                            {!isReversal && !isReversed && entryDebtStatus[e.id] && entryDebtStatus[e.id].remainingOnCommitment > 0 && (
                              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                                <Tag variant="warn">
                                  {isFr ? 'Reste dû :' : 'متبقي له:'}{' '}
                                  <Money amount={entryDebtStatus[e.id].remainingOnCommitment} />
                                </Tag>
                                {canSpend && onSettleDebt && (
                                  <button
                                    type="button"
                                    onClick={() => onSettleDebt(e, entryDebtStatus[e.id].remainingOnCommitment)}
                                    className="px-2 py-0.5 rounded bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] text-xs font-bold hover:underline cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <HandCoins className="w-3 h-3" weight="regular" />
                                    <span>{isFr ? 'Régler un solde' : 'تسديد دفعة من المتبقي'}</span>
                                  </button>
                                )}
                              </div>
                            )}
                            {isReversed && (
                              <span className="text-xs text-[var(--bad)] block font-semibold">
                                ({t.fund.reversedBadge})
                              </span>
                            )}
                            {e.reversalReason && (
                              <span className="text-xs text-[var(--bad)] block">
                                {t.fund.reversalReasonLabel}: {e.reversalReason}
                              </span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell numeric className="font-bold">
                          {isRefund ? (
                            <span className="text-[var(--ok)] inline-flex items-center gap-0.5">
                              <span>−</span>
                              <Money amount={e.amountMinor} />
                            </span>
                          ) : isReversal ? (
                            <span className="text-[var(--bad)] inline-flex items-center gap-0.5">
                              <span>−</span>
                              <Money amount={e.amountMinor} />
                            </span>
                          ) : (
                            <Money amount={e.amountMinor} />
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-1.5">
                            {!isReversal && !isReversed && (e.type === 'deposit' || e.type === 'owner_refund') && onPrintReceipt && (
                              <button
                                type="button"
                                onClick={() => onPrintReceipt(e.id)}
                                className="px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-text)]"
                              >
                                <Printer className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                                <span>
                                  {e.type === 'owner_refund'
                                    ? isFr
                                      ? 'Reçu remboursement'
                                      : 'وصل إرجاع فائض للمالك'
                                    : isFr
                                    ? 'Reçu versement'
                                    : 'وصل استلام'}
                                </span>
                              </button>
                            )}
                            {e.receiptPhotoUrl ? (
                              <button
                                type="button"
                                onClick={() => setSelectedPhoto(e.receiptPhotoUrl || null)}
                                className="px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--brand-text)]"
                              >
                                <ImageIcon className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                                <span>{t.fund.viewReceiptBtn}</span>
                              </button>
                            ) : !((e.type === 'deposit' || e.type === 'owner_refund') && onPrintReceipt) ? (
                              <span className="text-[var(--mute)] text-xs">—</span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs text-[var(--mute)]">{e.createdBy}</TableCell>
                        <TableCell align="center" className="whitespace-nowrap min-w-[64px]">
                          {!isReversal && !isReversed && canReverse ? (
                            <ActionMenu
                              triggerLabel={t.common.actions}
                              items={[
                                ...(onCorrect
                                  ? [
                                      {
                                        label: t.fund.correctEntryBtn,
                                        icon: <PencilSimple className="w-4 h-4 text-[var(--brand-text)]" weight="regular" />,
                                        onClick: () => setCorrectTarget(e),
                                      },
                                    ]
                                  : []),
                                {
                                  label: t.fund.reversalModalTitle,
                                  icon: <ArrowUUpLeft className="w-4 h-4 text-[var(--bad)]" weight="regular" />,
                                  tone: 'danger',
                                  separatorBefore: Boolean(onCorrect),
                                  onClick: () => setReversalTarget(e),
                                },
                              ]}
                            />
                          ) : isReversed ? (
                            <Tag variant="bad">{t.fund.reversedBadge}</Tag>
                          ) : (
                            <span className="text-xs text-[var(--mute)]">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {secEntries.length === 0 && (
                    <TableRow>
                      <TableCell colSpan={7} className="py-6 text-center text-xs text-[var(--mute)]">
                        {t.fund.noEntriesYet}
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
          </div>
        );
      })}

      <ReceiptPhotoModal photoUrl={selectedPhoto} onClose={() => setSelectedPhoto(null)} />
      <FundReversalModal
        target={reversalTarget}
        onClose={() => setReversalTarget(null)}
        onConfirm={onReverse}
      />
      {onCorrect && (
        <FundEntryCorrectionModal
          target={correctTarget}
          chapters={chapters}
          workers={workers}
          onClose={() => setCorrectTarget(null)}
          onConfirm={onCorrect}
        />
      )}
    </div>
  );
};
