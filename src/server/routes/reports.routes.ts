import type { Express } from 'express';
import { Response } from 'express';
import { db } from '../db.ts';
import { getAlgeriaTodayIso } from '../../utils/money.ts';
import { computeFileObligations, isOfficeAccountEnabled, isUnagreedQuote } from '../../utils/rules.ts';
import { getPaymentDueStatus } from '../../utils/paymentReminders.ts';
import { computeMarketingAnalytics } from '../../utils/marketing.ts';
import { computeProjectsOverview, computeStaffTeamStats, computeProfitabilityAnalytics } from '../../utils/pm.ts';
import { AuthenticatedRequest, authMiddleware, requireRoles, requireStaff } from './shared.ts';

import { visibleFiles, visibleClients, visibleTasks } from '../access.ts';
export function registerReportsRoutes(app: Express): void {
  // -------------------------------------------------------------
  // Manager Dashboard Overview
  // -------------------------------------------------------------
  app.get('/api/dashboard/overview', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const canSeeFinance = req.user?.role === 'manager' || req.user?.role === 'finance';
    const scopedFiles = visibleFiles(data.files, req.user);
    const today = getAlgeriaTodayIso();

    const activeFiles = scopedFiles.filter((f) => f.status !== 'closed' && f.status !== 'disputed');
    const activeFileIds = new Set(activeFiles.map((f) => f.id));
    const lateFiles = activeFiles.filter((f) => {
      return Boolean(f.dueDate && f.dueDate < today && f.status !== 'delivered'); // due today is not late yet
    });

    const blockedTasks = data.tasks.filter(
      (t) => activeFileIds.has(t.fileId) && (t.status === 'blocked' || t.isBlocked)
    );
    const leads = visibleClients(data.clients, data.files, req.user).filter((c) => c.status === 'lead');

    // Compute receivables & payment due alerts across active (non-archived) files if role allows
    let totalDue = 0;
    let totalPaid = 0;
    let refundsDue = 0;
    const paymentDueAlerts: any[] = [];
    if (canSeeFinance) {
      // Every file counts here: money owed to a client does not vanish with a closed or cancelled file
      for (const file of scopedFiles) {
        refundsDue += computeFileObligations(file, data.transactions.filter((t) => t.fileId === file.id)).overpaidAmount;
      }
      for (const file of activeFiles) {
        const fTxs = data.transactions.filter((t) => t.fileId === file.id);
        const b = computeFileObligations(file, fTxs);
        totalPaid += b.totalPaid;
        // Same definition as the receivables of the treasury
        if (!isOfficeAccountEnabled(file) || isUnagreedQuote(file, b.totalPaid)) continue;
        totalDue += b.remainingBalance > 0 ? b.remainingBalance : 0;

        if (b.remainingBalance > 0 && file.paymentDueDate) {
          const dueInfo = getPaymentDueStatus(b.remainingBalance, file.paymentDueDate);
          if (dueInfo.status === 'overdue' || dueInfo.status === 'due_today' || dueInfo.status === 'upcoming_3d') {
            const c = data.clients.find((cli) => cli.id === file.clientId);
            paymentDueAlerts.push({
              fileId: file.id,
              fileCode: file.code,
              title: file.title,
              clientId: file.clientId,
              clientName: c?.name,
              clientPhone: c?.phone,
              remainingBalance: b.remainingBalance,
              paymentDueDate: file.paymentDueDate,
              paymentDueNote: file.paymentDueNote,
              lastPaymentReminderAt: file.lastPaymentReminderAt,
              dueStatus: dueInfo.status,
              daysUntil: dueInfo.daysUntil,
              dueLabel: dueInfo.label,
            });
          }
        }
      }

      const severityRank: Record<string, number> = { overdue: 0, due_today: 1, upcoming_3d: 2 };
      paymentDueAlerts.sort(
        (a, b) =>
          (severityRank[a.dueStatus] ?? 9) - (severityRank[b.dueStatus] ?? 9) || (a.daysUntil ?? 0) - (b.daysUntil ?? 0)
      );
    }

    res.json({
      activeFilesCount: activeFiles.length,
      lateFilesCount: lateFiles.length,
      blockedTasksCount: blockedTasks.length,
      leadsCount: leads.length,
      totalDueMinor: canSeeFinance ? totalDue : null,
      totalPaidMinor: canSeeFinance ? totalPaid : null,
      refundsDueMinor: canSeeFinance ? refundsDue : null,
      paymentDueAlerts,
      lateFiles: lateFiles.map((f) => {
        const c = data.clients.find((cli) => cli.id === f.clientId);
        return {
          id: f.id,
          code: f.code,
          title: f.title,
          ownerName: f.ownerName,
          dueDate: f.dueDate,
          nextStep: f.nextStep,
          clientName: c?.name,
          status: f.status,
        };
      }),
      blockedTasks: blockedTasks.map((t) => {
        const f = data.files.find((fil) => fil.id === t.fileId);
        return {
          id: t.id,
          fileId: t.fileId,
          fileCode: f?.code,
          title: t.title,
          ownerName: t.ownerName,
          blockedReason: t.blockedReason,
          nextStep: t.nextStep,
        };
      }),
    });
  });

  // -------------------------------------------------------------
  // Marketing & Referrals Overview (التسويق والاستقطاب)
  // Monetary contract totals strictly restricted to manager & finance!
  // -------------------------------------------------------------
  app.get('/api/marketing/overview', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const canSeeFinance = req.user?.role === 'manager' || req.user?.role === 'finance';
    const scopedFiles = visibleFiles(data.files, req.user);
    const analytics = computeMarketingAnalytics(visibleClients(data.clients, data.files, req.user), scopedFiles, canSeeFinance);
    res.json({
      ...analytics,
      canSeeFinance,
    });
  });

  // -------------------------------------------------------------
  // Projects Management Module (تسيير المشاريع - Pilotage, Équipe & Rentabilité)
  // -------------------------------------------------------------
  app.get(
    '/api/projects-management/overview',
    authMiddleware,
    requireRoles(['manager', 'architect', 'workshop_lead', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const scopedFiles = visibleFiles(data.files, req.user);
      const overview = computeProjectsOverview(
        scopedFiles,
        visibleClients(data.clients, data.files, req.user),
        visibleTasks(data.tasks, scopedFiles),
        req.user!.id
      );
      res.json(overview);
    }
  );

  app.get(
    '/api/projects-management/team',
    authMiddleware,
    requireRoles(['manager', 'architect', 'workshop_lead', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const includeCosts = req.user!.role === 'manager';
      const scopedFiles = visibleFiles(data.files, req.user);
      const team = computeStaffTeamStats(data.users, scopedFiles, visibleTasks(data.tasks, scopedFiles), {
        includeCosts,
      });
      res.json({ team, canEditCosts: includeCosts });
    }
  );

  app.get(
    '/api/projects-management/profitability',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const result = computeProfitabilityAnalytics(
        data.files,
        data.clients,
        data.tasks,
        data.users,
        data.fundEntries || [],
        data.transactions || [],
        data.services || [],
        data.settings
      );
      res.json(result);
    }
  );
}
