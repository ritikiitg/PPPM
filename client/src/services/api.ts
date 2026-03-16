const BASE_URL = import.meta.env.VITE_API_URL || '/api/v1';

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

// In-memory access token (not stored in localStorage per security requirements)
let accessToken: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  accessToken = token;
}

export function getAccessToken(): string | null {
  return accessToken;
}

// ---- Refresh Token (via HttpOnly cookie — automatic) ----
async function refreshAccessToken(): Promise<string | null> {
  try {
    const res = await fetch(`${BASE_URL}/auth/refresh`, {
      method: 'POST',
      credentials: 'include', // sends the HttpOnly cookie
    });
    if (!res.ok) {
      accessToken = null;
      return null;
    }
    const data = await res.json();
    accessToken = data.data.accessToken;
    return accessToken;
  } catch {
    accessToken = null;
    return null;
  }
}

// Deduplicated refresh — prevents multiple simultaneous refresh calls
async function ensureAccessToken(): Promise<string | null> {
  if (accessToken) return accessToken;
  if (refreshPromise) return refreshPromise;
  refreshPromise = refreshAccessToken().finally(() => { refreshPromise = null; });
  return refreshPromise;
}

// ---- Core API Fetcher ----
async function apiFetch<T>(
  path: string,
  options: RequestInit = {},
  retry = true,
): Promise<T> {
  const token = await ensureAccessToken();

  const headers: Record<string, string> = {
    ...((options.headers as Record<string, string>) || {}),
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  // Don't set Content-Type for FormData (browser sets multipart boundary)
  if (!(options.body instanceof FormData)) {
    headers['Content-Type'] = headers['Content-Type'] || 'application/json';
  }

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers,
    credentials: 'include', // always send cookies
  });

  // Handle 401 — try refresh once
  if (res.status === 401 && retry) {
    accessToken = null;
    const newToken = await refreshAccessToken();
    if (newToken) {
      return apiFetch<T>(path, options, false);
    }
    // If refresh also failed, clear everything
    throw new ApiError('Session expired. Please sign in again.', 401);
  }

  const data = await res.json();

  if (!res.ok) {
    throw new ApiError(data.message || 'Request failed', res.status);
  }

  return data;
}

// ---- Auth API ----
export const authApi = {
  signup: (email: string, password: string, name?: string, captchaToken?: string) =>
    apiFetch<{ success: boolean; data: { user: any; accessToken: string } }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, name, captchaToken }),
    }, false),

  signin: (email: string, password: string, rememberMe = false, captchaToken?: string) =>
    apiFetch<{ success: boolean; data: { user: any; accessToken: string } }>('/auth/signin', {
      method: 'POST',
      body: JSON.stringify({ email, password, rememberMe, captchaToken }),
    }, false),

  guest: (captchaToken?: string) =>
    apiFetch<{ success: boolean; data: { user: any; accessToken: string } }>('/auth/guest', {
      method: 'POST',
      body: JSON.stringify({ captchaToken }),
    }, false),

  google: (idToken: string, captchaToken?: string) =>
    apiFetch<{ success: boolean; data: { user: any; accessToken: string } }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken, captchaToken }),
    }, false),

  logout: () =>
    apiFetch('/auth/logout', { method: 'POST' }).catch(() => {}),

  forgotPassword: (email: string) =>
    apiFetch<{ success: boolean; message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }, false),

  verifyOtp: (email: string, otp: string, purpose: string) =>
    apiFetch<{ success: boolean; data: { valid: boolean } }>('/auth/verify-otp', {
      method: 'POST',
      body: JSON.stringify({ email, otp, purpose }),
    }, false),

  resetPassword: (email: string, otp: string, newPassword: string) =>
    apiFetch<{ success: boolean; message: string }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ email, otp, newPassword }),
    }, false),

  changePassword: (currentPassword: string, newPassword: string) =>
    apiFetch<{ success: boolean; message: string }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),

  refresh: () => refreshAccessToken(),
};

