import { isDeepStrictEqual } from 'node:util';
import { validateFileInput } from '../validateFileInput.ts';
import { lockedFileError, ownerRefundable } from '../fundGuards.ts';
import { computeOfficeFee, applyOfficeFee, fixedGrossFee } from '../../utils/officeFee.ts';
import { followUpAccrualEndDate, getFileSupervisionRatePercent } from '../../utils/fund.ts';
import type { Express } from 'express';
import { Response } from 'express';
import crypto from 'node:crypto';
import { db, hashToken } from '../db.ts';
import { computeFileBalance, calculateFeeTotal, calculateTaxBreakdown, calculateDiscountedFee, getAlgeriaCurrentYear, getAlgeriaTodayIso, roundHalfUp } from '../../utils/money.ts';
import {
  validateFileCanClose,
  isOfficeAccountEnabled,
  isProjectFundEnabled,
  getCloseReasonLabel,
  normalizePermitStatus,
  getEffectiveCoveredAreaM2,
  applyCancelledFileBalance,
} from '../../utils/rules.ts';
import { computeProjectProgress } from '../../utils/progress.ts';
import {
  Client,
  Property,
  FileItem,
  Addendum,
  ServiceSnapshot,
  ServicePricingMethod,
  PercentageBasis,
  CloseReason,
} from '../../types/index.ts';
import { computeFundSummary } from '../../utils/fund.ts';
import {
  calculateFollowUpFee,
  calculateWorkshopMonths,
  getPercentageBasisLabel,
  sanitizeTemplateList,
  getServiceTaskTemplates,
} from '../../utils/services.ts';
import { formatNumber, formatMoneyLTR } from '../../utils/format.ts';
import { sanitizeDocumentForApi, canUserAccessDocument } from '../documents.ts';
import {
  AuthenticatedRequest,
  authMiddleware,
  requireRoles,
  requireStaff,
  requireStaffWrite,
  sanitizeClient,
  sanitizeAcquisitionFields,
  redactFileForRole,
  confirmDurable,
} from './shared.ts';

import { fileScopeGuard, visibleFiles } from '../access.ts';
import { allowedNextStatuses, isAllowedStatusTransition } from '../../utils/fileStatusFlow.ts';
const VALID_FILE_STATUSES = new Set<string>([
  'new',
  'preparing',
  'in_progress',
  'waiting_client',
  'waiting_authority',
  'blocked',
  'quality_review',
  'delivered',
  'closed',
  'disputed',
]);

/** True when the values an addendum was written against are no longer the file's values. */
function isAddendumStale(file: FileItem, addendum: Addendum): boolean {
  // Compared as stored: key order and undefined fields do not count as a change
  const same = (a: unknown, b: unknown) =>
    isDeepStrictEqual(JSON.parse(JSON.stringify(a ?? null)), JSON.parse(JSON.stringify(b ?? null)));
  if (addendum.type === 'budget_change') {
    return (
      !same(addendum.previousContractValue, file.contractValue) ||
      !same(addendum.previousEstimatedBudget, file.estimatedBudget)
    );
  }
  if (addendum.type === 'method_change') {
    return !same(addendum.previousServiceSnapshot, file.serviceSnapshot);
  }
  if (addendum.previousArea !== file.area_m2) return true;
  if (file.kind === 'workshop') return false;
  // The billed fee covers price and discount changes (a price per m² means nothing on a fixed file)
  return addendum.previousFeeTotal !== (file.fee_total ?? 0);
}

/** Applies an approved addendum: used both when the manager creates it and when a pending one is approved. */
function applyAddendum(file: FileItem, addendum: Addendum): void {
  if (addendum.type === 'budget_change') {
    const budget = addendum.newEstimatedBudget?.result ?? addendum.newContractValue;
    if (budget !== undefined) file.contractValue = Number(budget);
    if (addendum.newEstimatedBudget) file.estimatedBudget = addendum.newEstimatedBudget;
    if (file.workshopEstimate && budget !== undefined) {
      file.workshopEstimate = {
        ...file.workshopEstimate,
        estimatedConstructionCost: Number(budget),
        estimatedBudget: addendum.newEstimatedBudget ?? file.workshopEstimate.estimatedBudget,
      };
    }
  } else if (addendum.type === 'method_change') {
    const snapshot = addendum.newServiceSnapshot;
    if (snapshot) {
      if (!file.originalServiceSnapshot && file.serviceSnapshot) {
        file.originalServiceSnapshot = { ...file.serviceSnapshot };
      }
      file.serviceSnapshot = { ...snapshot };
      if (file.workshopEstimate && snapshot.pricingMethod === 'percentage') {
        file.workshopEstimate = { ...file.workshopEstimate, supervisionFeePercent: Number(snapshot.value) };
      }
    }
    if (addendum.newStartDate) file.startDate = addendum.newStartDate;
    if (addendum.newEndDate !== undefined) file.endDate = addendum.newEndDate;
  } else {
    file.area_m2 = addendum.newArea;
    if (file.coveredAreaM2 !== undefined) file.coveredAreaM2 = addendum.newArea;
    if (file.kind !== 'workshop') {
      const fixed = file.pricingMode === 'fixed';
      file.price_per_m2 = addendum.newPricePerM2;
      applyOfficeFee(
        file,
        computeOfficeFee(file, {
          area_m2: addendum.newArea,
          price_per_m2: addendum.newPricePerM2,
          fixedFee: fixed ? addendum.newFixedFee : undefined,
        })
      );
    }
  }
  file.updatedAt = new Date().toISOString();
}

function writeOffConflictError(
  fileId: string,
  newFeeTotal: number | null | undefined,
  transactions: import('../../utils/money.ts').TransactionRecord[]
): string | null {
  if (newFeeTotal === null || newFeeTotal === undefined) return null;
  const b = computeFileBalance(
    newFeeTotal,
    transactions.filter((t) => t.fileId === fileId)
  );
  if (b.writtenOffAmount > 0 && b.totalPaid + b.writtenOffAmount > newFeeTotal) {
    return 'لا يمكن تخفيض الأتعاب لأن مجموع المدفوع والمشطوب يتجاوز الأتعاب الجديدة. يرجى عكس قيد الشطب أولاً.';
  }
  return null;
}

