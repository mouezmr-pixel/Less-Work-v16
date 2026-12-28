import React from 'react';
import { Dialog } from '../ui/Dialog.tsx';
import { Button } from '../ui/Button.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ReceiptPhotoModalProps {
  photoUrl: string | null;
  onClose: () => void;
}

export const ReceiptPhotoModal: React.FC<ReceiptPhotoModalProps> = ({ photoUrl, onClose }) => {
  const { t } = useLanguage();
  if (!photoUrl) return null;

  return (
    <Dialog
      isOpen={Boolean(photoUrl)}
      onClose={onClose}
      title={t.fund.receiptModalTitle}
      size="md"
    >
      <div className="space-y-3 text-center">
        <img
          src={photoUrl}
          alt={t.fund.receiptModalTitle}
          className="max-h-[70vh] max-w-full mx-auto object-contain rounded-lg border border-[var(--line)]"
        />
        <Button variant="secondary" size="sm" onClick={onClose}>
          {t.common.close}
        </Button>
      </div>
    </Dialog>
  );
};
