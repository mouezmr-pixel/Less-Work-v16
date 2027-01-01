// MCP tool catalog. Each tool is one REST route of the app; the route itself enforces roles, validation and audit.
// Field syntax: "name[!]:type" where ! = required and type is s | n | b | o (object) | a (array) | x|y|z (enum).
// Deliberately NOT exposed: passwords, invite/portal/reset links (they are secrets), backup restore,
// database reset, and file uploads (binary).

export type Group = 'read' | 'write' | 'delete' | 'payments' | 'users' | 'settings';
export interface Tool {
  name: string;
  group: Group;
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  description: string;
  props: Record<string, Record<string, unknown>>;
  required: string[];
  /** Fixed body values added by the server. */
  fixed?: Record<string, unknown>;
}

const TYPES: Record<string, string> = { s: 'string', n: 'number', b: 'boolean', o: 'object', a: 'array' };

function tool(group: Group, name: string, route: string, description: string, fields = '', fixed?: Record<string, unknown>): Tool {
  const [method, path] = route.split(' ') as [Tool['method'], string];
  const props: Tool['props'] = {};
  const required: string[] = [];
  const params = [...path.matchAll(/:(\w+)/g)].map((m) => `${m[1]}!:s`);
  for (const field of [...params, ...fields.split(' ').filter(Boolean)]) {
    const at = field.indexOf(':');
    const key = field.slice(0, at).replace('!', '');
    const type = field.slice(at + 1);
    props[key] = TYPES[type] ? { type: TYPES[type] } : { type: 'string', enum: type.split('|') };
    if (field[at - 1] === '!') required.push(key);
  }
  return { group, name, method, path: `/api${path}`, description, props, required, fixed };
}

const FILE_STATUS = 'new|preparing|in_progress|waiting_client|waiting_authority|blocked|quality_review|delivered|closed';
const PAY_METHOD = 'cash|bank_transfer|cheque|ccp_baridimob';
const EXPENSE_CAT = 'rent|salaries|utilities|supplies_printing|software_equipment|taxes_social|transport_site|other';
const TRADE =
  'mason|plasterer|electrician|plumber|painter|carpenter|other|store_heavy_materials|store_steel|store_hardware|store_ceramics|store_plumbing|store_electrical|store_paint_decor|store_wood_alu_pvc|store_equipment_rental|store_other';
const ROLE = 'manager|architect|workshop_lead|finance|viewer';
const CLIENT = 'email:s address:s notes:s status:lead|client';
const TASK =
  'ownerId:s contractorId:s chapterCode:s dueDate:s nextStep:s status:todo|in_progress|blocked|done isBlocked:b blockedReason:s isWaitingClient:b isWaitingAuthority:b publishedToClient:b weight:n weightPercent:n estimatedHours:n actualHours:n scope:study|workshop_craftsman';
const SERVICE =
  'pricingMethod:per_m2|fixed|percentage|monthly suggestedValue:n monthlyAmount:n percentageBasis:actual_expenses|contract_value|owner_funds_received estimatedCostPerM2:n description:s defaultTasks:a defaultQualityChecklist:a';
const EXPENSE_LINE =
  'category:works|materials|labor|other chapterCode:s costType:labor|materials unit:s quantity:n unitPrice:n workerId:s';

