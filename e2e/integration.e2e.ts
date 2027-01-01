import { test, describe, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser, BrowserContext, Page } from 'playwright';
import { startServer, launchBrowser, apiLogin, signedInContext, plainContext, type E2EServer } from './helpers.ts';

/**
 * The whole chain: act in the real interface, then compare what the screen shows with what the API answers and with
 * what is written on disk, and check it again after the server was killed and restarted.
 */
let server: E2EServer;
let browser: Browser;
let token = '';
let session: { token: string; user: unknown };
let ctx: BrowserContext | undefined;
const crashes: string[] = [];

const call = async (method: string, path: string, body?: unknown, as = token) => {
  const r = await fetch(`${server.baseUrl}${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(as ? { Authorization: `Bearer ${as}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await r.json()) as any;
  assert.ok(r.ok, `${method} ${path} -> ${r.status} ${JSON.stringify(json)}`);
  return json;
};

async function open(path: string, as: { token: string; user: unknown } | null = session, size = { width: 1280, height: 900 }): Promise<Page> {
  ctx = as ? await signedInContext(browser, as, size) : await plainContext(browser, { viewport: size, locale: 'ar-DZ' });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  page.on('pageerror', (e) => crashes.push(`${path}: ${e.message}`));
  await page.goto(`${server.baseUrl}/#${path}`);
  return page;
}

let n = 0;
const newFile = async (extra: Record<string, unknown> = {}) => {
  const f = await call('POST', '/api/files', {
    kind: 'office', clientName: `زبون المتصفح ${++n}`, clientPhone: `06620000${10 + n}`, propertyAddress: 'الوادي', area_m2: 100, pricingMode: 'per_m2', price_per_m2: 1000, ...extra,
  });
  await call('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
  return f;
};
const newWorkshop = (snapshot: Record<string, unknown> = {}) =>
  newFile({ kind: 'workshop', contractValue: 2_000_000, serviceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 10, percentageBasis: 'actual_expenses', ...snapshot } });
const text = (page: Page) => page.evaluate(() => document.body.innerText.replace(/[\u2066-\u2069\u200e\u200f]/g, ''));
const shows = (page: Page, value: string) =>
  page.waitForFunction((v) => document.body.innerText.replace(/[\u2066-\u2069\u200e\u200f]/g, '').includes(v), value, { timeout: 10_000 });
const closed = async (page: Page) => {
  await page.locator('[role=dialog]').waitFor({ state: 'detached', timeout: 8_000 }).catch(async () => assert.fail(`dialog still open: ${await page.locator('[role=dialog]').innerText()}`));
};
const payments = (id: string) => server.stored().transactions.filter((t: any) => t.fileId === id && t.type === 'payment');

before(async () => {
  server = await startServer(Number(process.env.E2E_PORT) || 3932);
  browser = await launchBrowser();
  session = await apiLogin(server.baseUrl, 'manager', server.passwords.manager);
  token = session.token;
});
afterEach(async () => {
  await ctx?.close();
  ctx = undefined;
  assert.deepEqual(crashes.splice(0), [], 'no page crashed');
});
after(async () => {
  await browser?.close();
  await server?.stop();
});

