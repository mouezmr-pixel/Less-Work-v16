import React, { createContext, useContext, useState, useCallback, useMemo } from 'react';
import { CheckCircle, WarningCircle, Warning, Info, X } from '@phosphor-icons/react';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export type ToastType = 'success' | 'error' | 'warning' | 'info';

export interface ToastItem {
  id: string;
  type: ToastType;
  message: string;
}

export interface ToastContextValue {
  showToast: (message: string, type?: ToastType) => void;
  success: (message: string) => void;
  error: (message: string) => void;
  warning: (message: string) => void;
  info: (message: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { t, dir } = useLanguage();
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback(
    (message: string, type: ToastType = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
      setToasts((prev) => [...prev, { id, type, message }]);
      setTimeout(() => {
        removeToast(id);
      }, 4500);
    },
    [removeToast]
  );

  const success = useCallback((msg: string) => showToast(msg, 'success'), [showToast]);
  const error = useCallback((msg: string) => showToast(msg, 'error'), [showToast]);
  const warning = useCallback((msg: string) => showToast(msg, 'warning'), [showToast]);
  const info = useCallback((msg: string) => showToast(msg, 'info'), [showToast]);

  const value = useMemo(
    () => ({ showToast, success, error, warning, info }),
    [showToast, success, error, warning, info]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        className="fixed bottom-4 end-4 z-[var(--z-toast)] flex flex-col-reverse gap-2 w-[calc(100vw-2rem)] sm:w-full sm:max-w-sm pointer-events-none sm:px-0"
        dir={dir}
        aria-live="polite"
      >
        {toasts.map((toast) => {
          const typeClasses: Record<ToastType, string> = {
            error: 'border-[var(--bad-line)] bg-[var(--bad-bg)] text-[var(--bad)]',
            warning: 'border-[var(--warn-line)] bg-[var(--warn-bg)] text-[var(--warn)]',
            success: 'border-[var(--ok-line)] bg-[var(--ok-bg)] text-[var(--ok)]',
            info: 'border-[var(--info-line)] bg-[var(--info-bg)] text-[var(--ink)]',
          };

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-xl border shadow-tinted transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${typeClasses[toast.type]}`}
              role="alert"
            >
              <div className="shrink-0 mt-0.5">
                {toast.type === 'error' ? (
                  <WarningCircle className="w-4 h-4 text-[var(--bad)]" weight="fill" />
                ) : toast.type === 'warning' ? (
                  <Warning className="w-4 h-4 text-[var(--warn)]" weight="fill" />
                ) : toast.type === 'success' ? (
                  <CheckCircle className="w-4 h-4 text-[var(--ok)]" weight="fill" />
                ) : (
                  <Info className="w-4 h-4 text-[var(--brand-text)]" weight="fill" />
                )}
              </div>
              <p className="flex-1 text-xs font-semibold leading-snug">
                {toast.message}
              </p>
              <button
                type="button"
                onClick={() => removeToast(toast.id)}
                className="shrink-0 min-h-[32px] min-w-[32px] inline-flex items-center justify-center text-[var(--mute)] hover:text-[var(--ink)] rounded-lg transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] -my-1 -me-1 cursor-pointer"
                aria-label={t.ui.closeToastAria}
              >
                <X className="w-3.5 h-3.5" weight="regular" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = (): ToastContextValue => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
