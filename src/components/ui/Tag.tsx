import React from 'react';
import { Check } from '@phosphor-icons/react';

export type TagVariant = 'ok' | 'warn' | 'bad' | 'info' | 'neutral';

export interface TagProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: TagVariant;
  icon?: React.ReactNode;
  withCheck?: boolean;
  children: React.ReactNode;
}

export const Tag: React.FC<TagProps> = ({
  variant = 'neutral',
  icon,
  withCheck = false,
  children,
  className = '',
  ...props
}) => {
  const variantClasses: Record<TagVariant, string> = {
    ok: 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-line)]',
    warn: 'bg-[var(--warn-bg)] text-[var(--warn)] border-[var(--warn-line)]',
    bad: 'bg-[var(--bad-bg)] text-[var(--bad)] border-[var(--bad-line)]',
    info: 'bg-[var(--info-bg)] text-[var(--info)] border-[var(--info-line)]',
    neutral: 'bg-[var(--surface-subtle)] text-[var(--mute)] border-[var(--line)]',
  };

  return (
    <span
      className={`ui-tag inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md border text-xs font-semibold leading-normal select-none shrink-0 ${variantClasses[variant]} ${className}`}
      {...props}
    >
      {withCheck ? (
        <Check className="w-3.5 h-3.5 shrink-0" weight="regular" aria-hidden="true" />
      ) : (
        icon && <span className="shrink-0">{icon}</span>
      )}
      <span>{children}</span>
    </span>
  );
};
