import type { Express, Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { OfficeOperatingExpense, OfficeOperatingExpenseCategory, OfficePaymentMethod } from '../../types/index.ts';
import { isValidIsoDate, toMinorUnits, getAlgeriaTodayIso } from '../../utils/money.ts';
import { formatMoneyLTR } from '../../utils/format.ts';
import { computeTreasuryOverview, OFFICE_EXPENSE_CATEGORIES } from '../../utils/treasury.ts';
import { AuthenticatedRequest, authMiddleware, cleanOptionalString, requireRoles } from './shared.ts';

const VALID_PAYMENT_METHODS: OfficePaymentMethod[] = ['cash', 'bank_transfer', 'cheque', 'ccp_baridimob'];

function resolveDateInput(raw: unknown): string | null {
  if (raw === undefined || raw === null || raw === '') {
    return getAlgeriaTodayIso();
  }
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  return isValidIsoDate(v) ? v : null;
}

export function registerTreasuryRoutes(app: Express) {
  app.get(
    '/api/treasury/overview',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const fromRaw = typeof req.query.from === 'string' ? req.query.from.trim() : '';
      const toRaw = typeof req.query.to === 'string' ? req.query.to.trim() : '';

      if (fromRaw && !isValidIsoDate(fromRaw)) {
        return res.status(400).json({ error: 'تاريخ البداية غير صالح (YYYY-MM-DD)' });
      }
      if (toRaw && !isValidIsoDate(toRaw)) {
        return res.status(400).json({ error: 'تاريخ النهاية غير صالح (YYYY-MM-DD)' });
      }

      const data = db.get();
      const overview = computeTreasuryOverview({
        files: data.files || [],
        clients: data.clients || [],
        transactions: data.transactions || [],
        fundEntries: data.fundEntries || [],
        officeExpenses: data.officeExpenses || [],
        monthCountingMethod: data.settings.monthCountingMethod,
        from: fromRaw || null,
        to: toRaw || null,
      });

      return res.json(overview);
    }
  );

  app.post(
    '/api/treasury/expenses',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const { date, category, amount, paymentMethod, beneficiary, note } = req.body || {};

      const resolvedDate = resolveDateInput(date);
      if (!resolvedDate) {
        return res.status(400).json({ error: 'تاريخ المصروف غير صالح (YYYY-MM-DD)' });
      }

      const resolvedCat = (category || 'other') as OfficeOperatingExpenseCategory;
      if (!OFFICE_EXPENSE_CATEGORIES.includes(resolvedCat)) {
        return res.status(400).json({ error: 'تصنيف المصروف غير صالح' });
      }

      const amountMinor = toMinorUnits(amount);
      if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
        return res.status(400).json({ error: 'مبلغ المصروف يجب أن يكون أكبر من 0' });
      }

      const cleanNote = typeof note === 'string' ? note.trim() : '';
      if (!cleanNote) {
        return res.status(400).json({ error: 'يرجى كتابة بيان / وصف المصروف' });
      }

      let resolvedMethod: OfficePaymentMethod | undefined;
      if (paymentMethod !== undefined && paymentMethod !== null && paymentMethod !== '') {
        if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
          return res.status(400).json({ error: 'طريقة الدفع غير صالحة' });
        }
        resolvedMethod = paymentMethod;
      }

      const data = db.get();
      data.officeExpenses = data.officeExpenses || [];

      const expense: OfficeOperatingExpense = {
        id: `oexp-${crypto.randomUUID().slice(0, 8)}-${crypto.randomBytes(2).toString('hex')}`,
        date: resolvedDate,
        category: resolvedCat,
        amount: amountMinor,
        paymentMethod: resolvedMethod,
        beneficiary: cleanOptionalString(beneficiary, 160),
        note: cleanNote.slice(0, 400),
        createdBy: req.user!.displayName,
        createdAt: new Date().toISOString(),
      };

      data.officeExpenses.unshift(expense);
      db.save();

      db.logAudit(
        'treasury',
        expense.id,
        'تسجيل مصروف تسيير للمكتب',
        req.user!.displayName,
        `مصروف مكتب (${resolvedCat}): ${expense.note} بمبلغ ${formatMoneyLTR(amountMinor)} بتاريخ ${resolvedDate}`
      );

      return res.status(201).json({ expense });
    }
  );

  app.patch(
    '/api/treasury/expenses/:id',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.officeExpenses = data.officeExpenses || [];
      const expense = data.officeExpenses.find((e) => e.id === req.params.id);
      if (!expense) {
        return res.status(404).json({ error: 'المصروف غير موجود' });
      }
      if (expense.voidedAt) {
        return res.status(400).json({ error: 'لا يمكن تعديل مصروف ملغى' });
      }

      const { date, category, amount, paymentMethod, beneficiary, note } = req.body || {};

      if (date !== undefined) {
        const resolvedDate = resolveDateInput(date);
        if (!resolvedDate) {
          return res.status(400).json({ error: 'تاريخ المصروف غير صالح (YYYY-MM-DD)' });
        }
        expense.date = resolvedDate;
      }

      if (category !== undefined) {
        if (!OFFICE_EXPENSE_CATEGORIES.includes(category)) {
          return res.status(400).json({ error: 'تصنيف المصروف غير صالح' });
        }
        expense.category = category;
      }

      if (amount !== undefined) {
        const amountMinor = toMinorUnits(amount);
        if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
          return res.status(400).json({ error: 'مبلغ المصروف يجب أن يكون أكبر من 0' });
        }
        expense.amount = amountMinor;
      }

      if (note !== undefined) {
        const cleanNote = typeof note === 'string' ? note.trim() : '';
        if (!cleanNote) {
          return res.status(400).json({ error: 'يرجى كتابة بيان / وصف المصروف' });
        }
        expense.note = cleanNote.slice(0, 400);
      }

      if (paymentMethod !== undefined) {
        if (paymentMethod === null || paymentMethod === '') {
          expense.paymentMethod = undefined;
        } else if (!VALID_PAYMENT_METHODS.includes(paymentMethod)) {
          return res.status(400).json({ error: 'طريقة الدفع غير صالحة' });
        } else {
          expense.paymentMethod = paymentMethod;
        }
      }

      if (beneficiary !== undefined) {
        expense.beneficiary = cleanOptionalString(beneficiary, 160);
      }

      expense.updatedBy = req.user!.displayName;
      expense.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'treasury',
        expense.id,
        'تعديل مصروف تسيير للمكتب',
        req.user!.displayName,
        `تعديل مصروف مكتب (${expense.category}): ${expense.note} بمبلغ ${formatMoneyLTR(expense.amount)}`
      );

      return res.json({ expense });
    }
  );

  app.post(
    '/api/treasury/expenses/:id/void',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.officeExpenses = data.officeExpenses || [];
      const expense = data.officeExpenses.find((e) => e.id === req.params.id);
      if (!expense) {
        return res.status(404).json({ error: 'المصروف غير موجود' });
      }
      if (expense.voidedAt) {
        return res.status(400).json({ error: 'تم إلغاء هذا المصروف مسبقاً' });
      }

      const reason = cleanOptionalString(req.body?.reason, 300) || 'إلغاء مصروف تسيير';
      expense.voidedAt = new Date().toISOString();
      expense.voidedBy = req.user!.displayName;
      expense.voidReason = reason;
      db.save();

      db.logAudit(
        'treasury',
        expense.id,
        'إلغاء مصروف تسيير للمكتب',
        req.user!.displayName,
        `إلغاء مصروف (${expense.note}) بمبلغ ${formatMoneyLTR(expense.amount)} — السبب: ${reason}`
      );

      return res.json({ expense });
    }
  );
}