describe('U. من الواجهة إلى الملف المخزّن', () => {
  test('U-01 ملف دراسة جديد من النموذج: المبلغ نفسه في الشاشة والخادم والقرص، ويبقى بعد انقطاع الخادم', async () => {
    const page = await open('/files');
    await page.getByRole('button', { name: /ملف جديد/ }).first().click();
    const next = page.getByRole('button', { name: 'التالي', exact: true });
    await page.fill('#new-file-title', 'فيلا النخيل');
    await page.fill('#new-client-name', 'محمد الاختبار');
    await page.fill('#new-client-phone', '0661778899');
    await next.click();
    await page.fill('#new-prop-address', 'حي النخيل، الوادي');
    await page.fill('#new-prop-area', '187.35');
    await page.fill('#fee-rate', '1250');
    await page.locator('[role=dialog] input[type=checkbox]').first().check();
    await shows(page, '187.35'); // what is shown multiplies to the total
    await next.click();
    await page.fill('#new-file-duedate', '2027-06-30');
    await page.getByRole('button', { name: 'حفظ وفتح الملف' }).click();
    await page.waitForURL(/#\/files\/fil-/);
    await shows(page, '278,684'); // 187.35 × 1250 = 234,188 + 19%
    const id = page.url().match(/fil-[a-z0-9-]+/)![0];
    const onDisk = () => server.stored().files.find((f: any) => f.id === id);
    assert.deepEqual([onDisk().fee_ht, onDisk().tax_amount, onDisk().fee_total], [234_188, 44_496, 278_684]);
    assert.equal((await call('GET', `/api/files/${id}`)).file.fee_total, 278_684);

    await server.restart();
    await page.reload();
    await shows(page, '278,684');
    await shows(page, 'محمد الاختبار');
    assert.equal(onDisk().fee_total, 278_684);
  });

  test('U-02 دفعة من الواجهة بضغطة مزدوجة: دفعة واحدة، والباقي صحيح في كل مكان', async () => {
    const f = await newFile();
    const page = await open(`/files/${f.id}/money`);
    await page.getByRole('button', { name: /تسجيل دفعة/ }).first().click();
    await page.fill('#pay-amount', '37500');
    await page.getByRole('button', { name: /اعتماد وتسجيل الدفعة/ }).dblclick();
    await shows(page, '62,500');
    assert.deepEqual(payments(f.id).map((t: any) => t.amountMinor), [37_500]);
    assert.equal((await call('GET', `/api/files/${f.id}/finance`)).balance.remainingBalance, 62_500);
  });

  test('U-03 انقطع الاتصال بعد تسجيل الدفعة وقبل الرد: النموذج يبقى مفتوحًا، والإعادة لا تكررها', async () => {
    const f = await newFile();
    const page = await open(`/files/${f.id}/money`);
    await page.getByRole('button', { name: /تسجيل دفعة/ }).first().click();
    await page.fill('#pay-amount', '20000');
    const submit = page.getByRole('button', { name: /اعتماد وتسجيل الدفعة/ });
    // The server records the payment, but its answer never reaches the browser
    await page.route('**/api/transactions', async (route) => { await route.fetch(); await route.abort('connectionreset'); }, { times: 1 });
    await submit.click();
    await page.waitForFunction(() => !(document.querySelector('[form="add-payment-form"]') as HTMLButtonElement)?.disabled);
    assert.ok(await page.locator('#pay-amount').isVisible(), 'the form stays open');
    assert.equal(await page.inputValue('#pay-amount'), '20000');
    assert.equal(payments(f.id).length, 1);
    await submit.click();
    await shows(page, '80,000');
    assert.deepEqual(payments(f.id).map((t: any) => t.amountMinor), [20_000], 'one payment only');
  });

  test('U-04 صندوق ورشة: إيداع ومصروف من الواجهة، والأرقام تطابق الخادم والقرص', async () => {
    const f = await newWorkshop();
    const page = await open(`/files/${f.id}/fund`);
    await page.getByRole('button', { name: 'إيداع دفعة من المالك' }).first().click();
    await page.fill('#fund-deposit-amount', '800000');
    await page.fill('#fund-deposit-desc', 'الدفعة الأولى');
    await page.locator('button[form=fund-deposit-form]').click();
    await closed(page);
    await shows(page, '800,000');
    await page.getByRole('button', { name: 'تسجيل مصروف ورشة' }).first().click();
    await page.fill('#fund-exp-amount', '123450');
    await page.fill('#fund-exp-desc', 'إسمنت');
    await page.locator('button[form=fund-expense-form]').click();
    await closed(page);
    await shows(page, '676,550');
    const { summary } = await call('GET', `/api/files/${f.id}/fund`);
    assert.deepEqual([summary.actualCashInFund, summary.accruedOfficeFee], [676_550, 12_345]);
    await shows(page, '664,205'); // what is left after the office's 12,345
    assert.equal(server.stored().fundEntries.filter((e: any) => e.fileId === f.id).length, 2);
  });

  test('U-05 الزبون يوافق من رابطه الخاص، والطاقم يرى الموافقة', async () => {
    const f = await newFile();
    const { token: link } = await call('POST', `/api/clients/${f.clientId}/generate-token`, {});
    const task = await call('POST', `/api/files/${f.id}/tasks`, { title: 'اعتماد واجهة المبنى', publishedToClient: true });
    const page = await open(`/portal/${link}`, null, { width: 390, height: 844 });
    await shows(page, 'اعتماد واجهة المبنى');
    await page.getByRole('button', { name: /موافق/ }).first().click();
    await shows(page, 'تمت الموافقة');
    assert.equal(server.stored().tasks.find((t: any) => t.id === task.id).clientAction, 'approved');
    assert.ok(!(await text(page)).includes('undefined'));
  });

  test('U-06 وثيقة تُرفع من الواجهة وتُقرأ بعد إعادة التشغيل بالمحتوى نفسه', async () => {
    const f = await newFile();
    const page = await open(`/files/${f.id}/docs`);
    await page.getByRole('button', { name: /رفع|إضافة وثيقة/ }).first().click();
    const content = Buffer.from('%PDF-1.4\nمحتوى أصلي\n%%EOF\n');
    await page.setInputFiles('#doc-file-input', { name: 'رخصة.pdf', mimeType: 'application/pdf', buffer: content });
    await page.fill('#doc-title', 'رخصة البناء النهائية');
    await page.locator('[role=dialog] button[type=submit], [role=dialog] button:has-text("حفظ")').last().click();
    await closed(page);
    await shows(page, 'رخصة البناء النهائية');
    await server.restart();
    const doc = server.stored().documents.find((d: any) => d.fileId === f.id);
    const r = await fetch(`${server.baseUrl}/api/documents/${doc.id}/content`, { headers: { Authorization: `Bearer ${token}` } });
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), content);
  });

  const clean = async (page: Page, route: string, label: string) => {
    await page.goto(`${server.baseUrl}/#${route}`);
    await page.waitForFunction(() => document.body.innerText.trim().length > 40 && !document.querySelector('[aria-busy=true]'), null, { timeout: 15_000 });
    const body = await text(page);
    for (const bad of ['NaN', 'undefined', '[object Object]', 'Invalid Date']) assert.ok(!body.includes(bad), `${label} ${route} shows ${bad}`);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${label} ${route} scrolls sideways`);
  };

  test('U-07 كل صفحات المسير تُفتح بلا خطأ، بالعربية والفرنسية، على الحاسوب والهاتف', async () => {
    const f = await newWorkshop();
    await call('POST', `/api/files/${f.id}/fund/deposits`, { amount: 100_000, date: '2026-06-01', description: 'إيداع' });
    const routes = ['/today', '/files', `/files/${f.id}`, `/files/${f.id}/work`, `/files/${f.id}/fund`, `/files/${f.id}/docs`, '/clients', `/clients/${f.clientId}`, '/projects-management', '/contractors', '/marketing', '/treasury', '/settings', '/settings/users', '/settings/audit', `/files/${f.id}/workshop-report/print`];
    for (const lang of ['ar', 'fr']) {
      for (const size of [{ width: 1280, height: 900 }, { width: 390, height: 844 }]) {
        const page = await open('/today', session, size);
        await page.evaluate((l) => localStorage.setItem('dar_lang', l), lang);
        await page.reload();
        for (const route of routes) await clean(page, route, `${lang} ${size.width}`);
        assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
        await ctx!.close();
      }
    }
  });

  test('U-08 كل دور يفتح صفحاته بلا خطأ، ومن لا يرى المال لا تظهر له الخزينة', async () => {
    for (const role of ['architect', 'workshop', 'finance', 'viewer']) {
      const who = await apiLogin(server.baseUrl, role, server.passwords[role]);
      const mine = await call('GET', '/api/files', undefined, who.token);
      const page = await open('/today', who);
      for (const route of ['/today', '/files', `/files/${mine[0].id}`, `/files/${mine[0].id}/work`, '/clients', '/projects-management', '/contractors', '/treasury', '/settings']) await clean(page, route, role);
      await page.goto(`${server.baseUrl}/#/today`);
      await page.locator('aside nav a').first().waitFor();
      assert.equal(await page.locator('aside nav a[href="#/treasury"]').count(), role === 'finance' ? 1 : 0, role);
      await ctx!.close();
    }
  });
});

