import type { AppDatabase } from './db.ts';
import type { Addendum, FileItem, PeriodLegacyChange } from '../types/index.ts';
import type { TransactionRecord } from '../utils/money.ts';
import { formatMoneyLTR } from '../utils/format.ts';
import { computeFundSummary } from '../utils/fund.ts';
import { computeFileObligations, isCancelledFile } from '../utils/rules.ts';
import { computePeriodSettlement } from '../utils/treasury.ts';

/**
 * Old debts of the office towards its clients, for a person to check one by one before anything is paid. Reads a copy
 * of the data and returns text: it records no refund, changes no file and contacts nobody.
 */

/** One movement of a file. Cancelled entries and their reversals are listed too, with no effect on the money kept. */
export interface ClientDueLine {
  id: string;
  date: string;
  /** The day it was typed in, when it is known and is not `date`. */
  recordedOn: string;
  type: string;
  receiptNo: string;
  /** The amount written on the entry. */
  nominal: number;
  /** What it adds to the money kept from the client: the amounts of a file add up to what the office holds. */
  amount: number;
  state: string;
  /** Receipt number (or id) of the entry it cancels or corrects. */
  linkedTo: string;
  reason: string;
}

export interface FeeChangeNote {
  date: string;
  text: string;
}

export interface ClientDueRow {
  code: string;
  title: string;
  clientName: string;
  clientPhone: string;
  fileState: string;
  /** `confirmed`: the records alone explain the debt. Any doubt makes it `review`, and `checks` says which. */
  status: 'confirmed' | 'review';
  agreedFee: number;
  received: number;
  refunded: number;
  due: number;
  /** True when the app showed no surplus at all: the fee was 0 (defect S-98). */
  hiddenBefore: boolean;
  /** The day the surplus appeared: the addendum that lowered the fee, else the last payment. */
  since: string;
  cause: string;
  checks: string[];
  ledger: ClientDueLine[];
  feeChanges: FeeChangeNote[];
}

interface Sum {
  due: number;
  count: number;
}

export interface ClientDuesReport {
  rows: ClientDueRow[];
  totals: Sum & { confirmed: Sum; review: Sum; hidden: Sum };
  // Listed apart, never added to the totals
  undefinedFee: { code: string; clientName: string; received: number; feeChanges: FeeChangeNote[] }[];
  orphans: { fileId: string; clientName: string; kept: number; movements: number }[];
  closedFunds: { code: string; clientName: string; cash: number; deferredFee: number }[];
  /** Entries cancelled under the old rule after the end of their quarter: that quarter's report already changed. */
  legacyChanges: (PeriodLegacyChange & { from: string; to: string })[];
  /** How much was read, to compare with the app. */
  read: { files: number; clients: number; movements: number; lastMovement: string };
}

/** The data of a backup, as stored. Nothing in it is changed. */
type Data = Pick<
  AppDatabase,
  'files' | 'clients' | 'transactions' | 'addenda' | 'fundEntries' | 'officeExpenses' | 'periodSettlements' | 'settings' | 'auditLogs'
>;

const MENTIONS_REFUND = /رجع|رجاع|استرد|رُدّ|رد المبلغ|أعيد|rembours|rendu/i;
const STATE: Partial<Record<FileItem['status'], string>> = { closed: 'مغلق', disputed: 'مجمد بسبب نزاع' };
const TYPE: Record<TransactionRecord['type'], string> = {
  payment: 'دفعة', refund: 'إرجاع للزبون', reversal: 'قيد إلغاء', write_off: 'شطب دين', invoice: 'فاتورة',
};
const day = (s: string | undefined) => (s || '').slice(0, 10);
/** By the hour when both are known, else by the day. */
const isAfter = (a: string, b: string) => (a.length > 10 && b.length > 10 ? a > b : day(a) > day(b));
const sumOf = (list: { due: number }[]): Sum => ({ due: list.reduce((a, r) => a + r.due, 0), count: list.length });

