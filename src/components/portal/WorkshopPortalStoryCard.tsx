import React from 'react';
import { WorkshopStorySnapshot } from '../../types/index.ts';
import { Panel, PanelContent } from '../ui/Panel.tsx';
import { CurrencyToggle } from '../ui/CurrencyToggle.tsx';
import { Num, Percent } from '../ui/Format.tsx';
import {
  FinancialPaceHero,
  OwnerDepositsCurveCard,
  ChapterDistributionChartCard,
} from '../fund/WorkshopStoryVisuals.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface WorkshopPortalStoryCardProps {
  story: WorkshopStorySnapshot;
}

export const WorkshopPortalStoryCard: React.FC<WorkshopPortalStoryCardProps> = ({
  story,
}) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  return (
    <Panel>
      <PanelContent className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[var(--line)]">
          <div>
            <h3 className="text-sm font-bold text-[var(--ink)]">
              {t.portal.chaptersSummaryLabel}
            </h3>
            <p className="text-xs text-[var(--mute)]">
              {isFr
                ? 'Synthèse transparente de vos avances et de la répartition par lots de travaux'
                : 'ملخص شفاف لدفعاتكم ونسب تقدم فصول الأشغال'}
            </p>
          </div>
          <CurrencyToggle compact />
        </div>

        <FinancialPaceHero
          totalReceived={story.summary.totalReceived}
          grossDeposits={story.summary.grossDeposits}
          ownerRefunds={story.summary.ownerRefunds}
          totalFees={story.summary.totalFees}
          executionFund={story.summary.executionFund}
          totalSpent={story.summary.totalSpent}
          remaining={story.summary.remaining}
          withdrawnOfficeFee={story.summary.withdrawnOfficeFee}
          deferredOfficeFee={story.summary.deferredOfficeFee}
          netAvailableForConstruction={story.summary.netAvailableForConstruction}
          supervisionRatePercent={(story.summary.feeBasis ?? 'actual_expenses') === 'actual_expenses' ? story.summary.supervisionRatePercent : 0}
          showDepositAllocation={story.showDepositAllocation}
          status={story.summary.status}
          feePercentLabel={story.summary.feePercentLabel}
          fieldProgressPercent={story.fieldProgressPercent ?? 0}
          fieldProgressNote={story.fieldProgressNote}
        />

        {story.tasksProgress && story.tasksProgress.total > 0 && (
          <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] space-y-1.5">
            <div className="flex items-center justify-between text-xs font-bold">
              <span className="text-[var(--ink)]">{t.portal.physicalProgressLabel}</span>
              <span className="text-[var(--ok)]">
                <Percent value={story.tasksProgress.percent} /> (
                <Num value={story.tasksProgress.completed} /> /{' '}
                <Num value={story.tasksProgress.total} />)
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-[var(--line)] overflow-hidden">
              <div
                className="h-full rounded-full bg-[var(--ok)] transition-all duration-300"
                style={{
                  width: `${Math.min(100, story.tasksProgress.percent)}%`,
                }}
              />
            </div>
          </div>
        )}

        <OwnerDepositsCurveCard deposits={story.deposits || []} hideTable />

        <ChapterDistributionChartCard chapters={story.chapters || []} />
      </PanelContent>
    </Panel>
  );
};
