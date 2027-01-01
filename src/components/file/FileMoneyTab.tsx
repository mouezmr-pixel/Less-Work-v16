import React, { useState, useEffect } from 'react';
import { Lock, WarningCircle, CalendarCheck, WhatsappLogo, FloppyDisk, Plus, Trash, Receipt } from '@phosphor-icons/react';
import { FileItem, Addendum, User, Client, Settings, OfficeDirectCostCategory } from '../../types/index.ts';
import { TransactionRecord, BalanceSummary, getAlgeriaTodayIso } from '../../utils/money.ts';
import { Money, Area, Percent, DateText } from '../ui/Format.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { getOfficeDirectCostCategoryLabel } from '../../utils/pm.ts';
import { calculateTaxBreakdown } from '../../utils/money.ts';
import { formatFollowUpPlainArabic } from '../../utils/services.ts';
import { getPaymentDueStatus, buildPaymentWhatsAppUrl } from '../../utils/paymentReminders.ts';
import { getEffectiveCoveredAreaM2, getEffectiveLandAreaM2, isCancelledFile, isUnagreedQuote } from '../../utils/rules.ts';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { FilePaymentsTable } from './FilePaymentsTable.tsx';
import { FileAddendaSection } from './FileAddendaSection.tsx';
import { RefundDialog } from './RefundDialog.tsx';
import { SettlementTag } from '../ui/SettlementTag.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface FileMoneyTabProps {
  file: FileItem;
  client?: Client;
  settings?: Settings;
  transactions: TransactionRecord[];
  addenda: Addendum[];
  balance: BalanceSummary;
  canSeeFinance: boolean;
  currentUser: User | null;
  onRefresh: () => Promise<void> | void;
}

