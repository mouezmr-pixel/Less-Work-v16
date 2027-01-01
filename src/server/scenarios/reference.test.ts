import '../test_env.ts'; // must stay first: isolates the database
import { test, describe, before } from 'node:test';
import assert from 'node:assert/strict';
import { db } from '../db.ts';
import { calculateWorkshopMonths } from '../../utils/services.ts';
import { integerToArabicWords } from '../../utils/tafqeet.ts';
import { integerToFrenchWords } from '../../utils/tafqeetFr.ts';
import {
  setupScenarioServer, ok, office, workshop, pay, finance, fund, deposit, expense, withdraw, ownerRefund, stored, dayOffset, userId, D,
} from './harness.ts';

/**
 * Group S: an independent second opinion on the money. Expected values come from exact fractions (BigInt) or from
 * figures worked out by hand, never from the project's own calculation functions. S-9x are proven deviations
 * that wait for the owner's decision (docs/ACCOUNTING_ASSUMPTIONS.md): marked `todo`, they fail without
 * failing the suite.
 */
setupScenarioServer();

// ---- exact arithmetic ----
type Q = [bigint, bigint];
const q = (v: number | string): Q => {
  const [whole, dec = ''] = String(v).split('.');
  return [BigInt(whole + dec), 10n ** BigInt(dec.length)];
};
const mul = (a: Q, b: Q): Q => [a[0] * b[0], a[1] * b[1]];
const halfUp = ([n, d]: Q) => Number((2n * n + d) / (2n * d)); // n, d >= 0
const percentOf = (amount: number, rate: number | string) => halfUp(mul(mul(q(amount), q(rate)), [1n, 100n]));

interface Terms { area: string; price: number; fixed?: number; discount?: { type: 'percent' | 'amount'; value: number }; vat?: number }
function bill(t: Terms) {
  const gross = t.fixed ?? halfUp(mul(q(t.area), q(t.price)));
  const discount = !t.discount ? 0 : t.discount.type === 'percent' ? percentOf(gross, t.discount.value) : Math.min(gross, t.discount.value);
  const ht = gross - discount;
  const tva = t.vat ? percentOf(ht, t.vat) : 0;
  return { gross, discount, ht, tva, ttc: ht + tva };
}
/** The VAT inside an amount that includes it. */
const vatInside = (ttc: number, rate: number) => halfUp([BigInt(ttc) * BigInt(rate), BigInt(100 + rate)]);

const body = (t: Terms, extra = {}) => ({
  area_m2: Number(t.area),
  ...(t.fixed !== undefined ? { pricingMode: 'fixed', fixedFee: t.fixed } : { pricingMode: 'per_m2', price_per_m2: t.price }),
  ...(t.discount ? { discountType: t.discount.type, discountValue: t.discount.value } : {}),
  ...(t.vat !== undefined ? { taxEnabled: true, taxRate: t.vat } : {}),
  ...extra,
});
const billed = (f: any) => ({ gross: f.grossAmountHt, discount: f.discountAmountHt ?? 0, ht: f.fee_ht, tva: f.tax_amount, ttc: f.fee_total });

function random(seed: number) {
  let s = seed * 7919;
  return () => (s = (s * 48271) % 2147483647) / 2147483647;
}

