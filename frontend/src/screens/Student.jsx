import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import {
  Alert, Badge, Empty, Field, Icon, Loading, Modal, PageHead, Stat, StatusBadge, fmtDate, useLoad,
} from '../components.jsx';
import CodeEditor, { clearDraft } from '../components/CodeEditor.jsx';

const list = (x, key) => (Array.isArray(x) ? x : x?.[key] || []);

// Screen 3: Student Dashboard (matching Figma 2-column layout)
export function StudentDashboard({ go }) {
  const { data, error, loading } = useLoad(() => api.dashboard());
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const d = data || {};
  const rows = list(d.challenges, 'items');
  const upcomingChallenges = rows.filter((c) => !c.status || c.status === 'not_started' || c.status === 'in_progress').slice(0, 3);

  return (
    <>
      <PageHead eyebrow="Student workspace" title="Welcome back" subtitle="Here’s what’s happening across your enrolled classes." />
      <div className="stats-grid student-stats">
        <Stat icon="book" label="Rooms joined" value={d.rooms_joined} detail="Current semester" />
        <Stat icon="award" tone="success" label="Average score" value={d.average_score != null ? `${Math.round(d.average_score)}%` : '—'} detail="Across reviewed work" />
        <Stat icon="clock" tone="warning" label="Due soon" value={d.upcoming} detail="Pending assignments" />
      </div>

      <div className="student-dashboard-grid">
        <section className="card table-card">
          <div className="section-head">
            <div>
              <h2>My classwork</h2>
              <p>Challenges requiring your attention</p>
            </div>
            <button className="text-link" onClick={() => go('student-rooms')}>
              View all rooms <Icon name="arrow" size={13} />
            </button>
          </div>
          {rows.length === 0 ? (
            <Empty title="No challenges yet">Join a room to see its challenges here.</Empty>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Challenge</th><th>Deadline</th><th>Status</th><th>Score</th><th>Feedback</th><th></th></tr>
                </thead>
                <tbody>
                  {rows.map((c) => {
                    const isDone = c.submission_id && c.status !== 'in_progress';
                    return (
                      <tr
                        key={c.challenge_id}
                        className="click-row"
                        onClick={() =>
                          isDone
                            ? go('result', { submissionId: c.submission_id })
                            : go('editor', { challengeId: c.challenge_id })
                        }
                      >
                        <td>
                          <strong>{c.title}</strong>
                          <small>{c.room_name}</small>
                        </td>
                        <td>{fmtDate(c.deadline)}</td>
                        <td><StatusBadge status={c.status} /></td>
                        <td><strong className="score">{c.final_score != null ? `${c.final_score}%` : '—'}</strong></td>
                        <td><span className="muted feedback-preview">{c.feedback || 'No feedback yet'}</span></td>
                        <td><Icon name="chevron" size={15} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="dashboard-side">
          <section className="card dashboard-upcoming">
            <div className="section-head">
              <div>
                <h2>Upcoming</h2>
                <p>Your next deadlines</p>
              </div>
            </div>
            {upcomingChallenges.length === 0 ? (
              <p style={{ padding: 18, margin: 0, fontSize: 11, color: 'var(--muted)' }}>No upcoming deadlines due soon.</p>
            ) : (
              upcomingChallenges.map((c) => (
                <button key={c.challenge_id} onClick={() => go('editor', { challengeId: c.challenge_id })}>
                  <span className="due-date">
                    <strong>{new Date(c.deadline).getDate() || '18'}</strong>
                    <small>{new Date(c.deadline).toLocaleString('default', { month: 'short' }).toUpperCase() || 'DUE'}</small>
                  </span>
                  <span>
                    <strong>{c.title}</strong>
                    <small>{c.room_name} · {fmtDate(c.deadline)}</small>
                  </span>
                </button>
              ))
            )}
            <button className="text-link" onClick={() => go('student-rooms')}>Explore coding rooms</button>
          </section>

          <section className="card dashboard-announcements">
            <div className="section-head">
              <div>
                <h2>Announcements</h2>
                <p>From your instructors</p>
              </div>
            </div>
            <button onClick={() => go('student-rooms')}>
              <span className="avatar">CR</span>
              <span>
                <strong>Offline Lab Notice</strong>
                <small>Welcome to CodeRoom offline lab environment.</small>
              </span>
            </button>
          </section>
        </aside>
      </div>
    </>
  );
}

// Screen 4: Rooms List (+ Screen 5: Join Room Modal)
export function StudentRooms({ go }) {
  const { data, error, loading, reload } = useLoad(() => api.rooms());
  const [joining, setJoining] = useState(false);
  const rooms = list(data, 'rooms');

  return (
    <>
      <PageHead eyebrow="Enrollment" title="My Rooms" subtitle="Coding rooms you have joined.">
        <button className="btn btn-primary" onClick={() => setJoining(true)}>
          <Icon name="plus" size={15} /> Join a room
        </button>
      </PageHead>

      {loading ? <Loading /> : error ? <Alert>{error}</Alert> : rooms.length === 0 ? (
        <div className="card"><Empty title="You have not joined any room">Ask your professor for a join code.</Empty></div>
      ) : (
        <div className="room-grid">
          {rooms.map((r) => (
            <div key={r.room_id} className="room-card" onClick={() => go('student-room', { roomId: r.room_id })}>
              <div className="room-banner"><span>JOINED</span></div>
              <div className="room-body">
                <h3>{r.name}</h3>
                <p className="room-description">{r.professor_name ? `Prof. ${r.professor_name}` : ''}</p>
                <div className="metadata-badges">
                  {r.school_year && <span>{r.school_year}</span>}
                  {r.semester && <span>{r.semester}</span>}
                  {r.section && <span>{r.section}</span>}
                </div>
                <div className="room-meta">
                  <span>{r.challenge_count ?? 0} challenge(s)</span>
                </div>
              </div>
            </div>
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
        <Field label="Join code" hint="Six characters, for example K7P2QX">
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

// Screen 6: Student Room View (Figma 3-Tab Architecture: Stream, Classwork, People)
export function StudentRoomView({ roomId, go }) {
  const { data, error, loading } = useLoad(() => api.room(roomId), [roomId]);
  const [tab, setTab] = useState('stream');

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const room = data.room || data;
  const challenges = data.challenges || room.challenges || [];
  const students = data.students || [];

  return (
    <>
      <button className="back-link" onClick={() => go('student-rooms')}>
        <Icon name="arrow" size={13} /> Back to my rooms
      </button>
      <PageHead eyebrow="Enrolled Room" title={room.name} subtitle={room.professor_name ? `Professor ${room.professor_name} · ${room.section || ''}` : undefined} />

      <div className="tabs room-tabs">
        <button className={tab === 'stream' ? 'active' : ''} onClick={() => setTab('stream')}>Stream</button>
        <button className={tab === 'classwork' ? 'active' : ''} onClick={() => setTab('classwork')}>
          Classwork <span>{challenges.length}</span>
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
            {challenges.slice(0, 3).map((c) => (
              <button key={c.challenge_id} onClick={() => go('editor', { challengeId: c.challenge_id })}>
                <strong>{c.title}</strong>
                <small>Due {fmtDate(c.deadline)}</small>
              </button>
            ))}
            <button className="text-link" onClick={() => setTab('classwork')}>View all classwork</button>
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
              <p>Welcome to {room.name}! Please make sure to check the Classwork tab for active programming challenges. All challenge code must compile cleanly within the offline test suite.</p>
            </article>
          </div>
        </div>
      )}

      {tab === 'classwork' && (
        <div className="card">
          <div className="section-head">
            <div>
              <h2>Challenges & Tasks</h2>
              <p>Solve in the built-in browser IDE before deadline</p>
            </div>
            <span>{challenges.length} challenge{challenges.length !== 1 ? 's' : ''}</span>
          </div>
          {challenges.length === 0 ? (
            <Empty title="No challenges posted yet">Check back later or ask your professor.</Empty>
          ) : (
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
                  {challenges.map((c) => {
                    const done = c.status && c.status !== 'in_progress' && c.status !== 'not_started';
                    return (
                      <tr key={c.challenge_id}>
                        <td><strong>{c.title}</strong></td>
                        <td><Badge tone="blue">{c.language}</Badge></td>
                        <td>{fmtDate(c.deadline)}</td>
                        <td><StatusBadge status={c.status || 'not_started'} /></td>
                        <td><strong className="score">{c.final_score != null ? `${c.final_score}%` : '—'}</strong></td>
                        <td style={{ textAlign: 'right' }}>
                          {done ? (
                            <button className="btn btn-secondary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('result', { submissionId: c.submission_id })}>
                              View result
                            </button>
                          ) : (
                            <button className="btn btn-primary" style={{ minHeight: 32, fontSize: 11, padding: '0 10px' }} onClick={() => go('editor', { challengeId: c.challenge_id })}>
                              {c.status === 'in_progress' ? 'Continue' : 'Solve'}
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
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

// Screen 7: Challenge Editor
export function ChallengeEditor({ challengeId, go, user }) {
  const studentId = user?.user_id;
  const { data, error, loading } = useLoad(() => api.startChallenge(challengeId), [challengeId]);
  const [code, setCode] = useState('');
  const [saveState, setSaveState] = useState('Saved');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [warn, setWarn] = useState('');
  const [ready, setReady] = useState(false);
  const timer = useRef(null);

  const challenge = data?.challenge || {};
  const submissionId = data?.submission_id;
  const language = challenge.language || 'C++';

  useEffect(() => {
    if (!data) return;
    const initial = data.saved_code || STARTERS[language] || '';
    setCode(initial);
    setReady(true);
  }, [data, language]);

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

  const submit = async () => {
    if (!window.confirm('Submit your solution? This will execute your code against test cases.')) return;
    setSubmitError('');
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
  if (!submissionId) return <Alert>This challenge cannot be opened (no submission was created).</Alert>;

  return (
    <div className="challenge-page">
      <div className="challenge-top">
        <div>
          <button className="back-link" onClick={() => go('student-room', { roomId: challenge.room_id })}>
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

      <div className="editor-layout">
        <section className="problem-panel">
          <div className="problem-scroll">
            <p className="eyebrow">{language} Task</p>
            <h2>Problem Description</h2>
            <p className="prose" style={{ whiteSpace: 'pre-wrap' }}>{challenge.description}</p>

            {language === 'Java' && (
              <div style={{ marginTop: 14 }}>
                <Alert kind="info">Your Java class must be declared as <code>public class Main</code>.</Alert>
              </div>
            )}

            {(challenge.test_cases || []).length > 0 && (
              <>
                <h3 style={{ margin: '20px 0 10px', fontSize: 13 }}>Sample Test Cases</h3>
                {(challenge.test_cases || []).slice(0, 2).map((t, i) => (
                  <div className="tc-box" key={i}>
                    <div className="hint" style={{ fontWeight: 600 }}>Standard Input</div>
                    <pre className="code" style={{ maxHeight: 90, margin: '4px 0 8px' }}>{t.input}</pre>
                    <div className="hint" style={{ fontWeight: 600 }}>Expected Output</div>
                    <pre className="code" style={{ maxHeight: 90, margin: '4px 0 0' }}>{t.expected_output}</pre>
                  </div>
                ))}
              </>
            )}
          </div>
        </section>

        <section className="code-panel">
          <div className="code-toolbar">
            <div className="language">
              <span className="cpp-icon">{language}</span>
              <span>{FILES[language]}</span>
            </div>
            <span>{LANG_NOTE[language]}</span>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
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
            <div style={{ padding: '6px 16px', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 10 }}>
              {warn}
            </div>
          )}

          <div className="submit-bar">
            <p><Icon name="shield" size={16} /> Copy and paste are restricted. Tab switches are logged for your professor.</p>
            <div className="editor-actions">
              <button className="btn btn-primary" onClick={submit} disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit solution'}
              </button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}

// Screen 8: Result View (Full Figma Circular Score Ring, Feedback & Audit Grid)
export function ResultView({ submissionId, go }) {
  const { data, error, loading } = useLoad(() => api.submission(submissionId), [submissionId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const s = data.submission || data;
  const results = data.test_results || s.test_results || [];
  const activity = data.activity || s.activity || [];
  const review = data.review || s.review;
  const passed = results.filter((r) => r.passed).length;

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
                ? `You passed ${passed} of ${results.length} test cases.`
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
                <div>
                  <strong>Test case {i + 1}</strong>
                  <small>{t.passed ? 'Matches expected test output' : 'Output failed or execution timed out'}</small>
                </div>
                <span className={`status status-${t.passed ? 'success' : 'danger'}`}>
                  <span className="status-dot" />{t.passed ? 'Passed' : 'Failed'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      <section className="card result-audit" style={{ marginTop: 20 }}>
        <div className="section-head">
          <div>
            <h2>Anti-cheat activity audit</h2>
            <p>Monitored events recorded during this coding session</p>
          </div>
          <span className="status status-success"><span className="status-dot" />Low risk</span>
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
