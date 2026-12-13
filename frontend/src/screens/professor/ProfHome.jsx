import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, CopyCode, Empty, Figures, Loading, PageHead, RowMenu, fmtDate, useConfirm, useLoad } from '../../components.jsx';
import { ClassList, isArchived, list } from '../../components/Classes.jsx';
import { RoomForm } from './RoomForm.jsx';
import { deleteClass, toggleArchive } from './roomActions.js';

function ProfHome({ go, term, archivedView = false }) {
  const askConfirm = useConfirm();
  const { data: dash } = useLoad(() => (archivedView ? Promise.resolve(null) : api.dashboard()), [archivedView]);
  const { data, error, loading, reload } = useLoad(() => api.rooms({ archived: archivedView ? 1 : '' }), [archivedView]);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState('');
  const rooms = list(data, 'rooms').filter((r) => isArchived(r) === archivedView);
  const showSummary = !archivedView && dash && rooms.length > 0
    && ([dash.students, dash.submissions, dash.pending_count].some((value) => Number(value) > 0) || dash.average_score != null);

  const act = async (fn, room) => {
    try { if (await fn(askConfirm, room)) { setProblem(''); reload(); } } catch (err) { setProblem(err.message); }
  };

  return (
    <>
      <PageHead title={archivedView ? 'Archived classes' : 'Classes'}>
        {!archivedView && <button className="btn btn-primary" onClick={() => setCreating(true)}>Create a class</button>}
      </PageHead>
      <Alert>{problem || error}</Alert>
      {!archivedView && dash?.pending_reviews?.length > 0 && (
        <section className="dashboard-section priority-section">
          <div className="section-title">
            <div><h2>Waiting for review</h2><p>Graded test runs that still need your rubric score or feedback.</p></div>
            <button className="text-link" onClick={() => go('submissions')}>Open all submissions</button>
          </div>
          <div className="panel">
            <ul className="list">
              {dash.pending_reviews.slice(0, 5).map((s) => (
                <li key={s.submission_id}><div className="list-row">
                  <div className="grow"><button type="button" className="title" onClick={() => go('review', { submissionId: s.submission_id })}>{s.student_name}</button><small>{s.challenge_title} · Submitted {fmtDate(s.submitted_at)}</small></div>
                  <button className="btn btn-secondary sm" onClick={() => go('review', { submissionId: s.submission_id })}>Review</button>
                </div></li>
              ))}
            </ul>
          </div>
        </section>
      )}
      {loading ? <Loading /> : !error && (
        <div className={showSummary ? 'classes-overview' : undefined}>
          <section className="dashboard-section">
            {!archivedView && <div className="section-title"><div><h2>Your classes</h2><p>Classrooms you currently teach.</p></div></div>}
            <ClassList
              rooms={rooms}
              onOpen={(r) => go('prof-room', { roomId: r.room_id })}
              describe={(r) => [r.subject_code, r.section, `${r.student_count ?? 0} students`, `${r.challenge_count ?? 0} challenges`].filter(Boolean).join(' · ')}
              renderSide={(r) => (
                <>
                  {!archivedView && <CopyCode code={r.join_code} />}
                  <RowMenu items={[
                    { label: archivedView ? 'Restore class' : 'Archive class', icon: 'archive', onClick: () => act(toggleArchive, r) },
                    { label: 'Delete class', icon: 'trash', danger: true, onClick: () => act(deleteClass, r) },
                  ]} />
                </>
              )}
              empty={archivedView ? <Empty title="No archived classes" />
                : <Empty title="Create your first class">Students join with the code you get, then you can post challenges.</Empty>}
            />
          </section>
          {showSummary && (
            <aside className="dashboard-summary" aria-label="Teaching summary">
              <div className="section-title"><div><h2>At a glance</h2><p>Across your current classes.</p></div></div>
              <Figures items={[
                ['Students', dash.students],
                ['Submissions', dash.submissions],
                ['Average grade', dash.average_score != null ? Math.round(dash.average_score) : null],
                ['Waiting for review', dash.pending_count],
              ]} />
              {dash.pending_count > 0 && <button className="btn btn-secondary full" onClick={() => go('submissions')}>Review submissions</button>}
            </aside>
          )}
        </div>
      )}
      {creating && <RoomForm term={term} onClose={() => setCreating(false)} onSaved={(room) => { setCreating(false); go('prof-room', { roomId: room.room_id }); }} />}
    </>
  );
}

export function ProfDashboard(props) { return <ProfHome {...props} />; }
export function ProfArchived(props) { return <ProfHome {...props} archivedView />; }
