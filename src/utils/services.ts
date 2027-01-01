import {
  Service,
  ServicePricingMethod,
  PercentageBasis,
  MonthCountingMethod,
  ServiceSnapshot,
  ServiceTaskTemplateItem,
} from '../types/index.ts';
import type { AppLanguage } from '../i18n/types.ts';
import { roundHalfUp, getAlgeriaTodayIso } from './money.ts';
import { formatNumber } from './format.ts';

export const INITIAL_SERVICES: Service[] = [
  {
    id: 'srv-off-1',
    name: 'رخصة بناء',
    kind: 'office',
    pricingMethod: 'per_m2',
    suggestedValue: 1200,
    description: 'إعداد ملف رخصة البناء، المخططات المعمارية والكتلة، والمتابعة لدى الشباك الموحد.',
    defaultTasks: [
      'استلام الوثائق العقارية والمسح الطبوغرافي من الزبون',
      'إعداد المساقط والمقاطع والواجهات المعمارية الأولية',
      'تجهيز وإيداع ملف رخصة البناء في الشباك الموحد للبلدية',
      'متابعة المداولة واستلام قرار رخصة البناء النهائي',
    ],
    defaultQualityChecklist: [
      'مطابقة مخطط الكتلة ومخطط الموقع للدفتر العقاري',
      'مراجعة المخططات الهندسية والارتدادات القانونية (POS/PDAU)',
      'ختم وتوقيع المخططات من المهندس المعماري المعتمد',
      'استلام وصل الإيداع الرسمي من الشباك الموحد للبلدية',
      'المطابقة النهائية والتسليم للزبون بعد صدور الرخصة',
    ],
    active: true,
    sortOrder: 1,
  },
  {
    id: 'srv-off-2',
    name: 'تصميم معماري واستشارة',
    kind: 'office',
    pricingMethod: 'per_m2',
    suggestedValue: 900,
    description: 'إعداد التصور المعماري، التوزيع الفضائي، والمناظير ثلاثية الأبعاد للمشروع.',
    defaultTasks: [
      'اجتماع دراسة الاحتياجات والبرنامج المعماري مع الزبون',
      'تقديم المخطط التمهيدي (APS) والموافقة على التوزيع',
      'تجهيز ملف التصميم المعماري ومناظير الواجهات',
    ],
    defaultQualityChecklist: [
      'مطابقة التوزيع الفضائي لمتطلبات الزبون والمعايير التقنية',
      'مراجعة التهوية والإنارة الطبيعية والواجهات',
      'اعتماد النسخة النهائية من التصور المعماري',
    ],
    active: true,
    sortOrder: 2,
  },
  {
    id: 'srv-off-3',
    name: 'دراسة ومتابعة تنفيذية',
    kind: 'office',
    pricingMethod: 'per_m2',
    suggestedValue: 1100,
    description: 'المخططات التنفيذية التفصيلية والتنسيق الهندسي ومتابعة الإنجاز.',
    defaultTasks: [
      'إعداد المخططات التنفيذية (APD / Plans d’exécution)',
      'التنسيق التقني مع مكاتب الهندسة المدنية وCTC',
      'زيارات المعاينة الميدانية وإعداد تقارير المتابعة',
    ],
    defaultQualityChecklist: [
      'دفتر الشروط والمواصفات الفنية وتفاصيل التنفيذ',
      'مطابقة المخططات التنفيذية مع ملف رخصة البناء',
      'اعتماد تقارير المتابعة الدورية للمشروع',
    ],
    active: true,
    sortOrder: 3,
  },
  {
    id: 'srv-off-4',
    name: 'تدخل وتعديل على مبنى قائم',
    kind: 'office',
    pricingMethod: 'per_m2',
    suggestedValue: 1300,
    description: 'رفع ميداني ومعاينة بناية قائمة مع ملف التسوية أو التوسعة والترميم.',
    defaultTasks: [
      'الرفع الميداني والقياسات الدقيقة للبناية القائمة (Relevé)',
      'تشخيص الحالة الإنشائية والمعمارية وتحديد التعديلات',
      'إعداد مخططات الحالة الراهنة والمقترحة للتسوية أو التوسعة',
    ],
    defaultQualityChecklist: [
      'دقة مخطط الرفع الميداني مقارنة بالبناية الفعلية',
      'مراجعة التعديلات مع القوانين العمرانية السارية',
      'ختم وتسليم ملف التدخل للزبون',
    ],
    active: true,
    sortOrder: 4,
  },
  {
    id: 'srv-wrk-1',
    name: 'نجارة خشبية ونوافذ',
    kind: 'workshop',
    pricingMethod: 'percentage',
    suggestedValue: 15,
    percentageBasis: 'actual_expenses',
    description: 'تصنيع وتركيب الأبواب الخشبية والنوافذ والتجهيزات الخشبية بالورشة.',
    defaultTasks: [
      'أخذ القياسات الميدانية النهائية للفتحات',
      'اعتماد عينات الخشب والألوان والإكسسوارات مع الزبون',
      'التصنيع في الورشة والتركيب الميداني',
    ],
    defaultQualityChecklist: [
      'أخذ المقاسات الميدانية وتدقيق المخططات في الورشة',
      'مطابقة المواد والصلابة والعزل واعتماد العينة من الزبون',
      'فحص الطلاء النهائي والمفصلات والأقفال',
      'محضر الاستلام المؤقت بعد التركيب (PV de Réception)',
    ],
    active: true,
    sortOrder: 5,
  },
  {
    id: 'srv-wrk-2',
    name: 'هيكل معدني وحدادة',
    kind: 'workshop',
    pricingMethod: 'percentage',
    suggestedValue: 15,
    percentageBasis: 'actual_expenses',
    description: 'تصنيع وتجهيز وتركيب الهياكل المعدنية وأعمال الحدادة المعمارية.',
    defaultTasks: [
      'مراجعة مخططات التصنيع وتوريد مقاطع الفولاذ',
      'القص والتلحيم ومعالجة الصدأ في الورشة',
      'النقل والتركيب الميداني وضبط الشاقولية والتثبيت',
    ],
    defaultQualityChecklist: [
      'التأكد من مطابقة مقاطع الفولاذ للمخططات المعتمدة',
      'فحص اللحام ومعايير السلامة والطلاء المضاد للصدأ',
      'معاينة التثبيت الميداني ومحضر الاستلام',
    ],
    active: true,
    sortOrder: 6,
  },
];

