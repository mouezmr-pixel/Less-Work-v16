import React, { useState, useEffect, useCallback } from 'react';
import { Check, X, UserCheck } from '@phosphor-icons/react';
import { AccessRequest, UserRole } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { CardSkeleton } from '../ui/Skeleton.tsx';
import { DateText, PhoneText } from '../ui/Format.tsx';
import { useToast } from '../ui/Toast.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface AccessRequestsTabProps {
  onApproved?: () => void;
}

export const AccessRequestsTab: React.FC<AccessRequestsTabProps> = ({ onApproved }) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const roleLabels: Record<string, string> = {
    manager: t.roles.manager,
    architect: t.roles.architect,
    workshop_lead: t.roles.workshop_lead,
    finance: t.roles.finance,
    viewer: t.roles.viewer,
  };
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  const [approvingReq, setApprovingReq] = useState<AccessRequest | null>(null);
  const [assignedRole, setAssignedRole] = useState<UserRole>('architect');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const loadRequests = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await api.getAccessRequests();
      setRequests(data);
    } catch {
      toast.error(isFR ? 'Échec du chargement des demandes d’accès' : 'فشل تحميل طلبات الانضمام');
    } finally {
      setIsLoading(false);
    }
  }, [toast, isFR]);

  useEffect(() => {
    loadRequests();
  }, [loadRequests]);

  const handleOpenApprove = (req: AccessRequest) => {
    setApprovingReq(req);
    setAssignedRole((req.requestedRole as UserRole) || 'architect');
    const clean = req.fullName.split(' ')[0]?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'user';
    setUsername(`${clean}.${Math.floor(100 + Math.random() * 900)}`);
    setPassword('');
    setFormError(null);
  };

  const handleApproveSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingReq) return;
    if (!username.trim()) {
      setFormError(isFR ? 'Le nom d’utilisateur est requis' : 'اسم المستخدم مطلوب');
      return;
    }
    if (password.length < 8) {
      setFormError(
        isFR
          ? 'Le mot de passe doit contenir au moins 8 caractères'
          : 'كلمة المرور يجب أن تتكون من 8 أحرف على الأقل'
      );
      return;
    }

    setFormError(null);
    setIsSubmitting(true);
    try {
      await api.approveAccessRequest(approvingReq.id, {
        assignedRole,
        username: username.trim(),
        password,
      });
      toast.success(
        isFR
          ? `Compte de ${approvingReq.fullName} approuvé avec succès`
          : `تم اعتماد حساب ${approvingReq.fullName} بنجاح`
      );
      setApprovingReq(null);
      loadRequests();
      onApproved?.();
    } catch (err: any) {
      setFormError(err.message || (isFR ? 'Échec de l’approbation' : 'فشل اعتماد الطلب'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleReject = async (id: string) => {
    try {
      await api.rejectAccessRequest(id);
      toast.success(isFR ? 'Demande rejetée' : 'تم رفض طلب الانضمام');
      loadRequests();
    } catch (err: any) {
      toast.error(err.message || (isFR ? 'Échec du rejet' : 'فشل رفض الطلب'));
    }
  };

  const renderStatus = (status: AccessRequest['status']) => {
    if (status === 'pending') return <Tag variant="warn">{isFR ? 'En attente' : 'معلق'}</Tag>;
    if (status === 'approved') {
      return (
        <Tag variant="ok" withCheck>
          {isFR ? 'Approuvée' : 'معتمد'}
        </Tag>
      );
    }
    return <Tag variant="bad">{isFR ? 'Rejetée' : 'مرفوض'}</Tag>;
  };

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="pb-3 border-b border-[var(--line)]">
        <h3 className="text-sm font-bold text-[var(--ink)]">{t.settings.requestsTitle}</h3>
        <p className="text-xs text-[var(--mute)] mt-0.5">
          {isFR
            ? 'Demandes soumises depuis la page de connexion en attente de validation du gérant'
            : 'الطلبات المقدمة عبر صفحة تسجيل الدخول بانتظار مصادقة مسير المكتب'}
        </p>
      </div>

      {isLoading ? (
        <CardSkeleton lines={4} />
      ) : requests.length === 0 ? (
        <EmptyState
          icon={<UserCheck className="w-6 h-6" />}
          title={isFR ? 'Aucune demande d’accès reçue' : 'لا توجد طلبات انضمام واردة حالياً'}
          description={
            isFR
              ? 'Les nouvelles demandes envoyées depuis l’écran de connexion apparaîtront ici lorsque l’option est activée.'
              : 'ستظهر هنا أي طلبات جديدة يتم إرسالها من صفحة الدخول عندما يكون خيار طلب الحساب مفعلاً.'
          }
        />
      ) : (
        <>
          {/* Mobile card view */}
          <div className="md:hidden space-y-3">
            {requests.map((r) => (
              <div
                key={r.id}
                className="p-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold text-[var(--ink)]">{r.fullName}</div>
                    <div className="text-xs text-[var(--mute)] mt-0.5">
                      <PhoneText value={r.phone} />
                    </div>
                  </div>
                  {renderStatus(r.status)}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Tag variant="info">{roleLabels[r.requestedRole] || r.requestedRole}</Tag>
                  <span className="text-xs text-[var(--mute)]">
                    <DateText value={r.createdAt} />
                  </span>
                </div>
                {r.note && (
                  <p className="text-xs text-[var(--mute)] bg-[var(--surface-subtle)] p-2.5 rounded-lg">
                    {r.note}
                  </p>
                )}
                {r.status === 'pending' && (
                  <div className="flex items-center gap-2 pt-2 border-t border-[var(--line)]">
                    <Button
                      size="sm"
                      variant="primary"
                      icon={<Check className="w-3.5 h-3.5" />}
                      onClick={() => handleOpenApprove(r)}
                    >
                      {t.settings.approveBtn}
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<X className="w-3.5 h-3.5" />}
                      onClick={() => handleReject(r.id)}
                      className="text-[var(--bad)]"
                    >
                      {t.settings.rejectBtn}
                    </Button>
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Desktop table */}
          <div className="hidden md:block">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>{isFR ? 'Nom complet' : 'الاسم الكامل'}</TableHead>
                  <TableHead>{t.common.phone}</TableHead>
                  <TableHead>{isFR ? 'Rôle demandé' : 'الرتبة المطلوبة'}</TableHead>
                  <TableHead>{t.common.notes}</TableHead>
                  <TableHead>{t.common.date}</TableHead>
                  <TableHead>{t.common.status}</TableHead>
                  <TableHead align="center">{t.common.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.map((r) => (
                  <TableRow key={r.id}>
                    <TableCell className="font-bold text-xs">{r.fullName}</TableCell>
                    <TableCell>
                      <PhoneText value={r.phone} />
                    </TableCell>
                    <TableCell>
                      <Tag variant="info">{roleLabels[r.requestedRole] || r.requestedRole}</Tag>
                    </TableCell>
                    <TableCell className="text-xs text-[var(--mute)] max-w-xs truncate">
                      {r.note || '—'}
                    </TableCell>
                    <TableCell className="text-xs">
                      <DateText value={r.createdAt} />
                    </TableCell>
                    <TableCell>{renderStatus(r.status)}</TableCell>
                    <TableCell align="center">
                      {r.status === 'pending' ? (
                        <div className="flex items-center justify-center gap-1.5">
                          <Button
                            size="sm"
                            variant="primary"
                            icon={<Check className="w-3.5 h-3.5" />}
                            onClick={() => handleOpenApprove(r)}
                          >
                            {t.settings.approveBtn}
                          </Button>
                          <Button
                            size="sm"
                            variant="secondary"
                            icon={<X className="w-3.5 h-3.5" />}
                            onClick={() => handleReject(r.id)}
                            className="text-[var(--bad)]"
                          >
                            {t.settings.rejectBtn}
                          </Button>
                        </div>
                      ) : (
                        <span className="text-[var(--mute)]">—</span>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}

      {/* Approve Dialog */}
      <Dialog
        isOpen={Boolean(approvingReq)}
        onClose={() => setApprovingReq(null)}
        title={
          approvingReq
            ? isFR
              ? `Approuver la demande : ${approvingReq.fullName}`
              : `اعتماد طلب حساب: ${approvingReq.fullName}`
            : isFR
            ? 'Approuver la demande'
            : 'اعتماد الطلب'
        }
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setApprovingReq(null)} disabled={isSubmitting}>
              {t.common.cancel}
            </Button>
            <Button
              type="submit"
              form="approve-request-form"
              variant="primary"
              loading={isSubmitting}
              icon={<UserCheck className="w-4 h-4" />}
            >
              {isFR ? 'Approuver et créer le compte' : 'اعتماد وإنشاء الحساب'}
            </Button>
          </>
        }
      >
        <form id="approve-request-form" onSubmit={handleApproveSubmit} className="space-y-4">
          {formError && (
            <div
              className="p-3 bg-[var(--bad-bg)] border border-[var(--bad-line)] rounded-lg text-xs text-[var(--bad)] font-semibold"
              role="alert"
            >
              {formError}
            </div>
          )}

          <Field
            label={isFR ? 'Rôle final attribué' : 'الرتبة النهائية المعتمدة'}
            htmlFor="req-role"
            required
          >
            <Select
              id="req-role"
              value={assignedRole}
              onChange={(e) => setAssignedRole(e.target.value as UserRole)}
            >
              {Object.entries(roleLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          </Field>

          <Field
            label={isFR ? 'Identifiant de connexion' : 'اسم المستخدم'}
            htmlFor="req-username"
            required
          >
            <Input
              id="req-username"
              required
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                setFormError(null);
              }}
              className="font-mono"
              dir="ltr"
            />
          </Field>

          <Field
            label={
              isFR ? 'Mot de passe initial (8 caractères min.)' : 'كلمة المرور الأولية (8 أحرف على الأقل)'
            }
            htmlFor="req-password"
            required
          >
            <Input
              id="req-password"
              type="password"
              required
              minLength={8}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                setFormError(null);
              }}
              placeholder="••••••••"
              className="font-mono"
              dir="ltr"
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
};
