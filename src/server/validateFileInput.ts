import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';
import { isValidIsoDate, MAX_MINOR_UNITS } from '../utils/money.ts';

const MAX_AREA_M2 = 10_000_000;

/** Rejects impossible due dates and amounts before a file is created or edited. */
export function validateFileInput(req: Request, res: Response, next: NextFunction) {
  if (req.method !== 'POST' && req.method !== 'PATCH') return next();
  const b = { ...(req.body || {}), ...(req.body?.officeFeeSetup || {}) };
  const fail = (error: string) => res.status(400).json({ error });
  if (b.dueDate && !isValidIsoDate(b.dueDate)) return void fail('تاريخ التسليم غير صالح (YYYY-MM-DD)');
  const id = req.path.split('/')[1];
  const file: any = id ? db.get().files.find((f) => f.id === id) : undefined;
  const area = Number(b.newArea ?? b.area_m2 ?? b.landAreaM2 ?? file?.area_m2 ?? 0);
  const price = Number(b.newPricePerM2 ?? b.price_per_m2 ?? file?.price_per_m2 ?? 0);
  const areas = [area, Number(b.coveredAreaM2 ?? 0), Number(b.landAreaM2 ?? 0)];
  if (areas.some((a) => a > MAX_AREA_M2)) return void fail('المساحة أكبر من الحد المسموح');
  const amounts = [price, Number(b.fixedFee ?? 0), Number(b.newFixedFee ?? 0), Number(b.newFeeTotal ?? 0), area * price];
  if (amounts.some((v) => v > MAX_MINOR_UNITS)) return void fail('المبلغ أكبر من الحد المسموح');
  next();
}
