import type { WeightProposal } from '../utils/taskWeights.ts';
import {
  User,
  Client,
  Property,
  FileItem,
  Addendum,
  Task,
  DocumentRecord,
  AuditLogRecord,
  Settings,
  Invitation,
  AccessRequest,
  FileStatus,
  OfficeServiceType,
  ClientOverviewProperty,
  ClientFileDetailData,
  Worker,
  WorkerTrade,
  FundEntry,
  FundSummary,
  FundCategory,
  FundChapter,
  FundCostType,
  ChapterAnalytics,
  ContractorProfileSummary,
  ContractorDetailResponse,
  Service,
  ServicePricingMethod,
  ServiceTaskTemplateItem,
  OfficeDirectCost,
  OfficeOperatingExpense,
  OfficeOperatingExpenseCategory,
  OfficePaymentMethod,
  PeriodSettlement,
  PeriodSettlementDraft,
  TreasuryOverview,
  OfficeDirectCostCategory,
} from '../types/index.ts';
import type {
  ProjectsManagementOverview,
  StaffTeamMemberStats,
  ProjectsProfitabilityResponse,
} from '../utils/pm.ts';
import { TransactionRecord, BalanceSummary } from '../utils/money.ts';

const USER_STORAGE_KEY = 'arch_office_active_user';
export const TOKEN_STORAGE_KEY = 'arch_office_session_token';

