import React, { useState } from 'react';
import {
  UserPlus,
  ShieldCheck,
  Key,
  SignOut,
  Copy,
  Prohibit,
  CheckCircle,
  PencilSimple,
  Trash,
  Warning,
} from '@phosphor-icons/react';
import { User, UserRole } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Field, Select } from '../ui/Field.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { DateText, PhoneText } from '../ui/Format.tsx';
import { useToast } from '../ui/Toast.tsx';
import { CreateUserModal } from './CreateUserModal.tsx';
import { EditUserModal } from './EditUserModal.tsx';
import { ActionMenu, ActionMenuItem } from '../ui/ActionMenu.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface UsersListTabProps {
  users: User[];
  currentUser: User | null;
  onRefreshUsers: () => void;
}

export const UsersListTab: React.FC<UsersListTabProps> = ({
  users,
  currentUser,
  onRefreshUsers,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const roleLabels: Record<UserRole, string> = {
    manager: t.roles.manager,
    architect: t.roles.architect,
    workshop_lead: t.roles.workshop_lead,
    finance: t.roles.finance,
    viewer: t.roles.viewer,
    client: t.roles.client,
  };
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editUser, setEditUser] = useState<User | null>(null);
  const [roleChangeUser, setRoleChangeUser] = useState<User | null>(null);
  const [deleteConfirmUser, setDeleteConfirmUser] = useState<User | null>(null);
  const [isDeletingUser, setIsDeletingUser] = useState(false);
  const [isUpdatingRole, setIsUpdatingRole] = useState(false);
  const [selectedRole, setSelectedRole] = useState<UserRole>('architect');
  const [resetLinkInfo, setResetLinkInfo] = useState<{ displayName: string; link: string } | null>(null);

  const handleDeleteUser = async () => {
    if (!deleteConfirmUser) return;
    setIsDeletingUser(true);
    try {
      await api.deleteUser(deleteConfirmUser.id);
      toast.success(
        isFR
          ? `Compte « ${deleteConfirmUser.displayName} » supprimé définitivement`
          : `تم حذف المستخدم «${deleteConfirmUser.displayName}» نهائياً`
      );
      setDeleteConfirmUser(null);
      onRefreshUsers();
    } catch (err: any) {
      toast.error(
        err.message ||
          (isFR
            ? 'Suppression impossible (historique d’activité existant). Veuillez désactiver le compte.'
            : 'فشل حذف المستخدم لوجود سجل عمليات. يرجى تعطيل الحساب بدلاً من ذلك.')
      );
    } finally {
      setIsDeletingUser(false);
    }
  };

  const handleUpdateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleChangeUser) return;
    setIsUpdatingRole(true);
    try {
      await api.updateUserRole(roleChangeUser.id, selectedRole);
      toast.success(
        isFR
          ? `Rôle de ${roleChangeUser.displayName} mis à jour : ${roleLabels[selectedRole]}`
          : `تم تغيير رتبة ${roleChangeUser.displayName} إلى ${roleLabels[selectedRole]}`
      );
      setRoleChangeUser(null);
      onRefreshUsers();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec de la mise à jour du rôle' : 'فشل تحديث الرتبة'));
    } finally {
      setIsUpdatingRole(false);
    }
  };

  const handleToggleStatus = async (user: User) => {
    try {
      await api.updateUserStatus(user.id, !user.isDisabled);
      toast.success(
        user.isDisabled
          ? isFR
            ? 'Compte réactivé avec succès'
            : 'تم تفعيل الحساب بنجاح'
          : isFR
          ? 'Compte désactivé et sessions révoquées'
          : 'تم تعطيل الحساب وإنهاء جلساته'
      );
      onRefreshUsers();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec du changement de statut' : 'فشل تعديل حالة الحساب'));
    }
  };

  const handleRemoveSessions = async (user: User) => {
    try {
      await api.removeUserSessions(user.id);
      toast.success(
        isFR
          ? `Toutes les sessions actives de ${user.displayName} ont été fermées`
          : `تم إنهاء جميع الجلسات النشطة للمستخدم ${user.displayName}`
      );
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec de fermeture des sessions' : 'فشل إنهاء الجلسات'));
    }
  };

  const handleGenerateResetLink = async (user: User) => {
    try {
      const res = await api.generateResetLink(user.id);
      const fullUrl = `${window.location.origin}/${res.resetUrl}`;
      setResetLinkInfo({ displayName: user.displayName, link: fullUrl });
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec de génération du lien' : 'فشل توليد رابط إعادة التعيين')
      );
    }
  };

  const staffUsers = users.filter((u) => u.role !== 'client');

  const getMenuItems = (u: User): ActionMenuItem[] => {
    const isSelf = u.id === currentUser?.id;
    return [
      {
        label: isFR ? 'Modifier les informations' : 'تعديل البيانات',
        icon: <PencilSimple className="w-4 h-4 text-[var(--brand-text)]" />,
        onClick: () => setEditUser(u),
      },
      {
        label: isFR ? 'Changer le rôle' : 'تغيير الرتبة',
        icon: <ShieldCheck className="w-4 h-4 text-[var(--brand-text)]" />,
        onClick: () => {
          setRoleChangeUser(u);
          setSelectedRole(u.role);
        },
      },
      {
        label: isFR ? 'Lien de réinitialisation du mot de passe' : 'رابط إعادة تعيين كلمة المرور',
        icon: <Key className="w-4 h-4 text-[var(--warn)]" />,
        onClick: () => handleGenerateResetLink(u),
      },
      {
        label: isFR ? 'Fermer toutes les sessions' : 'إنهاء جميع الجلسات',
        icon: <SignOut className="w-4 h-4 text-[var(--mute)]" />,
        onClick: () => handleRemoveSessions(u),
      },
      {
        label: u.isDisabled
          ? isFR
            ? 'Réactiver le compte'
            : 'تفعيل الحساب'
          : isFR
          ? 'Désactiver le compte'
          : 'تعطيل الحساب',
        icon: u.isDisabled ? <CheckCircle className="w-4 h-4" /> : <Prohibit className="w-4 h-4" />,
        tone: u.isDisabled ? 'success' : 'danger',
        separatorBefore: true,
        hidden: isSelf,
        onClick: () => handleToggleStatus(u),
      },
      {
        label: isFR ? 'Supprimer définitivement' : 'حذف المستخدم نهائياً',
        icon: <Trash className="w-4 h-4" />,
        tone: 'danger',
        separatorBefore: true,
        hidden: isSelf,
        onClick: () => setDeleteConfirmUser(u),
      },
    ];
  };

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">{t.settings.usersTitle}</h3>
          <p className="text-xs text-[var(--mute)] mt-0.5">
            {isFR
              ? 'Gestion des rôles, désactivation des comptes et révocation des sessions actives'
              : 'إدارة الرتب، تعطيل الحسابات، وإنهاء الجلسات النشطة'}
          </p>
        </div>
        <Button
          size="sm"
          variant="primary"
          icon={<UserPlus className="w-4 h-4" />}
          onClick={() => setIsCreateModalOpen(true)}
        >
          {t.settings.usersAddBtn}
        </Button>
      </div>

      {staffUsers.length === 0 ? (
        <EmptyState
          icon={<UserPlus className="w-6 h-6" />}
          title={isFR ? 'Aucun compte collaborateur' : 'لا توجد حسابات موظفين'}
          description={
            isFR
              ? 'Ajoutez des membres de l’équipe ou envoyez des liens d’invitation.'
              : 'أضف أعضاء الفريق أو أرسل روابط دعوة لتمكينهم من العمل على الملفات.'
          }
          action={
            <Button
              size="sm"
              variant="primary"
              icon={<UserPlus className="w-4 h-4" />}
              onClick={() => setIsCreateModalOpen(true)}
            >
              {isFR ? 'Ajouter le premier collaborateur' : 'إضافة أول موظف'}
            </Button>
          }
        />
      ) : (
        <>
          {/* Mobile card view */}
          <div className="md:hidden space-y-3">
            {staffUsers.map((u) => (
              <div
                key={u.id}
                className={`p-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] space-y-3 ${
                  u.isDisabled ? 'opacity-65' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="text-sm font-bold text-[var(--ink)] truncate">{u.displayName}</div>
                    <div className="text-xs font-mono text-[var(--mute)]" dir="ltr">
                      <bdi dir="ltr">{u.username}</bdi>
                    </div>
                  </div>
                  <ActionMenu
                    triggerLabel={
                      isFR ? `Actions ${u.displayName}` : `إجراءات المستخدم ${u.displayName}`
                    }
                    items={getMenuItems(u)}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Tag variant={u.role === 'manager' ? 'neutral' : 'info'}>
                    {roleLabels[u.role] || u.role}
                  </Tag>
                  {u.isDisabled ? (
                    <Tag variant="bad">{isFR ? 'Désactivé' : 'معطل'}</Tag>
                  ) : (
                    <Tag variant="ok" withCheck>
                      {isFR ? 'Actif' : 'نشط'}
                    </Tag>
                  )}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--line)] text-xs text-[var(--mute)]">
                  <span>
                    {u.phone ? <PhoneText value={u.phone} /> : isFR ? 'Sans téléphone' : 'بدون هاتف'}
                  </span>
                  <span>
                    {u.lastLoginAt ? (
                      <>
                        {isFR ? 'Dernière connexion : ' : 'آخر دخول: '}
                        <DateText value={u.lastLoginAt} />
                      </>
                    ) : isFR ? (
                      'Jamais connecté'
                    ) : (
                      'لم يسجل دخول'
                    )}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop table view */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{isFR ? 'Collaborateur' : 'المستخدم'}</TableHead>
                  <TableHead>{isFR ? 'Rôle' : 'الرتبة'}</TableHead>
                  <TableHead>{t.common.status}</TableHead>
                  <TableHead>{t.common.phone}</TableHead>
                  <TableHead>{isFR ? 'Dernière connexion' : 'آخر دخول'}</TableHead>
                  <TableHead align="center">{t.common.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {staffUsers.map((u) => (
                  <TableRow
                    key={u.id}
                    className={u.isDisabled ? 'opacity-65 bg-[var(--surface-subtle)]' : ''}
                  >
                    <TableCell>
                      <div className="space-y-0.5">
                        <span className="font-bold text-xs text-[var(--ink)] block">
                          {u.displayName}
                        </span>
                        <span className="text-xs font-mono text-[var(--mute)] block">
                          <bdi dir="ltr">{u.username}</bdi>
                        </span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Tag variant={u.role === 'manager' ? 'neutral' : 'info'}>
                        {roleLabels[u.role] || u.role}
                      </Tag>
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
                    <TableCell>
                      {u.phone ? <PhoneText value={u.phone} /> : <span className="text-[var(--mute)]">—</span>}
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
                    <TableCell align="center" className="whitespace-nowrap min-w-[64px]">
                      <ActionMenu
                        triggerLabel={
                          isFR ? `Actions ${u.displayName}` : `إجراءات المستخدم ${u.displayName}`
                        }
                        items={getMenuItems(u)}
                      />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {/* Role change dialog */}
      <Dialog
        isOpen={Boolean(roleChangeUser)}
        onClose={() => setRoleChangeUser(null)}
        title={
          roleChangeUser
            ? isFR
              ? `Changer le rôle : ${roleChangeUser.displayName}`
              : `تغيير رتبة: ${roleChangeUser.displayName}`
            : isFR
            ? 'Changer le rôle'
            : 'تغيير الرتبة'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setRoleChangeUser(null)} disabled={isUpdatingRole}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="role-change-form" variant="primary" loading={isUpdatingRole}>
              {t.common.saveChanges}
            </Button>
          </>
        }
      >
        <form id="role-change-form" onSubmit={handleUpdateRole} className="space-y-4">
          <Field
            label={isFR ? 'Sélectionner le nouveau rôle' : 'اختر الرتبة الجديدة'}
            htmlFor="user-role-select"
            required
          >
            <Select
              id="user-role-select"
              value={selectedRole}
              onChange={(e) => setSelectedRole(e.target.value as UserRole)}
            >
              {Object.entries(roleLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>
        </form>
      </Dialog>

      {/* Reset password link dialog */}
      <Dialog
        isOpen={Boolean(resetLinkInfo)}
        onClose={() => setResetLinkInfo(null)}
        title={
          isFR
            ? 'Lien unique de réinitialisation du mot de passe'
            : 'رابط إعادة تعيين كلمة المرور أحادي الاستخدام'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setResetLinkInfo(null)}>
              {t.common.close}
            </Button>
            <Button
              variant="primary"
              icon={<Copy className="w-4 h-4" />}
              onClick={() => {
                if (!resetLinkInfo) return;
                navigator.clipboard.writeText(resetLinkInfo.link);
                toast.success(isFR ? 'Lien copié' : 'تم نسخ الرابط');
              }}
            >
              {isFR ? 'Copier le lien' : 'نسخ الرابط'}
            </Button>
          </>
        }
      >
        {resetLinkInfo && (
          <div className="space-y-3 text-xs">
            <p className="text-[var(--mute)] leading-relaxed">
              {isFR ? (
                <>
                  Lien sécurisé valable <span className="font-mono font-bold text-[var(--ink)]">24</span> h pour{' '}
                  <strong className="text-[var(--ink)]">{resetLinkInfo.displayName}</strong> :
                </>
              ) : (
                <>
                  رابط آمن صالح لمدة <span className="font-mono font-bold text-[var(--ink)]">24</span> ساعة للمستخدم{' '}
                  <strong className="text-[var(--ink)]">{resetLinkInfo.displayName}</strong>:
                </>
              )}
            </p>
            <div
              className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg font-mono text-xs break-all select-all text-start"
              dir="ltr"
            >
              {resetLinkInfo.link}
            </div>
          </div>
        )}
      </Dialog>

      <CreateUserModal
        isOpen={isCreateModalOpen}
        onClose={() => setIsCreateModalOpen(false)}
        onUserCreated={onRefreshUsers}
        roleLabels={roleLabels}
      />

      <EditUserModal
        isOpen={Boolean(editUser)}
        onClose={() => setEditUser(null)}
        user={editUser}
        onSaved={onRefreshUsers}
      />

      <Dialog
        isOpen={Boolean(deleteConfirmUser)}
        onClose={() => setDeleteConfirmUser(null)}
        title={
          deleteConfirmUser
            ? isFR
              ? `Supprimer définitivement : ${deleteConfirmUser.displayName}`
              : `حذف المستخدم نهائياً: ${deleteConfirmUser.displayName}`
            : isFR
            ? 'Supprimer le compte'
            : 'حذف المستخدم'
        }
        size="sm"
        footer={
          <>
            <Button
              variant="secondary"
              onClick={() => setDeleteConfirmUser(null)}
              disabled={isDeletingUser}
            >
              {t.common.cancel}
            </Button>
            <Button variant="danger" onClick={handleDeleteUser} loading={isDeletingUser}>
              {t.common.confirm}
            </Button>
          </>
        }
      >
        <div className="p-3.5 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg flex items-start gap-2.5 text-xs text-[var(--bad)] leading-relaxed">
          <Warning className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
          <span>
            {isFR
              ? 'Voulez-vous supprimer ce compte définitivement ? S’il possède déjà une activité (journal d’audit, tâches, dossiers), la suppression sera refusée pour préserver la traçabilité ; vous pourrez alors le désactiver.'
              : 'هل أنت متأكد من حذف هذا الحساب نهائياً؟ إذا كان لديه أي نشاط سابق (سجل رقابة، مهام، ملفات)، سيرفض النظام الحذف لحماية التدقيق ويتيح لك تعطيله بدلاً من ذلك.'}
          </span>
        </div>
      </Dialog>
    </div>
  );
};