/** A file that is not a whole backup must stop the report: read as "nothing is owed", it would be believed. */
export function assertBackupData(data: any): asserts data is Data {
  const missing = ['files', 'clients', 'transactions', 'addenda', 'fundEntries'].filter((k) => !Array.isArray(data?.[k]));
  if (missing.length) throw new Error(`هذا ليس نسخة احتياطية كاملة. ينقصه: ${missing.join('، ')}`);
  if (data.files.length === 0) throw new Error('النسخة لا تحوي أي ملف.');
  // Text instead of a number would be glued, not added
  const broken =
    data.files.filter((f: any) => !f?.id || (f.fee_total != null && typeof f.fee_total !== 'number')).length +
    data.transactions.filter((t: any) => !t?.id || typeof t.amountMinor !== 'number').length +
    data.addenda.filter((a: any) => typeof a?.date !== 'string').length;
  if (broken) throw new Error(`في النسخة ${broken} سجل غير سليم (مبلغ أو تاريخ أو معرّف)، فلم يُحسب شيء.`);
}

const isValidEntry = (t: TransactionRecord) => Number.isInteger(t.amountMinor) && t.amountMinor > 0 && /^\d{4}-\d{2}-\d{2}/.test(t.date || '');

function ledgerOf(txs: TransactionRecord[]): ClientDueLine[] {
  const byId = new Map(txs.map((t) => [t.id, t]));
  const reversalOf = new Map(txs.filter((t) => t.type === 'reversal').map((t) => [t.reversalOfTransactionId, t]));
  const nameOf = (id: string | undefined) => (id ? byId.get(id)?.receiptNo || id : '');
  return [...txs]
    .sort((a, b) => day(a.date).localeCompare(day(b.date)) || Number(a.type === 'reversal') - Number(b.type === 'reversal'))
    .map((t) => {
      const reversal = reversalOf.get(t.id);
      const sign = reversal ? 0 : t.type === 'payment' ? 1 : t.type === 'refund' ? -1 : 0;
      const recorded = day(t.recordedAt || t.accountingDate);
      return {
        id: t.id,
        date: day(t.date),
        recordedOn: recorded !== day(t.date) ? recorded : '',
        type: TYPE[t.type] || t.type,
        receiptNo: t.receiptNo || '',
        nominal: t.amountMinor,
        amount: sign * t.amountMinor || 0,
        state: reversal
          ? `${t.correctedToTransactionId ? 'مصححة' : 'ملغاة'} في ${day(reversal.date)}`
          : sign
            ? t.correctedFromTransactionId ? 'محسوبة (بعد تصحيح)' : 'محسوبة'
            : 'لا تحرك المال',
        linkedTo: nameOf(t.reversalOfTransactionId || t.correctedFromTransactionId),
        reason: [t.reversalReason, t.type === 'reversal' ? '' : t.notes].filter(Boolean).join(' · '),
      };
    });
}

/** What the records say about the fee of a file, oldest first: addenda, then the changes only the audit log knows. */
function feeChangesOf(file: FileItem, addenda: Addendum[], auditLogs: Data['auditLogs']): FeeChangeNote[] {
  const notes = addenda.map((a) => ({
    date: day(a.date),
    text: `ملحق: من ${formatMoneyLTR(a.previousFeeTotal)} إلى ${formatMoneyLTR(a.newFeeTotal)}${a.reason ? ` · ${a.reason}` : ''}`,
  }));
  for (const log of auditLogs || []) {
    if (log.entityId === 'migration-step-a') {
      const codes = String(log.details || '').split(':').at(-1)!.split(/[,،]/).map((c) => c.trim());
      if (codes.includes(file.code)) notes.push({ date: day(log.timestamp), text: 'مسح الخادم أتعاب هذا الملف عند تشغيله (خلل في نسخة سابقة)' });
    } else if (log.entityId === file.id && /أتعاب|التخفيض|المساحة\/السعر|الضريبة|إلغاء وأرشفة/.test(log.action || '')) {
      notes.push({ date: day(log.timestamp), text: `${log.action}: ${log.details}` });
    }
  }
  return notes.sort((a, b) => a.date.localeCompare(b.date));
}

