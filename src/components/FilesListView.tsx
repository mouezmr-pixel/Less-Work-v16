import React, { useState } from 'react';
import { Plus, MagnifyingGlass, FolderOpen, Archive, CaretLeft, WarningCircle, Prohibit } from '@phosphor-icons/react';
import { User, FileStatus } from '../types/index.ts';
import { isDualTrackFile, isCancelledFile, getCloseReasonLabel, getFileActiveTracks } from '../utils/rules.ts';
import { PageHead } from './ui/PageHead.tsx';
import { Button } from './ui/Button.tsx';
import { Badge, BadgeVariant } from './ui/Badge.tsx';
import { Tag } from './ui/Tag.tsx';
import { Input, Select } from './ui/Field.tsx';
import { CodeText, DateText, Num } from './ui/Format.tsx';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from './ui/Table.tsx';
import { EmptyState } from './ui/EmptyState.tsx';
import { PageSkeleton } from './ui/Skeleton.tsx';
import { useLanguage } from '../contexts/LanguageContext.tsx';

interface FilesListViewProps {
  files: any[];
  currentUser: User | null;
  isLoading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  onOpenFileDetail: (fileId: string) => void;
  onOpenNewFile: () => void;
}

const STATUS_VARIANTS: Record<FileStatus, BadgeVariant> = {
  new: 'neutral',
  preparing: 'attention',
  in_progress: 'info',
  waiting_client: 'attention',
  waiting_authority: 'attention',
  blocked: 'late',
  quality_review: 'attention',
  delivered: 'success',
  closed: 'neutral',
  disputed: 'late',
};

