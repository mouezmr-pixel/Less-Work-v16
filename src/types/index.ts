import type { SettlementStatus } from '../utils/money.ts';

export type CurrencyDisplayUnit = 'dzd' | 'centime';

export type UserRole = 'manager' | 'architect' | 'workshop_lead' | 'finance' | 'viewer' | 'client';

export interface User {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
  clientId?: string;
  phone?: string;
  passwordHash?: string;
  isDisabled?: boolean;
  lastLoginAt?: string;
  resetTokenHash?: string;
  resetTokenExpiresAt?: string;
  monthlyCostDzd?: number;
  standardMonthlyHours?: number;
  targetWeeklyTasks?: number;
  /** Names this account signed records with before being renamed. */
  formerNames?: string[];
  createdAt: string;
}

export interface Invitation {
  id: string;
  tokenHash: string;
  role: UserRole;
  clientId?: string;
  clientName?: string;
  note?: string;
  expiresAt: string;
  createdBy: string;
  createdAt: string;
  isUsed: boolean;
  usedAt?: string;
  isRevoked: boolean;
}

export interface AccessRequest {
  id: string;
  fullName: string;
  phone: string;
  requestedRole: 'architect' | 'workshop_lead' | 'finance' | 'viewer';
  note?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: string;
  reviewedBy?: string;
  reviewedAt?: string;
  assignedRole?: UserRole;
}

export type ClientStatus = 'lead' | 'client';

export interface ClientPortalStatus {
  state: 'none' | 'active' | 'revoked' | 'expired';
  hasToken: boolean;
  isRevoked: boolean;
  isExpired: boolean;
  expiresAt?: string;
  allowPortalLink: boolean;
}

export type AcquisitionChannel =
  | 'social_media'
  | 'referral'
  | 'website'
  | 'walk_in'
  | 'repeat'
  | 'other';

