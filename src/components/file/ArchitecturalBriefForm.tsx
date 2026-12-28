import React from 'react';
import { ArchitecturalBrief } from '../../types/index.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { Field, Textarea } from '../ui/Field.tsx';

export const BRIEF_FLOORS = ['RDC', 'R+1', 'R+2', 'R+3', 'R+4+'] as const;

export const BRIEF_STAIRS: Array<{ value: NonNullable<ArchitecturalBrief['stairsType']>; ar: string; fr: string }> = [
  { value: 'internal', ar: 'داخلية', fr: 'Intérieur' },
  { value: 'external', ar: 'خارجية', fr: 'Extérieur' },
  { value: 'both', ar: 'داخلية وخارجية', fr: 'Intérieur & Extérieur' },
  { value: 'none', ar: 'بدون', fr: 'Aucun' },
];

export const BRIEF_SPACES: Array<{ value: string; ar: string; fr: string }> = [
  { value: 'garage', ar: 'مرآب', fr: 'Garage' },
  { value: 'courtyard', ar: 'فناء / حوش', fr: 'Cour / Patio' },
  { value: 'garden', ar: 'حديقة', fr: 'Jardin' },
  { value: 'open_kitchen', ar: 'مطبخ مفتوح', fr: 'Cuisine ouverte' },
  { value: 'closed_kitchen', ar: 'مطبخ مغلق', fr: 'Cuisine fermée' },
  { value: 'guest_salon', ar: 'صالون ضيوف', fr: 'Salon d’accueil' },
  { value: 'master_suite', ar: 'جناح رئيسي', fr: 'Suite parentale' },
  { value: 'commercial_ground', ar: 'محل تجاري أرضي', fr: 'Local commercial RDC' },
];

export function hasArchitecturalBriefContent(brief?: ArchitecturalBrief | null): boolean {
  if (!brief) return false;
  return Boolean(
    brief.floorsConfig ||
      brief.hasBasement ||
      brief.hasRoofTerrace ||
      brief.stairsType ||
      brief.facadesCount ||
      (brief.roomsCount !== undefined && brief.roomsCount > 0) ||
      (Array.isArray(brief.spaces) && brief.spaces.length > 0) ||
      (brief.notes && brief.notes.trim())
  );
}

interface ArchitecturalBriefFormProps {
  value: ArchitecturalBrief;
  onChange: (next: ArchitecturalBrief) => void;
}

export const ArchitecturalBriefForm: React.FC<ArchitecturalBriefFormProps> = ({ value, onChange }) => {
  const { lang, dir } = useLanguage();
  const isFr = lang === 'fr';

  const toggleSpace = (spaceKey: string) => {
    const current = Array.isArray(value.spaces) ? value.spaces : [];
    const next = current.includes(spaceKey)
      ? current.filter((s) => s !== spaceKey)
      : [...current, spaceKey];
    onChange({ ...value, spaces: next });
  };

  const chipClass = (active: boolean) =>
    `min-h-[30px] px-2.5 py-1 text-xs font-semibold rounded-md border transition-colors cursor-pointer ${
      active
        ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
        : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:border-[var(--brand)]/50'
    }`;

  return (
    <div className="space-y-3.5 text-start" dir={dir}>
      {/* Floors & levels */}
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-[var(--ink)]">
          {isFr ? 'Niveaux & élévation' : 'عدد الطوابق والمستويات'}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {BRIEF_FLOORS.map((fl) => (
            <button
              key={fl}
              type="button"
              onClick={() =>
                onChange({ ...value, floorsConfig: value.floorsConfig === fl ? undefined : fl })
              }
              className={chipClass(value.floorsConfig === fl)}
            >
              {fl}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 pt-1">
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(value.hasBasement)}
              onChange={(e) => onChange({ ...value, hasBasement: e.target.checked })}
              className="rounded border-[var(--line)] text-[var(--brand-text)]"
            />
            <span>{isFr ? 'Sous-sol / Cave' : 'قبو / تحت أرضي'}</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(value.hasRoofTerrace)}
              onChange={(e) => onChange({ ...value, hasRoofTerrace: e.target.checked })}
              className="rounded border-[var(--line)] text-[var(--brand-text)]"
            />
            <span>{isFr ? 'Terrasse accessible' : 'سطح مستغل'}</span>
          </label>
        </div>
      </div>

      {/* Stairs & Facades */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[var(--ink)]">
            {isFr ? 'Type d’escalier' : 'نوع السلالم (الدرج)'}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {BRIEF_STAIRS.map((st) => (
              <button
                key={st.value}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    stairsType: value.stairsType === st.value ? undefined : st.value,
                  })
                }
                className={chipClass(value.stairsType === st.value)}
              >
                {isFr ? st.fr : st.ar}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[var(--ink)]">
            {isFr ? 'Nombre de façades' : 'عدد الواجهات'}
          </span>
          <div className="flex flex-wrap gap-1.5">
            {([1, 2, 3, 4] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() =>
                  onChange({
                    ...value,
                    facadesCount: value.facadesCount === cnt ? undefined : cnt,
                  })
                }
                className={chipClass(value.facadesCount === cnt)}
              >
                {cnt} {isFr ? (cnt === 1 ? 'façade' : 'façades') : cnt === 1 ? 'واجهة' : 'واجهات'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Rooms count */}
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-[var(--ink)]">
          {isFr ? 'Nombre de pièces / chambres' : 'عدد الغرف'}
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() =>
              onChange({
                ...value,
                roomsCount: Math.max(0, (value.roomsCount || 0) - 1) || undefined,
              })
            }
            className="w-8 h-8 rounded-md border border-[var(--line)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)] cursor-pointer"
          >
            -
          </button>
          <span className="min-w-[2.5rem] text-center font-mono text-sm font-bold text-[var(--ink)]">
            {value.roomsCount ?? '—'}
          </span>
          <button
            type="button"
            onClick={() =>
              onChange({ ...value, roomsCount: (value.roomsCount || 0) + 1 })
            }
            className="w-8 h-8 rounded-md border border-[var(--line)] bg-[var(--surface)] text-sm font-bold text-[var(--ink)] cursor-pointer"
          >
            +
          </button>
          <span className="mx-1 text-[var(--line)]">|</span>
          {[2, 3, 4, 5, 6, 8].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() =>
                onChange({ ...value, roomsCount: value.roomsCount === n ? undefined : n })
              }
              className={chipClass(value.roomsCount === n)}
            >
              {n}
            </button>
          ))}
        </div>
      </div>

      {/* Spaces multi-select */}
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-[var(--ink)]">
          {isFr ? 'Espaces souhaités' : 'الفضاءات والمرافق المطلوبة'}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {BRIEF_SPACES.map((sp) => {
            const active = Array.isArray(value.spaces) && value.spaces.includes(sp.value);
            return (
              <button
                key={sp.value}
                type="button"
                onClick={() => toggleSpace(sp.value)}
                className={chipClass(active)}
              >
                {isFr ? sp.fr : sp.ar}
              </button>
            );
          })}
        </div>
      </div>

      {/* Notes */}
      <Field label={isFr ? 'Notes architecturales particulières' : 'ملاحظات معمارية خاصة'}>
        <Textarea
          rows={2}
          value={value.notes || ''}
          onChange={(e) => onChange({ ...value, notes: e.target.value })}
          placeholder={
            isFr
              ? 'Ex. : Orientation sud, séparation espace invités, accès PMR...'
              : 'مثال: توجيه الواجهة، فصل جناح الضيوف، متطلبات خاصة للزبون...'
          }
        />
      </Field>
    </div>
  );
};