export const FileMoneyTab: React.FC<FileMoneyTabProps> = ({
  file,
  client,
  settings,
  transactions,
  addenda,
  balance,
  canSeeFinance,
  currentUser,
  onRefresh,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [showAddendumModal, setShowAddendumModal] = useState(false);
  const [showRefundModal, setShowRefundModal] = useState(false);
  const [dueDateInput, setDueDateInput] = useState(file.paymentDueDate || '');
  const [dueNoteInput, setDueNoteInput] = useState(file.paymentDueNote || '');
  const [isSavingSchedule, setIsSavingSchedule] = useState(false);

  // Direct Office Costs Modal
  const [showCostModal, setShowCostModal] = useState(false);
  const [costDate, setCostDate] = useState(getAlgeriaTodayIso());
  const [costCategory, setCostCategory] = useState<OfficeDirectCostCategory>('subcontract_bet');
  const [costTitle, setCostTitle] = useState('');
  const [costAmount, setCostAmount] = useState('');
  const [costNote, setCostNote] = useState('');
  const [isSavingCost, setIsSavingCost] = useState(false);
  const [deletingCostId, setDeletingCostId] = useState<string | null>(null);

  // Manager-only uncollectible balance write-off / waiver modal
  const [showWriteOffModal, setShowWriteOffModal] = useState(false);
  const [woAmount, setWoAmount] = useState('');
  const [woKind, setWoKind] = useState<'bad_debt' | 'commercial_waiver'>('bad_debt');
  const [woDate, setWoDate] = useState(getAlgeriaTodayIso());
  const [woNote, setWoNote] = useState('');
  const [isSavingWo, setIsSavingWo] = useState(false);

  useEffect(() => {
    setDueDateInput(file.paymentDueDate || '');
    setDueNoteInput(file.paymentDueNote || '');
  }, [file.id, file.paymentDueDate, file.paymentDueNote]);

  if (!canSeeFinance) {
    return (
      <div
        className="bg-[var(--surface)] rounded-xl border border-[var(--line)] p-8 text-center text-[var(--mute)] space-y-2"
        dir={dir}
      >
        <Lock className="w-8 h-8 mx-auto text-[var(--mute)]" weight="regular" aria-hidden="true" />
        <h3 className="text-base font-bold text-[var(--ink)]">
          {isFr ? 'Données financières protégées' : 'بيانات مالية محمية'}
        </h3>
        <p className="text-xs text-[var(--mute)] max-w-sm mx-auto">
          {isFr
            ? 'L’accès au registre financier est réservé aux rôles autorisés (Gérant et Responsable financier).'
            : 'الوصول إلى السجل المالي مقتصر على الأدوار المخولة (المسير والمسؤول المالي).'}
        </p>
      </div>
    );
  }

  const isWorkshop = file.kind === 'workshop';
  const isCancelled = isCancelledFile(file);
  const effectiveRemaining = balance.remainingBalance; // already 0 on a cancelled file
  const refundDue = balance.overpaidAmount;
  const isUnagreed = isUnagreedQuote(file, balance.totalPaid);
  const showOfficeStudyCardStrip =
    !isWorkshop ||
    refundDue > 0 ||
    Boolean(file.officeAccountEnabled && file.fee_total !== null && file.fee_total !== undefined && file.fee_total > 0);

  // Workshop live figures
  const totalReceived = file.workshopFollowUp?.ownerFundsReceived || 0;
  const totalSpent = file.workshopFollowUp?.actualExpenses || 0;
  const followUpFee = file.workshopFollowUp?.followUpFee || 0;
  const remaining = totalReceived - (totalSpent + followUpFee);
  const isOverBudget = remaining < 0;
  const isManager = currentUser?.role === 'manager';
  const followUpRuleText =
    lang === 'ar'
      ? (file.workshopFollowUp?.displayString || formatFollowUpPlainArabic(file.serviceSnapshot, 'ar'))
      : formatFollowUpPlainArabic(file.serviceSnapshot, 'fr');

  // Office collection percentage
  const percentPaid =
    balance.agreedFee > 0
      ? Math.min(100, Math.max(0, Math.round((balance.totalPaid / balance.agreedFee) * 100)))
      : balance.totalPaid > 0 || balance.isFullySettled
      ? 100
      : 0;

  const taxBreakdown =
    !isWorkshop && file.taxEnabled
      ? calculateTaxBreakdown(
          file.fee_ht !== undefined && file.fee_ht !== null ? file.fee_ht : balance.agreedFee,
          { taxEnabled: file.taxEnabled, taxRate: file.taxRate, taxLabel: file.taxLabel }
        )
      : null;

  const dueStatus = getPaymentDueStatus(effectiveRemaining, file.paymentDueDate, new Date(), lang);
  const whatsAppUrl = buildPaymentWhatsAppUrl({
    phone: client?.phone,
    clientName: client?.name,
    projectTitle: file.title,
    fileCode: file.code,
    remainingAmount: effectiveRemaining,
    dueDate: dueDateInput || file.paymentDueDate,
    dueStatus: dueStatus.status,
    officeName: settings?.officeName,
    lang,
  });

  const handleSaveSchedule = async (clear = false) => {
    setIsSavingSchedule(true);
    try {
      await api.updatePaymentSchedule(file.id, {
        paymentDueDate: clear ? null : (dueDateInput || null),
        paymentDueNote: clear ? '' : dueNoteInput.trim(),
      });
      toast.success(
        clear
          ? isFr ? 'Échéance supprimée' : 'تم إلغاء موعد الاستحقاق'
          : t.fileDetail.toastDueSaved
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour de l’échéancier' : 'فشل تحديث جدول السداد'));
    } finally {
      setIsSavingSchedule(false);
    }
  };

  const handleWhatsAppRemind = async () => {
    if (!whatsAppUrl) {
      toast.error(
        isFr
          ? 'Numéro de téléphone client invalide pour WhatsApp'
          : 'رقم هاتف الزبون غير صالح للتواصل عبر واتساب'
      );
      return;
    }
    window.open(whatsAppUrl, '_blank', 'noopener,noreferrer');
    try {
      await api.logPaymentReminder(file.id);
      toast.info(
        isFr
          ? 'WhatsApp ouvert et relance consignée au dossier'
          : 'تم فتح واتساب وتوثيق التذكير في سجل الملف'
      );
      onRefresh();
    } catch {
      // Non-blocking audit log
    }
  };

  return (
    <div className="space-y-6 text-start" dir={dir}>
      {/* 1. Stat Strip */}
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
          <div>
            <h2 className="text-xs sm:text-sm font-bold text-[var(--ink)]">
              {isWorkshop && !showOfficeStudyCardStrip
                ? isFr
                  ? 'Compte Bureau & Honoraires de suivi et maîtrise d’œuvre'
                  : 'حساب المكتب وأتعاب المتابعة والإشراف'
                : isFr
                ? 'Compte Bureau & Honoraires d’étude'
                : 'حساب المكتب وأتعاب الدراسة'}
            </h2>
            {(file.fundEnabled || file.projectFundEnabled) && (
              <p className="text-xs text-[var(--mute)] mt-0.5">
                {isFr
                  ? 'Dédié aux honoraires et frais du cabinet (séparé de la Caisse Chantier et des travaux)'
                  : 'مخصص لحساب المكتب وأتعاب الدراسة والرسوم (منفصل عن صندوق الورشة والإنجاز)'}
              </p>
            )}
          </div>
          {file.taxEnabled && (
            <Tag variant="info">
              {isFr ? 'TTC avec' : 'شامل'} {file.taxLabel || 'TVA'} ({file.taxRate ?? 19}%)
            </Tag>
          )}
        </div>
        {!showOfficeStudyCardStrip ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* 1. Received from Owner */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                <span className="text-xs font-semibold text-[var(--mute)] block">
                  {t.fund.totalDepositsLabel}
                </span>
                <div className="text-lg sm:text-xl font-bold text-[var(--ok)] mt-1 font-mono tabular-nums">
                  <Money amount={totalReceived} />
                </div>
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {isFr ? 'Total des avances déposées' : 'إجمالي الدفعات المودعة'}
                </span>
              </div>

              {/* 2. Actual Spent */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                <span className="text-xs font-semibold text-[var(--mute)] block">
                  {t.fund.totalSpentLabel}
                </span>
                <div className="text-lg sm:text-xl font-bold text-[var(--ink)] mt-1 font-mono tabular-nums">
                  <Money amount={totalSpent} />
                </div>
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {isFr ? 'Coûts travaux, matériaux et main-d’œuvre' : 'تكاليف الأشغال والمواد والعمالة'}
                </span>
              </div>

              {/* 3. Follow-up Fee */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                <span className="text-xs font-semibold text-[var(--mute)] block">
                  {t.fund.officeFeeLabel}
                </span>
                <div className="text-lg sm:text-xl font-bold text-[var(--brand-text)] mt-1 font-mono tabular-nums">
                  <Money amount={followUpFee} />
                </div>
                <span className="text-xs text-[var(--brand-text)] font-semibold mt-1 block">
                  {followUpRuleText}
                </span>
              </div>

              {/* 4. Remaining */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--mute)] block">
                    {isFr ? 'Solde disponible' : 'المتبقي'}
                  </span>
                  {isOverBudget ? (
                    <Tag variant="bad">{isFr ? 'Déficit' : 'عجز'}</Tag>
                  ) : (
                    <Tag variant="ok">{isFr ? 'Excédent' : 'فائض'}</Tag>
                  )}
                </div>
                <div
                  className={`text-lg sm:text-xl font-bold mt-1 font-mono tabular-nums ${
                    isOverBudget ? 'text-[var(--bad)]' : 'text-[var(--brand-text)]'
                  }`}
                >
                  <Money amount={remaining} />
                </div>
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {isFr ? 'Avances − (Dépenses + Honoraires)' : 'المستلم − (المصروف + الأتعاب)'}
                </span>
              </div>
            </div>

            {isOverBudget && isManager && (
              <div
                className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg text-xs font-bold text-[var(--bad)] flex flex-wrap items-center justify-between gap-2"
                role="alert"
              >
                <div className="flex items-center gap-2">
                  <WarningCircle className="w-4 h-4 shrink-0" weight="regular" aria-hidden="true" />
                  <span>
                    {isFr
                      ? 'Alerte gérant : les dépenses et honoraires dépassent les avances reçues de '
                      : 'تنبيه للمسير: تجاوزت المصاريف وأتعاب المتابعة رصيد أموال المالك بمقدار '}
                    <Money amount={Math.abs(remaining)} />
                  </span>
                </div>
                <Tag variant="bad">{t.fileDetail.estimateOverrunTag}</Tag>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {/* Agreed Fee */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                <span className="text-xs font-semibold text-[var(--mute)] block">
                  {file.taxEnabled
                    ? `${t.fileDetail.moneyAgreedFeeLabel} (TTC)`
                    : t.fileDetail.moneyAgreedFeeLabel}
                </span>
                <div className="text-xl sm:text-2xl font-bold text-[var(--ink)] mt-1 font-mono tabular-nums">
                  <Money amount={balance.agreedFee} />
                </div>
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {file.pricingMode === 'per_m2' ? (
                    <span className="inline-flex flex-wrap items-center gap-1">
                      <Area value={getEffectiveCoveredAreaM2(file)} />
                      <span>×</span>
                      <Money amount={file.serviceSnapshot?.value ?? (file.price_per_m2 || 0)} />
                      {getEffectiveLandAreaM2(file) > 0 &&
                        getEffectiveLandAreaM2(file) !== getEffectiveCoveredAreaM2(file) && (
                          <span className="text-xs text-[var(--mute)]">
                            ({isFr ? 'Terrain :' : 'الأرضية:'} <Area value={getEffectiveLandAreaM2(file)} />)
                          </span>
                        )}
                    </span>
                  ) : (
                    isFr ? 'Forfait convenu' : 'سعر جزافي متفق عليه'
                  )}
                </span>
                {(file.discountAmountHt ?? 0) > 0 && (
                  <div className="mt-2 pt-2 border-t border-[var(--line)] space-y-0.5 text-xs text-[var(--ok)]">
                    <div className="flex items-center justify-between gap-2">
                      <span>{isFr ? 'Montant brut HT :' : 'المبلغ الخام (HT):'}</span>
                      <span className="font-mono tabular-nums font-semibold">
                        <Money amount={file.grossAmountHt ?? (balance.agreedFee + (file.discountAmountHt ?? 0))} />
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {isFr ? 'Remise :' : 'التخفيض:'}
                        {file.discountType === 'percent' && file.discountValue ? ` (${file.discountValue}%)` : ''}
                      </span>
                      <span className="font-mono tabular-nums font-semibold">
                        -<Money amount={file.discountAmountHt} />
                      </span>
                    </div>
                  </div>
                )}
                {taxBreakdown && (
                  <div className="mt-2 pt-2 border-t border-[var(--line)] space-y-0.5 text-xs text-[var(--mute)]">
                    <div className="flex items-center justify-between gap-2">
                      <span>{isFr ? 'Hors Taxes (HT) :' : 'خارج الرسم (HT):'}</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--ink)]">
                        <Money amount={taxBreakdown.amountHT} />
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span>{taxBreakdown.taxLabel} ({taxBreakdown.taxRate}%):</span>
                      <span className="font-mono tabular-nums font-semibold text-[var(--brand-text)]">
                        <Money amount={file.tax_amount ?? taxBreakdown.taxAmount} />
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Paid Amount */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--mute)] block">
                    {t.fileDetail.moneyPaidLabel}
                  </span>
                  <Tag variant={percentPaid >= 100 ? 'ok' : 'info'}>
                    <Percent value={percentPaid} />
                  </Tag>
                </div>
                <div className="text-xl sm:text-2xl font-bold text-[var(--ink)] mt-1 font-mono tabular-nums">
                  <Money amount={balance.totalPaid} />
                </div>
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {balance.refundedAmount > 0
                    ? isFr
                      ? 'Encaissements moins remboursements'
                      : 'الدفعات المسجلة ناقص ما أُرجع'
                    : isFr
                    ? 'Total des encaissements enregistrés'
                    : 'إجمالي الدفعات الفعلية المسجلة'}
                </span>
              </div>

              {/* Remaining Balance */}
              <div className="p-3.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[var(--mute)] block">
                    {t.fileDetail.moneyRemainingLabel}
                  </span>
                  {refundDue > 0 ? (
                    <SettlementTag status="refund_due" />
                  ) : isCancelled ? (
                    <Tag variant="neutral">{isFr ? 'Annulé' : 'ملغى'}</Tag>
                  ) : isUnagreed && effectiveRemaining > 0 ? (
                    <Tag variant="neutral">{isFr ? 'Devis non accepté' : 'مقايسة غير مقبولة'}</Tag>
                  ) : (
                    <SettlementTag status={balance.settlementStatus} />
                  )}
                </div>
                <div
                  className={`text-xl sm:text-2xl font-bold mt-1 font-mono tabular-nums ${
                    effectiveRemaining > 0 ? 'text-[var(--brand-text)]' : 'text-[var(--ink)]'
                  }`}
                >
                  <Money amount={effectiveRemaining} />
                </div>
                <span className="text-xs text-[var(--mute)] mt-1 block">
                  {refundDue > 0
                    ? isCancelled
                      ? isFr
                        ? 'Dossier annulé — le cabinet doit encore rembourser le client'
                        : 'ملف ملغى — ما زال المكتب مدينًا للزبون'
                      : isFr
                      ? 'Le client ne doit rien ; le cabinet lui doit un remboursement'
                      : 'لا دين على الزبون، والمكتب مدين له'
                    : isCancelled
                    ? isFr
                      ? 'Dossier annulé — aucun montant dû'
                      : 'ملف ملغى — لا توجد مستحقات'
                    : balance.isFullySettled
                    ? balance.writtenOffAmount > 0
                      ? isFr
                        ? 'Soldé avec remise / radiation'
                        : 'مسوى مع إعفاء / شطب رصيد'
                      : isFr
                      ? 'Dossier soldé intégralement'
                      : 'الملف مسوى مالياً بالكامل'
                    : effectiveRemaining <= 0
                    ? isFr
                      ? 'Aucun montant dû'
                      : 'لا مستحقات على هذا الملف'
                    : isUnagreed
                    ? isFr
                      ? 'Non dû avant l’acceptation du devis'
                      : 'لا يُستحق قبل قبول المقايسة'
                    : isFr
                    ? 'Dû par le maître d’ouvrage'
                    : 'مستحق الدفع من الزبون'}
                </span>
                {balance.writtenOffAmount > 0 && (
                  <div className="mt-2 pt-2 border-t border-[var(--line)]">
                    <Tag variant={balance.hasBadDebtWriteOff ? 'bad' : 'warn'}>
                      {balance.hasBadDebtWriteOff
                        ? isFr
                          ? `Créance irrécouvrable : ${balance.writtenOffAmount} DA`
                          : `سُجّل دين غير محصّل / تسوية بقيمة ${balance.writtenOffAmount} دج`
                        : isFr
                        ? `Remise / Abandon : ${balance.writtenOffAmount} DA`
                        : `إعفاء / تسوية بقيمة ${balance.writtenOffAmount} دج`}
                    </Tag>
                  </div>
                )}
                {(refundDue > 0 || balance.refundedAmount > 0) && (
                  <div className="mt-2 pt-2 border-t border-[var(--line)] space-y-1.5 text-xs">
                    {refundDue > 0 && (
                      <div className="flex items-center justify-between gap-2 font-bold text-[var(--info)]">
                        <span>{isFr ? 'Dû au client' : 'مستحق للزبون'}</span>
                        <Money amount={refundDue} />
                      </div>
                    )}
                    {balance.refundedAmount > 0 && (
                      <div className="flex items-center justify-between gap-2 text-[var(--mute)]">
                        <span>{isFr ? 'Déjà remboursé' : 'أُرجع للزبون'}</span>
                        <Money amount={balance.refundedAmount} />
                      </div>
                    )}
                    {refundDue > 0 && (
                      <Button size="sm" variant="secondary" onClick={() => setShowRefundModal(true)}>
                        {isFr ? 'Rembourser le client…' : 'إرجاع مبلغ للزبون…'}
                      </Button>
                    )}
                  </div>
                )}
                {currentUser?.role === 'manager' && effectiveRemaining > 0 && (
                  <div className="mt-2.5">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="!text-[var(--bad)] hover:!bg-[var(--bad-bg)]"
                      onClick={() => {
                        setWoAmount(String(effectiveRemaining));
                        setWoKind('bad_debt');
                        setWoNote('');
                        setShowWriteOffModal(true);
                      }}
                    >
                      {isFr ? 'Abandonner le reliquat…' : 'إعفاء الزبون من المتبقي…'}
                    </Button>
                  </div>
                )}
              </div>
            </div>

            {/* Collection Bar */}
            <div className="pt-3 border-t border-[var(--line)]">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mute)] font-medium mb-1.5">
                <span>{t.fileDetail.moneyCollectionRate}</span>
                <span className="font-mono tabular-nums">
                  <Money amount={balance.totalPaid} /> {isFr ? 'sur' : 'من أصل'} <Money amount={balance.agreedFee} />
                </span>
              </div>
              <progress
                max={100}
                value={percentPaid}
                aria-label={t.fileDetail.moneyCollectionRate}
                className={`w-full h-2 appearance-none overflow-hidden rounded-full bg-[var(--line)] [&::-webkit-progress-bar]:bg-[var(--line)] ${
                  percentPaid >= 100
                    ? '[&::-webkit-progress-value]:bg-[var(--ok)] [&::-moz-progress-bar]:bg-[var(--ok)]'
                    : '[&::-webkit-progress-value]:bg-[var(--brand)] [&::-moz-progress-bar]:bg-[var(--brand)]'
                }`}
              />
            </div>
          </>
        )}
      </div>

      {/* Balance Due-Date Schedule & WhatsApp Reminder */}
      {!isWorkshop && !isCancelled && effectiveRemaining > 0 && (
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CalendarCheck className="w-4 h-4 text-[var(--brand-text)] shrink-0" weight="regular" aria-hidden="true" />
              <h3 className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                {t.fileDetail.dueSchedulerTitle}
              </h3>
              {dueStatus.status !== 'none' && (
                <Tag
                  variant={
                    dueStatus.status === 'overdue'
                      ? 'bad'
                      : dueStatus.status === 'due_today' || dueStatus.status === 'upcoming_3d'
                      ? 'warn'
                      : 'info'
                  }
                >
                  {dueStatus.label}
                </Tag>
              )}
            </div>
            {file.lastPaymentReminderAt && (
              <span className="text-xs text-[var(--mute)]">
                {t.fileDetail.lastReminderPrefix}{' '}
                <DateText value={file.lastPaymentReminderAt} includeTime />
              </span>
            )}
          </div>

          {isUnagreed && (
            <p className="text-xs text-[var(--mute)]">
              {isFr
                ? 'Devis non accepté : ce montant n’est pas compté dans les créances et aucune alerte d’échéance n’est affichée avant l’acceptation.'
                : 'المقايسة غير مقبولة بعد: لا يدخل هذا المبلغ في المستحقات ولا يظهر تنبيه الموعد قبل قبولها.'}
            </p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
            <div className="sm:col-span-3">
              <label htmlFor="money-due-date" className="block text-xs font-semibold text-[var(--mute)] mb-1">
                {t.fileDetail.dueDateInputLabel}
              </label>
              <Input
                id="money-due-date"
                type="date"
                value={dueDateInput}
                onChange={(e) => setDueDateInput(e.target.value)}
              />
            </div>

            <div className="sm:col-span-5">
              <label htmlFor="money-due-note" className="block text-xs font-semibold text-[var(--mute)] mb-1">
                {t.fileDetail.dueNoteInputLabel}
              </label>
              <Input
                id="money-due-note"
                type="text"
                value={dueNoteInput}
                onChange={(e) => setDueNoteInput(e.target.value)}
                placeholder={t.fileDetail.dueNotePlaceholder}
              />
            </div>

            <div className="sm:col-span-4 flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={isSavingSchedule}
                onClick={() => handleSaveSchedule(false)}
                icon={<FloppyDisk className="w-3.5 h-3.5" weight="regular" />}
              >
                {t.fileDetail.saveDueBtn}
              </Button>
              {file.paymentDueDate && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={isSavingSchedule}
                  onClick={() => handleSaveSchedule(true)}
                >
                  {t.fileDetail.clearDueBtn}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="primary"
                disabled={!whatsAppUrl}
                onClick={handleWhatsAppRemind}
                icon={<WhatsappLogo className="w-4 h-4" weight="fill" />}
              >
                {t.fileDetail.whatsAppReminderBtn}
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 2. جدول الدفعات */}
      <FilePaymentsTable
        file={file}
        transactions={transactions}
        balance={balance}
        currentUser={currentUser}
        onRefresh={onRefresh}
      />

      {/* 3. قسم الملاحق التعديلية */}
      <FileAddendaSection
        file={file}
        addenda={addenda}
        balance={balance}
        currentUser={currentUser}
        onRefresh={onRefresh}
        isOpenModal={showAddendumModal}
        onCloseModal={() => setShowAddendumModal(false)}
        onOpenModal={() => setShowAddendumModal(true)}
      />

      {/* 4. مصاريف المكتب المباشرة على الملف (لحساب الربحية) */}
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
          <div>
            <h3 className="text-xs sm:text-sm font-bold text-[var(--ink)] flex items-center gap-2">
              <Receipt className="w-4 h-4 text-[var(--brand-text)]" weight="regular" />
              <span>{t.fileDetail.officeCostsTitle}</span>
            </h3>
            <p className="text-xs text-[var(--mute)] mt-0.5">{t.fileDetail.officeCostsSubtitle}</p>
          </div>

          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<Plus className="w-3.5 h-3.5" weight="regular" />}
            onClick={() => {
              setCostDate(getAlgeriaTodayIso());
              setCostCategory('subcontract_bet');
              setCostTitle('');
              setCostAmount('');
              setCostNote('');
              setShowCostModal(true);
            }}
          >
            {t.fileDetail.addOfficeCostBtn}
          </Button>
        </div>

        {!file.officeDirectCosts || file.officeDirectCosts.length === 0 ? (
          <p className="text-xs text-[var(--mute)] text-center py-4">
            {t.fileDetail.noOfficeCostsYet}
          </p>
        ) : (
          <div className="space-y-2">
            {file.officeDirectCosts.map((c) => (
              <div
                key={c.id}
                className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="space-y-0.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag variant="info">{getOfficeDirectCostCategoryLabel(c.category, lang)}</Tag>
                    <span className="font-bold text-[var(--ink)]">{c.title}</span>
                  </div>
                  <div className="text-[var(--mute)] flex flex-wrap items-center gap-2">
                    <DateText value={c.date} />
                    {c.note && <span>· {c.note}</span>}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0 self-end sm:self-auto">
                  <span className="font-mono font-bold text-sm text-[var(--bad)]">
                    <Money amount={c.amount} />
                  </span>
                  <button
                    type="button"
                    disabled={deletingCostId === c.id}
                    onClick={async () => {
                      setDeletingCostId(c.id);
                      try {
                        await api.deleteFileOfficeCost(file.id, c.id);
                        await onRefresh();
                        toast.success(isFr ? 'Frais supprimé' : 'تم حذف المصروف المباشر');
                      } catch (err: any) {
                        toast.error(err.message || t.common.errorGeneric);
                      } finally {
                        setDeletingCostId(null);
                      }
                    }}
                    className="p-1.5 rounded-md border border-[var(--bad-line)] text-[var(--bad)] hover:bg-[var(--bad-bg)] cursor-pointer disabled:opacity-40"
                    aria-label={t.common.delete}
                  >
                    <Trash className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
            <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-xs font-bold">
              <span className="text-[var(--mute)]">
                {isFr ? 'Total frais directs bureau :' : 'إجمالي مصاريف المكتب المباشرة:'}
              </span>
              <span className="font-mono text-sm text-[var(--bad)]">
                <Money
                  amount={file.officeDirectCosts.reduce((sum, c) => sum + (c.amount || 0), 0)}
                />
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Add Direct Office Cost Modal */}
      <Dialog
        isOpen={showCostModal}
        onClose={() => setShowCostModal(false)}
        title={t.fileDetail.addOfficeCostBtn}
        description={t.fileDetail.officeCostsSubtitle}
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setShowCostModal(false)} disabled={isSavingCost}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="add-office-cost-form" variant="primary" size="sm" loading={isSavingCost}>
              {t.common.save}
            </Button>
          </>
        }
      >
        <form
          id="add-office-cost-form"
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!costTitle.trim() || !(Number(costAmount) > 0)) {
              toast.error(
                isFr ? 'Veuillez renseigner le libellé et un montant valide' : 'يرجى إدخال البيان ومبلغ صحيح'
              );
              return;
            }
            setIsSavingCost(true);
            try {
              await api.addFileOfficeCost(file.id, {
                date: costDate,
                category: costCategory,
                title: costTitle.trim(),
                amount: Number(costAmount),
                note: costNote.trim() || undefined,
              });
              await onRefresh();
              toast.success(isFr ? 'Frais direct enregistré' : 'تم تسجيل المصروف المباشر');
              setShowCostModal(false);
            } catch (err: any) {
              toast.error(err.message || t.common.errorGeneric);
            } finally {
              setIsSavingCost(false);
            }
          }}
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={isFr ? 'Catégorie' : 'الفئة'} htmlFor="office-cost-cat" required>
              <Select
                id="office-cost-cat"
                value={costCategory}
                onChange={(e) => setCostCategory(e.target.value as OfficeDirectCostCategory)}
              >
                {(['subcontract_bet', 'topography', 'printing', 'travel', 'other'] as OfficeDirectCostCategory[]).map(
                  (cat) => (
                    <option key={cat} value={cat}>
                      {getOfficeDirectCostCategoryLabel(cat, lang)}
                    </option>
                  )
                )}
              </Select>
            </Field>
            <Field label={t.common.date} htmlFor="office-cost-date" required>
              <Input
                id="office-cost-date"
                type="date"
                value={costDate}
                onChange={(e) => setCostDate(e.target.value)}
              />
            </Field>
          </div>

          <Field label={isFr ? 'Libellé du frais' : 'بيان المصروف'} htmlFor="office-cost-title" required>
            <Input
              id="office-cost-title"
              type="text"
              required
              value={costTitle}
              onChange={(e) => setCostTitle(e.target.value)}
              placeholder={
                isFr
                  ? 'Ex. : Note de calcul génie civil / Tirage plans A0...'
                  : 'مثال: دراسة الهندسة المدنية / سحب مخططات A0...'
              }
            />
          </Field>

          <Field
            label={`${t.fileDetail.colAmount} (${t.currency.symbolDzd})`}
            htmlFor="office-cost-amount"
            required
          >
            <Input
              id="office-cost-amount"
              type="number"
              min="1"
              step="1"
              required
              value={costAmount}
              onChange={(e) => setCostAmount(e.target.value)}
              className="font-mono font-bold"
              dir="ltr"
            />
            <MoneyInputHint amountDzd={costAmount} />
          </Field>

          <Field label={t.common.notes} htmlFor="office-cost-note">
            <Input
              id="office-cost-note"
              type="text"
              value={costNote}
              onChange={(e) => setCostNote(e.target.value)}
            />
          </Field>
        </form>
      </Dialog>

      <RefundDialog
        file={file}
        balance={balance}
        isOpen={showRefundModal}
        onClose={() => setShowRefundModal(false)}
        onRefresh={onRefresh}
      />

      {/* Manager-Only Write-Off / Settlement Waiver Modal */}
      <Dialog
        isOpen={showWriteOffModal}
        onClose={() => setShowWriteOffModal(false)}
        title={isFr ? 'Solder / Abandonner le reliquat' : 'تسوية / إعفاء الرصيد المتبقي لإقفال الملف'}
        description={
          isFr
            ? 'Permet de solder le reliquat impayé sans le compter comme encaissement réel, afin de débloquer la clôture du dossier.'
            : 'تصفير الرصيد المتبقي لفتح إمكانية إغلاق الملف، دون احتسابه ضمن المقبوضات أو الإيرادات النقدية الفعلية.'
        }
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowWriteOffModal(false)}
              disabled={isSavingWo}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="write-off-balance-form"
              variant="primary"
              size="sm"
              loading={isSavingWo}
            >
              {isFr ? 'Confirmer la régularisation' : 'تثبيت التسوية النهائية'}
            </Button>
          </>
        }
      >
        <form
          id="write-off-balance-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const amt = Number(woAmount);
            if (!amt || amt <= 0 || amt > balance.remainingBalance) {
              toast.error(isFr ? 'Montant invalide' : 'مبلغ التسوية غير صالح');
              return;
            }
            if (!woNote.trim()) {
              toast.error(isFr ? 'Motif obligatoire' : 'سبب التسوية أو الإعفاء إلزامي');
              return;
            }
            setIsSavingWo(true);
            try {
              await api.writeOffFileBalance(file.id, {
                amount: amt,
                settlementKind: woKind,
                note: woNote.trim(),
                date: woDate,
              });
              await onRefresh();
              toast.success(isFr ? 'Reliquat régularisé avec succès' : 'تمت تسوية الرصيد المتبقي بنجاح');
              setShowWriteOffModal(false);
            } catch (err: any) {
              toast.error(err.message || t.files.saveErrorFallback);
            } finally {
              setIsSavingWo(false);
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setWoKind('bad_debt')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                woKind === 'bad_debt'
                  ? 'bg-[var(--bad-bg)] text-[var(--bad)] border-[var(--bad-line)]'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {isFr ? 'Créance irrécouvrable (Client défaillant)' : 'دين متعذر التحصيل (توقف الزبون عن الدفع)'}
            </button>
            <button
              type="button"
              onClick={() => setWoKind('commercial_waiver')}
              className={`min-h-[38px] px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${
                woKind === 'commercial_waiver'
                  ? 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--warn-line)]'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {isFr ? 'Abandon / Accord amiable' : 'إعفاء / تسوية نهائية بالتراضي'}
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field
              label={isFr ? `Montant (${t.currency.symbolDzd})` : 'مبلغ التسوية (دج)'}
              htmlFor="wo-amount"
              required
            >
              <Input
                id="wo-amount"
                type="number"
                min="1"
                max={balance.remainingBalance}
                required
                value={woAmount}
                onChange={(e) => setWoAmount(e.target.value)}
                dir="ltr"
                className="font-mono font-bold"
              />
              <MoneyInputHint amountDzd={woAmount} />
            </Field>
            <Field label={t.common.date} htmlFor="wo-date" required>
              <Input
                id="wo-date"
                type="date"
                required
                value={woDate}
                onChange={(e) => setWoDate(e.target.value)}
              />
            </Field>
          </div>

          <div
            role="alert"
            className="rounded-lg border border-[var(--bad-line)] bg-[var(--bad-bg)] px-3 py-2.5 text-xs leading-relaxed text-[var(--bad)]"
          >
            {isFr
              ? 'Action financière sensible : le montant saisi sera retiré des sommes dues par le client, ne sera PAS compté comme encaissement et sera enregistré à votre nom dans le journal d’audit.'
              : 'إجراء مالي حساس: سيُشطب المبلغ المُدخل من مستحقات الزبون ولن يُحتسب ضمن المقبوضات، ويُسجَّل باسمك في سجل التدقيق.'}
          </div>

          <Field
            label={isFr ? 'Motif détaillé (obligatoire)' : 'سبب التسوية أو الإعفاء (إلزامي)'}
            htmlFor="wo-note"
            required
          >
            <Input
              id="wo-note"
              type="text"
              required
              value={woNote}
              onChange={(e) => setWoNote(e.target.value)}
              placeholder={
                isFr
                  ? 'Ex. : Accord amiable de clôture / Client injoignable après mise en demeure'
                  : 'مثال: توقف الزبون عن الدفع بعد التسليم / إعفاء نهائي لإقفال الملف'
              }
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
};
