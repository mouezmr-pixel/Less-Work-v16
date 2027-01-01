// Read-only report of what the office still owes its clients, from a backup. Pays nothing and changes nothing.
// Usage: npx tsx scripts/client-refunds-report.ts backups/lesswork-<date>.json.gz [output folder]
// Writes client-dues.html and client-dues.csv, by default next to the backup. They hold clients' names and phones.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { buildClientDuesReport, clientDuesCsv, clientDuesHtml } from '../src/server/clientRefundsReport.ts';
import { formatMoneyLTR } from '../src/utils/format.ts';
import { getAlgeriaTodayIso } from '../src/utils/money.ts';

const [input, out = input && path.dirname(input)] = process.argv.slice(2);
if (!input) {
  console.error('Usage: npx tsx scripts/client-refunds-report.ts <backup.json or .json.gz> [output folder]');
  process.exit(1);
}
const raw = fs.readFileSync(input);
const snap = JSON.parse((input.endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString());
const data = snap.data ?? snap;
const report = buildClientDuesReport(data);
const meta = {
  source: path.basename(input),
  dataDate: String(snap.exportedAt ?? data._updatedAt ?? fs.statSync(input).mtime.toISOString()).slice(0, 10),
  madeOn: getAlgeriaTodayIso(),
};
fs.mkdirSync(out, { recursive: true });
for (const [name, content] of [['client-dues.html', clientDuesHtml(report, meta)], ['client-dues.csv', clientDuesCsv(report)]]) {
  fs.writeFileSync(path.join(out, name), content);
  console.log(path.join(out, name));
}
console.log(`مستحق للزبائن: ${formatMoneyLTR(report.totals.due)} في ${report.rows.length} ملف، منه ${formatMoneyLTR(report.totals.hidden)} لم يكن ظاهرًا (${report.totals.hiddenCount} ملف).`);
console.log(`دون أتعاب محددة: ${report.undefinedFee.length} · إلغاءات قديمة غيّرت فصلًا سابقًا: ${report.legacyChanges.length}. لم يتم تغيير أي شيء.`);
