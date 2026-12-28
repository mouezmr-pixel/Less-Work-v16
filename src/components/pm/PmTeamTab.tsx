import React, { useState } from 'react';
import { PencilSimple, UsersThree, CheckCircle, Clock, WarningCircle } from '@phosphor-icons/react';
import { UserRole } from '../../types/index.ts';
import type { StaffLoadStatus, StaffTeamMemberStats } from '../../utils/pm.ts';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { Money, Num } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface PmTeamTabProps {
  team: StaffTeamMemberStats[];
  canEditCosts: boolean;
  onRefresh: () => void;
}

export const PmTeamTab: React.FC<PmTeamTabProps> = ({
  team,
  canEditCosts,
  onRefresh,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();

  const [editingMember, setEditingMember] = useState<StaffTeamMemberStats | null>(null);
  const [monthlyCost, setMonthlyCost] = useState('');
  const [stdHours, setStdHours] = useState('176');
  const [targetWeekly, setTargetWeekly] = useState('');
  const [isSaving, setIsSaving] = useState(false);

  const roleLabels: Record<UserRole, string> = {
    manager: t.roles.manager,
    architect: t.roles.architect,
    workshop_lead: t.roles.workshop_lead,
    finance: t.roles.finance,
    viewer: t.roles.viewer,
    client: t.roles.client,
  };

  const renderLoadTag = (status: StaffLoadStatus) => {
    switch (status) {
      case 'overloaded':
        return <Tag variant="bad">{t.pm.loadOverloaded}</Tag>;
      case 'available':
        return <Tag variant="ok">{t.pm.loadAvailable}</Tag>;
      default:
        return <Tag variant="info">{t.pm.loadBalanced}</Tag>;
    }
  };

  const openCostModal = (m: StaffTeamMemberStats) => {
    setEditingMember(m);
    setMonthlyCost(m.monthlyCostDzd !== undefined && m.monthlyCostDzd > 0 ? String(m.monthlyCostDzd) : '');
    setStdHours(String(m.standardMonthlyHours || 176));
    setTargetWeekly(m.targetWeeklyTasks !== undefined ? String(m.targetWeeklyTasks) : '');
  };

  const handleSaveCostProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !canEditCosts) return;
    setIsSaving(true);
    try {
      await api.updateUserCostProfile(editingMember.userId, {
        monthlyCostDzd: monthlyCost === '' ? 0 : Number(monthlyCost),
        standardMonthlyHours: Number(stdHours) > 0 ? Number(stdHours) : 176,
        targetWeeklyTasks: targetWeekly === '' ? null : Number(targetWeekly),
      });
      toast.success(t.pm.toastCostSaved);
      setEditingMember(null);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || t.common.errorGeneric);
    } finally {
      setIsSaving(false);
    }
  };

  if (team.length === 0) {
    return (
      <EmptyState
        icon={<UsersThree className="w-7 h-7" weight="duotone" />}
        title={isFr ? 'Aucun collaborateur actif' : 'لا يوجد أعضاء فريق نشطون'}
        description={
          isFr
            ? 'Ajoutez des architectes et conducteurs de travaux dans Paramètres pour suivre la charge.'
            : 'أضف المهندسين ومسؤولي الورشة من الإعدادات لمتابعة عبء العمل والإنتاجية.'
        }
      />
    );
  }

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {team.map((m) => (
          <div
            key={m.userId}
            className="p-4 sm:p-5 rounded-xl bg-[var(--surface)] border border-[var(--line)] space-y-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm sm:text-base font-bold text-[var(--ink)] truncate">
                    {m.displayName}
                  </h3>
                  <Tag variant={m.role === 'manager' ? 'neutral' : 'info'}>
                    {roleLabels[m.role] || m.role}
                  </Tag>
                  {renderLoadTag(m.loadStatus)}
                </div>
                <p className="text-xs font-mono text-[var(--mute)]">
                  <bdi dir="ltr">@{m.username}</bdi>
                </p>
              </div>

              {canEditCosts && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openCostModal(m)}
                  icon={<PencilSimple className="w-3.5 h-3.5" />}
                >
                  {t.pm.editCostBtn}
                </Button>
              )}
            </div>

            {/* Current Workload Strip */}
            <div className="grid grid-cols-3 gap-2">
              <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-center">
                <span className="text-xs text-[var(--mute)] block">{t.pm.teamActiveFiles}</span>
                <span className="text-base font-bold font-mono tabular-nums text-[var(--ink)]">
                  <Num value={m.activeFilesCount} />
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-center">
                <span className="text-xs text-[var(--mute)] block">{t.pm.teamOpenTasks}</span>
                <span className="text-base font-bold font-mono tabular-nums text-[var(--brand-text)]">
                  <Num value={m.openTasksCount} />
                </span>
              </div>
              <div
                className={`p-2.5 rounded-lg border text-center ${
                  m.overdueTasksCount > 0
                    ? 'bg-[var(--bad-bg)] border-[var(--bad-line)]'
                    : 'bg-[var(--surface-subtle)] border-[var(--line)]'
                }`}
              >
                <span className="text-xs text-[var(--mute)] block">{t.pm.teamOverdueTasks}</span>
                <span
                  className={`text-base font-bold font-mono tabular-nums inline-flex items-center gap-1 ${
                    m.overdueTasksCount > 0 ? 'text-[var(--bad)]' : 'text-[var(--ink)]'
                  }`}
                >
                  {m.overdueTasksCount > 0 && <WarningCircle className="w-3.5 h-3.5" weight="fill" />}
                  <Num value={m.overdueTasksCount} />
                </span>
              </div>
            </div>

            {/* Productivity Metrics */}
            <div className="pt-3 border-t border-[var(--line)] grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
              <div>
                <span className="text-[var(--mute)] block">{t.pm.teamCompleted30d}</span>
                <span className="font-bold text-[var(--ink)] font-mono tabular-nums flex items-center gap-1 mt-0.5">
                  <CheckCircle className="w-3.5 h-3.5 text-[var(--ok)]" weight="fill" />
                  <Num value={m.completedLast30d} />{' '}
                  <span className="text-xs text-[var(--mute)] font-normal">
                    ({m.completedAllTime})
                  </span>
                </span>
              </div>
              <div>
                <span className="text-[var(--mute)] block">{t.pm.teamOnTimeRate}</span>
                <span className="font-bold text-[var(--ink)] font-mono tabular-nums block mt-0.5">
                  {m.onTimeRatePercent !== null ? (
                    <bdi dir="ltr">{m.onTimeRatePercent}%</bdi>
                  ) : (
                    '—'
                  )}
                </span>
              </div>
              <div>
                <span className="text-[var(--mute)] block">{t.pm.teamAvgTurnaround}</span>
                <span className="font-bold text-[var(--ink)] font-mono tabular-nums block mt-0.5">
                  {m.avgTurnaroundDays !== null ? (
                    <bdi dir="ltr">
                      {m.avgTurnaroundDays} {isFr ? 'j' : 'ي'}
                    </bdi>
                  ) : (
                    '—'
                  )}
                </span>
              </div>
              <div>
                <span className="text-[var(--mute)] block">{t.pm.teamEffortHours}</span>
                <span className="font-bold text-[var(--ink)] font-mono tabular-nums flex items-center gap-1 mt-0.5">
                  <Clock className="w-3.5 h-3.5 text-[var(--brand-text)]" />
                  <bdi dir="ltr">
                    {m.effortHoursDelivered} {isFr ? 'h' : 'سا'}
                  </bdi>
                </span>
              </div>
            </div>

            {/* Manager-only Cost Rate */}
            {canEditCosts && (
              <div className="p-2.5 rounded-lg bg-[var(--brand-soft)]/45 border border-[var(--info-line)]/50 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[var(--mute)] font-semibold">{t.pm.costRateSummary}:</span>
                {m.monthlyCostDzd && m.monthlyCostDzd > 0 ? (
                  <span className="font-mono font-bold text-[var(--ink)]">
                    <Money amount={m.monthlyCostDzd} /> / {isFr ? 'mois' : 'شهر'} (
                    <Money amount={m.hourlyCostDzd || 0} />/{isFr ? 'h' : 'سا'})
                  </span>
                ) : (
                  <span className="text-[var(--warn)] font-semibold">{t.pm.costNotConfigured}</span>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Edit Staff Cost Profile Modal (Manager Only) */}
      <Dialog
        isOpen={Boolean(editingMember)}
        onClose={() => setEditingMember(null)}
        title={
          editingMember
            ? `${t.pm.editCostModalTitle}: ${editingMember.displayName}`
            : t.pm.editCostModalTitle
        }
        description={t.pm.editCostModalDesc}
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setEditingMember(null)} disabled={isSaving}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="staff-cost-form" variant="primary" size="sm" loading={isSaving}>
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="staff-cost-form" onSubmit={handleSaveCostProfile} className="space-y-4">
          <Field label={t.pm.monthlyCostLabel} htmlFor="staff-monthly-cost">
            <Input
              id="staff-monthly-cost"
              type="number"
              min="0"
              step="any"
              value={monthlyCost}
              onChange={(e) => setMonthlyCost(e.target.value)}
              dir="ltr"
              className="font-mono font-bold"
              placeholder="88000"
            />
            <MoneyInputHint amountDzd={monthlyCost} />
          </Field>

          <Field label={t.pm.stdHoursLabel} htmlFor="staff-std-hours">
            <Input
              id="staff-std-hours"
              type="number"
              min="1"
              step="1"
              value={stdHours}
              onChange={(e) => setStdHours(e.target.value)}
              dir="ltr"
              className="font-mono"
            />
          </Field>

          <Field label={t.pm.targetTasksLabel} htmlFor="staff-target-tasks">
            <Input
              id="staff-target-tasks"
              type="number"
              min="0"
              step="1"
              value={targetWeekly}
              onChange={(e) => setTargetWeekly(e.target.value)}
              dir="ltr"
              className="font-mono"
              placeholder="5"
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
};
