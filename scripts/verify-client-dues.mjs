// Checks a client dues report against the backup it came from. Read-only, offline, and on purpose shares no code with
// the report: every balance is worked out again from the stored movements.
// Usage: node scripts/verify-client-dues.mjs <backup.json or .json.gz> <report folder>
// Prints file codes and amounts only. Exit code 0 when everything matches.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [input, dir] = process.argv.slice(2);
const problems = [];
try {
  if (!input || !dir) throw new Error('usage');
  check();
} catch {
  problems.push('تعذرت قراءة النسخة أو التقرير.'); // the error itself may quote the data
}
if (problems.length) {
  console.error(`غير مطابق: ${problems.length} فرق. لا تعتمد على هذا التقرير.`);
  problems.slice(0, 20).forEach((p) => console.error(`- ${p}`));
  process.exitCode = 1;
}

function check() {
  const raw = fs.readFileSync(input);
  const snap = JSON.parse((input.toLowerCase().endsWith('.gz') ? zlib.gunzipSync(raw) : raw).toString());
  const data = snap.data ?? snap;
  const html = fs.readFileSync(path.join(dir, 'client-dues.html'), 'utf-8');
  const dues = readCsv('client-dues.csv');
  const lines = readCsv('client-dues-movements.csv');
  const money = (n) => n.toLocaleString('en-US');

  // The effect of every movement, in the order it was stored: a cancellation takes back what its original did, once
  const effect = new Map();
  for (const t of data.transactions) effect.set(t.id, t.type === 'payment' ? t.amountMinor : t.type === 'refund' ? -t.amountMinor : 0);
  for (const t of data.transactions) if (t.type === 'reversal' && effect.has(t.reversalOfTransactionId)) effect.set(t.reversalOfTransactionId, 0);
  const cancelled = new Set(data.transactions.filter((t) => t.type === 'reversal').map((t) => t.reversalOfTransactionId));

  const expected = new Map();
  let withoutFee = 0;
  for (const f of data.files) {
    const own = data.transactions.filter((t) => t.fileId === f.id);
    const kept = own.reduce((sum, t) => sum + effect.get(t.id), 0);
    const invoices = own.filter((t) => t.type === 'invoice' && !cancelled.has(t.id)).reduce((sum, t) => sum + t.amountMinor, 0);
    const fee = typeof f.fee_total === 'number' ? Math.max(0, f.fee_total) : invoices || null;
    if (fee === null && kept > 0) {
      withoutFee++;
      if (!html.includes(`<b>${f.code}</b>`)) problems.push(`${f.code}: مقبوض دون أتعاب محددة، وغير مذكور في الصفحة`);
    }
    if (fee !== null && kept > fee) expected.set(f.code, { due: kept - fee, fee, movements: own });
  }

  const listed = new Map(dues.map((r) => [r[0], { status: r[1], fee: Number(r[6]), due: Number(r[9]) }]));
  for (const code of listed.keys()) if (!expected.has(code)) problems.push(`${code}: في التقرير ولا دين له في النسخة`);
  if (listed.size !== dues.length) problems.push('ملف مكرر في الجدول');
  for (const [code, e] of expected) {
    const got = listed.get(code);
    if (!got || got.due !== e.due || got.fee !== e.fee) problems.push(`${code}: المستحق في النسخة ${money(e.due)} وفي الجدول ${got ? money(got.due) : 'غير موجود'}`);
    const shown = lines.filter((l) => l[0] === code);
    const wrong = e.movements.filter((t) => shown.filter((l) => l[10] === t.id && l[1] === t.date.slice(0, 10) && Number(l[5]) === t.amountMinor && Number(l[6]) === effect.get(t.id)).length !== 1);
    if (wrong.length || shown.length !== e.movements.length) problems.push(`${code}: جدول الحركات لا يطابق النسخة`);
    if (!html.includes(`<h3>${code} `) || !html.includes(money(e.due))) problems.push(`${code}: الصفحة لا تطابق النسخة`);
  }

  const total = (status) => [...expected].filter(([code]) => !status || listed.get(code)?.status === status).reduce((sum, [, e]) => sum + e.due, 0);
  for (const sum of [total(), total('مؤكد في السجلات'), total('يحتاج مراجعة يدوية')]) if (!html.includes(money(sum))) problems.push(`المجموع ${money(sum)} غير موجود في الصفحة`);
  if (problems.length) return;
  console.log(`مطابق. أُعيد حساب ${data.files.length} ملف و${data.transactions.length} حركة من النسخة.`);
  console.log(`المستحق: ${money(total())} دج في ${expected.size} ملف، و${withoutFee} ملف فيه مال مقبوض دون أتعاب محددة.`);
}

/** Rows of a file written by the report, without the heading. A quoted cell may hold separators and line breaks. */
function readCsv(name) {
  const rows = [[]];
  const text = fs.readFileSync(path.join(dir, name), 'utf-8').replace(/^\uFEFF/, '');
  for (const [, quoted, plain, end] of text.matchAll(/(?:"((?:[^"]|"")*)"|([^;\r\n]*))(;|\r?\n|$)/g)) {
    rows.at(-1).push(quoted === undefined ? plain : quoted.replace(/""/g, '"'));
    if (/\n/.test(end)) rows.push([]);
    if (end === '') break;
  }
  return rows.slice(1).filter((r) => r.length > 1);
}
