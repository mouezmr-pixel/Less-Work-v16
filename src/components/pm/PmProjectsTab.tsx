import React, { useState, useMemo } from 'react';
import { ArrowLeft, ArrowRight, FolderOpen, WarningCircle } from '@phosphor-icons/react';
import { FileKind } from '../../types/index.ts';
import type { ProjectsManagementOverview, ScheduleHealth } from '../../utils/pm.ts';
import { StatStrip, StatItem } from '../ui/StatStrip.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { CodeText, DateText, Num, Percent } from '../ui/Format.tsx';
import { getLocalizedServiceName } from '../../i18n/ar.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { formatTemplate } from '../../i18n/types.ts';

interface PmProjectsTabProps {
  overview: ProjectsManagementOverview;
  onOpenFileWork: (fileId: string) => void;
}

export const PmProjectsTab: React.FC<PmProjectsTabProps> = ({
  overview,
  onOpenFileWork,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const [scopeFilter, setScopeFilter] = useState<'all' | 'mine' | 'at_risk'>('all');
  const [kindFilter, setKindFilter] = useState<'all' | FileKind>('all');

  const { kpis, projects } = overview;

  const filteredProjects = useMemo(() => {
    return projects.filter((p) => {
      if (scopeFilter === 'mine' && !p.hasMyTask) return false;
      if (
        scopeFilter === 'at_risk' &&
        p.scheduleHealth !== 'overdue' &&
        p.overdueTasksCount === 0 &&
        p.status !== 'blocked'
      ) {
        return false;
      }
      if (kindFilter !== 'all' && p.kind !== kindFilter) return false;
      return true;
    });
  }, [projects, scopeFilter, kindFilter]);

  const stats: StatItem[] = [
    {
      id: 'pm-active',
      label: t.pm.kpiActiveProjects,
      value: <Num value={kpis.activeProjectsCount} />,
      subtext: t.pm.kpiActiveProjectsSub,
    },
    {
      id: 'pm-ontrack',
      label: t.pm.kpiOnTrack,
      value: <Num value={kpis.onTrackCount} />,
      tag: <Tag variant="ok">{t.pm.healthOnTrack}</Tag>,
    },
    {
      id: 'pm-risk',
      label: t.pm.kpiAtRisk,
      value: <Num value={kpis.atRiskOrOverdueCount} />,
      tag: (
        <Tag variant={kpis.atRiskOrOverdueCount > 0 ? 'bad' : 'ok'}>
          {kpis.atRiskOrOverdueCount > 0 ? t.pm.healthOverdue : t.pm.healthOnTrack}
        </Tag>
      ),
    },
    {
      id: 'pm-avg',
      label: isFr ? 'Moy. avancement études' : 'متوسط تقدم الدراسات',
      value: (
        <bdi dir="ltr" className="tabular-nums">
          <Num value={kpis.avgStudyProgressPercent ?? kpis.avgCompletionPercent} />%
        </bdi>
      ),
      prominent: true,
    },
    ...(kpis.workshopProjectsCount > 0
      ? [
          {
            id: 'pm-avg-wrk',
            label: isFr ? 'Moy. avancement chantiers' : 'متوسط إنجاز الورشات',
            value: (
              <bdi dir="ltr" className="tabular-nums">
                <Num value={kpis.avgWorkshopProgressPercent ?? 0} />%
              </bdi>
            ),
          },
        ]
      : []),
  ];

  const renderHealthTag = (health: ScheduleHealth) => {
    switch (health) {
      case 'overdue':
        return <Tag variant="bad">{t.pm.healthOverdue}</Tag>;
      case 'soon':
        return <Tag variant="warn">{t.pm.healthSoon}</Tag>;
      case 'on_track':
        return <Tag variant="ok">{t.pm.healthOnTrack}</Tag>;
      default:
        return <Tag variant="neutral">{t.pm.healthNoDate}</Tag>;
    }
  };

  return (
    <div className="space-y-5 text-start" dir={dir}>
      <StatStrip stats={stats} />

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 p-3 rounded-xl bg-[var(--surface)] border border-[var(--line)]">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={lang === 'fr' ? 'Afficher' : 'العرض'}>
          <span className="text-xs font-semibold text-[var(--mute)] pe-1">{lang === 'fr' ? 'Afficher :' : 'العرض:'}</span>
          {[
            { id: 'all', label: t.pm.filterAllProjects },
            { id: 'mine', label: t.pm.filterMyProjects },
            { id: 'at_risk', label: t.pm.filterAtRisk },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setScopeFilter(btn.id as any)}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                scopeFilter === btn.id
                  ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                  : 'bg-[var(--surface-subtle)] text-[var(--mute)] hover:text-[var(--ink)] border border-[var(--line)]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label={t.files.colTrack}>
          <span className="text-xs font-semibold text-[var(--mute)] pe-1">{t.files.colTrack}:</span>
          {[
            { id: 'all', label: t.common.all },
            { id: 'office', label: t.tracks.officeShort },
            { id: 'workshop', label: t.tracks.workshopShort },
          ].map((btn) => (
            <button
              key={btn.id}
              type="button"
              onClick={() => setKindFilter(btn.id as any)}
              className={`min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                kindFilter === btn.id
                  ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border border-[var(--brand-text)]/30'
                  : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {filteredProjects.length === 0 ? (
        <EmptyState
          icon={<FolderOpen className="w-7 h-7" weight="duotone" />}
          title={t.pm.noProjectsTitle}
          description={t.pm.noProjectsDesc}
        />
      ) : (
        <>
          {/* Mobile Cards */}
          <div className="md:hidden space-y-3">
            {filteredProjects.map((p) => {
              const serviceLabel = getLocalizedServiceName(
                { id: p.serviceType, name: p.serviceName },
                lang
              );
              return (
                <div
                  key={p.id}
                  className="p-4 rounded-xl bg-[var(--surface)] border border-[var(--line)] space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <CodeText value={p.code} className="text-xs text-[var(--brand-text)] font-bold" />
                        {renderHealthTag(p.scheduleHealth)}
                      </div>
                      <h3 className="text-sm font-bold text-[var(--ink)] truncate">{p.title}</h3>
                      <p className="text-xs text-[var(--mute)]">
                        {[p.clientName, serviceLabel !== '—' ? serviceLabel : null].filter(Boolean).join(" · ")}
                      </p>
                    </div>
                  </div>

                  {/* Dual Track Progress */}
                  <div className="space-y-2">
                    {p.hasStudyTrack && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[var(--ink)]">
                            {isFr ? 'Étude :' : 'الدراسة:'}{' '}
                            <bdi dir="ltr" className="font-mono font-bold text-[var(--ok)] tabular-nums">
                              {p.projectProgress.percent}%
                            </bdi>{' '}
                            <span className="text-[var(--mute)] tabular-nums">
                              ({p.projectProgress.tasksCompleted}/{p.projectProgress.tasksTotal})
                            </span>
                          </span>
                          <Tag
                            variant={
                              p.projectProgress.qualityTotal > 0 &&
                              p.projectProgress.qualityCompleted === p.projectProgress.qualityTotal
                                ? 'ok'
                                : 'neutral'
                            }
                          >
                            {formatTemplate(t.fileDetail.qualityGateBadge, {
                              done: p.projectProgress.qualityCompleted,
                              total: p.projectProgress.qualityTotal,
                            })}
                          </Tag>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[var(--line)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--ok)]"
                            style={{ width: `${Math.min(100, p.projectProgress.percent)}%` }}
                          />
                        </div>
                      </div>
                    )}
                    {p.hasWorkshopTrack && (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-[var(--ink)]">
                            {isFr ? 'Chantier :' : 'الورشة:'}{' '}
                            <bdi dir="ltr" className="font-mono font-bold text-[var(--warn)] tabular-nums">
                              {p.fieldProgressPercent}%
                            </bdi>{' '}
                            <span className="text-[var(--mute)]">({isFr ? 'terrain' : 'ميداني'})</span>
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-[var(--line)] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-[var(--warn)]"
                            style={{ width: `${Math.min(100, p.fieldProgressPercent)}%` }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line)] text-xs">
                    <span className="text-[var(--mute)]">
                      {p.ownerName} · <DateText value={p.dueDate} />
                    </span>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => onOpenFileWork(p.id)}
                      icon={
                        isFr ? (
                          <ArrowRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowLeft className="w-3.5 h-3.5" />
                        )
                      }
                    >
                      {t.pm.openWorkBtn}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.pm.colProject}</TableHead>
                  <TableHead>{t.pm.colAssignee}</TableHead>
                  <TableHead>{t.pm.colTaskProgress}</TableHead>
                  <TableHead>{t.pm.colQualityGate}</TableHead>
                  <TableHead>{t.pm.colSchedule}</TableHead>
                  <TableHead align="end">{t.common.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredProjects.map((p) => {
                  const serviceLabel = getLocalizedServiceName(
                    { id: p.serviceType, name: p.serviceName },
                    lang
                  );
                  return (
                    <TableRow key={p.id}>
                      <TableCell>
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <CodeText value={p.code} className="text-xs font-bold text-[var(--brand-text)]" />
                            <Tag variant={p.hasWorkshopTrack && p.hasStudyTrack ? 'ok' : p.hasWorkshopTrack ? 'warn' : 'info'}>
                              {p.hasWorkshopTrack && p.hasStudyTrack
                                ? isFr
                                  ? 'Étude + Chantier'
                                  : 'دراسة + ورشة'
                                : p.hasWorkshopTrack
                                ? t.tracks.workshopShort
                                : t.tracks.officeShort}
                            </Tag>
                          </div>
                          <span className="font-bold text-xs text-[var(--ink)] block">{p.title}</span>
                          <span className="text-xs text-[var(--mute)] block">
                            {[p.clientName, serviceLabel !== '—' ? serviceLabel : null].filter(Boolean).join(" · ")}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell className="text-xs font-semibold text-[var(--ink)]">
                        {p.ownerName}
                      </TableCell>
                      <TableCell className="min-w-[190px]">
                        <div className="space-y-1.5">
                          {p.hasStudyTrack && (
                            <div className="space-y-0.5">
                              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                                <span className="font-sans font-semibold text-[var(--ink-2)]">
                                  {isFr ? 'Étude :' : 'الدراسة:'}{' '}
                                  <strong className="font-mono text-[var(--ok)]">
                                    <Percent value={p.projectProgress.percent} />
                                  </strong>
                                </span>
                                <span className="text-[var(--mute)]">
                                  {p.projectProgress.tasksCompleted}/{p.projectProgress.tasksTotal}
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--ok)]"
                                  style={{ width: `${Math.min(100, p.projectProgress.percent)}%` }}
                                />
                              </div>
                            </div>
                          )}
                          {p.hasWorkshopTrack && (
                            <div className="space-y-0.5">
                              <div className="flex items-center justify-between text-xs font-mono tabular-nums">
                                <span className="font-sans font-semibold text-[var(--ink-2)]">
                                  {isFr ? 'Chantier :' : 'الورشة:'}{' '}
                                  <strong className="font-mono text-[var(--warn)]">
                                    <Percent value={p.fieldProgressPercent} />
                                  </strong>
                                </span>
                                <span className="font-sans text-xs text-[var(--mute)]">
                                  {isFr ? 'terrain' : 'ميداني'}
                                </span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--warn)]"
                                  style={{ width: `${Math.min(100, p.fieldProgressPercent)}%` }}
                                />
                              </div>
                            </div>
                          )}
                          {p.overdueTasksCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-xs text-[var(--bad)] font-semibold">
                              <WarningCircle className="w-3 h-3" weight="fill" />
                              <Num value={p.overdueTasksCount} /> {t.pm.overdueTasksLabel}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Tag
                          variant={
                            p.projectProgress.qualityTotal > 0 &&
                            p.projectProgress.qualityCompleted === p.projectProgress.qualityTotal
                              ? 'ok'
                              : 'neutral'
                          }
                        >
                          {p.projectProgress.qualityCompleted}/{p.projectProgress.qualityTotal}
                        </Tag>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          {renderHealthTag(p.scheduleHealth)}
                          <span className="text-xs text-[var(--mute)] block">
                            <DateText value={p.dueDate} />
                          </span>
                        </div>
                      </TableCell>
                      <TableCell align="end">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => onOpenFileWork(p.id)}
                          icon={
                            isFr ? (
                              <ArrowRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowLeft className="w-3.5 h-3.5" />
                            )
                          }
                        >
                          {t.pm.openWorkBtn}
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
};
