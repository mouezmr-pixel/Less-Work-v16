import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { numberToArabicWordsDZD } from './tafqeet.ts';
import { formatNumber } from './format.ts';
import {
  getPaymentDueStatus,
  normalizeWhatsAppPhone,
  buildPaymentWhatsAppUrl,
} from './paymentReminders.ts';
import { computeMarketingAnalytics, normalizeReferrerTag } from './marketing.ts';
import { Client, FileItem } from '../types/index.ts';

describe('Phase 2 Utilities: Tafqeet, Payment Reminders & Marketing', () => {
  test('numberToArabicWordsDZD converts integer and decimal DZD values accurately', () => {
    assert.equal(numberToArabicWordsDZD(0), 'صفر دينار جزائري');
    assert.equal(numberToArabicWordsDZD(50000), 'خمسون ألف دينار جزائري');
    assert.equal(numberToArabicWordsDZD(1000), 'ألف دينار جزائري');
    assert.equal(numberToArabicWordsDZD(2000), 'ألفان دينار جزائري');
    assert.equal(
      numberToArabicWordsDZD(1250000),
      'مليون ومائتان وخمسون ألف دينار جزائري'
    );
    assert.equal(
      numberToArabicWordsDZD('50,000.50'),
      'خمسون ألف دينار جزائري وخمسون سنتيماً'
    );
    assert.equal(numberToArabicWordsDZD(-150), 'ناقص مائة وخمسون دينار جزائري');
  });

  test('formatNumber re-exports & formats comma thousands without spaces', () => {
    assert.equal(formatNumber(50000), '50,000');
    assert.equal(formatNumber(-10000000), '-10,000,000');
  });

  test('getPaymentDueStatus classifies none, overdue, due_today, upcoming_3d, and scheduled', () => {
    const refToday = new Date(Date.UTC(2026, 4, 10)); // 2026-05-10

    assert.equal(getPaymentDueStatus(0, '2026-05-10', refToday).status, 'none');
    assert.equal(getPaymentDueStatus(50000, null, refToday).status, 'none');

    const overdue = getPaymentDueStatus(50000, '2026-05-08', refToday);
    assert.equal(overdue.status, 'overdue');
    assert.equal(overdue.daysUntil, -2);
    assert.match(overdue.label, /متأخر/);

    const dueToday = getPaymentDueStatus(50000, '2026-05-10', refToday);
    assert.equal(dueToday.status, 'due_today');
    assert.equal(dueToday.daysUntil, 0);

    const upcoming3d = getPaymentDueStatus(50000, '2026-05-13', refToday);
    assert.equal(upcoming3d.status, 'upcoming_3d');
    assert.equal(upcoming3d.daysUntil, 3);

    const scheduled = getPaymentDueStatus(50000, '2026-05-20', refToday);
    assert.equal(scheduled.status, 'scheduled');
    assert.equal(scheduled.daysUntil, 10);
  });

  test('normalizeWhatsAppPhone handles Algerian local and international phone formats', () => {
    assert.equal(normalizeWhatsAppPhone('0550 12 34 56'), '213550123456');
    assert.equal(normalizeWhatsAppPhone('+213 661 22 33 44'), '213661223344');
    assert.equal(normalizeWhatsAppPhone('0033 6 12 34 56 78'), '33612345678');
    assert.equal(normalizeWhatsAppPhone(''), null);
    assert.equal(normalizeWhatsAppPhone('abc'), null);
  });

  test('buildPaymentWhatsAppUrl generates properly encoded wa.me URL', () => {
    const url = buildPaymentWhatsAppUrl({
      phone: '0550 12 34 56',
      clientName: 'كريم بن علي',
      projectTitle: 'فيلا حيدرة',
      fileCode: 'ARCH-2026-009',
      remainingAmount: 75000,
      dueDate: '2026-05-10',
      dueStatus: 'due_today',
      officeName: 'Less Work',
    });
    assert.ok(url);
    assert.ok(url.startsWith('https://wa.me/213550123456?text='));
    const decoded = decodeURIComponent(url.split('?text=')[1]);
    assert.match(decoded, /كريم بن علي/);
    assert.match(decoded, /ARCH-2026-009/);
    assert.match(decoded, /75,000/);
    assert.match(decoded, /Less Work/);

    assert.equal(
      buildPaymentWhatsAppUrl({ phone: '', remainingAmount: 1000 }),
      null
    );
  });

  test('computeMarketingAnalytics groups channels & referrers and masks finance when includeFinance=false', () => {
    assert.equal(normalizeReferrerTag('  م.   سليم  '), 'م. سليم');

    const clients: Client[] = [
      {
        id: 'c1',
        name: 'زبون 1',
        phone: '0550000001',
        status: 'client',
        acquisitionChannel: 'referral',
        referrerTag: '  م. سليم  ',
        createdAt: '2026-01-10T10:00:00Z',
        updatedAt: '2026-01-10T10:00:00Z',
      },
      {
        id: 'c2',
        name: 'زبون 2',
        phone: '0550000002',
        status: 'client',
        acquisitionChannel: 'referral',
        referrerTag: 'م. سليم',
        createdAt: '2026-02-15T10:00:00Z',
        updatedAt: '2026-02-15T10:00:00Z',
      },
      {
        id: 'c3',
        name: 'زبون 3',
        phone: '0550000003',
        status: 'client',
        acquisitionChannel: 'social_media',
        acquisitionPlatform: 'Instagram',
        createdAt: '2026-03-01T10:00:00Z',
        updatedAt: '2026-03-01T10:00:00Z',
      },
    ];

    const files: FileItem[] = [
      {
        id: 'f1',
        code: 'A-1',
        clientId: 'c1',
        propertyId: 'p1',
        title: 'مشروع 1',
        kind: 'office',
        serviceType: 'building_permit',
        study_source: 'our_office',
        pricingMode: 'fixed',
        area_m2: 200,
        fee_total: 120000,
        quoteStatus: 'accepted',
        status: 'in_progress',
        permitTracking: { status: 'not_deposited' },
        qualityChecklist: [],
        createdAt: '2026-01-10T10:00:00Z',
        updatedAt: '2026-01-10T10:00:00Z',
      },
      {
        id: 'f2',
        code: 'A-2',
        clientId: 'c2',
        propertyId: 'p2',
        title: 'مشروع 2',
        kind: 'office',
        serviceType: 'building_permit',
        study_source: 'our_office',
        pricingMode: 'fixed',
        area_m2: 150,
        fee_total: 80000,
        quoteStatus: 'draft', // not accepted -> excluded from approved revenue
        status: 'closed',
        permitTracking: { status: 'completed' },
        qualityChecklist: [],
        createdAt: '2026-02-15T10:00:00Z',
        updatedAt: '2026-02-15T10:00:00Z',
      },
    ];

    const withFinance = computeMarketingAnalytics(clients, files, true);
    assert.equal(withFinance.kpis.totalClientsCount, 3);
    assert.equal(withFinance.kpis.trackedClientsCount, 3);
    assert.equal(withFinance.kpis.referralClientsCount, 2);
    assert.equal(withFinance.kpis.totalApprovedContractMinor, 120000);
    assert.equal(withFinance.referrers.length, 1);
    assert.equal(withFinance.referrers[0].referrerTag, 'م. سليم');
    assert.equal(withFinance.referrers[0].clientsCount, 2);
    assert.equal(withFinance.referrers[0].filesCount, 2);
    assert.equal(withFinance.referrers[0].activeFilesCount, 1);
    assert.equal(withFinance.referrers[0].settledFilesCount, 1);
    assert.equal(withFinance.referrers[0].totalApprovedFeesMinor, 120000);

    const masked = computeMarketingAnalytics(clients, files, false);
    assert.equal(masked.kpis.totalApprovedContractMinor, null);
    assert.equal(masked.referrers[0].totalApprovedFeesMinor, null);
    for (const ch of masked.channels) {
      assert.equal(ch.totalApprovedFeesMinor, null);
    }
  });
});
