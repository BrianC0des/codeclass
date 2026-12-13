import { api } from '../../api.js';
import { Alert, Badge, Loading, PageHead, fmtDate, useLoad } from '../../components.jsx';
import CodeEditor from '../../components/CodeEditor.jsx';
import { RubricView } from '../../components/Rubric.jsx';

export function ResultView({ submissionId, go, editorSettings }) {
  const { data, error, loading } = useLoad(() => api.submission(submissionId), [submissionId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const { submission: s, rubrics, test_results: results, review } = data;
  const reviewed = s.status === 'reviewed';
  const passed = results.filter((r) => r.passed).length;
  let sample = 0;

  return (
    <>
      <button className="back-link" onClick={() => go('student-room', { roomId: s.room_id })}>{s.room_name}</button>
      <PageHead title={s.challenge_title} subtitle={`Submitted ${fmtDate(s.submitted_at)}`}>
        {s.is_late && <Badge tone="red">Late</Badge>}
        <Badge tone={reviewed ? 'green' : 'amber'}>{reviewed ? 'Graded' : 'Waiting for review'}</Badge>
      </PageHead>

      <div className="review">
        <div className="stack">
          {s.compile_error && (
            <section className="panel">
              <div className="section-head"><h2>Your program did not compile</h2></div>
              <div className="panel-body"><pre className="io">{s.compile_error}</pre></div>
            </section>
          )}
          {review?.feedback && (
            <section className="panel">
              <div className="section-head"><h2>Feedback from your professor</h2></div>
              <div className="panel-body prose">{review.feedback}</div>
            </section>
          )}
          <section className="panel">
            <div className="section-head"><h2>Test cases</h2><span className="num">{passed} of {results.length} passed</span></div>
            {results.map((r) => {
              const name = r.is_hidden ? r.label.replace('Hidden Test Case #', 'Hidden case ') : `Sample ${(sample += 1)}`;
              const badge = <Badge tone={r.passed ? 'green' : 'red'}>{r.passed ? 'Passed' : 'Failed'}</Badge>;
              return r.is_hidden
                ? <div className="list-row" key={r.test_case_id}><span className="grow">{name}</span>{badge}</div>
                : (
                  <details className="case" key={r.test_case_id}>
                    <summary><span className="grow">{name}</span><span className="text-link">Show case</span>{badge}</summary>
                    <div>
                      <p className="io-label">Input</p><pre className="io">{r.input}</pre>
                      <p className="io-label">Expected output</p><pre className="io">{r.expected_output}</pre>
                    </div>
                  </details>
                );
            })}
          </section>
          <section className="panel" style={{ overflow: 'hidden' }}>
            <div className="section-head"><h2>What you submitted</h2><span className="muted">{s.language}</span></div>
            <div className="code-frame"><CodeEditor language={s.language} initialValue={s.code} readOnly fontSize={editorSettings.editorFontSize} label="Submitted program" /></div>
          </section>
        </div>

        <aside className="panel review-side">
          <div className="section-head">
            <div className="score-total"><strong>{s.final_score}</strong><span className="muted">/ {reviewed ? 100 : 100 - s.pending_points} points{reviewed ? '' : ' so far'}</span></div>
          </div>
          <div className="panel-body" style={{ paddingTop: 4 }}>
            <div className="score-breakdown"><div><span>Automated score</span><strong>{s.auto_score ?? 0}</strong></div><div><span>Manual score</span><strong>{s.manual_score ?? 0}</strong></div><div><span>Final score</span><strong>{s.final_score ?? 0}</strong></div></div>
            {s.pending_points > 0 && !reviewed && <p className="muted" style={{ paddingTop: 12 }}>Your professor still has to score the other {s.pending_points} points.</p>}
            <RubricView rubric={rubrics} scores={s.rubric_scores} />
          </div>
        </aside>
      </div>
    </>
  );
}
