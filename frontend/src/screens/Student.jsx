import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useConfirm, Paginated,
  Alert, Badge, Empty, Field, Icon, Loading, Modal, PageHead, StatusBadge, fmtDate, useLoad,
} from '../components.jsx';
import CodeEditor, { clearDraft } from '../components/CodeEditor.jsx';
import ConsoleTerminal from '../components/ConsoleTerminal.jsx';

const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);
const PROGRAMS = ['BSCS', 'BSIT', 'ACT-AD', 'ACT-NT'];
const BANNER_THEMES = [
  { bg: 'linear-gradient(135deg, #10b981 0%, #047857 100%)', code: 'emerald' },
  { bg: 'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)', code: 'blue' },
  { bg: 'linear-gradient(135deg, #6366f1 0%, #4338ca 100%)', code: 'indigo' },
  { bg: 'linear-gradient(135deg, #475569 0%, #1e293b 100%)', code: 'slate' },
];

const STANDARD_RUBRIC_FALLBACK = [
  { criterion: 'Automated Test Case Correctness', description: 'Evaluated automatically against all public sample and sealed test cases.', max_points: 60, is_auto: true },
  { criterion: 'Algorithm Efficiency & Performance', description: 'Optimal time and space complexity, efficient data structures, avoiding quadratic recursion.', max_points: 20, is_auto: false },
  { criterion: 'Code Structure & Formatting', description: 'Clean functional decomposition, naming conventions, indentation, and readability.', max_points: 10, is_auto: false },
  { criterion: 'Edge Case & Error Handling', description: 'Defensive validation against null pointers, empty data structures, and boundary limits.', max_points: 10, is_auto: false },
];

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------
const isArchived = (r) => Number(r?.is_archived) === 1 || r?.is_archived === true;
const roomKey = (r) => r?.room_id ?? r?.id;
const cid = (c) => c?.challenge_id ?? c?.id;
const uniqSorted = (...lists) => [...new Set(lists.flat().filter(Boolean))].sort();
const EMPTY_FILTERS = { program: '', schoolYear: '', semester: '', yearLevel: '', section: '' };

// A challenge counts as finished once a submission exists and it has left the draft states.
const isDone = (c) => !!c?.submission_id && !!c.status && !['in_progress', 'not_started'].includes(c.status);
const isMissing = (c) => !isDone(c) && !!c?.deadline && new Date(c.deadline).getTime() < Date.now();
const byDeadline = (a, b) => (new Date(a.deadline).getTime() || Infinity) - (new Date(b.deadline).getTime() || Infinity);

