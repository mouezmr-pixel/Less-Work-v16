import React from 'react';
import { Compass } from '@phosphor-icons/react';

export interface BrandMarkProps {
  size?: 'sm' | 'md' | 'lg';
  variant?: 'solid' | 'soft';
  className?: string;
}

export const BrandMark: React.FC<BrandMarkProps> = ({
  size = 'md',
  variant = 'soft',
  className = '',
}) => {
  const boxSizes = {
    sm: 'w-8 h-8 rounded-lg',
    md: 'w-9 h-9 rounded-lg',
    lg: 'w-12 h-12 rounded-xl',
  };

  const iconSizes = {
    sm: 18,
    md: 20,
    lg: 24,
  };

  const variantClasses =
    variant === 'solid'
      ? 'bg-[var(--brand)] text-[var(--brand-ink)] border border-[var(--brand)]'
      : 'bg-[var(--brand-soft)] text-[var(--brand-text)] border border-[var(--line)]';

  return (
    <div
      className={`inline-flex items-center justify-center shrink-0 ${boxSizes[size]} ${variantClasses} ${className}`}
      aria-hidden="true"
    >
      <Compass size={iconSizes[size]} weight="duotone" />
    </div>
  );
};
