import React, { useState, useEffect, useMemo } from 'react';
import { MagnifyingGlass, UserPlus, Buildings, FolderOpen, Warning } from '@phosphor-icons/react';
import { AcquisitionChannel, Client, User } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { getAcquisitionChannelLabel, normalizeReferrerTag } from '../../utils/marketing.ts';
import { Button } from '../ui/Button.tsx';
import { PageHead } from '../ui/PageHead.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Textarea } from '../ui/Field.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { useToast } from '../ui/Toast.tsx';
import { PhoneText, Num } from '../ui/Format.tsx';
import { ClientAcquisitionFields } from './ClientAcquisitionFields.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ClientsListViewProps {
  clients: (Client & { propertiesCount: number; filesCount: number })[];
  currentUser?: User | null;
  onSelectClient: (id: string, rawToken?: string) => void;
  onRefreshClients: () => void;
}

export const ClientsListView: React.FC<ClientsListViewProps> = ({
  clients,
  currentUser,
  onSelectClient,
  onRefreshClients,
}) => {
  const toast = useToast();
  const { t, lang, dir } = useLanguage();
  const isViewer = currentUser?.role === 'viewer';
  const [searchTerm, setSearchTerm] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [acquisitionChannel, setAcquisitionChannel] = useState<'' | AcquisitionChannel>('');
  const [acquisitionPlatform, setAcquisitionPlatform] = useState('');
  const [referrerTag, setReferrerTag] = useState('');
  const [nameError, setNameError] = useState('');
  const [phoneError, setPhoneError] = useState('');
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const existingReferrers = useMemo(
    () =>
      clients
        .map((c) => normalizeReferrerTag(c.referrerTag))
        .filter((v): v is string => Boolean(v)),
    [clients]
  );

  useEffect(() => {
    if (isViewer || !isModalOpen) return;
    if (name.trim().length >= 3 || phone.trim().length >= 8) {
      api
        .checkClientDuplicate(name, phone)
        .then((res) => {
          if (res.isDuplicate) {
            setDuplicateWarning(
              res.reason || t.clients.duplicateFallback
            );
          } else {
            setDuplicateWarning(null);
          }
        })
        .catch(() => setDuplicateWarning(null));
    } else {
      setDuplicateWarning(null);
    }
  }, [name, phone, isViewer, isModalOpen, t.clients.duplicateFallback]);

  const openNewModal = () => {
    setName('');
    setPhone('');
    setAddress('');
    setNotes('');
    setAcquisitionChannel('');
    setAcquisitionPlatform('');
    setReferrerTag('');
    setNameError('');
    setPhoneError('');
    setDuplicateWarning(null);
    setIsModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let valid = true;
    if (!name.trim()) {
      setNameError(t.clients.errNameRequired);
      valid = false;
    } else {
      setNameError('');
    }
    if (!phone.trim()) {
      setPhoneError(t.clients.errPhoneRequired);
      valid = false;
    } else {
      setPhoneError('');
    }
    if (!valid) return;

    setIsSubmitting(true);
    try {
      const res = await api.createClient({
        name: name.trim(),
        phone: phone.trim(),
        address: address.trim() || undefined,
        notes: notes.trim() || undefined,
        status: 'client',
        acquisitionChannel: acquisitionChannel || undefined,
        acquisitionPlatform: acquisitionPlatform.trim() || undefined,
        referrerTag: referrerTag.trim() || undefined,
      });
      toast.success(t.clients.toastAdded);
      setIsModalOpen(false);
      onRefreshClients();
      if (res?.client?.id) {
        onSelectClient(res.client.id, res.rawClientToken);
      }
    } catch (err: any) {
      toast.error(err.message || t.clients.toastCreateFailed);
    } finally {
      setIsSubmitting(false);
    }
  };

  const filteredClients = clients.filter((c) => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return true;
    return (
      (c.name || '').toLowerCase().includes(q) ||
      (c.phone || '').includes(q) ||
      (c.address && c.address.toLowerCase().includes(q)) ||
      (c.referrerTag && c.referrerTag.toLowerCase().includes(q))
    );
  });

  return (
    <div className="space-y-5 text-start" dir={dir}>
      <PageHead
        title={t.clients.title}
        meta={t.clients.meta}
        action={
          !isViewer ? (
            <Button
              variant="primary"
              size="md"
              onClick={openNewModal}
              icon={<UserPlus className="w-4 h-4" weight="regular" />}
            >
              {t.clients.newClient}
            </Button>
          ) : undefined
        }
      />

      {/* Search Input */}
      <div className="bg-[var(--surface)] border border-[var(--line)] rounded-xl p-3">
        <div className="relative">
          <Input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder={t.clients.searchPlaceholder}
            aria-label={t.clients.searchAria}
            className="ps-10 bg-[var(--surface-subtle)]"
          />
          <MagnifyingGlass
            className="w-4 h-4 text-[var(--mute)] absolute start-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
            weight="regular"
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Mobile Cards List */}
      <div className="space-y-2.5 md:hidden">
        {filteredClients.map((client) => (
          <button
            key={client.id}
            type="button"
            onClick={() => onSelectClient(client.id)}
            className="w-full text-start p-4 bg-[var(--surface)] border border-[var(--line)] rounded-xl hover:border-[var(--brand-text)]/40 transition-all duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-[0.98] cursor-pointer space-y-2"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <span className="font-bold text-sm text-[var(--ink)] block truncate">
                  {client.name}
                </span>
                {client.address && (
                  <span className="text-xs text-[var(--mute)] block truncate mt-0.5">
                    {client.address}
                  </span>
                )}
                {(client.acquisitionChannel || client.referrerTag) && (
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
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
                  </div>
                )}
              </div>
              <span className="text-xs font-mono tabular-nums text-[var(--mute)] shrink-0">
                <PhoneText value={client.phone} />
              </span>
            </div>
            <div className="flex items-center gap-4 pt-2 border-t border-[var(--line)] text-xs text-[var(--mute)]">
              <span className="inline-flex items-center gap-1.5">
                <Buildings className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                <strong className="text-[var(--ink)] font-mono tabular-nums">
                  <Num value={client.propertiesCount || 0} />
                </strong>
                <span>{t.clients.unitProperty}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <FolderOpen className="w-3.5 h-3.5" weight="regular" aria-hidden="true" />
                <strong className="text-[var(--ink)] font-mono tabular-nums">
                  <Num value={client.filesCount || 0} />
                </strong>
                <span>{t.clients.unitFile}</span>
              </span>
            </div>
          </button>
        ))}

        {filteredClients.length === 0 && (
          <EmptyState
            icon={<UserPlus className="w-7 h-7" weight="regular" />}
            title={searchTerm ? t.clients.emptySearchTitle : t.clients.emptyListTitle}
            description={searchTerm ? t.clients.emptySearchDesc : t.clients.emptyListDesc}
          />
        )}
      </div>

      {/* Desktop Table */}
      <div className="hidden md:block bg-[var(--surface)] border border-[var(--line)] rounded-xl overflow-hidden shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.clients.colName}</TableHead>
              <TableHead>{t.clients.colPhone}</TableHead>
              <TableHead align="center">{t.clients.colPropertiesCount}</TableHead>
              <TableHead align="center">{t.clients.colFilesCount}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filteredClients.map((client) => (
              <TableRow
                key={client.id}
                onClick={() => onSelectClient(client.id)}
                className="hover:bg-[var(--brand-soft)]/50 cursor-pointer group"
              >
                <TableCell>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectClient(client.id);
                    }}
                    className="text-start font-bold text-[var(--ink)] group-hover:text-[var(--brand-text)] transition-colors duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer"
                  >
                    {client.name}
                  </button>
                  {client.address && (
                    <span className="block text-xs text-[var(--mute)] mt-0.5">{client.address}</span>
                  )}
                  {(client.acquisitionChannel || client.referrerTag) && (
                    <div className="flex flex-wrap gap-1.5 mt-1.5">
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
                      {(client as any).hasFinancialAlert && (
                        <Tag variant="bad">
                          {lang === 'fr' ? 'Litige / Impayé' : 'نزاع مالي / ذمة معلّقة'}
                        </Tag>
                      )}
                    </div>
                  )}
                </TableCell>
                <TableCell className="font-mono tabular-nums text-xs text-[var(--ink)]">
                  <PhoneText value={client.phone} />
                </TableCell>
                <TableCell align="center" numeric className="font-semibold text-[var(--ink)]">
                  <span className="inline-flex items-center gap-1.5">
                    <Buildings className="w-4 h-4 text-[var(--mute)]" weight="regular" aria-hidden="true" />
                    <Num value={client.propertiesCount || 0} />
                  </span>
                </TableCell>
                <TableCell align="center" numeric className="font-semibold text-[var(--ink)]">
                  <span className="inline-flex items-center gap-1.5">
                    <FolderOpen className="w-4 h-4 text-[var(--mute)]" weight="regular" aria-hidden="true" />
                    <Num value={client.filesCount || 0} />
                  </span>
                </TableCell>
              </TableRow>
            ))}

            {filteredClients.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="p-4">
                  <EmptyState
                    icon={<UserPlus className="w-6 h-6" weight="regular" />}
                    title={searchTerm ? t.clients.emptySearchTitle : t.clients.emptyListTitle}
                    description={searchTerm ? t.clients.emptySearchDesc : t.clients.emptyListDesc}
                    className="border-0 py-8"
                  />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* New Client Dialog */}
      <Dialog
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        title={t.clients.addDialogTitle}
        description={t.clients.addDialogDesc}
        size="md"
        footer={
          <>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setIsModalOpen(false)}
              disabled={isSubmitting}
            >
              {t.common.cancel}
            </Button>
            <Button type="submit" form="new-client-form" variant="primary" size="sm" loading={isSubmitting}>
              {t.clients.saveClient}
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

          <form id="new-client-form" onSubmit={handleSubmit} noValidate className="space-y-4">
            <Field label={t.clients.fullNameLabel} htmlFor="client-name" required error={nameError}>
              <Input
                id="client-name"
                type="text"
                hasError={Boolean(nameError)}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError('');
                }}
                placeholder={t.clients.fullNamePlaceholder}
              />
            </Field>

            <Field label={t.clients.phoneLabel} htmlFor="client-phone" required error={phoneError}>
              <Input
                id="client-phone"
                type="tel"
                hasError={Boolean(phoneError)}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  if (phoneError) setPhoneError('');
                }}
                placeholder={t.clients.phonePlaceholder}
                className="font-mono"
                dir="ltr"
              />
            </Field>

            <Field label={t.clients.addressLabel} htmlFor="client-address">
              <Input
                id="client-address"
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder={t.clients.addressPlaceholder}
              />
            </Field>

            <ClientAcquisitionFields
              idPrefix="new-client"
              acquisitionChannel={acquisitionChannel}
              onChangeChannel={setAcquisitionChannel}
              acquisitionPlatform={acquisitionPlatform}
              onChangePlatform={setAcquisitionPlatform}
              referrerTag={referrerTag}
              onChangeReferrerTag={setReferrerTag}
              existingReferrers={existingReferrers}
              compact
            />

            <Field label={t.clients.notesLabel} htmlFor="client-notes">
              <Textarea
                id="client-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder={t.clients.notesPlaceholder}
              />
            </Field>
          </form>
        </div>
      </Dialog>
    </div>
  );
};
