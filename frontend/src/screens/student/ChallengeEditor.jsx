import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../../api.js';
import { useConfirm, Alert, Icon, Loading, fmtDate, fromNow, isPast, useLoad } from '../../components.jsx';
import CodeEditor from '../../components/CodeEditor.jsx';
import { Split, usePane } from '../../components/Split.jsx';
import { Terminal, useTerminal } from '../../components/Terminal.jsx';
import { RubricView } from '../../components/Rubric.jsx';
import { ResultBlocks, verdictOf } from '../../components/Cases.jsx';
import { parseCompilerHints } from '../../utils/compilerHints.js';

const TEMPLATES = {
  'C++': '#include <iostream>\nusing namespace std;\n\nint main() {\n    \n    return 0;\n}\n',
  Python: 'def main():\n    \n\n\nmain()\n',
  Java: 'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner in = new Scanner(System.in);\n        \n    }\n}\n',
};
const FILES = { 'C++': 'main.cpp', Python: 'main.py', Java: 'Main.java' };
const HINT_LANG = { 'C++': 'cpp', Python: 'python', Java: 'java' };
const MAX_OWN_CASES = 10;

const readJson = (key, fallback) => {
  try { return JSON.parse(window.localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
};

export function ChallengeEditor({ challengeId, go, user, editorSettings, onSettingsChange }) {
  const { data, error, loading, reload } = useLoad(() => api.challenge(challengeId), [challengeId]);
  const done = data?.submission && data.submission.status !== 'in_progress';

  useEffect(() => {
    if (done) go('result', { submissionId: data.submission.submission_id }, { replace: true });
  }, [done, data, go]);

  if (loading || done) return <div className="ws"><Loading /></div>;
  if (error) {
    return (
      <div className="ws"><div className="ws-locked"><Alert>{error}</Alert>
        <button className="btn btn-secondary" onClick={() => go('student-dashboard')}>Go to your classes</button>
      </div></div>
    );
  }
  const c = data.challenge;
  if (c.locked) {
    return (
      <div className="ws"><div className="ws-locked">
        <h1>{c.title}</h1>
        <p>Opens {fmtDate(c.starts_at)} ({fromNow(c.starts_at)}). Due {fmtDate(c.deadline)}.</p>
        <div className="row" style={{ justifyContent: 'center' }}>
          <button className="btn btn-secondary" onClick={() => go('student-room', { roomId: c.room_id })}>Back to class</button>
          <button className="btn btn-primary" onClick={reload}>Check again</button>
        </div>
      </div></div>
    );
  }
  return <Workspace key={challengeId} data={data} go={go} user={user} settings={editorSettings} onSettingsChange={onSettingsChange} />;
}

function Workspace({ data, go, user, settings, onSettingsChange }) {
  const askConfirm = useConfirm();
  const { challenge, submission, test_cases: samples, hidden_count: hiddenCount } = data;
  const challengeId = challenge.challenge_id;
  const submissionId = submission.submission_id;
  const language = challenge.language;
  const slot = `${challengeId}_${user.user_id}`;
  const draftKey = `coderoom_draft_${slot}`;
  const casesKey = `coderoom_cases_${slot}`;

  const [code, setCode] = useState(submission.code || '');
  const codeRef = useRef(code);
  const [saved, setSaved] = useState('saved'); // saved | saving | offline
  const [leftTab, setLeftTab] = useState('problem');
  const [outTab, setOutTab] = useState('terminal');
  const [left, setLeft] = usePane('coderoom.pane.left', 38);
  const [bottom, setBottom] = usePane('coderoom.pane.bottom', 40);
  const [own, setOwn] = useState(() => readJson(casesKey, []));
  const [selected, setSelected] = useState('s0');
  const [run, setRun] = useState(null); // last "Run tests" response
  const [testing, setTesting] = useState(false);
  const [toast, setToast] = useState('');
  const [problem, setProblem] = useState(''); // submit or run error
  const [submitting, setSubmitting] = useState(false);
  const [clock, setClock] = useState(0);
  const editor = useRef(null);
  const saveTimer = useRef(null);
  const toastTimer = useRef(null);
  // The lab server decides what "late" means, so count from its clock.
  const skew = useRef(new Date(data.server_time.replace(' ', 'T')).getTime() - Date.now());
  const term = useTerminal(challengeId);
  const now = Date.now() + skew.current;
  const late = isPast(challenge.deadline, now);

  useEffect(() => {
    const id = setInterval(() => setClock((n) => n + 1), 20000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    document.title = `${challenge.title} · CodeRoom`;
    return () => { document.title = 'CodeRoom'; };
  }, [challenge.title]);

  const save = useCallback(async () => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    const text = codeRef.current;
    try {
      await api.saveDraft(submissionId, text);
      // The server has it, so the local copy is no longer needed. Newer keystrokes keep theirs.
      if (codeRef.current === text) {
        setSaved('saved');
        setTimeout(() => {
          if (codeRef.current === text) try { window.localStorage.removeItem(draftKey); } catch { /* ignore */ }
        }, 400);
      }
    } catch (err) {
      setSaved('offline');
      if (err.status === 0) saveTimer.current = setTimeout(save, 5000);
    }
  }, [submissionId, draftKey]);

  const onEdit = (text) => {
    codeRef.current = text;
    setCode(text);
    setSaved('saving');
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(save, 1000);
  };
  useEffect(() => () => {
    clearTimeout(toastTimer.current);
    if (saveTimer.current) save();
  }, [save]);

  const updateOwn = (next) => {
    setOwn(next);
    try { window.localStorage.setItem(casesKey, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };

  const onViolation = (text) => {
    setToast(`${text} Your professor can see this was tried.`);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 4000);
  };

  const runProgram = () => {
    if (submitting) return;
    setProblem('');
    setOutTab('terminal');
    term.start(codeRef.current);
  };

  const runTests = async () => {
    if (testing || submitting) return;
    setProblem('');
    setOutTab('tests');
    setTesting(true);
    try {
      const res = await api.runTests(challengeId, codeRef.current, own.map(({ input, expected_output }) => ({ input, expected_output })));
      setRun({ ...res, code: codeRef.current });
      const firstBad = res.results?.findIndex((r) => !['passed', 'finished'].includes(r.status));
      if (firstBad >= 0) setSelected(firstBad < samples.length ? `s${firstBad}` : `o${firstBad - samples.length}`);
    } catch (err) {
      setRun(null);
      setProblem(err.message);
    } finally {
      setTesting(false);
    }
  };

  const submit = async () => {
    const total = run?.status === 'ok' && run.code === codeRef.current ? run.total : null;
    const checks = [
      !codeRef.current.trim() && 'Your program is empty.',
      total !== null && run.passed < total && `${total - run.passed} of ${total} test cases you ran did not pass.`,
      total === null && 'You have not run the tests on this version.',
      late && 'The deadline has passed, so this will be marked late.',
    ].filter(Boolean);
    const ok = await askConfirm({
      title: 'Submit your program?',
      message: `You can submit once, and you cannot edit it afterwards. ${checks.join(' ')}`,
      confirmLabel: 'Submit',
      cancelLabel: 'Keep working',
    });
    if (!ok) return;
    setProblem('');
    setSubmitting(true);
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    term.stop();
    try {
      await api.submit(submissionId, codeRef.current);
      try { window.localStorage.removeItem(draftKey); window.localStorage.removeItem(casesKey); } catch { /* ignore */ }
      go('result', { submissionId }, { replace: true });
    } catch (err) {
      setSubmitting(false);
      setProblem(`${err.message} Your program is still here and has not been submitted.`);
    }
  };

  // Shortcuts work wherever the focus is, before the editor sees the key.
  const keys = useRef({});
  keys.current = { runProgram, runTests };
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.shiftKey) keys.current.runTests(); else keys.current.runProgram();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const compileError = outTab === 'terminal' ? term.failure : run?.status === 'compile_error' ? run.message : null;
  const theme = settings.editorTheme === 'dark' ? 'dark' : 'light';
  const saveLabel = { saved: 'Saved', saving: 'Saving…', offline: 'Not saved yet, retrying' }[saved];

  return (
    <div className="ws" data-theme={theme}>
      <header className="ws-bar">
        <button className="icon-btn" aria-label="Back to class" title="Back to class" onClick={() => go('student-room', { roomId: challenge.room_id })}>
          <Icon name="back" size={18} />
        </button>
        <div className="grow">
          <h1>{challenge.title}</h1>
          <small>{challenge.room_name}</small>
        </div>
        <small data-clock={clock} className={late ? 'late' : ''} title={fmtDate(challenge.deadline)}>
          {late ? 'Past due, will be marked late' : `Due ${fromNow(challenge.deadline, now)}`}
        </small>
        <small role="status" className={saved === 'offline' ? 'late' : ''}>{saveLabel}</small>
        <button className="btn btn-primary" onClick={submit} disabled={submitting}>{submitting ? 'Grading…' : 'Submit'}</button>
      </header>

      <div className="ws-body" style={{ '--left': `${left}%`, '--bottom': `${bottom}%` }}>
        <section className="ws-left" aria-label="Challenge">
          <div className="ws-tabs" role="tablist">
            <button role="tab" aria-selected={leftTab === 'problem'} onClick={() => setLeftTab('problem')}>Problem</button>
            <button role="tab" aria-selected={leftTab === 'grading'} onClick={() => setLeftTab('grading')}>Grading</button>
          </div>
          <div className="ws-scroll">
            {leftTab === 'problem' ? (
              <>
                <div className="prose">{challenge.description}</div>
                {samples.map((t, i) => (
                  <div key={t.test_case_id}>
                    <h2>Sample {i + 1}</h2>
                    <p className="io-label">Input</p><pre className="io">{t.input}</pre>
                    <p className="io-label">Expected output</p><pre className="io">{t.expected_output}</pre>
                  </div>
                ))}
                <h2>Writing your program</h2>
                <p className="prose">
                  {`Write a complete program that reads from standard input and prints to standard output.${language === 'Java' ? ' Name the class Main.' : ''}`}
                  {hiddenCount > 0 && ` Your score also depends on ${hiddenCount} hidden test case${hiddenCount === 1 ? '' : 's'}.`}
                </p>
              </>
            ) : (
              <RubricView rubric={challenge.rubrics} />
            )}
          </div>
        </section>

        <Split direction="v" size={left} onSize={setLeft} label="Resize problem panel" />

        <section className="ws-right" aria-label="Your program">
          <div className="ws-tabs">
            <span className="file">{FILES[language]}</span>
            <span className="spacer" />
            <button
              className="icon-btn"
              aria-label={theme === 'dark' ? 'Use light colours' : 'Use dark colours'}
              title={theme === 'dark' ? 'Use light colours' : 'Use dark colours'}
              onClick={() => onSettingsChange({ ...settings, editorTheme: theme === 'dark' ? 'light' : 'dark' })}
            >
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
            </button>
            {term.active
              ? <button className="btn btn-secondary sm" onClick={term.stop}><Icon name="stop" size={14} /> Stop</button>
              : <button className="btn btn-secondary sm" onClick={runProgram} disabled={submitting} title="Ctrl+Enter"><Icon name="play" size={14} /> Run</button>}
            <button className="btn btn-secondary sm" onClick={runTests} disabled={testing || submitting} title="Ctrl+Shift+Enter">
              <Icon name="check" size={14} /> {testing ? 'Testing…' : 'Run tests'}
            </button>
          </div>

          <div className="ws-editor">
            <CodeEditor
              ref={editor}
              language={language}
              initialValue={submission.code || ''}
              draftKey={draftKey}
              submissionId={submissionId}
              guard
              onChange={onEdit}
              onViolation={onViolation}
              fontSize={settings.editorFontSize}
              tabSize={settings.tabSize}
              theme={theme}
            />
            {code === '' && (
              <div className="ws-empty">
                Type your program, or{' '}
                <button type="button" className="text-link" onClick={() => editor.current.setCode(TEMPLATES[language])}>start from a basic outline</button>
              </div>
            )}
            {toast && <div className="ws-toast" role="alert">{toast}</div>}
          </div>

          <Split direction="h" size={bottom} onSize={setBottom} label="Resize output panel" />

          <div className="ws-out">
            <div className="ws-tabs" role="tablist">
              <button role="tab" aria-selected={outTab === 'terminal'} onClick={() => setOutTab('terminal')}>Terminal</button>
              <button role="tab" aria-selected={outTab === 'tests'} onClick={() => setOutTab('tests')}>Test cases</button>
              <span className="spacer" />
              {outTab === 'tests' && run?.status === 'ok' && (
                <span className={`verdict ${run.passed === run.total ? 'pass' : 'fail'}`}>
                  {run.passed} of {run.total} passed{run.code !== code ? ' (before your last edit)' : ''}
                </span>
              )}
            </div>
            {problem && <div className="ws-message" role="alert">{problem}</div>}
            {outTab === 'tests' && run?.warning && <div className="ws-message">{run.warning}</div>}
            {compileError
              ? <CompileError text={compileError} language={language} onGo={(n) => editor.current.goToLine(n)} onClose={outTab === 'tests' ? () => setRun(null) : null} />
              : outTab === 'terminal'
                ? <Terminal term={term} />
                : <TestCases samples={samples} own={own} onOwn={updateOwn} selected={selected} onSelect={setSelected} results={run?.results} testing={testing} onEdited={() => setRun(null)} />}
          </div>
        </section>
      </div>
    </div>
  );
}

function CompileError({ text, language, onGo, onClose }) {
  const hints = parseCompilerHints(text, HINT_LANG[language]);
  const line = hints[0]?.line;
  return (
    <div className="compile" role="alert">
      <strong>{language === 'Python' ? 'Python could not read this program' : 'This program did not compile'}</strong>
      {hints.map((h) => <p key={h.title} className="muted" style={{ marginTop: 4 }}>{h.title}. {h.tip}</p>)}
      <div className="row" style={{ margin: '8px 0' }}>
        {line && <button className="text-link" onClick={() => onGo(line)}>Go to line {line}</button>}
        {onClose && <button className="text-link" onClick={onClose}>Back to test cases</button>}
      </div>
      <pre className="io">{text}</pre>
    </div>
  );
}

function TestCases({ samples, own, onOwn, selected, onSelect, results, testing, onEdited }) {
  const cases = [
    ...samples.map((t, i) => ({ key: `s${i}`, name: `Sample ${i + 1}`, input: t.input, expected_output: t.expected_output, result: results?.[i] })),
    ...own.map((t, i) => ({ key: `o${i}`, name: `My case ${i + 1}`, mine: i, ...t, result: results?.[samples.length + i] })),
  ];
  const current = cases.find((c) => c.key === selected) || cases[0];
  const edit = (patch) => {
    onOwn(own.map((t, i) => (i === current.mine ? { ...t, ...patch } : t)));
    if (results) onEdited();
  };
  const add = () => {
    onOwn([...own, { input: '', expected_output: '' }]);
    onSelect(`o${own.length}`);
    if (results) onEdited();
  };
  const remove = () => {
    onOwn(own.filter((_, i) => i !== current.mine));
    onSelect('s0');
    if (results) onEdited();
  };

  return (
    <div className="cases">
      <div className="case-list">
        {cases.map((c) => {
          const [word, tone] = verdictOf(c.result);
          return (
            <button key={c.key} type="button" aria-current={c.key === current?.key} onClick={() => onSelect(c.key)}>
              <span>{c.name}</span><span className={`verdict ${tone}`} style={{ flex: 'none' }}>{testing ? '…' : word}</span>
            </button>
          );
        })}
        {own.length < MAX_OWN_CASES && <button type="button" className="add" onClick={add}>Add your own case</button>}
      </div>
      <div className="case-detail">
        {!current && <p className="muted">This challenge shows no sample cases. Add your own to check your program.</p>}
        {current && (
          <>
            <div className="pair">
              <div>
                <p className="io-label">Input</p>
                {current.mine === undefined ? <pre className="io">{current.input}</pre>
                  : <textarea rows={3} aria-label="Case input" value={current.input} onChange={(e) => edit({ input: e.target.value })} autoFocus />}
              </div>
              <div>
                <p className="io-label">Expected output{current.mine !== undefined && ' (leave empty to only see what prints)'}</p>
                {current.mine === undefined ? <pre className="io">{current.expected_output}</pre>
                  : <textarea rows={3} aria-label="Case expected output" value={current.expected_output} onChange={(e) => edit({ expected_output: e.target.value })} />}
              </div>
            </div>
            {current.result && <ResultBlocks result={current.result} />}
            {!current.result && !testing && <p className="muted">Run tests checks your program against every case in this list.</p>}
            {current.mine !== undefined && <button type="button" className="text-link" style={{ marginTop: 10 }} onClick={remove}>Remove this case</button>}
          </>
        )}
      </div>
    </div>
  );
}
