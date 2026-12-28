import React, { useState } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { UserRole } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Button } from '../ui/Button.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface CreateUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  onUserCreated: () => void;
  roleLabels: Record<UserRole, string>;
}

export const CreateUserModal: React.FC<CreateUserModalProps> = ({
  isOpen,
  onClose,
  onUserCreated,
  roleLabels,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('architect');
  const [newPhone, setNewPhone] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!newUsername.trim() || !newDisplayName.trim()) {
      setError(
        isFR
          ? 'Le nom d’utilisateur et le nom complet sont requis'
          : 'اسم المستخدم والاسم الكامل مطلوبان'
      );
      return;
    }
    if (newPassword.length < 8) {
      setError(
        isFR
          ? 'Le mot de passe doit contenir au moins 8 caractères'
          : 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل'
      );
      return;
    }
    setIsCreating(true);
    try {
      await api.createUser({
        username: newUsername.trim(),
        displayName: newDisplayName.trim(),
        role: newRole,
        phone: newPhone.trim() || undefined,
        password: newPassword,
      });
      toast.success(isFR ? 'Compte créé avec succès' : 'تم إنشاء حساب المستخدم بنجاح');
      onClose();
      setNewUsername('');
      setNewDisplayName('');
      setNewPhone('');
      setNewPassword('');
      onUserCreated();
    } catch (err: any) {
      setError(err.message || (isFR ? 'Échec de la création du compte' : 'فشل إنشاء المستخدم'));
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={isFR ? 'Ajouter un nouvel utilisateur' : 'إضافة مستخدم جديد للنظام'}
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={isCreating}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="create-user-form" variant="primary" loading={isCreating}>
            {isFR ? 'Créer le compte' : 'إنشاء الحساب'}
          </Button>
        </>
      }
    >
      <form id="create-user-form" onSubmit={handleSubmit} className="space-y-3.5 text-start" dir={dir}>
        {error && (
          <div
            className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg flex items-start gap-2 text-xs text-[var(--bad)] font-semibold"
            role="alert"
          >
            <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
            <span>{error}</span>
          </div>
        )}

        <Field
          label={isFR ? 'Identifiant de connexion' : 'اسم المستخدم'}
          htmlFor="new-user-username"
          required
        >
          <Input
            id="new-user-username"
            required
            value={newUsername}
            onChange={(e) => setNewUsername(e.target.value)}
            placeholder="ahmed.arch"
            className="font-mono"
            dir="ltr"
          />
        </Field>

        <Field label={isFR ? 'Nom complet' : 'الاسم الكامل'} htmlFor="new-user-name" required>
          <Input
            id="new-user-name"
            required
            value={newDisplayName}
            onChange={(e) => setNewDisplayName(e.target.value)}
            placeholder={isFR ? 'Arch. Ahmed Kaci' : 'م. أحمد قاسي'}
          />
        </Field>

        <Field label={isFR ? 'Rôle' : 'الرتبة'} htmlFor="new-user-role">
          <Select
            id="new-user-role"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as UserRole)}
          >
            {Object.entries(roleLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>

        <Field
          label={isFR ? 'Téléphone (optionnel)' : 'الهاتف (اختياري)'}
          htmlFor="new-user-phone"
        >
          <Input
            id="new-user-phone"
            value={newPhone}
            onChange={(e) => setNewPhone(e.target.value)}
            placeholder="0550 12 34 56"
            className="font-mono"
            dir="ltr"
          />
        </Field>

        <Field
          label={isFR ? 'Mot de passe (8 caractères min.)' : 'كلمة المرور (8 أحرف على الأقل)'}
          htmlFor="new-user-password"
          required
        >
          <Input
            id="new-user-password"
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="••••••••"
            className="font-mono"
            dir="ltr"
          />
        </Field>
      </form>
    </Dialog>
  );
};
