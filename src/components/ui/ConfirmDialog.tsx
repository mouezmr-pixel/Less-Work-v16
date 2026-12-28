import React, { useState, useEffect, useId } from 'react';
import { Button } from './Button.tsx';
import { Dialog } from './Dialog.tsx';
import { Field, Textarea } from './Field.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface ConfirmDialogProps {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  variant?: 'primary' | 'danger';
  loading?: boolean;
  requireReason?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  isOpen,
  title,
  message,
  confirmText,
  cancelText,
  variant = 'primary',
  loading = false,
  requireReason = false,
  reasonLabel,
  reasonPlaceholder,
  onConfirm,
  onClose,
}) => {
  const { t } = useLanguage();
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const reasonId = useId();

  useEffect(() => {
    if (isOpen) {
      setReason('');
      setReasonError(null);
    }
  }, [isOpen]);

  const handleConfirm = () => {
    if (requireReason && !reason.trim()) {
      setReasonError(t.ui.reasonRequiredError);
      return;
    }
    setReasonError(null);
    onConfirm(requireReason ? reason.trim() : undefined);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      size="sm"
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={loading}
          >
            {cancelText ?? t.ui.cancelDefault}
          </Button>
          <Button
            type="button"
            variant={variant === 'danger' ? 'danger' : 'primary'}
            onClick={handleConfirm}
            loading={loading}
          >
            {confirmText ?? t.ui.confirmDefault}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--ink)] leading-relaxed font-normal">
          {message}
        </p>

        {requireReason && (
          <Field
            label={reasonLabel ?? t.ui.reasonDefaultLabel}
            htmlFor={reasonId}
            required
            error={reasonError || undefined}
          >
            <Textarea
              id={reasonId}
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError(null);
              }}
              placeholder={reasonPlaceholder ?? t.ui.reasonDefaultPlaceholder}
              rows={3}
              hasError={Boolean(reasonError)}
              className="resize-none"
              disabled={loading}
            />
          </Field>
        )}
      </div>
    </Dialog>
  );
};
