import React, { useState } from 'react';
import { Plus, Image as ImageIcon, ArrowUUpLeft, FolderOpen, PencilSimple } from '@phosphor-icons/react';
import { ChapterAnalytics, FundChapter, FundEntry, Worker } from '../../types/index.ts';
import {
  resolveFundEntryCostType,
  getLocalizedChapterTitle,
  getLocalizedUnitLabel,
  getLocalizedCostTypeLabel,
} from '../../utils/fund.ts';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Money, DateText, CodeText, Num, Percent } from '../ui/Format.tsx';
import { ActionMenu } from '../ui/ActionMenu.tsx';
import { FundReversalModal } from './FundReversalModal.tsx';
import { FundEntryCorrectionModal, FundEntryCorrectionPayload } from './FundEntryCorrectionModal.tsx';
import { ReceiptPhotoModal } from './ReceiptPhotoModal.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface FundChaptersSectionProps {
  chaptersAnalytics: ChapterAnalytics[];
  workers: Worker[];
  chapters?: FundChapter[];
  selectedChapterCode: string;
  onSelectChapterCode: (code: string) => void;
  canSpend: boolean;
  canReverse: boolean;
  onAddInChapter: (chapterCode: string) => void;
  onOpenCustomChapter: () => void;
  onReverse: (entryId: string, reason: string) => Promise<void>;
  onCorrect?: (entryId: string, payload: FundEntryCorrectionPayload) => Promise<void>;
}