export function sanitizeTemplateList(items?: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((item) => {
      if (typeof item === 'string') return item.trim();
      if (item && typeof item === 'object' && typeof (item as any).title === 'string') {
        return (item as any).title.trim();
      }
      return '';
    })
    .filter((item) => item.length > 0);
}

export function distributeTaskWeightsEqually(items: ServiceTaskTemplateItem[]): ServiceTaskTemplateItem[] {
  const n = items.length;
  if (n === 0) return [];
  const base = Math.floor(100 / n);
  const rem = 100 - base * n;
  return items.map((item, idx) => {
    const pct = base + (idx >= n - rem ? 1 : 0);
    return {
      ...item,
      weight: pct,
      weightPercent: pct,
    };
  });
}

export function sanitizeServiceTaskTemplates(
  defaultTasks?: unknown,
  defaultTaskMeta?: unknown
): { defaultTasks: string[]; defaultTaskMeta: ServiceTaskTemplateItem[] } {
  const source =
    Array.isArray(defaultTaskMeta) && defaultTaskMeta.length > 0
      ? defaultTaskMeta
      : Array.isArray(defaultTasks)
      ? defaultTasks
      : [];

  let meta: ServiceTaskTemplateItem[] = [];
  let hasAnyWeight = false;

  for (const raw of source) {
    if (typeof raw === 'string') {
      const title = raw.trim();
      if (title) meta.push({ title });
    } else if (raw && typeof raw === 'object') {
      const title = typeof (raw as any).title === 'string' ? (raw as any).title.trim() : '';
      if (!title) continue;
      const rawW = (raw as any).weightPercent !== undefined ? (raw as any).weightPercent : (raw as any).weight;
      const wRaw = rawW !== undefined && rawW !== '' ? Number(rawW) : NaN;
      const hRaw = Number((raw as any).estimatedHours);
      const hasValidW = !isNaN(wRaw) && wRaw >= 0;
      if (hasValidW) hasAnyWeight = true;
      const roundedW = hasValidW ? Math.round(wRaw * 100) / 100 : undefined;
      meta.push({
        title,
        ...(roundedW !== undefined ? { weight: roundedW, weightPercent: roundedW } : {}),
        ...( !isNaN(hRaw) && hRaw > 0 ? { estimatedHours: Math.round(hRaw * 100) / 100 } : {} ),
      });
    }
  }

  if (meta.length > 0 && !hasAnyWeight) {
    meta = distributeTaskWeightsEqually(meta);
  }

  return {
    defaultTasks: meta.map((m) => m.title),
    defaultTaskMeta: meta,
  };
}

