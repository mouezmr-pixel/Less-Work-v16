import React, { useState, useEffect } from 'react';
import { FundEntry, FundChapter, FundCostType, Worker } from '../../types/index.ts';
import {
  EXPENSE_UNITS,
  getAllFileChapters,
  getLocalizedChapterTitle,
  getLocalizedUnitLabel,
} from '../../utils/fund.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { Money } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

import { getAlgeriaTodayIso } from '../../utils/money.ts';
export interface FundEntryCorrectionPayload {
  amountMinor: number;
  date: string;
  description: string;
  feePercent?: number;
  chapterCode?: string;
  costType?: FundCostType;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  voucherNo?: string;
  paymentMethod?: string;
  workerId?: string;
  reason?: string;
}

interface FundEntryCorrectionModalProps {
  target: FundEntry | null;
  chapters?: FundChapter[];
  workers: Worker[];
  onClose: () => void;
  onConfirm: (entryId: string, payload: FundEntryCorrectionPayload) => Promise<void>;
}

export const FundEntryCorrectionModal: React.FC<FundEntryCorrectionModalProps> = ({
  target,
  chapters,
  workers,
  onClose,
  onConfirm,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState('');
  const [description, setDescription] = useState('');
  const [chapterCode, setChapterCode] = useState('02');
  const [costType, setCostType] = useState<FundCostType>('materials');
  const [unit, setUnit] = useState('ج');
  const [quantity, setQuantity] = useState('1');
  const [unitPrice, setUnitPrice] = useState('');
  const [voucherNo, setVoucherNo] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('');
  const [workerId, setWorkerId] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const availableChapters = getAllFileChapters(chapters);

  useEffect(() => {
    if (!target) return;
    setAmount(String(target.amountMinor || ''));
    setDate(target.date || getAlgeriaTodayIso());
    setDescription(target.description || '');
    setChapterCode(target.chapterCode || '02');
    setCostType(target.costType || (target.category === 'labor' ? 'labor' : 'materials'));
    setUnit(target.unit || 'ج');
    setQuantity(String(target.quantity || 1));
    setUnitPrice(target.unitPrice ? String(target.unitPrice) : '');
    setVoucherNo(target.voucherNo || '');
    setPaymentMethod(target.paymentMethod || '');
    setWorkerId(target.workerId || '');
    setReason('');
    setError('');
  }, [target]);

  if (!target) return null;

  const isDeposit = target.type === 'deposit';
  const isOfficeWithdrawal = target.type === 'office_withdrawal';
  const isOwnerRefund = target.type === 'owner_refund';
  const isCashMovementOnly = isOfficeWithdrawal || isOwnerRefund;
  const isConstructionEntry = !isDeposit && !isCashMovementOnly;
  const numAmount = Math.round(Number(amount) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (numAmount < 0 || (numAmount === 0 && !target.isCreditPurchase)) {
      setError(
        isFr ? 'Veuillez saisir un montant valide supérieur à zéro' : 'يرجى إدخال مبلغ صحيح أكبر من الصفر'
      );
      return;
    }
    if (!date.trim() || !description.trim()) {
      setError(
        isFr ? 'La date et la désignation sont obligatoires' : 'التاريخ والبيان مطلوبان'
      );
      return;
    }
    if (isConstructionEntry && costType === 'labor' && !workerId) {
      setError(
        isFr
          ? 'Veuillez sélectionner un intervenant pour une dépense de main-d’œuvre'
          : 'تحديد الحرفي إلزامي لليد العاملة'
      );
      return;
    }

    setError('');
    setIsSubmitting(true);
    try {
      await onConfirm(target.id, {
        amountMinor: numAmount,
        date: date.trim(),
        description: description.trim(),
        ...(isDeposit ? { feePercent: target.feePercent ?? 0 } : {}),
        ...(isCashMovementOnly ? { paymentMethod: paymentMethod.trim() || undefined } : {}),
        ...(isConstructionEntry
          ? {
              chapterCode,
              costType,
              unit,
              quantity: Number(quantity) > 0 ? Number(quantity) : 1,
              unitPrice: Number(unitPrice) > 0 ? Number(unitPrice) : undefined,
              voucherNo: voucherNo.trim() || undefined,
              workerId: workerId || undefined,
            }
          : {}),
        reason: reason.trim() || undefined,
      });
      onClose();
    } catch (err: any) {
      setError(err.message || (isFr ? 'Échec de la correction' : 'فشل تصحيح القيد'));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={Boolean(target)}
      onClose={onClose}
      title={t.fund.correctModalTitle}
      description={
        isFr
          ? 'Annule l’écriture erronée et enregistre la version corrigée à la date du jour. La période d’origine garde ses chiffres.'
          : 'يُبطل القيد الخاطئ ويسجل القيد المصحح بتاريخ اليوم. تبقى أرقام الفترة الأصلية كما هي.'
      }
      size="md"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="fund-correct-form" variant="primary" size="sm" loading={isSubmitting}>
            {t.fund.confirmCorrectBtn}
          </Button>
        </>
      }
    >
      <form id="fund-correct-form" onSubmit={handleSubmit} className="space-y-4 text-start" dir={dir}>
        <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs flex items-center justify-between gap-2">
          <span className="text-[var(--mute)]">{t.fund.previousEntryLabel}:</span>
          <span className="font-mono font-bold text-[var(--bad)] line-through">
            <Money amount={target.amountMinor} />
          </span>
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)]" role="alert">
            {error}
          </div>
        )}

        <Field label={t.fund.correctedAmountLabel} htmlFor="fund-correct-amount" required>
          <Input
            id="fund-correct-amount"
            type="number"
            min={target.isCreditPurchase ? "0" : "1"}
            step="1"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="text-base font-bold font-mono tabular-nums"
            dir="ltr"
            disabled={isSubmitting}
          />
          <MoneyInputHint amountDzd={numAmount} />
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={t.common.date} htmlFor="fund-correct-date" required>
            <Input
              id="fund-correct-date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isSubmitting}
            />
          </Field>

          {!isDeposit && (
            <Field label={t.fund.colVoucher} htmlFor="fund-correct-voucher">
              <Input
                id="fund-correct-voucher"
                type="text"
                value={voucherNo}
                onChange={(e) => setVoucherNo(e.target.value)}
                dir="ltr"
                className="font-mono"
                disabled={isSubmitting}
              />
            </Field>
          )}
        </div>

        {isCashMovementOnly && (
          <Field label={isFr ? 'Mode / Lieu de règlement' : 'طريقة / مكان التسوية'} htmlFor="fund-correct-method">
            <Input
              id="fund-correct-method"
              type="text"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              disabled={isSubmitting}
            />
          </Field>
        )}

        {isConstructionEntry && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t.fund.expenseChapterLabel} htmlFor="fund-correct-chapter">
              <Select
                id="fund-correct-chapter"
                value={chapterCode}
                onChange={(e) => setChapterCode(e.target.value)}
                disabled={isSubmitting}
              >
                {availableChapters.map((ch) => (
                  <option key={ch.code} value={ch.code}>
                    {ch.code} — {getLocalizedChapterTitle(ch.code, ch.name, lang)}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label={t.fund.expenseCostTypeLabel} htmlFor="fund-correct-costtype">
              <Select
                id="fund-correct-costtype"
                value={costType}
                onChange={(e) => setCostType(e.target.value as FundCostType)}
                disabled={isSubmitting}
              >
                <option value="materials">{t.fund.expenseMaterials}</option>
                <option value="labor">{t.fund.expenseLabor}</option>
              </Select>
            </Field>
          </div>
        )}

        {isConstructionEntry && costType === 'labor' && (
          <Field label={t.fund.expenseWorkerLabel} htmlFor="fund-correct-worker" required>
            <Select
              id="fund-correct-worker"
              value={workerId}
              onChange={(e) => setWorkerId(e.target.value)}
              disabled={isSubmitting}
            >
              <option value="">{isFr ? 'Choisir...' : 'اختر الحرفي...'}</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </Select>
          </Field>
        )}

        {isConstructionEntry && (
          <div className="grid grid-cols-3 gap-2">
            <Field label={t.fund.expenseUnitLabel} htmlFor="fund-correct-unit">
              <Select
                id="fund-correct-unit"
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
            <Field label={t.fund.expenseQtyLabel} htmlFor="fund-correct-qty">
              <Input
                id="fund-correct-qty"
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
            <Field label={t.fund.expenseUnitPriceLabel} htmlFor="fund-correct-uprice">
              <Input
                id="fund-correct-uprice"
                type="number"
                step="1"
                min="0"
                value={unitPrice}
                onChange={(e) => setUnitPrice(e.target.value)}
                dir="ltr"
                className="font-mono"
                disabled={isSubmitting}
              />
            </Field>
          </div>
        )}

        <Field label={t.fund.colDescription} htmlFor="fund-correct-desc" required>
          <Textarea
            id="fund-correct-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            disabled={isSubmitting}
          />
        </Field>

        <Field label={t.fund.correctionReasonLabel} htmlFor="fund-correct-reason">
          <Input
            id="fund-correct-reason"
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={
              isFr ? 'Ex. : Erreur de zéro (Dinar / Centime)...' : 'مثال: خطأ إدخال أصفار إضافية (دج/سنتيم)...'
            }
            disabled={isSubmitting}
          />
        </Field>
      </form>
    </Dialog>
  );
};
