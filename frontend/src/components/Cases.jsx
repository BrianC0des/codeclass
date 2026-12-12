// Pieces shared by every place that shows a test case.

// Marks the first lines of `actual` that differ from what was expected.
export function Output({ actual, expected }) {
  if (expected == null || actual === '') return <pre className="io">{actual}</pre>;
  const want = expected.replace(/\s+$/, '').split('\n');
  return (
    <pre className="io">
      {actual.replace(/\n$/, '').split('\n').map((line, i) => {
        const same = line.trimEnd() === (want[i] ?? '').trimEnd() && i < want.length;
        return <span key={i}>{same ? line : <mark>{line || ' '}</mark>}{'\n'}</span>;
      })}
    </pre>
  );
}

const VERDICTS = {
  passed: ['Passed', 'pass'],
  wrong_answer: ['Wrong answer', 'fail'],
  finished: ['Ran', ''],
};

export function verdictOf(result) {
  if (!result) return ['', ''];
  return VERDICTS[result.status] || [result.verdict || 'Failed', 'fail'];
}

export function ResultBlocks({ result }) {
  const failedRun = result.stderr && result.status !== 'passed';
  return (
    <>
      <p className="io-label">Program output</p>
      <Output actual={result.actual_output} expected={result.status === 'passed' ? null : result.expected_output} />
      {failedRun && (<><p className="io-label">Error output</p><pre className="io">{result.stderr}</pre></>)}
      <p className="muted" style={{ fontSize: 13, marginTop: 8 }}>
        {result.status === 'wrong_answer' && 'Highlighted lines differ from the expected output. '}
        {result.time_ms != null && `${result.time_ms} ms`}
      </p>
    </>
  );
}
