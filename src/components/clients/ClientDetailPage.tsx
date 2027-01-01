import React, { useState, useEffect, useCallback } from 'react';
import { ArrowRight, FolderOpen, Phone, MapPin, PencilSimple, Warning } from '@phosphor-icons/react';
import { AcquisitionChannel, Client, Property, FileItem, User } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { getAcquisitionChannelLabel } from '../../utils/marketing.ts';
import { getSettlementLabel, isCancelledFile } from '../../utils/rules.ts';
import { Panel, PanelHeader, PanelTitle, PanelContent } from '../ui/Panel.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Textarea } from '../ui/Field.tsx';
import { Tag } from '../ui/Tag.tsx';
import { StatusBadge } from '../ui/Badge.tsx';
import { Breadcrumb } from '../ui/Breadcrumb.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { useToast } from '../ui/Toast.tsx';
import { PhoneText, CodeText, Money } from '../ui/Format.tsx';
import { ClientPortalSection } from './ClientPortalSection.tsx';
import { ClientPropertiesSection } from './ClientPropertiesSection.tsx';
import { ClientAccountSection } from './ClientAccountSection.tsx';
import { ClientAcquisitionFields } from './ClientAcquisitionFields.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ClientDetailPageProps {
  clientId: string;
  currentUser?: User | null;
  initialPortalToken?: string | null;
  existingReferrers?: string[];
  onBack: () => void;
  onOpenFileDetail: (fileId: string) => void;
  onRefreshClients?: () => Promise<void> | void;
}