describe('V. إصلاحات الواجهة من المرحلة الأولى', () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Algiers' }).format(new Date());
  const draft = (extra: Record<string, unknown> = {}) =>
    call('POST', '/api/files', { kind: 'office', clientName: `زبون عرض ${++n}`, clientPhone: `06630000${10 + n}`, propertyAddress: 'الوادي', area_m2: 100, pricingMode: 'per_m2', price_per_m2: 1000, ...extra });
  const putDeposit = (id: string, amount: number) => call('POST', `/api/files/${id}/fund/deposits`, { amount, date: '2026-06-01', description: 'الدفعة الوحيدة' });

  test('V-01 إيداع واحد يظهر في مخطط إيداعات المالك', async () => {
    const f = await newWorkshop();
    await call('PATCH', `/api/files/${f.id}`, { portalShowWorkshopReport: true });
    await putDeposit(f.id, 333_000);
    const { token: link } = await call('POST', `/api/clients/${f.clientId}/generate-token`, {});
    const page = await open(`/portal/${link}`, null);
    await shows(page, '333,000');
    assert.ok((await text(page)).includes('01/06/2026'), 'the date of the only deposit is listed');
  });

  test('V-02 ملف موعده اليوم ليس «متأخرًا» في لوحة التحكم', async () => {
    const f = await draft({ title: 'موعده اليوم تمامًا', dueDate: today });
    await call('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    const page = await open('/today');
    const row = await page.locator('tr', { hasText: 'موعده اليوم تمامًا' }).first().innerText();
    assert.ok(!row.includes('متأخر'), row);
  });

  test('V-03 تفعيل صندوق بنسبة متابعة 0% يحفظ 0 لا 15', async () => {
    const f = await newFile();
    const page = await open(`/files/${f.id}`);
    await page.locator('details', { hasText: 'تفعيل صندوق الورشة' }).locator('summary').click();
    await page.getByRole('button', { name: /تفعيل صندوق/ }).first().click();
    await page.fill('#init-fund-cpm2', '30000');
    await page.fill('#init-fund-pct', '0');
    await page.locator('[role=dialog]').getByRole('button', { name: /تفعيل صندوق/ }).click();
    await closed(page);
    assert.equal(server.stored().files.find((x: any) => x.id === f.id).workshopEstimate.supervisionFeePercent, 0);
  });

  test('V-04 حساب الزبون: أموال الصندوق الحقيقية، ولا خطة فارغة بأصفار', async () => {
    const f = await newFile({ kind: 'workshop', serviceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 10, percentageBasis: 'actual_expenses' } });
    await call('PATCH', `/api/files/${f.id}`, { portalShowWorkshopReport: true });
    await putDeposit(f.id, 444_000);
    const { rawToken } = await call('POST', `/api/clients/${f.clientId}/invite-account`, {});
    const client = await call('POST', `/api/auth/invite/${rawToken}/accept`, { fullName: 'زبون', username: `browserclient${n}`, password: 'Client2026!' }, '');
    const page = await open(`/me/files/${f.id}`, client);
    await shows(page, '444,000');
    const body = (await text(page)).replace(/\s+/g, ' ');
    assert.ok(body.includes('إجمالي دفعاتكم للورشة: 444,000'), body);
    assert.ok(!body.includes('ميزانية الأشغال 0'), 'no plan made of zeros');
  });

  test('V-05 مقايسة غير مقبولة: صفحة المال تقول إنها ليست من المستحقات، والخزينة تعرضها خارج المجموع', async () => {
    const f = await draft({ price_per_m2: 7_770 });
    const page = await open(`/files/${f.id}/money`);
    await shows(page, 'مقايسة غير مقبولة');
    await page.goto(`${server.baseUrl}/#/treasury`);
    await shows(page, 'مقايسات لم تُقبل بعد');
    await shows(page, '777,000');
    const { claims } = await call('GET', '/api/treasury/overview');
    assert.ok(!claims.activeStudyFiles.some((x: any) => x.fileId === f.id));
  });

  test('V-06 تعديل تقدير ورشة شهرية لا يطلب نسبة مئوية', async () => {
    const f = await newWorkshop({ pricingMethod: 'monthly', value: 40_000, monthlyAmount: 40_000 });
    await call('PATCH', `/api/files/${f.id}`, { quoteStatus: 'draft' });
    const page = await open(`/files/${f.id}`);
    await page.getByRole('button', { name: /تعديل التقدير|تعديل الميزانية/ }).first().click();
    await page.locator('#edit-est-manual, #edit-est-cpm2').first().waitFor();
    assert.equal(await page.locator('#edit-est-pct').count(), 0);
  });
});

