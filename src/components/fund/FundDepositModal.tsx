import React, { useState, useRef } from 'react';
import { Printer } from '@phosphor-icons/react';
import { Dialog } from '../ui/Dialog.tsx';
import { Button } from '../ui/Button.tsx';
import { Money } from '../ui/Format.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { calculateDepositSplit } from '../../utils/fund.ts';
import { useToast } from '../ui/Toast.tsx';
import { api, newIdempotencyKey } from '../../services/api.ts';
import { ServiceSnapshot } from '../../types/index.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';

import { getAlgeriaTodayIso } from '../../utils/money.ts';
interface FundDepositModalProps {
  isOpen: boolean;
  onClose: () => void;
  fileId: string;
  serviceSnapshot?: ServiceSnapshot;
  onSuccess: () => Promise<void> | void;
  onSuccessAndPrint?: (entryId: string) => void;
}

export const FundDepositModal: React.FC<FundDepositModalProps> = ({
  isOpen,
  onClose,
  fileId,
  serviceSnapshot,
  onSuccess,
  onSuccessAndPrint,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [amount, setAmount] = useState('');
  const idemKeyRef = useRef<string>(newIdempotencyKey());
  const [date, setDate] = useState(getAlgeriaTodayIso());
  const [remittedBy, setRemittedBy] = useState('');
  const [paymentMethod, setPaymentMethod] = useState('cash_office');
  const [description, setDescription] = useState('');
  const [amountError, setAmountError] = useState('');
  const [descError, setDescError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const numAmount = Number(amount) || 0;

  const submitDeposit = async (andPrint: boolean) => {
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
        isFr ? 'Veuillez préciser le libellé du versement' : 'يرجى كتابة بيان للدفعة المستلمة'
      );
      valid = false;
    } else {
      setDescError('');
    }
    if (!valid) return;

    setIsSubmitting(true);
    try {
      const created = await api.addFundDeposit(fileId, {
        idempotencyKey: idemKeyRef.current,
        amountMinor: numAmount,
        date,
        description: description.trim(),
        remittedBy: remittedBy.trim() || undefined,
        paymentMethod,
      });
      idemKeyRef.current = newIdempotencyKey();
      await onSuccess();
      toast.success(t.fund.toastDepositAdded);
      setAmount('');
      setRemittedBy('');
      setDescription('');
      onClose();
      if (andPrint && created?.id && onSuccessAndPrint) {
        onSuccessAndPrint(created.id);
      }
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’enregistrement du versement' : 'فشل تسجيل الدفعة'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await submitDeposit(false);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t.fund.depositModalTitle}
      description={
        isFr
          ? 'Avance financière versée par le maître d’ouvrage au profit de la caisse chantier selon les termes du contrat'
          : 'إيداع مالي من المالك يُوجّه لصندوق تنفيذ الأشغال وفقاً لقواعد اتفاقية المشروع'
      }
      size="md"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          {onSuccessAndPrint && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              loading={isSubmitting}
              onClick={() => submitDeposit(true)}
              icon={<Printer className="w-4 h-4" weight="regular" />}
            >
              {isFr ? 'Encaisser & Imprimer reçu' : 'إيداع وطباعة وصل الاستلام'}
            </Button>
          )}
          <Button type="submit" form="fund-deposit-form" variant="primary" size="sm" loading={isSubmitting}>
            {t.fund.saveDepositBtn}
          </Button>
        </>
      }
    >
      <form id="fund-deposit-form" onSubmit={handleSubmit} noValidate className="space-y-4 text-start" dir={dir}>
        <Field label={t.fund.depositAmountLabel} htmlFor="fund-deposit-amount" required error={amountError}>
          <div className="flex items-stretch gap-2" dir={dir}>
            <Input
              id="fund-deposit-amount"
              type="number"
              step="any"
              min="0"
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

        {/* Pure Owner Cash Inflow Explanation */}
        <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg text-xs text-[var(--mute)] leading-relaxed">
          {isFr
            ? 'L’intégralité de l’avance versée par le maître d’ouvrage est créditée directement dans la caisse chantier. Les honoraires de suivi sont calculés sur les dépenses réelles et prélevés séparément.'
            : 'يُودَع كامل مبلغ الدفعة في صندوق الورشة مباشرة دون اقتطاع مسبق؛ وتُحتسب أتعاب المتابعة تلقائياً على المصاريف الفعلية وتُسجل اقتطاعات المكتب بشكل مستقل.'}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={t.fund.depositDateLabel} htmlFor="fund-deposit-date" required>
            <Input
              id="fund-deposit-date"
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              disabled={isSubmitting}
            />
          </Field>
          <Field
            label={isFr ? 'Mode / Lieu de réception' : 'طريقة / مكان الاستلام'}
            htmlFor="fund-deposit-method"
          >
            <Select
              id="fund-deposit-method"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              disabled={isSubmitting}
            >
              <option value="cash_office">{isFr ? 'Espèces au cabinet' : 'نقداً بالمكتب'}</option>
              <option value="cash_site">{isFr ? 'Espèces sur chantier' : 'نقداً بالورشة'}</option>
              <option value="bank_transfer">{isFr ? 'Virement bancaire' : 'تحويل بنكي'}</option>
              <option value="cheque">{isFr ? 'Chèque bancaire' : 'شيك بنكي'}</option>
              <option value="ccp">{isFr ? 'CCP / BaridiMob' : 'CCP / بريدي موب'}</option>
            </Select>
          </Field>
        </div>

        <Field
          label={isFr ? 'Remis par (si différent du client)' : 'المُسلِّم الفعلي للمبلغ (إن كان غير المالك)'}
          htmlFor="fund-deposit-remitted-by"
        >
          <Input
            id="fund-deposit-remitted-by"
            type="text"
            value={remittedBy}
            onChange={(e) => setRemittedBy(e.target.value)}
            placeholder={isFr ? 'Optionnel — défaut : nom du client' : 'اختياري — يُعتمد اسم المالك تلقائياً إن تُرك فارغاً'}
            disabled={isSubmitting}
          />
        </Field>

        <Field label={t.fund.depositDescLabel} htmlFor="fund-deposit-desc" required error={descError}>
          <Textarea
            id="fund-deposit-desc"
            rows={2}
            hasError={Boolean(descError)}
            value={description}
            onChange={(e) => {
              setDescription(e.target.value);
              if (descError) setDescError('');
            }}
            placeholder={t.fund.depositDescPlaceholder}
            disabled={isSubmitting}
          />
        </Field>
      </form>
    </Dialog>
  );
};