async function leaveRoomById(room) {
  if (!api.leaveRoom) throw new Error('Leaving classes is not available yet: the API has no leave endpoint.');
  return api.leaveRoom(roomKey(room));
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

// ---------------------------------------------------------------------------
// To-do: Assigned / Missing / Completed across all enrolled rooms
// ---------------------------------------------------------------------------
export function StudentTodo({ go }) {
  const { data, error, loading } = useLoad(() => api.dashboard());
  const [tab, setTab] = useState('assigned');
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;

  const rows = list(data?.challenges, 'items');
  const groups = {
    assigned: rows.filter((c) => !isDone(c) && !isMissing(c)).sort(byDeadline),
    missing: rows.filter(isMissing).sort(byDeadline),
    completed: rows.filter(isDone),
  };
  const current = groups[tab];
  const tabs = [
    ['assigned', 'Assigned'],
    ['missing', 'Missing'],
    ['completed', 'Completed / Graded'],
  ];

  return (
    <>
      <PageHead eyebrow="Student workspace" title="To-do" subtitle="Everything assigned to you across your enrolled classes." />

      <div className="tabs room-tabs">
        {tabs.map(([key, label]) => (
          <button key={key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label} <span>{groups[key].length}</span>
          </button>
        ))}
      </div>

      <section className="card table-card">
        {current.length === 0 ? (
          <Empty title={tab === 'assigned' ? 'All caught up' : tab === 'missing' ? 'Nothing missing' : 'No completed work yet'}>
            {tab === 'assigned' ? 'No open challenges right now.' : tab === 'missing' ? 'You have no overdue challenges.' : 'Submitted and graded work will appear here.'}
          </Empty>
        ) : (
          <Paginated items={current}>{(pageItems) => (<>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Challenge</th><th>Deadline</th><th>Status</th><th>Score</th><th /></tr>
              </thead>
              <tbody>
                {pageItems.map((c) => (
                  <tr key={cid(c)}>
                    <td>
                      <strong>{c.title}</strong>
                      <small style={{ display: 'block', color: 'var(--muted)' }}>{c.room_name}</small>
                    </td>
                    <td>{fmtDate(c.deadline)}</td>
                    <td><StatusBadge status={c.status || 'not_started'} /></td>
                    <td><strong className="score">{c.final_score != null ? `${c.final_score}%` : '—'}</strong></td>
                    <td style={{ textAlign: 'right' }}>
                      {isDone(c) ? (
                        <button className="btn btn-secondary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('result', { submissionId: c.submission_id })}>
                          View Result
                        </button>
                      ) : (
                        <button className="btn btn-primary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('editor', { challengeId: cid(c) })}>
                          {c.status === 'in_progress' ? 'Continue' : 'Solve Now'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>)}</Paginated>
        )}
      </section>
    </>
  );
}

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

// Student Room View: Announcements, Coding Challenges, My Rubric Grades, People
export function StudentRoomView({ roomId, go }) {
  const askConfirm = useConfirm();
  const { data, error, loading } = useLoad(() => api.room(roomId), [roomId]);
  const [tab, setTab] = useState('stream');
  const [leaveError, setLeaveError] = useState('');

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const room = data.room || data;
  const challenges = data.challenges || room.challenges || [];
  const students = data.students || [];
  const archived = isArchived(room);
  const graded = challenges.filter((c) => isDone(c));

  const leaveThisRoom = async () => {
    const ok = await askConfirm({
      title: 'Leave class?',
      message: `Leave "${room.name}"? You will lose access to its challenges and grades.`,
      confirmLabel: 'Leave class',
      tone: 'danger',
    });
    if (!ok) return;
    setLeaveError('');
    try {
      await leaveRoomById({ ...room, room_id: room.room_id ?? roomId });
      go('student-dashboard');
    } catch (err) {
      setLeaveError(err.message);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go(archived ? 'archived' : 'student-dashboard')}>
        <Icon name="arrow" size={13} /> {archived ? 'Back to archived classes' : 'Back to classes'}
      </button>
      <PageHead
        eyebrow={`Enrolled Class · ${room.subject_code ? `${room.subject_code} · ` : ''}${room.program || 'BSCS'}`}
        title={room.name}
        subtitle={room.professor_name ? `Professor ${room.professor_name} · ${room.section || ''}` : undefined}
      >
        <button className="btn btn-secondary" onClick={leaveThisRoom}>Leave Class</button>
      </PageHead>
      <Alert>{leaveError}</Alert>

      <div className="tabs room-tabs">
        <button className={tab === 'stream' ? 'active' : ''} onClick={() => setTab('stream')}>Announcements</button>
        <button className={tab === 'classwork' ? 'active' : ''} onClick={() => setTab('classwork')}>
          Coding Challenges <span>{challenges.length}</span>
        </button>
        <button className={tab === 'grades' ? 'active' : ''} onClick={() => setTab('grades')}>
          My Rubric Grades <span>{graded.length}</span>
        </button>
        <button className={tab === 'people' ? 'active' : ''} onClick={() => setTab('people')}>
          People <span>{students.length || 1}</span>
        </button>
      </div>

      {tab === 'stream' && (
        <div className="stream-layout">
          <aside className="card upcoming-card">
            <div className="section-head">
              <div>
                <h2>Upcoming</h2>
                <p>Due soon</p>
              </div>
            </div>
            {challenges.filter((c) => !isDone(c)).slice(0, 3).map((c) => (
              <button key={cid(c)} onClick={() => go('editor', { challengeId: cid(c) })}>
                <strong>{c.title}</strong>
                <small>Due {fmtDate(c.deadline)}</small>
              </button>
            ))}
            <button className="text-link" onClick={() => setTab('classwork')}>View all challenges</button>
          </aside>

          <div className="stream-feed">
            <article className="card announcement-card">
              <div className="announcement-author">
                <span className="avatar">{room.professor_name?.[0] || 'P'}</span>
                <div>
                  <strong>{room.professor_name ? `Prof. ${room.professor_name}` : 'Course Instructor'}</strong>
                  <small>Room Announcement</small>
                </div>
              </div>
              <p>Welcome to {room.name}! Please make sure to check the Coding Challenges tab for active programming challenges. Use the "Run Code" dry-run button before final submission to verify sample tests.</p>
            </article>
          </div>
        </div>
      )}

      {tab === 'classwork' && (
        <div className="card">
          <div className="section-head">
            <div>
              <h2>Coding Challenges</h2>
              <p>Solve in the built-in browser IDE before the deadline</p>
            </div>
            <span>{challenges.length} challenge{challenges.length !== 1 ? 's' : ''}</span>
          </div>
          {challenges.length === 0 ? (
            <Empty title="No challenges posted yet">Check back later or ask your professor.</Empty>
          ) : (
            <Paginated items={challenges}>{(pageItems) => (<>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Challenge</th>
                    <th>Language</th>
                    <th>Deadline</th>
                    <th>Status</th>
                    <th>Score</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((c) => (
                    <tr key={cid(c)}>
                      <td><strong>{c.title}</strong></td>
                      <td><Badge tone="blue">{c.language}</Badge></td>
                      <td>{fmtDate(c.deadline)}</td>
                      <td><StatusBadge status={c.status || 'not_started'} /></td>
                      <td><strong className="score">{c.final_score != null ? `${c.final_score}%` : '—'}</strong></td>
                      <td style={{ textAlign: 'right' }}>
                        {isDone(c) ? (
                          <button className="btn btn-secondary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('result', { submissionId: c.submission_id })}>
                            View result
                          </button>
                        ) : (
                          <button className="btn btn-primary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('editor', { challengeId: cid(c) })}>
                            {c.status === 'in_progress' ? 'Continue' : 'Solve Now'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>)}</Paginated>
          )}
        </div>
      )}

      {tab === 'grades' && (
        <div className="card">
          <div className="section-head">
            <div>
              <h2>My Rubric Grades</h2>
              <p>Scores and instructor feedback for submitted work in this class</p>
            </div>
          </div>
          {graded.length === 0 ? (
            <Empty title="No graded work yet">Submit a challenge to see its rubric breakdown here.</Empty>
          ) : (
            <Paginated items={graded}>{(pageItems) => (<>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Challenge</th><th>Status</th><th>Score</th><th>Feedback</th><th /></tr>
                </thead>
                <tbody>
                  {pageItems.map((c) => (
                    <tr key={cid(c)} className="click-row" onClick={() => go('result', { submissionId: c.submission_id })}>
                      <td><strong>{c.title}</strong></td>
                      <td><StatusBadge status={c.status} /></td>
                      <td><strong className="score">{c.final_score != null ? `${c.final_score}%` : '—'}</strong></td>
                      <td><span className="muted feedback-preview">{c.feedback || 'No feedback yet'}</span></td>
                      <td style={{ textAlign: 'right' }}>
                        <button className="btn btn-secondary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={(e) => { e.stopPropagation(); go('result', { submissionId: c.submission_id }); }}>
                          View rubric
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>)}</Paginated>
          )}
        </div>
      )}

      {tab === 'people' && (
        <div className="people-grid">
          <section className="card people-card">
            <div className="section-head">
              <div>
                <h2>Instructor</h2>
                <p>Course professor</p>
              </div>
            </div>
            <div className="person-row">
              <span className="avatar large">{room.professor_name?.[0] || 'P'}</span>
              <div>
                <strong>{room.professor_name ? `Prof. ${room.professor_name}` : 'Course Instructor'}</strong>
                <small>Faculty instructor</small>
              </div>
            </div>
          </section>

          <section className="card people-card">
            <div className="section-head">
              <div>
                <h2>Classmates</h2>
                <p>{students.length} enrolled student{students.length !== 1 ? 's' : ''}</p>
              </div>
            </div>
            {students.length === 0 ? (
              <p style={{ padding: '20px', color: 'var(--muted)', fontSize: 11, margin: 0 }}>You are among the first to join this room.</p>
            ) : (
              students.map((st) => (
                <div className="person-row" key={st.user_id}>
                  <span className="avatar">{`${st.first_name?.[0] || ''}${st.last_name?.[0] || ''}`}</span>
                  <div>
                    <strong>{`${st.first_name} ${st.last_name}`}</strong>
                    <small>{st.student_number ? `${st.student_number} · ` : ''}{st.section || room.section || 'Student'}</small>
                  </div>
                </div>
              ))
            )}
          </section>
        </div>
      )}
    </>
  );
}

const STARTERS = {
  'C++': '#include <iostream>\nusing namespace std;\n\nint main() {\n    // write your solution here\n    return 0;\n}\n',
  Python: '# write your solution here\n',
  Java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // write your solution here\n    }\n}\n',
};

const FILES = { 'C++': 'main.cpp', Python: 'main.py', Java: 'Main.java' };
const LANG_NOTE = {
  'C++': 'Compiled with g++ (C++17)',
  Python: 'Interpreted with python3',
  Java: 'Compiled with javac (class Main)',
};

// Screen 7: Challenge Editor (PHASE 3: Run Code Dry-Run + Sample vs Hidden Tests + PHASE 7: Rubric View)
export function ChallengeEditor({ challengeId, go, user }) {
  const askConfirm = useConfirm();
  const studentId = user?.user_id;
  const { data, error, loading } = useLoad(() => api.startChallenge(challengeId), [challengeId]);
  const [code, setCode] = useState('');
  const [saveState, setSaveState] = useState('Saved');
  const [submitting, setSubmitting] = useState(false);
  const [runningDryRun, setRunningDryRun] = useState(false);
  const [dryRunResult, setDryRunResult] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [warn, setWarn] = useState('');
  const [ready, setReady] = useState(false);
  const [extra, setExtra] = useState(null);
  const [fullLoaded, setFullLoaded] = useState(false);
  const timer = useRef(null);

  // Fill in anything the start response lacks (test cases / starter code) from the full challenge record.
  const base = data?.challenge || {};
  const challenge = { ...(extra || {}), ...base, test_cases: base.test_cases || extra?.test_cases, starter_code: base.starter_code ?? extra?.starter_code };
  const submissionId = data?.submission?.submission_id;
  const language = challenge.language || 'C++';
  const testCases = challenge.test_cases || [];
  const rubricList = challenge.rubrics || STANDARD_RUBRIC_FALLBACK;

  useEffect(() => {
    if (!data) return;
    if (base.test_cases && base.starter_code !== undefined) { setFullLoaded(true); return; }
    let alive = true;
    const fetchFull = api.getChallenge || api.challenge;
    fetchFull(base.challenge_id || base.id || challengeId)
      .then((res) => { if (alive) setExtra(res?.challenge || res); })
      .catch(() => {})
      .finally(() => { if (alive) setFullLoaded(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, challengeId]);

  useEffect(() => {
    if (!data || !fullLoaded || ready) return;
    // A missing submission never blocks the student: fall back to the starter code and let them work.
    const initial = data?.submission?.code || challenge.starter_code || STARTERS[language] || '';
    setCode(initial);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, fullLoaded, ready, language]);

  const scheduleSave = (nextCode) => {
    setSaveState('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (!submissionId) return;
      try {
        await api.saveDraft(submissionId, nextCode);
        setSaveState('Saved');
      } catch {
        setSaveState('Save failed');
      }
    }, 1000);
  };

  const onEdit = (next) => {
    setCode(next);
    scheduleSave(next);
  };

  const onViolation = (kind) => {
    setWarn(`Action flagged: ${kind}. Offline academic integrity logs this event.`);
    setTimeout(() => setWarn(''), 4000);
  };

  // ConsoleTerminal run handler: accepts custom stdin from the terminal
  const handleTerminalRun = async (stdinText) => {
    setRunningDryRun(true);
    setDryRunResult(null);
    try {
      const res = await api.runChallengeCode(challengeId, {
        code,
        custom_input: stdinText || undefined,
      });
      setDryRunResult(res);
    } catch (err) {
      setDryRunResult({ success: false, compile_error: err.message, results: [] });
    } finally {
      setRunningDryRun(false);
    }
  };

  const submit = async () => {
    const ok = await askConfirm({
      title: 'Submit final solution?',
      message: 'This will execute your code against all test cases and record your score.',
      confirmLabel: 'Submit solution',
    });
    if (!ok) return;
    setSubmitError('');
    if (!submissionId) {
      setSubmitError('Your attempt has not been recorded yet, so it cannot be submitted. Reopen the challenge from your class and try again.');
      return;
    }
    setSubmitting(true);
    clearTimeout(timer.current);
    try {
      await api.submit(submissionId, code);
      clearDraft(challengeId, studentId);
      go('result', { submissionId });
    } catch (err) {
      setSubmitError(err.message);
      setSubmitting(false);
    }
  };

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;

  return (
    <div className="challenge-page">
      <div className="challenge-top">
        <div>
          <button className="back-link" onClick={() => (challenge.room_id ? go('student-room', { roomId: challenge.room_id }) : go('todo'))}>
            <Icon name="arrow" size={13} /> Back to room
          </button>
          <h1>{challenge.title}</h1>
        </div>
        <div className="ide-status">
          <span className="autosave"><Icon name="check" size={14} /> {saveState}</span>
          <span className="anti-cheat-count"><Icon name="shield" size={14} /> Offline Guard Active</span>
          <div className="deadline"><Icon name="clock" size={16} /> Due {fmtDate(challenge.deadline)}</div>
        </div>
      </div>

      <Alert>{submitError}</Alert>
      {!submissionId && (
        <Alert kind="info">Draft auto-save is off for this attempt. You can still write and run your code.</Alert>
      )}

      <div className="editor-layout">
        <section className="problem-panel">
          <div className="problem-scroll">
            <p className="eyebrow">{language} Practical Task</p>
            <h2>Problem Description</h2>
            <p className="prose" style={{ whiteSpace: 'pre-wrap' }}>{challenge.description}</p>

            {language === 'Java' && (
              <div style={{ marginTop: 14 }}>
                <Alert kind="info">Your Java class must be declared as <code>public class Main</code>.</Alert>
              </div>
            )}

            {/* PHASE 3: Sample vs Hidden Test Cases */}
            <div style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 13, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Icon name="code" size={15} /> Test Cases Overview
              </h3>

              {testCases.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--muted)' }}>Standard tests will execute upon submission.</p>
              ) : (
                testCases.map((t, i) => {
                  const isHidden = t.is_hidden || t.hidden;
                  return isHidden ? (
                    <div className="tc-box sealed-tc" key={i}>
                      <div className="sealed-tc-head">
                        <Icon name="lock" size={14} />
                        <strong>Test Case {i + 1} · Sealed Grading Test</strong>
                      </div>
                      <small style={{ color: 'var(--muted)', display: 'block', marginTop: 4 }}>
                        Hidden from editor to prevent hardcoding. Evaluated during final submission.
                      </small>
                    </div>
                  ) : (
                    <div className="tc-box" key={i}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 12, color: 'var(--ink)' }}>Sample Test Case {i + 1}</span>
                        <span className="badge green" style={{ fontSize: 10 }}>Visible Sample</span>
                      </div>
                      <div className="hint" style={{ fontWeight: 600 }}>Standard Input</div>
                      <pre className="code" style={{ maxHeight: 90, margin: '4px 0 8px' }}>{t.input}</pre>
                      <div className="hint" style={{ fontWeight: 600 }}>Expected Output</div>
                      <pre className="code" style={{ maxHeight: 90, margin: '4px 0 0' }}>{t.expected_output}</pre>
                    </div>
                  );
                })
              )}
            </div>

            {/* PHASE 7: Student Rubric View */}
            <div className="student-rubric-card" style={{ marginTop: 24, background: 'transparent', border: 0, borderRadius: 0, padding: 0 }}>
              <div className="section-head" style={{ padding: 0, border: 0, marginBottom: 10 }}>
                <div>
                  <h3 style={{ fontSize: 13, margin: 0 }}>Grading Rubric (100 Points)</h3>
                  <small style={{ color: 'var(--muted)' }}>How your work will be scored</small>
                </div>
              </div>
              <div className="student-rubric-list">
                {rubricList.map((r, i) => (
                  <div className="student-rubric-item" key={i}>
                    <div className="student-rubric-head">
                      <strong>{r.criterion}</strong>
                      <span className="rubric-max-pill">{r.max_points} pts</span>
                    </div>
                    {r.description && <p className="student-rubric-desc">{r.description}</p>}
                    <span className={`rubric-eval-tag ${r.is_auto ? 'auto' : 'faculty'}`}>
                      {r.is_auto ? 'Automated Unit Tests' : 'Faculty Manual Review'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="code-panel">
          <div className="code-toolbar">
            <div className="language">
              <span className="cpp-icon">{language}</span>
              <span>{FILES[language]}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span>{LANG_NOTE[language]}</span>
            </div>
          </div>

          <div className="code-editor-flex">
            {ready && (
              <CodeEditor
                language={language}
                initialValue={code}
                challengeId={challengeId}
                studentId={studentId}
                submissionId={submissionId}
                onChange={onEdit}
                onViolation={onViolation}
              />
            )}
          </div>

          {warn && (
            <div style={{ padding: '6px 16px', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 11 }}>
              {warn}
            </div>
          )}

          <div className="submit-bar">
            <p><Icon name="shield" size={16} /> Copy/paste restricted. Tab switches logged for offline integrity.</p>
            <div className="editor-actions">
              <button className="btn btn-primary" onClick={submit} disabled={submitting || runningDryRun}>
                {submitting ? 'Submitting…' : 'Submit Final Solution'}
              </button>
            </div>
          </div>

          {/* ConsoleTerminal: tabbed interactive terminal + sample test results */}
          <ConsoleTerminal
            running={runningDryRun}
            result={dryRunResult}
            onRun={handleTerminalRun}
            language={language}
          />
        </section>
      </div>
    </div>
  );
}

// Screen 8: Result View (with Circular Score Ring, Rubric Breakdown & Forensic Audit Grid)
export function ResultView({ submissionId, go }) {
  const { data, error, loading } = useLoad(() => api.submission(submissionId), [submissionId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const s = data.submission || data;
  const results = data.test_results || s.test_results || [];
  const activity = data.activity || s.activity || [];
  const review = data.review || s.review;
  const passed = results.filter((r) => r.passed).length;

  const rubricCriteria = data.rubrics || s.rubrics || STANDARD_RUBRIC_FALLBACK;
  const rubricScores = review?.rubric_scores || s.rubric_scores || null;

  const tabSwitches = activity.find((a) => a.event_type === 'tab_switch')?.event_count || 0;
  const copyAttempts = activity.find((a) => a.event_type === 'copy_attempt')?.event_count || 0;
  const pasteAttempts = activity.find((a) => a.event_type === 'paste_attempt')?.event_count || 0;
  const windowBlurs = activity.find((a) => a.event_type === 'window_blur')?.event_count || 0;

  return (
    <>
      <button className="back-link" onClick={() => go('student-dashboard')}>
        <Icon name="arrow" size={13} /> Back to dashboard
      </button>
      <PageHead eyebrow="Submission Result" title={s.challenge_title || 'Result'} subtitle={`Submitted on ${fmtDate(s.submitted_at)}`} />

      <div className="result-grid">
        <div className="result-score-stack">
          <div className="score-card">
            <div className="score-ring">
              <strong>{s.final_score != null ? `${s.final_score}%` : '—'}</strong>
              <span>Total score</span>
            </div>
            <h2>{Number(s.final_score) >= 75 ? 'Great Work!' : 'Submission Evaluated'}</h2>
            <p>
              {results.length > 0
                ? `You passed ${passed} of ${results.length} automated test cases.`
                : 'Your submission was evaluated against offline test specifications.'}
            </p>
            <button className="btn btn-secondary" onClick={() => go('editor', { challengeId: s.challenge_id })}>
              Return to editor
            </button>
          </div>

          <div className="card feedback-card">
            <div className="feedback-card-icon"><Icon name="file" /></div>
            <div>
              <h2>Professor feedback</h2>
              <p>{review?.feedback || 'Waiting for instructor manual review and feedback.'}</p>
            </div>
          </div>
        </div>

        <div className="card test-list">
          <div className="section-head">
            <div>
              <h2>Test Cases</h2>
              <p>{passed} passed, {results.length - passed} failed</p>
            </div>
            <StatusBadge status={s.status} />
          </div>

          {s.compile_error && (
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--line)' }}>
              <Alert><strong>Compile Error:</strong><pre className="code">{s.compile_error}</pre></Alert>
            </div>
          )}

          {results.length === 0 ? (
            <Empty title="No test results recorded">Grading is in progress or no tests were configured.</Empty>
          ) : (
            results.map((t, i) => (
              <div className="test-row" key={t.test_case_id ?? i}>
                <span className={`test-icon ${t.passed ? 'pass' : 'fail'}`}>
                  <Icon name={t.passed ? 'check' : 'x'} size={15} />
                </span>
                <div style={{ flex: 1 }}>
                  <strong>Test case {i + 1}</strong>
                  {t.is_hidden && <small style={{ marginLeft: 8, color: 'var(--muted)' }}>(Sealed test)</small>}
                  <small style={{ display: 'block', color: 'var(--muted)' }}>
                    {t.passed ? 'Matches expected test output' : 'Output mismatch or execution timed out'}
                  </small>
                </div>
                <span className={`status status-${t.passed ? 'success' : 'danger'}`}>
                  <span className="status-dot" />{t.passed ? 'Passed' : 'Failed'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* PHASE 7: Detailed Student Rubric Breakdown Card */}
      <section className="card" style={{ marginTop: 20 }}>
        <div className="section-head">
          <div>
            <h2>100-Point Rubric Evaluation Breakdown</h2>
            <p>Score per assessment criterion and faculty evaluation notes</p>
          </div>
          <div className="rubric-final-score-pill">
            <span>Overall Score:</span>
            <strong>{s.final_score != null ? `${s.final_score} / 100` : 'Pending'}</strong>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Criterion</th>
                <th>Description</th>
                <th>Type</th>
                <th>Score Earned</th>
                <th>Max Points</th>
              </tr>
            </thead>
            <tbody>
              {rubricCriteria.map((c, i) => {
                const earned = rubricScores?.[c.criterion] ?? (c.is_auto ? Math.round(c.max_points * (passed / (results.length || 1))) : '—');
                return (
                  <tr key={i}>
                    <td><strong>{c.criterion}</strong></td>
                    <td style={{ color: 'var(--muted)', fontSize: 13 }}>{c.description}</td>
                    <td>
                      <Badge tone={c.is_auto ? 'blue' : 'green'}>
                        {c.is_auto ? 'Automated' : 'Faculty Review'}
                      </Badge>
                    </td>
                    <td><strong className="score">{earned} pts</strong></td>
                    <td>{c.max_points} pts</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card result-audit" style={{ marginTop: 20 }}>
        <div className="section-head">
          <div>
            <h2>Anti-cheat activity audit</h2>
            <p>Monitored events recorded during this coding session</p>
          </div>
          <span className="status status-success"><span className="status-dot" />Recorded</span>
        </div>
        <div className="audit-items">
          <div>
            <strong>{tabSwitches}</strong>
            <span>Tab switches</span>
          </div>
          <div>
            <strong>{copyAttempts}</strong>
            <span>Copy attempts</span>
          </div>
          <div>
            <strong>{pasteAttempts}</strong>
            <span>Paste attempts</span>
          </div>
          <div>
            <strong>{windowBlurs}</strong>
            <span>Window blurs</span>
          </div>
        </div>
      </section>
    </>
  );
}
