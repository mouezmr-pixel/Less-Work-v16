import {
  FundEntry,
  FundSummary,
  FundChapter,
  WorkshopChapterDef,
  FundCostType,
  ChapterAnalytics,
  ChapterExpenseItemDetail,
  DepositTimelinePoint,
  Worker,
  FileItem,
  Task,
  ContractorProfileSummary,
  ContractorDetailResponse,
  ContractorProjectBreakdown,
  WorkshopStorySnapshot,
  Client,
} from '../types/index.ts';
import { roundHalfUp, getAlgeriaTodayIso } from './money.ts';
import { calculateFollowUpFee } from './services.ts';
import type { MonthCountingMethod, PercentageBasis } from '../types/index.ts';
import { computeProjectProgress } from './progress.ts';
import { isUnagreedQuote } from './rules.ts';
import type { AppLanguage } from '../i18n/types.ts';

export const WORKSHOP_CHAPTER_PRESETS_FR: Record<string, string> = {
  '01': 'Démolition, décapage et évacuation',
  '02': 'Matériaux de construction et approvisionnement',
  '03': 'Plomberie sanitaire et alimentation eau',
  '04': 'Électricité et éclairage',
  '05': 'Béton armé et structure (Gros œuvre)',
  '06': 'Maçonnerie et enduits',
  '07': 'Revêtement sol et faïence / porcelaine',
  '08': 'Menuiserie aluminium',
  '09': 'Menuiserie bois et portes',
  '10': 'Travaux de façade',
  '11': 'Peinture et décoration',
  '12': 'Ferronnerie et menuiserie métallique',
  '13': 'Marbrerie et granit',
  '14': 'Peinture boiserie et portes',
  '15': 'Installation gaz et chauffage',
  '16': 'Aménagement et maçonnerie cuisine',
  '17': 'Faux plafonds et placoplâtre (BA13)',
  '18': 'Frais divers et imprévus',
};

export const WORKSHOP_CHAPTER_PRESETS: FundChapter[] = [
  { code: '01', name: 'الهدم والتشفير والنقل' },
  { code: '02', name: 'مواد البناء الكبرى والتجهيز' },
  { code: '03', name: 'الترصيص الصحي والماء (بلومبي)' },
  { code: '04', name: 'الكهرباء والإنارة' },
  { code: '05', name: 'الخرسانة والهيكل (ماصو بيطون)' },
  { code: '06', name: 'البناء والتلبيس (ماصو تلباس)' },
  { code: '07', name: 'البلاط والفايونس والبورسلان' },
  { code: '08', name: 'نجارة الألمنيوم' },
  { code: '09', name: 'نجارة الخشب والأبواب' },
  { code: '10', name: 'أشغال الواجهة (الفساد)' },
  { code: '11', name: 'الدهان والديكور (بنتورة)' },
  { code: '12', name: 'نجارة الحديد والملحوم' },
  { code: '13', name: 'الرخام والجرانيت' },
  { code: '14', name: 'دهان الأبواب والأخشاب' },
  { code: '15', name: 'تركيب الغاز والتدفئة' },
  { code: '16', name: 'بناء وتجهيز المطبخ' },
  { code: '17', name: 'الجبس والأسقف المستعارة (B13)' },
  { code: '18', name: 'مصاريف إضافية ومتفرقة' },
];

export const EXPENSE_UNITS = ['ج', 'م²', 'م.ط', 'وحدة', 'يوم'] as const;

export function normalizeChapterCode(raw?: string | null): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (/^\d{1,2}$/.test(trimmed)) {
    return trimmed.padStart(2, '0');
  }
  return trimmed;
}

/**
 * Strips any leading hardcoded chapter numbering such as "01 — ", "03 - ", "12. "
 * so chapter names render cleanly while keeping internal chapter code intact.
 */
export function cleanChapterLabel(label?: string | null): string {
  const raw = (label || '').trim();
  if (!raw) return '';
  return raw.replace(/^\s*\d{1,2}\s*[-–—.]\s*/, '').trim();
}

/**
 * Renders authentic Algerian BTP French for standard 01..18 chapters when lang === 'fr'
 * and rawTitle matches the default Arabic preset, while preserving user-customized titles untouched.
 */
export function getLocalizedChapterTitle(
  code: string,
  rawTitle: string,
  lang: AppLanguage = 'ar'
): string {
  const normCode = normalizeChapterCode(code);
  const trimmed = cleanChapterLabel(rawTitle);
  if (lang !== 'fr') return trimmed || cleanChapterLabel(rawTitle) || rawTitle;

  const preset = WORKSHOP_CHAPTER_PRESETS.find((p) => p.code === normCode);
  const cleanPreset = preset ? cleanChapterLabel(preset.name) : '';
  if (preset && (!trimmed || trimmed === cleanPreset) && WORKSHOP_CHAPTER_PRESETS_FR[normCode]) {
    return cleanChapterLabel(WORKSHOP_CHAPTER_PRESETS_FR[normCode]);
  }
  const fallbackMatch = trimmed.match(/^فصل\s+(\d+)$/);
  if (fallbackMatch) {
    return `Lot ${fallbackMatch[1]}`;
  }
  return trimmed || cleanChapterLabel(WORKSHOP_CHAPTER_PRESETS_FR[normCode]) || rawTitle;
}

export function getLocalizedUnitLabel(
  unit?: string | null,
  lang: AppLanguage = 'ar'
): string {
  const raw = (unit || '').trim();
  if (lang !== 'fr') return raw || 'ج';
  switch (raw) {
    case '':
    case 'ج':
      return 'F (Forfait)';
    case 'م²':
      return 'm²';
    case 'م.ط':
      return 'ml';
    case 'وحدة':
      return 'U';
    case 'يوم':
      return 'Jour';
    default:
      return raw;
  }
}

