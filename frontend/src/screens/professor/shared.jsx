import { api } from '../../api.js';

export const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);


export const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];

export const BANNER_THEMES = [
  { bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)', code: 'emerald' },
  { bg: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)', code: 'blue' },
  { bg: 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)', code: 'indigo' },
  { bg: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)', code: 'slate' },
];


export const STANDARD_RUBRIC_PRESET = [
  { id: 1, criterion: 'Automated Test Case Correctness', description: 'Code compiles cleanly and satisfies all sample and sealed edge case test inputs without runtime errors.', max_points: 60, is_auto: true },
  { id: 2, criterion: 'Algorithm Efficiency & Performance', description: 'Optimal time and space complexity, minimal memory overhead, and avoidance of redundant recursion.', max_points: 20, is_auto: false },
  { id: 3, criterion: 'Code Structure & Formatting', description: 'Clean functional decomposition, consistent indentation, and readable identifier naming conventions.', max_points: 10, is_auto: false },
  { id: 4, criterion: 'Edge Case & Error Handling', description: 'Defensive validation against null pointers, empty data structures, zero division, and boundary limits.', max_points: 10, is_auto: false },
];


// ---------------------------------------------------------------------------
// Shared room helpers (Professor Home / Archived classes)
// ---------------------------------------------------------------------------
export const isArchived = (r) => Number(r?.is_archived) === 1 || r?.is_archived === true;

export const roomKey = (r) => r?.room_id ?? r?.id;

export const uniqSorted = (...lists) => [...new Set(lists.flat().filter(Boolean))].sort();

export const EMPTY_FILTERS = { program: '', schoolYear: '', semester: '', yearLevel: '', section: '' };


export async function setRoomArchived(room, archived) {
  const id = roomKey(room);
  if (api.archiveRoom) return api.archiveRoom(id, archived);
  if (api.updateRoom) return api.updateRoom(id, { ...room, is_archived: archived ? 1 : 0 });
  throw new Error('Archiving classes is not available yet: the API has no archive endpoint.');
}


export async function removeRoom(room, reason = '') {
  if (!api.deleteRoom) throw new Error('Deleting classes is not available yet: the API has no delete endpoint.');
  return api.deleteRoom(roomKey(room), reason);
}
