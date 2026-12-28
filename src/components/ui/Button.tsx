import React, { Suspense, lazy } from 'react';
import { useTemplate } from '../../contexts/TemplateContext.tsx';
import { CircleNotch } from '@phosphor-icons/react';

export type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  icon?: React.ReactNode;
}

// Downloaded only when the Astryx template is selected.
const AstryxButton = lazy(() => import('./AstryxButton.tsx'));

export const Button: React.FC<ButtonProps> = (props) => {
  if (useTemplate() !== 'astryx') return <ClassicButton {...props} />;
  return (
    <Suspense fallback={<ClassicButton {...props} />}>
      <AstryxButton {...props} />
    </Suspense>
  );
};

const ClassicButton: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  children,
  className = '',
  disabled,
  type = 'button',
  ...props
}) => {
  const baseClasses =
    'ui-btn inline-flex items-center justify-center font-semibold rounded-lg transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-text)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:cursor-not-allowed disabled:active:scale-100 select-none cursor-pointer';

  const variantClasses: Record<ButtonVariant, string> = {
    primary:
      'bg-[var(--brand)] text-[var(--brand-ink)] hover:bg-[var(--brand-hover)] border border-[var(--brand)] disabled:opacity-50',
    secondary:
      'bg-[var(--surface)] text-[var(--ink)] border border-[var(--line)] hover:bg-[var(--surface-subtle)] disabled:opacity-50',
    outline:
      'bg-transparent text-[var(--ink)] border border-[var(--line)] hover:bg-[var(--surface-subtle)] disabled:opacity-50',
    ghost:
      'bg-transparent text-[var(--mute)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)] border border-transparent disabled:opacity-50',
    danger:
      'bg-[var(--bad)] text-[var(--bad-ink)] hover:opacity-90 border border-[var(--bad)] disabled:opacity-50',
  };

  const sizeClasses: Record<ButtonSize, string> = {
    sm: 'min-h-[36px] max-sm:min-h-[40px] px-3 py-1.5 text-sm gap-1.5',
    md: 'min-h-[40px] max-sm:min-h-[44px] px-3.5 py-2 text-sm gap-2',
    lg: 'min-h-[46px] px-4 py-2.5 text-base gap-2',
  };

  return (
    <button
      type={type}
      className={`${baseClasses} ${variantClasses[variant]} ${sizeClasses[size]} ${className}`}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? (
        <CircleNotch className="w-4 h-4 animate-spin shrink-0" weight="regular" aria-hidden="true" />
      ) : (
        icon && <span className="inline-flex shrink-0">{icon}</span>
      )}
      <span className="inline-flex items-center justify-center gap-[inherit] whitespace-nowrap">{children}</span>
    </button>
  );
};
