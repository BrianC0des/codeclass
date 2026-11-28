import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useConfirm, Paginated,
  Alert, Badge, Empty, Field, Icon, Loading, Modal, PageHead, Stat, fullName, toMysqlDate, fmtDate, LANGUAGES, useLoad, RowMenu,
} from '../components.jsx';
import { DeadlinePicker } from '../components/DeadlinePicker.jsx';
import { exportToCsv, exportToJson } from '../utils/exportImport.js';

const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

// Button that opens a small menu of actions (used for Export / Import in the room header).
function ActionDropdown({ icon, label, items }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(-1);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn btn-secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name={icon} size={14} /> {label}
        <span style={{ display: 'inline-flex', marginLeft: 2, transform: open ? 'rotate(-90deg)' : 'rotate(90deg)', transition: 'transform .15s' }}>
          <Icon name="chevron" size={13} />
        </span>
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute', right: 0, top: 'calc(100% + 6px)', zIndex: 40, minWidth: 230,
            background: 'var(--surface, #fff)', border: '1px solid var(--line)', borderRadius: 10,
            boxShadow: '0 10px 28px rgba(15, 23, 42, .14)', padding: 6,
          }}
        >
          {items.map((it, i) => (
            <button
              key={it.label}
              type="button"
              role="menuitem"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(-1)}
              onClick={() => { setOpen(false); it.onClick(); }}
              style={{
                display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left',
                border: 0, borderRadius: 7, padding: '9px 10px', fontSize: 13, fontWeight: 500,
                color: 'var(--ink)', cursor: 'pointer', background: hover === i ? '#f0f2f5' : 'transparent',
              }}
            >
              <Icon name={it.icon || icon} size={15} /> {it.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
const BANNER_THEMES = [
  { bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)', code: 'emerald' },
  { bg: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)', code: 'blue' },
  { bg: 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)', code: 'indigo' },
  { bg: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)', code: 'slate' },
];

const STANDARD_RUBRIC_PRESET = [
  { id: 1, criterion: 'Automated Test Case Correctness', description: 'Code compiles cleanly and satisfies all sample and sealed edge case test inputs without runtime errors.', max_points: 60, is_auto: true },
  { id: 2, criterion: 'Algorithm Efficiency & Performance', description: 'Optimal time and space complexity, minimal memory overhead, and avoidance of redundant recursion.', max_points: 20, is_auto: false },
  { id: 3, criterion: 'Code Structure & Formatting', description: 'Clean functional decomposition, consistent indentation, and readable identifier naming conventions.', max_points: 10, is_auto: false },
  { id: 4, criterion: 'Edge Case & Error Handling', description: 'Defensive validation against null pointers, empty data structures, zero division, and boundary limits.', max_points: 10, is_auto: false },
];

// ---------------------------------------------------------------------------
// Shared room helpers (Professor Home / Archived classes)
// ---------------------------------------------------------------------------
const isArchived = (r) => Number(r?.is_archived) === 1 || r?.is_archived === true;
const roomKey = (r) => r?.room_id ?? r?.id;
const uniqSorted = (...lists) => [...new Set(lists.flat().filter(Boolean))].sort();
const EMPTY_FILTERS = { program: '', schoolYear: '', semester: '', yearLevel: '', section: '' };

async function setRoomArchived(room, archived) {
  const id = roomKey(room);
  if (api.archiveRoom) return api.archiveRoom(id, archived);
  if (api.updateRoom) return api.updateRoom(id, { ...room, is_archived: archived ? 1 : 0 });
  throw new Error('Archiving classes is not available yet: the API has no archive endpoint.');
}

async function removeRoom(room, reason = '') {
  if (!api.deleteRoom) throw new Error('Deleting classes is not available yet: the API has no delete endpoint.');
  return api.deleteRoom(roomKey(room), reason);
}

function filterRooms(rooms, query, f) {
  const q = query.trim().toLowerCase();
  return rooms.filter((r) => {
    const hay = [r.name, r.subject_code, r.professor_name, r.section].map((x) => (x || '').toLowerCase());
    return (!q || hay.some((h) => h.includes(q)))
      && (!f.program || (r.program || '').toUpperCase() === f.program.toUpperCase())
      && (!f.schoolYear || r.school_year === f.schoolYear)
      && (!f.semester || r.semester === f.semester)
      && (!f.yearLevel || r.year_level === f.yearLevel)
      && (!f.section || r.section === f.section);
  });
}

// Identical in structure to the filter bar in Student.jsx.
function RoomFilterBar({ query, onQuery, filters, onFilters, options }) {
  const [draft, setDraft] = useState(query);
  const apply = (e) => { e.preventDefault(); onQuery(draft.trim()); };
  const clear = () => { setDraft(''); onQuery(''); };
  const dirty = query || Object.values(filters).some(Boolean);
  const pick = (key, label, items) => (
    <select className="filter-pill" value={filters[key]} onChange={(e) => onFilters({ ...filters, [key]: e.target.value })}>
      <option value="">{label}</option>
      {items.map((v) => <option key={v} value={v}>{v}</option>)}
    </select>
  );
  return (
    <div className="filter-toolbar">
      <form onSubmit={apply} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          type="text"
          placeholder="Search by subject code, title, or instructor..."
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="filter-search-input"
          style={{ minWidth: 300 }}
        />
        {draft && (
          <button type="button" className="filter-reset" onClick={clear} aria-label="Clear search">
            <Icon name="x" size={13} />
          </button>
        )}
        <button type="submit" className="btn btn-secondary" style={{ minHeight: 36 }}>Search</button>
      </form>
      {pick('program', 'All Programs', options.programs)}
      {pick('schoolYear', 'All School Years', options.schoolYears)}
      {pick('semester', 'All Semesters', options.semesters)}
      {pick('yearLevel', 'All Year Levels', options.yearLevels)}
      {pick('section', 'All Sections', options.sections)}
      {dirty && (
        <button type="button" className="filter-reset" onClick={() => { clear(); onFilters(EMPTY_FILTERS); }} style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Icon name="refresh" size={13} /> Reset Filters
        </button>
      )}
    </div>
  );
}

function ProfRoomCard({ r, idx, go, onChanged, onError }) {
  const askConfirm = useConfirm();
  const theme = BANNER_THEMES[idx % BANNER_THEMES.length];
  const instructorName = r.professor_name || 'Prof. Faculty';
  const initials = instructorName.split(' ').map((n) => n[0]).join('').substring(0, 2);
  const archived = isArchived(r);

  const act = async (e, fn) => {
    e.stopPropagation();
    try { await fn(); onChanged(); } catch (err) { onError(err.message); }
  };
  const toggleArchive = async (e) => {
    e.stopPropagation();
    const ok = await askConfirm(archived
      ? { title: 'Restore class?', message: `Restore "${r.name}" to your active classes?`, confirmLabel: 'Restore class' }
      : { title: 'Archive class?', message: `Archive "${r.name}"? It moves to Archived classes and you can restore it later.`, confirmLabel: 'Archive class' });
    if (!ok) return;
    act(e, () => setRoomArchived(r, !archived));
  };
  const remove = async (e) => {
    e.stopPropagation();
    const res = await askConfirm({
      title: 'Delete class?',
      message: `Delete "${r.name}"? All of its challenges and submissions will be removed. This cannot be undone.`,
      confirmLabel: 'Delete class',
      tone: 'danger',
      withReason: true,
      reasonPlaceholder: 'Reason for deleting class (e.g. End of semester, duplicate section, testing)...',
    });
    if (!res) return;
    const reason = typeof res === 'object' ? res.reason : '';
    act(e, () => removeRoom(r, reason));
  };

  return (
    <div className="room-card classroom-banner-card" onClick={() => go('prof-room', { roomId: roomKey(r) })}>
      <div className="classroom-card-banner" style={{ background: theme.bg, opacity: archived ? 0.75 : 1 }}>
        <div className="classroom-banner-head">
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="classroom-subject-code">{r.subject_code || 'CS LAB'}</span>
            <span className="classroom-program-pill">{r.program || 'BSCS'}</span>
          </div>
          <div className="classroom-card-actions" onClick={(e) => e.stopPropagation()}>
            <RowMenu
              icon="dots"
              items={[
                {
                  label: archived ? 'Restore Class' : 'Archive Class',
                  icon: 'archive',
                  onClick: toggleArchive,
                },
                {
                  label: 'Delete Class',
                  icon: 'xCircle',
                  danger: true,
                  onClick: remove,
                },
              ]}
            />
          </div>
        </div>
        <h3 className="classroom-room-title">{r.name}</h3>
        <p className="classroom-section-sub">
          {[r.section, r.year_level].filter(Boolean).join(' · ') || 'Class Section'}
        </p>
        <p className="classroom-instructor-name">{instructorName}</p>
        <div className="classroom-instructor-avatar" title={instructorName}>{initials}</div>
      </div>

      <div className="room-body">
        <div className="room-stats-row">
          <span><b>{r.challenge_count ?? 0}</b> challenges</span>
          <span><b>{r.student_count ?? 0}</b> students</span>
        </div>
        <div className="metadata-badges">
          {r.school_year && <span>{r.school_year}</span>}
          {r.semester && <span>{r.semester}</span>}
        </div>
        <div className="join-code">
          <span>JOIN CODE</span>
          <strong>{r.join_code}</strong>
        </div>
      </div>
    </div>
  );
}

// Unified Professor Home: KPIs + Coding Rooms grid. Also renders the Archived classes screen.
function ProfHome({ go, archivedView = false }) {
  const { data: dash } = useLoad(() => (archivedView ? Promise.resolve(null) : api.dashboard()), [archivedView]);
  const { data: termData } = useLoad(() => api.academicTerm());
  const { data, error, loading, reload } = useLoad(
    () => api.rooms(archivedView ? { archived: 1 } : {}),
    [archivedView]
  );
  const [creating, setCreating] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [actionError, setActionError] = useState('');

  const d = dash || {};
  const pendingCount = d.pending_count ?? list(d.pending_reviews, 'items').length;
  const allRooms = list(data, 'rooms');
  const scoped = allRooms.filter((r) => (archivedView ? isArchived(r) : !isArchived(r)));
  const rooms = filterRooms(scoped, query, filters);

  const options = {
    programs: uniqSorted(PROGRAMS, scoped.map((r) => r.program)),
    schoolYears: uniqSorted(termData?.available_school_years || [], scoped.map((r) => r.school_year)),
    semesters: uniqSorted(termData?.available_semesters || [], scoped.map((r) => r.semester)),
    yearLevels: uniqSorted(termData?.available_year_levels || [], scoped.map((r) => r.year_level)),
    sections: uniqSorted(termData?.available_sections || [], scoped.map((r) => r.section)),
  };

  return (
    <>
      {archivedView ? (
        <PageHead eyebrow="Faculty" title="Archived classes" subtitle="Restore a class to bring it back to Home, or delete it permanently.">
          <button className="btn btn-secondary" onClick={() => go('prof-dashboard')}>Back to Home</button>
        </PageHead>
      ) : (
        <PageHead eyebrow="Professor workspace" title="Coding Rooms" subtitle="Manage your classes, challenges, and gradebooks.">
          <button className="btn btn-secondary" onClick={() => go('submissions')}>
            Review submissions{pendingCount ? ` (${pendingCount})` : ''}
          </button>
          <button className="btn btn-primary" onClick={() => setCreating(true)}>
            <Icon name="plus" size={15} /> Create room
          </button>
        </PageHead>
      )}

      {!archivedView && (
        <div className="stats-grid">
          <Stat icon="book" label="Active rooms" value={d.rooms ?? scoped.length} subtext="Assigned classes" />
          <Stat icon="users" label="Total students" value={d.students} subtext="Enrolled students" />
          <Stat icon="file" label="Submissions" value={d.submissions} subtext="This semester" />
          <Stat icon="award" tone="success" label="Average score" value={d.average_score != null ? `${Math.round(d.average_score)}%` : '—'} subtext="Across reviewed work" />
          <Stat icon="clock" tone="warning" label="Pending reviews" value={pendingCount} subtext="Awaiting grade check" />
        </div>
      )}

      <RoomFilterBar query={query} onQuery={setQuery} filters={filters} onFilters={setFilters} options={options} />
      <Alert>{actionError}</Alert>

      {loading ? <Loading /> : error ? <Alert>{error}</Alert> : rooms.length === 0 ? (
        <div className="card">
          <Empty title={archivedView ? 'No archived classes' : 'No rooms found'}>
            {archivedView ? 'Classes you archive will show up here.' : 'Create a room or adjust your filters.'}
          </Empty>
        </div>
      ) : (
        <div className="room-grid">
          {rooms.map((r, idx) => (
            <ProfRoomCard
              key={roomKey(r)}
              r={r}
              idx={idx}
              go={go}
              onChanged={() => { setActionError(''); reload(); }}
              onError={setActionError}
            />
          ))}
        </div>
      )}

      {creating && (
        <CreateRoomModal
          termData={termData}
          onClose={() => setCreating(false)}
          onCreated={() => { setCreating(false); reload(); }}
        />
      )}
    </>
  );
}

export function ProfDashboard(props) { return <ProfHome {...props} />; }
export function ProfRooms(props) { return <ProfHome {...props} />; }
export function ProfArchived(props) { return <ProfHome {...props} archivedView />; }

// PHASE 6: CreateRoomModal with Program, Subject Code, Year & Section
function CreateRoomModal({ termData, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [subjectCode, setSubjectCode] = useState('');
  const [program, setProgram] = useState('BSCS');
  const [schoolYear, setSchoolYear] = useState(termData?.active_school_year || '2026-2027');
  const [semester, setSemester] = useState(termData?.active_semester || '1st Semester');
  const [yearLevel, setYearLevel] = useState('2nd Year');
  const [section, setSection] = useState('BSCS 2B');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const syList = termData?.available_school_years || ['2025-2026', '2026-2027', '2027-2028'];
  const semList = termData?.available_semesters || ['1st Semester', '2nd Semester', 'Summer'];
  const ylList = termData?.available_year_levels || ['1st Year', '2nd Year', '3rd Year', '4th Year'];

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setError('Give the room a course name.');
    if (!section.trim()) return setError('Please specify a section.');
    setBusy(true);
    setError('');
    try {
      await api.createRoom({
        name: name.trim(),
        subject_code: subjectCode.trim() || undefined,
        program,
        school_year: schoolYear,
        semester,
        year_level: yearLevel,
        section: section.trim(),
      });
      onCreated();
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Create Coding Room" subtitle="Set up a Google Classroom-style laboratory space." onClose={onClose} wide>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <div className="form-grid">
          <Field label="Subject Code" hint="e.g. CS 211 or IT 203">
            <input
              type="text"
              value={subjectCode}
              onChange={(e) => setSubjectCode(e.target.value)}
              placeholder="e.g. CS 211"
              autoFocus
            />
          </Field>
          <Field label="Department / Program">
            <select value={program} onChange={(e) => setProgram(e.target.value)}>
              {PROGRAMS.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </Field>
        </div>

        <Field label="Course / Subject Room Title" hint="e.g. Data Structures &amp; Algorithms">
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Data Structures & Algorithms"
          />
        </Field>

        <div className="form-grid">
          <Field label="School Year">
            <select value={schoolYear} onChange={(e) => setSchoolYear(e.target.value)}>
              {syList.map((sy) => <option key={sy} value={sy}>{sy}</option>)}
            </select>
          </Field>
          <Field label="Semester">
            <select value={semester} onChange={(e) => setSemester(e.target.value)}>
              {semList.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
        </div>

        <div className="form-grid">
          <Field label="Year Level">
            <select value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
              {ylList.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
          <Field label="Section" hint="e.g. BSCS 2B">
            <input
              type="text"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="e.g. BSCS 2B"
            />
          </Field>
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Creating…' : 'Create room'}</button>
        </div>
      </form>
    </Modal>
  );
}

// Room detail page (with PHASE 2 Gradebook CSV & Challenge JSON Export/Import)
export function ProfRoomView({ roomId, go }) {
  const askConfirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.room(roomId), [roomId]);
  const [tab, setTab] = useState('stream');
  const [announcement, setAnnouncement] = useState('');
  const [posts, setPosts] = useState([
    { text: 'Remember to run your sample tests before submitting challenge solutions. Code must compile without errors.', time: 'Today, 8:30 AM' }
  ]);
  const [showImportModal, setShowImportModal] = useState(false);
  const [notice, setNotice] = useState('');

  // Live monitor state
  const [monitorChallengeId, setMonitorChallengeId] = useState(0);
  const [monitorSectionFilter, setMonitorSectionFilter] = useState('');
  const [monitorAutoRefresh, setMonitorAutoRefresh] = useState(false);
  const [monitorBusy, setMonitorBusy] = useState(false);
  const [monitorMsg, setMonitorMsg] = useState('');
  const { data: monitorData, loading: monitorLoading, error: monitorError, reload: monitorReload } = useLoad(
    () => (tab === 'monitor' ? api.liveMonitor(roomId, monitorChallengeId) : Promise.resolve(null)),
    [tab, roomId, monitorChallengeId]
  );

  // Auto-refresh every 10 seconds when on monitor tab
  useEffect(() => {
    if (tab !== 'monitor' || !monitorAutoRefresh) return undefined;
    const id = setInterval(() => monitorReload(), 10000);
    return () => clearInterval(id);
  }, [tab, monitorAutoRefresh, monitorReload]);

  const batchApproveAll = async () => {
    setMonitorBusy(true);
    setMonitorMsg('');
    try {
      const res = await api.batchApprove(roomId, monitorChallengeId || (monitorData?.active_challenge?.challenge_id), 100);
      setMonitorMsg(`${res.approved_count} submission${res.approved_count !== 1 ? 's' : ''} approved with 100% score.`);
      monitorReload();
    } catch (err) {
      setMonitorMsg(err.message);
    } finally {
      setMonitorBusy(false);
    }
  };

  const exportRegistrarCsv = () => {
    if (!monitorData?.students) return;
    const rows = monitorData.students.map((st) => ({
      student_number: st.student_number || '—',
      full_name: st.full_name,
      section: st.section || '—',
      status: st.status,
      score: st.score != null ? `${st.score}%` : '—',
      passed_tests: `${st.passed_count}/${st.total_count}`,
      tab_switches: st.tab_switches,
      flagged: st.is_flagged ? 'YES' : 'no',
    }));
    exportToCsv(`${(monitorData.room?.name || 'Room').replace(/\s+/g, '_')}_Exam_Monitor.csv`, rows);
  };

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const room = data.room || data;
  const challenges = data.challenges || room.challenges || [];
  const students = data.students || [];

  const publishAnnouncement = () => {
    if (!announcement.trim()) return;
    setPosts([{ text: announcement.trim(), time: 'Just now' }, ...posts]);
    setAnnouncement('');
  };

  const exportGradebookCsv = () => {
    const rows = students.map((st) => ({
      student_id: st.student_number || '—',
      student_name: `${st.first_name} ${st.last_name}`,
      email: st.email,
      program: st.program || room.program || 'BSCS',
      year_level: st.year_level || room.year_level || '—',
      section: st.section || room.section || '—',
      room_name: room.name,
      completed_challenges: st.completed_count ?? 0,
      average_score: st.avg_score != null ? `${st.avg_score}%` : '—',
    }));
    exportToCsv(`${room.name.replace(/\s+/g, '_')}_Gradebook.csv`, rows);
  };

  const exportChallengesJson = () => {
    exportToJson(`${room.name.replace(/\s+/g, '_')}_Challenges.json`, challenges);
  };

  const roomArchived = isArchived(room);

  const toggleArchiveRoom = async () => {
    const ok = await askConfirm(roomArchived
      ? { title: 'Restore class?', message: `Restore "${room.name}" to your active classes?`, confirmLabel: 'Restore class' }
      : { title: 'Archive class?', message: `Archive "${room.name}"? It moves to Archived classes and you can restore it later.`, confirmLabel: 'Archive class' });
    if (!ok) return;
    setNotice('');
    try {
      await setRoomArchived({ ...room, room_id: room.room_id ?? roomId }, !roomArchived);
      go(roomArchived ? 'prof-room' : 'archived', roomArchived ? { roomId } : {});
      if (roomArchived) { setNotice('Class restored.'); reload(); }
    } catch (err) {
      setNotice(`Error: ${err.message}`);
    }
  };

  const deleteThisRoom = async () => {
    const res = await askConfirm({
      title: 'Delete class?',
      message: `Delete "${room.name}"? All of its challenges and submissions will be removed. This cannot be undone.`,
      confirmLabel: 'Delete class',
      tone: 'danger',
      withReason: true,
      reasonPlaceholder: 'Reason for deleting class (e.g. End of academic semester, duplicate section)...',
    });
    if (!res) return;
    const reason = typeof res === 'object' ? res.reason : '';
    try {
      await removeRoom({ ...room, room_id: room.room_id ?? roomId }, reason);
      go('prof-dashboard');
    } catch (err) {
      setNotice(`Error: ${err.message}`);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go(roomArchived ? 'archived' : 'prof-dashboard')}>
        <Icon name="arrow" size={13} /> {roomArchived ? 'Back to archived classes' : 'Back to classes'}
      </button>

      <PageHead
        eyebrow={`Join code ${room.join_code} · ${room.subject_code ? `${room.subject_code} · ` : ''}${room.school_year || ''}`}
        title={room.name}
        subtitle={`${students.length || room.student_count || 0} students · ${room.program || 'BSCS'} · ${room.section || ''}`}
      >
        <ActionDropdown
          icon="download"
          label="Export"
          items={[
            { label: 'Gradebook (CSV)', icon: 'file', onClick: exportGradebookCsv },
            { label: 'Challenges (JSON)', icon: 'code', onClick: exportChallengesJson },
          ]}
        />
        <ActionDropdown
          icon="upload"
          label="Import"
          items={[
            { label: 'Challenges (JSON)', icon: 'code', onClick: () => setShowImportModal(true) },
          ]}
        />
        <RowMenu
          icon="dots"
          items={[
            {
              label: roomArchived ? 'Restore Class' : 'Archive Class',
              icon: 'archive',
              onClick: toggleArchiveRoom,
            },
            {
              label: 'Delete Class',
              icon: 'xCircle',
              danger: true,
              onClick: deleteThisRoom,
            },
          ]}
        />
        {tab !== 'classwork' && (
          <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId: room.room_id, roomName: room.name })}>
            <Icon name="plus" size={15} /> New challenge
          </button>
        )}
      </PageHead>

      {notice && (
        <div className="inline-notice">
          <Icon name="check" size={16} /> {notice}
        </div>
      )}

      <div className="tabs room-tabs">
        <button className={tab === 'stream' ? 'active' : ''} onClick={() => setTab('stream')}>Stream</button>
        <button className={tab === 'classwork' ? 'active' : ''} onClick={() => setTab('classwork')}>
          Classwork <span>{challenges.length}</span>
        </button>
        <button className={tab === 'people' ? 'active' : ''} onClick={() => setTab('people')}>
          People <span>{students.length}</span>
        </button>
        <button className={tab === 'monitor' ? 'active' : ''} onClick={() => setTab('monitor')}>
          <Icon name="activity" size={14} /> Live Exam Monitor
        </button>
      </div>

      {tab === 'stream' && (
        <div className="stream-layout professor-stream">
          <aside className="card room-code-card">
            <span>Room join code</span>
            <strong>{room.join_code}</strong>
            <small>Share this code with students to join</small>
            <div style={{ marginTop: 12, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
              <small style={{ color: 'var(--muted)', display: 'block' }}>Program: <b>{room.program || 'BSCS'}</b></small>
              <small style={{ color: 'var(--muted)', display: 'block' }}>Section: <b>{room.section || '—'}</b></small>
            </div>
          </aside>

          <div className="stream-feed">
            <section className="card announcement-composer">
              <div className="announcement-author">
                <span className="avatar">P</span>
                <strong>Share something with your class</strong>
              </div>
              <textarea
                rows={3}
                placeholder="Write an announcement to your class..."
                value={announcement}
                onChange={(e) => setAnnouncement(e.target.value)}
              />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 10 }}>
                <button type="button" className="btn btn-secondary" onClick={() => setAnnouncement('')}>Cancel</button>
                <button type="button" className="btn btn-primary" onClick={publishAnnouncement}>Post announcement</button>
              </div>
            </section>

            {posts.map((post, idx) => (
              <article className="card announcement-card" key={idx}>
                <div className="announcement-author">
                  <span className="avatar">P</span>
                  <div>
                    <strong>Instructor</strong>
                    <small>{post.time}</small>
                  </div>
                </div>
                <p>{post.text}</p>
              </article>
            ))}
          </div>
        </div>
      )}

      {tab === 'classwork' && (
        <div className="card">
          <div className="section-head">
            <div>
              <h2>Challenges &amp; Assignments</h2>
              <p>Problem sets assigned to students in this room</p>
            </div>
            <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId: room.room_id, roomName: room.name })}>
              <Icon name="plus" size={15} /> New challenge
            </button>
          </div>
          {challenges.length === 0 ? (
            <Empty title="No challenges yet">Post the first challenge for this room.</Empty>
          ) : (
            <Paginated items={challenges}>{(pageItems) => (<>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Challenge</th>
                    <th>Language</th>
                    <th>Deadline</th>
                    <th>Rubric Points</th>
                    <th>Test Cases</th>
                    <th>Submissions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((c) => (
                    <tr key={c.challenge_id}>
                      <td><strong>{c.title}</strong></td>
                      <td><Badge tone="blue">{c.language}</Badge></td>
                      <td>{fmtDate(c.deadline)}</td>
                      <td>
                        <Badge tone="green">100 pts</Badge>
                      </td>
                      <td>{c.test_case_count ?? '—'}</td>
                      <td><strong>{c.submission_count ?? 0}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>)}</Paginated>
          )}
        </div>
      )}

      {tab === 'monitor' && (
        <div className="card live-monitor-cockpit">
          <div className="section-head" style={{ flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className="live-indicator-dot" />
                <h2 style={{ margin: 0 }}>Live Lab Proctoring Cockpit</h2>
              </div>
              <p style={{ margin: '4px 0 0', color: 'var(--muted)' }}>
                Real-time active student coding matrix, test progress, and integrity telemetry.
              </p>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className={`btn btn-secondary ${monitorAutoRefresh ? 'active' : ''}`}
                style={{ fontSize: 12, padding: '6px 12px' }}
                onClick={() => setMonitorAutoRefresh((v) => !v)}
              >
                <Icon name="refresh" size={13} /> {monitorAutoRefresh ? 'Auto-refresh: ON (10s)' : 'Auto-refresh: OFF'}
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                style={{ fontSize: 12, padding: '6px 12px' }}
                onClick={exportRegistrarCsv}
              >
                <Icon name="download" size={13} /> Export Registrar CSV
              </button>
              <button
                type="button"
                className="btn btn-primary"
                style={{ fontSize: 12, padding: '6px 14px' }}
                disabled={monitorBusy || !monitorData?.summary?.perfect_scores}
                onClick={batchApproveAll}
              >
                <Icon name="check" size={14} /> Batch Approve 100% Passes ({monitorData?.summary?.perfect_scores || 0})
              </button>
            </div>
          </div>

          {monitorMsg && (
            <div style={{ margin: '0 0 16px', padding: '10px 14px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0', fontSize: 13, color: '#166534' }}>
              {monitorMsg}
            </div>
          )}

          {/* Filters Bar: Challenge Selector & Section Filter */}
          <div className="proctor-filter-bar" style={{ display: 'flex', gap: 14, alignItems: 'center', margin: '0 0 18px', padding: '12px 14px', background: 'var(--surface-sunken, #f8fafc)', borderRadius: 8, border: '1px solid var(--line)' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', display: 'block', marginBottom: 4 }}>
                Active Challenge
              </label>
              <select
                value={monitorChallengeId || (monitorData?.active_challenge?.challenge_id || '')}
                onChange={(e) => setMonitorChallengeId(Number(e.target.value))}
                style={{ width: '100%', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 13 }}
              >
                {challenges.map((c) => (
                  <option key={c.challenge_id} value={c.challenge_id}>
                    {c.title} ({c.language}) — Due {fmtDate(c.deadline)}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ minWidth: 160 }}>
              <label style={{ fontSize: 11, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '.05em', display: 'block', marginBottom: 4 }}>
                Section Filter
              </label>
              <select
                value={monitorSectionFilter}
                onChange={(e) => setMonitorSectionFilter(e.target.value)}
                style={{ width: '100%', padding: '6px 10px', borderRadius: 6, border: '1px solid var(--line)', fontSize: 13 }}
              >
                <option value="">All Sections</option>
                {Array.from(new Set(students.map((s) => s.section).filter(Boolean))).map((sec) => (
                  <option key={sec} value={sec}>{sec}</option>
                ))}
              </select>
            </div>
          </div>

          {/* Real-time Summary Stat Cards */}
          {monitorData?.summary && (
            <div className="proctor-stat-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginBottom: 20 }}>
              <div className="proctor-stat-card total" style={{ padding: '12px 14px', borderRadius: 8, background: '#f8fafc', border: '1px solid var(--line)' }}>
                <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>Enrolled</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#0f172a' }}>{monitorData.summary.total}</strong>
              </div>
              <div className="proctor-stat-card submitted" style={{ padding: '12px 14px', borderRadius: 8, background: '#f0fdf4', border: '1px solid #bbf7d0' }}>
                <span style={{ fontSize: 11, color: '#166534', fontWeight: 600 }}>Submitted</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#15803d' }}>{monitorData.summary.submitted}</strong>
              </div>
              <div className="proctor-stat-card coding" style={{ padding: '12px 14px', borderRadius: 8, background: '#eff6ff', border: '1px solid #bfdbfe' }}>
                <span style={{ fontSize: 11, color: '#1e40af', fontWeight: 600 }}>In Progress</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#2563eb' }}>{monitorData.summary.in_progress}</strong>
              </div>
              <div className="proctor-stat-card not-started" style={{ padding: '12px 14px', borderRadius: 8, background: '#fefce8', border: '1px solid #fef08a' }}>
                <span style={{ fontSize: 11, color: '#854d0e', fontWeight: 600 }}>Not Started</span>
                <strong style={{ display: 'block', fontSize: 20, color: '#ca8a04' }}>{monitorData.summary.not_started}</strong>
              </div>
              <div className="proctor-stat-card flagged" style={{ padding: '12px 14px', borderRadius: 8, background: monitorData.summary.flagged ? '#fef2f2' : '#f8fafc', border: monitorData.summary.flagged ? '1px solid #fecaca' : '1px solid var(--line)' }}>
                <span style={{ fontSize: 11, color: monitorData.summary.flagged ? '#991b1b' : 'var(--muted)', fontWeight: 600 }}>Flagged Integrity</span>
                <strong style={{ display: 'block', fontSize: 20, color: monitorData.summary.flagged ? '#dc2626' : '#64748b' }}>{monitorData.summary.flagged}</strong>
              </div>
            </div>
          )}

          {/* Student Matrix Table */}
          {monitorLoading && !monitorData && <Loading />}
          {monitorError && <Alert>{monitorError}</Alert>}

          {monitorData?.students && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Student ID</th>
                    <th>Section</th>
                    <th>Status</th>
                    <th>Test Progress</th>
                    <th>Score</th>
                    <th>Integrity Telemetry</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {monitorData.students
                    .filter((st) => !monitorSectionFilter || st.section === monitorSectionFilter)
                    .map((st) => (
                      <tr key={st.user_id} className={st.is_flagged ? 'proctor-row-flagged' : ''}>
                        <td>
                          <strong>{st.full_name}</strong>
                        </td>
                        <td>{st.student_number || '—'}</td>
                        <td><span className="badge">{st.section || '—'}</span></td>
                        <td>
                          {st.status === 'submitted' && <span className="status status-success"><Icon name="check" size={11} /> Submitted</span>}
                          {st.status === 'in_progress' && <span className="status status-info"><Icon name="play" size={11} /> Coding</span>}
                          {st.status === 'not_started' && <span className="status status-neutral"><Icon name="clock" size={11} /> Not Started</span>}
                        </td>
                        <td>
                          {st.total_count > 0 ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span style={{ fontSize: 12, fontWeight: 700 }}>
                                {st.passed_count}/{st.total_count}
                              </span>
                              <div style={{ width: 60, height: 6, background: '#e2e8f0', borderRadius: 3, overflow: 'hidden' }}>
                                <div
                                  style={{
                                    height: '100%',
                                    width: `${(st.passed_count / st.total_count) * 100}%`,
                                    background: st.passed_count === st.total_count ? '#10b981' : '#3b82f6',
                                  }}
                                />
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--muted)', fontSize: 12 }}>—</span>
                          )}
                        </td>
                        <td>
                          <strong style={{ fontSize: 13, color: st.score != null ? (st.score >= 75 ? '#15803d' : '#b91c1c') : 'var(--muted)' }}>
                            {st.score != null ? `${st.score} pts` : '—'}
                          </strong>
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                            {st.tab_switches > 0 && (
                              <span className={`telemetry-pill ${st.tab_switches >= 3 ? 'warn' : ''}`} title={`${st.tab_switches} tab switches`}>
                                {st.tab_switches >= 3 && <Icon name="warning" size={11} />}
                                {st.tab_switches} tabs
                              </span>
                            )}
                            {st.window_blurs > 0 && (
                              <span className="telemetry-pill" title={`${st.window_blurs} window blurs`}>
                                {st.window_blurs} blurs
                              </span>
                            )}
                            {st.copy_attempts > 0 && (
                              <span className="telemetry-pill warn" title={`${st.copy_attempts} copy attempts`}>
                                {st.copy_attempts} copy
                              </span>
                            )}
                            {!st.tab_switches && !st.window_blurs && !st.copy_attempts && (
                              <span style={{ color: 'var(--muted)', fontSize: 11 }}>Clean</span>
                            )}
                          </div>
                        </td>
                        <td>
                          {st.submission_id ? (
                            <button
                              type="button"
                              className="btn btn-secondary"
                              style={{ minHeight: 28, fontSize: 11, padding: '0 10px' }}
                              onClick={() => go('review', { submissionId: st.submission_id })}
                            >
                              Review
                            </button>
                          ) : (
                            <span style={{ color: 'var(--muted)', fontSize: 11 }}>No submission</span>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {tab === 'people' && (
        <div className="card table-card">
          <div className="section-head">
            <div>
              <h2>Student roster</h2>
              <p>{students.length} enrolled student{students.length !== 1 ? 's' : ''}</p>
            </div>
            <button className="btn btn-secondary" onClick={exportGradebookCsv}>
              <Icon name="download" size={14} /> Export roster CSV
            </button>
          </div>
          {students.length === 0 ? (
            <Empty title="No students enrolled yet">Students can join using the room code: {room.join_code}</Empty>
          ) : (
            <Paginated items={students}>{(pageItems) => (<>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Student ID</th>
                    <th>Program &amp; Section</th>
                    <th>Email</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((st) => (
                    <tr key={st.user_id}>
                      <td>
                        <div className="person-cell">
                          <span className="avatar">
                            {`${st.first_name?.[0] || ''}${st.last_name?.[0] || ''}`}
                          </span>
                          <strong>{`${st.first_name} ${st.last_name}`}</strong>
                        </div>
                      </td>
                      <td>{st.student_number || '—'}</td>
                      <td>{[st.program || room.program, st.year_level, st.section].filter(Boolean).join(' · ') || room.section || '—'}</td>
                      <td>{st.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>)}</Paginated>
          )}
        </div>
      )}

      {showImportModal && (
        <ImportChallengesModal
          roomId={room.room_id}
          onClose={() => setShowImportModal(false)}
          onImported={(count) => {
            setShowImportModal(false);
            setNotice(`Imported ${count} challenge(s) into this room.`);
            reload();
          }}
        />
      )}
    </>
  );
}

// PHASE 2: Import Challenges JSON Modal
function ImportChallengesModal({ roomId, onClose, onImported }) {
  const fileRef = useRef(null);
  const [challenges, setChallenges] = useState([]);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleFile = (file) => {
    if (!file) return;
    setFileName(file.name);
    setError('');
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const json = JSON.parse(e.target.result);
        const parsed = Array.isArray(json) ? json : json.challenges || [];
        if (!Array.isArray(parsed) || parsed.length === 0) {
          return setError('No valid challenge array found in JSON file.');
        }
        setChallenges(parsed);
      } catch (err) {
        setError(`Failed to parse JSON: ${err.message}`);
      }
    };
    reader.readAsText(file);
  };

  const submit = async () => {
    if (challenges.length === 0) return setError('No challenges to import.');
    setBusy(true);
    setError('');
    try {
      const res = await api.importRoomChallenges(roomId, challenges);
      onImported(res?.imported_count ?? challenges.length);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <Modal title="Import Challenges" subtitle="Upload a JSON challenge bank to populate assignments." onClose={onClose}>
      <div>
        <Alert>{error}</Alert>
        <div className="import-dropzone" onClick={() => fileRef.current?.click()}>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={(e) => handleFile(e.target.files[0])}
          />
          <Icon name="upload" size={28} />
          <strong>{fileName ? `Selected: ${fileName}` : 'Choose JSON challenges file'}</strong>
          <small>Contains challenge title, description, language, test_cases, and rubrics.</small>
        </div>

        {challenges.length > 0 && (
          <div style={{ marginTop: 14 }}>
            <p style={{ fontSize: 13, fontWeight: 600 }}>{challenges.length} challenge(s) found in file:</p>
            <ul style={{ margin: '6px 0 0 16px', fontSize: 12, color: 'var(--muted)' }}>
              {challenges.map((c, i) => (
                <li key={i}><b>{c.title}</b> ({c.language || 'C++'})</li>
              ))}
            </ul>
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={submit} disabled={busy || challenges.length === 0}>
            {busy ? 'Importing…' : `Import ${challenges.length} Challenge(s)`}
          </button>
        </div>
      </div>
    </Modal>
  );
}

// ---------------------------------------------------------------------------
// AI test-case helper: build a prompt to paste into any AI, then import its JSON reply
// ---------------------------------------------------------------------------
function buildTestCasePrompt({ title, description, language, samples, hidden }) {
  return [
    'You are helping a professor write test cases for an auto-graded programming exercise.',
    'Student programs read from standard input and print to standard output. They are graded by comparing stdout to the expected output exactly (trailing whitespace is ignored).',
    '',
    `PROBLEM TITLE: ${title.trim() || '(untitled)'}`,
    `LANGUAGE: ${language}`,
    'PROBLEM STATEMENT:',
    description.trim(),
    '',
    'TASK:',
    `1. Write ${samples} sample test case(s): simple, and they illustrate the problem statement.`,
    `2. Write ${hidden} hidden test case(s) for grading: typical input, smallest/boundary input, single element or empty-like input, duplicates, negative or zero values (if allowed), a tricky case that catches common mistakes, and one larger case that is still easy to verify by hand.`,
    '3. Follow the input format exactly as the problem statement describes it. Do not invent a different format.',
    '4. Work out every expected output carefully, step by step. Keep inputs small enough to verify by hand. Never guess an output.',
    `5. Also write a correct reference solution in ${language} that reads stdin and prints stdout, and make sure it produces each expected_output.`,
    '',
    'OUTPUT FORMAT: reply with ONE JSON object inside a single ```json code block and nothing else. Use \\n for line breaks inside strings. No trailing spaces. Schema:',
    '```json',
    '{',
    '  "test_cases": [',
    '    { "input": "3\\n1 2 3", "expected_output": "6", "is_hidden": false, "note": "why this case exists" }',
    '  ],',
    '  "reference_solution": "full source code as a string"',
    '}',
    '```',
  ].join('\n');
}

function parseAiTestCases(raw) {
  let text = String(raw || '').trim();
  if (!text) throw new Error('Paste the AI response first.');
  const fence = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/```\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.search(/[[{]/);
  if (start > 0) text = text.slice(start);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (end >= 0) text = text.slice(0, end + 1);

  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`That is not valid JSON (${e.message}). Ask the AI to reply with only the JSON block.`);
  }
  const arr = Array.isArray(data) ? data : (data.test_cases || data.testCases || data.tests);
  if (!Array.isArray(arr) || arr.length === 0) throw new Error('No "test_cases" array was found in the JSON.');

  const asText = (v) => (typeof v === 'string' ? v : (typeof v === 'number' || typeof v === 'boolean') ? String(v) : null);
  const clean = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\s+$/, '');
  const cases = [];
  const warnings = [];
  const seen = new Set();
  arr.slice(0, 40).forEach((c, i) => {
    const input = asText(c?.input);
    const output = asText(c?.expected_output ?? c?.output);
    if (input === null || output === null) { warnings.push(`Case ${i + 1} skipped: input and expected_output must be text.`); return; }
    const inp = clean(input);
    const out = clean(output);
    if (!inp || !out) { warnings.push(`Case ${i + 1} skipped: input or expected_output is empty.`); return; }
    if (seen.has(inp)) { warnings.push(`Case ${i + 1} skipped: same input as an earlier case.`); return; }
    seen.add(inp);
    const hid = c.is_hidden ?? c.hidden;
    cases.push({ input: inp, output: out, is_hidden: hid === true || hid === 1 || hid === 'true', note: typeof c.note === 'string' ? c.note : '' });
  });
  if (arr.length > 40) warnings.push('Only the first 40 cases were read.');
  if (cases.length === 0) throw new Error('None of the cases were usable. ' + warnings.join(' '));
  if (!cases.some((c) => c.is_hidden)) warnings.push('No hidden cases were included. Hidden cases are what prevent hardcoded answers.');
  if (!cases.some((c) => !c.is_hidden)) warnings.push('No sample cases were included, so students will have nothing to dry-run against.');

  return { cases, warnings, reference: typeof data.reference_solution === 'string' ? data.reference_solution : '' };
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}

function AiTestCasesModal({ title, description, language, onClose, onApply }) {
  const [step, setStep] = useState('prompt');
  const [samples, setSamples] = useState(2);
  const [hidden, setHidden] = useState(6);
  const [copied, setCopied] = useState('');
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState(null);
  const [mode, setMode] = useState('replace');

  const hasProblem = description.trim().length > 0;
  const prompt = hasProblem ? buildTestCasePrompt({ title, description, language, samples, hidden }) : '';

  const copy = async (what, text) => {
    if (await copyText(text)) {
      setCopied(what);
      window.setTimeout(() => setCopied(''), 2000);
    }
  };

  const check = () => {
    setError('');
    setParsed(null);
    try {
      setParsed(parseAiTestCases(pasted));
    } catch (e) {
      setError(e.message);
    }
  };

  const num = (set) => (e) => set(Math.max(0, Math.min(20, Number(e.target.value) || 0)));

  return (
    <Modal title="Generate test cases with AI" subtitle="Copy the prompt into any AI, then paste its JSON reply back here." onClose={onClose} wide>
      <div className="tabs" style={{ marginBottom: 14 }}>
        <button type="button" className={step === 'prompt' ? 'active' : ''} onClick={() => setStep('prompt')}>1. Copy prompt</button>
        <button type="button" className={step === 'paste' ? 'active' : ''} onClick={() => setStep('paste')}>2. Paste AI reply</button>
      </div>

      {step === 'prompt' && (
        <>
          {!hasProblem ? (
            <Alert kind="info">Write the problem statement first. The prompt is built from your title, instructions and language.</Alert>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 14, marginBottom: 10, alignItems: 'end', flexWrap: 'wrap' }}>
                <Field label="Sample cases"><input type="number" min={0} max={20} value={samples} onChange={num(setSamples)} style={{ width: 90 }} /></Field>
                <Field label="Hidden cases"><input type="number" min={0} max={20} value={hidden} onChange={num(setHidden)} style={{ width: 90 }} /></Field>
              </div>
              <textarea readOnly rows={14} value={prompt} onFocus={(e) => e.target.select()} style={{ width: '100%', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }} />
              <div className="form-actions">
                <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
                <button type="button" className="btn btn-secondary" onClick={() => copy('prompt', prompt)}>
                  <Icon name="file" size={14} /> {copied === 'prompt' ? 'Copied!' : 'Copy prompt'}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setStep('paste')}>Next: paste reply</button>
              </div>
            </>
          )}
        </>
      )}

      {step === 'paste' && (
        <>
          <textarea
            rows={10}
            value={pasted}
            onChange={(e) => { setPasted(e.target.value); setParsed(null); setError(''); }}
            placeholder={'Paste the AI reply here (the JSON block is enough)...'}
            style={{ width: '100%', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }}
          />
          <Alert>{error}</Alert>

          {parsed && (
            <div style={{ marginTop: 12 }}>
              {parsed.warnings.length > 0 && <Alert kind="info">{parsed.warnings.join(' ')}</Alert>}
              <p style={{ fontSize: 13, margin: '8px 0' }}>
                <b>{parsed.cases.length}</b> usable case(s) found: {parsed.cases.filter((c) => !c.is_hidden).length} sample, {parsed.cases.filter((c) => c.is_hidden).length} hidden.
              </p>
              <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
                <table>
                  <thead><tr><th>#</th><th>Type</th><th>Input</th><th>Expected output</th></tr></thead>
                  <tbody>
                    {parsed.cases.map((c, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td>{c.is_hidden ? 'Hidden' : 'Sample'}</td>
                        <td><pre style={{ margin: 0, fontSize: 12 }}>{c.input}</pre></td>
                        <td><pre style={{ margin: 0, fontSize: 12 }}>{c.output}</pre></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Alert kind="info">AI can get expected outputs wrong. Spot-check a few, ideally by running the reference solution below on the inputs, before you post.</Alert>
              {parsed.reference && (
                <button type="button" className="btn btn-secondary" style={{ marginBottom: 8 }} onClick={() => copy('ref', parsed.reference)}>
                  <Icon name="code" size={14} /> {copied === 'ref' ? 'Copied!' : 'Copy reference solution'}
                </button>
              )}
              <div style={{ display: 'flex', gap: 14, fontSize: 13, margin: '6px 0' }}>
                <label><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace existing test cases</label>
                <label><input type="radio" checked={mode === 'append'} onChange={() => setMode('append')} /> Add to existing</label>
              </div>
            </div>
          )}

          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            {!parsed ? (
              <button type="button" className="btn btn-primary" onClick={check} disabled={!pasted.trim()}>Check reply</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => onApply(parsed.cases, mode)}>
                Use {parsed.cases.length} test case{parsed.cases.length !== 1 ? 's' : ''}
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}

// Screen 12: Create Challenge (PHASE 3: Sample vs Hidden Tests + PHASE 7: 100-Point Rubric Builder)
export function CreateChallenge({ roomId, roomName, go }) {
  const [activeTab, setActiveTab] = useState(0); // 0 = Problem Specs, 1 = Test Cases, 2 = Grading Rubric
  const [tests, setTests] = useState([
    { id: 1, input: '', output: '', is_hidden: false },
    { id: 2, input: '', output: '', is_hidden: true },
  ]);
  const [rubric, setRubric] = useState(STANDARD_RUBRIC_PRESET);
  const [useCustomRubric, setUseCustomRubric] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('C++');
  const [targetSection, setTargetSection] = useState('ALL');
  const [startsAt, setStartsAt] = useState('');
  const [deadline, setDeadline] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [posted, setPosted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aiOpen, setAiOpen] = useState(false);

  const applyAiCases = (cases, mode) => {
    const stamp = Date.now();
    const fresh = cases.map((c, i) => ({ id: stamp + i, input: c.input, output: c.output, is_hidden: c.is_hidden }));
    const keep = mode === 'append' ? tests.filter((t) => t.input.trim() || t.output.trim()) : [];
    setTests([...keep, ...fresh]);
    setAiOpen(false);
  };

  const totalRubricPoints = rubric.reduce((acc, r) => acc + (Number(r.max_points) || 0), 0);
  const visibleCount = tests.filter((t) => !t.is_hidden).length;
  const hiddenCount = tests.filter((t) => t.is_hidden).length;

  const loadStandardPreset = () => setRubric(STANDARD_RUBRIC_PRESET);

  const addCriterion = () => {
    setRubric([...rubric, { id: Date.now(), criterion: 'New Criterion', description: 'Description of evaluation criteria...', max_points: 10, is_auto: false }]);
  };

  const removeCriterion = (id) => setRubric(rubric.filter((r) => r.id !== id));

  const updateCriterion = (id, field, value) => {
    setRubric(rubric.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  // Tab 0 → 1 validation
  const goToTestCases = () => {
    setSubmitted(true);
    if (!title.trim()) { setError('Please enter a challenge title.'); return; }
    if (!description.trim()) { setError('Please enter instructions / problem statement.'); return; }
    if (!deadline) { setError('Please select an assignment deadline.'); return; }
    setError('');
    setActiveTab(1);
  };

  // Tab 1 → 2 validation
  const goToRubric = () => {
    const activeTests = tests.filter((t) => t.input.trim() || t.output.trim());
    if (activeTests.length === 0) { setError('Please add at least one test case with an Expected Output.'); return; }
    const missingOutputIdx = activeTests.findIndex((t) => !t.output.trim());
    if (missingOutputIdx !== -1) { setError(`Test case #${missingOutputIdx + 1} is missing Expected Output (stdout).`); return; }
    setError('');
    setActiveTab(2);
  };

  const publish = async () => {
    setError('');
    if (!title.trim() || !description.trim() || !deadline) {
      setError('Please complete the Problem Specs tab before publishing.');
      setActiveTab(0);
      return;
    }
    const activeTests = tests.filter((t) => t.input.trim() || t.output.trim());
    if (activeTests.length === 0) {
      setError('Please add at least one test case.');
      setActiveTab(1);
      return;
    }
    if (useCustomRubric && rubric.length === 0) {
      setError('Add at least one rubric criterion.');
      setActiveTab(2);
      return;
    }
    setBusy(true);
    try {
      const rubricPayload = (useCustomRubric ? rubric : STANDARD_RUBRIC_PRESET).map((r) => ({
        criterion: r.criterion,
        description: r.description,
        max_points: Number(r.max_points) || 0,
        is_auto: r.is_auto ? 1 : 0,
      }));
      await api.createChallenge({
        room_id: roomId,
        title: title.trim(),
        description: description.trim(),
        language,
        target_section: targetSection.trim() || 'ALL',
        starts_at: startsAt ? toMysqlDate(startsAt) : null,
        deadline: toMysqlDate(deadline),
        test_cases: activeTests.map((t) => ({
          input: t.input,
          expected_output: t.output,
          is_hidden: t.is_hidden ? 1 : 0,
        })),
        rubric: rubricPayload,
        rubrics: rubricPayload,
      });
      setPosted(true);
      setTimeout(() => go('prof-room', { roomId }), 1200);
    } catch (err) {
      setError(err.message || 'Failed to post challenge');
    } finally {
      setBusy(false);
    }
  };

  const TABS = ['1. Problem Specs', '2. Test Cases', '3. Grading Rubric'];

  return (
    <>
      <button className="back-link" onClick={() => go('prof-room', { roomId })}>
        ← Back to {roomName || 'room'}
      </button>
      <PageHead
        eyebrow="New assignment"
        title="Create challenge"
        subtitle="Define the problem, sample vs hidden test cases, and multi-dimensional grading rubric."
      />

      {/* Tab bar */}
      <div className="studio-tab-bar">
        {TABS.map((label, idx) => (
          <button
            key={label}
            type="button"
            className={`studio-tab${activeTab === idx ? ' active' : ''}`}
            onClick={() => { setError(''); setActiveTab(idx); }}
          >
            {label}
            {idx === 1 && tests.length > 0 && (
              <span className="studio-tab-badge">{tests.length}</span>
            )}
            {idx === 2 && rubric.length > 0 && (
              <span className={`studio-tab-badge${totalRubricPoints === 100 ? ' valid' : ' warn'}`}>{totalRubricPoints} pts</span>
            )}
          </button>
        ))}
      </div>

      {error && <Alert>{error}</Alert>}
      {posted && (
        <div className="form-message success" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <span><Icon name="check" size={17} /> Challenge posted! Redirecting…</span>
          <button type="button" className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => go('prof-room', { roomId })}>
            View in Room →
          </button>
        </div>
      )}

      <div className="form-card studio-tab-content">
        {/* TAB 0 — Problem Specs */}
        {activeTab === 0 && (
          <section>
            <Field label="Title" error={submitted && !title.trim() ? 'Title is required' : undefined}>
              <input
                type="text"
                placeholder="e.g. Array Rotation with Two Pointers"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
            </Field>
            <div className="field" style={{ marginTop: 14 }}>
              <span>Instructions / Problem statement</span>
              <textarea
                rows={8}
                placeholder="Describe the problem, input format, constraints, and examples..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              {submitted && !description.trim() && <em>Description is required</em>}
            </div>
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="Allowed language">
                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
                </select>
              </Field>
              <Field label="Target Section" hint="Leave 'ALL' or enter specific section (e.g. BSCS 2A)">
                <input
                  type="text"
                  placeholder="e.g. ALL or BSCS 2A"
                  value={targetSection}
                  onChange={(e) => setTargetSection(e.target.value)}
                />
              </Field>
            </div>
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="Scheduled Unlock Time (Optional)" hint="Students cannot open editor until this time">
                <input
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                />
              </Field>
            </div>
            <DeadlinePicker
              value={deadline}
              onChange={setDeadline}
              error={submitted && !deadline ? 'Deadline is required' : undefined}
            />
            <div className="studio-tab-nav">
              <span />
              <button type="button" className="btn btn-primary" onClick={goToTestCases}>
                Next Step: Test Cases →
              </button>
            </div>
          </section>
        )}

        {/* TAB 1 — Test Cases */}
        {activeTab === 1 && (
          <section>
            <div className="section-head" style={{ padding: '0 0 14px', border: 0 }}>
              <div>
                <h2 style={{ margin: '0 0 4px' }}>Test cases</h2>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                  <span className="status status-success" style={{ marginRight: 8 }}><Icon name="check" size={12} /> {visibleCount} Visible Sample</span>
                  <span className="status status-warning"><Icon name="lock" size={12} /> {hiddenCount} Sealed Hidden</span>
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setAiOpen(true)}>
                  <Icon name="sparkles" size={14} /> Generate with AI
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setTests([...tests, { id: Date.now(), input: '', output: '', is_hidden: false }])}>
                  <Icon name="plus" size={14} /> Add Case
                </button>
              </div>
            </div>

            <div className="test-edit-list">
              {tests.map((test, i) => (
                <div className="test-edit" key={test.id}>
                  <div className="test-edit-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <strong>Test case {i + 1}</strong>
                      <span className={`status status-${test.is_hidden ? 'warning' : 'success'}`}>
                        <Icon name={test.is_hidden ? 'lock' : 'check'} size={12} />
                        {test.is_hidden ? 'Sealed Hidden' : 'Visible Sample'}
                      </span>
                    </div>
                    <div className="test-privacy">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={test.is_hidden}
                          onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, is_hidden: e.target.checked } : x)))}
                        />
                        <span>Hide from student</span>
                      </label>
                      {tests.length > 1 && (
                        <button type="button" onClick={() => setTests(tests.filter((x) => x.id !== test.id))}>Remove</button>
                      )}
                    </div>
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <span>Input (stdin)</span>
                      <textarea rows={3} placeholder="e.g. 5&#10;1 2 3 4 5" value={test.input} onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, input: e.target.value } : x)))} />
                    </div>
                    <div className="field">
                      <span>Expected Output (stdout)</span>
                      <textarea rows={3} placeholder="e.g. 3 4 5 1 2" value={test.output} onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, output: e.target.value } : x)))} />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="studio-tab-nav">
              <button type="button" className="btn btn-secondary" onClick={() => setActiveTab(0)}>← Back</button>
              <button type="button" className="btn btn-primary" onClick={goToRubric}>
                Next Step: Grading Rubric →
              </button>
            </div>
          </section>
        )}

        {/* TAB 2 — Grading Rubric */}
        {activeTab === 2 && (
          <section>
            <div className="section-head" style={{ padding: '0 0 14px', border: 0 }}>
              <div>
                <h2 style={{ margin: '0 0 4px' }}>Grading Rubric</h2>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>Fully customizable: edit any criterion, add or delete, or reset to the standard preset.</p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <label className="rubric-auto-checkbox">
                  <input type="checkbox" checked={useCustomRubric} onChange={(e) => setUseCustomRubric(e.target.checked)} />
                  <span>Use Custom Rubric</span>
                </label>
                <span className={`rubric-total-badge${totalRubricPoints === 100 ? ' valid' : ' warning'}`}>
                  Total: <b>{totalRubricPoints} / 100 pts</b>
                </span>
                {useCustomRubric && (
                  <>
                    <button type="button" className="btn btn-secondary" onClick={loadStandardPreset}>
                      <Icon name="sparkles" size={14} /> Reset to Standard (60/20/10/10)
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={addCriterion}>
                      <Icon name="plus" size={14} /> Add Criterion
                    </button>
                  </>
                )}
              </div>
            </div>

            {!useCustomRubric && (
              <p style={{ color: 'var(--muted)', fontSize: 13, margin: '0 0 8px' }}>
                The standard CS Lab rubric (60/20/10/10) will be applied. Toggle "Use Custom Rubric" to edit.
              </p>
            )}

            <div className="rubric-builder-list" style={useCustomRubric ? undefined : { display: 'none' }}>
              {rubric.map((r, idx) => (
                <div className="rubric-row-edit" key={r.id}>
                  <div className="rubric-row-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
                      <span className="rubric-index-badge">{idx + 1}</span>
                      <input type="text" className="rubric-title-input" value={r.criterion} onChange={(e) => updateCriterion(r.id, 'criterion', e.target.value)} placeholder="Criterion title" />
                    </div>
                    <div className="rubric-row-actions">
                      <label className="rubric-auto-checkbox">
                        <input type="checkbox" checked={r.is_auto} onChange={(e) => updateCriterion(r.id, 'is_auto', e.target.checked)} />
                        <span>Auto-calculated</span>
                      </label>
                      <div className="rubric-points-input-wrap">
                        <input type="number" min={0} max={100} value={r.max_points} onChange={(e) => updateCriterion(r.id, 'max_points', Number(e.target.value))} />
                        <span>pts</span>
                      </div>
                      <button type="button" className="btn-text-danger" onClick={() => removeCriterion(r.id)} aria-label="Remove criterion">
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                  </div>
                  <textarea className="rubric-desc-input" rows={2} value={r.description} onChange={(e) => updateCriterion(r.id, 'description', e.target.value)} placeholder="Evaluation guidelines for this criterion..." />
                </div>
              ))}
            </div>

            <div className="studio-tab-nav">
              <button type="button" className="btn btn-secondary" onClick={() => setActiveTab(1)}>← Back</button>
            </div>
          </section>
        )}
      </div>

      {/* Persistent Publish Action Bar */}
      <div className="studio-publish-bar">
        <div className="studio-publish-status">
          {title.trim() ? <span className="studio-pub-check"><Icon name="check" size={13} /> Title set</span> : <span className="studio-pub-todo">Title missing</span>}
          {tests.filter((t) => t.output.trim()).length > 0 ? <span className="studio-pub-check"><Icon name="check" size={13} /> {tests.length} test cases</span> : <span className="studio-pub-todo">No test cases</span>}
          <span className={totalRubricPoints === 100 ? 'studio-pub-check' : 'studio-pub-todo'}><Icon name={totalRubricPoints === 100 ? 'check' : 'warning'} size={13} /> Rubric: {totalRubricPoints} pts</span>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={() => go('prof-room', { roomId })}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={publish}>
            <Icon name="check" size={14} /> {busy ? 'Publishing…' : 'Publish Challenge'}
          </button>
        </div>
      </div>

      {aiOpen && (
        <AiTestCasesModal
          title={title}
          description={description}
          language={language}
          onClose={() => setAiOpen(false)}
          onApply={applyAiCases}
        />
      )}
    </>
  );
}

// Screen 13: Submissions List
export function SubmissionsList({ go }) {
  const [language, setLanguage] = useState('');
  const [status, setStatus] = useState('');
  const [schoolYear, setSchoolYear] = useState('');
  const [semester, setSemester] = useState('');
  const [yearLevel, setYearLevel] = useState('');
  const [section, setSection] = useState('');

  const { data: termData } = useLoad(() => api.academicTerm());
  const { data, error, loading } = useLoad(
    () => api.submissions({ language, status, school_year: schoolYear, semester, year_level: yearLevel, section }),
    [language, status, schoolYear, semester, yearLevel, section]
  );
  const rows = list(data, 'submissions');

  const syList = termData?.available_school_years || [];
  const semList = termData?.available_semesters || [];
  const ylList = termData?.available_year_levels || [];
  const secList = termData?.available_sections || [];

  return (
    <>
      <PageHead title="Submissions" subtitle="Review scores, rubric evaluations, and academic integrity warnings." />

      <div className="filter-bar submission-filters">
        <select value={schoolYear} onChange={(e) => setSchoolYear(e.target.value)}>
          <option value="">All School Years</option>
          {syList.map((sy) => <option key={sy} value={sy}>{sy}</option>)}
        </select>
        <select value={semester} onChange={(e) => setSemester(e.target.value)}>
          <option value="">All Semesters</option>
          {semList.map((sm) => <option key={sm} value={sm}>{sm}</option>)}
        </select>
        <select value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
          <option value="">All Year Levels</option>
          {ylList.map((yl) => <option key={yl} value={yl}>{yl}</option>)}
        </select>
        <select value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">All Sections</option>
          {secList.map((sc) => <option key={sc} value={sc}>{sc}</option>)}
        </select>
        <select value={language} onChange={(e) => setLanguage(e.target.value)}>
          <option value="">All Languages</option>
          {LANGUAGES.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="graded">Needs review</option>
          <option value="reviewed">Reviewed</option>
        </select>
        <span>{rows.length} submission{rows.length !== 1 ? 's' : ''}</span>
      </div>

      <div className="card table-card">
        {loading ? <Loading /> : error ? <Alert>{error}</Alert> : rows.length === 0 ? (
          <Empty title="No submissions yet">Student submissions will appear here after they submit solutions.</Empty>
        ) : (
          <Paginated items={rows}>{(pageItems) => (<>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Challenge / Room</th>
                  <th>Submitted</th>
                  <th>Language</th>
                  <th>Auto / Final</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((s) => {
                  const isReviewed = s.status === 'reviewed';
                  return (
                    <tr key={s.submission_id} className="click-row" onClick={() => go('review', { submissionId: s.submission_id })}>
                      <td>
                        <div className="person-cell">
                          <span className="avatar">
                            {(s.student_name || 'S').split(' ').map((x) => x[0]).join('')}
                          </span>
                          <strong>{s.student_name}</strong>
                        </div>
                      </td>
                      <td>
                        <strong>{s.challenge_title}</strong>
                        <small>{s.room_name}</small>
                      </td>
                      <td>{fmtDate(s.submitted_at)}</td>
                      <td>{s.language}</td>
                      <td><strong className="score">{s.final_score != null ? `${s.final_score}%` : '—'}</strong></td>
                      <td>
                        <span className={`status status-${isReviewed ? 'success' : 'warning'}`}>
                          <span className="status-dot" />{isReviewed ? 'Reviewed' : 'Needs review'}
                        </span>
                      </td>
                      <td>
                        <button className="btn btn-secondary" style={{ fontSize: 11, minHeight: 30, padding: '0 9px' }} onClick={() => go('review', { submissionId: s.submission_id })}>
                          Review &amp; Grade
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>)}</Paginated>
        )}
      </div>
    </>
  );
}

// Screen 14: Review Screen (PHASE 7: Full Rubric Grading with per-criterion scores & auto-sum)
export function ReviewScreen({ submissionId, go }) {
  const askConfirm = useConfirm();
  const { data, error, loading } = useLoad(() => api.submission(submissionId), [submissionId]);
  const [rubricScores, setRubricScores] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState(false);

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const s = data.submission || data;
  const results = data.test_results || s.test_results || [];
  const activity = data.activity || s.activity || [];
  const review = data.review || s.review;

  const passedTests = results.filter((r) => r.passed).length;
  const totalTests = results.length || 1;
  const autoRatio = totalTests > 0 ? passedTests / totalTests : 0;

  // Rubric criteria from challenge or fallback standard 4-criteria
  const criteria = data.rubrics || s.rubrics || STANDARD_RUBRIC_PRESET;

  // Initialize rubric scores if not yet set
  const currentScores = rubricScores ?? (() => {
    const existing = review?.rubric_scores || s.rubric_scores || {};
    const initial = {};
    criteria.forEach((c) => {
      if (existing[c.criterion] !== undefined) {
        initial[c.criterion] = Number(existing[c.criterion]);
      } else if (c.is_auto) {
        initial[c.criterion] = Math.round(c.max_points * autoRatio);
      } else {
        initial[c.criterion] = Math.round(c.max_points * 0.8);
      }
    });
    return initial;
  })();

  const computedTotal = Object.values(currentScores).reduce((a, b) => a + (Number(b) || 0), 0);
  const feedbackVal = feedback ?? review?.feedback ?? '';

  const updateCriterionScore = (critName, val) => {
    const num = Math.max(0, Number(val) || 0);
    setRubricScores({
      ...currentScores,
      [critName]: num,
    });
  };

  const tabSwitches = activity.find((a) => a.event_type === 'tab_switch')?.event_count || 0;
  const copyAttempts = activity.find((a) => a.event_type === 'copy_attempt')?.event_count || 0;
  const cutAttempts = activity.find((a) => a.event_type === 'cut_attempt')?.event_count || 0;
  const pasteAttempts = activity.find((a) => a.event_type === 'paste_attempt')?.event_count || 0;

  const save = async () => {
    if (computedTotal < 0 || computedTotal > 100) {
      return setMsg({ kind: 'error', text: 'Total score must be between 0 and 100.' });
    }
    const ok = await askConfirm({
      title: 'Save grade?',
      message: `Save ${computedTotal}/100 and this rubric review for the submission?`,
      confirmLabel: 'Save grade',
    });
    if (!ok) return;
    setBusy(true);
    setMsg({ kind: '', text: '' });
    try {
      await api.gradeSubmission(submissionId, {
        score: computedTotal,
        feedback: feedbackVal.trim(),
        rubric_scores: currentScores,
      });
      setMsg({ kind: 'success', text: 'Grade and rubric review saved successfully.' });
    } catch (err) {
      setMsg({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go('submissions')}>
        ← Back to submissions
      </button>

      <PageHead
        eyebrow={`${s.challenge_title || 'Challenge'} · Submitted ${fmtDate(s.submitted_at)}`}
        title={`Review ${s.student_name || 'Student'}`}
        subtitle={`${s.room_name || 'Room'}`}
      >
        <span className={`status status-${s.status === 'reviewed' ? 'success' : 'warning'}`}>
          <span className="status-dot" />{s.status === 'reviewed' ? 'Reviewed' : 'Needs review'}
        </span>
      </PageHead>

      <div className="review-grid">
        <div className="review-main">
          <section className="card">
            <div className="section-head">
              <div>
                <h2>Student code</h2>
                <p>main.{s.language === 'Python' ? 'py' : s.language === 'Java' ? 'java' : 'cpp'} · {s.language}</p>
              </div>
              <span className="code-lines">{(s.code || '').split('\n').length} lines</span>
            </div>
            <pre className="code-review">{s.code}</pre>
          </section>

          <section className="card test-list">
            <div className="section-head">
              <div>
                <h2>Automated test results</h2>
                <p>{passedTests} of {results.length} passed</p>
              </div>
              <strong className="big-score">{s.final_score != null ? `${s.final_score}%` : `${Math.round(autoRatio * 100)}%`}</strong>
            </div>
            {results.map((r, i) => (
              <div className="test-row" key={r.test_case_id ?? i}>
                <span className={`test-icon ${r.passed ? 'pass' : 'fail'}`}>
                  <Icon name={r.passed ? 'check' : 'x'} size={15} />
                </span>
                <div style={{ flex: 1 }}>
                  <strong>Test case {i + 1}</strong>
                  {r.is_hidden && <small style={{ marginLeft: 8, color: 'var(--muted)' }}>(Sealed test)</small>}
                </div>
                <span className={`status status-${r.passed ? 'success' : 'danger'}`}>
                  <span className="status-dot" />{r.passed ? 'Passed' : 'Failed'}
                </span>
              </div>
            ))}
          </section>
        </div>

        <aside className="review-side">
          <section className="card">
            <h2>Activity &amp; Integrity report</h2>
            <p className="muted">Recorded during practical exam attempt</p>
            <div className="activity-grid">
              <div><Icon name="warning" /><strong>{tabSwitches}</strong><span>Tab switches</span></div>
              <div><Icon name="file" /><strong>{copyAttempts}</strong><span>Copy attempts</span></div>
              <div><Icon name="file" /><strong>{cutAttempts}</strong><span>Cut attempts</span></div>
              <div><Icon name="file" /><strong>{pasteAttempts}</strong><span>Paste attempts</span></div>
            </div>
            {tabSwitches > 0 && (
              <div className="integrity-note">
                <Icon name="shield" size={17} />
                <span><strong>Review recommended</strong>: {tabSwitches} tab switch(es) recorded during this attempt.</span>
              </div>
            )}
          </section>

          {/* PHASE 7: Professor Rubric Grading Panel */}
          <section className="card review-form">
            <div className="section-head" style={{ padding: '18px 20px 12px', border: 0 }}>
              <div>
                <h2>Rubric Evaluation</h2>
                <p>Enter points per criterion (Auto-sums to total)</p>
              </div>
              <div className="rubric-score-total-pill">
                <span>Total:</span>
                <strong>{computedTotal} / 100</strong>
              </div>
            </div>

            {msg.text && (
              <div style={{ margin: '0 20px 12px' }}>
                <Alert kind={msg.kind || 'info'}>{msg.text}</Alert>
              </div>
            )}

            <div className="rubric-criteria-scores" style={{ margin: '0 20px' }}>
              {criteria.map((c) => {
                const currentVal = currentScores[c.criterion] ?? 0;
                return (
                  <div className="rubric-score-item" key={c.criterion}>
                    <div className="rubric-score-header">
                      <div>
                        <strong>{c.criterion}</strong>
                        {c.is_auto && <small className="badge-auto-pill">Auto-evaluated</small>}
                      </div>
                      <div className="rubric-score-input-box">
                        <input
                          type="number"
                          min={0}
                          max={c.max_points}
                          value={currentVal}
                          onChange={(e) => updateCriterionScore(c.criterion, e.target.value)}
                        />
                        <span>/ {c.max_points} pts</span>
                      </div>
                    </div>
                    {c.description && <p className="rubric-score-desc">{c.description}</p>}
                  </div>
                );
              })}
            </div>

            <div className="field" style={{ marginTop: 16 }}>
              <span>Faculty Feedback</span>
              <textarea
                rows={4}
                value={feedbackVal}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Constructive feedback on student logic, efficiency, and code style..."
              />
            </div>

            <button className="btn btn-primary full" onClick={save} disabled={busy}>
              {busy ? 'Saving review…' : `Save Review (${computedTotal} pts)`}
            </button>
          </section>
        </aside>
      </div>
    </>
  );
}