/** Everything in the records that a debt could be wrong about. Empty: they explain it without a doubt. */
function doubtsOf(file: FileItem, txs: TransactionRecord[], changes: Addendum[], held: number, hasClient: boolean): string[] {
  const doubts: string[] = [];
  const fee = Number(file.fee_total) || 0;
  const cuts = changes.filter((a) => a.newFeeTotal < a.previousFeeTotal);

  if (file.kind !== 'workshop' && Number(file.fee_ht ?? file.fee_total ?? 0) === 0 && Number(file.grossAmountHt) > 0 && !cuts.length) {
    doubts.push(
      `أتعاب الملف 0 ومبلغها الأصلي ${formatMoneyLTR(Number(file.grossAmountHt))} دون ملحق: قد يكون خللًا قديمًا مسحها، لا تنازلًا. صحّح الأتعاب أولًا، فقد لا يكون الدين موجودًا.`
    );
  }
  if (!cuts.length) {
    doubts.push('لا يوجد ملحق معتمد خفّض الأتعاب: السجلات لا تفسر الفائض.');
  } else {
    if (changes.at(-1)!.newFeeTotal !== fee) doubts.push(`أتعاب الملف اليوم لا تطابق آخر ملحق معتمد (${formatMoneyLTR(changes.at(-1)!.newFeeTotal)}).`);
    const highest = Math.max(fee, ...changes.flatMap((a) => [a.previousFeeTotal, a.newFeeTotal]));
    if (held > highest) doubts.push(`المقبوض أكبر من أي أتعاب سُجلت للملف (${formatMoneyLTR(highest)}): قد تكون دفعة خاطئة أو مسجلة على ملف آخر.`);
  }

  const reversals = txs.filter((t) => t.type === 'reversal');
  const cancelled = new Set(reversals.map((t) => t.reversalOfTransactionId));
  const live = txs.filter((t) => t.type !== 'reversal' && !cancelled.has(t.id));
  const lastCut = cuts.at(-1);
  if (lastCut && live.some((t) => t.type === 'payment' && isAfter(t.recordedAt || t.accountingDate || t.date, lastCut.date))) {
    doubts.push(`دفعة سُجلت بعد آخر خفض للأتعاب (${day(lastCut.date)}) رغم وجود فائض: قد تكون خطأ في التسجيل.`);
  }
  if (txs.some((t) => t.clientId && t.clientId !== file.clientId)) doubts.push('حركة مسجلة باسم زبون آخر: تأكد لمن يُرجع المال.');
  const ids = new Set(txs.map((t) => t.id));
  if (cancelled.size < reversals.length) doubts.push('حركة أُلغيت أكثر من مرة (حُسب إلغاء واحد).');
  if (reversals.some((t) => !ids.has(t.reversalOfTransactionId || ''))) doubts.push('قيد إلغاء يشير إلى حركة غير موجودة في الملف.');
  if (ids.size < txs.length) doubts.push('حركتان بالمعرّف نفسه.');
  if (txs.some((t) => !isValidEntry(t))) doubts.push('حركة بمبلغ أو تاريخ غير صالح.');
  if (live.some((t) => t.isVoidedPair)) doubts.push('حركة موسومة كملغاة ولا يوجد قيد إلغاء لها.');

  const seen = new Set<string>();
  for (const t of live.filter((x) => x.type === 'payment')) {
    const key = `${day(t.date)} ${t.amountMinor}`;
    if (seen.has(key)) {
      doubts.push(`دفعتان بالمبلغ نفسه في اليوم نفسه (${formatMoneyLTR(t.amountMinor)}، ${day(t.date)}): تأكد أنهما ليستا دفعة واحدة سُجلت مرتين.`);
      break;
    }
    seen.add(key);
  }
  for (const t of txs.filter((x) => x.type === 'refund' && cancelled.has(x.id))) {
    doubts.push(`إرجاع ${formatMoneyLTR(t.amountMinor)} بتاريخ ${day(t.date)} أُلغي قيده: تأكد أن المال لم يُسلَّم فعلًا.`);
  }
  const notes = [...live.filter((t) => t.type !== 'refund').map((t) => t.notes), ...cuts.map((a) => a.reason), file.closeNote, file.nextStep];
  if (notes.some((t) => t && MENTIONS_REFUND.test(t))) doubts.push('ملاحظة في الملف تذكر إرجاعًا: تأكد أن المال لم يُرجع نقدًا دون تسجيل.');
  if (file.status === 'disputed') doubts.push('الملف مجمد بسبب نزاع: لا تُرجع قبل حله.');
  if (!hasClient) doubts.push('الزبون غير موجود في النسخة.');
  return doubts;
}