export function registerFilesRoutes(app: Express): void {
  // Architects only reach files assigned to them (applies to /api/files/:id and every sub-route)
  app.use('/api/files/:id', authMiddleware, fileScopeGuard);
  app.use('/api/files', validateFileInput);

  // -------------------------------------------------------------
  // Files (Office & Workshop)
  // -------------------------------------------------------------
  app.get('/api/files', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const { kind, status, search } = req.query;
    const canSeeFinance = req.user?.role === 'manager' || req.user?.role === 'finance';

    let list = [...visibleFiles(data.files, req.user)];

    if (kind && (kind === 'office' || kind === 'workshop')) {
      list = list.filter((f) => f.kind === kind);
    }

    if (status) {
      list = list.filter((f) => f.status === status);
    }

    if (search) {
      const q = (search as string).toLowerCase().trim();
      list = list.filter((f) => {
        const client = data.clients.find((c) => c.id === f.clientId);
        return (
          f.code.toLowerCase().includes(q) ||
          f.title.toLowerCase().includes(q) ||
          client?.name.toLowerCase().includes(q) ||
          client?.phone?.includes(q)
        );
      });
    }

    // Attach client and property summary + balance
    const canSeeWorkshopFund =
      req.user?.role === 'manager' || req.user?.role === 'finance' || req.user?.role === 'workshop_lead';

    const enriched = list.map((f) => {
      const client = data.clients.find((c) => c.id === f.clientId);
      const property = data.properties.find((p) => p.id === f.propertyId);
      const fTxs = data.transactions.filter((t) => t.fileId === f.id);
      const fTasks = data.tasks.filter((t) => t.fileId === f.id);
      const balance = applyCancelledFileBalance(f, computeFileBalance(f.fee_total, fTxs));
      const projectProgress = computeProjectProgress(f, fTasks);

      return {
        ...redactFileForRole(f, req.user?.role),
        clientName: client?.name,
        clientPhone: client?.phone,
        propertyAddress: property?.address,
        projectProgress,
        balance: canSeeFinance ? balance : { agreedFee: 0, totalPaid: 0, remainingBalance: 0, isFullySettled: false },
      };
    });

    res.json(enriched);
  });

  app.post('/api/files', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const {
      // Client info (pick existing or create new)
      clientId,
      clientName,
      clientPhone,
      // Property info (pick existing or create new)
      propertyId,
      propertyAddress,
      propertyWilaya,
      area_m2,
      landAreaM2,
      coveredAreaM2,
      architecturalBrief,
      // File core fields
      kind = 'office',
      serviceType,
      study_source = 'our_office',
      originOfficeFileId,
      pricingMode = 'per_m2',
      price_per_m2,
      fixedFee,
      title,
      ownerId,
      dueDate,
      nextStep,
      serviceSnapshot,
      startDate,
      endDate,
    } = req.body;

    // Validate references up front; new client/property records are only saved once the file is accepted
    if (kind !== 'office' && kind !== 'workshop') {
      return res.status(400).json({ error: 'نوع الملف غير صالح' });
    }
    if (clientId && !data.clients.some((c) => c.id === clientId)) {
      return res.status(400).json({ error: 'الزبون المحدد غير موجود' });
    }
    if (propertyId) {
      const property = data.properties.find((p) => p.id === propertyId);
      if (!property || !clientId || property.clientId !== clientId) {
        return res.status(400).json({ error: 'العقار المحدد غير موجود أو لا يخص هذا الزبون' });
      }
    }
    const newRecords: Array<() => void> = [];

    let resolvedClientId = clientId;
    if (!resolvedClientId) {
      const cleanClientName = typeof clientName === 'string' ? clientName.trim() : '';
      const cleanClientPhone = typeof clientPhone === 'string' ? clientPhone.trim() : '';
      if (!cleanClientName || !cleanClientPhone) {
        return res.status(400).json({ error: 'اسم الزبون ورقم هاتفه مطلوبان لإنشاء ملف جديد' });
      }
      const rawToken = `token_${crypto.randomBytes(32).toString('hex')}`;
      const acq = sanitizeAcquisitionFields({
        acquisitionChannel: req.body.clientAcquisitionChannel ?? req.body.acquisitionChannel,
        acquisitionPlatform: req.body.clientAcquisitionPlatform ?? req.body.acquisitionPlatform,
        referrerTag: req.body.clientReferrerTag ?? req.body.referrerTag,
        marketingTags: req.body.marketingTags,
      });
      const newClient: Client = {
        id: `cli-${crypto.randomUUID()}`,
        name: (clientName as string).trim(),
        phone: (clientPhone as string).trim(),
        acquisitionChannel: acq.channel || (acq.referrerTag ? 'referral' : undefined),
        acquisitionPlatform: acq.platform,
        referrerTag: acq.referrerTag,
        marketingTags: acq.marketingTags,
        status: 'client',
        tokenHash: hashToken(rawToken),
        tokenExpiresAt: new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString(),
        tokenRevoked: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      newRecords.push(() => data.clients.unshift(newClient));
      resolvedClientId = newClient.id;
    }

    let resolvedPropId = propertyId;
    const numLandArea =
      landAreaM2 !== undefined && landAreaM2 !== '' && !isNaN(Number(landAreaM2))
        ? Number(landAreaM2)
        : Number(area_m2) || 0;
    const numCoveredArea =
      coveredAreaM2 !== undefined && coveredAreaM2 !== '' && !isNaN(Number(coveredAreaM2))
        ? Number(coveredAreaM2)
        : Number(area_m2) || numLandArea;
    const numArea = numCoveredArea > 0 ? numCoveredArea : numLandArea;

    if (!resolvedPropId) {
      const cleanPropAddr = typeof propertyAddress === 'string' ? propertyAddress.trim() : '';
      if (!cleanPropAddr || (numLandArea <= 0 && numArea <= 0)) {
        return res.status(400).json({ error: 'عنوان العقار والمساحة بالمتر المربع مطلوبان' });
      }
      const newProp: Property = {
        id: `prop-${crypto.randomUUID()}`,
        clientId: resolvedClientId,
        address: cleanPropAddr,
        wilaya: propertyWilaya ? String(propertyWilaya).trim() : '',
        area_m2: numLandArea > 0 ? numLandArea : numArea,
        createdAt: new Date().toISOString(),
      };
      newRecords.push(() => data.properties.push(newProp));
      resolvedPropId = newProp.id;
    }

    // Method validation per kind
    const isWorkshop = kind === 'workshop';
    let effectivePricingMethod = serviceSnapshot?.pricingMethod || pricingMode;

    if (isWorkshop) {
      if (
        serviceSnapshot &&
        (serviceSnapshot.pricingMethod === 'per_m2' || serviceSnapshot.pricingMethod === 'fixed')
      ) {
        return res.status(400).json({ error: 'خدمات ورشة الإنجاز تقبل فقط طريقة النسبة المئوية أو الأتعاب الشهرية' });
      }
      if (effectivePricingMethod === 'fixed') {
        // Legacy conversion for workshop fixed pricing
        effectivePricingMethod = 'percentage';
      } else if (effectivePricingMethod !== 'percentage' && effectivePricingMethod !== 'monthly') {
        return res.status(400).json({ error: 'خدمات ورشة الإنجاز تقبل فقط طريقة النسبة المئوية أو الأتعاب الشهرية' });
      }
      if (effectivePricingMethod === 'percentage' && serviceSnapshot?.value !== undefined) {
        const pct = Number(serviceSnapshot.value);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          return res.status(400).json({ error: 'نسبة أتعاب المتابعة يجب أن تكون بين 0 و 100%' });
        }
      }
    } else {
      if (effectivePricingMethod !== 'per_m2' && effectivePricingMethod !== 'fixed') {
        return res.status(400).json({ error: 'خدمات مكتب الدراسات تقبل فقط التسعير حسب المتر أو السعر الجزافي' });
      }
    }

    // Pricing calculation - only for office files
    const effectivePricingMode: 'per_m2' | 'fixed' =
      req.body.pricingMode === 'fixed' || req.body.pricingMode === 'per_m2'
        ? req.body.pricingMode
        : serviceSnapshot?.pricingMethod === 'fixed'
          ? 'fixed'
          : 'per_m2';

    const parsePositiveNumber = (raw: unknown): number | null => {
      if (raw === undefined || raw === null || raw === '' || typeof raw === 'boolean') return null;
      const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw.trim()) : NaN;
      return Number.isFinite(n) && n > 0 ? n : null;
    };

    let numPricePerM2 = 0;
    let numFixedFee = 0;
    if (!isWorkshop) {
      if (effectivePricingMode === 'fixed') {
        const rawFixed =
          fixedFee !== undefined
            ? fixedFee
            : req.body.fee_total !== undefined
              ? req.body.fee_total
              : serviceSnapshot?.value;
        const parsedFixed = parsePositiveNumber(rawFixed);
        if (parsedFixed === null) {
          return res.status(400).json({ error: 'الأتعاب الجزافية يجب أن تكون رقماً موجباً أكبر من الصفر' });
        }
        numFixedFee = parsedFixed;
      } else {
        const rawPerM2 = price_per_m2 !== undefined ? price_per_m2 : serviceSnapshot?.value;
        const parsedPerM2 = parsePositiveNumber(rawPerM2);
        if (parsedPerM2 === null) {
          return res.status(400).json({ error: 'السعر للمتر المربع يجب أن يكون رقماً موجباً أكبر من الصفر' });
        }
        numPricePerM2 = parsedPerM2;
      }
    }

    const grossFeeHT: number | null = isWorkshop
      ? null
      : calculateFeeTotal(numArea, effectivePricingMode === 'fixed' ? numFixedFee : numPricePerM2, effectivePricingMode);

    const rawDiscountType = req.body.discountType;
    const discountType: 'none' | 'amount' | 'percent' =
      rawDiscountType === 'amount' || rawDiscountType === 'percent' ? rawDiscountType : 'none';
    if (discountType !== 'none' && req.user!.role !== 'manager' && req.user!.role !== 'finance') {
      return res.status(403).json({ error: 'منح التخفيض مقتصر على مسير المكتب والمالية' });
    }
    const rawDiscountValue = req.body.discountValue !== undefined ? Number(req.body.discountValue) : 0;
    if (!isWorkshop && discountType !== 'none') {
      if (isNaN(rawDiscountValue) || rawDiscountValue < 0) {
        return res.status(400).json({ error: 'قيمة التخفيض يجب أن تكون موجبة' });
      }
      if (discountType === 'percent' && rawDiscountValue > 100) {
        return res.status(400).json({ error: 'نسبة التخفيض يجب ألا تتجاوز 100%' });
      }
      if (discountType === 'amount' && grossFeeHT !== null && rawDiscountValue > grossFeeHT) {
        return res.status(400).json({ error: 'مبلغ التخفيض لا يمكن أن يتجاوز الأتعاب الخام' });
      }
    }
    const discountRes = isWorkshop
      ? null
      : calculateDiscountedFee(grossFeeHT, { discountType, discountValue: rawDiscountValue });
    const baseFeeHT: number | null = discountRes ? discountRes.netAmountHt : null;
    const discountReason = req.body.discountReason ? String(req.body.discountReason).trim() || undefined : undefined;

    const taxEnabled = Boolean(req.body.taxEnabled);
    const rawTaxRate = req.body.taxRate !== undefined ? Number(req.body.taxRate) : (data.settings.defaultTaxRate ?? 19);
    if (taxEnabled && req.body.taxRate !== undefined && (!Number.isFinite(rawTaxRate) || rawTaxRate < 0 || rawTaxRate > 100)) {
      return res.status(400).json({ error: 'نسبة الضريبة يجب أن تكون بين 0 و 100%' });
    }
    const taxRate = taxEnabled && !isNaN(rawTaxRate) ? rawTaxRate : 0;
    const taxLabel = (req.body.taxLabel ? String(req.body.taxLabel).trim() : data.settings.taxLabel) || 'TVA';

    const taxCalc = isWorkshop
      ? {
          taxEnabled,
          taxRate,
          taxLabel,
          amountHT: null as number | null,
          taxAmount: 0,
          amountTTC: null as number | null,
        }
      : calculateTaxBreakdown(baseFeeHT, { taxEnabled, taxRate, taxLabel });
    const feeTotal: number | null = isWorkshop ? null : taxCalc.amountTTC;

    // Resolve matching service template for default tasks and quality checklist
    const matchedService = (data.services || []).find(
      (s) =>
        (serviceSnapshot?.serviceId && s.id === serviceSnapshot.serviceId) ||
        (serviceType && (s.id === serviceType || s.name === serviceType))
    );

    // Generate monotonic collision-free file code (H4 + M6 Africa/Algiers year)
    const currentYear = getAlgeriaCurrentYear();
    const prefix = kind === 'workshop' ? 'WRK' : 'ARCH';
    const counterKey = `${prefix}-${currentYear}`;
    data.settings.fileSequenceCounters = data.settings.fileSequenceCounters || {};
    const persistedCounter = Number(data.settings.fileSequenceCounters[counterKey] || 0);
    let maxExistingSuffix = 0;
    for (const f of data.files) {
      if (f.code && f.code.startsWith(`${counterKey}-`)) {
        const tail = Number(f.code.slice(counterKey.length + 1));
        if (Number.isFinite(tail) && tail > maxExistingSuffix) {
          maxExistingSuffix = tail;
        }
      }
    }
    let nextSeqNum = Math.max(persistedCounter, maxExistingSuffix) + 1;
    let code = `${counterKey}-${String(nextSeqNum).padStart(3, '0')}`;
    while (data.files.some((f) => f.code === code)) {
      nextSeqNum++;
      code = `${counterKey}-${String(nextSeqNum).padStart(3, '0')}`;
    }
    data.settings.fileSequenceCounters[counterKey] = nextSeqNum;

    // Default quality checklist items (prefer service template checklist if present)
    const templateChecklist = sanitizeTemplateList(matchedService?.defaultQualityChecklist);
    const defaultChecklist =
      templateChecklist.length > 0
        ? templateChecklist.map((label, idx) => ({
            id: `qc-${crypto.randomUUID()}-${idx + 1}`,
            label,
            isCompleted: false,
          }))
        : kind === 'office'
          ? [
              {
                id: `qc-${crypto.randomUUID()}-1`,
                label: 'مطابقة مخطط الكتلة ومخطط الموقع للدفتر العقاري',
                isCompleted: false,
              },
              {
                id: `qc-${crypto.randomUUID()}-2`,
                label: 'مراجعة المخططات الهندسية والارتدادات القانونية مع CTC',
                isCompleted: false,
              },
              {
                id: `qc-${crypto.randomUUID()}-3`,
                label: 'ختم وتوقيع المخططات من المهندس المعماري المعتمد',
                isCompleted: false,
              },
              {
                id: `qc-${crypto.randomUUID()}-4`,
                label: 'استلام وصل الإيداع الرسمي من الشباك الموحد للبلدية',
                isCompleted: false,
              },
              {
                id: `qc-${crypto.randomUUID()}-5`,
                label: 'المطابقة النهائية والتسليم للزبون بعد صدور الرخصة',
                isCompleted: false,
              },
            ]
          : [
              {
                id: `qcw-${crypto.randomUUID()}-1`,
                label: 'أخذ المقاسات الميدانية وتدقيق المخططات في الورشة',
                isCompleted: false,
              },
              {
                id: `qcw-${crypto.randomUUID()}-2`,
                label: 'مطابقة المواد والصلابة والعزل واعتماد العينة من الزبون',
                isCompleted: false,
              },
              {
                id: `qcw-${crypto.randomUUID()}-3`,
                label: 'فحص اللحام والطلاء النهائي والتجهيزات',
                isCompleted: false,
              },
              {
                id: `qcw-${crypto.randomUUID()}-4`,
                label: 'محضر الاستلام المؤقت بعد التركيب (PV de Réception)',
                isCompleted: false,
              },
            ];

    const assignedOwner = data.users.find((u) => u.id === ownerId);

    const fileStartDate =
      kind === 'workshop'
        ? startDate || serviceSnapshot?.startDate || getAlgeriaTodayIso()
        : undefined;
    const fileEndDate = kind === 'workshop' ? endDate || serviceSnapshot?.endDate || undefined : undefined;

    let resolvedSnapshot: ServiceSnapshot | undefined = serviceSnapshot;
    if (!resolvedSnapshot && matchedService) {
      resolvedSnapshot = {
        serviceId: matchedService.id,
        serviceName: matchedService.name,
        pricingMethod: matchedService.pricingMethod,
        value: matchedService.suggestedValue,
        percentageBasis: matchedService.percentageBasis,
        monthlyAmount: matchedService.monthlyAmount,
        estimatedCostPerM2: matchedService.estimatedCostPerM2,
      };
    }

    if (resolvedSnapshot && kind === 'workshop') {
      resolvedSnapshot = { ...resolvedSnapshot };
      resolvedSnapshot.startDate = resolvedSnapshot.startDate || fileStartDate;
      resolvedSnapshot.endDate = resolvedSnapshot.endDate || fileEndDate;
      if (resolvedSnapshot.pricingMethod === 'percentage' && !resolvedSnapshot.percentageBasis) {
        resolvedSnapshot.percentageBasis = 'actual_expenses';
      }
      if (resolvedSnapshot.pricingMethod === 'monthly' && resolvedSnapshot.monthlyAmount === undefined) {
        resolvedSnapshot.monthlyAmount = resolvedSnapshot.value;
      }
    }

    const resolvedOfficeAccountEnabled =
      req.body.officeAccountEnabled !== undefined ? Boolean(req.body.officeAccountEnabled) : !isWorkshop;
    const resolvedProjectFundEnabled =
      req.body.projectFundEnabled !== undefined || req.body.fundEnabled !== undefined
        ? Boolean(req.body.projectFundEnabled ?? req.body.fundEnabled)
        : isWorkshop;

    const newFile: FileItem = {
      id: `fil-${crypto.randomUUID()}`,
      code,
      clientId: resolvedClientId,
      propertyId: resolvedPropId,
      title: title?.trim() || `${kind === 'office' ? 'مشروع معماري' : 'أشغال ورشة'} - ${code}`,
      kind,
      serviceType: serviceType || (kind === 'office' ? 'building_permit' : 'carpentry'),
      study_source: study_source || 'our_office',
      originOfficeFileId: kind === 'workshop' ? originOfficeFileId : undefined,
      pricingMode: isWorkshop ? effectivePricingMethod : effectivePricingMode,
      area_m2: numArea,
      landAreaM2: numLandArea > 0 ? numLandArea : undefined,
      coveredAreaM2: numCoveredArea > 0 ? numCoveredArea : undefined,
      architecturalBrief: architecturalBrief || undefined,
      price_per_m2: isWorkshop ? undefined : effectivePricingMode === 'fixed' ? 0 : numPricePerM2,
      fee_ht: isWorkshop ? null : taxCalc.amountHT,
      grossAmountHt: isWorkshop ? null : grossFeeHT,
      discountType: isWorkshop ? undefined : discountRes?.discountType,
      discountValue: isWorkshop ? undefined : discountRes?.discountValue,
      discountAmountHt: isWorkshop ? undefined : discountRes?.discountAmountHt,
      discountReason: isWorkshop ? undefined : discountReason,
      taxEnabled: taxCalc.taxEnabled,
      taxRate: taxCalc.taxEnabled ? taxCalc.taxRate : 0,
      taxLabel: taxCalc.taxLabel,
      tax_amount: taxCalc.taxAmount,
      fee_total: isWorkshop ? null : feeTotal,
      contractValue:
        isWorkshop && req.body.contractValue
          ? Number(req.body.contractValue)
          : isWorkshop && req.body.estimatedBudget?.result
            ? Number(req.body.estimatedBudget.result)
            : undefined,
      estimatedBudget: isWorkshop && req.body.estimatedBudget ? req.body.estimatedBudget : undefined,
      quoteStatus: 'draft',
      status: 'new',
      waitingClientReason: '',
      blockedReason: '',
      permitTracking: {
        status: 'not_submitted',
      },
      qualityChecklist: defaultChecklist,
      ownerId: assignedOwner?.id || req.user?.id,
      ownerName: assignedOwner?.displayName || req.user?.displayName,
      dueDate: dueDate || undefined,
      officeAccountEnabled: resolvedOfficeAccountEnabled,
      fundEnabled: resolvedProjectFundEnabled,
      projectFundEnabled: resolvedProjectFundEnabled,
      startDate: fileStartDate,
      endDate: fileEndDate,
      nextStep: nextStep?.trim() || 'إعداد كشف المقايسة والاتفاقية وتحديد موعد مع الزبون',
      serviceSnapshot: resolvedSnapshot,
      originalServiceSnapshot: resolvedSnapshot ? JSON.parse(JSON.stringify(resolvedSnapshot)) : undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    newRecords.forEach((save) => save());
    data.files.unshift(newFile);

    // Seed default tasks from selected service template if present
    const templateTaskItems = getServiceTaskTemplates(matchedService);
    if (templateTaskItems.length > 0) {
      const baseTs = Date.now();
      templateTaskItems.forEach((item, idx) => {
        const w = item.weightPercent ?? item.weight;
        data.tasks.push({
          id: `tsk-${baseTs}-${idx + 1}-${crypto.randomBytes(2).toString('hex')}`,
          fileId: newFile.id,
          title: item.title,
          ownerId: newFile.ownerId,
          ownerName: newFile.ownerName,
          dueDate: newFile.dueDate,
          status: 'todo',
          publishedToClient: false,
          ...(w !== undefined ? { weight: w, weightPercent: w } : {}),
          ...(item.estimatedHours !== undefined ? { estimatedHours: item.estimatedHours } : {}),
          createdAt: new Date().toISOString(),
        });
      });
    }

    db.save();
    db.logAudit(
      'file',
      newFile.id,
      'فتح ملف جديد',
      req.user?.displayName || 'المستخدم',
      `إنشاء الملف ${newFile.code} بقيمة أتعاب ${feeTotal !== null ? formatMoneyLTR(feeTotal) : 'نسبة/شهرية'}`
    );

    res.status(201).json(redactFileForRole(newFile, req.user?.role));
  });

  app.get('/api/files/:id', authMiddleware, requireStaff, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const file = data.files.find((f) => f.id === req.params.id);
    if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

    const client = data.clients.find((c) => c.id === file.clientId);
    const property = data.properties.find((p) => p.id === file.propertyId);
    const tasks = data.tasks.filter((t) => t.fileId === file.id);
    const documents = data.documents
      .filter((d) => d.fileId === file.id && canUserAccessDocument(d, req.user?.role))
      .map(sanitizeDocumentForApi);
    const addenda = data.addenda.filter((a) => a.fileId === file.id);
    const originFile = file.originOfficeFileId ? data.files.find((f) => f.id === file.originOfficeFileId) : undefined;

    const canSeeFinance = req.user?.role === 'manager' || req.user?.role === 'finance';
    const canSeeWorkshopFund =
      req.user?.role === 'manager' || req.user?.role === 'finance' || req.user?.role === 'workshop_lead';
    const fileTransactions = data.transactions.filter((t) => t.fileId === file.id);
    const balance = applyCancelledFileBalance(file, computeFileBalance(file.fee_total, fileTransactions));

    // Also compute workshopFollowUp for dual-track office files with fundEnabled & workshopEstimate/budget
    let workshopFollowUp: any = undefined;
    const hasDualTrackEstimate =
      file.kind === 'office' &&
      Boolean(file.fundEnabled || file.projectFundEnabled) &&
      Boolean(file.workshopEstimate || file.estimatedBudget || file.contractValue);

    if ((file.kind === 'workshop' || hasDualTrackEstimate) && canSeeWorkshopFund) {
      const snap =
        file.kind === 'workshop'
          ? file.serviceSnapshot
          : {
              pricingMethod: 'percentage' as ServicePricingMethod,
              value: file.workshopEstimate?.supervisionFeePercent ?? 15,
              percentageBasis: file.workshopEstimate?.feeBasis ?? ('actual_expenses' as PercentageBasis),
            };
      const method = snap?.pricingMethod === 'monthly' ? 'monthly' : 'percentage';
      const rate = snap?.value ?? 15;
      const basis = snap?.percentageBasis || 'actual_expenses';
      const basisLabel = getPercentageBasisLabel(basis);
      const monthlyAmt =
        (snap as any)?.monthlyAmount !== undefined
          ? (snap as any).monthlyAmount
          : method === 'monthly'
            ? snap?.value || 0
            : 0;
      const startDate = file.startDate || (snap as any)?.startDate || file.createdAt.split('T')[0];
      const endDate = file.endDate || (snap as any)?.endDate;
      const monthCountingMethod = data.settings.monthCountingMethod || 'started_month';

      const fileFundEntries = (data.fundEntries || []).filter((e) => e.fileId === file.id);
      const fundSummary = computeFundSummary(fileFundEntries, { file, monthCountingMethod: data.settings.monthCountingMethod });
      const actualExpenses = fundSummary.constructionExpenses;
      const contractValue =
        file.workshopEstimate?.estimatedConstructionCost || file.contractValue || file.estimatedBudget?.result || 0;
      const ownerFundsReceived = fundSummary.totalDeposits;

      let followUpFee = 0;
      let displayString = '';
      let monthsCount = 0;

      if (method === 'monthly') {
        monthsCount = calculateWorkshopMonths(
          startDate,
          followUpAccrualEndDate(file),
          monthCountingMethod
        );
        followUpFee = monthsCount * monthlyAmt;
        displayString = `${monthsCount} شهر × ${formatNumber(monthlyAmt)} دج`;
      } else {
        followUpFee = calculateFollowUpFee(rate, basis, {
          actualExpenses,
          contractValue,
          ownerFundsReceived,
        });
        displayString = `${rate}% من ${basisLabel}`;
      }

      const exceedsBudget = fundSummary.status === 'over' || (actualExpenses > contractValue && contractValue > 0);

      workshopFollowUp = {
        method,
        rate,
        basis,
        basisLabel,
        monthlyAmount: monthlyAmt,
        monthsCount,
        startDate,
        endDate,
        displayString,
        followUpFee,
        actualExpenses,
        contractValue,
        ownerFundsReceived,
        exceedsBudget,
        showBudgetExceededAlert: req.user?.role === 'manager' && exceedsBudget,
        fieldProgressPercent: file.fieldProgressPercent ?? 0,
        fieldProgressNote: file.fieldProgressNote,
      };
    }

    const projectProgress = computeProjectProgress(file, tasks);

    res.json({
      file: {
        ...redactFileForRole(file, req.user?.role),
        officeDirectCosts: canSeeFinance ? file.officeDirectCosts || [] : undefined,
      },
      projectProgress,
      client: client ? sanitizeClient(client) : undefined,
      property,
      originFile: originFile ? { id: originFile.id, code: originFile.code, title: originFile.title } : null,
      tasks,
      documents,
      addenda: canSeeFinance ? addenda : [],
      transactions: canSeeFinance ? fileTransactions : [],
      balance: canSeeFinance ? balance : { agreedFee: 0, totalPaid: 0, remainingBalance: 0, isFullySettled: false },
      workshopFollowUp,
      canSeeFinance,
    });
  });

  app.get(
    '/api/files/:id/situations',
    authMiddleware,
    requireRoles(['manager', 'finance', 'workshop_lead']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      if (req.user?.role === 'client' && file.clientId !== req.user.clientId) {
        return res.status(403).json({ error: 'غير مصرح لك بالوصول لهذا الملف' });
      }

      const isClient = req.user?.role === 'client';
      const situationDocs = (data.documents || []).filter(
        (d) => d.fileId === file.id && d.docType === 'situation' && (!isClient || d.isPublishedToClient)
      );

      const snap = file.serviceSnapshot;
      const method = snap?.pricingMethod === 'monthly' ? 'monthly' : 'percentage';
      const rate = snap?.value || 15;
      const basis = snap?.percentageBasis || 'actual_expenses';
      const basisLabel = getPercentageBasisLabel(basis);
      const monthlyAmt =
        snap?.monthlyAmount !== undefined ? snap.monthlyAmount : method === 'monthly' ? snap?.value || 0 : 0;
      const startDate = file.startDate || snap?.startDate || file.createdAt.split('T')[0];
      const endDate = file.endDate || snap?.endDate;
      const monthCountingMethod = data.settings.monthCountingMethod || 'started_month';

      const fileFundEntries = (data.fundEntries || []).filter((e) => e.fileId === file.id);
      const fundSummary = computeFundSummary(fileFundEntries, { file, monthCountingMethod: data.settings.monthCountingMethod });
      const actualExpenses = fundSummary.constructionExpenses;
      const contractValue = file.contractValue || file.estimatedBudget?.result || 0;
      const ownerFundsReceived = fundSummary.totalDeposits;

      let currentFollowUpFee = 0;
      let currentDisplayString = '';
      let currentMonthsCount = 0;

      if (method === 'monthly') {
        currentMonthsCount = calculateWorkshopMonths(
          startDate,
          followUpAccrualEndDate(file),
          monthCountingMethod
        );
        currentFollowUpFee = currentMonthsCount * monthlyAmt;
        currentDisplayString = `${currentMonthsCount} شهر × ${formatNumber(monthlyAmt)} دج`;
      } else {
        currentFollowUpFee = calculateFollowUpFee(rate, basis, {
          actualExpenses,
          contractValue,
          ownerFundsReceived,
        });
        currentDisplayString = `${rate}% من ${basisLabel}`;
      }

      const exceedsBudget = fundSummary.status === 'over' || (actualExpenses > contractValue && contractValue > 0);

      // Map situations; issued situations are frozen snapshots and must not change when months pass
      const situations = situationDocs.map((doc, idx) => {
        if (doc.situationSnapshot) {
          const s = doc.situationSnapshot;
          return {
            id: doc.id,
            number: idx + 1,
            title: doc.title,
            date: doc.createdAt.split('T')[0],
            isPublishedToClient: doc.isPublishedToClient,
            method: s.method,
            displayString: s.displayString,
            followUpFee: s.followUpFee,
            rate: s.rate,
            percentageBasis: s.percentageBasis,
            percentageBasisLabel: s.percentageBasisLabel,
            monthsCount: s.monthsCount,
            monthlyAmount: s.monthlyAmount,
          };
        }

        // Freeze snapshot at issuance date
        const situationDate = doc.createdAt.split('T')[0];
        let sitFee = 0;
        let sitDisplay = '';
        let sitMonths = 0;

        if (method === 'monthly') {
          sitMonths = calculateWorkshopMonths(startDate, situationDate, monthCountingMethod);
          sitFee = sitMonths * monthlyAmt;
          sitDisplay = `${sitMonths} شهر × ${formatNumber(monthlyAmt)} دج`;
        } else {
          sitFee = currentFollowUpFee;
          sitDisplay = currentDisplayString;
        }

        doc.situationSnapshot = {
          method,
          displayString: sitDisplay,
          followUpFee: sitFee,
          rate: method === 'percentage' ? rate : undefined,
          percentageBasis: method === 'percentage' ? basis : undefined,
          percentageBasisLabel: method === 'percentage' ? basisLabel : undefined,
          monthsCount: method === 'monthly' ? sitMonths : undefined,
          monthlyAmount: method === 'monthly' ? monthlyAmt : undefined,
          calculationDate: situationDate,
        };

        return {
          id: doc.id,
          number: idx + 1,
          title: doc.title,
          date: situationDate,
          isPublishedToClient: doc.isPublishedToClient,
          method,
          displayString: sitDisplay,
          followUpFee: sitFee,
          rate,
          percentageBasis: basis,
          percentageBasisLabel: basisLabel,
          monthsCount: sitMonths,
          monthlyAmount: monthlyAmt,
        };
      });

      res.json({
        situations,
        followUpInfo: {
          method,
          rate,
          basis,
          basisLabel,
          monthlyAmount: monthlyAmt,
          monthsCount: currentMonthsCount,
          startDate,
          endDate,
          displayString: currentDisplayString,
          followUpFee: currentFollowUpFee,
          actualExpenses,
          contractValue,
          ownerFundsReceived,
          exceedsBudget,
          showBudgetExceededAlert: req.user?.role === 'manager' && exceedsBudget,
        },
      });
    }
  );

  app.patch('/api/files/:id', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const file = data.files.find((f) => f.id === req.params.id);
    if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

    const {
      title,
      serviceType,
      status,
      quoteStatus,
      area_m2,
      landAreaM2,
      coveredAreaM2,
      architecturalBrief,
      price_per_m2,
      pricingMode,
      ownerId,
      ownerName,
      dueDate,
      nextStep,
      waitingClientReason,
      blockedReason,
      permitTracking,
      study_source,
      originOfficeFileId,
      editReason,
      closeReason,
      closeNote,
      settleOfficeFeeToPaid,
      progressMode,
      manualProgressPercent,
      progressStageLabel,
      officeAccountEnabled,
      officeFeeSetup,
      fundEnabled,
      projectFundEnabled,
      taxEnabled,
      taxRate,
      taxLabel,
      discountType,
      discountValue,
      discountReason,
    } = req.body;

    // L4: Guard string fields against non-string payloads
    for (const [fieldName, rawVal] of [
      ['title', title],
      ['editReason', editReason],
      ['closeNote', closeNote],
      ['nextStep', nextStep],
      ['waitingClientReason', waitingClientReason],
      ['blockedReason', blockedReason],
    ] as const) {
      if (rawVal !== undefined && rawVal !== null && typeof rawVal !== 'string') {
        return res.status(400).json({ error: `قيمة الحقل ${fieldName} غير صالحة` });
      }
    }

    const userRole = req.user?.role;
    const isManagerOrFinance = userRole === 'manager' || userRole === 'finance';

    // H1: Financial pricing/tax/discount/budget fields strictly restricted to ['manager', 'finance']
    const touchesOfficeFinancialFields =
      price_per_m2 !== undefined ||
      req.body.pricePerM2 !== undefined ||
      req.body.agreedFee !== undefined ||
      req.body.lumpSumFee !== undefined ||
      req.body.fixedFee !== undefined ||
      req.body.fee_total !== undefined ||
      pricingMode !== undefined ||
      discountType !== undefined ||
      discountValue !== undefined ||
      discountReason !== undefined ||
      taxEnabled !== undefined ||
      req.body.tvaEnabled !== undefined ||
      taxRate !== undefined ||
      req.body.tvaRate !== undefined ||
      taxLabel !== undefined ||
      officeAccountEnabled !== undefined ||
      req.body.officeFinanceEnabled !== undefined ||
      fundEnabled !== undefined ||
      projectFundEnabled !== undefined ||
      officeFeeSetup !== undefined ||
      req.body.contractValue !== undefined ||
      req.body.estimatedBudget !== undefined ||
      req.body.workshopEstimate !== undefined ||
      req.body.workshopFollowUp !== undefined ||
      req.body.serviceSnapshot !== undefined;

    if (touchesOfficeFinancialFields && !isManagerOrFinance) {
      if (
        file.quoteStatus === 'accepted' &&
        req.body.serviceSnapshot &&
        (req.body.serviceSnapshot.pricingMethod !== file.serviceSnapshot?.pricingMethod ||
          req.body.serviceSnapshot.value !== file.serviceSnapshot?.value ||
          req.body.serviceSnapshot.percentageBasis !== file.serviceSnapshot?.percentageBasis ||
          req.body.serviceSnapshot.monthlyAmount !== file.serviceSnapshot?.monthlyAmount)
      ) {
        return res.status(400).json({
          error:
            'لا يمكن تعديل طريقة أو أتعاب المتابعة مباشرة بعد قبول الزبون للمقايسة. يجب إنشاء ملحق تعديلي (Avenant).',
          requiresAddendum: true,
        });
      }
      return res.status(403).json({
        error: 'تعديل التسعير أو الضريبة أو التخفيض أو إعدادات الحساب المالي مقتصر على مسير المكتب والمالية',
      });
    }

    // Closed / dispute-frozen files cannot have their financial terms rewritten
    const frozenTerms = lockedFileError(file);
    if (frozenTerms) {
      const financialKeys = [
        'price_per_m2', 'area_m2', 'coveredAreaM2', 'fixedFee', 'pricingMode', 'discountType', 'discountValue',
        'taxEnabled', 'taxRate', 'serviceSnapshot', 'contractValue', 'estimatedBudget', 'workshopEstimate',
        'officeFeeSetup', 'officeAccountEnabled', 'projectFundEnabled', 'fundEnabled', 'quoteStatus',
      ];
      const current = file as unknown as Record<string, unknown>;
      const changes = financialKeys.some((key) => {
        const value = req.body[key];
        if (value === undefined) return false;
        const before = key === 'fixedFee' ? fixedGrossFee(file) : current[key];
        return JSON.stringify(value) !== JSON.stringify(before);
      });
      if (changes) return res.status(400).json({ error: frozenTerms });
    }

    const nextQuoteStatus = req.body.quoteStatus;
    if (nextQuoteStatus !== undefined && nextQuoteStatus !== file.quoteStatus) {
      if (!['draft', 'accepted', 'rejected'].includes(nextQuoteStatus)) {
        return res.status(400).json({ error: 'حالة المقايسة غير صالحة' });
      }
      if (file.quoteStatus === 'accepted' && userRole !== 'manager') {
        return res.status(403).json({ error: 'التراجع عن قبول الزبون للمقايسة مقتصر على مسير المكتب' });
      }
    }

    // M1: only known statuses are accepted, and a brand-new file cannot jump straight to review/delivery
    if (status !== undefined && status !== file.status) {
      if (typeof status !== 'string' || !VALID_FILE_STATUSES.has(status)) {
        return res.status(400).json({ error: 'حالة الملف غير صالحة' });
      }
      // Frozen/closed files have their own dedicated rules right below (dispute actions, manager-only re-open)
      const frozen = file.status === 'closed' || file.status === 'disputed' || (file.status as string) === 'cancelled';
      if (!frozen && status !== 'disputed' && !isAllowedStatusTransition(file.status, status as FileItem['status'])) {
        return res.status(400).json({
          error: `لا يمكن نقل الملف من الحالة «${file.status}» إلى «${status}». الحالات المتاحة: ${allowedNextStatuses(file.status).join('، ') || 'لا شيء'}`,
          code: 'INVALID_STATUS_TRANSITION',
        });
      }
    }

    // M1 & H2: Terminal & frozen state guards
    if (status === 'disputed' && file.status !== 'disputed') {
      return res.status(400).json({
        error: 'يجب استخدام إجراء التجميد للنزاع المالي (dispute-close) لتحديد حالة النزاع',
      });
    }

    if (
      (file.status === 'closed' || (file.status as string) === 'cancelled' || file.status === 'disputed') &&
      status !== undefined &&
      status !== file.status
    ) {
      if (userRole !== 'manager') {
        return res.status(403).json({ error: 'إعادة فتح الملفات المغلقة والمؤرشفة أو المجمدة مقتصرة على مسير المكتب' });
      }
      if (file.status === 'closed') {
        file.closedAt = undefined;
        file.closedBy = undefined;
        file.closeReason = undefined;
        file.closeNote = undefined;
        file.cancelledAt = undefined;
        file.cancelledBy = undefined;
      }
    }

    // H2: Closing or cancelling a file is strictly restricted to ['manager', 'finance']
    if ((status === 'closed' || status === 'cancelled') && status !== file.status) {
      if (!isManagerOrFinance) {
        return res.status(403).json({
          error: 'إغلاق أو إلغاء الملفات مقتصر على مسير المكتب والمالية',
        });
      }
      if (settleOfficeFeeToPaid === true && userRole !== 'manager') {
        return res.status(403).json({
          error: 'تخفيض وتسوية الأتعاب التعاقدية عند الإلغاء مقتصر حصرياً على مسير المكتب',
        });
      }
    }

    // RULE 6: File Closing vs Cancellation / Archiving Without Execution
    if (status === 'closed' && file.status !== 'closed') {
      const fTxs = data.transactions.filter((t) => t.fileId === file.id);
      const balance = computeFileBalance(file.fee_total, fTxs);
      const cancellationReasons: CloseReason[] = [
        'quote_rejected',
        'client_no_response',
        'project_stopped',
        'duplicate_or_error',
        'other',
      ];

      const openFundBalances: string[] = [];
      if (isProjectFundEnabled(file)) {
        const x = computeFundSummary(
          (data.fundEntries || []).filter((e) => e.fileId === file.id),
          { file, monthCountingMethod: data.settings.monthCountingMethod }
        );
        if (ownerRefundable(x) > 0) openFundBalances.push(`فائض للمالك لم يُرجع: ${formatMoneyLTR(ownerRefundable(x))}`);
        if ((x.totalRemainingPayables || 0) > 0)
          openFundBalances.push(`ديون موردين غير مسددة: ${formatMoneyLTR(x.totalRemainingPayables || 0)}`);
        if (x.deferredOfficeFee > 0)
          openFundBalances.push(`أتعاب مكتب مستحقة لم تُسحب: ${formatMoneyLTR(x.deferredOfficeFee)}`);
        if (x.deferredOfficeFee < 0)
          openFundBalances.push(
            `المكتب سحب أتعاباً زائدة يجب أن تعود للصندوق: ${formatMoneyLTR(-x.deferredOfficeFee)} (ألغِ أو صحّح حركة السحب)`
          );
        if (x.actualCashInFund < 0) openFundBalances.push(`عجز في الصندوق: ${formatMoneyLTR(-x.actualCashInFund)}`);
      }
      const fundAcknowledged = userRole === 'manager' && req.body.acknowledgeFundBalances === true;
      const fundBlock = () => ({
        error: `صندوق الورشة غير مصفّى: ${openFundBalances.join(' · ')}`,
        reasons: openFundBalances,
        code: 'FUND_BALANCES_OPEN',
      });

      if (closeReason && cancellationReasons.includes(closeReason)) {
        // Cancellation / Archive Without Execution: bypass tasks & quality gates
        if (openFundBalances.length > 0 && !fundAcknowledged) return res.status(400).json(fundBlock());
        let settlementLog = '';
        if (balance.totalPaid > 0 && balance.remainingBalance > 0) {
          if (settleOfficeFeeToPaid === true) {
            if (req.user?.role !== 'manager') {
              return res.status(403).json({
                error: 'تخفيض وتسوية الأتعاب التعاقدية عند الإلغاء مقتصر حصرياً على مسير المكتب',
              });
            }
            if (balance.writtenOffAmount > 0) {
              return res.status(400).json({
                error: 'لا يمكن تسوية الأتعاب عند الإلغاء لوجود مبلغ مشطوب. يرجى عكس قيد الشطب أولاً.',
              });
            }
            const previousFee = file.fee_total ?? 0;
            const settledFee = balance.totalPaid;
            const vatRate = file.taxEnabled ? Number(file.taxRate ?? 19) : 0;
            const settledHt = roundHalfUp(settledFee / (1 + vatRate / 100));
            file.fee_total = settledFee;
            file.fee_ht = settledHt;
            file.tax_amount = settledFee - settledHt;
            file.grossAmountHt = settledHt;
            file.discountType = 'none';
            file.discountValue = 0;
            file.discountAmountHt = 0;
            settlementLog = ` · تسوية الأتعاب: ${formatMoneyLTR(previousFee)} → ${formatMoneyLTR(settledFee)}`;
          } else {
            return res.status(400).json({
              error:
                'توجد دفعات جزئية مسجلة في حساب المكتب؛ يرجى تحديد خيار تسوية الأتعاب عند حدود المقبوض فعلياً أو عكس القيود أولاً',
              requiresSettlementChoice: true,
              totalPaid: balance.totalPaid,
              remainingBalance: balance.remainingBalance,
            });
          }
        }
        const nowIso = new Date().toISOString();
        file.closeReason = closeReason;
        file.closeNote = closeNote ? String(closeNote).trim() || undefined : undefined;
        file.cancelledAt = nowIso;
        file.cancelledBy = req.user?.displayName || 'المسير';
        file.closedAt = nowIso;
        file.closedBy = req.user?.displayName || 'المسير';
        file.paymentDueDate = null;

        db.logAudit(
          'file',
          file.id,
          'إلغاء وأرشفة الملف',
          req.user?.displayName || 'المستخدم',
          `تم إلغاء الملف ${file.code} (${getCloseReasonLabel(closeReason)})${settlementLog}${
            openFundBalances.length > 0 ? ` · أرصدة صندوق مفتوحة: ${openFundBalances.join('، ')}` : ''
          }${
            file.closeNote ? ` · ملاحظة: ${file.closeNote}` : ''
          }`
        );
      } else {
        const openTasks = data.tasks.filter((t) => t.fileId === file.id && t.status !== 'done').length;
        const check = validateFileCanClose(balance.remainingBalance, file.qualityChecklist, openTasks);
        const reasons = [...check.reasons];

        if (isProjectFundEnabled(file)) {
          const fileFundEntries = (data.fundEntries || []).filter((e) => e.fileId === file.id);
          const fSummary = computeFundSummary(fileFundEntries, { file, monthCountingMethod: data.settings.monthCountingMethod });
          if (fSummary.actualCashInFund < 0) {
            reasons.push('صندوق الورشة يحتوي على عجز مالي يجب تسويته قبل الإغلاق');
          }
        }

        if (reasons.length > 0) {
          return res.status(400).json({
            error: 'لا يمكن إغلاق الملف قبل تسوية الالتزامات المالية والتقنية!',
            reasons,
          });
        }
        if (openFundBalances.length > 0 && !fundAcknowledged) return res.status(400).json(fundBlock());
        if (openFundBalances.length > 0) {
          db.logAudit('file', file.id, 'إغلاق مع أرصدة صندوق مفتوحة', req.user!.displayName, openFundBalances.join(' · '));
        }
        file.closeReason = 'completed';
        file.closeNote = closeNote ? String(closeNote).trim() || undefined : undefined;
        file.closedAt = new Date().toISOString();
        file.closedBy = req.user?.displayName || 'المسير';
        file.paymentDueDate = null;
      }
    }

    const incomingCoveredArea =
      coveredAreaM2 !== undefined ? Number(coveredAreaM2) : area_m2 !== undefined ? Number(area_m2) : undefined;
    const currentCoveredArea = getEffectiveCoveredAreaM2(file);
    const areaChanged = incomingCoveredArea !== undefined && incomingCoveredArea !== currentCoveredArea;
    const priceChanged = price_per_m2 !== undefined && Number(price_per_m2) !== (file.price_per_m2 ?? 0);
    const modeChanged = file.kind !== 'workshop' && pricingMode !== undefined && pricingMode !== file.pricingMode;
    if (modeChanged && pricingMode !== 'per_m2' && pricingMode !== 'fixed') {
      return res.status(400).json({ error: 'طريقة التسعير غير صالحة' });
    }
    // A fixed file may also receive its new lump sum through price_per_m2 (older clients)
    const targetMode = modeChanged ? pricingMode : file.pricingMode;
    const rawFixed =
      targetMode === 'fixed'
        ? (req.body.fixedFee ?? (priceChanged && Number(price_per_m2) > 0 ? price_per_m2 : undefined))
        : undefined;
    const incomingFixedFee = rawFixed !== undefined && rawFixed !== '' ? Number(rawFixed) : undefined;
    if (incomingFixedFee !== undefined && !(incomingFixedFee >= 0)) {
      return res.status(400).json({ error: 'مبلغ الأتعاب الجزافية غير صالح' });
    }
    const fixedFeeChanged = incomingFixedFee !== undefined && incomingFixedFee !== fixedGrossFee(file);
    if (modeChanged && pricingMode === 'fixed' && incomingFixedFee === undefined) {
      return res.status(400).json({ error: 'أدخل مبلغ الأتعاب الجزافية عند التحويل إلى السعر الجزافي' });
    }
    if (modeChanged && pricingMode === 'per_m2' && !(Number(price_per_m2) > 0)) {
      return res.status(400).json({ error: 'أدخل سعر المتر عند التحويل إلى التسعير بالمتر' });
    }

    // RULE 2: After quote is accepted, modifying area or price or service pricing method requires an ADDENDUM
    if (file.quoteStatus === 'accepted' && (areaChanged || priceChanged || fixedFeeChanged || modeChanged)) {
      return res.status(400).json({
        error: 'لا يمكن تعديل المساحة أو السعر مباشرة بعد قبول الزبون للمقايسة. يجب إنشاء ملحق أتعاب (Avenant).',
        requiresAddendum: true,
      });
    }

    if (
      file.quoteStatus === 'accepted' &&
      req.body.serviceSnapshot &&
      (req.body.serviceSnapshot.pricingMethod !== file.serviceSnapshot?.pricingMethod ||
        req.body.serviceSnapshot.value !== file.serviceSnapshot?.value ||
        req.body.serviceSnapshot.percentageBasis !== file.serviceSnapshot?.percentageBasis ||
        req.body.serviceSnapshot.monthlyAmount !== file.serviceSnapshot?.monthlyAmount)
    ) {
      return res.status(400).json({
        error:
          'لا يمكن تعديل طريقة أو أتعاب المتابعة مباشرة بعد قبول الزبون للمقايسة. يجب إنشاء ملحق تعديلي (Avenant).',
        requiresAddendum: true,
      });
    }

    const isQuoteAccepted = file.quoteStatus === 'accepted' || Boolean(file.quoteAcceptedAt);

    // Workshop estimated budget / contractValue: requires addendum if quote is accepted
    if (
      isQuoteAccepted &&
      ((req.body.contractValue !== undefined && Number(req.body.contractValue) !== file.contractValue) ||
        (req.body.estimatedBudget !== undefined &&
          JSON.stringify(req.body.estimatedBudget) !== JSON.stringify(file.estimatedBudget)))
    ) {
      return res.status(400).json({
        error: 'لا يمكن تعديل الميزانية التقديرية مباشرة بعد قبول الزبون للمقايسة. يجب إنشاء ملحق تعديلي (Avenant).',
        requiresAddendum: true,
      });
    }

    // Pre-acceptance budget modification requires editReason and logs to audit
    if (
      !isQuoteAccepted &&
      ((req.body.contractValue !== undefined && Number(req.body.contractValue) !== file.contractValue) ||
        (req.body.estimatedBudget !== undefined &&
          JSON.stringify(req.body.estimatedBudget) !== JSON.stringify(file.estimatedBudget)))
    ) {
      if (!editReason || editReason.trim().length === 0) {
        return res.status(400).json({ error: 'سبب تعديل الميزانية التقديرية مطلوب للتدقيق والأرشفة' });
      }
      const oldBudget = file.contractValue || file.estimatedBudget?.result || 0;
      if (req.body.estimatedBudget !== undefined) file.estimatedBudget = req.body.estimatedBudget;
      const newBudget =
        req.body.contractValue !== undefined
          ? Number(req.body.contractValue)
          : file.estimatedBudget?.result
            ? Number(file.estimatedBudget.result)
            : file.contractValue;
      file.contractValue = newBudget;

      db.logAudit(
        'file',
        file.id,
        'تعديل الميزانية التقديرية قبل الاعتماد',
        req.user?.displayName || 'المستخدم',
        `تعديل الميزانية من ${formatMoneyLTR(oldBudget)} إلى ${formatMoneyLTR(newBudget)}. السبب: ${editReason}`
      );
    }

    // Tax updates: blocked after quote acceptance (requires addendum), allowed on draft quotes
    const hasTaxChange =
      (taxEnabled !== undefined && Boolean(taxEnabled) !== Boolean(file.taxEnabled)) ||
      (taxRate !== undefined && Number(taxRate) !== Number(file.taxRate ?? 0)) ||
      (taxLabel !== undefined && String(taxLabel).trim() !== (file.taxLabel || 'TVA'));

    if (file.quoteStatus === 'accepted' && hasTaxChange) {
      return res.status(400).json({
        error: 'لا يمكن تعديل إعدادات الضريبة (TVA) مباشرة بعد اعتماد عرض السعر. يجب إنشاء ملحق تعديلي (Avenant).',
        requiresAddendum: true,
      });
    }
    if (hasTaxChange) {
      const fTxs = data.transactions.filter((t) => t.fileId === file.id);
      const revIds = new Set(
        fTxs.filter((t) => t.type === 'reversal' && t.reversalOfTransactionId).map((t) => t.reversalOfTransactionId!)
      );
      const hasRecordedPayment = fTxs.some(
        (t) => t.type === 'payment' && !t.reversalOfTransactionId && !revIds.has(t.id)
      );
      if (hasRecordedPayment) {
        return res.status(400).json({ error: 'لا يمكن تغيير إعدادات الضريبة بعد تسجيل دفعة على الملف' });
      }
    }

    const hasDiscountChange =
      discountType !== undefined || discountValue !== undefined || discountReason !== undefined;

    if (
      file.quoteStatus === 'accepted' &&
      file.kind !== 'workshop' &&
      ((discountType !== undefined && discountType !== (file.discountType || 'none')) ||
        (discountValue !== undefined && Number(discountValue) !== Number(file.discountValue ?? 0)))
    ) {
      return res.status(400).json({
        error: 'لا يمكن تعديل التخفيض مباشرة بعد قبول الزبون للمقايسة. يجب إنشاء ملحق تعديلي (Avenant).',
        requiresAddendum: true,
      });
    }

    if (file.quoteStatus !== 'accepted' && hasDiscountChange && file.kind !== 'workshop') {
      const currentGross =
        file.grossAmountHt !== undefined && file.grossAmountHt !== null
          ? file.grossAmountHt
          : file.pricingMode === 'fixed'
            ? (file.fee_ht ?? file.fee_total ?? 0)
            : calculateFeeTotal(getEffectiveCoveredAreaM2(file), file.price_per_m2 ?? 0, file.pricingMode);

      const nextDType: 'none' | 'amount' | 'percent' =
        discountType === 'amount' || discountType === 'percent' || discountType === 'none'
          ? discountType
          : (file.discountType || 'none');
      const nextDVal = discountValue !== undefined ? Number(discountValue) : (file.discountValue ?? 0);
      if (nextDType !== 'none') {
        if (isNaN(nextDVal) || nextDVal < 0) {
          return res.status(400).json({ error: 'قيمة التخفيض يجب أن تكون موجبة' });
        }
        if (nextDType === 'percent' && nextDVal > 100) {
          return res.status(400).json({ error: 'نسبة التخفيض يجب ألا تتجاوز 100%' });
        }
        if (nextDType === 'amount' && nextDVal > currentGross) {
          return res.status(400).json({ error: 'مبلغ التخفيض لا يمكن أن يتجاوز الأتعاب الخام' });
        }
      }
      const dRes = calculateDiscountedFee(currentGross, { discountType: nextDType, discountValue: nextDVal });
      const taxRes = calculateTaxBreakdown(dRes.netAmountHt, {
        taxEnabled: Boolean(file.taxEnabled),
        taxRate: file.taxRate ?? data.settings.defaultTaxRate ?? 19,
        taxLabel: file.taxLabel || data.settings.taxLabel || 'TVA',
      });
      const woConflict = writeOffConflictError(file.id, taxRes.amountTTC, data.transactions);
      if (woConflict) return res.status(400).json({ error: woConflict });
      file.grossAmountHt = dRes.grossAmountHt;
      file.discountType = dRes.discountType;
      file.discountValue = dRes.discountValue;
      file.discountAmountHt = dRes.discountAmountHt;
      if (discountReason !== undefined) {
        file.discountReason = discountReason ? String(discountReason).trim() || undefined : undefined;
      }
      file.fee_ht = taxRes.amountHT;
      file.tax_amount = taxRes.taxAmount;
      file.fee_total = taxRes.amountTTC;

      db.logAudit(
        'file',
        file.id,
        'تعديل التخفيض التجاري',
        req.user?.displayName || 'المستخدم',
        `تحديث التخفيض: ${formatMoneyLTR(dRes.discountAmountHt)} (الصافي HT: ${formatMoneyLTR(dRes.netAmountHt)})`
      );
    }

    // RULE 2 (before quote acceptance): Edits to financial terms require a reason and are logged
    if (file.quoteStatus !== 'accepted' && (areaChanged || priceChanged || fixedFeeChanged || modeChanged)) {
      if (!editReason || editReason.trim().length === 0) {
        return res.status(400).json({ error: 'سبب تعديل المساحة أو السعر مطلوب للتدقيق والأرشفة' });
      }
      const oldFee = file.fee_total;
      const newArea = incomingCoveredArea !== undefined ? incomingCoveredArea : currentCoveredArea;

      file.area_m2 = newArea;
      if (coveredAreaM2 !== undefined) file.coveredAreaM2 = newArea;
      if (landAreaM2 !== undefined) file.landAreaM2 = Number(landAreaM2) || 0;

      if (file.kind === 'workshop') {
        file.price_per_m2 = undefined;
        file.fee_total = null;
      } else {
        const fixed = (modeChanged ? pricingMode : file.pricingMode) === 'fixed';
        const previewFile = {
          ...file,
          area_m2: newArea,
          coveredAreaM2: coveredAreaM2 !== undefined ? newArea : file.coveredAreaM2,
          pricingMode: modeChanged ? pricingMode : file.pricingMode,
          price_per_m2:
            price_per_m2 !== undefined ? Number(price_per_m2) : modeChanged && fixed ? 0 : (file.price_per_m2 ?? 0),
          taxEnabled: taxEnabled !== undefined ? Boolean(taxEnabled) : Boolean(file.taxEnabled),
          taxRate:
            (taxEnabled !== undefined ? Boolean(taxEnabled) : Boolean(file.taxEnabled))
              ? taxRate !== undefined
                ? Number(taxRate)
                : (file.taxRate || data.settings.defaultTaxRate || 19)
              : 0,
        };
        const previewFee = computeOfficeFee(previewFile, { fixedFee: fixed ? incomingFixedFee : undefined });
        const woConflict = writeOffConflictError(file.id, previewFee.tax.amountTTC, data.transactions);
        if (woConflict) return res.status(400).json({ error: woConflict });

        if (modeChanged) file.pricingMode = pricingMode;
        file.price_per_m2 = previewFile.price_per_m2;
        file.taxEnabled = previewFile.taxEnabled;
        file.taxRate = previewFile.taxRate;
        file.taxLabel =
          (taxLabel !== undefined ? String(taxLabel).trim() : file.taxLabel) || data.settings.taxLabel || 'TVA';
        applyOfficeFee(file, previewFee);
      }

      db.logAudit(
        'file',
        file.id,
        'تعديل المساحة/السعر قبل الاعتماد',
        req.user?.displayName || 'المستخدم',
        `تعديل الأتعاب من ${formatMoneyLTR(oldFee ?? 0)} إلى ${formatMoneyLTR(file.fee_total ?? 0)}. السبب: ${editReason}`
      );
    } else if (file.quoteStatus !== 'accepted' && hasTaxChange) {
      const oldFee = file.fee_total ?? 0;
      const nextTaxEnabled = taxEnabled !== undefined ? Boolean(taxEnabled) : Boolean(file.taxEnabled);
      const nextTaxRate =
        taxRate !== undefined
          ? Math.max(0, Math.min(100, Number(taxRate) || 0))
          : (file.taxRate ?? data.settings.defaultTaxRate ?? 19);
      const nextTaxLabel =
        (taxLabel !== undefined ? String(taxLabel).trim() : file.taxLabel) || data.settings.taxLabel || 'TVA';

      if (file.kind === 'workshop') {
        file.taxEnabled = nextTaxEnabled;
        file.taxRate = nextTaxEnabled ? nextTaxRate : 0;
        file.taxLabel = nextTaxLabel;
      } else {
        const baseHT =
          file.fee_ht !== undefined && file.fee_ht !== null
            ? file.fee_ht
            : file.pricingMode === 'fixed'
              ? (file.fee_total ?? 0)
              : calculateFeeTotal(file.area_m2, file.price_per_m2 ?? 0, file.pricingMode);
        const taxRes = calculateTaxBreakdown(baseHT, {
          taxEnabled: nextTaxEnabled,
          taxRate: nextTaxRate,
          taxLabel: nextTaxLabel,
        });
        const woConflict = writeOffConflictError(file.id, taxRes.amountTTC, data.transactions);
        if (woConflict) return res.status(400).json({ error: woConflict });
        file.fee_ht = taxRes.amountHT;
        file.taxEnabled = taxRes.taxEnabled;
        file.taxRate = taxRes.taxRate;
        file.taxLabel = taxRes.taxLabel;
        file.tax_amount = taxRes.taxAmount;
        file.fee_total = taxRes.amountTTC;

        db.logAudit(
          'file',
          file.id,
          'تحديث إعدادات الضريبة (TVA) على المسودة',
          req.user?.displayName || 'المستخدم',
          `تعديل ${nextTaxLabel} إلى ${nextTaxEnabled ? `${taxRes.taxRate}%` : 'معفى'} (${formatMoneyLTR(oldFee)} → ${formatMoneyLTR(taxRes.amountTTC)})`
        );
      }
    }

    if (req.body.serviceSnapshot && file.quoteStatus !== 'accepted') {
      file.serviceSnapshot = req.body.serviceSnapshot;
      if (!file.originalServiceSnapshot) {
        file.originalServiceSnapshot = { ...req.body.serviceSnapshot };
      }
    }
    if (req.body.startDate !== undefined) file.startDate = req.body.startDate;
    if (req.body.endDate !== undefined) file.endDate = req.body.endDate;

    if (title !== undefined) file.title = title.trim();
    if (serviceType !== undefined) file.serviceType = serviceType;
    if (status !== undefined) {
      const oldStatus = file.status;
      file.status = status;
      if (oldStatus !== status) {
        db.logAudit(
          'file',
          file.id,
          'تغيير حالة الملف',
          req.user?.displayName || 'المستخدم',
          `تغيير الحالة من [${oldStatus}] إلى [${status}]`
        );
      }
    }
    if (quoteStatus !== undefined) {
      const oldQuote = file.quoteStatus;
      file.quoteStatus = quoteStatus;
      if (quoteStatus === 'accepted' && !file.quoteAcceptedAt) {
        file.quoteAcceptedAt = new Date().toISOString();
      }
      if (oldQuote !== quoteStatus) {
        db.logAudit(
          'file',
          file.id,
          'تحديث حالة عرض السعر',
          req.user?.displayName || 'المستخدم',
          `تغيير حالة عرض السعر/الاتفاقية إلى [${quoteStatus}]`
        );
      }
    }

    if (ownerId !== undefined) {
      file.ownerId = ownerId;
      const usr = data.users.find((u) => u.id === ownerId);
      file.ownerName = usr?.displayName || ownerName || '';
    }
    if (dueDate !== undefined) file.dueDate = dueDate;
    if (nextStep !== undefined) file.nextStep = nextStep.trim();
    if (waitingClientReason !== undefined) file.waitingClientReason = waitingClientReason.trim();
    if (blockedReason !== undefined) file.blockedReason = blockedReason.trim();
    if (landAreaM2 !== undefined && file.landAreaM2 !== Number(landAreaM2)) {
      file.landAreaM2 = Number(landAreaM2) || 0;
    }
    if (architecturalBrief !== undefined) {
      file.architecturalBrief = architecturalBrief;
      db.logAudit(
        'file',
        file.id,
        'تحديث المختصر المعماري',
        req.user?.displayName || 'المستخدم',
        `تحديث المختصر المعماري للملف ${file.code}`
      );
    }
    if (permitTracking !== undefined) {
      const mergedPermit = { ...file.permitTracking, ...permitTracking };
      if (mergedPermit.status) {
        mergedPermit.status = normalizePermitStatus(mergedPermit.status);
      }
      file.permitTracking = mergedPermit;
    }
    if (study_source !== undefined) file.study_source = study_source;
    if (originOfficeFileId !== undefined) file.originOfficeFileId = originOfficeFileId;
    const incomingFundEnabled = fundEnabled !== undefined ? fundEnabled : projectFundEnabled;
    if (incomingFundEnabled !== undefined || officeAccountEnabled !== undefined) {
      if (req.user?.role !== 'manager') {
        return res.status(403).json({
          error: 'تعديل حالة حساب المكتب أو صندوق الورشة مسموح فقط لمسير المكتب',
        });
      }

      const nextFundEnabled =
        incomingFundEnabled !== undefined ? Boolean(incomingFundEnabled) : isProjectFundEnabled(file);
      const nextOfficeEnabled =
        officeAccountEnabled !== undefined ? Boolean(officeAccountEnabled) : isOfficeAccountEnabled(file);

      if (!nextFundEnabled && !nextOfficeEnabled) {
        return res.status(400).json({
          error: 'يجب أن يبقى حساب مالي واحد على الأقل مفعلاً (حساب المكتب أو صندوق الورشة)',
        });
      }

      if (incomingFundEnabled !== undefined) {
        const oldEnabled = isProjectFundEnabled(file);
        file.fundEnabled = nextFundEnabled;
        file.projectFundEnabled = nextFundEnabled;

        if (nextFundEnabled && req.body.workshopEstimate) {
          const est = req.body.workshopEstimate;
          const cost = Number(est.estimatedConstructionCost ?? est.estimatedBudget?.result ?? 0);
          const feePct = Math.max(0, Math.min(100, Number(est.supervisionFeePercent ?? 15)));
          const feeBasis: PercentageBasis = 'actual_expenses';
          file.workshopEstimate = {
            estimatedBudget: est.estimatedBudget || { mode: 'manual', manualAmount: cost, result: cost },
            estimatedConstructionCost: cost,
            supervisionFeePercent: feePct,
            feeBasis,
            updatedAt: new Date().toISOString(),
            updatedBy: req.user.displayName,
          };
          if (cost > 0 && file.kind === 'office') {
            file.estimatedBudget = file.workshopEstimate.estimatedBudget;
            file.contractValue = cost;
          }
        }

        if (oldEnabled !== nextFundEnabled) {
          db.logAudit(
            'file',
            file.id,
            nextFundEnabled ? 'تفعيل صندوق الورشة' : 'تعطيل صندوق الورشة',
            req.user.displayName,
            nextFundEnabled ? 'تم تفعيل صندوق الورشة وإدارة أموال المالك' : 'تم تعطيل صندوق الورشة وإدارة أموال المالك'
          );
        }
      }

      if (officeAccountEnabled !== undefined) {
        const oldOfficeEnabled = isOfficeAccountEnabled(file);
        file.officeAccountEnabled = nextOfficeEnabled;

        if (nextOfficeEnabled && officeFeeSetup && typeof officeFeeSetup === 'object') {
          const setupMode = officeFeeSetup.pricingMode === 'per_m2' ? 'per_m2' : 'fixed';
          const setupArea =
            officeFeeSetup.area_m2 !== undefined && Number(officeFeeSetup.area_m2) > 0
              ? Number(officeFeeSetup.area_m2)
              : file.area_m2 || 0;
          const setupVal =
            setupMode === 'fixed' ? Number(officeFeeSetup.fixedFee) || 0 : Number(officeFeeSetup.pricePerM2) || 0;
          if (setupVal > 0) {
            const baseHT = calculateFeeTotal(setupArea, setupVal, setupMode);
            const taxRes = calculateTaxBreakdown(baseHT, {
              taxEnabled: Boolean(file.taxEnabled),
              taxRate: file.taxRate ?? data.settings.defaultTaxRate ?? 19,
              taxLabel: file.taxLabel || data.settings.taxLabel || 'TVA',
            });
            file.area_m2 = setupArea;
            file.price_per_m2 = setupMode === 'fixed' ? 0 : setupVal;
            file.pricingMode = setupMode;
            file.grossAmountHt = baseHT;
            file.discountType = 'none';
            file.discountValue = 0;
            file.discountAmountHt = 0;
            file.fee_ht = taxRes.amountHT;
            file.tax_amount = taxRes.taxAmount;
            file.fee_total = taxRes.amountTTC;
          }
        }

        if (oldOfficeEnabled !== nextOfficeEnabled) {
          db.logAudit(
            'file',
            file.id,
            nextOfficeEnabled ? 'تفعيل حساب المكتب' : 'تعطيل حساب المكتب',
            req.user.displayName,
            nextOfficeEnabled ? 'تم تفعيل حساب المكتب للملف' : 'تم تعطيل حساب المكتب للملف'
          );
        }
      }
    }

    if (req.body.portalShowWorkshopReport !== undefined) {
      if (req.user?.role !== 'manager' && req.user?.role !== 'finance') {
        return res.status(403).json({
          error: 'تعديل مشاركة التقرير المالي للورشة في بوابة الزبون مقتصر على المسير والمسؤول المالي',
        });
      }
      const nextPortalReport = Boolean(req.body.portalShowWorkshopReport);
      if (Boolean(file.portalShowWorkshopReport) !== nextPortalReport) {
        file.portalShowWorkshopReport = nextPortalReport;
        db.logAudit(
          'file',
          file.id,
          nextPortalReport ? 'تفعيل مشاركة التقرير المالي للورشة في البوابة' : 'إخفاء التقرير المالي للورشة من البوابة',
          req.user.displayName,
          nextPortalReport
            ? `تم السماح للزبون بعرض التقرير البصري للورشة للملف ${file.code}`
            : `تم إيقاف عرض التقرير البصري للورشة للملف ${file.code}`
        );
      }
    }

    if (progressMode !== undefined || manualProgressPercent !== undefined || progressStageLabel !== undefined) {
      if (!['manager', 'architect', 'workshop_lead'].includes(req.user?.role || '')) {
        return res.status(403).json({
          error: 'تحديث نسبة تقدم المشروع مقتصر على المسير والمهندس المعماري ومسؤول الورشة',
        });
      }
      if (progressMode === 'auto' || progressMode === 'manual') {
        file.progressMode = progressMode;
      }
      if (manualProgressPercent !== undefined) {
        const pct = Number(manualProgressPercent);
        if (!isNaN(pct)) {
          file.manualProgressPercent = Math.max(0, Math.min(100, Math.round(pct)));
        }
      }
      if (progressStageLabel !== undefined) {
        file.progressStageLabel = String(progressStageLabel).trim() || undefined;
      }
    }

    if (req.body.showDepositAllocation !== undefined) {
      if (req.user?.role !== 'manager' && req.user?.role !== 'finance') {
        return res.status(403).json({ error: 'تعديل خيار تخصيص السيولة مقتصر على المسير والمحاسبة' });
      }
      file.showDepositAllocation = Boolean(req.body.showDepositAllocation);
    }

    file.updatedAt = new Date().toISOString();
    db.save();

    res.json(redactFileForRole(file, req.user?.role));
  });

  // Dedicated endpoint for Physical Project Progress (manager, architect, workshop_lead)
  app.patch(
    '/api/files/:id/progress',
    authMiddleware,
    requireRoles(['manager', 'architect', 'workshop_lead']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const { progressMode, manualProgressPercent, progressStageLabel } = req.body;
      if (progressMode !== undefined) {
        if (progressMode !== 'auto' && progressMode !== 'manual') {
          return res.status(400).json({ error: 'وضع احتساب التقدم غير صالح (auto أو manual)' });
        }
        file.progressMode = progressMode;
      }
      if (manualProgressPercent !== undefined) {
        const pct = Number(manualProgressPercent);
        if (isNaN(pct)) {
          return res.status(400).json({ error: 'نسبة التقدم اليدوية غير صالحة' });
        }
        file.manualProgressPercent = Math.max(0, Math.min(100, Math.round(pct)));
      }
      if (progressStageLabel !== undefined) {
        file.progressStageLabel = String(progressStageLabel).trim() || undefined;
      }

      file.updatedAt = new Date().toISOString();
      db.save();

      const fileTasks = data.tasks.filter((t) => t.fileId === file.id);
      const projectProgress = computeProjectProgress(file, fileTasks);
      res.json({ file: redactFileForRole(file, req.user?.role), projectProgress });
    }
  );

  // Dedicated endpoint for Workshop Field Construction Progress (manager, workshop_lead)
  app.patch(
    '/api/files/:id/field-progress',
    authMiddleware,
    requireRoles(['manager', 'workshop_lead']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const { fieldProgressPercent, fieldProgressNote } = req.body;
      const pct = Number(fieldProgressPercent);
      if (isNaN(pct) || pct < 0 || pct > 100) {
        return res.status(400).json({ error: 'نسبة الإنجاز الميداني يجب أن تكون بين 0 و 100%' });
      }

      const prevPct = file.fieldProgressPercent ?? 0;
      file.fieldProgressPercent = Math.round(pct);
      if (fieldProgressNote !== undefined) {
        file.fieldProgressNote = String(fieldProgressNote).trim() || undefined;
      }
      file.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تحديث الإنجاز الميداني للورشة',
        req.user?.displayName || 'المستخدم',
        `تحديث نسبة الإنجاز الميداني للأشغال من ${prevPct}% إلى ${file.fieldProgressPercent}%${file.fieldProgressNote ? ` · ${file.fieldProgressNote}` : ''}`
      );

      res.json({
        fieldProgressPercent: file.fieldProgressPercent,
        fieldProgressNote: file.fieldProgressNote,
      });
    }
  );

  // Manager-only atomic Freeze & Close As-Is on Financial Dispute
  app.post(
    '/api/files/:id/dispute-close',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      if (file.status === 'disputed') {
        return res.status(400).json({ error: 'الملف مجمد ومغلق على نزاع مالي مسبقاً' });
      }
      if (file.status === 'closed') {
        return res.status(400).json({ error: 'الملف مغلق مسبقاً' });
      }

      const { reason, unpublishDocuments = true } = req.body;
      if (!reason || typeof reason !== 'string' || !reason.trim()) {
        return res.status(400).json({ error: 'سبب التجميد والنزاع المالي إلزامي' });
      }

      let unpublishedDocsCount = 0;
      if (unpublishDocuments !== false) {
        for (const doc of data.documents || []) {
          if (doc.fileId === file.id && doc.isPublishedToClient) {
            doc.isPublishedToClient = false;
            unpublishedDocsCount++;
          }
        }
      }

      const fileTxs = data.transactions.filter((t) => t.fileId === file.id);
      const balance = computeFileBalance(file.fee_total, fileTxs);
      const officeClaimAmountSnapshot = isOfficeAccountEnabled(file) ? Math.max(0, balance.remainingBalance) : 0;

      let workshopCashBalanceSnapshot: number | undefined;
      let workshopDeferredFeeSnapshot: number | undefined;
      if (isProjectFundEnabled(file)) {
        const fileFundEntries = (data.fundEntries || []).filter((e) => e.fileId === file.id);
        const fSummary = computeFundSummary(fileFundEntries, { file, monthCountingMethod: data.settings.monthCountingMethod });
        workshopCashBalanceSnapshot = fSummary.actualCashInFund;
        workshopDeferredFeeSnapshot = fSummary.deferredOfficeFee;
      }

      const nowIso = new Date().toISOString();
      file.disputeRecord = {
        disputedAt: nowIso,
        disputedBy: req.user!.displayName,
        reason: reason.trim(),
        previousStatus: file.status,
        officeClaimAmountSnapshot,
        ...(workshopCashBalanceSnapshot !== undefined ? { workshopCashBalanceSnapshot } : {}),
        ...(workshopDeferredFeeSnapshot !== undefined ? { workshopDeferredFeeSnapshot } : {}),
        unpublishedDocsCount,
      };
      file.status = 'disputed';
      file.paymentDueDate = null;
      file.updatedAt = nowIso;

      db.save();

      db.logAudit(
        'file',
        file.id,
        'تجميد وإغلاق الملف على حالته (نزاع مالي)',
        req.user!.displayName,
        `تجميد الملف ${file.code} على حالته بسبب نزاع مالي. ذمة المكتب: ${formatMoneyLTR(officeClaimAmountSnapshot)}${
          workshopDeferredFeeSnapshot !== undefined
            ? ` · متبقي أتعاب الورشة: ${formatMoneyLTR(workshopDeferredFeeSnapshot)}`
            : ''
        } · وثائق محجوبة: ${unpublishedDocsCount}. السبب: ${reason.trim()}`
      );

      if (!(await confirmDurable(res))) return;
      return res.json({
        file: redactFileForRole(file, req.user?.role),
        unpublishedDocsCount,
      });
    }
  );

  // Manager-only Reopen Disputed File
  app.post(
    '/api/files/:id/dispute-reopen',
    authMiddleware,
    requireRoles(['manager']),
    async (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      if (file.status !== 'disputed') {
        return res.status(400).json({ error: 'الملف ليس في حالة نزاع مالي مجمد' });
      }

      const { resolutionNote } = req.body || {};
      const nowIso = new Date().toISOString();
      const prev = file.disputeRecord?.previousStatus;
      file.status =
        prev && prev !== 'disputed' && prev !== 'closed' ? prev : 'in_progress';

      if (file.disputeRecord) {
        file.disputeRecord.resolvedAt = nowIso;
        if (resolutionNote && typeof resolutionNote === 'string' && resolutionNote.trim()) {
          file.disputeRecord.resolutionNote = resolutionNote.trim();
        }
      }
      file.updatedAt = nowIso;
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تسوية النزاع وإعادة فتح الملف',
        req.user!.displayName,
        `إعادة فتح الملف ${file.code} إلى الحالة (${file.status})${
          resolutionNote && String(resolutionNote).trim()
            ? ` · ملاحظة التسوية: ${String(resolutionNote).trim()}`
            : ''
        }`
      );

      if (!(await confirmDurable(res))) return;
      return res.json({ file: redactFileForRole(file, req.user?.role) });
    }
  );

  // Permanent Deletion of Mistaken / Test File (Manager ONLY, zero active financial transactions)
  app.delete(
    '/api/files/:id',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const fileIdx = data.files.findIndex((f) => f.id === req.params.id);
      if (fileIdx === -1) return res.status(404).json({ error: 'الملف غير موجود' });

      const file = data.files[fileIdx];

      // M2: Block permanent file deletion if ANY office transactions, workshop fund entries, or direct office costs exist (even reversed/voided)
      const fileTxs = data.transactions.filter((t) => t.fileId === file.id);
      const fileFundEntries = (data.fundEntries || []).filter((e) => e.fileId === file.id);
      const fileDirectCosts = file.officeDirectCosts || [];

      if (fileTxs.length > 0 || fileFundEntries.length > 0 || fileDirectCosts.length > 0) {
        return res.status(400).json({
          error:
            'لا يمكن حذف الملف نهائياً لوجود سجلات مالية أو حركات مسجلة في الحساب أو الورشة. يرجى استخدام خيار «إلغاء وأرشفة الملف» للحفاظ على السجل المحاسبي.',
        });
      }

      data.files.splice(fileIdx, 1);
      data.tasks = data.tasks.filter((t) => t.fileId !== file.id);
      data.documents = data.documents.filter((d) => d.fileId !== file.id);
      data.addenda = data.addenda.filter((a) => a.fileId !== file.id);
      data.transactions = data.transactions.filter((t) => t.fileId !== file.id);
      data.fundEntries = (data.fundEntries || []).filter((e) => e.fileId !== file.id);

      db.logAudit(
        'file',
        file.id,
        'FILE_DELETED',
        req.user!.displayName,
        `حذف نهائي للملف الخاطئ/التجريبي ${file.code} (${file.title})`
      );
      db.save();

      res.json({ success: true, deletedFileId: file.id });
    }
  );

  // Editable Construction / Execution Estimate (Dual-track office & workshop files)
  app.patch(
    '/api/files/:id/workshop-estimate',
    authMiddleware,
    requireStaffWrite,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const {
        mode = 'manual',
        estimatedCost,
        builtArea,
        estimatedCostPerM2,
        supervisionFeePercent,
        percentageBasis,
        reason,
      } = req.body;

      const resolvedCost =
        mode === 'per_m2'
          ? Math.round((Number(builtArea) || 0) * (Number(estimatedCostPerM2) || 0))
          : Math.round(Number(estimatedCost) || 0);

      if (isNaN(resolvedCost) || resolvedCost < 0) {
        return res.status(400).json({ error: 'الميزانية التقديرية للبناء يجب أن تكون رقماً غير سالب' });
      }

      const resolvedPct =
        supervisionFeePercent !== undefined
          ? Number(supervisionFeePercent)
          : file.kind === 'workshop'
            ? (file.serviceSnapshot?.value ?? 15)
            : (file.workshopEstimate?.supervisionFeePercent ?? 15);

      if (isNaN(resolvedPct) || resolvedPct < 0 || resolvedPct > 100) {
        return res.status(400).json({ error: 'نسبة أتعاب المتابعة يجب أن تكون بين 0 و 100%' });
      }

      const lockedEstimate = lockedFileError(file);
      if (lockedEstimate) return res.status(400).json({ error: lockedEstimate });

      // The editor changes the estimate and the rate; it never silently changes what the rate applies to
      const resolvedBasis: PercentageBasis =
        (file.kind === 'workshop' ? file.serviceSnapshot?.percentageBasis : undefined) || 'actual_expenses';

      const oldCost =
        file.workshopEstimate?.estimatedConstructionCost ?? file.contractValue ?? file.estimatedBudget?.result ?? 0;

      const isMonthly = file.kind === 'workshop' && file.serviceSnapshot?.pricingMethod === 'monthly';
      const oldPct = getFileSupervisionRatePercent(file);
      const rateChanged = !isMonthly && resolvedPct !== oldPct;
      const affectsFee = rateChanged || (!isMonthly && resolvedBasis === 'contract_value' && resolvedCost !== oldCost);
      const needsAddendum = affectsFee && file.kind === 'workshop' && file.quoteStatus === 'accepted';
      if (affectsFee && file.kind === 'workshop' && req.user?.role !== 'manager' && req.user?.role !== 'finance') {
        return res.status(403).json({ error: 'تغيير أتعاب المتابعة مقتصر على مسير المكتب والمالية' });
      }
      if (needsAddendum && req.user?.role !== 'manager') {
        return res.status(403).json({ error: 'بعد قبول الزبون لا يغيّر أتعاب المتابعة إلا مسير المكتب (بملحق)' });
      }
      if (needsAddendum && !String(reason || '').trim()) {
        return res.status(400).json({ error: 'اذكر سبب التعديل: سيُسجَّل كملحق تعديلي لأن الزبون قبل المقايسة' });
      }
      const previousSnapshot = file.serviceSnapshot ? { ...file.serviceSnapshot } : undefined;
      const previousContractValue = file.contractValue;

      const budgetSnapshot = {
        mode: mode === 'per_m2' ? ('per_m2' as const) : ('manual' as const),
        builtArea: mode === 'per_m2' ? Number(builtArea) || 0 : undefined,
        estimatedCostPerM2: mode === 'per_m2' ? Number(estimatedCostPerM2) || 0 : undefined,
        manualAmount: mode === 'manual' ? resolvedCost : undefined,
        result: resolvedCost,
        createdAt: file.estimatedBudget?.createdAt || new Date().toISOString(),
      };

      file.estimatedBudget = budgetSnapshot;
      file.contractValue = resolvedCost;
      file.workshopEstimate = {
        estimatedBudget: budgetSnapshot,
        estimatedConstructionCost: resolvedCost,
        supervisionFeePercent: resolvedPct,
        feeBasis: resolvedBasis,
        updatedAt: new Date().toISOString(),
        updatedBy: req.user?.displayName || 'المستخدم',
      };

      if (file.kind === 'workshop') {
        file.serviceSnapshot = {
          ...(file.serviceSnapshot || { serviceName: 'متابعة ورشة', pricingMethod: 'percentage', value: resolvedPct }),
          pricingMethod: file.serviceSnapshot?.pricingMethod === 'monthly' ? 'monthly' : 'percentage',
          value:
            file.serviceSnapshot?.pricingMethod === 'monthly'
              ? (file.serviceSnapshot?.value ?? resolvedPct)
              : resolvedPct,
          percentageBasis: resolvedBasis,
          estimatedCostPerM2:
            mode === 'per_m2' ? Number(estimatedCostPerM2) || undefined : file.serviceSnapshot?.estimatedCostPerM2,
        };
      }

      if (needsAddendum) {
        data.addenda.push({
          id: `add-${crypto.randomUUID()}`,
          fileId: file.id,
          date: new Date().toISOString(),
          type: rateChanged ? 'method_change' : 'budget_change',
          previousArea: file.area_m2,
          newArea: file.area_m2,
          previousPricePerM2: 0,
          newPricePerM2: 0,
          previousFeeTotal: 0,
          newFeeTotal: 0,
          previousServiceSnapshot: previousSnapshot,
          newServiceSnapshot: file.serviceSnapshot ? { ...file.serviceSnapshot } : undefined,
          previousContractValue,
          newContractValue: resolvedCost,
          reason: String(reason).trim(),
          requestedBy: req.user!.displayName,
          status: 'approved',
          approvedBy: req.user!.displayName,
        });
      }

      file.updatedAt = new Date().toISOString();
      db.save();

      db.logAudit(
        'file',
        file.id,
        'تعديل التقدير المالي للبناء',
        req.user?.displayName || 'المستخدم',
        `تعديل تقدير البناء للملف ${file.code} من ${formatMoneyLTR(oldCost)} إلى ${formatMoneyLTR(resolvedCost)} (نسبة المتابعة: ${resolvedPct}% - ${getPercentageBasisLabel(resolvedBasis)})${reason ? ` · السبب: ${String(reason).trim()}` : ''}`
      );

      // The editor just supplied the construction estimate, so it is returned to them; office finance
      // fields (study fee, tax, price, payment schedule...) stay hidden for roles that may not see them.
      res.json({
        ...redactFileForRole(file, req.user?.role),
        contractValue: file.contractValue,
        workshopEstimate: file.workshopEstimate,
      });
    }
  );

  // -------------------------------------------------------------
  // Addenda (RULE 2: After acceptance, changing area or price creates an ADDENDUM)
  // -------------------------------------------------------------
  app.post('/api/files/:id/addenda', authMiddleware, requireStaffWrite, (req: AuthenticatedRequest, res: Response) => {
    const data = db.get();
    const file = data.files.find((f) => f.id === req.params.id);
    if (!file) return res.status(404).json({ error: 'الملف غير موجود' });
    const lockedAddendum = lockedFileError(file);
    if (lockedAddendum) return res.status(400).json({ error: lockedAddendum });

    const {
      newArea,
      newPricePerM2,
      reason,
      type,
      newServiceSnapshot,
      newStartDate,
      newEndDate,
      newContractValue,
      newEstimatedBudget,
    } = req.body;
    if (!reason || reason.trim().length === 0) {
      return res.status(400).json({ error: 'سبب الملحق التعديلي (Avenant) إلزامي' });
    }

    const isMethodChange = type === 'method_change' || Boolean(newServiceSnapshot);
    const isBudgetChange =
      type === 'budget_change' || newContractValue !== undefined || newEstimatedBudget !== undefined;
    const prevArea = file.area_m2;
    const prevPrice = file.price_per_m2 ?? 0;
    const prevFee = file.fee_total ?? 0;

    const targetArea = newArea !== undefined ? Number(newArea) : prevArea;
    const isFixed = file.kind !== 'workshop' && file.pricingMode === 'fixed';
    const targetPrice = newPricePerM2 !== undefined ? Number(newPricePerM2) : prevPrice;
    // A fixed fee only changes when a new lump sum is given (newFixedFee, or a positive price from older clients)
    const rawNewFixed = isFixed
      ? (req.body.newFixedFee ??
        (Number(newPricePerM2) > 0 && Number(newPricePerM2) !== prevPrice ? newPricePerM2 : undefined))
      : undefined;
    const newFixedFee = rawNewFixed !== undefined && rawNewFixed !== '' ? Number(rawNewFixed) : undefined;
    if (!(targetArea >= 0) || !(targetPrice >= 0) || (newFixedFee !== undefined && !(newFixedFee >= 0))) {
      return res.status(400).json({ error: 'المساحة أو السعر في الملحق غير صالح' });
    }
    if (newServiceSnapshot?.pricingMethod === 'percentage' && Number(newServiceSnapshot.value) > 100) {
      return res.status(400).json({ error: 'النسبة المئوية يجب ألا تتجاوز 100%' });
    }
    if (
      isMethodChange &&
      file.kind === 'workshop' &&
      newServiceSnapshot &&
      (!['percentage', 'monthly'].includes(newServiceSnapshot.pricingMethod) || !(Number(newServiceSnapshot.value) >= 0))
    ) {
      return res.status(400).json({ error: 'طريقة متابعة الورشة في الملحق غير صالحة' });
    }
    const newFee =
      file.kind === 'workshop'
        ? 0
        : isBudgetChange || isMethodChange
          ? prevFee
          : computeOfficeFee(file, { area_m2: targetArea, price_per_m2: targetPrice, fixedFee: newFixedFee }).tax
              .amountTTC;

    if (file.kind !== 'workshop' && !isBudgetChange && !isMethodChange) {
      const woConflict = writeOffConflictError(file.id, newFee, data.transactions);
      if (woConflict) return res.status(400).json({ error: woConflict });
    }

    // Preserve originalServiceSnapshot if not already preserved
    if (!file.originalServiceSnapshot && file.serviceSnapshot) {
      file.originalServiceSnapshot = { ...file.serviceSnapshot };
    }

    const addendum: Addendum = {
      id: `add-${crypto.randomUUID()}`,
      fileId: file.id,
      date: new Date().toISOString(),
      type: isMethodChange ? 'method_change' : isBudgetChange ? 'budget_change' : 'fee_change',
      previousArea: prevArea,
      newArea: targetArea,
      previousPricePerM2: prevPrice,
      newPricePerM2: targetPrice,
      previousFeeTotal: prevFee,
      newFeeTotal: newFee,
      previousServiceSnapshot: file.serviceSnapshot ? { ...file.serviceSnapshot } : undefined,
      newServiceSnapshot: newServiceSnapshot ? { ...newServiceSnapshot } : file.serviceSnapshot,
      previousContractValue: file.contractValue,
      newContractValue: !isBudgetChange
        ? undefined
        : newContractValue !== undefined
          ? Number(newContractValue)
          : newEstimatedBudget?.result
            ? Number(newEstimatedBudget.result)
            : undefined,
      previousEstimatedBudget: file.estimatedBudget ? { ...file.estimatedBudget } : undefined,
      newEstimatedBudget: isBudgetChange && newEstimatedBudget ? { ...newEstimatedBudget } : undefined,
      ...(newFixedFee !== undefined ? { newFixedFee } : {}),
      ...(newStartDate ? { newStartDate } : {}),
      ...(newEndDate !== undefined ? { newEndDate } : {}),
      reason: reason.trim(),
      requestedBy: req.user?.displayName || 'المستخدم',
      status: req.user?.role === 'manager' ? 'approved' : 'pending',
      approvedBy: req.user?.role === 'manager' ? req.user.displayName : undefined,
    };

    data.addenda.push(addendum);

    // If created by manager, apply directly
    if (addendum.status === 'approved') applyAddendum(file, addendum);

    db.save();
    db.logAudit(
      'addendum',
      addendum.id,
      isBudgetChange
        ? 'إنشاء ملحق تعديل الميزانية'
        : isMethodChange
          ? 'إنشاء ملحق تعديل طريقة التسعير'
          : 'إنشاء ملحق أتعاب (Avenant)',
      req.user?.displayName || 'المستخدم',
      isBudgetChange
        ? `طلب تعديل الميزانية التقديرية. السبب: ${reason}`
        : isMethodChange
          ? `طلب تعديل طريقة التسعير/المتابعة. السبب: ${reason}`
          : `طلب تعديل الأتعاب من ${formatMoneyLTR(prevFee)} إلى ${formatMoneyLTR(newFee)}. السبب: ${reason}`
    );

    res.status(201).json(addendum);
  });

  app.patch(
    '/api/files/:id/addenda/:addendumId',
    authMiddleware,
    requireRoles(['manager']),
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      const addendum = data.addenda.find((a) => a.id === req.params.addendumId);

      if (!file || !addendum || addendum.fileId !== file.id) {
        return res.status(404).json({ error: 'الملف أو الملحق غير موجود' });
      }
      if (addendum.status !== 'pending') {
        return res.status(409).json({ error: 'هذا الملحق مُعالج مسبقاً' });
      }

      const { status } = req.body;
      if (status !== 'approved' && status !== 'rejected') {
        return res.status(400).json({ error: 'حالة غير صالحة' });
      }

      if (status === 'approved') {
        const locked = lockedFileError(file);
        if (locked) return res.status(400).json({ error: locked });
        if (isAddendumStale(file, addendum)) {
          return res.status(409).json({
            error: 'تغيّر الملف بعد إنشاء هذا الملحق. ارفضه وأنشئ ملحقاً جديداً على القيم الحالية.',
          });
        }
        if (file.kind !== 'workshop' && addendum.type === 'fee_change') {
          const woConflict = writeOffConflictError(file.id, addendum.newFeeTotal, data.transactions);
          if (woConflict) return res.status(400).json({ error: woConflict });
        }
      }

      addendum.status = status;
      addendum.approvedBy = req.user?.displayName;
      if (status === 'approved') applyAddendum(file, addendum);

      db.save();
      db.logAudit(
        'addendum',
        addendum.id,
        status === 'approved' ? 'الموافقة على الملحق' : 'رفض الملحق',
        req.user?.displayName || 'المسير',
        `تم ${status === 'approved' ? 'اعتماد' : 'رفض'} الملحق المالي`
      );

      res.json({ addendum, file });
    }
  );

  // -------------------------------------------------------------
  // Quality Checklist
  // -------------------------------------------------------------
  app.patch(
    '/api/files/:id/quality/:itemId',
    authMiddleware,
    requireStaffWrite,
    (req: AuthenticatedRequest, res: Response) => {
      const data = db.get();
      const file = data.files.find((f) => f.id === req.params.id);
      if (!file) return res.status(404).json({ error: 'الملف غير موجود' });

      const item = file.qualityChecklist.find((q) => q.id === req.params.itemId);
      if (!item) return res.status(404).json({ error: 'بند الجودة غير موجود' });

      const { isCompleted, notes } = req.body;
      item.isCompleted = Boolean(isCompleted);
      if (item.isCompleted) {
        item.completedAt = getAlgeriaTodayIso();
        item.completedBy = req.user?.displayName || 'المراقب';
      } else {
        item.completedAt = undefined;
        item.completedBy = undefined;
      }
      if (notes !== undefined) item.notes = notes;

      file.updatedAt = new Date().toISOString();
      db.save();
      res.json(item);
    }
  );
}
