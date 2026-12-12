import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { keymap } from '@codemirror/view';
import { indentWithTab } from '@codemirror/commands';
import { EditorState, Compartment } from '@codemirror/state';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { api } from '../api.js';

// Offline-bundled CodeMirror 6 editor for CodeRoom challenge attempts.
// - Syntax highlighting for C++, Python, Java (all npm-bundled, no CDN).
// - Optional local draft so a refresh or a dead network never loses keystrokes.
// - Optional assessment guard with activity counts.
// - Throttles telemetry into POST /api/activity-log as { submission_id, event_type, count }.

const LANGUAGE_EXTENSION = {
  'C++': cpp,
  Python: python,
  Java: java,
};

const TELEMETRY_FLUSH_MS = 4000;

const palette = (dark) => (dark
  ? { bg: '#16181d', fg: '#e4e6eb', gutter: '#6d7380', line: '#1e2127', sel: '#34507c', kw: '#c3a6ff', fn: '#8ab8ff', type: '#7fd1c8', num: '#f0b27a', str: '#a5d6a0', com: '#858b98' }
  : { bg: '#ffffff', fg: '#1b1d22', gutter: '#8c919c', line: '#f5f6f7', sel: '#cfe0fa', kw: '#7a2ea0', fn: '#1f56b5', type: '#0f6e7a', num: '#9a4b00', str: '#1f7a3f', com: '#697080' });

const appearance = (theme) => {
  const dark = theme === 'dark';
  const c = palette(dark);
  return [
    EditorView.theme({
      '&': { color: c.fg, backgroundColor: c.bg, height: '100%' },
      '.cm-content': { fontFamily: 'var(--mono)', caretColor: c.fg, padding: '10px 0' },
      '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '1.55' },
      '.cm-gutters': { backgroundColor: c.bg, color: c.gutter, border: 'none' },
      '.cm-activeLine, .cm-activeLineGutter': { backgroundColor: c.line },
      '&.cm-focused': { outline: 'none' },
      '.cm-cursor': { borderLeftColor: c.fg },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground': { backgroundColor: c.sel },
    }, { dark }),
    syntaxHighlighting(HighlightStyle.define([
      { tag: [tags.keyword, tags.operatorKeyword, tags.modifier, tags.controlKeyword], color: c.kw },
      { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], color: c.fn },
      { tag: [tags.typeName, tags.className, tags.namespace, tags.standard(tags.name)], color: c.type },
      { tag: [tags.number, tags.bool, tags.null], color: c.num },
      { tag: [tags.string, tags.special(tags.string), tags.escape], color: c.str },
      { tag: [tags.comment, tags.meta], color: c.com },
    ])),
  ];
};

/**
 * Code editor. With `guard` it is an assessment editor: copy, cut, paste and right-click are
 * blocked and counted, and leaving the tab is counted. Without it, it is an ordinary editor.
 * - initialValue: code to open with; a newer unsaved local draft wins over it
 * - draftKey: localStorage slot for keystrokes the server has not stored yet
 * - ref: { goToLine(n), setCode(text), focus() }
 */