export function getLocalizedCostTypeLabel(
  costType?: FundCostType | string | null,
  lang: AppLanguage = 'ar'
): string {
  const isLabor = costType === 'labor';
  if (lang === 'fr') {
    return isLabor ? 'Main-d’œuvre' : 'Fournitures & Matériaux';
  }
  return isLabor ? 'يد عاملة' : 'سلعة ومواد';
}

export const WORKER_TRADES: string[] = [
  'mason',
  'plasterer',
  'electrician',
  'plumber',
  'painter',
  'carpenter',
  'other',
];

export const STORE_CATEGORIES: string[] = [
  'store_heavy_materials',
  'store_steel',
  'store_hardware',
  'store_ceramics',
  'store_plumbing',
  'store_electrical',
  'store_paint_decor',
  'store_wood_alu_pvc',
  'store_equipment_rental',
  'store_other',
];

export function getLocalizedWorkerTradeLabel(
  trade?: string | null,
  lang: AppLanguage = 'ar',
  customSpecialty?: string | null,
  partyType?: 'craftsman' | 'store' | null,
  notes?: string | null
): string {
  if ((trade === 'other' || trade === 'store_other') && customSpecialty && customSpecialty.trim()) {
    return customSpecialty.trim();
  }
  if (partyType === 'store' && (trade === 'other' || trade === 'store_other' || !trade)) {
    if (notes && notes.trim()) return notes.trim();
    return lang === 'fr' ? 'Fournisseur général' : 'محل تجاري عام';
  }
  if (lang === 'fr') {
    switch (trade) {
      case 'mason':
        return 'Maçonnerie';
      case 'plasterer':
        return 'Plâtrerie & BA13';
      case 'electrician':
        return 'Électricité';
      case 'plumber':
        return 'Plomberie sanitaire';
      case 'painter':
        return 'Peinture & Décor';
      case 'carpenter':
        return 'Menuiserie';
      case 'store_heavy_materials':
        return 'Gros matériaux (ciment, sable, brique...)';
      case 'store_steel':
        return 'Fer à béton & métallurgie';
      case 'store_hardware':
        return 'Quincaillerie générale';
      case 'store_ceramics':
        return 'Céramique, carrelage & marbre';
      case 'store_plumbing':
        return 'Fournitures plomberie & sanitaire';
      case 'store_electrical':
        return 'Fournitures électricité & éclairage';
      case 'store_paint_decor':
        return 'Peinture & décoration';
      case 'store_wood_alu_pvc':
        return 'Menuiserie bois, aluminium & PVC';
      case 'store_equipment_rental':
        return 'Location matériel & engins';
      case 'store_other':
        return 'Autre magasin / fournisseur';
      case 'other':
      default:
        return 'Autre corps d’état';
    }
  }
  switch (trade) {
    case 'mason':
      return 'بناء';
    case 'plasterer':
      return 'جباس / دهان جبس';
    case 'electrician':
      return 'كهربائي';
    case 'plumber':
      return 'ترصيص وصحي';
    case 'painter':
      return 'دهان';
    case 'carpenter':
      return 'نجار';
    case 'store_heavy_materials':
      return 'مواد البناء الكبرى (إسمنت، رمل، آجر...)';
    case 'store_steel':
      return 'حديد التسليح والمعادن';
    case 'store_hardware':
      return 'خردوات ولوازم البناء (Quincaillerie)';
    case 'store_ceramics':
      return 'سيراميك، بلاط ورخام';
    case 'store_plumbing':
      return 'لوازم الترصيص والصحي';
    case 'store_electrical':
      return 'لوازم الكهرباء والإنارة';
    case 'store_paint_decor':
      return 'دهانات ولوازم الديكور';
    case 'store_wood_alu_pvc':
      return 'نجارة خشب، ألمنيوم وPVC';
    case 'store_equipment_rental':
      return 'كراء العتاد والآليات';
    case 'store_other':
      return 'محل آخر';
    case 'other':
    default:
      return 'حرفي آخر';
  }
}

export function getDefaultWorkshopChapters(): WorkshopChapterDef[] {
  return WORKSHOP_CHAPTER_PRESETS.map((ch, idx) => ({
    code: ch.code,
    name: ch.name,
    active: true,
    sortOrder: idx + 1,
    isCustom: false,
  }));
}

export function getAllFileChapters(
  customChapters?: FundChapter[],
  globalChapters?: WorkshopChapterDef[],
  options: { includeInactive?: boolean; entries?: Pick<FundEntry, 'chapterCode'>[] } = {}
): FundChapter[] {
  const { includeInactive = false, entries = [] } = options;
  const baseList: WorkshopChapterDef[] =
    Array.isArray(globalChapters) && globalChapters.length > 0
      ? [...globalChapters].sort(
          (a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999) || a.code.localeCompare(b.code, 'en')
        )
      : getDefaultWorkshopChapters();

  const referencedCodes = new Set<string>();
  for (const e of entries) {
    const c = normalizeChapterCode(e.chapterCode);
    if (c) referencedCodes.add(c);
  }

  const byCode = new Map<string, { chapter: FundChapter; sortOrder: number }>();
  baseList.forEach((ch, idx) => {
    const code = normalizeChapterCode(ch.code);
    if (!code || !ch.name?.trim()) return;
    if (!includeInactive && ch.active === false && !referencedCodes.has(code)) {
      return;
    }
    byCode.set(code, {
      chapter: {
        code,
        name: ch.name.trim(),
        isCustom: Boolean(ch.isCustom) || !WORKSHOP_CHAPTER_PRESETS.some((p) => p.code === code),
      },
      sortOrder: ch.sortOrder ?? idx + 1,
    });
  });

  if (Array.isArray(customChapters)) {
    customChapters.forEach((ch, idx) => {
      const code = normalizeChapterCode(ch.code);
      if (!code || !ch.name?.trim()) return;
      const existing = byCode.get(code);
      byCode.set(code, {
        chapter: {
          code,
          name: ch.name.trim(),
          isCustom: !WORKSHOP_CHAPTER_PRESETS.some((p) => p.code === code) || Boolean(ch.isCustom),
        },
        sortOrder: existing ? existing.sortOrder : 1000 + idx,
      });
    });
  }

  for (const code of referencedCodes) {
    if (!byCode.has(code)) {
      const preset = WORKSHOP_CHAPTER_PRESETS.find((p) => p.code === code);
      byCode.set(code, {
        chapter: preset ? { ...preset, isCustom: false } : { code, name: `فصل ${code}`, isCustom: true },
        sortOrder: 2000,
      });
    }
  }

  return Array.from(byCode.values())
    .sort((a, b) => a.sortOrder - b.sortOrder || a.chapter.code.localeCompare(b.chapter.code, 'en'))
    .map((x) => x.chapter);
}

