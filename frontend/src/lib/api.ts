// API Service for ESG Reporting App
// Full-featured API client for all backend endpoints

import { useAppStore } from '../store/appStore';
import { encodePathSegment } from './utils';

const FALLBACK_API_URL = 'http://localhost:2047/api/v1';

/** Only http(s) or safe root-relative same-origin API bases are accepted; VITE_* values are public build-time config. */
function resolveApiBaseUrl(raw: string | undefined): string {
  const candidate = raw?.trim() || FALLBACK_API_URL;
  if (candidate.startsWith('/') && !candidate.startsWith('//')) {
    return candidate.replace(/\/$/, '');
  }
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return FALLBACK_API_URL;
    return candidate.replace(/\/$/, '');
  } catch {
    return FALLBACK_API_URL;
  }
}

const API_BASE_URL = resolveApiBaseUrl(import.meta.env.VITE_API_URL);
const apiId = encodePathSegment;

// Types

/** Pagination block returned by list endpoints. */
export interface ApiPagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

/**
 * Common response envelope used by every call in this module.
 *
 * The backend answers with
 *   success: { success: true,  data?, message?, pagination?, meta? }
 *   error:   { success: false, error: { code, message, details? }, requestId? }
 * and `apiFetch` flattens the error branch so callers always read
 * `response.error` as a ready-to-display string (plus `errorCode` /
 * `details` / `requestId` / `status` when they need more).
 */
export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  pagination?: ApiPagination;
  meta?: Record<string, unknown>;
  error?: string;
  errorCode?: string;
  details?: unknown;
  requestId?: string;
  status?: number;
}

interface LoginCredentials {
  email: string;
  password: string;
}

interface RegisterData {
  email: string;
  password: string;
  name: string;
  company?: string;
  role?: string;
}

interface AuthUser {
  id: string;
  email: string;
  name: string;
  company?: string | null;
  role: string;
  mfaEnabled?: boolean;
  mfaRecommended?: boolean;
  /** True when an administrator requires MFA for this account and it is not set up yet. */
  mfaSetupRequired?: boolean;
}

export type LoginResponse =
  | {
      mfaRequired: true;
      mfaToken: string;
      user: Pick<AuthUser, 'id' | 'email' | 'name' | 'role'>;
    }
  | {
      mfaRequired?: false;
      user: AuthUser;
      token: string;
      refreshToken?: string;
    };

interface AuthResponse {
  user: AuthUser;
  token: string;
  refreshToken?: string;
}

export interface MeProfile extends AuthUser {
  createdAt?: string;
  updatedAt?: string;
  lastLogin?: string;
}

export interface ProjectMember {
  id: string;
  email: string;
  name: string;
  role: string;
  invitedAt?: string;
  acceptedAt?: string;
}

export interface SecurityAlert {
  id: string;
  alertType: string;
  severity: string;
  title: string;
  description?: string;
  userId?: string;
  projectId?: string;
  details?: unknown;
  ipAddress?: string;
  resolved: boolean;
  createdAt: string;
}

export interface SecuritySummary {
  unresolved: number;
  bySeverity: Record<string, number>;
  failedAuthLast24h: number;
  sensitiveReadsLast24h: number;
}

interface Activity {
  id?: string;
  projectId?: string;
  name: string;
  description?: string;
  scope: 'scope1' | 'scope2' | 'scope3';
  scope3Category?: string;
  activityType: string;
  quantity: number;
  unit: string;
  source?: string;
  tierLevel?: string;
  dataSource?: string;
  dataQualityScore?: string;
}

interface ReportGenerateOptions {
  projectId: string;
  type: string;
  standard?: string;
  format: string;
  startDate?: string;
  endDate?: string;
  options?: Record<string, boolean>;
}

const REQUEST_TIMEOUT_MS = 20000;

type ErrorPayload = { message?: unknown; error?: unknown; requestId?: unknown };
type ErrorBody = { code?: unknown; message?: unknown; details?: unknown };

const errorBody = (data: ErrorPayload): ErrorBody | null =>
  data?.error && typeof data.error === 'object' ? (data.error as ErrorBody) : null;

/** "field: message" summaries for validation details (first three only). */
function detailSummary(details: unknown): string {
  if (!Array.isArray(details)) return '';
  const parts = details
    .slice(0, 3)
    .map((item) => {
      if (!item || typeof item !== 'object') return '';
      const { field, message } = item as { field?: unknown; message?: unknown };
      if (typeof message !== 'string' || !message) return '';
      return typeof field === 'string' && field ? `${field}: ${message}` : message;
    })
    .filter(Boolean);
  return parts.length > 0 ? ` (${parts.join('; ')})` : '';
}

function errorText(data: ErrorPayload, status: number): string {
  const body = errorBody(data);
  if (typeof body?.message === 'string' && body.message) {
    return body.message + detailSummary(body.details);
  }
  if (typeof data?.error === 'string' && data.error) return data.error;
  if (typeof data?.message === 'string' && data.message) return data.message;
  return `HTTP error! status: ${status}`;
}

