import type { AppDatabase } from './db.ts';
import type { Addendum, FileItem, PeriodLegacyChange } from '../types/index.ts';
import { formatMoneyLTR } from '../utils/format.ts';
import { computeFileObligations, isCancelledFile } from '../utils/rules.ts';
import { computePeriodSettlement } from '../utils/treasury.ts';

/**
 * Old debts of the office towards its clients, for a person to check one by one before anything is paid. Reads a copy
 * of the data and returns text: it records no refund, changes no file and contacts nobody.
 */
export interface ClientDueRow {
  code: string;
  title: string;
  clientName: string;
  clientPhone: string;
  fileState: string;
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
}

export interface ClientDuesReport {
  rows: ClientDueRow[];
  undefinedFee: { code: string; clientName: string; received: number }[];
  /** Entries cancelled under the old rule after the end of their quarter: that quarter's report already changed. */
  legacyChanges: (PeriodLegacyChange & { from: string; to: string })[];
  totals: { due: number; hidden: number; hiddenCount: number };
}

const MENTIONS_REFUND = /رجع|رجاع|استرد|رُدّ|رد المبلغ|أعيد|rembours|rendu/i;

const STATE: Partial<Record<FileItem['status'], string>> = { closed: 'مغلق', disputed: 'مجمد بسبب نزاع' };

/** The data of a backup, as stored. Nothing in it is changed. */
type Data = Pick<AppDatabase, 'files' | 'clients' | 'transactions' | 'addenda' | 'fundEntries' | 'officeExpenses' | 'periodSettlements' | 'settings'>;

