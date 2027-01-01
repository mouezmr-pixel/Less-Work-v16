import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { DateInput } from '../ui/Field.tsx';
import {
  ArrowsClockwise,
  DownloadSimple,
  FileText,
  Funnel,
  PencilSimple,
  Plus,
  Printer,
  Prohibit,
  ShieldCheck,
  TrendDown,
  TrendUp,
  Wallet,
  Warning,
  X,
} from '@phosphor-icons/react';
import {
  AccountingLineInfo,
  OfficeOperatingExpenseCategory,
  OfficePaymentMethod,
  PeriodSettlement,
  PeriodSettlementDraft,
  Settings,
  TreasuryExpenseLine,
  TreasuryIncomeItem,
  TreasuryOverview,
  User,
} from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { useLanguage } from '../../contexts/LanguageContext.tsx';
import { useCurrencyUnit } from '../../contexts/CurrencyUnitContext.tsx';
import { useToast } from '../ui/Toast.tsx';
import { Card } from '../ui/Card.tsx';
import { Button } from '../ui/Button.tsx';
import { Badge } from '../ui/Badge.tsx';
import { MoneyInputHint } from '../ui/MoneyInputHint.tsx';
import { PageSkeleton } from '../ui/Skeleton.tsx';
import { formatDate, formatMoneyWithUnit } from '../../utils/format.ts';
import { OFFICE_EXPENSE_CATEGORIES } from '../../utils/treasury.ts';
import { correctionKindLabel, LineOrigin, SettlementPanel, SettlementPrint } from './SettlementPanel.tsx';

import { getAlgeriaTodayIso } from '../../utils/money.ts';
type PeriodPreset = 'this_month' | 'this_quarter' | 'last_quarter' | 'this_year' | 'all' | 'custom';
type TreasuryTab = 'expenses' | 'inflows' | 'tva';

export interface TreasuryViewProps {
  currentUser: User;
  settings: Settings | null;
  onOpenFileDetail: (fileId: string) => void;
  onNavigateFiles: () => void;
}

function getPresetDates(preset: PeriodPreset): { from: string; to: string } {
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth(); // 0-indexed
  const pad = (n: number) => String(n).padStart(2, '0');
  const today = `${y}-${pad(m + 1)}-${pad(now.getDate())}`;

  if (preset === 'this_month') {
    return { from: `${y}-${pad(m + 1)}-01`, to: today };
  }
  if (preset === 'this_quarter') {
    const qStartMonth = Math.floor(m / 3) * 3 + 1;
    return { from: `${y}-${pad(qStartMonth)}-01`, to: today };
  }
  if (preset === 'last_quarter') {
    const iso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const qStart = Math.floor(m / 3) * 3;
    return { from: iso(new Date(y, qStart - 3, 1)), to: iso(new Date(y, qStart, 0)) };
  }
  if (preset === 'this_year') {
    return { from: `${y}-01-01`, to: today };
  }
  return { from: '', to: '' };
}

