import React, { useEffect, useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { Worker, WorkerTrade } from '../../types/index.ts';
import { STORE_CATEGORIES, WORKER_TRADES, getLocalizedWorkerTradeLabel } from '../../utils/fund.ts';
import { Button } from '../ui/Button.tsx';
import { Input, Select } from '../ui/Field.tsx';
import { useToast } from '../ui/Toast.tsx';
import { api } from '../../services/api.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface QuickAddWorkerSectionProps {
  workers: Worker[];
  selectedWorkerId: string;
  onSelectWorker: (id: string) => void;
  onWorkerCreated: () => void;
  disabled?: boolean;
  required?: boolean;
  label?: string;
  partyType?: 'craftsman' | 'store';
}

export const TRADE_LABELS: Record<string, string> = {
  mason: 'بناء',
  plasterer: 'جباس / دهان جبس',
  electrician: 'كهربائي',
  plumber: 'ترصيص وصحي',
  painter: 'دهان',
  carpenter: 'نجار',
  other: 'حرفي آخر',
};

export const QuickAddWorkerSection: React.FC<QuickAddWorkerSectionProps> = ({
  workers,
  selectedWorkerId,
  onSelectWorker,
  onWorkerCreated,
  disabled = false,
  required = true,
  label,
  partyType = 'craftsman',
}) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const isStore = partyType === 'store';
  const toast = useToast();
  const resolvedLabel =
    label ||
    (isStore
      ? isFr
        ? 'Magasin / Fournisseur (optionnel)'
        : 'المحل التجاري / المموّن (اختياري)'
      : isFr
      ? 'Artisan / Intervenant'
      : 'المتعامل / الحرفي المستفيد');
  const [showAddWorker, setShowAddWorker] = useState(false);
  const [newWorkerName, setNewWorkerName] = useState('');
  const [newWorkerTrade, setNewWorkerTrade] = useState<WorkerTrade>(isStore ? 'store_heavy_materials' : 'mason');
  const [newWorkerCustomSpecialty, setNewWorkerCustomSpecialty] = useState('');
  const [newWorkerPhone, setNewWorkerPhone] = useState('');
  const [newWorkerNotes, setNewWorkerNotes] = useState('');
  const [isCreatingWorker, setIsCreatingWorker] = useState(false);

  useEffect(() => {
    setNewWorkerTrade(isStore ? 'store_heavy_materials' : 'mason');
    setNewWorkerCustomSpecialty('');
  }, [isStore]);

  const activeWorkers = workers.filter((w) => w.isActive);
  const primaryList = activeWorkers.filter((w) =>
    isStore ? w.partyType === 'store' : w.partyType !== 'store'
  );
  const secondaryList = isStore
    ? []
    : activeWorkers.filter((w) => w.partyType === 'store');

  const handleQuickCreateWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWorkerName.trim()) {
      toast.error(
        isStore
          ? isFr
            ? 'Le nom du magasin / fournisseur est requis'
            : 'اسم المحل التجاري / المموّن مطلوب'
          : isFr
          ? 'Le nom complet est requis'
          : 'اسم الحرفي مطلوب'
      );
      return;
    }
    if ((newWorkerTrade === 'other' || newWorkerTrade === 'store_other') && !newWorkerCustomSpecialty.trim()) {
      toast.error(
        isStore
          ? isFr
            ? 'Veuillez préciser l’activité du magasin'
            : 'يرجى كتابة نوع / نشاط المحل'
          : isFr
          ? 'Veuillez préciser la spécialité de l’artisan'
          : 'يرجى كتابة الحرفة / التخصص'
      );
      return;
    }
    setIsCreatingWorker(true);
    try {
      const created = await api.createWorker({
        name: newWorkerName.trim(),
        partyType,
        trade: newWorkerTrade,
        customSpecialty:
          newWorkerTrade === 'other' || newWorkerTrade === 'store_other'
            ? newWorkerCustomSpecialty.trim()
            : undefined,
        phone: newWorkerPhone.trim() || undefined,
        notes: newWorkerNotes.trim() || undefined,
      });
      toast.success(
        isStore
          ? isFr
            ? `Magasin ajouté : ${created.name}`
            : `تمت إضافة المحل التجاري: ${created.name}`
          : isFr
          ? `Intervenant ajouté : ${created.name}`
          : `تمت إضافة الحرفي: ${created.name}`
      );
      onWorkerCreated();
      onSelectWorker(created.id);
      setShowAddWorker(false);
      setNewWorkerName('');
      setNewWorkerCustomSpecialty('');
      setNewWorkerPhone('');
      setNewWorkerNotes('');
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec d’ajout de l’intervenant' : 'فشل إضافة الحرفي'));
    } finally {
      setIsCreatingWorker(false);
    }
  };

  return (
    <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-xl space-y-2.5">
      <div className="flex items-center justify-between">
        <label htmlFor="quick-worker-select" className="text-xs font-bold text-[var(--ink)]">
          {resolvedLabel} {required && <span className="text-[var(--bad)]">*</span>}
        </label>
        <button
          type="button"
          disabled={disabled}
          onClick={() => setShowAddWorker(!showAddWorker)}
          className="text-xs text-[var(--brand-text)] hover:underline font-semibold flex items-center gap-1 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
          <span>
            {isStore
              ? isFr
                ? 'Ajouter un magasin rapide'
                : 'إضافة محل تجاري سريع'
              : isFr
              ? 'Ajouter un artisan rapide'
              : 'إضافة متعامل / حرفي سريع'}
          </span>
        </button>
      </div>

      {showAddWorker ? (
        <div className="p-3 bg-[var(--surface)] border border-[var(--line)] rounded-lg space-y-2.5">
          <Input
            type="text"
            placeholder={
              isStore
                ? isFr
                  ? 'Nom du magasin / fournisseur *'
                  : 'اسم المحل التجاري *'
                : `${t.fund.workerNameLabel} *`
            }
            value={newWorkerName}
            onChange={(e) => setNewWorkerName(e.target.value)}
            disabled={disabled || isCreatingWorker}
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Select
              value={newWorkerTrade}
              onChange={(e) => setNewWorkerTrade(e.target.value as WorkerTrade)}
              disabled={disabled || isCreatingWorker}
            >
              {(isStore ? STORE_CATEGORIES : WORKER_TRADES).map((k) => (
                <option key={k} value={k}>
                  {getLocalizedWorkerTradeLabel(k, lang)}
                </option>
              ))}
            </Select>
            <Input
              type="tel"
              placeholder={`${t.fund.workerPhoneLabel} (${isFr ? 'optionnel' : 'اختياري'})`}
              value={newWorkerPhone}
              onChange={(e) => setNewWorkerPhone(e.target.value)}
              className="font-mono"
              dir="ltr"
              disabled={disabled || isCreatingWorker}
            />
          </div>
          {(newWorkerTrade === 'store_other' || newWorkerTrade === 'other') && (
            <Input
              type="text"
              placeholder={
                isStore
                  ? isFr
                    ? 'Préciser le type / activité du magasin *'
                    : 'اكتب نوع / نشاط المحل *'
                  : isFr
                  ? 'Préciser le métier / spécialité *'
                  : 'اكتب الحرفة / التخصص *'
              }
              value={newWorkerCustomSpecialty}
              onChange={(e) => setNewWorkerCustomSpecialty(e.target.value)}
              disabled={disabled || isCreatingWorker}
            />
          )}
          <Input
            type="text"
            placeholder={
              isStore
                ? isFr
                  ? 'Activité / Type de matériaux (ex. ciment, quincaillerie, faïence...)'
                  : 'نشاط المحل / نوع السلعة (مثال: مواد بناء، خردوات، سيراميك...)'
                : isFr
                ? 'Observations sur l’artisan (optionnel)'
                : 'ملاحظات عن الحرفي (اختياري)'
            }
            value={newWorkerNotes}
            onChange={(e) => setNewWorkerNotes(e.target.value)}
            disabled={disabled || isCreatingWorker}
          />
          <div className="flex items-center justify-end gap-2 pt-1">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setShowAddWorker(false)}
              disabled={isCreatingWorker}
            >
              {t.common.cancel}
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={handleQuickCreateWorker}
              loading={isCreatingWorker}
            >
              {t.common.save}
            </Button>
          </div>
        </div>
      ) : (
        <Select
          id="quick-worker-select"
          required={required}
          value={selectedWorkerId}
          onChange={(e) => onSelectWorker(e.target.value)}
          disabled={disabled}
        >
          <option value="">
            {isStore
              ? isFr
                ? 'Aucun magasin sélectionné'
                : 'بدون تحديد محل تجاري'
              : required
              ? isFr
                ? 'Sélectionner un intervenant / artisan'
                : 'اختر المتعامل / الحرفي من القائمة'
              : isFr
              ? 'Aucun intervenant sélectionné'
              : 'بدون تحديد متعامل'}
          </option>
          {primaryList.length > 0 && (
            <optgroup
              label={
                isStore
                  ? isFr
                    ? 'Magasins & Fournisseurs'
                    : 'المحلات التجارية والمموّنون'
                  : isFr
                  ? 'Artisans & Entrepreneurs'
                  : 'الحرفيون والمقاولون'
              }
            >
              {primaryList.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({getLocalizedWorkerTradeLabel(w.trade, lang, w.customSpecialty)})
                  {w.notes && isStore ? ` — ${w.notes}` : ''}
                  {w.phone ? ` · ${w.phone}` : ''}
                </option>
              ))}
            </optgroup>
          )}
          {secondaryList.length > 0 && (
            <optgroup
              label={
                isStore
                  ? isFr
                    ? 'Autres intervenants'
                    : 'حرفيون ومقاولون'
                  : isFr
                  ? 'Magasins & Fournisseurs'
                  : 'المحلات التجارية والمموّنون'
              }
            >
              {secondaryList.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name} ({getLocalizedWorkerTradeLabel(w.trade, lang)}) {w.phone ? `· ${w.phone}` : ''}
                </option>
              ))}
            </optgroup>
          )}
        </Select>
      )}
    </div>
  );
};