export function resolveFundEntryChapter(
  entry: Pick<FundEntry, 'chapterCode' | 'category'>,
  fileChapters?: FundChapter[],
  globalChapters?: WorkshopChapterDef[]
): FundChapter {
  const all = getAllFileChapters(fileChapters, globalChapters, { includeInactive: true });
  const normalized = normalizeChapterCode(entry.chapterCode);
  if (normalized) {
    const found = all.find((c) => c.code === normalized);
    if (found) return found;
    return { code: normalized, name: `فصل ${normalized}`, isCustom: true };
  }

  // Backward compatibility mapping for legacy entries without chapterCode
  let fallbackCode = '18';
  if (entry.category === 'materials') fallbackCode = '02';
  else if (entry.category === 'labor' || entry.category === 'works') fallbackCode = '06';

  return all.find((c) => c.code === fallbackCode) || { code: '18', name: 'مصاريف إضافية ومتفرقة' };
}

export function resolveFundEntryCostType(
  entry: Pick<FundEntry, 'costType' | 'category' | 'workerId'>
): FundCostType {
  if (entry.costType === 'labor' || entry.costType === 'materials') {
    return entry.costType;
  }
  if (entry.category === 'labor' || Boolean(entry.workerId)) {
    return 'labor';
  }
  return 'materials';
}

/**
 * Calculates office fee and execution portion for a project fund deposit.
 * Half-up rounding ensures feeMinor + executionMinor === amount.
 */
export function calculateDepositSplit(
  amount: number,
  feePercent: number = 15
): { feeMinor: number; executionMinor: number } {
  const validAmount = Math.max(0, roundHalfUp(amount));
  const validPercent = Math.max(0, Math.min(100, feePercent));
  const feeMinor = roundHalfUp((validAmount * validPercent) / 100);
  const executionMinor = validAmount - feeMinor;
  return { feeMinor, executionMinor };
}

export interface DepositAllocationBreakdown {
  netDeposits: number;
  ratePercent: number;
  maxWorkshopAllocation: number;
  officeAllocation: number;
  actualExpenses: number;
  remainingWorkshopAllowance: number;
  accruedOfficeFee: number;
  withdrawnOfficeFee: number;
}

/**
 * Computes optional advisory deposit allocation from net owner deposits (D_net) and rate r = ratePercent / 100:
 * E_alloc = roundHalfUp(D_net / (1 + r)), F_alloc = D_net - E_alloc (guaranteeing E_alloc + F_alloc === D_net).
 */
export function computeDepositAllocation(
  netDeposits: number,
  ratePercent: number,
  actualExpenses: number,
  accruedOfficeFee: number,
  withdrawnOfficeFee: number
): DepositAllocationBreakdown {
  const safeNet = Math.max(0, Math.round(netDeposits || 0));
  const r = Math.max(0, Number(ratePercent) || 0) / 100;
  const maxWorkshopAllocation = safeNet > 0 ? roundHalfUp(safeNet / (1 + r)) : 0;
  const officeAllocation = safeNet - maxWorkshopAllocation;
  return {
    netDeposits: safeNet,
    ratePercent: Math.max(0, Number(ratePercent) || 0),
    maxWorkshopAllocation,
    officeAllocation,
    actualExpenses,
    remainingWorkshopAllowance: maxWorkshopAllocation - actualExpenses,
    accruedOfficeFee,
    withdrawnOfficeFee,
  };
}
export function getNextVoucherNo(entries: FundEntry[]): string {
  let maxNum = 0;
  for (const entry of entries) {
    if (entry.voucherNo) {
      const match = entry.voucherNo.match(/^A(\d+)$/i);
      if (match) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val > maxNum) {
          maxNum = val;
        }
      }
    }
  }
  const nextNum = maxNum + 1;
  return `A${String(nextNum).padStart(2, '0')}`;
}

/**
 * Resolves the active workshop supervision percentage rate for a file (default 15%).
 */
export function getFileSupervisionRatePercent(
  file?: Pick<FileItem, 'kind' | 'workshopEstimate' | 'serviceSnapshot'> | null
): number {
  if (!file) return 15;
  const clamp = (v: unknown) => Math.max(0, Math.min(100, Number(v)));
  const usable = (v: unknown) => v !== undefined && v !== null && !isNaN(Number(v));
  const snap = file.serviceSnapshot;
  const snapRate = snap?.pricingMethod === 'percentage' && usable(snap.value) ? clamp(snap.value) : undefined;
  // Workshop files: the service snapshot is what addenda and the estimate editor update.
  if (file.kind === 'workshop' && snapRate !== undefined) return snapRate;
  if (usable(file.workshopEstimate?.supervisionFeePercent)) return clamp(file.workshopEstimate!.supervisionFeePercent);
  return snapRate ?? 15;
}

