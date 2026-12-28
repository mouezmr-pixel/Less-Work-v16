import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  UsersThree,
  Handshake,
  TrendUp,
  MagnifyingGlass,
  FolderOpen,
  CaretDown,
  CaretUp,
  ArrowCounterClockwise,
} from '@phosphor-icons/react';
import { User } from '../types/index.ts';
import { api } from '../services/api.ts';
import {
  MarketingAnalyticsResult,
  ReferrerLeaderboardEntry,
  getAcquisitionChannelLabel,
} from '../utils/marketing.ts';
import { useLanguage } from '../contexts/LanguageContext.tsx';
import { PageHead } from './ui/PageHead.tsx';
import { StatStrip, StatItem } from './ui/StatStrip.tsx';
import { Panel, PanelHeader, PanelTitle, PanelContent } from './ui/Panel.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from './ui/Table.tsx';
import { Tag } from './ui/Tag.tsx';
import { StatusBadge } from './ui/Badge.tsx';
import { Button } from './ui/Button.tsx';
import { Input } from './ui/Field.tsx';
import { EmptyState } from './ui/EmptyState.tsx';
import { PageSkeleton } from './ui/Skeleton.tsx';
import { Num, Money, Percent, DateText, CodeText } from './ui/Format.tsx';

interface MarketingOverviewResponse extends MarketingAnalyticsResult {
  canSeeFinance: boolean;
}

interface MarketingViewProps {
  currentUser: User | null;
  onOpenClient: (clientId: string) => void;
  onOpenFile: (fileId: string) => void;
}

