import '../test_env.ts'; // must stay first: isolates the database
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { execFileSync, spawnSync } from 'node:child_process';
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
    assert.deepEqual(report().totals.hidden, { due: 220_000, count: 3 });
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
    assert.deepEqual(fs.readdirSync(path.join(dir, 'out')).sort(), ['client-dues-movements.csv', 'client-dues.csv', 'client-dues.html']);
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

/** The extraction itself, on hand-made records: what is counted, what it is traced to, what a person must check. */
describe('Z. سلامة استخراج التقرير', () => {
  type Tx = Record<string, any>;
  const client = { id: 'c1', name: 'سمير براهيمي', phone: '0661234567' };
  const pay = (id: string, amountMinor: number, date = '2026-02-01', x: Tx = {}): Tx => ({ id, fileId: 'f1', clientId: 'c1', type: 'payment', amountMinor, date, receiptNo: `REC-${id}`, createdBy: 'م', ...x });
  const refund = (id: string, amountMinor: number, date = '2026-05-01', x: Tx = {}): Tx => ({ ...pay(id, amountMinor, date), type: 'refund', receiptNo: undefined, ...x });
  const cancel = (id: string, of: Tx, date = '2026-06-01', x: Tx = {}): Tx => ({ ...of, id, type: 'reversal', receiptNo: undefined, date, accountingDate: date, reversalOfTransactionId: of.id, reversalReason: 'خطأ', ...x });
  const cut = (from: number, to: number, x: Tx = {}): Tx => ({ id: `a${from}-${to}`, fileId: 'f1', date: '2026-04-01T09:00:00Z', type: 'fee_change', previousFeeTotal: from, newFeeTotal: to, reason: 'تصغير المشروع', status: 'approved', ...x });
  const book = (fee: number | null, transactions: Tx[], addenda: Tx[] = [], x: Tx = {}): any => ({
    files: [{ id: 'f1', code: 'ARCH-1', title: 'فيلا', clientId: 'c1', kind: 'office', status: 'in_progress', fee_total: fee, ...x.file }],
    clients: [client], transactions, addenda, fundEntries: [], officeExpenses: [], auditLogs: [], settings: {}, ...x.data,
  });
  const only = (data: any) => buildClientDuesReport(data).rows[0];
  const total = (lines: { amount: number }[]) => lines.reduce((a, l) => a + l.amount, 0);

  test('Z-05 إرجاع سابق وإلغاء وتصحيح: كل منها يُحسب مرة واحدة', () => {
    const wrong = pay('p1', 100_000, '2026-02-01', { isVoidedPair: true, correctedToTransactionId: 'p2' });
    const given = refund('r1', 20_000);
    const r = only(book(59_500, [
      wrong, cancel('x1', wrong, '2026-02-03', { isVoidedPair: true }), pay('p2', 119_000, '2026-02-01', { correctedFromTransactionId: 'p1', accountingDate: '2026-02-03' }),
      given, cancel('x2', given), refund('r2', 10_000, '2026-06-02'),
    ], [cut(119_000, 59_500)]));
    assert.deepEqual([r.received, r.refunded, r.due], [119_000, 10_000, 49_500]);
    assert.deepEqual(r.ledger.map((l) => [l.id, l.amount]), [['p1', 0], ['p2', 119_000], ['x1', 0], ['r1', 0], ['x2', 0], ['r2', -10_000]]);

    // The same against a running count kept by hand, over random histories
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let i = 0; i < 300; i++) {
      const txs: Tx[] = [];
      let kept = 0;
      for (let k = 0; k < 2 + rnd(9); k++) {
        const live = txs.filter((t) => t.type !== 'reversal' && !txs.some((x) => x.reversalOfTransactionId === t.id));
        const t = live[rnd(live.length || 1)];
        const step = rnd(4);
        if (t && step === 0) {
          txs.push(cancel(`x${k}`, t, '2026-06-01', rnd(2) ? { accountingDate: undefined } : {}));
          kept -= t.type === 'refund' ? -t.amountMinor : t.amountMinor;
        } else if (t?.type === 'payment' && step === 1) {
          const amount = 1 + rnd(90_000);
          txs.push(cancel(`x${k}`, t), pay(`p${k}`, amount, t.date, { correctedFromTransactionId: t.id }));
          kept += amount - t.amountMinor;
        } else if (step === 2) {
          txs.push(refund(`r${k}`, 1 + rnd(5_000)));
          kept -= txs.at(-1)!.amountMinor;
        } else {
          txs.push(pay(`p${k}`, 1 + rnd(90_000)));
          kept += txs.at(-1)!.amountMinor;
        }
      }
      const row = only(book(10_000, txs));
      assert.equal(row?.due ?? 0, Math.max(0, kept - 10_000), JSON.stringify(txs));
      if (row) assert.equal(total(row.ledger), kept);
    }
  });

  test('Z-06 كل مستحق مربوط بحركاته كلها: تاريخ ووصل وسبب، ومجموعها يعطي المبلغ', () => {
    for (const r of buildClientDuesReport(db.get()).rows) {
      const file = db.get().files.find((f) => f.code === r.code)!;
      const own = db.get().transactions.filter((t) => t.fileId === file.id).map((t) => t.id);
      assert.deepEqual(r.ledger.map((l) => l.id).sort(), own.sort(), 'every movement, once');
      assert.equal(total(r.ledger) - r.agreedFee, r.due, r.code);
    }
    const first = pay('p1', 100_000);
    const r = only(book(40_000, [first, cancel('x1', first, '2026-03-05', { reversalReason: 'شيك مرفوض' }), pay('p2', 100_000, '2026-03-10', { notes: 'تحويل' })], [cut(100_000, 70_000), cut(70_000, 40_000, { date: '2026-04-20T09:00:00Z', reason: 'حذف طابق' })]));
    const line = (id: string) => r.ledger.find((l) => l.id === id)!;
    assert.match(line('p1').state, /ملغاة في 2026-03-05/);
    assert.deepEqual([line('x1').linkedTo, line('x1').date, line('x1').reason], ['REC-p1', '2026-03-05', 'شيك مرفوض']);
    assert.deepEqual([line('p2').receiptNo, line('p2').nominal, line('p2').reason], ['REC-p2', 100_000, 'تحويل']);
    assert.deepEqual(r.feeChanges.map((c) => c.date), ['2026-04-01', '2026-04-20']);
    assert.match(r.feeChanges[0].text, /100,000.*70,000.*تصغير المشروع/);
    assert.match(r.feeChanges[1].text, /70,000.*40,000.*حذف طابق/);
  });

  test('Z-07 المؤكد هو ما تفسره السجلات وحدها؛ وكل شك يحوّله إلى مراجعة يدوية بسببه', () => {
    const cuts = [cut(100_000, 40_000)];
    const paid = pay('p1', 100_000);
    assert.equal(only(book(40_000, [{ ...paid, recordedAt: '2026-04-01T08:00:00Z' }], cuts)).status, 'confirmed', 'typed in the same day, before');
    const sure = only(book(40_000, [paid, refund('r1', 10_000)], cuts));
    assert.deepEqual([sure.status, sure.checks, sure.due], ['confirmed', [], 50_000], 'a recorded partial refund is not a doubt');

    const given = refund('r1', 10_000);
    const cases: [string, any, RegExp][] = [
      ['no addendum', book(40_000, [paid]), /لا يوجد ملحق/],
      ['only a refused addendum', book(40_000, [paid], [cut(100_000, 40_000, { status: 'rejected' })]), /لا يوجد ملحق/],
      ['workshop addenda never set the fee', book(0, [paid], [cut(100_000, 0)], { file: { kind: 'workshop' } }), /لا يوجد ملحق/],
      ['the fee is not the one of the last addendum', book(30_000, [paid], cuts), /لا تطابق آخر ملحق/],
      ['more money than any fee', book(40_000, [pay('p1', 140_000)], cuts), /أكبر من أي أتعاب/],
      ['the same payment twice', book(40_000, [pay('p1', 50_000), pay('p2', 50_000)], cuts), /المبلغ نفسه في اليوم نفسه/],
      ['a cancelled refund', book(40_000, [paid, given, cancel('x1', given)], cuts), /أُلغي قيده/],
      ['a note about cash', book(40_000, [{ ...paid, notes: 'أُرجع له نقدا' }], cuts), /نقدًا دون تسجيل/],
      ['dispute', book(40_000, [paid], cuts, { file: { status: 'disputed' } }), /نزاع/],
      ['no client', book(40_000, [paid], cuts, { data: { clients: [] } }), /الزبون غير موجود/],
      ['cancelled twice', book(0, [pay('p0', 5_000), cancel('x1', pay('p0', 5_000)), cancel('x2', pay('p0', 5_000)), paid], [cut(100_000, 0)]), /أُلغيت أكثر من مرة/],
      ['a cancellation of nothing', book(40_000, [paid, cancel('x1', pay('gone', 5_000))], cuts), /حركة غير موجودة/],
      ['marked as cancelled, with no reversal', book(40_000, [{ ...paid, isVoidedPair: true }], cuts), /موسومة كملغاة/],
      ['a payment typed in after the fee was lowered', book(40_000, [pay('p1', 30_000), pay('p2', 70_000, '2026-04-02')], cuts), /بعد آخر خفض/],
      ['the same day, later', book(40_000, [{ ...paid, recordedAt: '2026-04-01T10:00:00Z' }], cuts), /بعد آخر خفض/],
      ['a payment under another client', book(40_000, [{ ...paid, clientId: 'c2' }], cuts), /زبون آخر/],
      ['a broken amount', book(40_000, [paid, pay('p2', 0.5)], cuts), /مبلغ أو تاريخ غير صالح/],
    ];
    for (const [name, data, why] of cases) {
      const r = only(data);
      assert.equal(r.status, 'review', name);
      assert.ok(r.checks.some((c) => why.test(c)), `${name}: ${r.checks.join(' | ')}`);
    }

    const t = buildClientDuesReport(db.get());
    for (const s of ['confirmed', 'review'] as const) {
      const rows = t.rows.filter((r) => r.status === s);
      assert.deepEqual(t.totals[s], { count: rows.length, due: rows.reduce((a, r) => a + r.due, 0) });
    }
    assert.equal(t.totals.confirmed.due + t.totals.review.due, t.totals.due);
  });

  test('Z-08 ما لا يدخل في المجموع لا يُخفى: أتعاب مسحها الخادم، وحركات بلا ملف، ومال في صندوق ورشة مغلقة', () => {
    const erased = buildClientDuesReport(book(null, [pay('p1', 90_000)], [], {
      file: { kind: 'workshop' },
      data: { auditLogs: [
        { id: 'l1', entityType: 'file', entityId: 'migration-step-a', action: 'تصحيح', details: 'تم تفريغ fee_total لملفات الورشة المتأثرة: ARCH-10, ARCH-1', performedBy: 'النظام', timestamp: '2026-07-01T03:00:00Z' },
        { id: 'l2', entityType: 'file', entityId: 'f1', action: 'تحديد أتعاب حساب المكتب', details: 'الأتعاب: 0 دج → 60,000 دج', performedBy: 'م', timestamp: '2026-01-05T09:00:00Z' },
      ] },
    }));
    assert.equal(erased.rows.length, 0);
    assert.deepEqual(erased.undefinedFee.map((u) => [u.code, u.received, u.feeChanges.map((c) => c.date)]), [['ARCH-1', 90_000, ['2026-01-05', '2026-07-01']]]);
    assert.match(erased.undefinedFee[0].feeChanges[0].text, /60,000/);
    assert.match(erased.undefinedFee[0].feeChanges[1].text, /مسح الخادم/);
    const other = buildClientDuesReport(book(null, [pay('p1', 90_000)], [], { data: { auditLogs: [{ id: 'l', entityId: 'migration-step-a', details: 'المتأثرة: ARCH-10', timestamp: '2026-07-01T03:00:00Z' }] } }));
    assert.deepEqual(other.undefinedFee[0].feeChanges, [], 'another file whose code only starts the same');

    const orphan = { ...pay('o1', 30_000), fileId: 'deleted' };
    const fund = (type: string, amountMinor: number) => ({ id: type, fileId: 'f1', type, amountMinor, date: '2026-02-01', description: '', createdBy: 'م' });
    const r = buildClientDuesReport(book(5_000, [pay('p1', 5_000), orphan, cancel('ox', { ...orphan, id: 'none' })], [], {
      file: { status: 'closed', projectFundEnabled: true }, data: { fundEntries: [fund('deposit', 80_000), fund('expense', 30_000)] },
    }));
    assert.deepEqual(r.orphans.map((o) => [o.fileId, o.clientName, o.kept, o.movements]), [['deleted', client.name, 30_000, 2]]);
    assert.deepEqual(r.closedFunds.map((f) => [f.code, f.cash]), [['ARCH-1', 50_000]]);
    assert.equal(r.totals.due, 0, 'listed apart, never added');
    const live = book(0, [], [], { file: { projectFundEnabled: true }, data: { fundEntries: [fund('deposit', 80_000)] } });
    assert.equal(buildClientDuesReport(live).closedFunds.length, 0, 'a running workshop holds money normally');
  });

  const run = (...args: string[]) => {
    const r = spawnSync(process.execPath, ['--import', 'tsx', 'scripts/client-refunds-report.ts', ...args], { encoding: 'utf-8' });
    return { code: r.status, printed: r.stdout + r.stderr };
  };

  test('Z-09 السكربت: لا أسماء في الطرفية، وملف خاطئ أو تالف يوقفه، ولا يكتب فوق تقرير سابق', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dues-cli-'));
    const write = (name: string, content: string) => (fs.writeFileSync(path.join(dir, name), content), path.join(dir, name));
    try {
      const good = write('good.json', JSON.stringify({ data: book(40_000, [pay('p1', 100_000)], [cut(100_000, 40_000)]) }));
      const first = run(good);
      assert.equal(first.code, 0, first.printed);
      const out = path.join(dir, 'good');
      assert.deepEqual(fs.readdirSync(out).sort(), ['client-dues-movements.csv', 'client-dues.csv', 'client-dues.html']);
      assert.ok(!first.printed.includes(client.name) && !first.printed.includes(client.phone), first.printed);
      assert.match(first.printed, /1 ملف/);
      const movements = fs.readFileSync(path.join(out, 'client-dues-movements.csv'), 'utf-8');
      assert.ok(movements.includes('REC-p1') && !movements.includes(client.name) && !movements.includes(client.phone));

      fs.appendFileSync(path.join(out, 'client-dues.csv'), 'قراري');
      const again = run(good);
      assert.notEqual(again.code, 0);
      assert.match(again.printed, /تقرير سابق/);
      assert.ok(fs.readFileSync(path.join(out, 'client-dues.csv'), 'utf-8').endsWith('قراري'), 'what was written by hand in the first report is kept');

      for (const [name, content] of [
        ['empty', '{}'], ['other', '{"data":{"Files":[]}}'], ['partial', JSON.stringify({ data: { ...book(0, []), addenda: undefined } })], ['nofiles', JSON.stringify({ data: { ...book(0, []), files: [] } })],
      ]) {
        const r = run(write(`${name}.json`, content));
        assert.notEqual(r.code, 0, `${name} must not read as "nothing is owed": ${r.printed}`);
        assert.ok(!fs.existsSync(path.join(dir, name)), name);
      }
      for (const content of [`{"clients":[{"name":"${client.name}","phone":"${client.phone}"`, `${client.name} ${client.phone}`]) {
        for (const file of ['cut.json', 'cut.json.gz']) {
          const r = run(write(file, content));
          assert.notEqual(r.code, 0);
          assert.ok(!r.printed.includes(client.name.slice(0, 4)) && !r.printed.includes(client.phone.slice(0, 6)), r.printed);
        }
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Z-11 ملف ملغى أتعابه غير محددة وفيه مال مقبوض يُذكر خارج المجموع، ولا يختفي', () => {
    for (const status of ['in_progress', 'closed']) {
      const r = buildClientDuesReport(book(null, [pay('p1', 60_000), refund('r1', 10_000)], [], { file: { status, closeReason: 'client_cancelled' } }));
      assert.deepEqual([r.rows.length, r.undefinedFee.map((u) => [u.code, u.received])], [0, [['ARCH-1', 50_000]]], status);
    }
    const invoiced = only(book(null, [{ ...pay('i1', 80_000), type: 'invoice' }, pay('p1', 100_000)]));
    assert.deepEqual([invoiced.agreedFee, invoiced.due, invoiced.status], [80_000, 20_000, 'review'], 'an old file whose only fee is its invoice');
  });

  test('Z-12 سجل تالف داخل النسخة يوقف التقرير برسالة واضحة، دون مجموع بلا معنى ودون بيانات', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dues-bad-'));
    try {
      const good = () => book(40_000, [pay('p1', 100_000, '2026-02-01', { notes: client.name })], [cut(100_000, 40_000)]);
      const broken: Record<string, (d: any) => void> = {
        'null movement': (d) => d.transactions.push(null),
        'null file': (d) => d.files.push(null),
        'text amount': (d) => (d.transactions[0].amountMinor = '100000'),
        'text fee': (d) => (d.files[0].fee_total = '40000'),
        'null fund entry': (d) => d.fundEntries.push(null),
        'addendum without a date': (d) => delete d.addenda[0].date,
      };
      for (const [name, spoil] of Object.entries(broken)) {
        const data = good();
        spoil(data);
        const file = path.join(dir, 'b.json');
        fs.writeFileSync(file, JSON.stringify({ data }));
        const r = run(file);
        assert.equal(r.code, 1, name);
        assert.match(r.printed, /^توقف: .+\n$/, `${name}: ${r.printed}`);
        assert.ok(!r.printed.includes(client.name), name);
        assert.ok(!fs.existsSync(path.join(dir, 'b')), name);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Z-13 أداة التحقق تعيد الحساب من النسخة بطريقة مستقلة، وتكشف أي فرق', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dues-verify-'));
    const verify = (...args: string[]) => {
      const r = spawnSync(process.execPath, ['scripts/verify-client-dues.mjs', ...args], { encoding: 'utf-8' });
      return { code: r.status, printed: r.stdout + r.stderr };
    };
    try {
      const wrong = pay('p1', 100_000, '2026-02-01', { notes: 'سطر; فيه "فاصلة"\nوسطر ثان' });
      const given = refund('r1', 20_000);
      const data = book(40_000, [wrong, cancel('x1', wrong), pay('p2', 90_000, '2026-02-01', { correctedFromTransactionId: 'p1' }), given, cancel('x2', given), refund('r2', 5_000)], [cut(100_000, 40_000)]);
      data.files.push({ ...data.files[0], id: 'f2', code: 'ARCH-2', fee_total: null, status: 'closed', closeReason: 'client_cancelled' }, { ...data.files[0], id: 'f3', code: 'ARCH-3' });
      data.transactions.push(pay('q1', 7_000, '2026-02-01', { fileId: 'f2' }), pay('q2', 40_000, '2026-02-01', { fileId: 'f3' }));
      const backup = path.join(dir, 'b.json');
      const out = path.join(dir, 'out');
      fs.writeFileSync(backup, JSON.stringify({ data }));
      assert.equal(run(backup, out).code, 0);
      const same = verify(backup, out);
      assert.equal(same.code, 0, same.printed);
      assert.match(same.printed, /45,000/);

      const change = (name: string, from: string | RegExp, to: string) => {
        const file = path.join(out, name);
        const before = fs.readFileSync(file, 'utf-8');
        const after = before.replace(from, to);
        assert.notEqual(after, before, name);
        fs.writeFileSync(file, after);
        const r = verify(backup, out);
        fs.writeFileSync(file, before);
        assert.equal(r.code, 1, `${name}: ${from}`);
        assert.ok(!r.printed.includes(client.name) && !r.printed.includes(client.phone), r.printed);
        return r.printed;
      };
      assert.match(change('client-dues.csv', ';45000;', ';46000;'), /ARCH-1/);
      change('client-dues.csv', /\r\nARCH-1;[^]*/, '');
      change('client-dues-movements.csv', ';90000;90000;', ';90000;80000;');
      change('client-dues-movements.csv', /\r\nARCH-1;[^\r]*;r2(?=\r|$)/, '');
      change('client-dues.html', /45,000/g, '44,000');
      assert.match(change('client-dues.html', /ARCH-2/g, 'X'), /ARCH-2/);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test('Z-10 الصفحة: المجموع وعدد الملفات لكل صنف، وتفصيل كل ملف بحركاته', () => {
    const r = buildClientDuesReport(db.get());
    const html = clientDuesHtml(r, { source: 'x', dataDate: D, madeOn: D });
    const n = (v: number) => v.toLocaleString('en-US');
    for (const s of [r.totals.confirmed, r.totals.review]) assert.ok(html.includes(n(s.due)) && html.includes(`${s.count} ملف`));
    assert.ok(html.includes('مؤكد في السجلات') && html.includes('يحتاج مراجعة يدوية') && html.includes(`${r.rows.length} ملف`));
    for (const row of r.rows) {
      const section = html.split('<article').find((a) => a.includes(`<h3>${row.code}`))!;
      assert.ok(section, row.code);
      assert.ok(section.includes(n(row.due)));
      for (const l of row.ledger) assert.ok(section.includes(l.receiptNo || l.date), `${row.code} ${l.id}`);
    }
    assert.ok(html.includes(`${db.get().files.length} ملف`), 'how much was read, to compare with the app');
  });
});
