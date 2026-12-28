import React, { useState } from 'react';
import { WarningCircle, CheckCircle } from '@phosphor-icons/react';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Field, Input, Textarea } from '../ui/Field.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export interface RequestAccessFormProps {
  onGoToLogin: () => void;
}

export const RequestAccessForm: React.FC<RequestAccessFormProps> = ({
  onGoToLogin,
}) => {
  const { t, tr, dir } = useLanguage();
  const staffRoles = [
    { id: 'architect', label: t.roles.architect },
    { id: 'workshop_lead', label: t.roles.workshopLeadFull },
    { id: 'finance', label: t.roles.finance },
    { id: 'viewer', label: t.roles.viewer },
  ];

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [requestedRole, setRequestedRole] = useState(staffRoles[0].id);
  const [note, setNote] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const cleanName = fullName.trim();
    const cleanPhone = phone.trim();

    if (!cleanName || !cleanPhone) {
      setErrorMsg(t.auth.reqErrRequired);
      return;
    }

    setIsSubmitting(true);
    try {
      await api.requestAccess({
        fullName: cleanName,
        phone: cleanPhone,
        requestedRole,
        note: note.trim() || undefined,
      });
      setIsSubmitted(true);
    } catch (err: any) {
      setErrorMsg(err.message || t.auth.reqErrFailed);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isSubmitted) {
    return (
      <div
        className="p-6 text-center space-y-4 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-xl"
        dir={dir}
      >
        <div className="w-12 h-12 rounded-xl bg-[var(--ok-bg)] border border-[var(--ok-line)] text-[var(--ok)] flex items-center justify-center mx-auto">
          <CheckCircle className="w-6 h-6" weight="duotone" />
        </div>
        <div className="space-y-1.5">
          <h3 className="text-base font-bold text-[var(--ink)]">
            {t.auth.reqSuccessTitle}
          </h3>
          <p className="text-xs text-[var(--mute)] leading-relaxed">
            {tr(t.auth.reqSuccessBody, { phone })}
          </p>
        </div>
        <div className="pt-2">
          <Button
            type="button"
            variant="secondary"
            size="md"
            onClick={onGoToLogin}
            className="w-full"
          >
            {t.auth.reqBackToLogin}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4 text-start" dir={dir} noValidate>
      {errorMsg && (
        <div
          role="alert"
          className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] text-xs rounded-lg font-semibold flex items-start gap-2"
        >
          <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
          <span>{errorMsg}</span>
        </div>
      )}

      <Field label={t.auth.reqFullNameLabel} htmlFor="request-fullname" required>
        <Input
          id="request-fullname"
          name="fullName"
          type="text"
          autoComplete="name"
          required
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          placeholder={t.auth.reqFullNamePlaceholder}
          disabled={isSubmitting}
        />
      </Field>

      <Field label={t.auth.reqPhoneLabel} htmlFor="request-phone" required>
        <Input
          id="request-phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          required
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder={t.auth.reqPhonePlaceholder}
          className="font-mono"
          dir="ltr"
          disabled={isSubmitting}
        />
      </Field>

      <div className="space-y-1.5">
        <span className="block text-sm font-semibold text-[var(--ink)]">
          {t.auth.reqRoleLabel} <span className="text-[var(--bad)]">*</span>
        </span>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {staffRoles.map((role) => {
            const isSelected = requestedRole === role.id;
            return (
              <label
                key={role.id}
                className={`p-3 rounded-lg border cursor-pointer select-none transition-colors duration-200 block ${
                  isSelected
                    ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                    : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--ink)] hover:border-[var(--mute)]/40'
                }`}
              >
                <div className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="requestedRole"
                    value={role.id}
                    checked={isSelected}
                    onChange={(e) => setRequestedRole(e.target.value)}
                    className="accent-[var(--brand)]"
                  />
                  <span className="font-semibold text-xs">{role.label}</span>
                </div>
              </label>
            );
          })}
        </div>
      </div>

      <Field label={t.auth.reqNoteLabel} htmlFor="request-note">
        <Textarea
          id="request-note"
          name="note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t.auth.reqNotePlaceholder}
          disabled={isSubmitting}
        />
      </Field>

      <div className="pt-1">
        <Button
          type="submit"
          variant="primary"
          className="w-full"
          size="lg"
          loading={isSubmitting}
        >
          {isSubmitting ? t.auth.reqSubmitting : t.auth.reqSubmit}
        </Button>
      </div>
    </form>
  );
};
