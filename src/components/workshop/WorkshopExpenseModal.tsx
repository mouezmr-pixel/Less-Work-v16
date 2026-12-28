import React from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import { WorkshopExpenseForm, WorkshopExpenseData } from './WorkshopExpenseForm.tsx';
import { api, newIdempotencyKey } from '../../services/api.ts';
import { FundCategory } from '../../types/index.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface WorkshopExpenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit?: (data: WorkshopExpenseData) => Promise<void> | void;
  workshopFiles?: Array<{ id: string; code: string; title: string }>;
  defaultFileId?: string;
  existingExpenses?: Array<{ referenceNo?: string; amount: number; date: string }>;
}

export const WorkshopExpenseModal: React.FC<WorkshopExpenseModalProps> = ({
  isOpen,
  onClose,
  onSubmit,
  workshopFiles,
  defaultFileId,
  existingExpenses,
}) => {
  const { t } = useLanguage();
  const idemKeyRef = React.useRef<string>(newIdempotencyKey());

  const handleExpenseSubmit = async (data: WorkshopExpenseData) => {
    if (onSubmit) {
      await onSubmit(data);
      onClose();
      return;
    }
    const targetFileId = data.fileId || defaultFileId;
    if (targetFileId) {
      let category: FundCategory = 'other';
      if (data.category === 'materials' || data.category === 'hardware') {
        category = 'materials';
      } else if (data.category === 'labor') {
        category = 'labor';
      } else if (data.category === 'works' || data.category === 'rental') {
        category = 'works';
      }

      await api.addFundExpense(targetFileId, {
        idempotencyKey: idemKeyRef.current,
        category,
        amountMinor: data.amount,
        date: data.date,
        description: data.notes || `${t.fund.typeExpense} - ${data.category}`,
        voucherNo: data.referenceNo,
        receiptPhotoUrl: data.receiptPhotoUrl,
      });
      idemKeyRef.current = newIdempotencyKey();
    }
    onClose();
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t.fund.expenseModalTitle}
      size="sm"
    >
      <WorkshopExpenseForm
        workshopFiles={workshopFiles}
        defaultFileId={defaultFileId}
        existingExpenses={existingExpenses}
        onSubmit={handleExpenseSubmit}
        onCancel={onClose}
      />
    </Dialog>
  );
};
