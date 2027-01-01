import React, { useState, useEffect } from 'react';
import { Plus, ArrowLeft, FilePlus } from '@phosphor-icons/react';
import { FileItem, Addendum, User } from '../../types/index.ts';
import { Money, DateText } from '../ui/Format.tsx';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Button } from '../ui/Button.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Panel, PanelHeader, PanelTitle, PanelDescription, PanelContent } from '../ui/Panel.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Textarea } from '../ui/Field.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { computeOfficeFee, fixedGrossFee } from '../../utils/officeFee.ts';
import type { BalanceSummary } from '../../utils/money.ts';

interface FileAddendaSectionProps {
  file: FileItem;
  addenda: Addendum[];
  balance: BalanceSummary;
  currentUser: User | null;
  onRefresh: () => void;
  isOpenModal: boolean;
  onCloseModal: () => void;
  onOpenModal: () => void;
}

export const FileAddendaSection: React.FC<FileAddendaSectionProps> = ({
  file,
  addenda,
  balance,
  currentUser,
  onRefresh,
  isOpenModal,
  onCloseModal,
  onOpenModal,
}) => {
  const { lang, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const isViewer = currentUser?.role === 'viewer';
  const canSeeFees = currentUser?.role === 'manager' || currentUser?.role === 'finance';
  // A fixed-price file is amended by a new lump sum, not by a price per m²
  const isFixed = file.kind !== 'workshop' && file.pricingMode === 'fixed';
  const currentPrice = isFixed ? fixedGrossFee(file) : (file.price_per_m2 ?? 0);
  const [addendumNewArea, setAddendumNewArea] = useState(String(file.area_m2 ?? 0));
  const [addendumNewPrice, setAddendumNewPrice] = useState(String(currentPrice));
  const [addendumReason, setAddendumReason] = useState('');
  const [addendumReasonError, setAddendumReasonError] = useState('');
  const [isCreatingAddendum, setIsCreatingAddendum] = useState(false);

  useEffect(() => {
    setAddendumNewArea(String(file.area_m2 ?? 0));
    setAddendumNewPrice(String(currentPrice));
    setAddendumReason('');
    setAddendumReasonError('');
  }, [file.id, file.area_m2, currentPrice, isOpenModal]);

  // Same calculation as the server. Below what the client already paid, the difference becomes money to give back.
  const newArea = Number(addendumNewArea);
  const newPrice = Number(addendumNewPrice);
  const canPreview = file.kind !== 'workshop' && addendumNewArea !== '' && addendumNewPrice !== '' && newArea >= 0 && newPrice >= 0;
  const newFee = canPreview
    ? computeOfficeFee(file, isFixed ? { area_m2: newArea, fixedFee: newPrice } : { area_m2: newArea, price_per_m2: newPrice }).tax.amountTTC
    : null;
  const refundAfter = newFee === null ? 0 : Math.max(0, balance.totalPaid - newFee);

  const handleCreateAddendum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addendumReason.trim()) {
      setAddendumReasonError(
        isFr ? 'Veuillez préciser le motif de l’avenant' : 'يرجى توضيح سبب طلب الملحق التعديلي'
      );
      return;
    }
    setAddendumReasonError('');
    setIsCreatingAddendum(true);
    try {
      await api.createAddendum(file.id, {
        newArea: Number(addendumNewArea),
        ...(isFixed ? { newFixedFee: Number(addendumNewPrice) } : { newPricePerM2: Number(addendumNewPrice) }),
        reason: addendumReason.trim(),
      });
      toast.success(t.fileDetail.toastAddendumCreated);
      onCloseModal();
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de création de l’avenant' : 'فشل إنشاء الملحق'));
    } finally {
      setIsCreatingAddendum(false);
    }
  };

  const handleApproveAddendum = async (addendumId: string, status: 'approved' | 'rejected') => {
    try {
      await api.updateAddendum(file.id, addendumId, status);
      toast.success(t.fileDetail.toastAddendumUpdated);
      onRefresh();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de traitement de l’avenant' : 'فشلت معالجة الملحق'));
    }
  };

  return (
    <Panel className="text-start">
      <PanelHeader>
        <div>
          <PanelTitle>{t.fileDetail.addendaTitle}</PanelTitle>
          <PanelDescription>
            {isFr
              ? 'Modifications de surface ou d’honoraires validées après acceptation du devis'
              : 'تعديلات المساحة والسعر المعتمدة بعد قبول المقايسة'}
          </PanelDescription>
        </div>
        {!isViewer && (
          <Button
            variant="secondary"
            size="sm"
            onClick={onOpenModal}
            icon={<Plus className="w-4 h-4" weight="regular" />}
          >
            {t.fileDetail.newAddendumBtn}
          </Button>
        )}
      </PanelHeader>
      <PanelContent className="space-y-4">
      {addenda.length > 0 ? (
        <div className="space-y-2.5">
          {addenda.map((ad) => (
            <div
              key={ad.id}
              className="p-3.5 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] text-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-bold text-[var(--ink)] inline-flex items-center gap-1.5 flex-wrap">
                    <span>{isFr ? 'Révision honoraires :' : 'تعديل الأتعاب:'}</span>
                    <Money amount={ad.previousFeeTotal} />
                    <ArrowLeft className="w-3.5 h-3.5 text-[var(--mute)] shrink-0 ltr:rotate-180" weight="regular" aria-hidden="true" />
                    <Money amount={ad.newFeeTotal} />
                  </span>
                  <Tag
                    variant={ad.status === 'approved' ? 'ok' : ad.status === 'pending' ? 'warn' : 'bad'}
                    withCheck={ad.status === 'approved'}
                  >
                    {ad.status === 'approved'
                      ? t.fileDetail.addendumApprovedTag
                      : ad.status === 'pending'
                      ? t.fileDetail.addendumPendingTag
                      : t.fileDetail.addendumRejectedTag}
                  </Tag>
                </div>
                <p className="text-xs text-[var(--ink)]">
                  {isFr ? 'Motif :' : 'السبب:'} {ad.reason}
                </p>
                <span className="text-xs text-[var(--mute)] block">
                  {isFr ? 'Par :' : 'بواسطة:'} {ad.requestedBy} · <DateText value={ad.date} />
                </span>
              </div>

              {ad.status === 'pending' && currentUser?.role === 'manager' && (
                <div className="flex items-center gap-2 shrink-0">
                  <Button variant="primary" size="sm" onClick={() => handleApproveAddendum(ad.id, 'approved')}>
                    {t.fileDetail.addendumApproveBtn}
                  </Button>
                  <Button variant="secondary" size="sm" onClick={() => handleApproveAddendum(ad.id, 'rejected')}>
                    {t.fileDetail.addendumRejectBtn}
                  </Button>
                </div>
              )}
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={<FilePlus className="w-6 h-6" weight="regular" />}
          title={t.fileDetail.noAddendaYet}
          description={
            isFr
              ? 'Lorsqu’une modification de surface ou de tarif intervient après validation du devis, un avenant formel est établi ici.'
              : 'عند الحاجة لتعديل المساحة أو التسعير بعد قبول المقايسة يُنشأ ملحق تعديلي موثق.'
          }
          className="py-6"
        />
      )}
      </PanelContent>

      <Dialog
        isOpen={isOpenModal}
        onClose={onCloseModal}
        title={t.fileDetail.addendumModalTitle}
        description={
          isFr
            ? 'Modifier la surface ou le tarif après validation du devis'
            : 'تعديل المساحة أو السعر بعد قبول المقايسة'
        }
        size="md"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={onCloseModal} disabled={isCreatingAddendum}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="addendum-form" variant="primary" size="sm" loading={isCreatingAddendum}>
              {t.fileDetail.newAddendumBtn}
            </Button>
          </>
        }
      >
        <form id="addendum-form" onSubmit={handleCreateAddendum} noValidate className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t.fileDetail.addendumNewAreaLabel} htmlFor="addendum-area">
              <Input
                id="addendum-area"
                type="number"
                required
                value={addendumNewArea}
                onChange={(e) => setAddendumNewArea(e.target.value)}
                className="font-mono"
                dir="ltr"
              />
            </Field>
            <Field
              label={
                isFixed
                  ? isFr ? 'Nouveau forfait avant remise (DA)' : 'الأتعاب الجزافية الجديدة قبل التخفيض (دج)'
                  : t.fileDetail.addendumNewPriceM2Label
              }
              htmlFor="addendum-price"
            >
              <Input
                id="addendum-price"
                type="number"
                required
                value={addendumNewPrice}
                onChange={(e) => setAddendumNewPrice(e.target.value)}
                className="font-mono"
                dir="ltr"
              />
            </Field>
          </div>
          <Field label={t.fileDetail.addendumReasonLabel} htmlFor="addendum-reason" required error={addendumReasonError}>
            <Textarea
              id="addendum-reason"
              rows={2}
              hasError={Boolean(addendumReasonError)}
              value={addendumReason}
              onChange={(e) => {
                setAddendumReason(e.target.value);
                if (addendumReasonError) setAddendumReasonError('');
              }}
              placeholder={t.fileDetail.addendumReasonPlaceholder}
            />
          </Field>
          {canSeeFees && newFee !== null && (
            <div className="p-3 rounded-lg bg-[var(--surface-subtle)] border border-[var(--line)] text-xs space-y-1">
              <div className="flex items-center justify-between gap-2 font-bold text-[var(--ink)]">
                <span>{isFr ? 'Nouveaux honoraires' : 'الأتعاب الجديدة'}</span>
                <Money amount={newFee} />
              </div>
              {refundAfter > 0 && (
                <div className="flex items-center justify-between gap-2 font-bold text-[var(--info)]">
                  <span>{isFr ? 'Sera dû au client (déjà payé en trop)' : 'سيصبح مستحقًا للزبون (دفعه زيادة)'}</span>
                  <Money amount={refundAfter} />
                </div>
              )}
            </div>
          )}
        </form>
      </Dialog>
    </Panel>
  );
};
