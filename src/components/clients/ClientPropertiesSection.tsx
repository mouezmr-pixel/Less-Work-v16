import React, { useState } from 'react';
import { Buildings, Plus } from '@phosphor-icons/react';
import { Property, User } from '../../types/index.ts';
import { Button } from '../ui/Button.tsx';
import { Panel, PanelHeader, PanelTitle, PanelContent } from '../ui/Panel.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input } from '../ui/Field.tsx';
import { useToast } from '../ui/Toast.tsx';
import { api } from '../../services/api.ts';
import { Area } from '../ui/Format.tsx';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface ClientPropertiesSectionProps {
  clientId: string;
  properties: Property[];
  currentUser?: User | null;
  onPropertiesUpdated: () => void;
}

export const ClientPropertiesSection: React.FC<ClientPropertiesSectionProps> = ({
  clientId,
  properties,
  currentUser,
  onPropertiesUpdated,
}) => {
  const toast = useToast();
  const { t } = useLanguage();
  const isViewer = currentUser?.role === 'viewer';
  const [isOpen, setIsOpen] = useState(false);
  const [address, setAddress] = useState('');
  const [area, setArea] = useState('');
  const [wilaya, setWilaya] = useState(t.clients.defaultWilaya);
  const [commune, setCommune] = useState('');
  const [addressError, setAddressError] = useState('');
  const [areaError, setAreaError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const openModal = () => {
    setAddress('');
    setArea('');
    setWilaya(t.clients.defaultWilaya);
    setCommune('');
    setAddressError('');
    setAreaError('');
    setIsOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let valid = true;
    if (!address.trim()) {
      setAddressError(t.clients.errPropAddress);
      valid = false;
    } else {
      setAddressError('');
    }
    if (!area || Number(area) <= 0) {
      setAreaError(t.clients.errPropArea);
      valid = false;
    } else {
      setAreaError('');
    }
    if (!valid) return;

    setIsSubmitting(true);
    try {
      await api.addProperty(clientId, {
        address: address.trim(),
        wilaya: wilaya.trim(),
        commune: commune.trim() || undefined,
        area_m2: Number(area),
      });
      toast.success(t.clients.toastPropAdded);
      setIsOpen(false);
      onPropertiesUpdated();
    } catch (err: any) {
      toast.error(err.message || t.clients.toastPropFailed);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Panel className="text-start">
      <PanelHeader>
        <PanelTitle>
          {t.clients.propertiesSectionTitle} (<span className="font-mono tabular-nums">{properties.length}</span>)
        </PanelTitle>
        <div className="flex items-center gap-2">
          <Buildings className="w-4 h-4 text-[var(--brand-text)] hidden sm:block" weight="regular" aria-hidden="true" />
          {!isViewer && (
            <Button
              size="sm"
              variant="secondary"
              onClick={openModal}
              icon={<Plus className="w-4 h-4" weight="regular" />}
            >
              {t.clients.addPropertyBtn}
            </Button>
          )}
        </div>
      </PanelHeader>
      <PanelContent>
        <div className="space-y-2">
          {properties.map((prop) => (
            <div
              key={prop.id}
              className="p-3.5 bg-[var(--surface-subtle)] border border-[var(--line)] rounded-lg flex items-center justify-between gap-3"
            >
              <div>
                <p className="font-bold text-sm text-[var(--ink)]">{prop.address}</p>
                <p className="text-xs text-[var(--mute)] mt-1">
                  {prop.wilaya} {prop.commune ? `· ${prop.commune}` : ''} · {t.clients.areaPrefix}{' '}
                  <span className="font-mono tabular-nums font-semibold text-[var(--ink)]">
                    <Area value={prop.area_m2} />
                  </span>
                </p>
              </div>
            </div>
          ))}
          {properties.length === 0 && (
            <p className="text-xs text-[var(--mute)] py-4 text-center">{t.clients.noPropertiesYet}</p>
          )}
        </div>
      </PanelContent>

      <Dialog
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={t.clients.addPropertyDialogTitle}
        size="md"
        footer={
          <>
            <Button type="button" variant="secondary" size="sm" onClick={() => setIsOpen(false)} disabled={isSubmitting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="add-property-form" variant="primary" size="sm" loading={isSubmitting}>
              {t.clients.savePropertyBtn}
            </Button>
          </>
        }
      >
        <form id="add-property-form" onSubmit={handleSubmit} noValidate className="space-y-4">
          <Field label={t.clients.propertyAddressLabel} htmlFor="prop-address" required error={addressError}>
            <Input
              id="prop-address"
              type="text"
              hasError={Boolean(addressError)}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                if (addressError) setAddressError('');
              }}
              placeholder={t.clients.propertyAddressPlaceholder}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label={t.clients.propertyAreaLabel} htmlFor="prop-area" required error={areaError}>
              <Input
                id="prop-area"
                type="number"
                min={1}
                hasError={Boolean(areaError)}
                value={area}
                onChange={(e) => {
                  setArea(e.target.value);
                  if (areaError) setAreaError('');
                }}
                placeholder={t.clients.propertyAreaPlaceholder}
                className="font-mono"
                dir="ltr"
              />
            </Field>

            <Field label={t.clients.propertyCommuneLabel} htmlFor="prop-commune">
              <Input
                id="prop-commune"
                type="text"
                value={commune}
                onChange={(e) => setCommune(e.target.value)}
                placeholder={t.clients.propertyCommunePlaceholder}
              />
            </Field>
          </div>

          <Field label={t.clients.propertyWilayaLabel} htmlFor="prop-wilaya">
            <Input
              id="prop-wilaya"
              type="text"
              value={wilaya}
              onChange={(e) => setWilaya(e.target.value)}
              placeholder={t.clients.propertyWilayaPlaceholder}
            />
          </Field>
        </form>
      </Dialog>
    </Panel>
  );
};
