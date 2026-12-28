import React, { useState, useEffect } from 'react';
import {
  ListNumbers,
  Plus,
  ArrowUp,
  ArrowDown,
  ArrowCounterClockwise,
  FloppyDisk,
  Trash,
} from '@phosphor-icons/react';
import { Settings, User, WorkshopChapterDef } from '../../types/index.ts';
import {
  getDefaultWorkshopChapters,
  getLocalizedChapterTitle,
  normalizeChapterCode,
  WORKSHOP_CHAPTER_PRESETS,
} from '../../utils/fund.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { Button } from '../ui/Button.tsx';
import { Input, Field } from '../ui/Field.tsx';
import { Tag } from '../ui/Tag.tsx';

interface WorkshopChaptersSectionProps {
  settings: Settings;
  currentUser: User | null;
  onRefreshSettings: () => void;
}

export const WorkshopChaptersSection: React.FC<WorkshopChaptersSectionProps> = ({
  settings,
  currentUser,
  onRefreshSettings,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const isManager = currentUser?.role === 'manager';

  const initialList =
    Array.isArray(settings.defaultWorkshopChapters) &&
    settings.defaultWorkshopChapters.length > 0
      ? [...settings.defaultWorkshopChapters]
      : getDefaultWorkshopChapters();

  const [chapters, setChapters] = useState<WorkshopChapterDef[]>(initialList);
  const [newCode, setNewCode] = useState('');
  const [newName, setNewName] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    const next =
      Array.isArray(settings.defaultWorkshopChapters) &&
      settings.defaultWorkshopChapters.length > 0
        ? [...settings.defaultWorkshopChapters]
        : getDefaultWorkshopChapters();
    setChapters(next);
  }, [settings.defaultWorkshopChapters]);

  const handleAddChapter = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isManager) return;
    const normCode = normalizeChapterCode(newCode);
    const cleanName = newName.trim();
    if (!normCode || !cleanName) {
      toast.error(
        isFR ? 'Veuillez saisir le code et l’intitulé du lot' : 'يرجى إدخال رقم الفصل وعنوانه'
      );
      return;
    }
    if (chapters.some((c) => normalizeChapterCode(c.code) === normCode)) {
      toast.error(
        isFR ? `Le lot n° ${normCode} existe déjà` : `الفصل رقم ${normCode} موجود مسبقاً`
      );
      return;
    }
    const maxSort = chapters.reduce((m, c) => Math.max(m, c.sortOrder || 0), 0);
    setChapters((prev) => [
      ...prev,
      {
        code: normCode,
        name: cleanName,
        active: true,
        sortOrder: maxSort + 1,
        isCustom: true,
      },
    ]);
    setNewCode('');
    setNewName('');
  };

  const handleMove = (idx: number, dir: -1 | 1) => {
    if (!isManager) return;
    const target = idx + dir;
    if (target < 0 || target >= chapters.length) return;
    setChapters((prev) => {
      const next = [...prev];
      const temp = next[idx];
      next[idx] = next[target];
      next[target] = temp;
      return next.map((c, i) => ({ ...c, sortOrder: i + 1 }));
    });
  };

  const handleRename = (code: string, name: string) => {
    setChapters((prev) => prev.map((c) => (c.code === code ? { ...c, name } : c)));
  };

  const handleToggleActive = (code: string) => {
    setChapters((prev) =>
      prev.map((c) => (c.code === code ? { ...c, active: !c.active } : c))
    );
  };

  const handleRemoveCustom = (code: string) => {
    setChapters((prev) =>
      prev.filter((c) => c.code !== code).map((c, i) => ({ ...c, sortOrder: i + 1 }))
    );
  };

  const handleSave = async () => {
    if (!isManager) return;
    const cleaned = chapters
      .map((c, i) => ({
        ...c,
        code: normalizeChapterCode(c.code),
        name: c.name.trim(),
        sortOrder: i + 1,
      }))
      .filter((c) => c.code && c.name);
    if (cleaned.length === 0) {
      toast.error(
        isFR
          ? 'Le modèle doit contenir au moins un lot de travaux'
          : 'يجب أن يحتوي القالب على فصل واحد على الأقل'
      );
      return;
    }
    setIsSaving(true);
    try {
      await api.updateSettings({ defaultWorkshopChapters: cleaned });
      toast.success(
        isFR
          ? 'Modèle global des lots de travaux enregistré'
          : 'تم حفظ قالب فصول الأشغال الافتراضية بنجاح'
      );
      onRefreshSettings();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec de l’enregistrement' : 'فشل حفظ فصول الأشغال'));
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetStandard = async () => {
    if (!isManager) return;
    setIsResetting(true);
    try {
      await api.resetWorkshopChapters();
      toast.success(
        isFR
          ? 'Liste standard des 18 lots restaurée'
          : 'تمت استعادة قائمة الفصول الـ 18 القياسية'
      );
      onRefreshSettings();
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec de la réinitialisation' : 'فشل استعادة القائمة القياسية')
      );
    } finally {
      setIsResetting(false);
    }
  };

  if (!isManager) return null;

  return (
    <Panel dir={dir} className="text-start">
      <PanelHeader className="flex-wrap">
        <div className="flex items-center gap-2.5">
          <ListNumbers className="w-5 h-5 text-[var(--brand-text)] shrink-0" />
          <div>
            <PanelTitle>{t.settings.chaptersTemplateTitle}</PanelTitle>
            <PanelDescription>{t.settings.chaptersTemplateDesc}</PanelDescription>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            loading={isResetting}
            onClick={handleResetStandard}
            icon={<ArrowCounterClockwise className="w-4 h-4" />}
          >
            {t.settings.chaptersResetBtn}
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            loading={isSaving}
            onClick={handleSave}
            icon={<FloppyDisk className="w-4 h-4" weight="regular" />}
          >
            {t.settings.chaptersSaveBtn}
          </Button>
        </div>
      </PanelHeader>

      <PanelContent className="space-y-4">
        {/* Add New Chapter Form */}
        <form
          onSubmit={handleAddChapter}
          className="p-3.5 rounded-xl bg-[var(--surface-subtle)] border border-[var(--line)] grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
        >
          <div className="sm:col-span-3">
            <Field label={t.fund.chapterCodeLabel} htmlFor="global-ch-code">
              <Input
                id="global-ch-code"
                type="text"
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                placeholder="19"
                dir="ltr"
                className="font-mono"
              />
            </Field>
          </div>
          <div className="sm:col-span-7">
            <Field
              label={isFR ? 'Intitulé du lot (base arabe)' : 'عنوان الفصل بالعربية'}
              htmlFor="global-ch-name"
            >
              <Input
                id="global-ch-name"
                type="text"
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder={
                  isFR
                    ? 'Ex: الطاقة الشمسية والعزل الحراري'
                    : 'مثال: الطاقة الشمسية والعزل الحراري'
                }
              />
            </Field>
          </div>
          <div className="sm:col-span-2">
            <Button
              type="submit"
              variant="secondary"
              size="md"
              className="w-full"
              icon={<Plus className="w-4 h-4" weight="regular" />}
            >
              {t.settings.chaptersAddBtn}
            </Button>
          </div>
        </form>

        {/* Chapters Editable Rows */}
        <div className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-xl overflow-hidden bg-[var(--surface)]">
          {chapters.map((ch, idx) => {
            const isPreset = WORKSHOP_CHAPTER_PRESETS.some((p) => p.code === ch.code);
            const frPreview = isFR ? getLocalizedChapterTitle(ch.code, ch.name, 'fr') : null;
            return (
              <div
                key={ch.code}
                className={`p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                  ch.active === false ? 'opacity-60 bg-[var(--surface-subtle)]' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 flex-1 min-w-0">
                  <span className="inline-flex items-center justify-center min-w-[32px] h-7 px-2 rounded-md bg-[var(--ink)] text-[var(--bg)] font-mono text-xs font-bold shrink-0">
                    {ch.code}
                  </span>
                  <div className="flex-1 min-w-0 space-y-0.5">
                    <Input
                      type="text"
                      value={ch.name}
                      onChange={(e) => handleRename(ch.code, e.target.value)}
                      aria-label={isFR ? `Intitulé du lot ${ch.code}` : `اسم الفصل ${ch.code}`}
                      className="h-9 text-xs sm:text-sm font-semibold"
                    />
                    {frPreview && frPreview !== ch.name && (
                      <span className="text-xs text-[var(--mute)] block px-1 truncate">
                        FR : {frPreview}
                      </span>
                    )}
                  </div>
                  {!isPreset && (
                    <Tag variant="info" className="shrink-0">
                      {isFR ? 'Personnalisé' : 'مضاف'}
                    </Tag>
                  )}
                </div>

                <div className="flex items-center gap-1.5 shrink-0 justify-end">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => handleMove(idx, -1)}
                    className="p-1.5 rounded-md border border-[var(--line)] hover:bg-[var(--surface-subtle)] disabled:opacity-35 cursor-pointer"
                    title={isFR ? 'Monter' : 'تحريك لأعلى'}
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === chapters.length - 1}
                    onClick={() => handleMove(idx, 1)}
                    className="p-1.5 rounded-md border border-[var(--line)] hover:bg-[var(--surface-subtle)] disabled:opacity-35 cursor-pointer"
                    title={isFR ? 'Descendre' : 'تحريك لأسفل'}
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleActive(ch.code)}
                    className={`px-2.5 py-1 rounded-md border text-xs font-semibold cursor-pointer ${
                      ch.active !== false
                        ? 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-line)]'
                        : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
                    }`}
                  >
                    {ch.active !== false ? (isFR ? 'Actif' : 'مفعل') : isFR ? 'Inactif' : 'معطل'}
                  </button>
                  {!isPreset && (
                    <button
                      type="button"
                      onClick={() => handleRemoveCustom(ch.code)}
                      className="p-1.5 rounded-md border border-[var(--bad-line)] text-[var(--bad)] hover:bg-[var(--bad-bg)] cursor-pointer"
                      title={isFR ? 'Supprimer ce lot personnalisé' : 'حذف الفصل المضاف'}
                    >
                      <Trash className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </PanelContent>
    </Panel>
  );
};
