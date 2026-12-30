import {
  Client,
  FileItem,
  FundEntry,
  OfficeDirectCostCategory,
  PercentageBasis,
  Service,
  ServicePricingMethod,
  Settings,
  Task,
  User,
} from '../types/index.ts';
import { computeProjectProgress, ProjectProgressResult } from './progress.ts';
import { isCancelledFile } from './rules.ts';
import { roundHalfUp, TransactionRecord, getAlgeriaTodayIso } from './money.ts';
import { computeFundSummary, followUpAccrualEndDate } from './fund.ts';
import { getFileActiveTracks } from './rules.ts';
import { calculateFollowUpFee, calculateWorkshopMonths } from './services.ts';
import type { AppLanguage } from '../i18n/types.ts';

export type ScheduleHealth = 'on_track' | 'soon' | 'overdue' | 'no_date';
export type StaffLoadStatus = 'available' | 'balanced' | 'overloaded';
export type ProfitabilityMarginStatus = 'excellent' | 'acceptable' | 'critical';

export interface ProjectOverviewItem {
  id: string;
  code: string;
  title: string;
  kind: FileItem['kind'];
  hasStudyTrack: boolean;
  hasWorkshopTrack: boolean;
  fieldProgressPercent: number;
  status: FileItem['status'];
  serviceType: string;
  serviceName: string;
  clientId: string;
  clientName: string;
  ownerId?: string;
  ownerName: string;
  dueDate?: string;
  projectProgress: ProjectProgressResult;
  overdueTasksCount: number;
  openTasksCount: number;
  scheduleHealth: ScheduleHealth;
  nextStep?: string;
  hasMyTask: boolean;
}

export interface ProjectsManagementOverview {
  kpis: {
    activeProjectsCount: number;
    onTrackCount: number;
    atRiskOrOverdueCount: number;
    avgCompletionPercent: number;
    avgStudyProgressPercent: number;
    avgWorkshopProgressPercent: number;
    workshopProjectsCount: number;
  };
  projects: ProjectOverviewItem[];
}

export interface StaffTeamMemberStats {
  userId: string;
  displayName: string;
  username: string;
  role: User['role'];
  activeFilesCount: number;
  openTasksCount: number;
  overdueTasksCount: number;
  loadStatus: StaffLoadStatus;
  completedLast30d: number;
  completedAllTime: number;
  onTimeRatePercent: number | null;
  avgTurnaroundDays: number | null;
  effortHoursDelivered: number;
  // Manager-only cost profile (omitted for non-managers)
  monthlyCostDzd?: number;
  standardMonthlyHours?: number;
  hourlyCostDzd?: number;
  targetWeeklyTasks?: number;
}

export interface ProjectProfitabilityRow {
  fileId: string;
  fileCode: string;
  fileTitle: string;
  kind: FileItem['kind'];
  status: FileItem['status'];
  serviceKey: string;
  serviceName: string;
  clientName: string;
  ownerName: string;
  progressPercent: number;
  officeStudyRevenueHT: number;
  workshopSupervisionRevenueHT: number;
  officeRevenueHT: number;
  internalTeamCost: number;
  effortHoursLogged: number;
  directCostsTotal: number;
  totalCost: number;
  netProfit: number;
  marginPercent: number;
  marginStatus: ProfitabilityMarginStatus;
}

export interface ServiceProfitabilityRank {
  serviceKey: string;
  serviceName: string;
  projectsCount: number;
  totalRevenueHT: number;
  totalCost: number;
  netProfit: number;
  avgMarginPercent: number;
  marginStatus: ProfitabilityMarginStatus;
}

export interface ProjectsProfitabilityResponse {
  kpis: {
    projectsCount: number;
    totalRevenueHT: number;
    totalTeamCost: number;
    totalDirectCosts: number;
    totalCost: number;
    totalNetProfit: number;
    overallMarginPercent: number;
  };
  projects: ProjectProfitabilityRow[];
  servicesRanking: ServiceProfitabilityRank[];
}

export function getOfficeDirectCostCategoryLabel(
  category: OfficeDirectCostCategory | string,
  lang: AppLanguage = 'ar'
): string {
  const isFr = lang === 'fr';
  switch (category) {
    case 'subcontract_bet':
      return isFr ? 'Sous-traitance BET / Génie civil' : 'مناولة مكتب دراسات (هندسة مدنية)';
    case 'topography':
      return isFr ? 'Levé topographique / Géotechnique' : 'رفع طبوغرافي / دراسة تربة';
    case 'printing':
      return isFr ? 'Tirage plans & impression' : 'سحب المخططات والطباعة';
    case 'travel':
      return isFr ? 'Déplacements & Visites' : 'تنقلات ومعاينات ميدانية';
    case 'other':
    default:
      return isFr ? 'Autres frais directs' : 'مصاريف مباشرة أخرى';
  }
}