export const tools: Tool[] = [
  // ---------- read ----------
  tool('read', 'search_files', 'GET /files', 'Search files by code, title, client name or phone. Omit query to list all.', 'query:s kind:office|workshop status:s'),
  tool('read', 'get_file', 'GET /files/:fileId', 'Full details of one file: tasks, documents, addenda, quality checklist, finance.'),
  tool('read', 'get_file_finance', 'GET /files/:fileId/finance', 'Office account of a file: payments, balance, direct costs.'),
  tool('read', 'get_file_fund', 'GET /files/:fileId/fund', 'Workshop fund of a file: deposits, expenses, debts, chapters.'),
  tool('read', 'get_file_situations', 'GET /files/:fileId/situations', 'Workshop follow-up situations of a file.'),
  tool('read', 'overview', 'GET /dashboard/overview', 'Late files, items awaiting decision and receivables.'),
  tool('read', 'projects_overview', 'GET /projects-management/overview', 'Progress and delays across projects.'),
  tool('read', 'team_workload', 'GET /projects-management/team', 'Workload per team member.'),
  tool('read', 'profitability', 'GET /projects-management/profitability', 'Profitability per project.'),
  tool('read', 'marketing_overview', 'GET /marketing/overview', 'Client acquisition channels.'),
  tool('read', 'treasury_overview', 'GET /treasury/overview', 'Office cash in/out, receivables and VAT for a period.', 'from:s to:s'),
  tool('read', 'period_settlement', 'GET /treasury/settlements', 'What later cancellations and corrections change for a finished period (they count on the day they were made, the period keeps its figures), and the settlements issued.', 'from!:s to!:s'),
  tool('read', 'list_clients', 'GET /clients', 'List clients.'),
  tool('read', 'get_client', 'GET /clients/:clientId', 'One client with properties and files.'),
  tool('read', 'check_duplicate_client', 'POST /clients/check-duplicate', 'Check whether a client already exists. Use before add_client.', 'name:s phone:s'),
  tool('read', 'list_services', 'GET /services', 'Service catalog with pricing.'),
  tool('read', 'list_workers', 'GET /workers', 'Craftsmen and stores.'),
  tool('read', 'list_contractors', 'GET /contractors', 'Craftsmen/stores with paid totals and debts.'),
  tool('read', 'get_contractor', 'GET /contractors/:contractorId', 'One craftsman/store with its projects and entries.'),
  tool('read', 'list_assignable_users', 'GET /users/assignable', 'Staff ids usable as ownerId.'),
  tool('read', 'get_settings', 'GET /settings', 'Office settings.'),
  tool('users', 'list_users', 'GET /users', 'All staff accounts.'),
  tool('settings', 'audit_log', 'GET /audit-logs', 'History of who changed what.'),

  // ---------- write ----------
  tool('write', 'add_client', 'POST /clients', 'Add a client.', `name!:s phone!:s ${CLIENT}`),
  tool('write', 'update_client', 'PATCH /clients/:clientId', 'Change client details.', `name:s phone:s ${CLIENT}`),
  tool('write', 'add_property', 'POST /clients/:clientId/properties', 'Add a property to a client.', 'address!:s area_m2!:n wilaya:s commune:s notes:s'),
  tool('write', 'create_file', 'POST /files', 'Open a new file. Give clientId, or clientName+clientPhone; propertyId, or propertyAddress+area_m2.',
    'title:s kind:office|workshop serviceType:s clientId:s clientName:s clientPhone:s propertyId:s propertyAddress:s propertyWilaya:s area_m2:n pricingMode:per_m2|fixed|percentage|monthly price_per_m2:n fixedFee:n contractValue:n taxEnabled:b taxRate:n ownerId:s dueDate:s nextStep:s study_source:our_office|external originOfficeFileId:s'),
  tool('write', 'update_file', 'PATCH /files/:fileId', 'Change file title, owner, dates, notes, service type or permit tracking.',
    'title:s serviceType:s ownerId:s ownerName:s dueDate:s startDate:s endDate:s nextStep:s waitingClientReason:s blockedReason:s permitTracking:o landAreaM2:n coveredAreaM2:n architecturalBrief:o editReason:s'),
  tool('write', 'set_next_step', 'PATCH /files/:fileId', 'Set the next-step note of a file (replaces the old one).', 'nextStep!:s'),
  tool('write', 'set_file_status', 'PATCH /files/:fileId', 'Change the status of a file, including closing it.',
    `status!:${FILE_STATUS} closeReason:completed|quote_rejected|client_no_response|project_stopped|duplicate_or_error|other closeNote:s waitingClientReason:s blockedReason:s`),
  tool('write', 'set_quote_status', 'PATCH /files/:fileId', 'Mark the quote draft, accepted or rejected. Accepting freezes the terms.', 'quoteStatus!:draft|accepted|rejected'),
  tool('write', 'set_progress', 'PATCH /files/:fileId/progress', 'Set project progress mode and percentage.', 'progressMode!:auto|manual manualProgressPercent:n progressStageLabel:s'),
  tool('write', 'set_field_progress', 'PATCH /files/:fileId/field-progress', 'Record on-site progress.', 'fieldProgressPercent!:n fieldProgressNote:s'),
  tool('write', 'update_quality_item', 'PATCH /files/:fileId/quality/:itemId', 'Tick or annotate a quality checklist item.', 'isCompleted:b notes:s'),
  tool('write', 'add_task', 'POST /files/:fileId/tasks', 'Add a task to a file.', `title!:s ${TASK}`),
  tool('write', 'update_task', 'PATCH /tasks/:taskId', 'Change a task (status done, owner, date, publish to client...).', `title:s ${TASK}`),
  tool('write', 'update_document', 'PATCH /documents/:documentId', 'Rename a document or show/hide it to the client.', 'title:s isPublishedToClient:b isDeliveredFile:b'),
  tool('write', 'add_fund_chapter', 'PUT /files/:fileId/fund/chapters', 'Add or rename a workshop chapter.', 'code!:s name!:s'),
  tool('write', 'add_worker', 'POST /workers', 'Add a craftsman or store.', `name!:s trade!:${TRADE} partyType:craftsman|store customSpecialty:s phone:s notes:s`),
  tool('write', 'update_worker', 'PATCH /workers/:workerId', 'Change or deactivate a craftsman or store.', `name:s trade:${TRADE} partyType:craftsman|store customSpecialty:s phone:s notes:s isActive:b`),

  // ---------- payments: everything that moves money or changes what is owed ----------
  tool('payments', 'record_payment', 'POST /transactions', 'Record a client payment (DZD).', 'fileId!:s amount!:n date:s referenceNo:s notes:s nextPaymentDueDate:s nextPaymentDueNote:s'),
  tool('payments', 'correct_payment', 'POST /files/:fileId/payments/:paymentId/correct', 'Correct a payment.', 'amount!:n reason!:s date:s referenceNo:s notes:s'),
  tool('payments', 'reverse_payment', 'POST /transactions/reverse', 'Cancel a payment with a reversal entry dated today; the period of the payment keeps its figures.', 'originalTransactionId!:s reversalReason!:s'),
  tool('payments', 'refund_client', 'POST /files/:fileId/refunds', 'Give back all or part of the money the office owes a client (balance.overpaidAmount). Does not cancel the contract; lower the fee with an addendum first if nothing is owed yet.', 'amount!:n date:s notes:s'),
  tool('payments', 'set_payment_due', 'PATCH /files/:fileId/payment-schedule', 'Set the due date of the remaining balance.', 'paymentDueDate:s paymentDueNote:s'),
  tool('payments', 'log_payment_reminder', 'POST /files/:fileId/payment-reminder-log', 'Log that the client was reminded to pay.'),
  tool('payments', 'write_off', 'POST /files/:fileId/finance/write-off', 'Write off or waive an unpaid amount.', 'amount!:n settlementKind!:bad_debt|commercial_waiver note!:s date:s'),
  tool('payments', 'update_file_pricing', 'PATCH /files/:fileId', 'Change price, fee, discount, tax or budget of a file.',
    'pricingMode:per_m2|fixed|percentage|monthly price_per_m2:n fixedFee:n area_m2:n contractValue:n taxEnabled:b taxRate:n taxLabel:s discountType:none|amount|percent discountValue:n discountReason:s editReason:s'),
  tool('payments', 'set_workshop_estimate', 'PATCH /files/:fileId/workshop-estimate', 'Set the estimated construction cost and supervision fee.',
    'mode:manual|per_m2 estimatedCost:n builtArea:n estimatedCostPerM2:n supervisionFeePercent:n percentageBasis:actual_expenses|contract_value|owner_funds_received reason:s'),
  tool('payments', 'add_addendum', 'POST /files/:fileId/addenda', 'Propose an addendum (avenant).', 'reason!:s type:fee_change|method_change|budget_change newArea:n newPricePerM2:n newFixedFee:n newContractValue:n newStartDate:s newEndDate:s newServiceSnapshot:o newEstimatedBudget:o'),
  tool('payments', 'decide_addendum', 'PATCH /files/:fileId/addenda/:addendumId', 'Approve or reject an addendum.', 'status!:approved|rejected'),
  tool('payments', 'freeze_disputed_file', 'POST /files/:fileId/dispute-close', 'Freeze a file over a financial dispute.', 'reason!:s unpublishDocuments:b'),
  tool('payments', 'reopen_disputed_file', 'POST /files/:fileId/dispute-reopen', 'Reopen a frozen file.', 'resolutionNote:s'),
  tool('payments', 'add_office_cost', 'POST /files/:fileId/office-costs', 'Add a direct office cost to a file.', 'title!:s amount!:n date!:s category:subcontract_bet|topography|printing|travel|other note:s'),
  tool('payments', 'fund_deposit', 'POST /files/:fileId/fund/deposits', 'Record money the owner paid into the workshop fund.', 'amount!:n date!:s description!:s remittedBy:s paymentMethod:s'),
  tool('payments', 'fund_expense', 'POST /files/:fileId/fund/expenses', 'Record a workshop expense. For credit purchases set isCreditPurchase and agreedTotalAmount; to settle a debt set settlementOfEntryId.',
    `amount!:n date!:s description!:s ${EXPENSE_LINE} isCreditPurchase:b agreedTotalAmount:n settlementOfEntryId:s`, { type: 'expense' }),
  tool('payments', 'fund_owner_refund', 'POST /files/:fileId/fund/owner-refunds', 'Return surplus fund money to the owner.', 'amount!:n date!:s description!:s paymentMethod:s'),
  tool('payments', 'fund_office_withdrawal', 'POST /files/:fileId/fund/office-withdrawals', 'Withdraw the office fee from the fund.', 'amount!:n date!:s description!:s paymentMethod:s'),
  tool('payments', 'fund_reverse_entry', 'POST /fund/:entryId/reverse', 'Cancel a fund entry with a reversal.', 'reversalReason!:s confirmDeficit:b'),
  tool('payments', 'fund_correct_entry', 'POST /files/:fileId/fund/entries/:entryId/correct', 'Correct a fund entry.', `amount!:n date!:s description!:s reason:s ${EXPENSE_LINE} remittedBy:s paymentMethod:s feePercent:n confirmDeficit:b`),
  tool('payments', 'add_office_expense', 'POST /treasury/expenses', 'Record a general office expense.', `amount!:n date!:s note!:s category:${EXPENSE_CAT} paymentMethod!:${PAY_METHOD} beneficiary:s`),
  tool('payments', 'update_office_expense', 'PATCH /treasury/expenses/:expenseId', 'Change a general office expense (send all fields). A new amount, date or category is recorded as a correction dated today; the answer holds the new entry.', `amount!:n date!:s note!:s category!:${EXPENSE_CAT} paymentMethod:${PAY_METHOD} beneficiary:s`),

  // ---------- delete ----------
  tool('delete', 'delete_task', 'DELETE /tasks/:taskId', 'Delete a task.'),
  tool('delete', 'delete_document', 'DELETE /documents/:documentId', 'Delete a document.'),
  tool('delete', 'delete_file', 'DELETE /files/:fileId', 'Delete a file (refused when it has financial history).'),
  tool('delete', 'delete_office_cost', 'DELETE /files/:fileId/office-costs/:costId', 'Void a direct office cost.'),
  tool('delete', 'void_office_expense', 'POST /treasury/expenses/:expenseId/void', 'Void a general office expense.', 'reason:s'),
  tool('delete', 'delete_service', 'DELETE /services/:serviceId', 'Delete or archive a catalog service.'),

  // ---------- users ----------
  tool('users', 'create_user', 'POST /users', 'Create a staff user.', `username!:s displayName!:s role!:${ROLE} password!:s phone:s`),
  tool('users', 'update_user', 'PATCH /users/:userId', 'Change a staff name, username or phone.', 'displayName:s username:s phone:s'),
  tool('users', 'set_user_role', 'PATCH /users/:userId/role', 'Change a staff role.', `role!:${ROLE}`),
  tool('users', 'set_user_status', 'PATCH /users/:userId/status', 'Disable or enable a staff account.', 'isDisabled!:b'),

  // ---------- settings ----------
  tool('settings', 'update_settings', 'PATCH /settings', 'Change office settings (only the given keys, see get_settings).', 'changes!:o'),
  tool('settings', 'add_service', 'POST /services', 'Add a catalog service.', `name!:s kind!:office|workshop ${SERVICE}`),
  tool('settings', 'update_service', 'PATCH /services/:serviceId', 'Change a catalog service.', `name:s kind:office|workshop active:b ${SERVICE}`),
];
