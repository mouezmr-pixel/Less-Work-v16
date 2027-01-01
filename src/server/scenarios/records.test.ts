import '../test_env.ts'; // must stay first: isolates the database
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.ts';
import { getBlobStore } from '../blobstore/index.ts';
import { setupScenarioServer, api, ok, office, workshop, deposit, expense, fund, stored, userId, baseUrlOf, D } from './harness.ts';

setupScenarioServer();

const b64 = (s: string | Buffer) => Buffer.from(s).toString('base64');
const PDF = (text: string) => ({ fileName: 'خطة الطابق (نهائي).pdf', mimeType: 'application/pdf', contentBase64: b64(`%PDF-1.4\n${text}\n%%EOF\n`) });
const PNG = `data:image/png;base64,${b64('fake-image')}`;
const raw = async (path: string, as?: string) => {
  const r = await fetch(`${baseUrlOf()}${path}`, as ? { headers: { Authorization: `Bearer ${as}` } } : {});
  return { status: r.status, type: r.headers.get('content-type') ?? '', disposition: r.headers.get('content-disposition') ?? '', text: await r.text() };
};
const session = (role: string) => db.createSession(userId(role));

describe('Q. الوثائق والوصولات', () => {
  test('Q-01 رفع، قراءة، استبدال، حذف: المحتوى المعروض هو آخر ما رُفع', async () => {
    const f = await office();
    const url = `/api/files/${f.id}/documents`;
    const doc = await ok('POST', url, { title: 'مخطط', docType: 'plans', ...PDF('v1') });
    const manager = session('manager');
    const first = await raw(`/api/documents/${doc.id}/content`, manager);
    assert.ok(first.text.includes('v1'));
    assert.match(first.type, /application\/pdf/);
    assert.ok(decodeURIComponent(first.disposition).includes('خطة'), first.disposition);
    await ok('PUT', `/api/documents/${doc.id}/file`, { ...PDF('v2'), title: 'مخطط معدل' });
    assert.ok((await raw(`/api/documents/${doc.id}/content?download=1`, manager)).text.includes('v2'));
    const kept = (await ok('GET', `/api/files/${f.id}`)).documents.find((d: any) => d.id === doc.id);
    assert.equal(kept.title, 'مخطط معدل');
    await ok('DELETE', `/api/documents/${doc.id}`);
    assert.equal((await raw(`/api/documents/${doc.id}/content`, manager)).status, 404);
  });

  test('Q-02 المحتوى يجب أن يطابق الصيغة، والحجم حده 15 ميغابايت تمامًا', async () => {
    const f = await office();
    const send = (body: object) => api('POST', `/api/files/${f.id}/documents`, { title: 'و', docType: 'plans', ...body });
    const bad = [
      { fileName: 'x.pdf', mimeType: 'application/pdf', contentBase64: b64('<html>') },
      { fileName: 'x.txt', mimeType: 'text/plain', contentBase64: b64('  <script>alert(1)</script>') },
      { fileName: 'x.html', mimeType: 'text/html', contentBase64: b64('<html>') },
      { fileName: 'x.svg', mimeType: 'image/svg+xml', contentBase64: b64('<svg/>') },
      { fileName: 'x.png', mimeType: 'application/pdf', contentBase64: b64('%PDF-1.4') },
      { fileName: 'x.pdf', mimeType: 'application/pdf', contentBase64: '' },
      { fileName: 'x.pdf', mimeType: 'application/pdf', contentBase64: 'ليس base64' },
      { fileName: 'x.pdf', mimeType: 'application/pdf' },
      { ...PDF('x'), title: 'ط'.repeat(201) },
      { ...PDF('x'), docType: 'unknown' },
    ];
    for (const body of bad) assert.equal((await send(body)).status, 400, JSON.stringify(body).slice(0, 80));
    const sized = (n: number) => ({ fileName: 'big.pdf', mimeType: 'application/pdf', contentBase64: b64(Buffer.concat([Buffer.from('%PDF-'), Buffer.alloc(n - 5)])) });
    assert.equal((await send(sized(15 * 1024 * 1024))).status, 201);
    assert.equal((await send(sized(15 * 1024 * 1024 + 1))).status, 400);
    assert.equal(db.get().documents.filter((d) => d.fileId === f.id).length, 1);
  });

  test('Q-03 الوثائق المالية: من لا يراها لا يرفعها ولا يعدّلها ولا يستبدلها ولا يحذفها', async () => {
    const f = await office({ ownerId: userId('architect') });
    stored(f.id).ownerId = userId('architect');
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'العقد', docType: 'contract', ...PDF('سر') });
    for (const role of ['architect', 'workshop_lead']) {
      assert.equal((await api('GET', `/api/documents/${doc.id}/content`, undefined, role)).status, 403, role);
      assert.equal((await api('PATCH', `/api/documents/${doc.id}`, { title: 'x' }, role)).status, 403, role);
      assert.equal((await api('PUT', `/api/documents/${doc.id}/file`, PDF('x'), role)).status, 403, role);
      assert.equal((await api('DELETE', `/api/documents/${doc.id}`, undefined, role)).status, 403, role);
      assert.equal((await api('POST', `/api/files/${f.id}/documents`, { title: 'y', docType: 'invoice', ...PDF('y') }, role)).status, 403, role);
      assert.ok(!JSON.stringify(await ok('GET', `/api/files/${f.id}`, undefined, role)).includes('العقد'), role);
    }
    assert.equal((await api('GET', `/api/documents/${doc.id}/content`, undefined, 'finance')).status, 200);
  });

  test('Q-04 وثيقة منشورة للزبون لا يحذفها غير المسير', async () => {
    const f = await office();
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'مخطط', docType: 'plans', ...PDF('1') }, 'finance');
    await ok('PATCH', `/api/documents/${doc.id}`, { isPublishedToClient: true }, 'finance');
    assert.equal((await api('DELETE', `/api/documents/${doc.id}`, undefined, 'finance')).status, 403);
    await ok('PATCH', `/api/documents/${doc.id}`, { isPublishedToClient: false }, 'finance');
    await ok('DELETE', `/api/documents/${doc.id}`, undefined, 'finance');
  });

  test('Q-05 ملف مفقود من المخزن: رسالة واضحة لا خطأ خادم', async () => {
    const f = await office();
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'م', docType: 'plans', ...PDF('1') });
    await getBlobStore().delete(db.get().documents.find((d) => d.id === doc.id)!.storageKey!);
    const r = await api('GET', `/api/documents/${doc.id}/content`);
    assert.equal(r.status, 404);
    assert.ok(r.body.error);
  });

  test('Q-06 صورة الوصل: تُفتح برابط موقّع مؤقت فقط، وتُستبدل أو تُزال بالتصحيح', async () => {
    const f = await workshop();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await deposit(f.id, 100_000);
    const e = (await expense(f.id, 5_000, { receiptPhotoUrl: PNG })).body;
    assert.match(e.receiptPhotoUrl, /^\/api\/receipts\/.+sig=/);
    assert.equal((await raw(e.receiptPhotoUrl)).text, 'fake-image');
    assert.notEqual((await raw(e.receiptPhotoUrl.replace(/exp=\d+/, 'exp=9999999999'))).status, 200, 'expiry cannot be extended');
    assert.notEqual((await raw(`/api/receipts/${e.id}`)).status, 200);
    assert.equal((await expense(f.id, 5_000, { receiptPhotoUrl: `data:image/svg+xml;base64,${b64('<svg/>')}` })).status, 400);

    const correct = (id: string, body: object) => ok('POST', `/api/files/${f.id}/fund/entries/${id}/correct`, { amount: 5_000, date: D, description: 'مصروف', reason: 'تصحيح', ...body });
    const live = async () => (await ok('GET', `/api/files/${f.id}/fund`)).entries.filter((x: any) => x.type === 'expense' && !x.isVoidedPair)[0];
    await correct(e.id, { amount: 6_000 });
    const carried = await live();
    assert.equal((await raw(carried.receiptPhotoUrl)).text, 'fake-image', 'kept when not mentioned');
    await correct(carried.id, { receiptPhotoUrl: '' });
    assert.equal((await live()).receiptPhotoUrl, undefined, 'removed on request');
  });
});