export type FollowUpFileInput = Pick<FileItem, 'kind' | 'workshopEstimate' | 'serviceSnapshot'> &
  Partial<
    Pick<FileItem, 'startDate' | 'endDate' | 'createdAt' | 'closedAt' | 'contractValue' | 'estimatedBudget' | 'disputeRecord'>
  >;

export interface FollowUpTerms {
  method: 'percentage' | 'monthly';
  rate: number;
  basis: PercentageBasis;
  monthlyAmount: number;
}

/** The one place that says HOW a file's follow-up fee is computed. */
export function resolveFollowUpTerms(file?: FollowUpFileInput | null): FollowUpTerms {
  const snap = file?.serviceSnapshot;
  if (file?.kind === 'workshop' && snap?.pricingMethod === 'monthly') {
    return { method: 'monthly', rate: 0, basis: 'actual_expenses', monthlyAmount: Number(snap.monthlyAmount ?? snap.value ?? 0) };
  }
  const basis =
    (file?.kind === 'workshop' && snap ? snap.percentageBasis : file?.workshopEstimate?.feeBasis) || 'actual_expenses';
  return { method: 'percentage', rate: getFileSupervisionRatePercent(file), basis, monthlyAmount: 0 };
}

/**
 * Last day that monthly fees accrue for: never in the future, never after closing, the end date
 * or an unresolved dispute freeze.
 */
export function followUpAccrualEndDate(file: FollowUpFileInput, asOf: string = getAlgeriaTodayIso()): string {
  const frozenAt = file.disputeRecord && !file.disputeRecord.resolvedAt ? file.disputeRecord.disputedAt : undefined;
  const candidates = [
    asOf,
    file.endDate || file.serviceSnapshot?.endDate,
    file.closedAt?.slice(0, 10),
    frozenAt?.slice(0, 10),
  ].filter((d): d is string => Boolean(d));
  return candidates.sort()[0];
}

/**
 * Append-only corrections create a new entry. This view makes the new entry keep the meaning of the
 * one it replaced (credit purchase / debt settlement / remitter), and points settlements at the
 * live version of their purchase. It also heals data corrected before these fields were copied.
 */
export function resolveFundEntries(entries: FundEntry[]): FundEntry[] {
  const byId = new Map(entries.map((e) => [e.id, e]));
  const latest = (id: string): string => {
    const seen = new Set<string>();
    let cur = byId.get(id);
    while (cur?.correctedToEntryId && byId.has(cur.correctedToEntryId) && !seen.has(cur.id)) {
      seen.add(cur.id);
      cur = byId.get(cur.correctedToEntryId);
    }
    return cur?.id ?? id;
  };

  const resolved = entries.map((entry) => {
    let out = entry;
    const seen = new Set<string>();
    let prevId = entry.correctedFromEntryId;
    while (prevId && !seen.has(prevId)) {
      seen.add(prevId);
      const prev = byId.get(prevId);
      if (!prev) break;
      if (!out.isCreditPurchase && !out.settlementOfEntryId) {
        if (prev.settlementOfEntryId) out = { ...out, settlementOfEntryId: prev.settlementOfEntryId };
        else if (prev.isCreditPurchase)
          out = { ...out, isCreditPurchase: true, agreedTotalAmount: prev.agreedTotalAmount };
      }
      if (!out.remittedBy && prev.remittedBy) out = { ...out, remittedBy: prev.remittedBy };
      if (!out.paymentMethod && prev.paymentMethod) out = { ...out, paymentMethod: prev.paymentMethod };
      prevId = prev.correctedFromEntryId;
    }
    if (out.settlementOfEntryId) {
      const target = latest(out.settlementOfEntryId);
      if (target !== out.settlementOfEntryId) out = { ...out, settlementOfEntryId: target };
    }
    return out;
  });

  // A settlement always belongs to whoever the debt is owed to, even if the purchase was later corrected
  const workerOf = new Map(resolved.map((e) => [e.id, e.workerId]));
  return resolved.map((e) => {
    const creditor = e.settlementOfEntryId ? workerOf.get(e.settlementOfEntryId) : undefined;
    return creditor && creditor !== e.workerId ? { ...e, workerId: creditor } : e;
  });
}

export interface ComputeFundSummaryOptions {
  supervisionRatePercent?: number;
  file?: FollowUpFileInput | null;
  monthCountingMethod?: MonthCountingMethod;
  asOf?: string;
}

/**
 * Same rule as `isUnagreedQuote`, for the follow-up fee of a workshop: monthly and contract-value fees accrue by
 * themselves, so they only count once the quote is accepted or the fund really moved.
 */
export function isUnagreedFollowUp(file: { quoteStatus?: string }, entries: FundEntry[]): boolean {
  const reversed = new Set(entries.map((e) => e.reversalOfId).filter(Boolean));
  const moved = entries.some((e) => e.type !== 'reversal' && !reversed.has(e.id));
  return !moved && isUnagreedQuote(file);
}

/**
 * Single Canonical Workshop Accounting Engine.
 * Computes all workshop figures strictly from append-only entries, ignoring reversed/voided entries.
 * - office_withdrawal entries are strictly isolated from constructionExpenses and never generate fees.
 * - accruedOfficeFee = roundHalfUp(constructionExpenses * supervisionRatePercent / 100).
 * - actualCashInFund = totalDeposits - constructionExpenses - withdrawnOfficeFee.
 * - netAvailableForConstruction = totalDeposits - constructionExpenses - Math.max(accruedOfficeFee, withdrawnOfficeFee).
 */
