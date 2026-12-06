import { api } from '../../api.js';

export const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

export const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];

export const BANNER_THEMES = [
  { bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)', code: 'emerald' },
  { bg: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)', code: 'blue' },
  { bg: 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)', code: 'indigo' },
  { bg: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)', code: 'slate' },
];


export const STANDARD_RUBRIC_FALLBACK = [
  { criterion: 'Automated Test Case Correctness', description: 'Evaluated automatically against all public sample and sealed test cases.', max_points: 60, is_auto: true },
  { criterion: 'Algorithm Efficiency & Performance', description: 'Optimal time and space complexity, efficient data structures, avoiding quadratic recursion.', max_points: 20, is_auto: false },
  { criterion: 'Code Structure & Formatting', description: 'Clean functional decomposition, naming conventions, indentation, and readability.', max_points: 10, is_auto: false },
  { criterion: 'Edge Case & Error Handling', description: 'Defensive validation against null pointers, empty data structures, and boundary limits.', max_points: 10, is_auto: false },
];


// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
export const isArchived = (r) => Number(r?.is_archived) === 1 || r?.is_archived === true;

export const roomKey = (r) => r?.room_id ?? r?.id;

export const cid = (c) => c?.challenge_id ?? c?.id;

export const uniqSorted = (...lists) => [...new Set(lists.flat().filter(Boolean))].sort();

export const EMPTY_FILTERS = { program: '', schoolYear: '', semester: '', yearLevel: '', section: '' };


// A challenge counts as finished once a submission exists and it has left the draft states.
export const isDone = (c) => !!c?.submission_id && !!c.status && !['in_progress', 'not_started'].includes(c.status);

export const isMissing = (c) => !isDone(c) && !!c?.deadline && new Date(c.deadline).getTime() < Date.now();

export const byDeadline = (a, b) => (new Date(a.deadline).getTime() || Infinity) - (new Date(b.deadline).getTime() || Infinity);


export async function leaveRoomById(room) {
  if (!api.leaveRoom) throw new Error('Leaving classes is not available yet: the API has no leave endpoint.');
  return api.leaveRoom(roomKey(room));
}
