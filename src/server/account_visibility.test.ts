import { cleanupTestEnv } from './test_env.ts';

import test, { describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { app } from '../../server.ts';
import { db } from './db.ts';
import { hashPassword } from './auth.ts';
import {
  isOfficeAccountEnabled,
  isProjectFundEnabled,
  isDualTrackFile,
} from '../utils/rules.ts';
import type { UserRole } from '../types/index.ts';

let server: http.Server;
let baseUrl = '';

function offsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().split('T')[0];
}

async function apiReq(
  path: string,
  options: { method?: string; token?: string; body?: unknown } = {}
) {
  const headers: Record<string, string> = {};
  if (options.token) headers['Authorization'] = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  return fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function seedAccountVisibilityData() {
  db.clearAllData();
  const data = db.get();
  const pwdHash = hashPassword('StrongPass2026!');

  const users: Array<{
    id: string;
    username: string;
    role: UserRole;
    displayName: string;
  }> = [
    { id: 'u-mgr', username: 'mgr_vis', role: 'manager', displayName: 'مسير المكتب' },
    { id: 'u-fin', username: 'fin_vis', role: 'finance', displayName: 'المسؤول المالي' },
    { id: 'u-arch', username: 'arch_vis', role: 'architect', displayName: 'مهندس معماري' },
    { id: 'u-view', username: 'view_vis', role: 'viewer', displayName: 'ملاحظ' },
  ];

  for (const u of users) {
    data.users.push({
      id: u.id,
      username: u.username,
      displayName: u.displayName,
      role: u.role,
      passwordHash: pwdHash,
      createdAt: '2026-01-01T00:00:00Z',
    });
  }

  data.clients.push({
    id: 'cli-vis',
    name: 'زبون التناظر المالي',
    phone: '0550112244',
    status: 'client',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  });

  data.properties.push({
    id: 'prop-vis',
    clientId: 'cli-vis',
    address: 'الأبيار، الجزائر',
    wilaya: 'الجزائر العاصمة',
    area_m2: 220,
    createdAt: '2026-01-01T00:00:00Z',
  });

  // Legacy workshop file without explicit officeAccountEnabled field
  data.files.push({
    id: 'fil-legacy-workshop',
    code: 'WRK-2026-099',
    clientId: 'cli-vis',
    propertyId: 'prop-vis',
    title: 'ورشة قديمة بإشعار مستحق',
    kind: 'workshop',
    serviceType: 'follow_up',
    study_source: 'external',
    pricingMode: 'percentage',
    area_m2: 220,
    fee_total: 100000,
    quoteStatus: 'accepted',
    status: 'in_progress',
    fundEnabled: true,
    projectFundEnabled: true,
    paymentDueDate: offsetIsoDate(1),
    permitTracking: { status: 'not_deposited' },
    qualityChecklist: [],
    createdAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-02T00:00:00Z',
  });

  db.save();
}

async function login(username: string): Promise<string> {
  const res = await apiReq('/api/auth/login', {
    method: 'POST',
    body: { username, password: 'StrongPass2026!' },
  });
  assert.equal(res.status, 200);
  const body = (await res.json()) as { token: string };
  return body.token;
}

describe('Symmetric Office Account & Workshop Fund Visibility Tests', () => {
  let mgrToken = '';
  let finToken = '';
  let archToken = '';
  let viewToken = '';

  before(async () => {
    seedAccountVisibilityData();
    await new Promise<void>((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          baseUrl = `http://127.0.0.1:${addr.port}`;
        }
        resolve();
      });
    });
    mgrToken = await login('mgr_vis');
    finToken = await login('fin_vis');
    archToken = await login('arch_vis');
    viewToken = await login('view_vis');
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    cleanupTestEnv();
  });

  test('1. Helper backward-compatibility & dual-track calculation', () => {
    assert.equal(isOfficeAccountEnabled({ kind: 'office' }), true);
    assert.equal(isOfficeAccountEnabled({ kind: 'workshop' }), false);
    assert.equal(isOfficeAccountEnabled({ kind: 'workshop', officeAccountEnabled: true }), true);
    assert.equal(isOfficeAccountEnabled({ kind: 'office', officeAccountEnabled: false }), false);

    assert.equal(
      isDualTrackFile({ kind: 'office', projectFundEnabled: true }),
      true
    );
    assert.equal(
      isDualTrackFile({ kind: 'office', projectFundEnabled: false }),
      false
    );
    assert.equal(
      isDualTrackFile({ kind: 'workshop', projectFundEnabled: true }),
      false
    );
    assert.equal(
      isDualTrackFile({ kind: 'workshop', officeAccountEnabled: true, projectFundEnabled: true }),
      true
    );
  });

  test('2. New Study file defaults (officeAccountEnabled: true, projectFundEnabled: false) & New Workshop file defaults (projectFundEnabled: true, officeAccountEnabled: false)', async () => {
    const studyRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId: 'cli-vis',
        propertyId: 'prop-vis',
        kind: 'office',
        serviceType: 'building_permit',
        pricingMode: 'per_m2',
        area_m2: 200,
        price_per_m2: 1200,
        title: 'ملف دراسة جديد',
      },
    });
    assert.equal(studyRes.status, 201);
    const studyFile = (await studyRes.json()) as any;
    assert.equal(studyFile.officeAccountEnabled, true);
    assert.equal(studyFile.projectFundEnabled, false);
    assert.equal(studyFile.fundEnabled, false);
    assert.equal(isDualTrackFile(studyFile), false);

    const workshopRes = await apiReq('/api/files', {
      method: 'POST',
      token: mgrToken,
      body: {
        clientId: 'cli-vis',
        propertyId: 'prop-vis',
        kind: 'workshop',
        serviceType: 'follow_up',
        pricingMode: 'percentage',
        area_m2: 200,
        title: 'ملف ورشة جديد',
      },
    });
    assert.equal(workshopRes.status, 201);
    const workshopFile = (await workshopRes.json()) as any;
    assert.equal(workshopFile.projectFundEnabled, true);
    assert.equal(workshopFile.fundEnabled, true);
    assert.equal(workshopFile.officeAccountEnabled, false);
    assert.equal(isDualTrackFile(workshopFile), false);

    // Enabling officeAccountEnabled requires manager (403 for finance/architect/viewer)
    for (const deniedToken of [finToken, archToken, viewToken]) {
      const forbiddenRes = await apiReq(`/api/files/${workshopFile.id}`, {
        method: 'PATCH',
        token: deniedToken,
        body: { officeAccountEnabled: true },
      });
      assert.equal(forbiddenRes.status, 403);
    }

    // Attempting to turn off the ONLY active track (projectFundEnabled: false while officeAccountEnabled is false) returns 400
    const singleTrackGuard = await apiReq(`/api/files/${workshopFile.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: { projectFundEnabled: false },
    });
    assert.equal(singleTrackGuard.status, 400);

    // Manager activates officeAccountEnabled on workshop file with fixed study fee baseline
    const activateRes = await apiReq(`/api/files/${workshopFile.id}`, {
      method: 'PATCH',
      token: mgrToken,
      body: {
        officeAccountEnabled: true,
        officeFeeSetup: {
          pricingMode: 'fixed',
          fixedFee: 180000,
        },
      },
    });
    assert.equal(activateRes.status, 200);
    const updatedWorkshop = (await activateRes.json()) as any;
    assert.equal(updatedWorkshop.officeAccountEnabled, true);
    assert.equal(updatedWorkshop.projectFundEnabled, true);
    assert.equal(updatedWorkshop.fee_total, 180000);
    assert.equal(isDualTrackFile(updatedWorkshop), true);
  });

  test('3. Dashboard paymentDueAlerts skips files with isOfficeAccountEnabled === false', async () => {
    const dashBefore = await apiReq('/api/dashboard/overview', { token: mgrToken });
    assert.equal(dashBefore.status, 200);
    const dashJsonBefore = (await dashBefore.json()) as any;
    assert.equal(
      dashJsonBefore.paymentDueAlerts.some((a: any) => a.fileId === 'fil-legacy-workshop'),
      false
    );

    // Enable officeAccountEnabled on legacy workshop file -> due alert appears
    const enableRes = await apiReq('/api/files/fil-legacy-workshop', {
      method: 'PATCH',
      token: mgrToken,
      body: { officeAccountEnabled: true },
    });
    assert.equal(enableRes.status, 200);

    const dashAfter = await apiReq('/api/dashboard/overview', { token: mgrToken });
    const dashJsonAfter = (await dashAfter.json()) as any;
    assert.equal(
      dashJsonAfter.paymentDueAlerts.some((a: any) => a.fileId === 'fil-legacy-workshop'),
      true
    );
  });
});
