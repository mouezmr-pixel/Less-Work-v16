// Read-only check of a backup for records damaged by the pre-fix financial bugs. Changes nothing.
// Usage: npx tsx scripts/audit-data.ts backups/lesswork-<date>.json.gz
import fs from 'node:fs';
import zlib from 'node:zlib';
import { computeFundSummary, resolveFundEntries } from '../src/utils/fund.ts';
import { computeFileObligations, isProjectFundEnabled } from '../src/utils/rules.ts';

const path = process.argv[2];
if (!path) {
  console.error('Usage: npx tsx scripts/audit-data.ts <backup.json or .json.gz>');
  process.exit(1);
}
const raw = fs.readFileSync(path);
const snap = JSON.parse((path.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString());
const data = snap.data ?? snap;
let found = 0;
const report = (code: string, message: string) => {
  found++;
  console.log(`- ${code}: ${message}`);
};

for (const file of data.files || []) {
  const net = Number(file.fee_ht ?? file.fee_total ?? 0);
  if (file.kind !== 'workshop' && file.pricingMode === 'fixed' && net === 0 && Number(file.grossAmountHt) > 0) {
    report(file.code, `أتعاب جزافية صارت 0، والمبلغ الأصلي قبل التخفيض ${file.grossAmountHt}`);
  }
  const discount = Number(file.discountAmountHt || 0);
  if (discount > 0 && Number(file.grossAmountHt) - discount !== net) {
    report(file.code, `تخفيض ${discount} مسجل لكنه غير مطبق على الأتعاب الحالية (${net})`);
  }
  const addenda = (data.addenda || []).filter((a: any) => a.fileId === file.id && a.status === 'approved' && a.type === 'fee_change');
  const last = addenda.sort((a: any, b: any) => String(a.date).localeCompare(String(b.date))).at(-1);
  if (last && Number(last.newArea) !== Number(file.area_m2)) {
    report(file.code, `ملحق معتمد (مساحة ${last.newArea}) لا يطابق الملف (مساحة ${file.area_m2})`);
  }
  const balance = computeFileObligations(file, (data.transactions || []).filter((t: any) => t.fileId === file.id));
  if (balance.overpaidAmount > 0) {
    const state = file.status === 'closed' ? '، والملف مغلق' : file.officeAccountEnabled === false ? '، وحساب المكتب معطّل' : '';
    report(file.code, `استرداد مستحق للزبون: ${balance.overpaidAmount} (الأتعاب ${balance.agreedFee}، المحتفظ به ${balance.totalPaid}${state})`);
  }
  if (balance.settlementStatus === 'undefined_fee') {
    report(file.code, `مقبوض ${balance.totalPaid} دون أتعاب محددة: لا يمكن معرفة من المدين. حدّد الأتعاب`);
  }

  if (!isProjectFundEnabled(file)) continue;
  const entries = (data.fundEntries || []).filter((e: any) => e.fileId === file.id);
  const summary = computeFundSummary(entries, { file, monthCountingMethod: data.settings?.monthCountingMethod });
  if (summary.deferredOfficeFee < 0) {
    report(file.code, `المكتب سحب ${-summary.deferredOfficeFee} أكثر من الأتعاب المستحقة فعلا`);
  }
  if (summary.actualCashInFund < 0) report(file.code, `الصندوق بعجز ${-summary.actualCashInFund}`);
  if (summary.constructionExpenses < 0) report(file.code, 'المرتجعات أكبر من المصاريف');
  const reversed = new Set(entries.filter((e: any) => e.type === 'reversal').map((e: any) => e.reversalOfId));
  const resolved = resolveFundEntries(entries);
  for (const [id, debt] of Object.entries(summary.entryDebtStatus || {})) {
    const paid = (debt as any).paidOnCommitment;
    if (paid > (debt as any).agreedTotalAmount) report(file.code, `دين دُفع فيه ${paid} من أصل ${(debt as any).agreedTotalAmount} (${id})`);
  }
  for (const entry of resolved) {
    const original = entries.find((e: any) => e.id === entry.id);
    if (reversed.has(entry.id) || !entry.correctedFromEntryId) continue;
    if ((entry.isCreditPurchase && !original.isCreditPurchase) || (entry.settlementOfEntryId && !original.settlementOfEntryId)) {
      report(file.code, `قيد مصحح فقد علامة الدين (${entry.description}): يقرأ الآن صحيحا، راجعه إن كنت دفعت للمورد مرتين`);
    }
  }
}
console.log(found ? `\n${found} ملاحظة تحتاج مراجعة يدوية. لم يتم تغيير أي شيء.` : 'لا توجد سجلات متضررة.');
