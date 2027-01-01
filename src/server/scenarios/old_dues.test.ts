import '../test_env.ts'; // must stay first: isolates the database
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { db } from '../db.ts';
import { buildClientDuesReport, clientDuesCsv, clientDuesHtml } from '../clientRefundsReport.ts';
import { setupScenarioServer, ok, office, pay, finance, stored, treasury, D } from './harness.ts';

/** Group Z: the list of old debts towards clients that became visible with S-98. It informs; it never pays. */
setupScenarioServer();

describe('Z. تقرير المستحقات القديمة للزبائن', () => {
  const files: Record<string, any> = {};
  let dir = '';
  const paid = async (amount: number, extra: Record<string, unknown> = {}) => {
    const f = await office(extra);
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    assert.equal((await pay(f.id, amount)).status, 201);
    return f;
  };
  const cut = (id: string, newArea: number) => ok('POST', `/api/files/${id}/addenda`, { reason: 'تنازل =1+1 <b>', newArea });
  const report = () => buildClientDuesReport(db.get());
  const row = (key: string) => report().rows.find((r) => r.code === files[key].code);

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dues-'));
    files.hidden = await paid(100_000);
    await cut(files.hidden.id, 0);
    files.partlyRefunded = await paid(80_000);
    await cut(files.partlyRefunded.id, 0);
    await ok('POST', `/api/files/${files.partlyRefunded.id}/refunds`, { amount: 30_000 });
    files.visible = await paid(100_000);
    await cut(files.visible.id, 60);
    files.cancelled = await paid(50_000);
    await cut(files.cancelled.id, 20);
    await ok('PATCH', `/api/files/${files.cancelled.id}`, { status: 'closed', closeReason: 'project_stopped' });
    files.owes = await paid(40_000);
    files.settled = await paid(100_000);

    // Records as the older versions left them
    files.erased = await paid(70_000);
    Object.assign(stored(files.erased.id), { fee_ht: 0, fee_total: 0, grossAmountHt: 100_000, pricingMode: 'fixed' });
    files.noFee = await paid(15_000);
    Object.assign(stored(files.noFee.id), { fee_ht: null, fee_total: null });
    files.oldReversal = await paid(25_000);
    const old = db.get().transactions.find((t) => t.fileId === files.oldReversal.id)!;
    old.date = '2025-02-10';
    db.get().transactions.push({ ...old, id: 'old-reversal', type: 'reversal', receiptNo: undefined, date: '2025-05-10', reversalOfTransactionId: old.id });
    const noted = db.get().transactions.find((t) => t.fileId === files.visible.id)!;
    noted.notes = 'أُرجع له 10,000 نقدًا';
    db.save();
    await db.ready();
  });
  after(() => fs.rmSync(dir, { recursive: true, force: true }));

  test('Z-01 كل دين ظاهر في الخزينة موجود في التقرير بالمبلغ نفسه، ولا شيء غيره', async () => {
    const { clientRefundFiles, clientRefundsDue } = (await treasury()).claims;
    const r = report();
    assert.deepEqual(Object.fromEntries(r.rows.map((x) => [x.code, x.due])), Object.fromEntries(clientRefundFiles.map((x: any) => [x.fileCode, x.refundDue])));
    assert.equal(r.totals.due, clientRefundsDue);
    assert.deepEqual([row('hidden')!.due, row('partlyRefunded')!.due, row('visible')!.due, row('cancelled')!.due, row('erased')!.due], [100_000, 50_000, 40_000, 30_000, 70_000]);
    assert.deepEqual([row('owes'), row('settled'), row('noFee'), row('oldReversal')], [undefined, undefined, undefined, undefined]);
  });

  test('Z-02 يفصل ما كان مخفيًا بسبب S-98 عما كان ظاهرًا في صفحة الملف، ويذكر السبب وما يجب التحقق منه', () => {
    assert.deepEqual(['hidden', 'partlyRefunded', 'erased', 'visible', 'cancelled'].map((k) => row(k)!.hiddenBefore), [true, true, true, false, false]);
    assert.deepEqual([report().totals.hidden, report().totals.hiddenCount], [220_000, 3]);
    assert.match(row('hidden')!.cause, /ملحق .*100,000.* إلى .*0/);
    assert.deepEqual(row('hidden')!.checks, []);
    assert.deepEqual([row('partlyRefunded')!.received, row('partlyRefunded')!.refunded], [80_000, 30_000]);
    assert.match(row('erased')!.checks[0], /خللًا قديمًا مسحها/, 'a fee wiped by the old restart defect is not a waiver');
    assert.match(row('visible')!.checks[0], /نقدًا دون تسجيل/);
    assert.equal(row('cancelled')!.fileState, 'ملغى');
    assert.deepEqual(report().undefinedFee.map((x) => [x.code, x.received]), [[files.noFee.code, 15_000]]);
    assert.deepEqual(report().legacyChanges.map((c) => [c.from, c.to, c.originalDate, c.date, c.amount]), [['2025-01-01', '2025-03-31', '2025-02-10', '2025-05-10', 25_000]]);
  });

  test('Z-03 السكربت يقرأ نسخة ويكتب التقرير: النسخة والبيانات لا تتغيران، ولا يُسجل أي إرجاع', async () => {
    const before = JSON.stringify(db.get());
    const backup = path.join(dir, 'lesswork.json.gz');
    fs.writeFileSync(backup, zlib.gzipSync(JSON.stringify({ exportedAt: `${D}T10:00:00Z`, data: db.get() })));
    const bytes = fs.readFileSync(backup);
    const printed = execFileSync(process.execPath, ['--import', 'tsx', 'scripts/client-refunds-report.ts', backup, path.join(dir, 'out')], { encoding: 'utf-8' });
    assert.match(printed, /290,000/);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['client-dues.csv', 'client-dues.html']);
    assert.ok(fs.readFileSync(backup).equals(bytes));
    assert.equal(JSON.stringify(db.get()), before);
    assert.equal(db.get().transactions.filter((t) => t.type === 'refund').length, 1, 'only the refund recorded by hand above');
    assert.equal((await finance(files.hidden.id)).overpaidAmount, 100_000);
  });

  test('Z-04 النصوص المكتوبة بحرية لا تصير وسومًا ولا صيغ جدول، والمجاميع مكتوبة', () => {
    const r = report();
    const html = clientDuesHtml(r, { source: '<x>.json', dataDate: D, madeOn: D });
    assert.ok(!html.includes('<x>') && !html.includes('=1+1 <b>'));
    assert.ok(html.includes('لم يُسجَّل أي إرجاع') && html.includes('290,000'));
    r.rows[0].clientName = '=HYPERLINK("x")';
    assert.ok(clientDuesCsv(r).includes(`"'=HYPERLINK(""x"")"`));
  });
});
