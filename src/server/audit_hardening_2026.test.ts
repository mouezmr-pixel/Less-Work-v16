import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { app } from '../../server.ts';
import { db, hashToken } from './db.ts';
import { hashPassword } from './auth.ts';
import { toMinorUnits, isValidIsoDate, getAlgeriaTodayIso } from '../utils/money.ts';
import { computeProjectProgress } from '../utils/progress.ts';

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

describe('Pre-Production Security & Operational Hardening Audit (2026)', () => {
  const PORTAL_TOKEN = 'portal_hardening_tok_2026';
  let mgrToken = '';
  let finToken = '';
  let archToken = '';
  let wrkToken = '';
  let viewToken = '';
  let clientToken = '';
  let clientId = '';

  test('Setup staff, client & portal users', async () => {
    const data = db.get();
    const pass = hashPassword('HardeningPass2026!');
    data.users.push(
      { id: 'h-mgr', username: 'h_mgr', displayName: 'المسير', role: 'manager', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'h-fin', username: 'h_fin', displayName: 'المالية', role: 'finance', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'h-arch', username: 'h_arch', displayName: 'مهندس', role: 'architect', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'h-wrk', username: 'h_wrk', displayName: 'ورشة', role: 'workshop_lead', passwordHash: pass, createdAt: new Date().toISOString() },
      { id: 'h-view', username: 'h_view', displayName: 'مراقب', role: 'viewer', passwordHash: pass, createdAt: new Date().toISOString() }
    );

    clientId = 'h-cli-1';
    data.clients.push({
      id: clientId,
      name: 'زبون اختبار الصلابة',
      phone: '0550123456',
      status: 'client',
      allowPortalLink: true,
      tokenHash: hashToken(PORTAL_TOKEN),
      tokenRevoked: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
    data.users.push({
      id: 'h-cli-user',
      username: 'h_cli',
      displayName: 'زبون',
      role: 'client',
      clientId,
      passwordHash: pass,
      createdAt: new Date().toISOString(),
    });

    const mk = (uid: string) => {
      const tok = crypto.randomBytes(24).toString('hex');
      data.sessions.push({
        id: `hs-${uid}`,
        tokenHash: hashToken(tok),
        userId: uid,
        createdAt: new Date().toISOString(),
        expiresAt: new Date(Date.now() + 3600_000).toISOString(),
      });
      return tok;
    };

    mgrToken = mk('h-mgr');
    finToken = mk('h-fin');
    archToken = mk('h-arch');
    wrkToken = mk('h-wrk');
    viewToken = mk('h-view');
    clientToken = mk('h-cli-user');
    db.save();
  });

  test('1. H1 & H2: PATCH /api/files/:id blocks financial edits for non-finance & settleOfficeFeeToPaid for non-manager', async () => {
    const createRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي الجزائر',
        title: 'ملف اختبار الصلاحيات',
        ownerId: 'h-arch', // owned by the architect: 403s below must come from role checks, not from data scope
        kind: 'office',
        serviceType: 'permis_construire',
        pricingMode: 'fixed',
        fixedFee: 200_000,
        landAreaM2: 200,
        coveredAreaM2: 200,
      },
    });
    assert.equal(createRes.status, 201);
    const created = await createRes.json();
    const fid = (created.file ?? created).id;

    // H1: architect & workshop_lead get 403 on discountValue / pricePerM2 / tvaEnabled
    for (const badTok of [archToken, wrkToken]) {
      const r1 = await apiReq(`/api/files/${fid}`, {
        method: 'PATCH',
        token: badTok,
        body: { discountValue: 50_000 },
      });
      assert.equal(r1.status, 403);

      const r2 = await apiReq(`/api/files/${fid}`, {
        method: 'PATCH',
        token: badTok,
        body: { pricePerM2: 1500 },
      });
      assert.equal(r2.status, 403);

      const r3 = await apiReq(`/api/files/${fid}`, {
        method: 'PATCH',
        token: badTok,
        body: { tvaEnabled: true },
      });
      assert.equal(r3.status, 403);
    }

    // Record partial payment 50,000 DA
    const payRes = await apiReq('/api/transactions', {
      method: 'POST',
      token: finToken,
      body: { fileId: fid, type: 'payment', amount: 50_000, date: '2026-12-15' },
    });
    assert.equal(payRes.status, 201);

    // H2: architect & workshop_lead get 403 on closing
    for (const badTok of [archToken, wrkToken]) {
      const rClose = await apiReq(`/api/files/${fid}`, {
        method: 'PATCH',
        token: badTok,
        body: { status: 'closed', closeReason: 'project_stopped' },
      });
      assert.equal(rClose.status, 403);
    }

    // H2: finance gets 403 on settleOfficeFeeToPaid: true
    const finSettleRes = await apiReq(`/api/files/${fid}`, {
      method: 'PATCH',
      token: finToken,
      body: { status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true },
    });
    assert.equal(finSettleRes.status, 403);

    // H2: manager succeeds on settleOfficeFeeToPaid: true and logs before/after
    const mgrSettleRes = await apiReq(`/api/files/${fid}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true },
    });
    assert.equal(mgrSettleRes.status, 200);
    const settledFile = await mgrSettleRes.json();
    assert.equal(settledFile.fee_total, 50_000);
    const settleAudit = db.get().auditLogs.find((a) => a.entityId === fid && a.action === 'إلغاء وأرشفة الملف');
    assert.ok(settleAudit && settleAudit.details.includes('200,000') && settleAudit.details.includes('50,000'));
  });

  test('2. H3, M4 & M5: Overpayment blocked, invoice writes rejected, malformed multi-dot amounts rejected', async () => {
    assert.equal(toMinorUnits('1.500.000'), 0);
    assert.equal(toMinorUnits('65000abc'), 0);
    assert.equal(toMinorUnits('65,000'), 65_000);
    assert.equal(toMinorUnits('65000.5'), 65_001);
    assert.equal(isValidIsoDate('2026-02-31'), false);
    assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(getAlgeriaTodayIso()));

    const createRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي وهران',
        title: 'ملف اختبار الدفع',
        kind: 'office',
        serviceType: 'permis_construire',
        pricingMode: 'fixed',
        fixedFee: 100_000,
        landAreaM2: 150,
      },
    });
    const created2 = await createRes.json();
    const fid = created2.id ?? created2.file?.id;
    assert.ok(fid);

    // M5: Malformed multi-dot "1.500.000" returns 400
    const badNumRes = await apiReq('/api/transactions', {
      method: 'POST',
      token: finToken,
      body: { fileId: fid, type: 'payment', amount: '1.500.000', date: '2026-12-15' },
    });
    assert.equal(badNumRes.status, 400);

    // M4: type='invoice' returns 400
    const invRes = await apiReq('/api/transactions', {
      method: 'POST',
      token: finToken,
      body: { fileId: fid, type: 'invoice', amount: 10_000, date: '2026-12-15' },
    });
    assert.equal(invRes.status, 400);

    // H3: Overpayment > 100,000 returns 400
    const overRes = await apiReq('/api/transactions', {
      method: 'POST',
      token: finToken,
      body: { fileId: fid, type: 'payment', amount: 120_000, date: '2026-12-15' },
    });
    assert.equal(overRes.status, 400);

    // Invalid calendar date 2026-02-31 rejected on payment-schedule
    const badDateRes = await apiReq(`/api/files/${fid}/payment-schedule`, {
      method: 'PATCH',
      token: finToken,
      body: { paymentDueDate: '2026-02-31' },
    });
    assert.equal(badDateRes.status, 400);
  });

  test('3. H4: Monotonic file codes never collide after deleting middle and last files', async () => {
    const mkFile = async (title: string) => {
      const r = await apiReq('/api/files', {
        method: 'POST',
        token: mgrToken,
        body: {
          clientId,
          propertyAddress: 'حي السعادة',
          title,
          kind: 'office',
          serviceType: 'permis_construire',
          pricingMode: 'fixed',
          fixedFee: 50_000,
          landAreaM2: 100,
        },
      });
      assert.equal(r.status, 201);
      const j = await r.json();
      return j.file ?? j;
    };

    const f1 = await mkFile('ملف تسلسل 1');
    const f2 = await mkFile('ملف تسلسل 2');
    const f3 = await mkFile('ملف تسلسل 3');

    // Delete middle (f2) and last (f3)
    assert.equal((await apiReq(`/api/files/${f2.id}`, { method: 'DELETE', token: mgrToken })).status, 200);
    assert.equal((await apiReq(`/api/files/${f3.id}`, { method: 'DELETE', token: mgrToken })).status, 200);

    const f4 = await mkFile('ملف تسلسل 4');
    assert.notEqual(f4.code, f1.code);
    assert.notEqual(f4.code, f2.code);
    assert.notEqual(f4.code, f3.code);
    const tail3 = Number(f3.code.split('-').pop());
    const tail4 = Number(f4.code.split('-').pop());
    assert.equal(tail4, tail3 + 1);
  });

  test('4. H6 & M9: Financial documents hidden from architect/viewer, document delete & replace work with audit logs', async () => {
    const fRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي النصر',
        title: 'ملف اختبار الوثائق',
        ownerId: 'h-arch', // the architect uploads plans here, so the file must be assigned to them
        kind: 'office',
        serviceType: 'permis_construire',
        pricingMode: 'fixed',
        fixedFee: 80_000,
        landAreaM2: 120,
      },
    });
    const createdF = await fRes.json();
    const fid = createdF.id ?? createdF.file?.id;
    assert.ok(fid);

    const pdfBase64 = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF').toString('base64');
    const pdfDataUrl = `data:application/pdf;base64,${pdfBase64}`;

    // Upload a financial contract doc as manager
    const upContractRes = await apiReq(`/api/files/${fid}/documents`, {
      method: 'POST',
      token: mgrToken,
      body: {
        title: 'عقد أتعاب المكتب',
        docType: 'contract',
        fileName: 'contract.pdf',
        mimeType: 'application/pdf',
        fileDataUrl: pdfDataUrl,
        isPublishedToClient: false,
      },
    });
    assert.equal(upContractRes.status, 201);
    const contractDoc = await upContractRes.json();

    // Upload a technical plans doc as architect
    const upPlansRes = await apiReq(`/api/files/${fid}/documents`, {
      method: 'POST',
      token: archToken,
      body: {
        title: 'مخطط الطابق الأرضي',
        docType: 'plans',
        fileName: 'plans.pdf',
        mimeType: 'application/pdf',
        fileDataUrl: pdfDataUrl,
      },
    });
    assert.equal(upPlansRes.status, 201);
    const plansDoc = await upPlansRes.json();

    // H6: architect & viewer do NOT see contractDoc in GET /api/files/:id and get 403 on content/delete
    for (const nonFinTok of [archToken, viewToken]) {
      const detail = await (await apiReq(`/api/files/${fid}`, { token: nonFinTok })).json();
      assert.equal(detail.documents.some((d: any) => d.id === contractDoc.id), false);
      assert.equal(detail.documents.some((d: any) => d.id === plansDoc.id), true);

      const contentDenied = await apiReq(`/api/documents/${contractDoc.id}/content`, { token: nonFinTok });
      assert.equal(contentDenied.status, 403);
    }

    // M9: Publish toggle logs audit entry
    const pubRes = await apiReq(`/api/documents/${plansDoc.id}`, {
      method: 'PATCH',
      token: archToken,
      body: { isPublishedToClient: true },
    });
    assert.equal(pubRes.status, 200);
    assert.ok(db.get().auditLogs.some((a) => a.entityId === fid && a.action === 'نشر وثيقة للزبون'));

    // M9: Replace document file works
    const replaceRes = await apiReq(`/api/documents/${plansDoc.id}/file`, {
      method: 'PUT',
      token: archToken,
      body: {
        fileName: 'plans-v2.pdf',
        mimeType: 'application/pdf',
        fileDataUrl: pdfDataUrl,
      },
    });
    assert.equal(replaceRes.status, 200);
    assert.equal((await replaceRes.json()).fileName, 'plans-v2.pdf');

    // Non-manager cannot delete a published document (403); manager can delete
    assert.equal((await apiReq(`/api/documents/${plansDoc.id}`, { method: 'DELETE', token: archToken })).status, 403);
    assert.equal((await apiReq(`/api/documents/${plansDoc.id}`, { method: 'DELETE', token: mgrToken })).status, 200);
  });

  test('5. M7 & M8: Disputed portal step preservation and unweighted task fallback progress', async () => {
    const fRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId,
        propertyAddress: 'حي السلام',
        title: 'ملف اختبار النزاع والوزن',
        kind: 'office',
        serviceType: 'permis_construire',
        pricingMode: 'fixed',
        fixedFee: 60_000,
        landAreaM2: 100,
      },
    });
    const createdF = await fRes.json();
    const fid = createdF.id ?? createdF.file?.id;
    assert.ok(fid);

    // Move to waiting_authority (step 4) then dispute-close -> portal still shows step 4
    await apiReq(`/api/files/${fid}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { status: 'waiting_authority' },
    });
    await apiReq(`/api/files/${fid}/dispute-close`, {
      method: 'POST',
      token: mgrToken,
      body: { reason: 'نزاع مالي', unpublishDocuments: true },
    });

    const portalJson = await (await apiReq(`/api/portal/${PORTAL_TOKEN}`)).json();
    const pFile = portalJson.files.find((x: any) => x.id === fid);
    assert.equal(pFile.currentStep, 4);

    // M8: Unweighted task added to weighted file gets positive fallback weight
    const prog = computeProjectProgress(null, [
      { status: 'done', weightPercent: 50 },
      { status: 'done' }, // newly added unweighted task
    ]);
    assert.equal(prog.percent, 100);
    const progPartial = computeProjectProgress(null, [
      { status: 'done', weightPercent: 50 },
      { status: 'todo' }, // unweighted pending task lowers progress below 100%
    ]);
    assert.equal(progPartial.percent, 50);
  });
});
