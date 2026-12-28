import React, { useMemo } from 'react';
import { AcquisitionChannel } from '../../types/index.ts';
import { Field, Input, Select } from '../ui/Field.tsx';
import {
  ACQUISITION_CHANNEL_LABELS,
  ACQUISITION_CHANNEL_LABELS_FR,
  SOCIAL_PLATFORM_SUGGESTIONS,
  normalizeReferrerTag,
} from '../../utils/marketing.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ClientAcquisitionFieldsProps {
  idPrefix: string;
  acquisitionChannel: '' | AcquisitionChannel;
  onChangeChannel: (val: '' | AcquisitionChannel) => void;
  acquisitionPlatform: string;
  onChangePlatform: (val: string) => void;
  referrerTag: string;
  onChangeReferrerTag: (val: string) => void;
  existingReferrers?: string[];
  compact?: boolean;
}

export const ClientAcquisitionFields: React.FC<ClientAcquisitionFieldsProps> = ({
  idPrefix,
  acquisitionChannel,
  onChangeChannel,
  acquisitionPlatform,
  onChangePlatform,
  referrerTag,
  onChangeReferrerTag,
  existingReferrers = [],
  compact = false,
}) => {
  const { t, lang } = useLanguage();

  const channelOptions = useMemo(() => {
    const map = lang === 'fr' ? ACQUISITION_CHANNEL_LABELS_FR : ACQUISITION_CHANNEL_LABELS;
    return Object.entries(map) as [AcquisitionChannel, string][];
  }, [lang]);

  const uniqueReferrers = useMemo(() => {
    const set = new Set<string>();
    for (const r of existingReferrers) {
      const cleaned = normalizeReferrerTag(r);
      if (cleaned) set.add(cleaned);
    }
    return Array.from(set).slice(0, 8);
  }, [existingReferrers]);

  const showPlatform =
    acquisitionChannel === 'social_media' || acquisitionChannel === 'website';
  const showReferrerHelp = acquisitionChannel === 'referral';

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3'}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={t.acquisitionChannels.channelLabel} htmlFor={`${idPrefix}-channel`}>
          <Select
            id={`${idPrefix}-channel`}
            value={acquisitionChannel}
            onChange={(e) =>
              onChangeChannel((e.target.value || '') as '' | AcquisitionChannel)
            }
          >
            <option value="">{t.acquisitionChannels.unspecified}</option>
            {channelOptions.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={t.acquisitionChannels.referrerLabel}
          htmlFor={`${idPrefix}-referrer`}
          hint={showReferrerHelp ? t.acquisitionChannels.referrerHint : undefined}
        >
          <Input
            id={`${idPrefix}-referrer`}
            type="text"
            list={`${idPrefix}-referrer-list`}
            value={referrerTag}
            onChange={(e) => onChangeReferrerTag(e.target.value)}
            placeholder={t.acquisitionChannels.referrerPlaceholder}
          />
          {uniqueReferrers.length > 0 && (
            <datalist id={`${idPrefix}-referrer-list`}>
              {uniqueReferrers.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          )}
        </Field>
      </div>

      {uniqueReferrers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs text-[var(--mute)]">{t.acquisitionChannels.quickPick}</span>
          {uniqueReferrers.map((tag) => {
            const active = normalizeReferrerTag(referrerTag) === tag;
            return (
              <button
                key={tag}
                type="button"
                onClick={() => {
                  onChangeReferrerTag(tag);
                  if (!acquisitionChannel) {
                    onChangeChannel('referral');
                  }
                }}
                className={`px-2 py-0.5 rounded-md border text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-[var(--ok-bg)] text-[var(--ok)] border-[var(--ok-line)] font-bold'
                    : 'bg-[var(--surface-subtle)] text-[var(--ink)] border-[var(--line)] hover:border-[var(--brand)]'
                }`}
              >
                {tag}
              </button>
            );
          })}
        </div>
      )}

      {showPlatform && (
        <Field label={t.acquisitionChannels.platformLabel} htmlFor={`${idPrefix}-platform`}>
          <Input
            id={`${idPrefix}-platform`}
            type="text"
            list={`${idPrefix}-platform-list`}
            value={acquisitionPlatform}
            onChange={(e) => onChangePlatform(e.target.value)}
            placeholder={t.acquisitionChannels.platformPlaceholder}
          />
          <datalist id={`${idPrefix}-platform-list`}>
            {SOCIAL_PLATFORM_SUGGESTIONS.map((p) => (
              <option key={p} value={p} />
            ))}
          </datalist>
        </Field>
      )}
    </div>
  );
};
