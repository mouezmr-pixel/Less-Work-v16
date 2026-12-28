import React, { useState, useEffect, useCallback } from 'react';
import { User } from '../../types/index.ts';
import type {
  ProjectsManagementOverview,
  StaffTeamMemberStats,
  ProjectsProfitabilityResponse,
} from '../../utils/pm.ts';
import { api } from '../../services/api.ts';
import { navigate } from '../../router.tsx';
import { PageHead } from '../ui/PageHead.tsx';
import { Tabs, TabItem } from '../ui/Tabs.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { PmProjectsTab } from './PmProjectsTab.tsx';
import { PmTeamTab } from './PmTeamTab.tsx';
import { PmProfitabilityTab } from './PmProfitabilityTab.tsx';

interface ProjectsManagementViewProps {
  currentUser: User | null;
}

type PmTabKey = 'projects' | 'team' | 'profitability';

export const ProjectsManagementView: React.FC<ProjectsManagementViewProps> = ({
  currentUser,
}) => {
  const { dir, t } = useLanguage();
  const toast = useToast();

  const canSeeProfitability =
    currentUser?.role === 'manager' || currentUser?.role === 'finance';

  const [activeTab, setActiveTab] = useState<PmTabKey>('projects');
  const [overview, setOverview] = useState<ProjectsManagementOverview | null>(null);
  const [teamData, setTeamData] = useState<{
    team: StaffTeamMemberStats[];
    canEditCosts: boolean;
  } | null>(null);
  const [profitability, setProfitability] = useState<ProjectsProfitabilityResponse | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [ov, tm, prof] = await Promise.all([
        api.getProjectsOverview(),
        api.getProjectsTeam(),
        canSeeProfitability ? api.getProjectsProfitability() : Promise.resolve(null),
      ]);
      setOverview(ov);
      setTeamData(tm);
      if (prof) setProfitability(prof);
    } catch (err: any) {
      toast.error(err.message || t.common.errorGeneric);
    } finally {
      setIsLoading(false);
    }
  }, [canSeeProfitability, toast, t.common.errorGeneric]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const tabItems: TabItem[] = [
    {
      id: 'projects',
      label: t.pm.tabProjects,
    },
    {
      id: 'team',
      label: t.pm.tabTeam,
    },
    ...(canSeeProfitability
      ? [
          {
            id: 'profitability',
            label: t.pm.tabProfitability,
          },
        ]
      : []),
  ];

  const effectiveTab: PmTabKey =
    activeTab === 'profitability' && !canSeeProfitability ? 'projects' : activeTab;

  return (
    <div className="space-y-6 text-start" dir={dir}>
      <PageHead title={t.pm.title} meta={t.pm.subtitle} />

      <Tabs
        tabs={tabItems}
        activeTab={effectiveTab}
        onChange={(id) => setActiveTab(id as PmTabKey)}
      />

      {isLoading ? (
        <PageSkeleton rows={5} />
      ) : (
        <>
          {effectiveTab === 'projects' && overview && (
            <PmProjectsTab
              overview={overview}
              onOpenFileWork={(fileId) => navigate(`/files/${fileId}/work`)}
            />
          )}

          {effectiveTab === 'team' && teamData && (
            <PmTeamTab
              team={teamData.team}
              canEditCosts={teamData.canEditCosts}
              onRefresh={loadAll}
            />
          )}

          {effectiveTab === 'profitability' && canSeeProfitability && profitability && (
            <PmProfitabilityTab
              data={profitability}
              onOpenFileMoney={(fileId) => navigate(`/files/${fileId}/money`)}
            />
          )}
        </>
      )}
    </div>
  );
};
