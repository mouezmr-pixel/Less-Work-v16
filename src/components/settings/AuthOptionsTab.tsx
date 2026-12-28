import React, { useState, useEffect } from 'react';
import { UserPlus, Info } from '@phosphor-icons/react';
import { Settings } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Panel, PanelContent } from '../ui/Panel.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface AuthOptionsTabProps {
  settings: Settings;
  onRefreshSettings: () => void;
}

export const AuthOptionsTab: React.FC<AuthOptionsTabProps> = ({
  settings,
  onRefreshSettings,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const [allowRequests, setAllowRequests] = useState(Boolean(settings.allowAccountRequests));
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    setAllowRequests(Boolean(settings.allowAccountRequests));
  }, [settings.allowAccountRequests]);

  const handleToggle = async (val: boolean) => {
    setAllowRequests(val);
    setIsSaving(true);
    try {
      await api.updateSettings({ allowAccountRequests: val });
      toast.success(
        val
          ? isFR
            ? 'Réception des demandes d’accès activée sur la page de connexion'
            : 'تم تفعيل استقبال طلبات الحساب من صفحة الدخول'
          : isFR
          ? 'Réception des demandes d’accès désactivée'
          : 'تم تعطيل استقبال طلبات الحساب'
      );
      onRefreshSettings();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec de l’enregistrement' : 'فشل حفظ الإعداد'));
      setAllowRequests(!val);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="space-y-5 text-start" dir={dir}>
      <div className="pb-3 border-b border-[var(--line)]">
        <h3 className="text-sm font-bold text-[var(--ink)]">{t.settings.authOptionsTitle}</h3>
        <p className="text-xs text-[var(--mute)] mt-0.5">
          {isFR
            ? 'Contrôle des politiques d’ouverture de comptes et d’inscription au cabinet'
            : 'التحكم في سياسات فتح الحسابات والانضمام للمكتب'}
        </p>
      </div>

      <Panel>
        <PanelContent className="space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[var(--brand-text)] shrink-0" />
                <h4 className="text-sm font-bold text-[var(--ink)]">
                  {t.settings.allowRequestsLabel}
                </h4>
              </div>
              <p className="text-xs text-[var(--mute)] leading-relaxed">
                {isFR
                  ? 'Lorsque cette option est activée, un lien « Demander un compte » apparaît sur la page de connexion publique du cabinet, permettant aux candidats d’envoyer une demande au gérant pour validation.'
                  : 'عند تفعيل هذا الخيار، سيظهر رابط «طلب حساب» في صفحة تسجيل الدخول العامة للمكتب، مما يتيح للراغبين في الانضمام إرسال طلب للمسير لمراجعته والمصادقة عليه.'}
              </p>
            </div>

            <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-1">
              <input
                type="checkbox"
                aria-label={t.settings.allowRequestsLabel}
                checked={allowRequests}
                disabled={isSaving}
                onChange={(e) => handleToggle(e.target.checked)}
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-[var(--line)] peer-focus-visible:ring-2 peer-focus-visible:ring-[var(--brand-text)] rounded-full peer peer-checked:after:translate-x-full rtl:peer-checked:after:-translate-x-full peer-checked:after:border-[var(--surface)] after:content-[''] after:absolute after:top-[2px] after:start-[2px] after:bg-[var(--surface)] after:border-[var(--line)] after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[var(--brand)]" />
            </label>
          </div>

          <div className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg flex items-start gap-2.5 text-xs text-[var(--mute)]">
            <Info className="w-4 h-4 text-[var(--brand-text)] shrink-0 mt-0.5" />
            <p className="leading-relaxed">
              {isFR
                ? 'Désactivé par défaut. Même activé, aucun accès direct n’est accordé : toutes les demandes restent en attente et exigent une validation manuelle avec attribution du rôle par le gérant.'
                : 'الوضع الافتراضي معطل. حتى عند التفعيل، لا يمكن لأي شخص الدخول مباشرة؛ حيث تنشأ جميع الطلبات بحالة معلقة وتتطلب موافقة يدوية وتحديد الرتبة من قِبل مسير المكتب.'}
            </p>
          </div>
        </PanelContent>
      </Panel>
    </div>
  );
};
