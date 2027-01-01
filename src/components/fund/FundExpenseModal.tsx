import React, { useState, useEffect, useRef } from 'react';
import { Plus } from '@phosphor-icons/react';
import { Dialog } from '../ui/Dialog.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { Worker, FundChapter, FundCostType } from '../../types/index.ts';
import {
  EXPENSE_UNITS,
  getAllFileChapters,
  getLocalizedChapterTitle,
  getLocalizedUnitLabel,
} from '../../utils/fund.ts';
import { useToast } from '../ui/Toast.tsx';
import { api, newIdempotencyKey } from '../../services/api.ts';
import { ReceiptPhotoUploader } from './ReceiptPhotoUploader.tsx';
import { QuickAddWorkerSection } from './QuickAddWorkerSection.tsx';
import { Money } from '../ui/Format.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

import { getAlgeriaTodayIso, roundHalfUp } from '../../utils/money.ts';
export interface FundSettlementTarget {
  entryId: string;
  workerId?: string;
  chapterCode?: string;
  costType?: FundCostType;
  remainingAmount: number;
  description: string;
}

interface FundExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileId: string;
  initialType?: 'expense' | 'refund';
  initialChapterCode?: string;
  settlementTarget?: FundSettlementTarget | null;
  chapters?: FundChapter[];
  activeChapterCodes?: string[];
  workers: Worker[];
  onRefreshWorkers: () => void;
  onSuccess: () => Promise<void> | void;
}