/** Progress for the tracks a file really has: study (task-based), workshop (field), or both as two labelled bars. */
const FileProgressBars: React.FC<{
  file: any;
  variant: 'card' | 'cell';
}> = ({ file, variant }) => {
  const { t, lang } = useLanguage();
  const { hasStudyTrack, hasWorkshopTrack } = getFileActiveTracks(file);
  const studyPct = Math.min(100, Math.max(0, file.projectProgress?.percent ?? 0));
  const fieldPct = Math.min(100, Math.max(0, file.fieldProgressPercent ?? 0));
  const showStudy = hasStudyTrack || !hasWorkshopTrack;
  const showField = hasWorkshopTrack;
  const rows: Array<{ key: string; label: string; pct: number; color: string }> = [];
  const single = showStudy !== showField;
  if (showStudy) {
    rows.push({
      key: 'study',
      label: single && variant === 'card' ? file.projectProgress?.stageLabel || t.files.progressLabel : lang === 'fr' ? 'Étude' : 'دراسة',
      pct: studyPct,
      color: 'bg-[var(--ok)]',
    });
  }
  if (showField) {
    rows.push({ key: 'field', label: lang === 'fr' ? 'Chantier' : 'ورشة', pct: fieldPct, color: 'bg-[var(--brand)]' });
  }
  return (
    <div className={variant === 'cell' ? (rows.length > 1 ? 'w-32 space-y-1.5' : 'w-24') : 'space-y-1.5'}>
      {rows.map((r) => (
        <div key={r.key} className="space-y-0.5">
          <div className="flex items-center justify-between gap-2 text-xs">
            {(rows.length > 1 || variant === 'card') && <span className="text-[var(--mute)] truncate">{r.label}</span>}
            <span className="font-bold tabular-nums text-[var(--ink)] ms-auto">
              <Num value={r.pct} />%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
            <div className={`h-full rounded-full ${r.color}`} style={{ width: `${r.pct}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
};

export const FilesListView: React.FC<FilesListViewProps> = ({
  files,
  currentUser,
  isLoading = false,
  error = null,
  onRetry,
  onOpenFileDetail,
  onOpenNewFile,
}) => {
  const { t, lang, dir } = useLanguage();
  const canCreateFile = currentUser?.role !== 'viewer';
  const [lifecycleTab, setLifecycleTab] = useState<'active' | 'archived' | 'cancelled' | 'disputed'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [kindFilter, setKindFilter] = useState<'all' | 'office' | 'workshop'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  const statusLabels: Record<FileStatus, string> = {
    new: t.badges.new,
    preparing: t.badges.preparing,
    in_progress: t.badges.in_progress,
    waiting_client: t.badges.waiting_client,
    waiting_authority: t.badges.waiting_authority,
    blocked: t.badges.blocked,
    quality_review: t.badges.quality_review,
    delivered: t.badges.delivered,
    closed: t.badges.closed,
    disputed: t.badges.disputed,
  };

  const activeCount = files.filter((f) => f.status !== 'closed' && f.status !== 'disputed').length;
  const archivedCount = files.filter((f) => f.status === 'closed' && !isCancelledFile(f)).length;
  const cancelledCount = files.filter((f) => isCancelledFile(f)).length;
  const disputedCount = files.filter((f) => f.status === 'disputed').length;

  const filteredFiles = files.filter((f) => {
    const isDisputed = f.status === 'disputed';
    const isArchived = f.status === 'closed';
    const isCancelled = isCancelledFile(f);
    if (lifecycleTab === 'active' && (isArchived || isDisputed)) return false;
    if (lifecycleTab === 'archived' && (!isArchived || isCancelled)) return false;
    if (lifecycleTab === 'cancelled' && !isCancelled) return false;
    if (lifecycleTab === 'disputed' && !isDisputed) return false;

    if (kindFilter !== 'all' && f.kind !== kindFilter) {
      return false;
    }

    if (lifecycleTab === 'active' && statusFilter !== 'all' && f.status !== statusFilter) {
      return false;
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      const codeMatch = f.code?.toLowerCase().includes(q);
      const titleMatch = f.title?.toLowerCase().includes(q);
      const clientMatch = f.clientName?.toLowerCase().includes(q);
      const ownerMatch = f.ownerName?.toLowerCase().includes(q);
      if (!codeMatch && !titleMatch && !clientMatch && !ownerMatch) {
        return false;
      }
    }

    return true;
  });

  if (isLoading && files.length === 0) {
    return <PageSkeleton rows={5} />;
  }

  return (
    <div className="space-y-6" dir={dir}>
      <PageHead
        title={t.files.title}
        meta={t.files.meta}
        action={
          canCreateFile ? (
            <Button
              variant="primary"
              onClick={onOpenNewFile}
              icon={<Plus className="w-4 h-4 shrink-0" weight="regular" />}
            >
              {t.files.newFile}
            </Button>
          ) : undefined
        }
      />

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-semibold text-[var(--bad)] flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2">
            <WarningCircle className="w-4 h-4 shrink-0" weight="fill" aria-hidden="true" />
            <span>{error}</span>
          </div>
          {onRetry && (
            <Button size="sm" variant="secondary" onClick={onRetry}>
              {t.common.retry}
            </Button>
          )}
        </div>
      )}

      {/* Lifecycle Tabs: Active vs Archive vs Cancelled */}
      <div
        role="tablist"
        aria-label={t.files.tabsAria}
        className="ap-scrollrow flex flex-wrap items-center gap-2 border-b border-[var(--line)] pb-3"
      >
        <button
          type="button"
          role="tab"
          aria-selected={lifecycleTab === 'active'}
          onClick={() => {
            setLifecycleTab('active');
            setStatusFilter('all');
          }}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-2 border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
            lifecycleTab === 'active'
              ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
              : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
          }`}
        >
          <FolderOpen className="w-4 h-4 shrink-0" weight="regular" aria-hidden="true" />
          <span>{t.files.tabActive}</span>
          <Tag variant={lifecycleTab === 'active' ? 'info' : 'neutral'}>
            <Num value={activeCount} />
          </Tag>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={lifecycleTab === 'archived'}
          onClick={() => {
            setLifecycleTab('archived');
            setStatusFilter('all');
          }}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-2 border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
            lifecycleTab === 'archived'
              ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]/40'
              : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
          }`}
        >
          <Archive className="w-4 h-4 shrink-0" weight="regular" aria-hidden="true" />
          <span>{t.files.tabArchived}</span>
          <Tag variant={lifecycleTab === 'archived' ? 'info' : 'neutral'}>
            <Num value={archivedCount} />
          </Tag>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={lifecycleTab === 'cancelled'}
          onClick={() => {
            setLifecycleTab('cancelled');
            setStatusFilter('all');
          }}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-2 border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
            lifecycleTab === 'cancelled'
              ? 'bg-[var(--bad-bg)] text-[var(--bad)] border-[var(--bad-line)]'
              : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
          }`}
        >
          <Prohibit className="w-4 h-4 shrink-0" weight="regular" aria-hidden="true" />
          <span>{t.files.tabCancelled}</span>
          <Tag variant={lifecycleTab === 'cancelled' ? 'bad' : 'neutral'}>
            <Num value={cancelledCount} />
          </Tag>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={lifecycleTab === 'disputed'}
          onClick={() => {
            setLifecycleTab('disputed');
            setStatusFilter('all');
          }}
          className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-2 border transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer ${
            lifecycleTab === 'disputed'
              ? 'bg-[var(--bad-bg)] text-[var(--bad)] border-[var(--bad-line)]'
              : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
          }`}
        >
          <span>{lang === 'fr' ? 'Litiges financiers' : 'نزاعات مالية'}</span>
          <Tag variant={lifecycleTab === 'disputed' ? 'bad' : 'neutral'}>
            <Num value={disputedCount} />
          </Tag>
        </button>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className={`${lifecycleTab === 'active' ? 'md:col-span-6' : 'md:col-span-8'} relative`}>
            <div className="absolute inset-y-0 start-0 ps-3 flex items-center pointer-events-none text-[var(--mute)]">
              <MagnifyingGlass className="w-4 h-4" weight="regular" />
            </div>
            <Input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.files.searchPlaceholder}
              aria-label={t.files.searchAria}
              className="ps-10"
            />
          </div>

          <div className={lifecycleTab === 'active' ? 'md:col-span-3' : 'md:col-span-4'}>
            <Select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value as any)}
              aria-label={t.files.filterKindAria}
            >
              <option value="all">{t.files.allKinds}</option>
              <option value="office">{t.files.kindOffice}</option>
              <option value="workshop">{t.files.kindWorkshop}</option>
            </Select>
          </div>

          {lifecycleTab === 'active' && (
            <div className="md:col-span-3">
              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                aria-label={t.files.filterStatusAria}
              >
                <option value="all">{t.files.allStatuses}</option>
                <option value="new">{t.badges.new}</option>
                <option value="preparing">{t.badges.preparing}</option>
                <option value="in_progress">{t.badges.in_progress}</option>
                <option value="waiting_client">{t.badges.waiting_client}</option>
                <option value="waiting_authority">{t.badges.waiting_authority}</option>
                <option value="blocked">{t.badges.blocked}</option>
                <option value="quality_review">{t.badges.quality_review}</option>
                <option value="delivered">{t.badges.delivered}</option>
              </Select>
            </div>
          )}
        </div>
      </div>

      {filteredFiles.length > 0 ? (
        <>
          {/* Mobile card list */}
          <div className="md:hidden space-y-3">
            {filteredFiles.map((file) => {
              const statusKey = file.status as FileStatus;
              const statusLabel = statusLabels[statusKey] || file.status;
              const isLate =
                file.dueDate &&
                new Date(file.dueDate).getTime() < Date.now() &&
                file.status !== 'closed' &&
                file.status !== 'delivered';
              const badgeVariant: BadgeVariant = isLate ? 'late' : (STATUS_VARIANTS[statusKey] || 'neutral');

              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => onOpenFileDetail(file.id)}
                  className="w-full text-start bg-[var(--surface)] border border-[var(--line)] rounded-xl p-4 hover:bg-[var(--surface-subtle)]/70 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer space-y-2.5 block"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-md bg-[var(--surface-subtle)] border border-[var(--line)] text-xs font-semibold">
                        <CodeText value={file.code} />
                      </span>
                      <Tag variant={file.kind === 'workshop' ? 'warn' : 'info'}>
                        {file.kind === 'workshop' ? t.files.badgeWorkshop : t.files.badgeOffice}
                      </Tag>
                      {isDualTrackFile(file) && (
                        <Tag variant="ok">{t.files.badgeDual}</Tag>
                      )}
                      {isCancelledFile(file) ? (
                        <Tag variant="bad">{getCloseReasonLabel(file.closeReason, lang)}</Tag>
                      ) : (
                        <Badge variant={badgeVariant}>{statusLabel}</Badge>
                      )}
                    </div>
                    <CaretLeft className="w-4 h-4 text-[var(--mute)] shrink-0 mt-1 ltr:rotate-180" weight="regular" />
                  </div>

                  <div>
                    <p className="font-bold text-sm text-[var(--ink)]">{file.title}</p>
                    <p className="text-xs text-[var(--mute)] mt-0.5">
                      {t.files.clientPrefix} {file.clientName || '—'} · {t.files.ownerPrefix} {file.ownerName || '—'}
                    </p>
                  </div>

                  {!isCancelledFile(file) && <FileProgressBars file={file} variant="card" />}

                  <div className="flex items-center justify-between text-xs pt-1 border-t border-[var(--line)]">
                    <span className="text-[var(--mute)] truncate max-w-[60%]">
                      {file.nextStep || '—'}
                    </span>
                    <span className={isLate ? 'text-[var(--bad)] font-semibold' : 'text-[var(--mute)]'}>
                      <DateText value={file.dueDate} />
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{t.files.colTitle}</TableHead>
                  <TableHead>{t.files.colTrack}</TableHead>
                  <TableHead>{t.files.colStatus}</TableHead>
                  <TableHead>{t.files.colProgress}</TableHead>
                  <TableHead>{t.files.colOwner}</TableHead>
                  <TableHead>{t.files.colDue}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredFiles.map((file) => {
                  const statusKey = file.status as FileStatus;
                  const statusLabel = statusLabels[statusKey] || file.status;
                  const isLate =
                    file.dueDate &&
                    new Date(file.dueDate).getTime() < Date.now() &&
                    file.status !== 'closed' &&
                    file.status !== 'delivered';
                  const badgeVariant: BadgeVariant = isLate ? 'late' : (STATUS_VARIANTS[statusKey] || 'neutral');

                  return (
                    <TableRow
                      key={file.id}
                      onClick={() => onOpenFileDetail(file.id)}
                      className="cursor-pointer"
                    >
                      <TableCell>
                        <span className="font-semibold text-[var(--ink)] block min-w-[14rem] leading-6">{file.title}</span>
                        <span className="text-xs text-[var(--mute)]">
                          <CodeText value={file.code} /> · {file.clientName || '—'}
                        </span>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Tag variant={file.kind === 'workshop' ? 'warn' : 'info'}>
                            {file.kind === 'workshop' ? t.files.badgeWorkshop : t.files.badgeOffice}
                          </Tag>
                          {isDualTrackFile(file) && (
                            <Tag variant="ok">{t.files.badgeDual}</Tag>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        {isCancelledFile(file) ? (
                          <Tag variant="bad">{getCloseReasonLabel(file.closeReason, lang)}</Tag>
                        ) : (
                          <Badge variant={badgeVariant} className="whitespace-nowrap">{statusLabel}</Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {isCancelledFile(file) ? (
                          <span className="text-xs text-[var(--mute)]">—</span>
                        ) : (
                          <FileProgressBars file={file} variant="cell" />
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="text-[var(--mute)] whitespace-nowrap">{file.ownerName || '—'}</span>
                      </TableCell>
                      <TableCell>
                        <span className={isLate ? 'text-[var(--bad)] font-semibold' : 'text-[var(--mute)]'}>
                          <DateText value={file.dueDate} />
                        </span>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      ) : (
        <EmptyState
          icon={
            lifecycleTab === 'archived' ? (
              <Archive className="w-7 h-7 text-[var(--mute)]" weight="regular" />
            ) : lifecycleTab === 'cancelled' ? (
              <Prohibit className="w-7 h-7 text-[var(--mute)]" weight="regular" />
            ) : (
              <FolderOpen className="w-7 h-7 text-[var(--mute)]" weight="regular" />
            )
          }
          title={
            lifecycleTab === 'cancelled'
              ? t.files.emptyCancelledTitle
              : lifecycleTab === 'archived'
              ? t.files.emptyArchivedTitle
              : t.files.emptyActiveTitle
          }
          description={
            searchQuery || kindFilter !== 'all' || statusFilter !== 'all'
              ? t.files.emptyFilteredDesc
              : lifecycleTab === 'cancelled'
              ? t.files.emptyCancelledDesc
              : lifecycleTab === 'archived'
              ? t.files.emptyArchivedDesc
              : t.files.emptyActiveDesc
          }
          action={
            searchQuery || kindFilter !== 'all' || statusFilter !== 'all' ? (
              <Button
                variant="secondary"
                onClick={() => {
                  setSearchQuery('');
                  setKindFilter('all');
                  setStatusFilter('all');
                }}
              >
                {t.dashboard.resetFilters}
              </Button>
            ) : undefined
          }
        />
      )}
    </div>
  );
};