const CodeEditor = forwardRef(function CodeEditor({
  language,
  initialValue = '',
  draftKey = '',
  submissionId,
  guard = false,
  onChange,
  onViolation,
  readOnly = false,
  fontSize = 14,
  tabSize = 4,
  theme = 'light',
  label = `${language} code`,
}, ref) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const languageCompartment = useRef(new Compartment());
  const preferencesCompartment = useRef(new Compartment());
  const themeCompartment = useRef(new Compartment());

  const draftTimer = useRef(null);
  const counts = useRef({});
  const flushTimer = useRef(null);
  const onChangeRef = useRef(onChange);
  const onViolationRef = useRef(onViolation);
  onChangeRef.current = onChange;
  onViolationRef.current = onViolation;

  const bump = (event_type, label) => {
    counts.current[event_type] = (counts.current[event_type] || 0) + 1;
    if (label && onViolationRef.current) onViolationRef.current(label);
  };

  const flush = () => {
    if (!submissionId) return;
    const pending = counts.current;
    counts.current = {};
    Object.entries(pending).forEach(([event_type, count]) => {
      if (count > 0) api.logActivity(submissionId, event_type, count).catch(() => {});
    });
  };

  // Tab-switch / window-blur telemetry, plus a periodic flush of all counters.
  useEffect(() => {
    if (!guard || !submissionId) return undefined;
    const onVisibility = () => { if (document.hidden) bump('tab_switch'); };
    const onBlur = () => bump('window_blur');
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    flushTimer.current = setInterval(flush, TELEMETRY_FLUSH_MS);
    const onUnload = () => flush();
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('beforeunload', onUnload);
      clearInterval(flushTimer.current);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [submissionId]);

  // Create the CodeMirror view once.
  useEffect(() => {
    if (!hostRef.current) return undefined;

    const saved = (() => {
      if (!draftKey) return null;
      try { return window.localStorage.getItem(draftKey); } catch { return null; }
    })();
    const startDoc = saved !== null ? saved : initialValue;

    const blockHandler = (eventType, label) => (event) => {
      event.preventDefault();
      bump(eventType, label);
      return true;
    };

    const state = EditorState.create({
      doc: startDoc,
      extensions: [
        basicSetup,
        languageCompartment.current.of(LANGUAGE_EXTENSION[language]?.() ?? []),
        preferencesCompartment.current.of([
          EditorState.tabSize.of([2, 4, 8].includes(Number(tabSize)) ? Number(tabSize) : 4),
          indentUnit.of(' '.repeat([2, 4, 8].includes(Number(tabSize)) ? Number(tabSize) : 4)),
          EditorView.theme({ '&': { fontSize: `${[12, 14, 16, 18, 20].includes(Number(fontSize)) ? Number(fontSize) : 14}px` } }),
        ]),
        themeCompartment.current.of(appearance(theme)),
        keymap.of([indentWithTab]), // Esc then Tab still moves focus out
        EditorState.readOnly.of(readOnly),
        EditorView.contentAttributes.of({ 'aria-label': label }),
        guard ? EditorView.domEventHandlers({
          copy: blockHandler('copy_attempt', 'Copy is disabled in this assessment.'),
          cut: blockHandler('cut_attempt', 'Cut is disabled in this assessment.'),
          paste: blockHandler('paste_attempt', 'Paste is disabled in this assessment.'),
          contextmenu: blockHandler('right_click', 'The editor context menu is disabled in this assessment.'),
          drop: blockHandler('paste_attempt', 'Dropping text is disabled in this assessment.'),
        }) : [],
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const code = update.state.doc.toString();
          onChangeRef.current?.(code);
          clearTimeout(draftTimer.current);
          if (draftKey) {
            draftTimer.current = setTimeout(() => {
              try { window.localStorage.setItem(draftKey, code); } catch { /* storage unavailable */ }
            }, 300);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;
    if (startDoc !== initialValue) onChangeRef.current?.(startDoc);

    return () => {
      clearTimeout(draftTimer.current);
      view.destroy();
      viewRef.current = null;
    };
    // Only re-create on mount / identity change of the draft slot; language and
    // readOnly are handled below via reconfigure so typed code isn't lost.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  // Swap the language extension without tearing down the editor/history.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: languageCompartment.current.reconfigure(LANGUAGE_EXTENSION[language]?.() ?? []),
    });
  }, [language]);

  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeCompartment.current.reconfigure(appearance(theme)) });
  }, [theme]);

  useImperativeHandle(ref, () => ({
    goToLine(n) {
      const view = viewRef.current;
      const line = view.state.doc.line(Math.max(1, Math.min(n, view.state.doc.lines)));
      view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
      view.focus();
    },
    setCode(text) {
      const view = viewRef.current;
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: text.length } });
      view.focus();
    },
    focus() { viewRef.current?.focus(); },
  }), []);

  // Apply font and indentation preferences without recreating the editor or losing history.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const safeTabSize = [2, 4, 8].includes(Number(tabSize)) ? Number(tabSize) : 4;
    const safeFontSize = [12, 14, 16, 18, 20].includes(Number(fontSize)) ? Number(fontSize) : 14;
    view.dispatch({
      effects: preferencesCompartment.current.reconfigure([
        EditorState.tabSize.of(safeTabSize),
        indentUnit.of(' '.repeat(safeTabSize)),
        EditorView.theme({ '&': { fontSize: `${safeFontSize}px` } }),
      ]),
    });
  }, [fontSize, tabSize]);

  return <div className="editor" ref={hostRef} />;
});

export default CodeEditor;
