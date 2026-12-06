import { useState } from 'react';
import { api } from '../../api.js';
import { useConfirm, Paginated, Alert, Badge, Empty, Icon, Loading, PageHead, StatusBadge, fmtDate, useLoad } from '../../components.jsx';
import { isArchived, cid, isDone, leaveRoomById } from './shared.jsx';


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