export function getServiceTaskTemplates(service?: Pick<Service, 'defaultTasks' | 'defaultTaskMeta'> | null): ServiceTaskTemplateItem[] {
  if (!service) return [];
  const rawList: ServiceTaskTemplateItem[] =
    Array.isArray(service.defaultTaskMeta) && service.defaultTaskMeta.length > 0
      ? service.defaultTaskMeta
          .filter((m) => m && typeof m.title === 'string' && m.title.trim().length > 0)
          .map((m) => {
            const w = m.weightPercent ?? m.weight;
            return w !== undefined ? { ...m, weight: w, weightPercent: w } : { ...m };
          })
      : sanitizeTemplateList(service.defaultTasks).map((title) => ({ title }));

  if (rawList.length > 0 && rawList.every((m) => m.weightPercent === undefined && m.weight === undefined)) {
    return distributeTaskWeightsEqually(rawList);
  }
  return rawList;
}

export function getDefaultServices(): Service[] {
  return JSON.parse(JSON.stringify(INITIAL_SERVICES));
}

export function getPercentageBasisLabel(
  basis?: PercentageBasis,
  lang: AppLanguage = 'ar'
): string {
  if (lang === 'fr') {
    switch (basis) {
      case 'actual_expenses':
        return 'Dépenses réelles';
      case 'contract_value':
        return 'Valeur du marché';
      case 'owner_funds_received':
        return 'Avances maître d’ouvrage';
      default:
        return 'Dépenses réelles';
    }
  }
  switch (basis) {
    case 'actual_expenses':
      return 'المصاريف الفعلية';
    case 'contract_value':
      return 'قيمة العقد';
    case 'owner_funds_received':
      return 'أموال المالك المقبوضة';
    default:
      return 'المصاريف الفعلية';
  }
}

export function getPricingMethodLabel(
  method: ServicePricingMethod,
  lang: AppLanguage = 'ar'
): string {
  if (lang === 'fr') {
    switch (method) {
      case 'per_m2':
        return 'Au mètre carré (DA/m²)';
      case 'fixed':
        return 'Forfait fixe';
      case 'percentage':
        return 'Pourcentage (%)';
      case 'monthly':
        return 'Mensualité (DA/mois)';
      default:
        return method;
    }
  }
  switch (method) {
    case 'per_m2':
      return 'حسب المتر (دج/م²)';
    case 'fixed':
      return 'سعر جزافي ثابت';
    case 'percentage':
      return 'نسبة مئوية (%)';
    case 'monthly':
      return 'أتعاب شهرية (دج/شهر)';
    default:
      return method;
  }
}

export function formatServicePriceDisplay(
  service: {
    pricingMethod: ServicePricingMethod;
    suggestedValue: number;
    percentageBasis?: PercentageBasis;
    monthlyAmount?: number;
  },
  lang: AppLanguage = 'ar'
): string {
  if (service.pricingMethod === 'per_m2') {
    return `${formatNumber(service.suggestedValue)} ${lang === 'fr' ? 'DA/m²' : 'دج/م²'}`;
  }
  if (service.pricingMethod === 'fixed') {
    return `${formatNumber(service.suggestedValue)} ${lang === 'fr' ? 'DA' : 'دج'}`;
  }
  if (service.pricingMethod === 'percentage') {
    return lang === 'fr'
      ? `${service.suggestedValue}% sur ${getPercentageBasisLabel(service.percentageBasis, 'fr')}`
      : `${service.suggestedValue}% من ${getPercentageBasisLabel(service.percentageBasis)}`;
  }
  if (service.pricingMethod === 'monthly') {
    const val = service.monthlyAmount !== undefined ? service.monthlyAmount : service.suggestedValue;
    return lang === 'fr'
      ? `${formatNumber(val)} DA / mois`
      : `${formatNumber(val)} دج شهرياً`;
  }
  return String(service.suggestedValue);
}

/**
 * Calculates months between startDate and endDateOrToday.
 * - 'started_month': counts any started month cycle as a full month (default).
 * - 'full_months_only': counts only completed month cycles.
 */
