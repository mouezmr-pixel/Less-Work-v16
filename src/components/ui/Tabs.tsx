import React from 'react';
import { Tag, TagVariant } from './Tag.tsx';
import { Num } from './Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface TabItem {
  id: string;
  label: string;
  count?: number;
  badgeVariant?: TagVariant;
}

export interface TabsProps {
  tabs: TabItem[];
  activeTab: string;
  onChange: (tabId: string) => void;
  className?: string;
}

export const Tabs: React.FC<TabsProps> = ({
  tabs,
  activeTab,
  onChange,
  className = '',
}) => {
  const { t } = useLanguage();
  return (
    <div className={`ui-tabs border-b border-[var(--line)] ${className}`}>
      <nav
        className="flex gap-1 overflow-x-auto pb-px scrollbar-none"
        aria-label={t.ui.tabsAria}
        role="tablist"
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={`min-h-[44px] flex-1 sm:flex-none justify-center px-2 sm:px-3.5 py-2 border-b-2 text-[13px] sm:text-sm font-semibold inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap transition-colors duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] select-none cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-text)] ${
                isActive
                  ? 'border-[var(--brand-text)] text-[var(--brand-text)]'
                  : 'border-transparent text-[var(--mute)] hover:text-[var(--ink)] hover:border-[var(--line)]'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <Tag variant={tab.badgeVariant || (isActive ? 'info' : 'neutral')}>
                  <Num value={tab.count} />
                </Tag>
              )}
            </button>
          );
        })}
      </nav>
    </div>
  );
};
