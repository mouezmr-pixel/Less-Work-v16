import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { Browser } from 'playwright';
import { startServer, launchBrowser, apiLogin, signedInContext, plainContext, type E2EServer } from './helpers.ts';

let server: E2EServer;
let browser: Browser;
let fileId = '';
let manager: { token: string; user: unknown };

const api = async (path: string, token: string) =>
  (await fetch(`${server.baseUrl}${path}`, { headers: { Authorization: `Bearer ${token}` } })).json();

before(async () => {
  server = await startServer(3931);
  browser = await launchBrowser();
  manager = await apiLogin(server.baseUrl, 'manager', server.passwords.manager);
  const files = (await api('/api/files', manager.token)) as Array<{ id: string; code: string }>;
  fileId = files.find((f) => f.code === 'ARCH-2026-001')!.id;
});

after(async () => {
  await browser?.close();
  await server?.stop();
});

describe('UI end-to-end (real browser)', () => {
  test('login screen: sign in works and "remember me" is off by default', async () => {
    const ctx = await plainContext(browser, { viewport: { width: 1280, height: 800 }, locale: 'ar-DZ' });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/login`);
    await page.waitForSelector('#login-username');
    assert.equal(await page.locator('input[type=checkbox]').first().isChecked(), false);
    await page.fill('#login-username', 'manager');
    await page.fill('#login-password', server.passwords.manager);
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => location.hash.includes('/today'), null, { timeout: 15_000 });
    assert.ok(await page.locator('aside nav a').count() >= 5, 'sidebar is shown after login');
    await ctx.close();
  });

  test('mobile: file page shows all tabs, no horizontal scroll, one bottom navigation with a working More sheet', async () => {
    const ctx = await signedInContext(browser, manager, { width: 390, height: 844 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/files/${fileId}`);
    await page.waitForSelector('[role=tablist]');
    const tabs = await page.evaluate(() =>
      [...document.querySelectorAll('[role=tab]')].map((e) => {
        const r = e.getBoundingClientRect();
        return { left: r.left, right: r.right };
      })
    );
    assert.equal(tabs.length, 4);
    assert.ok(tabs.every((t) => t.left >= -1 && t.right <= 391), 'all four tabs fit inside the viewport');
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1),
      false
    );
    await page.getByRole('button', { name: 'فتح القائمة' }).click();
    assert.ok(await page.locator('#mobile-nav-panel').isVisible());
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#mobile-nav-panel').count(), 0);
    await ctx.close();
  });

  test('payment form: an amount above the remaining balance is blocked before reaching the server', async () => {
    const finance = await apiLogin(server.baseUrl, 'finance', server.passwords.finance);
    const ctx = await signedInContext(browser, finance, { width: 1280, height: 900 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/files/${fileId}/money`);
    await page.getByRole('button', { name: /تسجيل دفعة/ }).first().click();
    await page.fill('#pay-amount', '999999999');
    const submit = page.getByRole('button', { name: /اعتماد وتسجيل الدفعة/ });
    assert.equal(await submit.isDisabled(), true);
    assert.ok((await page.locator('[role=dialog]').innerText()).includes('يتجاوز المتبقي'));
    await ctx.close();
  });

  test('date fields always show DD/MM/YYYY, even when the browser language is English (US)', async () => {
    const ctx = await signedInContext(browser, manager, { width: 1280, height: 900, locale: 'en-US' });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/treasury`);
    await page.waitForSelector('input[type=date]');
    const shown = await page.evaluate(() =>
      [...document.querySelectorAll('input[type=date]')].map((i) => ({
        iso: (i as HTMLInputElement).value,
        text: (i.previousElementSibling as HTMLElement | null)?.innerText.trim(),
      }))
    );
    assert.ok(shown.length >= 2);
    for (const s of shown) {
      const [y, m, d] = s.iso.split('-');
      assert.equal(s.text, `${d}/${m}/${y}`);
    }
    await ctx.close();
  });

  test('architect scope: the files list shows only files assigned to that architect (and never opens others)', async () => {
    const architect = await apiLogin(server.baseUrl, 'architect', server.passwords.architect);
    const own = ((await api('/api/files', architect.token)) as Array<{ id: string; code: string }>).map((f) => f.code).sort();
    const all = ((await api('/api/files', manager.token)) as Array<{ id: string; code: string; ownerId?: string }>);
    assert.ok(own.length > 0 && own.length < all.length, 'the demo data gives the architect only some of the files');
    const ctx = await signedInContext(browser, architect, { width: 1280, height: 900 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/files`);
    await page.waitForSelector('tbody tr, [data-file-row]');
    const shown = await page.evaluate(() => document.body.innerText.match(/(ARCH|WRK)-\d{4}-\d{3}/g) ?? []);
    assert.deepEqual([...new Set(shown)].sort(), own);
    const foreign = all.find((f) => !own.includes(f.code))!;
    const res = await fetch(`${server.baseUrl}/api/files/${foreign.id}`, { headers: { Authorization: `Bearer ${architect.token}` } });
    assert.equal(res.status, 403);
    await ctx.close();
  });

  test('desktop file header: one status badge in the header, edits live in the Actions menu', async () => {
    const ctx = await signedInContext(browser, manager, { width: 1440, height: 900 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/files/${fileId}`);
    await page.waitForSelector('h1');
    assert.equal(await page.getByText('الحالة الراهنة').count(), 0, 'no duplicated "current status" row');
    await page.getByRole('button', { name: /الإجراءات/ }).first().click();
    const menu = await page.locator('[role=menu]').innerText();
    assert.ok(menu.includes('تعديل نسبة التقدم') && menu.includes('تعديل الخطوة التالية'));
    await ctx.close();
  });

  test('printing: the app shell (sidebar, storage warning, toolbar) is hidden and the report is shown', async () => {
    const ctx = await signedInContext(browser, manager, { width: 1100, height: 900 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/treasury`);
    await page.waitForSelector('h1');
    await page.emulateMedia({ media: 'print' });
    assert.equal(await page.locator('aside').first().isVisible(), false, 'sidebar is not printed');
    assert.equal(await page.getByText('التخزين مؤقت').first().isVisible(), false, 'storage warning is not printed');
    assert.equal(await page.getByText('التقرير المالي وخزينة المكتب').first().isVisible(), true, 'the report itself is printed');
    await ctx.close();
  });

  test('file page: the status/next-step update button is clearly visible next to the next step', async () => {
    const ctx = await signedInContext(browser, manager, { width: 1440, height: 900 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/files/${fileId}`);
    await page.waitForSelector('h1');
    const btn = page.getByRole('button', { name: 'تحديث الحالة والخطوة' });
    assert.equal(await btn.isVisible(), true);
    await btn.click();
    assert.ok(await page.locator('[role=dialog]').isVisible(), 'it opens the status / next step dialog');
    await ctx.close();
  });

  test('task weights: the dialog inside the project shows every task and saves the edited values', async () => {
    const ctx = await signedInContext(browser, manager, { width: 1440, height: 900 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/files/${fileId}/work`);
    await page.getByRole('button', { name: 'نسب المهام' }).click();
    const inputs = page.locator('[role=dialog] input[type=number]');
    await inputs.first().waitFor();
    const n = await inputs.count();
    assert.ok(n >= 1);
    for (let i = 0; i < n; i++) await inputs.nth(i).fill(i === 0 ? '60' : String(40 / (n - 1 || 1)));
    await page.getByRole('button', { name: 'حفظ النسب' }).click();
    await page.locator('[role=dialog]').waitFor({ state: 'detached' });
    const detail = (await api(`/api/files/${fileId}`, manager.token)) as { tasks: Array<{ weight?: number }> };
    assert.ok(detail.tasks.some((t) => t.weight === 60), 'the edited value is stored in the project');
    await ctx.close();
  });

  test('expired session: reloading returns to the login screen and clears the stored token', async () => {
    const viewer = await apiLogin(server.baseUrl, 'viewer', server.passwords.viewer);
    const ctx = await signedInContext(browser, viewer, { width: 1280, height: 800 });
    const page = await ctx.newPage();
    await page.goto(`${server.baseUrl}/#/files`);
    await page.waitForSelector('aside nav a');
    await fetch(`${server.baseUrl}/api/auth/logout`, { method: 'POST', headers: { Authorization: `Bearer ${viewer.token}` } });
    await page.reload();
    await page.waitForSelector('#login-username', { timeout: 15_000 });
    assert.equal(await page.evaluate(() => localStorage.getItem('arch_office_session_token')), null);
    await ctx.close();
  });
});
