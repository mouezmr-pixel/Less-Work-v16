import React, { useState } from 'react';
import { User as UserIcon, Key, WarningCircle } from '@phosphor-icons/react';
import { User, UserRole } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { useTemplate, setTemplate } from '../../contexts/TemplateContext.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { useDateOrder, setDateOrder, type DateOrder } from '../../utils/dateOrder.ts';

interface MyAccountTabProps {
  currentUser: User | null;
}

export const MyAccountTab: React.FC<MyAccountTabProps> = ({ currentUser }) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const dateOrder = useDateOrder();
  const roleLabels: Record<UserRole, string> = {
    manager: t.roles.manager,
    architect: t.roles.architect,
    workshop_lead: t.roles.workshop_lead,
    finance: t.roles.finance,
    viewer: t.roles.viewer,
    client: t.roles.client,
  };
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const passwordsMatch = newPassword === confirmPassword;
  const isLengthValid = newPassword.length >= 8;
  const isFormValid = Boolean(currentPassword) && isLengthValid && passwordsMatch;

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid) return;

    setErrorMsg(null);
    setLoading(true);

    try {
      await api.changePassword(currentPassword, newPassword);
      toast.success(
        isFR
          ? 'Mot de passe modifié. Vos autres appareils ont été déconnectés.'
          : 'تم تغيير كلمة المرور. سُجّل خروجك من الأجهزة الأخرى.'
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      const msg =
        err.message || (isFR ? 'Échec du changement de mot de passe' : 'فشل تغيير كلمة المرور');
      setErrorMsg(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  };

  const userRole = currentUser?.role || 'viewer';
  const roleLabel = roleLabels[userRole] || userRole;

  const template = useTemplate();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-5 text-start" dir={dir}>
      {/* Profile Info Card */}
      <Panel>
        <PanelHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] flex items-center justify-center shrink-0">
              <UserIcon className="w-5 h-5" />
            </div>
            <div>
              <PanelTitle>{t.settings.myAccountTitle}</PanelTitle>
              <PanelDescription>
                {isFR
                  ? 'Informations du profil et niveau d’accès accordé'
                  : 'معلومات الحساب والصلاحية الممنوحة لك في النظام'}
              </PanelDescription>
            </div>
          </div>
        </PanelHeader>

        <PanelContent className="space-y-3.5 text-xs">
          <div>
            <span className="text-[var(--mute)] block mb-1">
              {isFR ? 'Nom complet' : 'الاسم الكامل'}
            </span>
            <div className="font-bold text-[var(--ink)] text-sm bg-[var(--surface-subtle)] px-3 py-2.5 rounded-lg border border-[var(--line)]">
              {currentUser?.displayName || (isFR ? 'Non défini' : 'غير محدد')}
            </div>
          </div>

          <div>
            <span className="text-[var(--mute)] block mb-1">
              {isFR ? 'Identifiant de connexion' : 'اسم المستخدم (المعرف)'}
            </span>
            <div className="font-mono text-[var(--ink)] bg-[var(--surface-subtle)] px-3 py-2.5 rounded-lg border border-[var(--line)] text-start">
              <bdi dir="ltr">{currentUser?.username || '—'}</bdi>
            </div>
          </div>

          <div>
            <span className="text-[var(--mute)] block mb-1">
              {isFR ? 'Rôle et permissions' : 'الدور والصلاحية'}
            </span>
            <div className="flex items-center gap-2 pt-0.5">
              <Tag variant={userRole === 'manager' ? 'neutral' : 'info'}>{roleLabel}</Tag>
              <span className="text-xs text-[var(--mute)] font-mono">
                <bdi dir="ltr">({userRole})</bdi>
              </span>
            </div>
          </div>

          {currentUser?.phone && (
            <div>
              <span className="text-[var(--mute)] block mb-1">{t.common.phone}</span>
              <div className="font-mono text-[var(--ink)] bg-[var(--surface-subtle)] px-3 py-2.5 rounded-lg border border-[var(--line)]">
                <bdi dir="ltr">{currentUser.phone}</bdi>
              </div>
            </div>
          )}
        </PanelContent>
      </Panel>

      {/* Change Password Card */}
      <Panel>
        <PanelHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-[var(--brand-soft)] text-[var(--brand-soft-ink)] flex items-center justify-center shrink-0">
              <Key className="w-5 h-5" />
            </div>
            <div>
              <PanelTitle>{t.settings.changePasswordBtn}</PanelTitle>
              <PanelDescription>
                {isFR
                  ? 'Mettre à jour votre mot de passe et fermer les sessions distantes'
                  : 'تحديث كلمة مرورك وإنهاء الجلسات على الأجهزة الأخرى'}
              </PanelDescription>
            </div>
          </div>
        </PanelHeader>

        <PanelContent className="space-y-4">
          {errorMsg && (
            <div
              className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] text-[var(--bad)] text-xs rounded-lg font-semibold flex items-start gap-2"
              role="alert"
            >
              <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleChangePassword} className="space-y-3.5">
            <Field
              label={isFR ? 'Mot de passe actuel' : 'كلمة المرور الحالية'}
              htmlFor="my-current-pass"
              required
            >
              <Input
                id="my-current-pass"
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••••"
                className="font-mono"
                dir="ltr"
                disabled={loading}
              />
            </Field>

            <Field
              label={
                isFR
                  ? 'Nouveau mot de passe (8 caractères min.)'
                  : 'كلمة المرور الجديدة (8 أحرف على الأقل)'
              }
              htmlFor="my-new-pass"
              required
              hint={
                newPassword && !isLengthValid ? (
                  <span className="text-[var(--warn)] font-semibold">
                    {isFR
                      ? 'Le mot de passe doit contenir au moins 8 caractères'
                      : 'يجب أن تحتوي كلمة المرور على 8 أحرف كحد أدنى'}
                  </span>
                ) : undefined
              }
            >
              <Input
                id="my-new-pass"
                type="password"
                autoComplete="new-password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••••"
                className="font-mono"
                dir="ltr"
                disabled={loading}
              />
            </Field>

            <Field
              label={isFR ? 'Confirmer le nouveau mot de passe' : 'تأكيد كلمة المرور الجديدة'}
              htmlFor="my-confirm-pass"
              required
              error={
                newPassword && confirmPassword && !passwordsMatch
                  ? isFR
                    ? 'Les mots de passe ne correspondent pas'
                    : 'كلمتا المرور غير متطابقتين'
                  : undefined
              }
            >
              <Input
                id="my-confirm-pass"
                type="password"
                autoComplete="new-password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                className="font-mono"
                dir="ltr"
                disabled={loading}
                hasError={Boolean(newPassword && confirmPassword && !passwordsMatch)}
              />
            </Field>

            <div className="pt-2">
              <Button
                type="submit"
                variant="primary"
                className="w-full"
                disabled={!isFormValid || loading}
                loading={loading}
              >
                {t.settings.changePasswordBtn}
              </Button>
            </div>
          </form>
        </PanelContent>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle>{isFR ? 'Modèle d’interface' : 'قالب الواجهة'}</PanelTitle>
          <PanelDescription>
            {isFR ? 'Enregistré sur cet appareil.' : 'يُحفظ على هذا الجهاز.'}
          </PanelDescription>
        </PanelHeader>
        <PanelContent className="flex gap-2">
          {(['classic', 'astryx', 'apple'] as const).map((id) => (
            <Button key={id} variant={template === id ? 'primary' : 'secondary'} aria-pressed={template === id} onClick={() => setTemplate(id)}>
              {id === 'apple' ? (isFR ? 'Studio Apple' : 'أبل ستوديو') : id === 'astryx' ? (isFR ? 'Pro' : 'عصري Pro') : isFR ? 'Classique' : 'الكلاسيكي'}
            </Button>
          ))}
        </PanelContent>
      </Panel>

      <Panel>
        <PanelHeader>
          <PanelTitle>{isFR ? 'Affichage des dates' : 'عرض التواريخ'}</PanelTitle>
          <PanelDescription>
            {isFR
              ? 'Choisissez l’ordre jour/mois. Ce réglage s’applique à cet appareil uniquement.'
              : 'اختر ترتيب اليوم والشهر. يُطبَّق هذا الخيار على هذا الجهاز فقط.'}
          </PanelDescription>
        </PanelHeader>
        <PanelContent>
          <div role="radiogroup" aria-label={isFR ? 'Ordre des dates' : 'ترتيب التواريخ'} className="flex flex-wrap gap-2">
            {([
              ['dmy', isFR ? 'Jour / Mois / Année' : 'يوم / شهر / سنة', '21/12/2026'],
              ['mdy', isFR ? 'Mois / Jour / Année' : 'شهر / يوم / سنة', '12/21/2026'],
            ] as Array<[DateOrder, string, string]>).map(([value, label, example]) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={dateOrder === value}
                onClick={() => setDateOrder(value)}
                className={`min-h-[44px] px-4 rounded-lg border text-sm font-semibold cursor-pointer transition-colors ${
                  dateOrder === value
                    ? 'border-[var(--brand-text)] bg-[var(--brand-soft)] text-[var(--brand-soft-ink)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                {label} <span dir="ltr" className="font-mono text-xs opacity-70 ms-1">({example})</span>
              </button>
            ))}
          </div>
        </PanelContent>
      </Panel>
    </div>
  );
};
