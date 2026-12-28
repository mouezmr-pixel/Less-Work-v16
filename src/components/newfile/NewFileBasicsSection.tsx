import React, { useState, useMemo } from 'react';
import { Warning, MagnifyingGlass, Check } from '@phosphor-icons/react';
import { AcquisitionChannel, Client, Service } from '../../types/index.ts';
import { Field, Input } from '../ui/Field.tsx';
import { formatPhone } from '../../utils/format.ts';
import { normalizeReferrerTag } from '../../utils/marketing.ts';
import { ClientAcquisitionFields } from '../clients/ClientAcquisitionFields.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { getLocalizedServiceName } from '../../i18n/ar.ts';

interface NewFileBasicsSectionProps {
  services: Service[];
  kind: 'office' | 'workshop';
  setKind: (k: 'office' | 'workshop') => void;
  selectedService: Service | null;
  onSelectService: (service: Service) => void;
  fileTitle: string;
  setFileTitle: (t: string) => void;
  clientMode: 'new' | 'existing';
  setClientMode: (m: 'new' | 'existing') => void;
  newClientName: string;
  setNewClientName: (n: string) => void;
  newClientPhone: string;
  setNewClientPhone: (p: string) => void;
  newClientChannel: '' | AcquisitionChannel;
  setNewClientChannel: (c: '' | AcquisitionChannel) => void;
  newClientPlatform: string;
  setNewClientPlatform: (p: string) => void;
  newClientReferrerTag: string;
  setNewClientReferrerTag: (t: string) => void;
  selectedClientId: string;
  setSelectedClientId: (id: string) => void;
  clients: (Client & { propertiesCount: number })[];
  duplicateWarning: string | null;
  errors: Record<string, string>;
}

