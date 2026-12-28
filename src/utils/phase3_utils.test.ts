import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  convertDzdToDisplayAmount,
  formatMoneyWithUnit,
} from './format.ts';
import {
  WORKSHOP_CHAPTER_PRESETS,
  resolveFundEntryChapter,
  resolveFundEntryCostType,
  computeChapterAnalytics,
  computeOwnerDepositsTimeline,
  computeContractorsSummary,
  buildWorkshopStorySnapshot,
} from './fund.ts';
import { FundEntry, Worker, FileItem, Task } from '../types/index.ts';

describe('Phase 3 Utilities: DZD/Centime, Chapters, Timeline & Contractors', () => {
  test('DZD <-> Centime conversion and formatting avoid float drift and format commas cleanly', () => {
    assert.equal(convertDzdToDisplayAmount(1500, 'dzd'), 1500);
    assert.equal(convertDzdToDisplayAmount(1500, 'centime'), 150000);
    assert.equal(convertDzdToDisplayAmount(19.99, 'centime'), 1999);

    assert.equal(formatMoneyWithUnit(50000, 'dzd'), '50,000 دج');
    assert.equal(formatMoneyWithUnit(50000, 'centime'), '5,000,000 سنتيم');
    assert.equal(
      formatMoneyWithUnit(50000, 'centime', { formalDecimals: true }),
      '5,000,000.00 سنتيم'
    );
    assert.equal(
      formatMoneyWithUnit(-2500, 'centime'),
      '-250,000 سنتيم'
    );
  });

  test('WORKSHOP_CHAPTER_PRESETS has 01..18 and legacy entries map backward-compatibly', () => {
    assert.equal(WORKSHOP_CHAPTER_PRESETS.length, 18);
    assert.equal(WORKSHOP_CHAPTER_PRESETS[0].code, '01');
    assert.equal(WORKSHOP_CHAPTER_PRESETS[17].code, '18');

    assert.equal(
      resolveFundEntryChapter({ category: 'materials' }).code,
      '02'
    );
    assert.equal(
      resolveFundEntryChapter({ category: 'labor' }).code,
      '06'
    );
    assert.equal(
      resolveFundEntryChapter({ category: 'other' }).code,
      '18'
    );
    assert.equal(
      resolveFundEntryChapter(
        { chapterCode: '19', category: 'materials' },
        [{ code: '19', name: 'تهيئة المسبح', isCustom: true }]
      ).name,
      'تهيئة المسبح'
    );

    assert.equal(resolveFundEntryCostType({ category: 'labor' }), 'labor');
    assert.equal(resolveFundEntryCostType({ category: 'materials' }), 'materials');
  });

  test('computeChapterAnalytics computes rank, percentages, labor/materials split, and largest item', () => {
    const entries: FundEntry[] = [
      {
        id: 'dep-1',
        fileId: 'f1',
        clientId: 'c1',
        type: 'deposit',
        amountMinor: 1000000,
        date: '2026-01-01',
        description: 'دفعة 1',
        feePercent: 10,
        feeMinor: 100000,
        executionMinor: 900000,
        createdBy: 'mgr',
        createdAt: '2026-01-01T10:00:00Z',
      },
      {
        id: 'dep-2',
        fileId: 'f1',
        clientId: 'c1',
        type: 'deposit',
        amountMinor: 500000,
        date: '2026-02-01',
        description: 'دفعة 2',
        feePercent: 10,
        feeMinor: 50000,
        executionMinor: 450000,
        createdBy: 'mgr',
        createdAt: '2026-02-01T10:00:00Z',
      },
      {
        id: 'exp-1',
        fileId: 'f1',
        clientId: 'c1',
        type: 'expense',
        category: 'materials',
        chapterCode: '08',
        costType: 'materials',
        amountMinor: 300000,
        date: '2026-02-05',
        description: 'نوافذ ألمنيوم',
        createdBy: 'mgr',
        createdAt: '2026-02-05T10:00:00Z',
      },
      {
        id: 'exp-2',
        fileId: 'f1',
        clientId: 'c1',
        type: 'expense',
        category: 'labor',
        chapterCode: '08',
        costType: 'labor',
        workerId: 'w1',
        amountMinor: 100000,
        date: '2026-02-06',
        description: 'تركيب الألمنيوم',
        createdBy: 'mgr',
        createdAt: '2026-02-06T10:00:00Z',
      },
      {
        id: 'exp-3',
        fileId: 'f1',
        clientId: 'c1',
        type: 'expense',
        category: 'materials',
        chapterCode: '11',
        costType: 'materials',
        amountMinor: 100000,
        date: '2026-02-10',
        description: 'طلاء جدران',
        createdBy: 'mgr',
        createdAt: '2026-02-10T10:00:00Z',
      },
      // Reversed item should be excluded
      {
        id: 'exp-rev-target',
        fileId: 'f1',
        clientId: 'c1',
        type: 'expense',
        category: 'other',
        chapterCode: '18',
        amountMinor: 999999,
        date: '2026-02-11',
        description: 'خطأ',
        createdBy: 'mgr',
        createdAt: '2026-02-11T10:00:00Z',
      },
      {
        id: 'rev-1',
        fileId: 'f1',
        clientId: 'c1',
        type: 'reversal',
        reversalOfId: 'exp-rev-target',
        amountMinor: 999999,
        date: '2026-02-11',
        description: 'عكس خطأ',
        createdBy: 'mgr',
        createdAt: '2026-02-11T11:00:00Z',
      },
    ];

    const timeline = computeOwnerDepositsTimeline(entries);
    assert.equal(timeline.length, 2);
    assert.equal(timeline[0].cumulativeMinor, 1000000);
    assert.equal(timeline[1].cumulativeMinor, 1500000);

    const chapters = computeChapterAnalytics(entries);
    assert.equal(chapters.length, 2);
    assert.equal(chapters[0].code, '08');
    assert.equal(chapters[0].rank, 1);
    assert.equal(chapters[0].totalActiveChapters, 2);
    assert.equal(chapters[0].subtotal, 400000);
    assert.equal(chapters[0].laborTotal, 100000);
    assert.equal(chapters[0].materialsTotal, 300000);
    assert.equal(chapters[0].percentOfSpent, 80);
    assert.equal(chapters[0].itemsCount, 2);
    assert.equal(chapters[0].largestItem?.description, 'نوافذ ألمنيوم');
    assert.equal(chapters[0].largestItem?.amountMinor, 300000);
    assert.equal(chapters[0].items[0].percentOfChapter, 75);
    assert.equal(chapters[0].items[1].percentOfChapter, 25);

    assert.equal(chapters[1].code, '11');
    assert.equal(chapters[1].rank, 2);
    assert.equal(chapters[1].percentOfSpent, 20);

    const workers: Worker[] = [
      {
        id: 'w1',
        name: 'عمر نجار ألمنيوم',
        trade: 'carpenter',
        phone: '0550112233',
        isActive: true,
        createdAt: '2026-01-01T00:00:00Z',
      },
    ];
    const files: FileItem[] = [
      {
        id: 'f1',
        code: 'WRK-1',
        clientId: 'c1',
        propertyId: 'p1',
        title: 'ورشة',
        kind: 'workshop',
        serviceType: 'follow_up',
        study_source: 'our_office',
        pricingMode: 'percentage',
        area_m2: 200,
        fee_total: null,
        quoteStatus: 'accepted',
        status: 'in_progress',
        permitTracking: { status: 'not_deposited' },
        qualityChecklist: [],
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ];
    const tasks: Task[] = [
      {
        id: 't1',
        fileId: 'f1',
        title: 'تركيب الواجهات',
        contractorId: 'w1',
        chapterCode: '08',
        status: 'done',
        publishedToClient: false,
        createdAt: '2026-01-02T00:00:00Z',
      },
      {
        id: 't2',
        fileId: 'f1',
        title: 'ضبط الأقفال',
        contractorId: 'w1',
        chapterCode: '08',
        status: 'todo',
        publishedToClient: false,
        createdAt: '2026-01-03T00:00:00Z',
      },
    ];

    const cSummary = computeContractorsSummary(workers, files, entries, tasks);
    assert.equal(cSummary[0].projectsCount, 1);
    assert.equal(cSummary[0].totalPaidMinor, 100000);
    assert.equal(cSummary[0].laborPaidMinor, 100000);
    assert.equal(cSummary[0].tasksTotal, 2);
    assert.equal(cSummary[0].tasksCompleted, 1);
    assert.equal(cSummary[0].completionPercent, 50);

    const story = buildWorkshopStorySnapshot(files[0], entries, tasks);
    assert.equal(story.summary.totalReceived, 1500000);
    assert.equal(story.summary.totalSpent, 500000);
    assert.equal(story.tasksProgress.percent, 50);
    assert.equal(story.chapters.length, 2);
  });
});
