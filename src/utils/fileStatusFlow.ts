import type { FileStatus } from '../types/index.ts';

/**
 * Allowed moves between the active statuses of a file. This is a PROPOSED map: edit it to match how the office works.
 *
 * - "closed" is reached through the dedicated closing/cancellation flow (reason required), from any active status.
 * - "disputed" is reached and left through the dispute actions, never through a plain status change.
 * - A closed file is only re-opened by the manager (separate rule on the server).
 */
export const FILE_STATUS_TRANSITIONS: Partial<Record<FileStatus, FileStatus[]>> = {
  new: ['preparing', 'in_progress', 'waiting_client', 'waiting_authority', 'blocked'],
  preparing: ['new', 'in_progress', 'waiting_client', 'waiting_authority', 'blocked'],
  in_progress: ['preparing', 'waiting_client', 'waiting_authority', 'blocked', 'quality_review', 'delivered'],
  waiting_client: ['preparing', 'in_progress', 'waiting_authority', 'blocked', 'quality_review'],
  waiting_authority: ['in_progress', 'waiting_client', 'blocked', 'quality_review', 'delivered'],
  blocked: ['new', 'preparing', 'in_progress', 'waiting_client', 'waiting_authority'],
  quality_review: ['in_progress', 'waiting_client', 'waiting_authority', 'blocked', 'delivered'],
  delivered: ['in_progress', 'quality_review', 'waiting_authority'],
};

/** Statuses reachable by an ordinary status change from `from` (closing is a separate action). */
export function allowedNextStatuses(from: FileStatus): FileStatus[] {
  return FILE_STATUS_TRANSITIONS[from] ?? [];
}

export function isAllowedStatusTransition(from: FileStatus, to: FileStatus): boolean {
  if (from === to) return true;
  if (to === 'closed') return from !== 'disputed';
  return allowedNextStatuses(from).includes(to);
}