export function buildClientDuesReport(data: Data): ClientDuesReport {
  const clients = new Map((data.clients || []).map((c) => [c.id, c]));
  const nameOf = (id: string) => clients.get(id)?.name || '—';
  const txsByFile = new Map<string, TransactionRecord[]>();
  for (const t of data.transactions || []) txsByFile.set(t.fileId, [...(txsByFile.get(t.fileId) || []), t]);

  const rows: ClientDueRow[] = [];
  const undefinedFee: ClientDuesReport['undefinedFee'] = [];
  const closedFunds: ClientDuesReport['closedFunds'] = [];
  for (const file of data.files || []) {
    const txs = txsByFile.get(file.id) || [];
    txsByFile.delete(file.id);
    const balance = computeFileObligations(file, txs);

    const entries = (data.fundEntries || []).filter((e) => e.fileId === file.id);
    if (file.status === 'closed' && entries.length) {
      const fund = computeFundSummary(entries, { file, monthCountingMethod: data.settings?.monthCountingMethod });
      if (fund.actualCashInFund > 0) {
        closedFunds.push({ code: file.code, clientName: nameOf(file.clientId), cash: fund.actualCashInFund, deferredFee: Math.max(0, fund.deferredOfficeFee) });
      }
    }

    // Not `settlementStatus`: on a cancelled file it reads "settled" even when nobody knows what the fee was
    const isUndefined = balance.amountDue === null && balance.totalPaid > 0;
    if (!isUndefined && balance.overpaidAmount <= 0) continue;
    // An addendum never sets the office fee of a workshop file, whatever older versions wrote on it
    const changes = (file.kind === 'workshop' ? [] : data.addenda || [])
      .filter((a) => a.fileId === file.id && a.status === 'approved' && a.newFeeTotal !== a.previousFeeTotal)
      .sort((a, b) => a.date.localeCompare(b.date));
    const feeChanges = feeChangesOf(file, changes, data.auditLogs);
    if (isUndefined) {
      undefinedFee.push({ code: file.code, clientName: nameOf(file.clientId), received: balance.totalPaid, feeChanges });
      continue;
    }

    const ledger = ledgerOf(txs);
    const checks = doubtsOf(file, txs, changes, balance.totalPaid, clients.has(file.clientId));
    const agreedFee = balance.amountDue ?? 0;
    if (ledger.reduce((a, l) => a + l.amount, 0) - agreedFee !== balance.overpaidAmount) checks.push('مجموع الحركات لا يعطي المبلغ المستحق.');
    const cut = changes.filter((a) => a.newFeeTotal < a.previousFeeTotal).at(-1);
    const lastPayment = ledger.filter((l) => l.amount > 0).at(-1)?.date || '';
    rows.push({
      code: file.code,
      title: file.title,
      clientName: nameOf(file.clientId),
      clientPhone: clients.get(file.clientId)?.phone || '',
      fileState: [
        isCancelledFile(file) ? 'ملغى' : STATE[file.status] || 'جارٍ',
        file.officeAccountEnabled === false ? 'حساب المكتب معطّل' : '',
      ].filter(Boolean).join('، '),
      status: checks.length ? 'review' : 'confirmed',
      agreedFee,
      received: balance.totalPaid + balance.refundedAmount,
      refunded: balance.refundedAmount,
      due: balance.overpaidAmount,
      hiddenBefore: !(Number(file.fee_total) > 0) && balance.totalInvoiced === 0,
      since: cut && day(cut.date) > lastPayment ? day(cut.date) : lastPayment,
      cause: cut
        ? `ملحق ${day(cut.date)}: الأتعاب من ${formatMoneyLTR(cut.previousFeeTotal)} إلى ${formatMoneyLTR(cut.newFeeTotal)}${cut.reason ? ` (${cut.reason})` : ''}`
        : 'غير معروف',
      checks,
      ledger,
      feeChanges,
    });
  }
  rows.sort((a, b) => a.status.localeCompare(b.status) || b.due - a.due);

  const orphans = [...txsByFile].map(([fileId, txs]) => ({
    fileId,
    clientName: nameOf(txs[0].clientId),
    kept: ledgerOf(txs).reduce((a, l) => a + l.amount, 0),
    movements: txs.length,
  }));
  const legacyChanges = quartersOf(data).flatMap(([from, to]) =>
    computePeriodSettlement({
      files: data.files || [], clients: data.clients || [], transactions: data.transactions || [], fundEntries: data.fundEntries || [],
      officeExpenses: data.officeExpenses || [], settlements: data.periodSettlements || [], from, to,
    }).legacyChanges.map((c) => ({ ...c, from, to }))
  );
  const movements = [...(data.transactions || []), ...(data.fundEntries || [])];
  return {
    rows,
    totals: {
      ...sumOf(rows),
      confirmed: sumOf(rows.filter((r) => r.status === 'confirmed')),
      review: sumOf(rows.filter((r) => r.status === 'review')),
      hidden: sumOf(rows.filter((r) => r.hiddenBefore)),
    },
    undefinedFee,
    orphans,
    closedFunds,
    legacyChanges,
    read: {
      files: (data.files || []).length,
      clients: (data.clients || []).length,
      movements: movements.length,
      lastMovement: movements.reduce((a, m) => (day(m.date) > a ? day(m.date) : a), ''),
    },
  };
}