export function getStaffHourlyRate(user?: Pick<User, 'monthlyCostDzd' | 'standardMonthlyHours'> | null): number {
  if (!user || !user.monthlyCostDzd || user.monthlyCostDzd <= 0) return 0;
  const stdHours =
    user.standardMonthlyHours && user.standardMonthlyHours > 0
      ? user.standardMonthlyHours
      : 176;
  return roundHalfUp(user.monthlyCostDzd / stdHours);
}

function diffCalendarDays(aIso: string, bIso: string): number {
  const msA = Date.parse(aIso.slice(0, 10) + 'T00:00:00Z');
  const msB = Date.parse(bIso.slice(0, 10) + 'T00:00:00Z');
  if (isNaN(msA) || isNaN(msB)) return 0;
  return Math.round((msB - msA) / 86_400_000);
}

export function computeProjectsOverview(
  files: FileItem[],
  clients: Client[],
  tasks: Task[],
  currentUserId?: string,
  now: Date = new Date()
): ProjectsManagementOverview {
  const todayIso = getAlgeriaTodayIso(now);
  const clientMap = new Map(clients.map((c) => [c.id, c]));

  const activeFiles = files.filter((f) => f.status !== 'closed' && f.status !== 'disputed' && !isCancelledFile(f));

  const projects: ProjectOverviewItem[] = activeFiles.map((f) => {
    const fileTasks = tasks.filter((t) => t.fileId === f.id);
    const projectProgress = computeProjectProgress(f, fileTasks);
    const openTasks = fileTasks.filter((t) => t.status !== 'done');
    const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < todayIso);

    let scheduleHealth: ScheduleHealth = 'no_date';
    if (f.dueDate) {
      const daysLeft = diffCalendarDays(todayIso, f.dueDate);
      if (daysLeft < 0 || overdueTasks.length > 0) {
        scheduleHealth = 'overdue';
      } else if (daysLeft <= 5) {
        scheduleHealth = 'soon';
      } else {
        scheduleHealth = 'on_track';
      }
    } else if (overdueTasks.length > 0) {
      scheduleHealth = 'overdue';
    }

    const client = clientMap.get(f.clientId);
    const hasMyTask = Boolean(
      currentUserId &&
        (f.ownerId === currentUserId || fileTasks.some((t) => t.ownerId === currentUserId))
    );

    const tracks = getFileActiveTracks(f);
    const fieldProgressPercent = Math.max(0, Math.min(100, Math.round(f.fieldProgressPercent ?? f.workshopFollowUp?.fieldProgressPercent ?? 0)));

    return {
      id: f.id,
      code: f.code,
      title: f.title,
      kind: f.kind,
      hasStudyTrack: tracks.hasStudyTrack,
      hasWorkshopTrack: tracks.hasWorkshopTrack,
      fieldProgressPercent,
      status: f.status,
      serviceType: f.serviceType,
      serviceName: f.serviceSnapshot?.serviceName || f.serviceType || '',
      clientId: f.clientId,
      clientName: client?.name || '—',
      ownerId: f.ownerId,
      ownerName: f.ownerName || '—',
      dueDate: f.dueDate,
      projectProgress,
      overdueTasksCount: overdueTasks.length,
      openTasksCount: openTasks.length,
      scheduleHealth,
      nextStep: f.nextStep,
      hasMyTask,
    };
  });

  const activeProjectsCount = projects.length;
  const atRiskOrOverdueCount = projects.filter(
    (p) => p.scheduleHealth === 'overdue' || p.overdueTasksCount > 0 || p.status === 'blocked'
  ).length;
  const onTrackCount = Math.max(0, activeProjectsCount - atRiskOrOverdueCount);
  const avgCompletionPercent =
    activeProjectsCount > 0
      ? Math.round(
          projects.reduce((sum, p) => sum + p.projectProgress.percent, 0) / activeProjectsCount
        )
      : 0;
  const studyProjects = projects.filter((p) => p.hasStudyTrack);
  const workshopProjects = projects.filter((p) => p.hasWorkshopTrack);
  const avgStudyProgressPercent =
    studyProjects.length > 0
      ? Math.round(studyProjects.reduce((sum, p) => sum + p.projectProgress.percent, 0) / studyProjects.length)
      : 0;
  const avgWorkshopProgressPercent =
    workshopProjects.length > 0
      ? Math.round(workshopProjects.reduce((sum, p) => sum + p.fieldProgressPercent, 0) / workshopProjects.length)
      : 0;

  return {
    kpis: {
      activeProjectsCount,
      onTrackCount,
      atRiskOrOverdueCount,
      avgCompletionPercent,
      avgStudyProgressPercent,
      avgWorkshopProgressPercent,
      workshopProjectsCount: workshopProjects.length,
    },
    projects,
  };
}

