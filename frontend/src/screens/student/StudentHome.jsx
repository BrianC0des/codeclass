import { useState } from 'react';
import { api } from '../../api.js';
import { useConfirm, Alert, Empty, Field, Icon, Loading, Modal, PageHead, fmtDate, useLoad } from '../../components.jsx';
import { list, PROGRAMS, BANNER_THEMES, isArchived, roomKey, cid, uniqSorted, EMPTY_FILTERS, isDone, isMissing, byDeadline, leaveRoomById } from './shared.jsx';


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


// Identical in structure to the filter bar in Professor.jsx.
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


function StudentRoomCard({ r, idx, go, onLeft, onError }) {
  const askConfirm = useConfirm();
  const theme = BANNER_THEMES[idx % BANNER_THEMES.length];
  const instructorName = r.professor_name || 'Prof. Course Faculty';
  const initials = instructorName.split(' ').map((n) => n[0]).join('').substring(0, 2);

  const leave = async (e) => {
    e.stopPropagation();
    const ok = await askConfirm({
      title: 'Leave class?',
      message: `Leave "${r.name}"? You will lose access to its challenges and grades.`,
      confirmLabel: 'Leave class',
      tone: 'danger',
    });
    if (!ok) return;
    try { await leaveRoomById(r); onLeft(); } catch (err) { onError(err.message); }
  };

  return (
    <div className="room-card classroom-banner-card" onClick={() => go('student-room', { roomId: roomKey(r) })}>
      <div className="classroom-card-banner" style={{ background: theme.bg }}>
        <div className="classroom-banner-head">
          <span className="classroom-subject-code">{r.subject_code || 'CS LAB'}</span>
          <span className="classroom-program-pill">{r.program || 'BSCS'}</span>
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
          <span>Enrolled</span>
        </div>
        <div className="metadata-badges">
          {r.school_year && <span>{r.school_year}</span>}
          {r.semester && <span>{r.semester}</span>}
        </div>
        <div style={{ marginTop: 10 }}>
          <button type="button" className="btn-text-danger" onClick={leave}>Leave Class</button>
        </div>
      </div>
    </div>
  );
}


// ---------------------------------------------------------------------------
// Unified Student Home (Dashboard + My Rooms) and Archived classes
// ---------------------------------------------------------------------------
function StudentHome({ go, archivedView = false }) {
  const { data: dash } = useLoad(() => (archivedView ? Promise.resolve(null) : api.dashboard()), [archivedView]);
  const { data, error, loading, reload } = useLoad(
    () => api.rooms(archivedView ? { archived: 1 } : {}),
    [archivedView]
  );
  const [joining, setJoining] = useState(false);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [actionError, setActionError] = useState('');

  const pending = list(dash?.challenges, 'items').filter((c) => !isDone(c)).sort(byDeadline);
  const imminent = pending.find((c) => !isMissing(c)) || pending[0] || null;

  const scoped = list(data, 'rooms').filter((r) => (archivedView ? isArchived(r) : !isArchived(r)));
  const rooms = filterRooms(scoped, query, filters);
  const options = {
    programs: uniqSorted(PROGRAMS, scoped.map((r) => r.program)),
    schoolYears: uniqSorted(scoped.map((r) => r.school_year)),
    semesters: uniqSorted(scoped.map((r) => r.semester)),
    yearLevels: uniqSorted(scoped.map((r) => r.year_level)),
    sections: uniqSorted(scoped.map((r) => r.section)),
  };

  return (
    <>
      {archivedView ? (
        <PageHead eyebrow="Enrollment" title="Archived classes" subtitle="Classes your professor has archived. Your work and grades stay available." >
          <button className="btn btn-secondary" onClick={() => go('student-dashboard')}>Back to Home</button>
        </PageHead>
      ) : (
        <PageHead eyebrow="Student workspace" title="Welcome back" subtitle="Here’s what’s due and the classes you’re enrolled in." />
      )}

      {!archivedView && imminent && (
        <div className="due-soon-top-banner">
          <div className="due-soon-badge-pill">
            <Icon name="clock" size={15} />
            <span>{isMissing(imminent) ? 'Past Due' : 'Due Soon'}</span>
          </div>
          <div className="due-soon-info">
            <strong>{imminent.title}</strong>
            <span>{imminent.room_name} · Due {fmtDate(imminent.deadline)}</span>
          </div>
          <div className="due-soon-actions">
            <button className="btn btn-primary" onClick={() => go('editor', { challengeId: cid(imminent) })}>
              Solve Now <Icon name="arrow" size={14} />
            </button>
            <button className="btn btn-secondary" onClick={() => go('todo')}>
              View To-do{pending.length > 1 ? ` (${pending.length})` : ''}
            </button>
          </div>
        </div>
      )}

      <div className="section-head" style={{ padding: '4px 0 12px', border: 0 }}>
        <div>
          <h2>{archivedView ? 'Archived classes' : 'Enrolled classes'}</h2>
          <p>{rooms.length} class{rooms.length !== 1 ? 'es' : ''}</p>
        </div>
        {!archivedView && (
          <button className="btn btn-primary" onClick={() => setJoining(true)}>
            <Icon name="plus" size={15} /> Join Class
          </button>
        )}
      </div>

      <RoomFilterBar query={query} onQuery={setQuery} filters={filters} onFilters={setFilters} options={options} />
      <Alert>{actionError}</Alert>

      {loading ? <Loading /> : error ? <Alert>{error}</Alert> : rooms.length === 0 ? (
        <div className="card">
          <Empty title={archivedView ? 'No archived classes' : 'No classes found'}>
            {archivedView ? 'Archived classes will show up here.' : 'Join a class with the 6-character code from your professor, or adjust your filters.'}
          </Empty>
        </div>
      ) : (
        <div className="room-grid">
          {rooms.map((r, idx) => (
            <StudentRoomCard
              key={roomKey(r)}
              r={r}
              idx={idx}
              go={go}
              onLeft={() => { setActionError(''); reload(); }}
              onError={setActionError}
            />
          ))}
        </div>
      )}

      {joining && (
        <JoinRoomModal
          onClose={() => setJoining(false)}
          onJoined={(room) => {
            setJoining(false);
            reload();
            if (room?.room_id) go('student-room', { roomId: room.room_id });
          }}
        />
      )}
    </>
  );
}


export function StudentDashboard(props) { return <StudentHome {...props} />; }

export function StudentRooms(props) { return <StudentHome {...props} />; }

export function StudentArchived(props) { return <StudentHome {...props} archivedView />; }


function JoinRoomModal({ onClose, onJoined }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    const clean = code.trim().toUpperCase();
    if (!clean) return setError('Enter the join code from your professor.');
    setBusy(true);
    try {
      const res = await api.joinRoom(clean);
      onJoined(res.room || res);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Join a Room" subtitle="Enter the 6-character room code from your professor." onClose={onClose}>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label="Join code" hint="Six alphanumeric characters, e.g. K7P2QX">
          <input type="text" className="mono" value={code} onChange={(e) => setCode(e.target.value)} maxLength={16} autoFocus placeholder="e.g. DSVTFY" />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Joining…' : 'Join room'}</button>
        </div>
      </form>
    </Modal>
  );
}
