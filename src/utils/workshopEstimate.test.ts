import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { calculateWorkshopEstimateSummary, getBasisDisplayLabel } from './workshopEstimate.ts';
import { EstimatedBudgetSnapshot, ServiceSnapshot } from '../types/index.ts';

describe('Workshop Estimate Summary & Amendment Tests (Step D)', () => {
  test('Agreed worked example: 200 m² × 80,000 DZD/m² = 16,000,000; fee 15% = 2,400,000; total = 18,400,000', () => {
    const estimatedBudget: EstimatedBudgetSnapshot = {
      mode: 'per_m2',
      builtArea: 200,
      estimatedCostPerM2: 80000,
      result: 16000000,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-followup',
      serviceName: 'متابعة ورشة الإنجاز',
      kind: 'workshop',
      pricingMethod: 'percentage',
      value: 15,
      percentageBasis: 'contract_value',
    };

    const summary = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      contractValue: 16000000,
    });

    assert.equal(summary.estimatedWorksBudget, 16000000, 'Estimated works budget must equal 16,000,000 DZD');
    assert.equal(summary.estimatedFollowUpFee, 2400000, 'Estimated follow-up fee (15%) must equal 2,400,000 DZD');
    assert.equal(summary.estimatedTotalOnOwner, 18400000, 'Total estimated on owner must equal 18,400,000 DZD');
    assert.equal(summary.basis, 'contract_value');
    assert.equal(summary.hasWorksOverrun, false);
    assert.equal(summary.hasTotalOverrun, false);
  });

  test('Decimals and roundHalfUp rounding accuracy', () => {
    // 150.55 m² × 45,250.25 DZD/m² = 6,812,425.1375 => 6,812,425
    // 12.5% of 6,812,425 = 851,553.125 => 851,553
    // Total = 6,812,425 + 851,553 = 7,663,978
    const estimatedBudget: EstimatedBudgetSnapshot = {
      mode: 'per_m2',
      builtArea: 150.55,
      estimatedCostPerM2: 45250.25,
      result: 6812425,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-test',
      serviceName: 'متابعة ورشة',
      kind: 'workshop',
      pricingMethod: 'percentage',
      value: 12.5,
      percentageBasis: 'contract_value',
    };

    const summary = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
    });

    assert.equal(summary.estimatedWorksBudget, 6812425);
    assert.equal(summary.estimatedFollowUpFee, 851553);
    assert.equal(summary.estimatedTotalOnOwner, 7663978);
  });

  test("Basis 'contract_value' keeps follow-up fee fixed at 2,400,000 regardless of actual expenses", () => {
    const estimatedBudget: EstimatedBudgetSnapshot = {
      mode: 'per_m2',
      builtArea: 200,
      estimatedCostPerM2: 80000,
      result: 16000000,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-cv',
      serviceName: 'متابعة ورشة',
      kind: 'workshop',
      pricingMethod: 'percentage',
      value: 15,
      percentageBasis: 'contract_value',
    };

    // Scenario A: Under-budget (actual expenses = 5,000,000)
    const summaryUnder = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 5000000,
      ownerFundsReceived: 6000000,
    });
    assert.equal(summaryUnder.actualFollowUpFee, 2400000, 'Fee stays fixed at 2,400,000 on contract_value basis even when expenses are low');
    assert.equal(summaryUnder.actualTotalOnOwner, 5000000 + 2400000);

    // Scenario B: Over-budget (actual expenses = 25,000,000)
    const summaryOver = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 25000000,
      ownerFundsReceived: 26000000,
    });
    assert.equal(summaryOver.actualFollowUpFee, 2400000, 'Fee stays fixed at 2,400,000 on contract_value basis even when expenses surge');
    assert.equal(summaryOver.actualTotalOnOwner, 25000000 + 2400000);
  });

  test("Basis 'actual_expenses' follows real spending dynamically", () => {
    const estimatedBudget: EstimatedBudgetSnapshot = {
      mode: 'per_m2',
      builtArea: 200,
      estimatedCostPerM2: 80000,
      result: 16000000,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-ae',
      serviceName: 'متابعة ورشة',
      kind: 'workshop',
      pricingMethod: 'percentage',
      value: 15,
      percentageBasis: 'actual_expenses',
    };

    // Initial estimate shows 2,400,000 as provisional (15% of estimated 16,000,000)
    const initialSummary = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 0,
    });
    assert.equal(initialSummary.estimatedFollowUpFee, 2400000);
    assert.equal(initialSummary.actualFollowUpFee, 0);

    // After 10,000,000 DZD spent
    const midSummary = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 10000000,
    });
    assert.equal(midSummary.actualFollowUpFee, 1500000, '15% of 10,000,000 = 1,500,000');
    assert.equal(midSummary.actualTotalOnOwner, 11500000);

    // After 20,000,000 DZD spent
    const highSummary = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 20000000,
    });
    assert.equal(highSummary.actualFollowUpFee, 3000000, '15% of 20,000,000 = 3,000,000');
    assert.equal(highSummary.actualTotalOnOwner, 23000000);
  });

  test("Basis 'owner_funds_received' follows funds received", () => {
    const estimatedBudget: EstimatedBudgetSnapshot = {
      mode: 'manual',
      manualAmount: 10000000,
      result: 10000000,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-funds',
      serviceName: 'متابعة ورشة',
      kind: 'workshop',
      pricingMethod: 'percentage',
      value: 10,
      percentageBasis: 'owner_funds_received',
    };

    const summary = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 4000000,
      ownerFundsReceived: 7000000,
    });

    assert.equal(summary.estimatedFollowUpFee, 1000000, '10% of 10,000,000 estimate');
    assert.equal(summary.actualFollowUpFee, 700000, '10% of 7,000,000 received funds');
  });

  test('Estimate snapshot remains unchanged after later property area edits', () => {
    // Frozen snapshot created when area was 200 m²
    const estimatedBudget: EstimatedBudgetSnapshot = {
      mode: 'per_m2',
      builtArea: 200,
      estimatedCostPerM2: 80000,
      result: 16000000,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-cv',
      serviceName: 'متابعة ورشة',
      kind: 'workshop',
      pricingMethod: 'percentage',
      value: 15,
      percentageBasis: 'contract_value',
    };

    // Even if client or property area in the system was edited to 350 m², the file snapshot retains 200 m² and 16,000,000
    const summary = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
    });

    assert.equal(summary.estimatedWorksBudget, 16000000, 'Snapshot budget must never be recalculated from later property edits');
    assert.equal(summary.estimatedFollowUpFee, 2400000);
    assert.equal(summary.estimatedTotalOnOwner, 18400000);
  });

  test('Warning flags and overrun calculation when actual exceeds estimate', () => {
    const estimatedBudget: EstimatedBudgetSnapshot = {
      mode: 'per_m2',
      builtArea: 200,
      estimatedCostPerM2: 80000,
      result: 16000000,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-ae',
      serviceName: 'متابعة ورشة',
      kind: 'workshop',
      pricingMethod: 'percentage',
      value: 15,
      percentageBasis: 'actual_expenses',
    };

    // Scenario 1: Within budget
    const withinBudget = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 14000000, // < 16,000,000
    });
    assert.equal(withinBudget.hasWorksOverrun, false);
    assert.equal(withinBudget.worksDifference, -2000000); // 2,000,000 remaining
    assert.equal(withinBudget.hasTotalOverrun, false);

    // Scenario 2: Overrun
    const overrun = calculateWorkshopEstimateSummary({
      estimatedBudget,
      serviceSnapshot,
      actualExpenses: 18000000, // 2,000,000 over 16,000,000
    });
    assert.equal(overrun.hasWorksOverrun, true, 'hasWorksOverrun flag must be true');
    assert.equal(overrun.worksDifference, 2000000, 'Overrun difference must be +2,000,000 DZD');
    // Actual follow-up fee = 15% of 18,000,000 = 2,700,000
    // Actual total = 18,000,000 + 2,700,000 = 20,700,000
    // Estimate total = 18,400,000
    // Total overrun = 20,700,000 - 18,400,000 = 2,300,000
    assert.equal(overrun.hasTotalOverrun, true, 'hasTotalOverrun flag must be true');
    assert.equal(overrun.totalDifference, 2300000);
  });

  test('Monthly follow-up fee behavior with and without expected duration', () => {
    const estimatedBudgetWithoutMonths: EstimatedBudgetSnapshot = {
      mode: 'manual',
      manualAmount: 5000000,
      result: 5000000,
      createdAt: '2026-05-01T10:00:00.000Z',
    };

    const serviceSnapshot: ServiceSnapshot = {
      serviceId: 'srv-ws-monthly',
      serviceName: 'متابعة شهرية',
      kind: 'workshop',
      pricingMethod: 'monthly',
      value: 120000,
      monthlyAmount: 120000,
    };

    // Case A: No expectedDurationMonths provided
    const summaryNoDuration = calculateWorkshopEstimateSummary({
      estimatedBudget: estimatedBudgetWithoutMonths,
      serviceSnapshot,
    });
    assert.equal(summaryNoDuration.estimatedWorksBudget, 5000000);
    assert.equal(summaryNoDuration.estimatedFollowUpFee, null, 'Fee is null when duration is unknown');
    assert.equal(summaryNoDuration.estimatedTotalOnOwner, null);

    // Case B: 6 expectedDurationMonths provided
    const estimatedBudgetWithMonths: EstimatedBudgetSnapshot = {
      ...estimatedBudgetWithoutMonths,
      expectedDurationMonths: 6,
    };
    const summaryWithDuration = calculateWorkshopEstimateSummary({
      estimatedBudget: estimatedBudgetWithMonths,
      serviceSnapshot,
      startDate: '2026-01-01',
      endDate: '2026-03-31', // 3 months (Jan, Feb, Mar)
    });
    assert.equal(summaryWithDuration.estimatedFollowUpFee, 720000, '6 months × 120,000 = 720,000 DZD');
    assert.equal(summaryWithDuration.estimatedTotalOnOwner, 5720000, '5,000,000 + 720,000 = 5,720,000 DZD');
    assert.equal(summaryWithDuration.actualFollowUpFee, 360000, '3 months elapsed × 120,000 = 360,000 DZD');
  });

  test('Basis display label returns correct Arabic phrasing', () => {
    assert.equal(getBasisDisplayLabel('contract_value'), 'الميزانية التقديرية');
    assert.equal(getBasisDisplayLabel('actual_expenses'), 'المصاريف الفعلية');
    assert.equal(getBasisDisplayLabel('owner_funds_received'), 'أموال المالك المستلمة');
  });
});