function downloadCsv(rows: string[][], fileName: string) {
  const csvBody = '\uFEFF' + rows.map((r) => r.map(escapeCsvCell).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csvBody], { type: 'text/csv;charset=utf-8;' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

function escapeCsvCell(val: unknown): string {
  const str = String(val ?? '');
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const TreasuryView: React.FC<TreasuryViewProps> = ({
  currentUser,
  settings,
  onOpenFileDetail,
  onNavigateFiles,
}) => {
  const { lang, dir } = useLanguage();
  const { unit } = useCurrencyUnit();
  const toast = useToast();
  const isFr = lang === 'fr';

  const [preset, setPreset] = useState<PeriodPreset>('this_month');
  const initialRange = useMemo(() => getPresetDates('this_month'), []);
  const [fromDate, setFromDate] = useState<string>(initialRange.from);
  const [toDate, setToDate] = useState<string>(initialRange.to);

  const [overview, setOverview] = useState<TreasuryOverview | null>(null);
  const [settlements, setSettlements] = useState<{ current: PeriodSettlementDraft; issued: PeriodSettlement[] } | null>(null);
  const [printedSettlement, setPrintedSettlement] = useState<PeriodSettlement | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TreasuryTab>('expenses');
  const [categoryFilter, setCategoryFilter] = useState<OfficeOperatingExpenseCategory | 'all'>('all');

  // Expense Modal state
  const [expenseModalOpen, setExpenseModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<TreasuryExpenseLine | null>(null);
  const [expDate, setExpDate] = useState(() => getAlgeriaTodayIso());
  const [expCategory, setExpCategory] = useState<OfficeOperatingExpenseCategory>('rent');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<OfficePaymentMethod>('cash');
  const [expBeneficiary, setExpBeneficiary] = useState('');
  const [expNote, setExpNote] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Void Modal state
  const [voidTarget, setVoidTarget] = useState<TreasuryExpenseLine | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const fmt = useCallback(
    (amountDzd: number | null | undefined) => formatMoneyWithUnit(amountDzd ?? 0, unit, { lang }),
    [unit, lang]
  );

  const categoryLabels: Record<OfficeOperatingExpenseCategory, string> = useMemo(
    () =>
      isFr
        ? {
            rent: 'Loyer du cabinet',
            salaries: 'Salaires & rémunérations',
            utilities: 'Eau, électricité, internet & tél.',
            supplies_printing: 'Fournitures, tirage & plans',
            software_equipment: 'Matériel, PC & logiciels',
            taxes_social: 'Impôts & cotisations (CASNOS / CNAS)',
            transport_site: 'Déplacements & visites terrain',
            other: 'Autres charges de fonctionnement',
          }
        : {
            rent: 'كراء المقر',
            salaries: 'رواتب وأجور الفريق',
            utilities: 'كهرباء، مياه، إنترنت وهاتف',
            supplies_printing: 'قرطاسية، طباعة وسحب مخططات',
            software_equipment: 'عتاد، حواسيب واشتراكات برامج',
            taxes_social: 'ضرائب واشتراكات (CASNOS / CNAS)',
            transport_site: 'تنقلات ومعاينات ميدانية',
            other: 'مصاريف تسيير أخرى',
          },
    [isFr]
  );

  const paymentMethodLabels: Record<OfficePaymentMethod, string> = useMemo(
    () =>
      isFr
        ? {
            cash: 'Espèces',
            bank_transfer: 'Virement bancaire',
            cheque: 'Chèque',
            ccp_baridimob: 'CCP / BaridiMob',
          }
        : {
            cash: 'نقداً',
            bank_transfer: 'تحويل بنكي',
            cheque: 'شيك',
            ccp_baridimob: 'CCP / بريدي موب',
          },
    [isFr]
  );

  const loadOverview = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      // Only a finished period can have later corrections
      const isOver = Boolean(fromDate && toDate && fromDate <= toDate && toDate < getAlgeriaTodayIso());
      const [data, later] = await Promise.all([
        api.getTreasuryOverview({ from: fromDate || undefined, to: toDate || undefined }),
        isOver ? api.getPeriodSettlements({ from: fromDate, to: toDate }) : null,
      ]);
      setOverview(data);
      setSettlements(later);
    } catch (err: any) {
      setError(err?.message || (isFr ? 'Erreur de chargement de la trésorerie' : 'تعذر تحميل بيانات الخزينة'));
    } finally {
      setIsLoading(false);
    }
  }, [fromDate, toDate, isFr]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  // The print area shows the settlement instead of the report until printing is over
  useEffect(() => {
    if (!printedSettlement) return;
    const done = () => setPrintedSettlement(null);
    window.addEventListener('afterprint', done, { once: true });
    window.print();
    return () => window.removeEventListener('afterprint', done);
  }, [printedSettlement]);

  const handleSelectPreset = (next: PeriodPreset) => {
    setPreset(next);
    if (next !== 'custom') {
      const range = getPresetDates(next);
      setFromDate(range.from);
      setToDate(range.to);
    }
  };

  const openCreateModal = () => {
    setEditingExpense(null);
    setExpDate(getAlgeriaTodayIso());
    setExpCategory('rent');
    setExpAmount('');
    setExpMethod('cash');
    setExpBeneficiary('');
    setExpNote('');
    setExpenseModalOpen(true);
  };

  const openEditModal = (exp: TreasuryExpenseLine) => {
    setEditingExpense(exp);
    setExpDate(exp.movementDate ?? exp.date); // the line of a correction is dated the day it was made
    setExpCategory(exp.category);
    setExpAmount(String(exp.amount));
    setExpMethod(exp.paymentMethod || 'cash');
    setExpBeneficiary(exp.beneficiary || '');
    setExpNote(exp.note);
    setExpenseModalOpen(true);
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const amt = Math.round(Number(expAmount));
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error(isFr ? 'Montant invalide' : 'يرجى إدخال مبلغ صحيح أكبر من 0');
      return;
    }
    if (!expNote.trim()) {
      toast.error(isFr ? 'Veuillez saisir un libellé' : 'يرجى كتابة وصف المصروف');
      return;
    }
    setIsSubmitting(true);
    try {
      if (editingExpense) {
        await api.updateTreasuryExpense(editingExpense.id, {
          date: expDate,
          category: expCategory,
          amount: amt,
          paymentMethod: expMethod,
          beneficiary: expBeneficiary.trim(),
          note: expNote.trim(),
        });
        const isCorrection =
          amt !== editingExpense.amount ||
          expCategory !== editingExpense.category ||
          expDate !== (editingExpense.movementDate ?? editingExpense.date);
        toast.success(
          isCorrection
            ? isFr ? 'Correction enregistrée à la date du jour' : 'سُجل التصحيح بتاريخ اليوم'
            : isFr ? 'Charge mise à jour' : 'تم تحديث المصروف بنجاح'
        );
      } else {
        await api.createTreasuryExpense({
          date: expDate,
          category: expCategory,
          amount: amt,
          paymentMethod: expMethod,
          beneficiary: expBeneficiary.trim() || undefined,
          note: expNote.trim(),
        });
        toast.success(isFr ? 'Charge enregistrée' : 'تم تسجيل مصروف المكتب بنجاح');
      }
      setExpenseModalOpen(false);
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || (isFr ? 'Échec de l’opération' : 'تعذر حفظ المصروف'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleConfirmVoid = async () => {
    if (!voidTarget) return;
    setIsSubmitting(true);
    try {
      await api.voidTreasuryExpense(voidTarget.id, voidReason.trim() || undefined);
      toast.success(isFr ? 'Charge annulée' : 'تم إلغاء المصروف بنجاح');
      setVoidTarget(null);
      setVoidReason('');
      await loadOverview();
    } catch (err: any) {
      toast.error(err?.message || (isFr ? 'Échec de l’annulation' : 'تعذر إلغاء المصروف'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const sourceLabels: Record<TreasuryIncomeItem['source'], string> = {
    study_payment: isFr ? 'Honoraires étude' : 'دفعة دراسة',
    study_refund: isFr ? 'Remboursement client' : 'إرجاع للزبون',
    workshop_withdrawal: isFr ? 'Prélèvement chantier' : 'اقتطاع ورشة',
  };

  const handleExportCsv = () => {
    if (!overview) return;
    const rows: string[][] = [];
    // Where a cancellation or a correction comes from; empty on plain entries
    const originHeader = isFr
      ? ['Nature', 'Date d’origine', 'Écriture d’origine', 'Motif', 'Régularisation']
      : ['العملية', 'تاريخ الأصل', 'الحركة الأصلية', 'السبب', 'التسوية'];
    const prior = overview.tvaSummary.priorPeriods;
    const originCells = (l: AccountingLineInfo) =>
      l.kind === 'entry'
        ? []
        : [correctionKindLabel(l.kind, isFr), l.originalDate || '', l.originalReceiptNo || l.originalId || '', l.reason || '', l.settlementNumber || ''];
    const periodLabel =
      fromDate || toDate
        ? `${fromDate || '...'} -> ${toDate || '...'}`
        : isFr
        ? 'Toute la période'
        : 'كل الفترات';

    rows.push([isFr ? 'Rapport Trésorerie & Finances' : 'تقرير المالية والخزينة', settings?.officeName || '']);
    rows.push([isFr ? 'Période' : 'الفترة', periodLabel]);
    rows.push([]);
    rows.push([isFr ? 'Indicateur' : 'المؤشر', isFr ? 'Montant (DA)' : 'المبلغ (دج)']);
    rows.push([isFr ? 'Encaissements études (TTC)' : 'مقبوضات الدراسات (إجمالي)', String(overview.inflows.collectedStudyGross)]);
    rows.push([isFr ? 'Dont TVA collectée' : 'منها TVA محصّلة', String(overview.inflows.collectedTvaPortion)]);
    rows.push([isFr ? 'Prélèvements honoraires chantier' : 'اقتطاعات أتعاب الورشات', String(overview.inflows.withdrawnWorkshopFees)]);
    rows.push([isFr ? 'Total encaissements réels' : 'إجمالي المقبوضات الفعلية', String(overview.inflows.totalCollectedCash)]);
    rows.push([isFr ? 'Charges de fonctionnement' : 'مصاريف تسيير المكتب', String(overview.outflows.generalOperatingExpenses)]);
    rows.push([isFr ? 'Charges directes sur dossiers' : 'مصاريف مباشرة على الملفات', String(overview.outflows.directProjectOfficeCosts)]);
    rows.push([isFr ? 'Total charges du cabinet' : 'إجمالي مصاريف المكتب', String(overview.outflows.totalOfficeExpenses)]);
    rows.push([isFr ? 'Résultat net réel (Hors TVA)' : 'الصافي النقدي الحقيقي (بدون TVA)', String(overview.result.netOperatingMarginHt)]);
    rows.push([isFr ? 'Solde net en caisse (TTC)' : 'الصافي الإجمالي بالصندوق', String(overview.result.netCashInBox)]);
    if (overview.claims.clientRefundsDue > 0) {
      rows.push([isFr ? 'Remboursements dus aux clients à ce jour' : 'مستحق للزبائن لم يُرجع (إلى اليوم)', String(overview.claims.clientRefundsDue)]);
    }
    rows.push([]);
    rows.push([isFr ? '=== CHARGES DE FONCTIONNEMENT ===' : '=== مصاريف تسيير المكتب ===']);
    rows.push([
      isFr ? 'Date' : 'التاريخ',
      isFr ? 'Catégorie' : 'التصنيف',
      isFr ? 'Libellé' : 'البيان',
      isFr ? 'Bénéficiaire' : 'المستفيد',
      isFr ? 'Mode' : 'طريقة الدفع',
      isFr ? 'Montant (DA)' : 'المبلغ (دج)',
      ...originHeader,
    ]);
    for (const exp of overview.outflows.operatingExpenses) {
      rows.push([
        exp.date,
        categoryLabels[exp.category] || exp.category,
        exp.note,
        exp.beneficiary || '',
        exp.paymentMethod ? paymentMethodLabels[exp.paymentMethod] : '',
        String(exp.amount),
        ...originCells(exp),
      ]);
    }
    if (overview.outflows.directCosts.length > 0) {
      rows.push([]);
      rows.push([isFr ? '=== CHARGES DIRECTES SUR DOSSIERS ===' : '=== مصاريف مباشرة على الملفات ===']);
      rows.push([isFr ? 'Date' : 'التاريخ', isFr ? 'Dossier' : 'الملف', isFr ? 'Libellé' : 'البيان', isFr ? 'Montant (DA)' : 'المبلغ (دج)', ...originHeader]);
      for (const c of overview.outflows.directCosts) {
        rows.push([c.date, `${c.fileCode} - ${c.fileTitle}`, c.title, String(c.amount), ...originCells(c)]);
      }
    }
    rows.push([]);
    rows.push([isFr ? '=== ENCAISSEMENTS RÉELS ===' : '=== تفصيل المداخيل ===']);
    rows.push([
      isFr ? 'Date' : 'التاريخ',
      isFr ? 'Source' : 'المصدر',
      isFr ? 'Dossier' : 'الملف',
      isFr ? 'Client' : 'الزبون',
      isFr ? 'Brut (DA)' : 'الإجمالي (دج)',
      isFr ? 'Net HT (DA)' : 'الصافي HT (دج)',
      isFr ? 'TVA (DA)' : 'TVA (دج)',
      ...originHeader,
    ]);
    for (const inc of overview.inflows.items) {
      rows.push([
        inc.date,
        sourceLabels[inc.source],
        `${inc.fileCode} - ${inc.fileTitle}`,
        inc.clientName,
        String(inc.grossAmount),
        String(inc.netHtAmount),
        String(inc.tvaAmount),
        ...originCells(inc),
      ]);
    }
    rows.push([]);
    rows.push([isFr ? '=== SYNTHÈSE TVA ===' : '=== ملخص الضريبة TVA ===']);
    rows.push([
      isFr ? 'Dossier' : 'الملف',
      isFr ? 'Client' : 'الزبون',
      isFr ? 'Taux' : 'النسبة',
      isFr ? 'Contrat HT' : 'العقد HT',
      isFr ? 'Contrat TVA' : 'العقد TVA',
      isFr ? 'Contrat TTC' : 'العقد TTC',
      isFr ? 'Encaissé TTC (période)' : 'المحصّل TTC (الفترة)',
      isFr ? 'TVA collectée (période)' : 'TVA المحصّلة (الفترة)',
    ]);
    for (const row of overview.tvaSummary.files) {
      rows.push([
        `${row.fileCode} - ${row.fileTitle}`,
        row.clientName,
        `${row.taxRate}%`,
        String(row.contractHt),
        String(row.contractTva),
        String(row.contractTtc),
        String(row.collectedTtcInPeriod),
        String(row.collectedTvaInPeriod),
      ]);
    }
    if (prior && prior.count > 0) {
      rows.push([isFr ? 'Dont corrections de périodes antérieures' : 'منها تصحيحات تخص فترات سابقة', '', '', '', '', '', String(prior.ttc), String(prior.tva)]);
    }

    downloadCsv(rows, `treasury-${fromDate || 'all'}-${toDate || 'today'}.csv`);
  };

  if (currentUser.role !== 'manager' && currentUser.role !== 'finance') {
    return (
      <Card className="p-8 text-center">
        <Warning className="w-10 h-10 text-[var(--bad)] mx-auto mb-3" />
        <p className="text-sm font-semibold text-[var(--ink)]">
          {isFr
            ? 'Accès réservé exclusivement à la gérance et à la finance.'
            : 'هذا القسم مقتصر حصرياً على مسير المكتب والمالية.'}
        </p>
      </Card>
    );
  }

  const filteredExpenses = useMemo(() => {
    if (!overview) return [];
    if (categoryFilter === 'all') return overview.outflows.operatingExpenses;
    return overview.outflows.operatingExpenses.filter((e) => e.category === categoryFilter);
  }, [overview, categoryFilter]);

  const fiscalIds = settings?.fiscalIds;
  const laterLines = settlements?.current.lines ?? [];

  return (
    <div className="space-y-6" dir={dir}>
      {/* Screen Header & Controls */}
      <div className="print:hidden space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-[var(--brand-soft)] text-[var(--brand-text)] flex items-center justify-center shrink-0">
              <Wallet className="w-6 h-6" weight="regular" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-[var(--ink)]">
                {isFr ? 'Trésorerie & Finances du Cabinet' : 'المالية والخزينة'}
              </h1>
              <p className="text-xs text-[var(--mute)] mt-0.5">
                {isFr
                  ? 'Suivi des encaissements, charges de fonctionnement et créances — isolé des fonds chantiers.'
                  : 'متابعة مداخيل المكتب، مصاريف التسيير، والحقوق المنتظرة — معزولة تماماً عن أمانات الورشات.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" size="sm" onClick={openCreateModal}>
              <Plus className="w-4 h-4" weight="regular" />
              <span>{isFr ? 'Enregistrer une charge' : 'تسجيل مصروف مكتب'}</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={handleExportCsv} disabled={!overview}>
              <DownloadSimple className="w-4 h-4" />
              <span>{isFr ? 'Exporter CSV comptable' : 'تصدير للمحاسب (CSV)'}</span>
            </Button>
            <Button variant="secondary" size="sm" onClick={() => window.print()} disabled={!overview}>
              <Printer className="w-4 h-4" />
              <span>{isFr ? 'Imprimer (A4)' : 'طباعة التقرير المالي (A4)'}</span>
            </Button>
          </div>
        </div>

        {/* Period Filter Strip */}
        <Card className="ap-filters p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ['this_month', isFr ? 'Ce mois' : 'هذا الشهر'],
                ['this_quarter', isFr ? 'Ce trimestre' : 'الثلاثي الحالي'],
                ['last_quarter', isFr ? 'Trimestre dernier' : 'الثلاثي الماضي'],
                ['this_year', isFr ? 'Cette année' : 'هذه السنة'],
                ['all', isFr ? 'Toute la période' : 'كل الفترات'],
                ['custom', isFr ? 'Période personnalisée' : 'فترة مخصصة'],
              ] as Array<[PeriodPreset, string]>
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => handleSelectPreset(key)}
                className={`min-h-[36px] max-sm:min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                  preset === key
                    ? 'bg-[var(--brand)] text-[var(--brand-ink)]'
                    : 'bg-[var(--surface-2)] text-[var(--ink-2)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-1.5 text-[var(--mute)]">
              <span>{isFr ? 'Du' : 'من'}</span>
              <DateInput
                type="date"
                value={fromDate}
                onChange={(e) => {
                  setPreset('custom');
                  setFromDate(e.target.value);
                }}
                className="px-2 py-2 min-h-[36px] max-sm:min-h-[40px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] text-xs"
              />
            </label>
            <label className="flex items-center gap-1.5 text-[var(--mute)]">
              <span>{isFr ? 'Au' : 'إلى'}</span>
              <DateInput
                type="date"
                value={toDate}
                onChange={(e) => {
                  setPreset('custom');
                  setToDate(e.target.value);
                }}
                className="px-2 py-2 min-h-[36px] max-sm:min-h-[40px] rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] text-xs"
              />
            </label>
            <button
              type="button"
              onClick={loadOverview}
              title={isFr ? 'Actualiser' : 'تحديث'}
              className="p-2.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink-2)] hover:text-[var(--ink)]"
            >
              <ArrowsClockwise className="w-4 h-4" />
            </button>
          </div>
        </Card>
      </div>

      {isLoading && !overview ? (
        <PageSkeleton rows={5} />
      ) : error ? (
        <Card className="p-6 text-center">
          <p className="text-sm text-[var(--bad)] font-semibold mb-3">{error}</p>
          <Button variant="secondary" size="sm" onClick={loadOverview}>
            {isFr ? 'Réessayer' : 'إعادة المحاولة'}
          </Button>
        </Card>
      ) : overview ? (
        <>
          {/* Screen View */}
          <div className="print:hidden space-y-6">
            {laterLines.length > 0 && (
              <Card className="p-4 flex flex-wrap items-center justify-between gap-3 border-[var(--warn-line)]">
                <p className="text-xs text-[var(--ink-2)] leading-relaxed">
                  {isFr
                    ? `Cette période garde ses chiffres. ${laterLines.length} correction(s) qui la concernent ont été enregistrées après sa fin.`
                    : `أرقام هذه الفترة ثابتة. سُجّل بعد نهايتها ${laterLines.length} من قيود التصحيح التي تخصها.`}
                </p>
                <Button variant="secondary" size="sm" onClick={() => setActiveTab('tva')}>
                  {isFr ? 'Voir la régularisation' : 'عرض التسوية'}
                </Button>
              </Card>
            )}
            {/* Hero: one answer first (what is left), then what came in and what went out */}
            {(() => {
              const inflow = overview.inflows.totalCollectedCash;
              const outflow = overview.outflows.totalOfficeExpenses;
              const net = overview.result.netOperatingMarginHt;
              // Cancelling entries of earlier periods can make either side negative: the bar only shows what it can
              const [inShare, outShare] = [Math.max(0, inflow), Math.max(0, outflow)];
              const inPct = Math.round((inShare / Math.max(1, inShare + outShare)) * 100);
              return (
                <Card className="p-5 space-y-5">
                  <div className="flex flex-wrap items-end justify-between gap-6">
                    <div>
                      <p className="text-xs font-semibold text-[var(--mute)]">
                        {isFr ? 'Résultat de la période' : 'صافي الفترة'}
                      </p>
                      <div className={`text-3xl font-bold tabular-nums mt-1 ${net >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'}`}>
                        <bdi dir="ltr">{fmt(net)}</bdi>
                      </div>
                      <p className="text-xs text-[var(--mute)] mt-1 max-w-sm leading-snug">
                        {isFr
                          ? 'Encaissements moins charges du cabinet, hors TVA collectée.'
                          : 'المقبوضات ناقص مصاريف المكتب، دون احتساب TVA المحصّلة.'}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 gap-8">
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mute)]">
                          <TrendUp className="w-4 h-4 text-[var(--ok)]" />
                          {isFr ? 'Entré' : 'دخل'}
                        </div>
                        <div className="text-lg font-bold text-[var(--ink)] tabular-nums mt-0.5">
                          <bdi dir="ltr">{fmt(inflow)}</bdi>
                        </div>
                        <div className="text-xs text-[var(--mute)] mt-0.5">
                          {isFr ? 'Études' : 'دراسات'} <bdi dir="ltr">{fmt(overview.inflows.collectedStudyGross)}</bdi>
                          {' · '}
                          {isFr ? 'Chantiers' : 'ورشات'} <bdi dir="ltr">{fmt(overview.inflows.withdrawnWorkshopFees)}</bdi>
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mute)]">
                          <TrendDown className="w-4 h-4 text-[var(--bad)]" />
                          {isFr ? 'Sorti' : 'خرج'}
                        </div>
                        <div className="text-lg font-bold text-[var(--ink)] tabular-nums mt-0.5">
                          <bdi dir="ltr">{fmt(outflow)}</bdi>
                        </div>
                        <div className="text-xs text-[var(--mute)] mt-0.5">
                          {isFr ? 'Fonctionnement' : 'تسيير'} <bdi dir="ltr">{fmt(overview.outflows.generalOperatingExpenses)}</bdi>
                          {' · '}
                          {isFr ? 'Directes' : 'مباشرة'} <bdi dir="ltr">{fmt(overview.outflows.directProjectOfficeCosts)}</bdi>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div
                    role="img"
                    aria-label={
                      inShare + outShare === 0
                        ? isFr ? 'Aucun mouvement sur la période' : 'لا حركة في هذه الفترة'
                        : isFr ? `Entré ${inPct}%, sorti ${100 - inPct}%` : `دخل ${inPct}% — خرج ${100 - inPct}%`
                    }
                    className="h-2.5 w-full rounded-full overflow-hidden flex bg-[var(--line)]"
                  >
                    {inShare + outShare > 0 && (
                      <>
                        <div className="bg-[var(--ok)] h-full" style={{ width: `${inPct}%` }} />
                        <div className="bg-[var(--bad)] h-full" style={{ width: `${100 - inPct}%` }} />
                      </>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5 text-xs text-[var(--mute)]">
                    <span className="inline-flex items-center gap-1.5">
                      <ShieldCheck className="w-4 h-4 text-[var(--ok)] shrink-0" weight="fill" />
                      {isFr
                        ? 'Les fonds en fiducie des chantiers sont isolés à 100 % de ces chiffres.'
                        : 'أمانات الورشات معزولة 100% عن هذه الأرقام.'}
                    </span>
                    <span className="flex flex-wrap items-center gap-x-4 gap-y-1">
                      {overview.inflows.collectedTvaPortion !== 0 && (
                        <span>
                          {isFr ? 'TVA collectée :' : 'TVA محصّلة:'} <bdi dir="ltr">{fmt(overview.inflows.collectedTvaPortion)}</bdi>
                        </span>
                      )}
                      <span>
                        {isFr ? 'Solde brut en caisse :' : 'الصافي الإجمالي بالصندوق:'}{' '}
                        <bdi dir="ltr">{fmt(overview.result.netCashInBox)}</bdi>
                      </span>
                    </span>
                  </div>
                </Card>
              );
            })()}

            <div className="flex flex-wrap items-baseline justify-between gap-3 pt-1">
              <h2 className="text-base font-bold text-[var(--ink)]">{isFr ? 'En attente' : 'ما ينتظر'}</h2>
              <span className="text-xs text-[var(--mute)]">
                {isFr ? 'Total à recouvrer :' : 'إجمالي المستحقات القابلة للتحصيل:'}{' '}
                <bdi dir="ltr" className="font-bold text-[var(--ink)] tabular-nums">
                  {fmt(overview.claims.totalCollectibleClaims)}
                </bdi>
              </span>
            </div>

            {/* Row 2: External Claims Breakdown (3 Cards) */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Bucket A: Active Study Receivables */}
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[var(--ink)]">
                      {isFr ? 'Créances études actives' : 'مستحقات الدراسات الجارية'}
                    </h3>
                    <p className="text-xs text-[var(--mute)]">
                      {overview.claims.activeStudyCount}{' '}
                      {isFr ? 'dossier(s) actif(s)' : 'ملف جارٍ'}
                    </p>
                  </div>
                  <span className="text-base font-bold text-[var(--ink)] tabular-nums">
                    <bdi dir="ltr">{fmt(overview.claims.activeStudyReceivables)}</bdi>
                  </span>
                </div>
                {overview.claims.activeStudyFiles.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--line)]">
                    {overview.claims.activeStudyFiles.slice(0, 4).map((item) => (
                      <button
                        key={item.fileId}
                        type="button"
                        onClick={() => onOpenFileDetail(item.fileId)}
                        className="w-full flex items-center justify-between gap-2 text-xs py-2.5 px-2 rounded-lg hover:bg-[var(--surface-2)] text-start"
                      >
                        <span className="truncate text-[var(--ink-2)]">
                          <span className="font-mono font-semibold text-[var(--brand-text)]">
                            {item.fileCode}
                          </span>{' '}
                          · {item.clientName}
                        </span>
                        <span className="font-semibold text-[var(--ink)] tabular-nums shrink-0">
                          <bdi dir="ltr">{fmt(item.remainingBalance)}</bdi>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)]">
                    {isFr ? 'Aucune créance en attente.' : 'لا توجد مستحقات دراسات معلّقة.'}
                  </p>
                )}
                {overview.claims.pendingQuoteFiles.length > 0 && (
                  <div className="pt-2 border-t border-[var(--line)] text-xs text-[var(--mute)] space-y-1">
                    <p className="flex items-center justify-between gap-2">
                      <span>
                        {isFr ? 'Devis en attente d’acceptation (hors total)' : 'مقايسات لم تُقبل بعد (خارج المجموع)'}
                      </span>
                      <bdi dir="ltr" className="tabular-nums shrink-0">{fmt(overview.claims.pendingQuotesTotal)}</bdi>
                    </p>
                    {overview.claims.pendingQuoteFiles.slice(0, 4).map((item) => (
                      <button
                        key={item.fileId}
                        type="button"
                        onClick={() => onOpenFileDetail(item.fileId)}
                        className="w-full flex items-center justify-between gap-2 py-2 px-2 rounded-lg hover:bg-[var(--surface-2)] text-start"
                      >
                        <span className="truncate">
                          <span className="font-mono">{item.fileCode}</span> · {item.clientName}
                        </span>
                        <bdi dir="ltr" className="tabular-nums shrink-0">{fmt(item.remainingBalance)}</bdi>
                      </button>
                    ))}
                  </div>
                )}
              </Card>

              {/* Bucket B: Deferred Workshop Fees */}
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[var(--ink)]">
                      {isFr ? 'Honoraires chantier non prélevés' : 'أتعاب ورشات مستحقة لم تُسحب'}
                    </h3>
                    <p className="text-xs text-[var(--mute)]">
                      {isFr ? 'Couvert par caisse chantier:' : 'مغطّاة بسيولة الصندوق:'}{' '}
                      <bdi dir="ltr">{fmt(overview.claims.deferredWorkshopCoveredByCash)}</bdi>
                    </p>
                  </div>
                  <span className="text-base font-bold text-[var(--ink)] tabular-nums">
                    <bdi dir="ltr">{fmt(overview.claims.deferredWorkshopFees)}</bdi>
                  </span>
                </div>
                {overview.claims.deferredWorkshopFiles.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--line)]">
                    {overview.claims.deferredWorkshopFiles.slice(0, 4).map((item) => (
                      <button
                        key={item.fileId}
                        type="button"
                        onClick={() => onOpenFileDetail(item.fileId)}
                        className="w-full flex items-center justify-between gap-2 text-xs py-2.5 px-2 rounded-lg hover:bg-[var(--surface-2)] text-start"
                      >
                        <span className="truncate text-[var(--ink-2)]">
                          <span className="font-mono font-semibold text-[var(--brand-text)]">
                            {item.fileCode}
                          </span>{' '}
                          · {item.clientName}
                        </span>
                        <span className="font-semibold text-[var(--ink)] tabular-nums shrink-0">
                          <bdi dir="ltr">{fmt(item.deferredOfficeFee)}</bdi>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)]">
                    {isFr ? 'Aucun honoraire différé.' : 'لا توجد أتعاب متابعة غير مسحوبة.'}
                  </p>
                )}
              </Card>

              {/* Bucket C: Frozen Financial Disputes */}
              <Card className="p-4 space-y-3 border-[var(--bad-line)]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[var(--bad)]">
                      {isFr ? 'Litiges financiers figés' : 'نزاعات مالية مجمّدة'}
                    </h3>
                    <p className="text-xs text-[var(--mute)]">
                      {overview.claims.frozenDisputeCount}{' '}
                      {isFr ? 'dossier(s) en litige' : 'ملف في نزاع'}
                    </p>
                  </div>
                  <span className="text-base font-bold text-[var(--bad)] tabular-nums">
                    <bdi dir="ltr">{fmt(overview.claims.frozenDisputeClaims)}</bdi>
                  </span>
                </div>
                {overview.claims.frozenDisputeFiles.length > 0 ? (
                  <div className="space-y-1.5 pt-2 border-t border-[var(--line)]">
                    {overview.claims.frozenDisputeFiles.slice(0, 3).map((item) => (
                      <button
                        key={item.fileId}
                        type="button"
                        onClick={() => onOpenFileDetail(item.fileId)}
                        className="w-full flex items-center justify-between gap-2 text-xs py-2.5 px-2 rounded-lg hover:bg-[var(--surface-2)] text-start"
                      >
                        <span className="truncate text-[var(--ink-2)]">
                          <span className="font-mono font-semibold text-[var(--bad)]">
                            {item.fileCode}
                          </span>{' '}
                          · {item.clientName}
                        </span>
                        <span className="font-semibold text-[var(--bad)] tabular-nums shrink-0">
                          <bdi dir="ltr">{fmt(item.claimAmount)}</bdi>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[var(--mute)] pt-2 border-t border-[var(--line)]">
                    {isFr ? 'Aucun litige actif.' : 'لا توجد ملفات نزاع مالي حالياً.'}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  {overview.claims.historicalBadDebtTotal > 0 ? (
                    <span className="text-[var(--mute)]">
                      {isFr ? 'Créances irrécouvrables:' : 'ديون متعذرة مسوّاة:'}{' '}
                      <bdi dir="ltr">{fmt(overview.claims.historicalBadDebtTotal)}</bdi>
                    </span>
                  ) : (
                    <span />
                  )}
                  <button
                    type="button"
                    onClick={onNavigateFiles}
                    className="text-[var(--brand-text)] hover:underline font-semibold py-2.5"
                  >
                    {isFr ? 'Voir les dossiers' : 'عرض الملفات'}
                  </button>
                </div>
              </Card>
            </div>

            {/* The other direction: money the office has to give back, never deducted from the claims above */}
            {overview.claims.clientRefundFiles.length > 0 && (
              <Card className="p-4 space-y-3 border-[var(--info-line)]">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-[var(--info)]">
                      {isFr ? 'Remboursements dus aux clients' : 'استرداد مستحق للزبائن'}
                    </h3>
                    <p className="text-xs text-[var(--mute)]">
                      {isFr
                        ? 'Argent encaissé au-delà des honoraires : encore en caisse, à rendre.'
                        : 'مال قُبض فوق الأتعاب: ما زال في الخزينة ويجب إرجاعه.'}
                    </p>
                  </div>
                  <span className="text-base font-bold text-[var(--info)] tabular-nums">
                    <bdi dir="ltr">{fmt(overview.claims.clientRefundsDue)}</bdi>
                  </span>
                </div>
                <div className="space-y-1.5 pt-2 border-t border-[var(--line)]">
                  {overview.claims.clientRefundFiles.map((item) => (
                    <button
                      key={item.fileId}
                      type="button"
                      onClick={() => onOpenFileDetail(item.fileId)}
                      className="w-full flex items-center justify-between gap-2 text-xs py-2.5 px-2 rounded-lg hover:bg-[var(--surface-2)] text-start"
                    >
                      <span className="truncate text-[var(--ink-2)]">
                        <span className="font-mono font-semibold text-[var(--brand-text)]">{item.fileCode}</span>{' '}
                        · {item.clientName}
                      </span>
                      <span className="font-semibold text-[var(--ink)] tabular-nums shrink-0">
                        <bdi dir="ltr">{fmt(item.refundDue)}</bdi>
                      </span>
                    </button>
                  ))}
                </div>
              </Card>
            )}

            {/* Row 3: Tabs */}
            <Card className="p-0 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 border-b border-[var(--line)] bg-[var(--surface-2)]/50">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ['expenses', isFr ? 'Charges de fonctionnement' : 'مصاريف تسيير المكتب'],
                      ['inflows', isFr ? 'Détail des encaissements' : 'تفصيل مداخيل المكتب'],
                      ['tva', isFr ? 'Synthèse TVA & Comptable' : 'ملخص الضريبة (TVA) والمحاسب'],
                    ] as Array<[TreasuryTab, string]>
                  ).map(([tabKey, tabLabel]) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setActiveTab(tabKey)}
                      className={`px-4 py-2.5 text-xs font-bold border-b-2 transition-colors ${
                        activeTab === tabKey
                          ? 'border-[var(--brand)] text-[var(--brand-text)] bg-[var(--surface)] rounded-t-lg'
                          : 'border-transparent text-[var(--mute)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {tabLabel}
                    </button>
                  ))}
                </div>
              </div>

              <div className="p-4 sm:p-5">
                {/* TAB 1: Operating Expenses */}
                {activeTab === 'expenses' && (
                  <div className="space-y-6">
                    {/* Horizontal Category Distribution Bars */}
                    <div className="space-y-2.5">
                      <h4 className="text-xs font-bold text-[var(--ink-2)]">
                        {isFr ? 'Répartition par catégorie' : 'توزيع مصاريف التسيير حسب الفئة'}
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {OFFICE_EXPENSE_CATEGORIES.map((cat) => {
                          const val = overview.outflows.byCategory[cat] || 0;
                          const pct =
                            overview.outflows.generalOperatingExpenses > 0
                              ? Math.max(0, Math.min(100, Math.round((val / overview.outflows.generalOperatingExpenses) * 100)))
                              : 0;
                          return (
                            <div key={cat} className="space-y-1">
                              <div className="flex items-center justify-between text-xs">
                                <span className="text-[var(--ink-2)] font-medium">
                                  {categoryLabels[cat]}
                                </span>
                                <span className="font-semibold text-[var(--ink)] tabular-nums">
                                  <bdi dir="ltr">{fmt(val)}</bdi>{' '}
                                  <span className="text-xs text-[var(--mute)]">({pct}%)</span>
                                </span>
                              </div>
                              <div className="h-2 rounded-full bg-[var(--surface-2)] overflow-hidden">
                                <div
                                  className="h-full rounded-full bg-[var(--brand)] transition-all"
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* Filter & Table */}
                    <div className="space-y-3 pt-4 border-t border-[var(--line)]">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <Funnel className="w-4 h-4 text-[var(--mute)]" />
                          <select
                            value={categoryFilter}
                            onChange={(e) => setCategoryFilter(e.target.value as any)}
                            className="px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)]"
                          >
                            <option value="all">{isFr ? 'Toutes les catégories' : 'كل التصنيفات'}</option>
                            {OFFICE_EXPENSE_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {categoryLabels[c]}
                              </option>
                            ))}
                          </select>
                        </div>
                        <Button variant="primary" size="sm" onClick={openCreateModal}>
                          <Plus className="w-4 h-4" />
                          <span>{isFr ? 'Nouvelle charge' : 'تسجيل مصروف'}</span>
                        </Button>
                      </div>

                      {filteredExpenses.length === 0 ? (
                        <div className="text-center py-8 text-xs text-[var(--mute)]">
                          {isFr
                            ? 'Aucune charge de fonctionnement sur cette période.'
                            : 'لا توجد مصاريف تسيير مسجلة في هذه الفترة.'}
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-xs text-start">
                            <thead>
                              <tr className="border-b border-[var(--line)] text-[var(--mute)]">
                                <th className="py-2 px-2 text-start font-semibold">{isFr ? 'Date' : 'التاريخ'}</th>
                                <th className="py-2 px-2 text-start font-semibold">{isFr ? 'Catégorie' : 'التصنيف'}</th>
                                <th className="py-2 px-2 text-start font-semibold">{isFr ? 'Libellé' : 'البيان'}</th>
                                <th className="py-2 px-2 text-start font-semibold">{isFr ? 'Bénéficiaire' : 'المستفيد'}</th>
                                <th className="py-2 px-2 text-start font-semibold">{isFr ? 'Mode' : 'الدفع'}</th>
                                <th className="py-2 px-2 text-end font-semibold">{isFr ? 'Montant' : 'المبلغ'}</th>
                                <th className="py-2 px-2 text-end font-semibold">{isFr ? 'Actions' : 'إجراءات'}</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--line)]">
                              {filteredExpenses.map((exp) => (
                                <tr key={exp.id} className="hover:bg-[var(--surface-2)]/50">
                                  <td className="py-2.5 px-2 tabular-nums whitespace-nowrap">
                                    {formatDate(exp.date)}
                                  </td>
                                  <td className="py-2.5 px-2">
                                    <Badge variant="neutral">{categoryLabels[exp.category]}</Badge>
                                  </td>
                                  <td className="py-2.5 px-2 font-medium text-[var(--ink)]">
                                    {exp.note}
                                    <LineOrigin line={exp} isFr={isFr} />
                                    {exp.kind !== 'cancellation' && exp.voidedAt && (
                                      <span className="block mt-1 text-xs font-normal text-[var(--mute)]">
                                        {exp.correctedToId
                                          ? isFr ? 'Corrigée le' : 'صُحّح بتاريخ'
                                          : isFr ? 'Annulée le' : 'أُلغي بتاريخ'}{' '}
                                        {formatDate(exp.voidAccountingDate || '')}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2.5 px-2 text-[var(--mute)]">{exp.beneficiary || '—'}</td>
                                  <td className="py-2.5 px-2 text-[var(--mute)]">
                                    {exp.paymentMethod ? paymentMethodLabels[exp.paymentMethod] : '—'}
                                  </td>
                                  <td className="py-2.5 px-2 text-end font-bold text-[var(--bad)] tabular-nums whitespace-nowrap">
                                    <bdi dir="ltr">{fmt(exp.amount)}</bdi>
                                  </td>
                                  <td className="py-2.5 px-2 text-end whitespace-nowrap">
                                    {exp.kind !== 'cancellation' && !exp.voidedAt && <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() => openEditModal(exp)}
                                        title={isFr ? 'Modifier' : 'تعديل'}
                                        className="p-1.5 rounded-lg text-[var(--ink-2)] hover:bg-[var(--surface-2)]"
                                      >
                                        <PencilSimple className="w-3.5 h-3.5" />
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setVoidTarget(exp);
                                          setVoidReason('');
                                        }}
                                        title={isFr ? 'Annuler' : 'إلغاء'}
                                        className="p-1.5 rounded-lg text-[var(--bad)] hover:bg-[var(--bad-bg)]"
                                      >
                                        <Prohibit className="w-3.5 h-3.5" />
                                      </button>
                                    </div>}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

                      {/* Direct Project Office Costs Summary */}
                      {overview.outflows.directCosts.length > 0 && (
                        <div className="pt-4 border-t border-[var(--line)] space-y-2">
                          <h4 className="text-xs font-bold text-[var(--ink-2)]">
                            {isFr
                              ? 'Charges directes liées aux dossiers (automatique)'
                              : 'مصاريف مباشرة مسجلة على الملفات (تلقائياً)'}
                          </h4>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-start">
                              <thead>
                                <tr className="border-b border-[var(--line)] text-[var(--mute)]">
                                  <th className="py-2 px-2 text-start">{isFr ? 'Date' : 'التاريخ'}</th>
                                  <th className="py-2 px-2 text-start">{isFr ? 'Dossier' : 'الملف'}</th>
                                  <th className="py-2 px-2 text-start">{isFr ? 'Libellé' : 'البيان'}</th>
                                  <th className="py-2 px-2 text-end">{isFr ? 'Montant' : 'المبلغ'}</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[var(--line)]">
                                {overview.outflows.directCosts.map((c) => (
                                  <tr key={c.id} className="hover:bg-[var(--surface-2)]/50">
                                    <td className="py-2 px-2 tabular-nums">{formatDate(c.date)}</td>
                                    <td className="py-2 px-2">
                                      <button
                                        type="button"
                                        onClick={() => onOpenFileDetail(c.fileId)}
                                        className="font-mono font-semibold text-[var(--brand-text)] hover:underline"
                                      >
                                        {c.fileCode}
                                      </button>
                                    </td>
                                    <td className="py-2 px-2 text-[var(--ink)]">
                                      {c.title}
                                      <LineOrigin line={c} isFr={isFr} />
                                    </td>
                                    <td className="py-2 px-2 text-end font-semibold text-[var(--bad)] tabular-nums">
                                      <bdi dir="ltr">{fmt(c.amount)}</bdi>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* TAB 2: Income Stream */}
                {activeTab === 'inflows' && (
                  <div className="space-y-3">
                    {overview.inflows.items.length === 0 ? (
                      <div className="text-center py-8 text-xs text-[var(--mute)]">
                        {isFr
                          ? 'Aucun encaissement enregistré sur cette période.'
                          : 'لا توجد مقبوضات مسجلة في هذه الفترة.'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead>
                            <tr className="border-b border-[var(--line)] text-[var(--mute)]">
                              <th className="py-2 px-2 text-start">{isFr ? 'Date' : 'التاريخ'}</th>
                              <th className="py-2 px-2 text-start">{isFr ? 'Source' : 'المصدر'}</th>
                              <th className="py-2 px-2 text-start">{isFr ? 'Dossier' : 'الملف'}</th>
                              <th className="py-2 px-2 text-start">{isFr ? 'Client' : 'الزبون'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'Net HT' : 'الصافي HT'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'TVA' : 'TVA'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'Encaissé' : 'المقبوض'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--line)]">
                            {overview.inflows.items.map((item) => (
                              <tr key={item.id} className="hover:bg-[var(--surface-2)]/50">
                                <td className="py-2.5 px-2 tabular-nums whitespace-nowrap">
                                  {formatDate(item.date)}
                                </td>
                                <td className="py-2.5 px-2">
                                  <Badge variant={item.kind === 'cancellation' ? 'bad' : item.source === 'study_payment' ? 'ok' : item.source === 'study_refund' ? 'warn' : 'info'}>
                                    {item.kind === 'entry' ? sourceLabels[item.source] : `${correctionKindLabel(item.kind, isFr)}: ${sourceLabels[item.source]}`}
                                  </Badge>
                                </td>
                                <td className="py-2.5 px-2">
                                  <button
                                    type="button"
                                    onClick={() => onOpenFileDetail(item.fileId)}
                                    className="font-mono font-semibold text-[var(--brand-text)] hover:underline"
                                  >
                                    {item.fileCode}
                                  </button>
                                  <span className="text-[var(--mute)] ms-1.5">{item.fileTitle}</span>
                                  <LineOrigin line={item} isFr={isFr} />
                                </td>
                                <td className="py-2.5 px-2 text-[var(--ink-2)]">{item.clientName}</td>
                                <td className="py-2.5 px-2 text-end tabular-nums">
                                  <bdi dir="ltr">{fmt(item.netHtAmount)}</bdi>
                                </td>
                                <td className="py-2.5 px-2 text-end tabular-nums text-[var(--warn)]">
                                  {item.tvaAmount !== 0 ? <bdi dir="ltr">{fmt(item.tvaAmount)}</bdi> : '—'}
                                </td>
                                <td className={`py-2.5 px-2 text-end font-bold tabular-nums ${item.grossAmount < 0 ? 'text-[var(--bad)]' : 'text-[var(--ok)]'}`}>
                                  <bdi dir="ltr">{fmt(item.grossAmount)}</bdi>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* TAB 3: TVA & Accountant Summary */}
                {activeTab === 'tva' && (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-xs text-[var(--mute)]">
                        <FileText className="w-4 h-4 text-[var(--brand-text)]" />
                        <span>
                          {isFr
                            ? 'Tableau fiscal des dossiers soumis à la TVA, hors devis non acceptés (prêt pour le comptable).'
                            : 'كشف الملفات الخاضعة للضريبة على القيمة المضافة (TVA)، دون المقايسات غير المقبولة، جاهز للمحاسب.'}
                        </span>
                      </div>
                      <Button variant="secondary" size="sm" onClick={handleExportCsv}>
                        <DownloadSimple className="w-4 h-4" />
                        <span>{isFr ? 'Exporter CSV' : 'تصدير CSV'}</span>
                      </Button>
                    </div>

                    {overview.tvaSummary.files.length === 0 ? (
                      <div className="text-center py-8 text-xs text-[var(--mute)]">
                        {isFr
                          ? 'Aucun dossier soumis à la TVA actuellement.'
                          : 'لا توجد ملفات خاضعة للضريبة (TVA) حالياً.'}
                      </div>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-start">
                          <thead>
                            <tr className="border-b border-[var(--line)] text-[var(--mute)]">
                              <th className="py-2 px-2 text-start">{isFr ? 'Dossier' : 'الملف'}</th>
                              <th className="py-2 px-2 text-start">{isFr ? 'Client' : 'الزبون'}</th>
                              <th className="py-2 px-2 text-center">{isFr ? 'Taux' : 'النسبة'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'Contrat HT' : 'العقد HT'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'Contrat TVA' : 'العقد TVA'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'Contrat TTC' : 'العقد TTC'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'Encaissé TTC' : 'المحصّل TTC'}</th>
                              <th className="py-2 px-2 text-end">{isFr ? 'TVA collectée' : 'TVA المحصّلة'}</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--line)]">
                            {overview.tvaSummary.files.map((row) => (
                              <tr key={row.fileId} className="hover:bg-[var(--surface-2)]/50">
                                <td className="py-2.5 px-2">
                                  <button
                                    type="button"
                                    onClick={() => onOpenFileDetail(row.fileId)}
                                    className="font-mono font-semibold text-[var(--brand-text)] hover:underline"
                                  >
                                    {row.fileCode}
                                  </button>
                                </td>
                                <td className="py-2.5 px-2 text-[var(--ink-2)]">{row.clientName}</td>
                                <td className="py-2.5 px-2 text-center tabular-nums">{row.taxRate}%</td>
                                <td className="py-2.5 px-2 text-end tabular-nums">
                                  <bdi dir="ltr">{fmt(row.contractHt)}</bdi>
                                </td>
                                <td className="py-2.5 px-2 text-end tabular-nums">
                                  <bdi dir="ltr">{fmt(row.contractTva)}</bdi>
                                </td>
                                <td className="py-2.5 px-2 text-end tabular-nums font-semibold">
                                  <bdi dir="ltr">{fmt(row.contractTtc)}</bdi>
                                </td>
                                <td className="py-2.5 px-2 text-end tabular-nums text-[var(--ok)] font-semibold">
                                  <bdi dir="ltr">{fmt(row.collectedTtcInPeriod)}</bdi>
                                </td>
                                <td className="py-2.5 px-2 text-end tabular-nums text-[var(--warn)] font-bold">
                                  <bdi dir="ltr">{fmt(row.collectedTvaInPeriod)}</bdi>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot>
                            <tr className="border-t-2 border-[var(--line)] font-bold bg-[var(--surface-2)]/60">
                              <td colSpan={3} className="py-2.5 px-2">
                                {isFr ? 'Totaux' : 'المجموع'}
                              </td>
                              <td className="py-2.5 px-2 text-end tabular-nums">
                                <bdi dir="ltr">{fmt(overview.tvaSummary.totalContractHt)}</bdi>
                              </td>
                              <td className="py-2.5 px-2 text-end tabular-nums">
                                <bdi dir="ltr">{fmt(overview.tvaSummary.totalContractTva)}</bdi>
                              </td>
                              <td className="py-2.5 px-2 text-end tabular-nums">
                                <bdi dir="ltr">{fmt(overview.tvaSummary.totalContractTtc)}</bdi>
                              </td>
                              <td className="py-2.5 px-2 text-end tabular-nums text-[var(--ok)]">
                                <bdi dir="ltr">{fmt(overview.tvaSummary.totalCollectedTtcInPeriod)}</bdi>
                              </td>
                              <td className="py-2.5 px-2 text-end tabular-nums text-[var(--warn)]">
                                <bdi dir="ltr">{fmt(overview.tvaSummary.totalCollectedTvaInPeriod)}</bdi>
                              </td>
                            </tr>
                          </tfoot>
                        </table>
                      </div>
                    )}
                    {overview.tvaSummary.priorPeriods.count > 0 && (
                      <p className="text-xs text-[var(--ink-2)] leading-relaxed p-3 rounded-lg bg-[var(--warn-bg)] border border-[var(--warn-line)]">
                        {isFr ? 'Dont corrections de périodes antérieures :' : 'منها تصحيحات تخص فترات سابقة:'}{' '}
                        <bdi dir="ltr" className="font-bold">{fmt(overview.tvaSummary.priorPeriods.tva)}</bdi> TVA{' '}
                        ({overview.tvaSummary.priorPeriods.count} {isFr ? 'écriture(s), dont couvertes par une régularisation :' : 'حركة، منها مشمولة بتسوية صادرة:'}{' '}
                        {overview.tvaSummary.priorPeriods.settledCount}).{' '}
                        {isFr
                          ? 'Si elles sont déclarées dans une déclaration rectificative de leur période, ne les comptez pas ici une seconde fois.'
                          : 'إن دخلت في تصريح تصحيحي لفترتها الأصلية فلا تُحتسب هنا مرة ثانية.'}
                      </p>
                    )}
                    <SettlementPanel
                      from={fromDate}
                      to={toDate}
                      data={settlements}
                      isFr={isFr}
                      fmt={fmt}
                      onIssued={loadOverview}
                      onPrint={setPrintedSettlement}
                      onCsv={downloadCsv}
                    />
                  </div>
                )}
              </div>
            </Card>
          </div>

          {/* Dedicated A4 Print View */}
          <div className="print-report hidden print:block p-6 text-black bg-white space-y-5">
            {printedSettlement ? (
              <SettlementPrint settlement={printedSettlement} isFr={isFr} fmt={fmt} settings={settings} />
            ) : (
              <>
            <div className="border-b-2 border-black pb-3 flex items-start justify-between gap-4">
              <div>
                <h1 className="text-lg font-bold">{settings?.officeName || 'مكتب الهندسة المعمارية'}</h1>
                <p className="text-xs text-gray-700">{settings?.address || ''} {settings?.wilaya || ''}</p>
                {fiscalIds && (fiscalIds.rc || fiscalIds.nif || fiscalIds.nis || fiscalIds.ai) && (
                  <p className="text-xs text-gray-700 mt-1">
                    {fiscalIds.rc ? `RC: ${fiscalIds.rc}  ` : ''}
                    {fiscalIds.nif ? `NIF: ${fiscalIds.nif}  ` : ''}
                    {fiscalIds.nis ? `NIS: ${fiscalIds.nis}  ` : ''}
                    {fiscalIds.ai ? `AI: ${fiscalIds.ai}` : ''}
                  </p>
                )}
              </div>
              <div className="text-end">
                <div className="text-base font-bold">
                  {isFr ? 'Bilan Financier & Trésorerie' : 'التقرير المالي وخزينة المكتب'}
                </div>
                <div className="text-xs text-gray-700">
                  {fromDate || toDate
                    ? `${fromDate || '...'} → ${toDate || '...'}`
                    : isFr
                    ? 'Toute la période'
                    : 'كل الفترات'}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-3 text-xs">
              <div className="border border-gray-400 p-2.5 rounded">
                <div className="text-gray-600">{isFr ? 'Encaissements réels' : 'إجمالي المقبوضات'}</div>
                <div className="font-bold text-sm mt-1">
                  <bdi dir="ltr">{fmt(overview.inflows.totalCollectedCash)}</bdi>
                </div>
              </div>
              <div className="border border-gray-400 p-2.5 rounded">
                <div className="text-gray-600">{isFr ? 'Total charges' : 'إجمالي المصاريف'}</div>
                <div className="font-bold text-sm mt-1">
                  <bdi dir="ltr">{fmt(overview.outflows.totalOfficeExpenses)}</bdi>
                </div>
              </div>
              <div className="border border-gray-400 p-2.5 rounded">
                <div className="text-gray-600">{isFr ? 'Résultat net (Hors TVA)' : 'الصافي الحقيقي (بدون TVA)'}</div>
                <div className="font-bold text-sm mt-1">
                  <bdi dir="ltr">{fmt(overview.result.netOperatingMarginHt)}</bdi>
                </div>
              </div>
              <div className="border border-gray-400 p-2.5 rounded">
                <div className="text-gray-600">{isFr ? 'TVA collectée' : 'TVA المحصّلة'}</div>
                <div className="font-bold text-sm mt-1">
                  <bdi dir="ltr">{fmt(overview.inflows.collectedTvaPortion)}</bdi>
                </div>
              </div>
            </div>

            <div>
              <h2 className="text-xs font-bold border-b border-gray-300 pb-1 mb-2">
                {isFr ? 'Charges de fonctionnement par catégorie' : 'تفصيل مصاريف التسيير حسب الفئة'}
              </h2>
              <table className="w-full text-xs border-collapse">
                <tbody>
                  {OFFICE_EXPENSE_CATEGORIES.map((cat) => (
                    <tr key={cat} className="border-b border-gray-200">
                      <td className="py-1">{categoryLabels[cat]}</td>
                      <td className="py-1 text-end font-semibold">
                        <bdi dir="ltr">{fmt(overview.outflows.byCategory[cat] || 0)}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {overview.tvaSummary.priorPeriods.count > 0 && (
              <p className="text-xs">
                {isFr ? 'TVA provenant de corrections de périodes antérieures :' : 'من TVA المحصّلة، تصحيحات تخص فترات سابقة:'}{' '}
                <bdi dir="ltr">{fmt(overview.tvaSummary.priorPeriods.tva)}</bdi>
              </p>
            )}
            {laterLines.length > 0 && (
              <p className="text-xs">
                {isFr
                  ? `${laterLines.length} correction(s) de cette période ont été enregistrées après sa fin et n’y figurent pas.`
                  : `سُجّل بعد نهاية هذه الفترة ${laterLines.length} من قيود التصحيح التي تخصها، وهي غير مدرجة فيها.`}
              </p>
            )}

            {overview.claims.clientRefundsDue > 0 && (
              <p className="text-xs font-semibold">
                {isFr ? 'Remboursements dus aux clients à ce jour :' : 'مستحق للزبائن لم يُرجع (إلى اليوم):'}{' '}
                <bdi dir="ltr">{fmt(overview.claims.clientRefundsDue)}</bdi>
              </p>
            )}

            <div className="text-xs text-gray-600 pt-2 border-t border-gray-300">
              {isFr
                ? 'Note : Les fonds en fiducie des chantiers sont strictement exclus de ce bilan.'
                : 'ملاحظة: أموال أمانات الورشات الخاصة بالملاك معزولة كلياً عن هذا التقرير.'}
            </div>
              </>
            )}
          </div>
        </>
      ) : null}

      {/* Create / Edit Operating Expense Modal */}
      {expenseModalOpen && (
        <div className="fixed inset-0 z-[var(--z-modal)] bg-black/50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-2xl max-w-md w-full p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[var(--ink)]">
                {editingExpense
                  ? isFr
                    ? 'Modifier une charge'
                    : 'تعديل مصروف مكتب'
                  : isFr
                  ? 'Enregistrer une charge de fonctionnement'
                  : 'تسجيل مصروف تسيير للمكتب'}
              </h3>
              <button
                type="button"
                onClick={() => setExpenseModalOpen(false)}
                className="p-1 rounded-lg text-[var(--mute)] hover:bg-[var(--surface-2)]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-[var(--ink-2)] mb-1">
                    {isFr ? 'Date *' : 'التاريخ *'}
                  </label>
                  <DateInput
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-[var(--ink-2)] mb-1">
                    {isFr ? 'Mode de paiement' : 'طريقة الدفع'}
                  </label>
                  <select
                    value={expMethod}
                    onChange={(e) => setExpMethod(e.target.value as OfficePaymentMethod)}
                    className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
                  >
                    {(Object.keys(paymentMethodLabels) as OfficePaymentMethod[]).map((m) => (
                      <option key={m} value={m}>
                        {paymentMethodLabels[m]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-[var(--ink-2)] mb-1">
                  {isFr ? 'Catégorie *' : 'التصنيف *'}
                </label>
                <select
                  value={expCategory}
                  onChange={(e) => setExpCategory(e.target.value as OfficeOperatingExpenseCategory)}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
                >
                  {OFFICE_EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {categoryLabels[c]}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-semibold text-[var(--ink-2)] mb-1">
                  {isFr ? 'Montant (DZD) *' : 'المبلغ (دج) *'}
                </label>
                <input
                  type="number"
                  min={1}
                  required
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                  placeholder="25000"
                  className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] tabular-nums"
                />
                <MoneyInputHint amountDzd={expAmount} className="mt-1" />
              </div>

              <div>
                <label className="block font-semibold text-[var(--ink-2)] mb-1">
                  {isFr ? 'Bénéficiaire (optionnel)' : 'المستفيد (اختياري)'}
                </label>
                <input
                  type="text"
                  value={expBeneficiary}
                  onChange={(e) => setExpBeneficiary(e.target.value)}
                  placeholder={isFr ? 'Ex: Sonelgaz, propriétaire...' : 'مثال: سونلغاز، المؤجر، مطبعة...'}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
                />
              </div>

              <div>
                <label className="block font-semibold text-[var(--ink-2)] mb-1">
                  {isFr ? 'Libellé / Description *' : 'البيان / الوصف *'}
                </label>
                <input
                  type="text"
                  required
                  value={expNote}
                  onChange={(e) => setExpNote(e.target.value)}
                  placeholder={isFr ? 'Ex: Loyer mois de décembre' : 'مثال: كراء المقر لشهر ديسمبر'}
                  className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)]"
                />
              </div>

              {editingExpense && (
                <p className="text-[var(--ink-2)] leading-relaxed">
                  {isFr
                    ? 'Changer la date, la catégorie ou le montant crée une correction datée d’aujourd’hui : la charge d’origine et sa période ne changent pas.'
                    : 'تغيير التاريخ أو التصنيف أو المبلغ يُسجل تصحيحًا بتاريخ اليوم، ويبقى المصروف الأصلي وفترته كما هما.'}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setExpenseModalOpen(false)}>
                  {isFr ? 'Annuler' : 'إلغاء'}
                </Button>
                <Button type="submit" variant="primary" size="sm" disabled={isSubmitting}>
                  {isSubmitting ? (isFr ? 'Enregistrement...' : 'جارٍ الحفظ...') : isFr ? 'Enregistrer' : 'حفظ'}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Void Confirmation Modal */}
      {voidTarget && (
        <div className="fixed inset-0 z-[var(--z-modal)] bg-black/50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-[var(--surface)] border border-[var(--line)] rounded-2xl max-w-sm w-full p-5 shadow-xl space-y-4">
            <h3 className="text-base font-bold text-[var(--bad)]">
              {isFr ? 'Annuler cette charge' : 'إلغاء مصروف التسيير'}
            </h3>
            <p className="text-xs text-[var(--ink-2)]">
              {voidTarget.note} — <bdi dir="ltr">{fmt(voidTarget.amount)}</bdi>
            </p>
            <p className="text-xs text-[var(--mute)] leading-relaxed">
              {isFr
                ? 'L’annulation compte aujourd’hui ; la période de la charge ne change pas.'
                : 'يُحسب الإلغاء بتاريخ اليوم، وتبقى فترة المصروف كما هي.'}
            </p>
            <div>
              <label className="block text-xs font-semibold text-[var(--ink-2)] mb-1">
                {isFr ? 'Motif d’annulation (optionnel)' : 'سبب الإلغاء (اختياري)'}
              </label>
              <input
                type="text"
                value={voidReason}
                onChange={(e) => setVoidReason(e.target.value)}
                className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-xs text-[var(--ink)]"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => setVoidTarget(null)}>
                {isFr ? 'Fermer' : 'تراجع'}
              </Button>
              <Button type="button" variant="danger" size="sm" disabled={isSubmitting} onClick={handleConfirmVoid}>
                {isFr ? 'Confirmer l’annulation' : 'تأكيد الإلغاء'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