export function computeFundSummary(
  rawEntries: FundEntry[],
  options: ComputeFundSummaryOptions = {}
): FundSummary {
  const entries = resolveFundEntries(rawEntries);
  const reversedEntryIds = new Set<string>();
  for (const entry of entries) {
    if (entry.type === 'reversal' && entry.reversalOfId) {
      reversedEntryIds.add(entry.reversalOfId);
    }
  }

  let grossDeposits = 0;
  let ownerRefunds = 0;
  let constructionExpenses = 0;
  let withdrawnOfficeFee = 0;

  const bySection = {
    works: 0,
    materials: 0,
    labor: 0,
    other: 0,
  };

  const byWorker: Record<string, number> = {};
  const workerTotals: Record<string, { agreed: number; paid: number; remaining: number }> = {};
  const settlementByParent: Record<string, number> = {};
  const activeCreditParents: FundEntry[] = [];

  for (const entry of entries) {
    if (entry.type === 'reversal' || reversedEntryIds.has(entry.id) || entry.isVoidedPair) {
      continue;
    }

    const amount = entry.amountMinor || 0;

    if (entry.type === 'deposit') {
      grossDeposits += amount;
    } else if (entry.type === 'owner_refund') {
      ownerRefunds += amount;
    } else if (entry.type === 'office_withdrawal') {
      withdrawnOfficeFee += amount;
    } else if (entry.type === 'expense') {
      constructionExpenses += amount;
      const cat = entry.category || 'other';
      if (cat in bySection) {
        bySection[cat] += amount;
      } else {
        bySection.other += amount;
      }
      if (entry.workerId) {
        byWorker[entry.workerId] = (byWorker[entry.workerId] || 0) + amount;
        if (!workerTotals[entry.workerId]) {
          workerTotals[entry.workerId] = { agreed: 0, paid: 0, remaining: 0 };
        }
        workerTotals[entry.workerId].paid += amount;
        if (!entry.settlementOfEntryId) {
          const agreed =
            entry.isCreditPurchase && typeof entry.agreedTotalAmount === 'number' && entry.agreedTotalAmount > 0
              ? entry.agreedTotalAmount
              : amount;
          workerTotals[entry.workerId].agreed += agreed;
        }
      }
      if (entry.settlementOfEntryId) {
        settlementByParent[entry.settlementOfEntryId] =
          (settlementByParent[entry.settlementOfEntryId] || 0) + amount;
      } else if (entry.isCreditPurchase && typeof entry.agreedTotalAmount === 'number' && entry.agreedTotalAmount > 0) {
        activeCreditParents.push(entry);
      }
    } else if (entry.type === 'refund') {
      constructionExpenses -= amount;
      const cat = entry.category || 'other';
      if (cat in bySection) {
        bySection[cat] -= amount;
      } else {
        bySection.other -= amount;
      }
      if (entry.workerId) {
        byWorker[entry.workerId] = (byWorker[entry.workerId] || 0) - amount;
        if (!workerTotals[entry.workerId]) {
          workerTotals[entry.workerId] = { agreed: 0, paid: 0, remaining: 0 };
        }
        workerTotals[entry.workerId].paid -= amount;
        workerTotals[entry.workerId].agreed -= amount;
      }
    }
  }

  const entryDebtStatus: Record<
    string,
    { agreedTotalAmount: number; paidOnCommitment: number; remainingOnCommitment: number }
  > = {};
  let totalRemainingPayables = 0;

  for (const parent of activeCreditParents) {
    const agreed = parent.agreedTotalAmount || 0;
    const paid = (parent.amountMinor || 0) + (settlementByParent[parent.id] || 0);
    const remaining = Math.max(0, agreed - paid);
    entryDebtStatus[parent.id] = {
      agreedTotalAmount: agreed,
      paidOnCommitment: paid,
      remainingOnCommitment: remaining,
    };
    totalRemainingPayables += remaining;
  }

  for (const wId of Object.keys(workerTotals)) {
    const wt = workerTotals[wId];
    wt.remaining = Math.max(0, wt.agreed - wt.paid);
  }

  const forcedRate =
    options.supervisionRatePercent !== undefined && !isNaN(Number(options.supervisionRatePercent))
      ? Math.max(0, Math.min(100, Number(options.supervisionRatePercent)))
      : undefined;
  const terms = resolveFollowUpTerms(options.file);
  const feeMethod = forcedRate !== undefined ? 'percentage' : terms.method;
  const feeBasis = forcedRate !== undefined ? 'actual_expenses' : terms.basis;
  const supervisionRatePercent = forcedRate ?? terms.rate;

  const totalDeposits = grossDeposits - ownerRefunds;
  const file = options.file;
  const accruedOfficeFee =
    feeMethod === 'monthly' && file
      ? calculateFollowUpFee(0, 'actual_expenses', {
          method: 'monthly',
          monthlyAmount: terms.monthlyAmount,
          startDate: file.startDate || file.serviceSnapshot?.startDate || file.createdAt?.slice(0, 10),
          endDate: followUpAccrualEndDate(file, options.asOf),
          monthCountingMethod: options.monthCountingMethod || 'started_month',
        })
      : calculateFollowUpFee(supervisionRatePercent, feeBasis, {
          actualExpenses: Math.max(0, constructionExpenses),
          contractValue:
            file?.workshopEstimate?.estimatedConstructionCost ||
            file?.contractValue ||
            file?.estimatedBudget?.result ||
            0,
          ownerFundsReceived: totalDeposits,
        });
  const deferredOfficeFee = accruedOfficeFee - withdrawnOfficeFee;
  const actualCashInFund = totalDeposits - constructionExpenses - withdrawnOfficeFee;
  const reservedFee = Math.max(accruedOfficeFee, withdrawnOfficeFee);
  const netAvailableForConstruction = totalDeposits - constructionExpenses - reservedFee;
  const executionFund = totalDeposits - reservedFee;

  let status: 'ok' | 'low' | 'over' = 'ok';
  if (actualCashInFund < 0 || netAvailableForConstruction < 0) {
    status = 'over';
  } else if (
    actualCashInFund < totalRemainingPayables ||
    (totalDeposits > 0 && netAvailableForConstruction < roundHalfUp(totalDeposits * 0.15))
  ) {
    status = 'low';
  } else {
    status = 'ok';
  }

  return {
    totalDeposits,
    grossDeposits,
    ownerRefunds,
    constructionExpenses,
    supervisionRatePercent,
    feeMethod,
    feeBasis,
    accruedOfficeFee,
    withdrawnOfficeFee,
    deferredOfficeFee,
    actualCashInFund,
    netAvailableForConstruction,
    totalReceived: totalDeposits,
    totalFees: accruedOfficeFee,
    executionFund,
    totalSpent: constructionExpenses,
    remaining: actualCashInFund,
    bySection,
    byWorker,
    totalRemainingPayables,
    entryDebtStatus,
    workerTotals,
    status,
  };
}

