import React, { useState, useRef, useEffect } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import { Button } from '../ui/Button.tsx';
import { Money } from '../ui/Format.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { useToast } from '../ui/Toast.tsx';
import { api, newIdempotencyKey } from '../../services/api.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

import { getAlgeriaTodayIso } from '../../utils/money.ts';
interface FundOwnerRefundModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileId: string;
  actualCashInFund: number;
  onSuccess: () => Promise<void> | void;
}

export const FundOwnerRefundModal: React.FC<FundOwnerRefundModalProps> = ({
  isOpen,
  onClose,
  fileId,
  actualCashInFund,
  onSuccess,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const idemKeyRef = useRef<string>(newIdempotencyKey());

  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(getAlgeriaTodayIso());
  const [paymentMethod, setPaymentMethod] = useState(isFr ? 'Espèces (Caisse)' : 'نقداً من الصندوق');
  const [description, setDescription] = useState('');
  const [amountError, setAmountError] = useState('');
  const [descError, setDescError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setAmount('');
      setDescription('');
      setAmountError('');
      setDescError('');
    }
  }, [isOpen]);

  const numAmount = Math.round(Number(amount) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let valid = true;
    if (numAmount <= 0) {
      setAmountError(
        isFr ? 'Veuillez saisir un montant valide supérieur à zéro' : 'يرجى إدخال مبلغ صحيح أكبر من الصفر'
      );
      valid = false;
    } else if (numAmount > actualCashInFund) {
      setAmountError(
        isFr
          ? 'Le montant dépasse la liquidité disponible en caisse'
          : 'المبلغ يتجاوز السيولة الفعلية المتبقية في الصندوق'
      );
      valid = false;
    } else {
      setAmountError('');
    }
    if (!description.trim()) {
      setDescError(
        isFr ? 'Veuillez préciser le motif du remboursement' : 'يرجى كتابة بيان إرجاع الفائض للمالك'
      );
      valid = false;
    } else {
      setDescError('');
    }
    if (!valid) return;

    setIsSubmitting(true);
    try {
      await api.addFundOwnerRefund(fileId, {
        idempotencyKey: idemKeyRef.current,
        amountMinor: numAmount,
        date,
        paymentMethod: paymentMethod.trim() || undefined,
        description: description.trim(),
      });
      idemKeyRef.current = newIdempotencyKey();
      await onSuccess();
      toast.success(
        isFr ? 'Remboursement du reliquat enregistré' : 'تم تسجيل إرجاع فائض السيولة للمالك بنجاح'
      );
      onClose();
    } catch (err: any) {
      toast.error(
        err.message || (isFr ? 'Échec de l’enregistrement du remboursement' : 'فشل تسجيل إرجاع الفائض للمالك')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={isFr ? 'Rembourser le reliquat au maître d’ouvrage' : 'إرجاع فائض السيولة للمالك'}
      description={
        isFr
          ? 'Restitue un surplus de liquidité au client. Ne compte pas comme dépense de travaux et ne génère pas d’honoraires.'
          : 'إرجاع فائض السيولة المتبقي في الصندوق إلى المالك (لا يُحتسب ضمن مصاريف الأشغال ولا يولّد أتعاب متابعة).'
      }
      size="md"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="fund-owner-refund-form" variant="primary" size="sm" loading={isSubmitting}>
            {isFr ? 'Confirmer le remboursement' : 'تثبيت إرجاع الفائض'}
          </Button>
        </>
      }
    >
      <form id="fund-owner-refund-form" onSubmit={handleSubmit} noValidate className="space-y-4 text-start" dir={dir}>
        <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg flex items-center justify-between gap-2 text-xs">
          <span className="text-[var(--mute)] font-semibold">
            {isFr
              ? 'Disponible à restituer (dettes et honoraires déduits) :'
              : 'المتاح للإرجاع (بعد ديون الموردين وأتعاب المكتب):'}
          </span>
          <div className="flex items-center gap-2">
            <span className="font-mono font-extrabold text-[var(--ok)]">
              <Money amount={actualCashInFund} />
            </span>
            {actualCashInFund > 0 && (
              <button
                type="button"
                onClick={() => setAmount(String(actualCashInFund))}
                className="text-xs font-bold text-[var(--brand-text)] hover:underline cursor-pointer"
              >
                {isFr ? 'Tout' : 'كامل الفائض'}
              </button>
            )}
          </div>
        </div>

        <Field
          label={isFr ? `Montant restitué (${t.currency.symbolDzd})` : 'المبلغ المرجَع للمالك (دج)'}
          htmlFor="fund-owner-refund-amount"
          required
          error={amountError}
        >
          <div className="flex items-stretch gap-2" dir={dir}>
            <Input
              id="fund-owner-refund-amount"
              type="number"
              step="1"
              min="1"
              max={Math.max(1, actualCashInFund)}
              hasError={Boolean(amountError)}
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                if (amountError) setAmountError('');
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

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={isFr ? 'Date de restitution' : 'تاريخ الإرجاع'} htmlFor="fund-owner-refund-date" required>
            <Input
              id="fund-owner-refund-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isSubmitting}
            />
          </Field>

          <Field label={isFr ? 'Mode de restitution' : 'طريقة الإرجاع'} htmlFor="fund-owner-refund-method">
            <Select
              id="fund-owner-refund-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              disabled={isSubmitting}
            >
              <option value={isFr ? 'Espèces (Caisse)' : 'نقداً من الصندوق'}>
                {isFr ? 'Espèces (Caisse)' : 'نقداً من الصندوق'}
              </option>
              <option value={isFr ? 'Virement bancaire' : 'تحويل بنكي'}>
                {isFr ? 'Virement bancaire' : 'تحويل بنكي'}
              </option>
              <option value={isFr ? 'Chèque' : 'شيك'}>
                {isFr ? 'Chèque' : 'شيك'}
              </option>
            </Select>
          </Field>
        </div>

        <Field
          label={isFr ? 'Libellé / Motif' : 'بيان إرجاع الفائض'}
          htmlFor="fund-owner-refund-desc"
          required
          error={descError}
        >
          <Textarea
            id="fund-owner-refund-desc"
            rows={2}
            hasError={Boolean(descError)}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (descError) setDescError('');
            }}
            placeholder={
              isFr
                ? 'Ex. : Restitution du reliquat de fin de chantier au maître d’ouvrage'
                : 'مثال: إرجاع فائض السيولة المتبقي عند نهاية الأشغال للمالك'
            }
            disabled={isSubmitting}
          />
        </Field>
      </form>
    </Dialog>
  );
};
