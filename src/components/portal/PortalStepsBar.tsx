import React from 'react';
import { Check } from '@phosphor-icons/react';
import { Num } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface PortalStepsBarProps {
  currentStep: number; // 1 to 5
  isWorkshop?: boolean;
}

export const PortalStepsBar: React.FC<PortalStepsBarProps> = ({
  currentStep = 1,
  isWorkshop = false,
}) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const officeSteps = [
    { num: 1, title: isFr ? 'Réception & Analyse' : 'استقبال وتدقيق' },
    { num: 2, title: isFr ? 'Convention & Devis' : 'إعداد الاتفاقية' },
    { num: 3, title: t.portal.stepStudy },
    { num: 4, title: t.portal.stepPermit },
    { num: 5, title: t.portal.stepDelivery },
  ];
  const workshopSteps = [
    { num: 1, title: isFr ? 'Relevé & Mesures' : 'رفع المقاسات' },
    { num: 2, title: isFr ? 'Devis & Contrat' : 'المقايسة والعقد' },
    { num: 3, title: t.portal.stepExecution },
    { num: 4, title: isFr ? 'Pose & Chantier' : 'التركيب الميداني' },
    { num: 5, title: t.portal.stepDelivery },
  ];
  const steps = isWorkshop ? workshopSteps : officeSteps;
  const clampedStep = Math.max(1, Math.min(5, currentStep));

  return (
    <div
      className="w-full py-2"
      aria-label={isFr ? `Étape ${clampedStep} sur 5` : `المرحلة ${clampedStep} من 5`}
    >
      <ol className="flex items-start justify-between gap-1">
        {steps.map((s, idx) => {
          const isDone = s.num < clampedStep;
          const isCurrent = s.num === clampedStep;
          const isSegmentFilled = s.num < clampedStep;

          return (
            <React.Fragment key={s.num}>
              <li className="flex flex-col items-center flex-1 min-w-0">
                <div
                  className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isDone
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                      : isCurrent
                      ? 'bg-[var(--brand)] text-[var(--brand-ink)] ring-4 ring-[var(--brand-soft)]'
                      : 'bg-[var(--surface)] border border-[var(--line)] text-[var(--mute)]'
                  }`}
                >
                  {isDone ? <Check className="w-4 h-4" weight="regular" /> : <Num value={s.num} />}
                </div>
                <span
                  className={`mt-2 text-xs text-center leading-tight line-clamp-2 px-0.5 ${
                    isCurrent
                      ? 'font-bold text-[var(--brand-text)]'
                      : isDone
                      ? 'font-medium text-[var(--ink)]'
                      : 'font-medium text-[var(--mute)]'
                  }`}
                >
                  {s.title}
                </span>
              </li>

              {idx < steps.length - 1 && (
                <div
                  aria-hidden="true"
                  className={`h-0.5 flex-1 mt-4 transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    isSegmentFilled ? 'bg-[var(--brand)]' : 'bg-[var(--line)]'
                  }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </ol>
    </div>
  );
};