export const ClientDetailPage: React.FC<ClientDetailPageProps> = ({
  clientId,
  currentUser = null,
  initialPortalToken = null,
  existingReferrers = [],
  onBack,
  onOpenFileDetail,
  onRefreshClients,
}) => {
  const toast = useToast();
  const { t, lang, dir } = useLanguage();
  const isViewer = currentUser?.role === 'viewer';

  const [clientData, setClientData] = useState<{
    client: Client;
    properties: Property[];
    files: (FileItem & { balance?: any })[];
    hasFinancialAlert?: boolean;
  } | null>(null);
  const [activeToken, setActiveToken] = useState<string | null>(initialPortalToken);
  const [isLoading, setIsLoading] = useState(true);

  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editAcquisitionChannel, setEditAcquisitionChannel] = useState<'' | AcquisitionChannel>('');
  const [editAcquisitionPlatform, setEditAcquisitionPlatform] = useState('');
  const [editReferrerTag, setEditReferrerTag] = useState('');
  const [editNameError, setEditNameError] = useState('');
  const [editPhoneError, setEditPhoneError] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  useEffect(() => {
    setActiveToken(initialPortalToken || null);
  }, [clientId, initialPortalToken]);

  const loadData = useCallback(async () => {
    setIsLoading(true);
    try {
      const data = await api.getClient(clientId);
      setClientData(data);
    } catch (err: any) {
      toast.error(err.message || t.clients.toastLoadError);
    } finally {
      setIsLoading(false);
    }
  }, [clientId, toast, t.clients.toastLoadError]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!isEditOpen || isViewer) return;
    if (editName.trim().length >= 3 || editPhone.trim().length >= 8) {
      api
        .checkClientDuplicate(editName, editPhone, clientId)
        .then((res) => {
          if (res.isDuplicate) {
            setDuplicateWarning(res.reason || t.clients.duplicateFallback);
          } else {
            setDuplicateWarning(null);
          }
        })
        .catch(() => setDuplicateWarning(null));
    } else {
      setDuplicateWarning(null);
    }
  }, [editName, editPhone, clientId, isEditOpen, isViewer, t.clients.duplicateFallback]);

  const openEditModal = () => {
    if (!clientData || isViewer) return;
    setEditName(clientData.client.name || '');
    setEditPhone(clientData.client.phone || '');
    setEditAddress(clientData.client.address || '');
    setEditNotes(clientData.client.notes || '');
    setEditAcquisitionChannel(clientData.client.acquisitionChannel || '');
    setEditAcquisitionPlatform(clientData.client.acquisitionPlatform || '');
    setEditReferrerTag(clientData.client.referrerTag || '');
    setEditNameError('');
    setEditPhoneError('');
    setDuplicateWarning(null);
    setIsEditOpen(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isViewer) return;
    let valid = true;
    if (!editName.trim()) {
      setEditNameError(t.clients.errNameRequired);
      valid = false;
    } else {
      setEditNameError('');
    }
    if (!editPhone.trim()) {
      setEditPhoneError(t.clients.errPhoneRequired);
      valid = false;
    } else {
      setEditPhoneError('');
    }
    if (!valid) return;

    setIsSavingEdit(true);
    try {
      await api.updateClient(clientId, {
        name: editName.trim(),
        phone: editPhone.trim(),
        address: editAddress.trim(),
        notes: editNotes.trim(),
        acquisitionChannel: editAcquisitionChannel || undefined,
        acquisitionPlatform: editAcquisitionPlatform.trim(),
        referrerTag: editReferrerTag.trim(),
      });
      toast.success(t.clients.toastUpdated);
      setIsEditOpen(false);
      await Promise.all([loadData(), Promise.resolve(onRefreshClients?.())]);
    } catch (err: any) {
      toast.error(err.message || t.clients.toastUpdateFailed);
    } finally {
      setIsSavingEdit(false);
    }
  };

  if (isLoading || !clientData) {
    return <PageSkeleton />;
  }

  const { client, properties, files } = clientData;

  return (
    <div className="space-y-5 text-start" dir={dir}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Breadcrumb
          items={[
            { label: t.clients.title, to: '/clients' },
            { label: client.name, active: true },
          ]}
        />

        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--mute)] hover:text-[var(--ink)] transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer"
        >
          <ArrowRight className="w-4 h-4 ltr:rotate-180" weight="regular" aria-hidden="true" />
          <span>{t.clients.backToList}</span>
        </button>
      </div>

      {/* Client Info Card */}
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-5 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-[var(--line)]">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-[var(--ink)]">{client.name}</h1>
            <div className="flex flex-wrap items-center gap-4 text-xs sm:text-sm text-[var(--mute)] mt-1.5">
              <span className="flex items-center gap-1.5">
                <Phone className="w-4 h-4 text-[var(--mute)]" weight="regular" aria-hidden="true" />
                <PhoneText value={client.phone} />
              </span>
              {client.address && (
                <span className="flex items-center gap-1.5">
                  <MapPin className="w-4 h-4 text-[var(--mute)]" weight="regular" aria-hidden="true" />
                  <span>{client.address}</span>
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <Tag variant={client.status === 'client' ? 'ok' : 'warn'} withCheck={client.status === 'client'}>
              {client.status === 'client' ? t.clients.statusActual : t.clients.statusLead}
            </Tag>
            {client.acquisitionChannel && (
              <Tag variant="info">
                {getAcquisitionChannelLabel(client.acquisitionChannel, lang)}
                {client.acquisitionPlatform ? ` (${client.acquisitionPlatform})` : ''}
              </Tag>
            )}
            {client.referrerTag && (
              <Tag variant="ok">
                {t.acquisitionChannels.referrerBadgePrefix} {client.referrerTag}
              </Tag>
            )}
            {!isViewer && (
              <Button
                size="sm"
                variant="secondary"
                onClick={openEditModal}
                icon={<PencilSimple className="w-3.5 h-3.5" weight="regular" />}
              >
                {t.clients.editProfileBtn}
              </Button>
            )}
          </div>
        </div>
        {clientData.hasFinancialAlert && (
          <div
            className="mt-3 p-3 rounded-lg bg-[var(--bad-bg)] border border-[var(--bad-line)] text-xs font-bold text-[var(--bad)] flex items-center gap-2"
            role="alert"
          >
            <span>
              {lang === 'fr'
                ? 'Alerte : ce client possède un dossier en litige financier ou une créance impayée.'
                : 'تنبيه: يوجد سجل نزاع مالي / ذمة غير مسوّاة مع هذا الزبون'}
            </span>
          </div>
        )}
        {client.notes && (
          <p className="text-xs sm:text-sm text-[var(--ink)] mt-3 bg-[var(--surface-subtle)] p-3 rounded-lg border border-[var(--line)] leading-relaxed">
            {client.notes}
          </p>
        )}
      </div>

      <ClientAccountSection
        clientId={clientId}
        clientName={client.name}
        clientPhone={client.phone}
        currentUser={currentUser}
      />

      <ClientPortalSection
        clientId={clientId}
        activeToken={activeToken}
        portalStatus={client.portalStatus}
        currentUser={currentUser}
        onTokenUpdated={(tok) => setActiveToken(tok)}
        onPortalStatusChanged={() => {
          loadData();
          onRefreshClients?.();
        }}
      />

      <ClientPropertiesSection
        clientId={clientId}
        properties={properties}
        currentUser={currentUser}
        onPropertiesUpdated={() => {
          loadData();
          onRefreshClients?.();
        }}
      />

      {/* Files List */}
      <Panel>
        <PanelHeader>
          <PanelTitle>
            {t.clients.filesSectionTitle} (<span className="font-mono tabular-nums">{files.length}</span>)
          </PanelTitle>
          <FolderOpen className="w-4 h-4 text-[var(--brand-text)]" weight="regular" aria-hidden="true" />
        </PanelHeader>
        <PanelContent>
          <div className="divide-y divide-[var(--line)]">
            {files.map((file) => (
              <button
                key={file.id}
                type="button"
                onClick={() => onOpenFileDetail(file.id)}
                className="w-full text-start py-3.5 px-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-[var(--surface-subtle)] cursor-pointer rounded-lg transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.99]"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-[var(--brand-soft-ink)] bg-[var(--brand-soft)] px-2 py-0.5 rounded-md border border-[var(--info-line)]">
                      <CodeText value={file.code} />
                    </span>
                    <span className="font-bold text-sm sm:text-base text-[var(--ink)]">{file.title}</span>
                  </div>
                  <p className="text-xs text-[var(--mute)] mt-1">
                    {t.clients.typeLabel} {file.kind === 'workshop' ? t.clients.typeWorkshop : t.clients.typeOffice}
                  </p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
                  {file.balance && (
                    <div className="text-end text-xs">
                      <span className="text-[var(--mute)] block">
                        {file.balance.overpaidAmount > 0 ? getSettlementLabel('refund_due', lang) : t.clients.remainingLabel}
                      </span>
                      <span
                        className={`font-bold font-mono tabular-nums ${
                          file.balance.overpaidAmount > 0 ? 'text-[var(--info)]' : 'text-[var(--ink)]'
                        }`}
                      >
                        <Money amount={file.balance.overpaidAmount > 0 ? file.balance.overpaidAmount : file.balance.remainingBalance} />
                      </span>
                    </div>
                  )}
                  {isCancelledFile(file) ? (
                    <Tag variant="bad">{lang === 'fr' ? 'Annulé' : 'ملغى'}</Tag>
                  ) : (
                    <StatusBadge status={file.status} />
                  )}
                </div>
              </button>
            ))}
            {files.length === 0 && (
              <p className="text-xs text-[var(--mute)] py-4 text-center">{t.clients.noFilesYet}</p>
            )}
          </div>
        </PanelContent>
      </Panel>

      {/* Edit Client Profile Dialog */}
      <Dialog
        isOpen={isEditOpen}
        onClose={() => setIsEditOpen(false)}
        title={t.clients.editDialogTitle}
        description={t.clients.editDialogDesc}
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsEditOpen(false)}
              disabled={isSavingEdit}
            >
              {t.common.cancel}
            </Button>
            <Button type="submit" form="edit-client-form" variant="primary" size="sm" loading={isSavingEdit}>
              {t.common.saveChanges}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {duplicateWarning && (
            <div
              className="p-3 bg-[var(--warn-bg)] border border-[var(--warn-line)] rounded-lg flex items-start gap-2 text-[var(--warn)] text-xs"
              role="alert"
            >
              <Warning className="w-4 h-4 shrink-0 mt-0.5" weight="regular" aria-hidden="true" />
              <div>
                <span className="font-bold block">{t.clients.duplicateWarningTitle}</span>
                <span>{duplicateWarning}</span>
              </div>
            </div>
          )}

          <form id="edit-client-form" onSubmit={handleSaveEdit} noValidate className="space-y-4">
            <Field label={t.clients.fullNameLabel} htmlFor="edit-client-name" required error={editNameError}>
              <Input
                id="edit-client-name"
                type="text"
                hasError={Boolean(editNameError)}
                value={editName}
                onChange={(e) => {
                  setEditName(e.target.value);
                  if (editNameError) setEditNameError('');
                }}
              />
            </Field>

            <Field label={t.clients.phoneLabel} htmlFor="edit-client-phone" required error={editPhoneError}>
              <Input
                id="edit-client-phone"
                type="tel"
                hasError={Boolean(editPhoneError)}
                value={editPhone}
                onChange={(e) => {
                  setEditPhone(e.target.value);
                  if (editPhoneError) setEditPhoneError('');
                }}
                className="font-mono"
                dir="ltr"
              />
            </Field>

            <Field label={t.clients.addressLabel} htmlFor="edit-client-address">
              <Input
                id="edit-client-address"
                type="text"
                value={editAddress}
                onChange={(e) => setEditAddress(e.target.value)}
                placeholder={t.clients.addressPlaceholder}
              />
            </Field>

            <ClientAcquisitionFields
              idPrefix="edit-client"
              acquisitionChannel={editAcquisitionChannel}
              onChangeChannel={setEditAcquisitionChannel}
              acquisitionPlatform={editAcquisitionPlatform}
              onChangePlatform={setEditAcquisitionPlatform}
              referrerTag={editReferrerTag}
              onChangeReferrerTag={setEditReferrerTag}
              existingReferrers={existingReferrers}
              compact
            />

            <Field label={t.clients.notesLabel} htmlFor="edit-client-notes">
              <Textarea
                id="edit-client-notes"
                rows={3}
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                placeholder={t.clients.notesPlaceholder}
              />
            </Field>
          </form>
        </div>
      </Dialog>
    </div>
  );
};
