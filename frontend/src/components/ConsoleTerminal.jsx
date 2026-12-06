import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { Icon } from '../components.jsx';
import { parseCompilerHints } from '../utils/compilerHints.js';

/**
 * ConsoleTerminal
 *
 * A modern tabbed terminal embedded below the code editor.
 *
 * Tab 1 – Interactive Terminal (stdin/stdout):
 *   - Monospace stdin textarea on the left/top.
 *   - Terminal-style stdout/stderr output on the right/bottom.
 *   - Status badge: Exit 0 or non-zero / time_ms.
 *   - Run button (also triggered by Ctrl+Enter inside the stdin area).
 *
 * Tab 2 – Sample Test Cases:
 *   - Each sample case with passed/failed badge and diff when failing.
 *
 * Props:
 *   - running: bool – true while the run is in-flight.
 *   - result: null | { success, stdout, stderr, compile_error, exit_code,
 *                      time_ms, results, passed_count, total_count,
 *                      hardcode_warning }
 *   - onRun(customInput: string): called when the user clicks Run / Ctrl+Enter.
 *   - language: string
 */
export default function ConsoleTerminal({ running, result, onRun, language }) {
  const [tab, setTab] = useState('terminal');
  const [stdin, setStdin] = useState('');
  const stdinRef = useRef(null);
  const outputRef = useRef(null);

  // Auto-scroll output to bottom when result changes
  useEffect(() => {
    if (outputRef.current) {
      outputRef.current.scrollTop = outputRef.current.scrollHeight;
    }
  }, [result]);

  // Ctrl+Enter inside stdin textarea triggers run
  const handleStdinKeyDown = useCallback(
    (e) => {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        if (!running) onRun(stdin);
      }
    },
    [running, onRun, stdin],
  );

  const sampleResults = result?.results?.filter((r) => !r.is_custom) ?? [];
  const passedCount = result?.passed_count ?? 0;
  const totalCount = result?.total_count ?? sampleResults.length;

  const diagnosticText = result?.compile_error || result?.stderr || '';
  const hints = useMemo(
    () => parseCompilerHints(diagnosticText, language),
    [diagnosticText, language],
  );

  // ---- Badge helpers ----
  const exitCode = result?.exit_code;
  const timeMs = result?.time_ms;

  return (
    <div className="console-terminal">
      {/* Tab bar */}
      <div className="console-tab-bar">
        <button
          className={`console-tab-btn${tab === 'terminal' ? ' active' : ''}`}
          onClick={() => setTab('terminal')}
        >
          <Icon name="play" size={13} />
          Interactive Terminal
        </button>
        <button
          className={`console-tab-btn${tab === 'tests' ? ' active' : ''}`}
          onClick={() => setTab('tests')}
        >
          <Icon name="check" size={13} />
          Sample Tests
          {result && (
            <span className={`console-tab-badge ${passedCount === totalCount && totalCount > 0 ? 'pass' : passedCount > 0 ? 'partial' : 'fail'}`}>
              {passedCount}/{totalCount}
            </span>
          )}
        </button>

        <div className="console-tab-spacer" />

        {/* Hardcode warning pill in tab bar */}
        {result?.hardcode_warning && (
          <span className="console-hardcode-pill">
            <Icon name="warning" size={12} />
            Anti-Hardcode
          </span>
        )}
      </div>

      {/* ---- TAB 1: Interactive Terminal ---- */}
      {tab === 'terminal' && (
        <div className="console-terminal-body">
          {/* Left: stdin input */}
          <div className="console-stdin-pane">
            <div className="console-pane-label">
              <Icon name="code" size={12} />
              Stdin Input
              <span className="console-kbd">Ctrl+Enter to Run</span>
            </div>
            <textarea
              ref={stdinRef}
              className="console-stdin-textarea"
              value={stdin}
              onChange={(e) => setStdin(e.target.value)}
              onKeyDown={handleStdinKeyDown}
              placeholder={`Type stdin here…\ne.g. for C++: cin, Python: input(), Java: Scanner`}
              spellCheck={false}
            />
            <button
              className="console-run-btn"
              onClick={() => onRun(stdin)}
              disabled={running}
            >
              <Icon name="play" size={14} />
              {running ? 'Running…' : 'Run Code'}
            </button>
          </div>

          {/* Right: output */}
          <div className="console-output-pane">
            <div className="console-pane-label">
              <Icon name="code" size={12} />
              Output
              {/* Status badge */}
              {result && exitCode !== null && exitCode !== undefined && (
                <span className={`console-exit-badge ${exitCode === 0 ? 'ok' : 'err'}`}>
                  Exit {exitCode}
                  {timeMs != null ? ` · ${timeMs}ms` : ''}
                </span>
              )}
              {result && exitCode === null && result.compile_error && (
                <span className="console-exit-badge err">Compile Error</span>
              )}
            </div>
            <div className="console-output-scroll" ref={outputRef}>
              {!result && !running && (
                <span className="console-placeholder">
                  Run your code to see output here.
                </span>
              )}
              {running && (
                <span className="console-placeholder running">
                  <span className="console-spinner" /> Executing…
                </span>
              )}
              {hints.length > 0 && (
                <div className="console-hints-box" role="note" aria-label="Friendly compiler hints">
                  <div className="console-hints-head">
                    <Icon name="info" size={13} />
                    <span>Helpful Hints</span>
                  </div>
                  <ul className="console-hints-list">
                    {hints.map((h, idx) => (
                      <li key={idx}>
                        <strong>
                          {h.title}
                          {h.line ? ` (Line ${h.line})` : ''}:
                        </strong>{' '}
                        <span>{h.tip}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result?.compile_error && (
                <div className="console-compile-error">
                  <strong>Compile Error</strong>
                  <pre>{result.compile_error}</pre>
                </div>
              )}
              {result?.hardcode_warning && (
                <div className="console-hardcode-warn">
                  <Icon name="warning" size={13} />
                  {result.hardcode_warning}
                </div>
              )}
              {result && !result.compile_error && (
                <>
                  {result.stdout ? (
                    <pre className="console-stdout">{result.stdout}</pre>
                  ) : (
                    result.exit_code !== null && result.exit_code !== undefined && (
                      <span className="console-placeholder">(no stdout)</span>
                    )
                  )}
                  {result.stderr && (
                    <pre className="console-stderr">{result.stderr}</pre>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---- TAB 2: Sample Test Cases ---- */}
      {tab === 'tests' && (
        <div className="console-tests-body">
          {sampleResults.length === 0 ? (
            <div className="console-tests-empty">
              {result
                ? result.compile_error
                  ? 'Fix the compile error first, then run to see test results.'
                  : 'No sample test results yet. Click "Run Code" to run against sample tests.'
                : 'Click "Run Code (Sample Tests)" from the editor to see results here.'}
            </div>
          ) : (
            sampleResults.map((r, i) => (
              <div key={i} className={`console-test-row ${r.passed ? 'pass' : 'fail'}`}>
                <div className="console-test-header">
                  <span className={`console-test-icon ${r.passed ? 'pass' : 'fail'}`}>
                    <Icon name={r.passed ? 'check' : 'x'} size={13} />
                  </span>
                  <strong>Sample Test {r.test_index ?? i + 1}</strong>
                  <span className={`console-test-verdict ${r.passed ? 'pass' : 'fail'}`}>
                    {r.verdict ?? (r.passed ? 'Accepted' : 'Wrong Answer')}
                  </span>
                  {r.time_ms != null && (
                    <span className="console-test-ms">{r.time_ms}ms</span>
                  )}
                </div>
                {!r.passed && (
                  <div className="console-test-diff">
                    {r.input != null && r.input !== '' && (
                      <div className="console-diff-block">
                        <span className="console-diff-label">Input</span>
                        <pre>{r.input}</pre>
                      </div>
                    )}
                    <div className="console-diff-block expected">
                      <span className="console-diff-label">Expected</span>
                      <pre>{r.expected_output ?? '(empty)'}</pre>
                    </div>
                    <div className="console-diff-block actual">
                      <span className="console-diff-label">Your Output</span>
                      <pre>{r.actual_output ?? r.stderr ?? '(empty)'}</pre>
                    </div>
                    {r.stderr && r.actual_output && (
                      <div className="console-diff-block stderr">
                        <span className="console-diff-label">Stderr</span>
                        <pre>{r.stderr}</pre>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
