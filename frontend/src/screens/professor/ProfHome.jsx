import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, CopyCode, Empty, Loading, Modal, PageHead, RowMenu, fmtDate, useConfirm, useLoad } from '../../components.jsx';
import { ClassList, isArchived, list } from '../../components/Classes.jsx';
import { RoomForm } from './RoomForm.jsx';
import { deleteClass, toggleArchive } from './roomActions.js';

const ROOM_BANNER_THEMES = {
  emerald: { label: 'Emerald', background: '#176B52' },
  blue: { label: 'Blue', background: '#28558A' },
  violet: { label: 'Violet', background: '#51417F' },
  slate: { label: 'Slate', background: '#3F4B5B' },
};
const ROOM_THEME_STORAGE_KEY = 'coderoom.roomBannerThemes.v1';

function readRoomThemes() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROOM_THEME_STORAGE_KEY) || '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter(([roomId, theme]) => /^\d+$/.test(roomId) && Object.hasOwn(ROOM_BANNER_THEMES, theme)));
  } catch { return {}; }
}

function ProfHome({ go, term, archivedView = false }) {
  const askConfirm = useConfirm();
  const { data: dash } = useLoad(() => (archivedView ? Promise.resolve(null) : api.dashboard()), [archivedView]);
  const { data, error, loading, reload } = useLoad(() => api.rooms({ archived: archivedView ? 1 : '' }), [archivedView]);
  const [creating, setCreating] = useState(false);
  const [problem, setProblem] = useState('');
  const [cardThemes, setCardThemes] = useState(readRoomThemes);
  const [customizingRoom, setCustomizingRoom] = useState(null);
  const setRoomTheme = (roomId, theme) => {
    const next = { ...cardThemes };
    if (theme) next[roomId] = theme;
    else delete next[roomId];
    setCardThemes(next);
    try { localStorage.setItem(ROOM_THEME_STORAGE_KEY, JSON.stringify(next)); } catch { /* Keep the current session usable if storage is unavailable. */ }
    setCustomizingRoom(null);
  };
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
      {!archivedView && dash?.pending_reviews?.length > 0 && (
        <section className="dashboard-section review-queue-section">
          <div className="section-title">
            <div><h2>Waiting for review</h2><p>Graded test runs that still need your rubric score or feedback.</p></div>
            <button className="text-link" onClick={() => go('submissions')}>Open all submissions</button>
          </div>
          <ul className="list review-queue">
            {dash.pending_reviews.slice(0, 5).map((s) => (
              <li key={s.submission_id}><div className="list-row">
                <div className="grow"><button type="button" className="title" onClick={() => go('review', { submissionId: s.submission_id })}>{s.student_name}</button><small>{s.challenge_title} · Submitted {fmtDate(s.submitted_at)}</small></div>
                <button className="btn btn-secondary sm" onClick={() => go('review', { submissionId: s.submission_id })}>Review</button>
              </div></li>
            ))}
          </ul>
        </section>
      )}
      {loading ? <Loading /> : !error && (
        <section className="dashboard-section">
          {!archivedView && <div className="section-title"><div><h2>Your classes</h2><p>Classrooms you currently teach.</p></div></div>}
          <ClassList
            rooms={rooms}
            onOpen={(r) => go('prof-room', { roomId: r.room_id })}
            describe={(r) => [r.subject_code, r.section?.label || r.section, `${r.student_count ?? 0} students`, `${r.challenge_count ?? 0} challenges`].filter(Boolean).join(' · ')}
            headerStyleFor={(r) => ROOM_BANNER_THEMES[cardThemes[r.room_id]]?.background}
            renderSide={(r) => (
              <>
                {!archivedView && <CopyCode code={r.join_code} />}
                <RowMenu items={[
                  { label: 'Customize card', icon: 'edit', onClick: () => setCustomizingRoom(r) },
                  { label: archivedView ? 'Restore class' : 'Archive class', icon: 'archive', onClick: () => act(toggleArchive, r) },
                  { label: 'Delete class', icon: 'trash', danger: true, onClick: () => act(deleteClass, r) },
                ]} />
              </>
            )}
            empty={archivedView ? <Empty title="No archived classes" />
              : <Empty title="Create your first class">Students join with the code you get, then you can post challenges.</Empty>}
          />
        </section>
      )}
      {creating && <RoomForm term={term} onClose={() => setCreating(false)} onSaved={(room) => { setCreating(false); go('prof-room', { roomId: room.room_id }); }} />}
      {customizingRoom && (
        <Modal title="Customize classroom card" subtitle="Choose a banner color for this classroom." onClose={() => setCustomizingRoom(null)}>
          <div className="room-theme-options" role="group" aria-label="Classroom banner color">
            {Object.entries(ROOM_BANNER_THEMES).map(([key, theme]) => (
              <button
                type="button"
                className="room-theme-option"
                key={key}
                aria-pressed={cardThemes[customizingRoom.room_id] === key}
                onClick={() => setRoomTheme(customizingRoom.room_id, key)}
              >
                <span className="room-theme-swatch" style={{ background: theme.background }} />
                <span>{theme.label}</span>
                {cardThemes[customizingRoom.room_id] === key && <span className="room-theme-selected">Selected</span>}
              </button>
            ))}
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => setRoomTheme(customizingRoom.room_id, '')}>Use default</button>
            <button type="button" className="btn btn-secondary" onClick={() => setCustomizingRoom(null)}>Close</button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function ProfDashboard(props) { return <ProfHome {...props} />; }
export function ProfArchived(props) { return <ProfHome {...props} archivedView />; }
