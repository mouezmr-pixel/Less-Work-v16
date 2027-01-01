import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  formatNumber,
  formatMoney,
  formatMoneyLTR,
  isolateLTR,
  LRI,
  PDI,
  formatArea,
  formatDate,
  formatDateTime,
  formatPercent,
  formatPhone,
  formatCode,
} from './format.ts';

test('formatNumber uses Western digits and comma (,) thousands separator with RTL/LTR safety', () => {
  assert.equal(formatNumber(384000), '384,000');
  assert.equal(formatNumber(1250000), '1,250,000');
  assert.equal(formatNumber('50,000'), '50,000');
  assert.equal(formatNumber('10,000,000.50', 2), '10,000,000.50');
  assert.equal(formatNumber(500), '500');
  assert.equal(formatNumber(0), '0');
  assert.equal(formatNumber(null), '0');
  assert.equal(formatNumber(undefined), '0');
  assert.equal(formatNumber(''), '0');

  // Negative numbers
  assert.equal(formatNumber(-384000), '-384,000');
  assert.equal(formatNumber(-10000000), '-10,000,000');

  // Fractional decimals
  assert.equal(formatNumber(1250000.5, 2), '1,250,000.50');
});

test('formatMoney and formatMoneyLTR format DZD cleanly and isolate LTR tokens in Arabic prose', () => {
  assert.equal(formatMoney(384000), '384,000 دج');
  assert.equal(formatMoney(1250000), '1,250,000 دج');
  assert.equal(formatMoney(-10000000), '-10,000,000 دج');
  assert.equal(formatMoney(0), '0 دج');
  assert.equal(formatMoney(384000, false), '384,000');

  assert.equal(isolateLTR('-10,000,000'), `${LRI}-10,000,000${PDI}`);
  assert.equal(formatMoneyLTR(50000), `${LRI}50,000${PDI} دج`);
  assert.equal(formatMoneyLTR(-10000000), `${LRI}-10,000,000${PDI} دج`);
});

test('formatArea formats square meters with Western digits and comma separator', () => {
  assert.equal(formatArea(320), '320 م²');
  assert.equal(formatArea(1450), '1,450 م²');
  assert.equal(formatArea(0), '0 م²');
});

test('formatArea never hides the decimals the fee was computed on', () => {
  assert.equal(formatArea(187.35), '187.35 م²');
  assert.equal(formatArea('1250.5', 'fr'), '1,250.5 m²');
  assert.equal(formatArea(99.999), '100 م²');
});

test('formatDate formats strictly as dd/mm/yyyy with Western digits', () => {
  assert.equal(formatDate('2026-04-05'), '05/04/2026');
  assert.equal(formatDate('2026-12-31T23:59:59Z'), '31/12/2026');
  assert.equal(formatDate(new Date('2026-01-09T10:00:00Z')), '09/01/2026');
  assert.equal(formatDate(''), '—');
  assert.equal(formatDate(null), '—');
  assert.equal(formatDate('invalid-date'), '—');
});

test('formatTime and formatDateTime format timestamps cleanly', () => {
  const d = new Date('2026-04-05T14:30:00Z');
  // Local time depends on timezone, check structure dd/mm/yyyy hh:mm
  const dt = formatDateTime(d);
  assert.match(dt, /^\d{2}\/\d{2}\/2026 \d{2}:\d{2}$/);
  assert.equal(formatDateTime(''), '—');
});

test('formatPercent formats percentage with Western digits', () => {
  assert.equal(formatPercent(75), '75%');
  assert.equal(formatPercent(100), '100%');
  assert.equal(formatPercent(0), '0%');
});

test('formatPhone and formatCode return clean strings or fallback', () => {
  assert.equal(formatPhone('0550 12 34 56'), '0550 12 34 56');
  assert.equal(formatPhone(''), '—');
  assert.equal(formatCode('ARCH-2026-001'), 'ARCH-2026-001');
  assert.equal(formatCode(''), '—');
});

test('Lint-style check: No toLocaleString, Intl.NumberFormat, toLocaleDateString, or toLocaleTimeString outside format.ts and Format.tsx', () => {
  const srcDir = path.resolve(process.cwd(), 'src');

  function walk(dir: string): string[] {
    let files: string[] = [];
    for (const item of fs.readdirSync(dir)) {
      const full = path.join(dir, item);
      const stat = fs.statSync(full);
      if (stat.isDirectory()) {
        files = files.concat(walk(full));
      } else if (/\.(tsx?)$/.test(item)) {
        files.push(full);
      }
    }
    return files;
  }

  const allFiles = walk(srcDir);
  const violations: string[] = [];

  for (const file of allFiles) {
    const rel = path.relative(srcDir, file);
    // Exclude format.ts, Format.tsx, and test files
    if (
      rel === 'utils/format.ts' ||
      rel === 'components/ui/Format.tsx' ||
      rel.endsWith('.test.ts')
    ) {
      continue;
    }

    const content = fs.readFileSync(file, 'utf-8');
    if (content.includes('toLocaleString')) {
      violations.push(`${rel} contains 'toLocaleString'`);
    }
    if (content.includes('Intl.NumberFormat')) {
      violations.push(`${rel} contains 'Intl.NumberFormat'`);
    }
    if (content.includes('toLocaleDateString')) {
      violations.push(`${rel} contains 'toLocaleDateString'`);
    }
    if (content.includes('toLocaleTimeString')) {
      violations.push(`${rel} contains 'toLocaleTimeString'`);
    }
  }

  assert.deepEqual(
    violations,
    [],
    `Found forbidden raw number formatters in code: ${violations.join(', ')}`
  );
});
