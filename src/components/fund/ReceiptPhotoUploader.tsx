import React, { useRef } from 'react';
import { Camera, Trash } from '@phosphor-icons/react';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ReceiptPhotoUploaderProps {
  photoUrl: string | null;
  onChange: (url: string | null) => void;
  disabled?: boolean;
}

export async function scaleImageToMax1000px(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        let width = img.width;
        let height = img.height;
        const maxDim = 1000;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(e.target?.result as string);
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.onerror = reject;
      img.src = e.target?.result as string;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export const ReceiptPhotoUploader: React.FC<ReceiptPhotoUploaderProps> = ({
  photoUrl,
  onChange,
  disabled = false,
}) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const resized = await scaleImageToMax1000px(file);
      onChange(resized);
    } catch {
      toast.error(isFr ? 'Échec du traitement de l’image du bon' : 'فشل معالجة صورة الوصل');
    }
  };

  return (
    <div className="space-y-1.5">
      <span className="block text-sm font-semibold text-[var(--ink)]">
        {t.fund.expenseReceiptLabel} ({t.fund.receiptUploadTypes})
      </span>
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleFileChange}
        disabled={disabled}
      />

      {photoUrl ? (
        <div className="relative p-2.5 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg flex items-center justify-between gap-3">
          <img
            src={photoUrl}
            alt={t.fund.colReceipt}
            className="w-16 h-16 object-cover rounded border border-[var(--line)] shrink-0"
          />
          <span className="text-xs text-[var(--ok)] font-semibold flex-1 truncate">
            {isFr ? 'Justificatif téléversé et optimisé' : 'تم تحميل صورة الوصل ومطابقتها'}
          </span>
          <button
            type="button"
            onClick={() => onChange(null)}
            className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[var(--bad)] hover:bg-[var(--bad-bg)] rounded-lg cursor-pointer"
            title={t.fund.receiptRemoveBtn}
            aria-label={t.fund.receiptRemoveBtn}
            disabled={disabled}
          >
            <Trash className="w-4 h-4" weight="regular" aria-hidden="true" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={disabled}
          className="w-full py-3.5 px-4 border-2 border-dashed border-[var(--line)] rounded-xl hover:bg-[var(--surface-subtle)] flex items-center justify-center gap-2 text-xs font-semibold text-[var(--mute)] hover:text-[var(--ink)] cursor-pointer transition-colors"
        >
          <Camera className="w-4 h-4 text-[var(--brand-text)]" weight="duotone" aria-hidden="true" />
          <span>{t.fund.receiptUploadHint}</span>
        </button>
      )}
    </div>
  );
};