export function computeStaffTeamStats(
  users: User[],
  files: FileItem[],
  tasks: Task[],
  options: { includeCosts?: boolean; now?: Date } = {}
): StaffTeamMemberStats[] {
  const now = options.now ?? new Date();
  const todayIso = getAlgeriaTodayIso(now);
  const cutoff30dMs = now.getTime() - 30 * 86_400_000;
  const includeCosts = Boolean(options.includeCosts);

  const activeFiles = files.filter((f) => f.status !== 'closed' && f.status !== 'disputed' && !isCancelledFile(f));
  const activeFileIds = new Set(activeFiles.map((f) => f.id));

  const staffUsers = users.filter(
    (u) => !u.isDisabled && ['manager', 'architect', 'workshop_lead', 'finance'].includes(u.role)
  );

  return staffUsers.map((u) => {
    const activeAssignedFileIds = new Set<string>();
    for (const f of activeFiles) {
      if (f.ownerId === u.id) activeAssignedFileIds.add(f.id);
    }

    const userTasksAll = tasks.filter(
      (t) => t.ownerId === u.id || t.completedByUserId === u.id
    );
    const userOpenTasks = tasks.filter(
      (t) => t.ownerId === u.id && t.status !== 'done' && activeFileIds.has(t.fileId)
    );
    for (const t of userOpenTasks) {
      activeAssignedFileIds.add(t.fileId);
    }

    const overdueTasksCount = userOpenTasks.filter(
      (t) => t.dueDate && t.dueDate < todayIso
    ).length;

    const activeFilesCount = activeAssignedFileIds.size;
    const openTasksCount = userOpenTasks.length;

    let loadStatus: StaffLoadStatus = 'balanced';
    if (overdueTasksCount > 0 || openTasksCount >= 6 || activeFilesCount >= 5) {
      loadStatus = 'overloaded';
    } else if (openTasksCount <= 1 && activeFilesCount <= 1) {
      loadStatus = 'available';
    }

    const completedTasks = userTasksAll.filter(
      (t) =>
        t.status === 'done' &&
        (t.completedByUserId ? t.completedByUserId === u.id : t.ownerId === u.id)
    );

    const completedLast30d = completedTasks.filter((t) => {
      const refIso = t.completedAt || t.createdAt;
      const ts = Date.parse(refIso);
      return !isNaN(ts) && ts >= cutoff30dMs;
    }).length;

    const completedWithDue = completedTasks.filter((t) => Boolean(t.dueDate));
    let onTimeRatePercent: number | null = null;
    if (completedWithDue.length > 0) {
      const onTimeCount = completedWithDue.filter((t) => {
        const doneDate = (t.completedAt || t.createdAt || todayIso).slice(0, 10);
        return doneDate <= t.dueDate!;
      }).length;
      onTimeRatePercent = Math.round((onTimeCount / completedWithDue.length) * 100);
    }

    const completedWithDuration = completedTasks.filter((t) => Boolean(t.completedAt && t.createdAt));
    let avgTurnaroundDays: number | null = null;
    if (completedWithDuration.length > 0) {
      const totalDays = completedWithDuration.reduce((sum, t) => {
        const ms = Date.parse(t.completedAt!) - Date.parse(t.createdAt);
        return sum + Math.max(0, ms / 86_400_000);
      }, 0);
      avgTurnaroundDays = Math.round((totalDays / completedWithDuration.length) * 10) / 10;
    }

    const effortHoursDelivered =
      Math.round(
        completedTasks.reduce((sum, t) => {
          const hrs =
            t.actualHours !== undefined && t.actualHours > 0
              ? Number(t.actualHours)
              : t.estimatedHours !== undefined && t.estimatedHours > 0
              ? Number(t.estimatedHours)
              : 0;
          return sum + hrs;
        }, 0) * 10
      ) / 10;

    const base: StaffTeamMemberStats = {
      userId: u.id,
      displayName: u.displayName,
      username: u.username,
      role: u.role,
      activeFilesCount,
      openTasksCount,
      overdueTasksCount,
      loadStatus,
      completedLast30d,
      completedAllTime: completedTasks.length,
      onTimeRatePercent,
      avgTurnaroundDays,
      effortHoursDelivered,
    };

    if (includeCosts) {
      const monthlyCostDzd = Number(u.monthlyCostDzd || 0);
      const standardMonthlyHours = Number(u.standardMonthlyHours || 176);
      base.monthlyCostDzd = monthlyCostDzd;
      base.standardMonthlyHours = standardMonthlyHours;
      base.hourlyCostDzd = getStaffHourlyRate(u);
      base.targetWeeklyTasks = u.targetWeeklyTasks;
    }

    return base;
  });
}

