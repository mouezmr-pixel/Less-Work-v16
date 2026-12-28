import React, { useState } from 'react';
import { UserPlus, Users } from '@phosphor-icons/react';
import { Worker, WorkerTrade, FundEntry } from '../../types/index.ts';
import { WORKER_TRADES, getLocalizedWorkerTradeLabel } from '../../utils/fund.ts';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../ui/Table.tsx';
import { Tag } from '../ui/Tag.tsx';
import { Money, DateText, PhoneText } from '../ui/Format.tsx';
import { Button } from '../ui/Button.tsx';
import { Dialog } from '../ui/Dialog.tsx';
import { Field, Input, Select } from '../ui/Field.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { useToast } from '../ui/Toast.tsx';
import { api } from '../../services/api.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';

interface FundWorkersTabProps {
  workers: Worker[];
  entries: FundEntry[];
  byWorker: Record<string, number>;
  workerTotals?: Record<string, { agreed: number; paid: number; remaining: number }>;
  canManageWorkers: boolean;
  onRefreshWorkers: () => void;
}

export const FundWorkersTab: React.FC<FundWorkersTabProps> = ({
  workers,
  entries,
  byWorker,
  workerTotals = {},
  canManageWorkers,
  onRefreshWorkers,
}) => {
  const { lang, dir, t } = useLanguage();
  const isFr = lang === 'fr';
  const toast = useToast();
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState('');
  const [trade, setTrade] = useState<WorkerTrade>('mason');
  const [phone, setPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const lastPaymentMap = new Map<string, string>();
  for (const entry of entries) {
    if (entry.workerId && entry.type === 'expense') {
      const existing = lastPaymentMap.get(entry.workerId);
      if (!existing || new Date(entry.date).getTime() > new Date(existing).getTime()) {
        lastPaymentMap.set(entry.workerId, entry.date);
      }
    }
  }

  const openAddModal = () => {
    setName('');
    setNameError('');
    setTrade('mason');
    setPhone('');
    setIsAddModalOpen(true);
  };

  const handleCreateWorker = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setNameError(isFr ? 'Veuillez saisir le nom complet de l’intervenant' : 'يرجى إدخال اسم الحرفي الكامل');
      return;
    }
    setNameError('');
    setIsSubmitting(true);
    try {
      await api.createWorker({
        name: name.trim(),
        trade,
        phone: phone.trim() || undefined,
      });
      toast.success(isFr ? 'Intervenant ajouté avec succès' : 'تمت إضافة الحرفي بنجاح');
      setIsAddModalOpen(false);
      onRefreshWorkers();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de l’ajout' : 'فشل إضافة الحرفي'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleActive = async (worker: Worker) => {
    try {
      await api.updateWorker(worker.id, { isActive: !worker.isActive });
      toast.success(
        worker.isActive
          ? isFr ? 'Intervenant désactivé' : 'تم تعطيل الحرفي'
          : isFr ? 'Intervenant réactivé' : 'تم تفعيل الحرفي'
      );
      onRefreshWorkers();
    } catch (err: any) {
      toast.error(err.message || (isFr ? 'Échec de mise à jour du statut' : 'فشل تعديل حالة الحرفي'));
    }
  };

  return (
    <div className="space-y-4 text-start" dir={dir}>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-[var(--surface)] border border-[var(--line)] rounded-xl">
        <div>
          <h3 className="text-sm font-bold text-[var(--ink)]">{t.fund.workersTabTitle}</h3>
          <p className="text-xs text-[var(--mute)] mt-0.5">
            {isFr
              ? 'Suivi du total perçu par chaque artisan depuis la caisse chantier et de la date du dernier règlement'
              : 'متابعة مجموع ما استلمه كل حرفي من صندوق المشروع وتاريخ آخر دفعة'}
          </p>
        </div>
        {canManageWorkers && (
          <Button
            variant="primary"
            size="sm"
            onClick={openAddModal}
            icon={<UserPlus className="w-4 h-4" weight="regular" />}
          >
            {t.fund.quickAddWorkerBtn}
          </Button>
        )}
      </div>

      {/* Mobile card view */}
      <div className="space-y-2.5 md:hidden">
        {workers.map((w) => {
          const totalReceived = byWorker[w.id] || 0;
          const lastDate = lastPaymentMap.get(w.id);
          return (
            <div
              key={w.id}
              className={`p-3.5 bg-[var(--surface)] border border-[var(--line)] rounded-xl space-y-2 ${
                !w.isActive ? 'opacity-65' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-sm text-[var(--ink)]">{w.name}</span>
                  <Tag variant="info">{getLocalizedWorkerTradeLabel(w.trade, lang)}</Tag>
                </div>
                {w.isActive ? (
                  <Tag variant="ok" withCheck>
                    {isFr ? 'Actif' : 'نشط'}
                  </Tag>
                ) : (
                  <Tag variant="bad">{isFr ? 'Inactif' : 'موقوف'}</Tag>
                )}
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[var(--mute)]">
                  {w.phone ? <PhoneText value={w.phone} /> : isFr ? 'Sans téléphone' : 'بدون هاتف'}
                </span>
                <span className="font-bold font-mono tabular-nums text-[var(--ink)]">
                  <Money amount={totalReceived} />
                </span>
              </div>
              <div className="flex items-center justify-between text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)]">
                <span>
                  {isFr ? 'Dernier versement :' : 'آخر دفعة:'}{' '}
                  {lastDate ? <DateText value={lastDate} /> : isFr ? 'Aucun' : 'لا توجد دفعات'}
                </span>
                {canManageWorkers && (
                  <Button variant="secondary" size="sm" onClick={() => handleToggleActive(w)}>
                    {w.isActive ? (isFr ? 'Désactiver' : 'تعطيل') : isFr ? 'Activer' : 'تفعيل'}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
        {workers.length === 0 && (
          <EmptyState
            icon={<Users className="w-6 h-6" weight="regular" />}
            title={t.contractors.emptyTitle}
            description={t.contractors.emptyDesc}
            className="py-6"
          />
        )}
      </div>

      {/* Desktop table */}
      <div className="hidden md:block bg-[var(--surface)] border border-[var(--line)] rounded-xl overflow-hidden shadow-xs">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t.fund.workerNameLabel}</TableHead>
              <TableHead>{t.fund.workerTradeLabel}</TableHead>
              <TableHead>{t.fund.workerPhoneLabel}</TableHead>
              <TableHead align="end">{isFr ? 'Total convenu' : 'إجمالي المعاملات'}</TableHead>
              <TableHead align="end">{isFr ? 'Payé' : 'المدفوع'}</TableHead>
              <TableHead align="end">{isFr ? 'Reste dû' : 'المتبقي له (الدين)'}</TableHead>
              <TableHead>{isFr ? 'Dernier versement' : 'تاريخ آخر دفعة'}</TableHead>
              <TableHead>{t.common.status}</TableHead>
              {canManageWorkers && <TableHead align="center">{t.common.actions}</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {workers.map((w) => {
              const wt = workerTotals[w.id];
              const totalPaid = wt ? wt.paid : (byWorker[w.id] || 0);
              const totalAgreed = wt ? wt.agreed : totalPaid;
              const remainingDebt = wt ? wt.remaining : 0;
              const lastDate = lastPaymentMap.get(w.id);

              return (
                <TableRow key={w.id} className={!w.isActive ? 'opacity-60 bg-[var(--surface-subtle)]' : ''}>
                  <TableCell className="font-bold text-xs text-[var(--ink)]">{w.name}</TableCell>
                  <TableCell>
                    <Tag variant="info">{getLocalizedWorkerTradeLabel(w.trade, lang, w.customSpecialty)}</Tag>
                  </TableCell>
                  <TableCell>
                    {w.phone ? <PhoneText value={w.phone} /> : <span className="text-[var(--mute)]">—</span>}
                  </TableCell>
                  <TableCell numeric className="font-semibold text-[var(--ink-2)]">
                    <Money amount={totalAgreed} />
                  </TableCell>
                  <TableCell numeric className="font-bold text-[var(--ink)]">
                    <Money amount={totalPaid} />
                  </TableCell>
                  <TableCell numeric className="font-bold">
                    {remainingDebt > 0 ? (
                      <Tag variant="warn">
                        <Money amount={remainingDebt} />
                      </Tag>
                    ) : (
                      <span className="text-xs text-[var(--mute)]">—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    {lastDate ? (
                      <DateText value={lastDate} />
                    ) : (
                      <span className="text-xs text-[var(--mute)]">
                        {isFr ? 'Aucun versement' : 'لا توجد دفعات'}
                      </span>
                    )}
                  </TableCell>
                  <TableCell>
                    {w.isActive ? (
                      <Tag variant="ok" withCheck>
                        {isFr ? 'Actif' : 'نشط'}
                      </Tag>
                    ) : (
                      <Tag variant="bad">{isFr ? 'Inactif' : 'موقوف'}</Tag>
                    )}
                  </TableCell>
                  {canManageWorkers && (
                    <TableCell align="center">
                      <Button variant="secondary" size="sm" onClick={() => handleToggleActive(w)}>
                        {w.isActive ? (isFr ? 'Désactiver' : 'تعطيل') : isFr ? 'Activer' : 'تفعيل'}
                      </Button>
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
            {workers.length === 0 && (
              <TableRow>
                <TableCell colSpan={canManageWorkers ? 9 : 8} className="p-4">
                  <EmptyState
                    icon={<Users className="w-6 h-6" weight="regular" />}
                    title={t.contractors.emptyTitle}
                    description={t.contractors.emptyDesc}
                    className="border-0 py-6"
                  />
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {/* Add Worker Modal */}
      <Dialog
        isOpen={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title={t.contractors.modalAddTitle}
        size="sm"
        footer={
          <>
            <Button type="button" variant="secondary" size="sm" onClick={() => setIsAddModalOpen(false)} disabled={isSubmitting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" form="add-worker-form" variant="primary" size="sm" loading={isSubmitting}>
              {t.common.save}
            </Button>
          </>
        }
      >
        <form id="add-worker-form" onSubmit={handleCreateWorker} noValidate className="space-y-4">
          <Field label={t.fund.workerNameLabel} htmlFor="worker-name" required error={nameError}>
            <Input
              id="worker-name"
              type="text"
              hasError={Boolean(nameError)}
              placeholder={isFr ? 'Ex. : Youcef Haddad' : 'مثال: يوسف حداد'}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError('');
              }}
              disabled={isSubmitting}
            />
          </Field>

          <Field label={t.fund.workerTradeLabel} htmlFor="worker-trade" required>
            <Select
              id="worker-trade"
              value={trade}
              onChange={(e) => setTrade(e.target.value as WorkerTrade)}
              disabled={isSubmitting}
            >
              {WORKER_TRADES.map((k) => (
                <option key={k} value={k}>
                  {getLocalizedWorkerTradeLabel(k, lang)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t.fund.workerPhoneLabel} htmlFor="worker-phone">
            <Input
              id="worker-phone"
              type="tel"
              placeholder="05 / 06 / 07..."
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="font-mono"
              dir="ltr"
              disabled={isSubmitting}
            />
          </Field>
        </form>
      </Dialog>
    </div>
  );
};