describe('W. إصلاحا TVA والتدوير على الشاشة', () => {
  test('W-01 فصل لا يحوي إلا إرجاعًا: البطاقة وملخص TVA وملف CSV تقول كلها ‎-9,500', async () => {
    const f = await newFile({ taxEnabled: true, taxRate: 19 });
    await call('POST', `/api/files/${f.id}/payments`, { amount: 119_000, date: '2024-02-10' });
    await call('POST', `/api/files/${f.id}/addenda`, { reason: 'تقليص', newArea: 50, newPricePerM2: 1000 });
    await call('POST', `/api/files/${f.id}/refunds`, { amount: 59_500, date: '2024-08-05' });
    const page = await open('/treasury');
    const period = async (from: string, to: string) => {
      const loaded = page.waitForResponse((r) => r.url().includes(`from=${from}`) && r.url().includes(`to=${to}`));
      await page.locator('input[type=date]').nth(0).fill(from);
      await page.locator('input[type=date]').nth(1).fill(to);
      await loaded;
    };
    await page.getByRole('button', { name: 'ملخص الضريبة (TVA) والمحاسب' }).click();
    await period('2024-07-01', '2024-09-30');
    await shows(page, 'TVA محصّلة: -9,500');
    const row = (await page.locator('tr', { hasText: f.code }).first().innerText()).replace(/[\u2066-\u2069\u200e\u200f]/g, '');
    assert.match(row, /-59,500[^\d]+-9,500/);
    const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'تصدير CSV' }).last().click()]);
    const chunks: Buffer[] = [];
    for await (const c of await download.createReadStream()) chunks.push(c as Buffer);
    const csv = Buffer.concat(chunks).toString('utf8').split('\r\n').filter((l) => l.includes(f.code));
    assert.deepEqual(csv.map((l) => l.replace(/["']/g, '').split(';').slice(-3)), [['-59500', '-50000', '-9500'], ['59500', '-59500', '-9500']]);
    await period('2024-01-01', '2024-12-31');
    await shows(page, 'TVA محصّلة: 9,500');
  });

  test('W-02 مصروف بالكمية 50.23 × 1250: الشاشة والمسجل 62,788', async () => {
    const f = await newWorkshop();
    await call('POST', `/api/files/${f.id}/fund/deposits`, { amount: 500_000, date: '2026-06-01', description: 'إيداع' });
    const page = await open(`/files/${f.id}/fund`);
    await page.getByRole('button', { name: 'تسجيل مصروف ورشة' }).first().click();
    await page.getByRole('button', { name: /الكمية/ }).first().click();
    await page.fill('#fund-exp-qty', '50.23');
    await page.fill('#fund-exp-uprice', '1250');
    await shows(page, '62,788');
    await page.fill('#fund-exp-desc', 'بلاط');
    await page.locator('button[form=fund-expense-form]').click();
    await closed(page);
    assert.equal(server.stored().fundEntries.find((e: any) => e.fileId === f.id && e.type === 'expense').amountMinor, 62_788);
  });

  test('W-03 ميزانية البناء بالمتر من الواجهة: المعروض = المحفوظ', async () => {
    const f = await newFile({ area_m2: 50.23 });
    const page = await open(`/files/${f.id}`);
    await page.locator('details', { hasText: 'تفعيل صندوق الورشة' }).locator('summary').click();
    await page.getByRole('button', { name: /تفعيل صندوق/ }).first().click();
    await page.fill('#init-fund-cpm2', '1250');
    await page.fill('#init-fund-pct', '10');
    await shows(page, '62,788');
    await page.locator('[role=dialog]').getByRole('button', { name: /تفعيل صندوق/ }).click();
    await closed(page);
    assert.equal(server.stored().files.find((x: any) => x.id === f.id).workshopEstimate.estimatedConstructionCost, 62_788);
  });
});

