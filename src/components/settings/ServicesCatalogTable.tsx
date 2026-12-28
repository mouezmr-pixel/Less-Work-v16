import React, { useState } from 'react';
import {
  Plus,
  PencilSimple,
  Power,
  ArrowUp,
  ArrowDown,
  Trash,
  Wrench,
} from '@phosphor-icons/react';
import { Service } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { ActionMenu, ActionMenuItem } from '../ui/ActionMenu.tsx';
import { useToast } from '../ui/Toast.tsx';
import {
  formatServicePriceDisplay,
  getPricingMethodLabel,
} from '../../utils/services.ts';
import { getLocalizedServiceDescription, getLocalizedServiceName } from '../../i18n/ar.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ServicesCatalogTableProps {
  services: Service[];
  isManager: boolean;
  onOpenCreate: () => void;
  onOpenEdit: (service: Service) => void;
  onRefresh: () => void;
}

export const ServicesCatalogTable: React.FC<ServicesCatalogTableProps> = ({
  services,
  isManager,
  onOpenCreate,
  onOpenEdit,
  onRefresh,
}) => {
  const toast = useToast();
  const { lang, dir, t } = useLanguage();
  const isFR = lang === 'fr';
  const [serviceToDelete, setServiceToDelete] = useState<Service | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const handleToggleActive = async (s: Service) => {
    try {
      const updated = await api.updateService(s.id, { active: !s.active });
      toast.success(
        updated.active
          ? isFR
            ? 'Prestation activée'
            : 'تم تفعيل الخدمة'
          : isFR
          ? 'Prestation désactivée'
          : 'تم تعطيل الخدمة'
      );
      onRefresh();
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec de la mise à jour du statut' : 'فشل تحديث حالة الخدمة')
      );
    }
  };

  const handleMove = async (index: number, direction: 'up' | 'down') => {
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= services.length) return;

    const newServices = [...services];
    const [moved] = newServices.splice(index, 1);
    newServices.splice(targetIndex, 0, moved);

    try {
      const ids = newServices.map((s) => s.id);
      await api.reorderServices(ids);
      onRefresh();
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec du réordonnancement' : 'فشل إعادة ترتيب الخدمات')
      );
    }
  };

  const handleConfirmDelete = async () => {
    if (!serviceToDelete) return;
    setIsDeleting(true);
    try {
      const res = await api.deleteService(serviceToDelete.id);
      if (res.action === 'archived') {
        toast.info(
          res.message ||
            (isFR
              ? 'Prestation utilisée dans d’anciens dossiers ; archivée pour préserver l’historique.'
              : 'الخدمة مستخدمة في ملفات سابقة؛ تمت أرشفتها لحفظ السجلات.')
        );
      } else {
        toast.success(
          res.message ||
            (isFR ? 'Prestation supprimée définitivement du catalogue' : 'تم حذف الخدمة نهائياً من الكتالوج')
        );
      }
      setServiceToDelete(null);
      onRefresh();
    } catch (err: any) {
      toast.error(
        err.message || (isFR ? 'Échec de la suppression' : 'فشلت عملية حذف الخدمة')
      );
    } finally {
      setIsDeleting(false);
    }
  };

  const getMenuItems = (s: Service, idx: number): ActionMenuItem[] => {
    const isFirst = idx === 0;
    const isLast = idx === services.length - 1;
    return [
      {
        label: isFR ? 'Modifier la prestation' : 'تعديل بيانات الخدمة',
        icon: <PencilSimple className="w-4 h-4" />,
        onClick: () => onOpenEdit(s),
      },
      {
        label: s.active
          ? isFR
            ? 'Désactiver la prestation'
            : 'تعطيل الخدمة'
          : isFR
          ? 'Activer la prestation'
          : 'تفعيل الخدمة',
        icon: <Power className="w-4 h-4" />,
        onClick: () => handleToggleActive(s),
      },
      {
        label: isFR ? 'Monter' : 'نقل لأعلى',
        icon: <ArrowUp className="w-4 h-4" />,
        onClick: () => handleMove(idx, 'up'),
        hidden: isFirst,
        separatorBefore: true,
      },
      {
        label: isFR ? 'Descendre' : 'نقل لأسفل',
        icon: <ArrowDown className="w-4 h-4" />,
        onClick: () => handleMove(idx, 'down'),
        hidden: isLast,
      },
      {
        label: isFR ? 'Supprimer la prestation' : 'حذف الخدمة',
        icon: <Trash className="w-4 h-4" />,
        tone: 'danger',
        separatorBefore: true,
        onClick: () => setServiceToDelete(s),
      },
    ];
  };

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">{t.settings.catalogTitle}</h3>
          <p className="text-xs text-[var(--mute)] mt-0.5">
            {isFR
              ? 'Prestations du cabinet d’études et du chantier avec barèmes et mode de calcul des honoraires'
              : 'الخدمات المعمارية وخدمات الورشة مع القيم المقترحة وطريقة احتساب الأتعاب'}
          </p>
        </div>

        {isManager && (
          <Button
            size="sm"
            variant="primary"
            icon={<Plus className="w-4 h-4" />}
            onClick={onOpenCreate}
            className="self-start sm:self-auto"
          >
            {t.settings.catalogAddBtn}
          </Button>
        )}
      </div>

      {services.length === 0 ? (
        <EmptyState
          icon={<Wrench className="w-6 h-6" />}
          title={isFR ? 'Aucune prestation dans le catalogue' : 'لا توجد خدمات في الكتالوج حالياً'}
          description={
            isFR
              ? 'Ajoutez les prestations d’études et de chantier pour accélérer l’établissement des devis.'
              : 'أضف خدمات مكتب الدراسات وورشة الإنجاز لتسريع إعداد المقايسات في الملفات الجديدة.'
          }
          action={
            isManager ? (
              <Button size="sm" variant="primary" icon={<Plus className="w-4 h-4" />} onClick={onOpenCreate}>
                {isFR ? 'Ajouter la première prestation' : 'إضافة أول خدمة'}
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Mobile card view */}
          <div className="md:hidden space-y-3">
            {services.map((s, idx) => {
              const displayName = getLocalizedServiceName(s, lang);
              const displayDesc = getLocalizedServiceDescription(s, lang);
              return (
                <div
                  key={s.id}
                  className={`p-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] space-y-2.5 ${
                    !s.active ? 'opacity-65' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-[var(--ink)]">{displayName}</span>
                        {s.archivedAt && (
                          <Tag variant="warn">{isFR ? 'Archivée' : 'مؤرشفة'}</Tag>
                        )}
                      </div>
                      {displayDesc && (
                        <p className="text-xs text-[var(--mute)] line-clamp-2">{displayDesc}</p>
                      )}
                      {((s.defaultTasks?.length || 0) > 0 || (s.defaultQualityChecklist?.length || 0) > 0) && (
                        <span className="text-xs text-[var(--brand-text)] font-medium block font-mono tabular-nums">
                          {isFR
                            ? `${s.defaultTasks?.length || 0} tâches · ${s.defaultQualityChecklist?.length || 0} pts contrôle`
                            : `${s.defaultTasks?.length || 0} مهام · ${s.defaultQualityChecklist?.length || 0} بنود جودة`}
                        </span>
                      )}
                    </div>
                    {isManager && (
                      <ActionMenu
                        items={getMenuItems(s, idx)}
                        triggerLabel={isFR ? `Actions ${displayName}` : `إجراءات ${displayName}`}
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Tag variant={s.kind === 'office' ? 'info' : 'warn'}>
                      {s.kind === 'office' ? t.tracks.office : t.tracks.workshop}
                    </Tag>
                    <Tag variant={s.active ? 'ok' : 'neutral'}>
                      {s.active ? (isFR ? 'Active' : 'نشطة') : isFR ? 'Inactive' : 'معطلة'}
                    </Tag>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-2 border-t border-[var(--line)] text-xs">
                    <span className="text-[var(--mute)]">
                      {getPricingMethodLabel(s.pricingMethod, lang)}
                    </span>
                    <span className="font-mono font-bold text-[var(--ink)]">
                      {formatServicePriceDisplay(s, lang)}
                    </span>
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
                  <TableHead>{t.settings.catalogServiceName}</TableHead>
                  <TableHead>{t.settings.catalogKind}</TableHead>
                  <TableHead>{t.settings.catalogPricing}</TableHead>
                  <TableHead>{t.settings.catalogRate}</TableHead>
                  <TableHead>{t.settings.catalogStatus}</TableHead>
                  <TableHead align="center">{t.common.actions}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {services.map((s, idx) => {
                  const displayName = getLocalizedServiceName(s, lang);
                  const displayDesc = getLocalizedServiceDescription(s, lang);
                  return (
                    <TableRow
                      key={s.id}
                      className={!s.active ? 'opacity-65 bg-[var(--surface-subtle)]' : ''}
                    >
                      <TableCell className="font-bold">
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-2">
                            <span>{displayName}</span>
                            {s.archivedAt && (
                              <Tag variant="warn">{isFR ? 'Archivée' : 'مؤرشفة'}</Tag>
                            )}
                          </div>
                          {displayDesc && (
                            <span className="text-xs font-normal text-[var(--mute)] block max-w-xs truncate">
                              {displayDesc}
                            </span>
                          )}
                          {((s.defaultTasks?.length || 0) > 0 || (s.defaultQualityChecklist?.length || 0) > 0) && (
                            <span className="text-xs font-medium text-[var(--brand-text)] block font-mono tabular-nums">
                              {isFR
                                ? `Modèle : ${s.defaultTasks?.length || 0} tâches · ${s.defaultQualityChecklist?.length || 0} contrôle`
                                : `قالب: ${s.defaultTasks?.length || 0} مهام · ${s.defaultQualityChecklist?.length || 0} جودة`}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <Tag variant={s.kind === 'office' ? 'info' : 'warn'}>
                          {s.kind === 'office' ? t.tracks.office : t.tracks.workshop}
                        </Tag>
                      </TableCell>
                      <TableCell className="text-[var(--mute)]">
                        {getPricingMethodLabel(s.pricingMethod, lang)}
                      </TableCell>
                      <TableCell className="font-mono font-bold">
                        {formatServicePriceDisplay(s, lang)}
                      </TableCell>
                      <TableCell>
                        <Tag variant={s.active ? 'ok' : 'neutral'}>
                          {s.active ? (isFR ? 'Active' : 'نشطة') : isFR ? 'Inactive' : 'معطلة'}
                        </Tag>
                      </TableCell>
                      <TableCell align="center">
                        {isManager ? (
                          <ActionMenu
                            items={getMenuItems(s, idx)}
                            triggerLabel={isFR ? `Actions ${displayName}` : `إجراءات ${displayName}`}
                          />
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

      <ConfirmDialog
        isOpen={Boolean(serviceToDelete)}
        onClose={() => setServiceToDelete(null)}
        title={isFR ? 'Confirmer la suppression de la prestation' : 'تأكيد حذف الخدمة'}
        message={
          serviceToDelete
            ? isFR
              ? `Supprimer la prestation « ${getLocalizedServiceName(serviceToDelete, lang)} » ? Si elle est utilisée dans des dossiers existants, elle sera archivée pour préserver l’historique ; sinon elle sera supprimée définitivement.`
              : `هل أنت متأكد من حذف خدمة «${serviceToDelete.name}»؟ إذا كانت الخدمة مستخدمة في أي ملفات سابقة سيتم أرشفتها تلقائياً لحفظ السجلات، وإلا فستُحذف نهائياً.`
            : ''
        }
        confirmText={isFR ? 'Supprimer / Archiver' : 'تأكيد الحذف / الأرشفة'}
        cancelText={t.common.cancel}
        variant="danger"
        loading={isDeleting}
        onConfirm={handleConfirmDelete}
      />
    </div>
  );
};