/** Flatten an error envelope into the shape every caller consumes. */
function failureFrom<T>(data: ErrorPayload, status: number): ApiResponse<T> {
  const body = errorBody(data);
  return {
    success: false,
    error: errorText(data, status),
    status,
    ...(typeof body?.code === 'string' ? { errorCode: body.code } : {}),
    ...(body?.details === undefined ? {} : { details: body.details }),
    ...(typeof data?.requestId === 'string' ? { requestId: data.requestId } : {}),
  };
}

type StoredAuth = { token: string | null; refreshToken: string | null };

const readStoredAuth = (): StoredAuth => {
  try {
    const storage = localStorage.getItem('esg-app-storage');
    if (storage) {
      const parsed = JSON.parse(storage);
      return {
        token: parsed.state?.token || null,
        refreshToken: parsed.state?.refreshToken || null,
      };
    }
  } catch {
    return { token: null, refreshToken: null };
  }
  return { token: null, refreshToken: null };
};

const getAuthToken = (): string | null => readStoredAuth().token;

const persistAuthTokens = (token: string, refreshToken?: string) => {
  const store = useAppStore.getState();
  store.setToken(token);
  if (refreshToken) store.setRefreshToken(refreshToken);
  try {
    const storage = localStorage.getItem('esg-app-storage');
    const parsed = storage ? JSON.parse(storage) : { state: {}, version: 0 };
    parsed.state = {
      ...parsed.state,
      token,
      ...(refreshToken ? { refreshToken } : {}),
    };
    localStorage.setItem('esg-app-storage', JSON.stringify(parsed));
  } catch {
    /* storage unavailable */
  }
};

const clearStoredSession = () => {
  useAppStore.getState().logout();
};

let refreshInFlight: Promise<string | null> | null = null;

async function refreshAccessToken(): Promise<string | null> {
  if (refreshInFlight) return refreshInFlight;
  refreshInFlight = (async () => {
    const { refreshToken } = readStoredAuth();
    if (!refreshToken) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
        credentials: 'omit',
        signal: controller.signal,
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok || !data?.data?.token) return null;
      persistAuthTokens(data.data.token, data.data.refreshToken);
      return data.data.token as string;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      refreshInFlight = null;
    }
  })();
  return refreshInFlight;
}

function linkAbortSignal(controller: AbortController, parentSignal?: AbortSignal | null) {
  if (!parentSignal) return;
  if (parentSignal.aborted) {
    controller.abort();
    return;
  }
  parentSignal.addEventListener('abort', () => controller.abort(), { once: true });
}

async function readResponseBody(response: Response): Promise<any> {
  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    return { success: response.ok, message: response.statusText };
  }
  return response.json().catch(() => ({}));
}

function networkErrorMessage(error: unknown): string {
  if (error instanceof Error && error.name === 'AbortError') return 'Request timed out';
  if (error instanceof Error) return error.message;
  return 'Network error occurred';
}

async function unauthorizedResponse<T>(endpoint: string, options: RequestInit): Promise<ApiResponse<T>> {
  const nextToken = await refreshAccessToken();
  if (nextToken) return apiFetch<T>(endpoint, options, 1);
  clearStoredSession();
  return {
    success: false,
    error: 'Session expired. Please sign in again.',
    errorCode: 'SESSION_EXPIRED',
    status: 401,
  };
}

async function httpFailure<T>(
  response: Response,
  data: ErrorPayload,
  isGet: boolean,
  endpoint: string,
  options: RequestInit,
  attempt: number,
): Promise<ApiResponse<T>> {
  if (isGet && response.status >= 500 && attempt === 0) {
    return apiFetch<T>(endpoint, options, attempt + 1);
  }
  return failureFrom<T>(data, response.status);
}

// Base fetch wrapper with auth, timeout, one GET retry, and one 401 refresh
type ApiFetchOptions = RequestInit & { timeoutMs?: number };

async function apiFetch<T = any>(
  endpoint: string,
  options: ApiFetchOptions = {},
  attempt = 0
): Promise<ApiResponse<T>> {
  const method = (options.method || 'GET').toUpperCase();
  const isGet = method === 'GET';
  const token = getAuthToken();
  const { timeoutMs, ...fetchOptions } = options;

  // JSON by default; FormData bodies need the browser to set the multipart boundary itself.
  const isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
  const headers: HeadersInit = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...options.headers,
  };

  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs ?? REQUEST_TIMEOUT_MS);
  linkAbortSignal(controller, fetchOptions.signal);

  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...fetchOptions,
      headers,
      credentials: 'omit',
      signal: controller.signal,
    });
    const data = await readResponseBody(response);

    if (response.status === 401 && attempt === 0 && !endpoint.startsWith('/auth/')) {
      return unauthorizedResponse<T>(endpoint, fetchOptions);
    }

    if (!response.ok) {
      return httpFailure<T>(response, data, isGet, endpoint, fetchOptions, attempt);
    }

    // Every endpoint answers with the common envelope; wrap anything that does not.
    return typeof data?.success === 'boolean' ? data : { success: true, data };
  } catch (error) {
    if (isGet && attempt === 0) {
      return apiFetch<T>(endpoint, options, attempt + 1);
    }
    return { success: false, error: networkErrorMessage(error) };
  } finally {
    clearTimeout(timer);
  }
}

