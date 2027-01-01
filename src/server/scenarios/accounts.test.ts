import '../test_env.ts'; // must stay first: isolates the database
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.ts';
import { inviteRateLimiter, loginRateLimiter, requestAccessRateLimiter } from '../auth.ts';
import { setupScenarioServer, api, ok, office, pay, deposit, expense, stored, userId, PASSWORD, D, dayOffset } from './harness.ts';

setupScenarioServer();
beforeEach(() => {
  inviteRateLimiter.resetAll();
  loginRateLimiter.resetAll();
  requestAccessRateLimiter.resetAll();
});

const login = (username: string, password = PASSWORD, extra = {}) => api('POST', '/api/auth/login', { username, password, ...extra }, '');
let n = 0;
const newStaff = async (role = 'viewer') => {
  const username = `staff${++n}`;
  return ok('POST', '/api/users', { username, displayName: `موظف ${n}`, role, password: PASSWORD });
};

describe('M. الحسابات: إنشاء، دعوة، طلب، استرجاع، تعطيل، حذف', () => {
  test('M-01 حساب جديد يدخل، واسم المستخدم لا يتأثر بحالة الأحرف ولا بالمسافات', async () => {
    const u = await newStaff('finance');
    const r = await login(`  ${u.username.toUpperCase()} `);
    assert.equal(r.status, 200);
    assert.equal(r.body.user.role, 'finance');
    assert.equal((await api('POST', '/api/users', { username: u.username.toUpperCase(), displayName: 'آخر', role: 'viewer', password: PASSWORD })).status, 400);
    assert.equal((await ok('GET', '/api/auth/me', undefined, r.body.token)).id, u.id);
  });

  test('M-02 اسم مستخدم أو اسم كامل من مسافات فقط مرفوض في كل طرق الإنشاء', async () => {
    const bad = { username: '   ', displayName: 'اسم', fullName: 'اسم', role: 'viewer', password: PASSWORD };
    assert.equal((await api('POST', '/api/users', bad)).status, 400, 'direct');
    assert.equal((await api('POST', '/api/users', { ...bad, username: 'okname', displayName: '  ' })).status, 400, 'direct name');
    const { rawToken } = await ok('POST', '/api/invitations', { role: 'viewer' });
    assert.equal((await api('POST', `/api/auth/invite/${rawToken}/accept`, bad, '')).status, 400, 'invitation');
    assert.equal((await api('POST', `/api/auth/invite/${rawToken}/accept`, { ...bad, username: 'okname', fullName: '  ' }, '')).status, 400, 'invitation name');
    db.get().accessRequests.push({ id: 'rq-space', fullName: 'طالب', phone: '055', requestedRole: 'viewer', status: 'pending', createdAt: D } as any);
    assert.equal((await api('POST', '/api/access-requests/rq-space/approve', { assignedRole: 'viewer', username: '  ', password: PASSWORD })).status, 400, 'request');
    assert.ok(!db.get().users.some((u) => !u.username.trim() || !u.displayName.trim()));
  });

  test('M-03 الدعوة: تُقرأ ثم تُقبل مرة واحدة بالرتبة المحددة فيها لا بما يرسله المدعو', async () => {
    const { rawToken, invitation } = await ok('POST', '/api/invitations', { role: 'architect', note: 'مهندس جديد' });
    assert.equal((await ok('GET', `/api/auth/invite/${rawToken}`, undefined, '')).role, 'architect');
    const body = { fullName: 'مدعو', username: 'invited1', password: PASSWORD, role: 'manager' };
    const r = await ok('POST', `/api/auth/invite/${rawToken}/accept`, body, '');
    assert.equal(r.user.role, 'architect');
    assert.equal((await api('GET', '/api/files', undefined, r.token)).status, 200, 'the new session works');
    assert.equal((await api('POST', `/api/auth/invite/${rawToken}/accept`, { ...body, username: 'invited2' }, '')).status, 404);
    assert.equal((await ok('GET', '/api/invitations')).find((i: any) => i.id === invitation.id).isUsed, true);
  });

  test('M-04 دعوة ملغاة أو منتهية أو لمسير بلا تأكيد لا تنشئ حسابًا', async () => {
    assert.equal((await api('POST', '/api/invitations', { role: 'manager' })).status, 400);
    const a = await ok('POST', '/api/invitations', { role: 'viewer' });
    await ok('POST', `/api/invitations/${a.invitation.id}/revoke`, {});
    const b = await ok('POST', '/api/invitations', { role: 'viewer', expiresInDays: 1 });
    db.get().invitations.find((i) => i.id === b.invitation.id)!.expiresAt = new Date(Date.now() - 1000).toISOString();
    for (const { rawToken } of [a, b]) {
      assert.equal((await api('GET', `/api/auth/invite/${rawToken}`, undefined, '')).status, 404);
      assert.equal((await api('POST', `/api/auth/invite/${rawToken}/accept`, { fullName: 'x', username: 'nope1', password: PASSWORD }, '')).status, 404);
    }
    assert.ok(!db.get().users.some((u) => u.username === 'nope1'));
  });

  test('M-05 طلب الحساب: مغلق افتراضيًا، ولا يُطلب به مسير، ويُعالج مرة واحدة', async () => {
    const body = { fullName: 'طالب عمل', phone: '0555111222', requestedRole: 'architect' };
    db.get().settings.allowAccountRequests = false;
    assert.equal((await api('POST', '/api/auth/request-access', body, '')).status, 403);
    db.get().settings.allowAccountRequests = true;
    assert.equal((await api('POST', '/api/auth/request-access', { ...body, requestedRole: 'manager' }, '')).status, 400);
    assert.equal((await api('POST', '/api/auth/request-access', { ...body, requestedRole: 'client' }, '')).status, 400);
    await ok('POST', '/api/auth/request-access', body, '');
    const request = (await ok('GET', '/api/access-requests')).find((r: any) => r.fullName === 'طالب عمل');
    assert.equal(request.status, 'pending');
    await ok('POST', `/api/access-requests/${request.id}/approve`, { assignedRole: 'viewer', username: 'Talib', password: PASSWORD });
    assert.equal((await login('talib')).body.user.role, 'viewer', 'the manager decides the role');
    assert.equal((await api('POST', `/api/access-requests/${request.id}/approve`, { assignedRole: 'viewer', username: 'talib2', password: PASSWORD })).status, 400);
    assert.equal((await api('POST', `/api/access-requests/${request.id}/reject`, {})).status, 400);
    await ok('POST', '/api/auth/request-access', { ...body, fullName: 'مرفوض' }, '');
    const other = (await ok('GET', '/api/access-requests')).find((r: any) => r.fullName === 'مرفوض');
    await ok('POST', `/api/access-requests/${other.id}/reject`, {});
    assert.ok(!db.get().users.some((u) => u.displayName === 'مرفوض'));
  });

  test('M-06 تعطيل حساب يقطع جلسته فورًا ويمنع دخوله، وإعادة التفعيل تعيده', async () => {
    const u = await newStaff('finance');
    const { token } = (await login(u.username)).body;
    await ok('PATCH', `/api/users/${u.id}/status`, { isDisabled: true });
    assert.equal((await api('GET', '/api/files', undefined, token)).status, 401);
    assert.equal((await login(u.username)).status, 403);
    assert.ok(!(await ok('GET', '/api/users/assignable')).some((x: any) => x.id === u.id));
    await ok('PATCH', `/api/users/${u.id}/status`, { isDisabled: false });
    assert.equal((await login(u.username)).status, 200);
    assert.equal((await api('GET', '/api/files', undefined, token)).status, 401, 'the old session stays dead');
  });

  test('M-07 قيمة التعطيل يجب أن تكون نعم أو لا: طلب ناقص لا يغيّر الحساب ولا رابط الزبون', async () => {
    const u = await newStaff();
    for (const body of [{}, { isDisabled: 'false' }, { isDisabled: null }]) {
      assert.equal((await api('PATCH', `/api/users/${u.id}/status`, body)).status, 400, JSON.stringify(body));
    }
    const f = await office();
    for (const body of [{}, { allowPortalLink: 'true' }]) {
      assert.equal((await api('PATCH', `/api/clients/${f.clientId}/portal-access`, body)).status, 400, JSON.stringify(body));
    }
  });

  test('M-08 المسير لا يقفل المكتب: لا يعطّل نفسه ولا يحذفها ولا يتخلى عن رتبة المسير الوحيد', async () => {
    const me = userId('manager');
    assert.equal((await api('PATCH', `/api/users/${me}/status`, { isDisabled: true })).status, 400);
    assert.equal((await api('DELETE', `/api/users/${me}`)).status, 400);
    assert.equal((await api('PATCH', `/api/users/${me}/role`, { role: 'viewer' })).status, 400);
    const second = await newStaff('manager');
    await ok('PATCH', `/api/users/${second.id}/status`, { isDisabled: true });
    assert.equal((await api('PATCH', `/api/users/${me}/role`, { role: 'viewer' })).status, 400, 'a disabled manager does not count');
    await ok('DELETE', `/api/users/${second.id}`);
  });

  test('M-09 تغيير الرتبة يسري على الجلسة المفتوحة', async () => {
    const u = await newStaff('viewer');
    const { token } = (await login(u.username)).body;
    assert.equal((await api('GET', '/api/treasury/overview', undefined, token)).status, 403);
    await ok('PATCH', `/api/users/${u.id}/role`, { role: 'finance' });
    assert.equal((await api('GET', '/api/treasury/overview', undefined, token)).status, 200);
    await ok('PATCH', `/api/users/${u.id}/role`, { role: 'viewer' });
    assert.equal((await api('GET', '/api/treasury/overview', undefined, token)).status, 403);
  });

  test('M-10 رابط إعادة كلمة المرور: مرة واحدة، ويُلغي الجلسات، ويسقط إذا غُيّرت كلمة المرور بطريقة أخرى', async () => {
    const u = await newStaff();
    const { token } = (await login(u.username)).body;
    const first = (await ok('POST', `/api/users/${u.id}/generate-reset-link`, {})).rawToken;
    assert.equal((await ok('GET', `/api/auth/reset-password/${first}`, undefined, '')).username, u.username);
    await ok('POST', `/api/auth/reset-password/${first}`, { newPassword: 'NewPass2026!' }, '');
    assert.equal((await api('GET', '/api/files', undefined, token)).status, 401);
    assert.equal((await login(u.username)).status, 401);
    assert.equal((await login(u.username, 'NewPass2026!')).status, 200);
    assert.equal((await api('POST', `/api/auth/reset-password/${first}`, { newPassword: 'Again2026!' }, '')).status, 404);

    const second = (await ok('POST', `/api/users/${u.id}/generate-reset-link`, {})).rawToken;
    await ok('POST', `/api/users/${u.id}/reset-password`, { newPassword: 'ByManager2026!' });
    assert.equal((await api('POST', `/api/auth/reset-password/${second}`, { newPassword: 'Stale2026!' }, '')).status, 404, 'after a reset by the manager');

    const third = (await ok('POST', `/api/users/${u.id}/generate-reset-link`, {})).rawToken;
    const session = (await login(u.username, 'ByManager2026!')).body.token;
    await ok('POST', '/api/auth/change-password', { currentPassword: 'ByManager2026!', newPassword: 'Mine2026!!' }, session);
    assert.equal((await api('POST', `/api/auth/reset-password/${third}`, { newPassword: 'Stale2026!' }, '')).status, 404, 'after the user changed it');
    assert.equal((await login(u.username, 'Mine2026!!')).status, 200);
  });

  test('M-11 تغيير كلمة المرور يُبقي هذه الجلسة ويقطع الأخرى، والحالية شرط', async () => {
    const u = await newStaff();
    const [a, b] = [(await login(u.username)).body.token, (await login(u.username)).body.token];
    assert.equal((await api('POST', '/api/auth/change-password', { currentPassword: 'خطأ', newPassword: 'Other2026!' }, a)).status, 400);
    await ok('POST', '/api/auth/change-password', { currentPassword: PASSWORD, newPassword: 'Other2026!' }, a);
    assert.equal((await api('GET', '/api/auth/me', undefined, a)).status, 200);
    assert.equal((await api('GET', '/api/auth/me', undefined, b)).status, 401);
  });

  test('M-12 من له أثر في السجلات لا يُحذف نهائيًا، ولو غُيّر اسمه', async () => {
    const u = await newStaff('finance');
    const { token } = (await login(u.username)).body;
    const f = await office({ projectFundEnabled: true });
    await ok('POST', `/api/files/${f.id}/fund/deposits`, { amount: 10_000, date: D, description: 'إيداع' }, token);
    assert.equal((await api('DELETE', `/api/users/${u.id}`)).body.hasHistory, true);
    await ok('PATCH', `/api/users/${u.id}`, { displayName: 'اسم جديد', username: `${u.username}x` });
    const r = await api('DELETE', `/api/users/${u.id}`);
    assert.equal(r.status, 400, 'renaming must not hide the history');
    const clean = await newStaff();
    await ok('DELETE', `/api/users/${clean.id}`);
    assert.equal((await login(clean.username)).status, 401);
  });

  test('M-13 خمس محاولات خاطئة توقف الحساب من هذا العنوان، والكلمة الصحيحة لا تمر أثناء التوقيف', async () => {
    const u = await newStaff();
    for (let i = 0; i < 5; i++) assert.equal((await login(u.username, 'wrong')).status, 401);
    const r = await login(u.username);
    assert.equal(r.status, 429);
    assert.ok(r.body.retryAfterMinutes > 0);
  });

  test('M-14 تكلفة الموظف: تُحفظ، ولا يراها غير المسير، والقيم السالبة مرفوضة دون حفظ جزئي', async () => {
    const u = await newStaff('architect');
    await ok('PATCH', `/api/users/${u.id}/cost-profile`, { monthlyCostDzd: 80_000, standardMonthlyHours: 160, targetWeeklyTasks: 5 });
    assert.equal((await api('PATCH', `/api/users/${u.id}/cost-profile`, { monthlyCostDzd: 90_000, standardMonthlyHours: 0 })).status, 400);
    const seen = (await ok('GET', '/api/users')).find((x: any) => x.id === u.id);
    assert.deepEqual([seen.monthlyCostDzd, seen.standardMonthlyHours, seen.targetWeeklyTasks], [80_000, 160, 5]);
    const { token } = (await login(u.username)).body;
    assert.ok(!JSON.stringify(await ok('GET', '/api/auth/me', undefined, token)).includes('monthlyCost'));
    assert.ok(!JSON.stringify(await ok('GET', '/api/users/assignable', undefined, token)).includes('monthlyCost'));
  });

  test('M-15 إنهاء الجلسات والخروج يعملان فورًا', async () => {
    const u = await newStaff();
    const a = (await login(u.username)).body.token;
    await ok('POST', `/api/users/${u.id}/remove-sessions`, {});
    assert.equal((await api('GET', '/api/auth/me', undefined, a)).status, 401);
    const b = (await login(u.username, PASSWORD, { rememberMe: true })).body.token;
    await ok('POST', '/api/auth/logout', {}, b);
    assert.equal((await api('GET', '/api/auth/me', undefined, b)).status, 401);
  });
});