export function calculateWorkshopMonths(
  startDateStr: string,
  endDateOrTodayStr: string,
  method: MonthCountingMethod = 'started_month'
): number {
  if (!startDateStr || !endDateOrTodayStr) return 0;

  const start = new Date(startDateStr);
  const end = new Date(endDateOrTodayStr);
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return 0;
  if (end < start) return 0;

  const y1 = start.getFullYear();
  const m1 = start.getMonth();
  const d1 = start.getDate();

  const y2 = end.getFullYear();
  const m2 = end.getMonth();
  const d2 = end.getDate();

  const monthDiff = (y2 - y1) * 12 + (m2 - m1);

  // Month cycle completion: anniversary day reached in target month
  // Clamped to the last day of target month (e.g. Jan 31 -> Feb 28)
  const lastDayOfTargetMonth = new Date(y2, m2 + 1, 0).getDate();
  const effectiveD1 = Math.min(d1, lastDayOfTargetMonth);

  const hasCompletedCycle = d2 >= effectiveD1;

  let fullMonths = monthDiff;
  if (!hasCompletedCycle) {
    fullMonths = Math.max(0, monthDiff - 1);
  } else {
    fullMonths = Math.max(0, monthDiff);
  }

  if (method === 'full_months_only') {
    return fullMonths;
  }

  // 'started_month': since end >= start, at least 1 month started, plus subsequent started months
  return fullMonths + 1;
}

export interface FollowUpFeeOptions {
  method?: 'percentage' | 'monthly';
  monthlyAmount?: number;
  startDate?: string;
  endDate?: string;
  currentDate?: string;
  monthCountingMethod?: MonthCountingMethod;
  actualExpenses?: number;
  contractValue?: number;
  ownerFundsReceived?: number;
}

export function calculateFollowUpFee(
  rate: number,
  basis: PercentageBasis = 'actual_expenses',
  options: FollowUpFeeOptions = {}
): number {
  if (options.method === 'monthly') {
    const monthlyAmt = options.monthlyAmount !== undefined ? options.monthlyAmount : rate;
    if (monthlyAmt < 0) return 0;
    const start = options.startDate || getAlgeriaTodayIso();
    const end = options.endDate || options.currentDate || getAlgeriaTodayIso();
    const months = calculateWorkshopMonths(start, end, options.monthCountingMethod || 'started_month');
    return roundHalfUp(months * monthlyAmt);
  }

  // Percentage calculation
  if (rate < 0) return 0;
  let baseAmount = 0;
  if (basis === 'actual_expenses') {
    baseAmount = options.actualExpenses || 0;
  } else if (basis === 'contract_value') {
    baseAmount = options.contractValue || 0;
  } else if (basis === 'owner_funds_received') {
    baseAmount = options.ownerFundsReceived || 0;
  }
  return roundHalfUp((baseAmount * rate) / 100);
}

/**
 * Returns plain Arabic explanation of follow-up fee for quotes and portal.
 * e.g. "أتعاب المتابعة: 15% من المصاريف الفعلية" or "أتعاب المتابعة: 25 000 دج شهرياً"
 */
export function formatFollowUpPlainArabic(
  snapshot?: ServiceSnapshot,
  lang: AppLanguage = 'ar'
): string {
  const isFr = lang === 'fr';
  if (!snapshot) return isFr ? 'Honoraires de suivi : selon accord' : 'أتعاب المتابعة: حسب الاتفاق';
  if (snapshot.pricingMethod === 'monthly') {
    const amt = snapshot.monthlyAmount !== undefined ? snapshot.monthlyAmount : snapshot.value;
    return isFr
      ? `Honoraires de suivi : ${formatNumber(amt)} DA / mois`
      : `أتعاب المتابعة: ${formatNumber(amt)} دج شهرياً`;
  }
  if (snapshot.pricingMethod === 'percentage') {
    return isFr
      ? `Honoraires de suivi : ${snapshot.value}% sur ${getPercentageBasisLabel(snapshot.percentageBasis, 'fr')}`
      : `أتعاب المتابعة: ${snapshot.value}% من ${getPercentageBasisLabel(snapshot.percentageBasis)}`;
  }
  const priceStr = formatServicePriceDisplay(
    {
      pricingMethod: snapshot.pricingMethod,
      suggestedValue: snapshot.value,
      percentageBasis: snapshot.percentageBasis,
      monthlyAmount: snapshot.monthlyAmount,
    },
    lang
  );
  return isFr ? `Honoraires de prestation : ${priceStr}` : `أتعاب الخدمة: ${priceStr}`;
}

