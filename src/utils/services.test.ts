import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  getDefaultServices,
  getPercentageBasisLabel,
  getPricingMethodLabel,
  formatServicePriceDisplay,
  calculateFollowUpFee,
  calculateWorkshopMonths,
  formatFollowUpPlainArabic,
  validateServiceInput,
} from './services.ts';
import { Service } from '../types/index.ts';

describe('Services Catalog Pure Logic & Calculations', () => {
  test('getDefaultServices returns the 6 migrated initial services with correct pricing methods', () => {
    const services = getDefaultServices();
    assert.strictEqual(services.length, 6);

    const permit = services.find((s) => s.name === 'رخصة بناء');
    assert.ok(permit);
    assert.strictEqual(permit.kind, 'office');
    assert.strictEqual(permit.pricingMethod, 'per_m2');
    assert.strictEqual(permit.suggestedValue, 1200);

    const design = services.find((s) => s.name === 'تصميم معماري واستشارة');
    assert.ok(design);
    assert.strictEqual(design.suggestedValue, 900);

    const study = services.find((s) => s.name === 'دراسة ومتابعة تنفيذية');
    assert.ok(study);
    assert.strictEqual(study.suggestedValue, 1100);

    const intervention = services.find((s) => s.name === 'تدخل وتعديل على مبنى قائم');
    assert.ok(intervention);
    assert.strictEqual(intervention.suggestedValue, 1300);

    // Workshop converted to percentage
    const carpentry = services.find((s) => s.name === 'نجارة خشبية ونوافذ');
    assert.ok(carpentry);
    assert.strictEqual(carpentry.kind, 'workshop');
    assert.strictEqual(carpentry.pricingMethod, 'percentage');
    assert.strictEqual(carpentry.suggestedValue, 15);
    assert.strictEqual(carpentry.percentageBasis, 'actual_expenses');

    const metal = services.find((s) => s.name === 'هيكل معدني وحدادة');
    assert.ok(metal);
    assert.strictEqual(metal.kind, 'workshop');
    assert.strictEqual(metal.pricingMethod, 'percentage');
    assert.strictEqual(metal.suggestedValue, 15);
    assert.strictEqual(metal.percentageBasis, 'actual_expenses');
  });

  test('formatServicePriceDisplay formats units properly including monthly', () => {
    assert.strictEqual(
      formatServicePriceDisplay({ pricingMethod: 'per_m2', suggestedValue: 1200 }),
      '1,200 دج/م²'
    );
    assert.strictEqual(
      formatServicePriceDisplay({ pricingMethod: 'fixed', suggestedValue: 500000 }),
      '500,000 دج'
    );
    assert.strictEqual(
      formatServicePriceDisplay({
        pricingMethod: 'percentage',
        suggestedValue: 15,
        percentageBasis: 'actual_expenses',
      }),
      '15% من المصاريف الفعلية'
    );
    assert.strictEqual(
      formatServicePriceDisplay({
        pricingMethod: 'percentage',
        suggestedValue: 10,
        percentageBasis: 'contract_value',
      }),
      '10% من قيمة العقد'
    );
    assert.strictEqual(
      formatServicePriceDisplay({
        pricingMethod: 'monthly',
        suggestedValue: 25000,
        monthlyAmount: 25000,
      }),
      '25,000 دج شهرياً'
    );
  });

  test('formatFollowUpPlainArabic produces user-friendly Arabic text', () => {
    assert.strictEqual(
      formatFollowUpPlainArabic({
        serviceName: 'نجارة خشبية',
        pricingMethod: 'percentage',
        value: 15,
        percentageBasis: 'actual_expenses',
      }),
      'أتعاب المتابعة: 15% من المصاريف الفعلية'
    );
    assert.strictEqual(
      formatFollowUpPlainArabic({
        serviceName: 'متابعة ورشة شهرية',
        pricingMethod: 'monthly',
        value: 25000,
        monthlyAmount: 25000,
      }),
      'أتعاب المتابعة: 25,000 دج شهرياً'
    );
  });

  test('calculateWorkshopMonths accrues across month boundaries for started_month and full_months_only', () => {
    // Same day start
    assert.strictEqual(calculateWorkshopMonths('2026-01-15', '2026-01-15', 'started_month'), 1);
    assert.strictEqual(calculateWorkshopMonths('2026-01-15', '2026-01-15', 'full_months_only'), 0);

    // Day before 1-month anniversary
    assert.strictEqual(calculateWorkshopMonths('2026-01-15', '2026-02-14', 'started_month'), 1);
    assert.strictEqual(calculateWorkshopMonths('2026-01-15', '2026-02-14', 'full_months_only'), 0);

    // Exact 1-month anniversary reached
    assert.strictEqual(calculateWorkshopMonths('2026-01-15', '2026-02-15', 'started_month'), 2);
    assert.strictEqual(calculateWorkshopMonths('2026-01-15', '2026-02-15', 'full_months_only'), 1);

    // Month-end boundary: Jan 31 to Feb 28
    assert.strictEqual(calculateWorkshopMonths('2026-01-31', '2026-02-28', 'started_month'), 2);
    assert.strictEqual(calculateWorkshopMonths('2026-01-31', '2026-02-28', 'full_months_only'), 1);

    // 2 months + a few days
    assert.strictEqual(calculateWorkshopMonths('2026-01-10', '2026-03-12', 'started_month'), 3);
    assert.strictEqual(calculateWorkshopMonths('2026-01-10', '2026-03-12', 'full_months_only'), 2);
  });

  test('calculateFollowUpFee computes monthly fees and percentage fees with all bases', () => {
    // 1. Percentage with actual_expenses
    const feePct1 = calculateFollowUpFee(15, 'actual_expenses', {
      actualExpenses: 1858940,
    });
    assert.strictEqual(feePct1, 278841);

    // 2. Percentage with contract_value
    const feePct2 = calculateFollowUpFee(10, 'contract_value', {
      contractValue: 1000005,
    });
    assert.strictEqual(feePct2, 100001);

    // 3. Percentage with owner_funds_received
    const feePct3 = calculateFollowUpFee(12, 'owner_funds_received', {
      ownerFundsReceived: 500000,
    });
    assert.strictEqual(feePct3, 60000);

    // 4. Monthly with started_month (Jan 1 to Mar 5 = 3 months @ 25,000 = 75,000)
    const feeMth1 = calculateFollowUpFee(25000, 'actual_expenses', {
      method: 'monthly',
      monthlyAmount: 25000,
      startDate: '2026-01-01',
      endDate: '2026-03-05',
      monthCountingMethod: 'started_month',
    });
    assert.strictEqual(feeMth1, 75000);

    // 5. Monthly with full_months_only (Jan 1 to Mar 5 = 2 full months @ 25,000 = 50,000)
    const feeMth2 = calculateFollowUpFee(25000, 'actual_expenses', {
      method: 'monthly',
      monthlyAmount: 25000,
      startDate: '2026-01-01',
      endDate: '2026-03-05',
      monthCountingMethod: 'full_months_only',
    });
    assert.strictEqual(feeMth2, 50000);
  });

  test('validateServiceInput enforces kind-specific pricing rules', () => {
    const list: Service[] = getDefaultServices();

    // Workshop cannot be saved with per_m2
    const resPerM2 = validateServiceInput(
      { name: 'ورشة خاطئة بالمتر', kind: 'workshop', pricingMethod: 'per_m2', suggestedValue: 1200 },
      list
    );
    assert.strictEqual(resPerM2.valid, false);
    assert.match(resPerM2.error!, /تقبل فقط طريقة النسبة المئوية أو الأتعاب الشهرية/);

    // Workshop cannot be saved with fixed
    const resFixed = validateServiceInput(
      { name: 'ورشة خاطئة جزافي', kind: 'workshop', pricingMethod: 'fixed', suggestedValue: 100000 },
      list
    );
    assert.strictEqual(resFixed.valid, false);
    assert.match(resFixed.error!, /تقبل فقط طريقة النسبة المئوية أو الأتعاب الشهرية/);

    // Workshop can be saved with monthly
    const resMonthly = validateServiceInput(
      { name: 'إشراف ومتابعة شهرية', kind: 'workshop', pricingMethod: 'monthly', monthlyAmount: 30000 },
      list
    );
    assert.strictEqual(resMonthly.valid, true);

    // Office cannot be saved with percentage
    const resOfficePct = validateServiceInput(
      { name: 'دراسة نسبة', kind: 'office', pricingMethod: 'percentage', suggestedValue: 15 },
      list
    );
    assert.strictEqual(resOfficePct.valid, false);
    assert.match(resOfficePct.error!, /تقبل فقط التسعير حسب المتر أو السعر الجزافي/);

    // Office cannot be saved with monthly
    const resOfficeMonthly = validateServiceInput(
      { name: 'دراسة شهرية', kind: 'office', pricingMethod: 'monthly', suggestedValue: 20000 },
      list
    );
    assert.strictEqual(resOfficeMonthly.valid, false);
    assert.match(resOfficeMonthly.error!, /تقبل فقط التسعير حسب المتر أو السعر الجزافي/);
  });
});
