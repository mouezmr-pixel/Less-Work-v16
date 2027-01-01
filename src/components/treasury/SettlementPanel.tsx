import React, { useState } from 'react';
import { DownloadSimple, Printer, Scales } from '@phosphor-icons/react';
import { AccountingLineInfo, PeriodCorrectionLine, PeriodFigures, PeriodSettlement, PeriodSettlementDraft, Settings } from '../../types/index.ts';
import { api } from '../../services/api.ts';
import { useToast } from '../ui/Toast.tsx';
import { Badge } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { formatDate } from '../../utils/format.ts';
import { getAlgeriaTodayIso } from '../../utils/money.ts';

type Fmt = (amount: number | null | undefined) => string;

const FIGURES: (keyof PeriodFigures)[] = ['ttc', 'ht', 'tva', 'withdrawals', 'expenses', 'netCash'];
const figureLabels = (isFr: boolean): Record<keyof PeriodFigures, string> =>
  isFr
    ? {
        ttc: 'Encaissé études TTC', ht: 'Encaissé études HT', tva: 'TVA collectée',
        withdrawals: 'Honoraires chantier prélevés', expenses: 'Charges du cabinet', netCash: 'Solde net en caisse',
      }
    : {
        ttc: 'مقبوض الدراسات TTC', ht: 'مقبوض الدراسات HT', tva: 'TVA المحصّلة',
        withdrawals: 'أتعاب الورشات المسحوبة', expenses: 'مصاريف المكتب', netCash: 'صافي الصندوق',
      };

const lineSourceLabels = (isFr: boolean): Record<PeriodCorrectionLine['source'], string> =>
  isFr
    ? {
        study_payment: 'Honoraires étude', study_refund: 'Remboursement client', workshop_withdrawal: 'Prélèvement chantier',
        office_expense: 'Charge du cabinet', direct_cost: 'Charge directe',
      }
    : {
        study_payment: 'دفعة دراسة', study_refund: 'إرجاع للزبون', workshop_withdrawal: 'اقتطاع ورشة',
        office_expense: 'مصروف مكتب', direct_cost: 'مصروف مباشر',
      };

export const correctionKindLabel = (kind: AccountingLineInfo['kind'], isFr: boolean) =>
  kind === 'cancellation' ? (isFr ? 'Annulation' : 'إلغاء') : isFr ? 'Correction' : 'تصحيح';

/** Freezing a period does not settle the tax question (rule 6 of decision 10): said wherever a settlement is shown. */
export const taxNotice = (isFr: boolean) =>
  isFr
    ? 'Les chiffres de la période restent tels qu’enregistrés. Cela ne dispense pas d’une déclaration rectificative si la réglementation l’exige : à vérifier avec le comptable.'
    : 'أرقام الفترة تبقى كما سُجلت. هذا لا يعفي من التصريح التصحيحي إذا كان مطلوبًا وفق القواعد المعمول بها: تحقّق من ذلك مع المحاسب.';

/** Under a cancellation or a correction: the entry it concerns, its day, the reason and the settlement that covers it. */
export const LineOrigin: React.FC<{ line: AccountingLineInfo; isFr: boolean }> = ({ line, isFr }) => {
  if (line.kind === 'entry') return null;
  return (
    <div className="mt-1 text-xs text-[var(--mute)] leading-relaxed">
      <span>
        {correctionKindLabel(line.kind, isFr)} · {isFr ? 'écriture du' : 'الأصل بتاريخ'} {formatDate(line.originalDate || '')}
        {line.originalReceiptNo && <> · <bdi dir="ltr">{line.originalReceiptNo}</bdi></>}
      </span>
      {line.movementDate && line.movementDate !== line.originalDate && (
        <span> · {isFr ? 'date réelle' : 'تاريخ الحركة'} {formatDate(line.movementDate)}</span>
      )}
      {line.reason && <span className="block">{line.reason}</span>}
      {line.settlementNumber && (
        <span className="block">
          {isFr ? 'Régularisation' : 'مشمول بالتسوية'} <bdi dir="ltr">{line.settlementNumber}</bdi>
        </span>
      )}
    </div>
  );
};

