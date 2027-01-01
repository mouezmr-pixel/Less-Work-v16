import type { Express } from 'express';
import { Request, Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { lockedFileError } from '../fundGuards.ts';
import { accountingDateOfChange, computeFileBalance, refundableCashOn, toMinorUnits, isValidIsoDate, validateMovementDate, getAlgeriaTodayIso, TransactionRecord } from '../../utils/money.ts';
import { FileItem, OfficeDirectCost, OfficeDirectCostCategory } from '../../types/index.ts';
import { getPaymentDueStatus } from '../../utils/paymentReminders.ts';
import { isCancelledFile, computeFileObligations, isOfficeAccountEnabled } from '../../utils/rules.ts';
import { formatMoneyLTR } from '../../utils/format.ts';
import {
  AuthenticatedRequest,
  authMiddleware,
  requireRoles,
  redactFileForRole,
  readIdempotencyKey,
  confirmDurable,
  cleanOptionalString,
} from './shared.ts';

const hasActiveRefund = (txs: { id: string; fileId: string; type: string; reversalOfTransactionId?: string }[], fileId: string) =>
  txs.some((t) => t.fileId === fileId && t.type === 'refund' && !txs.some((r) => r.reversalOfTransactionId === t.id));

const resolveDateInput = (raw: unknown): string | null => validateMovementDate(raw).date ?? null;

/** What a reversal remembers so that no earlier period changes: the day it counts and the TVA rate of the original. */
const changeStamp = (orig: TransactionRecord, file: FileItem | undefined) => ({
  accountingDate: accountingDateOfChange(orig),
  recordedAt: new Date().toISOString(),
  ...(file ? { taxRate: file.taxEnabled ? Number(file.taxRate) || 0 : 0 } : {}),
});

/** Next sequential receipt number for the current year: REC-2026-0001, REC-2026-0002, ... (never reused, even after reversals). */
function nextReceiptNo(transactions: TransactionRecord[]): string {
  const year = getAlgeriaTodayIso().slice(0, 4);
  let max = 0;
  for (const t of transactions) {
    const m = /^REC-(\d{4})-(\d+)$/.exec(t.receiptNo || '');
    if (m && m[1] === year) max = Math.max(max, Number(m[2]));
  }
  return `REC-${year}-${String(max + 1).padStart(4, '0')}`;
}

async function recordFileTransaction(req: AuthenticatedRequest, res: Response, overrideFileId?: string) {
  const data = db.get();
  const {
    fileId: bodyFileId,
    type,
    amount,
    date,
    referenceNo,
    notes,
    nextPaymentDueDate,
    paymentDueDate,
    nextPaymentDueNote,
    paymentDueNote,
  } = req.body;

  const targetFileId = overrideFileId || bodyFileId;
  const file = data.files.find((f) => f.id === targetFileId);
  if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

  const idem = readIdempotencyKey(req);
  if (idem.invalid) {
    return res.status(400).json({ error: 'Idempotency-Key غير صالح' });
  }
  if (idem.key) {
    const existing = data.transactions.find((t) => t.fileId === file.id && t.idempotencyKey === idem.key);
    if (existing) {
      const replayBalance = computeFileObligations(
        file,
        data.transactions.filter((t) => t.fileId === file.id)
      );
      return res.status(200).json({
        transaction: existing,
        balance: replayBalance,
        file: redactFileForRole(file, req.user?.role),
        idempotentReplay: true,
      });
    }
  }

  const amountMinor = toMinorUnits(amount);
  if (amountMinor <= 0) {
    return res.status(400).json({ error: 'المبلغ المالي يجب أن يكون أكبر من الصفر' });
  }
  if (file.status === 'closed') {
    return res.status(400).json({ error: lockedFileError(file) });
  }
  if (
    file.officeAccountEnabled === false ||
    file.fee_total === null ||
    file.fee_total === undefined ||
    file.fee_total <= 0 ||
    (!isOfficeAccountEnabled(file) && file.officeAccountEnabled !== undefined)
  ) {
    return res.status(400).json({
      error: 'لا يمكن تسجيل دفعة مكتب: حساب أتعاب المكتب غير مفعّل أو الأتعاب غير محددة',
    });
  }

  const txType = type === undefined || type === null || type === '' ? 'payment' : type;
  if (txType !== 'payment') {
    return res.status(400).json({ error: 'نوع الحركة المالية غير صالح (يُقبل الدفع payment فقط)' });
  }
  const existingFileTxs = data.transactions.filter((t) => t.fileId === file.id);
  const balanceBefore = computeFileObligations(file, existingFileTxs);
  if (balanceBefore.amountDue !== null && amountMinor > balanceBefore.remainingBalance) {
    return res.status(400).json({
      error: `مبلغ الدفعة (${formatMoneyLTR(amountMinor)}) يتجاوز الرصيد المتبقي (${formatMoneyLTR(balanceBefore.remainingBalance)}). في حال زيادة الأتعاب يرجى إنشاء ملحق تعديلي أولاً.`,
      remainingBalance: balanceBefore.remainingBalance,
    });
  }
  const txDateCheck = validateMovementDate(date);
  if (!txDateCheck.date) {
    return res.status(400).json({ error: txDateCheck.error || 'تاريخ الحركة غير صالح (YYYY-MM-DD)' });
  }
  const txDate = txDateCheck.date;
  const earlyDue = nextPaymentDueDate !== undefined ? nextPaymentDueDate : paymentDueDate;
  if (earlyDue && !isValidIsoDate(typeof earlyDue === 'string' ? earlyDue.trim() : earlyDue)) {
    return res.status(400).json({ error: 'تاريخ الاستحقاق غير صالح (YYYY-MM-DD)' });
  }

  const tx: TransactionRecord = {
    id: `tx-${crypto.randomUUID()}`,
    fileId: file.id,
    clientId: file.clientId,
    type: txType,
    amountMinor,
    date: txDate,
    referenceNo: cleanOptionalString(referenceNo),
    ...(txType === 'payment' ? { receiptNo: nextReceiptNo(data.transactions) } : {}),
    notes: cleanOptionalString(notes, 2000),
    createdBy: req.user!.displayName,
    recordedAt: new Date().toISOString(),
    ...(idem.key ? { idempotencyKey: idem.key } : {}),
  };

  data.transactions.push(tx);

  const fTxs = data.transactions.filter((t) => t.fileId === file.id);
  const balance = computeFileObligations(file, fTxs);

  if (balance.remainingBalance <= 0) {
    file.paymentDueDate = null;
    file.paymentDueNote = undefined;
  } else {
    const incomingDue = nextPaymentDueDate !== undefined ? nextPaymentDueDate : paymentDueDate;
    const incomingNote = nextPaymentDueNote !== undefined ? nextPaymentDueNote : paymentDueNote;
    if (incomingDue !== undefined) {
      file.paymentDueDate = incomingDue ? String(incomingDue).trim() : null;
    }
    if (incomingNote !== undefined) {
      file.paymentDueNote = String(incomingNote ?? '').trim() || undefined;
    }
  }
  file.updatedAt = new Date().toISOString();

  db.save();

  db.logAudit(
    'transaction',
    tx.id,
    'تسجيل حركة مالية جديدة',
    req.user!.displayName,
    `تسجيل دفعة بقيمة ${formatMoneyLTR(amountMinor)} للملف ${file.code}`
  );

  if (!(await confirmDurable(res))) return;
  return res.status(201).json({ transaction: tx, balance, file: redactFileForRole(file, req.user?.role) });
}

export function registerFinanceRoutes(app: Express): void {
  // -------------------------------------------------------------
  // Financial Ledger (RULE 3 & 4: Append-only, no floating point, reversal entries only)
  // Strictly restricted to 'manager' and 'finance' roles!
  // -------------------------------------------------------------
  app.get(
    '/api/files/:id/finance',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: Request, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const transactions = data.transactions.filter((t) => t.fileId === file.id);
      const balance = computeFileObligations(file, transactions);

      res.json({
        feeTotal: file.fee_total,
        pricePerM2: file.price_per_m2,
        pricingMode: file.pricingMode,
        quoteStatus: file.quoteStatus,
        balance,
        transactions,
      });
    }
  );

  app.post(
    '/api/transactions',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      return recordFileTransaction(req, res).catch((err) => {
        console.error('[transactions] unexpected error:', err);
        if (!res.headersSent) res.status(500).json({ error: 'خطأ داخلي في الخادم' });
      });
    }
  );

  app.post(
    '/api/files/:id/payments',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      return recordFileTransaction(req, res, req.params.id).catch((err) => {
        console.error('[payments] unexpected error:', err);
        if (!res.headersSent) res.status(500).json({ error: 'خطأ داخلي في الخادم' });
      });
    }
  );

  app.patch(
    '/api/files/:id/payment-schedule',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const { paymentDueDate, paymentDueNote } = req.body;
      const fTxs = data.transactions.filter((t) => t.fileId === file.id);
      const balance = computeFileObligations(file, fTxs);

      if (balance.remainingBalance <= 0) {
        file.paymentDueDate = null;
        file.paymentDueNote = undefined;
      } else {
        if (paymentDueDate !== undefined) {
          const cleanDate = paymentDueDate ? String(paymentDueDate).trim() : null;
          if (cleanDate && !isValidIsoDate(cleanDate)) {
            return res.status(400).json({ error: 'تاريخ الاستحقاق غير صالح (YYYY-MM-DD)' });
          }
          file.paymentDueDate = cleanDate;
        }
        if (paymentDueNote !== undefined) {
          file.paymentDueNote = String(paymentDueNote ?? '').trim().slice(0, 500) || undefined;
        }
      }

      file.updatedAt = new Date().toISOString();
      db.save();

      const dueStatus = getPaymentDueStatus(balance.remainingBalance, file.paymentDueDate);
      db.logAudit(
        'file',
        file.id,
        'تحديث جدول استحقاق الدفعة المتبقية',
        req.user!.displayName,
        file.paymentDueDate
          ? `تحديد موعد سداد المتبقي (${formatMoneyLTR(balance.remainingBalance)}) بتاريخ ${file.paymentDueDate}`
          : `إلغاء/تسوية جدولة سداد المتبقي للملف ${file.code}`
      );

      return res.json({ file, balance, dueStatus });
    }
  );

  app.post(
    '/api/files/:id/payment-reminder-log',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const now = new Date().toISOString();
      file.lastPaymentReminderAt = now;
      file.updatedAt = now;
      db.save();

      db.logAudit(
        'file',
        file.id,
        'إرسال تذكير سداد عبر واتساب',
        req.user!.displayName,
        `تسجيل إرسال تذكير تسديد الرصيد المتبقي للملف ${file.code}`
      );

      return res.json({ success: true, lastPaymentReminderAt: now });
    }
  );

  // RULE 4: Financial records are append-only: corrections are reversal entries linked to original
  // Money given back to a study client, in one or several refunds: never more than the office owes them today, nor
  // than it held on the date of the refund. The status of the file does not matter: a debt outlives a closed,
  // cancelled or disputed file, and giving money back does not cancel a contract.
  app.post('/api/files/:id/refunds', authMiddleware, requireRoles(['manager', 'finance']), async (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const file = data.files.find((f) => f.id === req.params.id);
    if (!file) return res.status(404).json({ error: 'الملف غير موجود' });
    const ledger = () => data.transactions.filter((t) => t.fileId === file.id);
    const idem = readIdempotencyKey(req);
    if (idem.invalid) return res.status(400).json({ error: 'Idempotency-Key غير صالح' });
    const replay = idem.key && ledger().find((t) => t.idempotencyKey === idem.key);
    if (replay) {
      return res.status(200).json({ transaction: replay, balance: computeFileObligations(file, ledger()), idempotentReplay: true });
    }
    const amountMinor = toMinorUnits(req.body?.amount);
    if (amountMinor <= 0) return res.status(400).json({ error: 'المبلغ المُرجع يجب أن يكون أكبر من الصفر' });
    const { date, error: dateError } = validateMovementDate(req.body?.date);
    if (!date) return res.status(400).json({ error: dateError || 'تاريخ الإرجاع غير صالح (YYYY-MM-DD)' });

    const { overpaidAmount: owed } = computeFileObligations(file, ledger());
    if (owed <= 0) {
      return res.status(400).json({
        error: 'لا يوجد مبلغ مستحق للزبون على هذا الملف. إن اتفقتما على تخفيض، سجّل ملحق الأتعاب أولًا.',
        refundDue: 0,
      });
    }
    if (amountMinor > owed) {
      return res.status(400).json({
        error: `المبلغ (${formatMoneyLTR(amountMinor)}) يتجاوز المستحق للزبون (${formatMoneyLTR(owed)})`,
        refundDue: owed,
      });
    }
    const held = refundableCashOn(ledger(), date);
    if (amountMinor > held) {
      return res.status(400).json({
        error: `لا يمكن تأريخ هذا الإرجاع في ${date}: المقبوض من الزبون القابل للإرجاع في ذلك اليوم ${formatMoneyLTR(held)}`,
      });
    }

    const year = date.slice(0, 4);
    const count = data.transactions.filter((t) => t.receiptNo?.startsWith(`RMB-${year}-`)).length;
    const transaction: TransactionRecord = {
      id: `tx-ref-${crypto.randomUUID()}`,
      fileId: file.id,
      clientId: file.clientId,
      type: 'refund',
      amountMinor,
      date,
      recordedAt: new Date().toISOString(),
      receiptNo: `RMB-${year}-${String(count + 1).padStart(4, '0')}`,
      notes: cleanOptionalString(req.body?.notes, 2000),
      createdBy: req.user!.displayName,
      ...(idem.key ? { idempotencyKey: idem.key } : {}),
    };
    data.transactions.push(transaction);
    file.updatedAt = transaction.recordedAt!;
    const balance = computeFileObligations(file, ledger());
    db.save();
    db.logAudit(
      'transaction',
      transaction.id,
      'إرجاع مبلغ للزبون',
      req.user!.displayName,
      `${transaction.receiptNo} · الملف ${file.code} · ${formatMoneyLTR(amountMinor)} بتاريخ ${date} · الباقي المستحق للزبون: ${formatMoneyLTR(balance.overpaidAmount)}`
    );
    if (!(await confirmDurable(res))) return;
    res.status(201).json({ transaction, balance });
  });

  app.post(
    '/api/transactions/reverse',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const { originalTransactionId, reversalReason } = req.body;

      if (
        typeof originalTransactionId !== 'string' ||
        typeof reversalReason !== 'string' ||
        !originalTransactionId ||
        reversalReason.trim().length === 0
      ) {
        return res.status(400).json({ error: 'معرف الحركة المراد إلغاؤها وسبب الإلغاء إلزاميان' });
      }
      if (reversalReason.trim().length > 500) {
        return res.status(400).json({ error: 'سبب الإلغاء طويل جدًا (الحد الأقصى 500 حرف)' });
      }

      const orig = data.transactions.find((t) => t.id === originalTransactionId);
      if (!orig) return res.status(404).json({ error: 'الحركة المالية الأصلية غير موجودة' });

      const reversedFile = data.files.find((f) => f.id === orig.fileId);
      if (reversedFile?.status === 'closed') {
        return res.status(400).json({ error: lockedFileError(reversedFile) });
      }
      if (orig.type === 'payment' && hasActiveRefund(data.transactions, orig.fileId)) {
        return res.status(400).json({ error: 'ألغِ حركة الإرجاع أولاً ثم عدّل الدفعة' });
      }
      if (orig.type === 'reversal') {
        return res.status(400).json({ error: 'لا يمكن عمل قيد عكسي لقيد عكسي آخر' });
      }

      // Check if already reversed
      const alreadyReversed = data.transactions.some(
        (t) => t.type === 'reversal' && t.reversalOfTransactionId === orig.id
      );
      if (alreadyReversed) {
        return res.status(400).json({ error: 'تم إجراء قيد عكسي لهذه الحركة مسبقاً' });
      }

      const reversalTx: TransactionRecord = {
        id: `tx-rev-${crypto.randomUUID()}`,
        fileId: orig.fileId,
        clientId: orig.clientId,
        type: 'reversal',
        amountMinor: orig.amountMinor,
        date: getAlgeriaTodayIso(),
        ...changeStamp(orig, reversedFile),
        reversalOfTransactionId: orig.id,
        reversalReason: reversalReason.trim(),
        createdBy: req.user!.displayName,
        notes: `قيد عكسي إلغائي للحركة رقم ${orig.id}: ${reversalReason.trim()}`,
      };

      data.transactions.push(reversalTx);
      db.save();

      db.logAudit(
        'transaction',
        reversalTx.id,
        'إجراء قيد عكسي (Reversal)',
        req.user!.displayName,
        `إلغاء أثر الحركة ${orig.id} بمبلغ ${formatMoneyLTR(orig.amountMinor)}. السبب: ${reversalReason}`
      );

      const fTxs = data.transactions.filter((t) => t.fileId === orig.fileId);
      const file = data.files.find((f) => f.id === orig.fileId);
      const balance = computeFileObligations(file, fTxs);

      res.status(201).json({ reversal: reversalTx, balance });
    }
  );

  // One-step atomic correction for an Office Payment (reverse old voided pair + create corrected payment)
  app.post(
    '/api/files/:id/payments/:paymentId/correct',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const orig = data.transactions.find((t) => t.id === req.params.paymentId && t.fileId === file.id);
      if (!orig) return res.status(404).json({ error: 'الدفعة المطلوب تصحيحها غير موجودة' });
      if (orig.type === 'payment' && hasActiveRefund(data.transactions, orig.fileId)) {
        return res.status(400).json({ error: 'ألغِ حركة الإرجاع أولاً ثم عدّل الدفعة' });
      }
      if (orig.type !== 'payment') {
        return res.status(400).json({ error: 'يمكن تصحيح الدفعات المالية النشطة فقط' });
      }
      const alreadyReversed = data.transactions.some(
        (t) => t.type === 'reversal' && t.reversalOfTransactionId === orig.id
      );
      if (alreadyReversed || orig.status === 'reversed') {
        return res.status(400).json({ error: 'هذه الدفعة ملغاة أو مصححة مسبقاً' });
      }

      const { amount, date, referenceNo, notes, reason } = req.body;
      const newAmountMinor = toMinorUnits(amount);
      if (newAmountMinor <= 0) {
        return res.status(400).json({ error: 'المبلغ المصحح يجب أن يكون أكبر من الصفر' });
      }
      if (file.status === 'closed') {
        return res.status(400).json({ error: lockedFileError(file) });
      }
      // A correction may always lower a payment, but it may not push the total above the fee
      const others = computeFileBalance(
        file.fee_total,
        data.transactions.filter((t) => t.fileId === file.id && t.id !== orig.id)
      );
      if (others.amountDue !== null && newAmountMinor > orig.amountMinor && newAmountMinor > others.remainingBalance) {
        return res.status(400).json({
          error: `المبلغ المصحح (${formatMoneyLTR(newAmountMinor)}) يتجاوز المتبقي الممكن تحصيله (${formatMoneyLTR(others.remainingBalance)})`,
        });
      }
      if (date !== undefined && date !== null && date !== '' && resolveDateInput(date) === null) {
        return res.status(400).json({ error: 'تاريخ الدفعة المصححة غير صالح (YYYY-MM-DD)' });
      }

      const cleanReason =
        reason && String(reason).trim()
          ? String(reason).trim()
          : `تصحيح المبلغ من ${formatMoneyLTR(orig.amountMinor)} إلى ${formatMoneyLTR(newAmountMinor)}`;

      const nowTs = Date.now();
      const reversalTx: TransactionRecord = {
        id: `tx-rev-${nowTs}-${crypto.randomBytes(2).toString('hex')}`,
        fileId: orig.fileId,
        clientId: orig.clientId,
        type: 'reversal',
        amountMinor: orig.amountMinor,
        date: getAlgeriaTodayIso(),
        ...changeStamp(orig, file),
        reversalOfTransactionId: orig.id,
        reversalReason: cleanReason,
        isVoidedPair: true,
        createdBy: req.user!.displayName,
        notes: `قيد عكسي آلي للتصحيح (${orig.id}): ${cleanReason}`,
      };

      const correctedTx: TransactionRecord = {
        id: `tx-${nowTs + 1}-${crypto.randomBytes(2).toString('hex')}`,
        fileId: file.id,
        clientId: file.clientId,
        type: 'payment',
        amountMinor: newAmountMinor,
        date: date ? String(date).trim() : orig.date,
        accountingDate: reversalTx.accountingDate,
        recordedAt: reversalTx.recordedAt,
        referenceNo: referenceNo !== undefined ? String(referenceNo).trim() || undefined : orig.referenceNo,
        receiptNo: nextReceiptNo(data.transactions),
        notes: notes !== undefined ? String(notes).trim() || undefined : orig.notes,
        correctedFromTransactionId: orig.id,
        createdBy: req.user!.displayName,
      };

      orig.status = 'reversed';
      orig.isVoidedPair = true;
      orig.correctedToTransactionId = correctedTx.id;

      data.transactions.push(reversalTx, correctedTx);

      const fTxs = data.transactions.filter((t) => t.fileId === file.id);
      const balance = computeFileObligations(file, fTxs);
      if (balance.remainingBalance <= 0) {
        file.paymentDueDate = null;
        file.paymentDueNote = undefined;
      }
      file.updatedAt = new Date().toISOString();

      db.save();
      db.logAudit(
        'transaction',
        correctedTx.id,
        'تصحيح مبلغ / قيد دفعة مالية',
        req.user!.displayName,
        `تصحيح الدفعة ${orig.id} للملف ${file.code}: من ${formatMoneyLTR(orig.amountMinor)} إلى ${formatMoneyLTR(newAmountMinor)} -> قيد جديد ${correctedTx.id}`
      );

      return res.status(201).json({
        reversed: orig,
        reversal: reversalTx,
        corrected: correctedTx,
        balance,
        file,
      });
    }
  );

  // Direct Office Project Costs (مصاريف المكتب المباشرة على الملف - Manager & Finance ONLY)
  app.post(
    '/api/files/:id/office-costs',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });
      const locked = lockedFileError(file);
      if (locked) return res.status(400).json({ error: locked });

      const { date, category, title, amount, note } = req.body;
      const validCategories: OfficeDirectCostCategory[] = [
        'subcontract_bet',
        'topography',
        'printing',
        'travel',
        'other',
      ];
      const resolvedCat: OfficeDirectCostCategory = validCategories.includes(category) ? category : 'other';

      const cleanTitle = title ? String(title).trim() : '';
      if (!cleanTitle) {
        return res.status(400).json({ error: 'بيان المصروف المباشر مطلوب' });
      }
      const amountMinor = toMinorUnits(amount);
      if (amountMinor <= 0) {
        return res.status(400).json({ error: 'مبلغ المصروف يجب أن يكون أكبر من الصفر' });
      }
      const costDate = resolveDateInput(date);
      if (!costDate) {
        return res.status(400).json({ error: 'تاريخ المصروف غير صالح (YYYY-MM-DD)' });
      }

      const newCost: OfficeDirectCost = {
        id: `ocost-${crypto.randomUUID()}-${crypto.randomBytes(3).toString('hex')}`,
        fileId: file.id,
        date: costDate,
        category: resolvedCat,
        title: cleanTitle,
        amount: amountMinor,
        note: note ? String(note).trim() || undefined : undefined,
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
      };

      file.officeDirectCosts = file.officeDirectCosts || [];
      file.officeDirectCosts.unshift(newCost);
      file.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تسجيل مصروف مباشر للمكتب على الملف',
        req.user!.displayName,
        `مصروف مباشر (${resolvedCat}): ${cleanTitle} بمبلغ ${formatMoneyLTR(amountMinor)} للملف ${file.code}`
      );

      return res.status(201).json({ cost: newCost, officeDirectCosts: file.officeDirectCosts });
    }
  );

  app.delete(
    '/api/files/:id/office-costs/:costId',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const existingList = file.officeDirectCosts || [];
      const target = existingList.find((c) => c.id === req.params.costId);
      if (!target) {
        return res.status(404).json({ error: 'المصروف المباشر غير موجود' });
      }
      if (target.voidedAt) {
        return res.status(400).json({ error: 'تم إلغاء هذا المصروف مسبقاً' });
      }
      const locked = lockedFileError(file);
      if (locked) return res.status(400).json({ error: locked });

      target.voidedAt = new Date().toISOString();
      target.voidedBy = req.user!.displayName;
      target.voidAccountingDate = accountingDateOfChange(target);
      file.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'file',
        file.id,
        'إلغاء مصروف مباشر للمكتب',
        req.user!.displayName,
        `إلغاء مصروف مباشر: ${target.title} (${formatMoneyLTR(target.amount)}) من الملف ${file.code}`
      );

      return res.json({
        success: true,
        officeDirectCosts: existingList.filter((c) => !c.voidedAt),
      });
    }
  );

  // Manager-only uncollectible balance write-off / commercial settlement waiver
  app.post(
    '/api/files/:id/finance/write-off',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });
      if (isCancelledFile(file)) {
        return res.status(400).json({ error: 'لا يمكن شطب دين على ملف ملغى' });
      }

      const idem = readIdempotencyKey(req);
      if (idem.invalid) return res.status(400).json({ error: 'Idempotency-Key غير صالح' });
      if (idem.key) {
        const existing = data.transactions.find((t) => t.fileId === file.id && t.idempotencyKey === idem.key);
        if (existing) {
          const replayBalance = computeFileObligations(
            file,
            data.transactions.filter((t) => t.fileId === file.id)
          );
          return res.status(200).json({ transaction: existing, balance: replayBalance, idempotentReplay: true });
        }
      }

      const { amount, settlementKind, note, date } = req.body;
      const amountMinor = toMinorUnits(amount);
      if (amountMinor <= 0) {
        return res.status(400).json({ error: 'مبلغ التسوية يجب أن يكون أكبر من الصفر' });
      }
      if (settlementKind !== 'bad_debt' && settlementKind !== 'commercial_waiver') {
        return res.status(400).json({ error: 'نوع التسوية غير صالح (bad_debt أو commercial_waiver)' });
      }
      if (!note || typeof note !== 'string' || !note.trim()) {
        return res.status(400).json({ error: 'سبب التسوية أو الإعفاء إلزامي' });
      }
      const txDate = resolveDateInput(date);
      if (!txDate) {
        return res.status(400).json({ error: 'تاريخ التسوية غير صالح (YYYY-MM-DD)' });
      }

      const fileTxs = data.transactions.filter((t) => t.fileId === file.id);
      const currentBalance = computeFileObligations(file, fileTxs);
      if (amountMinor > currentBalance.remainingBalance) {
        return res.status(400).json({
          error: `مبلغ التسوية (${formatMoneyLTR(amountMinor)}) يتجاوز الرصيد المتبقي القابل للتحصيل (${formatMoneyLTR(currentBalance.remainingBalance)})`,
        });
      }

      const tx: TransactionRecord = {
        id: `tx-wo-${crypto.randomUUID()}`,
        fileId: file.id,
        clientId: file.clientId,
        type: 'write_off',
        settlementKind,
        amountMinor,
        date: txDate,
        notes: note.trim(),
        createdBy: req.user!.displayName,
        recordedAt: new Date().toISOString(),
        ...(idem.key ? { idempotencyKey: idem.key } : {}),
      };

      data.transactions.push(tx);
      const nextBalance = computeFileObligations(
        file,
        data.transactions.filter((t) => t.fileId === file.id)
      );
      if (nextBalance.remainingBalance <= 0) {
        file.paymentDueDate = null;
        file.paymentDueNote = undefined;
      }
      file.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'transaction',
        tx.id,
        'تسوية / إعفاء رصيد متبقي',
        req.user!.displayName,
        `${settlementKind === 'bad_debt' ? 'دين متعذر التحصيل' : 'إعفاء / تسوية بالتراضي'} بمبلغ ${formatMoneyLTR(amountMinor)} للملف ${file.code} — السبب: ${note.trim()}`
      );

      if (!(await confirmDurable(res))) return;
      return res.status(201).json({ transaction: tx, balance: nextBalance });
    }
  );
}
