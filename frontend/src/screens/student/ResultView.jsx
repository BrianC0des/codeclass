import { api } from '../../api.js';
import { Alert, Badge, Empty, Icon, Loading, PageHead, StatusBadge, fmtDate, useLoad } from '../../components.jsx';
import { list, STANDARD_RUBRIC_FALLBACK } from './shared.jsx';


// Screen 8: Result View (with Circular Score Ring, Rubric Breakdown & Forensic Audit Grid)
export function ResultView({ submissionId, go }) {
  const { data, error, loading } = useLoad(() => api.submission(submissionId), [submissionId]);
  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const s = data.submission || data;
  const results = data.test_results || s.test_results || [];
  const activity = data.activity || s.activity || [];
  const review = data.review || s.review;
  const passed = results.filter((r) => r.passed).length;

  const rubricCriteria = data.rubrics || s.rubrics || STANDARD_RUBRIC_FALLBACK;
  const rubricScores = review?.rubric_scores || s.rubric_scores || null;

  const tabSwitches = activity.find((a) => a.event_type === 'tab_switch')?.event_count || 0;
  const copyAttempts = activity.find((a) => a.event_type === 'copy_attempt')?.event_count || 0;
  const pasteAttempts = activity.find((a) => a.event_type === 'paste_attempt')?.event_count || 0;
  const windowBlurs = activity.find((a) => a.event_type === 'window_blur')?.event_count || 0;

  return (
    <>
      <button className="back-link" onClick={() => go('student-dashboard')}>
        <Icon name="arrow" size={13} /> Back to dashboard
      </button>
      <PageHead eyebrow="Submission Result" title={s.challenge_title || 'Result'} subtitle={`Submitted on ${fmtDate(s.submitted_at)}`} />

      <div className="result-grid">
        <div className="result-score-stack">
          <div className="score-card">
            <div className="score-ring">
              <strong>{s.final_score != null ? `${s.final_score}%` : '—'}</strong>
              <span>Total score</span>
            </div>
            <h2>{Number(s.final_score) >= 75 ? 'Great Work!' : 'Submission Evaluated'}</h2>
            <p>
              {results.length > 0
                ? `You passed ${passed} of ${results.length} automated test cases.`
                : 'Your submission was evaluated against offline test specifications.'}
            </p>
            <button className="btn btn-secondary" onClick={() => go('editor', { challengeId: s.challenge_id })}>
              Return to editor
            </button>
          </div>

          <div className="card feedback-card">
            <div className="feedback-card-icon"><Icon name="file" /></div>
            <div>
              <h2>Professor feedback</h2>
              <p>{review?.feedback || 'Waiting for instructor manual review and feedback.'}</p>
            </div>
          </div>
        </div>

        <div className="card test-list">
          <div className="section-head">
            <div>
              <h2>Test Cases</h2>
              <p>{passed} passed, {results.length - passed} failed</p>
            </div>
            <StatusBadge status={s.status} />
          </div>

          {s.compile_error && (
            <div style={{ padding: '14px 20px', borderBottom: '1px solid var(--line)' }}>
              <Alert><strong>Compile Error:</strong><pre className="code">{s.compile_error}</pre></Alert>
            </div>
          )}

          {results.length === 0 ? (
            <Empty title="No test results recorded">Grading is in progress or no tests were configured.</Empty>
          ) : (
            results.map((t, i) => (
              <div className="test-row" key={t.test_case_id ?? i}>
                <span className={`test-icon ${t.passed ? 'pass' : 'fail'}`}>
                  <Icon name={t.passed ? 'check' : 'x'} size={15} />
                </span>
                <div style={{ flex: 1 }}>
                  <strong>Test case {i + 1}</strong>
                  {t.is_hidden && <small style={{ marginLeft: 8, color: 'var(--muted)' }}>(Sealed test)</small>}
                  <small style={{ display: 'block', color: 'var(--muted)' }}>
                    {t.passed ? 'Matches expected test output' : 'Output mismatch or execution timed out'}
                  </small>
                </div>
                <span className={`status status-${t.passed ? 'success' : 'danger'}`}>
                  <span className="status-dot" />{t.passed ? 'Passed' : 'Failed'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* PHASE 7: Detailed Student Rubric Breakdown Card */}
      <section className="card" style={{ marginTop: 20 }}>
        <div className="section-head">
          <div>
            <h2>100-Point Rubric Evaluation Breakdown</h2>
            <p>Score per assessment criterion and faculty evaluation notes</p>
          </div>
          <div className="rubric-final-score-pill">
            <span>Overall Score:</span>
            <strong>{s.final_score != null ? `${s.final_score} / 100` : 'Pending'}</strong>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Criterion</th>
                <th>Description</th>
                <th>Type</th>
                <th>Score Earned</th>
                <th>Max Points</th>
              </tr>
            </thead>
            <tbody>
              {rubricCriteria.map((c, i) => {
                const earned = rubricScores?.[c.criterion] ?? (c.is_auto ? Math.round(c.max_points * (passed / (results.length || 1))) : '—');
                return (
                  <tr key={i}>
                    <td><strong>{c.criterion}</strong></td>
                    <td style={{ color: 'var(--muted)', fontSize: 13 }}>{c.description}</td>
                    <td>
                      <Badge tone={c.is_auto ? 'blue' : 'green'}>
                        {c.is_auto ? 'Automated' : 'Faculty Review'}
                      </Badge>
                    </td>
                    <td><strong className="score">{earned} pts</strong></td>
                    <td>{c.max_points} pts</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card result-audit" style={{ marginTop: 20 }}>
        <div className="section-head">
          <div>
            <h2>Anti-cheat activity audit</h2>
            <p>Monitored events recorded during this coding session</p>
          </div>
          <span className="status status-success"><span className="status-dot" />Recorded</span>
        </div>
        <div className="audit-items">
          <div>
            <strong>{tabSwitches}</strong>
            <span>Tab switches</span>
          </div>
          <div>
            <strong>{copyAttempts}</strong>
            <span>Copy attempts</span>
          </div>
          <div>
            <strong>{pasteAttempts}</strong>
            <span>Paste attempts</span>
          </div>
          <div>
            <strong>{windowBlurs}</strong>
            <span>Window blurs</span>
          </div>
        </div>
      </section>
    </>
  );
}
