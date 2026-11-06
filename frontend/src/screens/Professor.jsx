import { useState } from 'react';
import { api } from '../api.js';
import {
  Alert, Badge, Empty, Field, Icon, LANGUAGES, Loading, Modal, PageHead, Stat, StatusBadge,
  fmtDate, toMysqlDate, useLoad,
} from '../components.jsx';

const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

// Screen 9: Professor Dashboard (matching Figma exact)
export function ProfDashboard({ go }) {
  const { data, error, loading } = useLoad(() => api.dashboard());
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const d = data || {};
  const pending = list(d.pending_reviews, 'items');
  const flagged = list(d.high_activity, 'items');

  return (
    <>
      <PageHead
        eyebrow="Professor workspace"
        title="Good day, Professor"
        subtitle="An overview of your rooms, pending reviews, and student submissions."
      />

      <div className="stats-grid">
        <Stat icon="book" label="Active rooms" value={d.rooms} subtext="Assigned classes" />
        <Stat icon="users" label="Total students" value={d.students} subtext="Enrolled students" />
        <Stat icon="file" label="Submissions" value={d.submissions} subtext="This semester" />
        <Stat icon="award" tone="success" label="Average score" value={d.average_score != null ? `${Math.round(d.average_score)}%` : '—'} subtext="Across reviewed work" />
        <Stat icon="clock" tone="warning" label="Pending reviews" value={d.pending_count ?? pending.length} subtext="Awaiting grade check" />
      </div>

      <div className="professor-dashboard-grid">
        <section className="card table-card">
          <div className="section-head">
            <div>
              <h2>Waiting for review</h2>
              <p>Submissions requiring your feedback</p>
            </div>
            <button className="text-link" onClick={() => go('submissions')}>
              View all <Icon name="arrow" size={15} />
            </button>
          </div>
          {pending.length === 0 ? (
            <Empty title="Nothing to review">All submitted work has been reviewed.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Challenge</th>
                    <th>Submitted</th>
                    <th>Auto score</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((s) => (
                    <tr key={s.submission_id} className="click-row" onClick={() => go('review', { submissionId: s.submission_id })}>
                      <td>
                        <div className="person-cell">
                          <span className="avatar">
                            {(s.student_name || 'S').split(' ').map((x) => x[0]).join('')}
                          </span>
                          <strong>{s.student_name}</strong>
                        </div>
                      </td>
                      <td>{s.challenge_title}</td>
                      <td>{fmtDate(s.submitted_at)}</td>
                      <td><strong className="score">{s.final_score != null ? `${s.final_score}%` : '—'}</strong></td>
                      <td><span className="status status-warning"><span className="status-dot" />Needs review</span></td>
                      <td><button className="btn btn-secondary" style={{ fontSize: 11, minHeight: 30, padding: '0 9px' }} onClick={() => go('review', { submissionId: s.submission_id })}>Review</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="card flagged-card">
          <div className="section-head">
            <div>
              <h2>Flagged anti-cheat events</h2>
              <p>High-risk activity requiring attention</p>
            </div>
          </div>
          {flagged.length === 0 ? (
            <p style={{ padding: 18, color: 'var(--muted)', fontSize: 11, margin: 0 }}>No suspicious activity recorded.</p>
          ) : (
            flagged.map((s) => (
              <button key={s.submission_id} onClick={() => go('review', { submissionId: s.submission_id })}>
                <span className="warning-icon"><Icon name="warning" size={16} /></span>
                <span>
                  <strong>{s.student_name}</strong>
                  <small>{s.event_total} integrity event(s) in {s.challenge_title}</small>
                </span>
                <Icon name="chevron" size={15} />
              </button>
            ))
          )}
        </section>
      </div>
    </>
  );
}

// Screen 10: Rooms List (+ Screen 11: Create Room Modal)
export function ProfRooms({ go }) {
  const [schoolYear, setSchoolYear] = useState('');
  const [semester, setSemester] = useState('');
  const [yearLevel, setYearLevel] = useState('');
  const [section, setSection] = useState('');

  const { data: termData } = useLoad(() => api.academicTerm());
  const { data, error, loading, reload } = useLoad(
    () => api.rooms({ school_year: schoolYear, semester, year_level: yearLevel, section }),
    [schoolYear, semester, yearLevel, section]
  );
  const [creating, setCreating] = useState(false);
  const rooms = list(data, 'rooms');

  const syList = termData?.available_school_years || [];
  const semList = termData?.available_semesters || [];
  const ylList = termData?.available_year_levels || [];
  const secList = termData?.available_sections || [];

  return (
    <>
      <PageHead eyebrow="Faculty" title="Coding Rooms" subtitle="Manage your academic classes and challenges.">
        <button className="btn btn-primary" onClick={() => setCreating(true)}>
          <Icon name="plus" size={15} /> Create room
        </button>
      </PageHead>

      <div className="filter-toolbar">
        <span className="filter-toolbar-label">Filters:</span>
        <select className="filter-pill" value={schoolYear} onChange={(e) => setSchoolYear(e.target.value)}>
          <option value="">All School Years</option>
          {syList.map((sy) => <option key={sy} value={sy}>{sy}</option>)}
        </select>
        <select className="filter-pill" value={semester} onChange={(e) => setSemester(e.target.value)}>
          <option value="">All Semesters</option>
          {semList.map((sm) => <option key={sm} value={sm}>{sm}</option>)}
        </select>
        <select className="filter-pill" value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
          <option value="">All Year Levels</option>
          {ylList.map((yl) => <option key={yl} value={yl}>{yl}</option>)}
        </select>
        <select className="filter-pill" value={section} onChange={(e) => setSection(e.target.value)}>
          <option value="">All Sections</option>
          {secList.map((sc) => <option key={sc} value={sc}>{sc}</option>)}
        </select>
        {(schoolYear || semester || yearLevel || section) && (
          <button className="filter-reset" onClick={() => {
            setSchoolYear(''); setSemester(''); setYearLevel(''); setSection('');
          }}>
            ✕ Reset
          </button>
        )}
      </div>

      {loading ? <Loading /> : error ? <Alert>{error}</Alert> : rooms.length === 0 ? (
        <div className="card"><Empty title="No rooms found">Create a room or adjust your filters.</Empty></div>
      ) : (
        <div className="room-grid">
          {rooms.map((r) => (
            <div key={r.room_id} className="room-card" onClick={() => go('prof-room', { roomId: r.room_id })}>
              <div className="room-banner">
                <span>{r.section || 'CLASS'}</span>
              </div>
              <div className="room-body">
                <h3>{r.name}</h3>
                <p className="room-description">{r.student_count ?? 0} student(s) · {r.challenge_count ?? 0} challenge(s)</p>
                <div className="metadata-badges">
                  {r.school_year && <span>{r.school_year}</span>}
                  {r.semester && <span>{r.semester}</span>}
                  {r.year_level && <span>{r.year_level}</span>}
                  {r.section && <span>{r.section}</span>}
                </div>
                <div className="join-code">
                  <span>JOIN CODE</span>
                  <strong>{r.join_code}</strong>
                </div>
              </div>
            </div>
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

function CreateRoomModal({ termData, onClose, onCreated }) {
  const [name, setName] = useState('');
  const [schoolYear, setSchoolYear] = useState(termData?.active_school_year || '2026-2027');
  const [semester, setSemester] = useState(termData?.active_semester || '1st Semester');
  const [yearLevel, setYearLevel] = useState('2nd Year');
  const [section, setSection] = useState('BSCS 2B');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const syList = termData?.available_school_years || ['2025-2026', '2026-2027', '2027-2028'];
  const semList = termData?.available_semesters || ['1st Semester', '2nd Semester', 'Summer'];
  const ylList = termData?.available_year_levels || ['1st Year', '2nd Year', '3rd Year', '4th Year'];
  const secList = termData?.available_sections || ['BSCS 1A', 'BSCS 1B', 'BSCS 2A', 'BSCS 2B', 'BSCS 3A', 'BSCS 3B', 'BSCS 4A', 'BSCS 4B'];

  const submit = async (e) => {
    e.preventDefault();
    if (!name.trim()) return setError('Give the room a name.');
    if (!section.trim()) return setError('Please specify a section.');
    setBusy(true);
    setError('');
    try {
      await api.createRoom({
        name: name.trim(),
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
    <Modal title="Create Coding Room" subtitle="Set up a workspace for student challenges." onClose={onClose} wide>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label="Course / Subject Room Name" hint="e.g. CS 201 - Data Structures & Algorithms">
          <input type="text" value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. CS 201 - Data Structures" />
        </Field>

        <div className="form-grid" style={{ marginTop: 10 }}>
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

        <div className="form-grid" style={{ marginTop: 10 }}>
          <Field label="Year Level">
            <select value={yearLevel} onChange={(e) => setYearLevel(e.target.value)}>
              {ylList.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </Field>
          <Field label="Section" hint="Type or choose section">
            <input
              type="text"
              list="section-suggestions"
              value={section}
              onChange={(e) => setSection(e.target.value)}
              placeholder="e.g. BSCS 2B"
            />
            <datalist id="section-suggestions">
              {secList.map((sc) => <option key={sc} value={sc} />)}
            </datalist>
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

// Room management page (Figma 3-Tab Architecture: Stream, Classwork, People)
export function ProfRoomView({ roomId, go }) {
  const { data, error, loading } = useLoad(() => api.room(roomId), [roomId]);
  const [tab, setTab] = useState('stream');
  const [announcement, setAnnouncement] = useState('');
  const [posts, setPosts] = useState([
    { text: 'Remember to run your sample tests before submitting challenge solutions. Code must compile without errors.', time: 'Today, 8:30 AM' }
  ]);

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

  return (
    <>
      <button className="back-link" onClick={() => go('prof-rooms')}>
        <Icon name="arrow" size={13} /> Back to rooms
      </button>

      <PageHead
        eyebrow={`Join code ${room.join_code} · ${room.school_year || ''} · ${room.semester || ''}`}
        title={room.name}
        subtitle={`${students.length || room.student_count || 0} students · ${room.section || ''} · ${room.year_level || ''}`}
      >
        <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId: room.room_id, roomName: room.name })}>
          <Icon name="plus" size={15} /> New challenge
        </button>
      </PageHead>

      <div className="tabs room-tabs">
        <button className={tab === 'stream' ? 'active' : ''} onClick={() => setTab('stream')}>Stream</button>
        <button className={tab === 'classwork' ? 'active' : ''} onClick={() => setTab('classwork')}>
          Classwork <span>{challenges.length}</span>
        </button>
        <button className={tab === 'people' ? 'active' : ''} onClick={() => setTab('people')}>
          People <span>{students.length}</span>
        </button>
      </div>

      {tab === 'stream' && (
        <div className="stream-layout professor-stream">
          <aside className="card room-code-card">
            <span>Room join code</span>
            <strong>{room.join_code}</strong>
            <small>Share this code with students to join</small>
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
              <h2>Challenges & Assignments</h2>
              <p>Problem sets assigned to students in this room</p>
            </div>
            <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId: room.room_id, roomName: room.name })}>
              <Icon name="plus" size={15} /> New challenge
            </button>
          </div>
          {challenges.length === 0 ? (
            <Empty title="No challenges yet">Post the first challenge for this room.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Challenge</th>
                    <th>Language</th>
                    <th>Deadline</th>
                    <th>Test cases</th>
                    <th>Submissions</th>
                  </tr>
                </thead>
                <tbody>
                  {challenges.map((c) => (
                    <tr key={c.challenge_id}>
                      <td><strong>{c.title}</strong></td>
                      <td><Badge tone="blue">{c.language}</Badge></td>
                      <td>{fmtDate(c.deadline)}</td>
                      <td>{c.test_case_count ?? '—'}</td>
                      <td><strong>{c.submission_count ?? 0}</strong></td>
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
            <button className="btn btn-secondary" onClick={() => alert('Roster exported.')}>Export roster</button>
          </div>
          {students.length === 0 ? (
            <Empty title="No students enrolled yet">Students can join using the room code: {room.join_code}</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student</th>
                    <th>Student ID</th>
                    <th>Year & Section</th>
                    <th>Email</th>
                  </tr>
                </thead>
                <tbody>
                  {students.map((st) => (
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
                      <td>{[st.year_level, st.section].filter(Boolean).join(' · ') || room.section || '—'}</td>
                      <td>{st.email}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </>
  );
}

// Screen 12: Create Challenge (matching Figma exact)
export function CreateChallenge({ roomId, roomName, go }) {
  const [tests, setTests] = useState([
    { id: 1, input: '', output: '', hidden: false },
    { id: 2, input: '', output: '', hidden: true }
  ]);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('C++');
  const [deadline, setDeadline] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [posted, setPosted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setSubmitted(true);
    setError('');
    const validTests = tests.length > 0 && tests.every((t) => t.input.trim() && t.output.trim());
    if (!title.trim() || !description.trim() || !deadline || !validTests) {
      return;
    }
    setBusy(true);
    try {
      await api.createChallenge({
        room_id: roomId,
        title: title.trim(),
        description: description.trim(),
        language,
        deadline: toMysqlDate(deadline),
        test_cases: tests.map((t) => ({ input: t.input, expected_output: t.output })),
      });
      setPosted(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go('prof-room', { roomId })}>
        ← Back to {roomName || 'room'}
      </button>
      <PageHead
        eyebrow="New assignment"
        title="Create challenge"
        subtitle="Define the problem and the tests used to evaluate student solutions."
      />

      <form className="form-card" onSubmit={submit}>
        <section>
          <h2>Challenge details</h2>
          <p>Give students the context they need to solve the problem.</p>
          <Alert>{error}</Alert>
          <Field label="Title" error={submitted && !title.trim() ? 'Title is required' : undefined}>
            <input
              type="text"
              placeholder="e.g. Array Rotation"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              autoFocus
            />
          </Field>
          <div className="field">
            <span>Instructions / Problem statement</span>
            <textarea
              rows={6}
              placeholder="Describe the problem, examples, and constraints..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            {submitted && !description.trim() && <em>Description is required</em>}
          </div>
          <div className="form-grid">
            <Field label="Allowed language">
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
              </select>
            </Field>
            <Field label="Deadline" error={submitted && !deadline ? 'Deadline is required' : undefined}>
              <input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
          </div>
        </section>

        <section>
          <div className="section-head" style={{ padding: '0 0 14px', border: 0 }}>
            <div>
              <h2>Test cases</h2>
              <p>Student output must exactly match the expected output.</p>
            </div>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setTests([...tests, { id: Date.now(), input: '', output: '', hidden: false }])}
            >
              <Icon name="plus" size={14} /> Add test case
            </button>
          </div>

          <div className="test-edit-list">
            {tests.map((test, i) => (
              <div className="test-edit" key={test.id}>
                <div className="test-edit-head">
                  <strong>Test case {i + 1}</strong>
                  <div className="test-privacy">
                    <label>
                      <input
                        type="checkbox"
                        checked={test.hidden}
                        onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, hidden: e.target.checked } : x)))}
                      /> Hidden / private
                    </label>
                    {tests.length > 1 && (
                      <button type="button" onClick={() => setTests(tests.filter((x) => x.id !== test.id))}>Remove</button>
                    )}
                  </div>
                </div>
                <div className="form-grid">
                  <div className="field">
                    <span>Input</span>
                    <textarea
                      rows={3}
                      placeholder="e.g. 1 2 3 4 5"
                      value={test.input}
                      onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, input: e.target.value } : x)))}
                    />
                  </div>
                  <div className="field">
                    <span>Expected output</span>
                    <textarea
                      rows={3}
                      placeholder="e.g. 4 5 1 2 3"
                      value={test.output}
                      onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, output: e.target.value } : x)))}
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        {posted && (
          <div className="form-message success">
            <Icon name="check" size={17} /> Challenge posted. Students in this room can now see and solve it.
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn btn-secondary" onClick={() => go('prof-room', { roomId })}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Posting…' : 'Post challenge'}</button>
        </div>
      </form>
    </>
  );
}

// Screen 13: Submissions List (matching Figma exact)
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
      <PageHead title="Submissions" subtitle="Review scores, activity, and academic integrity warnings." />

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
          <Empty title="No submissions yet">Student submissions will appear here after they post solutions.</Empty>
        ) : (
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
                {rows.map((s) => {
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
                          Review
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

// Screen 14: Review Screen (matching Figma exact)
export function ReviewScreen({ submissionId, go }) {
  const { data, error, loading } = useLoad(() => api.submission(submissionId), [submissionId]);
  const [score, setScore] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState(false);

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const s = data.submission || data;
  const results = data.test_results || s.test_results || [];
  const activity = data.activity || s.activity || [];
  const review = data.review || s.review;
  const scoreVal = score ?? s.final_score ?? 80;
  const feedbackVal = feedback ?? review?.feedback ?? '';
  const passed = results.filter((r) => r.passed).length;

  const tabSwitches = activity.find((a) => a.event_type === 'tab_switch')?.event_count || 0;
  const copyAttempts = activity.find((a) => a.event_type === 'copy_attempt')?.event_count || 0;
  const cutAttempts = activity.find((a) => a.event_type === 'cut_attempt')?.event_count || 0;
  const pasteAttempts = activity.find((a) => a.event_type === 'paste_attempt')?.event_count || 0;

  const save = async () => {
    const n = Number(scoreVal);
    if (!Number.isInteger(n) || n < 0 || n > 100) return setMsg({ kind: 'error', text: 'Score must be a whole number from 0 to 100.' });
    setBusy(true);
    setMsg({ kind: '', text: '' });
    try {
      await api.review(submissionId, n, feedbackVal.trim());
      setMsg({ kind: 'success', text: 'Review saved.' });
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
                <p>main.cpp · {s.language}</p>
              </div>
              <span className="code-lines">{(s.code || '').split('\n').length} lines</span>
            </div>
            <pre className="code-review">{s.code}</pre>
          </section>

          <section className="card test-list">
            <div className="section-head">
              <div>
                <h2>Test results</h2>
                <p>{passed} of {results.length} passed</p>
              </div>
              <strong className="big-score">{s.final_score != null ? `${s.final_score}%` : '—'}</strong>
            </div>
            {results.map((r, i) => (
              <div className="test-row" key={r.test_case_id ?? i}>
                <span className={`test-icon ${r.passed ? 'pass' : 'fail'}`}>
                  <Icon name={r.passed ? 'check' : 'x'} size={15} />
                </span>
                <div>
                  <strong>Test {i + 1}</strong>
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
            <h2>Activity report</h2>
            <p className="muted">Recorded during this attempt</p>
            <div className="activity-grid">
              <div><Icon name="warning" /><strong>{tabSwitches}</strong><span>Tab switches</span></div>
              <div><Icon name="file" /><strong>{copyAttempts}</strong><span>Copy attempts</span></div>
              <div><Icon name="file" /><strong>{cutAttempts}</strong><span>Cut attempts</span></div>
              <div><Icon name="file" /><strong>{pasteAttempts}</strong><span>Paste attempts</span></div>
            </div>
            {tabSwitches > 0 && (
              <div className="integrity-note">
                <Icon name="shield" size={17} />
                <span><strong>Review recommended</strong>Multiple tab switches were recorded.</span>
              </div>
            )}
          </section>

          <section className="card review-form">
            <h2>Final review</h2>
            <Alert kind={msg.kind || 'info'}>{msg.text}</Alert>
            <Field label="Score (out of 100)">
              <input type="number" value={scoreVal} onChange={(e) => setScore(e.target.value)} min={0} max={100} />
            </Field>
            <div className="field">
              <span>Feedback</span>
              <textarea
                rows={6}
                value={feedbackVal}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Good approach and clear code. Review how edge cases should be handled..."
              />
            </div>
            <button className="btn btn-primary full" onClick={save} disabled={busy}>
              {busy ? 'Saving…' : 'Save review'}
            </button>
          </section>
        </aside>
      </div>
    </>
  );
}
