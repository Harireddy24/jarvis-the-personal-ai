const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL ||
  (import.meta.env.DEV ? '/api' : 'http://localhost:8000/api')
).replace(/\/$/, '');

const TOKEN_KEY = 'jarvis_jwt_token';
const USER_CACHE_KEY = 'jarvis_cached_user';

export function getStoredToken() {
  return localStorage.getItem(TOKEN_KEY) || sessionStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token, remember = true) {
  localStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(TOKEN_KEY);
  if (token) {
    if (remember) {
      localStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.setItem(TOKEN_KEY, token);
    }
  }
}

export function getCachedUser() {
  try {
    const raw =
      localStorage.getItem(USER_CACHE_KEY) ||
      sessionStorage.getItem(USER_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function setCachedUser(user, remember = true) {
  localStorage.removeItem(USER_CACHE_KEY);
  sessionStorage.removeItem(USER_CACHE_KEY);
  if (user) {
    const serialized = JSON.stringify(user);
    if (remember) {
      localStorage.setItem(USER_CACHE_KEY, serialized);
    } else {
      sessionStorage.setItem(USER_CACHE_KEY, serialized);
    }
  }
}

function formatErrorDetail(data, status) {
  if (typeof data === 'object' && data !== null) {
    if (Array.isArray(data.detail)) {
      return data.detail
        .map((item) => {
          const field = Array.isArray(item.loc)
            ? item.loc[item.loc.length - 1]
            : '';
          return field ? `${field}: ${item.msg}` : item.msg;
        })
        .join(' | ');
    }
    if (typeof data.detail === 'string') return data.detail;
    if (typeof data.message === 'string') return data.message;
    return JSON.stringify(data);
  }
  if (typeof data === 'string' && data.trim()) {
    if (status === 502 || status === 503 || status === 504 || data.includes('ECONNREFUSED')) {
      return 'Backend server on port 8000 is offline or unreachable. Run start_jarvis.bat or start FastAPI on port 8000.';
    }
    return data;
  }
  if (status === 502 || status === 503 || status === 504) {
    return 'Backend server on port 8000 is offline or unreachable. Run start_jarvis.bat or start FastAPI on port 8000.';
  }
  if (status === 500) {
    return 'Backend server returned an unexpected error (500). Check the FastAPI terminal logs.';
  }
  return `Request failed with status ${status}`;
}

async function fetchWithRetry(url, fetchOptions, canRetry = true) {
  let lastNetworkErr;
  const maxAttempts = canRetry ? 2 : 1;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 90000);
    try {
      const response = await fetch(url, {
        ...fetchOptions,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      // Retry once on transient 502/503/504 during brief server restarts
      if (
        attempt < maxAttempts &&
        (response.status === 502 || response.status === 503 || response.status === 504)
      ) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
      return response;
    } catch (err) {
      clearTimeout(timeoutId);
      lastNetworkErr = err;
      if (err?.name === 'AbortError') {
        throw new Error('Request timed out after 90 seconds. Check your backend or network connection.');
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 700));
        continue;
      }
    }
  }

  throw new Error(
    `Cannot connect to backend API (${API_BASE_URL}). ` +
      `Reason: ${lastNetworkErr?.message || 'Network/CORS error'}. ` +
      `Make sure FastAPI is running on port 8000.`
  );
}

async function request(path, options = {}) {
  const token = getStoredToken();
  const headers = { ...(options.headers || {}) };

  if (!(options.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const method = (options.method || 'GET').toUpperCase();
  const canRetry = method === 'GET' || path === '/health';
  const response = await fetchWithRetry(
    `${API_BASE_URL}${path}`,
    { ...options, headers },
    canRetry
  );

  if (response.status === 204) {
    return null;
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json()
    : await response.text();

  if (!response.ok) {
    if (response.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/register')) {
      window.dispatchEvent(new Event('jarvis:unauthorized'));
    }
    const err = new Error(formatErrorDetail(data, response.status));
    err.status = response.status;
    if (response.status === 502 || response.status === 503 || response.status === 504) {
      window.dispatchEvent(new CustomEvent('jarvis:backend-offline', { detail: err.message }));
    }
    throw err;
  }

  window.dispatchEvent(new Event('jarvis:backend-online'));
  return data;
}

export const api = {
  // System
  health: () => request('/health'),
  mobileAccessInfo: () => request('/system/mobile-access'),

  // Auth
  register: (payload) =>
    request('/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  login: (payload) =>
    request('/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => request('/auth/logout', { method: 'POST' }),
  forgotPassword: (email) =>
    request('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  resetPassword: ({ email, token, verificationCode, newPassword }) =>
    request('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({
        email: email || null,
        token: token || null,
        verification_code: verificationCode || null,
        new_password: newPassword,
      }),
    }),
  sendChangePasswordCode: () =>
    request('/auth/change-password/send-code', { method: 'POST' }),
  changePassword: ({ verificationCode, currentPassword, newPassword }) =>
    request('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        verification_code: verificationCode,
        current_password: currentPassword || null,
        new_password: newPassword,
      }),
    }),
  googleConfig: () => request('/auth/google/config'),
  googleLogin: (credential) =>
    request('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    }),
  sendEmailLoginOtp: (email) =>
    request('/auth/email-otp/send', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),
  verifyEmailLoginOtp: ({ email, verificationCode, fullName }) =>
    request('/auth/email-otp/verify', {
      method: 'POST',
      body: JSON.stringify({
        email,
        verification_code: verificationCode,
        full_name: fullName || null,
      }),
    }),
  me: () => request('/auth/me'),
  updatePreferences: (payload) =>
    request('/auth/preferences', { method: 'PUT', body: JSON.stringify(payload) }),
  enrollFace: (descriptors) =>
    request('/auth/face/enroll', {
      method: 'POST',
      body: JSON.stringify({ descriptors }),
    }),
  disableFace: () => request('/auth/face', { method: 'DELETE' }),
  faceLogin: ({ descriptor, email = null, rememberMe = true }) =>
    request('/auth/face/login', {
      method: 'POST',
      body: JSON.stringify({
        descriptor,
        email: email || null,
        remember_me: rememberMe,
      }),
    }),

  // Assistant & Conversations
  chat: (payload) =>
    request('/assistant/chat', { method: 'POST', body: JSON.stringify(payload) }),
  listConversations: (query = '') =>
    request(`/assistant/conversations${query ? `?q=${encodeURIComponent(query)}` : ''}`),
  getConversation: (id) => request(`/assistant/conversations/${id}`),
  deleteConversation: (id) =>
    request(`/assistant/conversations/${id}`, { method: 'DELETE' }),

  // Web Research & Workspace Search
  searchWeb: (payload) =>
    request('/research/search', { method: 'POST', body: JSON.stringify(payload) }),
  searchWorkspace: (query, limit = 30) =>
    request(`/research/workspace?q=${encodeURIComponent(query)}&limit=${limit}`),

  // Translation
  translateText: (payload) =>
    request('/translation', { method: 'POST', body: JSON.stringify(payload) }),

  // Voice
  sendVoiceCommand: (payload) =>
    request('/voice/command', { method: 'POST', body: JSON.stringify(payload) }),
  transcribeAudio: (file, language = 'en-US') => {
    const formData = new FormData();
    formData.append('file', file);
    formData.append('language', language);
    return request('/voice/transcribe', { method: 'POST', body: formData });
  },

  // Personal Memory
  listMemories: () => request('/memories'),
  createMemory: (payload) =>
    request('/memories', { method: 'POST', body: JSON.stringify(payload) }),
  updateMemory: (id, payload) =>
    request(`/memories/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteMemory: (id) => request(`/memories/${id}`, { method: 'DELETE' }),

  // Tasks
  listTasks: (statusFilter = 'all', upcomingOnly = false) =>
    request(`/tasks?status_filter=${statusFilter}&upcoming_only=${upcomingOnly}`),
  createTask: (payload) =>
    request('/tasks', { method: 'POST', body: JSON.stringify(payload) }),
  updateTask: (id, payload) =>
    request(`/tasks/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  executeTask: (id, payload = { use_web_search: true, auto_complete: true }) =>
    request(`/tasks/${id}/execute`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteTask: (id) => request(`/tasks/${id}`, { method: 'DELETE' }),

  // Documents (PDF)
  listDocuments: () => request('/documents'),
  uploadDocument: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return request('/documents/upload', { method: 'POST', body: formData });
  },
  summarizeDocument: (id) =>
    request(`/documents/${id}/summarize`, { method: 'POST' }),
  askDocument: (id, question) =>
    request(`/documents/${id}/ask`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    }),
  deleteDocument: (id) => request(`/documents/${id}`, { method: 'DELETE' }),

  // Career: Resume Analyser & Job Apply
  analyzeResume: (payload) =>
    request('/career/resume/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listResumeAnalyses: () => request('/career/resume/analyses'),
  searchJobs: (payload) =>
    request('/career/jobs/search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  prepareJobApply: (payload) =>
    request('/career/jobs/prepare-apply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  listApplications: (statusFilter = 'all') =>
    request(`/career/applications?status_filter=${statusFilter}`),
  updateApplication: (id, payload) =>
    request(`/career/applications/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteApplication: (id) =>
    request(`/career/applications/${id}`, { method: 'DELETE' }),

  // Locations & Local Search
  listLocations: () => request('/locations'),
  createLocation: (payload) =>
    request('/locations', { method: 'POST', body: JSON.stringify(payload) }),
  updateLocation: (id, payload) =>
    request(`/locations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteLocation: (id) => request(`/locations/${id}`, { method: 'DELETE' }),
  reverseGeocode: (latitude, longitude) =>
    request('/locations/reverse-geocode', {
      method: 'POST',
      body: JSON.stringify({ latitude, longitude }),
    }),
  localSearch: (payload) =>
    request('/locations/local-search', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // Emergency SOS
  getHelplines: () => request('/emergency/helplines'),
  listEmergencyContacts: () => request('/emergency/contacts'),
  createEmergencyContact: (payload) =>
    request('/emergency/contacts', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateEmergencyContact: (id, payload) =>
    request(`/emergency/contacts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteEmergencyContact: (id) =>
    request(`/emergency/contacts/${id}`, { method: 'DELETE' }),

  // Autonomous Multi-Agent System
  listAgents: () => request('/agents'),
  controlAgent: (agentId, action) =>
    request(`/agents/${agentId}/control`, {
      method: 'POST',
      body: JSON.stringify({ action }),
    }),
  listAgentRuns: (statusFilter = 'all') =>
    request(`/agents/runs?status_filter=${statusFilter}`),
  getAgentRun: (runId) => request(`/agents/runs/${runId}`),
  createAgentRun: (payload) =>
    request('/agents/runs', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  approveAgentRun: (runId, approve, note = '') =>
    request(`/agents/runs/${runId}/approve`, {
      method: 'POST',
      body: JSON.stringify({ approve, note: note || null }),
    }),
  pauseAgentRun: (runId) =>
    request(`/agents/runs/${runId}/pause`, { method: 'POST' }),
  resumeAgentRun: (runId) =>
    request(`/agents/runs/${runId}/resume`, { method: 'POST' }),
  cancelAgentRun: (runId) =>
    request(`/agents/runs/${runId}/cancel`, { method: 'POST' }),
  uploadDataset: (file) => {
    const formData = new FormData();
    formData.append('file', file);
    return request('/agents/data/upload', { method: 'POST', body: formData });
  },
  listDatasets: () => request('/agents/data'),
  downloadDatasetReport: async (datasetId, filename = 'report.md') => {
    const token = getStoredToken();
    const res = await fetch(`${API_BASE_URL}/agents/data/${datasetId}/report`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    });
    if (!res.ok) throw new Error('Failed to download dataset report.');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  },
  listWorkflows: () => request('/agents/workflows'),
  createWorkflow: (payload) =>
    request('/agents/workflows', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  runWorkflow: (workflowId, approveExecution = false) =>
    request(`/agents/workflows/${workflowId}/run`, {
      method: 'POST',
      body: JSON.stringify({ approve_execution: approveExecution }),
    }),
  deleteWorkflow: (workflowId) =>
    request(`/agents/workflows/${workflowId}`, { method: 'DELETE' }),
};