describe('X. استرداد مستحق للزبون على الشاشة', () => {
  const TVA = { taxEnabled: true, taxRate: 19 };
  const balance = async (id: string) => (await call('GET', `/api/files/${id}/finance`)).balance;
  const refunds = (id: string) => server.stored().transactions.filter((t: any) => t.fileId === id && t.type === 'refund');
  const paidInFull = async (extra: Record<string, unknown> = {}) => {
    const f = await newFile({ ...TVA, ...extra });
    await call('POST', `/api/files/${f.id}/payments`, { amount: 119_000, date: '2026-06-01' });
    return f;
  };
  const cut = (id: string, newArea = 0) => call('POST', `/api/files/${id}/addenda`, { reason: 'تنازل', newArea });
  const openRefund = async (page: Page) => {
    await page.getByRole('button', { name: 'إرجاع مبلغ للزبون…' }).click();
    await page.locator('#refund-amount').waitFor();
  };
  const submit = (page: Page) => page.locator('button[form=refund-form]').click();

  test('X-01 من ملحق بصفر إلى آخر دينار: إنذار، فحالة واضحة، فإرجاع جزئي، فكامل، ويبقى بعد انقطاع الخادم', async () => {
    const f = await paidInFull();
    const page = await open(`/files/${f.id}/money`);
    await shows(page, 'مسوى');
    await page.getByRole('button', { name: /ملحق/ }).first().click();
    await page.fill('#addendum-area', '0');
    await page.fill('#addendum-reason', 'تنازل كامل عن الأتعاب');
    await shows(page, 'سيصبح مستحقًا للزبون');
    assert.match(await page.locator('[role=dialog]').innerText(), /119,000/, 'the warning gives the amount before anything is saved');
    await page.locator('button[form=addendum-form]').click();
    await closed(page);
    await shows(page, 'استرداد مستحق للزبون');
    assert.ok(!(await text(page)).includes('الملف مسوى مالياً بالكامل'));
    assert.ok(!/100\s*م²\s*×/.test(await text(page)), 'the old area is not shown as the source of a fee of 0');

    await openRefund(page);
    assert.equal(await page.inputValue('#refund-amount'), '119000', 'everything owed is proposed');
    await page.fill('#refund-amount', '119001');
    await submit(page);
    await shows(page, 'ولا يتجاوز المستحق للزبون');
    await page.fill('#refund-amount', '30000');
    await page.fill('#refund-date', '2026-07-01');
    await page.fill('#refund-notes', 'قسط أول');
    await shows(page, 'هذا التاريخ في شهر سابق');
    await shows(page, '89,000');
    await submit(page);
    await closed(page);
    await shows(page, 'أُرجع للزبون');
    assert.deepEqual(refunds(f.id).map((t: any) => [t.amountMinor, t.date, t.notes]), [[30_000, '2026-07-01', 'قسط أول']]);
    assert.equal((await balance(f.id)).overpaidAmount, 89_000);

    await openRefund(page);
    assert.equal(await page.inputValue('#refund-amount'), '89000');
    await submit(page);
    await closed(page);
    await page.getByRole('button', { name: 'إرجاع مبلغ للزبون…' }).waitFor({ state: 'detached' });
    await server.restart();
    await page.reload();
    await shows(page, 'الملف مسوى مالياً بالكامل');
    assert.deepEqual([refunds(f.id).length, (await balance(f.id)).totalPaid, (await balance(f.id)).settlementStatus], [2, 0, 'settled']);
    assert.equal(server.stored().files.find((x: any) => x.id === f.id).status === 'closed', false, 'the contract is still open');
  });

  test('X-02 نقرة مزدوجة أو إجابة ضائعة: إرجاع واحد', async () => {
    const f = await paidInFull();
    await cut(f.id);
    const page = await open(`/files/${f.id}/money`);
    await openRefund(page);
    await page.fill('#refund-amount', '30000');
    // The server records the refund, but its first answer never arrives
    let sent = 0;
    await page.route('**/refunds', async (route) => {
      if (sent++ > 0) return route.continue();
      await route.fetch();
      await route.abort('connectionreset');
    });
    await page.locator('button[form=refund-form]').dblclick();
    await shows(page, 'لن يُسجل المبلغ مرتين');
    await submit(page);
    await closed(page);
    assert.equal(sent, 2, 'the double click sent one request, the second press sent another');
    assert.equal(refunds(f.id).length, 1);
    assert.equal((await balance(f.id)).overpaidAmount, 89_000);
  });

  test('X-03 الخزينة ولوحة التحكم وصفحة الزبون تقول المبلغ نفسه، خارج مستحقات المكتب', async () => {
    const f = await paidInFull({ price_per_m2: 1_111 }); // 132,209 to pay, 119,000 received
    const before = await call('GET', '/api/treasury/overview');
    await cut(f.id, 10); // 1,111 × 10 + 19% = 13,221
    const { claims } = await call('GET', '/api/treasury/overview');
    assert.equal(claims.clientRefundsDue - before.claims.clientRefundsDue, 105_779);
    const total = claims.clientRefundsDue.toLocaleString('en-US');

    const page = await open('/treasury');
    await shows(page, 'استرداد مستحق للزبائن');
    await shows(page, total);
    await shows(page, '105,779');
    await page.goto(`${server.baseUrl}/#/today`);
    await shows(page, 'مبالغ مستحقة للزبائن لم تُرجع');
    await shows(page, total);
    await page.goto(`${server.baseUrl}/#/clients/${f.clientId}`);
    await shows(page, 'استرداد مستحق للزبون');
    await shows(page, '105,779');
  });

  test('X-04 بوابة الزبون لا تقول «مسوى» والمكتب مدين له، ولو أُلغي الملف', async () => {
    const f = await paidInFull();
    await cut(f.id, 50);
    const { token: link } = await call('POST', `/api/clients/${f.clientId}/generate-token`, {});
    const page = await open(`/portal/${link}`, null, { width: 390, height: 844 });
    await shows(page, 'مبلغ مستحق لكم');
    await shows(page, '59,500');
    assert.ok(!(await text(page)).includes('مسوى بالكامل'));
    await call('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped' });
    await page.reload();
    await shows(page, 'مبلغ مستحق لكم');
    await call('POST', `/api/files/${f.id}/refunds`, { amount: 59_500 });
    await page.reload();
    await shows(page, 'ملغى');
    assert.ok(!(await text(page)).includes('مبلغ مستحق لكم'));
  });

  test('X-05 الإلغاء ينبّه إلى الدين ولا يسقطه، والإرجاع ممكن بعده من الشاشة', async () => {
    const f = await paidInFull();
    await cut(f.id, 50);
    await call('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped' });
    const page = await open(`/files/${f.id}/money`);
    await shows(page, 'ما زال المكتب مدينًا للزبون');
    await openRefund(page);
    await submit(page);
    await closed(page);
    await shows(page, 'لا توجد مستحقات');
    assert.deepEqual(refunds(f.id).map((t: any) => t.amountMinor), [59_500]);
  });

  test('X-06 سجل الدفعات والوصل: الإرجاع حركة مستقلة بالسالب، على الهاتف أيضًا، ولا «تصحيح» له', async () => {
    const f = await paidInFull();
    await cut(f.id, 50);
    await call('POST', `/api/files/${f.id}/refunds`, { amount: 59_500, date: '2026-07-01' });
    const page = await open(`/files/${f.id}/money`, session, { width: 390, height: 844 });
    const card = page.locator('div.rounded-lg', { hasText: 'RMB-2026-' }).filter({ hasText: 'إرجاع للزبون' }).last();
    await card.waitFor();
    const shown = (await card.innerText()).replace(/[\u2066-\u2069\u200e\u200f]/g, '');
    assert.match(shown, /-59,500/);
    assert.ok(!shown.includes('دفعة مقبوضة'), shown);
    assert.ok(!/تصحيح/.test(shown), shown);
    await page.goto(`${server.baseUrl}/#/files/${f.id}/payments/${refunds(f.id)[0].id}/print`);
    await shows(page, 'وصل إرجاع مبلغ');
    await shows(page, '59500');
  });

  test('X-08 ملف قديم عُطّل حساب مكتبه وعليه مال للزبون: يبقى الدين ظاهرًا وقابلًا للإرجاع من الشاشة', async () => {
    const f = await newWorkshop();
    await server.restart((data) => {
      Object.assign(data.files.find((x: any) => x.id === f.id), { officeAccountEnabled: false, pricingMode: 'fixed', fee_total: 0 });
      data.transactions.push({ id: `tx-old-${f.id}`, fileId: f.id, clientId: f.clientId, type: 'payment', amountMinor: 100_000, date: '2026-06-01', receiptNo: 'REC-2026-9001', createdBy: 'قديم' });
    });
    const page = await open(`/files/${f.id}/money`);
    await shows(page, 'استرداد مستحق للزبون');
    await openRefund(page);
    await submit(page);
    await closed(page);
    assert.deepEqual(refunds(f.id).map((t: any) => t.amountMinor), [100_000]);
  });

  test('X-09 بعد خفض الأتعاب إلى صفر لا يقبل نموذج الدفعة مالًا جديدًا', async () => {
    const f = await newFile();
    await cut(f.id);
    const page = await open(`/files/${f.id}/money`);
    await page.getByRole('button', { name: 'تسجيل دفعة' }).first().click();
    await page.locator('[role=dialog] input[type=number]').first().fill('5000');
    await shows(page, 'يتجاوز المتبقي');
    assert.equal(await page.locator('button[form=add-payment-form]').isDisabled(), true);
  });

  test('X-10 إلغاء إرجاع سُجل بالخطأ يظهر بالموجب: المال عاد إلى المكتب', async () => {
    const f = await paidInFull();
    await cut(f.id, 50);
    const { transaction } = await call('POST', `/api/files/${f.id}/refunds`, { amount: 59_500, date: '2026-07-01' });
    await call('POST', '/api/transactions/reverse', { originalTransactionId: transaction.id, reversalReason: 'لم يُسلَّم المال' });
    const page = await open(`/files/${f.id}/money`);
    await page.getByText('إظهار القيود الملغاة').click();
    const row = page.locator('tbody tr', { hasText: 'لم يُسلَّم المال' });
    await row.waitFor({ timeout: 8_000 });
    const shown = (await row.innerText()).replace(/[\u2066-\u2069\u200e\u200f]/g, '');
    assert.match(shown, /59,500/);
    assert.ok(!/-\s*59,500/.test(shown), shown);
    await shows(page, 'استرداد مستحق للزبون');
  });

  test('X-07 بالفرنسية: الحالة والنافذة مترجمتان', async () => {
    const f = await paidInFull();
    await cut(f.id);
    const page = await open(`/files/${f.id}/money`);
    await page.evaluate(() => localStorage.setItem('dar_lang', 'fr'));
    await page.reload();
    await shows(page, 'Remboursement dû au client');
    await page.getByRole('button', { name: 'Rembourser le client…' }).click();
    await shows(page, 'Le contrat reste en vigueur');
  });
});