/**
 * Cash that may be handed back to the owner:
 * available = actualCashInFund - totalRemainingPayables - unwithdrawn office fees,
 * recalculating accrued office fees after the refund when fees are based on owner_funds_received.
 */
export function ownerRefundable(summary: FundSummary): number {
  const payables = summary.totalRemainingPayables || 0;
  const maxByCash = Math.max(0, Math.floor(summary.actualCashInFund - payables));
  if (maxByCash === 0) return 0;

  if (summary.feeMethod === 'percentage' && summary.feeBasis === 'owner_funds_received') {
    const rate = Math.max(0, Math.min(100, summary.supervisionRatePercent || 0));
    const minDeferredAllowed = Math.min(0, summary.deferredOfficeFee || 0);
    const canRefund = (amount: number): boolean => {
      const remainingDeposits = Math.max(0, summary.totalDeposits - amount);
      const newAccruedFee = roundHalfUp((remainingDeposits * rate) / 100);
      const newDeferredFee = newAccruedFee - summary.withdrawnOfficeFee;
      if (newDeferredFee < minDeferredAllowed) return false;
      const newCash = summary.actualCashInFund - amount;
      return newCash - payables - Math.max(0, newDeferredFee) >= 0;
    };
    if (!canRefund(0)) return 0;
    let lo = 0;
    let hi = maxByCash;
    while (lo < hi) {
      const mid = Math.floor((lo + hi + 1) / 2);
      if (canRefund(mid)) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  }

  return Math.max(0, maxByCash - Math.max(0, summary.deferredOfficeFee || 0));
}

/**
 * Computes numbered chapter analytics ranked descending by subtotal,
 * including labor vs materials split, % of total spent, largest item, and item shares.
 */
export function computeChapterAnalytics(
  entries: FundEntry[],
  fileChapters?: FundChapter[],
  globalChapters?: WorkshopChapterDef[]
): ChapterAnalytics[] {
  const reversedIds = new Set<string>();
  for (const e of entries) {
    if (e.type === 'reversal' && e.reversalOfId) {
      reversedIds.add(e.reversalOfId);
    }
  }

  let totalNetSpent = 0;
  const chapterGroups = new Map<
    string,
    {
      chapter: FundChapter;
      subtotal: number;
      laborTotal: number;
      materialsTotal: number;
      rawEntries: { entry: FundEntry; signedAmount: number }[];
    }
  >();

  for (const entry of entries) {
    if (entry.type === 'reversal' || reversedIds.has(entry.id) || entry.isVoidedPair) continue;
    if (entry.type !== 'expense' && entry.type !== 'refund') continue;

    const signedAmount = entry.type === 'refund' ? -(entry.amountMinor || 0) : (entry.amountMinor || 0);
    totalNetSpent += signedAmount;

    const chapter = resolveFundEntryChapter(entry, fileChapters, globalChapters);
    const costType = resolveFundEntryCostType(entry);

    let group = chapterGroups.get(chapter.code);
    if (!group) {
      group = {
        chapter: { ...chapter, name: cleanChapterLabel(chapter.name) || chapter.name },
        subtotal: 0,
        laborTotal: 0,
        materialsTotal: 0,
        rawEntries: [],
      };
      chapterGroups.set(chapter.code, group);
    }

    group.subtotal += signedAmount;
    if (costType === 'labor') {
      group.laborTotal += signedAmount;
    } else {
      group.materialsTotal += signedAmount;
    }
    group.rawEntries.push({ entry, signedAmount });
  }

  // Compute earliest expense timestamp per chapter for chronological ordering
  const groupsWithMeta = Array.from(chapterGroups.values()).map((g) => {
    const earliest = g.rawEntries
      .map((r) => `${r.entry.date || '9999-99-99'}|${r.entry.createdAt || ''}`)
      .sort()[0] || '9999-99-99|';
    return { ...g, firstExpenseAt: earliest };
  });

  // Primary ordering of computeChapterAnalytics: descending by subtotal (preserves rank 1..N contract)
  // while attaching chronologicalOrder (1..N by earliest recorded expense) for chronological UI & print views.
  const byChrono = [...groupsWithMeta].sort(
    (a, b) => a.firstExpenseAt.localeCompare(b.firstExpenseAt) || a.chapter.code.localeCompare(b.chapter.code, 'en')
  );
  const chronoOrderByCode = new Map<string, number>();
  byChrono.forEach((g, idx) => chronoOrderByCode.set(g.chapter.code, idx + 1));

  const groupsList = [...groupsWithMeta].sort(
    (a, b) => b.subtotal - a.subtotal || a.chapter.code.localeCompare(b.chapter.code, 'en')
  );

  const totalActiveChapters = groupsList.length;

  return groupsList.map((group, idx) => {
    let largestItem: ChapterAnalytics['largestItem'] = null;
    for (const item of group.rawEntries) {
      if (
        item.signedAmount > 0 &&
        (!largestItem || item.signedAmount > largestItem.amountMinor)
      ) {
        largestItem = {
          id: item.entry.id,
          description: item.entry.description,
          amountMinor: item.signedAmount,
          date: item.entry.date,
        };
      }
    }

    const sortedItems = [...group.rawEntries].sort((a, b) =>
      a.entry.date.localeCompare(b.entry.date)
    );

    const items: ChapterExpenseItemDetail[] = sortedItems.map((row) => ({
      entry: row.entry,
      signedAmount: row.signedAmount,
      percentOfChapter:
        group.subtotal > 0
          ? Math.round(((row.signedAmount / group.subtotal) * 100) * 10) / 10
          : 0,
    }));

    const percentOfSpent =
      totalNetSpent > 0
        ? Math.round(((group.subtotal / totalNetSpent) * 100) * 10) / 10
        : 0;

    return {
      code: group.chapter.code,
      name: group.chapter.name,
      isCustom: Boolean(group.chapter.isCustom),
      subtotal: group.subtotal,
      laborTotal: group.laborTotal,
      materialsTotal: group.materialsTotal,
      percentOfSpent,
      itemsCount: group.rawEntries.length,
      largestItem,
      rank: idx + 1,
      chronologicalOrder: chronoOrderByCode.get(group.chapter.code) || idx + 1,
      firstExpenseAt: group.firstExpenseAt.split('|')[0],
      totalActiveChapters,
      items,
    };
  });
}

/**
 * Computes chronological owner deposit curve (excluding reversals/reversed deposits).
 */
export function computeOwnerDepositsTimeline(entries: FundEntry[]): DepositTimelinePoint[] {
  const reversedIds = new Set<string>();
  for (const e of entries) {
    if (e.type === 'reversal' && e.reversalOfId) {
      reversedIds.add(e.reversalOfId);
    }
  }

  const validDeposits = entries
    .filter((e) => e.type === 'deposit' && !reversedIds.has(e.id) && !e.isVoidedPair)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));

  let cumulative = 0;
  return validDeposits.map((e, idx) => {
    cumulative += e.amountMinor || 0;
    return {
      index: idx + 1,
      id: e.id,
      date: e.date,
      description: e.description,
      voucherNo: e.voucherNo,
      amountMinor: e.amountMinor || 0,
      cumulativeMinor: cumulative,
    };
  });
}