export const NewFileBasicsSection: React.FC<NewFileBasicsSectionProps> = ({
  services,
  kind,
  setKind,
  selectedService,
  onSelectService,
  fileTitle,
  setFileTitle,
  clientMode,
  setClientMode,
  newClientName,
  setNewClientName,
  newClientPhone,
  setNewClientPhone,
  newClientChannel,
  setNewClientChannel,
  newClientPlatform,
  setNewClientPlatform,
  newClientReferrerTag,
  setNewClientReferrerTag,
  selectedClientId,
  setSelectedClientId,
  clients,
  duplicateWarning,
  errors,
}) => {
  const { t, lang, dir } = useLanguage();
  const [clientSearchQuery, setClientSearchQuery] = useState('');

  const existingReferrers = useMemo(
    () =>
      clients
        .map((c) => normalizeReferrerTag(c.referrerTag))
        .filter((v): v is string => Boolean(v)),
    [clients]
  );

  const activeServicesForKind = useMemo(() => {
    return services.filter((s) => s.kind === kind && s.active !== false && !s.archivedAt);
  }, [services, kind]);

  const filteredClients = useMemo(() => {
    if (!clientSearchQuery.trim()) return clients;
    const q = clientSearchQuery.toLowerCase().trim();
    return clients.filter((c) => c.name.toLowerCase().includes(q) || c.phone.includes(q));
  }, [clients, clientSearchQuery]);

  return (
    <div className="space-y-4 text-start" dir={dir}>
      {/* 1. Kind Toggle */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => {
            setKind('office');
            const firstOffice = services.find(
              (s) => s.kind === 'office' && s.active !== false && !s.archivedAt
            );
            if (firstOffice) onSelectService(firstOffice);
          }}
          className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
            kind === 'office'
              ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
              : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:text-[var(--ink)]'
          }`}
        >
          {t.tracks.office}
        </button>
        <button
          type="button"
          onClick={() => {
            setKind('workshop');
            const firstWorkshop = services.find(
              (s) => s.kind === 'workshop' && s.active !== false && !s.archivedAt
            );
            if (firstWorkshop) onSelectService(firstWorkshop);
          }}
          className={`min-h-[40px] px-3 py-2 rounded-lg border text-xs font-bold transition-colors cursor-pointer ${
            kind === 'workshop'
              ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
              : 'border-[var(--line)] bg-[var(--surface)] text-[var(--mute)] hover:text-[var(--ink)]'
          }`}
        >
          {t.tracks.workshop}
        </button>
      </div>

      {/* 2. Service Selection */}
      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-[var(--ink)]">
          {t.files.catalogLabel}
        </span>
        <div className="flex flex-wrap gap-1.5">
          {activeServicesForKind.map((s) => {
            const isSelected = selectedService?.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => onSelectService(s)}
                className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors border cursor-pointer ${
                  isSelected
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] border-[var(--brand-text)]'
                    : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)] hover:text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                {isSelected && <Check className="w-3.5 h-3.5 text-[var(--brand-text)] shrink-0" weight="regular" aria-hidden="true" />}
                <span>{getLocalizedServiceName(s, lang)}</span>
              </button>
            );
          })}
          {activeServicesForKind.length === 0 && (
            <p className="text-xs text-[var(--mute)]">{t.files.noActiveServices}</p>
          )}
        </div>
        {selectedService &&
          ((selectedService.defaultTasks?.length || 0) > 0 ||
            (selectedService.defaultQualityChecklist?.length || 0) > 0) && (
            <p className="text-xs text-[var(--brand-text)] font-medium">
              {lang === 'fr' ? (
                <>
                  <span className="font-mono tabular-nums">{selectedService.defaultTasks?.length || 0}</span> tâches et{' '}
                  <span className="font-mono tabular-nums">{selectedService.defaultQualityChecklist?.length || 0}</span> points de contrôle qualité seront créés automatiquement depuis ce modèle.
                </>
              ) : (
                <>
                  سيتم إنشاء <span className="font-mono tabular-nums">{selectedService.defaultTasks?.length || 0}</span> مهام
                  و <span className="font-mono tabular-nums">{selectedService.defaultQualityChecklist?.length || 0}</span> بنود فحص جودة تلقائياً من قالب هذه الخدمة.
                </>
              )}
            </p>
          )}
      </div>

      {/* 3. Title */}
      <Field label={t.files.fileTitleLabel} htmlFor="new-file-title" required error={errors.title}>
        <Input
          id="new-file-title"
          type="text"
          value={fileTitle}
          onChange={(e) => setFileTitle(e.target.value)}
          placeholder={kind === 'workshop' ? t.files.fileTitlePlaceholderWorkshop : t.files.fileTitlePlaceholderOffice}
          hasError={!!errors.title}
        />
      </Field>

      {/* 4. Client Section */}
      <div className="bg-[var(--surface-subtle)] p-3.5 rounded-xl border border-[var(--line)] space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold text-[var(--ink)]">{t.files.clientSectionLabel}</span>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setClientMode('new')}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors border cursor-pointer ${
                clientMode === 'new'
                  ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {t.files.newClientBtn}
            </button>
            <button
              type="button"
              onClick={() => setClientMode('existing')}
              className={`min-h-[32px] px-2.5 py-1 text-xs font-semibold rounded-md transition-colors border cursor-pointer ${
                clientMode === 'existing'
                  ? 'bg-[var(--brand)] text-white border-[var(--brand)]'
                  : 'bg-[var(--surface)] text-[var(--mute)] border-[var(--line)]'
              }`}
            >
              {t.files.existingClientBtn}
            </button>
          </div>
        </div>

        {clientMode === 'new' ? (
          <div className="space-y-3">
            {duplicateWarning && (
              <div
                className="p-2.5 rounded-lg bg-[var(--warn-bg)] border border-[var(--warn-line)] text-[var(--warn)] text-xs flex items-start gap-2"
                role="alert"
              >
                <Warning className="w-4 h-4 text-[var(--warn)] shrink-0 mt-0.5" weight="regular" aria-hidden="true" />
                <span>{duplicateWarning}</span>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label={t.files.newClientNameLabel} htmlFor="new-client-name" required error={errors.clientName}>
                <Input
                  id="new-client-name"
                  type="text"
                  value={newClientName}
                  onChange={(e) => setNewClientName(e.target.value)}
                  placeholder={t.files.newClientNamePlaceholder}
                  hasError={!!errors.clientName}
                />
              </Field>
              <Field label={t.files.newClientPhoneLabel} htmlFor="new-client-phone" required error={errors.clientPhone}>
                <Input
                  id="new-client-phone"
                  type="tel"
                  value={newClientPhone}
                  onChange={(e) => setNewClientPhone(e.target.value)}
                  placeholder={t.files.newClientPhonePlaceholder}
                  hasError={!!errors.clientPhone}
                  className="font-mono"
                  dir="ltr"
                />
              </Field>
            </div>
            <ClientAcquisitionFields
              idPrefix="new-file-client"
              acquisitionChannel={newClientChannel}
              onChangeChannel={setNewClientChannel}
              acquisitionPlatform={newClientPlatform}
              onChangePlatform={setNewClientPlatform}
              referrerTag={newClientReferrerTag}
              onChangeReferrerTag={setNewClientReferrerTag}
              existingReferrers={existingReferrers}
              compact
            />
          </div>
        ) : (
          <div className="space-y-2">
            <div className="relative">
              <Input
                type="text"
                value={clientSearchQuery}
                onChange={(e) => setClientSearchQuery(e.target.value)}
                placeholder={t.files.searchClientPlaceholder}
                className="ps-9"
              />
              <MagnifyingGlass
                className="w-4 h-4 text-[var(--mute)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none"
                weight="regular"
                aria-hidden="true"
              />
            </div>

            <div className="max-h-40 overflow-y-auto border border-[var(--line)] rounded-lg bg-[var(--surface)] divide-y divide-[var(--line)]">
              {filteredClients.map((c) => {
                const isSelected = selectedClientId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedClientId(c.id)}
                    className={`w-full text-start p-2.5 flex items-center justify-between text-xs cursor-pointer transition-colors ${
                      isSelected
                        ? 'bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] font-bold'
                        : 'hover:bg-[var(--surface-subtle)] text-[var(--ink)]'
                    }`}
                  >
                    <span>{c.name}</span>
                    <span className="text-xs text-[var(--mute)] font-mono tabular-nums" dir="ltr">
                      {formatPhone(c.phone)}
                    </span>
                  </button>
                );
              })}
              {filteredClients.length === 0 && (
                <div className="p-3 text-center text-xs text-[var(--mute)]">{t.files.noMatchingClients}</div>
              )}
            </div>
            {errors.clientId && (
              <p className="text-xs text-[var(--bad)] font-semibold" role="alert">
                {errors.clientId}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
