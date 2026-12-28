import React, { useState, useEffect } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { User } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { Button } from '../ui/Button.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface EditUserModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  onSaved: () => void;
}

export const EditUserModal: React.FC<EditUserModalProps> = ({
  isOpen,
  onClose,
  user,
  onSaved,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [phone, setPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (user) {
      setDisplayName(user.displayName);
      setUsername(user.username);
      setPhone(user.phone || '');
    } else {
      setDisplayName('');
      setUsername('');
      setPhone('');
    }
    setError(null);
  }, [user, isOpen]);

  if (!isOpen || !user) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      setError(isFR ? 'Le nom complet est requis' : 'الاسم الكامل مطلوب');
      return;
    }
    if (!username.trim()) {
      setError(isFR ? 'Le nom d’utilisateur est requis' : 'اسم المستخدم مطلوب');
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      await api.updateUser(user.id, {
        displayName: displayName.trim(),
        username: username.trim(),
        phone: phone.trim() || undefined,
      });
      toast.success(
        isFR ? 'Informations mises à jour avec succès' : 'تم تعديل بيانات المستخدم بنجاح'
      );
      onSaved();
      onClose();
    } catch (err: any) {
      setError(
        err.message || (isFR ? 'Échec de la mise à jour' : 'فشل تعديل بيانات المستخدم')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        isFR
          ? `Modifier l’utilisateur : ${user.displayName}`
          : `تعديل بيانات المستخدم: ${user.displayName}`
      }
      size="sm"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={isSubmitting}>
            {t.common.cancel}
          </Button>
          <Button type="submit" form="edit-user-form" variant="primary" loading={isSubmitting}>
            {t.common.saveChanges}
          </Button>
        </>
      }
    >
      <form id="edit-user-form" onSubmit={handleSubmit} className="space-y-3.5 text-start" dir={dir}>
        {error && (
          <div
            className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg flex items-start gap-2 text-[var(--bad)] text-xs font-semibold"
            role="alert"
          >
            <WarningCircle className="w-4 h-4 shrink-0 mt-0.5" weight="fill" />
            <span>{error}</span>
          </div>
        )}

        <Field label={isFR ? 'Nom complet' : 'الاسم الكامل'} htmlFor="edit-user-name" required>
          <Input
            id="edit-user-name"
            type="text"
            required
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="font-semibold"
          />
        </Field>

        <Field
          label={isFR ? 'Identifiant de connexion' : 'اسم المستخدم للدخول'}
          htmlFor="edit-user-username"
          required
        >
          <Input
            id="edit-user-username"
            type="text"
            required
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="font-mono font-semibold"
            dir="ltr"
          />
        </Field>

        <Field label={t.common.phone} htmlFor="edit-user-phone">
          <Input
            id="edit-user-phone"
            type="text"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="05 / 06 / 07..."
            className="font-mono"
            dir="ltr"
          />
        </Field>
      </form>
    </Dialog>
  );
};
