import React from 'react';
import { ShieldCheck, ArrowsClockwise } from '@phosphor-icons/react';
import { AuditLogRecord } from '../../types/index.ts';
import { DateText } from '../ui/Format.tsx';
import { Button } from '../ui/Button.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription } from '../ui/Panel.tsx';
import { Tag } from '../ui/Tag.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { localizeSystemText } from '../../utils/localizeSystemText.ts';

interface AuditLogTabProps {
  logs: AuditLogRecord[];
  isLoading?: boolean;
  onRefresh: () => void;
}

export const AuditLogTab: React.FC<AuditLogTabProps> = ({
  logs,
  isLoading = false,
  onRefresh,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';

  return (
    <Panel className="text-start" dir={dir}>
      <PanelHeader className="bg-[var(--surface-subtle)]">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-[var(--brand-text)] shrink-0" />
          <div>
            <PanelTitle>{t.settings.auditLogTitle}</PanelTitle>
            <PanelDescription>
              {isFR
                ? 'Traçabilité des opérations sensibles, mouvements financiers et clôtures de dossiers'
                : 'توثيق العمليات الحساسة والتغييرات المالية وحركات إغلاق الملفات'}
            </PanelDescription>
          </div>
        </div>

        <Button
          size="sm"
          variant="secondary"
          icon={
            <ArrowsClockwise
              className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`}
            />
          }
          onClick={onRefresh}
          disabled={isLoading}
        >
          {isFR ? 'Actualiser' : 'تحديث'}
        </Button>
      </PanelHeader>

      {isLoading && logs.length === 0 ? (
        <div className="p-5">
          <CardSkeleton lines={5} />
        </div>
      ) : logs.length === 0 ? (
        <div className="p-5">
          <EmptyState
            icon={<ShieldCheck className="w-6 h-6" />}
            title={
              isFR ? 'Aucune entrée dans le journal d’audit' : 'لا توجد حركات مسجلة في سجل الرقابة'
            }
            description={
              isFR
                ? 'Toutes les opérations sensibles apparaîtront ici dès leur exécution.'
                : 'ستظهر هنا كافة العمليات الحساسة فور تنفيذها داخل المنصة.'
            }
          />
        </div>
      ) : (
        <div className="divide-y divide-[var(--line)]">
          {logs.map((log) => (
            <div
              key={log.id}
              className="p-4 hover:bg-[var(--surface-subtle)]/60 transition-colors"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-[var(--ink)] text-sm">
                    {localizeSystemText(log.action, lang)}
                  </span>
                  <Tag variant="neutral" className="font-mono">
                    {log.entityType}
                  </Tag>
                </div>

                <div className="flex items-center gap-2.5 text-xs text-[var(--mute)]">
                  <span className="font-semibold text-[var(--ink)]">{log.performedBy}</span>
                  <span aria-hidden="true">•</span>
                  <DateText value={log.timestamp} includeTime={true} />
                </div>
              </div>

              {log.details && (
                <p className="text-xs text-[var(--mute)] mt-2 bg-[var(--surface-subtle)] p-2.5 rounded-lg border border-[var(--line)] leading-relaxed">
                  {localizeSystemText(log.details, lang)}
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
};
