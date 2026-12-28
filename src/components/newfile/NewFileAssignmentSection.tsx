import React from 'react';
import { CaretDown, CaretUp } from '@phosphor-icons/react';
import { User } from '../../types/index.ts';
import { Field, Input, Select } from '../ui/Field.tsx';
import { formatCode } from '../../utils/format.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface NewFileAssignmentSectionProps {
  users: User[];
  ownerId: string;
  setOwnerId: (id: string) => void;
  /** True when an architect assigns the file to a colleague: it will disappear from their own list. */
  warnOwnerLeavesScope?: boolean;
  dueDate: string;
  setDueDate: (d: string) => void;
  nextStep: string;
  setNextStep: (s: string) => void;
  isExtraOpen: boolean;
  setIsExtraOpen: (o: boolean) => void;
  propertyMode: 'new' | 'existing';
  propertyWilaya: string;
  setPropertyWilaya: (w: string) => void;
  kind: 'office' | 'workshop';
  studySource: 'our_office' | 'external';
  setStudySource: (s: 'our_office' | 'external') => void;
  originOfficeFileId: string;
  setOriginOfficeFileId: (id: string) => void;
  allOfficeFiles: { id: string; code: string; title: string; clientName?: string }[];
  errors: Record<string, string>;
}

export const NewFileAssignmentSection: React.FC<NewFileAssignmentSectionProps> = ({
  users,
  ownerId,
  setOwnerId,
  warnOwnerLeavesScope,
  dueDate,
  setDueDate,
  nextStep,
  setNextStep,
  isExtraOpen,
  setIsExtraOpen,
  propertyMode,
  propertyWilaya,
  setPropertyWilaya,
  kind,
  studySource,
  setStudySource,
  originOfficeFileId,
  setOriginOfficeFileId,
  allOfficeFiles,
  errors,
}) => {
  const { t, dir, lang } = useLanguage();

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={t.files.ownerLabel} htmlFor="new-file-owner" required error={errors.ownerId}>
          <Select
            id="new-file-owner"
            value={ownerId}
            onChange={(e) => setOwnerId(e.target.value)}
            hasError={!!errors.ownerId}
          >
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.displayName}
              </option>
            ))}
          </Select>
          {warnOwnerLeavesScope && (
            <p role="alert" className="mt-1.5 text-xs leading-relaxed text-[var(--warn)]">
              {lang === 'fr'
                ? 'Ce dossier sera attribué à un collègue : il ne sera plus visible dans votre liste après la création.'
                : 'سيُسند هذا الملف إلى زميل لك، ولن يظهر في قائمتك بعد إنشائه.'}
            </p>
          )}
        </Field>

        <Field label={t.files.dueDateLabel} htmlFor="new-file-duedate" required error={errors.dueDate}>
          <Input
            id="new-file-duedate"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            hasError={!!errors.dueDate}
          />
        </Field>
      </div>

      <Field label={t.files.nextStepLabel} htmlFor="new-file-nextstep">
        <Input
          id="new-file-nextstep"
          type="text"
          value={nextStep}
          onChange={(e) => setNextStep(e.target.value)}
          placeholder={t.files.nextStepPlaceholder}
        />
      </Field>

      {/* Extra options (collapsed) */}
      <div className="border border-[var(--line)] rounded-xl overflow-hidden">
        <button
          type="button"
          onClick={() => setIsExtraOpen(!isExtraOpen)}
          aria-expanded={isExtraOpen}
          className="w-full min-h-[40px] px-3.5 py-2.5 bg-[var(--surface-subtle)] flex items-center justify-between text-xs font-bold text-[var(--ink)] hover:bg-[var(--surface)] transition-colors cursor-pointer"
        >
          <span>{t.files.extraOptionsToggle}</span>
          {isExtraOpen ? (
            <CaretUp className="w-4 h-4 text-[var(--mute)]" weight="regular" aria-hidden="true" />
          ) : (
            <CaretDown className="w-4 h-4 text-[var(--mute)]" weight="regular" aria-hidden="true" />
          )}
        </button>

        {isExtraOpen && (
          <div className="p-3.5 space-y-3 bg-[var(--surface)] border-t border-[var(--line)]">
            {propertyMode === 'new' && (
              <Field label={t.common.wilaya} htmlFor="new-prop-wilaya">
                <Input
                  id="new-prop-wilaya"
                  type="text"
                  value={propertyWilaya}
                  onChange={(e) => setPropertyWilaya(e.target.value)}
                  placeholder={
                    lang === 'fr'
                      ? 'Optionnel — ex. : Alger, Constantine...'
                      : 'اختياري — مثال: الجزائر، قسنطينة...'
                  }
                />
              </Field>
            )}

            {kind === 'workshop' && (
              <div className="space-y-3">
                <Field label={t.files.studySourceLabel}>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setStudySource('our_office')}
                      className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        studySource === 'our_office'
                          ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                          : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]'
                      }`}
                    >
                      {t.files.studyOurOffice}
                    </button>
                    <button
                      type="button"
                      onClick={() => setStudySource('external')}
                      className={`min-h-[34px] px-2.5 py-1 text-xs font-semibold rounded-lg border transition-colors cursor-pointer ${
                        studySource === 'external'
                          ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                          : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)]'
                      }`}
                    >
                      {t.files.studyExternal}
                    </button>
                  </div>
                </Field>

                {studySource === 'our_office' && (
                  <Field label={t.files.linkOfficeFileLabel} htmlFor="origin-office-file">
                    <Select
                      id="origin-office-file"
                      value={originOfficeFileId}
                      onChange={(e) => setOriginOfficeFileId(e.target.value)}
                    >
                      <option value="">{t.files.noLinkOption}</option>
                      {allOfficeFiles.map((of) => (
                        <option key={of.id} value={of.id}>
                          [{formatCode(of.code)}] {of.title} ({of.clientName || t.roles.client})
                        </option>
                      ))}
                    </Select>
                  </Field>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
