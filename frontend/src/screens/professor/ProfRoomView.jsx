import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { Alert, Badge, CopyCode, Empty, Figures, Icon, Loading, Modal, PageHead, Paginated, RowMenu, fmtDate, isPast, useConfirm, useLoad } from '../../components.jsx';
import { Posts } from '../../components/Posts.jsx';
import { exportToCsv, exportToJson } from '../../utils/exportImport.js';
import { RoomForm } from './RoomForm.jsx';
import { deleteClass, toggleArchive } from './roomActions.js';

const fileName = (room, what) => `${room.name.replace(/[^\w-]+/g, '_')}_${what}`;

export function ProfRoomView({ roomId, tab = 'stream', go, user }) {
  const askConfirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.room(roomId), [roomId]);
  const [dialog, setDialog] = useState('');
  const [notice, setNotice] = useState(null);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const { room, challenges, students, posts } = data;
  const archived = Number(room.is_archived) === 1;

  const attempt = async (fn) => {
    try { await fn(); } catch (err) { setNotice(['error', err.message]); }
  };
  const exportGrades = () => exportToCsv(fileName(room, 'grades.csv'), students.map((s) => ({
    student_number: s.student_number, last_name: s.last_name, first_name: s.first_name, email: s.email, section: s.section,
    submitted: s.completed_count, challenges: challenges.length, average_grade: s.avg_score ?? '',
  })));
  const exportChallenges = () => attempt(async () => exportToJson(fileName(room, 'challenges.json'), await api.exportRoomChallenges(room.room_id)));
  const removeChallenge = async (c) => {
    const ok = await askConfirm({ title: `Delete ${c.title}?`, message: 'Its test cases, submissions and grades are removed for good.', confirmLabel: 'Delete challenge', tone: 'danger' });
    if (ok) attempt(async () => { await api.deleteChallenge(c.challenge_id); setNotice(['success', `${c.title} was deleted.`]); reload(); });
  };

  const currentTab = { announcements: 'stream', challenges: 'classwork' }[tab] || tab;
  const tabs = [['stream', 'Stream', posts.length], ['classwork', 'Classwork', challenges.length], ['people', 'People', students.length], ['grades', 'Grades'], ['monitor', 'Live monitor']];
  return (
    <>
      <section className="classroom-banner">
        <PageHead title={room.name} subtitle={[room.subject_code, room.section, room.semester, room.school_year, archived && 'Archived'].filter(Boolean).join(' · ')}>
          {!archived && <CopyCode code={room.join_code} />}
          <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId })}>New challenge</button>
          <RowMenu items={[
            { label: 'Edit class', icon: 'edit', onClick: () => setDialog('edit') },
            { label: 'Export grades (CSV)', icon: 'download', onClick: exportGrades },
            { label: 'Export challenges', icon: 'download', onClick: exportChallenges },
            { label: 'Import challenges', icon: 'upload', onClick: () => setDialog('import') },
            { label: archived ? 'Restore class' : 'Archive class', icon: 'archive', onClick: () => attempt(async () => { if (await toggleArchive(askConfirm, room)) reload(); }) },
            { label: 'Delete class', icon: 'trash', danger: true, onClick: () => attempt(async () => { if (await deleteClass(askConfirm, room)) go('prof-dashboard'); }) },
          ]} />
        </PageHead>
      </section>
      <div className="tabs classroom-tabs">
        {tabs.map(([key, label, count]) => (
          <button key={key} className={currentTab === key ? 'active' : ''} aria-pressed={currentTab === key} onClick={() => go('prof-room', { roomId, tab: key })}>{label} {count !== undefined && <span>{count}</span>}</button>
        ))}
      </div>
      {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}

      {currentTab === 'stream' && <Posts roomId={room.room_id} posts={posts} canPost author={room.professor_name} viewer={`${user.first_name} ${user.last_name}`} onChanged={reload} />}
      {currentTab === 'classwork' && (
        <div className="panel">
          {challenges.length === 0 ? <Empty title="No challenges yet">Post one and students see it right away, or at the opening time you set.</Empty> : (
            <Paginated items={challenges}>{(page) => (
              <ul className="list">
                {page.map((c) => (
                  <li key={c.challenge_id}>
                    <div className="list-row">
                      <div className="grow">
                        <button type="button" className="title" onClick={() => go('edit-challenge', { challengeId: c.challenge_id })}>{c.title}</button>
                        <small>{c.language} · {c.test_case_count} test case{Number(c.test_case_count) === 1 ? '' : 's'} · {isPast(c.deadline) ? 'Closed' : 'Due'} {fmtDate(c.deadline)}</small>
                      </div>
                      <div className="side">
                        <span className="num muted">{c.submission_count} of {students.length} submitted</span>
                        <RowMenu items={[
                          { label: 'Edit challenge', icon: 'edit', onClick: () => go('edit-challenge', { challengeId: c.challenge_id }) },
                          { label: 'Delete challenge', icon: 'trash', danger: true, onClick: () => removeChallenge(c) },
                        ]} />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}</Paginated>
          )}
        </div>
      )}
      {currentTab === 'people' && (
        <div className="panel">
          {students.length === 0 ? <Empty title="No students yet">Give them the class code {room.join_code}.</Empty> : (
            <Paginated items={students} pageSize={25}>{(page) => (
              <div className="table-wrap"><table>
                <thead><tr><th>Student</th><th>Student number</th><th>Section</th><th>Submitted</th><th>Average grade</th></tr></thead>
                <tbody>
                  {page.map((s) => (
                    <tr key={s.user_id}>
                      <td><strong>{s.last_name}, {s.first_name}</strong><small>{s.email}</small></td>
                      <td className="num">{s.student_number || '—'}</td>
                      <td>{s.section || '—'}</td>
                      <td className="num">{s.completed_count} of {challenges.length}</td>
                      <td className="num">{s.avg_score ?? '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}</Paginated>
          )}
        </div>
      )}
      {currentTab === 'grades' && (
        <div className="panel">
          {students.length === 0 ? <Empty title="No grades yet">Grades appear after students join and submit classwork.</Empty> : (
            <Paginated items={students} pageSize={25}>{(page) => (
              <div className="table-wrap"><table>
                <thead><tr><th>Student</th><th>Section</th><th>Submitted</th><th>Average grade</th></tr></thead>
                <tbody>{page.map((s) => (
                  <tr key={s.user_id}><td><strong>{s.last_name}, {s.first_name}</strong><small>{s.student_number || s.email}</small></td><td>{s.section || '—'}</td><td className="num">{s.completed_count} of {challenges.length}</td><td className="num">{s.avg_score ?? '—'}</td></tr>
                ))}</tbody>
              </table></div>
            )}</Paginated>
          )}
        </div>
      )}
      {currentTab === 'monitor' && <Monitor room={room} challenges={challenges} go={go} />}

      {dialog === 'edit' && <RoomForm room={room} onClose={() => setDialog('')} onSaved={() => { setDialog(''); setNotice(['success', 'Class saved.']); reload(); }} />}
      {dialog === 'import' && <ImportModal roomId={room.room_id} onClose={() => setDialog('')} onImported={(n) => { setDialog(''); setNotice(['success', `Imported ${n} challenge${n === 1 ? '' : 's'}.`]); reload(); }} />}
    </>
  );
}

// Who is working on a challenge right now. Refreshes itself every 10 seconds.
function Monitor({ room, challenges, go }) {
  const askConfirm = useConfirm();
  const [challengeId, setChallengeId] = useState(0);
  const { data, error, loading, reload } = useLoad(() => api.liveMonitor(room.room_id, challengeId), [room.room_id, challengeId]);
  const [notice, setNotice] = useState(null);
  const reloadRef = useRef(reload);
  reloadRef.current = reload;
  useEffect(() => {
    const id = setInterval(() => !document.hidden && reloadRef.current(), 10000);
    return () => clearInterval(id);
  }, []);

  if (challenges.length === 0) return <div className="panel"><Empty title="Nothing to watch yet">Post a challenge first.</Empty></div>;
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const { summary, students, active_challenge: active } = data;
  const approve = async () => {
    const ok = await askConfirm({
      title: `Give full marks to ${summary.perfect_scores} submission${summary.perfect_scores === 1 ? '' : 's'}?`,
      message: 'Every unreviewed program that passed all test cases gets 100, including the criteria you normally score yourself.',
      confirmLabel: 'Give full marks',
    });
    if (!ok) return;
    try {
      const res = await api.batchApprove(room.room_id, active.challenge_id);
      setNotice(['success', `${res.approved_count} graded.`]);
      reload();
    } catch (err) { setNotice(['error', err.message]); }
  };
  const exportCsv = () => exportToCsv(fileName(room, 'monitor.csv'), students.map(({ user_id, submission_id, ...s }) => s));
  const STATUS = { submitted: ['Submitted', 'green'], in_progress: ['Working', 'blue'], not_started: ['Not started', ''] };

  return (
    <>
      <div className="search-row">
        <select aria-label="Challenge" value={active?.challenge_id || ''} onChange={(e) => setChallengeId(Number(e.target.value))}>
          {challenges.map((c) => <option key={c.challenge_id} value={c.challenge_id}>{c.title}</option>)}
        </select>
        <span className="grow" />
        <button className="btn btn-secondary" onClick={exportCsv}>Export CSV</button>
        {summary.perfect_scores > 0 && <button className="btn btn-secondary" onClick={approve}>Full marks for {summary.perfect_scores} that passed everything</button>}
      </div>
      {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}
      <Figures items={[['Not started', summary.not_started], ['Working', summary.in_progress], ['Submitted', summary.submitted], ['Unusual activity', summary.flagged]]} />
      <div className="panel table-wrap">
        <table>
          <thead><tr><th>Student</th><th>Status</th><th>Tests passed</th><th>Score</th><th>Activity</th><th><span className="sr-only">Open</span></th></tr></thead>
          <tbody>
            {students.map((s) => {
              const [label, tone] = STATUS[s.status] || STATUS.not_started;
              const activity = [[s.tab_switches, 'tab switch', 'tab switches'], [s.window_blurs, 'lost focus', 'lost focus'], [s.copy_attempts, 'copy or paste', 'copy or paste']].filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
              return (
                <tr key={s.user_id}>
                  <td><strong>{s.full_name}</strong><small>{s.section}</small></td>
                  <td><Badge tone={tone}>{label}</Badge></td>
                  <td className="num">{s.status === 'submitted' ? <>{s.passed_count} / {s.total_count}<span className="meter"><i style={{ width: `${(s.passed_count / (s.total_count || 1)) * 100}%` }} /></span></> : '—'}</td>
                  <td className="num">{s.score ?? '—'}</td>
                  <td className={s.is_flagged ? 'late' : 'muted'}>{activity.join(', ') || 'None'}</td>
                  <td>{s.status === 'submitted' && <button className="btn btn-secondary sm" onClick={() => go('review', { submissionId: s.submission_id })}>Review</button>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {students.length === 0 && <Empty title="No students in this class yet" />}
      </div>
    </>
  );
}

function ImportModal({ roomId, onClose, onImported }) {
  const [found, setFound] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const read = async (file) => {
    if (!file) return;
    setError('');
    setFound([]);
    try {
      const json = JSON.parse(await file.text());
      const items = Array.isArray(json) ? json : json.challenges;
      if (!Array.isArray(items) || items.length === 0) throw new Error();
      setFound(items);
    } catch {
      setError('This file has no challenges in it. Choose a file made with Export challenges.');
    }
  };
  const submit = async () => {
    setBusy(true);
    try {
      const res = await api.importRoomChallenges(roomId, found);
      onImported(res.imported);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <Modal title="Import challenges" subtitle="From a file exported from another class." onClose={onClose}>
      <Alert>{error}</Alert>
      <label className="import-dropzone">
        <Icon name="upload" size={22} />
        <strong>Choose a file</strong>
        <input type="file" accept=".json,application/json" className="sr-only" onChange={(e) => read(e.target.files[0])} />
      </label>
      {found.length > 0 && <ul>{found.map((c, i) => <li key={i}>{c.title} <span className="muted">({c.language})</span></li>)}</ul>}
      <div className="form-actions">
        <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
        <button className="btn btn-primary" onClick={submit} disabled={busy || found.length === 0}>{busy ? 'Importing…' : found.length ? `Import ${found.length}` : 'Import'}</button>
      </div>
    </Modal>
  );
}