// Raw fetch for file downloads
async function apiRawFetch(endpoint: string, options: RequestInit = {}): Promise<Response> {
  const token = getAuthToken();
  const headers: HeadersInit = { ...options.headers };
  if (token) {
    (headers as Record<string, string>)['Authorization'] = `Bearer ${token}`;
  }
  return fetch(`${API_BASE_URL}${endpoint}`, { ...options, headers, credentials: 'omit' });
}

// Auth API
export const authApi = {
  login: async (credentials: LoginCredentials): Promise<ApiResponse<LoginResponse>> => {
    return apiFetch<LoginResponse>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
  },
  
  register: async (data: RegisterData): Promise<ApiResponse<AuthResponse>> => {
    return apiFetch<AuthResponse>('/auth/register', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  },
  
  getCurrentUser: async (): Promise<ApiResponse<MeProfile>> => {
    return apiFetch<MeProfile>('/auth/me');
  },
  
  refreshToken: async (refreshToken: string): Promise<ApiResponse<{ token: string; refreshToken?: string }>> => {
    return apiFetch('/auth/refresh', {
      method: 'POST',
      body: JSON.stringify({ refreshToken }),
    });
  },

  updateProfile: async (data: { name?: string; company?: string }) =>
    apiFetch<{ id: string; name: string; company?: string }>('/auth/me', {
      method: 'PUT',
      body: JSON.stringify(data),
    }),

  changePassword: async (currentPassword: string, newPassword: string) =>
    apiFetch('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  logout: async () => apiFetch('/auth/logout', { method: 'POST' }),

  verifyMfa: async (mfaToken: string, code: string): Promise<ApiResponse<AuthResponse>> =>
    apiFetch<AuthResponse>('/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ mfaToken, code }),
    }),

  setupMfa: async (): Promise<ApiResponse<{ secret: string; otpauthUrl: string }>> =>
    apiFetch('/auth/mfa/setup', { method: 'POST' }),

  confirmMfa: async (code: string): Promise<ApiResponse<{ mfaEnabled: boolean; backupCodes: string[] }>> =>
    apiFetch('/auth/mfa/confirm', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),

  disableMfa: async (password: string, code: string) =>
    apiFetch('/auth/mfa/disable', {
      method: 'POST',
      body: JSON.stringify({ password, code }),
    }),

  regenerateBackupCodes: async (): Promise<ApiResponse<{ backupCodes: string[] }>> =>
    apiFetch('/auth/mfa/backup-codes', { method: 'POST' }),
};

// Projects API
export const projectsApi = {
  getAll: async (params?: { page?: number; limit?: number; status?: string; search?: string }) =>
    apiFetch(`/projects${params ? toQuery(params) : ''}`),
  getById: async (id: string) => apiFetch(`/projects/${apiId(id)}`),
  create: async (data: any) => apiFetch('/projects', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  update: async (id: string, data: any) => apiFetch(`/projects/${apiId(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  delete: async (id: string) => apiFetch(`/projects/${apiId(id)}`, {
    method: 'DELETE',
  }),

  getMembers: async (projectId: string): Promise<ApiResponse<ProjectMember[]>> =>
    apiFetch<ProjectMember[]>(`/projects/${apiId(projectId)}/members`),

  addMember: async (projectId: string, body: { email: string; role: string }) =>
    apiFetch(`/projects/${apiId(projectId)}/members`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateMember: async (projectId: string, memberId: string, body: { role: string }) =>
    apiFetch(`/projects/${apiId(projectId)}/members/${apiId(memberId)}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  removeMember: async (projectId: string, memberId: string) =>
    apiFetch(`/projects/${apiId(projectId)}/members/${apiId(memberId)}`, { method: 'DELETE' }),
};

export const securityApi = {
  getAlerts: async (params?: { page?: number; limit?: number; resolved?: boolean; severity?: string }) => {
    const query = new URLSearchParams();
    if (params?.page) query.append('page', String(params.page));
    if (params?.limit) query.append('limit', String(params.limit));
    if (params?.resolved !== undefined) query.append('resolved', String(params.resolved));
    if (params?.severity) query.append('severity', params.severity);
    const qs = query.toString() ? `?${query.toString()}` : '';
    return apiFetch<SecurityAlert[]>(`/security/alerts${qs}`);
  },

  getSummary: async (): Promise<ApiResponse<SecuritySummary>> => apiFetch<SecuritySummary>('/security/summary'),

  resolveAlert: async (id: string) =>
    apiFetch(`/security/alerts/${apiId(id)}/resolve`, { method: 'POST' }),
};

// Activities API
export const activitiesApi = {
  getByProject: async (projectId: string) => apiFetch(`/activities/project/${apiId(projectId)}`),
  create: async (data: any) => apiFetch('/activities', {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  createForProject: async (projectId: string, data: any) => apiFetch(`/activities/project/${apiId(projectId)}`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),
  update: async (id: string, data: any) => apiFetch(`/activities/${apiId(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),
  delete: async (id: string) => apiFetch(`/activities/${apiId(id)}`, {
    method: 'DELETE',
  }),
  getSummary: async (projectId: string) => apiFetch(`/activities/project/${apiId(projectId)}/summary`),
  export: async (projectId: string, format: string = 'csv') => {
    const token = getAuthToken();
    const response = await fetch(`${API_BASE_URL}/activities/project/${apiId(projectId)}/export?format=${apiId(format)}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      credentials: 'omit',
    });
    return response;
  },
};

// Calculations API
export const calculationsApi = {
  // Calculate all activities for a project
  calculateAll: async (projectId: string) => apiFetch(`/calculate/project/${apiId(projectId)}/all`, {
    method: 'POST',
  }),
  // Calculate a specific activity
  calculateActivity: async (projectId: string, activityId: string) => apiFetch(`/calculate/activity/${apiId(projectId)}/${apiId(activityId)}`, {
    method: 'POST',
  }),
  // Get project totals (scope 1/2/3 breakdown)
  getTotals: async (projectId: string) => apiFetch(`/calculate/project/${apiId(projectId)}/totals`),
  // Calculate CFP for project
  calculateCFP: async (projectId: string, options?: any) => apiFetch(`/calculate/project/${apiId(projectId)}/cfp`, {
    method: 'POST',
    body: JSON.stringify(options || {}),
  }),
  // Calculate CFO for project
  calculateCFO: async (projectId: string, options?: any) => apiFetch(`/calculate/project/${apiId(projectId)}/cfo`, {
    method: 'POST',
    body: JSON.stringify(options || {}),
  }),
  // Legacy: calculate (alias for calculateAll)
  calculate: async (projectId: string) => apiFetch(`/calculate/project/${apiId(projectId)}/all`, {
    method: 'POST',
  }),
  getHistory: async (projectId: string) => apiFetch(`/projects/${apiId(projectId)}/calculations`),
};

// Reports API
export const reportsApi = {
  // Get all reports for a project
  getByProject: async (projectId: string) => apiFetch(`/reports/project/${apiId(projectId)}`),

  // Get a single report
  getById: async (id: string) => apiFetch(`/reports/${apiId(id)}`),

  // Generate a new report
  generate: async (data: ReportGenerateOptions) => apiFetch('/reports/generate', {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  // Delete a report
  delete: async (id: string) => apiFetch(`/reports/${apiId(id)}`, {
    method: 'DELETE',
  }),

  // Download a report
  download: async (id: string, format: string) => {
    return apiRawFetch(`/reports/${apiId(id)}/download?format=${apiId(format)}`);
  },
};

// Emission Factors API
export const emissionFactorsApi = {
  // Search emission factors
  search: async (query: string) => apiFetch(`/emission-factors/search?q=${encodeURIComponent(query)}`),

  // Get all emission factors
  getAll: async (params?: { scope?: string; activityType?: string }) => {
    const queryParams = new URLSearchParams();
    if (params?.scope) queryParams.append('scope', params.scope);
    if (params?.activityType) queryParams.append('activityType', params.activityType);
    const query = queryParams.toString() ? `?${queryParams.toString()}` : '';
    return apiFetch(`/emission-factors${query}`);
  },

  // Get by ID
  getById: async (id: string) => apiFetch(`/emission-factors/${apiId(id)}`),

  // Get by scope
  getByScope: async (scope: string) => apiFetch(`/emission-factors/scope/${apiId(scope)}`),

  // Create custom emission factor
  create: async (data: any) => apiFetch('/emission-factors', {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  // Update emission factor
  update: async (id: string, data: any) => apiFetch(`/emission-factors/${apiId(id)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),

  // Delete emission factor
  delete: async (id: string) => apiFetch(`/emission-factors/${apiId(id)}`, {
    method: 'DELETE',
  }),

  // Get grid emission factors by region and year
  getGridFactor: async (region: string, year: number) =>
    apiFetch(`/emission-factors/grid/${encodeURIComponent(region)}/${year}`),

  // Lookup emission factor by activity type and unit
  lookup: async (activityType: string, unit: string, scope?: string) =>
    apiFetch('/emission-factors/lookup', {
      method: 'POST',
      body: JSON.stringify({ activityType, unit, scope }),
    }),
};

// Files API
export const filesApi = {
  // Upload a file
  upload: async (file: File, projectId?: string) => {
    const formData = new FormData();
    formData.append('file', file);
    if (projectId) formData.append('projectId', projectId);

    // Goes through apiFetch so uploads get the same auth refresh, timeout and error envelope
    return apiFetch('/files/upload', { method: 'POST', body: formData });
  },

  listByProject: async (projectId: string) => apiFetch(`/files/project/${apiId(projectId)}`),

  downloadTemplate: async (format: string) => apiRawFetch(`/files/template/${apiId(format)}`),

  // Get file info
  getById: async (id: string) => apiFetch(`/files/${apiId(id)}`),

  // Download a file
  download: async (id: string) => apiRawFetch(`/files/${apiId(id)}/download`),

  // Parse uploaded file (CSV/Excel)
  parse: async (id: string, options?: { headerRow?: number; sheetName?: string }) =>
    apiFetch(`/files/${apiId(id)}/parse`, {
      method: 'POST',
      body: JSON.stringify(options || {}),
    }),

  // Delete a file
  delete: async (id: string) => apiFetch(`/files/${apiId(id)}`, {
    method: 'DELETE',
  }),

  // Import parsed data as activities
  importAsActivities: async (id: string, projectId: string, mappings: Record<string, string>) =>
    apiFetch(`/files/${apiId(id)}/import`, {
      method: 'POST',
      body: JSON.stringify({ projectId, mappings }),
    }),
};

// Audit Logs API
export const auditLogsApi = {
  getAll: async (params?: { projectId?: string; userId?: string; action?: string; limit?: number }) => {
    if (!params?.projectId) {
      return { success: false, error: 'Select a project to view its audit log.' };
    }
    const queryParams = new URLSearchParams();
    if (params.userId) queryParams.append('userId', params.userId);
    if (params.action) queryParams.append('action', params.action);
    if (params.limit) queryParams.append('limit', params.limit.toString());
    const query = queryParams.toString() ? `?${queryParams.toString()}` : '';
    return apiFetch(`/audit-logs/project/${apiId(params.projectId)}${query}`);
  },

  getByProject: async (projectId: string) => apiFetch(`/audit-logs/project/${apiId(projectId)}`),
};

// Signatures API
export const signaturesApi = {
  sign: async (
    reportId: string,
    data: { signerName: string; signerTitle: string; signerOrganization: string; signatureType?: string; comments?: string }
  ) =>
    apiFetch('/signatures/sign', {
      method: 'POST',
      body: JSON.stringify({ reportId, signatureType: data.signatureType || 'approval', ...data }),
    }),

  getByProject: async (projectId: string) => apiFetch(`/signatures/project/${apiId(projectId)}`),

  verify: async (reportId: string) => apiFetch(`/signatures/${apiId(reportId)}/verify`),
};

// Standards API
export const standardsApi = {
  // Get all supported standards
  getAll: async () => apiFetch('/standards'),

  // Get standard details
  getById: async (standardId: string) => apiFetch(`/standards/${apiId(standardId)}`),
};

// ESG Goals API
export const goalsApi = {
  // Get all goals for a project
  getAll: async (projectId: string, params?: { status?: string; category?: string; scope?: string }) => {
    const queryParams = new URLSearchParams();
    if (params?.status) queryParams.append('status', params.status);
    if (params?.category) queryParams.append('category', params.category);
    if (params?.scope) queryParams.append('scope', params.scope);
    const query = queryParams.toString() ? `?${queryParams.toString()}` : '';
    return apiFetch(`/goals/project/${apiId(projectId)}${query}`);
  },

  // Get goals summary
  getSummary: async (projectId: string) => apiFetch(`/goals/project/${apiId(projectId)}/summary`),

  // Get single goal
  getById: async (projectId: string, goalId: string) => apiFetch(`/goals/project/${apiId(projectId)}/${apiId(goalId)}`),

  // Create a goal
  create: async (projectId: string, data: any) => apiFetch(`/goals/project/${apiId(projectId)}`, {
    method: 'POST',
    body: JSON.stringify(data),
  }),

  // Update a goal
  update: async (projectId: string, goalId: string, data: any) => apiFetch(`/goals/project/${apiId(projectId)}/${apiId(goalId)}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  }),

  // Update goal progress from emissions
  updateProgress: async (projectId: string, goalId: string) => apiFetch(`/goals/project/${apiId(projectId)}/${apiId(goalId)}/progress`, {
    method: 'POST',
  }),

  // Bulk update all goals progress
  bulkUpdateProgress: async (projectId: string) => apiFetch(`/goals/project/${apiId(projectId)}/bulk-progress`, {
    method: 'POST',
  }),

  // Delete a goal
  delete: async (projectId: string, goalId: string) => apiFetch(`/goals/project/${apiId(projectId)}/${apiId(goalId)}`, {
    method: 'DELETE',
  }),
};

export const dataSourcesApi = {
  list: async (projectId: string) => apiFetch(`/data-sources/${apiId(projectId)}`),
  get: async (projectId: string, id: string) => apiFetch(`/data-sources/${apiId(projectId)}/${apiId(id)}`),
  create: async (projectId: string, data: Record<string, unknown>) =>
    apiFetch(`/data-sources/${apiId(projectId)}`, { method: 'POST', body: JSON.stringify(data) }),
  update: async (projectId: string, id: string, data: Record<string, unknown>) =>
    apiFetch(`/data-sources/${apiId(projectId)}/${apiId(id)}`, { method: 'PUT', body: JSON.stringify(data) }),
  remove: async (projectId: string, id: string) =>
    apiFetch(`/data-sources/${apiId(projectId)}/${apiId(id)}`, { method: 'DELETE' }),
  sync: async (projectId: string, id: string) =>
    apiFetch(`/data-sources/${apiId(projectId)}/${apiId(id)}/sync`, { method: 'POST' }),
  testConnection: async (type: string, config: Record<string, unknown>) =>
    apiFetch('/data-sources/test-connection', {
      method: 'POST',
      body: JSON.stringify({ type, config }),
    }),
};

// Clean Air Act — PM2.5 & PM10 API
export const particulatesApi = {
  getStandards: async () => apiFetch('/particulates/standards'),
  estimate: async (payload: Record<string, unknown>) =>
    apiFetch('/particulates/estimate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  getProjectSummary: async (projectId: string) =>
    apiFetch(`/particulates/project/${apiId(projectId)}/summary`),
  calculateProjectAll: async (projectId: string, controlTechnology?: string) =>
    apiFetch(`/particulates/project/${apiId(projectId)}/calculate-all`, {
      method: 'POST',
      body: JSON.stringify(controlTechnology ? { controlTechnology } : {}),
    }),
  listMeasurements: async (projectId: string) =>
    apiFetch(`/particulates/project/${apiId(projectId)}/measurements`),
  createMeasurement: async (projectId: string, data: Record<string, unknown>) =>
    apiFetch(`/particulates/project/${apiId(projectId)}/measurements`, {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  importMeasurements: async (projectId: string, measurements: Array<Record<string, unknown>>) =>
    apiFetch(`/particulates/project/${apiId(projectId)}/measurements/import`, {
      method: 'POST',
      body: JSON.stringify({ measurements }),
    }),
  deleteMeasurement: async (projectId: string, measurementId: string) =>
    apiFetch(`/particulates/project/${apiId(projectId)}/measurements/${apiId(measurementId)}`, {
      method: 'DELETE',
    }),
};

// ---------------------------------------------------------------------------
// Settings & administration
// ---------------------------------------------------------------------------

export interface ThemeSettings {
  mode: 'light' | 'dark' | 'system';
  accent: 'teal' | 'ocean' | 'forest' | 'sunset' | 'violet' | 'rose';
  brandColor: string | null;
  density: 'compact' | 'comfortable' | 'spacious';
  animations: boolean;
}

export interface ThemeBundle {
  organization: ThemeSettings;
  user: Partial<ThemeSettings> | null;
  effective: ThemeSettings;
}

export interface DatabaseOptions {
  statementTimeoutMs: number;
  slowQueryThresholdMs: number;
}

export interface LlmSettings {
  provider: 'none' | 'openai' | 'azure' | 'ollama' | 'custom';
  model: string;
  baseUrl: string;
  /** Never returned by the API; send a new value to replace, null to clear. */
  apiKey?: string | null;
  apiKeyConfigured: boolean;
  apiKeyMasked: string | null;
  temperature: number;
  maxTokens: number;
  timeoutMs: number;
  embeddingModel: string;
  embeddingDimensions: number;
}

export interface CacheSettings {
  enabled: boolean;
  defaultTtlSeconds: number;
}

export interface PasswordPolicy {
  minLength: number;
  requireLowercase: boolean;
  requireUppercase: boolean;
  requireDigit: boolean;
  requireSpecial: boolean;
}

export interface SecuritySettings {
  passwordPolicy: PasswordPolicy;
  accessTokenExpiresIn: string;
  refreshTokenExpiresIn: string;
  mfaEnforcement: 'off' | 'privileged' | 'all';
}

export interface SettingsSections {
  theme: ThemeSettings;
  database: DatabaseOptions;
  llm: LlmSettings;
  cache: CacheSettings;
  security: SecuritySettings;
}
export type SettingsSectionName = keyof SettingsSections;

export interface ComponentHealth {
  status: 'up' | 'down' | 'disabled';
  latencyMs: number | null;
  detail?: string;
}

export interface SystemHealth {
  status: 'healthy' | 'degraded' | 'unhealthy';
  checkedAt: string;
  components: { database: ComponentHealth; cache: ComponentHealth };
  process: {
    uptimeSeconds: number;
    rssMb: number;
    heapUsedMb: number;
    heapTotalMb: number;
    cpuCount: number;
    loadAverage: number[];
    freeMemoryMb: number;
    totalMemoryMb: number;
  };
}

export interface AppInfo {
  name: string;
  version: string;
  environment: string;
  nodeVersion: string;
  platform: string;
  commit: string | null;
  startedAt: string;
  uptimeSeconds: number;
  standards: string[];
}

export interface SecurityOverview {
  passwordPolicy: PasswordPolicy;
  session: { accessTokenExpiresIn: string; refreshTokenExpiresIn: string };
  mfa: { enforcement: 'off' | 'privileged' | 'all'; enabledUsers: number; activeUsers: number };
  rateLimit: {
    windowMs: number;
    maxRequests: number;
    authMax: number;
    mfaMax: number;
    editable: boolean;
    note: string;
  };
  cors: { allowedOrigins: string[]; editable: boolean };
  audit: { retentionDays: number };
  trustProxy: boolean;
  unresolvedAlerts: number | null;
  settings?: SecuritySettings;
}

export interface AdminOverview {
  app: AppInfo;
  health: SystemHealth;
  security: SecurityOverview;
}

export interface DatabaseStatus {
  status: 'connected' | 'unreachable';
  latencyMs: number;
  error?: string;
  connection: {
    host: string | null;
    port: number | null;
    database: string | null;
    user: string | null;
    password: string | null;
    ssl: boolean;
  };
  pool: { min: number; max: number; total: number; idle: number; waiting: number };
  server: {
    version?: string;
    sizeMb?: number;
    activeConnections?: number;
    maxConnections?: number;
    error?: string;
  };
  options: DatabaseOptions;
}

export interface CacheStats {
  connected: boolean;
  enabled: boolean;
  defaultTtlSeconds: number;
  error?: string;
  version?: string | null;
  uptimeSeconds?: number;
  usedMemory?: string | null;
  connectedClients?: number;
  totalKeys?: number;
  hits?: number;
  misses?: number;
  hitRatePercent?: number | null;
  namespaces?: Record<string, number>;
  namespacesTruncated?: boolean;
  clearableScopes: string[];
}

export interface TestResult {
  ok: boolean;
  message: string;
  latencyMs: number;
  provider?: string;
  status?: number;
  modelCount?: number | null;
}

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  company: string | null;
  role: string;
  isActive: boolean;
  mfaEnabled: boolean;
  lastLogin: string | null;
  createdAt: string;
}

export interface SystemAuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  details: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
  userEmail: string | null;
  userName: string | null;
}

const toQuery = (params: Record<string, string | number | boolean | undefined | null>): string => {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') query.append(key, String(value));
  }
  const text = query.toString();
  return text ? `?${text}` : '';
};

/** Per-user settings (any signed-in user). */
export const settingsApi = {
  getTheme: async (): Promise<ApiResponse<ThemeBundle>> => apiFetch<ThemeBundle>('/settings/theme'),
  updateTheme: async (prefs: Partial<ThemeSettings>): Promise<ApiResponse<ThemeBundle>> =>
    apiFetch<ThemeBundle>('/settings/theme', { method: 'PUT', body: JSON.stringify(prefs) }),
  resetTheme: async (): Promise<ApiResponse<ThemeBundle>> =>
    apiFetch<ThemeBundle>('/settings/theme', { method: 'DELETE' }),
};

/** Administration API (owner/admin only; the server enforces this too). */
export const adminApi = {
  overview: async (): Promise<ApiResponse<AdminOverview>> => apiFetch<AdminOverview>('/admin/overview'),
  health: async (): Promise<ApiResponse<SystemHealth>> => apiFetch<SystemHealth>('/admin/health'),

  getSettings: async (): Promise<ApiResponse<SettingsSections>> => apiFetch<SettingsSections>('/admin/settings'),
  getSection: async <K extends SettingsSectionName>(section: K): Promise<ApiResponse<SettingsSections[K]>> =>
    apiFetch<SettingsSections[K]>(`/admin/settings/${apiId(section)}`),
  updateSection: async <K extends SettingsSectionName>(
    section: K,
    patch: Record<string, unknown>
  ): Promise<ApiResponse<SettingsSections[K]>> =>
    apiFetch<SettingsSections[K]>(`/admin/settings/${apiId(section)}`, { method: 'PUT', body: JSON.stringify(patch) }),

  database: async (): Promise<ApiResponse<DatabaseStatus>> => apiFetch<DatabaseStatus>('/admin/database'),
  testDatabase: async (): Promise<ApiResponse<TestResult>> =>
    apiFetch<TestResult>('/admin/database/test', { method: 'POST' }),

  testLlm: async (body: { provider?: string; baseUrl?: string; apiKey?: string | null } = {}): Promise<ApiResponse<TestResult>> =>
    apiFetch<TestResult>('/admin/llm/test', { method: 'POST', body: JSON.stringify(body) }),

  cache: async (): Promise<ApiResponse<CacheStats>> => apiFetch<CacheStats>('/admin/cache'),
  clearCache: async (scope: string): Promise<ApiResponse<{ scope: string; deleted: number }>> =>
    apiFetch('/admin/cache/clear', { method: 'POST', body: JSON.stringify({ scope }) }),
  cleanupEmbeddingCache: async (): Promise<ApiResponse<unknown>> =>
    apiFetch('/embeddings/cache/cleanup', { method: 'POST' }),

  security: async (): Promise<ApiResponse<SecurityOverview>> => apiFetch<SecurityOverview>('/admin/security'),
  auditLogs: async (params: { page?: number; limit?: number; action?: string; entityType?: string; search?: string } = {}) =>
    apiFetch<SystemAuditEntry[]>(`/admin/audit-logs${toQuery(params)}`),

  users: async (params: { page?: number; limit?: number; search?: string; role?: string; status?: string } = {}) =>
    apiFetch<AdminUser[]>(`/admin/users${toQuery(params)}`),
  inviteUser: async (body: { email: string; name: string; role: string; company?: string }) =>
    apiFetch<{ user: AdminUser; temporaryPassword: string }>('/admin/users', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateUser: async (id: string, patch: { role?: string; isActive?: boolean }) =>
    apiFetch<AdminUser>(`/admin/users/${apiId(id)}`, { method: 'PATCH', body: JSON.stringify(patch) }),
  resetPassword: async (id: string) =>
    apiFetch<{ temporaryPassword: string }>(`/admin/users/${apiId(id)}/reset-password`, { method: 'POST' }),
};
const AGENT_TIMEOUT_MS = 130_000;

export interface AgentStatus {
  configured: boolean;
  provider: string;
  model: string | null;
  source: string;
}

export interface AgentMeta {
  llmUsed: boolean;
  source: 'llm' | 'fallback';
  provider: string | null;
  model: string | null;
  advisory: true;
  signed: false;
  submitted: false;
  reason?: string;
}

export interface AgentMetrics {
  totalEmissionsKg: number;
  calculatedCount: number;
  pendingCount: number;
  activityCount: number;
  byScope: Array<{ scope: string; emissionsKg: number; activityCount: number }>;
  byCategory: Array<{ category: string; emissionsKg: number; activityCount: number }>;
  byYear: Array<{ period: string; scope1: number; scope2: number; scope3: number; total: number }>;
  byMonth: Array<{ period: string; scope1: number; scope2: number; scope3: number; total: number }>;
}

export interface AgentAnswer {
  content: string;
  metrics?: AgentMetrics;
  quality?: {
    gaps: string[];
    missingFactors: Array<{ id: string; name: string; scope: string }>;
    uncalculated: Array<{ id: string; name: string; status: string }>;
    outliers: Array<{ id: string; name: string; emissionsKg: number; zScore: number }>;
  };
  project?: { id: string; name: string; reportingYear: number };
  sessionId?: string;
  meta: AgentMeta;
  format?: string;
  formatted?: { content: string; mimeType: string; encoding: 'utf8' | 'base64'; filename: string };
}

export const agentApi = {
  status: async (): Promise<ApiResponse<AgentStatus>> =>
    apiFetch<AgentStatus>('/agent/status'),
  chat: async (body: {
    message: string;
    projectId?: string;
    sessionId?: string;
    history?: Array<{ role: 'user' | 'assistant'; content: string }>;
  }): Promise<ApiResponse<AgentAnswer>> =>
    apiFetch<AgentAnswer>('/agent/chat', { method: 'POST', body: JSON.stringify(body), timeoutMs: AGENT_TIMEOUT_MS }),
  trends: async (body: { projectId: string; question?: string }): Promise<ApiResponse<AgentAnswer>> =>
    apiFetch<AgentAnswer>('/agent/trends', { method: 'POST', body: JSON.stringify(body), timeoutMs: AGENT_TIMEOUT_MS }),
  analyze: async (body: { projectId: string; question?: string }): Promise<ApiResponse<AgentAnswer>> =>
    apiFetch<AgentAnswer>('/agent/analyze', { method: 'POST', body: JSON.stringify(body), timeoutMs: AGENT_TIMEOUT_MS }),
  generateReport: async (body: {
    projectId: string;
    tone?: 'executive' | 'auditor' | 'operations' | 'technical';
    language?: string;
    wording?: string;
    format?: 'markdown' | 'text' | 'json' | 'csv' | 'pdf' | 'excel';
  }): Promise<ApiResponse<AgentAnswer>> =>
    apiFetch<AgentAnswer>('/agent/reports/generate', { method: 'POST', body: JSON.stringify(body), timeoutMs: AGENT_TIMEOUT_MS }),
};

// Health check
export const healthCheck = async (): Promise<boolean> => {
  try {
    const baseUrl = API_BASE_URL.replace(/\/api\/v1$/, '');
    const response = await fetch(`${baseUrl}/health`, { credentials: 'omit' });
    return response.ok;
  } catch {
    return false;
  }
};

// Export all APIs
export default {
  auth: authApi,
  security: securityApi,
  projects: projectsApi,
  activities: activitiesApi,
  calculations: calculationsApi,
  reports: reportsApi,
  emissionFactors: emissionFactorsApi,
  files: filesApi,
  auditLogs: auditLogsApi,
  signatures: signaturesApi,
  standards: standardsApi,
  goals: goalsApi,
  dataSources: dataSourcesApi,
  particulates: particulatesApi,
  settings: settingsApi,
  admin: adminApi,
  agent: agentApi,
  healthCheck,
};
