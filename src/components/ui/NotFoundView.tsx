import React from 'react';
import { Compass, ArrowRight } from '@phosphor-icons/react';
import { Button } from './Button.tsx';
import { navigate } from '../../router.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export const NotFoundView: React.FC<{ homePath?: string }> = ({ homePath = '/today' }) => {
  const { t, dir } = useLanguage();
  return (
    <div
      className="min-h-[60dvh] flex flex-col items-center justify-center text-center px-4 py-12"
      dir={dir}
    >
      <div className="w-14 h-14 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] text-[var(--brand-text)] flex items-center justify-center mb-4">
        <Compass className="w-7 h-7" weight="regular" />
      </div>
      <p className="font-mono tabular-nums text-xs font-semibold text-[var(--mute)] mb-1">
        {t.ui.notFoundBadge}
      </p>
      <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink)] mb-2">
        {t.ui.notFoundTitle}
      </h1>
      <p className="text-sm text-[var(--mute)] max-w-md mb-6 leading-relaxed">
        {t.ui.notFoundDescription}
      </p>
      <Button
        variant="primary"
        onClick={() => navigate(homePath)}
        icon={<ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" />}
      >
        {t.ui.notFoundBackHome}
      </Button>
    </div>
  );
};