export interface Client {
  id: string;
  name: string;
  phone: string;
  email?: string;
  address?: string;
  notes?: string;
  acquisitionChannel?: AcquisitionChannel;
  acquisitionPlatform?: string;
  referrerTag?: string;
  marketingTags?: string[];
  status: ClientStatus;
  tokenHash?: string;
  tokenExpiresAt?: string;
  tokenRevoked?: boolean;
  allowPortalLink?: boolean;
  portalStatus?: ClientPortalStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Property {
  id: string;
  clientId: string;
  address: string;
  wilaya: string;
  commune?: string;
  area_m2: number;
  notes?: string;
  createdAt: string;
}

export type FileKind = 'office' | 'workshop';

export type OfficeServiceType =
  | 'design'
  | 'building_permit'
  | 'demolition_permit'
  | 'study'
  | 'follow_up'
  | 'intervention_on_existing';

export type WorkshopServiceType =
  | 'carpentry'
  | 'metal_structure'
  | 'interior_finishing'
  | 'renovation_workshop'
  | 'custom_furniture';

export type FileStatus =
  | 'new'
  | 'preparing'
  | 'in_progress'
  | 'waiting_client'
  | 'waiting_authority'
  | 'blocked'
  | 'quality_review'
  | 'delivered'
  | 'closed'
  | 'disputed';

export interface DisputeRecord {
  disputedAt: string;
  disputedBy: string;
  reason: string;
  previousStatus?: FileStatus;
  officeClaimAmountSnapshot: number;
  workshopCashBalanceSnapshot?: number;
  workshopDeferredFeeSnapshot?: number;
  unpublishedDocsCount: number;
  resolvedAt?: string;
  resolutionNote?: string;
}

export type PricingMode = 'per_m2' | 'fixed' | 'percentage' | 'monthly';

export type DiscountType = 'none' | 'amount' | 'percent';

export type SettlementKind = 'bad_debt' | 'commercial_waiver';

export type QuoteStatus = 'draft' | 'accepted' | 'rejected';

export type CloseReason =
  | 'completed'
  | 'quote_rejected'
  | 'client_no_response'
  | 'project_stopped'
  | 'duplicate_or_error'
  | 'other';

export type PermitStatus =
  | 'not_submitted'
  | 'pending'
  | 'approved'
  | 'approved_with_conditions'
  | 'rejected';

export type LegacyPermitStatus =
  | 'not_deposited'
  | 'deposited'
  | 'waiting_authority'
  | 'completed'
  | 'submitted'
  | 'under_review';

export interface PermitTracking {
  depositDate?: string;
  receiptNo?: string;
  authorityRemarks?: string;
  expectedDate?: string;
  completionDate?: string;
  status: PermitStatus | LegacyPermitStatus;
}

export interface ArchitecturalBrief {
  floorsConfig?: string;
  hasBasement?: boolean;
  hasRoofTerrace?: boolean;
  stairsType?: 'internal' | 'external' | 'both' | 'none';
  facadesCount?: 1 | 2 | 3 | 4;
  roomsCount?: number;
  spaces?: string[];
  notes?: string;
}

export interface QualityChecklistItem {
  id: string;
  label: string;
  isCompleted: boolean;
  completedAt?: string;
  completedBy?: string;
  notes?: string;
}

export type ServicePricingMethod = 'per_m2' | 'fixed' | 'percentage' | 'monthly';
export type PercentageBasis = 'actual_expenses' | 'contract_value' | 'owner_funds_received';
export type MonthCountingMethod = 'started_month' | 'full_months_only';

export interface ServiceTaskTemplateItem {
  title: string;
  weight?: number;
  weightPercent?: number;
  estimatedHours?: number;
}

export interface Service {
  id: string;
  name: string;
  kind: 'office' | 'workshop';
  pricingMethod: ServicePricingMethod;
  suggestedValue: number;
  monthlyAmount?: number;
  percentageBasis?: PercentageBasis;
  estimatedCostPerM2?: number; // Workshop only, optional
  description?: string;
  defaultTasks?: string[];
  defaultTaskMeta?: ServiceTaskTemplateItem[];
  defaultQualityChecklist?: string[];
  active: boolean;
  archivedAt?: string;
  sortOrder: number;
}

export interface ServiceSnapshot {
  serviceId?: string;
  serviceName: string;
  kind?: 'office' | 'workshop';
  pricingMethod: ServicePricingMethod;
  value: number;
  percentageBasis?: PercentageBasis;
  monthlyAmount?: number;
  estimatedCostPerM2?: number;
  expectedDurationMonths?: number;
  startDate?: string;
  endDate?: string;
}

export interface EstimatedBudgetSnapshot {
  mode: 'manual' | 'per_m2';
  builtArea?: number;
  estimatedCostPerM2?: number;
  manualAmount?: number;
  expectedDurationMonths?: number;
  result: number;
  createdAt?: string;
}

export interface WorkshopEstimateConfig {
  estimatedBudget?: EstimatedBudgetSnapshot;
  estimatedConstructionCost?: number;
  supervisionFeePercent?: number;
  feeBasis?: PercentageBasis;
  updatedAt?: string;
  updatedBy?: string;
}

export type OfficeDirectCostCategory =
  | 'subcontract_bet'
  | 'topography'
  | 'printing'
  | 'travel'
  | 'other';

export interface OfficeDirectCost {
  id: string;
  fileId: string;
  date: string;
  category: OfficeDirectCostCategory;
  title: string;
  amount: number;
  note?: string;
  createdBy?: string;
  createdAt: string;
  voidedAt?: string;
  voidedBy?: string;
  /** The day the cancellation counts in the accounts. Missing on costs voided before that rule (see OfficeOperatingExpense). */
  voidAccountingDate?: string;
}

export interface FileItem {
  id: string;
  code: string; // e.g. ARCH-2026-001 or WRK-2026-001
  clientId: string;
  propertyId: string;
  title: string;
  kind: FileKind;
  serviceType: OfficeServiceType | WorkshopServiceType | string;
  study_source: 'our_office' | 'external';
  originOfficeFileId?: string; // Optional link for workshop files
  pricingMode: PricingMode;
  area_m2: number;
  landAreaM2?: number;
  coveredAreaM2?: number;
  architecturalBrief?: ArchitecturalBrief;
  price_per_m2?: number;
  fee_total: number | null; // Integer minor units (DZD), null for workshop percentage/monthly
  fee_ht?: number | null; // Base fee before tax (HT) — equals netAmountHt when discount applies
  grossAmountHt?: number | null;
  discountType?: DiscountType;
  discountValue?: number;
  discountAmountHt?: number;
  discountReason?: string;
  taxEnabled?: boolean;
  taxRate?: number;
  taxLabel?: string;
  tax_amount?: number;
  contractValue?: number;
  estimatedBudget?: EstimatedBudgetSnapshot;
  workshopEstimate?: WorkshopEstimateConfig;
  quoteStatus: QuoteStatus;
  quoteAcceptedAt?: string;
  status: FileStatus;
  closedAt?: string;
  closedBy?: string;
  closeReason?: CloseReason;
  closeNote?: string;
  disputeRecord?: DisputeRecord;
  cancelledAt?: string;
  cancelledBy?: string;
  progressMode?: 'auto' | 'manual';
  manualProgressPercent?: number;
  progressStageLabel?: string;
  fieldProgressPercent?: number;
  fieldProgressNote?: string;
  paymentDueDate?: string | null;
  paymentDueNote?: string;
  lastPaymentReminderAt?: string | null;
  waitingClientReason?: string;
  blockedReason?: string;
  permitTracking: PermitTracking;
  qualityChecklist: QualityChecklistItem[];
  ownerId?: string;
  ownerName?: string;
  nextStep?: string;
  dueDate?: string;
  officeAccountEnabled?: boolean;
  fundEnabled?: boolean;
  projectFundEnabled?: boolean;
  fundChapters?: FundChapter[];
  portalShowWorkshopReport?: boolean;
  showDepositAllocation?: boolean;
  serviceSnapshot?: ServiceSnapshot;
  originalServiceSnapshot?: ServiceSnapshot;
  startDate?: string;
  endDate?: string;
  workshopFollowUp?: {
    method?: 'percentage' | 'monthly';
    rate?: number;
    basis?: PercentageBasis;
    basisLabel?: string;
    monthsCount?: number;
    monthlyAmount?: number;
    displayString: string;
    followUpFee: number;
    actualExpenses: number;
    contractValue: number;
    ownerFundsReceived: number;
    showBudgetExceededAlert: boolean;
    budgetLimit?: number;
    fieldProgressPercent?: number;
    fieldProgressNote?: string;
  };
  budgetLimit?: number;
  officeDirectCosts?: OfficeDirectCost[];
  createdAt: string;
  updatedAt: string;
  // Phase 2 readiness fields (kept empty/ready without breaking phase 1)
  phase2Meta?: {
    contractorIds?: string[];
    workItemsCount?: number;
    situationsCount?: number;
  };
}

export type ProjectFile = FileItem;

export interface Addendum {
  id: string;
  fileId: string;
  date: string;
  type?: 'fee_change' | 'method_change' | 'budget_change';
  previousArea: number;
  newArea: number;
  previousPricePerM2: number;
  newPricePerM2: number;
  previousFeeTotal: number;
  newFeeTotal: number;
  previousServiceSnapshot?: ServiceSnapshot;
  newServiceSnapshot?: ServiceSnapshot;
  previousContractValue?: number;
  newContractValue?: number;
  previousEstimatedBudget?: EstimatedBudgetSnapshot;
  newEstimatedBudget?: EstimatedBudgetSnapshot;
  newFixedFee?: number;
  newStartDate?: string;
  newEndDate?: string;
  reason: string;
  requestedBy: string;
  approvedBy?: string;
  status: 'pending' | 'approved' | 'rejected';
}

export interface Task {
  id: string;
  fileId: string;
  scope?: 'study' | 'workshop_craftsman';
  title: string;
  ownerId?: string;
  ownerName?: string;
  contractorId?: string | null;
  chapterCode?: string | null;
  dueDate?: string;
  nextStep?: string;
  status: 'todo' | 'in_progress' | 'blocked' | 'done';
  isBlocked?: boolean;
  blockedReason?: string;
  isWaitingClient?: boolean;
  isWaitingAuthority?: boolean;
  publishedToClient: boolean;
  clientAction?: 'pending' | 'approved' | 'commented';
  clientComment?: string;
  clientActionAt?: string;
  /** Append-only history of client approvals/comments (last 50): approvals are never silently overwritten. */
  clientActionHistory?: Array<{ action: 'approved' | 'commented'; comment?: string; at: string }>;
  weight?: number;
  weightPercent?: number;
  estimatedHours?: number;
  actualHours?: number;
  completedAt?: string | null;
  completedByUserId?: string | null;
  createdAt: string;
}

export type FileTask = Task;

export interface DocumentRecord {
  id: string;
  fileId: string;
  scope?: 'study' | 'workshop_craftsman';
  title: string;
  docType: 'plans' | 'permit_doc' | 'contract' | 'situation' | 'photo' | 'receipt' | 'other';
  fileName: string;
  fileSize?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  hasFileContent?: boolean;
  fileDataUrl?: string; // LEGACY: inline base64 data URL (migrated to the blob store at startup)
  storageKey?: string; // key of the file in the blob store
  situationSnapshot?: {
    method: 'percentage' | 'monthly';
    displayString: string;
    followUpFee: number;
    rate?: number;
    percentageBasis?: PercentageBasis;
    percentageBasisLabel?: string;
    monthsCount?: number;
    monthlyAmount?: number;
    calculationDate?: string;
  };
  isPublishedToClient: boolean;
  isDeliveredFile: boolean;
  uploadedBy: string;
  createdAt: string;
}

export interface AuditLogRecord {
  id: string;
  entityType: 'file' | 'client' | 'property' | 'transaction' | 'addendum' | 'user' | 'service' | 'treasury';
  entityId: string;
  action: string;
  performedBy: string;
  details: string;
  timestamp: string;
}

export interface Settings {
  officeName: string;
  /** Optional French display name, shown instead of officeName when the interface is in French. */
  officeNameFr?: string;
  officeTitleArabic: string;
  managerName?: string;
  address: string;
  wilaya: string;
  phone: string;
  email: string;
  bankAccountRIB: string;
  fiscalIds?: {
    rc?: string;
    nif?: string;
    nis?: string;
    ai?: string;
  };
  quoteFooterNotes?: string;
  defaultTaxEnabled?: boolean;
  defaultTaxRate?: number;
  taxLabel?: string;
  fileSequenceCounters?: Record<string, number>;
  allowAccountRequests?: boolean;
  monthCountingMethod?: MonthCountingMethod;
  defaultWorkshopChapters?: WorkshopChapterDef[];
  suggestedPrices: {
    design: number;
    building_permit: number;
    demolition_permit: number;
    study: number;
    follow_up: number;
    intervention_on_existing: number;
    carpentry: number;
    metal_structure: number;
    interior_finishing: number;
    renovation_workshop: number;
    custom_furniture: number;
  };
}

export interface ClientOverviewProperty {
  property: Property;
  files: {
    id: string;
    code: string;
    title: string;
    kind: FileKind;
    serviceType?: OfficeServiceType;
    status: FileStatus;
    currentStep: number;
    nextStep?: string;
    totalTasks: number;
    completedTasks: number;
    pendingClientActions: number;
  }[];
}

export interface ClientFileDetailData {
  file: {
    id: string;
    code: string;
    title: string;
    kind: FileKind;
    serviceType?: OfficeServiceType;
    status: FileStatus;
    currentStep: number;
    projectProgress?: {
      percent: number;
      mode: 'auto' | 'manual';
      stageLabel: string;
    };
    permitTracking: PermitTracking;
    property?: Property;
    area_m2?: number;
    landAreaM2?: number;
    coveredAreaM2?: number;
    architecturalBrief?: ArchitecturalBrief;
    nextStep?: string;
    serviceSnapshot?: ServiceSnapshot;
    contractValue?: number;
    estimatedBudget?: EstimatedBudgetSnapshot;
  };
  requiredTasks: {
    id: string;
    title: string;
    dueDate?: string;
    status: string;
    clientAction: 'pending' | 'approved' | 'commented';
    clientComment?: string;
  }[];
  publishedDocuments: {
    id: string;
    title: string;
    docType: string;
    fileName: string;
    fileSize?: string;
    fileSizeBytes?: number;
    mimeType?: string;
    hasFileContent?: boolean;
    fileDataUrl?: string;
    isDeliveredFile: boolean;
    createdAt: string;
  }[];
  workshopStory?: WorkshopStorySnapshot;
  financial: {
    agreedFee: number;
    paid: number;
    remaining: number;
    refundDue: number;
    settlementStatus: SettlementStatus;
    paymentDueDate?: string;
    paymentDueStatus?: string;
    paymentDueLabel?: string;
    daysUntilDue?: number;
    payments: {
      id: string;
      type?: 'payment' | 'refund';
      amountMinor: number;
      date: string;
      notes?: string;
    }[];
  };
  situations?: {
    id: string;
    number: number;
    date: string;
    amountMinor: number;
    notes?: string;
    contractorName?: string;
  }[];
}

export type WorkerTrade =
  | 'mason'
  | 'plasterer'
  | 'electrician'
  | 'plumber'
  | 'painter'
  | 'carpenter'
  | 'other'
  | 'store_heavy_materials'
  | 'store_steel'
  | 'store_hardware'
  | 'store_ceramics'
  | 'store_plumbing'
  | 'store_electrical'
  | 'store_paint_decor'
  | 'store_wood_alu_pvc'
  | 'store_equipment_rental'
  | 'store_other';

export interface Worker {
  id: string;
  name: string;
  partyType?: 'craftsman' | 'store';
  trade: WorkerTrade;
  customSpecialty?: string;
  phone?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
}

export type FundEntryType = 'deposit' | 'expense' | 'refund' | 'office_withdrawal' | 'owner_refund' | 'reversal';
export type FundCategory = 'works' | 'materials' | 'labor' | 'other';
export type FundCostType = 'labor' | 'materials';

export interface FundChapter {
  code: string;
  name: string;
  isCustom?: boolean;
}

export interface WorkshopChapterDef {
  code: string;
  name: string;
  active: boolean;
  sortOrder: number;
  isCustom?: boolean;
}

export interface FundEntry {
  id: string;
  idempotencyKey?: string; // client-generated key; a retry with the same key never creates a second entry
  fileId: string;
  clientId: string;
  type: FundEntryType;
  category?: FundCategory;
  chapterCode?: string;
  costType?: FundCostType;
  unit?: string;
  quantity?: number;
  unitPrice?: number;
  amountMinor: number;
  date: string;
  description: string;
  voucherNo?: string;
  paymentMethod?: string;
  remittedBy?: string;
  workerId?: string;
  isCreditPurchase?: boolean;
  agreedTotalAmount?: number;
  settlementOfEntryId?: string;
  feePercent?: number;
  feeMinor?: number;
  executionMinor?: number;
  receiptPhotoUrl?: string; // inline LEGACY data URL, or a short-lived signed URL when served by the API
  receiptPhotoKey?: string; // key of the receipt image in the blob store
  receiptPhotoMime?: string;

