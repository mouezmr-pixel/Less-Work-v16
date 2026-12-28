import React from 'react';

export interface PageHeadProps {
  title: React.ReactNode;
  breadcrumb?: React.ReactNode;
  meta?: React.ReactNode;
  action?: React.ReactNode;
  secondaryActions?: React.ReactNode;
  className?: string;
}

export const PageHead: React.FC<PageHeadProps> = ({
  title,
  breadcrumb,
  meta,
  action,
  secondaryActions,
  className = '',
}) => {
  return (
    <header
      className={`ui-pagehead flex flex-col gap-3 pb-5 border-b border-[var(--line)] mb-6 ${className}`}
    >
      {breadcrumb && <div className="mb-0.5">{breadcrumb}</div>}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink)]">
            {title}
          </h1>
          {meta && (
            <div className="flex flex-wrap items-center gap-2 text-sm text-[var(--mute)]">
              {meta}
            </div>
          )}
        </div>
        {(action || secondaryActions) && (
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {secondaryActions}
            {action}
          </div>
        )}
      </div>
    </header>
  );
};
