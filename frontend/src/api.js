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
const del = (p, b) => request('DELETE', p, b);

// After a room is created / joined / left / archived / deleted, tell the app shell so the
// sidebar room list refreshes instead of showing stale rooms.
const roomsChanged = (promise) => promise.then((res) => {
  window.dispatchEvent(new Event('coderoom:rooms-changed'));
  return res;
});

export const api = {
  // Auth & Session
  register: (payload) => post('/register', payload),
  verifyEmail: (email, code) => post('/verify-email', { email, code }),
  resendOtp: (email, purpose = 'verify_email') => post('/resend-otp', { email, purpose }),
  forgotPassword: (email, student_number = '') => post('/forgot-password', { email, student_number }),
  resetPassword: (emailOrId, codeOrPassword, new_password) => {
    if (new_password !== undefined) {
      return post('/reset-password', { email: emailOrId, code: codeOrPassword, new_password });
    }
    return post(`/admin/users/${emailOrId}/reset-password`, { password: codeOrPassword });
  },
  changePassword: (current_password, new_password) => post('/change-password', { current_password, new_password }),
  login: (email, password) => post('/login', { email, password }),
  previewAuth: () => get('/preview-auth'),
  previewLogin: (role) => post('/preview-auth', { role }),
  logout: () => post('/logout'),
  me: () => get('/me'),

  // Dashboards (shape depends on the session role)
  dashboard: () => get('/dashboard'),

  // Academic Term & System Settings
  academicTerm: () => get('/academic-term'),
  updateAcademicTerm: (payload) => post('/academic-term', payload),

  // Institutions & Subscriptions (Multi-School Multi-Tenant)
  getInstitutions: () => get('/institutions'),
  createInstitution: (payload) => post('/admin/institutions', payload),
  updateInstitution: (id, payload) => put(`/admin/institutions/${id}`, payload),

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
  createPostComment: (roomId, postId, body) => post(`/rooms/${roomId}/posts/${postId}/comments`, { body }),
  deletePostComment: (roomId, postId, commentId) => del(`/rooms/${roomId}/posts/${postId}/comments/${commentId}`),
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

  // Admin
  adminOverview: () => get('/admin/overview'),
  adminUsers: () => get('/admin/users'),
  updateUser: (id, payload) => put(`/admin/users/${id}`, payload),
  importAdminUsers: (users) => post('/admin/users/import', { users }),
  addProfessor: (payload) => post('/admin/users', payload),
  verifyUser: (id) => post(`/admin/users/${id}/verify`),
  adminResetPassword: (id, password) => post(`/admin/users/${id}/reset-password`, { password }),
  removeUser: (id) => del(`/admin/users/${id}`),
};
