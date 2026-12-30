import React from 'react';
import { ArrowLeft, ArrowRight, ChartLineUp, Coins } from '@phosphor-icons/react';
import type { ProfitabilityMarginStatus, ProjectsProfitabilityResponse } from '../../utils/pm.ts';
import { StatStrip, StatItem } from '../ui/StatStrip.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { CodeText, Money, Num } from '../ui/Format.tsx';
import { getLocalizedServiceName } from '../../i18n/ar.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface PmProfitabilityTabProps {
  data: ProjectsProfitabilityResponse;
  onOpenFileMoney: (fileId: string) => void;
}

export const PmProfitabilityTab: React.FC<PmProfitabilityTabProps> = ({
  data,
  onOpenFileMoney,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const { kpis, projects, servicesRanking } = data;

  const renderMarginTag = (status: ProfitabilityMarginStatus, pct: number) => {
    const label =
      status === 'excellent'
        ? t.pm.marginExcellent
        : status === 'acceptable'
        ? t.pm.marginAcceptable
        : t.pm.marginCritical;
    const variant = status === 'excellent' ? 'ok' : status === 'acceptable' ? 'warn' : 'bad';
    return (
      <Tag variant={variant}>
        <bdi dir="ltr" className="font-mono tabular-nums me-1">
          {pct}%
        </bdi>
        <span>· {label}</span>
      </Tag>
    );
  };

  const stats: StatItem[] = [
    {
      id: 'prof-rev',
      label: t.pm.kpiTotalRevenueHT,
      value: <Money amount={kpis.totalRevenueHT} />,
      subtext: t.pm.kpiTotalRevenueSub,
    },
    {
      id: 'prof-cost',
      label: t.pm.kpiTotalCosts,
      value: <Money amount={kpis.totalCost} />,
      subtext: `${t.pm.colTeamCost}: ${kpis.totalTeamCost} · ${t.pm.colDirectCosts}: ${kpis.totalDirectCosts}`,
    },
    {
      id: 'prof-net',
      label: t.pm.kpiNetProfit,
      value: (
        <span className={kpis.totalNetProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>
          <Money amount={kpis.totalNetProfit} />
        </span>
      ),
      prominent: true,
    },
    {
      id: 'prof-margin',
      label: t.pm.kpiAvgMargin,
      value: (
        <bdi dir="ltr" className="tabular-nums">
          {kpis.overallMarginPercent}%
        </bdi>
      ),
      tag: renderMarginTag(
        kpis.overallMarginPercent >= 40
          ? 'excellent'
          : kpis.overallMarginPercent >= 15
          ? 'acceptable'
          : 'critical',
        kpis.overallMarginPercent
      ),
    },
  ];

  return (
    <div className="space-y-6 text-start" dir={dir}>
      <StatStrip stats={stats} />

      {/* Top Profitable Services Catalog Ranking */}
      <Panel>
        <PanelHeader>
          <div className="flex items-center gap-2">
            <ChartLineUp className="w-4 h-4 text-[var(--brand-text)]" weight="regular" />
            <div>
              <PanelTitle>{t.pm.servicesRankingTitle}</PanelTitle>
              <PanelDescription>{t.pm.servicesRankingDesc}</PanelDescription>
            </div>
          </div>
        </PanelHeader>
        <PanelContent>
          {servicesRanking.length === 0 ? (
            <EmptyState
              icon={<Coins className="w-6 h-6" weight="regular" />}
              title={t.pm.noProfitabilityData}
              description={t.pm.noProfitabilityDesc}
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {servicesRanking.map((s, idx) => (
                <div
                  key={s.serviceKey}
                  className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-xs font-mono font-bold text-[var(--mute)]">
                        #{idx + 1} · <Num value={s.projectsCount} />{' '}
                        {isFr
                          ? s.projectsCount === 1
                            ? 'dossier'
                            : 'dossiers'
                          : s.projectsCount === 1
                          ? 'ملف'
                          : s.projectsCount === 2
                          ? 'ملفان'
                          : s.projectsCount >= 3 && s.projectsCount <= 10
                          ? 'ملفات'
                          : 'ملفاً'}
                      </span>
                      <h4 className="text-xs sm:text-sm font-bold text-[var(--ink)] truncate">
                        {getLocalizedServiceName({ id: s.serviceKey, name: s.serviceName }, lang)}
                      </h4>
                    </div>
                    {renderMarginTag(s.marginStatus, s.avgMarginPercent)}
                  </div>
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-[var(--line)]">
                    <span className="text-[var(--mute)]">{t.pm.colNetProfit}:</span>
                    <span
                      className={`font-mono font-bold tabular-nums ${
                        s.netProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                      }`}
                    >
                      <Money amount={s.netProfit} />
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </PanelContent>
      </Panel>

      {/* Per-Project Profitability Table */}
      <Panel>
        <PanelHeader>
          <div>
            <PanelTitle>{t.pm.projectMarginsTitle}</PanelTitle>
            <PanelDescription>{t.pm.projectMarginsDesc}</PanelDescription>
          </div>
        </PanelHeader>
        <PanelContent className="p-0 sm:p-5">
          {projects.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<Coins className="w-6 h-6" weight="regular" />}
                title={t.pm.noProfitabilityData}
                description={t.pm.noProfitabilityDesc}
              />
            </div>
          ) : (
            <>
              {/* Mobile Cards */}
              <div className="md:hidden divide-y divide-[var(--line)]">
                {projects.map((p) => (
                  <div key={p.fileId} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <CodeText value={p.fileCode} className="text-xs font-bold text-[var(--brand-text)]" />
                        <h4 className="text-sm font-bold text-[var(--ink)] truncate">{p.fileTitle}</h4>
                        <span className="text-xs text-[var(--mute)]">{p.clientName}</span>
                      </div>
                      {renderMarginTag(p.marginStatus, p.marginPercent)}
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs pt-2 border-t border-[var(--line)]">
                      <div>
                        <span className="text-[var(--mute)] block">{t.pm.colRevenueHT}</span>
                        <span className="font-mono font-bold text-[var(--ink)]">
                          <Money amount={p.officeRevenueHT} />
                        </span>
                      </div>
                      <div>
                        <span className="text-[var(--mute)] block">{t.pm.colNetProfit}</span>
                        <span
                          className={`font-mono font-bold ${
                            p.netProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                          }`}
                        >
                          <Money amount={p.netProfit} />
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs text-[var(--mute)]">
                      <span>
                        {t.pm.colTeamCost}: <Money amount={p.internalTeamCost} /> · {t.pm.colDirectCosts}:{' '}
                        <Money amount={p.directCostsTotal} />
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => onOpenFileMoney(p.fileId)}
                      >
                        {t.pm.openMoneyBtn}
                      </Button>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table */}
              <div className="hidden md:block overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.pm.colProject}</TableHead>
                      <TableHead align="end">{t.pm.colRevenueHT}</TableHead>
                      <TableHead align="end">{t.pm.colTeamCost}</TableHead>
                      <TableHead align="end">{t.pm.colDirectCosts}</TableHead>
                      <TableHead align="end">{t.pm.colNetProfit}</TableHead>
                      <TableHead>{t.pm.colMargin}</TableHead>
                      <TableHead align="end">{t.common.actions}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {projects.map((p) => (
                      <TableRow key={p.fileId}>
                        <TableCell>
                          <div className="space-y-0.5">
                            <CodeText value={p.fileCode} className="text-xs font-bold text-[var(--brand-text)]" />
                            <span className="block text-xs font-bold text-[var(--ink)]">{p.fileTitle}</span>
                            <span className="block text-xs text-[var(--mute)]">
                              {p.clientName} ·{' '}
                              {getLocalizedServiceName({ id: p.serviceKey, name: p.serviceName }, lang)}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell numeric className="font-bold text-xs">
                          <Money amount={p.officeRevenueHT} />
                          {p.workshopSupervisionRevenueHT > 0 && (
                            <span className="block text-xs font-normal text-[var(--mute)]">
                              {isFr ? 'Suivi :' : 'متابعة:'} <Money amount={p.workshopSupervisionRevenueHT} />
                            </span>
                          )}
                        </TableCell>
                        <TableCell numeric className="text-xs text-[var(--mute)]">
                          <Money amount={p.internalTeamCost} />
                          {p.effortHoursLogged > 0 && (
                            <span className="block text-xs">
                              <bdi dir="ltr">{p.effortHoursLogged}h</bdi>
                            </span>
                          )}
                        </TableCell>
                        <TableCell numeric className="text-xs text-[var(--mute)]">
                          <Money amount={p.directCostsTotal} />
                        </TableCell>
                        <TableCell numeric className="font-bold text-xs">
                          <span className={p.netProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}>
                            <Money amount={p.netProfit} />
                          </span>
                        </TableCell>
                        <TableCell>{renderMarginTag(p.marginStatus, p.marginPercent)}</TableCell>
                        <TableCell align="end">
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => onOpenFileMoney(p.fileId)}
                            icon={
                              isFr ? (
                                <ArrowRight className="w-3.5 h-3.5" />
                              ) : (
                                <ArrowLeft className="w-3.5 h-3.5" />
                              )
                            }
                          >
                            {t.pm.openMoneyBtn}
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </PanelContent>
      </Panel>
    </div>
  );
};
