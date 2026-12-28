import React from 'react';
import { Buildings, WarningCircle } from '@phosphor-icons/react';
import { Tag } from '../ui/Tag.tsx';
import { Panel, PanelContent } from '../ui/Panel.tsx';
import { DateText, CodeText } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { normalizePermitStatus } from '../../utils/rules.ts';

interface PermitData {
  status?: string;
  depositDate?: string;
  receiptNo?: string;
  completionDate?: string;
  authorityRemarks?: string;
}

interface PortalPermitStatusProps {
  permit: PermitData;
}

export const PortalPermitStatus: React.FC<PortalPermitStatusProps> = ({ permit }) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';

  const getPermitStatusMeta = (
    status?: string
  ): {
    label: string;
    variant: 'ok' | 'warn' | 'bad' | 'info';
  } => {
    switch (normalizePermitStatus(status)) {
      case 'approved':
        return { label: t.fileDetail.permitApproved, variant: 'ok' };
      case 'approved_with_conditions':
        return { label: t.fileDetail.permitAdditionalDocs, variant: 'warn' };
      case 'pending':
        return { label: t.fileDetail.permitUnderReview, variant: 'info' };
      case 'rejected':
        return { label: t.fileDetail.permitRejected, variant: 'bad' };
      case 'not_submitted':
      default:
        return { label: t.fileDetail.permitNotDeposited, variant: 'warn' };
    }
  };

  const meta = getPermitStatusMeta(permit.status);

  return (
    <Panel>
      <PanelContent className="space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2">
            <Buildings className="w-4 h-4 text-[var(--brand-text)]" />
            <h3 className="text-sm font-bold text-[var(--ink)]">{t.portal.permitTrackingTitle}</h3>
          </div>
          <Tag variant={meta.variant} withCheck={meta.variant === 'ok'}>
            {meta.label}
          </Tag>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
            <span className="text-xs text-[var(--mute)] font-medium block mb-1">
              {t.fileDetail.permitReceiptNoLabel}
            </span>
            <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
              {permit.receiptNo ? (
                <CodeText value={permit.receiptNo} />
              ) : (
                <span className="text-[var(--mute)]">{isFr ? 'Non encore attribué' : 'لم يسجل بعد'}</span>
              )}
            </span>
          </div>

          <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
            <span className="text-xs text-[var(--mute)] font-medium block mb-1">
              {t.fileDetail.permitDepositDateLabel}
            </span>
            <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
              {permit.depositDate ? (
                <DateText value={permit.depositDate} />
              ) : (
                <span className="text-[var(--mute)]">{isFr ? 'En préparation' : 'قيد التجهيز'}</span>
              )}
            </span>
          </div>

          <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg">
            <span className="text-xs text-[var(--mute)] font-medium block mb-1">
              {t.fileDetail.permitDecisionDateLabel}
            </span>
            <span className="text-xs sm:text-sm font-bold text-[var(--ink)]">
              {permit.completionDate ? (
                <DateText value={permit.completionDate} />
              ) : (
                <span className="text-[var(--mute)]">
                  {isFr ? 'Selon délibération de la commission' : 'بحسب مداولات اللجنة'}
                </span>
              )}
            </span>
          </div>
        </div>

        {permit.authorityRemarks && (
          <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs text-[var(--ink)] space-y-1">
            <div className="flex items-center gap-1.5 text-[var(--mute)] font-semibold">
              <WarningCircle className="w-3.5 h-3.5 text-[var(--warn)]" weight="fill" />
              <span>{t.fileDetail.permitNotesLabel} :</span>
            </div>
            <p className="leading-relaxed">{permit.authorityRemarks}</p>
          </div>
        )}
      </PanelContent>
    </Panel>
  );
};
