import React, { useState, useRef } from 'react';
import { Plus, Receipt, Printer, PencilSimple, Eye, EyeSlash } from '@phosphor-icons/react';
import { FileItem, User } from '../../types/index.ts';
import { TransactionRecord, BalanceSummary, getAlgeriaTodayIso } from '../../utils/money.ts';
import { Money, DateText, CodeText, RecordedOn } from '../ui/Format.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { api, newIdempotencyKey } from '../../services/api.ts';
import { navigate } from '../../router.tsx';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { ActionMenu } from '../ui/ActionMenu.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { formatTemplate } from '../../i18n/types.ts';
import { isCancelledFile } from '../../utils/rules.ts';

interface FilePaymentsTableProps {
  file: FileItem;
  transactions: TransactionRecord[];
  balance?: BalanceSummary;
  currentUser?: User | null;
  onRefresh: () => Promise<void> | void;
}

export const FilePaymentsTable: React.FC<FilePaymentsTableProps> = ({
  file,
  transactions,
  balance,
  currentUser,
  onRefresh,
}) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const isCancelled = isCancelledFile(file);
  const canPrintReceipt = currentUser?.role === 'manager' || currentUser?.role === 'finance';
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const idemKeyRef = useRef<string>(newIdempotencyKey());
  const [payAmount, setPayAmount] = useState('');
  const [payAmountError, setPayAmountError] = useState('');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(getAlgeriaTodayIso());
  const [payNotes, setPayNotes] = useState('');
  const [nextDueDate, setNextDueDate] = useState(file.paymentDueDate || '');
  const [nextDueNote, setNextDueNote] = useState(file.paymentDueNote || '');
  const [isAddingPayment, setIsAddingPayment] = useState(false);
  const [reversalTargetId, setReversalTargetId] = useState<string | null>(null);
  const [isReversing, setIsReversing] = useState(false);
  const [showVoided, setShowVoided] = useState(false);
  const [correctTarget, setCorrectTarget] = useState<TransactionRecord | null>(null);
  const [corrAmount, setCorrAmount] = useState('');
  const [corrDate, setCorrDate] = useState('');
  const [corrRef, setCorrRef] = useState('');
  const [corrNotes, setCorrNotes] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [corrError, setCorrError] = useState('');
  const [isCorrecting, setIsCorrecting] = useState(false);

  const reversedTxIds = new Set(
    transactions
      .filter((tx) => tx.type === 'reversal' && tx.reversalOfTransactionId)
      .map((tx) => tx.reversalOfTransactionId!)
  );
  const isTxVoided = (tx: TransactionRecord) =>
    tx.type === 'reversal' || reversedTxIds.has(tx.id) || Boolean(tx.isVoidedPair);
  const voidedCount = transactions.filter(isTxVoided).length;
  const visibleTransactions = showVoided
    ? transactions
    : transactions.filter((tx) => !isTxVoided(tx));

  const currentNumericAmount = Number(payAmount) || 0;
  const remainingBefore = balance?.remainingBalance ?? 0;
  const liveRemainingAfter = Math.max(0, remainingBefore - currentNumericAmount);
  // Mirrors the server rule: once the fee is known, 0 included, a payment cannot exceed the remaining balance
  const exceedsRemaining = (balance?.amountDue ?? null) !== null && currentNumericAmount > remainingBefore;

  const entryTag = (tx: TransactionRecord) => {
    if (tx.type === 'reversal') return <Tag variant="bad">{t.fileDetail.reversedTag}</Tag>;
    if (tx.type === 'refund') return <Tag variant="warn">{isFr ? 'Remboursement' : 'إرجاع للزبون'}</Tag>;
    if (tx.type === 'write_off') {
      return tx.settlementKind === 'bad_debt' ? (
        <Tag variant="bad">{isFr ? 'Créance irrécouvrable' : 'دين متعذر التحصيل'}</Tag>
      ) : (
        <Tag variant="warn">{isFr ? 'Abandon / Remise finale' : 'إعفاء / تسوية بالتراضي'}</Tag>
      );
    }
    return (
      <Tag variant="ok" withCheck>
        {isFr ? 'Encaissement reçu' : 'دفعة مقبوضة'}
      </Tag>
    );
  };
  // Money given back leaves the office: it reads as a negative amount, like its line in the treasury.
  // A reversal has the opposite sign of the entry it cancels, so a cancelled refund puts the money back.
  const signedAmount = (tx: TransactionRecord): number => {
    if (tx.type === 'refund') return -Math.abs(tx.amountMinor);
    if (tx.type !== 'reversal') return tx.amountMinor;
    const cancelled = transactions.find((x) => x.id === tx.reversalOfTransactionId);
    return cancelled?.type === 'refund' ? Math.abs(tx.amountMinor) : -Math.abs(tx.amountMinor);
  };
  // A receipt is proof that money changed hands; only a payment can be corrected
  const canPrint = (tx: TransactionRecord) => canPrintReceipt && (tx.type === 'payment' || tx.type === 'refund');
  const canCorrect = (tx: TransactionRecord) => canPrintReceipt && tx.type === 'payment';

  const openPaymentModal = () => {
    setPayAmount('');
    setPayAmountError('');
    setPayRef('');
    setPayDate(getAlgeriaTodayIso());
    setPayNotes('');
    setNextDueDate(file.paymentDueDate || '');
    setNextDueNote(file.paymentDueNote || '');
    setShowPaymentModal(true);
  };

  const handleAddPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payAmount || Number(payAmount) <= 0) {
      setPayAmountError(
        isFr ? 'Veuillez saisir un montant valide supérieur à zéro' : 'يرجى إدخال مبلغ صحيح أكبر من الصفر'
      );
      return;
    }
    if (exceedsRemaining) {
      setPayAmountError(
        isFr
          ? 'Le montant dépasse le reliquat du dossier. Réduisez-le ou créez d’abord un avenant.'
          : 'المبلغ يتجاوز المتبقي على الملف. خفّضه أو أنشئ ملحقًا تعديليًا أولًا.'
      );
      return;
    }
    setPayAmountError('');
    setIsAddingPayment(true);
    try {
      await api.addTransaction({
        fileId: file.id,
        type: 'payment',
        idempotencyKey: idemKeyRef.current,
        amount: payAmount,
        date: payDate,
        referenceNo: payRef,
        notes: payNotes,
        ...(liveRemainingAfter > 0 && nextDueDate
          ? {
              nextPaymentDueDate: nextDueDate,
              nextPaymentDueNote: nextDueNote.trim() || undefined,
            }
          : {}),
      });
      idemKeyRef.current = newIdempotencyKey();
      await onRefresh();
      toast.success(t.fileDetail.toastPaymentRecorded);
      setShowPaymentModal(false);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec d’enregistrement du paiement' : 'فشل تسجيل الدفعة'));
    } finally {
      setIsAddingPayment(false);
    }
  };

  const handleExecuteReversal = async (reason?: string) => {
    if (!reversalTargetId || !reason?.trim()) return;
    setIsReversing(true);
    try {
      await api.reverseTransaction({
        originalTransactionId: reversalTargetId,
        reversalReason: reason.trim(),
      });
      await onRefresh();
      toast.success(t.fileDetail.toastReversed);
      setReversalTargetId(null);
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’extourne' : 'فشل تنفيذ القيد العكسي'));
    } finally {
      setIsReversing(false);
    }
  };

  const openCorrectModal = (tx: TransactionRecord) => {
    setCorrectTarget(tx);
    setCorrAmount(String(tx.amountMinor || ''));
    setCorrDate(tx.date || getAlgeriaTodayIso());
    setCorrRef(tx.referenceNo || '');
    setCorrNotes(tx.notes || '');
    setCorrReason('');
    setCorrError('');
  };

  const handleCorrectPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!correctTarget) return;
    if (!corrAmount || Number(corrAmount) <= 0) {
      setCorrError(
        isFr ? 'Veuillez saisir un montant valide supérieur à zéro' : 'يرجى إدخال مبلغ صحيح أكبر من الصفر'
      );
      return;
    }
    setCorrError('');
    setIsCorrecting(true);
    try {
      await api.correctFilePayment(file.id, correctTarget.id, {
        amount: corrAmount,
        date: corrDate,
        referenceNo: corrRef,
        notes: corrNotes,
        reason: corrReason.trim() || undefined,
      });
      await onRefresh();
      toast.success(t.fund.toastEntryCorrected);
      setCorrectTarget(null);
    } catch (err: any) {
      setCorrError(err.message || (isFr ? 'Échec de la correction' : 'فشل تصحيح الدفعة'));
    } finally {
      setIsCorrecting(false);
    }
  };

  return (
    <Panel className="text-start">
      <PanelHeader className="flex-wrap">
        <div>
          <PanelTitle>{t.fileDetail.paymentsTableTitle}</PanelTitle>
          <PanelDescription>
            {isFr
              ? 'Journal en ajout seul des encaissements avec correction par extourne'
              : 'سجل إضافة فقط للتحصيلات وقيد عكسي للتصحيح'}
          </PanelDescription>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {voidedCount > 0 && (
            <button
              type="button"
              onClick={() => setShowVoided((v) => !v)}
              className="min-h-[34px] px-3 py-1 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] hover:bg-[var(--surface)] text-xs font-semibold text-[var(--mute)] hover:text-[var(--ink)] inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              {showVoided ? (
                <EyeSlash className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5" />
              )}
              <span>
                {showVoided
                  ? t.fileDetail.hideVoidedEntriesToggle
                  : formatTemplate(t.fileDetail.showVoidedEntriesToggle, { count: voidedCount })}
              </span>
            </button>
          )}
          {!isCancelled && (
            <Button
              variant="primary"
              size="sm"
              onClick={openPaymentModal}
              icon={<Plus className="w-4 h-4" weight="regular" />}
            >
              {t.fileDetail.recordPaymentBtn}
            </Button>
          )}
        </div>
      </PanelHeader>
      <PanelContent className="space-y-4">
      {/* Mobile card list */}
      <div className="space-y-2.5 md:hidden">
        {visibleTransactions.map((tx) => {
          const isReversal = tx.type === 'reversal';
          const isReversed = reversedTxIds.has(tx.id);
          return (
            <div
              key={tx.id}
              className={`p-3 rounded-lg border border-[var(--line)] space-y-2 ${
                isReversal ? 'bg-[var(--bad-bg)]' : 'bg-[var(--surface-subtle)]'
              } ${isReversed ? 'opacity-60 line-through' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 flex-wrap">
                  {entryTag(tx)}
                  {tx.correctedFromTransactionId && (
                    <Tag variant="info">{t.fileDetail.correctedBadge}</Tag>
                  )}
                </div>
                <span className="font-mono tabular-nums font-bold text-sm text-[var(--ink)]">
                  {isReversal ? (
                    <span className="text-[var(--bad)]">
                      <Money amount={signedAmount(tx)} />
                    </span>
                  ) : (
                    <Money amount={signedAmount(tx)} />
                  )}
                </span>
              </div>
              <div className="text-xs text-[var(--mute)] flex flex-wrap items-center justify-between gap-2">
                <span>
                  <DateText value={tx.date} /><RecordedOn entry={tx} />
                </span>
                <span>
                  {tx.receiptNo || tx.referenceNo ? (
                    <CodeText value={tx.receiptNo || tx.referenceNo || ''} />
                  ) : isFr ? (
                    'Sans référence'
                  ) : (
                    'بدون مرجع'
                  )}
                </span>
              </div>
              {(tx.notes || tx.reversalReason) && (
                <p className="text-xs text-[var(--ink)]">{tx.notes || tx.reversalReason}</p>
              )}
              <div className="flex items-center justify-between text-xs text-[var(--mute)] pt-1 border-t border-[var(--line)]">
                <span>
                  {isFr ? 'Responsable :' : 'المسؤول:'} {tx.createdBy}
                </span>
                {!isReversal && !isReversed ? (
                  <div className="flex items-center gap-3">
                    {canPrint(tx) && (
                      <button
                        type="button"
                        onClick={() => navigate(`/files/${file.id}/payments/${tx.id}/print`)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--brand-text)] hover:underline transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                        <span>{t.fileDetail.printReceiptBtn}</span>
                      </button>
                    )}
                    {canCorrect(tx) && (
                      <button
                        type="button"
                        onClick={() => openCorrectModal(tx)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--ink)] hover:underline cursor-pointer"
                      >
                        <PencilSimple className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                        <span>{t.fileDetail.correctEntryBtn}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setReversalTargetId(tx.id)}
                      className="text-xs font-semibold text-[var(--bad)] hover:underline transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer"
                    >
                      {t.fileDetail.reverseBtn}
                    </button>
                  </div>
                ) : isReversed ? (
                  <Tag variant="bad">{t.fileDetail.reversedTag}</Tag>
                ) : null}
              </div>
            </div>
          );
        })}
        {visibleTransactions.length === 0 && (
          <EmptyState
            icon={<Receipt className="w-6 h-6" weight="regular" />}
            title={t.fileDetail.noPaymentsYet}
            description={
              isFr
                ? 'Les encaissements et reçus sont consignés ici en mode journal inaltérable.'
                : 'تُسجل هنا التحصيلات والإيصالات بنظام الإضافة فقط.'
            }
            className="py-6"
          />
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.common.date}</TableHead>
              <TableHead>{isFr ? 'Libellé' : 'البيان'}</TableHead>
              <TableHead>{t.fileDetail.colReceiptNo}</TableHead>
              <TableHead align="end">{t.fileDetail.colAmount}</TableHead>
              <TableHead>{t.common.notes}</TableHead>
              <TableHead>{isFr ? 'Opérateur' : 'المسؤول'}</TableHead>
              <TableHead align="center">{t.common.actions}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleTransactions.map((tx) => {
              const isReversal = tx.type === 'reversal';
              const isReversed = reversedTxIds.has(tx.id);
              return (
                <TableRow
                  key={tx.id}
                  className={
                    isReversal
                      ? 'bg-[var(--bad-bg)] text-[var(--bad)]'
                      : isReversed
                      ? 'line-through opacity-55'
                      : ''
                  }
                >
                  <TableCell>
                    <DateText value={tx.date} />
                    <RecordedOn entry={tx} />
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {entryTag(tx)}
                      {tx.correctedFromTransactionId && (
                        <Tag variant="info">{t.fileDetail.correctedBadge}</Tag>
                      )}
                    </div>
                  </TableCell>
                  <TableCell>
                    {tx.receiptNo || tx.referenceNo ? (
                      <div className="space-y-0.5">
                        <CodeText value={tx.receiptNo || tx.referenceNo || ''} />
                        {tx.receiptNo && tx.referenceNo && (
                          <div className="text-xs text-[var(--mute)]">
                            {isFr ? 'Réf. :' : 'المرجع:'} <CodeText value={tx.referenceNo} />
                          </div>
                        )}
                      </div>
                    ) : (
                      '—'
                    )}
                  </TableCell>
                  <TableCell numeric className="font-bold">
                    <Money amount={signedAmount(tx)} />
                  </TableCell>
                  <TableCell className="text-xs text-[var(--mute)] max-w-xs truncate">
                    {tx.notes || tx.reversalReason || '—'}
                  </TableCell>
                  <TableCell className="text-xs text-[var(--mute)]">{tx.createdBy}</TableCell>
                  <TableCell align="center" className="whitespace-nowrap min-w-[64px]">
                    {!isReversal && !isReversed ? (
                      <ActionMenu
                        triggerLabel={`${t.common.actions} ${tx.referenceNo || ''}`}
                        items={[
                          ...(canPrint(tx)
                            ? [
                                {
                                  label: t.fileDetail.printReceiptBtn,
                                  icon: <Printer className="w-4 h-4" weight="regular" />,
                                  onClick: () => navigate(`/files/${file.id}/payments/${tx.id}/print`),
                                },
                              ]
                            : []),
                          ...(canCorrect(tx)
                            ? [
                                {
                                  label: t.fileDetail.correctEntryBtn,
                                  icon: <PencilSimple className="w-4 h-4" weight="regular" />,
                                  onClick: () => openCorrectModal(tx),
                                },
                              ]
                            : []),
                          {
                            label: t.fileDetail.reverseBtn,
                            tone: 'danger',
                            separatorBefore: canPrint(tx),
                            onClick: () => setReversalTargetId(tx.id),
                          },
                        ]}
                      />
                    ) : isReversed ? (
                      <Tag variant="bad">{t.fileDetail.reversedTag}</Tag>
                    ) : (
                      <span className="text-xs text-[var(--mute)]">—</span>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
            {visibleTransactions.length === 0 && (
              <TableRow>
                <TableCell colSpan={7} className="p-4">
                  <EmptyState
                    icon={<Receipt className="w-6 h-6" weight="regular" />}
                    title={t.fileDetail.noPaymentsYet}
                    description={
                      isFr
                        ? 'Les encaissements et reçus sont consignés ici en mode journal inaltérable.'
                        : 'تُسجل هنا التحصيلات والإيصالات بنظام الإضافة فقط.'
                    }
                    className="border-0 py-6"
                  />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <p className="text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)]">
        {isFr
          ? 'Les encaissements ne sont jamais supprimés ; toute rectification s’effectue par écriture d’extourne traçable.'
          : 'لا تُحذف الدفعات؛ التصحيح يتم عبر قيد عكسي موثق.'}
      </p>
      </PanelContent>

      {/* Record Payment Dialog */}
      <Dialog
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        title={t.fileDetail.paymentModalTitle}
        description={
          isFr
            ? 'Enregistrer un reçu d’encaissement ou versement au crédit de ce dossier'
            : 'تسجيل وصل قبض أو دفعة مالية لحساب هذا الملف'
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setShowPaymentModal(false)} disabled={isAddingPayment}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="add-payment-form" variant="primary" size="sm" loading={isAddingPayment} disabled={exceedsRemaining}>
              {t.fileDetail.savePaymentBtn}
            </Button>
          </>
        }
      >
        <form id="add-payment-form" onSubmit={handleAddPayment} noValidate className="space-y-4">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label htmlFor="pay-amount" className="text-sm font-semibold text-[var(--ink)]">
                {t.fileDetail.paymentAmountLabel} <span className="text-[var(--bad)]">*</span>
              </label>
              {remainingBefore > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setPayAmount(String(remainingBefore));
                    setPayAmountError('');
                  }}
                  className="text-xs text-[var(--brand-text)] hover:underline font-semibold transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer"
                >
                  {isFr ? 'Solder le reliquat' : 'تسوية كامل المتبقي'} (<Money amount={remainingBefore} />)
                </button>
              )}
            </div>
            <Input
              id="pay-amount"
              type="number"
              min="1"
              hasError={Boolean(payAmountError)}
              value={payAmount}
              onChange={(e) => {
                setPayAmount(e.target.value);
                if (payAmountError) setPayAmountError('');
              }}
              placeholder={isFr ? 'Ex. : 50000' : 'مثال: 50000'}
              className="font-mono font-bold"
              dir="ltr"
            />
            <MoneyInputHint amountDzd={payAmount} />
            {payAmountError && (
              <p className="text-xs text-[var(--bad)] font-semibold mt-1" role="alert">
                {payAmountError}
              </p>
            )}
            <div className="mt-2 p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] flex items-center justify-between text-xs">
              <span className="text-[var(--mute)]">
                {isFr ? 'Solde restant après ce versement :' : 'الرصيد المتبقي بعد هذه الدفعة:'}
              </span>
              <span className={`font-bold font-mono tabular-nums ${exceedsRemaining ? 'text-[var(--bad)]' : liveRemainingAfter === 0 ? 'text-[var(--ok)]' : 'text-[var(--ink)]'}`}>
                {exceedsRemaining ? (
                  isFr ? 'Dépasse le reliquat' : 'يتجاوز المتبقي'
                ) : liveRemainingAfter === 0 ? (
                  isFr ? `Soldé intégralement (0 ${t.currency.symbolDzd})` : 'مسوى بالكامل (0 دج)'
                ) : (
                  <Money amount={liveRemainingAfter} />
                )}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t.fileDetail.paymentDateLabel} htmlFor="pay-date">
              <Input
                id="pay-date"
                type="date"
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
              />
            </Field>
            <details className="col-span-full group" open={Boolean(payRef)}>
              <summary className="cursor-pointer select-none text-xs font-semibold text-[var(--brand-text)] list-none py-1">
                {isFr
                  ? '+ Ajouter une référence de paiement (chèque, virement)'
                  : '+ إضافة مرجع الدفع (رقم صك أو تحويل)'}
              </summary>
              <div className="pt-2">
                <Field label={t.fileDetail.paymentRefLabel} htmlFor="pay-ref">
                  <Input
                    id="pay-ref"
                    type="text"
                    value={payRef}
                    onChange={(e) => setPayRef(e.target.value)}
                    placeholder={t.fileDetail.paymentRefPlaceholder}
                    className="font-mono"
                    dir="ltr"
                  />
                </Field>
                <p className="text-xs text-[var(--mute)] mt-1">
                  {isFr
                    ? 'Le numéro de reçu est attribué automatiquement à l’enregistrement.'
                    : 'يُمنح رقم الإيصال تلقائيًا عند الحفظ، ولا حاجة لكتابته.'}
                </p>
              </div>
            </details>
          </div>

          <Field label={t.fileDetail.paymentNotesLabel} htmlFor="pay-notes">
            <Input
              id="pay-notes"
              type="text"
              value={payNotes}
              onChange={(e) => setPayNotes(e.target.value)}
              placeholder={isFr ? 'Versement au dépôt des plans, chèque bancaire...' : 'دفعة إيداع المخططات، شيك بنكي...'}
            />
          </Field>

          {liveRemainingAfter > 0 && (
            <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-3">
              <span className="text-xs font-bold text-[var(--ink)] block">
                {t.fileDetail.paymentNextDueLabel}
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label={t.fileDetail.dueDateInputLabel} htmlFor="pay-next-due">
                  <Input
                    id="pay-next-due"
                    type="date"
                    value={nextDueDate}
                    onChange={(e) => setNextDueDate(e.target.value)}
                  />
                </Field>
                <Field label={t.fileDetail.dueNoteInputLabel} htmlFor="pay-next-due-note">
                  <Input
                    id="pay-next-due-note"
                    type="text"
                    value={nextDueNote}
                    onChange={(e) => setNextDueNote(e.target.value)}
                    placeholder={isFr ? 'À la remise du permis...' : 'عند استلام الرخصة...'}
                  />
                </Field>
              </div>
            </div>
          )}
        </form>
      </Dialog>

      {/* Correct Payment Dialog */}
      <Dialog
        isOpen={Boolean(correctTarget)}
        onClose={() => setCorrectTarget(null)}
        title={t.fileDetail.correctPaymentModalTitle}
        description={
          isFr
            ? 'Annule l’encaissement erroné et enregistre la version corrigée à la date du jour. La période d’origine garde ses chiffres.'
            : 'يُبطل الدفعة الخاطئة بقيد عكسي ويسجل الدفعة المصححة بتاريخ اليوم. تبقى أرقام الفترة الأصلية كما هي.'
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setCorrectTarget(null)} disabled={isCorrecting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="correct-payment-form" variant="primary" size="sm" loading={isCorrecting}>
              {t.fileDetail.confirmCorrectPaymentBtn}
            </Button>
          </>
        }
      >
        {correctTarget && (
          <form id="correct-payment-form" onSubmit={handleCorrectPayment} noValidate className="space-y-4">
            <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs flex items-center justify-between">
              <span className="text-[var(--mute)]">{t.fund.previousEntryLabel}:</span>
              <span className="font-mono font-bold text-[var(--bad)] line-through">
                <Money amount={correctTarget.amountMinor} />
              </span>
            </div>

            <Field label={t.fund.correctedAmountLabel} htmlFor="corr-pay-amount" required error={corrError}>
              <Input
                id="corr-pay-amount"
                type="number"
                min="1"
                step="1"
                value={corrAmount}
                onChange={(e) => {
                  setCorrAmount(e.target.value);
                  if (corrError) setCorrError('');
                }}
                className="font-mono font-bold text-base"
                dir="ltr"
              />
              <MoneyInputHint amountDzd={corrAmount} />
            </Field>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={t.fileDetail.paymentDateLabel} htmlFor="corr-pay-date">
                <Input
                  id="corr-pay-date"
                  type="date"
                  value={corrDate}
                  onChange={(e) => setCorrDate(e.target.value)}
                />
              </Field>
              <Field label={t.fileDetail.paymentRefLabel} htmlFor="corr-pay-ref">
                <Input
                  id="corr-pay-ref"
                  type="text"
                  value={corrRef}
                  onChange={(e) => setCorrRef(e.target.value)}
                  className="font-mono"
                  dir="ltr"
                />
              </Field>
            </div>

            <Field label={t.fileDetail.paymentNotesLabel} htmlFor="corr-pay-notes">
              <Input
                id="corr-pay-notes"
                type="text"
                value={corrNotes}
                onChange={(e) => setCorrNotes(e.target.value)}
              />
            </Field>

            <Field label={t.fund.correctionReasonLabel} htmlFor="corr-pay-reason">
              <Input
                id="corr-pay-reason"
                type="text"
                value={corrReason}
                onChange={(e) => setCorrReason(e.target.value)}
                placeholder={isFr ? 'Ex. : Erreur de saisie de zéros...' : 'مثال: خطأ في عدد الأصفار...'}
              />
            </Field>
          </form>
        )}
      </Dialog>

      {/* Reversal Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(reversalTargetId)}
        onClose={() => setReversalTargetId(null)}
        title={t.fileDetail.reversalModalTitle}
        message={
          isFr
            ? 'Les versements ne sont jamais supprimés : une écriture d’extourne datée d’aujourd’hui annule l’effet, et la période du versement garde ses chiffres.'
            : 'لا تُحذف الدفعات من السجل: يُسجَّل قيد عكسي بتاريخ اليوم يلغي أثرها، وتبقى أرقام فترة الدفعة كما هي.'
        }
        variant="danger"
        confirmText={t.fileDetail.confirmReversalBtn}
        requireReason={true}
        reasonLabel={t.fileDetail.reversalReasonLabel}
        reasonPlaceholder={t.fileDetail.reversalReasonPlaceholder}
        loading={isReversing}
        onConfirm={handleExecuteReversal}
      />
    </Panel>
  );
};
