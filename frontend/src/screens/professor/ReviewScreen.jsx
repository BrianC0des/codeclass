import { useEffect, useState } from 'react';
import { api } from '../../api.js';
import { Alert, Badge, Field, Loading, PageHead, StatusBadge, fmtDate, leaveGuard, useLoad } from '../../components.jsx';
import { list } from '../../components/Classes.jsx';
import CodeEditor from '../../components/CodeEditor.jsx';
import { ResultBlocks, verdictOf } from '../../components/Cases.jsx';

const EVENTS = [
  ['paste_attempt', 'paste attempt'], ['copy_attempt', 'copy attempt'], ['cut_attempt', 'cut attempt'],
  ['tab_switch', 'tab switch'], ['window_blur', 'time the window lost focus', 'times the window lost focus'], ['right_click', 'right-click'],
];

export function ReviewScreen({ submissionId, go, editorSettings }) {
  const { data, error, loading, reload } = useLoad(() => api.submission(submissionId), [submissionId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  return <Review key={submissionId} data={data} go={go} reload={reload} fontSize={editorSettings.editorFontSize} />;
}

function Review({ data, go, reload, fontSize }) {
  const { submission: s, rubrics, test_results: results, activity, review } = data;
  const { data: waiting, reload: reloadQueue } = useLoad(() => api.submissions({ status: 'graded' }));
  const [scores, setScores] = useState(() => ({ ...s.rubric_scores }));
  const [feedback, setFeedback] = useState(review?.feedback || '');
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [outputs, setOutputs] = useState(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    leaveGuard.message = dirty ? 'The scores and feedback on this page are not saved.' : '';
    return () => { leaveGuard.message = ''; };
  }, [dirty]);

  const queue = list(waiting, 'submissions').filter((x) => Number(x.submission_id) !== Number(s.submission_id));
  const next = queue.find((x) => x.challenge_title === s.challenge_title) || queue[0];
  const missing = rubrics.filter((c) => scores[c.id] === undefined || scores[c.id] === '');
  const total = rubrics.reduce((sum, c) => sum + (Number(scores[c.id]) || 0), 0);
  const passed = results.filter((r) => r.passed).length;
  const set = (c, value) => {
    const points = value === '' ? '' : Math.max(0, Math.min(c.max_points, Math.round(Number(value))));
    setScores({ ...scores, [c.id]: points });
    setDirty(true);
    setNotice(null);
  };

  const save = async (e) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await api.review(s.submission_id, scores, feedback.trim());
      setDirty(false);
      setNotice(['success', 'Grade saved. The student can see it now.']);
      reload();
      reloadQueue();
    } catch (err) {
      setNotice(['error', err.message]);
    } finally {
      setBusy(false);
    }
  };

  // Stored results only say passed or failed; running again shows what the program printed.
  const rerun = async () => {
    setRunning(true);
    try {
      const res = await api.runReference(s.language, s.code, results.map((r) => ({ input: r.input, expected_output: r.expected_output })));
      if (res.status === 'ok') setOutputs(res.results);
      else setNotice(['error', res.message]);
    } catch (err) {
      setNotice(['error', err.message]);
    } finally {
      setRunning(false);
    }
  };

  const events = EVENTS.map(([type, one, many]) => {
    const n = activity.filter((a) => a.event_type === type).reduce((sum, a) => sum + Number(a.event_count), 0);
    return n > 0 && `${n} ${n === 1 ? one : many || `${one}s`}`;
  }).filter(Boolean);

  return (
    <>
      <button className="back-link" onClick={() => go('submissions')}>Submissions</button>
      <PageHead
        title={s.student_name}
        subtitle={[s.challenge_title, s.room_name, `Submitted ${fmtDate(s.submitted_at)}`].join(' · ')}
      >
        {s.is_late && <Badge tone="red">Late</Badge>}
        <StatusBadge status={s.status} />
        {next && <button className="btn btn-secondary" onClick={() => go('review', { submissionId: next.submission_id })}>Next: {next.student_name}</button>}
      </PageHead>

      <div className="review">
        <div className="stack">
          <section className="panel" style={{ overflow: 'hidden' }}>
            <div className="section-head"><h2>Program</h2><span className="muted">{s.language}</span></div>
            <div className="code-frame"><CodeEditor language={s.language} initialValue={s.code} readOnly fontSize={fontSize} label="Student program" /></div>
          </section>
          {s.compile_error && (
            <section className="panel">
              <div className="section-head"><h2>Compiler message</h2></div>
              <div className="panel-body"><pre className="io">{s.compile_error}</pre></div>
            </section>
          )}
          <section className="panel">
            <div className="section-head">
              <h2>Test cases</h2>
              <div className="row">
                <span className="num">{passed} of {results.length} passed</span>
                {results.length > 0 && !s.compile_error && <button className="btn btn-secondary sm" onClick={rerun} disabled={running}>{running ? 'Running…' : 'Show program output'}</button>}
              </div>
            </div>
            {results.map((r, i) => (
              <details className="case" key={r.test_case_id} open={outputs && !r.passed ? true : undefined}>
                <summary>
                  <span className="grow">Case {i + 1}{r.is_hidden ? ' (hidden from students)' : ''}</span>
                  <Badge tone={r.passed ? 'green' : 'red'}>{outputs?.[i] && !r.passed ? verdictOf(outputs[i])[0] : r.passed ? 'Passed' : 'Failed'}</Badge>
                </summary>
                <div>
                  <p className="io-label">Input</p><pre className="io">{r.input}</pre>
                  <p className="io-label">Expected output</p><pre className="io">{r.expected_output}</pre>
                  {outputs?.[i] && <ResultBlocks result={outputs[i]} />}
                </div>
              </details>
            ))}
          </section>
          <p className="muted">
            {events.length ? `While working: ${events.join(', ')}. These are signs to ask about, not proof of copying.` : 'No copy, paste or tab-switch activity was recorded.'}
          </p>
        </div>

        <form className="panel review-side" onSubmit={save}>
          <div className="section-head">
            <div className="score-total"><strong>{total}</strong><span className="muted">/ 100</span></div>
            {missing.length > 0 && <span className="muted">{missing.length} left to score</span>}
          </div>
          <div className="panel-body" style={{ paddingTop: 0 }}>
            <ul className="rubric">
              {rubrics.map((c) => (
                <li key={c.id}>
                  <div className="rubric-head">
                    <strong>{c.criterion}</strong>
                    <span className="pts">
                      <input className="score-input" type="number" min={0} max={c.max_points} aria-label={`Points for ${c.criterion}`} value={scores[c.id] ?? ''} onChange={(e) => set(c, e.target.value)} /> / {c.max_points}
                    </span>
                  </div>
                  {c.description && <p>{c.description}</p>}
                  {c.is_auto && <p>Filled in from the tests: {passed} of {results.length} passed.</p>}
                  {c.levels.length > 0 && (
                    <div className="levels">
                      {c.levels.map((l) => (
                        <button key={l.label} type="button" aria-pressed={scores[c.id] === l.points} onClick={() => set(c, l.points)}><b>{l.points}</b>{l.label}</button>
                      ))}
                    </div>
                  )}
                </li>
              ))}
            </ul>
            <Field label="Feedback" optional>
              <textarea rows={4} value={feedback} onChange={(e) => { setFeedback(e.target.value); setDirty(true); }} />
            </Field>
            {notice && <Alert kind={notice[0]}>{notice[1]}</Alert>}
            <button className="btn btn-primary full" disabled={busy || missing.length > 0}>{busy ? 'Saving…' : s.status === 'reviewed' ? 'Update grade' : 'Save grade'}</button>
            {missing.length > 0 && <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>Still to score: {missing.map((c) => c.criterion).join(', ')}.</p>}
          </div>
        </form>
      </div>
    </>
  );
}
