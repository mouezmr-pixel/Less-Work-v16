import React, { useState } from 'react';
import { Key, Copy, ShareNetwork, Users } from '@phosphor-icons/react';
import { User } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { DateText, PhoneText } from '../ui/Format.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ClientUsersListSectionProps {
  clientUsers: User[];
  onRefresh: () => void;
}

export const ClientUsersListSection: React.FC<ClientUsersListSectionProps> = ({
  clientUsers,
  onRefresh,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const [resetDialog, setResetDialog] = useState<{ displayName: string; link: string } | null>(null);

  const handleGenerateResetLink = async (u: User) => {
    try {
      const res = await api.generateResetLink(u.id);
      const fullUrl = `${window.location.origin}/${res.resetUrl}`;
      setResetDialog({ displayName: u.displayName, link: fullUrl });
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec de génération du lien' : 'فشل توليد رابط إعادة التعيين')
      );
    }
  };

  const handleToggleStatus = async (u: User) => {
    try {
      await api.updateUserStatus(u.id, !u.isDisabled);
      toast.success(
        u.isDisabled
          ? isFR
            ? 'Compte client réactivé avec succès'
            : 'تم تفعيل حساب الزبون بنجاح'
          : isFR
          ? 'Compte client désactivé et sessions révoquées'
          : 'تم تعطيل حساب الزبون وإنهاء جلساته'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec du changement de statut' : 'فشل تعديل حالة الحساب'));
    }
  };

  const getWhatsAppResetUrl = (link: string) =>
    `https://wa.me/?text=${encodeURIComponent(
      isFR
        ? `Lien de réinitialisation du mot de passe pour votre compte :\n${link}`
        : `رابط إعادة تعيين كلمة المرور الخاصة بحسابك:\n${link}`
    )}`;

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="pb-3 border-b border-[var(--line)]">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-[var(--brand-text)]" />
          <h3 className="text-sm font-bold text-[var(--ink)]">
            {t.settings.clientAccountsTitle} (<span className="font-mono">{clientUsers.length}</span>)
          </h3>
        </div>
        <p className="text-xs text-[var(--mute)] mt-0.5">
          {isFR
            ? 'Liste des comptes clients activés pour accéder au portail authentifié'
            : 'قائمة حسابات الزبائن المفعلة للدخول إلى البوابة المعتمدة'}
        </p>
      </div>

      {clientUsers.length === 0 ? (
        <EmptyState
          icon={<Users className="w-6 h-6" />}
          title={isFR ? 'Aucun compte client activé' : 'لا توجد حسابات زبائن مفعلة حالياً'}
          description={
            isFR
              ? 'Vous pouvez envoyer une invitation de création de compte directement depuis la fiche du client.'
              : 'يمكن إرسال دعوة إنشاء حساب للزبون مباشرة من صفحة تفاصيل ملف الزبون.'
          }
        />
      ) : (
        <>
          {/* Mobile card view */}
          <div className="md:hidden space-y-3">
            {clientUsers.map((u) => (
              <div
                key={u.id}
                className={`p-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] space-y-3 ${
                  u.isDisabled ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-bold text-[var(--ink)] truncate">{u.displayName}</div>
                    <div className="text-xs font-mono text-[var(--mute)]">
                      <bdi dir="ltr">{u.username}</bdi>
                    </div>
                  </div>
                  {u.isDisabled ? (
                    <Tag variant="bad">{isFR ? 'Désactivé' : 'معطل'}</Tag>
                  ) : (
                    <Tag variant="ok" withCheck>
                      {isFR ? 'Actif' : 'نشط'}
                    </Tag>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mute)]">
                  <span>
                    {u.phone ? <PhoneText value={u.phone} /> : isFR ? 'Sans téléphone' : 'بدون هاتف'}
                  </span>
                  <span>
                    {isFR ? 'Dernière connexion : ' : 'آخر دخول: '}
                    {u.lastLoginAt ? (
                      <DateText value={u.lastLoginAt} />
                    ) : isFR ? (
                      'Jamais connecté'
                    ) : (
                      'لم يسجل دخول'
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[var(--line)]">
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Key className="w-3.5 h-3.5" />}
                    onClick={() => handleGenerateResetLink(u)}
                  >
                    {isFR ? 'Réinitialiser mot de passe' : 'إعادة كلمة المرور'}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => handleToggleStatus(u)}
                    className={u.isDisabled ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}
                  >
                    {u.isDisabled ? (isFR ? 'Activer' : 'تفعيل') : isFR ? 'Désactiver' : 'تعطيل'}
                  </Button>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table view */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{isFR ? 'Client / Compte' : 'الزبون / الحساب'}</TableHead>
                  <TableHead>{t.common.phone}</TableHead>
                  <TableHead>{t.common.status}</TableHead>
                  <TableHead>{isFR ? 'Date d’activation' : 'تاريخ التفعيل'}</TableHead>
                  <TableHead>{isFR ? 'Dernière connexion' : 'آخر دخول'}</TableHead>
                  <TableHead align="center">{t.common.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clientUsers.map((u) => (
                  <TableRow
                    key={u.id}
                    className={u.isDisabled ? 'opacity-65 bg-[var(--surface-subtle)]' : ''}
                  >
                    <TableCell>
                      <div className="space-y-0.5">
                        <span className="font-bold text-xs text-[var(--ink)] block">{u.displayName}</span>
                        <span className="text-xs font-mono text-[var(--mute)] block">
                          <bdi dir="ltr">{u.username}</bdi>
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      {u.phone ? <PhoneText value={u.phone} /> : <span className="text-[var(--mute)]">—</span>}
                    </TableCell>
                    <TableCell>
                      {u.isDisabled ? (
                        <Tag variant="bad">{isFR ? 'Désactivé' : 'معطل'}</Tag>
                      ) : (
                        <Tag variant="ok" withCheck>
                          {isFR ? 'Actif' : 'نشط'}
                        </Tag>
                      )}
                    </TableCell>
                    <TableCell className="text-xs text-[var(--mute)]">
                      <DateText value={u.createdAt} />
                    </TableCell>
                    <TableCell className="text-xs text-[var(--mute)]">
                      {u.lastLoginAt ? (
                        <DateText value={u.lastLoginAt} />
                      ) : isFR ? (
                        'Jamais connecté'
                      ) : (
                        'لم يسجل دخول'
                      )}
                    </TableCell>
                    <TableCell align="center">
                      <div className="flex items-center justify-center gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          icon={<Key className="w-3.5 h-3.5" />}
                          onClick={() => handleGenerateResetLink(u)}
                          title={
                            isFR
                              ? 'Lien de réinitialisation du mot de passe'
                              : 'رابط إعادة تعيين كلمة المرور'
                          }
                        >
                          {isFR ? 'Réinitialiser mot de passe' : 'إعادة كلمة المرور'}
                        </Button>
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleToggleStatus(u)}
                          className={u.isDisabled ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}
                        >
                          {u.isDisabled ? (isFR ? 'Activer' : 'تفعيل') : isFR ? 'Désactiver' : 'تعطيل'}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      <Dialog
        isOpen={Boolean(resetDialog)}
        onClose={() => setResetDialog(null)}
        title={
          resetDialog
            ? isFR
              ? `Lien de réinitialisation : ${resetDialog.displayName}`
              : `رابط إعادة تعيين كلمة المرور: ${resetDialog.displayName}`
            : isFR
            ? 'Réinitialisation'
            : 'إعادة تعيين'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetDialog(null)}>
              {t.common.close}
            </Button>
            {resetDialog && (
              <a
                href={getWhatsAppResetUrl(resetDialog.link)}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] hover:bg-[var(--surface-subtle)] text-xs font-semibold text-[var(--ink)] inline-flex items-center gap-1.5 transition-colors"
              >
                <ShareNetwork className="w-3.5 h-3.5 text-[var(--ok)]" />
                <span>WhatsApp</span>
              </a>
            )}
            <Button
              variant="primary"
              icon={<Copy className="w-3.5 h-3.5" />}
              onClick={() => {
                if (!resetDialog) return;
                navigator.clipboard.writeText(resetDialog.link);
                toast.success(isFR ? 'Lien copié' : 'تم نسخ الرابط');
              }}
            >
              {isFR ? 'Copier le lien' : 'نسخ الرابط'}
            </Button>
          </>
        }
      >
        {resetDialog && (
          <div className="space-y-3 text-start">
            <p className="text-xs text-[var(--mute)] leading-relaxed">
              {isFR ? (
                <>
                  Lien sécurisé à usage unique valable{' '}
                  <span className="font-mono font-bold text-[var(--ink)]">24</span> h. Les sessions précédentes ont été fermées.
                </>
              ) : (
                <>
                  تم توليد رابط آمن لمرة واحدة صالح لمدة{' '}
                  <span className="font-mono font-bold text-[var(--ink)]">24</span> ساعة. تم إنهاء كافة الجلسات السابقة.
                </>
              )}
            </p>
            <div
              className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg font-mono text-xs break-all text-[var(--ink)] select-all text-start"
              dir="ltr"
            >
              {resetDialog.link}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
};
