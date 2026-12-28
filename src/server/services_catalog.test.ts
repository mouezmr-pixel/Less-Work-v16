import { cleanupTestEnv } from './test_env.ts';

import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';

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

describe('Services Catalog API & Integration Tests', () => {
  let managerToken = '';
  let staffToken = '';
  let staffUserId = '';
  let createdServiceId = '';
  let usedServiceId = '';

  test('Setup: Create first manager and a staff architect', async () => {
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-first-manager`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'manager_catalog_test',
        displayName: 'م. يوسف المسير',
        password: 'SecureManager2026!',
      }),
    });
    assert.strictEqual(setupRes.status, 201);
    const setupData = await setupRes.json();
    managerToken = setupData.token;

    // Manager creates a staff member
    const userRes = await fetch(`${baseUrl}/api/users`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        displayName: 'م. سمير معمار',
        username: 'architect_catalog_test',
        password: 'SecureArchitect2026!',
        role: 'architect',
        phone: '0551234567',
      }),
    });
    assert.strictEqual(userRes.status, 201);

    // Staff member logs in
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'architect_catalog_test',
        password: 'SecureArchitect2026!',
      }),
    });
    assert.strictEqual(loginRes.status, 200);
    const loginData = await loginRes.json();
    staffToken = loginData.token;
    staffUserId = loginData.user.id;
  });

  test('1. Initial seeded catalog services exist and contain converted workshop services', async () => {
    const res = await fetch(`${baseUrl}/api/services`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(res.status, 200);
    const services = await res.json();
    assert.ok(Array.isArray(services));
    assert.ok(services.length >= 6);

    // Office services
    const permitService = services.find((s: any) => s.name.includes('رخصة بناء') || s.id === 'building_permit');
    assert.ok(permitService);
    assert.strictEqual(permitService.pricingMethod, 'per_m2');
    assert.strictEqual(permitService.suggestedValue, 1200);

    // Workshop services converted to percentage of actual_expenses (15%)
    const carpentry = services.find((s: any) => s.id === 'carpentry' || s.name.includes('نجارة'));
    assert.ok(carpentry);
    assert.strictEqual(carpentry.pricingMethod, 'percentage');
    assert.strictEqual(carpentry.suggestedValue, 15);
    assert.strictEqual(carpentry.percentageBasis, 'actual_expenses');

    const metalStructure = services.find((s: any) => s.id === 'metal_structure' || s.name.includes('معدني'));
    assert.ok(metalStructure);
    assert.strictEqual(metalStructure.pricingMethod, 'percentage');
    assert.strictEqual(metalStructure.suggestedValue, 15);
    assert.strictEqual(metalStructure.percentageBasis, 'actual_expenses');
  });

  test('2. Manager can create a new service with validation', async () => {
    const res = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'استشارة طاقوية وعزل حراري',
        kind: 'office',
        pricingMethod: 'fixed',
        suggestedValue: 150000,
      }),
    });
    assert.strictEqual(res.status, 201);
    const created = await res.json();
    assert.ok(created.id);
    assert.strictEqual(created.name, 'استشارة طاقوية وعزل حراري');
    assert.strictEqual(created.active, true);
    createdServiceId = created.id;
  });

  test('3. Duplicate service name in same kind is rejected (400)', async () => {
    const res = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'استشارة طاقوية وعزل حراري',
        kind: 'office',
        pricingMethod: 'fixed',
        suggestedValue: 200000,
      }),
    });
    assert.strictEqual(res.status, 400);
    const err = await res.json();
    assert.ok(err.error);
  });

  test('4. Percentage service requires basis and value between 0 and 100', async () => {
    // Value > 100
    const res1 = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'متابعة خاصة 150%',
        kind: 'workshop',
        pricingMethod: 'percentage',
        suggestedValue: 150,
        percentageBasis: 'actual_expenses',
      }),
    });
    assert.strictEqual(res1.status, 400);

    // Negative value
    const res2 = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'متابعة سالبة',
        kind: 'workshop',
        pricingMethod: 'percentage',
        suggestedValue: -5,
        percentageBasis: 'actual_expenses',
      }),
    });
    assert.strictEqual(res2.status, 400);

    // Missing basis
    const res3 = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'متابعة بدون أساس',
        kind: 'workshop',
        pricingMethod: 'percentage',
        suggestedValue: 10,
      }),
    });
    assert.strictEqual(res3.status, 400);
  });

  test('5. Non-manager (staff) is forbidden (403) from creating or modifying services', async () => {
    const postRes = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({
        name: 'خدمة غير مصرح بها',
        kind: 'office',
        pricingMethod: 'fixed',
        suggestedValue: 50000,
      }),
    });
    assert.strictEqual(postRes.status, 403);

    const patchRes = await fetch(`${baseUrl}/api/services/${createdServiceId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({ suggestedValue: 180000 }),
    });
    assert.strictEqual(patchRes.status, 403);

    const deleteRes = await fetch(`${baseUrl}/api/services/${createdServiceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.strictEqual(deleteRes.status, 403);
  });

  test('6. Manager can update, toggle active, and reorder services', async () => {
    // Update value
    const patchRes = await fetch(`${baseUrl}/api/services/${createdServiceId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ suggestedValue: 180000, active: false }),
    });
    assert.strictEqual(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.strictEqual(updated.suggestedValue, 180000);
    assert.strictEqual(updated.active, false);

    // Staff reading active services should NOT see this disabled service
    const staffGet = await fetch(`${baseUrl}/api/services`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    const staffServices = await staffGet.json();
    assert.ok(Array.isArray(staffServices));
    assert.ok(!staffServices.some((s: any) => s.id === createdServiceId));

    // Manager DOES see it
    const managerGet = await fetch(`${baseUrl}/api/services`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    const managerServices = await managerGet.json();
    assert.ok(managerServices.some((s: any) => s.id === createdServiceId));

    // Reorder
    const ids = managerServices.map((s: any) => s.id).reverse();
    const reorderRes = await fetch(`${baseUrl}/api/services/reorder`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ orderedIds: ids }),
    });
    assert.strictEqual(reorderRes.status, 200);
  });

  test('7. Delete rule: permanent delete if unused', async () => {
    const deleteRes = await fetch(`${baseUrl}/api/services/${createdServiceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(deleteRes.status, 200);
    const resData = await deleteRes.json();
    assert.strictEqual(resData.action, 'deleted');

    // Confirm it no longer exists
    const getRes = await fetch(`${baseUrl}/api/services`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    const services = await getRes.json();
    assert.ok(!services.some((s: any) => s.id === createdServiceId));
  });

  test('8. Delete rule: archives if service is used by an existing file', async () => {
    // Create a new service
    const createRes = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'خدمة متابعة الورشة الممتازة',
        kind: 'workshop',
        pricingMethod: 'percentage',
        suggestedValue: 12,
        percentageBasis: 'actual_expenses',
      }),
    });
    assert.strictEqual(createRes.status, 201);
    const serv = await createRes.json();
    usedServiceId = serv.id;

    // Create a file referencing this service
    const fileRes = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'مشروع ورشة تجريبي',
        kind: 'workshop',
        serviceType: usedServiceId,
        serviceSnapshot: {
          serviceId: usedServiceId,
          serviceName: 'خدمة متابعة الورشة الممتازة',
          pricingMethod: 'percentage',
          value: 12,
          percentageBasis: 'actual_expenses',
        },
        clientName: 'السيد قدور',
        clientPhone: '0555998877',
        propertyAddress: 'المنطقة الصناعية الرويبة',
        area_m2: 250,
        dueDate: '2026-12-31',
      }),
    });
    assert.strictEqual(fileRes.status, 201);
    const fileData = await fileRes.json();
    assert.ok(fileData.id);
    assert.ok(fileData.serviceSnapshot);
    assert.strictEqual(fileData.serviceSnapshot.serviceName, 'خدمة متابعة الورشة الممتازة');
    assert.strictEqual(fileData.serviceSnapshot.value, 12);

    // Now delete this service -> must ARCHIVE instead of deleting permanently
    const deleteRes = await fetch(`${baseUrl}/api/services/${usedServiceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(deleteRes.status, 200);
    const deleteData = await deleteRes.json();
    assert.strictEqual(deleteData.action, 'archived');
    assert.ok(deleteData.service.archivedAt);

    // Staff cannot see archived services when creating new files
    const staffGet = await fetch(`${baseUrl}/api/services`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    const staffServices = await staffGet.json();
    assert.ok(!staffServices.some((s: any) => s.id === usedServiceId));

    // File snapshot remains completely intact!
    const fileDetailRes = await fetch(`${baseUrl}/api/files/${fileData.id}`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    const fileDetail = await fileDetailRes.json();
    assert.strictEqual(fileDetail.file.serviceSnapshot.serviceName, 'خدمة متابعة الورشة الممتازة');
    assert.strictEqual(fileDetail.file.serviceSnapshot.value, 12);
  });

  test('9. Workshop catalog entries cannot be saved with per_m2 or fixed pricing methods', async () => {
    // Attempt per_m2 for workshop
    const resPerM2 = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'ورشة خاطئة 1',
        kind: 'workshop',
        pricingMethod: 'per_m2',
        suggestedValue: 1200,
      }),
    });
    assert.strictEqual(resPerM2.status, 400);
    const errPerM2 = await resPerM2.json();
    assert.match(errPerM2.error, /تقبل فقط طريقة النسبة المئوية أو الأتعاب الشهرية/);

    // Attempt fixed for workshop
    const resFixed = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'ورشة خاطئة 2',
        kind: 'workshop',
        pricingMethod: 'fixed',
        suggestedValue: 500000,
      }),
    });
    assert.strictEqual(resFixed.status, 400);
    const errFixed = await resFixed.json();
    assert.match(errFixed.error, /تقبل فقط طريقة النسبة المئوية أو الأتعاب الشهرية/);

    // Monthly workshop service succeeds
    const resMonthly = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'إشراف شهري على الورشة',
        kind: 'workshop',
        pricingMethod: 'monthly',
        monthlyAmount: 35000,
        suggestedValue: 35000,
      }),
    });
    assert.strictEqual(resMonthly.status, 201);
  });

  test('10. Existing file amounts unchanged after catalog edits', async () => {
    // 1. Create a service
    const srvRes = await fetch(`${baseUrl}/api/services`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'خدمة دراسة هندسية خاصة',
        kind: 'office',
        pricingMethod: 'per_m2',
        suggestedValue: 1500,
      }),
    });
    assert.strictEqual(srvRes.status, 201);
    const srv = await srvRes.json();

    // 2. Open a file using this service
    const fileRes = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'ملف لا يتأثر بتعديل الكتالوج',
        kind: 'office',
        serviceType: srv.id,
        pricingMode: 'per_m2',
        price_per_m2: 1500,
        area_m2: 200,
        clientName: 'السيد أحمد',
        clientPhone: '0555112233',
        propertyAddress: 'الجزائر الوسطى',
        dueDate: '2026-10-10',
        serviceSnapshot: {
          serviceId: srv.id,
          serviceName: 'خدمة دراسة هندسية خاصة',
          pricingMethod: 'per_m2',
          value: 1500,
        },
      }),
    });
    assert.strictEqual(fileRes.status, 201);
    const fileObj = await fileRes.json();
    assert.strictEqual(fileObj.fee_total, 300000);

    // 3. Edit catalog service: change suggestedValue from 1500 to 2500 and rename it
    const editSrvRes = await fetch(`${baseUrl}/api/services/${srv.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        name: 'خدمة دراسة هندسية معدلة ومطورة',
        suggestedValue: 2500,
      }),
    });
    assert.strictEqual(editSrvRes.status, 200);

    // 4. Verify existing file is completely unchanged
    const checkFileRes = await fetch(`${baseUrl}/api/files/${fileObj.id}`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(checkFileRes.status, 200);
    const checkData = await checkFileRes.json();
    assert.strictEqual(checkData.file.fee_total, 300000);
    assert.strictEqual(checkData.file.price_per_m2, 1500);
    assert.strictEqual(checkData.file.serviceSnapshot.serviceName, 'خدمة دراسة هندسية خاصة');
    assert.strictEqual(checkData.file.serviceSnapshot.value, 1500);
  });

  test('11. Method change after agreement acceptance requires addendum; pending addendum and manager approval preserves original snapshot', async () => {
    // 1. Create a workshop file with percentage pricing
    const fileRes = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'ورشة فيلا بوشاوي',
        ownerId: staffUserId, // the architect edits this file below, so it must be assigned to them
        kind: 'workshop',
        serviceType: 'workshop_execution',
        pricingMode: 'fixed',
        fixedFee: 200000,
        area_m2: 300,
        startDate: '2026-01-01',
        clientName: 'السيدة حنان',
        clientPhone: '0555443322',
        propertyAddress: 'بوشاوي الغابة',
        dueDate: '2026-11-30',
        serviceSnapshot: {
          serviceName: 'متابعة ورشة بنسبة مئوية',
          pricingMethod: 'percentage',
          value: 15,
          percentageBasis: 'actual_expenses',
          startDate: '2026-01-01',
        },
      }),
    });
    assert.strictEqual(fileRes.status, 201);
    const file = await fileRes.json();

    // 2. Accept quote
    const acceptRes = await fetch(`${baseUrl}/api/files/${file.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ quoteStatus: 'accepted' }),
    });
    assert.strictEqual(acceptRes.status, 200);

    // 3. Direct attempt to modify pricing method is rejected with requiresAddendum
    const directEditRes = await fetch(`${baseUrl}/api/files/${file.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({
        serviceSnapshot: {
          serviceName: 'متابعة ورشة شهرية',
          pricingMethod: 'monthly',
          value: 30000,
          monthlyAmount: 30000,
          startDate: '2026-01-01',
        },
      }),
    });
    assert.strictEqual(directEditRes.status, 400);
    const directErr = await directEditRes.json();
    assert.strictEqual(directErr.requiresAddendum, true);

    // 4. Staff creates an addendum of type 'method_change' -> status is 'pending'
    const addendumRes = await fetch(`${baseUrl}/api/files/${file.id}/addenda`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({
        type: 'method_change',
        reason: 'طلب المالك الانتقال إلى فوترة شهرية ثابتة بدلاً من النسبة المئوية',
        newServiceSnapshot: {
          serviceName: 'متابعة ورشة شهرية معتمدة',
          pricingMethod: 'monthly',
          value: 30000,
          monthlyAmount: 30000,
          startDate: '2026-01-01',
        },
      }),
    });
    assert.strictEqual(addendumRes.status, 201);
    const addendum = await addendumRes.json();
    assert.strictEqual(addendum.status, 'pending');
    assert.strictEqual(addendum.type, 'method_change');

    // Before manager approval, file snapshot is still the original percentage
    const checkPendingRes = await fetch(`${baseUrl}/api/files/${file.id}`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    const checkPending = await checkPendingRes.json();
    assert.strictEqual(checkPending.file.serviceSnapshot.pricingMethod, 'percentage');

    // 5. Manager approves the addendum
    const approveRes = await fetch(`${baseUrl}/api/files/${file.id}/addenda/${addendum.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({ status: 'approved' }),
    });
    assert.strictEqual(approveRes.status, 200);

    // 6. Verify that after approval:
    // - file.serviceSnapshot is updated to monthly
    // - file.originalServiceSnapshot is PRESERVED as percentage!
    const checkApprovedRes = await fetch(`${baseUrl}/api/files/${file.id}`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    const checkApproved = await checkApprovedRes.json();
    assert.strictEqual(checkApproved.file.serviceSnapshot.pricingMethod, 'monthly');
    assert.strictEqual(checkApproved.file.serviceSnapshot.monthlyAmount, 30000);
    assert.ok(checkApproved.file.originalServiceSnapshot);
    assert.strictEqual(checkApproved.file.originalServiceSnapshot.pricingMethod, 'percentage');
    assert.strictEqual(checkApproved.file.originalServiceSnapshot.value, 15);
  });

  test('12. Issued situation remains an unchanged frozen snapshot even when months pass', async () => {
    // 1. Create a workshop file with monthly pricing (20,000 DZD/month) started on 2026-01-01
    const fileRes = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'مشروع متابعة شهرية مجمدة الكشوفات',
        kind: 'workshop',
        serviceType: 'workshop_execution',
        pricingMode: 'fixed',
        fixedFee: 100000,
        area_m2: 200,
        startDate: '2026-01-01',
        clientName: 'السيد كمال',
        clientPhone: '0555667788',
        propertyAddress: 'الدرارية',
        dueDate: '2026-12-31',
        serviceSnapshot: {
          serviceName: 'متابعة ورشة شهرية',
          pricingMethod: 'monthly',
          value: 20000,
          monthlyAmount: 20000,
          startDate: '2026-01-01',
        },
      }),
    });
    assert.strictEqual(fileRes.status, 201);
    const file = await fileRes.json();

    // 2. Issue situation 1 with a pre-recorded snapshot (issued after 1 month, e.g. 20,000 DZD)
    const dbData = db.get();
    const docId = `doc-sit-${Date.now()}`;
    dbData.documents.push({
      id: docId,
      fileId: file.id,
      title: 'كشف رقم 1 - شهر جانفي',
      docType: 'situation',
      fileName: 'situation_1.pdf',
      createdAt: '2026-01-15T10:00:00.000Z',
      isPublishedToClient: true,
      isDeliveredFile: false,
      uploadedBy: 'المسير',
      situationSnapshot: {
        method: 'monthly',
        displayString: '1 شهر × 20 000 دج',
        followUpFee: 20000,
        monthsCount: 1,
        monthlyAmount: 20000,
        calculationDate: '2026-01-15',
      },
    });
    db.save();

    // 3. Fetch situations
    const sitRes = await fetch(`${baseUrl}/api/files/${file.id}/situations`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(sitRes.status, 200);
    const sitData = await sitRes.json();
    assert.strictEqual(sitData.situations.length, 1);
    assert.strictEqual(sitData.situations[0].followUpFee, 20000);
    assert.strictEqual(sitData.situations[0].monthsCount, 1);
    assert.strictEqual(sitData.situations[0].displayString, '1 شهر × 20 000 دج');

    // 4. As time advances or today has more months, current followUpInfo reflects more months
    // but the issued situation[0] remains EXACTLY 20,000 and 1 month!
    assert.ok(sitData.followUpInfo.monthsCount >= 1);
    assert.strictEqual(sitData.situations[0].followUpFee, 20000);
    assert.strictEqual(sitData.situations[0].monthsCount, 1);
  });

  test('13. Workshop estimated budget snapshot (manual & per_m2) & preservation', async () => {
    // 1. Create file with per_m2 budget mode: 150.5 m² × 40,000 DZD/m² = 6,020,000 DZD
    const resPerM2 = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'ورشة تقدير بالمتر المربع',
        clientName: 'السيد مختار',
        clientPhone: '0550112233',
        propertyAddress: 'حي البساتين 14',
        area_m2: 150.5,
        kind: 'workshop',
        pricingMode: 'percentage',
        propertyArea: 150.5,
        serviceSnapshot: {
          serviceName: 'إشراف ومتابعة الورشة',
          pricingMethod: 'percentage',
          value: 15,
          percentageBasis: 'contract_value',
          startDate: '2026-01-01',
        },
        estimatedBudget: {
          mode: 'per_m2',
          builtArea: 150.5,
          costPerM2: 40000,
          result: 6020000,
        },
      }),
    });
    assert.strictEqual(resPerM2.status, 201);
    const filePerM2 = await resPerM2.json();
    assert.strictEqual(filePerM2.contractValue, 6020000);
    assert.strictEqual(filePerM2.estimatedBudget?.mode, 'per_m2');
    assert.strictEqual(filePerM2.estimatedBudget?.result, 6020000);

    // 2. Editing area_m2 does not mutate estimatedBudget snapshot
    const patchRes = await fetch(`${baseUrl}/api/files/${filePerM2.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        area_m2: 250,
        editReason: 'تعديل مساحة العقار الميدانية',
      }),
    });
    assert.strictEqual(patchRes.status, 200);
    const updated = await patchRes.json();
    assert.strictEqual(updated.area_m2, 250);
    assert.strictEqual(updated.estimatedBudget?.result, 6020000);
    assert.strictEqual(updated.contractValue, 6020000);
  });

  test('14. Estimated budget modification pre-acceptance vs post-acceptance addendum', async () => {
    // 1. Create file
    const fileRes = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'ورشة ميزانية تعديل',
        clientName: 'السيد مختار',
        clientPhone: '0550112233',
        propertyAddress: 'حي البساتين 14',
        area_m2: 150.5,
        kind: 'workshop',
        pricingMode: 'percentage',
        serviceSnapshot: {
          serviceName: 'إشراف ومتابعة الورشة',
          pricingMethod: 'percentage',
          value: 15,
          percentageBasis: 'actual_expenses',
          startDate: '2026-01-01',
        },
        estimatedBudget: {
          mode: 'manual',
          manualAmount: 5000000,
          result: 5000000,
        },
      }),
    });
    assert.strictEqual(fileRes.status, 201);
    const file = await fileRes.json();

    // 2. Pre-acceptance edit without editReason -> 400
    const failPre = await fetch(`${baseUrl}/api/files/${file.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        estimatedBudget: {
          mode: 'manual',
          manualAmount: 6000000,
          result: 6000000,
        },
      }),
    });
    assert.strictEqual(failPre.status, 400);

    // Pre-acceptance with editReason -> 200
    const okPre = await fetch(`${baseUrl}/api/files/${file.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        estimatedBudget: {
          mode: 'manual',
          manualAmount: 6000000,
          result: 6000000,
        },
        editReason: 'تعديل مساحات المشروع الأولية بالاتفاق مع المالك',
      }),
    });
    assert.strictEqual(okPre.status, 200);
    const updatedPre = await okPre.json();
    assert.strictEqual(updatedPre.contractValue, 6000000);

    // 3. Mark quote accepted
    const dbData = db.get();
    const liveFile = dbData.files.find((f: any) => f.id === file.id);
    if (liveFile) {
      liveFile.quoteStatus = 'accepted';
      liveFile.quoteAcceptedAt = '2026-02-01T10:00:00.000Z';
    }
    db.save();

    // Direct budget edit now blocked -> 400 requiresAddendum: true
    const postRes = await fetch(`${baseUrl}/api/files/${file.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        estimatedBudget: {
          mode: 'manual',
          manualAmount: 7000000,
          result: 7000000,
        },
      }),
    });
    assert.strictEqual(postRes.status, 400);
    const postBody = await postRes.json();
    assert.strictEqual(postBody.requiresAddendum, true);

    // 4. Create addendum of type 'budget_change'
    const addendumRes = await fetch(`${baseUrl}/api/files/${file.id}/addenda`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        type: 'budget_change',
        reason: 'توسيع الطابق الإضافي ومصادقة المالك',
        newEstimatedBudget: {
          mode: 'manual',
          manualAmount: 7500000,
          result: 7500000,
        },
      }),
    });
    assert.strictEqual(addendumRes.status, 201);
    const addendum = await addendumRes.json();
    assert.strictEqual(addendum.status, 'approved');

    // Verify file contractValue and estimatedBudget updated
    const fileAfterAddendumRes = await fetch(`${baseUrl}/api/files/${file.id}`, {
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    const fileAfterAddendum = await fileAfterAddendumRes.json();
    assert.strictEqual(fileAfterAddendum.file.contractValue, 7500000);
    assert.strictEqual(fileAfterAddendum.file.estimatedBudget?.result, 7500000);
  });

  test('15. Fund deposit fee deduction follows percentageBasis rule', async () => {
    // 1. File with basis 'owner_funds_received' and 15% rate
    const resA = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'ورشة نسبة من المستلم',
        clientName: 'السيد مختار',
        clientPhone: '0550112233',
        propertyAddress: 'حي البساتين 14',
        area_m2: 150.5,
        kind: 'workshop',
        pricingMode: 'percentage',
        serviceSnapshot: {
          serviceName: 'إشراف نسبة من المستلم',
          pricingMethod: 'percentage',
          value: 15,
          percentageBasis: 'owner_funds_received',
          startDate: '2026-01-01',
        },
      }),
    });
    assert.strictEqual(resA.status, 201);
    const fileA = await resA.json();

    // Deposit 1,000,000 DZD
    const depResA = await fetch(`${baseUrl}/api/files/${fileA.id}/fund/deposits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        amountMinor: 1000000,
        date: '2026-03-01',
        description: 'دفعة أولى من المالك',
      }),
    });
    assert.strictEqual(depResA.status, 201);
    const entryA = await depResA.json();
    assert.strictEqual(entryA.feePercent, 0);
    assert.strictEqual(entryA.feeMinor, 0);
    assert.strictEqual(entryA.executionMinor, 1000000);

    // 2. File with basis 'actual_expenses' (Default Decision: 0 deducted at deposit time)
    const resB = await fetch(`${baseUrl}/api/files`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        title: 'ورشة نسبة من المصاريف',
        clientName: 'السيد مختار',
        clientPhone: '0550112233',
        propertyAddress: 'حي البساتين 14',
        area_m2: 150.5,
        kind: 'workshop',
        pricingMode: 'percentage',
        serviceSnapshot: {
          serviceName: 'إشراف نسبة من المصاريف',
          pricingMethod: 'percentage',
          value: 15,
          percentageBasis: 'actual_expenses',
          startDate: '2026-01-01',
        },
      }),
    });
    assert.strictEqual(resB.status, 201);
    const fileB = await resB.json();

    // Deposit 1,000,000 DZD -> fee = 0, execution = 1,000,000
    const depResB = await fetch(`${baseUrl}/api/files/${fileB.id}/fund/deposits`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        amountMinor: 1000000,
        date: '2026-03-01',
        description: 'دفعة أولى من المالك',
      }),
    });
    assert.strictEqual(depResB.status, 201);
    const entryB = await depResB.json();
    assert.strictEqual(entryB.feePercent, 0);
    assert.strictEqual(entryB.feeMinor, 0);
    assert.strictEqual(entryB.executionMinor, 1000000);
  });

  test('16. Staff user update and safe deletion rules', async () => {
    // 1. Create a fresh test user
    const dbData = db.get();
    const testStaffId = `user-temp-${Date.now()}`;
    const testUsername = `tempuser_${Date.now()}`;
    dbData.users.push({
      id: testStaffId,
      username: testUsername,
      displayName: 'موظف تجريبي مؤقت',
      role: 'architect',
      phone: '0555112233',
      active: true,
      createdAt: new Date().toISOString(),
    } as any);
    db.save();

    // 2. Edit user via PATCH /api/users/:id
    const editRes = await fetch(`${baseUrl}/api/users/${testStaffId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        displayName: 'مهندس معدل',
        phone: '0770998877',
      }),
    });
    assert.strictEqual(editRes.status, 200);
    const editedUser = await editRes.json();
    assert.strictEqual(editedUser.displayName, 'مهندس معدل');
    assert.strictEqual(editedUser.phone, '0770998877');

    // Duplicate username is rejected
    const dupRes = await fetch(`${baseUrl}/api/users/${testStaffId}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${managerToken}`,
      },
      body: JSON.stringify({
        username: 'manager_catalog_test', // existing manager username
      }),
    });
    assert.strictEqual(dupRes.status, 400);

    // 3. User with no history can be deleted permanently
    const delRes = await fetch(`${baseUrl}/api/users/${testStaffId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(delRes.status, 200);
    const delBody = await delRes.json();
    assert.strictEqual(delBody.success, true);

    // 4. User with history cannot be deleted
    // Use an existing user that has tasks/files or add an auditLog/task
    const staffWithHistoryId = `user-hist-${Date.now()}`;
    dbData.users.push({
      id: staffWithHistoryId,
      username: `history_user_${Date.now()}`,
      displayName: 'مهندس صاحب سجلات',
      role: 'architect',
      active: true,
      createdAt: new Date().toISOString(),
    } as any);
    // Add a task assigned to this user
    dbData.tasks.push({
      id: `task-test-${Date.now()}`,
      fileId: 'file-any',
      title: 'مهمة فحص',
      assignedTo: staffWithHistoryId,
      status: 'pending',
      priority: 'normal',
      createdAt: new Date().toISOString(),
    } as any);
    db.save();

    const delHistoryRes = await fetch(`${baseUrl}/api/users/${staffWithHistoryId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${managerToken}` },
    });
    assert.strictEqual(delHistoryRes.status, 400);
    const delHistoryBody = await delHistoryRes.json();
    assert.strictEqual(delHistoryBody.hasHistory, true);
  });
});

