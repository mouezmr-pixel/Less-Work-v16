import type { Express, Response } from 'express';
import crypto from 'node:crypto';
import { db } from '../db.ts';
import { OfficeOperatingExpense, OfficeOperatingExpenseCategory, OfficePaymentMethod, PeriodSettlement } from '../../types/index.ts';
import { accountingDateOfChange, getAlgeriaTodayIso, isValidIsoDate, toMinorUnits, validateMovementDate } from '../../utils/money.ts';
import { formatMoneyLTR } from '../../utils/format.ts';
import { computePeriodSettlement, computeTreasuryOverview, OFFICE_EXPENSE_CATEGORIES } from '../../utils/treasury.ts';
import { AuthenticatedRequest, authMiddleware, cleanOptionalString, requireRoles } from './shared.ts';

const VALID_PAYMENT_METHODS: OfficePaymentMethod[] = ['cash', 'bank_transfer', 'cheque', 'ccp_baridimob'];

const resolveDateInput = (raw: unknown): string | null => validateMovementDate(raw).date ?? null;

const newExpenseId = () => `oexp-${crypto.randomUUID().slice(0, 8)}-${crypto.randomBytes(2).toString('hex')}`;

/** The expense as it stands now: an id taken before a correction still leads to the entry that replaced it. */
function currentExpense(id: string): OfficeOperatingExpense | undefined {
  const list = db.get().officeExpenses || [];
  let found = list.find((e) => e.id === id);
  for (let i = 0; found?.correctedToId && i < list.length; i++) {
    const next = list.find((e) => e.id === found!.correctedToId);
    if (!next) break;
    found = next;
  }
  return found;
}

/** Everything the treasury reads, as stored now. */
function treasuryInput() {
  const data = db.get();
  return {
    files: data.files || [],
    clients: data.clients || [],
    transactions: data.transactions || [],
    fundEntries: data.fundEntries || [],
    officeExpenses: data.officeExpenses || [],
    settlements: data.periodSettlements || [],
    monthCountingMethod: data.settings.monthCountingMethod,
  };
}

