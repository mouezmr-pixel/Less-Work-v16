/**
 * Matches the tasks of an existing file with the CURRENT catalog template, to propose new weights.
 * 1) by title, ignoring Arabic spelling variants (hamza, taa marbuta, diacritics), punctuation and spacing;
 * 2) otherwise by position, so a task renamed on one side still finds its counterpart. Position matches are only
 *    a proposal: the manager sees and confirms them.
 */
export interface WeightTaskInput {
  id: string;
  title: string;
  weight?: number;
}
export interface WeightTemplateInput {
  title: string;
  weight?: number;
  weightPercent?: number;
}
export interface WeightProposal {
  taskId: string;
  title: string;
  current: number | null;
  proposed: number | null;
  match: 'title' | 'order' | null;
  templateTitle: string | null;
}

export function normalizeTaskTitle(v: string): string {
  return v
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .toLowerCase();
}

export function proposeTaskWeights(tasks: WeightTaskInput[], template: WeightTemplateInput[]): WeightProposal[] {
  const used = new Set<number>();
  const found: Array<{ index: number; match: 'title' | 'order' } | null> = tasks.map((task) => {
    const key = normalizeTaskTitle(task.title);
    const index = template.findIndex((t, i) => !used.has(i) && normalizeTaskTitle(t.title) === key);
    if (index < 0) return null;
    used.add(index);
    return { index, match: 'title' };
  });
  tasks.forEach((_, i) => {
    if (!found[i] && i < template.length && !used.has(i)) {
      used.add(i);
      found[i] = { index: i, match: 'order' };
    }
  });
  return tasks.map((task, i) => {
    const hit = found[i];
    const item = hit ? template[hit.index] : undefined;
    const w = item ? item.weightPercent ?? item.weight : undefined;
    return {
      taskId: task.id,
      title: task.title,
      current: task.weight ?? null,
      proposed: w ?? null,
      match: w === undefined ? null : hit!.match,
      templateTitle: item?.title ?? null,
    };
  });
}
