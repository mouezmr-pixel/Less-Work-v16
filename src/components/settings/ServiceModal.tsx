import React, { useState, useEffect } from 'react';
import { WarningCircle, Plus, Trash, ArrowUp, ArrowDown } from '@phosphor-icons/react';
import { Service, ServicePricingMethod, PercentageBasis, ServiceTaskTemplateItem } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select, Textarea } from '../ui/Field.tsx';
import { Button } from '../ui/Button.tsx';
import { useToast } from '../ui/Toast.tsx';
import {
  validateServiceInput,
  sanitizeTemplateList,
  sanitizeServiceTaskTemplates,
  getServiceTaskTemplates,
  distributeTaskWeightsEqually,
  getPercentageBasisLabel,
  getPricingMethodLabel,
} from '../../utils/services.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  serviceToEdit: Service | null;
  existingServices: Service[];
  onSaved: (service: Service) => void;
}

export const ServiceModal: React.FC<ServiceModalProps> = ({
  isOpen,
  onClose,
  serviceToEdit,
  existingServices,
  onSaved,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'office' | 'workshop'>('office');
  const [pricingMethod, setPricingMethod] = useState<ServicePricingMethod>('per_m2');
  const [suggestedValue, setSuggestedValue] = useState<number | ''>(1000);
  const [percentageBasis, setPercentageBasis] = useState<PercentageBasis>('actual_expenses');
  const [estimatedCostPerM2, setEstimatedCostPerM2] = useState<number | ''>('');
  const [description, setDescription] = useState('');
  const [defaultTaskMeta, setDefaultTaskMeta] = useState<ServiceTaskTemplateItem[]>([]);
  const [hasCustomWeights, setHasCustomWeights] = useState(false);
  const [newTaskInput, setNewTaskInput] = useState('');
  const [defaultQualityChecklist, setDefaultQualityChecklist] = useState<string[]>([]);
  const [newQualityInput, setNewQualityInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (serviceToEdit) {
      setName(serviceToEdit.name);
      setKind(serviceToEdit.kind);
      setPricingMethod(serviceToEdit.pricingMethod);
      setSuggestedValue(
        serviceToEdit.pricingMethod === 'monthly' && serviceToEdit.monthlyAmount !== undefined
          ? serviceToEdit.monthlyAmount
          : serviceToEdit.suggestedValue
      );
      setPercentageBasis(serviceToEdit.percentageBasis || 'actual_expenses');
      setEstimatedCostPerM2(
        serviceToEdit.estimatedCostPerM2 !== undefined ? serviceToEdit.estimatedCostPerM2 : ''
      );
      setDescription(serviceToEdit.description || '');
      setDefaultTaskMeta(getServiceTaskTemplates(serviceToEdit));
      setDefaultQualityChecklist(
        serviceToEdit.defaultQualityChecklist ? [...serviceToEdit.defaultQualityChecklist] : []
      );
    } else {
      setName('');
      setKind('office');
      setPricingMethod('per_m2');
      setSuggestedValue(1200);
      setPercentageBasis('actual_expenses');
      setEstimatedCostPerM2('');
      setDescription('');
      setDefaultTaskMeta([]);
      setDefaultQualityChecklist([]);
    }
    setNewTaskInput('');
    setNewQualityInput('');
    setHasCustomWeights(false);
    setError(null);
  }, [serviceToEdit, isOpen]);

  const handleKindChange = (newKind: 'office' | 'workshop') => {
    setKind(newKind);
    if (newKind === 'workshop') {
      setPricingMethod('percentage');
      setSuggestedValue(15);
    } else {
      setPricingMethod('per_m2');
      setSuggestedValue(1200);
      setEstimatedCostPerM2('');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const valNum = Number(suggestedValue);
    const normalizedTasks = sanitizeServiceTaskTemplates(undefined, defaultTaskMeta);
    const payload = {
      name: name.trim(),
      kind,
      pricingMethod,
      suggestedValue: valNum,
      monthlyAmount: pricingMethod === 'monthly' ? valNum : undefined,
      percentageBasis: pricingMethod === 'percentage' ? percentageBasis : undefined,
      estimatedCostPerM2:
        kind === 'workshop' && estimatedCostPerM2 !== '' ? Number(estimatedCostPerM2) : undefined,
      description: description.trim() || undefined,
      defaultTasks: normalizedTasks.defaultTasks,
      defaultTaskMeta: normalizedTasks.defaultTaskMeta,
      defaultQualityChecklist: sanitizeTemplateList(defaultQualityChecklist),
    };

    const validation = validateServiceInput(payload, existingServices, serviceToEdit?.id);
    if (!validation.valid) {
      setError(
        validation.error ||
          (isFR ? 'Veuillez vérifier les informations saisies' : 'يرجى مراجعة البيانات المدخلة')
      );
      return;
    }

    setIsSubmitting(true);
    try {
      if (serviceToEdit) {
        const updated = await api.updateService(serviceToEdit.id, payload);
        toast.success(isFR ? 'Prestation modifiée avec succès' : 'تم تعديل الخدمة بنجاح');
        onSaved(updated);
      } else {
        const created = await api.createService(payload);
        toast.success(
          isFR ? 'Prestation ajoutée au catalogue' : 'تمت إضافة الخدمة بنجاح إلى الكتالوج'
        );
        onSaved(created);
      }
      onClose();
    } catch (err: any) {
      setError(err.message || (isFR ? 'Échec de l’enregistrement' : 'فشلت عملية حفظ الخدمة'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const unitLabel =
    pricingMethod === 'per_m2'
      ? isFR
        ? 'DA/m²'
        : 'دج/م²'
      : pricingMethod === 'fixed'
      ? t.currency.symbolDzd
      : pricingMethod === 'percentage'
      ? '%'
      : isFR
      ? 'DA / mois'
      : 'دج شهرياً';

  const moveListItem = <T,>(
    list: T[],
    setter: React.Dispatch<React.SetStateAction<T[]>>,
    index: number,
    direction: 'up' | 'down'
  ) => {
    const target = direction === 'up' ? index - 1 : index + 1;
    if (target < 0 || target >= list.length) return;
    const copy = [...list];
    const [moved] = copy.splice(index, 1);
    copy.splice(target, 0, moved);
    setter(copy);
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        serviceToEdit
          ? isFR
            ? 'Modifier la prestation du catalogue'
            : 'تعديل قالب الخدمة في الكتالوج'
          : isFR
          ? 'Ajouter une prestation au catalogue'
          : 'إضافة قالب خدمة جديد إلى الكتالوج'
      }
      description={
        isFR
          ? 'Définissez l’intitulé, le barème, les tâches et la check-list qualité par défaut'
          : 'تحديد بيانات الخدمة، طريقة التسعير، والمهام وقائمة الجودة الافتراضية'
      }
      size="lg"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="service-modal-form" variant="primary" loading={isSubmitting}>
            {serviceToEdit
              ? t.common.saveChanges
              : isFR
              ? 'Ajouter la prestation'
              : 'إضافة الخدمة'}
          </Button>
        </>
      }
    >
      <form id="service-modal-form" onSubmit={handleSubmit} className="space-y-4 text-start" dir={dir}>
        {error && (
          <div
            className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg flex items-start gap-2 text-xs text-[var(--bad)] font-semibold"
            role="alert"
          >
            <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
            <span>{error}</span>
          </div>
        )}

        <Field label={t.settings.catalogServiceName} htmlFor="service-name" required>
          <Input
            id="service-name"
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={
              isFR ? 'Ex : Permis de construire ou Aménagement' : 'مثال: رخصة بناء أو أشغال تهيئة'
            }
          />
        </Field>

        <Field label={t.settings.catalogKind}>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleKindChange('office')}
              className={`min-h-[40px] py-2 px-3 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                kind === 'office'
                  ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              {isFR ? 'Cabinet d’études architecturales' : 'مكتب الدراسات المعمارية'}
            </button>
            <button
              type="button"
              onClick={() => handleKindChange('workshop')}
              className={`min-h-[40px] py-2 px-3 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                kind === 'workshop'
                  ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              {isFR ? 'Chantier & Réalisation' : 'ورشة البناء والإنجاز'}
            </button>
          </div>
        </Field>

        <Field label={t.settings.catalogPricing}>
          <div className="grid grid-cols-2 gap-2">
            {kind === 'office' ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPricingMethod('per_m2');
                    setSuggestedValue(1200);
                  }}
                  className={`min-h-[40px] py-2 px-2 text-center text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                    pricingMethod === 'per_m2'
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  {getPricingMethodLabel('per_m2', lang)} ({isFR ? 'DA/m²' : 'دج/م²'})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPricingMethod('fixed');
                    setSuggestedValue(250000);
                  }}
                  className={`min-h-[40px] py-2 px-2 text-center text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                    pricingMethod === 'fixed'
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  {getPricingMethodLabel('fixed', lang)} ({t.currency.symbolDzd})
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setPricingMethod('percentage');
                    setSuggestedValue(15);
                  }}
                  className={`min-h-[40px] py-2 px-2 text-center text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                    pricingMethod === 'percentage'
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  {getPricingMethodLabel('percentage', lang)} (%)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPricingMethod('monthly');
                    setSuggestedValue(25000);
                  }}
                  className={`min-h-[40px] py-2 px-2 text-center text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                    pricingMethod === 'monthly'
                      ? 'border-[var(--brand)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:bg-[var(--surface-subtle)]'
                  }`}
                >
                  {getPricingMethodLabel('monthly', lang)} ({isFR ? 'DA/mois' : 'دج/شهر'})
                </button>
              </>
            )}
          </div>
        </Field>

        <Field
          label={`${t.settings.catalogRate} (${unitLabel})`}
          htmlFor="service-value"
          required
        >
          <div className="relative">
            <Input
              id="service-value"
              type="number"
              min={0}
              max={pricingMethod === 'percentage' ? 100 : undefined}
              step={pricingMethod === 'percentage' ? '0.5' : '1'}
              required
              value={suggestedValue}
              onChange={(e) =>
                setSuggestedValue(e.target.value === '' ? '' : Number(e.target.value))
              }
              className="font-mono font-bold pe-20"
            />
            <span className="absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--mute)] pointer-events-none">
              {unitLabel}
            </span>
          </div>
        </Field>

        {pricingMethod === 'percentage' && (
          <Field
            label={isFR ? 'Assiette de calcul du pourcentage' : 'أساس احتساب النسبة المئوية'}
            htmlFor="service-basis"
            required
          >
            <Select
              id="service-basis"
              value={percentageBasis}
              onChange={(e) => setPercentageBasis(e.target.value as PercentageBasis)}
            >
              <option value="actual_expenses">{getPercentageBasisLabel('actual_expenses', lang)}</option>
              <option value="contract_value">{getPercentageBasisLabel('contract_value', lang)}</option>
              <option value="owner_funds_received">
                {getPercentageBasisLabel('owner_funds_received', lang)}
              </option>
            </Select>
          </Field>
        )}

        {kind === 'workshop' && (
          <Field
            label={
              isFR
                ? 'Coût estimatif au m² réalisé (optionnel)'
                : 'التكلفة التقديرية للمتر المربع المنجز (اختياري)'
            }
            htmlFor="service-cost-m2"
          >
            <div className="relative">
              <Input
                id="service-cost-m2"
                type="number"
                min={0}
                step="any"
                value={estimatedCostPerM2}
                onChange={(e) =>
                  setEstimatedCostPerM2(e.target.value === '' ? '' : Number(e.target.value))
                }
                placeholder={isFR ? 'Ex : 45000' : 'مثال: 45000'}
                className="font-mono font-bold pe-16"
              />
              <span className="absolute end-3 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--mute)] pointer-events-none">
                {isFR ? 'DA/m²' : 'دج/م²'}
              </span>
            </div>
          </Field>
        )}

        <Field
          label={isFR ? 'Description (référence du modèle)' : 'وصف الخدمة (يظهر كمرجع في القالب)'}
          htmlFor="service-description"
        >
          <Textarea
            id="service-description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={
              isFR
                ? 'Résumé de l’étendue de la prestation et des livrables inclus...'
                : 'وصف مختصر لنطاق الخدمة والمخرجات المشمولة...'
            }
          />
        </Field>

        {/* Default Tasks Template Editor */}
        <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[var(--ink)] block">
              {isFR
                ? `Tâches par défaut à l’ouverture d’un dossier (${defaultTaskMeta.length})`
                : `المهام الافتراضية عند فتح ملف بهذه الخدمة (${defaultTaskMeta.length})`}
            </span>
            <p className="text-xs text-[var(--mute)] leading-relaxed">
              {isFR
                ? 'Ces valeurs concernent les nouveaux dossiers. Dossier existant : onglet Travaux → « Pondérations des tâches ».'
                : 'هذه النسب تخص الملفات الجديدة. للملف المفتوح: تبويب «العمل» ← «نسب المهام».'}
            </p>
            {defaultTaskMeta.length > 0 && (() => {
              const weightSum = Math.round(
                defaultTaskMeta.reduce((s, t) => s + Number(t.weightPercent ?? t.weight ?? 0), 0) * 100
              ) / 100;
              const is100 = Math.abs(weightSum - 100) <= 0.01;
              return (
                <div className="flex items-center gap-2">
                  <span
                    className={`text-xs font-mono font-bold px-2 py-0.5 rounded border ${
                      is100
                        ? 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-line)]'
                        : 'bg-[var(--bad-bg)] text-[var(--bad)] border-[var(--bad-line)]'
                    }`}
                  >
                    {isFR ? `Total : ${weightSum}%` : `المجموع: ${weightSum}%`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setDefaultTaskMeta(distributeTaskWeightsEqually(defaultTaskMeta));
                      setHasCustomWeights(false);
                    }}
                    className="text-xs font-bold text-[var(--brand-text)] hover:underline cursor-pointer"
                  >
                    {isFR ? 'Répartir équitablement' : 'توزيع بالتساوي'}
                  </button>
                </div>
              );
            })()}
          </div>
          <div className="space-y-2">
            {defaultTaskMeta.map((taskItem, idx) => (
              <div key={idx} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                <Input
                  type="text"
                  value={taskItem.title}
                  onChange={(e) => {
                    const copy = [...defaultTaskMeta];
                    copy[idx] = { ...copy[idx], title: e.target.value };
                    setDefaultTaskMeta(copy);
                  }}
                  aria-label={isFR ? `Tâche par défaut ${idx + 1}` : `مهمة افتراضية ${idx + 1}`}
                  className="text-xs flex-1 min-w-[180px]"
                />
                <div className="relative w-24 shrink-0">
                  <Input
                    type="number"
                    min={0}
                    max={100}
                    step="any"
                    value={taskItem.weightPercent ?? taskItem.weight ?? ''}
                    onChange={(e) => {
                      const copy = [...defaultTaskMeta];
                      const v = e.target.value === '' ? undefined : Number(e.target.value);
                      copy[idx] = { ...copy[idx], weight: v, weightPercent: v };
                      setDefaultTaskMeta(copy);
                      setHasCustomWeights(true);
                    }}
                    placeholder="%"
                    title={isFR ? 'Pondération (%)' : 'النسبة المئوية (%)'}
                    className="text-xs w-full font-mono font-semibold tabular-nums text-center pe-6"
                    dir="ltr"
                  />
                  <span className="absolute end-2 top-1/2 -translate-y-1/2 text-xs font-bold text-[var(--mute)] pointer-events-none">
                    %
                  </span>
                </div>
                <Input
                  type="number"
                  min={0}
                  step="any"
                  value={taskItem.estimatedHours ?? ''}
                  onChange={(e) => {
                    const copy = [...defaultTaskMeta];
                    const v = e.target.value === '' ? undefined : Number(e.target.value);
                    copy[idx] = { ...copy[idx], estimatedHours: v };
                    setDefaultTaskMeta(copy);
                  }}
                  placeholder={isFR ? 'h est.' : 'ساعات'}
                  title={isFR ? 'Heures estimées' : 'الساعات المقدرة'}
                  className="text-xs w-20 shrink-0 font-mono text-center"
                  dir="ltr"
                />
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveListItem(defaultTaskMeta, setDefaultTaskMeta, idx, 'up')}
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
                  aria-label={isFR ? 'Monter' : 'نقل لأعلى'}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === defaultTaskMeta.length - 1}
                  onClick={() => moveListItem(defaultTaskMeta, setDefaultTaskMeta, idx, 'down')}
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
                  aria-label={isFR ? 'Descendre' : 'نقل لأسفل'}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const next = defaultTaskMeta.filter((_, i) => i !== idx);
                    setDefaultTaskMeta(hasCustomWeights ? next : distributeTaskWeightsEqually(next));
                  }}
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--bad)] hover:bg-[var(--bad-bg)] cursor-pointer"
                  aria-label={isFR ? 'Supprimer la tâche' : 'حذف المهمة'}
                >
                  <Trash className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Input
              type="text"
              value={newTaskInput}
              onChange={(e) => setNewTaskInput(e.target.value)}
              placeholder={isFR ? 'Ajouter une tâche par défaut...' : 'إضافة مهمة افتراضية جديدة...'}
              className="text-xs flex-1"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newTaskInput.trim()) {
                  e.preventDefault();
                  const next = [...defaultTaskMeta, { title: newTaskInput.trim() }];
                  setDefaultTaskMeta(hasCustomWeights ? next : distributeTaskWeightsEqually(next));
                  setNewTaskInput('');
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                if (!newTaskInput.trim()) return;
                const next = [...defaultTaskMeta, { title: newTaskInput.trim() }];
                setDefaultTaskMeta(hasCustomWeights ? next : distributeTaskWeightsEqually(next));
                setNewTaskInput('');
              }}
            >
              {t.common.add}
            </Button>
          </div>
        </div>

        {/* Default Quality Checklist Template Editor */}
        <div className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] space-y-2.5">
          <span className="text-xs font-bold text-[var(--ink)] block">
            {isFR
              ? `Points de contrôle qualité par défaut (${defaultQualityChecklist.length})`
              : `بنود فحص الجودة الافتراضية (${defaultQualityChecklist.length})`}
          </span>
          <div className="space-y-2">
            {defaultQualityChecklist.map((qcLabel, idx) => (
              <div key={idx} className="flex items-center gap-1.5">
                <Input
                  type="text"
                  value={qcLabel}
                  onChange={(e) => {
                    const copy = [...defaultQualityChecklist];
                    copy[idx] = e.target.value;
                    setDefaultQualityChecklist(copy);
                  }}
                  aria-label={
                    isFR ? `Point de contrôle ${idx + 1}` : `بند جودة افتراضي ${idx + 1}`
                  }
                  className="text-xs flex-1"
                />
                <button
                  type="button"
                  disabled={idx === 0}
                  onClick={() => moveListItem(defaultQualityChecklist, setDefaultQualityChecklist, idx, 'up')}
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
                  aria-label={isFR ? 'Monter' : 'نقل لأعلى'}
                >
                  <ArrowUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  disabled={idx === defaultQualityChecklist.length - 1}
                  onClick={() => moveListItem(defaultQualityChecklist, setDefaultQualityChecklist, idx, 'down')}
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:text-[var(--ink)] disabled:opacity-35 cursor-pointer"
                  aria-label={isFR ? 'Descendre' : 'نقل لأسفل'}
                >
                  <ArrowDown className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setDefaultQualityChecklist(defaultQualityChecklist.filter((_, i) => i !== idx))
                  }
                  className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--bad)] hover:bg-[var(--bad-bg)] cursor-pointer"
                  aria-label={isFR ? 'Supprimer le point' : 'حذف البند'}
                >
                  <Trash className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 pt-1">
            <Input
              type="text"
              value={newQualityInput}
              onChange={(e) => setNewQualityInput(e.target.value)}
              placeholder={
                isFR ? 'Ajouter un point de contrôle qualité...' : 'إضافة بند فحص جودة جديد...'
              }
              className="text-xs flex-1"
              onKeyDown={(e) => {
                if (e.key === 'Enter' && newQualityInput.trim()) {
                  e.preventDefault();
                  setDefaultQualityChecklist([...defaultQualityChecklist, newQualityInput.trim()]);
                  setNewQualityInput('');
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              variant="secondary"
              icon={<Plus className="w-3.5 h-3.5" />}
              onClick={() => {
                if (!newQualityInput.trim()) return;
                setDefaultQualityChecklist([...defaultQualityChecklist, newQualityInput.trim()]);
                setNewQualityInput('');
              }}
            >
              {t.common.add}
            </Button>
          </div>
        </div>
      </form>
    </Dialog>
  );
};