/** A settlement concerns one period with both ends. */
function readPeriod(raw: any): { from: string; to: string } | { error: string } {
  const from = typeof raw?.from === 'string' ? raw.from.trim() : '';
  const to = typeof raw?.to === 'string' ? raw.to.trim() : '';
  if (!isValidIsoDate(from) || !isValidIsoDate(to) || from > to) {
    return { error: 'حدّد بداية الفترة ونهايتها (YYYY-MM-DD)' };
  }
  return { from, to };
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

      const overview = computeTreasuryOverview({ ...treasuryInput(), from: fromRaw || null, to: toRaw || null });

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
        return res.status(400).json({ error: 'تاريخ المصروف غير صالح أو في المستقبل (YYYY-MM-DD)' });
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
        id: newExpenseId(),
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

  // The day, the category or the amount is a correction: the expense keeps what it stated, and a linked entry carries
  // the right figures from today on. Anything else only describes the expense and is edited in place.
  app.patch(
    '/api/treasury/expenses/:id',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      data.officeExpenses = data.officeExpenses || [];
      const stored = currentExpense(req.params.id);
      if (!stored) {
        return res.status(404).json({ error: 'المصروف غير موجود' });
      }
      if (stored.voidedAt) {
        return res.status(400).json({ error: 'لا يمكن تعديل مصروف ملغى' });
      }
      const expense = { ...stored }; // written back only once every field is valid

      const { date, category, amount, paymentMethod, beneficiary, note } = req.body || {};

      if (date !== undefined) {
        const resolvedDate = resolveDateInput(date);
        if (!resolvedDate) {
          return res.status(400).json({ error: 'تاريخ المصروف غير صالح أو في المستقبل (YYYY-MM-DD)' });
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

      const now = new Date().toISOString();
      const describe = (e: OfficeOperatingExpense) => `${e.note} (${e.category}) ${formatMoneyLTR(e.amount)} بتاريخ ${e.date}`;
      if (expense.date !== stored.date || expense.category !== stored.category || expense.amount !== stored.amount) {
        const changes = [
          expense.amount !== stored.amount && `المبلغ من ${formatMoneyLTR(stored.amount)} إلى ${formatMoneyLTR(expense.amount)}`,
          expense.date !== stored.date && `التاريخ من ${stored.date} إلى ${expense.date}`,
          expense.category !== stored.category && 'التصنيف',
        ].filter(Boolean);
        const reason = cleanOptionalString(req.body?.reason, 300) || `تصحيح ${changes.join('، ')}`;
        const corrected: OfficeOperatingExpense = {
          id: newExpenseId(),
          date: expense.date,
          accountingDate: accountingDateOfChange(stored),
          category: expense.category,
          amount: expense.amount,
          paymentMethod: expense.paymentMethod,
          beneficiary: expense.beneficiary,
          note: expense.note,
          correctedFromId: stored.id,
          createdBy: req.user!.displayName,
          createdAt: now,
        };
        stored.voidedAt = now;
        stored.voidedBy = req.user!.displayName;
        stored.voidReason = reason;
        stored.voidAccountingDate = corrected.accountingDate;
        stored.correctedToId = corrected.id;
        data.officeExpenses.unshift(corrected);
        db.save();
        db.logAudit(
          'treasury',
          stored.id,
          'تصحيح مصروف تسيير للمكتب',
          req.user!.displayName,
          `${describe(stored)} ← ${describe(corrected)} · القيد الجديد ${corrected.id} · السبب: ${reason}`
        );
        return res.json({ expense: corrected, corrected: stored });
      }

      expense.updatedBy = req.user!.displayName;
      expense.updatedAt = now;
      const before = describe(stored);
      Object.assign(stored, expense);
      db.save();

      db.logAudit(
        'treasury',
        expense.id,
        'تعديل مصروف تسيير للمكتب',
        req.user!.displayName,
        `تعديل بيان مصروف: ${before} ← ${describe(expense)}`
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
      const expense = currentExpense(req.params.id);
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
      expense.voidAccountingDate = accountingDateOfChange(expense);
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

  // What later cancellations and corrections change for a finished period. Computed on request: nothing is stored.
  app.get(
    '/api/treasury/settlements',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const period = readPeriod(req.query);
      if ('error' in period) return res.status(400).json(period);
      const current = computePeriodSettlement({ ...treasuryInput(), ...period });
      return res.json({ current, issued: [...(db.get().periodSettlements || [])].reverse() });
    }
  );

  // Issues that statement: numbered, dated and frozen. It records no movement, so no balance or report changes.
  app.post(
    '/api/treasury/settlements',
    authMiddleware,
    requireRoles(['manager', 'finance']),
    (req: AuthenticatedRequest, res: Response) => {
      const period = readPeriod(req.body);
      if ('error' in period) return res.status(400).json(period);
      const note = req.body?.note;
      if (note !== undefined && note !== null && typeof note !== 'string') {
        return res.status(400).json({ error: 'الملاحظة غير صالحة' });
      }
      if (period.to >= getAlgeriaTodayIso()) {
        return res.status(400).json({ error: 'لم تنته هذه الفترة بعد. تُعدّ التسوية لفترة منتهية فقط.' });
      }
      const draft = computePeriodSettlement({ ...treasuryInput(), ...period });
      if (draft.lines.length === 0) {
        return res.status(400).json({ error: 'لا توجد تصحيحات لاحقة تخص هذه الفترة' });
      }
      const data = db.get();
      const settlements = (data.periodSettlements = data.periodSettlements || []);
      const previous = settlements.filter((s) => s.from === period.from && s.to === period.to).at(-1);
      const covered = new Set(previous?.lines.map((l) => l.id));
      if (previous && draft.lines.every((l) => covered.has(l.id))) {
        return res.status(400).json({ error: `لا جديد منذ التسوية ${previous.number}` });
      }

      const year = getAlgeriaTodayIso().slice(0, 4);
      const count = settlements.filter((s) => s.number.startsWith(`TSW-${year}-`)).length;
      const settlement: PeriodSettlement = {
        id: `pset-${crypto.randomUUID()}`,
        number: `TSW-${year}-${String(count + 1).padStart(4, '0')}`,
        issuedAt: new Date().toISOString(),
        issuedBy: req.user!.displayName,
        ...(cleanOptionalString(note, 1000) ? { note: cleanOptionalString(note, 1000) } : {}),
        ...(previous ? { replaces: previous.number } : {}),
        ...draft,
      };
      settlements.push(settlement);
      db.save();
      db.logAudit(
        'treasury',
        settlement.id,
        'إصدار تسوية لفترة سابقة',
        req.user!.displayName,
        `${settlement.number} · الفترة ${period.from} ← ${period.to} · ${draft.lines.length} حركة · أثر TVA: ${formatMoneyLTR(draft.effect.tva)} · أثر الصندوق: ${formatMoneyLTR(draft.effect.netCash)}`
      );
      return res.status(201).json({ settlement });
    }
  );
}
