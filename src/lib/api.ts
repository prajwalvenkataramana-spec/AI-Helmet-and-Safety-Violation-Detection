import type {
  AuthUser,
  DashboardMetrics,
  DetectionRecord,
  OffenseAssessment,
  SafetyReport,
  SystemSettings,
  ViolationRecord,
} from '../types';

let memoryToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

async function apiFetch<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryToken) {
    headers.set('Authorization', `Bearer ${memoryToken}`);
  }

  const res = await fetch(url, { ...options, headers });
  const text = await res.text();
  let data: Record<string, unknown> = {};
  if (text) {
    try {
      data = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error(`Unexpected server response (${res.status}).`);
    }
  }

  if (!res.ok) {
    const errMsg =
      typeof data.error === 'string' && data.error
        ? data.error
        : `Request failed with status ${res.status}`;
    throw new Error(errMsg);
  }

  return data as T;
}

export const api = {
  authStatus: () =>
    apiFetch<{ initialized: boolean; requiresBootstrapPasscode: boolean }>('/api/auth/status'),

  setupAdmin: (payload: {
    name: string;
    email: string;
    password: string;
    badgeId: string;
    department: string;
    bootstrapPasscode?: string;
  }) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/setup-admin', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (payload: { email: string; password: string }) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  register: (payload: {
    name: string;
    email: string;
    password: string;
    badgeId: string;
    department: string;
    role: 'officer' | 'analyst';
  }) =>
    apiFetch<{ token: string; user: AuthUser }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

  me: () => apiFetch<{ user: AuthUser }>('/api/auth/me'),

  forgotPassword: (payload: { email: string; badgeId?: string }) =>
    apiFetch<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  resetPassword: (payload: { email: string; code: string; newPassword: string }) =>
    apiFetch<{ ok: boolean; message: string }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getDashboard: () => apiFetch<DashboardMetrics>('/api/dashboard'),

  saveDetection: (payload: unknown) =>
    apiFetch<{ detection: DetectionRecord; violations: ViolationRecord[] }>('/api/detections', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getViolations: (params?: {
    search?: string;
    type?: string;
    status?: string;
    source?: string;
    dateFrom?: string;
    dateTo?: string;
    onlyViolations?: boolean;
  }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.type && params.type !== 'All') qs.set('type', params.type);
    if (params?.status && params.status !== 'All') qs.set('status', params.status);
    if (params?.source && params.source !== 'All') qs.set('source', params.source);
    if (params?.dateFrom) qs.set('dateFrom', params.dateFrom);
    if (params?.dateTo) qs.set('dateTo', params.dateTo);
    if (params?.onlyViolations) qs.set('onlyViolations', 'true');
    const query = qs.toString();
    return apiFetch<{ violations: ViolationRecord[] }>(
      `/api/violations${query ? `?${query}` : ''}`
    );
  },

  updateViolation: (
    id: string,
    payload: { reviewStatus?: string; vehiclePlate?: string; notes?: string }
  ) =>
    apiFetch<{ violation: ViolationRecord }>(`/api/violations/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteViolation: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/violations/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  explainDetection: (payload: unknown) =>
    apiFetch<{ explanation: string }>('/api/gemini/explain-detection', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeOffense: (payload: unknown) =>
    apiFetch<{
      motorcyclePatches: Array<{
        id: string;
        verifiedRiderCount: number;
        plateNumber: string;
        plateConfidence: number;
        riders: Array<{
          id: string;
          helmetStatus: 'helmet' | 'no_helmet' | 'uncertain';
          helmetConfidence: number;
          safetyGearStatus: 'adequate' | 'minimal' | 'uncertain';
          note?: string;
        }>;
      }>;
      assessment: Omit<OffenseAssessment, 'verificationSource'>;
    }>('/api/gemini/analyze-offense', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  chatWithAssistant: (messages: Array<{ role: 'user' | 'model'; text: string }>) =>
    apiFetch<{
      reply: string;
      contextSummary: {
        totalVehiclesDetected: number;
        totalHelmetViolations: number;
        pendingReviews: number;
      };
    }>('/api/gemini/chat', {
      method: 'POST',
      body: JSON.stringify({ messages }),
    }),

  getReports: () => apiFetch<{ reports: SafetyReport[] }>('/api/reports'),

  generateReport: (payload: {
    reportType: 'daily' | 'weekly' | 'monthly' | 'custom';
    startDate?: string;
    endDate?: string;
  }) =>
    apiFetch<{ report: SafetyReport }>('/api/reports/generate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getSettings: () => apiFetch<{ settings: SystemSettings }>('/api/settings'),

  updateSettings: (payload: Partial<SystemSettings>) =>
    apiFetch<{ settings: SystemSettings }>('/api/settings', {
      method: 'PUT',
      body: JSON.stringify(payload),
    }),

  getUsers: () => apiFetch<{ users: AuthUser[] }>('/api/users'),

  createUser: (payload: {
    name: string;
    email: string;
    password: string;
    role: 'admin' | 'officer' | 'analyst';
    badgeId: string;
    department: string;
  }) =>
    apiFetch<{ user: AuthUser }>('/api/users', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateUser: (
    id: number,
    payload: {
      role?: string;
      status?: string;
      newPassword?: string;
      department?: string;
      badgeId?: string;
    }
  ) =>
    apiFetch<{ user: AuthUser }>(`/api/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),

  deleteUser: (id: number) =>
    apiFetch<{ ok: boolean }>(`/api/users/${id}`, {
      method: 'DELETE',
    }),
};
