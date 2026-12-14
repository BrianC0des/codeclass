import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, CopyCode, Empty, IconButton, Loading, Modal, PageHead, RowMenu, fmtDate, useConfirm, useLoad } from '../../components.jsx';
import { ClassList, isArchived, list } from '../../components/Classes.jsx';
import { RoomForm } from './RoomForm.jsx';
import { deleteClass, toggleArchive } from './roomActions.js';

const ROOM_BANNER_THEMES = {
  emerald: { label: 'Emerald', background: '#176B52' },
  blue: { label: 'Blue', background: '#28558A' },
  violet: { label: 'Violet', background: '#51417F' },
  slate: { label: 'Slate', background: '#3F4B5B' },
};
// New classes get one of these; all are dark enough for the white card text.
const NEW_ROOM_COLORS = ['#176b52', '#28558a', '#51417f', '#8a3b3b', '#8a4b1f', '#1f6673', '#7a3565', '#4d6228', '#3b4a9c', '#6b5420'];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const isRoomTheme = (theme) => Object.hasOwn(ROOM_BANNER_THEMES, theme) || HEX_COLOR.test(theme);
const bannerColor = (theme) => ROOM_BANNER_THEMES[theme]?.background || (HEX_COLOR.test(theme) ? theme : undefined);

// Darkens a picked color until white text on it reaches 4.5:1 contrast.
function readableColor(hex) {
  let rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const luminance = () => rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  while (1.05 / (luminance() + 0.05) < 4.5) rgb = rgb.map((v) => Math.floor(v * 0.95));
  return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

// Prefers a color no other class is using yet.
function randomRoomColor(themes) {
  const used = Object.values(themes).map((theme) => bannerColor(theme)?.toLowerCase());
  const unused = NEW_ROOM_COLORS.filter((color) => !used.includes(color));
  const pool = unused.length ? unused : NEW_ROOM_COLORS;
  return pool[Math.floor(Math.random() * pool.length)];
}

const ROOM_THEME_STORAGE_KEY = 'coderoom.roomBannerThemes.v1';

function readRoomThemes() {
  try {
    const saved = JSON.parse(localStorage.getItem(ROOM_THEME_STORAGE_KEY) || '{}');
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return {};
    return Object.fromEntries(Object.entries(saved).filter(([roomId, theme]) => /^\d+$/.test(roomId) && isRoomTheme(theme)));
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
  };
  const chooseTheme = (roomId, theme) => { setRoomTheme(roomId, theme); setCustomizingRoom(null); };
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
                <IconButton name="eye" label="Review submission" onClick={() => go('review', { submissionId: s.submission_id })} />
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
            headerStyleFor={(r) => bannerColor(cardThemes[r.room_id])}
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
      {creating && <RoomForm term={term} onClose={() => setCreating(false)} onSaved={(room) => { setRoomTheme(room.room_id, randomRoomColor(cardThemes)); setCreating(false); go('prof-room', { roomId: room.room_id }); }} />}
      {customizingRoom && (
        <Modal title="Customize classroom card" subtitle="Choose a banner color for this classroom." onClose={() => setCustomizingRoom(null)}>
          <div className="room-theme-options" role="group" aria-label="Classroom banner color">
            {Object.entries(ROOM_BANNER_THEMES).map(([key, theme]) => (
              <button
                type="button"
                className="room-theme-option"
                key={key}
                aria-pressed={cardThemes[customizingRoom.room_id] === key}
                onClick={() => chooseTheme(customizingRoom.room_id, key)}
              >
                <span className="room-theme-swatch" style={{ background: theme.background }} />
                <span>{theme.label}</span>
                {cardThemes[customizingRoom.room_id] === key && <span className="room-theme-selected">Selected</span>}
              </button>
            ))}
            <label className="room-theme-option">
              <input
                type="color"
                className="room-theme-swatch"
                value={(bannerColor(cardThemes[customizingRoom.room_id]) || '#3b4a9c').toLowerCase()}
                onChange={(e) => setRoomTheme(customizingRoom.room_id, readableColor(e.target.value))}
              />
              <span>Custom color</span>
              {HEX_COLOR.test(cardThemes[customizingRoom.room_id]) && <span className="room-theme-selected">Selected</span>}
            </label>
          </div>
          <p className="muted">Very light colors are darkened so the class name stays readable.</p>
          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={() => chooseTheme(customizingRoom.room_id, '')}>Use default</button>
            <button type="button" className="btn btn-secondary" onClick={() => setCustomizingRoom(null)}>Close</button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function ProfDashboard(props) { return <ProfHome {...props} />; }
export function ProfArchived(props) { return <ProfHome {...props} archivedView />; }