/** Every calendar quarter in which money moved. */
function quartersOf(data: Data): [string, string][] {
  const dates = [
    ...(data.transactions || []).map((t) => t.date),
    ...(data.fundEntries || []).map((e) => e.date),
    ...(data.officeExpenses || []).map((e) => e.date),
    ...(data.files || []).flatMap((f) => (f.officeDirectCosts || []).map((c) => c.date)),
  ].filter((d) => /^\d{4}-\d{2}-\d{2}/.test(d || ''));
  const keys = new Set(dates.map((d) => `${d.slice(0, 4)}-${Math.floor((Number(d.slice(5, 7)) - 1) / 3)}`));
  const pad = (n: number) => String(n).padStart(2, '0');
  return [...keys].sort().map((k) => {
    const [year, q] = k.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year, q * 3 + 3, 0)).getUTCDate();
    return [`${year}-${pad(q * 3 + 1)}-01`, `${year}-${pad(q * 3 + 3)}-${lastDay}`];
  });
}

const SOURCE: Record<PeriodLegacyChange['source'], string> = {
  study_payment: 'دفعة دراسة', study_refund: 'إرجاع للزبون', workshop_withdrawal: 'اقتطاع ورشة', office_expense: 'مصروف مكتب', direct_cost: 'مصروف مباشر',
};
const STATUS: Record<ClientDueRow['status'], string> = { confirmed: 'مؤكد في السجلات', review: 'يحتاج مراجعة يدوية' };

