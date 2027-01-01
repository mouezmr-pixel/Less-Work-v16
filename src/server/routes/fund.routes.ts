import type { Express } from 'express';
import { Request, Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import {
  getBlobStore,
  blobKeyFor,
  parseImageDataUrl,
  signReceiptUrl,
  verifyReceiptSignature,
} from '../blobstore/index.ts';
import { accountingDateOfChange, toMinorUnits, validateMovementDate, getAlgeriaTodayIso } from '../../utils/money.ts';
import { Worker, FundEntry, WorkerTrade } from '../../types/index.ts';
import {
  computeFundSummary,
  resolveFundEntries,
  calculateDepositSplit,
  getNextVoucherNo,
  getAllFileChapters,
  computeChapterAnalytics,
  computeContractorsSummary,
  computeContractorDetail,
  normalizeChapterCode,
  resolveFundEntryChapter,
  resolveFundEntryCostType,
  WORKER_TRADES,
  STORE_CATEGORIES,
} from '../../utils/fund.ts';
import { formatMoneyLTR } from '../../utils/format.ts';
import { AuthenticatedRequest, authMiddleware, requireRoles, readIdempotencyKey, confirmDurable } from './shared.ts';
import { fundChangeError, depositLeavesDeficit, ownerRefundable, lockedFileError } from '../fundGuards.ts';
import { hasOpenFund } from '../../utils/rules.ts';

/** Stores a receipt image (validated data URL) in the blob store and returns its key and MIME type. */
async function storeReceiptPhoto(entryId: string, dataUrl: string): Promise<{ key: string; mime: string }> {
  const parsed = parseImageDataUrl(dataUrl);
  if (!parsed) throw new Error('Invalid receipt image');
  const key = blobKeyFor('receipts', entryId);
  await getBlobStore().put(key, parsed.buffer, parsed.mime);
  return { key, mime: parsed.mime };
}

/** What clients receive for a fund entry: receipts held in the blob store become short-lived signed URLs. */
function presentFundEntry<T extends FundEntry>(entry: T): T {
  if (!entry.receiptPhotoKey) return entry;
  const { receiptPhotoKey: _key, receiptPhotoMime: _mime, ...rest } = entry as any;
  return { ...rest, receiptPhotoUrl: signReceiptUrl(entry.id) } as T;
}

/** Receipt photos arrive as small inline images (no external URLs, no huge strings); they are then moved to the blob store. */
function isValidReceiptPhoto(v: unknown): boolean {
  if (v === undefined || v === null || v === '') return true;
  if (typeof v !== 'string') return false;
  if (v.length > 700_000) return false; // ~520KB decoded
  return /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(v);
}

// The office may only take fees already earned and not yet withdrawn, and never more than the cash in the fund.
function withdrawalError(entries: FundEntry[], file: any, amount: number): string | null {
  const x = computeFundSummary(entries, { file, monthCountingMethod: db.get().settings.monthCountingMethod });
  const max = Math.max(0, Math.min(x.accruedOfficeFee - x.withdrawnOfficeFee, x.actualCashInFund));
  return amount > max ? `المبلغ يتجاوز المتاح للسحب: ${formatMoneyLTR(max)}` : null;
}

const VALID_TRADES = [...WORKER_TRADES, ...STORE_CATEGORIES] as WorkerTrade[];

export function registerFundRoutes(app: Express): void {
  // =============================================================
  // Project Fund Ledger (دفتر المشروع)
  // Separate from office fee ledger. Append-only, reversal only.
  // =============================================================

  // GET /api/files/:id/fund
  app.get(
    '/api/files/:id/fund',
    authMiddleware,
    requireRoles(['manager', 'finance', 'workshop_lead']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      data.fundEntries = data.fundEntries || [];
      const entries = data.fundEntries.filter((e) => e.fileId === file.id);
      const summary = computeFundSummary(entries, { file, monthCountingMethod: db.get().settings.monthCountingMethod });
      const chapters = getAllFileChapters(file.fundChapters, data.settings.defaultWorkshopChapters, { entries });
      const chaptersAnalytics = computeChapterAnalytics(
        entries,
        file.fundChapters,
        data.settings.defaultWorkshopChapters
      );

      res.json({ entries: resolveFundEntries(entries).map(presentFundEntry), summary, chapters, chaptersAnalytics });
    }
  );

  // PUT /api/files/:id/fund/chapters (add or rename custom chapter)
  app.put(
    '/api/files/:id/fund/chapters',
    authMiddleware,
    requireRoles(['manager', 'finance', 'workshop_lead']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const { code, name } = req.body;
      const normCode = normalizeChapterCode(code);
      if (!normCode) {
        return res.status(400).json({ error: 'رقم الفصل مطلوب (مثال: 19)' });
      }
      if (!name || !String(name).trim()) {
        return res.status(400).json({ error: 'اسم فصل الأشغال مطلوب' });
      }

      const cleanName = String(name).trim();
      const existingCustom = Array.isArray(file.fundChapters) ? [...file.fundChapters] : [];
      const idx = existingCustom.findIndex((c) => normalizeChapterCode(c.code) === normCode);
      if (idx >= 0) {
        existingCustom[idx] = { code: normCode, name: cleanName, isCustom: true };
      } else {
        existingCustom.push({ code: normCode, name: cleanName, isCustom: true });
      }
      file.fundChapters = existingCustom;
      file.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تحديث فصول الأشغال',
        req.user!.displayName,
        `تحديث/إضافة فصل الأشغال ${normCode}: ${cleanName}`
      );

      res.json({
        chapters: getAllFileChapters(file.fundChapters, data.settings.defaultWorkshopChapters),
      });
    }
  );

  // POST /api/files/:id/fund/deposits (دفعة مالك)
  app.post(
    '/api/files/:id/fund/deposits',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });
      if (!hasOpenFund(file)) {
        return res.status(400).json({ error: 'صندوق الورشة غير مفعّل على هذا الملف' });
      }
      const locked = lockedFileError(file);
      if (locked) return res.status(400).json({ error: locked });

      const idem = readIdempotencyKey(req);
      if (idem.invalid) return res.status(400).json({ error: 'Idempotency-Key غير صالح' });
      if (idem.key) {
        const existing = (data.fundEntries || []).find((e) => e.fileId === file.id && e.idempotencyKey === idem.key);
        if (existing) return res.status(200).json(presentFundEntry(existing));
      }

      const { date, description, remittedBy, paymentMethod } = req.body;
      const amountMinor = toMinorUnits(req.body.amountMinor || req.body.amount);

      if (amountMinor <= 0) {
        return res.status(400).json({ error: 'يجب أن يكون مبلغ الدفعة أكبر من الصفر' });
      }
      if (!date || !description || typeof description !== 'string' || !description.trim()) {
        return res.status(400).json({ error: 'تاريخ ووصف الدفعة مطلوبان' });
      }
      const dateError = validateMovementDate(date).error;
      if (dateError) return res.status(400).json({ error: dateError });

      const newEntry: FundEntry = {
        id: `fund-dep-${crypto.randomUUID()}-${crypto.randomBytes(4).toString('hex')}`,
        fileId: file.id,
        clientId: file.clientId,
        type: 'deposit',
        amountMinor,
        date,
        description: description.trim(),
        remittedBy: remittedBy && typeof remittedBy === 'string' ? remittedBy.trim() || undefined : undefined,
        paymentMethod: paymentMethod && typeof paymentMethod === 'string' ? paymentMethod.trim() || undefined : undefined,
        feePercent: 0,
        feeMinor: 0,
        executionMinor: amountMinor,
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
        ...(idem.key ? { idempotencyKey: idem.key } : {}),
      };

      data.fundEntries = data.fundEntries || [];
      data.fundEntries.unshift(newEntry);
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تسجيل إيداع في دفتر المشروع',
        req.user!.displayName,
        `إيداع مالك بمبلغ ${formatMoneyLTR(amountMinor)} - ${description}`
      );

      if (!(await confirmDurable(res))) return;
      res.status(201).json(newEntry);
    }
  );

  // POST /api/files/:id/fund/owner-refunds (إرجاع فائض السيولة للمالك)
  app.post(
    '/api/files/:id/fund/owner-refunds',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const idem = readIdempotencyKey(req);
      if (idem.invalid) return res.status(400).json({ error: 'Idempotency-Key غير صالح' });
      if (idem.key) {
        const existing = (data.fundEntries || []).find(
          (e) => e.fileId === file.id && e.idempotencyKey === idem.key
        );
        if (existing) return res.status(200).json(presentFundEntry(existing));
      }

      const { date, description, paymentMethod } = req.body;
      const amountMinor = toMinorUnits(req.body.amountMinor || req.body.amount);

      if (amountMinor <= 0) {
        return res.status(400).json({ error: 'يجب أن يكون مبلغ الإرجاع أكبر من الصفر' });
      }
      if (!date || !description || typeof description !== 'string' || !description.trim()) {
        return res.status(400).json({ error: 'تاريخ ووصف إرجاع الفائض للمالك مطلوبان' });
      }
      const dateError = validateMovementDate(date).error;
      if (dateError) return res.status(400).json({ error: dateError });

      const fileEntries = (data.fundEntries || []).filter((e) => e.fileId === file.id);
      const summaryBefore = computeFundSummary(fileEntries, { file, monthCountingMethod: data.settings.monthCountingMethod });
      if (amountMinor > ownerRefundable(summaryBefore)) {
        return res.status(400).json({
          error: `لا يمكن إرجاع مبلغ (${formatMoneyLTR(amountMinor)}) يتجاوز الفائض المتاح للمالك (${formatMoneyLTR(ownerRefundable(summaryBefore))}) بعد خصم ديون الموردين`,
        });
      }

      const newEntry: FundEntry = {
        id: `fund-oref-${crypto.randomUUID()}-${crypto.randomBytes(4).toString('hex')}`,
        fileId: file.id,
        clientId: file.clientId,
        type: 'owner_refund',
        amountMinor,
        date,
        description: description.trim(),
        paymentMethod: paymentMethod && typeof paymentMethod === 'string' ? paymentMethod.trim() || undefined : undefined,
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
        ...(idem.key ? { idempotencyKey: idem.key } : {}),
      };

      data.fundEntries = data.fundEntries || [];
      data.fundEntries.unshift(newEntry);
      db.save();

      db.logAudit(
        'file',
        file.id,
        'إرجاع فائض السيولة للمالك',
        req.user!.displayName,
        `إرجاع فائض للمالك بمبلغ ${formatMoneyLTR(amountMinor)}${newEntry.paymentMethod ? ` [${newEntry.paymentMethod}]` : ''} - ${newEntry.description}`
      );

      if (!(await confirmDurable(res))) return;
      res.status(201).json(presentFundEntry(newEntry));
    }
  );

  // POST /api/files/:id/fund/office-withdrawals (اقتطاع أتعاب مكتب الدراسات)
  app.post(
    '/api/files/:id/fund/office-withdrawals',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const idem = readIdempotencyKey(req);
      if (idem.invalid) return res.status(400).json({ error: 'Idempotency-Key غير صالح' });
      if (idem.key) {
        const existing = (data.fundEntries || []).find(
          (e) => e.fileId === file.id && e.idempotencyKey === idem.key
        );
        if (existing) return res.status(200).json(presentFundEntry(existing));
      }

      const { date, description, paymentMethod } = req.body;
      const amountMinor = toMinorUnits(req.body.amountMinor || req.body.amount);

      if (amountMinor <= 0) {
        return res.status(400).json({ error: 'يجب أن يكون مبلغ الاقتطاع أكبر من الصفر' });
      }
      if (!date || !description || typeof description !== 'string' || !description.trim()) {
        return res.status(400).json({ error: 'تاريخ ووصف اقتطاع أتعاب المكتب مطلوبان' });
      }
      const dateError = validateMovementDate(date).error;
      if (dateError) return res.status(400).json({ error: dateError });

      const tooMuch = withdrawalError((data.fundEntries || []).filter((e) => e.fileId === file.id), file, amountMinor);
      if (tooMuch) return res.status(400).json({ error: tooMuch });

      const newEntry: FundEntry = {
        id: `fund-wdr-${crypto.randomUUID()}-${crypto.randomBytes(4).toString('hex')}`,
        fileId: file.id,
        clientId: file.clientId,
        type: 'office_withdrawal',
        amountMinor,
        date,
        description: description.trim(),
        paymentMethod: paymentMethod && typeof paymentMethod === 'string' ? paymentMethod.trim() || undefined : undefined,
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
        ...(idem.key ? { idempotencyKey: idem.key } : {}),
      };

      data.fundEntries = data.fundEntries || [];
      data.fundEntries.unshift(newEntry);
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تسجيل اقتطاع أتعاب مكتب الدراسات',
        req.user!.displayName,
        `اقتطاع أتعاب مكتب بمبلغ ${formatMoneyLTR(amountMinor)}${newEntry.paymentMethod ? ` [${newEntry.paymentMethod}]` : ''} - ${newEntry.description}`
      );

      if (!(await confirmDurable(res))) return;
      res.status(201).json(presentFundEntry(newEntry));
    }
  );

  // POST /api/files/:id/fund/expenses (مصروف أو مرتجع)
  app.post(
    '/api/files/:id/fund/expenses',
    authMiddleware,
    requireRoles(['manager', 'finance', 'workshop_lead']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const idem = readIdempotencyKey(req);
      if (idem.invalid) return res.status(400).json({ error: 'Idempotency-Key غير صالح' });
      if (idem.key) {
        const existing = (data.fundEntries || []).find((e) => e.fileId === file.id && e.idempotencyKey === idem.key);
        if (existing) return res.status(200).json(presentFundEntry(existing));
      }

      const {
        type = 'expense',
        category: rawCategory,
        chapterCode: rawChapterCode,
        costType: rawCostType,
        unit: rawUnit,
        quantity: rawQuantity,
        unitPrice: rawUnitPrice,
        date,
        description,
        workerId: rawWorkerId,
        receiptPhotoUrl,
        isCreditPurchase: rawIsCredit,
        agreedTotalAmount: rawAgreedTotal,
        settlementOfEntryId: rawSettlementOfId,
      } = req.body;
      let { voucherNo } = req.body;
      let workerId = rawWorkerId;

      if (rawQuantity !== undefined && rawQuantity !== '' && (!Number.isFinite(Number(rawQuantity)) || Number(rawQuantity) <= 0)) {
        return res.status(400).json({ error: 'الكمية يجب أن تكون رقماً موجباً أكبر من الصفر' });
      }
      if (rawUnitPrice !== undefined && rawUnitPrice !== '' && (!Number.isFinite(Number(rawUnitPrice)) || Number(rawUnitPrice) <= 0)) {
        return res.status(400).json({ error: 'سعر الوحدة يجب أن يكون رقماً موجباً أكبر من الصفر' });
      }

      const parsedQty =
        rawQuantity !== undefined && rawQuantity !== '' && !isNaN(Number(rawQuantity))
          ? Number(rawQuantity)
          : undefined;
      const parsedUnitPrice =
        rawUnitPrice !== undefined && rawUnitPrice !== '' && !isNaN(Number(rawUnitPrice))
          ? Number(rawUnitPrice)
          : undefined;

      const isCreditPurchase = Boolean(rawIsCredit);
      const agreedTotalAmount = isCreditPurchase ? toMinorUnits(rawAgreedTotal) : undefined;
      const settlementOfEntryId =
        typeof rawSettlementOfId === 'string' && rawSettlementOfId.trim()
          ? rawSettlementOfId.trim()
          : undefined;

      const hasExplicitAmount =
        (req.body.amountMinor !== undefined && req.body.amountMinor !== '') ||
        (req.body.amount !== undefined && req.body.amount !== '');
      const rawAmountInput =
        req.body.amountMinor !== undefined && req.body.amountMinor !== ''
          ? req.body.amountMinor
          : req.body.amount !== undefined && req.body.amount !== ''
            ? req.body.amount
            : parsedQty !== undefined && parsedUnitPrice !== undefined
              ? parsedQty * parsedUnitPrice
              : 0;
      const amountMinor = toMinorUnits(rawAmountInput);
      const targetTotalMinor = isCreditPurchase ? agreedTotalAmount : amountMinor;
      if (
        parsedQty !== undefined &&
        parsedUnitPrice !== undefined &&
        (isCreditPurchase ? agreedTotalAmount !== undefined : hasExplicitAmount)
      ) {
        const expectedMinor = toMinorUnits(parsedQty * parsedUnitPrice);
        if (Math.abs(expectedMinor - (targetTotalMinor ?? 0)) > 1) {
          return res.status(400).json({ error: 'المبلغ الإجمالي لا يطابق الكمية × سعر الوحدة' });
        }
      }

      const fileEntries = resolveFundEntries((data.fundEntries || []).filter((e) => e.fileId === file.id));

      if (!hasOpenFund(file)) {
        return res.status(400).json({ error: 'صندوق الورشة غير مفعّل على هذا الملف' });
      }
      if (!settlementOfEntryId) {
        const locked = lockedFileError(file);
        if (locked) return res.status(400).json({ error: locked });
      }

      if (settlementOfEntryId) {
        if (type !== 'expense') {
          return res.status(400).json({ error: 'تسديد الدين متاح فقط كحركة مصروف' });
        }
        if (amountMinor <= 0) {
          return res.status(400).json({ error: 'يجب أن يكون مبلغ التسديد أكبر من الصفر' });
        }
        const parentEntry = fileEntries.find((e) => e.id === settlementOfEntryId);
        if (!parentEntry || parentEntry.type !== 'expense' || !parentEntry.isCreditPurchase) {
          return res.status(404).json({ error: 'المعاملة الآجلة الأصلية غير موجودة' });
        }
        const summaryBeforeSettlement = computeFundSummary(fileEntries, { file, monthCountingMethod: data.settings.monthCountingMethod });
        const debtInfo = summaryBeforeSettlement.entryDebtStatus?.[parentEntry.id];
        if (!debtInfo || debtInfo.remainingOnCommitment <= 0) {
          return res.status(400).json({ error: 'تم تسديد كامل هذا الدين مسبقاً' });
        }
        if (amountMinor > debtInfo.remainingOnCommitment) {
          return res.status(400).json({
            error: `مبلغ التسديد (${formatMoneyLTR(amountMinor)}) يتجاوز المتبقي في الذمة (${formatMoneyLTR(debtInfo.remainingOnCommitment)})`,
          });
        }
        // The settlement is paid to whoever the debt is owed to
        if (parentEntry.workerId) workerId = parentEntry.workerId;
      } else if (isCreditPurchase) {
        if (type !== 'expense') {
          return res.status(400).json({ error: 'الشراء/الاتفاق بالآجل متاح للمصاريف فقط' });
        }
        if (!workerId) {
          return res.status(400).json({ error: 'يجب تحديد المحل التجاري أو الحرفي في الشراء بالآجل' });
        }
        if (!agreedTotalAmount || agreedTotalAmount <= 0) {
          return res.status(400).json({ error: 'يجب أن يكون المبلغ الكلي للسلعة أو الاتفاق أكبر من الصفر' });
        }
        if (amountMinor < 0 || amountMinor >= agreedTotalAmount) {
          return res.status(400).json({ error: 'في الدفعة الجزئية يجب أن يكون المدفوع الآن بين 0 وأقل من المبلغ الكلي' });
        }
      } else if (amountMinor <= 0) {
        return res.status(400).json({ error: 'يجب أن يكون المبلغ أكبر من الصفر' });
      }
      if (!date || !description || typeof description !== 'string' || !description.trim()) {
        return res.status(400).json({ error: 'تاريخ ووصف الحركة مطلوبان' });
      }
      const dateError = validateMovementDate(date).error;
      if (dateError) return res.status(400).json({ error: dateError });
      if (!isValidReceiptPhoto(receiptPhotoUrl)) {
        return res.status(400).json({ error: 'صورة الوصل غير صالحة (jpeg/png/webp حتى ~500KB)' });
      }
      if (
        (voucherNo !== undefined && voucherNo !== null && typeof voucherNo !== 'string') ||
        (workerId !== undefined && workerId !== null && typeof workerId !== 'string')
      ) {
        return res.status(400).json({ error: 'بيانات الحركة غير صالحة' });
      }

      const costType =
        rawCostType === 'labor' || rawCostType === 'materials'
          ? rawCostType
          : rawCategory === 'labor'
            ? 'labor'
            : 'materials';

      const category =
        rawCategory && ['works', 'materials', 'labor', 'other'].includes(rawCategory)
          ? rawCategory
          : costType === 'labor'
            ? 'labor'
            : 'materials';

      if (!['expense', 'refund'].includes(type)) {
        return res.status(400).json({ error: 'نوع الحركة غير صالح' });
      }

      if (costType === 'labor' && !workerId) {
        return res.status(400).json({ error: 'تحديد الحرفي إلزامي عند اختيار اليد العاملة' });
      }
      if (workerId) {
        data.workers = data.workers || [];
        const worker = data.workers.find((w) => w.id === workerId);
        if (!worker) {
          return res.status(400).json({ error: 'الحرفي المحدد غير موجود' });
        }
      }

      const resolvedChapter = resolveFundEntryChapter(
        { chapterCode: rawChapterCode, category },
        file.fundChapters,
        data.settings.defaultWorkshopChapters
      );
      const resolvedCostType = resolveFundEntryCostType({
        costType,
        category,
        workerId,
      });

      // Server-computed exceedsFund
      let exceedsFund = false;
      if (type === 'expense') {
        const summaryBefore = computeFundSummary(fileEntries, { file, monthCountingMethod: data.settings.monthCountingMethod });
        exceedsFund = summaryBefore.actualCashInFund - amountMinor < 0;
      }

      const newEntryId = `fund-${type === 'refund' ? 'ref' : 'exp'}-${crypto.randomUUID()}`;
      let storedReceipt: { key: string; mime: string } | undefined;
      if (receiptPhotoUrl) {
        try {
          storedReceipt = await storeReceiptPhoto(newEntryId, receiptPhotoUrl);
        } catch (err) {
          console.error('[fund] Failed to store receipt image:', err);
          return res.status(503).json({ error: 'تعذر حفظ صورة الوصل في مخزن الملفات، أعد المحاولة' });
        }
      }

      // Storing the photo takes time: another request may have been recorded meanwhile. From here to the
      // insertion nothing waits, so a repeated key and the next voucher number are checked reliably.
      if (idem.key) {
        const existing = (data.fundEntries || []).find((e) => e.fileId === file.id && e.idempotencyKey === idem.key);
        if (existing) {
          if (storedReceipt) await getBlobStore().delete(storedReceipt.key).catch(() => undefined);
          return res.status(200).json(presentFundEntry(existing));
        }
      }
      if (category === 'materials' && (!voucherNo || !voucherNo.trim())) {
        voucherNo = getNextVoucherNo((data.fundEntries || []).filter((e) => e.fileId === file.id));
      }

      const newEntry: FundEntry = {
        id: newEntryId,
        fileId: file.id,
        clientId: file.clientId,
        type,
        category,
        chapterCode: resolvedChapter.code,
        costType: resolvedCostType,
        unit: rawUnit ? String(rawUnit).trim() : 'ج',
        quantity: parsedQty !== undefined && parsedQty > 0 ? parsedQty : 1,
        unitPrice: parsedUnitPrice !== undefined && parsedUnitPrice > 0 ? parsedUnitPrice : undefined,
        amountMinor,
        date,
        description: description.trim(),
        voucherNo: voucherNo ? voucherNo.trim() : undefined,
        workerId: workerId || undefined,
        ...(isCreditPurchase && agreedTotalAmount
          ? { isCreditPurchase: true, agreedTotalAmount }
          : {}),
        ...(settlementOfEntryId ? { settlementOfEntryId } : {}),
        ...(storedReceipt ? { receiptPhotoKey: storedReceipt.key, receiptPhotoMime: storedReceipt.mime } : {}),
        exceedsFund: type === 'expense' ? exceedsFund : false,
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
        ...(idem.key ? { idempotencyKey: idem.key } : {}),
      };

      data.fundEntries = data.fundEntries || [];

      const current = data.fundEntries.filter((e) => e.fileId === file.id);
      const broken = fundChangeError(current, [newEntry, ...current]);
      if (broken) return res.status(400).json({ error: broken });
      data.fundEntries.unshift(newEntry);
      db.save();

      const actionTitle = type === 'refund' ? 'تسجيل مرتجع في دفتر المشروع' : 'تسجيل مصروف في دفتر المشروع';
      db.logAudit(
        'file',
        file.id,
        actionTitle,
        req.user!.displayName,
        `${actionTitle}: ${description} بمبلغ ${formatMoneyLTR(amountMinor)} [فئة: ${category}]`
      );

      if (!(await confirmDurable(res))) return;
      res.status(201).json(presentFundEntry(newEntry));
    }
  );

  // POST /api/fund/:entryId/reverse (قيد عكسي بسبب إلزامي)
  app.post(
    '/api/fund/:entryId/reverse',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.fundEntries = data.fundEntries || [];
      const entry = data.fundEntries.find((e) => e.id === req.params.entryId);
      if (!entry) return res.status(404).json({ error: 'الحركة غير موجودة' });

      if (entry.type === 'reversal') {
        return res.status(400).json({ error: 'لا يمكن إلغاء قيد عكسي' });
      }

      const isAlreadyReversed = data.fundEntries.some((e) => e.type === 'reversal' && e.reversalOfId === entry.id);
      if (isAlreadyReversed) {
        return res.status(400).json({ error: 'هذه الحركة ملغاة بقيد عكسي مسبقاً' });
      }

      const { reversalReason } = req.body;
      if (!reversalReason || !reversalReason.trim()) {
        return res.status(400).json({ error: 'سبب القيد العكسي إلزامي ومطلوب للتدقيق' });
      }

      const reversalEntry: FundEntry = {
        id: `fund-rev-${crypto.randomUUID()}-${crypto.randomBytes(4).toString('hex')}`,
        fileId: entry.fileId,
        clientId: entry.clientId,
        type: 'reversal',
        amountMinor: entry.amountMinor,
        date: getAlgeriaTodayIso(),
        accountingDate: accountingDateOfChange(entry),
        description: `قيد عكسي لإلغاء: ${entry.description}`,
        reversalOfId: entry.id,
        reversalReason: reversalReason.trim(),
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
      };

      const targetFile = data.files.find((f) => f.id === entry.fileId);
      if (targetFile) {
        const locked = lockedFileError(targetFile);
        if (locked) return res.status(400).json({ error: locked });
        const current = data.fundEntries.filter((e) => e.fileId === targetFile.id);
        const next = [reversalEntry, ...current];
        const broken = fundChangeError(current, next);
        if (broken) return res.status(400).json({ error: broken });
        if (entry.type === 'deposit' && req.body.confirmDeficit !== true) {
          const deficit = depositLeavesDeficit(current, next, targetFile, data.settings.monthCountingMethod);
          if (deficit !== null) {
            return res.status(409).json({
              code: 'CONFIRM_DEFICIT',
              error: `إلغاء هذا الإيداع يجعل الصندوق بعجز ${formatMoneyLTR(-deficit)} لأن المبلغ صُرف. أكّد للمتابعة.`,
            });
          }
        }
      }

      data.fundEntries.unshift(reversalEntry);
      db.save();

      db.logAudit(
        'file',
        entry.fileId,
        'قيد عكسي في دفتر المشروع',
        req.user!.displayName,
        `إلغاء الحركة [${entry.id}] بقيمة ${formatMoneyLTR(entry.amountMinor)}. السبب: ${reversalReason.trim()}`
      );

      res.status(201).json(reversalEntry);
    }
  );

  // POST /api/files/:id/fund/entries/:entryId/correct (تصحيح قيد الصندوق في خطوة واحدة)
  app.post(
    '/api/files/:id/fund/entries/:entryId/correct',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      data.fundEntries = data.fundEntries || [];
      const orig = data.fundEntries.find((e) => e.id === req.params.entryId && e.fileId === file.id);
      if (!orig) return res.status(404).json({ error: 'الحركة المطلوب تصحيحها غير موجودة' });
      if (orig.type === 'reversal') {
        return res.status(400).json({ error: 'لا يمكن تصحيح قيد عكسي' });
      }
      const locked = lockedFileError(file);
      if (locked) return res.status(400).json({ error: locked });
      // What the entry really means, including flags lost by corrections made before this fix
      const meaning = resolveFundEntries(data.fundEntries.filter((e) => e.fileId === file.id)).find((e) => e.id === orig.id)!;
      const alreadyReversed =
        orig.isVoidedPair ||
        data.fundEntries.some((e) => e.type === 'reversal' && e.reversalOfId === orig.id);
      if (alreadyReversed) {
        return res.status(400).json({ error: 'هذه الحركة ملغاة أو مصححة مسبقاً' });
      }

      const {
        date,
        description,
        feePercent,
        chapterCode: rawChapterCode,
        costType: rawCostType,
        unit: rawUnit,
        quantity: rawQuantity,
        unitPrice: rawUnitPrice,
        voucherNo,
        workerId,
        receiptPhotoUrl,
        reason,
      } = req.body;

      const cleanDate = date ? String(date).trim() : orig.date;
      const cleanDesc = description ? String(description).trim() : orig.description;
      if (!cleanDate || !cleanDesc) {
        return res.status(400).json({ error: 'تاريخ ووصف الحركة المصححة مطلوبان' });
      }
      const dateError = validateMovementDate(cleanDate).error;
      if (dateError) return res.status(400).json({ error: dateError });
      if (!isValidReceiptPhoto(receiptPhotoUrl)) {
        return res.status(400).json({ error: 'صورة الوصل غير صالحة (jpeg/png/webp حتى ~500KB)' });
      }

      if (rawQuantity !== undefined && rawQuantity !== '' && (!Number.isFinite(Number(rawQuantity)) || Number(rawQuantity) <= 0)) {
        return res.status(400).json({ error: 'الكمية يجب أن تكون رقماً موجباً أكبر من الصفر' });
      }
      if (rawUnitPrice !== undefined && rawUnitPrice !== '' && (!Number.isFinite(Number(rawUnitPrice)) || Number(rawUnitPrice) <= 0)) {
        return res.status(400).json({ error: 'سعر الوحدة يجب أن يكون رقماً موجباً أكبر من الصفر' });
      }

      const parsedQty =
        rawQuantity !== undefined && rawQuantity !== '' && !isNaN(Number(rawQuantity))
          ? Number(rawQuantity)
          : undefined;
      const parsedUnitPrice =
        rawUnitPrice !== undefined && rawUnitPrice !== '' && !isNaN(Number(rawUnitPrice))
          ? Number(rawUnitPrice)
          : undefined;

      const hasExplicitAmount =
        (req.body.amountMinor !== undefined && req.body.amountMinor !== '') ||
        (req.body.amount !== undefined && req.body.amount !== '');
      const rawAmountInput =
        req.body.amountMinor !== undefined && req.body.amountMinor !== ''
          ? req.body.amountMinor
          : req.body.amount !== undefined && req.body.amount !== ''
            ? req.body.amount
            : parsedQty !== undefined && parsedUnitPrice !== undefined
              ? parsedQty * parsedUnitPrice
              : 0;
      const newAmountMinor = toMinorUnits(rawAmountInput);
      const targetTotalMinor = meaning.isCreditPurchase ? meaning.agreedTotalAmount : newAmountMinor;
      if (
        parsedQty !== undefined &&
        parsedUnitPrice !== undefined &&
        (meaning.isCreditPurchase ? meaning.agreedTotalAmount !== undefined : hasExplicitAmount)
      ) {
        const expectedMinor = toMinorUnits(parsedQty * parsedUnitPrice);
        if (Math.abs(expectedMinor - (targetTotalMinor ?? 0)) > 1) {
          return res.status(400).json({ error: 'المبلغ الإجمالي لا يطابق الكمية × سعر الوحدة' });
        }
      }
      // A credit purchase may legitimately have nothing paid on the day
      if (newAmountMinor < 0 || (newAmountMinor === 0 && !meaning.isCreditPurchase)) {
        return res.status(400).json({ error: 'المبلغ المصحح يجب أن يكون أكبر من الصفر' });
      }

      const cleanReason =
        reason && String(reason).trim()
          ? String(reason).trim()
          : `تصحيح المبلغ من ${formatMoneyLTR(orig.amountMinor)} إلى ${formatMoneyLTR(newAmountMinor)}`;

      const nowTs = Date.now();
      const reversalEntry: FundEntry = {
        id: `fund-rev-${nowTs}-${crypto.randomBytes(3).toString('hex')}`,
        fileId: orig.fileId,
        clientId: orig.clientId,
        type: 'reversal',
        amountMinor: orig.amountMinor,
        date: getAlgeriaTodayIso(),
        accountingDate: accountingDateOfChange(orig),
        description: `قيد عكسي آلي للتصحيح: ${orig.description}`,
        reversalOfId: orig.id,
        reversalReason: cleanReason,
        isVoidedPair: true,
        createdBy: req.user!.displayName,
        createdAt: new Date(nowTs).toISOString(),
      };

      let correctedEntry: FundEntry;

      if (orig.type === 'deposit') {
        correctedEntry = {
          id: `fund-dep-${nowTs + 1}-${crypto.randomBytes(3).toString('hex')}`,
          fileId: file.id,
          clientId: file.clientId,
          type: 'deposit',
          amountMinor: newAmountMinor,
          date: cleanDate,
          description: cleanDesc,
          feePercent: 0,
          feeMinor: 0,
          executionMinor: newAmountMinor,
          remittedBy:
            req.body.remittedBy !== undefined ? String(req.body.remittedBy || '').trim() || undefined : meaning.remittedBy,
          paymentMethod:
            req.body.paymentMethod !== undefined
              ? String(req.body.paymentMethod || '').trim() || undefined
              : meaning.paymentMethod,
          correctedFromEntryId: orig.id,
          createdBy: req.user!.displayName,
          createdAt: new Date(nowTs + 1).toISOString(),
        };
      } else if (orig.type === 'owner_refund') {
        const fileEntriesWithReversal = [reversalEntry, ...data.fundEntries.filter((e) => e.fileId === file.id)];
        const summaryAfterReversal = computeFundSummary(fileEntriesWithReversal, { file, monthCountingMethod: data.settings.monthCountingMethod });
        if (newAmountMinor > ownerRefundable(summaryAfterReversal)) {
          return res.status(400).json({
            error: `لا يمكن إرجاع مبلغ يتجاوز الفائض المتاح للمالك (${formatMoneyLTR(ownerRefundable(summaryAfterReversal))})`,
          });
        }
        const nextMethod =
          req.body.paymentMethod !== undefined
            ? String(req.body.paymentMethod || '').trim() || undefined
            : orig.paymentMethod;
        correctedEntry = {
          id: `fund-oref-${nowTs + 1}-${crypto.randomBytes(3).toString('hex')}`,
          fileId: file.id,
          clientId: file.clientId,
          type: 'owner_refund',
          amountMinor: newAmountMinor,
          date: cleanDate,
          description: cleanDesc,
          paymentMethod: nextMethod,
          correctedFromEntryId: orig.id,
          createdBy: req.user!.displayName,
          createdAt: new Date(nowTs + 1).toISOString(),
        };
      } else if (orig.type === 'office_withdrawal') {
        const others = data.fundEntries.filter((e) => e.fileId === file.id && e.id !== orig.id);
        const tooMuch = withdrawalError(others, file, newAmountMinor);
        if (tooMuch) return res.status(400).json({ error: tooMuch });
        const nextMethod =
          req.body.paymentMethod !== undefined
            ? String(req.body.paymentMethod || '').trim() || undefined
            : orig.paymentMethod;
        correctedEntry = {
          id: `fund-wdr-${nowTs + 1}-${crypto.randomBytes(3).toString('hex')}`,
          fileId: file.id,
          clientId: file.clientId,
          type: 'office_withdrawal',
          amountMinor: newAmountMinor,
          date: cleanDate,
          description: cleanDesc,
          paymentMethod: nextMethod,
          correctedFromEntryId: orig.id,
          createdBy: req.user!.displayName,
          createdAt: new Date(nowTs + 1).toISOString(),
        };
      } else {
        const nextCostType =
          rawCostType === 'labor' || rawCostType === 'materials'
            ? rawCostType
            : orig.costType || (orig.category === 'labor' ? 'labor' : 'materials');
        const nextCategory = nextCostType === 'labor' ? 'labor' : orig.category === 'works' ? 'works' : 'materials';
        const nextWorkerId = workerId !== undefined ? workerId || undefined : orig.workerId;
        if (nextCostType === 'labor' && !nextWorkerId) {
          return res.status(400).json({ error: 'تحديد الحرفي إلزامي عند اختيار اليد العاملة' });
        }
        if (nextWorkerId && !(data.workers || []).some((w) => w.id === nextWorkerId)) {
          return res.status(400).json({ error: 'الحرفي المحدد غير موجود' });
        }
        const resolvedChapter = resolveFundEntryChapter(
          { chapterCode: rawChapterCode ?? orig.chapterCode, category: nextCategory },
          file.fundChapters,
          data.settings.defaultWorkshopChapters
        );
        const resolvedCostType = resolveFundEntryCostType({
          costType: nextCostType,
          category: nextCategory,
          workerId: nextWorkerId,
        });

        const fileEntriesWithReversal = [reversalEntry, ...data.fundEntries.filter((e) => e.fileId === file.id)];
        let exceedsFund = false;
        if (orig.type === 'expense') {
          const summaryAfterReversal = computeFundSummary(fileEntriesWithReversal, { file, monthCountingMethod: data.settings.monthCountingMethod });
          exceedsFund = summaryAfterReversal.actualCashInFund - newAmountMinor < 0;
        }

        correctedEntry = {
          id: `fund-${orig.type === 'refund' ? 'ref' : 'exp'}-${nowTs + 1}-${crypto.randomBytes(3).toString('hex')}`,
          fileId: file.id,
          clientId: file.clientId,
          type: orig.type,
          category: nextCategory,
          chapterCode: resolvedChapter.code,
          costType: resolvedCostType,
          unit: rawUnit !== undefined ? String(rawUnit).trim() || 'ج' : orig.unit || 'ج',
          quantity: parsedQty !== undefined && parsedQty > 0 ? parsedQty : orig.quantity || 1,
          unitPrice: parsedUnitPrice !== undefined && parsedUnitPrice > 0 ? parsedUnitPrice : orig.unitPrice,
          amountMinor: newAmountMinor,
          date: cleanDate,
          description: cleanDesc,
          voucherNo: voucherNo !== undefined ? String(voucherNo).trim() || undefined : orig.voucherNo,
          workerId: nextWorkerId,
          exceedsFund: orig.type === 'expense' ? exceedsFund : false,
          ...(meaning.isCreditPurchase
            ? { isCreditPurchase: true, agreedTotalAmount: meaning.agreedTotalAmount }
            : {}),
          ...(meaning.settlementOfEntryId ? { settlementOfEntryId: meaning.settlementOfEntryId } : {}),
          correctedFromEntryId: orig.id,
          createdBy: req.user!.displayName,
          createdAt: new Date(nowTs + 1).toISOString(),
        };
      }

      correctedEntry.accountingDate = reversalEntry.accountingDate;

      // Receipt photo of the corrected entry: new upload -> blob store; omitted -> carried over; empty -> removed
      if (correctedEntry) {
        if (typeof receiptPhotoUrl === 'string' && receiptPhotoUrl) {
          try {
            const stored = await storeReceiptPhoto(correctedEntry.id, receiptPhotoUrl);
            correctedEntry.receiptPhotoKey = stored.key;
            correctedEntry.receiptPhotoMime = stored.mime;
          } catch (err) {
            console.error('[fund] Failed to store receipt image:', err);
            return res.status(503).json({ error: 'تعذر حفظ صورة الوصل في مخزن الملفات، أعد المحاولة' });
          }
        } else if (receiptPhotoUrl === undefined) {
          if (orig.receiptPhotoKey) {
            correctedEntry.receiptPhotoKey = orig.receiptPhotoKey;
            correctedEntry.receiptPhotoMime = orig.receiptPhotoMime;
          } else if (orig.receiptPhotoUrl) {
            correctedEntry.receiptPhotoUrl = orig.receiptPhotoUrl; // legacy inline photo (not migrated yet)
          }
        }
      }

      if (
        orig.isVoidedPair ||
        data.fundEntries.some((e) => e.type === 'reversal' && e.reversalOfId === orig.id)
      ) {
        return res.status(400).json({ error: 'هذه الحركة ملغاة أو مصححة مسبقاً' });
      }

      const current = data.fundEntries.filter((e) => e.fileId === file.id);
      const next = [
        correctedEntry,
        reversalEntry,
        ...current.map((e) => (e.id === orig.id ? { ...e, isVoidedPair: true, correctedToEntryId: correctedEntry.id } : e)),
      ];
      const broken = fundChangeError(current, next);
      if (broken) return res.status(400).json({ error: broken });
      if (orig.type === 'deposit' && req.body.confirmDeficit !== true) {
        const deficit = depositLeavesDeficit(current, next, file, data.settings.monthCountingMethod);
        if (deficit !== null) {
          return res.status(409).json({
            code: 'CONFIRM_DEFICIT',
            error: `هذا التصحيح يجعل الصندوق بعجز ${formatMoneyLTR(-deficit)} لأن المبلغ صُرف. أكّد للمتابعة.`,
          });
        }
      }

      orig.isVoidedPair = true;
      orig.correctedToEntryId = correctedEntry.id;

      data.fundEntries.unshift(correctedEntry, reversalEntry);
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تصحيح قيد في صندوق الورشة',
        req.user!.displayName,
        `تصحيح القيد [${orig.id}] من ${formatMoneyLTR(orig.amountMinor)} إلى ${formatMoneyLTR(newAmountMinor)} -> قيد جديد [${correctedEntry.id}]`
      );

      res.status(201).json({
        reversed: presentFundEntry(orig),
        reversal: presentFundEntry(reversalEntry),
        corrected: presentFundEntry(correctedEntry),
      });
    }
  );

  // -------------------------------------------------------------
  // Receipt images: served only with a valid short-lived signature (issued to roles allowed to read the fund)
  // -------------------------------------------------------------
  app.get('/api/receipts/:entryId', async (req: Request, res: Response) => {
    const { entryId } = req.params;
    if (!verifyReceiptSignature(entryId, req.query.exp, req.query.sig)) {
      return res.status(403).json({ error: 'الرابط غير صالح أو منتهي الصلاحية' });
    }
    const entry = (db.get().fundEntries || []).find((e) => e.id === entryId);
    if (!entry || !entry.receiptPhotoKey) {
      return res.status(404).json({ error: 'الصورة غير موجودة' });
    }
    try {
      const buffer = await getBlobStore().get(entry.receiptPhotoKey);
      if (!buffer) return res.status(404).json({ error: 'الصورة غير موجودة' });
      const mime = /^image\/(jpeg|png|webp)$/.test(entry.receiptPhotoMime || '')
        ? entry.receiptPhotoMime!
        : 'application/octet-stream';
      res.setHeader('Content-Type', mime);
      res.setHeader('Content-Length', String(buffer.length));
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, max-age=600');
      return res.end(buffer);
    } catch (err) {
      console.error('[receipts] Failed to read image from storage:', err);
      return res.status(503).json({ error: 'تعذر الوصول إلى مخزن الملفات حالياً' });
    }
  });

  // -------------------------------------------------------------
  // Workers (الحرفيون)
  // -------------------------------------------------------------
  app.get(
    '/api/workers',
    authMiddleware,
    requireRoles(['manager', 'workshop_lead', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.workers = data.workers || [];
      res.json(data.workers);
    }
  );

  app.post(
    '/api/workers',
    authMiddleware,
    requireRoles(['manager', 'workshop_lead']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const { name, trade, customSpecialty, phone, notes, partyType } = req.body;

      if (typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ error: 'اسم الحرفي مطلوب' });
      }
      if ([phone, notes].some((v) => v !== undefined && v !== null && typeof v !== 'string')) {
        return res.status(400).json({ error: 'رقم الهاتف أو الملاحظات غير صالحة' });
      }
      if (!trade || !VALID_TRADES.includes(trade)) {
        return res.status(400).json({ error: 'التخصص / النشاط غير صالح' });
      }

      const resolvedPartyType: 'craftsman' | 'store' =
        partyType === 'store' ? 'store' : 'craftsman';

      const newWorker: Worker = {
        id: `wrk-${crypto.randomUUID()}-${crypto.randomBytes(3).toString('hex')}`,
        name: name.trim(),
        partyType: resolvedPartyType,
        trade,
        customSpecialty:
          customSpecialty && typeof customSpecialty === 'string'
            ? customSpecialty.trim() || undefined
            : undefined,
        phone: phone?.trim(),
        notes: notes?.trim() || undefined,
        isActive: true,
        createdAt: new Date().toISOString(),
      };

      data.workers = data.workers || [];
      data.workers.push(newWorker);
      db.save();

      db.logAudit(
        'file',
        'workers',
        'إضافة حرفي جديد',
        req.user!.displayName,
        `إضافة الحرفي: ${name.trim()} (${trade})`
      );

      res.status(201).json(newWorker);
    }
  );

  app.patch(
    '/api/workers/:id',
    authMiddleware,
    requireRoles(['manager', 'workshop_lead', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.workers = data.workers || [];
      const worker = data.workers.find((w) => w.id === req.params.id);
      if (!worker) return res.status(404).json({ error: 'الحرفي غير موجود' });

      const { name, trade, customSpecialty, phone, notes, isActive, partyType } = req.body;
      if (name !== undefined && (typeof name !== 'string' || !name.trim())) {
        return res.status(400).json({ error: 'اسم الحرفي مطلوب' });
      }
      if (trade !== undefined && !VALID_TRADES.includes(trade)) {
        return res.status(400).json({ error: 'التخصص / النشاط غير صالح' });
      }
      if ([phone, notes].some((v) => v !== undefined && v !== null && typeof v !== 'string')) {
        return res.status(400).json({ error: 'رقم الهاتف أو الملاحظات غير صالحة' });
      }
      if (name !== undefined) worker.name = name.trim();
      if (partyType === 'store' || partyType === 'craftsman') worker.partyType = partyType;
      if (trade !== undefined) worker.trade = trade;
      if (customSpecialty !== undefined) {
        worker.customSpecialty =
          typeof customSpecialty === 'string' ? customSpecialty.trim() || undefined : undefined;
      }
      if (phone !== undefined) worker.phone = (phone ?? '').trim();
      if (notes !== undefined) worker.notes = notes?.trim() || undefined;
      if (isActive !== undefined) worker.isActive = Boolean(isActive);

      db.save();

      db.logAudit(
        'file',
        'workers',
        'تعديل بيانات الحرفي',
        req.user!.displayName,
        `تعديل بيانات الحرفي: ${worker.name} (الحالة: ${worker.isActive ? 'نشط' : 'معطل'})`
      );

      res.json(worker);
    }
  );

  // -------------------------------------------------------------
  // Global Contractors & Craftsmen Hub (المتعاملون والحرفيون)
  // Strictly restricted to manager, workshop_lead, finance (403 for viewer, architect, client)
  // -------------------------------------------------------------
  app.get(
    '/api/contractors',
    authMiddleware,
    requireRoles(['manager', 'workshop_lead', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const summaries = computeContractorsSummary(
        data.workers || [],
        data.files || [],
        data.fundEntries || [],
        data.tasks || []
      );
      res.json(summaries);
    }
  );

  app.get(
    '/api/contractors/:id',
    authMiddleware,
    requireRoles(['manager', 'workshop_lead', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const worker = (data.workers || []).find((w) => w.id === req.params.id);
      if (!worker) {
        return res.status(404).json({ error: 'المتعامل أو الحرفي غير موجود' });
      }
      const detail = computeContractorDetail(
        worker,
        data.files || [],
        data.clients || [],
        data.fundEntries || [],
        data.tasks || []
      );
      res.json(detail);
    }
  );
}
