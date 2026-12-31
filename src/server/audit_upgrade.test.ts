import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { computeFundSummary, computeDepositAllocation, getLocalizedWorkerTradeLabel, cleanChapterLabel, computeChapterAnalytics } from '../utils/fund.ts';
import { formatMillionsCentimes } from '../utils/format.ts';
import { computeProjectsOverview } from '../utils/pm.ts';
import { normalizePermitStatus, getEffectiveCoveredAreaM2, getFileActiveTracks } from '../utils/rules.ts';
import { distributeTaskWeightsEqually, validateServiceInput } from '../utils/services.ts';
import { computeProjectProgress } from '../utils/progress.ts';
import { calculateDiscountedFee, calculateTaxBreakdown } from '../utils/money.ts';

let server: http.Server;
let baseUrl = '';

before(async () => {
  process.env.NODE_ENV = 'test';
  db.clearAllData();

  await new Promise<void>((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as { port: number };
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => {
    server.close(() => resolve());
  });
  cleanupTestEnv();
});

async function apiReq(path: string, opts: { method?: string; token?: string; body?: any } = {}) {
  return fetch(`${baseUrl}${path}`, {
    method: opts.method || 'GET',
    headers: {
      'Content-Type': 'application/json',
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    ...(opts.body !== undefined ? { body: JSON.stringify(opts.body) } : {}),
  });
}

describe('Comprehensive Field-Tested Upgrade & Financial Accounting Audit', () => {
  const PORTAL_TOKEN = 'portal_audit_token_2026';
  let mgrToken = '';
  let finToken = '';
  let archToken = '';
  let wrkToken = '';
  let viewToken = '';
  let clientToken = '';
  let clientId = '';

  test('Setup staff & client users for audit suite', async () => {
    const data = db.get();
    const pass = hashPassword('AuditPass2026!');
    data.users.push(
      { id: 'u-mgr', username: 'mgr_audit', displayName: 'المسير', role: 'manager', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'u-fin', username: 'fin_audit', displayName: 'المحاسبة', role: 'finance', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'u-arch', username: 'arch_audit', displayName: 'المهندس', role: 'architect', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'u-wrk', username: 'wrk_audit', displayName: 'رئيس الورشة', role: 'workshop_lead', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'u-view', username: 'view_audit', displayName: 'المراقب', role: 'viewer', passwordHash: pass, createdAt: new Date().toISOString() }
    );

    clientId = 'cli-audit-1';
    data.clients.push({
      id: clientId,
      name: 'زبون التدقيق',
      phone: '0550998877',
      status: 'client',
      tokenHash: hashToken(PORTAL_TOKEN),
      tokenExpiresAt: new Date(Date.now() + 86_400_000 * 30).toISOString(),
      tokenRevoked: false,
      allowPortalLink: true,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    data.users.push({
      id: 'u-cli',
      username: 'cli_audit',
      displayName: 'زبون التدقيق',
      role: 'client',
      clientId,
      passwordHash: pass,
      createdAt: new Date().toISOString(),
    });
    db.save();

    mgrToken = db.createSession('u-mgr', '127.0.0.1');
    finToken = db.createSession('u-fin', '127.0.0.1');
    archToken = db.createSession('u-arch', '127.0.0.1');
    wrkToken = db.createSession('u-wrk', '127.0.0.1');
    viewToken = db.createSession('u-view', '127.0.0.1');
    clientToken = db.createSession('u-cli', '127.0.0.1');
  });

  test('1. Zero-expense scenario: Deposit 10M, Expenses 0, Withdrawal 0 -> actualCashInFund = 10M (never 0)', () => {
    const summary = computeFundSummary(
      [
        {
          id: 'dep-zero',
          fileId: 'f-z',
          clientId: 'c-z',
          type: 'deposit',
          amountMinor: 10_000_000,
          date: '2026-04-01',
          description: 'دفعة أولى',
          createdBy: 'المسير',
          createdAt: '2026-04-01T10:00:00Z',
        },
      ],
      { supervisionRatePercent: 15 }
    );

    assert.equal(summary.totalDeposits, 10_000_000);
    assert.equal(summary.constructionExpenses, 0);
    assert.equal(summary.accruedOfficeFee, 0);
    assert.equal(summary.withdrawnOfficeFee, 0);
    assert.equal(summary.deferredOfficeFee, 0);
    assert.equal(summary.actualCashInFund, 10_000_000);
    assert.equal(summary.netAvailableForConstruction, 10_000_000);
    assert.equal(summary.remaining, 10_000_000);
  });

  test('2. Real-world scenario: Budget 20M, Rate 15%, Deposit 10M, Expenses 5M, Withdrawal 500k -> 100% parity across all endpoints', async () => {
    const createRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي النصر - البليدة',
        area_m2: 250,
        kind: 'workshop',
        title: 'ورشة فيلا النصر',
        pricingMode: 'percentage',
        contractValue: 20_000_000,
        estimatedBudget: { mode: 'manual', manualAmount: 20_000_000, result: 20_000_000 },
        serviceSnapshot: {
          serviceName: 'إشراف ومتابعة الأشغال',
          pricingMethod: 'percentage',
          value: 15,
          percentageBasis: 'actual_expenses',
          startDate: '2026-04-01',
        },
        portalShowWorkshopReport: true,
      },
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const fileId = created.id;

    // Enable portal report sharing
    const patchRes = await apiReq(`/api/files/${fileId}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { portalShowWorkshopReport: true },
    });
    assert.equal(patchRes.status, 200);

    // 1. Deposit 10,000,000
    const depRes = await apiReq(`/api/files/${fileId}/fund/deposits`, {
      method: 'POST',
      token: mgrToken,
      body: {
        amountMinor: 10_000_000,
        date: '2026-04-02',
        description: 'دفعة أولى من المالك',
      },
    });
    assert.equal(depRes.status, 201);

    // 2. Construction expense 5,000,000
    const expRes = await apiReq(`/api/files/${fileId}/fund/expenses`, {
      method: 'POST',
      token: wrkToken,
      body: {
        type: 'expense',
        category: 'materials',
        chapterCode: '02',
        costType: 'materials',
        amountMinor: 5_000_000,
        date: '2026-04-05',
        description: 'حديد التسليح والإسمنت',
      },
    });
    assert.equal(expRes.status, 201);

    // 3. Office withdrawal 500,000 (by finance)
    const wdrRes = await apiReq(`/api/files/${fileId}/fund/office-withdrawals`, {
      method: 'POST',
      token: finToken,
      body: {
        amountMinor: 500_000,
        date: '2026-04-06',
        paymentMethod: 'نقداً من الصندوق',
        description: 'اقتطاع أتعاب المكتب — الدفعة 1',
      },
    });
    assert.equal(wdrRes.status, 201);

    // Verify 100% parity across /api/files/:id, /api/files/:id/fund, /api/me/files/:id, and /api/portal/:token
    const [fileRes, fundRes, meRes, portalRes] = await Promise.all([
      apiReq(`/api/files/${fileId}`, { token: mgrToken }),
      apiReq(`/api/files/${fileId}/fund`, { token: mgrToken }),
      apiReq(`/api/me/files/${fileId}`, { token: clientToken }),
      apiReq(`/api/portal/${PORTAL_TOKEN}`),
    ]);

    assert.equal(fileRes.status, 200);
    assert.equal(fundRes.status, 200);
    assert.equal(meRes.status, 200);
    assert.equal(portalRes.status, 200);

    const fileJson = await fileRes.json();
    const fundJson = await fundRes.json();
    const meJson = await meRes.json();
    const portalJson = await portalRes.json();
    const portalFile = portalJson.files.find((f: any) => f.id === fileId);

    // Check /api/files/:id/fund
    assert.equal(fundJson.summary.totalDeposits, 10_000_000);
    assert.equal(fundJson.summary.constructionExpenses, 5_000_000);
    assert.equal(fundJson.summary.accruedOfficeFee, 750_000);
    assert.equal(fundJson.summary.withdrawnOfficeFee, 500_000);
    assert.equal(fundJson.summary.deferredOfficeFee, 250_000);
    assert.equal(fundJson.summary.actualCashInFund, 4_500_000);
    assert.equal(fundJson.summary.netAvailableForConstruction, 4_250_000);

    // Check /api/files/:id
    assert.equal(fileJson.workshopFollowUp.actualExpenses, 5_000_000);
    assert.equal(fileJson.workshopFollowUp.followUpFee, 750_000);

    // Check /api/me/files/:id
    assert.equal(meJson.workshopStory.summary.constructionExpenses, 5_000_000);
    assert.equal(meJson.workshopStory.summary.accruedOfficeFee, 750_000);
    assert.equal(meJson.workshopStory.summary.withdrawnOfficeFee, 500_000);
    assert.equal(meJson.workshopStory.summary.deferredOfficeFee, 250_000);
    assert.equal(meJson.workshopStory.summary.actualCashInFund, 4_500_000);
    assert.equal(meJson.workshopStory.summary.netAvailableForConstruction, 4_250_000);

    // Check /api/portal/:token
    assert.equal(portalFile.workshopStory.summary.constructionExpenses, 5_000_000);
    assert.equal(portalFile.workshopStory.summary.accruedOfficeFee, 750_000);
    assert.equal(portalFile.workshopStory.summary.withdrawnOfficeFee, 500_000);
    assert.equal(portalFile.workshopStory.summary.deferredOfficeFee, 250_000);
    assert.equal(portalFile.workshopStory.summary.actualCashInFund, 4_500_000);
    assert.equal(portalFile.workshopStory.summary.netAvailableForConstruction, 4_250_000);
  });

  test('3. RBAC, one-step correction & reversal of office_withdrawal', async () => {
    const files = db.get().files;
    const fileId = files[files.length - 1].id;

    // architect, viewer, workshop_lead MUST be blocked (403)
    for (const token of [archToken, viewToken, wrkToken]) {
      const denied = await apiReq(`/api/files/${fileId}/fund/office-withdrawals`, {
        method: 'POST',
        token,
        body: { amountMinor: 100_000, date: '2026-04-07', description: 'محاولة غير مصرح بها' },
      });
      assert.equal(denied.status, 403);
    }

    // Manager records a withdrawal of 200,000 then corrects it to 150,000, then reverses the corrected entry
    const recRes = await apiReq(`/api/files/${fileId}/fund/office-withdrawals`, {
      method: 'POST',
      token: mgrToken,
      body: { amountMinor: 200_000, date: '2026-04-07', description: 'اقتطاع بالخطأ' },
    });
    assert.equal(recRes.status, 201);
    const rec = await recRes.json();

    const corrRes = await apiReq(`/api/files/${fileId}/fund/entries/${rec.id}/correct`, {
      method: 'POST',
      token: mgrToken,
      body: {
        amountMinor: 150_000,
        description: 'اقتطاع مصحح',
        paymentMethod: 'تحويل بنكي',
        reason: 'تصحيح المبلغ',
      },
    });
    assert.equal(corrRes.status, 201);
    const corrJson = await corrRes.json();
    assert.equal(corrJson.corrected.type, 'office_withdrawal');
    assert.equal(corrJson.corrected.amountMinor, 150_000);
    assert.equal(corrJson.corrected.paymentMethod, 'تحويل بنكي');

    // Now reverse the corrected entry
    const revRes = await apiReq(`/api/fund/${corrJson.corrected.id}/reverse`, {
      method: 'POST',
      token: finToken,
      body: { reversalReason: 'إلغاء تجريبي' },
    });
    assert.equal(revRes.status, 201);

    // Fund summary should still reflect only the earlier 500,000 withdrawal
    const fundAfter = await (await apiReq(`/api/files/${fileId}/fund`, { token: mgrToken })).json();
    assert.equal(fundAfter.summary.withdrawnOfficeFee, 500_000);
    assert.equal(fundAfter.summary.actualCashInFund, 4_500_000);
  });

  test('4. Dual areas (coveredAreaM2 * price), architecturalBrief & 5 permit statuses', async () => {
    // Legacy permit status normalization
    assert.equal(normalizePermitStatus('not_deposited'), 'not_submitted');
    assert.equal(normalizePermitStatus('submitted'), 'pending');
    assert.equal(normalizePermitStatus('under_review'), 'pending');
    assert.equal(normalizePermitStatus('deposited'), 'pending');
    assert.equal(normalizePermitStatus('waiting_authority'), 'pending');
    assert.equal(normalizePermitStatus('completed'), 'approved');
    assert.equal(normalizePermitStatus('approved_with_conditions'), 'approved_with_conditions');
    assert.equal(normalizePermitStatus('rejected'), 'rejected');

    // Create office study file with landAreaM2=500, coveredAreaM2=220, price_per_m2=1500
    const res = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي الوئام - تيبازة',
        landAreaM2: 500,
        coveredAreaM2: 220,
        kind: 'office',
        title: 'دراسة فيلا الوئام',
        pricingMode: 'per_m2',
        price_per_m2: 1500,
        architecturalBrief: {
          floorsConfig: 'R+2',
          hasBasement: true,
          hasRoofTerrace: true,
          stairsType: 'internal',
          facadesCount: 2,
          roomsCount: 6,
          spaces: ['garage', 'garden', 'master_suite'],
          notes: 'واجهة رئيسية نحو الشرق',
        },
      },
    });
    assert.equal(res.status, 201);
    const created = await res.json();

    assert.equal(created.landAreaM2, 500);
    assert.equal(created.coveredAreaM2, 220);
    assert.equal(created.area_m2, 220);
    assert.equal(getEffectiveCoveredAreaM2(created), 220);
    // Study fee MUST be coveredAreaM2 * price = 220 * 1500 = 330,000 (NOT 500 * 1500)
    assert.equal(created.fee_total, 330_000);
    assert.equal(created.architecturalBrief?.floorsConfig, 'R+2');
    assert.deepEqual(created.architecturalBrief?.spaces, ['garage', 'garden', 'master_suite']);
    assert.equal(created.permitTracking?.status, 'not_submitted');

    // Update permit status with legacy value -> normalized to 'pending', then 'approved_with_conditions'
    const p1 = await apiReq(`/api/files/${created.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { permitTracking: { status: 'under_review' } },
    });
    assert.equal(p1.status, 200);
    assert.equal((await p1.json()).permitTracking.status, 'pending');

    const p2 = await apiReq(`/api/files/${created.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: {
        permitTracking: {
          status: 'approved_with_conditions',
          authorityRemarks: 'تعديل التراجع الأمامي بـ 4 أمتار',
        },
      },
    });
    assert.equal(p2.status, 200);
    const p2Json = await p2.json();
    assert.equal(p2Json.permitTracking.status, 'approved_with_conditions');
    assert.equal(p2Json.permitTracking.authorityRemarks, 'تعديل التراجع الأمامي بـ 4 أمتار');
  });

  test('5. Blank optional wilaya, weighted service templates (100%), and weighted study progress', async () => {
    // 1. Equal distribution helper
    const eq3 = distributeTaskWeightsEqually([
      { title: 'T1' },
      { title: 'T2' },
      { title: 'T3' },
    ]);
    assert.equal(
      eq3.reduce((s, t) => s + (t.weightPercent ?? 0), 0),
      100
    );

    // 2. Service validation rejects weights not summing to 100%
    const invalidSrv = validateServiceInput(
      {
        name: 'خدمة اختبار النسب',
        kind: 'office',
        pricingMethod: 'per_m2',
        suggestedValue: 1000,
        defaultTaskMeta: [
          { title: 'مرحلة 1', weightPercent: 40 },
          { title: 'مرحلة 2', weightPercent: 40 },
        ],
      },
      []
    );
    assert.equal(invalidSrv.valid, false);

    // 3. Create service template with 30% + 70% = 100%
    const srvRes = await apiReq('/api/services', {
      method: 'POST',
      token: mgrToken,
      body: {
        name: 'تصميم فيلا بنسب مخصصة',
        kind: 'office',
        pricingMethod: 'per_m2',
        suggestedValue: 1200,
        defaultTaskMeta: [
          { title: 'المخطط الابتدائي', weightPercent: 30 },
          { title: 'ملف الرخصة النهائي', weightPercent: 70 },
        ],
      },
    });
    assert.equal(srvRes.status, 201);
    const srv = await srvRes.json();

    // 4. Create file with blank wilaya -> stays '' (never 'الوادي')
    const fileRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي السلام',
        propertyWilaya: '',
        landAreaM2: 300,
        coveredAreaM2: 180,
        kind: 'office',
        title: 'ملف ولاية فارغة ونسب',
        serviceType: srv.id,
        pricingMode: 'per_m2',
        price_per_m2: 1200,
      },
    });
    assert.equal(fileRes.status, 201);
    const createdFile = await fileRes.json();

    const detail = await (await apiReq(`/api/files/${createdFile.id}`, { token: mgrToken })).json();
    assert.equal(detail.property.wilaya, '');
    assert.equal(detail.tasks.length, 2);
    assert.equal(detail.tasks[0].weightPercent, 30);
    assert.equal(detail.tasks[1].weightPercent, 70);

    // Complete second task (70%) -> weighted progress = 70%
    await apiReq(`/api/tasks/${detail.tasks[1].id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { status: 'done' },
    });
    const detailAfter = await (await apiReq(`/api/files/${createdFile.id}`, { token: mgrToken })).json();
    assert.equal(detailAfter.projectProgress.percent, 70);

    // Unit check for computeProjectProgress with 75% weight
    const prog = computeProjectProgress(null, [
      { status: 'done', weightPercent: 75 },
      { status: 'todo', weightPercent: 25 },
    ]);
    assert.equal(prog.percent, 75);
  });

  test('6. Decoupled fieldProgressPercent, partyType (store vs craftsman), and 5M deposit denominator', async () => {
    // Create dual-track file with study task at 75% and workshop fund active
    const createRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي الزهور',
        area_m2: 200,
        kind: 'workshop',
        title: 'ورشة الزهور الميدانية',
        pricingMode: 'percentage',
        contractValue: 10_000_000,
        estimatedBudget: { mode: 'manual', manualAmount: 10_000_000, result: 10_000_000 },
        serviceSnapshot: {
          serviceName: 'إشراف ومتابعة الأشغال',
          pricingMethod: 'percentage',
          value: 15,
          percentageBasis: 'actual_expenses',
        },
        portalShowWorkshopReport: true,
      },
    });
    assert.equal(createRes.status, 201);
    const file = await createRes.json();

    await apiReq(`/api/files/${file.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { portalShowWorkshopReport: true },
    });

    // Add study task with 75% weight done + 25% todo -> study progress = 75%
    await apiReq(`/api/files/${file.id}/tasks`, {
      method: 'POST',
      token: mgrToken,
      body: { title: 'مهمة دراسة 75%', status: 'done', weightPercent: 75 },
    });
    await apiReq(`/api/files/${file.id}/tasks`, {
      method: 'POST',
      token: mgrToken,
      body: { title: 'مهمة دراسة 25%', status: 'todo', weightPercent: 25 },
    });

    // Verify fieldProgressPercent defaults strictly to 0 even though study progress is 75%
    const [fileGet0, meGet0, portalGet0] = await Promise.all([
      (await apiReq(`/api/files/${file.id}`, { token: mgrToken })).json(),
      (await apiReq(`/api/me/files/${file.id}`, { token: clientToken })).json(),
      (await apiReq(`/api/portal/${PORTAL_TOKEN}`)).json(),
    ]);
    assert.equal(fileGet0.projectProgress.percent, 75);
    assert.equal(fileGet0.workshopFollowUp.fieldProgressPercent, 0);
    assert.equal(meGet0.workshopStory.fieldProgressPercent, 0);
    assert.equal(portalGet0.files.find((f: any) => f.id === file.id).workshopStory.fieldProgressPercent, 0);

    // Update fieldProgressPercent independently to 35% (allowed for workshop_lead & manager, blocked for architect)
    const deniedFp = await apiReq(`/api/files/${file.id}/field-progress`, {
      method: 'PATCH',
      token: archToken,
      body: { fieldProgressPercent: 35 },
    });
    assert.equal(deniedFp.status, 403);

    const okFp = await apiReq(`/api/files/${file.id}/field-progress`, {
      method: 'PATCH',
      token: wrkToken,
      body: { fieldProgressPercent: 35, fieldProgressNote: 'إتمام الأساسات' },
    });
    assert.equal(okFp.status, 200);

    const [fileGet1, meGet1, portalGet1] = await Promise.all([
      (await apiReq(`/api/files/${file.id}`, { token: mgrToken })).json(),
      (await apiReq(`/api/me/files/${file.id}`, { token: clientToken })).json(),
      (await apiReq(`/api/portal/${PORTAL_TOKEN}`)).json(),
    ]);
    assert.equal(fileGet1.projectProgress.percent, 75);
    assert.equal(fileGet1.workshopFollowUp.fieldProgressPercent, 35);
    assert.equal(fileGet1.workshopFollowUp.fieldProgressNote, 'إتمام الأساسات');
    assert.equal(meGet1.workshopStory.fieldProgressPercent, 35);
    assert.equal(portalGet1.files.find((f: any) => f.id === file.id).workshopStory.fieldProgressPercent, 35);

    // Create a store and a craftsman, verify partyType persistence
    const storeRes = await apiReq('/api/workers', {
      method: 'POST',
      token: wrkToken,
      body: { name: 'محل مواد البناء السريع', partyType: 'store', trade: 'other', notes: 'إسمنت وحديد' },
    });
    assert.equal(storeRes.status, 201);
    const store = await storeRes.json();
    assert.equal(store.partyType, 'store');

    const craftRes = await apiReq('/api/workers', {
      method: 'POST',
      token: wrkToken,
      body: { name: 'المعلم أحمد', partyType: 'craftsman', trade: 'mason' },
    });
    assert.equal(craftRes.status, 201);
    const craft = await craftRes.json();
    assert.equal(craft.partyType, 'craftsman');

    // Deposit 5,000,000, Expense 3,000,000 -> totalDeposits (denominator) = 5,000,000, cash = 2,000,000
    await apiReq(`/api/files/${file.id}/fund/deposits`, {
      method: 'POST',
      token: mgrToken,
      body: { amountMinor: 5_000_000, date: '2026-04-10', description: 'دفعة 5 ملايين' },
    });
    await apiReq(`/api/files/${file.id}/fund/expenses`, {
      method: 'POST',
      token: wrkToken,
      body: {
        type: 'expense',
        category: 'materials',
        chapterCode: '02',
        costType: 'materials',
        workerId: store.id,
        amountMinor: 3_000_000,
        date: '2026-04-11',
        description: 'شراء إسمنت وحديد',
      },
    });

    const fundData = await (await apiReq(`/api/files/${file.id}/fund`, { token: mgrToken })).json();
    assert.equal(fundData.summary.totalDeposits, 5_000_000);
    assert.equal(fundData.summary.constructionExpenses, 3_000_000);
    assert.equal(fundData.summary.accruedOfficeFee, 450_000);
    assert.equal(fundData.summary.actualCashInFund, 2_000_000);
    assert.equal(fundData.entries.filter((e: any) => e.type === 'expense').length, 1);
  });

  test('7. Commercial discount + TVA on netAmountHt, owner_refund, write-off to close, deposit allocation & track detection', async () => {
    // A. Track detection (study-only vs workshop-only vs both)
    assert.deepEqual(
      getFileActiveTracks({ kind: 'office', officeAccountEnabled: true, projectFundEnabled: false }),
      { hasStudyTrack: true, hasWorkshopTrack: false }
    );
    assert.deepEqual(
      getFileActiveTracks({ kind: 'workshop', officeAccountEnabled: false, projectFundEnabled: true }),
      { hasStudyTrack: false, hasWorkshopTrack: true }
    );
    assert.deepEqual(
      getFileActiveTracks({ kind: 'office', officeAccountEnabled: true, projectFundEnabled: true }),
      { hasStudyTrack: true, hasWorkshopTrack: true }
    );

    // B. Commercial discount (percent & amount) + TVA strictly on netAmountHt
    const discPct = calculateDiscountedFee(200_000, { discountType: 'percent', discountValue: 10 });
    assert.equal(discPct.discountAmountHt, 20_000);
    assert.equal(discPct.netAmountHt, 180_000);
    const tvaOnNet = calculateTaxBreakdown(discPct.netAmountHt, { taxEnabled: true, taxRate: 19 });
    assert.equal(tvaOnNet.amountHT, 180_000);
    assert.equal(tvaOnNet.taxAmount, 34_200);
    assert.equal(tvaOnNet.amountTTC, 214_200);

    const discAmt = calculateDiscountedFee(200_000, { discountType: 'amount', discountValue: 50_000 });
    assert.equal(discAmt.netAmountHt, 150_000);

    // Create office file with coveredAreaM2=200, price=1000 (gross=200,000), discount=10% (net=180,000), TVA 19% -> 214,200
    const offRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي النخيل',
        landAreaM2: 500,
        coveredAreaM2: 200,
        kind: 'office',
        title: 'دراسة مع تخفيض',
        pricingMode: 'per_m2',
        price_per_m2: 1000,
        discountType: 'percent',
        discountValue: 10,
        discountReason: 'تخفيض تجاري',
        taxEnabled: true,
        taxRate: 19,
      },
    });
    assert.equal(offRes.status, 201);
    const offFile = await offRes.json();
    assert.equal(offFile.grossAmountHt, 200_000);
    assert.equal(offFile.discountAmountHt, 20_000);
    assert.equal(offFile.fee_ht, 180_000);
    assert.equal(offFile.tax_amount, 34_200);
    assert.equal(offFile.fee_total, 214_200);

    // Pay 100,000, leaving 114,200 unpaid -> cannot close yet
    await apiReq('/api/transactions', {
      method: 'POST',
      token: finToken,
      body: { fileId: offFile.id, type: 'payment', amount: 100_000, date: '2026-04-12' },
    });

    // Non-manager cannot write-off (403)
    const deniedWo = await apiReq(`/api/files/${offFile.id}/finance/write-off`, {
      method: 'POST',
      token: finToken,
      body: { amount: 114_200, settlementKind: 'bad_debt', note: 'محاولة محاسبة' },
    });
    assert.equal(deniedWo.status, 403);

    // Manager records bad_debt write-off for remaining 114,200 -> totalPaid stays 100,000, remainingBalance = 0
    const woRes = await apiReq(`/api/files/${offFile.id}/finance/write-off`, {
      method: 'POST',
      token: mgrToken,
      body: {
        amount: 114_200,
        settlementKind: 'bad_debt',
        note: 'توقف الزبون عن الدفع',
        date: '2026-04-13',
      },
    });
    assert.equal(woRes.status, 201);
    const woJson = await woRes.json();
    assert.equal(woJson.balance.totalPaid, 100_000);
    assert.equal(woJson.balance.writtenOffAmount, 114_200);
    assert.equal(woJson.balance.hasBadDebtWriteOff, true);
    assert.equal(woJson.balance.remainingBalance, 0);
    assert.equal(woJson.balance.isFullySettled, true);

    // Now file can be closed as completed!
    // First complete any seeded checklist items if present
    const offDetail = await (await apiReq(`/api/files/${offFile.id}`, { token: mgrToken })).json();
    for (const q of offDetail.file.qualityChecklist || []) {
      await apiReq(`/api/files/${offFile.id}/quality/${q.id}`, {
        method: 'PATCH',
        token: mgrToken,
        body: { isCompleted: true },
      });
    }
    const closeRes = await apiReq(`/api/files/${offFile.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { status: 'closed', closeReason: 'completed' },
    });
    assert.equal(closeRes.status, 200);

    // C. owner_refund + deposit allocation math + toggle persistence
    const wrkRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي السعادة',
        area_m2: 200,
        kind: 'workshop',
        title: 'ورشة فائض السيولة',
        pricingMode: 'percentage',
        contractValue: 10_000_000,
        serviceSnapshot: { serviceName: 'متابعة', pricingMethod: 'percentage', value: 15, percentageBasis: 'actual_expenses' },
      },
    });
    const wrkFile = await wrkRes.json();

    await apiReq(`/api/files/${wrkFile.id}/fund/deposits`, {
      method: 'POST',
      token: mgrToken,
      body: { amountMinor: 5_000_000, date: '2026-04-14', description: 'إيداع 5 ملايين' },
    });
    await apiReq(`/api/files/${wrkFile.id}/fund/expenses`, {
      method: 'POST',
      token: wrkToken,
      body: {
        type: 'expense',
        category: 'materials',
        chapterCode: '02',
        costType: 'materials',
        amountMinor: 3_000_000,
        date: '2026-04-15',
        description: 'مواد بناء',
      },
    });

    // Refund exceeding ownerRefundable (1,550,000 after reserving 450,000 unwithdrawn fee) MUST be rejected (400)
    const badRefund = await apiReq(`/api/files/${wrkFile.id}/fund/owner-refunds`, {
      method: 'POST',
      token: mgrToken,
      body: { amountMinor: 2_000_000, date: '2026-04-16', description: 'إرجاع مبالغ فيه' },
    });
    assert.equal(badRefund.status, 400);

    // Refund exact 1,550,000 surplus -> leaves 450,000 reserved for accruedOfficeFee without affecting E
    const okRefund = await apiReq(`/api/files/${wrkFile.id}/fund/owner-refunds`, {
      method: 'POST',
      token: finToken,
      body: { amountMinor: 1_550_000, date: '2026-04-16', description: 'إرجاع فائض السيولة للمالك' },
    });
    assert.equal(okRefund.status, 201);

    const fundAfterRefund = await (await apiReq(`/api/files/${wrkFile.id}/fund`, { token: mgrToken })).json();
    assert.equal(fundAfterRefund.summary.grossDeposits, 5_000_000);
    assert.equal(fundAfterRefund.summary.ownerRefunds, 1_550_000);
    assert.equal(fundAfterRefund.summary.totalDeposits, 3_450_000);
    assert.equal(fundAfterRefund.summary.constructionExpenses, 3_000_000);
    assert.equal(fundAfterRefund.summary.accruedOfficeFee, 450_000);
    assert.equal(fundAfterRefund.summary.actualCashInFund, 450_000);

    // Deposit allocation math: E_alloc + F_alloc === D_net
    const alloc = computeDepositAllocation(5_000_000, 15, 3_000_000, 450_000, 0);
    assert.equal(alloc.maxWorkshopAllocation + alloc.officeAllocation, 5_000_000);

    // Toggle showDepositAllocation persistence
    const togRes = await apiReq(`/api/files/${wrkFile.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { showDepositAllocation: true },
    });
    assert.equal(togRes.status, 200);
    assert.equal((await togRes.json()).showDepositAllocation, true);
  });

  test('8. Freeze & Close As-Is on Financial Dispute (dispute-close / dispute-reopen), TodayView exclusion & portal protection', async () => {
    // Create an office file with 250,000 fee (100,000 paid, 150,000 unpaid), incomplete task, and a published document
    const offRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي النزاع',
        landAreaM2: 250,
        coveredAreaM2: 250,
        kind: 'office',
        title: 'ملف نزاع مالي تجريبي',
        pricingMode: 'per_m2',
        price_per_m2: 1000,
      },
    });
    assert.equal(offRes.status, 201);
    const f = await offRes.json();

    await apiReq('/api/transactions', {
      method: 'POST',
      token: finToken,
      body: { fileId: f.id, type: 'payment', amount: 100_000, date: '2026-04-20' },
    });

    // Add a published task and a published document
    const tskRes = await apiReq(`/api/files/${f.id}/tasks`, {
      method: 'POST',
      token: mgrToken,
      body: { title: 'اعتماد المخطط الابتدائي', publishedToClient: true },
    });
    assert.equal(tskRes.status, 201);
    const tsk = await tskRes.json();

    db.get().documents.push({
      id: 'doc-dispute-1',
      fileId: f.id,
      title: 'مخطط الواجهة',
      docType: 'plans',
      fileName: 'facade.pdf',
      hasFileContent: false,
      isPublishedToClient: true,
      isDeliveredFile: false,
      uploadedBy: 'المسير',
      createdAt: new Date().toISOString(),
    });
    db.save();

    // Check TodayView dashboard overview BEFORE dispute: 150,000 is included in totalDueMinor
    const dashBefore = await (await apiReq('/api/dashboard/overview', { token: mgrToken })).json();
    const dueBefore = dashBefore.totalDueMinor;
    assert.ok(dueBefore >= 150_000);

    // Non-manager cannot dispute-close (403)
    const denied = await apiReq(`/api/files/${f.id}/dispute-close`, {
      method: 'POST',
      token: finToken,
      body: { reason: 'محاولة غير مصرح بها' },
    });
    assert.equal(denied.status, 403);

    // Manager executes dispute-close (unpublishes documents, preserves 150,000 remainingBalance)
    const closeRes = await apiReq(`/api/files/${f.id}/dispute-close`, {
      method: 'POST',
      token: mgrToken,
      body: { reason: 'امتناع الزبون عن تسديد الأتعاب المتبقية', unpublishDocuments: true },
    });
    assert.equal(closeRes.status, 200);
    const closeJson = await closeRes.json();
    assert.equal(closeJson.unpublishedDocsCount, 1);
    assert.equal(closeJson.file.status, 'disputed');
    assert.equal(closeJson.file.disputeRecord.officeClaimAmountSnapshot, 150_000);

    // Verify TodayView dashboard overview EXCLUDES disputed file's 150,000 from totalDueMinor
    const dashAfter = await (await apiReq('/api/dashboard/overview', { token: mgrToken })).json();
    assert.equal(dashAfter.totalDueMinor, dueBefore - 150_000);

    // Verify file's own remainingBalance is STILL 150,000 (not written off) and totalPaid is STILL 100,000
    const fileGet = await (await apiReq(`/api/files/${f.id}`, { token: mgrToken })).json();
    assert.equal(fileGet.balance.totalPaid, 100_000);
    assert.equal(fileGet.balance.remainingBalance, 150_000);

    // Verify Client Red-Flag on /api/clients/:id
    const cliGet = await (await apiReq(`/api/clients/${clientId}`, { token: mgrToken })).json();
    assert.equal(cliGet.hasFinancialAlert, true);

    // Verify Client Portal & /api/me hide unpublished docs and block task action (403)
    const portalGet = await (await apiReq(`/api/portal/${PORTAL_TOKEN}`)).json();
    const portalFile = portalGet.files.find((pf: any) => pf.id === f.id);
    assert.equal(portalFile.status, 'disputed');
    assert.equal(portalFile.publishedDocuments.length, 0);

    const meGet = await (await apiReq(`/api/me/files/${f.id}`, { token: clientToken })).json();
    assert.equal(meGet.file.status, 'disputed');
    assert.equal(meGet.publishedDocuments.length, 0);

    const portalTaskAction = await apiReq(`/api/portal/${PORTAL_TOKEN}/tasks/${tsk.id}/action`, {
      method: 'POST',
      body: { action: 'approve' },
    });
    assert.equal(portalTaskAction.status, 403);

    const meTaskAction = await apiReq(`/api/me/tasks/${tsk.id}/approve`, {
      method: 'POST',
      token: clientToken,
      body: {},
    });
    assert.equal(meTaskAction.status, 403);

    // Manager reopens disputed file -> returns to active receivables
    const reopenRes = await apiReq(`/api/files/${f.id}/dispute-reopen`, {
      method: 'POST',
      token: mgrToken,
      body: { resolutionNote: 'تمت تسوية الخلاف' },
    });
    assert.equal(reopenRes.status, 200);
    const reopenJson = await reopenRes.json();
    assert.notEqual(reopenJson.file.status, 'disputed');

    const dashReopened = await (await apiReq('/api/dashboard/overview', { token: mgrToken })).json();
    assert.equal(dashReopened.totalDueMinor, dueBefore);
  });

  test('9. Exact centimes/millions, partial/credit purchases & settlements, deposit receipt fields, store customSpecialty & PM dual progress', async () => {
    // 1. Exact centimes/millions (no rounding 25,000 DA to 3 million!)
    assert.equal(formatMillionsCentimes(25_000, 'ar'), '2.5 مليون سنتيم');
    assert.equal(formatMillionsCentimes(27_500, 'ar'), '2.75 مليون سنتيم');
    assert.equal(formatMillionsCentimes(20_000, 'ar'), '2 مليون سنتيم');
    assert.equal(formatMillionsCentimes(25_000, 'fr'), '2.5 millions de centimes');

    // 2. Store with store_other + customSpecialty
    const storeRes = await apiReq('/api/workers', {
      method: 'POST',
      token: mgrToken,
      body: {
        name: 'مؤسسة الرخام الحديث',
        partyType: 'store',
        trade: 'store_other',
        customSpecialty: 'توريد الرخام والغرانيت',
        phone: '0550112233',
      },
    });
    assert.equal(storeRes.status, 201);
    const store = await storeRes.json();
    assert.equal(store.customSpecialty, 'توريد الرخام والغرانيت');
    assert.equal(
      getLocalizedWorkerTradeLabel(store.trade, 'ar', store.customSpecialty),
      'توريد الرخام والغرانيت'
    );

    // 3. Create dual-track file & deposit with remittedBy + paymentMethod
    const createFileRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي الاختبار - الجزائر',
        title: 'مشروع اختبار الآجل والوصل',
        kind: 'office',
        serviceType: 'permis_construire',
        pricingMode: 'fixed',
        fee_total: 100_000,
        landAreaM2: 200,
        coveredAreaM2: 250,
        fundEnabled: true,
        projectFundEnabled: true,
        workshopEstimate: {
          estimatedConstructionCost: 1_000_000,
          supervisionFeePercent: 15,
          feeBasis: 'actual_expenses',
        },
      },
    });
    assert.equal(createFileRes.status, 201);
    const createdObj = await createFileRes.json();
    const file = createdObj.file ?? createdObj;

    const depRes = await apiReq(`/api/files/${file.id}/fund/deposits`, {
      method: 'POST',
      token: mgrToken,
      body: {
        amountMinor: 500_000,
        date: '2026-12-15',
        description: 'دفعة أولى للورشة',
        remittedBy: 'طه شتحونة',
        paymentMethod: 'cash_office',
      },
    });
    assert.equal(depRes.status, 201);
    const dep = await depRes.json();
    assert.equal(dep.remittedBy, 'طه شتحونة');
    assert.equal(dep.paymentMethod, 'cash_office');

    // 4. Credit purchase: agreed 80,000, paidNow 50,000 -> E = 50,000, remainingPayable = 30,000
    const creditRes = await apiReq(`/api/files/${file.id}/fund/expenses`, {
      method: 'POST',
      token: mgrToken,
      body: {
        type: 'expense',
        costType: 'materials',
        chapterCode: '02',
        amountMinor: 50_000,
        isCreditPurchase: true,
        agreedTotalAmount: 80_000,
        workerId: store.id,
        date: '2026-12-16',
        description: 'شراء رخام بالآجل',
      },
    });
    assert.equal(creditRes.status, 201);
    const creditEntry = await creditRes.json();

    const fund1 = await (await apiReq(`/api/files/${file.id}/fund`, { token: mgrToken })).json();
    assert.equal(fund1.summary.constructionExpenses, 50_000);
    assert.equal(fund1.summary.totalRemainingPayables, 30_000);
    assert.equal(fund1.summary.entryDebtStatus[creditEntry.id].remainingOnCommitment, 30_000);
    assert.equal(fund1.summary.workerTotals[store.id].agreed, 80_000);
    assert.equal(fund1.summary.workerTotals[store.id].paid, 50_000);
    assert.equal(fund1.summary.workerTotals[store.id].remaining, 30_000);

    // 5. Settlement exceeding remaining (35,000 > 30,000) is rejected with 400
    const overSettleRes = await apiReq(`/api/files/${file.id}/fund/expenses`, {
      method: 'POST',
      token: mgrToken,
      body: {
        type: 'expense',
        costType: 'materials',
        chapterCode: '02',
        amountMinor: 35_000,
        settlementOfEntryId: creditEntry.id,
        date: '2026-12-17',
        description: 'تسديد زائد',
      },
    });
    assert.equal(overSettleRes.status, 400);

    // 6. Valid settlement (30,000) brings E to 80,000 and remainingPayable to 0 without double-counting agreed
    const settleRes = await apiReq(`/api/files/${file.id}/fund/expenses`, {
      method: 'POST',
      token: mgrToken,
      body: {
        type: 'expense',
        costType: 'materials',
        chapterCode: '02',
        amountMinor: 30_000,
        settlementOfEntryId: creditEntry.id,
        date: '2026-12-17',
        description: 'تسديد متبقي الرخام',
      },
    });
    assert.equal(settleRes.status, 201);

    const fund2 = await (await apiReq(`/api/files/${file.id}/fund`, { token: mgrToken })).json();
    assert.equal(fund2.summary.constructionExpenses, 80_000);
    assert.equal(fund2.summary.totalRemainingPayables, 0);
    assert.equal(fund2.summary.entryDebtStatus[creditEntry.id].remainingOnCommitment, 0);
    assert.equal(fund2.summary.workerTotals[store.id].agreed, 80_000);
    assert.equal(fund2.summary.workerTotals[store.id].paid, 80_000);
    assert.equal(fund2.summary.workerTotals[store.id].remaining, 0);

    // 7. 0-down 100% credit purchase (paidNow = 0, agreed = 40,000)
    const zeroDownRes = await apiReq(`/api/files/${file.id}/fund/expenses`, {
      method: 'POST',
      token: mgrToken,
      body: {
        type: 'expense',
        costType: 'materials',
        chapterCode: '02',
        amountMinor: 0,
        isCreditPurchase: true,
        agreedTotalAmount: 40_000,
        workerId: store.id,
        date: '2026-12-18',
        description: 'توريد بدون تسبيق',
      },
    });
    assert.equal(zeroDownRes.status, 201);
    const fund3 = await (await apiReq(`/api/files/${file.id}/fund`, { token: mgrToken })).json();
    assert.equal(fund3.summary.constructionExpenses, 80_000);
    assert.equal(fund3.summary.totalRemainingPayables, 40_000);

    // 8. Dual track progress in PM overview
    const data = db.get();
    const targetFile = data.files.find((x) => x.id === file.id)!;
    targetFile.fieldProgressPercent = 42;
    const pm = computeProjectsOverview(data.files, data.clients, data.tasks);
    const pmItem = pm.projects.find((p) => p.id === file.id)!;
    assert.equal(pmItem.hasStudyTrack, true);
    assert.equal(pmItem.hasWorkshopTrack, true);
    assert.equal(pmItem.fieldProgressPercent, 42);
  });

  test('10. cleanChapterLabel, chronological chapter ordering, store specialty fix, party credit ledger & craftsman work items', async () => {
    // 1. cleanChapterLabel strips 01..18 prefixes
    assert.equal(cleanChapterLabel('01 — الحفر والتهيئة'), 'الحفر والتهيئة');
    assert.equal(cleanChapterLabel('05 - الترصيص والصحي'), 'الترصيص والصحي');
    assert.equal(cleanChapterLabel('12. الكهرباء'), 'الكهرباء');

    // 2. Store with legacy 'other' trade NEVER displays 'حرفي آخر'
    assert.equal(
      getLocalizedWorkerTradeLabel('other', 'ar', undefined, 'store', 'بيع جميع أنواع حديد البناء'),
      'بيع جميع أنواع حديد البناء'
    );
    assert.equal(
      getLocalizedWorkerTradeLabel('other', 'ar', undefined, 'store', undefined),
      'محل تجاري عام'
    );

    // 3. Create file and add chapter 05 on 2026-12-01, then chapter 03 on 2026-12-05 -> 05 comes first chronologically!
    const fRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي الزهور - وهران',
        title: 'ورشة تسلسل الفصول والأعمال',
        kind: 'office',
        serviceType: 'permis_construire',
        pricingMode: 'fixed',
        fee_total: 50_000,
        landAreaM2: 200,
        fundEnabled: true,
        projectFundEnabled: true,
      },
    });
    assert.equal(fRes.status, 201);
    const fObj = await fRes.json();
    const f = fObj.file ?? fObj;

    // Create craftsman & store
    const craftRes = await apiReq('/api/workers', {
      method: 'POST',
      token: mgrToken,
      body: { name: 'معلم محمد', partyType: 'craftsman', trade: 'plumber', phone: '0551000001' },
    });
    assert.equal(craftRes.status, 201);
    const craft = await craftRes.json();

    // Finance can edit party via PATCH /api/workers/:id
    const editPartyRes = await apiReq(`/api/workers/${craft.id}`, {
      method: 'PATCH',
      token: finToken,
      body: { notes: 'مختص في الترصيص والتدفئة' },
    });
    assert.equal(editPartyRes.status, 200);
    assert.equal((await editPartyRes.json()).notes, 'مختص في الترصيص والتدفئة');

    // Add expense on chapter 05 earlier (2026-12-01) and chapter 03 later (2026-12-05)
    await apiReq(`/api/files/${f.id}/fund/expenses`, {
      method: 'POST',
      token: mgrToken,
      body: {
        type: 'expense',
        costType: 'labor',
        chapterCode: '05',
        amountMinor: 20_000,
        isCreditPurchase: true,
        agreedTotalAmount: 50_000,
        workerId: craft.id,
        date: '2026-12-01',
        description: 'ترصيص أولي',
      },
    });
    await apiReq(`/api/files/${f.id}/fund/expenses`, {
      method: 'POST',
      token: mgrToken,
      body: {
        type: 'expense',
        costType: 'materials',
        chapterCode: '03',
        amountMinor: 100_000,
        date: '2026-12-05',
        description: 'شراء مواد أخرى',
      },
    });

    const fundData = await (await apiReq(`/api/files/${f.id}/fund`, { token: mgrToken })).json();
    const chronoChapters = [...fundData.chaptersAnalytics].sort(
      (a: any, b: any) => (a.chronologicalOrder ?? a.rank) - (b.chronologicalOrder ?? b.rank)
    );
    assert.equal(chronoChapters[0].code, '05');
    assert.equal(chronoChapters[0].chronologicalOrder, 1);
    assert.equal(chronoChapters[1].code, '03');
    assert.equal(chronoChapters[1].chronologicalOrder, 2);

    // 4. Contractor detail reflects credit totals accurately
    const cDetail = await (await apiReq(`/api/contractors/${craft.id}`, { token: finToken })).json();
    assert.equal(cDetail.contractor.totalAgreedMinor, 50_000);
    assert.equal(cDetail.contractor.totalPaidMinor, 20_000);
    assert.equal(cDetail.contractor.totalRemainingDebtMinor, 30_000);

    // 5. Craftsman workshop work-items do NOT pollute architectural study progressPercent
    const studyTaskRes = await apiReq(`/api/files/${f.id}/tasks`, {
      method: 'POST',
      token: mgrToken,
      body: { title: 'إعداد المخطط المعماري', status: 'done' },
    });
    assert.equal(studyTaskRes.status, 201);

    const craftTaskRes = await apiReq(`/api/files/${f.id}/tasks`, {
      method: 'POST',
      token: mgrToken,
      body: {
        title: 'تركيب الأنابيب',
        contractorId: craft.id,
        scope: 'workshop_craftsman',
        status: 'todo',
      },
    });
    assert.equal(craftTaskRes.status, 201);
    const craftTask = await craftTaskRes.json();

    // Study progress remains 100% because workshop_craftsman task is excluded!
    const fDetail = await (await apiReq(`/api/files/${f.id}`, { token: mgrToken })).json();
    assert.equal(fDetail.projectProgress.percent, 100);
    assert.equal(fDetail.projectProgress.tasksTotal, 1);

    // Craftsman completion is 0/1 -> mark done -> 1/1 (100%)
    const cDetailBefore = await (await apiReq(`/api/contractors/${craft.id}`, { token: mgrToken })).json();
    assert.equal(cDetailBefore.contractor.tasksTotal, 1);
    assert.equal(cDetailBefore.contractor.completionPercent, 0);

    await apiReq(`/api/tasks/${craftTask.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { status: 'done' },
    });
    const cDetailAfter = await (await apiReq(`/api/contractors/${craft.id}`, { token: mgrToken })).json();
    assert.equal(cDetailAfter.contractor.tasksCompleted, 1);
    assert.equal(cDetailAfter.contractor.completionPercent, 100);

    // Delete craftsman work item
    const delRes = await apiReq(`/api/tasks/${craftTask.id}`, { method: 'DELETE', token: mgrToken });
    assert.equal(delRes.status, 200);
    const cDetailDeleted = await (await apiReq(`/api/contractors/${craft.id}`, { token: mgrToken })).json();
    assert.equal(cDetailDeleted.contractor.tasksTotal, 0);
  });
});
