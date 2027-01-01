// Read-only report of what the office still owes its clients, from a backup. Pays nothing and changes nothing.
// Usage: npx tsx scripts/client-refunds-report.ts <backup.json or .json.gz> [output folder]
// Writes client-dues.html, client-dues.csv and client-dues-movements.csv in a folder named after the backup. The first
// two hold clients' names and phones. Nothing personal is printed, not even when the backup is damaged.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { assertBackupData, buildClientDuesReport, clientDuesCsv, clientDuesHtml, clientDuesMovementsCsv } from '../src/server/clientRefundsReport.ts';
import { formatMoneyLTR } from '../src/utils/format.ts';
import { getAlgeriaTodayIso } from '../src/utils/money.ts';

function stop(message: string): never {
  console.error(`توقف: ${message}`);
  process.exit(1);
}

const [input, out = (input || '').replace(/\.json(\.gz)?$/i, '')] = process.argv.slice(2);
if (!input) stop('npx tsx scripts/client-refunds-report.ts <backup.json or .json.gz> [output folder]');
if (!fs.existsSync(input)) stop(`الملف غير موجود: ${input}`);
if (path.resolve(out) === path.resolve(input)) stop('اسم النسخة يجب أن ينتهي بـ .json أو .json.gz');

let snap: any;
try {
  const raw = fs.readFileSync(input);
  snap = JSON.parse((input.toLowerCase().endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString());
} catch {
  stop('النسخة تالفة أو غير مكتملة. نزّلها من جديد.'); // the error itself quotes the data: never shown
}
const data = snap?.data ?? snap;
try {
  assertBackupData(data);
} catch (err) {
  stop((err as Error).message);
}

let report: ReturnType<typeof buildClientDuesReport>;
try {
  report = buildClientDuesReport(data);
} catch {
  stop('سجل غير سليم في النسخة، فلم يُحسب شيء.');
}
const meta = {
  source: path.basename(input),
  dataDate: String(snap.exportedAt ?? snap._updatedAt ?? fs.statSync(input).mtime.toISOString()).slice(0, 10),
  madeOn: getAlgeriaTodayIso(),
};
const outputs = [
  ['client-dues.html', clientDuesHtml(report, meta)],
  ['client-dues.csv', clientDuesCsv(report)],
  ['client-dues-movements.csv', clientDuesMovementsCsv(report)],
].map(([name, content]) => ({ file: path.join(out, name), content }));
// An earlier report may hold what someone wrote in it while checking
const earlier = outputs.find((o) => fs.existsSync(o.file));
if (earlier) stop(`يوجد تقرير سابق: ${earlier.file}. انقله أو اختر مجلدًا آخر.`);
fs.mkdirSync(out, { recursive: true });
for (const { file, content } of outputs) {
  fs.writeFileSync(file, content, { flag: 'wx', mode: 0o600 });
  console.log(file);
}
const { totals, read } = report;
// Direction marks are for the page; a terminal may print them as boxes
const amount = (s: { due: number; count: number }) => `${formatMoneyLTR(s.due).replace(/[\u2066-\u2069]/g, '')} في ${s.count} ملف`;
console.log(`قُرئ: ${read.files} ملف، ${read.movements} حركة، آخرها ${read.lastMovement}`);
console.log(`مؤكد في السجلات: ${amount(totals.confirmed)}`);
console.log(`يحتاج مراجعة يدوية: ${amount(totals.review)}`);
console.log(`المجموع: ${amount(totals)}`);
console.log(`خارج المجموع: ${report.undefinedFee.length} دون أتعاب محددة، ${report.closedFunds.length} صندوق ورشة مغلقة، ${report.orphans.length} بلا ملف`);
console.log('لم يُسجَّل أي إرجاع ولم تتغير النسخة.');