export function buildClientDuesReport(data: Data): ClientDuesReport {
  const clients = new Map((data.clients || []).map((c) => [c.id, c]));
  const rows: ClientDueRow[] = [];
  const undefinedFee: ClientDuesReport['undefinedFee'] = [];

  for (const file of data.files || []) {
    const txs = (data.transactions || []).filter((t) => t.fileId === file.id);
    const balance = computeFileObligations(file, txs);
    const client = clients.get(file.clientId);
    const clientName = client?.name || '—';
    if (balance.settlementStatus === 'undefined_fee') undefinedFee.push({ code: file.code, clientName, received: balance.totalPaid });
    if (balance.overpaidAmount <= 0) continue;

    const cancelled = new Set(txs.filter((t) => t.type === 'reversal').map((t) => t.reversalOfTransactionId));
    const payments = txs.filter((t) => t.type === 'payment' && !cancelled.has(t.id));
    const lastPayment = payments.map((t) => t.date).sort().at(-1) || '';
    const cut = (data.addenda || [])
      .filter((a: Addendum) => a.fileId === file.id && a.status === 'approved' && a.newFeeTotal < a.previousFeeTotal)
      .sort((a, b) => a.date.localeCompare(b.date))
      .at(-1);

    const checks: string[] = [];
    const netFee = Number(file.fee_ht ?? file.fee_total ?? 0);
    const feeLooksErased = file.kind !== 'workshop' && netFee === 0 && Number(file.grossAmountHt) > 0 && !cut;
    if (feeLooksErased) {
      checks.push(`أتعاب الملف 0 ومبلغها الأصلي ${formatMoneyLTR(Number(file.grossAmountHt))} دون ملحق: قد يكون خللًا قديمًا مسحها، لا تنازلًا. صحّح الأتعاب أولًا، فقد لا يكون الدين موجودًا.`);
    } else if (!cut) {
      checks.push('لا يوجد ملحق يفسر الفائض: راجع الأتعاب والدفعات قبل أي إرجاع.');
    }
    const texts = [...payments.map((t) => t.notes), cut?.reason, file.closeNote, file.nextStep].filter(Boolean) as string[];
    if (texts.some((t) => MENTIONS_REFUND.test(t))) {
      checks.push('ملاحظة في الملف تذكر إرجاعًا: تأكد أن المال لم يُرجع نقدًا دون تسجيل.');
    }
    if (balance.refundedAmount > 0) checks.push(`أُرجع منه ${formatMoneyLTR(balance.refundedAmount)}، والباقي هو المستحق.`);

    rows.push({
      code: file.code,
      title: file.title,
      clientName,
      clientPhone: client?.phone || '',
      fileState: [
        isCancelledFile(file) ? 'ملغى' : STATE[file.status] || 'جارٍ',
        file.officeAccountEnabled === false ? 'حساب المكتب معطّل' : '',
      ].filter(Boolean).join('، '),
      agreedFee: balance.agreedFee,
      received: balance.totalPaid + balance.refundedAmount,
      refunded: balance.refundedAmount,
      due: balance.overpaidAmount,
      hiddenBefore: !(Number(file.fee_total) > 0) && balance.totalInvoiced === 0,
      since: cut && cut.date.slice(0, 10) > lastPayment ? cut.date.slice(0, 10) : lastPayment,
      cause: cut
        ? `ملحق ${cut.date.slice(0, 10)}: الأتعاب من ${formatMoneyLTR(cut.previousFeeTotal)} إلى ${formatMoneyLTR(cut.newFeeTotal)}${cut.reason ? ` (${cut.reason})` : ''}`
        : 'غير معروف',
      checks,
    });
  }
  rows.sort((a, b) => Number(b.hiddenBefore) - Number(a.hiddenBefore) || b.due - a.due);

  const legacyChanges = quartersOf(data).flatMap(([from, to]) =>
    computePeriodSettlement({
      files: data.files || [], clients: data.clients || [], transactions: data.transactions || [], fundEntries: data.fundEntries || [],
      officeExpenses: data.officeExpenses || [], settlements: data.periodSettlements || [], from, to,
    }).legacyChanges.map((c) => ({ ...c, from, to }))
  );
  const hidden = rows.filter((r) => r.hiddenBefore);
  const sum = (list: ClientDueRow[]) => list.reduce((a, r) => a + r.due, 0);
  return { rows, undefinedFee, legacyChanges, totals: { due: sum(rows), hidden: sum(hidden), hiddenCount: hidden.length } };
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

/** One row per client, for a spreadsheet; the last two columns are left for the person who checks. */
export function clientDuesCsv(report: ClientDuesReport): string {
  const cell = (v: unknown) => {
    // A name or a note starting like a formula must stay text in a spreadsheet
    const s = typeof v === 'string' && /^[=+\-@\t]/.test(v) ? `'${v}` : String(v ?? '');
    return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = [
    ['الملف', 'العنوان', 'الزبون', 'الهاتف', 'حالة الملف', 'الأتعاب (دج)', 'المقبوض (دج)', 'المُرجع (دج)', 'المستحق للزبون (دج)', 'كان ظاهرًا قبل الإصلاح؟', 'منذ', 'السبب', 'يجب التحقق من', 'نتيجة التحقق', 'القرار'],
    ...report.rows.map((r) => [
      r.code, r.title, r.clientName, r.clientPhone, r.fileState, r.agreedFee, r.received, r.refunded, r.due, r.hiddenBefore ? 'لا' : 'في صفحة الملف فقط', r.since, r.cause, r.checks.join(' | '), '', '',
    ]),
  ];
  return '\uFEFF' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
}

/** The same report as a page to read or print. */
export function clientDuesHtml(report: ClientDuesReport, meta: { source: string; dataDate: string; madeOn: string }): string {
  const esc = (v: unknown) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
  const money = (n: number) => `<bdi dir="ltr">${esc(formatMoneyLTR(n))}</bdi>`;
  const table = (head: string[], body: string[][]) =>
    `<div class="scroll"><table><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${body.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const dues = (rows: ClientDueRow[]) =>
    table(
      ['الملف', 'الزبون', 'الأتعاب', 'المقبوض', 'المُرجع', 'المستحق للزبون', 'منذ', 'السبب وما يجب التحقق منه'],
      rows.map((r) => [
        `<b>${esc(r.code)}</b><br>${esc(r.title)}<br><small>${esc(r.fileState)}</small>`,
        `${esc(r.clientName)}<br><small><bdi dir="ltr">${esc(r.clientPhone)}</bdi></small>`,
        money(r.agreedFee), money(r.received), money(r.refunded), `<b>${money(r.due)}</b>`, `<bdi dir="ltr">${esc(r.since)}</bdi>`,
        [esc(r.cause), ...r.checks.map((c) => `<small>• ${esc(c)}</small>`)].join('<br>'),
      ])
    );
  const hidden = report.rows.filter((r) => r.hiddenBefore);
  const visible = report.rows.filter((r) => !r.hiddenBefore);
  const none = '<p>لا يوجد.</p>';
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>المستحقات القديمة للزبائن</title>
<style>body{font:14px/1.7 system-ui,"Noto Sans Arabic",Tahoma,sans-serif;color:#1d1d1f;background:#fff;margin:0 auto;max-width:1150px;padding:24px}h1{font-size:22px;margin:0}h2{font-size:16px;margin:28px 0 6px}.meta,small{color:#555}.total{display:flex;flex-wrap:wrap;gap:8px 40px;margin:16px 0}.total b{display:block;font-size:20px}.note{border:1px solid #d9a441;background:#fff8ea;padding:10px 14px;border-radius:8px}.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%}th,td{border-bottom:1px solid #ddd;padding:8px;text-align:start;vertical-align:top}th{font-size:12px;color:#555}bdi{white-space:nowrap}@media print{body{padding:0}tr{break-inside:avoid}}</style></head><body>
<h1>المستحقات القديمة للزبائن</h1>
<p class="meta">البيانات: <bdi dir="ltr">${esc(meta.source)}</bdi> (<bdi dir="ltr">${esc(meta.dataDate)}</bdi>) · أُعدّ في <bdi dir="ltr">${esc(meta.madeOn)}</bdi></p>
<p class="note">تقرير للمراجعة فقط. لم يُسجَّل أي إرجاع ولم يُحوَّل أي مبلغ ولم يتغير أي ملف. تأكد من كل سطر مع الزبون والوصولات قبل الإرجاع، ثم سجّله من صفحة الملف.</p>
<div class="total"><span>مجموع المستحق للزبائن<b>${money(report.totals.due)}</b>${report.rows.length} ملف</span><span>منه ما كان مخفيًا قبل الإصلاح<b>${money(report.totals.hidden)}</b>${report.totals.hiddenCount} ملف</span></div>
<h2>1. لم يكن يظهر في أي شاشة قبل الإصلاح (أتعاب الملف 0)</h2>${hidden.length ? dues(hidden) : none}
<h2>2. كان يظهر في صفحة الملف فقط، والملف مكتوب عليه «مسوى»</h2>${visible.length ? dues(visible) : none}
<h2>3. مال مقبوض دون أتعاب محددة: لا يُعرف من المدين</h2>${
    report.undefinedFee.length
      ? table(['الملف', 'الزبون', 'المقبوض'], report.undefinedFee.map((r) => [`<b>${esc(r.code)}</b>`, esc(r.clientName), money(r.received)]))
      : none
  }
<h2>4. إلغاءات قديمة غيّرت فصلًا سابقًا</h2>
<p>سُجلت قبل قاعدة تثبيت الفترات، فحُذف أثرها من فصل الحركة الأصلية. إن كان ذلك الفصل قد صُرّح به قبل الإلغاء فاسأل المحاسب هل يلزم تصريح تصحيحي.</p>${
    report.legacyChanges.length
      ? table(
          ['الفصل', 'تاريخ الحركة', 'تاريخ الإلغاء', 'النوع', 'البيان', 'المبلغ'],
          report.legacyChanges.map((c) => [
            `<bdi dir="ltr">${esc(c.from.slice(0, 7))} → ${esc(c.to.slice(0, 7))}</bdi>`, esc(c.originalDate), esc(c.date), SOURCE[c.source],
            esc([c.fileCode, c.label].filter(Boolean).join(' · ')), money(c.amount),
          ])
        )
      : none
  }
</body></html>`;
}
