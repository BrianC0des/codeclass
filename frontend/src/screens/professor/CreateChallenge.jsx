import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { Alert, Field, LANGUAGES, Loading, PageHead, fmtDate, leaveGuard, useLoad } from '../../components.jsx';
import CodeEditor from '../../components/CodeEditor.jsx';
import { ResultBlocks, verdictOf } from '../../components/Cases.jsx';
import { PRESETS, RubricEditor, rubricTotal, withIds } from '../../components/RubricEditor.jsx';

const pad = (n) => String(n).padStart(2, '0');
const toInput = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fromMysql = (value) => (value ? String(value).slice(0, 16).replace(' ', 'T') : '');
const at = (days, hour, minute = 0) => { const d = new Date(); d.setDate(d.getDate() + days); d.setHours(hour, minute, 0, 0); return toInput(d); };
const inHours = (n) => toInput(new Date(Date.now() + n * 3600000));

let uid = 0;
const newCase = (c = {}) => ({ key: (uid += 1), test_case_id: 0, input: '', expected_output: '', is_hidden: 0, ...c });

// Create a challenge in a class, or edit an existing one when `challengeId` is given.
export function CreateChallenge({ roomId, challengeId, go, editorSettings }) {
  const { data, error, loading } = useLoad(async () => {
    const existing = challengeId ? await api.challenge(challengeId) : null;
    const room = await api.room(existing ? existing.challenge.room_id : roomId);
    return { existing, room: room.room, others: room.challenges.filter((c) => Number(c.challenge_id) !== Number(challengeId)), students: room.students };
  }, [roomId, challengeId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  return <Builder {...data} go={go} settings={editorSettings} />;
}

function Builder({ existing, room, others, students, go, settings }) {
  const old = existing?.challenge;
  const [f, setF] = useState({
    title: old?.title || '',
    description: old?.description || '',
    language: old?.language || 'Python',
    starter_code: old?.starter_code || '',
    starts_at: fromMysql(old?.starts_at),
    deadline: fromMysql(old?.deadline) || at(7, 23, 59),
    target_section: old?.target_section || 'ALL',
  });
  const [useStarter, setUseStarter] = useState(!!old?.starter_code);
  const [cases, setCases] = useState(() => (existing ? existing.test_cases.map((t) => newCase(t)) : [newCase()]));
  const [rubric, setRubric] = useState(() => old?.rubrics || withIds(PRESETS['Tests and code review']));
  const [tab, setTab] = useState('problem');
  const [solution, setSolution] = useState('');
  const [results, setResults] = useState({}); // case key -> result of the solution
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [dirty, setDirty] = useState(false);
  const starter = useRef(null);

  useEffect(() => {
    if (!dirty) return undefined;
    leaveGuard.message = 'This challenge has changes that are not saved.';
    const warn = (e) => e.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => { leaveGuard.message = ''; window.removeEventListener('beforeunload', warn); };
  }, [dirty]);

  const touch = (fn) => (value) => { setDirty(true); setError(''); fn(value); };
  const changeF = touch((patch) => setF((prev) => ({ ...prev, ...patch })));
  const set = (key) => (e) => changeF({ [key]: e.target.value });
  const changeRubric = touch(setRubric);
  const changeCases = touch(setCases);
  const patchCase = (key, patch) => {
    changeCases(cases.map((c) => (c.key === key ? { ...c, ...patch } : c)));
    if ('input' in patch || 'expected_output' in patch) setResults((r) => ({ ...r, [key]: undefined }));
  };

  // Runs the reference solution. With `fill`, its output becomes the expected output of empty cases.
  const check = async (fill) => {
    setChecking(true);
    setError('');
    setNote('');
    try {
      const res = await api.runReference(f.language, solution, cases.map((c) => ({ input: c.input, expected_output: fill && !c.expected_output.trim() ? '' : c.expected_output })));
      if (res.status !== 'ok') { setResults({}); setError(res.message); return; }
      let filled = 0;
      const next = cases.map((c, i) => {
        const r = res.results[i];
        if (fill && !c.expected_output.trim() && r.status === 'finished') { filled += 1; return { ...c, expected_output: r.actual_output.replace(/\n$/, '') }; }
        return c;
      });
      if (filled) changeCases(next);
      setResults(Object.fromEntries(cases.map((c, i) => [c.key, fill && !c.expected_output.trim() && res.results[i].status === 'finished' ? { ...res.results[i], status: 'passed' } : res.results[i]])));
      const bad = res.results.filter((r) => !['passed', 'finished'].includes(r.status)).length;
      setNote(bad ? `Your solution does not match ${bad} case${bad === 1 ? '' : 's'}.` : filled ? `Filled in ${filled} expected output${filled === 1 ? '' : 's'}. Read them once to be sure.` : 'Your solution passes every case.');
    } catch (err) {
      setError(err.message);
    } finally {
      setChecking(false);
    }
  };

  const copyRubric = async (id) => {
    if (!id) return;
    try {
      if (PRESETS[id]) changeRubric(withIds(PRESETS[id]));
      else changeRubric(withIds((await api.challenge(id)).challenge.rubrics));
    } catch (err) { setError(err.message); }
  };

  const problemIn = () => {
    if (!f.title.trim()) return ['problem', 'Give the challenge a title.'];
    if (!f.description.trim()) return ['problem', 'Write what the program should do.'];
    if (!f.deadline) return ['problem', 'Choose a deadline.'];
    if (f.starts_at && f.starts_at >= f.deadline) return ['problem', 'The opening time must be before the deadline.'];
    const i = cases.findIndex((c) => !c.expected_output.trim());
    if (cases.length === 0) return ['tests', 'Add at least one test case.'];
    if (i >= 0) return ['tests', `Case ${i + 1} needs an expected output.`];
    if (rubric.some((c) => !c.criterion.trim())) return ['grading', 'Every criterion needs a name.'];
    if (rubric.some((c) => !(Number(c.max_points) > 0))) return ['grading', 'Every criterion needs at least 1 point.'];
    if (rubricTotal(rubric) !== 100) return ['grading', `Points must add up to 100. They add up to ${rubricTotal(rubric)}.`];
    return null;
  };

  const save = async () => {
    const found = problemIn();
    if (found) { setTab(found[0]); setError(found[1]); return; }
    setBusy(true);
    setError('');
    const body = {
      ...f,
      title: f.title.trim(),
      description: f.description.trim(),
      starter_code: useStarter ? f.starter_code : '',
      rubrics: rubric,
      test_cases: cases.map(({ test_case_id, input, expected_output, is_hidden }) => ({ test_case_id, input, expected_output, is_hidden })),
    };
    try {
      if (old) await api.updateChallenge(old.challenge_id, body);
      else await api.createChallenge({ ...body, room_id: room.room_id });
      leaveGuard.message = '';
      setDirty(false);
      go('prof-room', { roomId: room.room_id, tab: 'classwork' });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  const sections = [...new Set([...students.map((x) => x.section), f.target_section !== 'ALL' && f.target_section].filter(Boolean))];
  const hidden = cases.filter((c) => Number(c.is_hidden)).length;
  const noAuto = !rubric.some((c) => c.is_auto);

  return (
    <>
      <button className="back-link" onClick={() => go('prof-room', { roomId: room.room_id, tab: 'classwork' })}>{room.name}</button>
      <PageHead title={old ? 'Edit challenge' : 'New challenge'} />
      {existing?.submission_count > 0 && (
        <Alert kind="warning">
          {existing.submission_count} student{existing.submission_count === 1 ? ' has' : 's have'} already submitted. Their recorded results stay as they are; changes apply to new submissions and reviews.
        </Alert>
      )}
      <div className="builder-nav">
        <div className="tabs">
          {[['problem', 'Problem'], ['tests', 'Test cases', cases.length], ['grading', 'Grading', `${rubricTotal(rubric)} points`]].map(([key, label, extra]) => (
            <button key={key} className={tab === key ? 'active' : ''} aria-pressed={tab === key} onClick={() => setTab(key)}>{label} {extra !== undefined && <span>{extra}</span>}</button>
          ))}
        </div>
        <button className="btn btn-primary" onClick={save} disabled={busy}>{busy ? 'Saving…' : old ? 'Save changes' : 'Post challenge'}</button>
      </div>
      {error && <Alert><pre>{error}</pre></Alert>}

      {tab === 'problem' && (
        <div className="two-col">
          <div>
            <Field label="Title"><input value={f.title} onChange={set('title')} autoFocus={!old} maxLength={150} /></Field>
            <Field label="What the program should do" hint="Say what is read from input, what to print, and any limits. Visible test cases are added below this text for students.">
              <textarea rows={14} value={f.description} onChange={set('description')} />
            </Field>
            <label className="check-row">
              <input type="checkbox" checked={useStarter} onChange={(e) => { setUseStarter(e.target.checked); setDirty(true); }} />
              <span>Give students starting code<small>Leave this off to have them write the whole program.</small></span>
            </label>
            {useStarter && (
              <div className="panel code-frame short">
                <CodeEditor ref={starter} language={f.language} initialValue={f.starter_code} onChange={(v) => changeF({ starter_code: v })} tabSize={settings.tabSize} label="Starting code" />
              </div>
            )}
          </div>
          <aside className="panel"><div className="panel-body">
            <Field label="Language">
              <select value={f.language} onChange={(e) => { changeF({ language: e.target.value }); setResults({}); }}>{LANGUAGES.map((l) => <option key={l}>{l}</option>)}</select>
            </Field>
            <Field label="Deadline" hint="Later submissions are accepted and marked late.">
              <input type="datetime-local" value={f.deadline} onChange={set('deadline')} />
            </Field>
            <div className="row wrap" style={{ margin: '-4px 0 16px' }}>
              {[['In 2 hours', () => inHours(2)], ['Tomorrow, 5 PM', () => at(1, 17)], ['In a week', () => at(7, 23, 59)]].map(([label, value]) => (
                <button key={label} type="button" className="btn btn-secondary sm" onClick={() => changeF({ deadline: value() })}>{label}</button>
              ))}
            </div>
            <Field label="Opens" optional hint={f.starts_at ? `Students cannot read it before ${fmtDate(f.starts_at)}.` : 'Opens as soon as you post it.'}>
              <input type="datetime-local" value={f.starts_at} onChange={set('starts_at')} />
            </Field>
            {sections.length > 0 && (
              <Field label="For">
                <select value={f.target_section} onChange={set('target_section')}>
                  <option value="ALL">Everyone in the class</option>
                  {sections.map((x) => <option key={x} value={x}>Section {x} only</option>)}
                </select>
              </Field>
            )}
          </div></aside>
        </div>
      )}

      {tab === 'tests' && (
        <div className="stack">
          <p className="muted">
            Each case is one full run of the program. Students see the visible cases; hidden ones only count toward the score.
            {cases.length > 0 && hidden === 0 && ' Hide at least one case so a program cannot just print the known answers.'}
          </p>
          <section className="panel">
            {cases.map((c, i) => {
              const [word, tone] = verdictOf(results[c.key]);
              return (
                <div className="case-edit" key={c.key}>
                  <header>
                    <strong>Case {i + 1}</strong>
                    <label className="check-row" style={{ margin: 0 }}>
                      <input type="checkbox" checked={!!Number(c.is_hidden)} onChange={(e) => patchCase(c.key, { is_hidden: e.target.checked ? 1 : 0 })} /> Hidden from students
                    </label>
                    <span className="grow" />
                    {word && <span className={tone === 'pass' ? 'badge green' : 'badge red'}>{word}</span>}
                    <button type="button" className="text-link" disabled={cases.length === 1} onClick={() => changeCases(cases.filter((x) => x.key !== c.key))}>Remove</button>
                  </header>
                  <div className="form-grid">
                    <Field label="Input"><textarea className="mono" rows={3} value={c.input} onChange={(e) => patchCase(c.key, { input: e.target.value })} spellCheck={false} /></Field>
                    <Field label="Expected output"><textarea className="mono" rows={3} value={c.expected_output} onChange={(e) => patchCase(c.key, { expected_output: e.target.value })} spellCheck={false} /></Field>
                  </div>
                  {results[c.key] && tone === 'fail' && <div style={{ marginTop: 10 }}><ResultBlocks result={results[c.key]} /></div>}
                </div>
              );
            })}
            <div className="panel-body"><button type="button" className="btn btn-secondary sm" disabled={cases.length >= 50} onClick={() => changeCases([...cases, newCase({ is_hidden: 1 })])}>Add a case</button></div>
          </section>
          <section className="panel" style={{ overflow: 'hidden' }}>
            <div className="section-head">
              <div><h2>Check with your own solution</h2><p>Only used to test the cases. Students never see it and it is not saved.</p></div>
              <div className="row wrap">
                <button type="button" className="btn btn-secondary sm" disabled={checking || !solution.trim()} onClick={() => check(true)}>Fill empty outputs</button>
                <button type="button" className="btn btn-secondary sm" disabled={checking || !solution.trim()} onClick={() => check(false)}>{checking ? 'Running…' : 'Check all cases'}</button>
              </div>
            </div>
            {note && <p className="panel-body" role="status" style={{ padding: '10px 18px' }}>{note}</p>}
            <div className="code-frame short"><CodeEditor language={f.language} initialValue={solution} onChange={setSolution} tabSize={settings.tabSize} label="Your solution" /></div>
          </section>
        </div>
      )}

      {tab === 'grading' && (
        <div className="stack">
          <div className="row wrap" style={{ justifyContent: 'space-between' }}>
            <p className="muted" style={{ maxWidth: '62ch' }}>Students read this before they start, and you score from it after they submit.</p>
            <select aria-label="Start from another rubric" style={{ width: 'auto' }} value="" onChange={(e) => copyRubric(e.target.value)}>
              <option value="">Start from…</option>
              <optgroup label="Basic">{Object.keys(PRESETS).map((name) => <option key={name}>{name}</option>)}</optgroup>
              {others.length > 0 && <optgroup label="Another challenge in this class">{others.map((c) => <option key={c.challenge_id} value={c.challenge_id}>{c.title}</option>)}</optgroup>}
            </select>
          </div>
          {noAuto && <Alert kind="warning">No criterion is scored by tests, so passing them will not add points by itself.</Alert>}
          <RubricEditor rubric={rubric} onChange={changeRubric} />
        </div>
      )}
    </>
  );
}