/** One settlement, a draft or an issued one: figures, every line behind them, and what the old rule already changed. */
const SettlementBody: React.FC<{ settlement: PeriodSettlementDraft; isFr: boolean; fmt: Fmt }> = ({ settlement, isFr, fmt }) => {
  const labels = figureLabels(isFr);
  const sources = lineSourceLabels(isFr);
  const amount = (n: number) => <bdi dir="ltr">{fmt(n)}</bdi>;
  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full text-xs text-start">
          <thead>
            <tr className="border-b border-[var(--line)] text-[var(--mute)]">
              <th className="py-2 px-2 text-start">{isFr ? 'Rubrique' : 'البند'}</th>
              <th className="py-2 px-2 text-end">{isFr ? 'Période telle qu’enregistrée' : 'الفترة كما سُجلت'}</th>
              <th className="py-2 px-2 text-end">{isFr ? 'Corrections ultérieures' : 'تصحيحات لاحقة'}</th>
              <th className="py-2 px-2 text-end">{isFr ? 'Après régularisation' : 'بعد التسوية'}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line)]">
            {FIGURES.map((k) => (
              <tr key={k} data-figure={k}>
                <td className="py-2 px-2 text-[var(--ink)]">{labels[k]}</td>
                <td className="py-2 px-2 text-end tabular-nums whitespace-nowrap">{amount(settlement.reported[k])}</td>
                <td className="py-2 px-2 text-end tabular-nums whitespace-nowrap font-semibold">{settlement.effect[k] === 0 ? '—' : amount(settlement.effect[k])}</td>
                <td className="py-2 px-2 text-end tabular-nums whitespace-nowrap font-bold">{amount(settlement.adjusted[k])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {settlement.lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-start">
            <thead>
              <tr className="border-b border-[var(--line)] text-[var(--mute)]">
                <th className="py-2 px-2 text-start">{isFr ? 'Enregistré le' : 'سُجل بتاريخ'}</th>
                <th className="py-2 px-2 text-start min-w-[11rem]">{isFr ? 'Écriture' : 'الحركة'}</th>
                <th className="py-2 px-2 text-start">{isFr ? 'Écriture d’origine' : 'الحركة الأصلية'}</th>
                <th className="py-2 px-2 text-end">{isFr ? 'Montant' : 'المبلغ'}</th>
                <th className="py-2 px-2 text-end">TVA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]">
              {settlement.lines.map((l) => (
                <tr key={l.id}>
                  <td className="py-2 px-2 tabular-nums whitespace-nowrap">{formatDate(l.date)}</td>
                  <td className="py-2 px-2">
                    {correctionKindLabel(l.kind, isFr)} · {sources[l.source]}
                    <span className="block text-[var(--mute)]">{[l.fileCode, l.label, l.reason].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="py-2 px-2">
                    {formatDate(l.originalDate)}
                    <span className="block text-[var(--mute)]">
                      <bdi dir="ltr" className="break-all">{l.originalReceiptNo || l.originalId}</bdi>
                    </span>
                  </td>
                  <td className="py-2 px-2 text-end tabular-nums font-semibold whitespace-nowrap">{amount(l.amount)}</td>
                  <td className="py-2 px-2 text-end tabular-nums whitespace-nowrap">{l.tva === 0 ? '—' : amount(l.tva)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {settlement.legacyChanges.length > 0 && (
        <div className="text-xs space-y-1">
          <p className="font-bold text-[var(--ink)]">
            {isFr
              ? 'Annulations faites selon l’ancienne règle : déjà retirées de la période, qui a pu être déclarée avant.'
              : 'إلغاءات سُجلت بالقاعدة القديمة: حُذف أثرها من هذه الفترة نفسها، وقد تكون صُرّح بها قبل ذلك.'}
          </p>
          <ul className="space-y-1 text-[var(--ink-2)]">
            {settlement.legacyChanges.map((c) => (
              <li key={c.originalId}>
                {formatDate(c.date)} · {sources[c.source]} {isFr ? 'du' : 'بتاريخ'} {formatDate(c.originalDate)} ·{' '}
                {[c.fileCode, c.label].filter(Boolean).join(' · ')} · {amount(c.amount)}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="text-xs text-[var(--ink-2)] leading-relaxed">{taxNotice(isFr)}</p>
    </div>
  );
};

/** The issued settlement on paper, in the print area of the treasury page. */
export const SettlementPrint: React.FC<{ settlement: PeriodSettlement; isFr: boolean; fmt: Fmt; settings: Settings | null }> = ({
  settlement,
  isFr,
  fmt,
  settings,
}) => (
  <>
    <div className="border-b-2 border-black pb-3 flex items-start justify-between gap-4">
      <div>
        <h1 className="text-lg font-bold">{settings?.officeName || 'مكتب الهندسة المعمارية'}</h1>
        {settings?.fiscalIds?.nif && <p className="text-xs">NIF: {settings.fiscalIds.nif}</p>}
      </div>
      <div className="text-end text-xs space-y-0.5">
        <p className="text-base font-bold">{isFr ? 'Régularisation d’une période antérieure' : 'تسوية فترة سابقة'}</p>
        <p><bdi dir="ltr">{settlement.number}</bdi></p>
        <p>{isFr ? 'Période' : 'الفترة'}: {formatDate(settlement.from)} – {formatDate(settlement.to)}</p>
        <p>{isFr ? 'Émise le' : 'صدرت في'} {formatDate(getAlgeriaTodayIso(new Date(settlement.issuedAt)))} · {settlement.issuedBy}</p>
        {settlement.replaces && <p>{isFr ? 'Remplace' : 'تحل محل'} <bdi dir="ltr">{settlement.replaces}</bdi></p>}
      </div>
    </div>
    <SettlementBody settlement={settlement} isFr={isFr} fmt={fmt} />
    {settlement.note && <p className="text-xs">{isFr ? 'Note' : 'ملاحظة'}: {settlement.note}</p>}
  </>
);

/** Rows of an issued settlement for the accountant's spreadsheet, in dinars. */
function settlementRows(s: PeriodSettlement, isFr: boolean): string[][] {
  const labels = figureLabels(isFr);
  const sources = lineSourceLabels(isFr);
  return [
    [isFr ? 'Régularisation' : 'تسوية فترة سابقة', s.number],
    [isFr ? 'Période' : 'الفترة', `${s.from} -> ${s.to}`],
    [isFr ? 'Émise le' : 'صدرت في', s.issuedAt, s.issuedBy],
    ...(s.replaces ? [[isFr ? 'Remplace' : 'تحل محل', s.replaces]] : []),
    ...(s.note ? [[isFr ? 'Note' : 'ملاحظة', s.note]] : []),
    [],
    isFr ? ['Rubrique', 'Enregistré', 'Corrections', 'Après régularisation'] : ['البند', 'كما سُجل', 'تصحيحات لاحقة', 'بعد التسوية'],
    ...FIGURES.map((k) => [labels[k], String(s.reported[k]), String(s.effect[k]), String(s.adjusted[k])]),
    [],
    isFr
      ? ['Enregistré le', 'Nature', 'Type', 'Dossier', 'Libellé', 'Date d’origine', 'Écriture d’origine', 'Écriture', 'Montant', 'HT', 'TVA', 'Motif']
      : ['سُجل بتاريخ', 'العملية', 'النوع', 'الملف', 'البيان', 'تاريخ الأصل', 'الحركة الأصلية', 'معرف القيد', 'المبلغ', 'HT', 'TVA', 'السبب'],
    ...s.lines.map((l) => [
      l.date, correctionKindLabel(l.kind, isFr), sources[l.source], l.fileCode || '', l.label, l.originalDate,
      l.originalReceiptNo || l.originalId, l.id, String(l.amount), String(l.ht), String(l.tva), l.reason || '',
    ]),
    [],
    ...s.legacyChanges.map((c) => [
      c.date, isFr ? 'Ancienne règle' : 'إلغاء بالقاعدة القديمة', sources[c.source], c.fileCode || '', c.label, c.originalDate, c.originalId, '', String(c.amount),
    ]),
    [taxNotice(isFr)],
  ];
}

export interface SettlementPanelProps {
  from: string;
  to: string;
  /** Null when the selected period has no start, no end, or is not over. */
  data: { current: PeriodSettlementDraft; issued: PeriodSettlement[] } | null;
  isFr: boolean;
  fmt: Fmt;
  onIssued: () => Promise<void> | void;
  onPrint: (s: PeriodSettlement) => void;
  onCsv: (rows: string[][], fileName: string) => void;
}

/** Separate settlement of a finished period (decision 10). It states; it never changes the period or moves money. */
export const SettlementPanel: React.FC<SettlementPanelProps> = ({ from, to, data, isFr, fmt, onIssued, onPrint, onCsv }) => {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [isIssuing, setIsIssuing] = useState(false);

  const issue = async () => {
    setIsIssuing(true);
    try {
      const { settlement } = await api.issuePeriodSettlement({ from, to, note: note.trim() || undefined });
      toast.success(isFr ? `Régularisation ${settlement.number} émise` : `صدرت التسوية ${settlement.number}`);
      setNote('');
      await onIssued();
    } catch (err: any) {
      toast.error(err?.message || (isFr ? 'Échec de l’émission' : 'تعذر إصدار التسوية'));
    } finally {
      setIsIssuing(false);
    }
  };

  const ofPeriod = (data?.issued || []).filter((s) => s.from === from && s.to === to);
  const others = (data?.issued || []).filter((s) => !(s.from === from && s.to === to));
  const covered = new Set(ofPeriod[0]?.lines.map((l) => l.id));
  const isNew = Boolean(data?.current.lines.some((l) => !covered.has(l.id)));

  return (
    <section className="pt-5 border-t border-[var(--line)] space-y-4" aria-labelledby="settlement-title">
      <div className="flex items-start gap-2">
        <Scales className="w-5 h-5 text-[var(--brand-text)] shrink-0" />
        <div>
          <h3 id="settlement-title" className="text-sm font-bold text-[var(--ink)]">
            {isFr ? 'Régularisation d’une période passée' : 'تسوية فترة سابقة'}
          </h3>
          <p className="text-xs text-[var(--mute)] leading-relaxed">
            {isFr
              ? 'Une annulation ou une correction compte le jour où elle est faite. La période d’origine ne change pas ; ce relevé montre l’effet sur elle.'
              : 'الإلغاء أو التصحيح يُحسب يوم تسجيله، ولا تتغير الفترة الأصلية. يبيّن هذا الكشف أثره عليها.'}
          </p>
        </div>
      </div>

      {!data ? (
        <p className="text-xs text-[var(--ink-2)]">
          {isFr ? 'Choisissez une période terminée, avec un début et une fin.' : 'اختر فترة منتهية لها بداية ونهاية.'}
        </p>
      ) : (
        <>
          {data.current.lines.length === 0 && data.current.legacyChanges.length === 0 ? (
            <p className="text-xs text-[var(--ink-2)]">
              {isFr ? 'Aucune correction ultérieure ne concerne cette période.' : 'لا توجد تصحيحات لاحقة تخص هذه الفترة.'}
            </p>
          ) : (
            <SettlementBody settlement={data.current} isFr={isFr} fmt={fmt} />
          )}
          {isNew && (
            <div className="flex flex-wrap items-end gap-2">
              <label className="flex-1 min-w-[14rem] text-xs font-semibold text-[var(--ink-2)]">
                {isFr ? 'Note (optionnel)' : 'ملاحظة (اختياري)'}
                <input
                  type="text"
                  value={note}
                  maxLength={1000}
                  onChange={(e) => setNote(e.target.value)}
                  className="mt-1 w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] text-[var(--ink)] font-normal"
                />
              </label>
              <Button type="button" variant="primary" size="sm" disabled={isIssuing} onClick={issue}>
                {isFr ? 'Émettre la régularisation' : 'إصدار التسوية'}
              </Button>
            </div>
          )}
          {[...ofPeriod, ...others].length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[var(--ink-2)]">{isFr ? 'Régularisations émises' : 'التسويات الصادرة'}</h4>
              <ul className="divide-y divide-[var(--line)] border border-[var(--line)] rounded-lg">
                {[...ofPeriod, ...others].map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs">
                    <span className="text-[var(--ink)]">
                      <bdi dir="ltr" className="font-mono font-semibold">{s.number}</bdi>{' '}
                      · {formatDate(s.from)} – {formatDate(s.to)}
                      <span className="block text-[var(--mute)]">
                        {isFr ? 'Émise le' : 'صدرت في'} {formatDate(getAlgeriaTodayIso(new Date(s.issuedAt)))} · {s.issuedBy} · TVA{' '}
                        <bdi dir="ltr">{fmt(s.effect.tva)}</bdi>
                        {s.note ? ` · ${s.note}` : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      {ofPeriod[0]?.id === s.id && <Badge variant="ok">{isFr ? 'Dernière' : 'الأحدث لهذه الفترة'}</Badge>}
                      <Button type="button" variant="secondary" size="sm" onClick={() => onPrint(s)}>
                        <Printer className="w-4 h-4" />
                        <span>{isFr ? 'Imprimer' : 'طباعة'}</span>
                      </Button>
                      <Button type="button" variant="secondary" size="sm" onClick={() => onCsv(settlementRows(s, isFr), `${s.number}.csv`)}>
                        <DownloadSimple className="w-4 h-4" />
                        <span>CSV</span>
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
};
