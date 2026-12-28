import React from 'react';
import { CaretLeft } from '@phosphor-icons/react';
import { Link } from '../../router.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface BreadcrumbItem {
  label: string;
  to?: string;
  onClick?: () => void;
  active?: boolean;
}

export interface BreadcrumbProps {
  items: BreadcrumbItem[];
  className?: string;
}

export const Breadcrumb: React.FC<BreadcrumbProps> = ({ items, className = '' }) => {
  const { t } = useLanguage();
  return (
    <nav aria-label={t.ui.breadcrumbAria} className={`flex items-center text-xs text-[var(--mute)] ${className}`}>
      <ol className="flex items-center flex-wrap gap-1.5">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          return (
            <li key={idx} className="inline-flex items-center gap-1.5">
              {idx > 0 && (
                <CaretLeft className="w-3.5 h-3.5 text-[var(--mute)] shrink-0 ltr:rotate-180" weight="regular" aria-hidden="true" />
              )}
              {isLast || item.active ? (
                <span className="font-semibold text-[var(--ink)]" aria-current="page">
                  {item.label}
                </span>
              ) : item.to ? (
                <Link
                  to={item.to}
                  className="hover:text-[var(--brand-text)] transition-colors duration-300 cursor-pointer"
                >
                  {item.label}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={item.onClick}
                  className="hover:text-[var(--brand-text)] transition-colors duration-300 cursor-pointer"
                >
                  {item.label}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
};
