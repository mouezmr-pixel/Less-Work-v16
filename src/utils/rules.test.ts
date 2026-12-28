import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAlgerianPhone,
  normalizeArabicName,
  checkClientDuplicates,
  validateFileCanClose,
  formatDateAlgerian,
} from './rules';

test('normalizeAlgerianPhone handles common formats', () => {
  assert.equal(normalizeAlgerianPhone('+213 550 12 34 56'), '550123456');
  assert.equal(normalizeAlgerianPhone('0550123456'), '550123456');
  assert.equal(normalizeAlgerianPhone('0771-22-33-44'), '771223344');
  assert.equal(normalizeAlgerianPhone('00213661998877'), '661998877');
});

test('normalizeArabicName normalizes alef, ta marbuta, diacritics', () => {
  assert.equal(normalizeArabicName('أَحْمَدْ المَدَنِي'), 'احمد المدني');
  assert.equal(normalizeArabicName('فاطمة الزهراء'), 'فاطمه الزهراء');
});

test('checkClientDuplicates detects duplicate phone and name warnings', () => {
  const existing = [
    { id: 'c1', name: 'كريم بلقاسم', phone: '0550 11 22 33' },
    { id: 'c2', name: 'أحمد بن علي', phone: '0661 44 55 66' },
  ];

  // Matching phone in different format
  const phoneMatch = checkClientDuplicates('محمد بلقاسم', '+213 550 11 22 33', existing);
  assert.equal(phoneMatch.isDuplicate, true);
  assert.equal(phoneMatch.matchedClientId, 'c1');

  // Matching name with alef variant
  const nameMatch = checkClientDuplicates('احمد بن علي', '0770 00 00 00', existing);
  assert.equal(nameMatch.isDuplicate, true);
  assert.equal(nameMatch.matchedClientId, 'c2');

  // Non-matching
  const clean = checkClientDuplicates('سارة قدور', '0770 99 88 77', existing);
  assert.equal(clean.isDuplicate, false);
});

test('validateFileCanClose blocks closure on remaining balance or unfinished quality checklist', () => {
  // Unpaid balance & checklist open
  const blocked = validateFileCanClose(50000, [
    { id: 'q1', label: 'مراجعة المخططات الهندسية', isCompleted: false },
    { id: 'q2', label: 'موافقة الزبون النهائية', isCompleted: true },
  ], 1);

  assert.equal(blocked.canClose, false);
  assert.equal(blocked.reasons.length, 3);

  // Fully paid and checklist passed and 0 tasks
  const allowed = validateFileCanClose(0, [
    { id: 'q1', label: 'مراجعة المخططات الهندسية', isCompleted: true },
    { id: 'q2', label: 'موافقة الزبون النهائية', isCompleted: true },
  ], 0);

  assert.equal(allowed.canClose, true);
  assert.equal(allowed.reasons.length, 0);
});

test('formatDateAlgerian formats dates as dd/mm/yyyy', () => {
  assert.equal(formatDateAlgerian('2026-10-26'), '26/10/2026');
  assert.equal(formatDateAlgerian(new Date(2026, 0, 5)), '05/01/2026');
});
