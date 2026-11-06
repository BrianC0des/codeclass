// Thin wrapper around native fetch for the plain PHP REST API.
// Paths are relative to /api. In dev, Vite proxies /api -> http://127.0.0.1:8000.
// In production the built bundle is served by the same PHP server, so /api is same-origin.
// credentials: 'include' keeps the PHP session cookie on every request.

const BASE = '/api';

async function request(method, path, body) {
  const options = {
    method,
    credentials: 'include',
    headers: { Accept: 'application/json' },
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }

  let res;
  try {
    res = await fetch(BASE + path, options);
  } catch {
    throw new ApiError('Cannot reach the server. Check that the CodeRoom server is running.', 0);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty or non-JSON body */
  }

  if (!res.ok) {
    throw new ApiError(data?.error || data?.message || `Request failed (${res.status})`, res.status);
  }
  return data;
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
  }
}

const get = (p) => request('GET', p);
const post = (p, b = {}) => request('POST', p, b);
const put = (p, b = {}) => request('PUT', p, b);
const del = (p) => request('DELETE', p);

export const api = {
  // Auth
  register: (payload) => post('/register', payload),
  login: (email, password) => post('/login', { email, password }),
  logout: () => post('/logout'),
  me: () => get('/me'),

  // Dashboards (shape depends on the session role)
  dashboard: () => get('/dashboard'),

  // Academic Term & System Settings
  academicTerm: () => get('/academic-term'),
  updateAcademicTerm: (payload) => post('/academic-term', payload),

  // Rooms
  rooms: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return get(`/rooms${qs ? `?${qs}` : ''}`);
  },
  room: (id) => get(`/rooms/${id}`),
  createRoom: (payload) => post('/rooms', typeof payload === 'string' ? { name: payload } : payload),
  joinRoom: (join_code) => post('/rooms/join', { join_code }),

  // Challenges
  createChallenge: (payload) => post('/challenges', payload),
  // Opening a challenge as a student creates the in_progress submission server-side.
  challenge: (id) => get(`/challenges/${id}`),

  // Submissions
  saveCode: (submissionId, code) => put(`/submissions/${submissionId}`, { code }),
  submit: (submissionId, code) => post(`/submissions/${submissionId}/submit`, { code }),
  submission: (id) => get(`/submissions/${id}`),
  submissions: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v)).toString();
    return get(`/submissions${qs ? `?${qs}` : ''}`);
  },
  review: (submissionId, final_score, feedback) =>
    post(`/submissions/${submissionId}/review`, { final_score, feedback }),
  logActivity: (submission_id, event_type, count = 1) => post('/activity-log', { submission_id, event_type, count }),

  // Admin
  adminOverview: () => get('/admin/overview'),
  adminUsers: () => get('/admin/users'),
  addProfessor: (payload) => post('/admin/users', payload),
  resetPassword: (id, password) => post(`/admin/users/${id}/reset-password`, { password }),
  removeUser: (id) => del(`/admin/users/${id}`),
};
