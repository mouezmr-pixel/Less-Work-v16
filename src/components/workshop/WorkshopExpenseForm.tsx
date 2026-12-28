import React, { useState, useRef } from 'react';
import { Camera, Trash, Warning, Check } from '@phosphor-icons/react';
import { Button } from '../ui/Button.tsx';
import { Money } from '../ui/Format.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { scaleImageToMax1000px } from '../fund/ReceiptPhotoUploader.tsx';

import { getAlgeriaTodayIso } from '../../utils/money';
export interface WorkshopExpenseData {
  amount: number;
  category: string;
  referenceNo?: string;
  notes?: string;
  date: string;
  fileId?: string;
  receiptPhotoUrl?: string;
  receiptFileName?: string;
}

interface ExistingExpenseRecord {
  referenceNo?: string;
  amount: number;
  date: string;
}

interface WorkshopExpenseFormProps {
  existingExpenses?: ExistingExpenseRecord[];
  workshopFiles?: Array<{ id: string; code: string; title: string }>;
  defaultFileId?: string;
  onSubmit: (data: WorkshopExpenseData) => Promise<void> | void;
  onCancel?: () => void;
  isSubmitting?: boolean;
}

export const WorkshopExpenseForm: React.FC<WorkshopExpenseFormProps> = ({
  existingExpenses = [],
  workshopFiles = [],
  defaultFileId = '',
  onSubmit,
  onCancel,
  isSubmitting = false,
}) => {
  const { t, lang, dir } = useLanguage();

  const categories =
    lang === 'fr'
      ? [
          { id: 'materials', label: 'Matériaux & Bois' },
          { id: 'labor', label: 'Main-d’œuvre & Journées' },
          { id: 'rental', label: 'Location matériel / engins' },
          { id: 'transport', label: 'Transport & Livraison' },
          { id: 'hardware', label: 'Quincaillerie & Fournitures' },
          { id: 'other', label: 'Autres frais' },
        ]
      : [
          { id: 'materials', label: 'مواد بناء وخشب' },
          { id: 'labor', label: 'يد عاملة ويوميات' },
          { id: 'rental', label: 'كراء عتاد وآلات' },
          { id: 'transport', label: 'نقل وتوصيل' },
          { id: 'hardware', label: 'لوازم ومستهلكات' },
          { id: 'other', label: 'مصاريف أخرى' },
        ];

  const [amount, setAmount] = useState('');
  const [amountError, setAmountError] = useState('');
  const [category, setCategory] = useState(categories[0].id);
  const [referenceNo, setReferenceNo] = useState('');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(getAlgeriaTodayIso());
  const [selectedFileId, setSelectedFileId] = useState(defaultFileId);
  const [receiptPhotoUrl, setReceiptPhotoUrl] = useState<string | null>(null);
  const [receiptFileName, setReceiptFileName] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const numericAmount = Number(amount) || 0;

  const isDuplicate = existingExpenses.some((exp) => {
    const cleanRef = referenceNo.trim();
    if (cleanRef && exp.referenceNo && exp.referenceNo.trim().toLowerCase() === cleanRef.toLowerCase()) {
      return true;
    }
    return numericAmount > 0 && exp.amount === numericAmount && exp.date === date;
  });

  const handlePhotoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setReceiptFileName(file.name);
      // Always downscale (max 1000px JPEG): the server only accepts small inline images
      scaleImageToMax1000px(file)
        .then((url) => setReceiptPhotoUrl(url))
        .catch(() => {
          setReceiptPhotoUrl(null);
          setReceiptFileName(null);
        });
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (numericAmount <= 0) {
      setAmountError(lang === 'fr' ? 'Veuillez saisir un montant valide (> 0)' : 'يرجى إدخال مبلغ مصروف صحيح أكبر من الصفر');
      return;
    }
    setAmountError('');
    onSubmit({
      amount: numericAmount,
      category,
      referenceNo: referenceNo.trim() || undefined,
      notes: notes.trim() || undefined,
      date,
      fileId: selectedFileId || undefined,
      receiptPhotoUrl: receiptPhotoUrl || undefined,
      receiptFileName: receiptFileName || undefined,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4 text-start" dir={dir}>
      <div className="bg-[var(--surface-subtle)] border border-[var(--line)] rounded-xl p-4 text-center space-y-1.5">
        <label htmlFor="workshop-expense-amount" className="text-xs font-bold text-[var(--mute)] block">
          {t.fund.expenseAmountLabel}
        </label>
        <div className="relative max-w-xs mx-auto">
          <input
            id="workshop-expense-amount"
            type="number"
            inputMode="numeric"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value);
              if (amountError) setAmountError('');
            }}
            placeholder="0"
            className="w-full text-3xl sm:text-4xl font-mono tabular-nums font-bold text-center py-2 px-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg text-[var(--ink)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-text)]/25 focus:border-[var(--brand-text)]"
            dir="ltr"
          />
          <span className="text-xs font-bold text-[var(--mute)] absolute end-3 bottom-3.5 pointer-events-none">
            {t.currency.symbolDzd}
          </span>
        </div>
        {numericAmount > 0 && (
          <p className="text-xs text-[var(--mute)] font-medium">
            <Money amount={numericAmount} />
          </p>
        )}
        {amountError && (
          <p className="text-xs text-[var(--bad)] font-semibold" role="alert">
            {amountError}
          </p>
        )}
      </div>

      <div className="space-y-1.5">
        <span className="text-xs font-bold text-[var(--ink)] block">{t.fund.colNature}</span>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {categories.map((cat) => {
            const isSelected = category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategory(cat.id)}
                className={`min-h-[38px] py-2 px-2.5 rounded-lg text-xs font-semibold border transition-colors flex items-center justify-between cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                    : 'bg-[var(--surface)] text-[var(--ink)] border-[var(--line)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <span>{cat.label}</span>
                {isSelected && <Check className="w-3.5 h-3.5 shrink-0" weight="regular" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={t.fund.colVoucher} htmlFor="ws-exp-ref">
          <Input
            id="ws-exp-ref"
            type="text"
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
            placeholder="REC-4029"
            className="font-mono"
            dir="ltr"
          />
        </Field>
        <Field label={t.fund.expenseDateLabel} htmlFor="ws-exp-date">
          <Input
            id="ws-exp-date"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
      </div>

      {isDuplicate && (
        <div
          className="p-3 bg-[var(--warn-bg)] border border-[var(--warn-line)] rounded-lg flex items-start gap-2 text-xs text-[var(--ink)]"
          role="alert"
        >
          <Warning className="w-4 h-4 text-[var(--warn)] shrink-0 mt-0.5" weight="regular" aria-hidden="true" />
          <div>
            <span className="font-bold text-[var(--warn)] block">
              {lang === 'fr' ? 'Doublon potentiel détecté' : 'تنبيه: وصل أو مبلغ مكرر محتمل'}
            </span>
          </div>
        </div>
      )}

      <div className="space-y-1.5">
        <span className="text-xs font-bold text-[var(--ink)] block">{t.fund.expenseReceiptLabel}</span>
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          capture="environment"
          onChange={handlePhotoChange}
          className="hidden"
        />
        {receiptPhotoUrl ? (
          <div className="p-2.5 bg-[var(--surface)] border border-[var(--line)] rounded-lg flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={receiptPhotoUrl}
                alt="Receipt"
                className="w-10 h-10 object-cover rounded border border-[var(--line)] shrink-0"
              />
              <div className="min-w-0">
                <span className="text-xs font-bold text-[var(--ink)] block truncate">
                  {receiptFileName || t.fund.colReceipt}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setReceiptPhotoUrl(null);
                setReceiptFileName(null);
                if (fileInputRef.current) fileInputRef.current.value = '';
              }}
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[var(--bad)] hover:bg-[var(--bad-bg)] rounded-lg cursor-pointer"
              aria-label={t.fund.receiptRemoveBtn}
            >
              <Trash className="w-4 h-4" weight="regular" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full py-3.5 px-3 bg-[var(--surface)] hover:bg-[var(--surface-subtle)] border-2 border-dashed border-[var(--line)] rounded-lg flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors"
          >
            <Camera className="w-5 h-5 text-[var(--brand-text)]" weight="regular" aria-hidden="true" />
            <span className="text-xs font-bold text-[var(--ink)]">{t.fund.receiptUploadHint}</span>
            <span className="text-xs text-[var(--mute)]">{t.fund.receiptUploadTypes}</span>
          </button>
        )}
      </div>

      {workshopFiles.length > 0 && (
        <Field label={t.contractors.colProject} htmlFor="ws-exp-file">
          <Select
            id="ws-exp-file"
            value={selectedFileId}
            onChange={(e) => setSelectedFileId(e.target.value)}
          >
            <option value="">—</option>
            {workshopFiles.map((wf) => (
              <option key={wf.id} value={wf.id}>
                {wf.code} · {wf.title}
              </option>
            ))}
          </Select>
        </Field>
      )}

      <Field label={t.fund.expenseDescLabel} htmlFor="ws-exp-notes">
        <Input
          id="ws-exp-notes"
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={t.fund.expenseDescPlaceholder}
        />
      </Field>

      <div className="flex items-center justify-end gap-2 pt-3 border-t border-[var(--line)]">
        {onCancel && (
          <Button type="button" variant="secondary" disabled={isSubmitting} onClick={onCancel}>
            {t.common.cancel}
          </Button>
        )}
        <Button type="submit" variant="primary" loading={isSubmitting}>
          {t.fund.saveExpenseBtn}
        </Button>
      </div>
    </form>
  );
};
