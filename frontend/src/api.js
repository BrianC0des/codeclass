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
    const error = new ApiError(data?.error || data?.message || `Request failed (${res.status})`, res.status);
    error.code = data?.code || null;
    if (error.code === 'password_change_required') {
      window.dispatchEvent(new Event('coderoom:password-change-required'));
    }
    throw error;
  }
  return data;
}

export class ApiError extends Error {
  constructor(message, status) {
    super(message);
    this.status = status;
    this.code = null;
  }
}

const get = (p) => request('GET', p);
const post = (p, b = {}) => request('POST', p, b);
const put = (p, b = {}) => request('PUT', p, b);
const del = (p, b) => request('DELETE', p, b);

// After a room is created / joined / left / archived / deleted, tell the app shell so the
// sidebar room list refreshes instead of showing stale rooms.
const roomsChanged = (promise) => promise.then((res) => {
  window.dispatchEvent(new Event('coderoom:rooms-changed'));
  return res;
});

export const api = {
  // Auth & Session
  changePassword: (current_password, new_password) => post('/change-password', { current_password, new_password }),
  login: (identifier, password) => post('/login', { identifier, password }),
  logout: () => post('/logout'),
  me: () => get('/me'),
  demoAccounts: () => get('/demo-accounts'),

  // Dashboards (shape depends on the session role)
  dashboard: () => get('/dashboard'),

  // Academic structure
  academicStructure: () => get('/academic-structure'),
  terms: () => get('/terms'),

  // Rooms
  rooms: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString();
    return get(`/rooms${qs ? `?${qs}` : ''}`);
  },
  room: (id) => get(`/rooms/${id}`),
  createRoom: (payload) => roomsChanged(post('/rooms', typeof payload === 'string' ? { name: payload } : payload)),
  updateRoom: (roomId, payload) => roomsChanged(put(`/rooms/${roomId}`, payload)),
  joinRoom: (join_code) => roomsChanged(post('/rooms/join', { join_code })),
  importRoomChallenges: (roomId, challenges) => post(`/rooms/${roomId}/challenges/import`, { challenges }),
  archiveRoom: (roomId, isArchived) => roomsChanged(put(`/rooms/${roomId}/archive`, { is_archived: isArchived ? 1 : 0 })),
  deleteRoom: (roomId, reason = '') => roomsChanged(del(`/rooms/${roomId}`, reason ? { reason } : undefined)),
  leaveRoom: (roomId) => roomsChanged(del(`/rooms/${roomId}/leave`)),
  liveMonitor: (roomId, challengeId) => get(`/rooms/${roomId}/live-monitor${challengeId ? `?challenge_id=${challengeId}` : ''}`),
  batchApprove: (roomId, challengeId) => post(`/rooms/${roomId}/batch-approve`, { challenge_id: challengeId }),

  // Challenges
  createChallenge: (payload) => post('/challenges', payload),
  updateChallenge: (challengeId, payload) => put(`/challenges/${challengeId}`, payload),
  deleteChallenge: (challengeId) => del(`/challenges/${challengeId}`),
  challenge: (id) => get(`/challenges/${id}`),
  runTests: (challengeId, code, customCases = []) => post(`/challenges/${challengeId}/run`, { code, custom_cases: customCases }),
  runReference: (language, code, cases) => post('/code/run', { language, code, cases }),

  // Interactive terminal
  terminalStart: (challengeId, code) => post(`/challenges/${challengeId}/terminal`, { code }),
  terminalPoll: (id, offset) => get(`/terminal/${id}?offset=${offset}`),
  terminalSend: (id, text) => post(`/terminal/${id}`, { text }),
  terminalEof: (id) => post(`/terminal/${id}`, { eof: true }),
  terminalStop: (id) => del(`/terminal/${id}`),

  // Announcements
  createPost: (roomId, body) => post(`/rooms/${roomId}/posts`, { body }),
  deletePost: (roomId, postId) => del(`/rooms/${roomId}/posts/${postId}`),
  exportRoomChallenges: (roomId) => get(`/rooms/${roomId}/challenges/export`),

  // Submissions & Rubrics
  saveDraft: (submissionId, code) => put(`/submissions/${submissionId}`, { code }),
  submit: (submissionId, code) => post(`/submissions/${submissionId}/submit`, { code }),
  submission: (id) => get(`/submissions/${id}`),
  submissions: (params = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '')).toString();
    return get(`/submissions${qs ? `?${qs}` : ''}`);
  },
  review: (submissionId, rubric_scores, feedback) => post(`/submissions/${submissionId}/review`, { rubric_scores, feedback }),
  logActivity: (submission_id, event_type, count = 1) => post('/activity-log', { submission_id, event_type, count }),

  // User Settings
  updateSettings: (payload) => put('/settings', payload),

  // Classroom enrollment and roster
  enrollments: (roomId, status = '') => get(`/rooms/${roomId}/enrollments${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  decideEnrollment: (roomId, enrollmentId, action) => post(`/rooms/${roomId}/enrollments/${enrollmentId}`, { action }),
  rosterImport: (roomId, users) => post(`/rooms/${roomId}/roster/import`, { users }),
  rosterExport: (roomId) => get(`/rooms/${roomId}/roster/export`),

  // Admin
  adminOverview: () => get('/admin/overview'),
  adminUsers: () => get('/admin/users'),
  updateUser: (id, payload) => put(`/admin/users/${id}`, payload),
  importAdminUsers: (users) => post('/admin/users/import', { users }),
  addUser: (payload) => post('/admin/users', payload),
  setUserStatus: (id, status) => post(`/admin/users/${id}/status`, { status }),
  adminResetPassword: (id) => request('POST', `/admin/users/${id}/reset-password`),
  removeUser: (id) => del(`/admin/users/${id}`),
  adminPrograms: () => get('/admin/programs'),
  createProgram: (payload) => post('/admin/programs', payload),
  updateProgram: (id, payload) => put(`/admin/programs/${id}`, payload),
  adminSections: (programId = '') => get(`/admin/sections${programId ? `?program_id=${encodeURIComponent(programId)}` : ''}`),
  createSection: (payload) => post('/admin/sections', payload),
  deleteSection: (id) => del(`/admin/sections/${id}`),
  adminTerms: () => get('/admin/terms'),
  createTerm: (payload) => post('/admin/terms', payload),
  setCurrentTerm: (id) => post(`/admin/terms/${id}/current`),
  closeTerm: (id) => post(`/admin/terms/${id}/close`),
  userRecords: (id) => get(`/admin/users/${id}/records`),
};
