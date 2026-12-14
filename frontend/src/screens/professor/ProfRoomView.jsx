import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { Alert, Badge, CopyCode, Empty, Field, Figures, Icon, Loading, Modal, PageHead, Paginated, RowMenu, fmtDate, isPast, useConfirm, useLoad } from '../../components.jsx';
import { Posts } from '../../components/Posts.jsx';
import { exportToCsv, exportToJson, parseCsvFile, validateRosterRows } from '../../utils/exportImport.js';
import { RoomForm } from './RoomForm.jsx';
import { deleteClass, toggleArchive } from './roomActions.js';

const fileName = (room, what) => `${room.name.replace(/[^\w-]+/g, '_')}_${what}`;

export function ProfRoomView({ roomId, tab = 'challenges', go }) {
  const askConfirm = useConfirm();
  const { data, error, loading, reload } = useLoad(() => api.room(roomId), [roomId]);
  const [dialog, setDialog] = useState('');
  const [notice, setNotice] = useState(null);
  const [pending, setPending] = useState([]);
  const [pendingLoading, setPendingLoading] = useState(false);
  const [rosterFile, setRosterFile] = useState(null);
  const [importBusy, setImportBusy] = useState(false);
  const [importResults, setImportResults] = useState(null);
  useEffect(() => {
    let live = true;
    setPendingLoading(true);
    api.enrollments(roomId, 'pending').then((res) => { if (live) setPending(res.enrollments || []); }).catch((err) => { if (live) setNotice(['error', err.message]); }).finally(() => { if (live) setPendingLoading(false); });
    return () => { live = false; };
  }, [roomId, data?.room?.pending_count]);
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
  const exportRoster = () => attempt(async () => { const result = await api.rosterExport(room.room_id); exportToCsv(fileName(room, 'roster.csv'), result.rows, result.columns); });
  const decide = async (enrollmentId, action) => attempt(async () => { await api.decideEnrollment(room.room_id, enrollmentId, action); setPending((rows) => rows.filter((row) => Number(row.enrollment_id) !== Number(enrollmentId))); reload(); });
  const toggleStudentAccess = async (student) => {
    const disabling = student.enrollment_status === 'active';
    const ok = await askConfirm({
      title: `${disabling ? 'Disable' : 'Re-enable'} ${student.first_name} ${student.last_name} ${disabling ? 'in' : 'for'} this class?`,
      message: disabling
        ? 'The student will lose access to this classroom. Their account, submissions, grades, and feedback will be preserved. You can re-enable access later.'
        : 'The student will regain access to this classroom. Their previous submissions, grades, and feedback will remain unchanged.',
      confirmLabel: disabling ? 'Disable student' : 'Re-enable student',
      tone: disabling ? 'danger' : 'primary',
    });
    if (ok) await attempt(async () => {
      await api.decideEnrollment(room.room_id, student.enrollment_id, disabling ? 'disable' : 'enable');
      setNotice(['success', `${student.first_name} ${student.last_name} ${disabling ? 'disabled' : 're-enabled'} for this class.`]);
      reload();
    });
  };
  const downloadRosterTemplate = () => exportToCsv('coderoom-student-roster-template.csv', [
    { first_name: 'Juan', middle_name: 'Santos', last_name: 'Dela Cruz', email: 'juan.delacruz@example.com', student_number: '2024-00001', section_id: '' },
  ], ['first_name', 'middle_name', 'last_name', 'email', 'student_number', 'section_id']);
  const importRoster = async (e) => {
    e.preventDefault();
    if (!rosterFile) return;
    setImportBusy(true);
    try {
      const parsed = await parseCsvFile(rosterFile);
      const problems = validateRosterRows(parsed);
      if (problems.length) throw new Error(problems.join(' '));
      const rows = parsed.map((row) => ({ first_name: row.first_name, middle_name: row.middle_name || null, last_name: row.last_name, email: row.email, student_number: row.student_number || null, section_id: row.section_id ? Number(row.section_id) : undefined }));
      const result = await api.rosterImport(room.room_id, rows);
      setNotice(['success', `Roster import completed: ${result.created?.length || 0} new account(s), ${result.existing?.length || 0} existing account(s), ${result.skipped?.length || 0} skipped.`]);
      setDialog(''); setRosterFile(null); setImportResults(result.created || []); reload();
    } catch (err) { setNotice(['error', err.message || 'The file could not be imported.']); }
    finally { setImportBusy(false); }
  };
  const removeChallenge = async (c) => {
    const ok = await askConfirm({ title: `Delete ${c.title}?`, message: 'A challenge with submissions cannot be deleted. If students have submitted work, the server will protect its assessment history.', confirmLabel: 'Delete challenge', tone: 'danger' });
    if (ok) attempt(async () => { await api.deleteChallenge(c.challenge_id); setNotice(['success', `${c.title} was deleted.`]); reload(); });
  };

  const currentTab = { classwork: 'challenges', stream: 'announcements' }[tab] || tab;
  const activeStudentCount = students.filter((student) => student.enrollment_status === 'active').length;
  const tabs = [['challenges', 'Challenges', challenges.length], ['announcements', 'Announcements', posts.length], ['people', 'Students', activeStudentCount], ['monitor', 'Live monitor']];
  return (
    <>
      <section className="classroom-banner">
      <PageHead title={room.name} subtitle={[room.subject_code, room.section?.label || room.section, room.term?.semester, room.term?.school_year, archived && 'Archived'].filter(Boolean).join(' · ')}>
        {!archived && <CopyCode code={room.join_code} />}
        <button className="btn btn-primary" onClick={() => go('create-challenge', { roomId })}>New challenge</button>
        <RowMenu items={[
          { label: 'Edit class', icon: 'edit', onClick: () => setDialog('edit') },
          { label: archived ? 'Restore class' : 'Archive class', icon: 'archive', onClick: () => attempt(async () => { if (await toggleArchive(askConfirm, room)) reload(); }) },
          { label: 'Delete class', icon: 'trash', danger: true, onClick: () => attempt(async () => { if (await deleteClass(askConfirm, room)) go('prof-dashboard'); }) },
        ]} />
      </PageHead>
      </section>
      {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}
      <div className="tabs classroom-tabs">
        {tabs.map(([key, label, count]) => (
          <button key={key} className={currentTab === key ? 'active' : ''} aria-pressed={currentTab === key} onClick={() => go('prof-room', { roomId, tab: key })}>{label} {count !== undefined && <span>{count}</span>}</button>
        ))}
      </div>

      {currentTab === 'challenges' && (
        <div className="panel">
          <div className="section-head"><h2>Challenges</h2><div className="row wrap">
            <button type="button" className="btn btn-secondary sm" onClick={() => setDialog('import')}><Icon name="upload" size={15} /> Import challenges</button>
            <button type="button" className="btn btn-secondary sm" onClick={exportChallenges}><Icon name="download" size={15} /> Export challenges</button>
          </div></div>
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
      {currentTab === 'announcements' && <Posts roomId={room.room_id} posts={posts} canPost onChanged={reload} />}
      {currentTab === 'people' && (
        <div className="stack">
          <section className="panel">
            <div className="section-head"><h2>Enrollment requests</h2><Badge tone={pending.length ? 'warning' : 'neutral'}>{pending.length} pending</Badge></div>
            {pendingLoading ? <div className="panel-body"><Loading /></div> : pending.length === 0 ? <div className="panel-body"><Empty title="No pending requests">New requests to join this class will appear here.</Empty></div> : <ul className="list">{pending.map((request) => <li key={request.enrollment_id}><div className="list-row"><div className="grow"><strong>{request.last_name}, {request.first_name}</strong><small>{request.student_number || 'No student number'} · {request.email} · {request.section_label || 'No section'}</small></div><div className="side"><button className="btn btn-primary sm" onClick={() => decide(request.enrollment_id, 'approve')}>Approve</button><button className="btn btn-ghost sm" onClick={() => decide(request.enrollment_id, 'reject')}>Reject</button></div></div></li>)}</ul>}
          </section>
          <div className="panel">
          <div className="section-head"><h2>Students</h2><div className="row wrap">
            <button type="button" className="btn btn-secondary sm" onClick={() => setDialog('roster-import')}><Icon name="upload" size={15} /> Import students</button>
            <button type="button" className="btn btn-secondary sm" onClick={exportRoster}><Icon name="download" size={15} /> Export roster</button>
            <button type="button" className="btn btn-secondary sm" onClick={exportGrades}><Icon name="download" size={15} /> Export grades</button>
          </div></div>
          {students.length === 0 ? <Empty title="No students yet">Give them the class code {room.join_code}.</Empty> : (
            <Paginated items={students} pageSize={25}>{(page) => (
              <div className="table-wrap"><table>
                <thead><tr><th>Student</th><th>Student number</th><th>Section</th><th>Status</th><th>Submitted</th><th>Average grade</th>{!archived && <th><span className="sr-only">Actions</span></th>}</tr></thead>
                <tbody>
                  {page.map((s) => (
                    <tr key={s.user_id}>
                      <td><strong>{s.last_name}, {s.first_name}</strong><small>{s.email}</small></td>
                      <td className="num">{s.student_number || '—'}</td>
                      <td>{s.section || '—'}</td>
                      <td><Badge tone={s.enrollment_status === 'active' ? 'green' : ''}>{s.enrollment_status === 'active' ? 'Active' : 'Disabled'}</Badge></td>
                      <td className="num">{s.completed_count} of {challenges.length}</td>
                      <td className="num">{s.avg_score ?? '—'}</td>
                      {!archived && <td><RowMenu items={[{ label: s.enrollment_status === 'active' ? 'Disable student' : 'Re-enable student', icon: s.enrollment_status === 'active' ? 'user-minus' : 'user-check', danger: s.enrollment_status === 'active', onClick: () => toggleStudentAccess(s) }]} /></td>}
                    </tr>
                  ))}
                </tbody>
              </table></div>
            )}</Paginated>
          )}
          </div>
        </div>
      )}
      {currentTab === 'monitor' && <Monitor room={room} challenges={challenges} go={go} />}

      {dialog === 'edit' && <RoomForm room={room} onClose={() => setDialog('')} onSaved={() => { setDialog(''); setNotice(['success', 'Class saved.']); reload(); }} />}
      {dialog === 'import' && <ImportModal roomId={room.room_id} onClose={() => setDialog('')} onImported={(n) => { setDialog(''); setNotice(['success', `Imported ${n} challenge${n === 1 ? '' : 's'}.`]); reload(); }} />}
      {dialog === 'roster-import' && <Modal title="Import student roster" onClose={() => setDialog('')}><form onSubmit={importRoster}><p className="muted">Required CSV columns: first_name, last_name, email, student_number. Optional: middle_name, section_id. New accounts in this import share one temporary password and must change it at first sign-in.</p><Field label="CSV file"><input type="file" accept=".csv,text/csv" onChange={(e) => setRosterFile(e.target.files?.[0] || null)} /></Field><p className="muted">The template has one sample student. Replace that row with actual student information before importing.</p><button type="button" className="btn btn-secondary" onClick={downloadRosterTemplate}>Download CSV Template</button><div className="form-actions"><button type="button" className="btn btn-ghost" onClick={() => setDialog('')}>Cancel</button><button className="btn btn-primary" disabled={!rosterFile || importBusy}>{importBusy ? 'Importing…' : 'Import roster'}</button></div></form></Modal>}
      {importResults && <Modal title="Shared temporary password — save this now" onClose={() => setImportResults(null)} wide><p>All newly created accounts in this import use the same temporary password. Give it to the students securely. Each student must change it before entering CodeRoom.</p><p><code>{importResults[0]?.temporary_password}</code></p><div className="table-wrap"><table><thead><tr><th>Student</th><th>Email</th></tr></thead><tbody>{importResults.map((item) => <tr key={item.user_id}><td>{item.first_name} {item.last_name}</td><td>{item.email}</td></tr>)}</tbody></table></div><div className="form-actions"><button className="btn btn-secondary" onClick={() => exportToCsv(fileName(room, 'temporary-passwords.csv'), importResults)}>Export CSV</button><button className="btn btn-primary" onClick={() => setImportResults(null)}>I saved this</button></div></Modal>}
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

const CHALLENGE_PROMPT_SCHEMA = {
  challenges: [{
    title: 'Challenge title',
    description: 'Clear problem statement, input/output format, constraints, and examples',
    language: 'Python',
    difficulty: 'Medium',
    starter_code: '',
    deadline: '',
    rubrics: [{
      id: 'correctness',
      criterion: 'Correctness',
      description: 'Produces correct results for all required cases',
      max_points: 60,
      is_auto: true,
      levels: [],
    }, {
      id: 'code_quality',
      criterion: 'Code quality',
      description: 'Readable, organized, and appropriate solution',
      max_points: 40,
      is_auto: false,
      levels: [{ label: 'Excellent', points: 40 }, { label: 'Satisfactory', points: 25 }, { label: 'Needs improvement', points: 10 }],
    }],
    test_cases: [{ input: 'sample input', expected_output: 'sample output', is_hidden: false }, { input: 'edge-case input', expected_output: 'expected output', is_hidden: true }],
  }],
};

function buildChallengePrompt({ topic, language, difficulty, count, instructions }) {
  return [
    'Create programming challenges for CodeRoom, a university programming classroom assessment system.',
    '',
    'Requirements:',
    `- Topic: ${topic.trim() || 'Choose a focused topic appropriate for the course'}`,
    `- Programming language: ${language}`,
    `- Difficulty: ${difficulty}`,
    `- Number of challenges: ${count}`,
    `- Additional professor instructions: ${instructions.trim() || 'Use sound instructional judgment and keep the tasks suitable for a programming laboratory.'}`,
    '',
    'Return valid JSON only. Do not use Markdown fences, comments, or text outside the JSON.',
    'The root must be an object with a non-empty "challenges" array. Each challenge must include:',
    '- title and description (include the task, input/output format, constraints, and examples).',
    '- language exactly one of "C++", "Python", or "Java"; difficulty exactly "Easy", "Medium", or "Hard".',
    '- starter_code as a string (empty string is allowed). Set deadline to an empty string so CodeRoom applies its seven-day default.',
    '- test_cases with at least 2 meaningful cases, including edge cases. Each item needs string input, string expected_output, and boolean is_hidden.',
    '- rubrics with 1 to 12 criteria whose max_points add up to exactly 100. Each criterion needs id, criterion, description, max_points, is_auto, and levels. For automatic criteria use is_auto=true and levels=[]. For manual criteria use is_auto=false and provide levels with label and points.',
    'Do not invent CodeRoom fields or include solutions to hidden tests in the problem description.',
    '',
    'Required JSON shape (replace all example values with complete challenge content):',
    JSON.stringify(CHALLENGE_PROMPT_SCHEMA, null, 2),
  ].join('\n');
}

function validateChallengeJson(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('That is not valid JSON. Copy the complete JSON response and try again.');
  }
  const items = Array.isArray(parsed) ? parsed : parsed?.challenges;
  if (!Array.isArray(items) || items.length === 0) throw new Error('The JSON must contain a non-empty "challenges" array.');
  if (items.length > 50) throw new Error('Import up to 50 challenges at a time.');
  const problems = [];
  items.forEach((challenge, index) => {
    const label = `Challenge ${index + 1}`;
    if (!challenge || typeof challenge !== 'object' || Array.isArray(challenge)) {
      problems.push(`${label} must be an object.`);
      return;
    }
    if (typeof challenge.title !== 'string' || !challenge.title.trim() || challenge.title.trim().length > 160) problems.push(`${label}: add a title of 1–160 characters.`);
    if (typeof challenge.description !== 'string' || !challenge.description.trim()) problems.push(`${label}: add a problem description.`);
    if (!['C++', 'Python', 'Java'].includes(challenge.language)) problems.push(`${label}: language must be C++, Python, or Java.`);
    if (!['Easy', 'Medium', 'Hard'].includes(challenge.difficulty)) problems.push(`${label}: difficulty must be Easy, Medium, or Hard.`);
    if (typeof challenge.starter_code !== 'string' && challenge.starter_code != null) problems.push(`${label}: starter_code must be a string.`);
    if (!Array.isArray(challenge.test_cases) || challenge.test_cases.length === 0) {
      problems.push(`${label}: add at least one test case.`);
    } else {
      if (challenge.test_cases.length > 100) problems.push(`${label}: use no more than 100 test cases.`);
      challenge.test_cases.forEach((test, testIndex) => {
        if (!test || typeof test !== 'object' || typeof test.input !== 'string' || typeof test.expected_output !== 'string') {
          problems.push(`${label}, test case ${testIndex + 1}: input and expected_output must be strings.`);
        } else if (test.is_hidden !== undefined && ![true, false, 0, 1].includes(test.is_hidden)) {
          problems.push(`${label}, test case ${testIndex + 1}: is_hidden must be true or false.`);
        }
      });
    }
    const rubrics = challenge.rubrics;
    if (!Array.isArray(rubrics) || rubrics.length < 1 || rubrics.length > 12) {
      problems.push(`${label}: provide 1–12 rubric criteria.`);
    } else {
      const total = rubrics.reduce((sum, criterion) => sum + Number(criterion?.max_points || 0), 0);
      if (rubrics.some((criterion) => !criterion || typeof criterion.criterion !== 'string' || !criterion.criterion.trim() || !Number.isInteger(Number(criterion.max_points)) || Number(criterion.max_points) <= 0 || Number(criterion.max_points) > 100)) {
        problems.push(`${label}: every rubric criterion needs a name and whole-number points from 1 to 100.`);
      } else if (total !== 100) {
        problems.push(`${label}: rubric points must total 100 (currently ${total}).`);
      }
    }
  });
  if (problems.length) throw new Error(problems.slice(0, 6).join(' '));
  return items;
}

function ImportModal({ roomId, onClose, onImported }) {
  const [topic, setTopic] = useState('');
  const [language, setLanguage] = useState('C++');
  const [difficulty, setDifficulty] = useState('Medium');
  const [count, setCount] = useState('1');
  const [instructions, setInstructions] = useState('');
  const [prompt, setPrompt] = useState('');
  const [promptStatus, setPromptStatus] = useState('');
  const [jsonText, setJsonText] = useState('');
  const [fileName, setFileName] = useState('');
  const [found, setFound] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const makePrompt = () => {
    const next = buildChallengePrompt({ topic, language, difficulty, count: Math.max(1, Math.min(20, Number(count) || 1)), instructions });
    setPrompt(next);
    setPromptStatus('Prompt ready. Copy it into ChatGPT or Claude.');
  };
  const copyPrompt = async () => {
    const value = buildChallengePrompt({ topic, language, difficulty, count: Math.max(1, Math.min(20, Number(count) || 1)), instructions });
    setPrompt(value);
    try {
      await navigator.clipboard.writeText(value);
      setPromptStatus('Prompt copied. Paste it into your AI tool.');
    } catch {
      setPromptStatus('Copy was blocked by the browser. Select the prompt preview and copy it manually.');
    }
  };
  const validate = (value = jsonText) => {
    setError('');
    setFound([]);
    try {
      const items = validateChallengeJson(value);
      setFound(items);
      setPromptStatus('');
    } catch (err) {
      setError(err.message);
    }
  };
  const read = async (file) => {
    if (!file) return;
    setError('');
    setFound([]);
    try {
      const value = await file.text();
      setJsonText(value);
      setFileName(file.name);
      validate(value);
    } catch {
      setError('The selected file could not be read. Try another JSON file.');
    }
  };
  const submit = async () => {
    setBusy(true);
    setError('');
    try {
      const items = validateChallengeJson(jsonText);
      const res = await api.importRoomChallenges(roomId, items);
      onImported(res.imported);
    } catch (err) {
      setError(err.message || 'Nothing was imported. Check the JSON and try again.');
      setBusy(false);
    }
  };
  return (
    <Modal title="Import challenges" subtitle="Prepare an AI prompt, then paste its JSON response or upload a JSON file." onClose={onClose} wide>
      <div className="ai-import">
        <section aria-labelledby="ai-prompt-heading">
          <div className="ai-import-section-head">
            <div><h3 id="ai-prompt-heading">1. Prepare an AI prompt</h3><p className="muted">Use this ready-made CodeRoom template with ChatGPT, Claude, or another AI tool.</p></div>
          </div>
          <div className="form-grid ai-prompt-fields">
            <Field label="Topic or lesson"><input value={topic} onChange={(e) => { setTopic(e.target.value); setPrompt(''); setPromptStatus(''); }} placeholder="e.g. Linked lists and traversal" /></Field>
            <Field label="Programming language"><select value={language} onChange={(e) => { setLanguage(e.target.value); setPrompt(''); setPromptStatus(''); }}><option>C++</option><option>Python</option><option>Java</option></select></Field>
            <Field label="Difficulty"><select value={difficulty} onChange={(e) => { setDifficulty(e.target.value); setPrompt(''); setPromptStatus(''); }}><option>Easy</option><option>Medium</option><option>Hard</option></select></Field>
            <Field label="Number of challenges"><input type="number" min="1" max="20" value={count} onChange={(e) => { setCount(e.target.value); setPrompt(''); setPromptStatus(''); }} /></Field>
          </div>
          <Field label="Additional instructions (optional)"><textarea rows="2" value={instructions} onChange={(e) => { setInstructions(e.target.value); setPrompt(''); setPromptStatus(''); }} placeholder="e.g. Focus on insertion, deletion, and edge cases. Keep each task suitable for a 45-minute lab." /></Field>
          <div className="ai-prompt-actions">
            <button type="button" className="btn btn-secondary" onClick={makePrompt}>Preview prompt</button>
            <button type="button" className="btn btn-primary" onClick={copyPrompt}><Icon name="copy" size={15} /> Copy AI prompt</button>
          </div>
          {promptStatus && <p className="ai-import-status" role="status">{promptStatus}</p>}
          {prompt && <details className="ai-prompt-preview"><summary>View prompt text</summary><pre>{prompt}</pre></details>}
        </section>
        <div className="ai-import-divider" />
        <section aria-labelledby="ai-json-heading">
          <div className="ai-import-section-head">
            <div><h3 id="ai-json-heading">2. Paste the AI response</h3><p className="muted">Paste the JSON directly. You can also choose a saved .json file.</p></div>
          </div>
          <Field label="Challenge JSON"><textarea className="mono ai-json-input" rows="8" spellCheck="false" value={jsonText} onChange={(e) => { setJsonText(e.target.value); setFileName(''); setFound([]); setError(''); }} placeholder={'Paste {"challenges":[...]} here'} /></Field>
          <div className="ai-import-file-row">
            <label className="btn btn-secondary ai-file-button"><Icon name="upload" size={15} /> Choose JSON file<input type="file" accept=".json,application/json" onChange={(e) => read(e.target.files?.[0])} /></label>
            {fileName && <span className="muted ai-file-name">{fileName}</span>}
            <button type="button" className="btn btn-secondary" onClick={() => validate()} disabled={!jsonText.trim()}>Validate JSON</button>
          </div>
          {error && <Alert kind="error">{error}</Alert>}
          {found.length > 0 && <div className="ai-import-preview" aria-live="polite">
            <div className="ai-import-preview-head"><strong>{found.length} challenge{found.length === 1 ? '' : 's'} ready to import</strong><span className="muted">Review the summary before saving.</span></div>
            <div className="table-wrap"><table><thead><tr><th>Challenge</th><th>Language</th><th>Difficulty</th><th>Test cases</th><th>Rubric</th></tr></thead><tbody>{found.map((challenge, index) => <tr key={`${challenge.title}-${index}`}><td>{challenge.title}</td><td>{challenge.language}</td><td>{challenge.difficulty}</td><td>{challenge.test_cases.length}</td><td>{challenge.rubrics.reduce((sum, criterion) => sum + Number(criterion.max_points), 0)} pts</td></tr>)}</tbody></table></div>
          </div>}
        </section>
        <div className="form-actions">
          <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" onClick={submit} disabled={busy || found.length === 0}>{busy ? 'Importing…' : found.length ? `Import ${found.length} challenge${found.length === 1 ? '' : 's'}` : 'Import challenges'}</button>
        </div>
      </div>
    </Modal>
  );
}
