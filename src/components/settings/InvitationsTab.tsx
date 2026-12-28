import React, { useState, useEffect, useCallback } from 'react';
import { UserPlus, Copy, ShareNetwork, Prohibit, Warning } from '@phosphor-icons/react';
import { Invitation, UserRole } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { DateText } from '../ui/Format.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

export const InvitationsTab: React.FC = () => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const roleLabels: Record<UserRole, string> = {
    manager: t.roles.managerFull,
    architect: t.roles.architect,
    workshop_lead: t.roles.workshopLeadFull,
    finance: t.roles.financeFull,
    viewer: t.roles.viewer,
    client: t.roles.client,
  };
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [role, setRole] = useState<UserRole>('architect');
  const [note, setNote] = useState('');
  const [expiresInDays, setExpiresInDays] = useState('7');
  const [confirmManager, setConfirmManager] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<{ url: string; role: string } | null>(null);

  const loadInvitations = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await api.getInvitations();
      setInvitations(data);
    } catch {
      toast.error(isFR ? 'Échec du chargement des invitations' : 'فشل تحميل قائمة الدعوات');
    } finally {
      setIsLoading(false);
    }
  }, [toast, isFR]);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (role === 'manager' && !confirmManager) {
      setFormError(
        isFR
          ? 'Veuillez confirmer l’attribution des privilèges complets de gérant'
          : 'يرجى تأكيد رغبتك في منح صلاحيات مسير كاملة'
      );
      return;
    }
    setIsCreating(true);
    try {
      const res = await api.createInvitation({
        role,
        note: note.trim() || undefined,
        expiresInDays: Number(expiresInDays) || 7,
        confirmManagerRole: confirmManager,
      });
      const fullUrl = `${window.location.origin}/${res.inviteUrl}`;
      setCreatedInvite({ url: fullUrl, role });
      setIsModalOpen(false);
      setNote('');
      setConfirmManager(false);
      loadInvitations();
      toast.success(isFR ? 'Lien d’invitation créé avec succès' : 'تم إنشاء رابط الدعوة بنجاح');
    } catch (err: any) {
      setFormError(err.message || (isFR ? 'Échec de création de l’invitation' : 'فشل إنشاء الدعوة'));
    } finally {
      setIsCreating(false);
    }
  };

  const handleRevoke = async (id: string) => {
    try {
      await api.revokeInvitation(id);
      toast.success(isFR ? 'Invitation révoquée' : 'تم إلغاء صلاحية الدعوة');
      loadInvitations();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec de la révocation' : 'فشل إلغاء الدعوة'));
    }
  };

  const renderStatus = (inv: Invitation) => {
    const isExpired = new Date(inv.expiresAt).getTime() < Date.now();
    if (inv.isUsed) return <Tag variant="neutral">{isFR ? 'Utilisée' : 'مستخدمة'}</Tag>;
    if (inv.isRevoked) return <Tag variant="bad">{isFR ? 'Révoquée' : 'ملغاة'}</Tag>;
    if (isExpired) return <Tag variant="warn">{isFR ? 'Expirée' : 'منتهية'}</Tag>;
    return (
      <Tag variant="ok" withCheck>
        {isFR ? 'Active' : 'نشطة'}
      </Tag>
    );
  };

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--line)]">
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">{t.settings.invitationsTitle}</h3>
          <p className="text-xs text-[var(--mute)] mt-0.5">
            {isFR
              ? 'Liens sécurisés à expiration automatique attribuant un rôle prédéfini'
              : 'روابط آمنة تنتهي تلقائياً وتمنح الرتبة المحددة مسبقاً'}
          </p>
        </div>
        <Button
          size="sm"
          variant="primary"
          icon={<UserPlus className="w-4 h-4" />}
          onClick={() => {
            setFormError(null);
            setIsModalOpen(true);
          }}
        >
          {t.settings.invitationsCreateBtn}
        </Button>
      </div>

      {isLoading ? (
        <CardSkeleton lines={4} />
      ) : invitations.length === 0 ? (
        <EmptyState
          icon={<UserPlus className="w-6 h-6" />}
          title={isFR ? 'Aucune invitation enregistrée' : 'لا توجد دعوات مسجلة حالياً'}
          description={
            isFR
              ? 'Créez un lien d’invitation sécurisé pour un architecte, conducteur de travaux ou client.'
              : 'أنشئ رابط دعوة آمن لدعوة مهندس معماري أو مسؤول ورشة أو زبون.'
          }
        />
      ) : (
        <>
          {/* Mobile card list */}
          <div className="md:hidden space-y-3">
            {invitations.map((inv) => {
              const isExpired = new Date(inv.expiresAt).getTime() < Date.now();
              const canRevoke = !inv.isUsed && !inv.isRevoked && !isExpired;
              return (
                <div
                  key={inv.id}
                  className="p-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Tag variant={inv.role === 'manager' ? 'neutral' : 'info'}>
                      {roleLabels[inv.role] || inv.role}
                    </Tag>
                    {renderStatus(inv)}
                  </div>
                  {inv.note && <p className="text-xs text-[var(--ink)]">{inv.note}</p>}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)]">
                    <span>
                      {isFR ? 'Expire le : ' : 'تنتهي: '}
                      <DateText value={inv.expiresAt} />
                    </span>
                    {canRevoke && (
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<Prohibit className="w-3.5 h-3.5" />}
                        onClick={() => handleRevoke(inv.id)}
                        className="text-[var(--bad)]"
                      >
                        {isFR ? 'Révoquer' : 'إلغاء'}
                      </Button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{isFR ? 'Rôle attribué' : 'الرتبة الممنوحة'}</TableHead>
                  <TableHead>{t.common.notes}</TableHead>
                  <TableHead>{isFR ? 'Date d’émission' : 'تاريخ الإنشاء'}</TableHead>
                  <TableHead>{isFR ? 'Expiration' : 'تاريخ الانتهاء'}</TableHead>
                  <TableHead>{t.common.status}</TableHead>
                  <TableHead align="center">{t.common.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {invitations.map((inv) => {
                  const isExpired = new Date(inv.expiresAt).getTime() < Date.now();
                  return (
                    <TableRow key={inv.id}>
                      <TableCell>
                        <Tag variant={inv.role === 'manager' ? 'neutral' : 'info'}>
                          {roleLabels[inv.role] || inv.role}
                        </Tag>
                      </TableCell>
                      <TableCell className="text-xs text-[var(--mute)] max-w-xs truncate">
                        {inv.note || '—'}
                      </TableCell>
                      <TableCell className="text-xs">
                        <DateText value={inv.createdAt} />
                      </TableCell>
                      <TableCell className="text-xs">
                        <DateText value={inv.expiresAt} />
                      </TableCell>
                      <TableCell>{renderStatus(inv)}</TableCell>
                      <TableCell align="center">
                        {!inv.isUsed && !inv.isRevoked && !isExpired ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<Prohibit className="w-3.5 h-3.5" />}
                            onClick={() => handleRevoke(inv.id)}
                            className="text-[var(--bad)]"
                          >
                            {isFR ? 'Révoquer' : 'إلغاء'}
                          </Button>
                        ) : (
                          <span className="text-[var(--mute)]">—</span>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {/* Create Modal */}
      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={isFR ? 'Créer un nouveau lien d’invitation' : 'إنشاء رابط دعوة انضمام جديد'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setIsModalOpen(false)} disabled={isCreating}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="create-invite-form" variant="primary" loading={isCreating}>
              {isFR ? 'Générer le lien' : 'توليد الرابط'}
            </Button>
          </>
        }
      >
        <form id="create-invite-form" onSubmit={handleCreate} className="space-y-4">
          {formError && (
            <div
              className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg text-xs text-[var(--bad)] font-semibold"
              role="alert"
            >
              {formError}
            </div>
          )}

          <Field label={isFR ? 'Rôle attribué' : 'الرتبة الممنوحة'} htmlFor="invite-role" required>
            <Select
              id="invite-role"
              value={role}
              onChange={(e) => {
                setRole(e.target.value as UserRole);
                setFormError(null);
              }}
            >
              {Object.entries(roleLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>

          {role === 'manager' && (
            <div className="p-3 bg-[var(--warn-bg)] border border-[var(--warn-line)] rounded-lg space-y-2">
              <div className="flex items-center gap-1.5 text-xs text-[var(--warn)] font-bold">
                <Warning className="w-4 h-4 shrink-0" weight="fill" />
                <span>
                  {isFR
                    ? 'Alerte sécurité : attribution d’un rôle Gérant complet'
                    : 'تنبيه أمني: منح رتبة مسير كاملة'}
                </span>
              </div>
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmManager}
                  onChange={(e) => {
                    setConfirmManager(e.target.checked);
                    setFormError(null);
                  }}
                  className="rounded accent-[var(--brand)]"
                />
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {isFR
                    ? 'Je confirme accorder tous les droits d’administration du cabinet'
                    : 'أؤكد منح كامل صلاحيات إدارة المكتب والنظام'}
                </span>
              </label>
            </div>
          )}

          <Field label={isFR ? 'Durée de validité' : 'مدة الصلاحية'} htmlFor="invite-expiry">
            <Select
              id="invite-expiry"
              value={expiresInDays}
              onChange={(e) => setExpiresInDays(e.target.value)}
            >
              <option value="1">{isFR ? '1 jour (24 heures)' : 'يوم واحد (24 ساعة)'}</option>
              <option value="7">
                {isFR ? '7 jours (1 semaine - par défaut)' : '7 أيام (أسبوع - افتراضي)'}
              </option>
              <option value="14">{isFR ? '14 jours (2 semaines)' : '14 يوماً (أسبوعان)'}</option>
              <option value="30">{isFR ? '30 jours (1 mois)' : '30 يوماً (شهر كامل)'}</option>
            </Select>
          </Field>

          <Field
            label={isFR ? 'Note pour le destinataire (optionnel)' : 'ملاحظة موجهة للشخص (اختياري)'}
            htmlFor="invite-note"
          >
            <Input
              id="invite-note"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={isFR ? 'Ex : Invitation Arch. Sara' : 'مثال: دعوة المهندسة سارة'}
            />
          </Field>
        </form>
      </Dialog>

      {/* Result Modal */}
      <Dialog
        isOpen={Boolean(createdInvite)}
        onClose={() => setCreatedInvite(null)}
        title={isFR ? 'Lien d’invitation créé' : 'تم إنشاء رابط الدعوة بنجاح'}
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreatedInvite(null)}>
              {t.common.close}
            </Button>
            {createdInvite && (
              <a
                href={`https://api.whatsapp.com/send?text=${encodeURIComponent(
                  isFR
                    ? `Bonjour, voici votre invitation officielle à rejoindre la plateforme du cabinet d’architecture :\n${createdInvite.url}`
                    : `السلام عليكم، إليكم رابط دعوتكم الرسمية للانضمام إلى منصة المكتب المعماري:\n${createdInvite.url}`
                )}`}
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
                if (!createdInvite) return;
                navigator.clipboard.writeText(createdInvite.url);
                toast.success(isFR ? 'Lien d’invitation copié' : 'تم نسخ رابط الدعوة بنجاح');
              }}
            >
              {isFR ? 'Copier le lien' : 'نسخ الرابط'}
            </Button>
          </>
        }
      >
        {createdInvite && (
          <div className="space-y-3 text-xs">
            <p className="text-[var(--mute)] leading-relaxed">
              {isFR ? (
                <>
                  Partagez ce lien sécurisé avec le bénéficiaire pour le rôle{' '}
                  <strong className="text-[var(--ink)]">
                    {roleLabels[createdInvite.role as UserRole]}
                  </strong>{' '}
                  :
                </>
              ) : (
                <>
                  شارك هذا الرابط الآمن مع الشخص المدعو برتبة{' '}
                  <strong className="text-[var(--ink)]">
                    {roleLabels[createdInvite.role as UserRole]}
                  </strong>
                  :
                </>
              )}
            </p>
            <div
              className="p-3 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg font-mono text-xs break-all select-all text-start"
              dir="ltr"
            >
              {createdInvite.url}
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
};