export function computeProfitabilityAnalytics(
  files: FileItem[],
  clients: Client[],
  tasks: Task[],
  users: User[],
  fundEntries: FundEntry[],
  _transactions: TransactionRecord[],
  _services: Service[],
  settings: Settings,
  now: Date = new Date()
): ProjectsProfitabilityResponse {
  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const userMap = new Map(users.map((u) => [u.id, u]));
  const todayIso = getAlgeriaTodayIso(now);

  // Exclude cancelled / rejected / duplicate files from firm profitability ranking
  const eligibleFiles = files.filter((f) => !isCancelledFile(f));

  const projectRows: ProjectProfitabilityRow[] = eligibleFiles.map((file) => {
    const fileTasks = tasks.filter((t) => t.fileId === file.id);
    const prog = computeProjectProgress(file, fileTasks);

    // 1. Office Study Revenue (HT, strictly excluding pass-through TVA)
    let officeStudyRevenueHT = 0;
    if (file.officeAccountEnabled !== false && file.fee_total !== null && file.fee_total !== undefined && file.fee_total > 0) {
      if (file.fee_ht !== undefined && file.fee_ht !== null && file.fee_ht >= 0) {
        officeStudyRevenueHT = roundHalfUp(file.fee_ht);
      } else if (file.taxEnabled && (file.taxRate ?? 0) > 0) {
        officeStudyRevenueHT = roundHalfUp(file.fee_total / (1 + (file.taxRate ?? 19) / 100));
      } else {
        officeStudyRevenueHT = roundHalfUp(file.fee_total);
      }
    }

    // 2. Earned Workshop Supervision Fee (strictly excluding owner's execution construction fund)
    let workshopSupervisionRevenueHT = 0;
    const hasFund =
      file.kind === 'workshop' ||
      Boolean((file.fundEnabled || file.projectFundEnabled) && (file.workshopEstimate || file.estimatedBudget || file.contractValue));
    if (hasFund) {
      const snap =
        file.kind === 'workshop' && file.serviceSnapshot
          ? file.serviceSnapshot
          : {
              pricingMethod: 'percentage' as ServicePricingMethod,
              value: file.workshopEstimate?.supervisionFeePercent ?? 15,
              percentageBasis: file.workshopEstimate?.feeBasis ?? ('actual_expenses' as PercentageBasis),
            };
      const method = snap?.pricingMethod === 'monthly' ? 'monthly' : 'percentage';
      const rate = snap?.value ?? 15;
      const basis = snap?.percentageBasis || 'actual_expenses';
      const monthlyAmt =
        (snap as any)?.monthlyAmount !== undefined
          ? Number((snap as any).monthlyAmount)
          : method === 'monthly'
          ? Number(snap?.value || 0)
          : 0;
      const startDate = file.startDate || (snap as any)?.startDate || file.createdAt.split('T')[0];
      const endDate = followUpAccrualEndDate(file, todayIso);

      const fileFundEntries = fundEntries.filter((e) => e.fileId === file.id);
      const fundSummary = computeFundSummary(fileFundEntries, { file, monthCountingMethod: settings.monthCountingMethod });
      const contractValue =
        file.workshopEstimate?.estimatedConstructionCost ||
        file.contractValue ||
        file.estimatedBudget?.result ||
        0;

      if (method === 'monthly') {
        const months = calculateWorkshopMonths(
          startDate,
          endDate,
          settings.monthCountingMethod || 'started_month'
        );
        workshopSupervisionRevenueHT = roundHalfUp(months * monthlyAmt);
      } else {
        workshopSupervisionRevenueHT = roundHalfUp(
          calculateFollowUpFee(rate, basis, {
            actualExpenses: fundSummary.totalSpent,
            contractValue,
            ownerFundsReceived: fundSummary.totalReceived,
          })
        );
      }
    }

    const officeRevenueHT = officeStudyRevenueHT + workshopSupervisionRevenueHT;

    // 3. Internal Team Cost (sum of task hours × assignee hourly rate)
    let internalTeamCost = 0;
    let effortHoursLogged = 0;
    for (const t of fileTasks) {
      const hours =
        t.actualHours !== undefined && t.actualHours > 0
          ? Number(t.actualHours)
          : t.estimatedHours !== undefined && t.estimatedHours > 0
          ? Number(t.estimatedHours)
          : 0;
      if (hours <= 0) continue;
      effortHoursLogged += hours;
      const assignee = userMap.get(t.ownerId || file.ownerId || '');
      const hourlyRate = getStaffHourlyRate(assignee);
      if (hourlyRate > 0) {
        internalTeamCost += roundHalfUp(hours * hourlyRate);
      }
    }
    effortHoursLogged = Math.round(effortHoursLogged * 10) / 10;

    // 4. Direct Office Expenses
    const directCostsTotal = (file.officeDirectCosts || []).reduce(
      (sum, item) => (item.voidedAt ? sum : sum + roundHalfUp(item.amount || 0)),
      0
    );

    const totalCost = internalTeamCost + directCostsTotal;
    const netProfit = officeRevenueHT - totalCost;
    const marginPercent =
      officeRevenueHT > 0
        ? Math.round(((netProfit / officeRevenueHT) * 100) * 10) / 10
        : totalCost > 0
        ? -100
        : 0;

    const marginStatus: ProfitabilityMarginStatus =
      marginPercent >= 40 ? 'excellent' : marginPercent >= 15 ? 'acceptable' : 'critical';

    const serviceKey = file.serviceSnapshot?.serviceId || file.serviceType || 'other';
    const serviceName = file.serviceSnapshot?.serviceName || file.serviceType || '—';

    return {
      fileId: file.id,
      fileCode: file.code,
      fileTitle: file.title,
      kind: file.kind,
      status: file.status,
      serviceKey,
      serviceName,
      clientName: clientMap.get(file.clientId)?.name || '—',
      ownerName: file.ownerName || '—',
      progressPercent: prog.percent,
      officeStudyRevenueHT,
      workshopSupervisionRevenueHT,
      officeRevenueHT,
      internalTeamCost,
      effortHoursLogged,
      directCostsTotal,
      totalCost,
      netProfit,
      marginPercent,
      marginStatus,
    };
  });

  // Sort projects by netProfit desc
  projectRows.sort((a, b) => b.netProfit - a.netProfit);

  // Aggregate Service Ranking
  const serviceMap = new Map<
    string,
    {
      serviceKey: string;
      serviceName: string;
      projectsCount: number;
      totalRevenueHT: number;
      totalCost: number;
      netProfit: number;
    }
  >();

  for (const row of projectRows) {
    const cur = serviceMap.get(row.serviceKey) || {
      serviceKey: row.serviceKey,
      serviceName: row.serviceName,
      projectsCount: 0,
      totalRevenueHT: 0,
      totalCost: 0,
      netProfit: 0,
    };
    cur.projectsCount += 1;
    cur.totalRevenueHT += row.officeRevenueHT;
    cur.totalCost += row.totalCost;
    cur.netProfit += row.netProfit;
    serviceMap.set(row.serviceKey, cur);
  }

  const servicesRanking: ServiceProfitabilityRank[] = Array.from(serviceMap.values())
    .map((s) => {
      const avgMarginPercent =
        s.totalRevenueHT > 0
          ? Math.round(((s.netProfit / s.totalRevenueHT) * 100) * 10) / 10
          : s.totalCost > 0
          ? -100
          : 0;
      const marginStatus: ProfitabilityMarginStatus =
        avgMarginPercent >= 40 ? 'excellent' : avgMarginPercent >= 15 ? 'acceptable' : 'critical';
      return {
        ...s,
        avgMarginPercent,
        marginStatus,
      };
    })
    .sort((a, b) => b.netProfit - a.netProfit);

  const totalRevenueHT = projectRows.reduce((s, r) => s + r.officeRevenueHT, 0);
  const totalTeamCost = projectRows.reduce((s, r) => s + r.internalTeamCost, 0);
  const totalDirectCosts = projectRows.reduce((s, r) => s + r.directCostsTotal, 0);
  const totalCost = totalTeamCost + totalDirectCosts;
  const totalNetProfit = totalRevenueHT - totalCost;
  const overallMarginPercent =
    totalRevenueHT > 0
      ? Math.round(((totalNetProfit / totalRevenueHT) * 100) * 10) / 10
      : totalCost > 0
      ? -100
      : 0;

  return {
    kpis: {
      projectsCount: projectRows.length,
      totalRevenueHT,
      totalTeamCost,
      totalDirectCosts,
      totalCost,
      totalNetProfit,
      overallMarginPercent,
    },
    projects: projectRows,
    servicesRanking,
  };
}