export function validateServiceInput(
  data: {
    name?: string;
    kind?: string;
    pricingMethod?: string;
    suggestedValue?: number | string;
    monthlyAmount?: number | string;
    percentageBasis?: string;
    estimatedCostPerM2?: number | string;
    defaultTaskMeta?: ServiceTaskTemplateItem[];
  },
  existingServices: Service[],
  currentId?: string
): { valid: boolean; error?: string } {
  if (!data.name || !data.name.trim()) {
    return { valid: false, error: 'اسم الخدمة مطلوب' };
  }
  const nameTrimmed = data.name.trim();

  if (!data.kind || !['office', 'workshop'].includes(data.kind)) {
    return { valid: false, error: 'نوع الخدمة غير صالح (مكتب دراسات أو ورشة إنجاز)' };
  }

  // Office services: ONLY 'per_m2' or 'fixed'
  if (data.kind === 'office') {
    if (!data.pricingMethod || !['per_m2', 'fixed'].includes(data.pricingMethod)) {
      return { valid: false, error: 'خدمات مكتب الدراسات تقبل فقط التسعير حسب المتر أو السعر الجزافي' };
    }
  }

  // Workshop services: ONLY 'percentage' or 'monthly'
  if (data.kind === 'workshop') {
    if (!data.pricingMethod || !['percentage', 'monthly'].includes(data.pricingMethod)) {
      return { valid: false, error: 'خدمات ورشة الإنجاز تقبل فقط طريقة النسبة المئوية أو الأتعاب الشهرية' };
    }
  }

  // Name must be unique within its kind
  const duplicate = existingServices.find(
    (s) =>
      s.id !== currentId &&
      s.kind === data.kind &&
      s.name.trim().toLowerCase() === nameTrimmed.toLowerCase() &&
      !s.archivedAt
  );
  if (duplicate) {
    return {
      valid: false,
      error: `يوجد خدمة مسجلة بنفس الاسم «${nameTrimmed}» ضمن خدمات ال${data.kind === 'office' ? 'مكتب' : 'ورشة'}`,
    };
  }

  const rawVal = data.pricingMethod === 'monthly' && data.monthlyAmount !== undefined ? data.monthlyAmount : data.suggestedValue;
  const numValue = Number(rawVal);
  if (isNaN(numValue) || numValue < 0) {
    return { valid: false, error: 'قيمة السعر المقترح يجب أن تكون رقماً موجباً' };
  }

  if (data.pricingMethod === 'percentage') {
    if (numValue > 100) {
      return { valid: false, error: 'النسبة المئوية يجب ألا تتجاوز 100%' };
    }
    const validBases: PercentageBasis[] = ['actual_expenses', 'contract_value', 'owner_funds_received'];
    if (!data.percentageBasis || !validBases.includes(data.percentageBasis as PercentageBasis)) {
      return { valid: false, error: 'يرجى تحديد أساس احتساب النسبة المئوية' };
    }
  }

  if (data.estimatedCostPerM2 !== undefined && data.estimatedCostPerM2 !== '') {
    const est = Number(data.estimatedCostPerM2);
    if (isNaN(est) || est < 0) {
      return { valid: false, error: 'التكلفة التقديرية للمتر المربع يجب أن تكون رقماً موجباً' };
    }
  }

  if (Array.isArray(data.defaultTaskMeta) && data.defaultTaskMeta.length > 0) {
    const hasAnyWeight = data.defaultTaskMeta.some(
      (t) => t.weightPercent !== undefined || t.weight !== undefined
    );
    if (hasAnyWeight) {
      let sum = 0;
      for (const t of data.defaultTaskMeta) {
        const w = Number(t.weightPercent ?? t.weight ?? 0);
        if (isNaN(w) || w < 0) {
          return { valid: false, error: 'نسبة كل مهمة يجب أن تكون 0% أو أكثر' };
        }
        sum += w;
      }
      if (Math.abs(sum - 100) > 0.01) {
        return {
          valid: false,
          error: `مجموع نسب المهام الافتراضية يجب أن يساوي 100% (المجموع الحالي: ${Math.round(sum * 100) / 100}%)`,
        };
      }
    }
  }

  return { valid: true };
}