export const FundExpenseModal: React.FC<FundExpenseModalProps> = ({
  isOpen,
  onClose,
  fileId,
  initialType = 'expense',
  initialChapterCode = '02',
  settlementTarget = null,
  chapters,
  activeChapterCodes = [],
  workers,
  onRefreshWorkers,
  onSuccess,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [type, setType] = useState<'expense' | 'refund'>(initialType);
  const idemKeyRef = useRef<string>(newIdempotencyKey());
  const [chapterCode, setChapterCode] = useState(initialChapterCode);
  const [costType, setCostType] = useState<FundCostType>('materials');
  const [entryMode, setEntryMode] = useState<'lump' | 'unit_qty'>('lump');
  const [paymentMode, setPaymentMode] = useState<'full' | 'credit'>('full');
  const [agreedTotalAmount, setAgreedTotalAmount] = useState('');
  const [paidNowAmount, setPaidNowAmount] = useState('');
  const [unit, setUnit] = useState<string>('ج');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getAlgeriaTodayIso());
  const [description, setDescription] = useState('');
  const [voucherNo, setVoucherNo] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [receiptPhotoUrl, setReceiptPhotoUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Quick add custom chapter
  const [showNewChapter, setShowNewChapter] = useState(false);
  const [customChapterCode, setCustomChapterCode] = useState('19');
  const [customChapterName, setCustomChapterName] = useState('');
  const [isSavingChapter, setIsSavingChapter] = useState(false);

  const availableChapters = getAllFileChapters(chapters);

  useEffect(() => {
    if (!isOpen) return;
    if (settlementTarget) {
      setType('expense');
      setChapterCode(settlementTarget.chapterCode || initialChapterCode || '02');
      setCostType(settlementTarget.costType || 'materials');
      setEntryMode('lump');
      setPaymentMode('full');
      setAmount(String(settlementTarget.remainingAmount));
      setAgreedTotalAmount('');
      setPaidNowAmount('');
      setWorkerId(settlementTarget.workerId || '');
      setDescription(
        isFr
          ? `Règlement solde : ${settlementTarget.description}`
          : `تسديد متبقي: ${settlementTarget.description}`
      );
      setFormError('');
    } else {
      setType(initialType);
      setChapterCode(initialChapterCode || '02');
      setPaymentMode('full');
      setAgreedTotalAmount('');
      setPaidNowAmount('');
      setWorkerId('');
      setFormError('');
    }
  }, [initialType, initialChapterCode, settlementTarget, isOpen, isFr]);

  const numQty = Math.max(0, Number(quantity) || 0);
  const numUnitPrice = Math.max(0, Number(unitPrice) || 0);
  const computedFromQty = roundHalfUp(numQty * numUnitPrice);
  const isCreditMode = type === 'expense' && !settlementTarget && paymentMode === 'credit';
  const numAgreedTotal = isCreditMode
    ? entryMode === 'unit_qty'
      ? computedFromQty
      : Math.round(Number(agreedTotalAmount) || 0)
    : 0;
  const numPaidNow = isCreditMode
    ? Math.max(0, Math.round(Number(paidNowAmount === '' ? '0' : paidNowAmount) || 0))
    : 0;
  const remainingCreditDebt = isCreditMode ? Math.max(0, numAgreedTotal - numPaidNow) : 0;
  const numAmount = isCreditMode
    ? numPaidNow
    : entryMode === 'unit_qty'
    ? computedFromQty
    : Math.round(Number(amount) || 0);

  const handleSaveCustomChapter = async () => {
    if (!customChapterCode.trim() || !customChapterName.trim()) {
      toast.error(isFr ? 'Veuillez saisir le code et l’intitulé du lot' : 'يرجى إدخال رقم واسم الفصل المخصص');
      return;
    }
    setIsSavingChapter(true);
    try {
      await api.saveFileFundChapter(fileId, {
        code: customChapterCode.trim(),
        name: customChapterName.trim(),
      });
      toast.success(isFr ? 'Lot personnalisé enregistré' : 'تم حفظ الفصل المخصص');
      setChapterCode(customChapterCode.trim().padStart(2, '0'));
      setShowNewChapter(false);
      setCustomChapterName('');
      onSuccess();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec d’ajout du lot' : 'فشل إضافة الفصل'));
    } finally {
      setIsSavingChapter(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCreditMode) {
      if (!workerId) {
        setFormError(
          isFr
            ? 'Veuillez sélectionner un magasin ou un artisan pour un achat à crédit / partiel'
            : 'يرجى تحديد المحل التجاري أو الحرفي في الشراء بالآجل أو الدفع الجزئي'
        );
        return;
      }
      if (numAgreedTotal <= 0) {
        setFormError(
          isFr
            ? 'Le montant total convenu doit être supérieur à zéro'
            : 'يجب أن يكون المبلغ الكلي للسلعة / الاتفاق أكبر من الصفر'
        );
        return;
      }
      if (numPaidNow < 0 || numPaidNow >= numAgreedTotal) {
        setFormError(
          isFr
            ? 'Le montant payé maintenant doit être compris entre 0 et strictement inférieur au total'
            : 'المبلغ المدفوع الآن يجب أن يكون بين 0 وأقل من المبلغ الكلي'
        );
        return;
      }
    } else if (numAmount <= 0) {
      setFormError(isFr ? 'Veuillez saisir un montant valide supérieur à zéro' : 'يرجى إدخال مبلغ صحيح أكبر من الصفر');
      return;
    }
    if (settlementTarget && numAmount > settlementTarget.remainingAmount) {
      setFormError(
        isFr
          ? `Le montant dépasse le solde restant (${settlementTarget.remainingAmount})`
          : `المبلغ يتجاوز المتبقي في الذمة (${settlementTarget.remainingAmount} دج)`
      );
      return;
    }
    if (!description.trim()) {
      setFormError(isFr ? 'Veuillez saisir la désignation détaillée' : 'يرجى إدخال وصف وتفاصيل الحركة');
      return;
    }
    if (costType === 'labor' && !workerId) {
      setFormError(
        isFr
          ? 'Veuillez sélectionner un intervenant / artisan pour une dépense de main-d’œuvre'
          : 'يرجى اختيار المتعامل / الحرفي عند تسجيل اليد العاملة'
      );
      return;
    }
    setFormError('');

    setIsSubmitting(true);
    try {
      await api.addFundExpense(fileId, {
        idempotencyKey: idemKeyRef.current,
        type,
        category: costType === 'labor' ? 'labor' : 'materials',
        chapterCode,
        costType,
        unit: entryMode === 'unit_qty' ? unit : 'ج',
        quantity: entryMode === 'unit_qty' ? numQty : 1,
        unitPrice: entryMode === 'unit_qty' ? numUnitPrice : undefined,
        amountMinor: numAmount,
        date,
        description: description.trim(),
        voucherNo: voucherNo.trim() || undefined,
        workerId: workerId || undefined,
        receiptPhotoUrl: receiptPhotoUrl || undefined,
        ...(isCreditMode
          ? { isCreditPurchase: true, agreedTotalAmount: numAgreedTotal }
          : {}),
        ...(settlementTarget
          ? { settlementOfEntryId: settlementTarget.entryId }
          : {}),
      });
      idemKeyRef.current = newIdempotencyKey();
      await onSuccess();
      toast.success(t.fund.toastExpenseAdded);
      setAmount('');
      setAgreedTotalAmount('');
      setPaidNowAmount('');
      setUnitPrice('');
      setQuantity('1');
      setDescription('');
      setVoucherNo('');
      setWorkerId('');
      setReceiptPhotoUrl(null);
      onClose();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’enregistrement' : 'فشل تسجيل الحركة'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        settlementTarget
          ? isFr
            ? 'Règlement d’un solde fournisseur / artisan'
            : 'تسديد دفعة من المتبقي للمحل / الحرفي'
          : type === 'refund'
          ? t.fund.typeRefund
          : t.fund.expenseModalTitle
      }
      description={
        type === 'refund'
          ? isFr
            ? 'Le montant remboursé est réintégré dans le solde disponible de la caisse chantier sous le lot sélectionné'
            : 'تُصنف الحركة ضمن فصل الأشغال المختار وتُضاف استرجاعاً إلى رصيد صندوق الورشة'
          : isFr
          ? 'L’écriture est ventilée sous le lot sélectionné et imputée sur la trésorerie d’exécution du chantier'
          : 'تُصنف الحركة ضمن فصل الأشغال المختار وتُخصم من أموال المالك المخصصة للإنجاز'
      }
      size="lg"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="fund-expense-form" variant="primary" size="sm" loading={isSubmitting}>
            {type === 'refund' ? t.fund.typeRefund : t.fund.saveExpenseBtn}
          </Button>
        </>
      }
    >
      <form id="fund-expense-form" onSubmit={handleSubmit} noValidate className="space-y-4 text-start" dir={dir}>
        {formError && (
          <div className="p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)]" role="alert">
            {formError}
          </div>
        )}

        {/* Type Toggle: Expense vs Refund (hidden when settling debt) */}
        {!settlementTarget && (
        <div className="grid grid-cols-2 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-xs font-semibold">
          <button
            type="button"
            onClick={() => setType('expense')}
            className={`min-h-[34px] py-1.5 rounded-md cursor-pointer transition-colors ${
              type === 'expense'
                ? 'bg-[var(--surface)] text-[var(--bad)] shadow-xs border border-[var(--line)]'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            {t.fund.typeExpense}
          </button>
          <button
            type="button"
            onClick={() => setType('refund')}
            className={`min-h-[34px] py-1.5 rounded-md cursor-pointer transition-colors ${
              type === 'refund'
                ? 'bg-[var(--surface)] text-[var(--ok)] shadow-xs border border-[var(--line)]'
                : 'text-[var(--mute)] hover:text-[var(--ink)]'
            }`}
          >
            {t.fund.typeRefund}
          </button>
        </div>
        )}

        {/* Payment Mode Toggle: Full vs Partial/Credit */}
        {type === 'expense' && !settlementTarget && (
          <div className="grid grid-cols-2 p-1 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-xs font-semibold">
            <button
              type="button"
              onClick={() => setPaymentMode('full')}
              className={`min-h-[34px] py-1.5 rounded-md cursor-pointer transition-colors ${
                paymentMode === 'full'
                  ? 'bg-[var(--surface)] text-[var(--brand-text)] shadow-xs border border-[var(--line)]'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              {isFr ? 'Paiement intégral (100%)' : 'تسديد كلي فوري (100%)'}
            </button>
            <button
              type="button"
              onClick={() => setPaymentMode('credit')}
              className={`min-h-[34px] py-1.5 rounded-md cursor-pointer transition-colors ${
                paymentMode === 'credit'
                  ? 'bg-[var(--surface)] text-[var(--warn)] shadow-xs border border-[var(--line)]'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              {isFr ? 'Paiement partiel / À crédit' : 'دفعة جزئية / بالآجل (كريدي)'}
            </button>
          </div>
        )}

        {/* Chapter Selection + Cost Type */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="fund-exp-chapter" className="text-sm font-semibold text-[var(--ink)]">
                {t.fund.expenseChapterLabel} <span className="text-[var(--bad)]">*</span>
              </label>
              <button
                type="button"
                onClick={() => setShowNewChapter((v) => !v)}
                className="text-xs text-[var(--brand-text)] hover:underline font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3 h-3" weight="regular" />
                <span>{isFr ? 'Lot personnalisé' : 'فصل مخصص'}</span>
              </button>
            </div>
            <Select
              id="fund-exp-chapter"
              value={chapterCode}
              onChange={(e) => setChapterCode(e.target.value)}
              disabled={isSubmitting}
            >
              {activeChapterCodes.length > 0 ? (
                <>
                  <optgroup label={isFr ? 'Lots actifs sur ce chantier' : 'الفصول النشطة في هذه الورشة'}>
                    {activeChapterCodes.map((code) => {
                      const ch = availableChapters.find((c) => c.code === code);
                      if (!ch) return null;
                      return (
                        <option key={ch.code} value={ch.code}>
                          {getLocalizedChapterTitle(ch.code, ch.name, lang)}
                        </option>
                      );
                    })}
                  </optgroup>
                  <optgroup label={isFr ? 'Autres lots de travaux' : 'باقي فصول الأشغال'}>
                    {availableChapters
                      .filter((ch) => !activeChapterCodes.includes(ch.code))
                      .map((ch) => (
                        <option key={ch.code} value={ch.code}>
                          {getLocalizedChapterTitle(ch.code, ch.name, lang)}
                        </option>
                      ))}
                  </optgroup>
                </>
              ) : (
                availableChapters.map((ch) => (
                  <option key={ch.code} value={ch.code}>
                    {getLocalizedChapterTitle(ch.code, ch.name, lang)}
                  </option>
                ))
              )}
            </Select>
          </div>

          <div className="space-y-1.5">
            <span className="block text-sm font-semibold text-[var(--ink)]">
              {t.fund.expenseCostTypeLabel} <span className="text-[var(--bad)]">*</span>
            </span>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  if (costType !== 'materials') {
                    setCostType('materials');
                    setWorkerId('');
                  }
                }}
                className={`min-h-[40px] px-3 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                  costType === 'materials'
                    ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                {t.fund.expenseMaterials}
              </button>
              <button
                type="button"
                onClick={() => {
                  if (costType !== 'labor') {
                    setCostType('labor');
                    setWorkerId('');
                  }
                }}
                className={`min-h-[40px] px-3 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                  costType === 'labor'
                    ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                {t.fund.expenseLabor}
              </button>
            </div>
          </div>
        </div>

        {showNewChapter && (
          <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2">
            <span className="text-xs font-bold text-[var(--ink)] block">{t.fund.addChapterBtn}</span>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <Input
                type="text"
                placeholder={isFr ? 'Code (ex. 19)' : 'الرقم (مثال: 19)'}
                value={customChapterCode}
                onChange={(e) => setCustomChapterCode(e.target.value)}
                dir="ltr"
                className="font-mono"
              />
              <Input
                type="text"
                placeholder={isFr ? 'Intitulé du lot (ex. Piscine)' : 'اسم الفصل (مثال: تهيئة الحديقة)'}
                value={customChapterName}
                onChange={(e) => setCustomChapterName(e.target.value)}
                className="sm:col-span-2"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="secondary" onClick={() => setShowNewChapter(false)}>
                {t.common.cancel}
              </Button>
              <Button type="button" size="sm" variant="primary" loading={isSavingChapter} onClick={handleSaveCustomChapter}>
                {t.common.save}
              </Button>
            </div>
          </div>
        )}

        {/* Fast Lump-Sum vs Qty * UnitPrice Mode */}
        <div className="p-3 rounded-xl border border-[var(--line)] bg-[var(--surface-subtle)] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--ink)]">
              {isFr ? `Mode de saisie (${t.currency.symbolDzd})` : 'طريقة إدخال القيمة (دج)'}
            </span>
            <div className="inline-flex p-0.5 rounded-md bg-[var(--surface)] border border-[var(--line)] text-xs font-semibold">
              <button
                type="button"
                onClick={() => setEntryMode('lump')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  entryMode === 'lump'
                    ? 'bg-[var(--brand)] text-white'
                    : 'text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                {isFr ? 'Forfait direct' : 'مبلغ جزافي سريع'}
              </button>
              <button
                type="button"
                onClick={() => setEntryMode('unit_qty')}
                className={`px-2.5 py-1 rounded cursor-pointer ${
                  entryMode === 'unit_qty'
                    ? 'bg-[var(--brand)] text-white'
                    : 'text-[var(--mute)] hover:text-[var(--ink)]'
                }`}
              >
                {isFr ? 'Quantité × Prix unitaire' : 'الكمية × سعر الوحدة'}
              </button>
            </div>
          </div>

          {isCreditMode ? (
            <div className="space-y-3">
              {entryMode === 'lump' ? (
                <Field
                  label={
                    isFr
                      ? `1. Montant total convenu (${t.currency.symbolDzd}) *`
                      : '1. المبلغ الكلي للسلعة / الاتفاق (دج) *'
                  }
                  htmlFor="fund-exp-agreed-total"
                  required
                >
                  <Input
                    id="fund-exp-agreed-total"
                    type="number"
                    step="any"
                    min="0"
                    value={agreedTotalAmount}
                    onChange={(e) => {
                      setAgreedTotalAmount(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="80000"
                    className="text-base font-bold font-mono tabular-nums"
                    dir="ltr"
                    disabled={isSubmitting}
                  />
                  <MoneyInputHint amountDzd={numAgreedTotal} />
                </Field>
              ) : null}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field
                  label={
                    isFr
                      ? `2. Payé maintenant de la caisse (${t.currency.symbolDzd}) *`
                      : '2. الدفعة المسددة الآن من الصندوق (دج) *'
                  }
                  htmlFor="fund-exp-paid-now"
                  required
                >
                  <Input
                    id="fund-exp-paid-now"
                    type="number"
                    step="any"
                    min="0"
                    value={paidNowAmount}
                    onChange={(e) => {
                      setPaidNowAmount(e.target.value);
                      if (formError) setFormError('');
                    }}
                    placeholder="0"
                    className="text-base font-bold font-mono tabular-nums"
                    dir="ltr"
                    disabled={isSubmitting}
                  />
                  <MoneyInputHint amountDzd={numPaidNow} />
                </Field>

                <div className="p-3 rounded-lg border border-[var(--warn-line)] bg-[var(--warn-bg)] flex flex-col justify-center">
                  <span className="text-xs font-semibold text-[var(--warn)]">
                    {isFr ? '3. Solde restant dû' : '3. المتبقي في الذمة للمحل / الحرفي'}
                  </span>
                  <div className="text-base font-extrabold text-[var(--ink)] tabular-nums mt-0.5">
                    <Money amount={remainingCreditDebt} />
                  </div>
                </div>
              </div>
              <p className="text-xs text-[var(--mute)]">
                {isFr
                  ? 'Seul le montant payé maintenant est déduit de la caisse chantier ; le solde reste suivi sur le compte du fournisseur / artisan.'
                  : 'يُخصم من صندوق الورشة الآن المبلغ المسدد فعلياً فقط، ويُتابع الباقي كدين مستحق في حساب المحل / الحرفي.'}
              </p>
            </div>
          ) : entryMode === 'lump' ? (
            <Field label={t.fund.expenseAmountLabel} htmlFor="fund-exp-amount" required>
              <div className="flex items-stretch gap-2" dir={dir}>
                <Input
                  id="fund-exp-amount"
                  type="number"
                  step="any"
                  min="0"
                  value={amount}
                  onChange={(e) => {
                    setAmount(e.target.value);
                    if (formError) setFormError('');
                  }}
                  placeholder="0"
                  className="flex-1 text-lg font-bold font-mono tabular-nums"
                  dir="ltr"
                  disabled={isSubmitting}
                />
                <span className="shrink-0 min-h-[40px] px-3 inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] text-xs font-bold text-[var(--mute)]">
                  {t.currency.symbolDzd}
                </span>
              </div>
              <MoneyInputHint amountDzd={numAmount} />
            </Field>
          ) : (
            <div className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <Field label={t.fund.expenseUnitLabel} htmlFor="fund-exp-unit">
                  <Select
                    id="fund-exp-unit"
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    disabled={isSubmitting}
                  >
                    {EXPENSE_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {getLocalizedUnitLabel(u, lang)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field label={t.fund.expenseQtyLabel} htmlFor="fund-exp-qty">
                  <Input
                    id="fund-exp-qty"
                    type="number"
                    step="0.01"
                    min="0.01"
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    dir="ltr"
                    className="font-mono"
                    disabled={isSubmitting}
                  />
                </Field>
                <Field label={t.fund.expenseUnitPriceLabel} htmlFor="fund-exp-uprice">
                  <Input
                    id="fund-exp-uprice"
                    type="number"
                    step="1"
                    min="1"
                    value={unitPrice}
                    onChange={(e) => setUnitPrice(e.target.value)}
                    dir="ltr"
                    className="font-mono"
                    disabled={isSubmitting}
                  />
                </Field>
              </div>
              <div className="flex items-center justify-between text-xs pt-1 border-t border-[var(--line)]">
                <span className="text-[var(--mute)] font-semibold">
                  {isFr ? 'Total calculé :' : 'الإجمالي المحسوب:'}
                </span>
                <span className="font-bold text-sm text-[var(--brand-text)]">
                  <Money amount={computedFromQty} />
                </span>
              </div>
              <MoneyInputHint amountDzd={computedFromQty} />
            </div>
          )}
        </div>

        {/* Date & Voucher No */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={t.fund.expenseDateLabel} htmlFor="fund-exp-date" required>
            <Input
              id="fund-exp-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isSubmitting}
            />
          </Field>

          <Field
            label={`${t.fund.colVoucher} ${costType === 'materials' ? (isFr ? '(auto A01...)' : '(تلقائي A01...)') : ''}`}
            htmlFor="fund-exp-voucher"
          >
            <Input
              id="fund-exp-voucher"
              type="text"
              value={voucherNo}
              onChange={(e) => setVoucherNo(e.target.value)}
              placeholder={
                costType === 'materials'
                  ? isFr
                    ? 'Généré automatiquement si vide'
                    : 'يُولد تلقائياً إن تُرِك فارغاً'
                  : isFr
                  ? 'N° bon ou facture'
                  : 'رقم الوصل أو الفاتورة'
              }
              className="font-mono"
              dir="ltr"
              disabled={isSubmitting}
            />
          </Field>
        </div>

        <QuickAddWorkerSection
          workers={workers}
          selectedWorkerId={workerId}
          onSelectWorker={setWorkerId}
          onWorkerCreated={onRefreshWorkers}
          disabled={isSubmitting || Boolean(settlementTarget)}
          required={costType === 'labor' || isCreditMode}
          partyType={costType === 'materials' ? 'store' : 'craftsman'}
        />

        <Field label={t.fund.expenseDescLabel} htmlFor="fund-exp-desc" required>
          <Textarea
            id="fund-exp-desc"
            rows={2}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (formError) setFormError('');
            }}
            placeholder={
              costType === 'materials'
                ? isFr
                  ? 'Ex. : Achat 40 qx ciment, fer à béton 12mm, fournitures plomberie...'
                  : 'مثال: شراء 40 قنطار إسمنت، حديد تسليح 12مم، لوازم ترصيص...'
                : isFr
                ? 'Ex. : Main-d’œuvre maçon, avance travaux plomberie RDC...'
                : 'مثال: أجرة معلم بنّاء، تسبيق أشغال ترصيص الطابق الأرضي...'
            }
            disabled={isSubmitting}
          />
        </Field>

        <ReceiptPhotoUploader
          photoUrl={receiptPhotoUrl}
          onChange={setReceiptPhotoUrl}
          disabled={isSubmitting}
        />
      </form>
    </Dialog>
  );
};
