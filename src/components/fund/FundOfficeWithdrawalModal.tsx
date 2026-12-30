import React, { useState, useRef } from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import { Button } from '../ui/Button.tsx';
import { Money } from '../ui/Format.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { useToast } from '../ui/Toast.tsx';
import { api, newIdempotencyKey } from '../../services/api.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

import { getAlgeriaTodayIso } from '../../utils/money.ts';
interface FundOfficeWithdrawalModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileId: string;
  accruedOfficeFee: number;
  withdrawnOfficeFee: number;
  deferredOfficeFee: number;
  onSuccess: () => Promise<void> | void;
}

export const FundOfficeWithdrawalModal: React.FC<FundOfficeWithdrawalModalProps> = ({
  isOpen,
  onClose,
  fileId,
  accruedOfficeFee,
  withdrawnOfficeFee,
  deferredOfficeFee,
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

  const numAmount = Math.round(Number(amount) || 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let valid = true;
    if (numAmount <= 0) {
      setAmountError(
        isFr ? 'Veuillez saisir un montant valide supérieur à zéro' : 'يرجى إدخال مبلغ صحيح أكبر من الصفر'
      );
      valid = false;
    } else {
      setAmountError('');
    }
    if (!description.trim()) {
      setDescError(
        isFr ? 'Veuillez préciser le libellé du prélèvement' : 'يرجى كتابة بيان لاقتطاع أتعاب المكتب'
      );
      valid = false;
    } else {
      setDescError('');
    }
    if (!valid) return;

    setIsSubmitting(true);
    try {
      await api.addFundOfficeWithdrawal(fileId, {
        idempotencyKey: idemKeyRef.current,
        amountMinor: numAmount,
        date,
        paymentMethod: paymentMethod.trim() || undefined,
        description: description.trim(),
      });
      idemKeyRef.current = newIdempotencyKey();
      await onSuccess();
      toast.success(
        isFr ? 'Prélèvement des honoraires enregistré avec succès' : 'تم تسجيل اقتطاع أتعاب المكتب بنجاح'
      );
      setAmount('');
      setDescription('');
      onClose();
    } catch (err: any) {
      toast.error(
        err.message || (isFr ? 'Échec de l’enregistrement du prélèvement' : 'فشل تسجيل اقتطاع أتعاب المكتب')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={isFr ? 'Prélèvement honoraires du bureau' : 'اقتطاع أتعاب مكتب الدراسات'}
      description={
        isFr
          ? 'Enregistre un retrait effectif d’honoraires de suivi depuis la caisse chantier (sans impact sur les dépenses de travaux).'
          : 'تسجيل اقتطاع فعلي لأتعاب المتابعة لصالح مكتب الدراسات (لا يُحسب ضمن مصاريف الأشغال ولا يولّد نسبة متابعة إضافية).'
      }
      size="md"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="fund-withdrawal-form" variant="primary" size="sm" loading={isSubmitting}>
            {isFr ? 'Enregistrer le prélèvement' : 'تثبيت اقتطاع الأتعاب'}
          </Button>
        </>
      }
    >
      <form id="fund-withdrawal-form" onSubmit={handleSubmit} noValidate className="space-y-4 text-start" dir={dir}>
        {/* Helpful accrued vs withdrawn summary */}
        <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg space-y-2 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--mute)]">
              {isFr ? 'Honoraires acquis (sur travaux réels) :' : 'الأتعاب المستحقة (على المصاريف الفعلية):'}
            </span>
            <span className="font-mono font-bold text-[var(--ink)]">
              <Money amount={accruedOfficeFee} />
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[var(--mute)]">
              {isFr ? 'Déjà prélevé :' : 'المسحوب سابقاً:'}
            </span>
            <span className="font-mono font-bold text-[var(--ink)]">
              <Money amount={withdrawnOfficeFee} />
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-[var(--line)]">
            <span className="font-bold text-[var(--brand-text)]">
              {deferredOfficeFee >= 0
                ? isFr
                  ? 'Solde disponible à prélever :'
                  : 'المتاح للسحب حالياً:'
                : isFr
                ? 'Avance déjà prélevée :'
                : 'تسبيق مسحوب مسبقاً:'}
            </span>
            <span className="font-mono font-extrabold text-[var(--brand-text)]">
              <Money amount={Math.abs(deferredOfficeFee)} />
            </span>
          </div>
        </div>

        <Field
          label={isFr ? `Montant prélevé (${t.currency.symbolDzd})` : 'مبلغ الاقتطاع (دج)'}
          htmlFor="fund-withdrawal-amount"
          required
          error={amountError}
        >
          <div className="flex items-stretch gap-2" dir={dir}>
            <Input
              id="fund-withdrawal-amount"
              type="number"
              step="1"
              min="1"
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
          {numAmount > 0 && numAmount > Math.max(0, deferredOfficeFee) && (
            <p className="text-xs text-[var(--warn)] font-semibold mt-1">
              {isFr
                ? 'Remarque : ce montant dépasse les honoraires acquis à ce jour et sera comptabilisé comme avance sur honoraires.'
                : 'ملاحظة: هذا المبلغ يتجاوز الأتعاب المستحقة حالياً وسيُحتسب كتسبيق أتعاب للمكتب.'}
            </p>
          )}
        </Field>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={isFr ? 'Date du prélèvement' : 'تاريخ الاقتطاع'} htmlFor="fund-withdrawal-date" required>
            <Input
              id="fund-withdrawal-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isSubmitting}
            />
          </Field>

          <Field label={isFr ? 'Mode / Lieu de règlement' : 'طريقة / مكان الاقتطاع'} htmlFor="fund-withdrawal-method">
            <Select
              id="fund-withdrawal-method"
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
              <option value={isFr ? 'Retrait bureau' : 'سحب مباشر بالمكتب'}>
                {isFr ? 'Retrait bureau' : 'سحب مباشر بالمكتب'}
              </option>
            </Select>
          </Field>
        </div>

        <Field
          label={isFr ? 'Libellé / Justification' : 'بيان الاقتطاع'}
          htmlFor="fund-withdrawal-desc"
          required
          error={descError}
        >
          <Textarea
            id="fund-withdrawal-desc"
            rows={2}
            hasError={Boolean(descError)}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (descError) setDescError('');
            }}
            placeholder={
              isFr
                ? 'Ex. : Prélèvement honoraires de suivi — tranche 1'
                : 'مثال: اقتطاع جزء من أتعاب المتابعة — الدفعة الأولى'
            }
            disabled={isSubmitting}
          />
        </Field>
      </form>
    </Dialog>
  );
};
