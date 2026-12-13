import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, Badge, Empty, Field, Loading, Modal, PageHead, RowMenu, useConfirm, useLoad } from '../../components.jsx';
import { ClassList, isArchived, list } from '../../components/Classes.jsx';
import { WorkList, isDone, isMissing, isSealed, byDeadline } from './shared.jsx';

function StudentHome({ go, archivedView = false }) {
  const askConfirm = useConfirm();
  const { data: dash } = useLoad(() => (archivedView ? Promise.resolve(null) : api.dashboard()), [archivedView]);
  const { data, error, loading, reload } = useLoad(() => api.rooms(), [archivedView]);
  const [joining, setJoining] = useState(false);
  const [problem, setProblem] = useState('');
  const [joinNotice, setJoinNotice] = useState('');

  const rooms = list(data, 'rooms').filter((r) => isArchived(r) === archivedView);
  const next = list(dash?.challenges).filter((c) => !isDone(c) && !isMissing(c) && !isSealed(c)).sort(byDeadline).slice(0, 3);
  const missing = list(dash?.challenges).filter(isMissing).sort(byDeadline).slice(0, 3);
  const graded = list(dash?.challenges).filter((c) => c.status === 'reviewed').slice(-3).reverse();

  const leave = async (r) => {
    const ok = await askConfirm({ title: `Leave ${r.name}?`, message: 'You will lose access to its challenges and results. You can join again with the class code.', confirmLabel: 'Leave class', tone: 'danger' });
    if (!ok) return;
    try { await api.leaveRoom(r.room_id); setProblem(''); reload(); } catch (err) { setProblem(err.message); }
  };

  return (
    <>
      <PageHead title={archivedView ? 'Archived classes' : 'Classes'} subtitle={archivedView ? 'Finished classes. Your work and grades stay here.' : undefined}>
        {!archivedView && <button className="btn btn-primary" onClick={() => setJoining(true)}>Join a class</button>}
      </PageHead>
      <Alert>{problem || error}</Alert>
      {joinNotice && <Alert kind="success">{joinNotice}</Alert>}
      {loading ? <Loading /> : !error && (
        <div className="stack" style={{ gap: 26 }}>
          {!archivedView && next.length > 0 && (
            <section className="dashboard-section priority-section">
              <div className="section-title">
                <div><h2>Due next</h2><p>Work that needs your attention first.</p></div>
                <button className="text-link" onClick={() => go('todo')}>See all work</button>
              </div>
              <WorkList items={next} go={go} showClass />
            </section>
          )}
          {!archivedView && missing.length > 0 && (
            <section className="dashboard-section">
              <div className="section-title">
                <div><h2>Missing</h2><p>Past-due work that has not been submitted.</p></div>
                <button className="text-link" onClick={() => go('todo')}>View missing work</button>
              </div>
              <WorkList items={missing} go={go} showClass />
            </section>
          )}
          <section className="dashboard-section">
            <div className="section-title"><div><h2>{archivedView ? 'Archived classes' : 'Your classes'}</h2>{!archivedView && <p>Classrooms you are enrolled in.</p>}</div></div>
            <ClassList
              rooms={rooms}
              onOpen={(r) => go('student-room', { roomId: r.room_id })}
              describe={(r) => [r.subject_code, r.section?.label || r.section, r.professor_name].filter(Boolean).join(' · ')}
              renderSide={(r) => (
                <>
                  {r.enrollment_status === 'pending' ? <Badge tone="amber">Pending approval</Badge> : <span className="muted">{r.challenge_count} challenge{Number(r.challenge_count) === 1 ? '' : 's'}</span>}
                  <RowMenu items={[{ label: 'Leave class', danger: true, onClick: () => leave(r) }]} />
                </>
              )}
              empty={archivedView
                ? <Empty title="No archived classes" />
                : <Empty title="You are not in a class yet">Ask your professor for the class code, then choose Join a class.</Empty>}
            />
          </section>
          {!archivedView && graded.length > 0 && (
            <section className="dashboard-section">
              <div className="section-title"><div><h2>Recently graded</h2><p>Your latest reviewed submissions and feedback.</p></div></div>
              <WorkList items={graded} go={go} showClass />
            </section>
          )}
        </div>
      )}
      {joining && <JoinModal onClose={() => setJoining(false)} onJoined={(room, status) => { setJoining(false); setJoinNotice(status === 'pending' ? 'Your request was sent. Your professor must approve it before you can access classwork.' : 'You are enrolled in this class.'); reload(); go('student-room', { roomId: room.room_id }); }} />}
    </>
  );
}

export function StudentDashboard(props) { return <StudentHome {...props} />; }
export function StudentArchived(props) { return <StudentHome {...props} archivedView />; }

function JoinModal({ onClose, onJoined }) {
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (!code.trim()) return setError('Enter the class code.');
    setBusy(true);
    setError('');
    try {
      const res = await api.joinRoom(code);
      onJoined(res.room || res, res.enrollment_status || res.room?.enrollment_status);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal title="Join a class" onClose={onClose}>
      <form onSubmit={submit}>
        <Alert>{error}</Alert>
        <Field label="Class code" hint="Six letters and numbers from your professor">
          <input className="mono" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={16} autoFocus autoComplete="off" spellCheck={false} />
        </Field>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" disabled={busy}>{busy ? 'Joining…' : 'Join class'}</button>
        </div>
      </form>
    </Modal>
  );
}
