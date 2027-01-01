import React, { useState, useEffect } from 'react';
import { FundEntry } from '../../types/index.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Button } from '../ui/Button.tsx';
import { Money } from '../ui/Format.tsx';
import { Field, Textarea } from '../ui/Field.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface FundReversalModalProps {
  target: FundEntry | null;
  onClose: () => void;
  onConfirm: (entryId: string, reason: string) => Promise<void>;
}

export const FundReversalModal: React.FC<FundReversalModalProps> = ({
  target,
  onClose,
  onConfirm,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    setReason('');
    setReasonError('');
  }, [target?.id]);

  if (!target) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setReasonError(isFr ? 'Veuillez saisir le motif d’extourne obligatoire' : 'يرجى كتابة سبب الإلغاء الإلزامي');
      return;
    }
    setReasonError('');
    setIsSubmitting(true);
    try {
      await onConfirm(target.id, reason.trim());
      setReason('');
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={Boolean(target)}
      onClose={onClose}
      title={t.fund.reversalModalTitle}
      description={
        isFr
          ? 'Les écritures de caisse ne sont jamais supprimées : une écriture d’extourne datée d’aujourd’hui corrige le solde, et la période d’origine garde ses chiffres. Motif obligatoire.'
          : 'لا تُحذف الحركات: يُسجَّل قيد عكسي بتاريخ اليوم يصحح الرصيد، وتبقى أرقام الفترة الأصلية كما هي. السبب إلزامي.'
      }
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="fund-reversal-form" variant="danger" size="sm" loading={isSubmitting}>
            {t.fund.confirmReversalBtn}
          </Button>
        </>
      }
    >
      <form id="fund-reversal-form" onSubmit={handleSubmit} noValidate className="space-y-4 text-start" dir={dir}>
        <div className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg space-y-1 text-xs">
          <span className="font-bold text-[var(--bad)] block">
            {isFr ? 'Écriture à extourner :' : 'بيانات الحركة المراد إلغاؤها:'}
          </span>
          <p className="text-[var(--ink)] font-semibold">{target.description}</p>
          <div className="flex items-center gap-2 pt-1 font-bold">
            <span className="text-[var(--mute)]">{t.fund.colAmount} :</span>
            <span className="text-[var(--bad)] font-mono tabular-nums">
              <Money amount={target.amountMinor} />
            </span>
          </div>
        </div>

        <Field label={t.fund.reversalReasonLabel} htmlFor="fund-reversal-reason" required error={reasonError}>
          <Textarea
            id="fund-reversal-reason"
            rows={3}
            hasError={Boolean(reasonError)}
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              if (reasonError) setReasonError('');
            }}
            placeholder={
              isFr
                ? 'Ex. : Erreur de saisie de montant / double bon / facture annulée...'
                : 'مثال: خطأ في إدخال المبلغ / وصل مكرر / تم استرجاع الفاتورة...'
            }
            disabled={isSubmitting}
          />
        </Field>
      </form>
    </Dialog>
  );
};