describe('Y. تثبيت الفترات السابقة على الشاشة', () => {
  const today = new Date(Date.now() + 3_600_000).toISOString().slice(0, 10); // Algeria is UTC+1
  const start = new Date(Date.UTC(Number(today.slice(0, 4)), Math.floor((Number(today.slice(5, 7)) - 1) / 3) * 3 - 3, 1));
  const past = new Date(start.getTime() + 9 * 86_400_000).toISOString().slice(0, 10); // tenth day of last quarter
  const to = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 0)).toISOString().slice(0, 10);
  const lastQuarter = () => call('GET', `/api/treasury/overview?from=${start.toISOString().slice(0, 10)}&to=${to}`);
  const figures = (t: any) => [t.inflows.collectedStudyGross, t.inflows.collectedTvaPortion, t.outflows.totalOfficeExpenses, t.result.netCashInBox];
  const openLastQuarter = async (page: Page) => {
    await page.goto(`${server.baseUrl}/#/treasury`);
    await page.getByRole('button', { name: 'الثلاثي الماضي' }).click();
  };
  const figure = async (page: Page, k: string) => (await page.locator(`.print\\:hidden tr[data-figure=${k}]`).innerText()).replace(/[\u2066-\u2069\u200e\u200f]/g, '').match(/-?[\d,]+(?= دج)/g);

  test('Y-20 إلغاء دفعة الثلاثي الماضي من صفحة الملف: أرقام الثلاثي ثابتة، والتسوية تُصدر وتُطبع وتبقى بعد انقطاع الخادم', async () => {
    const f = await newFile({ taxEnabled: true, taxRate: 19 });
    const { transaction } = await call('POST', `/api/files/${f.id}/payments`, { amount: 119_000, date: past });
    const before = figures(await lastQuarter());
    const page = await open(`/files/${f.id}/money`);
    await page.addInitScript(() => {
      window.print = () => { (window as any).printed = document.querySelector('.print-report')?.textContent; window.dispatchEvent(new Event('afterprint')); };
    });
    await page.locator('tbody tr', { hasText: '119,000' }).getByRole('button').last().click();
    await page.getByRole('menuitem', { name: 'عكس القيد' }).click();
    await shows(page, 'تبقى أرقام فترة الدفعة كما هي');
    await page.locator('[role=dialog] textarea, [role=dialog] input').first().fill('سُجلت على ملف خطأ');
    await page.getByRole('button', { name: 'تأكيد القيد العكسي' }).click();
    await closed(page);
    const reversal = server.stored().transactions.find((t: any) => t.reversalOfTransactionId === transaction.id);
    assert.deepEqual([reversal.accountingDate, reversal.taxRate], [today, 19]);
    assert.deepEqual(figures(await lastQuarter()), before);

    await page.reload(); // installs the print stub
    await openLastQuarter(page);
    await shows(page, 'أرقام هذه الفترة ثابتة');
    await page.getByRole('button', { name: 'عرض التسوية' }).click();
    await shows(page, 'لا يعفي من التصريح التصحيحي');
    const { current } = await call('GET', `/api/treasury/settlements?from=${start.toISOString().slice(0, 10)}&to=${to}`);
    const text3 = (k: string) => [current.reported[k], current.effect[k], current.adjusted[k]].map((v: number) => v.toLocaleString('en-US'));
    assert.deepEqual(await figure(page, 'tva'), text3('tva'));
    assert.deepEqual(await figure(page, 'ttc'), text3('ttc'));

    await page.getByRole('button', { name: 'إصدار التسوية' }).click();
    await shows(page, `TSW-${today.slice(0, 4)}-0001`);
    await page.getByRole('button', { name: 'إصدار التسوية' }).waitFor({ state: 'detached' }); // nothing new to issue
    const [issued] = server.stored().periodSettlements;
    assert.ok(issued.lines.some((l: any) => l.id === reversal.id && l.amount === -119_000 && l.tva === -19_000));
    assert.deepEqual(figures(await lastQuarter()), before);

    await page.locator('li', { hasText: issued.number }).getByRole('button', { name: 'طباعة' }).click();
    await page.waitForFunction(() => (window as any).printed);
    const printed = await page.evaluate(() => (window as any).printed as string);
    assert.ok(printed.includes(issued.number) && printed.includes(transaction.receiptNo) && printed.includes('لا يعفي'), printed);
    const [download] = await Promise.all([page.waitForEvent('download'), page.locator('li', { hasText: issued.number }).getByRole('button', { name: 'CSV' }).click()]);
    assert.equal(download.suggestedFilename(), `${issued.number}.csv`);

    await server.restart();
    assert.deepEqual(server.stored().periodSettlements, [issued]);
    assert.deepEqual(figures(await lastQuarter()), before);
    await page.goto(`${server.baseUrl}/#/files/${f.id}/money`);
    await shows(page, 'مستحق على الزبون');
  });

  test('Y-21 مصروف من الثلاثي الماضي: التصحيح ثم الإلغاء من الشاشة سطران بتاريخ اليوم مع أصلهما', async () => {
    await call('POST', '/api/treasury/expenses', { date: past, category: 'rent', amount: 41_000, note: 'كراء الشاشة', paymentMethod: 'cash' });
    const before = figures(await lastQuarter());
    const page = await open('/treasury');
    await openLastQuarter(page);
    const row = (amount: string) => // the amount cell, not the reason of a correction, which also names both amounts
      page.locator('tbody tr', { hasText: 'كراء الشاشة' }).filter({ has: page.locator('td.text-end', { hasText: new RegExp(`^[^\\d-]*${amount}`) }) });
    await row('41,000').getByTitle('تعديل').click();
    await shows(page, 'يُسجل تصحيحًا بتاريخ اليوم');
    await page.locator('input[type=number]').fill('44000');
    await page.getByRole('button', { name: 'حفظ', exact: true }).click();
    await shows(page, 'صُحّح بتاريخ');
    assert.equal(await row('41,000').getByTitle('تعديل').count(), 0, 'the original stays as it was');
    assert.deepEqual(figures(await lastQuarter()), before);

    await page.getByRole('button', { name: 'هذا الشهر' }).click();
    await row('44,000').waitFor();
    assert.match(await row('-41,000').innerText(), /إلغاء · الأصل بتاريخ/);
    await row('44,000').getByTitle('إلغاء').click();
    await shows(page, 'وتبقى فترة المصروف كما هي');
    await page.getByRole('button', { name: 'تأكيد الإلغاء' }).click();
    await row('-44,000').waitFor();
    assert.deepEqual(figures(await lastQuarter()), before);
    const mine = server.stored().officeExpenses.filter((e: any) => e.note === 'كراء الشاشة');
    assert.deepEqual(mine.map((e: any) => [e.amount, e.date, Boolean(e.voidedAt)]), [[44_000, past, true], [41_000, past, true]]);
  });

  test('Y-22 بالفرنسية وعلى الهاتف: كشف الفترة والمداخيل السالبة مقروءة', async () => {
    const f = await newFile({ taxEnabled: true, taxRate: 19 });
    const { transaction } = await call('POST', `/api/files/${f.id}/payments`, { amount: 23_800, date: past });
    await call('POST', `/api/files/${f.id}/payments/${transaction.id}/correct`, { amount: 11_900, reason: 'المبلغ الصحيح' });
    const page = await open('/treasury', session, { width: 390, height: 844 });
    await page.evaluate(() => localStorage.setItem('dar_lang', 'fr'));
    await page.reload();
    await page.getByRole('button', { name: 'Détail des encaissements' }).click();
    await shows(page, 'Correction: Honoraires étude');
    await shows(page, '-23,800');
    await page.getByRole('button', { name: 'Trimestre dernier' }).click();
    await page.getByRole('button', { name: 'Voir la régularisation' }).click();
    await shows(page, 'Période telle qu’enregistrée');
    await shows(page, 'déclaration rectificative');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'no sideways scrolling');
  });
});
