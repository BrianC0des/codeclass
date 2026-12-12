import { useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useConfirm, Alert, Icon, Loading, fmtDate, useLoad } from '../../components.jsx';
import CodeEditor, { clearDraft } from '../../components/CodeEditor.jsx';
import ConsoleTerminal from '../../components/ConsoleTerminal.jsx';
import { list, STANDARD_RUBRIC_FALLBACK } from './shared.jsx';


const STARTERS = {
  'C++': '#include <iostream>\nusing namespace std;\n\nint main() {\n    // write your solution here\n    return 0;\n}\n',
  Python: '# write your solution here\n',
  Java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // write your solution here\n    }\n}\n',
};


const FILES = { 'C++': 'main.cpp', Python: 'main.py', Java: 'Main.java' };

const LANG_NOTE = {
  'C++': 'Compiled with g++ (C++17)',
  Python: 'Interpreted with python3',
  Java: 'Compiled with javac (class Main)',
};


// Screen 7: Challenge Editor (PHASE 3: Run Code Dry-Run + Sample vs Hidden Tests + PHASE 7: Rubric View)
export function ChallengeEditor({ challengeId, go, user, editorSettings = {} }) {
  const askConfirm = useConfirm();
  const studentId = user?.user_id;
  const { data, error, loading } = useLoad(() => api.startChallenge(challengeId), [challengeId]);
  const [code, setCode] = useState('');
  const [saveState, setSaveState] = useState('Saved');
  const [submitting, setSubmitting] = useState(false);
  const [runningDryRun, setRunningDryRun] = useState(false);
  const [dryRunResult, setDryRunResult] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [warn, setWarn] = useState('');
  const [ready, setReady] = useState(false);
  const [extra, setExtra] = useState(null);
  const [fullLoaded, setFullLoaded] = useState(false);
  const timer = useRef(null);

  // Fill in anything the start response lacks (test cases / starter code) from the full challenge record.
  const base = data?.challenge || {};
  const challenge = { ...(extra || {}), ...base, test_cases: base.test_cases || extra?.test_cases, starter_code: base.starter_code ?? extra?.starter_code };
  const submissionId = data?.submission?.submission_id;
  const language = challenge.language || 'C++';
  const testCases = challenge.test_cases || [];
  const rubricList = challenge.rubrics || STANDARD_RUBRIC_FALLBACK;

  useEffect(() => {
    if (!data) return;
    if (base.test_cases && base.starter_code !== undefined) { setFullLoaded(true); return; }
    let alive = true;
    const fetchFull = api.getChallenge || api.challenge;
    fetchFull(base.challenge_id || base.id || challengeId)
      .then((res) => {
        if (!alive) return;
        const fullChallenge = res?.challenge || res;
        setExtra({
          ...fullChallenge,
          test_cases: fullChallenge?.test_cases ?? res?.test_cases,
        });
      })
      .catch(() => {})
      .finally(() => { if (alive) setFullLoaded(true); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, challengeId]);

  useEffect(() => {
    if (!data || !fullLoaded || ready) return;
    // A missing submission never blocks the student: fall back to the starter code and let them work.
    const initial = data?.submission?.code || challenge.starter_code || STARTERS[language] || '';
    setCode(initial);
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, fullLoaded, ready, language]);

  const scheduleSave = (nextCode) => {
    setSaveState('Saving…');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      if (!submissionId) return;
      try {
        await api.saveDraft(submissionId, nextCode);
        setSaveState('Saved');
      } catch {
        setSaveState('Save failed');
      }
    }, 1000);
  };

  const onEdit = (next) => {
    setCode(next);
    scheduleSave(next);
  };

  const onViolation = (kind) => {
    setWarn(`Action flagged: ${kind}. Offline academic integrity logs this event.`);
    setTimeout(() => setWarn(''), 4000);
  };

  // ConsoleTerminal run handler: accepts custom stdin from the terminal
  const handleTerminalRun = async (stdinText) => {
    setRunningDryRun(true);
    setDryRunResult(null);
    try {
      const res = await api.runChallengeCode(challengeId, {
        code,
        custom_input: stdinText || undefined,
      });
      setDryRunResult(res);
    } catch (err) {
      setDryRunResult({ success: false, compile_error: err.message, results: [] });
    } finally {
      setRunningDryRun(false);
    }
  };

  const submit = async () => {
    const ok = await askConfirm({
      title: 'Submit final solution?',
      message: 'This will execute your code against all test cases and record your score.',
      confirmLabel: 'Submit solution',
    });
    if (!ok) return;
    setSubmitError('');
    if (!submissionId) {
      setSubmitError('Your attempt has not been recorded yet, so it cannot be submitted. Reopen the challenge from your class and try again.');
      return;
    }
    setSubmitting(true);
    clearTimeout(timer.current);
    try {
      await api.submit(submissionId, code);
      clearDraft(challengeId, studentId);
      go('result', { submissionId });
    } catch (err) {
      setSubmitError(err.message);
      setSubmitting(false);
    }
  };

  if (loading) return <Loading />;
  if (error) return <Alert>{error}</Alert>;

  return (
    <div className="challenge-page">
      <div className="challenge-top">
        <div>
          <button className="back-link" onClick={() => (challenge.room_id ? go('student-room', { roomId: challenge.room_id }) : go('todo'))}>
            <Icon name="arrow" size={13} /> Back to room
          </button>
          <h1>{challenge.title}</h1>
        </div>
        <div className="ide-status">
          <span className="autosave"><Icon name="check" size={14} /> {saveState}</span>
          <span className="anti-cheat-count"><Icon name="shield" size={14} /> Offline Guard Active</span>
          <div className="deadline"><Icon name="clock" size={16} /> Due {fmtDate(challenge.deadline)}</div>
        </div>
      </div>

      <Alert>{submitError}</Alert>
      {!submissionId && (
        <Alert kind="info">Draft auto-save is off for this attempt. You can still write and run your code.</Alert>
      )}

      <div className="editor-layout">
        <section className="problem-panel">
          <div className="problem-scroll">
            <p className="eyebrow">{language} Practical Task</p>
            <h2>Problem Description</h2>
            <p className="prose" style={{ whiteSpace: 'pre-wrap' }}>{challenge.description}</p>

            {language === 'Java' && (
              <div style={{ marginTop: 14 }}>
                <Alert kind="info">Your Java class must be declared as <code>public class Main</code>.</Alert>
              </div>
            )}

            {/* PHASE 3: Sample vs Hidden Test Cases */}
            <div style={{ marginTop: 20 }}>
              <h3 style={{ fontSize: 13, marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
                <Icon name="code" size={15} /> Test Cases Overview
              </h3>

              {testCases.length === 0 ? (
                <p style={{ fontSize: 12, color: 'var(--muted)' }}>Standard tests will execute upon submission.</p>
              ) : (
                testCases.map((t, i) => {
                  const isHidden = t.is_hidden || t.hidden;
                  return isHidden ? (
                    <div className="tc-box sealed-tc" key={i}>
                      <div className="sealed-tc-head">
                        <Icon name="lock" size={14} />
                        <strong>Test Case {i + 1} · Sealed Grading Test</strong>
                      </div>
                      <small style={{ color: 'var(--muted)', display: 'block', marginTop: 4 }}>
                        Hidden from editor to prevent hardcoding. Evaluated during final submission.
                      </small>
                    </div>
                  ) : (
                    <div className="tc-box" key={i}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 12, color: 'var(--ink)' }}>Sample Test Case {i + 1}</span>
                        <span className="badge green" style={{ fontSize: 10 }}>Visible Sample</span>
                      </div>
                      <div className="hint" style={{ fontWeight: 600 }}>Standard Input</div>
                      <pre className="code" style={{ maxHeight: 90, margin: '4px 0 8px' }}>{t.input}</pre>
                      <div className="hint" style={{ fontWeight: 600 }}>Expected Output</div>
                      <pre className="code" style={{ maxHeight: 90, margin: '4px 0 0' }}>{t.expected_output}</pre>
                    </div>
                  );
                })
              )}
            </div>

            {/* PHASE 7: Student Rubric View */}
            <div className="student-rubric-card" style={{ marginTop: 24, background: 'transparent', border: 0, borderRadius: 0, padding: 0 }}>
              <div className="section-head" style={{ padding: 0, border: 0, marginBottom: 10 }}>
                <div>
                  <h3 style={{ fontSize: 13, margin: 0 }}>Grading Rubric (100 Points)</h3>
                  <small style={{ color: 'var(--muted)' }}>How your work will be scored</small>
                </div>
              </div>
              <div className="student-rubric-list">
                {rubricList.map((r, i) => (
                  <div className="student-rubric-item" key={i}>
                    <div className="student-rubric-head">
                      <strong>{r.criterion}</strong>
                      <span className="rubric-max-pill">{r.max_points} pts</span>
                    </div>
                    {r.description && <p className="student-rubric-desc">{r.description}</p>}
                    <span className={`rubric-eval-tag ${r.is_auto ? 'auto' : 'faculty'}`}>
                      {r.is_auto ? 'Automated Unit Tests' : 'Faculty Manual Review'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="code-panel">
          <div className="code-toolbar">
            <div className="language">
              <span className="cpp-icon">{language}</span>
              <span>{FILES[language]}</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span>{LANG_NOTE[language]}</span>
            </div>
          </div>

          <div className="code-editor-flex">
            {ready && (
              <CodeEditor
                language={language}
                initialValue={code}
                challengeId={challengeId}
                studentId={studentId}
                submissionId={submissionId}
                onChange={onEdit}
                onViolation={onViolation}
                fontSize={editorSettings.editorFontSize ?? 14}
                tabSize={editorSettings.tabSize ?? 4}
                autoSaveDraft={editorSettings.autoSaveDraft ?? true}
              />
            )}
          </div>

          {warn && (
            <div style={{ padding: '6px 16px', background: 'var(--danger-soft)', color: 'var(--danger)', fontSize: 11 }}>
              {warn}
            </div>
          )}

          <div className="submit-bar">
            <p><Icon name="shield" size={16} /> Copy/paste restricted. Tab switches logged for offline integrity.</p>
            <div className="editor-actions">
              <button className="btn btn-primary" onClick={submit} disabled={submitting || runningDryRun}>
                {submitting ? 'Submitting…' : 'Submit Final Solution'}
              </button>
            </div>
          </div>

          {/* ConsoleTerminal: tabbed interactive terminal + sample test results */}
          <ConsoleTerminal
            running={runningDryRun}
            result={dryRunResult}
            onRun={handleTerminalRun}
            language={language}
          />
        </section>
      </div>
    </div>
  );
}