function csv(rows: unknown[][]): string {
  const cell = (v: unknown) => {
    // A name or a note starting like a formula must stay text in a spreadsheet
    const s = typeof v === 'string' && /^[=+\-@\t]/.test(v) ? `'${v}` : String(v ?? '');
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

/** One row per file, for a spreadsheet; the last two columns are left for the person who checks. */
export function clientDuesCsv(report: ClientDuesReport): string {
  return csv([
    ['الملف', 'التصنيف', 'العنوان', 'الزبون', 'الهاتف', 'حالة الملف', 'الأتعاب (دج)', 'المقبوض (دج)', 'المُرجع (دج)', 'المستحق للزبون (دج)', 'كان ظاهرًا قبل الإصلاح؟', 'منذ', 'السبب', 'يجب التحقق من', 'نتيجة التحقق', 'القرار'],
    ...report.rows.map((r) => [
      r.code, STATUS[r.status], r.title, r.clientName, r.clientPhone, r.fileState, r.agreedFee, r.received, r.refunded, r.due, r.hiddenBefore ? 'لا' : 'في صفحة الملف فقط', r.since, r.cause, r.checks.join(' | '), '', '',
    ]),
  ]);
}

/** Every movement behind the amounts, one row each. Holds no name and no phone. */
export function clientDuesMovementsCsv(report: ClientDuesReport): string {
  return csv([
    ['الملف', 'تاريخ الحركة', 'سُجلت في', 'النوع', 'الوصل', 'المبلغ المكتوب (دج)', 'أثره على المحتفظ به (دج)', 'الحالة', 'مرتبطة بـ', 'السبب أو الملاحظة', 'المعرّف'],
    ...report.rows.flatMap((r) =>
      r.ledger.map((l) => [r.code, l.date, l.recordedOn, l.type, l.receiptNo, l.nominal, l.amount, l.state, l.linkedTo, l.reason, l.id])
    ),
  ]);
}

/** The same report as a page to read or print. */
export function clientDuesHtml(report: ClientDuesReport, meta: { source: string; dataDate: string; madeOn: string }): string {
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const ltr = (v: unknown) => `<bdi dir="ltr">${esc(v)}</bdi>`;
  const money = (n: number) => ltr(formatMoneyLTR(n));
  const table = (head: string[], body: string[][]) =>
    `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const none = '<p>لا يوجد.</p>';
  const feeList = (list: FeeChangeNote[]) => list.map((c) => `<li>${ltr(c.date)} · ${esc(c.text)}</li>`).join('');
  const detail = (r: ClientDueRow) => `<article class="${r.status}"><h3>${esc(r.code)} · ${esc(r.title)}</h3>
<p><b>${money(r.due)}</b> مستحق منذ ${ltr(r.since)}. ${esc(r.clientName)} ${ltr(r.clientPhone)} · ${esc(r.fileState)}${r.hiddenBefore ? ' · لم يكن يظهر في أي شاشة قبل الإصلاح' : ''}</p>
${r.checks.length ? `<p>يجب التحقق من:</p><ul>${r.checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>` : ''}
<p>ما تقوله السجلات عن الأتعاب:</p><ul>${feeList(r.feeChanges) || '<li>لا شيء</li>'}</ul>
${table(
  ['تاريخ الحركة', 'النوع', 'الوصل', 'المبلغ المكتوب', 'أثره', 'الحالة', 'مرتبطة بـ', 'السبب أو الملاحظة'],
  r.ledger.map((l) => [
    ltr(l.date) + (l.recordedOn ? `<br><small>سُجلت في ${ltr(l.recordedOn)}</small>` : ''),
    l.type, ltr(l.receiptNo), money(l.nominal), money(l.amount), esc(l.state), ltr(l.linkedTo), esc(l.reason),
  ])
)}
<p class="sum">المحتفظ به ${money(r.received - r.refunded)} − الأتعاب ${money(r.agreedFee)} = <b>${money(r.due)}</b></p></article>`;
  const section = (status: ClientDueRow['status']) => report.rows.filter((r) => r.status === status).map(detail).join('') || none;
  const { totals, read } = report;
  const line = (label: string, s: Sum) => [label, `<b>${money(s.due)}</b>`, `${s.count} ملف`];
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>المستحقات القديمة للزبائن</title>
<style>body{font:14px/1.7 system-ui,"Noto Sans Arabic",Tahoma,sans-serif;color:#1d1d1f;background:#fff;margin:0 auto;max-width:1150px;padding:24px}h1{font-size:22px;margin:0}h2{font-size:17px;margin:32px 0 6px}h3{font-size:15px;margin:0}p{margin:6px 0}ul{margin:0;padding-inline-start:20px}.meta,small{color:#555}.note{border:1px solid #d9a441;background:#fff8ea;padding:10px 14px;border-radius:8px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;margin:8px 0}th,td{border-bottom:1px solid #ddd;padding:6px 8px;text-align:start;vertical-align:top}th{font-size:12px;color:#555}bdi{white-space:nowrap}article{border:1px solid #ccc;border-radius:8px;padding:12px 16px;margin:12px 0}.review{border-color:#d9a441}@media print{body{padding:0}tr{break-inside:avoid}h3{break-after:avoid}}</style></head><body>
<h1>المستحقات القديمة للزبائن</h1>
<p class="meta">البيانات: ${ltr(meta.source)} (${ltr(meta.dataDate)}) · أُعدّ في ${ltr(meta.madeOn)}<br>قُرئ من النسخة: ${read.files} ملف، ${read.clients} زبون، ${read.movements} حركة، آخرها بتاريخ ${ltr(read.lastMovement)}. قارن هذه الأعداد بما تعرفه قبل الاعتماد على التقرير.</p>
<p class="note">تقرير للمراجعة فقط. لم يُسجَّل أي إرجاع ولم يُحوَّل أي مبلغ ولم يتغير أي ملف. «مؤكد» يعني أن السجلات تفسر الدين كله. لا تعرف السجلات ما أُرجع نقدًا دون تسجيل، فاسأل الزبون قبل أي إرجاع.</p>
${table(['', 'المستحق للزبائن', 'الملفات'], [
  line(STATUS.confirmed, totals.confirmed), line(STATUS.review, totals.review), line('المجموع', totals), line('منه ما لم يكن يظهر في أي شاشة قبل الإصلاح', totals.hidden),
])}
<h2>1. مؤكد في السجلات</h2>${section('confirmed')}
<h2>2. يحتاج مراجعة يدوية</h2>${section('review')}
<h2>3. خارج المجموع: مال مقبوض دون أتعاب محددة</h2>
<p>لا يُعرف من المدين قبل تحديد الأتعاب. قد يكون للزبون فيها مال.</p>${
    report.undefinedFee.length
      ? table(['الملف', 'الزبون', 'المقبوض', 'ما تقوله السجلات عن الأتعاب'], report.undefinedFee.map((r) => [`<b>${esc(r.code)}</b>`, esc(r.clientName), money(r.received), `<ul>${feeList(r.feeChanges) || '<li>لا شيء</li>'}</ul>`]))
      : none
  }
<h2>4. خارج المجموع: مال باقٍ في صندوق ورشة ملف مغلق</h2>
<p>مال المالك لا أتعاب دراسة. يُطرح منه ما للمكتب من أتعاب متابعة لم تُسحب.</p>${
    report.closedFunds.length
      ? table(['الملف', 'المالك', 'النقد في الصندوق', 'أتعاب متابعة لم تُسحب'], report.closedFunds.map((f) => [`<b>${esc(f.code)}</b>`, esc(f.clientName), money(f.cash), money(f.deferredFee)]))
      : none
  }
<h2>5. خارج المجموع: دفعات لملفات لم تعد موجودة</h2>${
    report.orphans.length
      ? table(['معرّف الملف', 'الزبون', 'المحتفظ به', 'الحركات'], report.orphans.map((o) => [ltr(o.fileId), esc(o.clientName), money(o.kept), String(o.movements)]))
      : none
  }
<h2>6. إلغاءات قديمة غيّرت فصلًا سابقًا</h2>
<p>سُجلت قبل قاعدة تثبيت الفترات، فحُذف أثرها من فصل الحركة الأصلية. إن كان ذلك الفصل قد صُرّح به قبل الإلغاء فاسأل المحاسب هل يلزم تصريح تصحيحي.</p>${
    report.legacyChanges.length
      ? table(
          ['الفصل', 'تاريخ الحركة', 'تاريخ الإلغاء', 'النوع', 'البيان', 'المبلغ'],
          report.legacyChanges.map((c) => [
            ltr(`${c.from.slice(0, 7)} → ${c.to.slice(0, 7)}`), ltr(c.originalDate), ltr(c.date), SOURCE[c.source],
            esc([c.fileCode, c.label].filter(Boolean).join(' · ')), money(c.amount),
          ])
        )
      : none
  }
</body></html>`;
}
