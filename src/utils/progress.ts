import { FileItem, Task } from '../types/index.ts';

export interface ProjectProgressResult {
  percent: number;
  mode: 'auto' | 'manual';
  stageLabel: string;
  tasksCompleted: number;
  tasksTotal: number;
  qualityCompleted: number;
  qualityTotal: number;
  hasNoTasks: boolean;
}

/**
 * Computes physical project progress (%).
 * In 'auto' mode, progress is computed 100% from Tasks (weighted completion),
 * completely decoupled from Quality Checklist (Quality Gate) and cash liquidity.
 */
export function computeProjectProgress(
  file?: Pick<
    FileItem,
    'progressMode' | 'manualProgressPercent' | 'progressStageLabel' | 'qualityChecklist'
  > | null,
  tasks: Pick<Task, 'status' | 'weight' | 'weightPercent' | 'scope'>[] = []
): ProjectProgressResult {
  const safeTasks = (Array.isArray(tasks) ? tasks : []).filter(
    (t) => t.scope !== 'workshop_craftsman'
  );
  const safeQuality = Array.isArray(file?.qualityChecklist) ? file!.qualityChecklist : [];

  const tasksCompleted = safeTasks.filter((t) => t.status === 'done').length;
  const tasksTotal = safeTasks.length;
  const qualityCompleted = safeQuality.filter((q) => q.isCompleted).length;
  const qualityTotal = safeQuality.length;

  const stageLabel = file?.progressStageLabel ? file.progressStageLabel.trim() : '';

  if (file?.progressMode === 'manual') {
    const raw = Number(file.manualProgressPercent ?? 0);
    const clamped = isNaN(raw) ? 0 : Math.max(0, Math.min(100, Math.round(raw)));
    return {
      percent: clamped,
      mode: 'manual',
      stageLabel,
      tasksCompleted,
      tasksTotal,
      qualityCompleted,
      qualityTotal,
      hasNoTasks: tasksTotal === 0,
    };
  }

  const explicitWeights = safeTasks
    .map((t) => t.weightPercent ?? t.weight)
    .filter((raw) => raw !== undefined && !isNaN(Number(raw)) && Number(raw) > 0)
    .map((raw) => Number(raw));

  const hasPositiveExplicitWeights = explicitWeights.length > 0;
  const fallbackWeight = hasPositiveExplicitWeights
    ? Math.max(1, Math.round((explicitWeights.reduce((a, b) => a + b, 0) / explicitWeights.length) * 100) / 100)
    : 1;

  let totalWeight = 0;
  let completedWeight = 0;
  for (const t of safeTasks) {
    const raw = t.weightPercent ?? t.weight;
    const w =
      hasPositiveExplicitWeights && raw !== undefined && !isNaN(Number(raw)) && Number(raw) > 0
        ? Number(raw)
        : fallbackWeight;
    totalWeight += w;
    if (t.status === 'done') {
      completedWeight += w;
    }
  }

  const percent = totalWeight > 0 ? Math.round((completedWeight / totalWeight) * 100) : 0;

  return {
    percent,
    mode: 'auto',
    stageLabel,
    tasksCompleted,
    tasksTotal,
    qualityCompleted,
    qualityTotal,
    hasNoTasks: tasksTotal === 0,
  };
}