export const FundChaptersSection: React.FC<FundChaptersSectionProps> = ({
  chaptersAnalytics,
  workers,
  chapters,
  selectedChapterCode,
  onSelectChapterCode,
  canSpend,
  canReverse,
  onAddInChapter,
  onOpenCustomChapter,
  onReverse,
  onCorrect,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [reversalTarget, setReversalTarget] = useState<FundEntry | null>(null);
  const [correctTarget, setCorrectTarget] = useState<FundEntry | null>(null);

  const workersMap = new Map(workers.map((w) => [w.id, w]));

  const orderedChapters = [...chaptersAnalytics].sort(
    (a, b) => (a.chronologicalOrder ?? a.rank) - (b.chronologicalOrder ?? b.rank)
  );

  const visibleChapters =
    selectedChapterCode === 'all'
      ? orderedChapters
      : orderedChapters.filter((c) => c.code === selectedChapterCode);

  return (
    <div className="space-y-4 text-start" dir={dir}>
      {/* Chapter Filter Pills + Add Custom Chapter */}
      <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-xl flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectChapterCode('all')}
            className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
              selectedChapterCode === 'all'
                ? 'bg-[var(--brand)] text-white'
                : 'bg-[var(--surface-subtle)] text-[var(--mute)] hover:text-[var(--ink)] border border-[var(--line)]'
            }`}
          >
            {isFr ? 'Tous les lots actifs' : 'جميع الفصول النشطة'} (<Num value={chaptersAnalytics.length} />)
          </button>

          {orderedChapters.map((ch, idx) => (
            <button
              key={ch.code}
              type="button"
              onClick={() => onSelectChapterCode(ch.code)}
              className={`min-h-[34px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors inline-flex items-center gap-1.5 ${
                selectedChapterCode === ch.code
                  ? 'bg-[var(--brand)] text-white'
                  : 'bg-[var(--surface-subtle)] text-[var(--ink-2)] hover:border-[var(--brand)] border border-[var(--line)]'
              }`}
            >
              <span className="font-mono font-bold">{ch.chronologicalOrder ?? idx + 1}</span>
              <span className="truncate max-w-[140px]">
                {getLocalizedChapterTitle(ch.code, ch.name, lang)}
              </span>
              <span className="opacity-80 text-xs">
                (<Money amount={ch.subtotal} hideSymbol />)
              </span>
            </button>
          ))}
        </div>

        {canSpend && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenCustomChapter}
            icon={<Plus className="w-3.5 h-3.5" weight="regular" />}
          >
            {t.fund.addChapterBtn}
          </Button>
        )}
      </div>

      {chaptersAnalytics.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="w-8 h-8" weight="regular" />}
          title={t.fund.noSpendingYet}
          description={
            isFr
              ? 'Enregistrez une première dépense dans un lot de travaux (01..18) pour afficher les sous-totaux, classements et ratios.'
              : 'سجّل أول مصروف ضمن أحد فصول الأشغال المرقمة (01..18) لتظهر الحوصلة والترتيب والنسب.'
          }
          action={
            canSpend ? (
              <Button variant="primary" size="sm" onClick={() => onAddInChapter('02')}>
                {t.fund.addExpenseBtn}
              </Button>
            ) : undefined
          }
        />
      ) : (
        visibleChapters.map((ch) => (
          <div
            key={ch.code}
            className="bg-[var(--surface)] border border-[var(--line)] rounded-xl overflow-hidden shadow-xs"
          >
            {/* Chapter Header */}
            <div className="px-4 py-3 bg-[var(--surface-subtle)] border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center justify-center min-w-[30px] h-6 px-1.5 rounded-md bg-[var(--ink)] text-[var(--bg)] text-xs font-mono font-bold">
                  {ch.code}
                </span>
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  {getLocalizedChapterTitle(ch.code, ch.name, lang)}
                </h3>
                {ch.isCustom && <Tag variant="info">{isFr ? 'Personnalisé' : 'مخصص'}</Tag>}
              </div>

              {canSpend && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onAddInChapter(ch.code)}
                  icon={<Plus className="w-3.5 h-3.5" weight="regular" />}
                >
                  {isFr ? `Ajouter un poste au lot ${ch.code}` : `إضافة بند في الفصل ${ch.code}`}
                </Button>
              )}
            </div>

            {/* 5 Chapter KPI Metrics Strip */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5 p-3.5 bg-[var(--bg)] border-b border-[var(--line)]">
              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)]">
                <span className="text-xs text-[var(--mute)] font-semibold block">
                  {isFr ? `Sous-total lot ${ch.code}` : `المجموع الفرعي ${ch.code}`}
                </span>
                <span className="text-sm font-bold text-[var(--brand-text)] block mt-0.5">
                  <Money amount={ch.subtotal} />
                </span>
                <span className="text-xs text-[var(--mute)] block mt-0.5">
                  {isFr ? 'M.O. :' : 'عمالة:'} <Money amount={ch.laborTotal} hideSymbol /> ·{' '}
                  {isFr ? 'Mat. :' : 'مواد:'} <Money amount={ch.materialsTotal} hideSymbol />
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)]">
                <span className="text-xs text-[var(--mute)] font-semibold block">
                  {isFr ? 'Part des dépenses' : 'النسبة من المبلغ المستغل'}
                </span>
                <span className="text-sm font-bold text-[var(--ink)] block mt-0.5">
                  <Percent value={ch.percentOfSpent} />
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)]">
                <span className="text-xs text-[var(--mute)] font-semibold block">
                  {isFr ? 'Nombre de postes' : 'عدد البنود'}
                </span>
                <span className="text-sm font-bold text-[var(--ink)] block mt-0.5">
                  <Num value={ch.itemsCount} />
                </span>
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)]">
                <span className="text-xs text-[var(--mute)] font-semibold block">
                  {t.fund.largestItemLabel}
                </span>
                {ch.largestItem ? (
                  <>
                    <span className="text-xs font-bold text-[var(--ink)] block mt-0.5 truncate" title={ch.largestItem.description}>
                      {ch.largestItem.description}
                    </span>
                    <span className="text-xs font-semibold text-[var(--brand-text)]">
                      <Money amount={ch.largestItem.amountMinor} />
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-[var(--mute)]">—</span>
                )}
              </div>

              <div className="p-2.5 rounded-lg bg-[var(--surface)] border border-[var(--line)] col-span-2 sm:col-span-1">
                <span className="text-xs text-[var(--mute)] font-semibold block">
                  {isFr ? 'Classement' : 'الترتيب'}
                </span>
                <span className="text-sm font-bold text-[var(--ink)] block mt-0.5">
                  {isFr ? 'Rang' : 'الترتيب'} <Num value={ch.rank} /> {isFr ? 'sur' : 'من'}{' '}
                  <Num value={ch.totalActiveChapters} />
                </span>
              </div>
            </div>

            {/* Mobile Cards */}
            <div className="divide-y divide-[var(--line)] md:hidden">
              {ch.items.map(({ entry: e, signedAmount, percentOfChapter }, idx) => {
                const isRefund = e.type === 'refund';
                const costType = resolveFundEntryCostType(e);
                const worker = e.workerId ? workersMap.get(e.workerId) : undefined;
                return (
                  <div key={e.id} className="p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-xs font-mono text-[var(--mute)]">
                          #{idx + 1}
                        </span>
                        <Tag variant={costType === 'labor' ? 'info' : 'neutral'}>
                          {getLocalizedCostTypeLabel(costType, lang)}
                        </Tag>
                        {isRefund && <Tag variant="ok">{t.fund.typeRefund}</Tag>}
                        {e.voucherNo && <CodeText value={e.voucherNo} className="text-xs text-[var(--mute)]" />}
                      </div>
                      <div className="text-end">
                        <span className={`font-bold text-sm block ${isRefund ? 'text-[var(--ok)]' : 'text-[var(--ink)]'}`}>
                          {isRefund ? '− ' : ''}
                          <Money amount={Math.abs(signedAmount)} />
                        </span>
                        <span className="text-xs text-[var(--mute)]">
                          <Percent value={percentOfChapter} /> {isFr ? 'du lot' : 'من الفصل'}
                        </span>
                      </div>
                    </div>

                    <p className="text-xs font-medium text-[var(--ink)]">{e.description}</p>
                    {worker && (
                      <p className="text-xs text-[var(--brand-text)] font-semibold">
                        {isFr ? 'Intervenant :' : 'المتعامل:'} {worker.name}
                      </p>
                    )}

                    <div className="flex items-center justify-between gap-2 text-xs text-[var(--mute)] pt-1">
                      <DateText value={e.date} />
                      <div className="flex items-center gap-3">
                        {e.receiptPhotoUrl && (
                          <button
                            type="button"
                            onClick={() => setSelectedPhoto(e.receiptPhotoUrl || null)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] cursor-pointer"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>{t.fund.viewReceiptBtn}</span>
                          </button>
                        )}
                        {canReverse && onCorrect && (
                          <button
                            type="button"
                            onClick={() => setCorrectTarget(e)}
                            className="text-xs font-semibold text-[var(--ink)] hover:underline cursor-pointer"
                          >
                            {t.fund.correctEntryBtn}
                          </button>
                        )}
                        {canReverse && (
                          <button
                            type="button"
                            onClick={() => setReversalTarget(e)}
                            className="text-xs font-semibold text-[var(--bad)] cursor-pointer"
                          >
                            {t.fund.typeReversal}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">{isFr ? 'N°' : 'م'}</TableHead>
                    <TableHead>{t.common.date}</TableHead>
                    <TableHead>{`${t.fund.colNature} / ${t.contractors.title}`}</TableHead>
                    <TableHead>{t.fund.colDescription}</TableHead>
                    <TableHead>{`${t.fund.expenseUnitLabel} & ${t.fund.expenseQtyLabel}`}</TableHead>
                    <TableHead align="end">{t.fund.colAmount}</TableHead>
                    <TableHead align="center">{isFr ? 'Part' : 'النسبة'}</TableHead>
                    <TableHead align="center">{t.common.actions}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ch.items.map(({ entry: e, signedAmount, percentOfChapter }, idx) => {
                    const isRefund = e.type === 'refund';
                    const costType = resolveFundEntryCostType(e);
                    const worker = e.workerId ? workersMap.get(e.workerId) : undefined;
                    return (
                      <TableRow key={e.id}>
                        <TableCell numeric className="text-xs text-[var(--mute)]">
                          <Num value={idx + 1} />
                        </TableCell>
                        <TableCell className="text-xs whitespace-nowrap">
                          <DateText value={e.date} />
                        </TableCell>
                        <TableCell className="text-xs space-y-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Tag variant={costType === 'labor' ? 'info' : 'neutral'}>
                              {getLocalizedCostTypeLabel(costType, lang)}
                            </Tag>
                            {isRefund && <Tag variant="ok">{t.fund.typeRefund}</Tag>}
                          </div>
                          {worker && (
                            <span className="block text-xs font-semibold text-[var(--brand-text)]">
                              {worker.name}
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <p className="font-medium text-[var(--ink)]">{e.description}</p>
                          {e.voucherNo && (
                            <span className="text-xs text-[var(--mute)]">
                              {t.fund.colVoucher}: <CodeText value={e.voucherNo} />
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-[var(--mute)] whitespace-nowrap">
                          {e.quantity && e.unitPrice ? (
                            <span>
                              <Num value={e.quantity} decimals={e.quantity % 1 === 0 ? 0 : 2} />{' '}
                              {getLocalizedUnitLabel(e.unit || 'ج', lang)} × <Money amount={e.unitPrice} hideSymbol />
                            </span>
                          ) : (
                            <span>{getLocalizedUnitLabel(e.unit || 'ج', lang)}</span>
                          )}
                        </TableCell>
                        <TableCell numeric className="font-bold text-xs">
                          <span className={isRefund ? 'text-[var(--ok)]' : 'text-[var(--ink)]'}>
                            {isRefund ? '− ' : ''}
                            <Money amount={Math.abs(signedAmount)} />
                          </span>
                        </TableCell>
                        <TableCell align="center" className="text-xs font-semibold text-[var(--brand-text)]">
                          <Percent value={percentOfChapter} />
                        </TableCell>
                        <TableCell align="center" className="whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {e.receiptPhotoUrl && (
                              <button
                                type="button"
                                onClick={() => setSelectedPhoto(e.receiptPhotoUrl || null)}
                                className="p-1.5 rounded-md border border-[var(--line)] hover:bg-[var(--surface-subtle)] text-[var(--brand-text)] cursor-pointer"
                                title={t.fund.viewReceiptBtn}
                              >
                                <ImageIcon className="w-4 h-4" />
                              </button>
                            )}
                            {canReverse && (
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
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </div>
        ))
      )}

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
