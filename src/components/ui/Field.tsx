import React from 'react';
import { CalendarBlank } from '@phosphor-icons/react';
import { joinDateParts, useDateOrder } from '../../utils/dateOrder.ts';

export interface FieldProps {
  label?: string;
  htmlFor?: string;
  required?: boolean;
  error?: string;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}

export const Field: React.FC<FieldProps> = ({
  label,
  htmlFor,
  required,
  error,
  hint,
  children,
  className = '',
}) => {
  return (
    <div className={`space-y-1.5 text-start ${className}`}>
      {label && (
        <label
          htmlFor={htmlFor}
          className="block text-sm font-semibold text-[var(--ink)] text-start"
        >
          {label}
          {required && <span className="text-[var(--bad)] ms-1" aria-hidden="true">*</span>}
        </label>
      )}
      <div>{children}</div>
      {error && (
        <p className="text-xs text-[var(--bad)] font-semibold text-start" role="alert">
          {error}
        </p>
      )}
      {hint && !error && (
        <p className="text-xs text-[var(--mute)] text-start leading-relaxed">{hint}</p>
      )}
    </div>
  );
};

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  hasError?: boolean;
}

const formatDateDisplay = (value: unknown): string => {
  const m = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(value) : null;
  return m ? joinDateParts(m[3], m[2], m[1]) : '';
};

/**
 * Date field that always shows DD/MM/YYYY (native date inputs follow the browser language and may show MM/DD/YYYY).
 * The real <input type="date"> stays on top, invisible, so the native picker, keyboard entry, min/max and forms keep working.
 */
export const DateInput = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', hasError, value, placeholder, disabled, onClick, ...props }, ref) => {
    const order = useDateOrder();
    const shown = formatDateDisplay(value);
    return (
      <div className="relative">
        <div
          aria-hidden="true"
          dir="ltr"
          className={`w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--surface)] border rounded-lg flex items-center justify-between gap-2 transition-colors duration-300 peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--brand-text)]/25 peer-focus-visible:border-[var(--brand-text)] ${
            disabled ? 'bg-[var(--surface-subtle)] text-[var(--mute)]' : 'text-[var(--ink)]'
          } ${hasError ? 'border-[var(--bad)]' : 'border-[var(--line)]'} ${className}`}
        >
          <span className={shown ? 'font-mono tabular-nums' : 'text-[var(--mute)]/70'}>
            {shown || placeholder || (order === 'mdy' ? 'MM/DD/YYYY' : 'DD/MM/YYYY')}
          </span>
          <CalendarBlank className="w-4 h-4 shrink-0 text-[var(--mute)]" aria-hidden="true" />
        </div>
        <input
          ref={ref}
          type="date"
          value={value}
          disabled={disabled}
          aria-invalid={hasError ? true : undefined}
          onClick={(e) => {
            try {
              e.currentTarget.showPicker?.();
            } catch {
              /* picker already open or unsupported */
            }
            onClick?.(e);
          }}
          className="peer absolute inset-0 w-full h-full opacity-0 cursor-pointer disabled:cursor-not-allowed"
          {...props}
        />
      </div>
    );
  }
);
DateInput.displayName = 'DateInput';

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className = '', hasError, type, onWheel, ...props }, ref) => {
    if (type === 'date') {
      return <DateInput ref={ref} hasError={hasError} className={className} {...props} />;
    }
    return (
      <input
        ref={ref}
        type={type}
        aria-invalid={hasError ? true : undefined}
        onWheel={(e) => {
          if (type === 'number') {
            e.currentTarget.blur();
          }
          onWheel?.(e);
        }}
        className={`w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--surface)] border rounded-lg text-[var(--ink)] placeholder:text-[var(--mute)]/70 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-text)]/25 focus:border-[var(--brand-text)] disabled:bg-[var(--surface-subtle)] disabled:text-[var(--mute)] disabled:cursor-not-allowed ${
          hasError
            ? 'border-[var(--bad)] focus:border-[var(--bad)] focus:ring-[var(--bad)]/25'
            : 'border-[var(--line)]'
        } ${className}`}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  hasError?: boolean;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className = '', hasError, children, ...props }, ref) => {
    return (
      <select
        ref={ref}
        aria-invalid={hasError ? true : undefined}
        className={`w-full min-h-[40px] px-3 py-2 text-sm bg-[var(--surface)] border rounded-lg text-[var(--ink)] transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-text)]/25 focus:border-[var(--brand-text)] disabled:bg-[var(--surface-subtle)] disabled:text-[var(--mute)] disabled:cursor-not-allowed ${
          hasError
            ? 'border-[var(--bad)] focus:border-[var(--bad)] focus:ring-[var(--bad)]/25'
            : 'border-[var(--line)]'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
    );
  }
);
Select.displayName = 'Select';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  hasError?: boolean;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className = '', hasError, ...props }, ref) => {
    return (
      <textarea
        ref={ref}
        aria-invalid={hasError ? true : undefined}
        className={`w-full min-h-[84px] p-3 text-sm bg-[var(--surface)] border rounded-lg text-[var(--ink)] placeholder:text-[var(--mute)]/70 transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] focus:outline-none focus:ring-2 focus:ring-[var(--brand-text)]/25 focus:border-[var(--brand-text)] disabled:bg-[var(--surface-subtle)] disabled:text-[var(--mute)] disabled:cursor-not-allowed ${
          hasError
            ? 'border-[var(--bad)] focus:border-[var(--bad)] focus:ring-[var(--bad)]/25'
            : 'border-[var(--line)]'
        } ${className}`}
        {...props}
      />
    );
  }
);
Textarea.displayName = 'Textarea';
