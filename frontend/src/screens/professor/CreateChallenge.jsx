import { useState } from 'react';
import { api } from '../../api.js';
import { Alert, Field, Icon, Modal, PageHead, toMysqlDate, LANGUAGES } from '../../components.jsx';
import { DeadlinePicker } from '../../components/DeadlinePicker.jsx';
import { list, STANDARD_RUBRIC_PRESET } from './shared.jsx';


// ---------------------------------------------------------------------------
// AI test-case helper: build a prompt to paste into any AI, then import its JSON reply
// ---------------------------------------------------------------------------
function buildTestCasePrompt({ title, description, language, samples, hidden }) {
  return [
    'You are helping a professor write test cases for an auto-graded programming exercise.',
    'Student programs read from standard input and print to standard output. They are graded by comparing stdout to the expected output exactly (trailing whitespace is ignored).',
    '',
    `PROBLEM TITLE: ${title.trim() || '(untitled)'}`,
    `LANGUAGE: ${language}`,
    'PROBLEM STATEMENT:',
    description.trim(),
    '',
    'TASK:',
    `1. Write ${samples} sample test case(s): simple, and they illustrate the problem statement.`,
    `2. Write ${hidden} hidden test case(s) for grading: typical input, smallest/boundary input, single element or empty-like input, duplicates, negative or zero values (if allowed), a tricky case that catches common mistakes, and one larger case that is still easy to verify by hand.`,
    '3. Follow the input format exactly as the problem statement describes it. Do not invent a different format.',
    '4. Work out every expected output carefully, step by step. Keep inputs small enough to verify by hand. Never guess an output.',
    `5. Also write a correct reference solution in ${language} that reads stdin and prints stdout, and make sure it produces each expected_output.`,
    '',
    'OUTPUT FORMAT: reply with ONE JSON object inside a single ```json code block and nothing else. Use \\n for line breaks inside strings. No trailing spaces. Schema:',
    '```json',
    '{',
    '  "test_cases": [',
    '    { "input": "3\\n1 2 3", "expected_output": "6", "is_hidden": false, "note": "why this case exists" }',
    '  ],',
    '  "reference_solution": "full source code as a string"',
    '}',
    '```',
  ].join('\n');
}


function parseAiTestCases(raw) {
  let text = String(raw || '').trim();
  if (!text) throw new Error('Paste the AI response first.');
  const fence = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/```\s*([\s\S]*?)```/);
  if (fence) text = fence[1].trim();
  const start = text.search(/[[{]/);
  if (start > 0) text = text.slice(start);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (end >= 0) text = text.slice(0, end + 1);

  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    throw new Error(`That is not valid JSON (${e.message}). Ask the AI to reply with only the JSON block.`);
  }
  const arr = Array.isArray(data) ? data : (data.test_cases || data.testCases || data.tests);
  if (!Array.isArray(arr) || arr.length === 0) throw new Error('No "test_cases" array was found in the JSON.');

  const asText = (v) => (typeof v === 'string' ? v : (typeof v === 'number' || typeof v === 'boolean') ? String(v) : null);
  const clean = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\s+$/, '');
  const cases = [];
  const warnings = [];
  const seen = new Set();
  arr.slice(0, 40).forEach((c, i) => {
    const input = asText(c?.input);
    const output = asText(c?.expected_output ?? c?.output);
    if (input === null || output === null) { warnings.push(`Case ${i + 1} skipped: input and expected_output must be text.`); return; }
    const inp = clean(input);
    const out = clean(output);
    if (!inp || !out) { warnings.push(`Case ${i + 1} skipped: input or expected_output is empty.`); return; }
    if (seen.has(inp)) { warnings.push(`Case ${i + 1} skipped: same input as an earlier case.`); return; }
    seen.add(inp);
    const hid = c.is_hidden ?? c.hidden;
    cases.push({ input: inp, output: out, is_hidden: hid === true || hid === 1 || hid === 'true', note: typeof c.note === 'string' ? c.note : '' });
  });
  if (arr.length > 40) warnings.push('Only the first 40 cases were read.');
  if (cases.length === 0) throw new Error('None of the cases were usable. ' + warnings.join(' '));
  if (!cases.some((c) => c.is_hidden)) warnings.push('No hidden cases were included. Hidden cases are what prevent hardcoded answers.');
  if (!cases.some((c) => !c.is_hidden)) warnings.push('No sample cases were included, so students will have nothing to dry-run against.');

  return { cases, warnings, reference: typeof data.reference_solution === 'string' ? data.reference_solution : '' };
}


