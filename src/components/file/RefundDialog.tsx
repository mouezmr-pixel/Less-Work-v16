import React, { useEffect, useRef, useState } from 'react';
import type { FileItem } from '../../types/index.ts';
import { getAlgeriaTodayIso, type BalanceSummary } from '../../utils/money.ts';
import { api, newIdempotencyKey } from '../../services/api.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Textarea } from '../ui/Field.tsx';
import { Money } from '../ui/Format.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';

interface RefundDialogProps {
  file: FileItem;
  balance: BalanceSummary;
  isOpen: boolean;
  onClose: () => void;
  onRefresh: () => Promise<void> | void;
}

/** Gives back all or part of what the office owes the client. The server decides what is allowed. */
export const RefundDialog: React.FC<RefundDialogProps> = ({ file, balance, isOpen, onClose, onRefresh }) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const owed = balance.overpaidAmount;
  const today = getAlgeriaTodayIso();
  const [amount, setAmount] = useState('');
  const [date, setDate] = useState(today);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  // One key per refund: a double click or a retry after a lost answer never pays twice
  const idemKey = useRef(newIdempotencyKey());

  useEffect(() => {
    if (!isOpen) return;
    setAmount(String(owed));
    setDate(getAlgeriaTodayIso());
    setNotes('');
    setError('');
    idemKey.current = newIdempotencyKey();
  }, [isOpen]);

  const value = Number(amount) || 0;
  const isEarlierMonth = date !== '' && date.slice(0, 7) < today.slice(0, 7);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!(value > 0) || value > owed) {
      setError(
        isFr
          ? 'Saisissez un montant supérieur à zéro et ne dépassant pas le montant dû au client.'
          : 'أدخل مبلغًا أكبر من الصفر ولا يتجاوز المستحق للزبون.'
      );
      return;
    }
    setError('');
    setIsSaving(true);
    try {
      await api.refundClient(file.id, { amount: value, date, notes: notes.trim() || undefined, idempotencyKey: idemKey.current });
      await onRefresh();
      toast.success(isFr ? 'Remboursement enregistré' : 'تم تسجيل الإرجاع');
      onClose();
    } catch (err: any) {
      // No status = the answer was lost, so the refund may already be recorded; the same key makes a retry safe
      setError(
        err.status
          ? err.message
          : isFr
          ? 'Pas de réponse du serveur. Réessayez : le montant ne sera pas enregistré deux fois.'
          : 'لم تصل إجابة الخادم. أعد المحاولة: لن يُسجل المبلغ مرتين.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={isFr ? 'Rembourser le client' : 'إرجاع مبلغ للزبون'}
      description={
        isFr
          ? 'Le contrat reste en vigueur : rembourser n’annule pas le dossier.'
          : 'العقد يبقى ساريًا: إرجاع المال لا يلغي الملف.'
      }
      size="md"
      footer={
        <>
          <Button type="button" variant="secondary" size="sm" onClick={onClose} disabled={isSaving}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="refund-form" variant="primary" size="sm" loading={isSaving}>
            {isFr ? 'Enregistrer le remboursement' : 'تسجيل الإرجاع'}
          </Button>
        </>
      }
    >
      <form id="refund-form" onSubmit={handleSubmit} noValidate className="space-y-4">
        <div className="p-3 rounded-lg bg-[var(--info-bg)] border border-[var(--info-line)] text-xs space-y-1">
          <div className="flex items-center justify-between gap-2 font-bold text-[var(--ink)]">
            <span>{isFr ? 'Dû au client' : 'المستحق للزبون'}</span>
            <Money amount={owed} />
          </div>
          {balance.refundedAmount > 0 && (
            <div className="flex items-center justify-between gap-2 text-[var(--mute)]">
              <span>{isFr ? 'Déjà remboursé' : 'أُرجع سابقًا'}</span>
              <Money amount={balance.refundedAmount} />
            </div>
          )}
          <div className="flex items-center justify-between gap-2 text-[var(--mute)]">
            <span>{isFr ? 'Restera dû après ce remboursement' : 'يبقى للزبون بعد هذا الإرجاع'}</span>
            <Money amount={Math.max(0, owed - value)} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Field label={isFr ? 'Montant remboursé (DA)' : 'المبلغ المُرجع (دج)'} htmlFor="refund-amount" required error={error}>
            <Input
              id="refund-amount"
              type="number"
              min="1"
              max={owed}
              step="1"
              required
              hasError={Boolean(error)}
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              className="font-mono font-bold"
              dir="ltr"
            />
            <MoneyInputHint amountDzd={amount} />
          </Field>
          <Field label={isFr ? 'Date de remise au client' : 'تاريخ تسليم المال للزبون'} htmlFor="refund-date" required>
            <Input id="refund-date" type="date" required max={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
        </div>
        {isEarlierMonth && (
          <p className="text-xs text-[var(--warn)]">
            {isFr
              ? 'Cette date appartient à un mois passé : la trésorerie et la TVA de ce mois changeront.'
              : 'هذا التاريخ في شهر سابق: ستتغير خزينة ذلك الشهر وTVA الخاصة به.'}
          </p>
        )}
        <Field label={t.common.notes} htmlFor="refund-notes">
          <Textarea id="refund-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </form>
    </Dialog>
  );
};