export function getStoredUser(): User | null {
  try {
    const raw = localStorage.getItem(USER_STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setStoredUser(user: User | null) {
  if (user) {
    localStorage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
  } else {
    localStorage.removeItem(USER_STORAGE_KEY);
  }
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
  }
}

/** One key per user intent (form open). Resending the same key never creates a second record. */
export function newIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `k-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function apiRequest<T>(endpoint: string, options: RequestInit = {}, attempt = 0): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  headers.set('Content-Type', 'application/json');

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const res = await fetch(endpoint, {
    ...options,
    headers,
  });

  if (res.status === 401) {
    const isPublicAuth =
      endpoint.startsWith('/api/auth/login') ||
      endpoint.startsWith('/api/auth/setup') ||
      endpoint.startsWith('/api/portal/');
    if (!isPublicAuth && typeof window !== 'undefined' && getStoredToken()) {
      setStoredToken(null);
      setStoredUser(null);
      window.dispatchEvent(new CustomEvent('auth:session-expired'));
    }
  }

  if (res.status === 409 && attempt === 0) {
    const method = (options.method || 'GET').toUpperCase();
    const isSafeOrIdempotent =
      method === 'GET' || method === 'HEAD' || headers.has('Idempotency-Key');
    if (isSafeOrIdempotent) {
      return apiRequest<T>(endpoint, options, 1);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const fallbackMessage =
      res.status === 503
        ? 'تعذر الحفظ المؤقت على الخادم — لم يُحفظ التغيير، يرجى إعادة المحاولة'
        : res.status === 409
        ? 'حدث تعديل متزامن على البيانات، يرجى تحديث الصفحة وإعادة المحاولة'
        : `HTTP error ${res.status}`;
    const error: any = new Error(data.error || fallbackMessage);
    error.status = res.status;
    error.code = data.code;
    error.reasons = data.reasons;
    error.retryAfterSeconds = data.retryAfterSeconds;
    error.retryAfterMinutes = data.retryAfterMinutes;
    throw error;
  }
  return data as T;
}

export const api = {
  // Auth
  async getAuthStatus(): Promise<{ hasManager: boolean; allowAccountRequests?: boolean; officeName?: string; setupTokenRequired?: boolean }> {
    return apiRequest('/api/auth/status');
  },
  async getMe(): Promise<User> {
    return apiRequest('/api/auth/me');
  },
  async setupFirstManager(payload: { username: string; displayName: string; phone?: string; password: string; setupToken?: string }): Promise<{ user: User; token: string }> {
    const res = await apiRequest<{ user: User; token: string }>('/api/auth/setup-first-manager', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) {
      setStoredToken(res.token);
      setStoredUser(res.user);
    }
    return res;
  },
  async login(username: string, password: string, rememberMe?: boolean): Promise<{ user: User; token: string }> {
    // Clear any stale local session before new login attempt
    setStoredToken(null);
    setStoredUser(null);
    const res = await apiRequest<{ user: User; token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        username,
        password,
        rememberMe: Boolean(rememberMe),
      }),
    });
    if (res.token) {
      setStoredToken(res.token);
      setStoredUser(res.user);
    }
    return res;
  },
  async logout(): Promise<void> {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {}
    setStoredToken(null);
    setStoredUser(null);
  },
  async changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return apiRequest('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  },
  async checkInvite(token: string): Promise<{ valid: boolean; role: string; note?: string; officeName: string; officeTitle?: string }> {
    return apiRequest(`/api/auth/invite/${encodeURIComponent(token)}`);
  },
  async acceptInvite(token: string, payload: { fullName: string; username: string; password: string; phone?: string }): Promise<{ user: User; token: string }> {
    const res = await apiRequest<{ user: User; token: string }>(`/api/auth/invite/${encodeURIComponent(token)}/accept`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.token) {
      setStoredToken(res.token);
      setStoredUser(res.user);
    }
    return res;
  },
  async requestAccess(payload: { fullName: string; phone: string; requestedRole: string; note?: string }): Promise<{ success: boolean; message: string }> {
    return apiRequest('/api/auth/request-access', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async checkResetToken(token: string): Promise<{ valid: boolean; displayName: string; username: string }> {
    return apiRequest(`/api/auth/reset-password/${encodeURIComponent(token)}`);
  },
  async submitResetPassword(token: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return apiRequest(`/api/auth/reset-password/${encodeURIComponent(token)}`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    });
  },
  async getUsers(): Promise<User[]> {
    return apiRequest('/api/users');
  },
  async getAssignableUsers(): Promise<{ id: string; displayName: string }[]> {
    return apiRequest('/api/users/assignable');
  },
  async createUser(payload: { username: string; displayName: string; role: string; phone?: string; password: string }): Promise<User> {
    return apiRequest('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async updateUser(userId: string, data: { displayName?: string; phone?: string; username?: string }): Promise<User> {
    return apiRequest(`/api/users/${userId}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  async deleteUser(userId: string): Promise<{ success: boolean; message: string }> {
    return apiRequest(`/api/users/${userId}`, {
      method: 'DELETE',
    });
  },
  async updateUserRole(userId: string, role: string): Promise<User> {
    return apiRequest(`/api/users/${userId}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    });
  },
  async updateUserStatus(userId: string, isDisabled: boolean): Promise<User> {
    return apiRequest(`/api/users/${userId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ isDisabled }),
    });
  },
  async removeUserSessions(userId: string): Promise<{ success: boolean; message: string }> {
    return apiRequest(`/api/users/${userId}/remove-sessions`, {
      method: 'POST',
    });
  },
  async generateResetLink(userId: string): Promise<{ success: boolean; rawToken: string; resetUrl: string }> {
    return apiRequest(`/api/users/${userId}/generate-reset-link`, {
      method: 'POST',
    });
  },
  async resetUserPassword(userId: string, newPassword: string): Promise<{ success: boolean; message: string }> {
    return apiRequest(`/api/users/${userId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify({ newPassword }),
    });
  },
  async getInvitations(): Promise<Invitation[]> {
    return apiRequest('/api/invitations');
  },
  async createInvitation(payload: { role: string; note?: string; expiresInDays?: number; confirmManagerRole?: boolean }): Promise<{ invitation: Invitation; rawToken: string; inviteUrl: string }> {
    return apiRequest('/api/invitations', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async revokeInvitation(id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest(`/api/invitations/${id}/revoke`, {
      method: 'POST',
    });
  },
  async getAccessRequests(): Promise<AccessRequest[]> {
    return apiRequest('/api/access-requests');
  },
  async approveAccessRequest(id: string, payload: { assignedRole: string; username: string; password: string }): Promise<{ success: boolean; user: User }> {
    return apiRequest(`/api/access-requests/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async rejectAccessRequest(id: string): Promise<{ success: boolean; message: string }> {
    return apiRequest(`/api/access-requests/${id}/reject`, {
      method: 'POST',
    });
  },

  // Dashboard
  async getDashboardOverview(): Promise<{
    activeFilesCount: number;
    lateFilesCount: number;
    blockedTasksCount: number;
    leadsCount: number;
    totalDueMinor: number | null;
    totalPaidMinor: number | null;
    refundsDueMinor: number | null;
    lateFiles: any[];
    blockedTasks: any[];
    paymentDueAlerts?: {
      fileId: string;
      fileCode: string;
      title: string;
      clientId: string;
      clientName?: string;
      clientPhone?: string;
      remainingBalance: number;
      paymentDueDate: string;
      paymentDueNote?: string;
      lastPaymentReminderAt?: string | null;
      dueStatus: 'upcoming_3d' | 'due_today' | 'overdue';
      daysUntil: number;
      dueLabel: string;
    }[];
  }> {
    return apiRequest('/api/dashboard/overview');
  },
  async getMarketingOverview(): Promise<any> {
    return apiRequest('/api/marketing/overview');
  },

  // Clients
  async getClients(): Promise<(Client & { propertiesCount: number; filesCount: number })[]> {
    return apiRequest('/api/clients');
  },
  async getClient(id: string): Promise<{
    client: Client;
    properties: Property[];
    files: (FileItem & { balance?: BalanceSummary })[];
  }> {
    return apiRequest(`/api/clients/${id}`);
  },
  async checkClientDuplicate(name: string, phone: string, excludeClientId?: string): Promise<{
    isDuplicate: boolean;
    reason?: string;
    matchedClientId?: string;
    matchedClientName?: string;
  }> {
    return apiRequest('/api/clients/check-duplicate', {
      method: 'POST',
      body: JSON.stringify({ name, phone, excludeClientId }),
    });
  },
  async createClient(payload: Partial<Client>): Promise<{ client: Client; rawClientToken: string }> {
    return apiRequest('/api/clients', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async updateClient(id: string, payload: Partial<Client>): Promise<{ client: Client }> {
    return apiRequest(`/api/clients/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async generateClientToken(id: string): Promise<{ token: string; expiresAt: string; portalStatus?: any }> {
    return apiRequest(`/api/clients/${id}/generate-token`, { method: 'POST' });
  },
  async revokeClientToken(id: string): Promise<{ success: boolean; portalStatus?: any }> {
    return apiRequest(`/api/clients/${id}/revoke-token`, { method: 'POST' });
  },

  // Properties
  async addProperty(clientId: string, payload: Partial<Property>): Promise<Property> {
    return apiRequest(`/api/clients/${clientId}/properties`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  // Files
  async getFiles(params?: { kind?: string; status?: string; search?: string }): Promise<any[]> {
    const query = new URLSearchParams(params as any).toString();
    return apiRequest(`/api/files${query ? `?${query}` : ''}`);
  },
  async getFile(id: string): Promise<{
    file: FileItem;
    client?: Client;
    property?: Property;
    originFile?: { id: string; code: string; title: string } | null;
    tasks: Task[];
    documents: DocumentRecord[];
    addenda: Addendum[];
    transactions: TransactionRecord[];
    balance: BalanceSummary;
    projectProgress?: any;
    canSeeFinance: boolean;
  }> {
    return apiRequest(`/api/files/${id}`);
  },
  async createFile(payload: any): Promise<FileItem> {
    return apiRequest('/api/files', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async updateFile(id: string, payload: any): Promise<FileItem> {
    return apiRequest(`/api/files/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async updateFileProgress(
    id: string,
    payload: {
      progressMode?: 'auto' | 'manual';
      manualProgressPercent?: number;
      progressStageLabel?: string;
    }
  ): Promise<{ file: FileItem; projectProgress: any }> {
    return apiRequest(`/api/files/${id}/progress`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async updateFieldProgress(
    id: string,
    payload: {
      fieldProgressPercent: number;
      fieldProgressNote?: string;
    }
  ): Promise<{ fieldProgressPercent: number; fieldProgressNote?: string }> {
    return apiRequest(`/api/files/${id}/field-progress`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async disputeCloseFile(
    id: string,
    payload: { reason: string; unpublishDocuments?: boolean }
  ): Promise<{ file: FileItem; unpublishedDocsCount: number }> {
    return apiRequest(`/api/files/${id}/dispute-close`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async disputeReopenFile(
    id: string,
    payload: { resolutionNote?: string } = {}
  ): Promise<{ file: FileItem }> {
    return apiRequest(`/api/files/${id}/dispute-reopen`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async deleteFile(id: string): Promise<{ success: boolean; deletedFileId: string }> {
    return apiRequest(`/api/files/${id}`, {
      method: 'DELETE',
    });
  },
  async updateWorkshopEstimate(
    id: string,
    payload: {
      mode?: 'manual' | 'per_m2';
      estimatedCost?: number;
      builtArea?: number;
      estimatedCostPerM2?: number;
      supervisionFeePercent?: number;
      percentageBasis?: string;
      reason?: string;
    }
  ): Promise<FileItem> {
    return apiRequest(`/api/files/${id}/workshop-estimate`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // Addenda
  async createAddendum(fileId: string, payload: { newArea?: number; newPricePerM2?: number; newFixedFee?: number; reason: string }): Promise<Addendum> {
    return apiRequest(`/api/files/${fileId}/addenda`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async updateAddendum(fileId: string, addendumId: string, status: 'approved' | 'rejected'): Promise<any> {
    return apiRequest(`/api/files/${fileId}/addenda/${addendumId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
  },

  // Quality Checklist
  async toggleQualityItem(fileId: string, itemId: string, isCompleted: boolean, notes?: string): Promise<any> {
    return apiRequest(`/api/files/${fileId}/quality/${itemId}`, {
      method: 'PATCH',
      body: JSON.stringify({ isCompleted, notes }),
    });
  },

  // Tasks
  async previewTaskWeights(fileId: string): Promise<{ serviceName: string | null; items: WeightProposal[] }> {
    return apiRequest(`/api/files/${fileId}/tasks/reapply-weights`, {
      method: 'POST',
      body: JSON.stringify({ preview: true }),
    });
  },
  async saveTaskWeights(fileId: string, weights: Array<{ taskId: string; weight: number }>): Promise<{ updatedCount: number }> {
    return apiRequest(`/api/files/${fileId}/tasks/reapply-weights`, {
      method: 'POST',
      body: JSON.stringify({ weights }),
    });
  },
  async createTask(fileId: string, payload: Partial<Task>): Promise<Task> {
    return apiRequest(`/api/files/${fileId}/tasks`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async updateTask(taskId: string, payload: Partial<Task>): Promise<Task> {
    return apiRequest(`/api/tasks/${taskId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async deleteTask(taskId: string): Promise<{ success: boolean }> {
    return apiRequest(`/api/tasks/${taskId}`, {
      method: 'DELETE',
    });
  },

  // Documents
  async createDocument(
    fileId: string,
    payload: Partial<DocumentRecord> & { contentBase64?: string }
  ): Promise<DocumentRecord> {
    return apiRequest(`/api/files/${fileId}/documents`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  uploadDocumentWithProgress(
    fileId: string,
    payload: {
      title: string;
      docType: DocumentRecord['docType'];
      fileName: string;
      mimeType: string;
      fileDataUrl: string;
      isPublishedToClient: boolean;
      isDeliveredFile: boolean;
    },
    onProgress?: (percent: number) => void
  ): Promise<DocumentRecord> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/files/${fileId}/documents`);
      xhr.setRequestHeader('Content-Type', 'application/json');
      const token = getStoredToken();
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.min(99, Math.round((e.loaded / e.total) * 100)));
        }
      };
      xhr.onload = () => {
        if (onProgress) onProgress(100);
        let parsed: any = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          parsed = {};
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(parsed as DocumentRecord);
        } else {
          const err: any = new Error(parsed.error || `HTTP error ${xhr.status}`);
          err.status = xhr.status;
          reject(err);
        }
      };
      xhr.onerror = () => {
        reject(new Error('تعذر الاتصال بالخادم أثناء رفع الملف'));
      };
      xhr.send(JSON.stringify(payload));
    });
  },
  async replaceDocumentFile(
    docId: string,
    payload: { fileName: string; mimeType: string; fileDataUrl: string; title?: string }
  ): Promise<DocumentRecord> {
    return apiRequest<DocumentRecord>(`/api/documents/${docId}/file`, {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  async deleteDocument(docId: string): Promise<{ success: boolean; deletedDocumentId: string }> {
    return apiRequest(`/api/documents/${docId}`, {
      method: 'DELETE',
    });
  },
  async fetchDocumentBlob(
    scope:
      | { kind: 'staff'; docId: string }
      | { kind: 'client'; docId: string }
      | { kind: 'portal'; token: string; docId: string },
    download = false
  ): Promise<{ objectUrl: string; mimeType: string; blob: Blob }> {
    let baseUrl: string;
    if (scope.kind === 'portal') {
      baseUrl = `/api/portal/${encodeURIComponent(scope.token)}/documents/${encodeURIComponent(scope.docId)}/content`;
    } else if (scope.kind === 'client') {
      baseUrl = `/api/me/documents/${encodeURIComponent(scope.docId)}/content`;
    } else {
      baseUrl = `/api/documents/${encodeURIComponent(scope.docId)}/content`;
    }
    const url = download ? `${baseUrl}?download=1` : baseUrl;

    const headers = new Headers();
    if (scope.kind !== 'portal') {
      const token = getStoredToken();
      if (token) headers.set('Authorization', `Bearer ${token}`);
    }

    const res = await fetch(url, { headers });
    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || 'تعذر تحميل ملف الوثيقة من الخادم');
    }
    const blob = await res.blob();
    const mimeType = res.headers.get('Content-Type') || blob.type || 'application/octet-stream';
    const objectUrl = URL.createObjectURL(blob);
    return { objectUrl, mimeType, blob };
  },
  async updateDocument(docId: string, payload: Partial<DocumentRecord>): Promise<DocumentRecord> {
    return apiRequest(`/api/documents/${docId}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  // Finance Ledger
  async addTransaction(payload: {
    fileId: string;
    type: 'invoice' | 'payment';
    amount: number | string;
    date?: string;
    referenceNo?: string;
    notes?: string;
    nextPaymentDueDate?: string | null;
    nextPaymentDueNote?: string;
    idempotencyKey?: string;
  }): Promise<{ transaction: TransactionRecord; balance: BalanceSummary; file?: FileItem }> {
    const { idempotencyKey, ...body } = payload;
    return apiRequest('/api/transactions', {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(body),
    });
  },
  async updatePaymentSchedule(
    fileId: string,
    payload: { paymentDueDate: string | null; paymentDueNote?: string }
  ): Promise<{ file: FileItem; balance: BalanceSummary; dueStatus: any }> {
    return apiRequest(`/api/files/${fileId}/payment-schedule`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async logPaymentReminder(fileId: string): Promise<{ success: boolean; lastPaymentReminderAt: string }> {
    return apiRequest(`/api/files/${fileId}/payment-reminder-log`, {
      method: 'POST',
    });
  },
  async reverseTransaction(payload: {
    originalTransactionId: string;
    reversalReason: string;
  }): Promise<{ reversal: TransactionRecord; balance: BalanceSummary }> {
    return apiRequest('/api/transactions/reverse', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async writeOffFileBalance(
    fileId: string,
    payload: {
      amount: number;
      settlementKind: 'bad_debt' | 'commercial_waiver';
      note: string;
      date?: string;
      idempotencyKey?: string;
    }
  ): Promise<{ transaction: TransactionRecord; balance: BalanceSummary }> {
    const { idempotencyKey, ...body } = payload;
    return apiRequest(`/api/files/${fileId}/finance/write-off`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(body),
    });
  },
  async refundClient(
    fileId: string,
    payload: { amount: number; date?: string; notes?: string; idempotencyKey: string }
  ): Promise<{ transaction: TransactionRecord; balance: BalanceSummary }> {
    const { idempotencyKey, ...body } = payload;
    return apiRequest(`/api/files/${fileId}/refunds`, {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify(body),
    });
  },

  async correctFilePayment(
    fileId: string,
    paymentId: string,
    payload: {
      amount: number | string;
      date?: string;
      referenceNo?: string;
      notes?: string;
      reason?: string;
    }
  ): Promise<{
    reversed: TransactionRecord;
    reversal: TransactionRecord;
    corrected: TransactionRecord;
    balance: BalanceSummary;
    file?: FileItem;
  }> {
    return apiRequest(`/api/files/${fileId}/payments/${paymentId}/correct`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async addFileOfficeCost(
    fileId: string,
    payload: {
      date: string;
      category: OfficeDirectCostCategory;
      title: string;
      amount: number | string;
      note?: string;
    }
  ): Promise<{ cost: OfficeDirectCost; officeDirectCosts: OfficeDirectCost[] }> {
    return apiRequest(`/api/files/${fileId}/office-costs`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async deleteFileOfficeCost(
    fileId: string,
    costId: string
  ): Promise<{ success: boolean; officeDirectCosts: OfficeDirectCost[] }> {
    return apiRequest(`/api/files/${fileId}/office-costs/${costId}`, {
      method: 'DELETE',
    });
  },

  // Settings
  async getSettings(): Promise<Settings> {
    return apiRequest('/api/settings');
  },
  async updateSettings(payload: Partial<Settings>): Promise<Settings> {
    return apiRequest('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
  },
  async resetWorkshopChapters(): Promise<Settings> {
    return apiRequest('/api/settings/workshop-chapters/reset', {
      method: 'POST',
    });
  },

  // Audit Logs
  async getAuditLogs(): Promise<AuditLogRecord[]> {
    return apiRequest('/api/audit-logs');
  },

  // Demo Seed Management
  async resetSeed(): Promise<void> {
    return apiRequest('/api/admin/reset-seed', { method: 'POST', body: JSON.stringify({ confirm: 'RESET' }) });
  },
  async clearDemo(): Promise<void> {
    return apiRequest('/api/admin/clear-demo', { method: 'POST', body: JSON.stringify({ confirm: 'CLEAR' }) });
  },

  // Public Portal "وضعيتي"
  async getPublicPortal(token: string): Promise<any> {
    const res = await fetch(`/api/portal/${encodeURIComponent(token)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'الرابط غير صالح أو منتهي الصلاحية');
    }
    return data;
  },
  async submitPortalAction(token: string, taskId: string, action: 'approve' | 'comment', comment?: string): Promise<any> {
    const res = await fetch(`/api/portal/${encodeURIComponent(token)}/tasks/${taskId}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, comment }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'حدث خطأ أثناء إرسال الرد');
    }
    return data;
  },
  // Client Account Management (Staff on Client Detail Page)
  async getClientAccountStatus(clientId: string): Promise<{
    status: 'no_account' | 'invited' | 'active' | 'disabled';
    user: User | null;
    invitation: { id: string; expiresAt: string; createdAt: string } | null;
    allowPortalLink: boolean;
    clientName: string;
    clientPhone: string;
  }> {
    return apiRequest(`/api/clients/${clientId}/account-status`);
  },
  async inviteClientAccount(clientId: string): Promise<{
    invitation: Invitation;
    rawToken: string;
    inviteUrl: string;
  }> {
    return apiRequest(`/api/clients/${clientId}/invite-account`, { method: 'POST' });
  },
  async resetClientPassword(clientId: string): Promise<{
    success: boolean;
    rawToken: string;
    resetUrl: string;
  }> {
    return apiRequest(`/api/clients/${clientId}/reset-password`, { method: 'POST' });
  },
  async updateClientAccountStatus(clientId: string, isDisabled: boolean): Promise<{ success: boolean; user: User }> {
    return apiRequest(`/api/clients/${clientId}/account-status`, {
      method: 'PATCH',
      body: JSON.stringify({ isDisabled }),
    });
  },
  async updateClientPortalAccess(clientId: string, allowPortalLink: boolean): Promise<{ success: boolean; allowPortalLink: boolean }> {
    return apiRequest(`/api/clients/${clientId}/portal-access`, {
      method: 'PATCH',
      body: JSON.stringify({ allowPortalLink }),
    });
  },

  // Authenticated Client Area (/api/me/*)
  async getMyProfile(): Promise<{
    user: User;
    client: { id: string; name: string; phone: string; email?: string; address?: string };
    officeName: string;
    officeTitle?: string;
  }> {
    return apiRequest('/api/me/profile');
  },
  async getMyOverview(): Promise<{
    properties: ClientOverviewProperty[];
    officeName?: string;
  }> {
    return apiRequest('/api/me/overview');
  },
  async getClientMeOverview(): Promise<{
    properties: ClientOverviewProperty[];
    officeName?: string;
  }> {
    return apiRequest('/api/me/overview');
  },
  async getMyFileDetail(fileId: string): Promise<ClientFileDetailData> {
    return apiRequest(`/api/me/files/${fileId}`);
  },
  async getClientMeFile(fileId: string): Promise<ClientFileDetailData> {
    return apiRequest(`/api/me/files/${fileId}`);
  },
  async approveMyTask(taskId: string, comment?: string): Promise<{ success: boolean; clientAction: string; clientComment?: string }> {
    return apiRequest(`/api/me/tasks/${taskId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
  },
  async approveClientTask(taskId: string, comment?: string): Promise<{ success: boolean; clientAction: string; clientComment?: string }> {
    return apiRequest(`/api/me/tasks/${taskId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
  },
  async commentMyTask(taskId: string, comment: string): Promise<{ success: boolean; clientAction: string; clientComment?: string }> {
    return apiRequest(`/api/me/tasks/${taskId}/comment`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
  },
  async commentClientTask(taskId: string, comment: string): Promise<{ success: boolean; clientAction: string; clientComment?: string }> {
    return apiRequest(`/api/me/tasks/${taskId}/comment`, {
      method: 'POST',
      body: JSON.stringify({ comment }),
    });
  },
  async getFileFund(fileId: string): Promise<{
    entries: FundEntry[];
    summary: FundSummary;
    chapters?: FundChapter[];
    chaptersAnalytics?: ChapterAnalytics[];
  }> {
    return apiRequest(`/api/files/${fileId}/fund`);
  },
  async saveFileFundChapter(fileId: string, data: { code: string; name: string }): Promise<{ chapters: FundChapter[] }> {
    return apiRequest(`/api/files/${fileId}/fund/chapters`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  },
  async addFundDeposit(fileId: string, data: { amountMinor: number; date: string; description: string; remittedBy?: string; paymentMethod?: string; feePercent?: number; idempotencyKey?: string }): Promise<FundEntry> {
    const { idempotencyKey, ...body } = data;
    return apiRequest(`/api/files/${fileId}/fund/deposits`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(body),
    });
  },
  async addFundOfficeWithdrawal(
    fileId: string,
    data: { amountMinor: number; date: string; description: string; paymentMethod?: string; idempotencyKey?: string }
  ): Promise<FundEntry> {
    const { idempotencyKey, ...body } = data;
    return apiRequest(`/api/files/${fileId}/fund/office-withdrawals`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(body),
    });
  },
  async addFundOwnerRefund(
    fileId: string,
    data: { amountMinor: number; date: string; description: string; paymentMethod?: string; idempotencyKey?: string }
  ): Promise<FundEntry> {
    const { idempotencyKey, ...body } = data;
    return apiRequest(`/api/files/${fileId}/fund/owner-refunds`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(body),
    });
  },
  async addFundExpense(fileId: string, data: {
    type?: 'expense' | 'refund';
    category?: FundCategory;
    chapterCode?: string;
    costType?: FundCostType;
    unit?: string;
    quantity?: number;
    unitPrice?: number;
    amountMinor: number;
    date: string;
    description: string;
    workerId?: string;
    voucherNo?: string;
    receiptPhotoUrl?: string;
    isCreditPurchase?: boolean;
    agreedTotalAmount?: number;
    settlementOfEntryId?: string;
    idempotencyKey?: string;
  }): Promise<FundEntry> {
    const { idempotencyKey, ...body } = data;
    return apiRequest(`/api/files/${fileId}/fund/expenses`, {
      method: 'POST',
      headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
      body: JSON.stringify(body),
    });
  },
  async reverseFundEntry(entryId: string, reversalReason: string, confirmDeficit?: boolean): Promise<FundEntry> {
    return apiRequest(`/api/fund/${entryId}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ reversalReason, confirmDeficit }),
    });
  },
  async correctFundEntry(
    fileId: string,
    entryId: string,
    payload: {
      amountMinor: number;
      date: string;
      description: string;
      feePercent?: number;
      chapterCode?: string;
      costType?: FundCostType;
      unit?: string;
      quantity?: number;
      unitPrice?: number;
      voucherNo?: string;
      workerId?: string;
      receiptPhotoUrl?: string;
      reason?: string;
      confirmDeficit?: boolean;
    }
  ): Promise<{ reversed: FundEntry; reversal: FundEntry; corrected: FundEntry }> {
    return apiRequest(`/api/files/${fileId}/fund/entries/${entryId}/correct`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async updateUserCostProfile(
    userId: string,
    payload: {
      monthlyCostDzd?: number;
      standardMonthlyHours?: number;
      targetWeeklyTasks?: number | null;
    }
  ): Promise<User> {
    return apiRequest(`/api/users/${userId}/cost-profile`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },
  async getProjectsOverview(): Promise<ProjectsManagementOverview> {
    return apiRequest('/api/projects-management/overview');
  },
  async getProjectsTeam(): Promise<{ team: StaffTeamMemberStats[]; canEditCosts: boolean }> {
    return apiRequest('/api/projects-management/team');
  },
  async getProjectsProfitability(): Promise<ProjectsProfitabilityResponse> {
    return apiRequest('/api/projects-management/profitability');
  },
  async getWorkers(): Promise<Worker[]> {
    return apiRequest('/api/workers');
  },
  async createWorker(data: {
    name: string;
    partyType?: 'craftsman' | 'store';
    trade: WorkerTrade;
    customSpecialty?: string;
    phone?: string;
    notes?: string;
  }): Promise<Worker> {
    return apiRequest('/api/workers', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  async updateWorker(id: string, data: Partial<Worker>): Promise<Worker> {
    return apiRequest(`/api/workers/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  async getContractors(): Promise<ContractorProfileSummary[]> {
    return apiRequest('/api/contractors');
  },
  async getContractorDetail(id: string): Promise<ContractorDetailResponse> {
    return apiRequest(`/api/contractors/${id}`);
  },

  // Services Catalog
  async getServices(): Promise<Service[]> {
    return apiRequest('/api/services');
  },
  async createService(data: {
    name: string;
    kind: 'office' | 'workshop';
    pricingMethod: ServicePricingMethod;
    suggestedValue: number;
    percentageBasis?: string;
    monthlyAmount?: number;
    estimatedCostPerM2?: number;
    description?: string;
    defaultTasks?: string[];
    defaultTaskMeta?: ServiceTaskTemplateItem[];
    defaultQualityChecklist?: string[];
  }): Promise<Service> {
    return apiRequest('/api/services', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  async updateService(id: string, data: Partial<Service>): Promise<Service> {
    return apiRequest(`/api/services/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  },
  async deleteService(id: string): Promise<{ action: 'archived' | 'deleted'; service?: Service; id?: string; message: string }> {
    return apiRequest(`/api/services/${id}`, {
      method: 'DELETE',
    });
  },
  async reorderServices(orderedIds: string[]): Promise<{ success: boolean; services: Service[] }> {
    return apiRequest('/api/services/reorder', {
      method: 'POST',
      body: JSON.stringify({ orderedIds }),
    });
  },
  async getFileSituations(fileId: string): Promise<{ situations: any[]; followUpInfo: any }> {
    return apiRequest(`/api/files/${fileId}/situations`);
  },
  async getStorageStatus(): Promise<{
    type: 'postgres' | 'file';
    isPersistent: boolean;
    isProduction: boolean;
    showWarningBanner: boolean;
  }> {
    return apiRequest('/api/storage/status');
  },
  async createBackup(): Promise<{ success: boolean; backup: { id: string | number; version: number; createdAt: string } }> {
    return apiRequest('/api/storage/backup', { method: 'POST' });
  },
  async listBackups(): Promise<{ backups: Array<{ id: string | number; version: number; createdAt: string }> }> {
    return apiRequest('/api/storage/backups');
  },
  async restoreBackup(backupId: string | number): Promise<{ success: boolean; message: string; token?: string }> {
    const res = await apiRequest<{ success: boolean; message: string; token?: string }>('/api/storage/restore', {
      method: 'POST',
      body: JSON.stringify({ backupId, confirm: true }),
    });
    // Restoring clears every session; the server hands the requesting manager a fresh token.
    if (res.token) setStoredToken(res.token);
    else setStoredToken(null);
    return res;
  },

  async getTreasuryOverview(params?: { from?: string; to?: string }): Promise<TreasuryOverview> {
    const qs = new URLSearchParams();
    if (params?.from) qs.set('from', params.from);
    if (params?.to) qs.set('to', params.to);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return apiRequest<TreasuryOverview>(`/api/treasury/overview${suffix}`);
  },

  /** Later corrections of a finished period (computed now), and the settlements already issued. */
  async getPeriodSettlements(period: { from: string; to: string }): Promise<{ current: PeriodSettlementDraft; issued: PeriodSettlement[] }> {
    return apiRequest(`/api/treasury/settlements?${new URLSearchParams(period)}`);
  },

  async issuePeriodSettlement(payload: { from: string; to: string; note?: string }): Promise<{ settlement: PeriodSettlement }> {
    return apiRequest('/api/treasury/settlements', { method: 'POST', body: JSON.stringify(payload) });
  },

  async createTreasuryExpense(payload: {
    date: string;
    category: OfficeOperatingExpenseCategory;
    amount: number;
    paymentMethod?: OfficePaymentMethod;
    beneficiary?: string;
    note: string;
  }): Promise<{ expense: OfficeOperatingExpense }> {
    return apiRequest('/api/treasury/expenses', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },

  async updateTreasuryExpense(
    id: string,
    payload: Partial<{
      date: string;
      category: OfficeOperatingExpenseCategory;
      amount: number;
      paymentMethod: OfficePaymentMethod | '';
      beneficiary: string;
      note: string;
    }>
  ): Promise<{ expense: OfficeOperatingExpense }> {
    return apiRequest(`/api/treasury/expenses/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    });
  },

  async voidTreasuryExpense(id: string, reason?: string): Promise<{ expense: OfficeOperatingExpense }> {
    return apiRequest(`/api/treasury/expenses/${id}/void`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
};
