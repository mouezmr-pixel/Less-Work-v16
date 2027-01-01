import '../test_env.ts'; // must stay first: isolates the database
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.ts';
import { purgeDeletedBlobs } from '../blobTrash.ts';
import { getBlobStore } from '../blobstore/index.ts';
import {
  setupScenarioServer, addSession, api, ok, office, workshop, stored, patch, pay, deposit, expense, userId, worker, D,
} from './harness.ts';

/** Groups C (roles), D (validation and unfinished features) and E (client account). */
setupScenarioServer();

const PDF = { fileName: 's.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64') };

describe('C. الأدوار والصلاحيات', () => {
  const MONEY_READS = ['/api/treasury/overview', '/api/projects-management/profitability'];
  test('C-01 الخزينة والربحية للمسير والمالية فقط', async () => {
    for (const path of MONEY_READS) {
      for (const [role, want] of [['manager', 200], ['finance', 200], ['architect', 403], ['workshop_lead', 403], ['viewer', 403], ['', 401]] as const) {
        assert.equal((await api('GET', path, undefined, role)).status, want, `${role} ${path}`);
      }
    }
  });

  test('C-02 كل دور لا يستطيع إلا كتاباته', async () => {
    const f = await workshop();
    const cases: [string, string, unknown, Record<string, boolean>][] = [
      [`/api/files/${f.id}/fund/deposits`, 'POST', { amount: 10, date: D, description: 'x' }, { finance: true, architect: false, workshop_lead: false, viewer: false }],
      [`/api/files/${f.id}/fund/expenses`, 'POST', { amount: 1, date: D, description: 'x' }, { finance: true, architect: false, workshop_lead: true, viewer: false }],
      [`/api/files/${f.id}/fund/office-withdrawals`, 'POST', { amount: 1, date: D, description: 'x' }, { architect: false, workshop_lead: false, viewer: false }],
      [`/api/files/${f.id}/dispute-close`, 'POST', { reason: 'x' }, { finance: false, architect: false, workshop_lead: false, viewer: false }],
      ['/api/settings', 'PATCH', { wilaya: 'x' }, { finance: false, architect: false, workshop_lead: false, viewer: false }],
      ['/api/services', 'POST', {}, { finance: false, architect: false, workshop_lead: false, viewer: false }],
      ['/api/users', 'POST', {}, { finance: false, architect: false, workshop_lead: false, viewer: false }],
    ];
    for (const [path, method, body, roles] of cases) {
      for (const [role, allowed] of Object.entries(roles)) {
        const s = (await api(method, path, body, role)).status;
        assert.equal(s === 403, !allowed, `${role} ${method} ${path} -> ${s}`);
      }
    }
  });

  test('C-03 المهندس لا يرى إلا ملفاته ولا يرى الأتعاب', async () => {
    const mine = await office({ ownerId: userId('architect') });
    const other = await office({ ownerId: userId('manager') });
    assert.equal((await api('GET', `/api/files/${other.id}`, undefined, 'architect')).status, 403);
    const list = await ok('GET', '/api/files', undefined, 'architect');
    assert.ok(list.some((f: any) => f.id === mine.id) && !list.some((f: any) => f.id === other.id));
    assert.ok(!JSON.stringify(list.find((f: any) => f.id === mine.id)).includes('100000'));
  });

  test('C-04 جواب إنشاء الملحق لا يكشف الأتعاب للمهندس', async () => {
    const f = await office({ ownerId: userId('architect') });
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    const a = await ok('POST', `/api/files/${f.id}/addenda`, { newArea: 130, reason: 'توسعة' }, 'architect');
    assert.equal(a.status, 'pending');
    for (const k of ['previousFeeTotal', 'newFeeTotal', 'previousPricePerM2', 'newPricePerM2']) assert.equal(a[k], undefined, k);
    const full = db.get().addenda.find((x) => x.id === a.id)!;
    assert.equal(full.newFeeTotal, 130_000);
    await ok('PATCH', `/api/files/${f.id}/addenda/${a.id}`, { status: 'approved' });
    assert.equal(stored(f.id).fee_total, 130_000);
  });

  test('C-05 حساب زبون لا يتحول إلى حساب موظف', async () => {
    db.get().users.push({ id: 'sc-cli', username: 'sc-cli', displayName: 'زبون', role: 'client', clientId: 'x', passwordHash: 'x', createdAt: D } as any);
    assert.equal((await api('PATCH', '/api/users/sc-cli/role', { role: 'finance' })).status, 400);
    assert.equal(db.get().users.find((u) => u.id === 'sc-cli')!.role, 'client');
  });

  test('C-06 آخر مسير نشط لا يفقد رتبته ولو وُجد مسير معطل', async () => {
    db.get().users.push({ id: 'sc-off', username: 'sc-off', displayName: 'مسير معطل', role: 'manager', isDisabled: true, passwordHash: 'x', createdAt: D } as any);
    const me = db.get().users.find((u) => u.id === userId('manager'))!;
    const r = await api('PATCH', `/api/users/${me.id}/role`, { role: 'viewer' });
    me.role = 'manager'; // a failure here must not take the other scenarios down with it
    assert.equal(r.status, 400);
  });

  test('C-07 دعوة الزبون لا تعيد بصمة الرمز', async () => {
    const f = await office();
    const r = await ok('POST', `/api/clients/${f.clientId}/invite-account`, {});
    assert.ok(r.rawToken);
    assert.equal(r.invitation.tokenHash, undefined);
  });

  test('C-08 إعدادات المكتب لا تعيد ترقيم الملفات', async () => {
    const before = { ...db.get().settings.fileSequenceCounters };
    await ok('PATCH', '/api/settings', { fileSequenceCounters: {}, wilaya: 'الوادي' });
    assert.deepEqual(db.get().settings.fileSequenceCounters, before);
    assert.equal(db.get().settings.wilaya, 'الوادي');
  });
});

