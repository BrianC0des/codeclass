import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, CopyCode, Empty, Figures, Loading, PageHead, RowMenu, useConfirm, useLoad } from '../../components.jsx';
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

  const act = async (fn, room) => {
    try { if (await fn(askConfirm, room)) { setProblem(''); reload(); } } catch (err) { setProblem(err.message); }
  };

  return (
    <>
      <PageHead title={archivedView ? 'Archived classes' : 'Classes'}>
        {!archivedView && <button className="btn btn-primary" onClick={() => setCreating(true)}>Create a class</button>}
      </PageHead>
      <Alert>{problem || error}</Alert>
      {!archivedView && dash && rooms.length > 0 && (
        <div className="row wrap" style={{ alignItems: 'flex-start', justifyContent: 'space-between' }}>
          <Figures items={[
            ['Students', dash.students],
            ['Submissions', dash.submissions],
            ['Average grade', dash.average_score != null ? Math.round(dash.average_score) : null],
            ['Waiting for review', dash.pending_count],
          ]} />
          {dash.pending_count > 0 && <button className="btn btn-secondary" onClick={() => go('submissions')}>Review submissions</button>}
        </div>
      )}
      {loading ? <Loading /> : !error && (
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
      )}
      {creating && <RoomForm term={term} onClose={() => setCreating(false)} onSaved={(room) => { setCreating(false); go('prof-room', { roomId: room.room_id }); }} />}
    </>
  );
}

export function ProfDashboard(props) { return <ProfHome {...props} />; }
export function ProfArchived(props) { return <ProfHome {...props} archivedView />; }
