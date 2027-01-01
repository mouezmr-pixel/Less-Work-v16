import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { computeTreasuryOverview } from '../utils/treasury.ts';
import { FileItem, FundEntry, OfficeOperatingExpense } from '../types/index.ts';
import { getAlgeriaTodayIso, TransactionRecord } from '../utils/money.ts';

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

describe('Office Treasury & Financial Overview', () => {
  let mgrToken = '';
  let finToken = '';
  let archToken = '';
  let wrkToken = '';
  let viewToken = '';
  let clientToken = '';

  test('1. Pure computeTreasuryOverview isolates owner trust funds and splits TVA, claims & expenses accurately', () => {
    const now = '2026-12-10T10:00:00.000Z';
    const files: FileItem[] = [
      // File 1: Study with TVA 19% (HT 1,000,000, TVA 190,000, TTC 1,190,000), paid 1,190,000 -> remaining 0
      {
        id: 'f-tva',
        code: 'ARCH-2026-001',
        clientId: 'c1',
        propertyId: 'p1',
        title: 'دراسة فيلا مع TVA',
        kind: 'office',
        serviceType: 'permis_construire',
        study_source: 'our_office',
        pricingMode: 'fixed',
        area_m2: 200,
        fee_ht: 1_000_000,
        taxEnabled: true,
        taxRate: 19,
        taxLabel: 'TVA',
        tax_amount: 190_000,
        fee_total: 1_190_000,
        quoteStatus: 'accepted',
        status: 'in_progress',
        permitTracking: { status: 'not_submitted' },
        qualityChecklist: [],
        officeAccountEnabled: true,
        officeDirectCosts: [
          {
            id: 'dc-1',
            fileId: 'f-tva',
            date: '2026-12-05',
            category: 'printing',
            title: 'طباعة المخططات',
            amount: 20_000,
            createdAt: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      },
      // File 2: Active study without TVA (500,000), paid 200,000 + write_off bad_debt 50,000 -> remaining 250,000
      {
        id: 'f-active',
        code: 'ARCH-2026-002',
        clientId: 'c1',
        propertyId: 'p1',
        title: 'دراسة بدون TVA',
        kind: 'office',
        serviceType: 'permis_construire',
        study_source: 'our_office',
        pricingMode: 'fixed',
        area_m2: 150,
        fee_total: 500_000,
        taxEnabled: false,
        quoteStatus: 'accepted',
        status: 'in_progress',
        permitTracking: { status: 'not_submitted' },
        qualityChecklist: [],
        officeAccountEnabled: true,
        createdAt: now,
        updatedAt: now,
      },
      // File 3: Workshop fund (rate 15%), deposit 10,000,000, expense 4,000,000 -> accrued 600,000, withdrawn 250,000 -> deferred 350,000
      {
        id: 'f-wrk',
        code: 'WRK-2026-001',
        clientId: 'c1',
        propertyId: 'p1',
        title: 'متابعة ورشة',
        kind: 'workshop',
        serviceType: 'suivi_chantier',
        study_source: 'external',
        pricingMode: 'percentage',
        area_m2: 300,
        fee_total: null,
        quoteStatus: 'accepted',
        status: 'in_progress',
        permitTracking: { status: 'not_submitted' },
        qualityChecklist: [],
        officeAccountEnabled: false,
        projectFundEnabled: true,
        workshopEstimate: {
          supervisionFeePercent: 15,
          feeBasis: 'actual_expenses',
        },
        createdAt: now,
        updatedAt: now,
      },
      // File 4: Disputed file (frozen claim 300,000) -> MUST NOT enter activeStudyReceivables
      {
        id: 'f-disp',
        code: 'ARCH-2026-003',
        clientId: 'c1',
        propertyId: 'p1',
        title: 'ملف نزاع',
        kind: 'office',
        serviceType: 'permis_construire',
        study_source: 'our_office',
        pricingMode: 'fixed',
        area_m2: 100,
        fee_total: 300_000,
        quoteStatus: 'accepted',
        status: 'disputed',
        disputeRecord: {
          disputedAt: now,
          disputedBy: 'المسير',
          reason: 'توقف عن الدفع',
          officeClaimAmountSnapshot: 300_000,
          unpublishedDocsCount: 0,
        },
        permitTracking: { status: 'not_submitted' },
        qualityChecklist: [],
        officeAccountEnabled: true,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const transactions: TransactionRecord[] = [
      {
        id: 'tx-1',
        fileId: 'f-tva',
        clientId: 'c1',
        type: 'payment',
        amountMinor: 1_190_000,
        date: '2026-12-06',
        createdBy: 'المسير',
      },
      {
        id: 'tx-2',
        fileId: 'f-active',
        clientId: 'c1',
        type: 'payment',
        amountMinor: 200_000,
        date: '2026-12-07',
        createdBy: 'المسير',
      },
      // Write-off waiver MUST NOT count as collected cash
      {
        id: 'tx-wo',
        fileId: 'f-active',
        clientId: 'c1',
        type: 'write_off',
        settlementKind: 'bad_debt',
        amountMinor: 50_000,
        date: '2026-12-08',
        createdBy: 'المسير',
      },
    ];

    const fundEntries: FundEntry[] = [
      // Owner deposit (trust money) -> MUST NOT enter office revenue
      {
        id: 'fe-dep',
        fileId: 'f-wrk',
        clientId: 'c1',
        type: 'deposit',
        amountMinor: 10_000_000,
        date: '2026-12-02',
        description: 'إيداع مالك',
        createdBy: 'المسير',
        createdAt: now,
      },
      // Construction expense (trust money) -> MUST NOT enter office expenses
      {
        id: 'fe-exp',
        fileId: 'f-wrk',
        clientId: 'c1',
        type: 'expense',
        category: 'materials',
        amountMinor: 4_000_000,
        date: '2026-12-03',
        description: 'شراء إسمنت وحديد',
        createdBy: 'المسير',
        createdAt: now,
      },
      // Owner refund (trust money) -> MUST NOT enter office expenses
      {
        id: 'fe-ref',
        fileId: 'f-wrk',
        clientId: 'c1',
        type: 'owner_refund',
        amountMinor: 500_000,
        date: '2026-12-04',
        description: 'إرجاع فائض للمالك',
        createdBy: 'المسير',
        createdAt: now,
      },
      // Actual office fee withdrawal -> MUST enter office inflows!
      {
        id: 'fe-wd',
        fileId: 'f-wrk',
        clientId: 'c1',
        type: 'office_withdrawal',
        amountMinor: 250_000,
        date: '2026-12-09',
        description: 'اقتطاع أتعاب المكتب',
        createdBy: 'المسير',
        createdAt: now,
      },
    ];

    const officeExpenses: OfficeOperatingExpense[] = [
      {
        id: 'oe-1',
        date: '2026-12-01',
        category: 'rent',
        amount: 80_000,
        note: 'كراء المقر',
        createdBy: 'المسير',
        createdAt: now,
      },
      {
        id: 'oe-void',
        date: '2026-12-01',
        category: 'salaries',
        amount: 999_999,
        note: 'مصروف ملغى',
        createdBy: 'المسير',
        createdAt: now,
        voidedAt: now,
      },
    ];

    const ov = computeTreasuryOverview({
      files,
      clients: [{ id: 'c1', name: 'زبون تجريبي', phone: '0550000001', status: 'client', createdAt: now, updatedAt: now }],
      transactions,
      fundEntries,
      officeExpenses,
      from: '2026-12-01',
      to: '2026-12-31',
    });

    // Inflows: 1,190,000 + 200,000 = 1,390,000 study gross; TVA = 190,000; Net HT = 1,200,000
    assert.equal(ov.inflows.collectedStudyGross, 1_390_000);
    assert.equal(ov.inflows.collectedTvaPortion, 190_000);
    assert.equal(ov.inflows.collectedStudyNetHt, 1_200_000);
    assert.equal(ov.inflows.withdrawnWorkshopFees, 250_000);
    assert.equal(ov.inflows.totalCollectedCash, 1_640_000);
    assert.equal(ov.inflows.totalCollectedNetHt, 1_450_000);

    // Outflows: 80,000 operating + 20,000 direct = 100,000 (voided and workshop expenses excluded)
    assert.equal(ov.outflows.generalOperatingExpenses, 80_000);
    assert.equal(ov.outflows.directProjectOfficeCosts, 20_000);
    assert.equal(ov.outflows.totalOfficeExpenses, 100_000);

    // Net result
    assert.equal(ov.result.netCashInBox, 1_540_000);
    assert.equal(ov.result.netOperatingMarginHt, 1_350_000);

    // Claims separation
    assert.equal(ov.claims.activeStudyReceivables, 250_000);
    assert.equal(ov.claims.deferredWorkshopFees, 350_000);
    assert.equal(ov.claims.totalCollectibleClaims, 600_000);
    assert.equal(ov.claims.frozenDisputeClaims, 300_000);
    assert.equal(ov.claims.historicalBadDebtTotal, 50_000);
  });

  test('2. Setup RBAC users and verify HTTP 403 for non-manager/non-finance roles', async () => {
    const data = db.get();
    const pass = hashPassword('TreasuryPass2026!');
    data.users.push(
      { id: 'tu-mgr', username: 't_mgr', displayName: 'المسير', role: 'manager', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'tu-fin', username: 't_fin', displayName: 'المالية', role: 'finance', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'tu-arch', username: 't_arch', displayName: 'مهندس', role: 'architect', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'tu-wrk', username: 't_wrk', displayName: 'ورشة', role: 'workshop_lead', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'tu-view', username: 't_view', displayName: 'مراقب', role: 'viewer', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'tu-cli', username: 't_cli', displayName: 'زبون', role: 'client', clientId: 'tc-1', passwordHash: pass, createdAt: new Date().toISOString() }
    );

    const makeSess = (userId: string) => {
      const tok = crypto.randomBytes(24).toString('hex');
      data.sessions.push({
        id: `sess-${userId}`,
        tokenHash: hashToken(tok),
        userId,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      return tok;
    };

    mgrToken = makeSess('tu-mgr');
    finToken = makeSess('tu-fin');
    archToken = makeSess('tu-arch');
    wrkToken = makeSess('tu-wrk');
    viewToken = makeSess('tu-view');
    clientToken = makeSess('tu-cli');
    db.save();

    // Forbidden roles receive 403 on GET and POST
    for (const tok of [archToken, wrkToken, viewToken, clientToken]) {
      const getRes = await apiReq('/api/treasury/overview', { token: tok });
      assert.equal(getRes.status, 403);
      const postRes = await apiReq('/api/treasury/expenses', {
        method: 'POST',
        token: tok,
        body: { date: '2026-12-10', category: 'rent', amount: 50_000, note: 'محاولة' },
      });
      assert.equal(postRes.status, 403);
    }

    // Finance & Manager receive 200
    const finRes = await apiReq('/api/treasury/overview', { token: finToken });
    assert.equal(finRes.status, 200);
    const mgrRes = await apiReq('/api/treasury/overview', { token: mgrToken });
    assert.equal(mgrRes.status, 200);
  });

  test('3. Expense CRUD + voiding + audit logs work end-to-end', async () => {
    // Today's expense and today's report: the change and the cancellation count on the day they are made (decision 10)
    const today = getAlgeriaTodayIso();
    const overviewOfToday = `/api/treasury/overview?from=${today}&to=${today}`;
    const createRes = await apiReq('/api/treasury/expenses', {
      method: 'POST',
      token: finToken,
      body: {
        date: today,
        category: 'utilities',
        amount: 15_000,
        paymentMethod: 'ccp_baridimob',
        beneficiary: 'اتصالات الجزائر',
        note: 'فاتورة الإنترنت',
      },
    });
    assert.equal(createRes.status, 201);
    const { expense } = await createRes.json();
    assert.equal(expense.amount, 15_000);
    assert.equal(expense.category, 'utilities');

    // Update amount
    const patchRes = await apiReq(`/api/treasury/expenses/${expense.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { amount: 18_000, note: 'فاتورة الإنترنت والهاتف' },
    });
    assert.equal(patchRes.status, 200);
    const patched = await patchRes.json();
    assert.equal(patched.expense.amount, 18_000);

    // The report of the day shows 18,000
    const ovRes1 = await apiReq(overviewOfToday, { token: mgrToken });
    const ov1 = await ovRes1.json();
    assert.equal(ov1.outflows.generalOperatingExpenses, 18_000);
    assert.equal(ov1.outflows.byCategory.utilities, 18_000);

    // Void expense
    const voidRes = await apiReq(`/api/treasury/expenses/${expense.id}/void`, {
      method: 'POST',
      token: mgrToken,
      body: { reason: 'خطأ في الإدخال' },
    });
    assert.equal(voidRes.status, 200);
    const voided = await voidRes.json();
    assert.ok(voided.expense.voidedAt);

    // Overview drops back to 0
    const ovRes2 = await apiReq(overviewOfToday, { token: mgrToken });
    const ov2 = await ovRes2.json();
    assert.equal(ov2.outflows.generalOperatingExpenses, 0);

    // Audit logs recorded create, update, void
    const ids = [expense.id, patched.expense.id];
    const treasuryAudits = db.get().auditLogs.filter((a) => a.entityType === 'treasury' && ids.includes(a.entityId));
    assert.equal(treasuryAudits.length, 3);
  });
});