/**
 * Aggregates global contractors/craftsmen across project fund entries and tasks.
 */
export function computeContractorsSummary(
  workers: Worker[],
  files: FileItem[],
  rawFundEntries: FundEntry[],
  tasks: Task[]
): ContractorProfileSummary[] {
  const fundEntries = resolveFundEntries(rawFundEntries);
  const reversedIds = new Set<string>();
  for (const e of fundEntries) {
    if (e.type === 'reversal' && e.reversalOfId) {
      reversedIds.add(e.reversalOfId);
    }
  }

  const validFileIds = new Set(files.map((f) => f.id));

  return workers.map((w) => {
    const projectIds = new Set<string>();
    let totalAgreedMinor = 0;
    let totalPaidMinor = 0;
    let laborPaidMinor = 0;
    let materialsPaidMinor = 0;

    for (const e of fundEntries) {
      if (e.workerId !== w.id || !validFileIds.has(e.fileId)) continue;
      if (e.type === 'reversal' || reversedIds.has(e.id) || e.isVoidedPair) continue;
      if (e.type !== 'expense' && e.type !== 'refund') continue;

      projectIds.add(e.fileId);
      const signed = e.type === 'refund' ? -(e.amountMinor || 0) : (e.amountMinor || 0);
      totalPaidMinor += signed;
      if (e.type === 'refund') {
        totalAgreedMinor += signed;
      } else if (!e.settlementOfEntryId) {
        const agreed =
          e.isCreditPurchase && typeof e.agreedTotalAmount === 'number' && e.agreedTotalAmount > 0
            ? e.agreedTotalAmount
            : e.amountMinor || 0;
        totalAgreedMinor += agreed;
      }
      if (resolveFundEntryCostType(e) === 'labor') {
        laborPaidMinor += signed;
      } else {
        materialsPaidMinor += signed;
      }
    }

    const totalRemainingDebtMinor = Math.max(0, totalAgreedMinor - totalPaidMinor);

    const contractorTasks = tasks.filter(
      (t) => t.contractorId === w.id && validFileIds.has(t.fileId)
    );
    let tasksCompleted = 0;
    for (const t of contractorTasks) {
      projectIds.add(t.fileId);
      if (t.status === 'done') tasksCompleted++;
    }
    const tasksTotal = contractorTasks.length;
    const completionPercent =
      tasksTotal > 0 ? Math.round((tasksCompleted / tasksTotal) * 100) : 0;

    return {
      id: w.id,
      name: w.name,
      partyType: w.partyType || 'craftsman',
      trade: w.trade,
      customSpecialty: w.customSpecialty,
      phone: w.phone,
      notes: w.notes,
      isActive: w.isActive,
      createdAt: w.createdAt,
      projectsCount: projectIds.size,
      totalAgreedMinor,
      totalPaidMinor,
      totalRemainingDebtMinor,
      laborPaidMinor,
      materialsPaidMinor,
      tasksTotal,
      tasksCompleted,
      completionPercent,
    };
  });
}