describe('S. مراجعة حسابية مستقلة', () => {
  test('S-01 أتعاب محسوبة باليد', async () => {
    const cases: [Terms, [number, number, number, number, number]][] = [
      // gross, discount, HT, TVA, TTC
      [{ area: '200', price: 900 }, [180_000, 0, 180_000, 0, 180_000]],
      [{ area: '187.35', price: 1250, vat: 19 }, [234_188, 0, 234_188, 44_496, 278_684]], // 234187.5; 44495.72
      [{ area: '120.5', price: 1100, vat: 9 }, [132_550, 0, 132_550, 11_930, 144_480]], // 11929.5
      [{ area: '333.33', price: 750, vat: 19, discount: { type: 'percent', value: 7.5 } }, [249_998, 18_750, 231_248, 43_937, 275_185]], // 249997.5; 18749.85; 43937.12
      [{ area: '90', price: 1000, discount: { type: 'amount', value: 12_345 }, vat: 19 }, [90_000, 12_345, 77_655, 14_754, 92_409]], // 14754.45
      [{ area: '140', price: 0, fixed: 350_000, vat: 19, discount: { type: 'percent', value: 10 } }, [350_000, 35_000, 315_000, 59_850, 374_850]],
      [{ area: '100', price: 1000, discount: { type: 'percent', value: 100 }, vat: 19 }, [100_000, 100_000, 0, 0, 0]],
      [{ area: '100', price: 1000, vat: 0 }, [100_000, 0, 100_000, 0, 100_000]],
    ];
    for (const [terms, [gross, discount, ht, tva, ttc]] of cases) {
      const expected = { gross, discount, ht, tva, ttc };
      assert.deepEqual(bill(terms), expected, `the reference itself: ${JSON.stringify(terms)}`);
      assert.deepEqual(billed(await office(body(terms))), expected, JSON.stringify(terms));
    }
  });

  describe('محفظة من 120 ملف دراسة', () => {
    const book: { id: string; terms: Terms; paid: number; writtenOff: number; payments: { date: string; amount: number }[] }[] = [];
    before(async () => {
      const rnd = random(11);
      const pick = <T,>(l: T[]) => l[Math.floor(rnd() * l.length)];
      for (let i = 0; i < 120; i++) {
        const terms: Terms = {
          area: (60 + rnd() * 600).toFixed(pick([0, 0, 1, 2])),
          price: pick([600, 750, 800, 900, 1000, 1100, 1200, 1250, 1300]),
          ...(rnd() < 0.3 ? { fixed: pick([45_000, 80_000, 125_000, 350_000, 1_200_000]) } : {}),
          ...(rnd() < 0.4 ? { discount: pick([{ type: 'percent' as const, value: pick([5, 7.5, 10, 12.5]) }, { type: 'amount' as const, value: pick([1_000, 7_777, 20_000]) }]) } : {}),
          ...(rnd() < 0.6 ? { vat: pick([9, 19]) } : {}),
        };
        const f = await office(body(terms));
        await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
        // A third of the files grow by an addendum before the money comes in
        if (i % 3 === 0) {
          if (terms.fixed !== undefined) terms.fixed += pick([15_000, 33_333]);
          else terms.area = (Number(terms.area) + pick([12.5, 40, 75.25])).toFixed(2);
          await ok('POST', `/api/files/${f.id}/addenda`, { reason: 'توسعة', newArea: Number(terms.area), ...(terms.fixed !== undefined ? { newFixedFee: terms.fixed } : { newPricePerM2: terms.price }) });
        }
        const due = bill(terms).ttc;
        const row = { id: f.id, terms, paid: 0, writtenOff: 0, payments: [] as { date: string; amount: number }[] };
        const settle = rnd() < 0.5;
        const parts = 1 + Math.floor(rnd() * 4);
        for (let k = 0; k < parts; k++) {
          const left = due - row.paid;
          const amount = settle && k === parts - 1 ? left : Math.floor((left * rnd()) / 2);
          if (amount <= 0) continue;
          const date = `202${5 + Math.floor(k / 2)}-0${1 + k * 2}-1${Math.floor(rnd() * 9)}`;
          assert.equal((await pay(f.id, amount, { date })).status, 201);
          row.paid += amount;
          row.payments.push({ date, amount });
        }
        if (!settle && rnd() < 0.25) {
          row.writtenOff = Math.floor((due - row.paid) / 3);
          if (row.writtenOff > 0) await ok('POST', `/api/files/${f.id}/finance/write-off`, { amount: row.writtenOff, settlementKind: 'bad_debt', note: 'ن' });
        }
        book.push(row);
      }
    });

    test('S-02 كل ملف: الأتعاب والمدفوع والباقي يساوي المرجع بالدينار', async () => {
      for (const row of book) {
        const want = bill(row.terms);
        assert.deepEqual(billed(stored(row.id)), want, JSON.stringify(row.terms));
        const b = await finance(row.id);
        assert.deepEqual([b.agreedFee, b.totalPaid, b.writtenOffAmount, b.remainingBalance, b.overpaidAmount], [want.ttc, row.paid, row.writtenOff, want.ttc - row.paid - row.writtenOff, 0]);
      }
    });

    test('S-03 الخزينة: المستحقات والديون المعدومة والمقبوض = مجموع الملفات', async () => {
      const ids = new Set(book.map((r) => r.id));
      const t = await ok('GET', '/api/treasury/overview');
      const open = t.claims.activeStudyFiles.filter((x: any) => ids.has(x.fileId));
      const sum = (l: number[]) => l.reduce((a, b) => a + b, 0);
      assert.equal(sum(open.map((x: any) => x.remainingBalance)), sum(book.map((r) => bill(r.terms).ttc - r.paid - r.writtenOff)));
      assert.equal(t.claims.historicalBadDebtTotal, sum(book.map((r) => r.writtenOff)));
      assert.equal(t.inflows.collectedStudyGross, sum(book.map((r) => r.paid)));
      assert.equal(t.inflows.collectedStudyNetHt + t.inflows.collectedTvaPortion, t.inflows.collectedStudyGross);
    });

    test('S-04 TVA المقبوضة لكل ملف: كاملة عند التسديد، وبنسبتها قبله، مهما كان عدد الدفعات', async () => {
      const t = await ok('GET', '/api/treasury/overview');
      let checked = 0;
      for (const row of book.filter((r) => r.terms.vat)) {
        const want = bill(row.terms);
        const line = t.tvaSummary.files.find((x: any) => x.fileId === row.id);
        assert.deepEqual([line.contractHt, line.contractTva, line.contractTtc], [want.ht, want.tva, want.ttc]);
        assert.equal(line.collectedTtcInPeriod, row.paid);
        assert.equal(line.collectedTvaInPeriod, row.paid === want.ttc ? want.tva : vatInside(row.paid, row.terms.vat!), JSON.stringify(row));
        checked++;
      }
      assert.ok(checked > 50);
    });

    test('S-05 مجموع الفصول يساوي مجموع الفترة كلها، ولا تُحسب حركة مرتين عند الحدود', async () => {
      await ok('POST', '/api/treasury/expenses', { category: 'rent', amount: 40_000, date: '2025-03-31', note: 'كراء' });
      await ok('POST', '/api/treasury/expenses', { category: 'salaries', amount: 123_457, date: '2025-04-01', note: 'أجور' });
      const get = (from: string, to: string) => ok('GET', `/api/treasury/overview?from=${from}&to=${to}`);
      const quarters = [];
      for (const y of [2025, 2026]) for (const [a, b] of [['01-01', '03-31'], ['04-01', '06-30'], ['07-01', '09-30'], ['10-01', '12-31']]) quarters.push(await get(`${y}-${a}`, `${y}-${b}`));
      const whole = await get('2025-01-01', '2026-12-31');
      const figures = (t: any) => [t.inflows.collectedStudyGross, t.inflows.collectedTvaPortion, t.inflows.collectedStudyNetHt, t.outflows.totalOfficeExpenses, t.result.netCashInBox, t.tvaSummary.totalCollectedTvaInPeriod];
      assert.deepEqual(quarters.map(figures).reduce((a, b) => a.map((v, i) => v + b[i])), figures(whole));
      assert.equal(quarters[0].outflows.totalOfficeExpenses, 40_000);
      assert.equal(quarters[1].outflows.totalOfficeExpenses, 123_457);
      const q1 = book.flatMap((r) => r.payments).filter((p) => p.date >= '2025-01-01' && p.date <= '2025-03-31').reduce((a, p) => a + p.amount, 0);
      assert.equal(quarters[0].inflows.collectedStudyGross, q1);
    });

    test('S-06 الربحية: HT ناقص نصيب المشطوب', async () => {
      const r = await ok('GET', '/api/projects-management/profitability');
      for (const row of book) {
        const want = bill(row.terms);
        const line = r.projects.find((x: any) => x.fileId === row.id);
        const lost = want.ttc ? halfUp([BigInt(row.writtenOff) * BigInt(want.ht), BigInt(want.ttc)]) : 0;
        assert.equal(line.officeStudyRevenueHT, want.ht - lost, JSON.stringify(row.terms));
      }
      const sum = (k: string) => r.projects.reduce((a: number, x: any) => a + x[k], 0);
      assert.deepEqual([r.kpis.totalRevenueHT, r.kpis.totalCost, r.kpis.totalNetProfit], [sum('officeRevenueHT'), sum('totalCost'), sum('netProfit')]);
      assert.equal(r.servicesRanking.reduce((a: number, x: any) => a + x.netProfit, 0), r.kpis.totalNetProfit);
    });
  });

  test('S-07 ورشة كاملة محسوبة باليد على أسس الأتعاب الأربعة', async () => {
    // Owner paid 3,000,000 and took back 150,000; 1,234,567 spent, 34,567 returned by a supplier; fee drawn 60,000
    const run = async (snapshot: Record<string, unknown>, extra = {}) => {
      const f = await workshop(snapshot, { contractValue: 2_500_000, startDate: '2026-01-15', endDate: '2026-04-20', ...extra });
      await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
      for (const r of [
        await deposit(f.id, 1_800_000), await deposit(f.id, 1_200_000), await expense(f.id, 1_234_567),
        await expense(f.id, 34_567, { type: 'refund' }), await withdraw(f.id, 60_000), await ownerRefund(f.id, 150_000),
      ]) assert.ok(r.status < 300, JSON.stringify(r.body));
      const s = await fund(f.id);
      assert.deepEqual([s.totalDeposits, s.constructionExpenses, s.withdrawnOfficeFee, s.actualCashInFund], [2_850_000, 1_200_000, 60_000, 1_590_000]);
      assert.equal(s.deferredOfficeFee, s.accruedOfficeFee - 60_000);
      assert.equal(s.netAvailableForConstruction, 2_850_000 - 1_200_000 - Math.max(s.accruedOfficeFee, 60_000));
      return s.accruedOfficeFee;
    };
    assert.equal(await run({ value: 12.5, percentageBasis: 'actual_expenses' }), 150_000);
    assert.equal(await run({ value: 8, percentageBasis: 'contract_value' }), 200_000);
    assert.equal(await run({ value: 7, percentageBasis: 'owner_funds_received' }), 199_500);
    assert.equal(await run({ pricingMethod: 'monthly', value: 55_000, monthlyAmount: 55_000 }), 220_000); // 15/1, 15/2, 15/3, 15/4
  });

  test('S-08 عدّ الأشهر: 4000 فترة عشوائية مقابل عدّ مباشر لتواريخ الذكرى', () => {
    const rnd = random(5);
    const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
    /** Same day k months later, or the last day of a shorter month. */
    const anniversary = (start: string, k: number) => {
      const [y, m, d] = start.split('-').map(Number);
      const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
      return iso(Date.UTC(y, m - 1 + k, Math.min(d, last)));
    };
    for (let i = 0; i < 4000; i++) {
      const start = iso(Date.UTC(2023, 0, 1) + Math.floor(rnd() * 1100) * 86_400_000);
      const end = iso(Date.parse(start) + Math.floor(rnd() * 800) * 86_400_000);
      let full = 0;
      while (anniversary(start, full + 1) <= end) full++;
      assert.equal(calculateWorkshopMonths(start, end, 'full_months_only'), full, `${start} → ${end}`);
      assert.equal(calculateWorkshopMonths(start, end, 'started_month'), full + 1, `${start} → ${end}`);
    }
    assert.equal(calculateWorkshopMonths('2026-02-01', '2026-01-31'), 0);
  });

  test('S-09 تكلفة الفريق والمصاريف المباشرة في الربحية محسوبة باليد', async () => {
    await ok('PATCH', `/api/users/${userId('architect')}/cost-profile`, { monthlyCostDzd: 88_000, standardMonthlyHours: 176 }); // 500 DA/h
    const f = await office({ ownerId: userId('architect') }); // 100,000 DA
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    db.get().tasks = db.get().tasks.filter((t) => t.fileId !== f.id);
    await ok('POST', `/api/files/${f.id}/tasks`, { title: 'رسم', ownerId: userId('architect'), actualHours: 12.5, status: 'done' });
    await ok('POST', `/api/files/${f.id}/office-costs`, { category: 'other', title: 'طباعة', amount: 3_750, date: D });
    const line = (await ok('GET', '/api/projects-management/profitability')).projects.find((x: any) => x.fileId === f.id);
    assert.deepEqual([line.internalTeamCost, line.directCostsTotal, line.netProfit, line.marginPercent], [6_250, 3_750, 90_000, 90]);
  });

  test('S-10 نزاع ثم حل: الباقي لا يضيع ولا يتضاعف بين المستحقات والمجمد', async () => {
    const f = await office();
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await pay(f.id, 30_000);
    const where = async () => {
      const { claims } = await ok('GET', '/api/treasury/overview');
      const find = (l: any[], k: string) => l.find((x) => x.fileId === f.id)?.[k] ?? 0;
      return [find(claims.activeStudyFiles, 'remainingBalance'), find(claims.frozenDisputeFiles, 'claimAmount')];
    };
    assert.deepEqual(await where(), [70_000, 0]);
    await ok('POST', `/api/files/${f.id}/dispute-close`, { reason: 'خلاف' });
    assert.deepEqual(await where(), [0, 70_000]);
    await ok('POST', `/api/files/${f.id}/dispute-reopen`, { resolutionNote: 'صلح' });
    assert.deepEqual(await where(), [70_000, 0]);
  });

  test('S-11 المبلغ بالحروف على الوصولات: قراءته تعيد الرقم نفسه، بالعربية والفرنسية', () => {
    const arabic: Record<string, number> = {
      واحد: 1, اثنان: 2, اثنا: 2, أحد: 1, ثلاثة: 3, أربعة: 4, خمسة: 5, ستة: 6, سبعة: 7, ثمانية: 8, تسعة: 9, عشرة: 10, عشر: 10,
      عشرون: 20, ثلاثون: 30, أربعون: 40, خمسون: 50, ستون: 60, سبعون: 70, ثمانون: 80, تسعون: 90,
      مائة: 100, مائتان: 200, ثلاثمائة: 300, أربعمائة: 400, خمسمائة: 500, ستمائة: 600, سبعمائة: 700, ثمانمائة: 800, تسعمائة: 900,
    };
    const scales: Record<string, [number, number?]> = {
      ألف: [1e3], آلاف: [1e3], ألفان: [1e3, 2], مليون: [1e6], ملايين: [1e6], مليونان: [1e6, 2], مليار: [1e9], مليارات: [1e9], ملياران: [1e9, 2],
    };
    const readArabic = (words: string) => {
      let total = 0;
      let group = 0;
      for (const raw of words.split(' ')) {
        const w = raw in arabic || raw in scales ? raw : raw.replace(/^و/, '');
        if (w in scales) {
          total += (scales[w][1] ?? (group || 1)) * scales[w][0];
          group = 0;
        } else {
          assert.ok(w in arabic, `unknown word ${w} in ${words}`);
          group += arabic[w];
        }
      }
      return total + group;
    };
    const french: Record<string, number> = {
      un: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12, treize: 13, quatorze: 14,
      quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60,
    };
    const readFrench = (words: string) => {
      let total = 0;
      let group = 0;
      for (const raw of words.split(/[ -]/).filter((w) => w !== 'et')) {
        const w = raw.replace(/^(vingt|cent|million|milliard)s$/, '$1');
        if (w === 'mille' || w === 'million' || w === 'milliard') {
          total += (group || 1) * { mille: 1e3, million: 1e6, milliard: 1e9 }[w];
          group = 0;
        } else if (w === 'cent') group = (group || 1) * 100;
        else if (w === 'vingt' && group % 100 === 4) group += 76; // quatre-vingt
        else {
          assert.ok(w in french, `unknown word ${w} in ${words}`);
          group += french[w];
        }
      }
      return total + group;
    };
    const rnd = random(3);
    const values = Array.from({ length: 1100 }, (_, i) => i + 1);
    for (let i = 0; i < 4000; i++) values.push(1 + Math.floor(10 ** (rnd() * 9.9)));
    for (const v of values) {
      assert.equal(readArabic(integerToArabicWords(v)), v, integerToArabicWords(v));
      assert.equal(readFrench(integerToFrenchWords(v)), v, integerToFrenchWords(v));
    }
  });

  describe('السلوك الحالي للافتراضات التي تنتظر التأكيد', () => {
    const profit = async (id: string) => (await ok('GET', '/api/projects-management/profitability')).projects.find((x: any) => x.fileId === id);

    test('S-20 ملحق يغيّر طريقة المتابعة يسري على كل ما سبقه، لا من تاريخه فقط', async () => {
      const f = await workshop({ value: 10 }, { startDate: dayOffset(-100) });
      await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
      await deposit(f.id, 3_000_000);
      await expense(f.id, 1_000_000);
      assert.equal((await fund(f.id)).accruedOfficeFee, 100_000);
      const change = (snapshot: Record<string, unknown>) => ok('POST', `/api/files/${f.id}/addenda`, { type: 'method_change', reason: 'اتفاق جديد', newServiceSnapshot: { serviceName: 'متابعة', ...snapshot } });
      await change({ pricingMethod: 'percentage', value: 15, percentageBasis: 'actual_expenses' });
      assert.equal((await fund(f.id)).accruedOfficeFee, 150_000);
      await change({ pricingMethod: 'monthly', value: 30_000, monthlyAmount: 30_000 });
      assert.equal((await fund(f.id)).accruedOfficeFee, 120_000, 'four started months since the start, the percentage is gone');
    });

    test('S-21 ساعات تقديرية لمهمة لم تبدأ تُحسب تكلفة من الآن', async () => {
      const f = await office({ ownerId: userId('architect') });
      await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
      db.get().tasks = db.get().tasks.filter((t) => t.fileId !== f.id);
      await ok('POST', `/api/files/${f.id}/tasks`, { title: 'لاحقًا', ownerId: userId('architect'), estimatedHours: 40 });
      assert.equal((await profit(f.id)).internalTeamCost, 20_000);
    });

    test('S-22 ملف ملغى احتفظ المكتب بدفعته: تدخل الخزينة ولا تدخل الربحية', async () => {
      const f = await office();
      await pay(f.id, 40_000);
      await ok('PATCH', `/api/files/${f.id}`, { status: 'closed', closeReason: 'project_stopped', settleOfficeFeeToPaid: true });
      assert.ok((await ok('GET', '/api/treasury/overview')).inflows.items.some((x: any) => x.fileId === f.id && x.grossAmount === 40_000));
      assert.equal(await profit(f.id), undefined);
    });

    test('S-23 «الأشهر الكاملة فقط»: من 1 جانفي إلى 30 جوان = 5 أشهر، وإلى 1 جويلية = 6', () => {
      assert.equal(calculateWorkshopMonths('2026-01-01', '2026-06-30', 'full_months_only'), 5);
      assert.equal(calculateWorkshopMonths('2026-01-01', '2026-07-01', 'full_months_only'), 6);
      assert.equal(calculateWorkshopMonths('2026-01-01', '2026-06-30', 'started_month'), 6);
      assert.equal(calculateWorkshopMonths('2026-01-01', '2026-07-01', 'started_month'), 7);
    });

    test('S-25 بعد حل النزاع تُحتسب أشهره في المتابعة الشهرية', async () => {
      const f = await workshop({ pricingMethod: 'monthly', value: 50_000, monthlyAmount: 50_000 }, { startDate: dayOffset(-170) });
      await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
      await ok('POST', `/api/files/${f.id}/dispute-close`, { reason: 'خلاف' });
      stored(f.id).disputeRecord!.disputedAt = `${dayOffset(-100)}T10:00:00.000Z`; // the dispute lasted 100 days
      const months = (until: string) => calculateWorkshopMonths(dayOffset(-170), until);
      assert.equal((await fund(f.id)).accruedOfficeFee, 50_000 * months(dayOffset(-100)), 'frozen meanwhile');
      await ok('POST', `/api/files/${f.id}/dispute-reopen`, { resolutionNote: 'صلح' });
      assert.equal((await fund(f.id)).accruedOfficeFee, 50_000 * months(dayOffset(0)));
      assert.ok(months(dayOffset(0)) - months(dayOffset(-100)) >= 3);
    });

    test('S-24 أتعاب متابعة الورشة تدخل الخزينة بلا TVA ولو كان الملف خاضعًا لها', async () => {
      const f = await workshop({ value: 10 }, { taxEnabled: true, taxRate: 19 });
      await deposit(f.id, 500_000);
      await expense(f.id, 200_000);
      await withdraw(f.id, 20_000);
      const line = (await ok('GET', '/api/treasury/overview')).inflows.items.find((x: any) => x.fileId === f.id);
      assert.deepEqual([line.grossAmount, line.netHtAmount, line.tvaAmount], [20_000, 20_000, 0]);
    });
  });

  // ---- proven deviations awaiting a decision ----
  test('S-90 خفض الأتعاب بعد التسديد ثم إرجاع الفارق: TVA المقبوضة تبقى TVA المبلغ المحتفظ به', { todo: 'قرار محاسبي' }, async () => {
    const f = await office({ taxEnabled: true, taxRate: 19 }); // 119,000 TTC
    await ok('PATCH', `/api/files/${f.id}`, { quoteStatus: 'accepted' });
    await pay(f.id, 119_000);
    await ok('POST', `/api/files/${f.id}/addenda`, { reason: 'تقليص', newArea: 50, newPricePerM2: 1000 }); // 59,500 TTC
    await ok('POST', `/api/files/${f.id}/refunds`, { amount: 59_500, date: D });
    const line = (await ok('GET', '/api/treasury/overview')).tvaSummary.files.find((x: any) => x.fileId === f.id);
    assert.deepEqual([line.collectedTtcInPeriod, line.collectedTvaInPeriod], [59_500, 9_500]);
  });

  test('S-91 مساحة × سعر عند نصف الدينار تمامًا: 50.23 × 1250 = 62787.5 ← 62788', { todo: 'قرار محاسبي' }, async () => {
    const wrong: string[] = [];
    for (const [area, price] of [['50.05', 650], ['50.23', 1250], ['50.41', 550]] as [string, number][]) {
      const f = await office({ area_m2: Number(area), price_per_m2: price });
      const want = bill({ area, price }).ttc;
      if (f.fee_total !== want) wrong.push(`${area}×${price}: ${f.fee_total} بدل ${want}`);
    }
    assert.deepEqual(wrong, []);
  });
});