const PDF = { fileName: 's.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('%PDF-1.4\n%%EOF\n').toString('base64') };

/** A client with both ways in: the private link and a real account. */
async function clientOf(f: any) {
  const link = (await ok('POST', `/api/clients/${f.clientId}/generate-token`, {})).token;
  const { rawToken } = await ok('POST', `/api/clients/${f.clientId}/invite-account`, {});
  const username = `client${++n}`;
  const { token } = await ok('POST', `/api/auth/invite/${rawToken}/accept`, { fullName: 'الزبون', username, password: PASSWORD }, '');
  return { link, token, username };
}

describe('N. الزبون: الرابط الخاص والحساب', () => {
  test('N-01 دورة حساب الزبون: دعوة واحدة صالحة، حساب واحد، تعطيل وإعادة كلمة المرور', async () => {
    const f = await office();
    const first = await ok('POST', `/api/clients/${f.clientId}/invite-account`, {});
    const second = await ok('POST', `/api/clients/${f.clientId}/invite-account`, {});
    assert.equal((await api('GET', `/api/auth/invite/${first.rawToken}`, undefined, '')).status, 404, 'the new invitation replaces the old one');
    assert.equal((await ok('GET', `/api/clients/${f.clientId}/account-status`)).status, 'invited');
    const r = await ok('POST', `/api/auth/invite/${second.rawToken}/accept`, { fullName: 'ز', username: 'zaboun1', password: PASSWORD }, '');
    assert.equal(r.user.role, 'client');
    assert.equal((await ok('GET', `/api/clients/${f.clientId}/account-status`)).status, 'active');
    assert.equal((await api('POST', `/api/clients/${f.clientId}/invite-account`, {})).status, 400);

    await ok('PATCH', `/api/clients/${f.clientId}/account-status`, { isDisabled: true });
    assert.equal((await api('GET', '/api/me/overview', undefined, r.token)).status, 401);
    await ok('PATCH', `/api/clients/${f.clientId}/account-status`, { isDisabled: false });
    const reset = await ok('POST', `/api/clients/${f.clientId}/reset-password`, {});
    await ok('POST', `/api/auth/reset-password/${reset.rawToken}`, { newPassword: 'Zaboun2026!' }, '');
    const back = (await login('zaboun1', 'Zaboun2026!')).body.token;
    assert.equal((await ok('GET', '/api/me/profile', undefined, back)).client.id, f.clientId);
  });

  test('N-02 الرابط: يتوقف بالإلغاء والمنع والانتهاء والتجديد، برسالة واحدة', async () => {
    const f = await office();
    const { link } = await clientOf(f);
    const open = (l: string) => api('GET', `/api/portal/${l}`, undefined, '');
    assert.equal((await open(link)).status, 200);
    const client = () => db.get().clients.find((c) => c.id === f.clientId)!;
    const errors: string[] = [];
    await ok('PATCH', `/api/clients/${f.clientId}/portal-access`, { allowPortalLink: false });
    errors.push((await open(link)).body.error);
    await ok('PATCH', `/api/clients/${f.clientId}/portal-access`, { allowPortalLink: true });
    client().tokenExpiresAt = new Date(Date.now() - 1000).toISOString();
    errors.push((await open(link)).body.error);
    const renewed = (await ok('POST', `/api/clients/${f.clientId}/generate-token`, {})).token;
    errors.push((await open(link)).body.error);
    assert.equal((await open(renewed)).status, 200);
    await ok('POST', `/api/clients/${f.clientId}/revoke-token`, {});
    errors.push((await open(renewed)).body.error, (await open('unknown-token-value')).body.error);
    assert.equal(new Set(errors).size, 1);
    assert.ok(errors[0]);
  });

  test('N-03 الموافقة والملاحظة من الطريقين تصلان إلى الطاقم بالتسلسل نفسه', async () => {
    const f = await office();
    const { link, token } = await clientOf(f);
    const t = await ok('POST', `/api/files/${f.id}/tasks`, { title: 'اعتماد الواجهة', publishedToClient: true });
    await ok('POST', `/api/portal/${link}/tasks/${t.id}/action`, { action: 'comment', comment: 'غيّر اللون' }, '');
    await ok('POST', `/api/me/tasks/${t.id}/comment`, { comment: 'والنافذة' }, token);
    await ok('POST', `/api/me/tasks/${t.id}/approve`, {}, token);
    const seen = db.get().tasks.find((x) => x.id === t.id)! as any;
    assert.equal(seen.clientAction, 'approved');
    assert.deepEqual(seen.clientActionHistory.map((h: any) => h.action), ['commented', 'commented', 'approved']);
    assert.equal(seen.clientActionHistory[0].comment, 'غيّر اللون');
    for (const body of [{ action: 'comment' }, { action: 'comment', comment: '  ' }, { action: 'delete' }, { action: 'comment', comment: 'x'.repeat(1001) }]) {
      assert.equal((await api('POST', `/api/portal/${link}/tasks/${t.id}/action`, body, '')).status, 400, JSON.stringify(body).slice(0, 60));
    }
    assert.equal(seen.clientActionHistory.length, 3);
  });

  test('N-04 زبون لا يصل إلى مهمة أو وثيقة أو ملف لزبون آخر، ولا إلى غير المنشور', async () => {
    const mine = await office();
    const other = await office();
    const { link, token } = await clientOf(mine);
    const make = async (f: any, publish: boolean) => ({
      task: (await ok('POST', `/api/files/${f.id}/tasks`, { title: 'م', publishedToClient: publish })).id,
      doc: (await ok('POST', `/api/files/${f.id}/documents`, { title: 'و', docType: 'plans', isPublishedToClient: publish, ...PDF })).id,
    });
    const visible = await make(mine, true);
    assert.equal((await api('GET', `/api/me/documents/${visible.doc}/content`, undefined, token)).status, 200);
    assert.equal((await api('GET', `/api/portal/${link}/documents/${visible.doc}/content`, undefined, '')).status, 200);
    for (const x of [await make(mine, false), await make(other, true)]) {
      assert.equal((await api('GET', `/api/me/documents/${x.doc}/content`, undefined, token)).status, 404);
      assert.equal((await api('GET', `/api/portal/${link}/documents/${x.doc}/content`, undefined, '')).status, 404);
      assert.equal((await api('POST', `/api/me/tasks/${x.task}/approve`, {}, token)).status, 404);
      assert.equal((await api('POST', `/api/me/tasks/${x.task}/comment`, { comment: 'x' }, token)).status, 404);
      assert.equal((await api('POST', `/api/portal/${link}/tasks/${x.task}/action`, { action: 'approve' }, '')).status, 404);
    }
    assert.equal((await api('GET', `/api/me/files/${other.id}`, undefined, token)).status, 404);
  });

  test('N-05 ملف متنازع عليه أو ملغى: الزبون يقرأ ولا يوافق', async () => {
    const f = await office();
    const { link, token } = await clientOf(f);
    const t = await ok('POST', `/api/files/${f.id}/tasks`, { title: 'م', publishedToClient: true });
    stored(f.id).status = 'disputed';
    assert.equal((await api('POST', `/api/me/tasks/${t.id}/approve`, {}, token)).status, 403);
    assert.equal((await api('POST', `/api/me/tasks/${t.id}/comment`, { comment: 'x' }, token)).status, 403);
    assert.equal((await api('POST', `/api/portal/${link}/tasks/${t.id}/action`, { action: 'approve' }, '')).status, 403);
    assert.equal((await api('GET', `/api/me/files/${f.id}`, undefined, token)).status, 200);
  });

  test('N-06 الرابط والحساب يعرضان المبالغ نفسها التي يراها المكتب، في كل حالة', async () => {
    const f = await office({ projectFundEnabled: true });
    const { link, token } = await clientOf(f);
    const check = async (label: string) => {
      const staff = (await ok('GET', `/api/files/${f.id}/finance`)).balance;
      const me = (await ok('GET', `/api/me/files/${f.id}`, undefined, token)).financial;
      const portal = (await ok('GET', `/api/portal/${link}`, undefined, '')).files.find((x: any) => x.id === f.id).financialSummary;
      assert.deepEqual([me.agreedFee, me.paid, me.remaining], [portal.agreedFee, portal.totalPaid, portal.remainingBalance], label);
      assert.deepEqual([me.agreedFee, me.paid, me.remaining], [staff.agreedFee, staff.totalPaid, staff.remainingBalance], `${label}: office`);
      assert.equal(me.payments.reduce((s: number, p: any) => s + p.amountMinor, 0), me.paid, `${label}: the list adds up`);
    };
    await check('عرض سعر');
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await pay(f.id, 40_000);
    await check('دفعة');
    const wrong = (await pay(f.id, 7_000)).body.transaction;
    await check('دفعة ثانية');
    await ok('POST', '/api/transactions/reverse', { originalTransactionId: wrong.id, reversalReason: 'خطأ' });
    await check('بعد الإلغاء');
    await ok('PATCH', `/api/files/${f.id}/payment-schedule`, { paymentDueDate: dayOffset(-2) });
    const late = await ok('GET', `/api/me/files/${f.id}`, undefined, token);
    assert.equal(late.financial.paymentDueStatus, 'overdue');
    await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: 60_000, settlementKind: 'commercial_waiver', note: 'خصم' });
    await check('بعد الشطب');
  });

  test('N-07 لا ملاحظات داخلية ولا أسماء حرفيين ولا ديون موردين في أي مسار للزبون', async () => {
    const f = await office({ projectFundEnabled: true });
    const { link, token } = await clientOf(f);
    db.get().clients.find((c) => c.id === f.clientId)!.notes = 'SECRET-note';
    await ok('PATCH', `/api/files/${f.id}`, { portalShowWorkshopReport: true });
    await deposit(f.id, 500_000);
    await expense(f.id, 100_000, { workerId: 'sc-worker-a', isCreditPurchase: true, agreedTotalAmount: 300_000, description: 'حديد' });
    await ok('POST', `/api/files/${f.id}/tasks`, { title: 'SECRET-task', publishedToClient: false });
    await ok('POST', `/api/files/${f.id}/office-costs`, { category: 'other', title: 'SECRET-cost', amount: 5_000 });
    const all = JSON.stringify([
      await ok('GET', `/api/portal/${link}`, undefined, ''),
      await ok('GET', `/api/me/files/${f.id}`, undefined, token),
      await ok('GET', '/api/me/overview', undefined, token),
      await ok('GET', '/api/me/profile', undefined, token),
    ]);
    for (const secret of ['SECRET', 'مورد أ', 'sc-worker', '300000', 'referrerTag', 'createdBy', 'ownerName']) {
      assert.ok(!all.includes(secret), `${secret} reaches the client`);
    }
  });
});