// ---- Capsule API ----
export const capsuleApi = {
  list: (page = 1, limit = 20) =>
    apiFetch<{ success: boolean; data: { capsules: any[]; total: number } }>(`/capsules?page=${page}&limit=${limit}`),

  get: (id: string) =>
    apiFetch<{ success: boolean; data: { capsule: any } }>(`/capsules/${id}`),

  create: (data: { title?: string; language?: string }) =>
    apiFetch<{ success: boolean; data: { capsule: any } }>('/capsules', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  toggleFavorite: (id: string) =>
    apiFetch<{ success: boolean; data: { isFavorite: boolean } }>(`/capsules/${id}/favorite`, {
      method: 'PATCH',
    }),

  delete: (id: string) =>
    apiFetch<{ success: boolean }>(`/capsules/${id}`, { method: 'DELETE' }),

  getBoost: () =>
    apiFetch<{ success: boolean; data: { capsule: any } }>('/capsules/boost'),

  uploadMedia: (capsuleId: string, file: File) => {
    const formData = new FormData();
    formData.append('file', file);
    return apiFetch<{ success: boolean; data: { assetId: string } }>(`/capsules/${capsuleId}/media`, {
      method: 'POST',
      body: formData,
    });
  },

  generate: (capsuleId: string, data?: { memoryText?: string; conversationContext?: string; locale?: string }) =>
    apiFetch<{ success: boolean; data: { capsuleId: string; jobId: string; status: string; reused: boolean } }>(`/capsules/${capsuleId}/generate`, {
      method: 'POST',
      body: JSON.stringify(data || {}),
    }),

  getGenerationJob: (jobId: string) =>
    apiFetch<{
      success: boolean;
      data: {
        job: {
          jobId: string;
          capsuleId: string;
          status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED';
          stage: 'UPLOADING' | 'UNDERSTANDING' | 'PLANNING' | 'GENERATING' | 'FINALIZING';
          progress: number;
          etaSeconds: number;
          message: string;
          error?: string;
          result?: { title: string; narrative: any; actionPrompts: string[]; summary: string };
        };
      };
    }>(`/capsules/jobs/${jobId}`),

  converse: (capsuleId: string, memoryText: string, history: { role: string; text: string }[]) =>
    apiFetch<{ success: boolean; data: { response: string } }>(`/capsules/${capsuleId}/converse`, {
      method: 'POST',
      body: JSON.stringify({ memoryText, history }),
    }),
};

// ---- User API ----
export const userApi = {
  getProfile: () =>
    apiFetch<{ success: boolean; data: { user: any } }>('/users/profile'),

  updateProfile: (updates: Record<string, unknown>) =>
    apiFetch<{ success: boolean }>('/users/profile', {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  getSessions: () =>
    apiFetch<{ success: boolean; data: { sessions: any[] } }>('/users/sessions'),

  revokeSession: (id: string) =>
    apiFetch<{ success: boolean }>(`/users/sessions/${id}`, { method: 'DELETE' }),

  revokeAllSessions: () =>
    apiFetch<{ success: boolean }>('/users/sessions', { method: 'DELETE' }),

  requestDeletion: () =>
    apiFetch<{ success: boolean }>('/users/account/delete', { method: 'POST' }),

  cancelDeletion: () =>
    apiFetch<{ success: boolean }>('/users/account/cancel-delete', { method: 'POST' }),
};

// ---- Reminder API ----
export const reminderApi = {
  list: () =>
    apiFetch<{ success: boolean; data: { reminders: any[] } }>('/reminders'),

  create: (data: { messageType: string; scheduledAt?: string; rrule?: string }) =>
    apiFetch<{ success: boolean; data: { reminder: any } }>('/reminders', {
      method: 'POST',
      body: JSON.stringify(data),
    }),

  update: (id: string, updates: { enabled?: boolean; snoozedUntil?: string }) =>
    apiFetch<{ success: boolean }>(`/reminders/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }),

  delete: (id: string) =>
    apiFetch<{ success: boolean }>(`/reminders/${id}`, { method: 'DELETE' }),

  getPreferences: () =>
    apiFetch<{ success: boolean; data: { preferences: any } }>('/reminders/preferences'),

  updatePreferences: (prefs: any) =>
    apiFetch<{ success: boolean; data: { preferences: any } }>('/reminders/preferences', {
      method: 'PATCH',
      body: JSON.stringify(prefs),
    }),

  getSmartSuggestion: () =>
    apiFetch<{ success: boolean; data: { suggestion: any } }>('/reminders/smart'),
};

// ---- Support API ----
export const supportApi = {
  chat: (message: string, history: any[]) =>
    apiFetch<{ success: boolean; data: { response: string; escalated: boolean } }>('/support/chat', {
      method: 'POST',
      body: JSON.stringify({ message, history }),
    }),

  escalate: (message: string, history: any[]) =>
    apiFetch<{ success: boolean; data: { ticketId: string } }>('/support/escalate', {
      method: 'POST',
      body: JSON.stringify({ message, history }),
    }),
};

export default apiFetch;