  exceedsFund?: boolean;
  createdBy: string;
  createdAt: string;
  reversalOfId?: string;
  reversalReason?: string;
  isVoidedPair?: boolean;
  correctedToEntryId?: string;
  correctedFromEntryId?: string;
  /** The day a reversal or a corrected entry counts in the accounts (same rule as TransactionRecord.accountingDate). */
  accountingDate?: string;
}

export interface ChapterExpenseItemDetail {
  entry: FundEntry;
  signedAmount: number;
  percentOfChapter: number;
}

export interface ChapterAnalytics {
  code: string;
  name: string;
  isCustom: boolean;
  subtotal: number;
  laborTotal: number;
  materialsTotal: number;
  percentOfSpent: number;
  itemsCount: number;
  largestItem: {
    id: string;
    description: string;
    amountMinor: number;
    date: string;
  } | null;
  rank: number;
  chronologicalOrder?: number;
  firstExpenseAt?: string;
  totalActiveChapters: number;
  items: ChapterExpenseItemDetail[];
}

export interface DepositTimelinePoint {
  index: number;
  id: string;
  date: string;
  description: string;
  voucherNo?: string;
  amountMinor: number;
  cumulativeMinor: number;
}

export interface ContractorProfileSummary {
  id: string;
  name: string;
  partyType?: 'craftsman' | 'store';
  trade: WorkerTrade;
  customSpecialty?: string;
  phone?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  projectsCount: number;
  totalAgreedMinor?: number;
  totalPaidMinor: number;
  totalRemainingDebtMinor?: number;
  laborPaidMinor: number;
  materialsPaidMinor: number;
  tasksTotal: number;
  tasksCompleted: number;
  completionPercent: number;
}

export interface ContractorProjectBreakdown {
  fileId: string;
  fileCode: string;
  fileTitle: string;
  fileStatus: FileStatus;
  clientName?: string;
  subtotalAgreedMinor?: number;
  subtotalPaidMinor: number;
  subtotalRemainingDebtMinor?: number;
  laborPaidMinor: number;
  materialsPaidMinor: number;
  entries: FundEntry[];
  entryDebtStatus?: Record<
    string,
    { agreedTotalAmount: number; paidOnCommitment: number; remainingOnCommitment: number }
  >;
  tasks: Task[];
  tasksCompleted: number;
  tasksTotal: number;
  completionPercent: number;
}

export interface ContractorDetailResponse {
  contractor: ContractorProfileSummary;
  projects: ContractorProjectBreakdown[];
}

export interface WorkshopStorySnapshot {
  summary: {
    totalReceived: number;
    totalFees: number;
    executionFund: number;
    totalSpent: number;
    remaining: number;
    totalDeposits?: number;
    grossDeposits?: number;
    ownerRefunds?: number;
    constructionExpenses?: number;
    supervisionRatePercent?: number;
    accruedOfficeFee?: number;
    withdrawnOfficeFee?: number;
    deferredOfficeFee?: number;
    actualCashInFund?: number;
    netAvailableForConstruction?: number;
    status: 'ok' | 'low' | 'over';
    consumedPercent: number;
    feeBasis?: PercentageBasis;
    feePercentLabel?: string;
  };
  showDepositAllocation?: boolean;
  deposits: DepositTimelinePoint[];
  chapters: {
    code: string;
    name: string;
    subtotal: number;
    laborTotal: number;
    materialsTotal: number;
    percentOfSpent: number;
    itemsCount: number;
    rank: number;
    totalActiveChapters: number;
  }[];
  tasksProgress: {
    total: number;
    completed: number;
    percent: number;
  };
  projectProgress?: {
    percent: number;
    mode: 'auto' | 'manual';
    stageLabel: string;
  };
  fieldProgressPercent?: number;
  fieldProgressNote?: string;
}

export interface FundSummary {
  totalDeposits: number;
  grossDeposits: number;
  ownerRefunds: number;
  constructionExpenses: number;
  supervisionRatePercent: number;
  feeMethod?: 'percentage' | 'monthly';
  feeBasis?: PercentageBasis;
  accruedOfficeFee: number;
  withdrawnOfficeFee: number;
  deferredOfficeFee: number;
  actualCashInFund: number;
  netAvailableForConstruction: number;
  totalReceived: number;
  totalFees: number;
  executionFund: number;
  totalSpent: number;
  remaining: number;
  bySection: {
    works: number;
    materials: number;
    labor: number;
    other: number;
  };
  byWorker: Record<string, number>;
  totalRemainingPayables?: number;
  entryDebtStatus?: Record<
    string,
    {
      agreedTotalAmount: number;
      paidOnCommitment: number;
      remainingOnCommitment: number;
    }
  >;
  workerTotals?: Record<
    string,
    {
      agreed: number;
      paid: number;
      remaining: number;
    }
  >;
  status: 'ok' | 'low' | 'over';
}

export type OfficeOperatingExpenseCategory =
  | 'rent'
  | 'salaries'
  | 'utilities'
  | 'supplies_printing'
  | 'software_equipment'
  | 'taxes_social'
  | 'transport_site'
  | 'other';

export type OfficePaymentMethod = 'cash' | 'bank_transfer' | 'cheque' | 'ccp_baridimob';

export interface OfficeOperatingExpense {
  id: string;
  date: string; // YYYY-MM-DD
  category: OfficeOperatingExpenseCategory;
  amount: number; // Positive integer DZD
  paymentMethod?: OfficePaymentMethod;
  beneficiary?: string;
  note: string;
  createdBy: string;
  createdAt: string;
  updatedBy?: string;
  updatedAt?: string;
  voidedAt?: string;
  voidedBy?: string;
  voidReason?: string;
  /**
   * The day the cancellation counts in the accounts: the expense keeps counting on its own date and is deducted on
   * this one. Missing on expenses voided before that rule, which count nowhere, as they always did.
   */
  voidAccountingDate?: string;
  /** On an expense that corrects another: the day it counts. `date` stays the day the money was spent. */
  accountingDate?: string;
  correctedFromId?: string;
  correctedToId?: string;
}

/** Why a line is in a period: it happened then, or an earlier entry was cancelled or corrected then. */
export interface AccountingLineInfo {
  kind: 'entry' | 'cancellation' | 'correction';
  /** The entry this line cancels or corrects. After several corrections: the first one, whose period is concerned. */
  originalId?: string;
  originalDate?: string;
  originalReceiptNo?: string;
  /** When the money of a corrected entry really moved, if not on the line's date. */
  movementDate?: string;
  reason?: string;
  /** The latest issued settlement that covers this line. */
  settlementNumber?: string;
}

export type TreasuryExpenseLine = OfficeOperatingExpense & AccountingLineInfo;
export type TreasuryDirectCostLine = OfficeDirectCost & AccountingLineInfo & { fileCode: string; fileTitle: string };

export interface TreasuryIncomeItem extends AccountingLineInfo {
  id: string;
  /** The day it counts in the accounts. */
  date: string;
  source: 'study_payment' | 'study_refund' | 'workshop_withdrawal';
  fileId: string;
  fileCode: string;
  fileTitle: string;
  clientName: string;
  grossAmount: number;
  netHtAmount: number;
  tvaAmount: number;
  taxEnabled: boolean;
  taxRate: number;
  /** Receipt of the payment or refund; on a cancellation, of the entry it cancels. */
  receiptNo?: string;
  referenceNo?: string;
  note?: string;
}

export interface TreasuryReceivableItem {
  fileId: string;
  fileCode: string;
  fileTitle: string;
  clientId: string;
  clientName: string;
  status: FileStatus;
  remainingBalance: number;
  paymentDueDate?: string | null;
}

export interface TreasuryDeferredWorkshopItem {
  fileId: string;
  fileCode: string;
  fileTitle: string;
  clientId: string;
  clientName: string;
  deferredOfficeFee: number;
  actualCashInFund: number;
  coveredByCash: number;
}

export interface TreasuryFrozenDisputeItem {
  fileId: string;
  fileCode: string;
  fileTitle: string;
  clientId: string;
  clientName: string;
  claimAmount: number;
  workshopCashBalance?: number;
  workshopDeferredFee?: number;
  disputedAt?: string;
  reason?: string;
}

/** A client whose money the office has to give back. */
export interface TreasuryClientRefundItem {
  fileId: string;
  fileCode: string;
  fileTitle: string;
  clientId: string;
  clientName: string;
  status: FileStatus;
  agreedFee: number;
  totalPaid: number;
  refundDue: number;
}

export interface TreasuryTvaFileSummary {
  fileId: string;
  fileCode: string;
  fileTitle: string;
  clientName: string;
  taxRate: number;
  taxLabel: string;
  contractHt: number;
  contractTva: number;
  contractTtc: number;
  collectedTtcInPeriod: number;
  collectedTvaInPeriod: number;
}

export interface TreasuryOverview {
  period: {
    from: string | null;
    to: string | null;
  };
  inflows: {
    collectedStudyGross: number;
    collectedStudyNetHt: number;
    collectedTvaPortion: number;
    withdrawnWorkshopFees: number;
    totalCollectedCash: number;
    totalCollectedNetHt: number;
    items: TreasuryIncomeItem[];
  };
  outflows: {
    generalOperatingExpenses: number;
    directProjectOfficeCosts: number;
    totalOfficeExpenses: number;
    byCategory: Record<OfficeOperatingExpenseCategory, number>;
    operatingExpenses: TreasuryExpenseLine[];
    directCosts: TreasuryDirectCostLine[];
  };
  result: {
    netCashInBox: number;
    netOperatingMarginHt: number;
  };
  claims: {
    activeStudyReceivables: number;
    activeStudyCount: number;
    activeStudyFiles: TreasuryReceivableItem[];
    /** Quotes the client has not accepted yet: for information, not included in any total above or below. */
    pendingQuotesTotal: number;
    pendingQuoteFiles: TreasuryReceivableItem[];
    deferredWorkshopFees: number;
    deferredWorkshopCoveredByCash: number;
    deferredWorkshopCount: number;
    deferredWorkshopFiles: TreasuryDeferredWorkshopItem[];
    totalCollectibleClaims: number;
    frozenDisputeClaims: number;
    frozenDisputeCount: number;
    frozenDisputeFiles: TreasuryFrozenDisputeItem[];
    historicalBadDebtTotal: number;
    /** What the office owes its clients. Never deducted from the claims above. */
    clientRefundsDue: number;
    clientRefundFiles: TreasuryClientRefundItem[];
  };
  tvaSummary: {
    totalContractHt: number;
    totalContractTva: number;
    totalContractTtc: number;
    totalCollectedTtcInPeriod: number;
    totalCollectedTvaInPeriod: number;
    /**
     * Part of the period's collections that cancels or corrects entries of earlier periods. Already inside the totals:
     * shown so that it is not declared twice when those earlier periods get a corrective declaration.
     */
    priorPeriods: { ttc: number; tva: number; count: number; settledCount: number };
    files: TreasuryTvaFileSummary[];
  };
}

/** The figures of a period that later cancellations and corrections can concern. */
export interface PeriodFigures {
  ttc: number;
  ht: number;
  tva: number;
  withdrawals: number;
  expenses: number;
  netCash: number;
}

export interface PeriodCorrectionLine {
  id: string;
  kind: 'cancellation' | 'correction';
  source: TreasuryIncomeItem['source'] | 'office_expense' | 'direct_cost';
  /** The day it was recorded and counted. */
  date: string;
  originalId: string;
  originalDate: string;
  originalReceiptNo?: string;
  receiptNo?: string;
  fileId?: string;
  fileCode?: string;
  label: string;
  amount: number;
  ht: number;
  tva: number;
  reason?: string;
  settlementNumber?: string;
}

/** A cancellation made under the old rule: it took the entry out of its own period, so the figures already changed. */
export interface PeriodLegacyChange {
  originalId: string;
  originalDate: string;
  date: string;
  source: PeriodCorrectionLine['source'];
  fileCode?: string;
  label: string;
  /** What the period lost. After an old correction the corrected entry counts there instead. */
  amount: number;
}

/** What a finished period stated, what was cancelled or corrected later, and what it would state with that. */
export interface PeriodSettlementDraft {
  from: string;
  to: string;
  reported: PeriodFigures;
  effect: PeriodFigures;
  adjusted: PeriodFigures;
  lines: PeriodCorrectionLine[];
  legacyChanges: PeriodLegacyChange[];
}

/** An issued settlement: a numbered, dated and frozen statement. It moves no money and changes no total. */
export interface PeriodSettlement extends PeriodSettlementDraft {
  id: string;
  number: string;
  issuedAt: string;
  issuedBy: string;
  note?: string;
  /** Number of the previous settlement of the same period. */
  replaces?: string;
}



