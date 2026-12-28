import React, { useEffect, useId, useRef } from 'react';
import { X } from '@phosphor-icons/react';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  className?: string;
  showCloseButton?: boolean;
}

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  title,
  description,
  children,
  footer,
  size = 'md',
  className = '',
  showCloseButton = true,
}) => {
  const { t, dir } = useLanguage();
  const dialogRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  const titleId = useId();

  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isOpen) return;

    const previousFocused = document.activeElement as HTMLElement | null;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    // Run initial focus ONLY once when dialog opens: prefer [data-autofocus], then first enabled form field
    const timer = window.setTimeout(() => {
      const container = dialogRef.current;
      if (!container) return;

      const isElementVisible = (el: HTMLElement) => {
        if (typeof window === 'undefined') return true;
        const style = window.getComputedStyle(el);
        return style.display !== 'none' && style.visibility !== 'hidden';
      };

      const explicitAutoFocus = container.querySelector<HTMLElement>(
        '[data-autofocus]:not([disabled])'
      );
      if (explicitAutoFocus && isElementVisible(explicitAutoFocus)) {
        explicitAutoFocus.focus();
        return;
      }

      const formControls = Array.from(
        container.querySelectorAll<HTMLElement>(
          'input:not([disabled]):not([type="hidden"]), textarea:not([disabled]), select:not([disabled])'
        )
      ).filter(isElementVisible);

      if (formControls.length > 0) {
        formControls[0].focus();
        return;
      }

      // Fallback (e.g., ConfirmDialog without text input): prefer primary/action buttons before close [X]
      const nonCloseButtons = Array.from(
        container.querySelectorAll<HTMLElement>(
          'button:not([disabled]):not([data-dialog-close="true"]), a[href], [tabindex]:not([tabindex="-1"])'
        )
      ).filter(isElementVisible);

      if (nonCloseButtons.length > 0) {
        nonCloseButtons[nonCloseButtons.length - 1].focus();
        return;
      }

      const anyFocusable = container.querySelector<HTMLElement>(
        'button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (anyFocusable) {
        anyFocusable.focus();
      } else {
        container.focus();
      }
    }, 10);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusables = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocused?.focus?.();
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const sizeClasses = {
    sm: 'max-w-md',
    md: 'max-w-lg',
    lg: 'max-w-2xl',
    xl: 'max-w-4xl',
  };

  return (
    <div
      className="fixed inset-0 z-[var(--z-modal)] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/50 backdrop-blur-xs overflow-y-auto"
      dir={dir}
      role="dialog"
      aria-modal="true"
      aria-labelledby={title ? titleId : undefined}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`ui-dialog w-full ${sizeClasses[size]} bg-[var(--surface)] rounded-t-2xl sm:rounded-xl border border-[var(--line)] shadow-tinted overflow-hidden sm:my-8 max-h-[92dvh] flex flex-col text-start outline-none transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${className}`}
      >
        {(title || showCloseButton) && (
          <div className="px-5 py-3.5 border-b border-[var(--line)] flex items-center justify-between gap-4 shrink-0">
            <div>
              {title && (
                <h3 id={titleId} className="text-base font-bold text-[var(--ink)] leading-snug">
                  {title}
                </h3>
              )}
              {description && (
                <p className="text-xs text-[var(--mute)] mt-0.5 leading-normal">
                  {description}
                </p>
              )}
            </div>
            {showCloseButton && (
              <button
                type="button"
                data-dialog-close="true"
                onClick={onClose}
                className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] rounded-lg transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer"
                aria-label={t.ui.closeDialogAria}
              >
                <X className="w-4 h-4" weight="regular" />
              </button>
            )}
          </div>
        )}

        <div className="p-5 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-5 py-3 bg-[var(--surface-subtle)] border-t border-[var(--line)] flex items-center justify-end gap-3 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
};
