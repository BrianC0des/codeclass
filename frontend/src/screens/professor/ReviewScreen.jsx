import { useState } from 'react';
import { api } from '../../api.js';
import { useConfirm, Alert, Icon, Loading, PageHead, fmtDate, useLoad } from '../../components.jsx';
import { list, STANDARD_RUBRIC_PRESET } from './shared.jsx';


// Screen 14: Review Screen (PHASE 7: Full Rubric Grading with per-criterion scores & auto-sum)
export function ReviewScreen({ submissionId, go }) {
  const askConfirm = useConfirm();
  const { data, error, loading } = useLoad(() => api.submission(submissionId), [submissionId]);
  const [rubricScores, setRubricScores] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [msg, setMsg] = useState({ kind: '', text: '' });
  const [busy, setBusy] = useState(false);

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;
  const s = data.submission || data;
  const results = data.test_results || s.test_results || [];
  const activity = data.activity || s.activity || [];
  const review = data.review || s.review;

  const passedTests = results.filter((r) => r.passed).length;
  const totalTests = results.length || 1;
  const autoRatio = totalTests > 0 ? passedTests / totalTests : 0;

  // Rubric criteria from challenge or fallback standard 4-criteria
  const criteria = data.rubrics || s.rubrics || STANDARD_RUBRIC_PRESET;

  // Initialize rubric scores if not yet set
  const currentScores = rubricScores ?? (() => {
    const existing = review?.rubric_scores || s.rubric_scores || {};
    const initial = {};
    criteria.forEach((c) => {
      if (existing[c.criterion] !== undefined) {
        initial[c.criterion] = Number(existing[c.criterion]);
      } else if (c.is_auto) {
        initial[c.criterion] = Math.round(c.max_points * autoRatio);
      } else {
        initial[c.criterion] = Math.round(c.max_points * 0.8);
      }
    });
    return initial;
  })();

  const computedTotal = Object.values(currentScores).reduce((a, b) => a + (Number(b) || 0), 0);
  const feedbackVal = feedback ?? review?.feedback ?? '';

  const updateCriterionScore = (critName, val) => {
    const num = Math.max(0, Number(val) || 0);
    setRubricScores({
      ...currentScores,
      [critName]: num,
    });
  };

  const tabSwitches = activity.find((a) => a.event_type === 'tab_switch')?.event_count || 0;
  const copyAttempts = activity.find((a) => a.event_type === 'copy_attempt')?.event_count || 0;
  const cutAttempts = activity.find((a) => a.event_type === 'cut_attempt')?.event_count || 0;
  const pasteAttempts = activity.find((a) => a.event_type === 'paste_attempt')?.event_count || 0;

  const save = async () => {
    if (computedTotal < 0 || computedTotal > 100) {
      return setMsg({ kind: 'error', text: 'Total score must be between 0 and 100.' });
    }
    const ok = await askConfirm({
      title: 'Save grade?',
      message: `Save ${computedTotal}/100 and this rubric review for the submission?`,
      confirmLabel: 'Save grade',
    });
    if (!ok) return;
    setBusy(true);
    setMsg({ kind: '', text: '' });
    try {
      await api.gradeSubmission(submissionId, {
        score: computedTotal,
        feedback: feedbackVal.trim(),
        rubric_scores: currentScores,
      });
      setMsg({ kind: 'success', text: 'Grade and rubric review saved successfully.' });
    } catch (err) {
      setMsg({ kind: 'error', text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button className="back-link" onClick={() => go('submissions')}>
        ← Back to submissions
      </button>

      <PageHead
        eyebrow={`${s.challenge_title || 'Challenge'} · Submitted ${fmtDate(s.submitted_at)}`}
        title={`Review ${s.student_name || 'Student'}`}
        subtitle={`${s.room_name || 'Room'}`}
      >
        <span className={`status status-${s.status === 'reviewed' ? 'success' : 'warning'}`}>
          <span className="status-dot" />{s.status === 'reviewed' ? 'Reviewed' : 'Needs review'}
        </span>
      </PageHead>

      <div className="review-grid">
        <div className="review-main">
          <section className="card">
            <div className="section-head">
              <div>
                <h2>Student code</h2>
                <p>main.{s.language === 'Python' ? 'py' : s.language === 'Java' ? 'java' : 'cpp'} · {s.language}</p>
              </div>
              <span className="code-lines">{(s.code || '').split('\n').length} lines</span>
            </div>
            <pre className="code-review">{s.code}</pre>
          </section>

          <section className="card test-list">
            <div className="section-head">
              <div>
                <h2>Automated test results</h2>
                <p>{passedTests} of {results.length} passed</p>
              </div>
              <strong className="big-score">{s.final_score != null ? `${s.final_score}%` : `${Math.round(autoRatio * 100)}%`}</strong>
            </div>
            {results.map((r, i) => (
              <div className="test-row" key={r.test_case_id ?? i}>
                <span className={`test-icon ${r.passed ? 'pass' : 'fail'}`}>
                  <Icon name={r.passed ? 'check' : 'x'} size={15} />
                </span>
                <div style={{ flex: 1 }}>
                  <strong>Test case {i + 1}</strong>
                  {r.is_hidden && <small style={{ marginLeft: 8, color: 'var(--muted)' }}>(Sealed test)</small>}
                </div>
                <span className={`status status-${r.passed ? 'success' : 'danger'}`}>
                  <span className="status-dot" />{r.passed ? 'Passed' : 'Failed'}
                </span>
              </div>
            ))}
          </section>
        </div>

        <aside className="review-side">
          <section className="card">
            <h2>Activity &amp; Integrity report</h2>
            <p className="muted">Recorded during practical exam attempt</p>
            <div className="activity-grid">
              <div><Icon name="warning" /><strong>{tabSwitches}</strong><span>Tab switches</span></div>
              <div><Icon name="file" /><strong>{copyAttempts}</strong><span>Copy attempts</span></div>
              <div><Icon name="file" /><strong>{cutAttempts}</strong><span>Cut attempts</span></div>
              <div><Icon name="file" /><strong>{pasteAttempts}</strong><span>Paste attempts</span></div>
            </div>
            {tabSwitches > 0 && (
              <div className="integrity-note">
                <Icon name="shield" size={17} />
                <span><strong>Review recommended</strong>: {tabSwitches} tab switch(es) recorded during this attempt.</span>
              </div>
            )}
          </section>

          {/* PHASE 7: Professor Rubric Grading Panel */}
          <section className="card review-form">
            <div className="section-head" style={{ padding: '18px 20px 12px', border: 0 }}>
              <div>
                <h2>Rubric Evaluation</h2>
                <p>Enter points per criterion (Auto-sums to total)</p>
              </div>
              <div className="rubric-score-total-pill">
                <span>Total:</span>
                <strong>{computedTotal} / 100</strong>
              </div>
            </div>

            {msg.text && (
              <div style={{ margin: '0 20px 12px' }}>
                <Alert kind={msg.kind || 'info'}>{msg.text}</Alert>
              </div>
            )}

            <div className="rubric-criteria-scores" style={{ margin: '0 20px' }}>
              {criteria.map((c) => {
                const currentVal = currentScores[c.criterion] ?? 0;
                return (
                  <div className="rubric-score-item" key={c.criterion}>
                    <div className="rubric-score-header">
                      <div>
                        <strong>{c.criterion}</strong>
                        {c.is_auto && <small className="badge-auto-pill">Auto-evaluated</small>}
                      </div>
                      <div className="rubric-score-input-box">
                        <input
                          type="number"
                          min={0}
                          max={c.max_points}
                          value={currentVal}
                          onChange={(e) => updateCriterionScore(c.criterion, e.target.value)}
                        />
                        <span>/ {c.max_points} pts</span>
                      </div>
                    </div>
                    {c.description && <p className="rubric-score-desc">{c.description}</p>}
                  </div>
                );
              })}
            </div>

            <div className="field" style={{ marginTop: 16 }}>
              <span>Faculty Feedback</span>
              <textarea
                rows={4}
                value={feedbackVal}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Constructive feedback on student logic, efficiency, and code style..."
              />
            </div>

            <button className="btn btn-primary full" onClick={save} disabled={busy}>
              {busy ? 'Saving review…' : `Save Review (${computedTotal} pts)`}
            </button>
          </section>
        </aside>
      </div>
    </>
  );
}