async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  }
}


function AiTestCasesModal({ title, description, language, onClose, onApply }) {
  const [step, setStep] = useState('prompt');
  const [samples, setSamples] = useState(2);
  const [hidden, setHidden] = useState(6);
  const [copied, setCopied] = useState('');
  const [pasted, setPasted] = useState('');
  const [error, setError] = useState('');
  const [parsed, setParsed] = useState(null);
  const [mode, setMode] = useState('replace');

  const hasProblem = description.trim().length > 0;
  const prompt = hasProblem ? buildTestCasePrompt({ title, description, language, samples, hidden }) : '';

  const copy = async (what, text) => {
    if (await copyText(text)) {
      setCopied(what);
      window.setTimeout(() => setCopied(''), 2000);
    }
  };

  const check = () => {
    setError('');
    setParsed(null);
    try {
      setParsed(parseAiTestCases(pasted));
    } catch (e) {
      setError(e.message);
    }
  };

  const num = (set) => (e) => set(Math.max(0, Math.min(20, Number(e.target.value) || 0)));

  return (
    <Modal title="Generate test cases with AI" subtitle="Copy the prompt into any AI, then paste its JSON reply back here." onClose={onClose} wide>
      <div className="tabs" style={{ marginBottom: 14 }}>
        <button type="button" className={step === 'prompt' ? 'active' : ''} onClick={() => setStep('prompt')}>1. Copy prompt</button>
        <button type="button" className={step === 'paste' ? 'active' : ''} onClick={() => setStep('paste')}>2. Paste AI reply</button>
      </div>

      {step === 'prompt' && (
        <>
          {!hasProblem ? (
            <Alert kind="info">Write the problem statement first. The prompt is built from your title, instructions and language.</Alert>
          ) : (
            <>
              <div style={{ display: 'flex', gap: 14, marginBottom: 10, alignItems: 'end', flexWrap: 'wrap' }}>
                <Field label="Sample cases"><input type="number" min={0} max={20} value={samples} onChange={num(setSamples)} style={{ width: 90 }} /></Field>
                <Field label="Hidden cases"><input type="number" min={0} max={20} value={hidden} onChange={num(setHidden)} style={{ width: 90 }} /></Field>
              </div>
              <textarea readOnly rows={14} value={prompt} onFocus={(e) => e.target.select()} style={{ width: '100%', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }} />
              <div className="form-actions">
                <button type="button" className="btn btn-ghost" onClick={onClose}>Close</button>
                <button type="button" className="btn btn-secondary" onClick={() => copy('prompt', prompt)}>
                  <Icon name="file" size={14} /> {copied === 'prompt' ? 'Copied!' : 'Copy prompt'}
                </button>
                <button type="button" className="btn btn-primary" onClick={() => setStep('paste')}>Next: paste reply</button>
              </div>
            </>
          )}
        </>
      )}

      {step === 'paste' && (
        <>
          <textarea
            rows={10}
            value={pasted}
            onChange={(e) => { setPasted(e.target.value); setParsed(null); setError(''); }}
            placeholder={'Paste the AI reply here (the JSON block is enough)...'}
            style={{ width: '100%', fontFamily: 'ui-monospace, Menlo, monospace', fontSize: 12 }}
          />
          <Alert>{error}</Alert>

          {parsed && (
            <div style={{ marginTop: 12 }}>
              {parsed.warnings.length > 0 && <Alert kind="info">{parsed.warnings.join(' ')}</Alert>}
              <p style={{ fontSize: 13, margin: '8px 0' }}>
                <b>{parsed.cases.length}</b> usable case(s) found: {parsed.cases.filter((c) => !c.is_hidden).length} sample, {parsed.cases.filter((c) => c.is_hidden).length} hidden.
              </p>
              <div style={{ maxHeight: 220, overflow: 'auto', border: '1px solid var(--line)', borderRadius: 8 }}>
                <table>
                  <thead><tr><th>#</th><th>Type</th><th>Input</th><th>Expected output</th></tr></thead>
                  <tbody>
                    {parsed.cases.map((c, i) => (
                      <tr key={i}>
                        <td>{i + 1}</td>
                        <td>{c.is_hidden ? 'Hidden' : 'Sample'}</td>
                        <td><pre style={{ margin: 0, fontSize: 12 }}>{c.input}</pre></td>
                        <td><pre style={{ margin: 0, fontSize: 12 }}>{c.output}</pre></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Alert kind="info">AI can get expected outputs wrong. Spot-check a few, ideally by running the reference solution below on the inputs, before you post.</Alert>
              {parsed.reference && (
                <button type="button" className="btn btn-secondary" style={{ marginBottom: 8 }} onClick={() => copy('ref', parsed.reference)}>
                  <Icon name="code" size={14} /> {copied === 'ref' ? 'Copied!' : 'Copy reference solution'}
                </button>
              )}
              <div style={{ display: 'flex', gap: 14, fontSize: 13, margin: '6px 0' }}>
                <label><input type="radio" checked={mode === 'replace'} onChange={() => setMode('replace')} /> Replace existing test cases</label>
                <label><input type="radio" checked={mode === 'append'} onChange={() => setMode('append')} /> Add to existing</label>
              </div>
            </div>
          )}

          <div className="form-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>Cancel</button>
            {!parsed ? (
              <button type="button" className="btn btn-primary" onClick={check} disabled={!pasted.trim()}>Check reply</button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => onApply(parsed.cases, mode)}>
                Use {parsed.cases.length} test case{parsed.cases.length !== 1 ? 's' : ''}
              </button>
            )}
          </div>
        </>
      )}
    </Modal>
  );
}


// Screen 12: Create Challenge (PHASE 3: Sample vs Hidden Tests + PHASE 7: 100-Point Rubric Builder)
export function CreateChallenge({ roomId, roomName, go }) {
  const [activeTab, setActiveTab] = useState(0); // 0 = Problem Specs, 1 = Test Cases, 2 = Grading Rubric
  const [tests, setTests] = useState([
    { id: 1, input: '', output: '', is_hidden: false },
    { id: 2, input: '', output: '', is_hidden: true },
  ]);
  const [rubric, setRubric] = useState(STANDARD_RUBRIC_PRESET);
  const [useCustomRubric, setUseCustomRubric] = useState(true);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [language, setLanguage] = useState('C++');
  const [targetSection, setTargetSection] = useState('ALL');
  const [startsAt, setStartsAt] = useState('');
  const [deadline, setDeadline] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [posted, setPosted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [aiOpen, setAiOpen] = useState(false);

  const applyAiCases = (cases, mode) => {
    const stamp = Date.now();
    const fresh = cases.map((c, i) => ({ id: stamp + i, input: c.input, output: c.output, is_hidden: c.is_hidden }));
    const keep = mode === 'append' ? tests.filter((t) => t.input.trim() || t.output.trim()) : [];
    setTests([...keep, ...fresh]);
    setAiOpen(false);
  };

  const totalRubricPoints = rubric.reduce((acc, r) => acc + (Number(r.max_points) || 0), 0);
  const visibleCount = tests.filter((t) => !t.is_hidden).length;
  const hiddenCount = tests.filter((t) => t.is_hidden).length;

  const loadStandardPreset = () => setRubric(STANDARD_RUBRIC_PRESET);

  const addCriterion = () => {
    setRubric([...rubric, { id: Date.now(), criterion: 'New Criterion', description: 'Description of evaluation criteria...', max_points: 10, is_auto: false }]);
  };

  const removeCriterion = (id) => setRubric(rubric.filter((r) => r.id !== id));

  const updateCriterion = (id, field, value) => {
    setRubric(rubric.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  // Tab 0 → 1 validation
  const goToTestCases = () => {
    setSubmitted(true);
    if (!title.trim()) { setError('Please enter a challenge title.'); return; }
    if (!description.trim()) { setError('Please enter instructions / problem statement.'); return; }
    if (!deadline) { setError('Please select an assignment deadline.'); return; }
    setError('');
    setActiveTab(1);
  };

  // Tab 1 → 2 validation
  const goToRubric = () => {
    const activeTests = tests.filter((t) => t.input.trim() || t.output.trim());
    if (activeTests.length === 0) { setError('Please add at least one test case with an Expected Output.'); return; }
    const missingOutputIdx = activeTests.findIndex((t) => !t.output.trim());
    if (missingOutputIdx !== -1) { setError(`Test case #${missingOutputIdx + 1} is missing Expected Output (stdout).`); return; }
    setError('');
    setActiveTab(2);
  };

  const publish = async () => {
    setError('');
    if (!title.trim() || !description.trim() || !deadline) {
      setError('Please complete the Problem Specs tab before publishing.');
      setActiveTab(0);
      return;
    }
    const activeTests = tests.filter((t) => t.input.trim() || t.output.trim());
    if (activeTests.length === 0) {
      setError('Please add at least one test case.');
      setActiveTab(1);
      return;
    }
    if (useCustomRubric && rubric.length === 0) {
      setError('Add at least one rubric criterion.');
      setActiveTab(2);
      return;
    }
    setBusy(true);
    try {
      const rubricPayload = (useCustomRubric ? rubric : STANDARD_RUBRIC_PRESET).map((r) => ({
        criterion: r.criterion,
        description: r.description,
        max_points: Number(r.max_points) || 0,
        is_auto: r.is_auto ? 1 : 0,
      }));
      await api.createChallenge({
        room_id: roomId,
        title: title.trim(),
        description: description.trim(),
        language,
        target_section: targetSection.trim() || 'ALL',
        starts_at: startsAt ? toMysqlDate(startsAt) : null,
        deadline: toMysqlDate(deadline),
        test_cases: activeTests.map((t) => ({
          input: t.input,
          expected_output: t.output,
          is_hidden: t.is_hidden ? 1 : 0,
        })),
        rubric: rubricPayload,
        rubrics: rubricPayload,
      });
      setPosted(true);
      setTimeout(() => go('prof-room', { roomId }), 1200);
    } catch (err) {
      setError(err.message || 'Failed to post challenge');
    } finally {
      setBusy(false);
    }
  };

  const TABS = ['1. Problem Specs', '2. Test Cases', '3. Grading Rubric'];

  return (
    <>
      <button className="back-link" onClick={() => go('prof-room', { roomId })}>
        ← Back to {roomName || 'room'}
      </button>
      <PageHead
        eyebrow="New assignment"
        title="Create challenge"
        subtitle="Define the problem, sample vs hidden test cases, and multi-dimensional grading rubric."
      />

      {/* Tab bar */}
      <div className="studio-tab-bar">
        {TABS.map((label, idx) => (
          <button
            key={label}
            type="button"
            className={`studio-tab${activeTab === idx ? ' active' : ''}`}
            onClick={() => { setError(''); setActiveTab(idx); }}
          >
            {label}
            {idx === 1 && tests.length > 0 && (
              <span className="studio-tab-badge">{tests.length}</span>
            )}
            {idx === 2 && rubric.length > 0 && (
              <span className={`studio-tab-badge${totalRubricPoints === 100 ? ' valid' : ' warn'}`}>{totalRubricPoints} pts</span>
            )}
          </button>
        ))}
      </div>

      {error && <Alert>{error}</Alert>}
      {posted && (
        <div className="form-message success" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
          <span><Icon name="check" size={17} /> Challenge posted! Redirecting…</span>
          <button type="button" className="btn btn-secondary" style={{ padding: '4px 10px', fontSize: 12 }} onClick={() => go('prof-room', { roomId })}>
            View in Room →
          </button>
        </div>
      )}

      <div className="form-card studio-tab-content">
        {/* TAB 0 — Problem Specs */}
        {activeTab === 0 && (
          <section>
            <Field label="Title" error={submitted && !title.trim() ? 'Title is required' : undefined}>
              <input
                type="text"
                placeholder="e.g. Array Rotation with Two Pointers"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                autoFocus
              />
            </Field>
            <div className="field" style={{ marginTop: 14 }}>
              <span>Instructions / Problem statement</span>
              <textarea
                rows={8}
                placeholder="Describe the problem, input format, constraints, and examples..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
              {submitted && !description.trim() && <em>Description is required</em>}
            </div>
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="Allowed language">
                <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                  {LANGUAGES.map((l) => <option key={l}>{l}</option>)}
                </select>
              </Field>
              <Field label="Target Section" hint="Leave 'ALL' or enter specific section (e.g. BSCS 2A)">
                <input
                  type="text"
                  placeholder="e.g. ALL or BSCS 2A"
                  value={targetSection}
                  onChange={(e) => setTargetSection(e.target.value)}
                />
              </Field>
            </div>
            <div className="form-grid" style={{ marginTop: 14 }}>
              <Field label="Scheduled Unlock Time (Optional)" hint="Students cannot open editor until this time">
                <input
                  type="datetime-local"
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                />
              </Field>
            </div>
            <DeadlinePicker
              value={deadline}
              onChange={setDeadline}
              error={submitted && !deadline ? 'Deadline is required' : undefined}
            />
            <div className="studio-tab-nav">
              <span />
              <button type="button" className="btn btn-primary" onClick={goToTestCases}>
                Next Step: Test Cases →
              </button>
            </div>
          </section>
        )}

        {/* TAB 1 — Test Cases */}
        {activeTab === 1 && (
          <section>
            <div className="section-head" style={{ padding: '0 0 14px', border: 0 }}>
              <div>
                <h2 style={{ margin: '0 0 4px' }}>Test cases</h2>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                  <span className="status status-success" style={{ marginRight: 8 }}><Icon name="check" size={12} /> {visibleCount} Visible Sample</span>
                  <span className="status status-warning"><Icon name="lock" size={12} /> {hiddenCount} Sealed Hidden</span>
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-secondary" onClick={() => setAiOpen(true)}>
                  <Icon name="sparkles" size={14} /> Generate with AI
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => setTests([...tests, { id: Date.now(), input: '', output: '', is_hidden: false }])}>
                  <Icon name="plus" size={14} /> Add Case
                </button>
              </div>
            </div>

            <div className="test-edit-list">
              {tests.map((test, i) => (
                <div className="test-edit" key={test.id}>
                  <div className="test-edit-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <strong>Test case {i + 1}</strong>
                      <span className={`status status-${test.is_hidden ? 'warning' : 'success'}`}>
                        <Icon name={test.is_hidden ? 'lock' : 'check'} size={12} />
                        {test.is_hidden ? 'Sealed Hidden' : 'Visible Sample'}
                      </span>
                    </div>
                    <div className="test-privacy">
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={test.is_hidden}
                          onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, is_hidden: e.target.checked } : x)))}
                        />
                        <span>Hide from student</span>
                      </label>
                      {tests.length > 1 && (
                        <button type="button" onClick={() => setTests(tests.filter((x) => x.id !== test.id))}>Remove</button>
                      )}
                    </div>
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <span>Input (stdin)</span>
                      <textarea rows={3} placeholder="e.g. 5&#10;1 2 3 4 5" value={test.input} onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, input: e.target.value } : x)))} />
                    </div>
                    <div className="field">
                      <span>Expected Output (stdout)</span>
                      <textarea rows={3} placeholder="e.g. 3 4 5 1 2" value={test.output} onChange={(e) => setTests(tests.map((x) => (x.id === test.id ? { ...x, output: e.target.value } : x)))} />
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="studio-tab-nav">
              <button type="button" className="btn btn-secondary" onClick={() => setActiveTab(0)}>← Back</button>
              <button type="button" className="btn btn-primary" onClick={goToRubric}>
                Next Step: Grading Rubric →
              </button>
            </div>
          </section>
        )}

        {/* TAB 2 — Grading Rubric */}
        {activeTab === 2 && (
          <section>
            <div className="section-head" style={{ padding: '0 0 14px', border: 0 }}>
              <div>
                <h2 style={{ margin: '0 0 4px' }}>Grading Rubric</h2>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>Fully customizable: edit any criterion, add or delete, or reset to the standard preset.</p>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                <label className="rubric-auto-checkbox">
                  <input type="checkbox" checked={useCustomRubric} onChange={(e) => setUseCustomRubric(e.target.checked)} />
                  <span>Use Custom Rubric</span>
                </label>
                <span className={`rubric-total-badge${totalRubricPoints === 100 ? ' valid' : ' warning'}`}>
                  Total: <b>{totalRubricPoints} / 100 pts</b>
                </span>
                {useCustomRubric && (
                  <>
                    <button type="button" className="btn btn-secondary" onClick={loadStandardPreset}>
                      <Icon name="sparkles" size={14} /> Reset to Standard (60/20/10/10)
                    </button>
                    <button type="button" className="btn btn-secondary" onClick={addCriterion}>
                      <Icon name="plus" size={14} /> Add Criterion
                    </button>
                  </>
                )}
              </div>
            </div>

            {!useCustomRubric && (
              <p style={{ color: 'var(--muted)', fontSize: 13, margin: '0 0 8px' }}>
                The standard CS Lab rubric (60/20/10/10) will be applied. Toggle "Use Custom Rubric" to edit.
              </p>
            )}

            <div className="rubric-builder-list" style={useCustomRubric ? undefined : { display: 'none' }}>
              {rubric.map((r, idx) => (
                <div className="rubric-row-edit" key={r.id}>
                  <div className="rubric-row-head">
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1 }}>
                      <span className="rubric-index-badge">{idx + 1}</span>
                      <input type="text" className="rubric-title-input" value={r.criterion} onChange={(e) => updateCriterion(r.id, 'criterion', e.target.value)} placeholder="Criterion title" />
                    </div>
                    <div className="rubric-row-actions">
                      <label className="rubric-auto-checkbox">
                        <input type="checkbox" checked={r.is_auto} onChange={(e) => updateCriterion(r.id, 'is_auto', e.target.checked)} />
                        <span>Auto-calculated</span>
                      </label>
                      <div className="rubric-points-input-wrap">
                        <input type="number" min={0} max={100} value={r.max_points} onChange={(e) => updateCriterion(r.id, 'max_points', Number(e.target.value))} />
                        <span>pts</span>
                      </div>
                      <button type="button" className="btn-text-danger" onClick={() => removeCriterion(r.id)} aria-label="Remove criterion">
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                  </div>
                  <textarea className="rubric-desc-input" rows={2} value={r.description} onChange={(e) => updateCriterion(r.id, 'description', e.target.value)} placeholder="Evaluation guidelines for this criterion..." />
                </div>
              ))}
            </div>

            <div className="studio-tab-nav">
              <button type="button" className="btn btn-secondary" onClick={() => setActiveTab(1)}>← Back</button>
            </div>
          </section>
        )}
      </div>

      {/* Persistent Publish Action Bar */}
      <div className="studio-publish-bar">
        <div className="studio-publish-status">
          {title.trim() ? <span className="studio-pub-check"><Icon name="check" size={13} /> Title set</span> : <span className="studio-pub-todo">Title missing</span>}
          {tests.filter((t) => t.output.trim()).length > 0 ? <span className="studio-pub-check"><Icon name="check" size={13} /> {tests.length} test cases</span> : <span className="studio-pub-todo">No test cases</span>}
          <span className={totalRubricPoints === 100 ? 'studio-pub-check' : 'studio-pub-todo'}><Icon name={totalRubricPoints === 100 ? 'check' : 'warning'} size={13} /> Rubric: {totalRubricPoints} pts</span>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button type="button" className="btn btn-secondary" onClick={() => go('prof-room', { roomId })}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={busy} onClick={publish}>
            <Icon name="check" size={14} /> {busy ? 'Publishing…' : 'Publish Challenge'}
          </button>
        </div>
      </div>

      {aiOpen && (
        <AiTestCasesModal
          title={title}
          description={description}
          language={language}
          onClose={() => setAiOpen(false)}
          onApply={applyAiCases}
        />
      )}
    </>
  );
}
