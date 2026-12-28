import React from 'react';

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export const EmptyState: React.FC<EmptyStateProps> = ({
  icon,
  title,
  description,
  action,
  className = '',
}) => {
  return (
    <div
      className={`flex flex-col items-center justify-center p-8 sm:p-12 text-center bg-[var(--surface)] border border-dashed border-[var(--line)] rounded-xl ${className}`}
    >
      {icon && (
        <div className="w-12 h-12 rounded-xl bg-[var(--surface-subtle)] text-[var(--mute)] flex items-center justify-center mb-4 shrink-0 border border-[var(--line)]">
          {icon}
        </div>
      )}
      <h3 className="text-base font-bold text-[var(--ink)] mb-1">{title}</h3>
      {description && (
        <p className="text-sm text-[var(--mute)] max-w-sm mb-5 font-normal leading-relaxed">
          {description}
        </p>
      )}
      {action && <div>{action}</div>}
    </div>
  );
};