describe('D. التحقق من المدخلات والميزات الناقصة', () => {
  test('D-01 المهمة: عنوان فارغ أو غير نصي أو حالة مجهولة مرفوضة دون خطأ خادم', async () => {
    const f = await office();
    const url = `/api/files/${f.id}/tasks`;
    for (const body of [{ title: '   ' }, { title: 5 }, { title: 'x', status: 'flying' }, { title: 'x', dueDate: '2026-02-31' }, { title: 'x', nextStep: 4 }]) {
      assert.equal((await api('POST', url, body)).status, 400, JSON.stringify(body));
    }
    const t = await ok('POST', url, { title: 'مهمة' });
    for (const body of [{ title: '' }, { title: null }, { status: 'flying' }, { dueDate: 'غدا' }, { ownerId: 'ghost' }, { contractorId: 'ghost' }, { blockedReason: 3 }]) {
      assert.equal((await api('PATCH', `/api/tasks/${t.id}`, body)).status, 400, JSON.stringify(body));
    }
    const kept = db.get().tasks.find((x) => x.id === t.id)!;
    assert.equal(kept.title, 'مهمة');
    assert.equal(kept.status, 'todo');
    await ok('PATCH', `/api/tasks/${t.id}`, { ownerId: '', dueDate: '', contractorId: null });
  });

  test('D-02 حذف مهمة يُسجَّل في سجل التدقيق', async () => {
    const f = await office();
    const t = await ok('POST', `/api/files/${f.id}/tasks`, { title: 'للحذف' });
    await ok('DELETE', `/api/tasks/${t.id}`);
    assert.ok(db.get().auditLogs.some((a) => a.details?.includes('للحذف')));
  });

  test('D-03 بيانات الحرفي تتحقق عند التعديل كما عند الإنشاء', async () => {
    for (const body of [{ name: '  ' }, { name: 7 }, { trade: 'astronaut' }, { phone: 5 }, { notes: {} }]) {
      assert.equal((await api('PATCH', `/api/workers/${worker.b}`, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await api('POST', '/api/workers', { name: 5, trade: 'mason' })).status, 400);
    assert.equal(db.get().workers!.find((w) => w.id === worker.b)!.trade, 'mason');
  });

  test('D-04 العقار: مساحة سالبة أو نصية وعنوان غير نصي مرفوضة', async () => {
    const f = await office();
    for (const body of [{ address: 'x', area_m2: -4 }, { address: 'x', area_m2: 'كبيرة' }, { address: 9, area_m2: 100 }]) {
      assert.equal((await api('POST', `/api/clients/${f.clientId}/properties`, body)).status, 400, JSON.stringify(body));
    }
  });

  test('D-05 مسؤول الملف يجب أن يكون موظفًا موجودًا', async () => {
    const f = await office();
    assert.equal((await patch(f.id, { ownerId: 'ghost' })).status, 400);
    assert.equal((await patch(f.id, { ownerId: 'sc-cli' })).status, 400);
    await ok('PATCH', `/api/files/${f.id}`, { ownerId: userId('architect') });
  });

  test('D-06 مساحة سالبة أو غير رقمية مرفوضة في تعديل الملف', async () => {
    const f = await office();
    for (const v of [-50, 'abc', 0]) {
      assert.equal((await patch(f.id, { coveredAreaM2: v, editReason: 'x' })).status, 400, String(v));
    }
    assert.equal((await patch(f.id, { price_per_m2: -3, editReason: 'x' })).status, 400);
    assert.equal(stored(f.id).fee_total, 100_000);
  });

  test('D-07 حقول نصية فارغة (null) في تعديل الملف لا تُسقط الخادم', async () => {
    const f = await office();
    for (const k of ['title', 'nextStep', 'waitingClientReason', 'blockedReason']) {
      assert.ok((await patch(f.id, { [k]: null })).status < 500, k);
    }
    assert.ok(stored(f.id).title);
  });

  test('D-08 تفعيل خدمة مؤرشفة يعيدها إلى قائمة الملفات الجديدة', async () => {
    const s = await ok('POST', '/api/services', { name: 'خدمة أرشيف', kind: 'office', pricingMethod: 'per_m2', suggestedValue: 500 });
    await office({ serviceType: s.id });
    assert.equal((await ok('DELETE', `/api/services/${s.id}`)).action, 'archived');
    await ok('PATCH', `/api/services/${s.id}`, { active: true });
    assert.ok((await ok('GET', '/api/services', undefined, 'finance')).some((x: any) => x.id === s.id));
  });

  test('D-09 تعديلات مرفوضة لا تترك أثرًا جزئيًا', async () => {
    const e = (await ok('POST', '/api/treasury/expenses', { amount: 10, note: 'أصل', date: D, category: 'rent' })).expense;
    await api('PATCH', `/api/treasury/expenses/${e.id}`, { category: 'salaries', amount: -1 });
    assert.equal(db.get().officeExpenses!.find((x) => x.id === e.id)!.category, 'rent');

    const f = await office();
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'الأصل', docType: 'plans', ...PDF });
    await api('PUT', `/api/documents/${doc.id}/file`, { title: 'جديد', fileName: 'x.exe', mimeType: 'application/x', contentBase64: 'AA==' });
    assert.equal(db.get().documents.find((d) => d.id === doc.id)!.title, 'الأصل');

    const u = userId('viewer');
    await api('PATCH', `/api/users/${u}`, { displayName: 'اسم آخر', username: userId('finance') });
    assert.equal(db.get().users.find((x) => x.id === u)!.displayName, 'حساب viewer');
    await api('PATCH', `/api/users/${u}/cost-profile`, { monthlyCostDzd: 99, standardMonthlyHours: -1 });
    assert.equal(db.get().users.find((x) => x.id === u)!.monthlyCostDzd, undefined);
  });

  test('D-10 حذف ملف خاطئ يحذف وثائقه من المخزن', async () => {
    const f = await office();
    const doc = await ok('POST', `/api/files/${f.id}/documents`, { title: 'وثيقة', docType: 'plans', ...PDF });
    const key = db.get().documents.find((d) => d.id === doc.id)!.storageKey!;
    assert.ok(await getBlobStore().get(key));
    await ok('DELETE', `/api/files/${f.id}`);
    await db.createBackup();
    await purgeDeletedBlobs(db, getBlobStore()); // the daily maintenance
    assert.ok(await getBlobStore().get(key), 'the hourly backup from before the deletion may still bring the document back');
    for (let i = 0; i < 30; i++) await db.createBackup(); // newer ones replace it
    await purgeDeletedBlobs(db, getBlobStore());
    assert.equal(await getBlobStore().get(key).catch(() => null), null);
  });

  test('D-11 ملف ورشة لا يرتبط بملف دراسة غير موجود', async () => {
    const r = await api('POST', '/api/files', {
      kind: 'workshop', clientName: 'ربط', clientPhone: '0770000000', propertyAddress: 'x', area_m2: 10, originOfficeFileId: 'ghost',
      serviceSnapshot: { serviceName: 'م', pricingMethod: 'percentage', value: 10 },
    });
    assert.equal(r.status, 400);
  });
});