describe('R. الإعدادات والكتالوج والمهام', () => {
  test('R-01 إعداد يدخل في الحساب لا يقبل قيمة مجهولة', async () => {
    const before = structuredClone(db.get().settings);
    for (const body of [
      { monthCountingMethod: 'whatever' }, { monthCountingMethod: null }, { defaultTaxRate: 'abc' }, { defaultTaxRate: 150 }, { defaultTaxRate: -1 },
      { officeName: { a: 1 } }, { bankAccountRIB: {} }, { managerName: 5 }, { suggestedPrices: [] }, { suggestedPrices: { design: 'x' } }, { defaultTaxRate: null }, { fiscalIds: 'x' }, { fiscalIds: { nif: {} } }, { defaultWorkshopChapters: 'x' }, { defaultWorkshopChapters: [] }, { allowAccountRequests: 'false' },
    ]) {
      assert.equal((await api('PATCH', '/api/settings', body)).status, 400, JSON.stringify(body));
    }
    assert.deepEqual(db.get().settings, before);
  });

  test('R-02 تعديل جزئي يحفظ الباقي، ومفاتيح مجهولة أو محمية تُهمل', async () => {
    const counters = structuredClone(db.get().settings.fileSequenceCounters);
    const s = await ok('PATCH', '/api/settings', { officeName: 'مكتبي', fiscalIds: { nif: '123' }, hack: 1, fileSequenceCounters: {} });
    assert.equal(s.officeName, 'مكتبي');
    assert.equal(s.fiscalIds.nif, '123');
    assert.ok('rc' in s.fiscalIds);
    assert.equal(s.hack, undefined);
    assert.deepEqual(db.get().settings.fileSequenceCounters, counters);
    await ok('PATCH', '/api/settings', { monthCountingMethod: 'full_months_only', defaultTaxRate: 9, defaultTaxEnabled: false, allowAccountRequests: false });
    await ok('PATCH', '/api/settings', { monthCountingMethod: 'started_month', defaultTaxRate: 19 });
  });

  test('R-03 حذف فصل مستعمل من القائمة لا يُفقد مصاريفه من التحليل', async () => {
    const f = await workshop();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await deposit(f.id, 50_000);
    const chapters = db.get().settings.defaultWorkshopChapters!;
    await expense(f.id, 20_000, { chapterCode: chapters[3].code });
    await ok('PATCH', '/api/settings', { defaultWorkshopChapters: chapters.filter((_, i) => i !== 3) });
    const { chaptersAnalytics } = await ok('GET', `/api/files/${f.id}/fund`);
    assert.deepEqual(chaptersAnalytics.map((c: any) => [c.code, c.subtotal]), [[chapters[3].code, 20_000]]);
    await ok('POST', '/api/settings/workshop-chapters/reset', {});
    assert.equal(db.get().settings.defaultWorkshopChapters!.length, chapters.length);
  });

  test('R-04 الكتالوج: إنشاء، اسم مكرر، ترتيب، أرشفة المستعملة، حذف غير المستعملة، إعادة التفعيل', async () => {
    const make = (body: object) => api('POST', '/api/services', { name: 'خدمة اختبار', kind: 'office', pricingMethod: 'fixed', suggestedValue: 30_000, ...body });
    for (const body of [{ name: ' ' }, { kind: 'x' }, { pricingMethod: 'monthly' }, { suggestedValue: -1 }, { suggestedValue: 'abc' }, { kind: 'workshop', pricingMethod: 'percentage', suggestedValue: 120, percentageBasis: 'actual_expenses' }, { kind: 'workshop', pricingMethod: 'percentage', suggestedValue: 10 }]) {
      assert.equal((await make(body)).status, 400, JSON.stringify(body));
    }
    const s = (await make({})).body;
    assert.equal((await make({ name: ' خدمة اختبار ' })).status, 400, 'same name');
    const used = await office({ serviceType: s.id, serviceSnapshot: { serviceId: s.id, serviceName: s.name, pricingMethod: 'fixed', value: 30_000 }, pricingMode: 'fixed', fixedFee: 30_000 });
    assert.equal((await ok('DELETE', `/api/services/${s.id}`)).action, 'archived');
    assert.ok(!(await ok('GET', '/api/services', undefined, 'viewer')).some((x: any) => x.id === s.id));
    await ok('PATCH', `/api/services/${s.id}`, { active: true, suggestedValue: 45_000 });
    assert.ok((await ok('GET', '/api/services', undefined, 'viewer')).some((x: any) => x.id === s.id));
    assert.equal(stored(used.id).fee_total, 30_000, 'a catalog price change never touches a signed file');
    const spare = (await make({ name: 'غير مستعملة' })).body;
    const order = [spare.id, ...db.get().services.filter((x) => x.id !== spare.id).map((x) => x.id)];
    await ok('POST', '/api/services/reorder', { orderedIds: [...order, 'ghost'] });
    assert.equal((await ok('GET', '/api/services'))[0].id, spare.id);
    assert.equal((await api('POST', '/api/services/reorder', { orderedIds: 'x' })).status, 400);
    assert.equal((await ok('DELETE', `/api/services/${spare.id}`)).action, 'deleted');
    assert.equal((await api('DELETE', `/api/services/${spare.id}`)).status, 404);
  });

  test('R-05 خدمة شهرية وخدمة بالنسبة: تبديل الطريقة لا يترك قيمة الأخرى', async () => {
    const s = await ok('POST', '/api/services', { name: 'متابعة تبديل', kind: 'workshop', pricingMethod: 'monthly', monthlyAmount: 50_000 });
    assert.equal(s.suggestedValue, 50_000);
    assert.equal((await api('PATCH', `/api/services/${s.id}`, { pricingMethod: 'percentage', percentageBasis: 'actual_expenses' })).status, 400, '50000% is not a rate');
    const p = await ok('PATCH', `/api/services/${s.id}`, { pricingMethod: 'percentage', percentageBasis: 'actual_expenses', suggestedValue: 8 });
    assert.deepEqual([p.suggestedValue, p.monthlyAmount, p.percentageBasis], [8, undefined, 'actual_expenses']);
    const m = await ok('PATCH', `/api/services/${s.id}`, { pricingMethod: 'monthly', monthlyAmount: 60_000 });
    assert.deepEqual([m.suggestedValue, m.monthlyAmount, m.percentageBasis], [60_000, 60_000, undefined]);
  });

  test('R-06 المهمة: الأوزان والساعات السالبة أو النصية تُرفض بدل تجاهلها بصمت', async () => {
    const f = await office();
    for (const body of [{ weight: -5 }, { weightPercent: 'abc' }, { estimatedHours: -1 }, { actualHours: 'كثير' }]) {
      assert.equal((await api('POST', `/api/files/${f.id}/tasks`, { title: 'م', ...body })).status, 400, `POST ${JSON.stringify(body)}`);
      const t = await ok('POST', `/api/files/${f.id}/tasks`, { title: 'م' });
      assert.equal((await api('PATCH', `/api/tasks/${t.id}`, body)).status, 400, `PATCH ${JSON.stringify(body)}`);
    }
  });

  test('R-07 التقدم يتبع الأوزان: 50+30+20، وإعادة فتح مهمة تُنقصه', async () => {
    const f = await office();
    db.get().tasks = db.get().tasks.filter((t) => t.fileId !== f.id);
    const make = (weight: number) => ok('POST', `/api/files/${f.id}/tasks`, { title: `وزن ${weight}`, weight });
    const [a, b] = [await make(50), await make(30), await make(20)];
    const percent = async () => (await ok('GET', `/api/files/${f.id}`)).projectProgress.percent;
    assert.equal(await percent(), 0);
    await ok('PATCH', `/api/tasks/${a.id}`, { status: 'done' });
    assert.equal(await percent(), 50);
    await ok('PATCH', `/api/tasks/${b.id}`, { status: 'done' });
    assert.equal(await percent(), 80);
    const reopened = await ok('PATCH', `/api/tasks/${a.id}`, { status: 'in_progress' });
    assert.equal(reopened.completedAt, null);
    assert.equal(await percent(), 30);
  });

  test('R-08 تقدم مرفوض لا يترك نصف تعديل', async () => {
    const f = await office();
    const before = structuredClone(stored(f.id));
    assert.equal((await api('PATCH', `/api/files/${f.id}/progress`, { progressMode: 'manual', manualProgressPercent: 'abc' })).status, 400);
    assert.deepEqual(stored(f.id), before);
  });
});
