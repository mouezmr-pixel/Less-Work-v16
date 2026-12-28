import React from 'react';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div
    className={`rounded-md bg-[var(--surface-subtle)] animate-pulse ${className}`}
    aria-hidden="true"
  />
);

export const PageSkeleton: React.FC<{ rows?: number }> = ({ rows = 5 }) => {
  const { t, dir } = useLanguage();
  return (
    <div className="space-y-6" dir={dir} aria-busy="true" aria-label={t.ui.loadingAria}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-[var(--line)]">
        <div className="space-y-2">
          <SkeletonBlock className="h-7 w-40" />
          <SkeletonBlock className="h-4 w-64" />
        </div>
        <SkeletonBlock className="h-10 w-28 rounded-lg" />
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg p-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="space-y-2 p-2">
            <SkeletonBlock className="h-3 w-24" />
            <SkeletonBlock className="h-6 w-20" />
            <SkeletonBlock className="h-3 w-32" />
          </div>
        ))}
      </div>

      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-lg p-4 space-y-3">
        {Array.from({ length: rows }).map((_, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4 py-2 border-b last:border-b-0 border-[var(--line)]">
            <SkeletonBlock className="h-4 w-24" />
            <SkeletonBlock className="h-4 flex-1 max-w-xs" />
            <SkeletonBlock className="h-5 w-20" />
            <SkeletonBlock className="h-8 w-16" />
          </div>
        ))}
      </div>
    </div>
  );
};

export const CardSkeleton: React.FC<{ lines?: number; className?: string }> = ({
  lines = 4,
  className = '',
}) => {
  const { t } = useLanguage();
  return (
    <div
      className={`bg-[var(--surface)] border border-[var(--line)] rounded-lg p-5 space-y-3 ${className}`}
      aria-busy="true"
      aria-label={t.ui.loadingAria}
    >
      <SkeletonBlock className="h-5 w-1/3" />
      <div className="space-y-2 pt-1">
        {Array.from({ length: lines }).map((_, idx) => (
          <SkeletonBlock key={idx} className={`h-4 ${idx === lines - 1 ? 'w-2/3' : 'w-full'}`} />
        ))}
      </div>
    </div>
  );
};

export const AuthShellSkeleton: React.FC = () => {
  const { dir } = useLanguage();
  return (
    <div className="min-h-dvh bg-[var(--bg)] flex items-center justify-center p-4" dir={dir} aria-busy="true">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center space-y-3">
          <SkeletonBlock className="w-12 h-12 rounded-xl" />
          <SkeletonBlock className="h-6 w-56" />
          <SkeletonBlock className="h-4 w-44" />
        </div>
        <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-6 space-y-4">
          <SkeletonBlock className="h-10 w-full" />
          <SkeletonBlock className="h-10 w-full" />
          <SkeletonBlock className="h-11 w-full rounded-lg" />
        </div>
      </div>
    </div>
  );
};
