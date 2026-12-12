import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';

const REASONS = {
  time_limit: 'Stopped: the 5 minute limit for one run was reached.',
  idle: 'Stopped: no input for 2 minutes.',
  cpu_limit: 'Stopped: the program used 10 seconds of processor time. Check for a loop that never ends.',
  output_limit: 'Stopped: the program printed too much. Check for a loop that never ends.',
  stopped: 'Stopped.',
};
const ANSI = /\u001b\[[0-9;?]*[A-Za-z]/g;

/**
 * Runs a program on the server and lets the student type into it while it runs.
 * Returns { lines, running, starting, start(code), send(text), eof(), stop(), failure }.
 * `lines` is a transcript: { kind: 'out' | 'typed' | 'note' | 'bad', text }.
 */
export function useTerminal(challengeId) {
  const [lines, setLines] = useState([]);
  const [phase, setPhase] = useState('idle'); // idle | starting | running | finished
  const [failure, setFailure] = useState(null); // compile error text
  const session = useRef(null);
  const timer = useRef(null);
  const wait = useRef(120);
  const offsetRef = useRef(0);

  const add = useCallback((kind, text) => text && setLines((prev) => {
    const last = prev[prev.length - 1];
    if (last && last.kind === kind && kind === 'out') return [...prev.slice(0, -1), { kind, text: last.text + text }];
    return [...prev, { kind, text }];
  }), []);

  const poll = useCallback(async (id, offset, misses = 0) => {
    if (session.current !== id) return;
    timer.current = null;
    offsetRef.current = offset;
    let res;
    try {
      res = await api.terminalPoll(id, offset);
    } catch (err) {
      if (session.current !== id) return;
      if (err.status === 0 && misses < 20) {
        timer.current = setTimeout(() => poll(id, offset, misses + 1), 500);
        return;
      }
      add('bad', err.message);
      session.current = null;
      setPhase('finished');
      return;
    }
    if (session.current !== id) return;
    add('out', (res.output || '').replace(ANSI, ''));
    if (res.status === 'starting' || res.status === 'running') {
      setPhase(res.status);
      // Quick while the program is talking, slower while it waits for someone to type.
      wait.current = res.output ? 120 : Math.min(900, wait.current * 1.25);
      offsetRef.current = res.offset;
      timer.current = setTimeout(() => poll(id, res.offset), wait.current);
      return;
    }
    if (res.offset > offset && res.output) {
      poll(id, res.offset);
      return;
    }
    session.current = null;
    setPhase('finished');
    if (res.status === 'compile_error') {
      setLines([]); // what was printed so far is the compiler's message, shown as an error instead
      setFailure(res.reason || 'The program did not compile.');
    } else if (REASONS[res.reason]) add('bad', REASONS[res.reason]);
    else if (res.status === 'error') add('bad', res.reason || 'The code runner is not available. Tell your professor.');
    else add(res.exit_code === 0 ? 'note' : 'bad', `Program ended with exit code ${res.exit_code}.`);
  }, [add]);

  const stop = useCallback(() => {
    if (session.current) api.terminalStop(session.current).catch(() => {});
    wait.current = 120;
  }, []);

  const start = async (code) => {
    clearTimeout(timer.current);
    stop();
    session.current = null;
    setLines([]);
    setFailure(null);
    setPhase('starting');
    wait.current = 120;
    try {
      const { session_id: id } = await api.terminalStart(challengeId, code);
      session.current = id;
      poll(id, 0);
    } catch (err) {
      add('bad', err.message);
      setPhase('finished');
    }
  };

  // After typing, poll again at once instead of finishing a slow wait.
  const nudge = (id) => {
    wait.current = 120;
    if (!timer.current) return; // a poll is already on its way
    clearTimeout(timer.current);
    timer.current = setTimeout(() => poll(id, offsetRef.current), 60);
  };
  const send = async (text) => {
    const id = session.current;
    if (!id) return;
    add('typed', text);
    try { await api.terminalSend(id, text); } catch (err) { add('bad', err.message); }
    nudge(id);
  };
  const eof = async () => {
    const id = session.current;
    if (!id) return;
    add('note', '(end of input)');
    try { await api.terminalEof(id); } catch { /* the program already ended */ }
    nudge(id);
  };

  useEffect(() => () => {
    clearTimeout(timer.current);
    if (session.current) api.terminalStop(session.current).catch(() => {});
    session.current = null;
  }, []);

  return { lines, phase, failure, active: phase === 'starting' || phase === 'running', start, send, eof, stop };
}

export function Terminal({ term }) {
  const [text, setText] = useState('');
  const box = useRef(null);
  const input = useRef(null);
  const history = useRef({ items: [], at: 0 });

  useEffect(() => { box.current?.scrollTo(0, box.current.scrollHeight); }, [term.lines, text, term.phase]);
  useEffect(() => {
    if (term.phase === 'running') input.current?.focus({ preventScroll: true });
    else setText('');
  }, [term.phase]);

  const submit = (value) => {
    if (value.trim()) history.current.items.push(value);
    history.current.at = history.current.items.length;
    term.send(`${value}\n`);
    setText('');
  };
  const onKeyDown = (e) => {
    const h = history.current;
    if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) { e.preventDefault(); submit(text); }
    else if (e.ctrlKey && e.key === 'd') { e.preventDefault(); term.eof(); }
    else if (e.ctrlKey && e.key === 'c' && input.current.selectionStart === input.current.selectionEnd) { e.preventDefault(); term.stop(); }
    else if (e.key === 'ArrowUp' && h.at > 0) { e.preventDefault(); h.at -= 1; setText(h.items[h.at]); }
    else if (e.key === 'ArrowDown' && h.at < h.items.length) { e.preventDefault(); h.at += 1; setText(h.items[h.at] || ''); }
  };
  // Pasting several lines sends every complete line, as a real terminal does.
  const onPaste = (e) => {
    const pasted = e.clipboardData.getData('text').replace(/\r\n?/g, '\n');
    if (!pasted.includes('\n')) return;
    e.preventDefault();
    const parts = (text + pasted).split('\n');
    const rest = parts.pop();
    term.send(`${parts.join('\n')}\n`);
    setText(rest);
  };

  return (
    <div
      className="term"
      ref={box}
      onClick={() => !window.getSelection()?.toString() && input.current?.focus({ preventScroll: true })}
    >
      {term.phase === 'idle' && (
        <span className="note">Run starts your program here. When it asks for input, type it and press Enter.</span>
      )}
      <pre role="log" aria-label="Program output">
        {term.lines.map((l, i) => (
          <span key={i} className={l.kind === 'out' ? undefined : l.kind === 'bad' ? 'note bad' : l.kind}>{l.text}</span>
        ))}
        {term.phase === 'running' && (
          <input
            ref={input}
            className="stdin"
            value={text}
            size={Math.max(12, text.length + 2)}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
            aria-label="Program input"
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
          />
        )}
      </pre>
      {term.phase === 'starting' && <span className="note">Starting…</span>}
    </div>
  );
}