export function computeContractorDetail(
  worker: Worker,
  files: FileItem[],
  clients: Client[],
  rawFundEntries: FundEntry[],
  tasks: Task[]
): ContractorDetailResponse {
  const fundEntries = resolveFundEntries(rawFundEntries);
  const [summary] = computeContractorsSummary([worker], files, fundEntries, tasks);
  const reversedIds = new Set<string>();
  for (const e of fundEntries) {
    if (e.type === 'reversal' && e.reversalOfId) {
      reversedIds.add(e.reversalOfId);
    }
  }

  const clientMap = new Map(clients.map((c) => [c.id, c]));
  const projectIds = new Set<string>();
  for (const e of fundEntries) {
    if (e.workerId === worker.id) projectIds.add(e.fileId);
  }
  for (const t of tasks) {
    if (t.contractorId === worker.id) projectIds.add(t.fileId);
  }

  const projects: ContractorProjectBreakdown[] = [];
  for (const fileId of projectIds) {
    const file = files.find((f) => f.id === fileId);
    if (!file) continue;

    const pEntries = fundEntries.filter((e) => e.fileId === fileId && e.workerId === worker.id);
    const fileSummary = computeFundSummary(
      fundEntries.filter((e) => e.fileId === fileId),
      { file }
    );
    let subtotalAgreedMinor = 0;
    let subtotalPaidMinor = 0;
    let laborPaidMinor = 0;
    let materialsPaidMinor = 0;

    for (const e of pEntries) {
      if (e.type === 'reversal' || reversedIds.has(e.id) || e.isVoidedPair) continue;
      if (e.type !== 'expense' && e.type !== 'refund') continue;
      const signed = e.type === 'refund' ? -(e.amountMinor || 0) : (e.amountMinor || 0);
      subtotalPaidMinor += signed;
      if (e.type === 'refund') {
        subtotalAgreedMinor += signed;
      } else if (!e.settlementOfEntryId) {
        const agreed =
          e.isCreditPurchase && typeof e.agreedTotalAmount === 'number' && e.agreedTotalAmount > 0
            ? e.agreedTotalAmount
            : e.amountMinor || 0;
        subtotalAgreedMinor += agreed;
      }
      if (resolveFundEntryCostType(e) === 'labor') laborPaidMinor += signed;
      else materialsPaidMinor += signed;
    }

    const subtotalRemainingDebtMinor = Math.max(0, subtotalAgreedMinor - subtotalPaidMinor);
    const pTasks = tasks.filter((t) => t.fileId === fileId && t.contractorId === worker.id);
    const tasksCompleted = pTasks.filter((t) => t.status === 'done').length;
    const tasksTotal = pTasks.length;

    projects.push({
      fileId: file.id,
      fileCode: file.code,
      fileTitle: file.title,
      fileStatus: file.status,
      clientName: clientMap.get(file.clientId)?.name,
      subtotalAgreedMinor,
      subtotalPaidMinor,
      subtotalRemainingDebtMinor,
      laborPaidMinor,
      materialsPaidMinor,
      entries: pEntries,
      entryDebtStatus: fileSummary.entryDebtStatus,
      tasks: pTasks,
      tasksCompleted,
      tasksTotal,
      completionPercent: tasksTotal > 0 ? Math.round((tasksCompleted / tasksTotal) * 100) : 0,
    });
  }

  projects.sort((a, b) => b.subtotalPaidMinor - a.subtotalPaidMinor);

  return {
    contractor: summary,
    projects,
  };
}

/**
 * Builds sanitized public/client Workshop Visual Storytelling snapshot.
 * Strips internal audit logs, private notes, and worker PII.
 */
export function buildWorkshopStorySnapshot(
  file: FileItem,
  entries: FundEntry[],
  tasks: Task[],
  globalChapters?: WorkshopChapterDef[],
  monthCountingMethod?: MonthCountingMethod
): WorkshopStorySnapshot {
  const summary = computeFundSummary(entries, { file, monthCountingMethod });
  const chapters = computeChapterAnalytics(entries, file.fundChapters, globalChapters);
  const deposits = computeOwnerDepositsTimeline(entries);
  const projectProgress = computeProjectProgress(file, tasks);

  const consumedPercent =
    summary.executionFund > 0
      ? Math.round(((summary.constructionExpenses / summary.executionFund) * 100) * 10) / 10
      : 0;

  const feeRate = summary.supervisionRatePercent;

  const completedTasks = tasks.filter((t) => t.status === 'done').length;
  const totalTasks = tasks.length;

  return {
    summary: {
      totalReceived: summary.totalReceived,
      totalFees: summary.totalFees,
      executionFund: summary.executionFund,
      totalSpent: summary.totalSpent,
      remaining: summary.remaining,
      totalDeposits: summary.totalDeposits,
      grossDeposits: summary.grossDeposits,
      ownerRefunds: summary.ownerRefunds,
      constructionExpenses: summary.constructionExpenses,
      supervisionRatePercent: summary.supervisionRatePercent,
      accruedOfficeFee: summary.accruedOfficeFee,
      withdrawnOfficeFee: summary.withdrawnOfficeFee,
      deferredOfficeFee: summary.deferredOfficeFee,
      actualCashInFund: summary.actualCashInFund,
      netAvailableForConstruction: summary.netAvailableForConstruction,
      status: summary.status,
      consumedPercent,
      feePercentLabel:
        summary.feeMethod === 'monthly' ? 'شهرياً' : feeRate !== undefined ? `${feeRate}%` : undefined,
      feeBasis: summary.feeMethod === 'monthly' ? undefined : summary.feeBasis,
    },
    deposits,
    chapters: chapters.map((ch) => ({
      code: ch.code,
      name: ch.name,
      subtotal: ch.subtotal,
      laborTotal: ch.laborTotal,
      materialsTotal: ch.materialsTotal,
      percentOfSpent: ch.percentOfSpent,
      itemsCount: ch.itemsCount,
      rank: ch.rank,
      totalActiveChapters: ch.totalActiveChapters,
    })),
    tasksProgress: {
      total: totalTasks,
      completed: completedTasks,
      percent: totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0,
    },
    projectProgress: {
      percent: projectProgress.percent,
      mode: projectProgress.mode,
      stageLabel: projectProgress.stageLabel,
    },
    fieldProgressPercent: file.fieldProgressPercent ?? 0,
    fieldProgressNote: file.fieldProgressNote,
    showDepositAllocation: Boolean(file.showDepositAllocation),
  };
}