export const MarketingView: React.FC<MarketingViewProps> = ({
  currentUser,
  onOpenClient,
  onOpenFile,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const [data, setData] = useState<MarketingOverviewResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [referrerSearch, setReferrerSearch] = useState('');
  const [selectedReferrer, setSelectedReferrer] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await api.getMarketingOverview();
      setData(res);
    } catch (err: any) {
      setError(err.message || (isFr ? 'Impossible de charger les statistiques marketing' : 'تعذر تحميل تحليلات التسويق والاستقطاب'));
    } finally {
      setIsLoading(false);
    }
  }, [isFr]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const canSeeFinance =
    Boolean(data?.canSeeFinance) &&
    (currentUser?.role === 'manager' || currentUser?.role === 'finance');

  const filteredReferrers = useMemo(() => {
    if (!data?.referrers) return [];
    const q = referrerSearch.trim().toLowerCase();
    if (!q) return data.referrers;
    return data.referrers.filter(
      (r) =>
        r.referrerTag.toLowerCase().includes(q) ||
        r.clients.some((c) => c.name.toLowerCase().includes(q))
    );
  }, [data, referrerSearch]);

  const activeReferrerEntry: ReferrerLeaderboardEntry | null = useMemo(() => {
    if (!data?.referrers || !selectedReferrer) return null;
    return data.referrers.find((r) => r.referrerTag === selectedReferrer) || null;
  }, [data, selectedReferrer]);

  if (isLoading && !data) {
    return (
      <div className="space-y-6 text-start" dir={dir}>
        <PageHead title={t.settings.marketingTitle} meta={t.settings.marketingSubtitle} />
        <PageSkeleton rows={5} />
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-6 text-start" dir={dir}>
        <PageHead title={t.settings.marketingTitle} />
        <Panel>
          <PanelContent>
            <EmptyState
              icon={<TrendUp className="w-8 h-8" />}
              title={isFr ? 'Impossible de charger les données marketing' : 'تعذر تحميل بيانات التسويق'}
              description={error}
              action={
                <Button variant="primary" size="sm" onClick={loadOverview} icon={<ArrowCounterClockwise className="w-4 h-4" />}>
                  {isFr ? 'Réessayer' : 'إعادة المحاولة'}
                </Button>
              }
            />
          </PanelContent>
        </Panel>
      </div>
    );
  }

  const kpis = data?.kpis;
  const stats: StatItem[] = [
    {
      id: 'tracked-clients',
      label: t.settings.marketingTotalClients,
      value: <Num value={kpis?.trackedClientsCount ?? 0} />,
      subtext: `${isFr ? 'sur' : 'من أصل'} ${kpis?.totalClientsCount ?? 0} ${isFr ? 'client(s)' : 'زبون مسجل'}`,
      tag: <Tag variant="info">{isFr ? 'Sources qualifiées' : 'مصادر مسجلة'}</Tag>,
    },
    {
      id: 'referral-clients',
      label: isFr ? 'Clients issus de recommandations' : 'زبائن عن طريق التوصية',
      value: <Num value={kpis?.referralClientsCount ?? 0} />,
      subtext: `${data?.referrers.length ?? 0} ${t.settings.marketingReferrersTitle}`,
      tag: <Tag variant="ok">{isFr ? 'Prescripteurs' : 'توصيات'}</Tag>,
    },
    {
      id: 'top-channel',
      label: isFr ? 'Canal principal d’acquisition' : 'القناة الأولى للاستقطاب',
      value: kpis?.topChannel
        ? getAcquisitionChannelLabel(kpis.topChannel.channel as any, lang)
        : t.acquisitionChannels.unspecified,
      subtext: kpis?.topChannel
        ? `${kpis.topChannel.count} ${isFr ? 'client(s)' : 'زبائن'}`
        : isFr ? 'Aucun canal défini' : 'لم تُحدد قنوات بعد',
    },
    canSeeFinance
      ? {
          id: 'referral-revenue',
          label: t.settings.marketingTotalContract,
          value: <Money amount={kpis?.totalApprovedContractMinor ?? 0} />,
          subtext: isFr ? 'Total honoraires validés issus de recommandations' : 'إجمالي الأتعاب المعتمدة من التوصيات',
          prominent: true,
        }
      : {
          id: 'active-referrers',
          label: isFr ? 'Prescripteurs & partenaires actifs' : 'سفراء المكتب النشطون',
          value: <Num value={data?.referrers.length ?? 0} />,
          subtext: isFr ? 'Tags de recommandation enregistrés' : 'وسوم التوصية المسجلة في النظام',
        },
  ];

  return (
    <div className="space-y-6 text-start" dir={dir}>
      <PageHead
        title={t.settings.marketingTitle}
        meta={t.settings.marketingSubtitle}
        action={
          <Button
            variant="secondary"
            size="sm"
            onClick={loadOverview}
            loading={isLoading}
            icon={<ArrowCounterClockwise className="w-4 h-4" />}
          >
            {isFr ? 'Actualiser' : 'تحديث'}
          </Button>
        }
      />

      <StatStrip stats={stats} />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Channel Breakdown */}
        <Panel className="lg:col-span-5">
          <PanelHeader>
            <PanelTitle className="flex items-center gap-2">
              <TrendUp className="w-4 h-4 text-[var(--brand-text)]" />
              <span>{t.settings.marketingChannelsTitle}</span>
            </PanelTitle>
          </PanelHeader>
          <PanelContent className="space-y-4">
            {!data || data.channels.length === 0 ? (
              <EmptyState
                icon={<UsersThree className="w-8 h-8" />}
                title={t.settings.marketingNoData}
                description={
                  isFr
                    ? 'Renseignez le canal d’acquisition lors de la création des fiches clients pour activer l’analyse.'
                    : 'أضف مصدر الاستقطاب عند تسجيل الزبائن أو تعديل ملفاتهم لعرض التحليل.'
                }
              />
            ) : (
              data.channels.map((ch) => (
                <div
                  key={ch.channel}
                  className="p-3 rounded-lg border border-[var(--line)] bg-[var(--bg)] space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
                      {ch.channel === 'unspecified'
                        ? t.acquisitionChannels.unspecified
                        : getAcquisitionChannelLabel(ch.channel, lang)}
                    </span>
                    <div className="flex items-center gap-2 text-xs text-[var(--mute)]">
                      <span className="font-semibold text-[var(--ink)] tabular-nums">
                        <Num value={ch.clientsCount} /> {isFr ? 'client(s)' : 'زبون'}
                      </span>
                      <Tag variant={ch.channel === 'referral' ? 'ok' : ch.channel === 'unspecified' ? 'neutral' : 'info'}>
                        <Percent value={ch.percent} />
                      </Tag>
                    </div>
                  </div>

                  {/* Horizontal bar */}
                  <div className="w-full h-2 rounded-full bg-[var(--surface)] border border-[var(--line)] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        ch.channel === 'referral'
                          ? 'bg-[var(--ok)]'
                          : ch.channel === 'unspecified'
                          ? 'bg-[var(--line-strong)]'
                          : 'bg-[var(--brand)]'
                      }`}
                      style={{ width: `${Math.max(ch.percent > 0 ? 4 : 0, Math.min(100, ch.percent))}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mute)]">
                    <span>
                      {t.settings.marketingTotalFiles}:{' '}
                      <strong className="text-[var(--ink)]"><Num value={ch.filesCount} /></strong>
                    </span>
                    {canSeeFinance && ch.totalApprovedFeesMinor !== null && (
                      <span>
                        {t.settings.marketingTotalContract}:{' '}
                        <strong className="text-[var(--ink)]"><Money amount={ch.totalApprovedFeesMinor} /></strong>
                      </span>
                    )}
                  </div>

                  {ch.platforms.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1 border-t border-[var(--line)]">
                      {ch.platforms.map((p) => (
                        <Tag key={p.platform} variant="neutral">
                          <span>{p.platform}</span>
                          <span className="ms-1 opacity-75">
                            (<Num value={p.count} />)
                          </span>
                        </Tag>
                      ))}
                    </div>
                  )}
                </div>
              ))
            )}
          </PanelContent>
        </Panel>

        {/* Referrer Leaderboard */}
        <Panel className="lg:col-span-7">
          <PanelHeader className="flex-wrap">
            <PanelTitle className="flex items-center gap-2">
              <Handshake className="w-4 h-4 text-[var(--ok)]" />
              <span>{t.settings.marketingReferrersTitle}</span>
            </PanelTitle>
            <div className="relative w-full sm:w-56">
              <Input
                value={referrerSearch}
                onChange={(e) => setReferrerSearch(e.target.value)}
                placeholder={t.common.search}
                className="ps-9"
              />
              <MagnifyingGlass className="w-4 h-4 text-[var(--mute)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>
          </PanelHeader>

          <PanelContent className="p-0">
            {filteredReferrers.length === 0 ? (
              <div className="p-6">
                <EmptyState
                  icon={<Handshake className="w-8 h-8" />}
                  title={isFr ? 'Aucun prescripteur correspondant' : 'لا توجد توصيات مطابقة'}
                  description={
                    isFr
                      ? 'Ajoutez un tag « Recommandé par » sur une fiche client pour suivre ses dossiers et apports ici.'
                      : 'عند إضافة وسم «مرسل من طرف» لزبون جديد أو حالي، سيظهر السفير هنا مع تتبع زبائنه وملفاته.'
                  }
                />
              </div>
            ) : (
              <>
                <div className="divide-y divide-[var(--line)] md:hidden">
                  {filteredReferrers.map((entry) => {
                    const isExpanded = selectedReferrer === entry.referrerTag;
                    return (
                      <div key={entry.referrerTag} className="p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setSelectedReferrer(isExpanded ? null : entry.referrerTag)
                            }
                            className="flex items-center gap-2 text-sm font-bold text-[var(--brand-text)] hover:underline cursor-pointer text-start"
                          >
                            <Tag variant="ok">{entry.referrerTag}</Tag>
                            {isExpanded ? <CaretUp className="w-3.5 h-3.5" /> : <CaretDown className="w-3.5 h-3.5" />}
                          </button>
                          <DateText value={entry.lastReferralDate} className="text-xs text-[var(--mute)]" />
                        </div>

                        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--ink-2)]">
                          <span>
                            {t.nav.clients}: <strong><Num value={entry.clientsCount} /></strong>
                          </span>
                          <span>
                            {t.nav.files}: <strong><Num value={entry.filesCount} /></strong>
                          </span>
                          <span>
                            {t.badges.closed}: <strong><Num value={entry.settledFilesCount} /></strong>
                          </span>
                          {canSeeFinance && entry.totalApprovedFeesMinor !== null && (
                            <span>
                              {t.fileDetail.moneyAgreedFeeLabel}:{' '}
                              <strong className="text-[var(--ink)]"><Money amount={entry.totalApprovedFeesMinor} /></strong>
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="hidden md:block overflow-x-auto">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{t.settings.marketingReferrersTitle}</TableHead>
                        <TableHead>{t.nav.clients}</TableHead>
                        <TableHead>{t.nav.files}</TableHead>
                        <TableHead>{`${isFr ? 'Actifs' : 'نشط'} / ${t.badges.closed}`}</TableHead>
                        {canSeeFinance && <TableHead>{t.settings.marketingTotalContract}</TableHead>}
                        <TableHead>{t.common.date}</TableHead>
                        <TableHead className="w-10">{isFr ? 'Détails' : 'التفاصيل'}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredReferrers.map((entry) => {
                        const isExpanded = selectedReferrer === entry.referrerTag;
                        return (
                          <TableRow
                            key={entry.referrerTag}
                            className={`cursor-pointer transition-colors ${
                              isExpanded ? 'bg-[var(--brand-soft)]/30' : 'hover:bg-[var(--bg)]'
                            }`}
                            onClick={() =>
                              setSelectedReferrer(isExpanded ? null : entry.referrerTag)
                            }
                          >
                            <TableCell>
                              <Tag variant="ok">{entry.referrerTag}</Tag>
                            </TableCell>
                            <TableCell className="font-bold">
                              <Num value={entry.clientsCount} />
                            </TableCell>
                            <TableCell>
                              <Num value={entry.filesCount} />
                            </TableCell>
                            <TableCell className="text-xs text-[var(--mute)]">
                              <span className="text-[var(--ink)] font-medium">
                                <Num value={entry.activeFilesCount} />
                              </span>
                              {' / '}
                              <span className="text-[var(--ok)] font-medium">
                                <Num value={entry.settledFilesCount} />
                              </span>
                            </TableCell>
                            {canSeeFinance && (
                              <TableCell className="font-semibold text-[var(--ink)]">
                                {entry.totalApprovedFeesMinor !== null ? (
                                  <Money amount={entry.totalApprovedFeesMinor} />
                                ) : (
                                  '—'
                                )}
                              </TableCell>
                            )}
                            <TableCell className="text-xs text-[var(--mute)]">
                              <DateText value={entry.lastReferralDate} />
                            </TableCell>
                            <TableCell>
                              <Button
                                variant="ghost"
                                size="sm"
                                icon={
                                  isExpanded ? (
                                    <CaretUp className="w-4 h-4" />
                                  ) : (
                                    <CaretDown className="w-4 h-4" />
                                  )
                                }
                                aria-label={isFr ? 'Détails' : 'التفاصيل'}
                              />
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              </>
            )}
          </PanelContent>
        </Panel>
      </div>

      {/* Selected Referrer Drill-Down */}
      {activeReferrerEntry && (
        <Panel>
          <PanelHeader>
            <PanelTitle className="flex items-center gap-2">
              <Handshake className="w-4 h-4 text-[var(--ok)]" />
              <span>{isFr ? 'Détail des apports du prescripteur :' : 'تفاصيل إحالات السفير:'}</span>
              <Tag variant="ok">{activeReferrerEntry.referrerTag}</Tag>
            </PanelTitle>
            <Button variant="ghost" size="sm" onClick={() => setSelectedReferrer(null)}>
              {t.common.close}
            </Button>
          </PanelHeader>
          <PanelContent className="space-y-3">
            {activeReferrerEntry.clients.map((client) => (
              <div
                key={client.id}
                className="p-3.5 rounded-lg border border-[var(--line)] bg-[var(--bg)] flex flex-col gap-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => onOpenClient(client.id)}
                      className="text-sm font-bold text-[var(--brand-text)] hover:underline cursor-pointer"
                    >
                      {client.name}
                    </button>
                    {client.phone && (
                      <CodeText value={client.phone} className="text-xs text-[var(--mute)]" />
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-xs text-[var(--mute)]">
                    <span>{t.common.date}:</span>
                    <DateText value={client.createdAt} />
                  </div>
                </div>

                {client.files.length === 0 ? (
                  <p className="text-xs text-[var(--mute)]">
                    {t.portal.noFilesTitle}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {client.files.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onOpenFile(f.id)}
                        className="inline-flex items-center gap-2 px-2.5 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:border-[var(--brand)] text-xs transition-colors cursor-pointer"
                      >
                        <FolderOpen className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                        <CodeText value={f.code} className="font-semibold text-[var(--ink)]" />
                        <span className="text-[var(--ink-2)]">{f.title}</span>
                        <StatusBadge status={f.status} />
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </PanelContent>
        </Panel>
      )}
    </div>
  );
};
