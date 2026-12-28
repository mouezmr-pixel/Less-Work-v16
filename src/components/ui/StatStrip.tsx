import React from 'react';

export interface StatItem {
  id?: string;
  label: string;
  value: React.ReactNode;
  subtext?: string;
  tag?: React.ReactNode;
  prominent?: boolean;
}

export interface StatStripProps {
  stats: StatItem[];
  className?: string;
}

export const StatStrip: React.FC<StatStripProps> = ({ stats, className = '' }) => {
  return (
    <div
      className={`ui-stats grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 bg-[var(--surface)] border border-[var(--line)] rounded-xl p-3.5 ${className}`}
    >
      {stats.map((stat, idx) => (
        <div
          key={stat.id || idx}
          className={`px-3 py-2 flex flex-col justify-between border-b border-[var(--line)] last:border-b-0 ${
            idx < 2 ? 'sm:border-b' : 'sm:border-b-0'
          } ${idx % 2 === 0 ? 'sm:border-e' : ''} lg:border-b-0 ${
            idx < stats.length - 1 ? 'lg:border-e' : 'lg:border-e-0'
          }`}
        >
          <div className="flex items-center justify-between gap-2 mb-1.5">
            <span className="text-xs text-[var(--mute)] font-semibold">{stat.label}</span>
            {stat.tag && <div>{stat.tag}</div>}
          </div>
          <div
            className={`text-xl font-bold tabular-nums ${
              stat.prominent ? 'text-[var(--brand-text)]' : 'text-[var(--ink)]'
            }`}
          >
            {stat.value}
          </div>
          {stat.subtext && (
            <span className="text-xs text-[var(--mute)] mt-1">{stat.subtext}</span>
          )}
        </div>
      ))}
    </div>
  );
};
