import { cleanupTestEnv } from './test_env.ts';

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { redactFileForRole } from './routes/shared.ts';

after(() => cleanupTestEnv());

/**
 * Drift guard: redaction is a list of fields. This test reads the FileItem type itself, so when someone adds a
 * new money-looking field the build fails until they either hide it for non-finance roles in
 * `redactFileForRole` or list it below WITH a reason.
 */
const NON_SENSITIVE_FIELDS: Record<string, string> = {
  taxEnabled: 'boolean flag, no amount',
  taxRate: 'public VAT rate, not a client amount',
  taxLabel: 'label only',
  manualProgressPercent: 'progress percentage, not money',
  fieldProgressPercent: 'physical site construction progress percentage, not money',
  fundEnabled: 'boolean flag',
  projectFundEnabled: 'boolean flag',
  fundChapters: 'chapter codes and names only (no amounts)',
};

const MONEY_LIKE = /fee|price|tax|amount|budget|cost|contract|estimate|salary|payment|fund|value|monthly|percent|snapshot|balance|profit|margin/i;
const SENTINEL = 987654;

function topLevelFileItemFields(): Array<{ name: string; type: string }> {
  const src = fs
    .readFileSync(path.resolve(process.cwd(), 'src/types/index.ts'), 'utf-8')
    .replace(/\r\n/g, '\n');
  const start = src.indexOf('export interface FileItem');
  assert.ok(start >= 0, 'FileItem interface must exist');
  const end = src.indexOf('\n}\n', start);
  const block = src.slice(start, end);
  const fields: Array<{ name: string; type: string }> = [];
  for (const m of block.matchAll(/^ {2}(\w+)\??:\s*([^;]+);/gm)) {
    fields.push({ name: m[1], type: m[2].trim() });
  }
  return fields;
}

function sentinelFor(type: string): unknown {
  if (/\[\]$/.test(type)) return [{ v: SENTINEL }];
  if (/\bnumber\b/.test(type)) return SENTINEL;
  if (/\bstring\b/.test(type)) return `SECRET-${SENTINEL}`;
  return { v: SENTINEL };
}

test('every money-looking FileItem field is hidden from architect and viewer (or explicitly allow-listed)', () => {
  const fields = topLevelFileItemFields();
  assert.ok(fields.length > 20, 'the parser must find the FileItem fields');

  const candidates = fields.filter((f) => MONEY_LIKE.test(f.name) && !(f.name in NON_SENSITIVE_FIELDS));
  assert.ok(candidates.length >= 10, 'expected to find the financial fields');

  const file: Record<string, unknown> = { id: 'f-guard' };
  for (const f of candidates) file[f.name] = sentinelFor(f.type);

  for (const role of ['architect', 'viewer']) {
    const out = redactFileForRole(file, role);
    const leaking = candidates.filter((f) => JSON.stringify(out[f.name] ?? null).includes(String(SENTINEL)));
    assert.deepEqual(
      leaking.map((f) => f.name),
      [],
      `These FileItem fields look financial but are visible to "${role}": add them to redactFileForRole() or to NON_SENSITIVE_FIELDS with a reason`
    );
  }
});

test('the allow-list only names fields that really exist (no stale entries)', () => {
  const names = new Set(topLevelFileItemFields().map((f) => f.name));
  for (const name of Object.keys(NON_SENSITIVE_FIELDS)) {
    assert.ok(names.has(name), `allow-listed field "${name}" no longer exists in FileItem`);
  }
});

test('workshop_lead keeps fund fields but never office finance fields', () => {
  const file: any = {
    id: 'f', fee_total: SENTINEL, fee_ht: SENTINEL, tax_amount: SENTINEL, price_per_m2: SENTINEL,
    officeDirectCosts: [{ amount: SENTINEL }], contractValue: 555, workshopEstimate: { x: 555 },
  };
  const out = redactFileForRole(file, 'workshop_lead');
  assert.equal(out.fee_total, 0);
  assert.equal(out.fee_ht, 0);
  assert.equal(out.tax_amount, 0);
  assert.equal(out.price_per_m2, 0);
  assert.equal(out.officeDirectCosts, undefined);
  assert.equal(out.contractValue, 555);
  assert.deepEqual(out.workshopEstimate, { x: 555 });
});