describe('E. حساب الزبون', () => {
  test('E-01 الزبون يرى ملفه فقط، والمبالغ المرجعة، وقيمة كشف الوضعية', async () => {
    const f = await workshop();
    db.get().users.push({ id: 'sc-me', username: 'sc-me', displayName: 'زبون', role: 'client', clientId: f.clientId, passwordHash: 'x', createdAt: D } as any);
    addSession('sc-me', 'me');
    await deposit(f.id, 500_000);
    await expense(f.id, 100_000);
    await ok('POST', `/api/files/${f.id}/documents`, { title: 'كشف 1', docType: 'situation', isPublishedToClient: true, ...PDF });
    const mine = await ok('GET', `/api/me/files/${f.id}`, undefined, 'me');
    assert.equal(mine.situations[0].amountMinor, 10_000);

    const other = await office();
    assert.ok([403, 404].includes((await api('GET', `/api/me/files/${other.id}`, undefined, 'me')).status));
    assert.equal((await api('GET', `/api/files/${f.id}`, undefined, 'me')).status, 403);
  });

  test('E-03 ملف ورشة قديم بلا إعداد صندوق: التقرير المشارَك يصل إلى الزبون', async () => {
    const f = await workshop();
    Object.assign(db.get().files.find((x) => x.id === f.id)!, { fundEnabled: undefined, projectFundEnabled: undefined });
    db.get().users.push({ id: 'sc-me3', username: 'sc-me3', displayName: 'زبون', role: 'client', clientId: f.clientId, passwordHash: 'x', createdAt: D } as any);
    addSession('sc-me3', 'me3');
    await deposit(f.id, 500_000);
    assert.equal((await ok('GET', `/api/me/files/${f.id}`, undefined, 'me3')).workshopStory, undefined, 'لا يُشارك دون إذن');
    await ok('PATCH', `/api/files/${f.id}`, { portalShowWorkshopReport: true });
    const mine = await ok('GET', `/api/me/files/${f.id}`, undefined, 'me3');
    assert.equal(mine.workshopStory.summary.totalReceived, 500_000);
  });

  test('E-02 مجموع الدفعات المعروضة للزبون يساوي الصافي المدفوع بعد الإرجاع', async () => {
    const f = await office();
    db.get().users.push({ id: 'sc-me2', username: 'sc-me2', displayName: 'زبون', role: 'client', clientId: f.clientId, passwordHash: 'x', createdAt: D } as any);
    addSession('sc-me2', 'me2');
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await pay(f.id, 100_000);
    await ok('POST', `/api/files/${f.id}/addenda`, { newArea: 50, reason: 'تقليص' });
    await ok('POST', `/api/files/${f.id}/refunds`, { amount: 50_000, date: D });
    const { financial } = await ok('GET', `/api/me/files/${f.id}`, undefined, 'me2');
    assert.equal(financial.paid, 50_000);
    assert.equal(financial.payments.reduce((s: number, p: any) => s + (p.amountMinor ?? p.amount), 0), 50_000);
  });
});
