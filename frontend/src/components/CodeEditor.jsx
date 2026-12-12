import { useEffect, useRef } from 'react';
import { EditorView, basicSetup } from 'codemirror';
import { EditorState, Compartment } from '@codemirror/state';
import { HighlightStyle, indentUnit, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import { cpp } from '@codemirror/lang-cpp';
import { python } from '@codemirror/lang-python';
import { java } from '@codemirror/lang-java';
import { api } from '../api.js';

// Offline-bundled CodeMirror 6 editor for CodeRoom challenge attempts.
// - Syntax highlighting for C++, Python, Java (all npm-bundled, no CDN).
// - LocalStorage draft autosave so a refresh never loses unsaved keystrokes.
// - Blocks copy / cut / paste / right-click inside the editor and counts the attempts.
// - Counts tab switches and window-blur events while a submission is open.
// - Throttles telemetry into POST /api/activity-log as { submission_id, event_type, count }.

const LANGUAGE_EXTENSION = {
  'C++': cpp,
  Python: python,
  Java: java,
};

const TELEMETRY_FLUSH_MS = 4000;

const editorTheme = EditorView.theme(
  {
    '&': {
      color: '#e6e9f5',
      backgroundColor: '#11162a',
      height: '100%',
    },
    '.cm-content': {
      fontFamily: 'var(--mono)',
      caretColor: '#e6e9f5',
      padding: '12px 0',
    },
    '.cm-scroller': { fontFamily: 'var(--mono)', lineHeight: '21px' },
    '.cm-gutters': {
      backgroundColor: '#0d1122',
      color: '#5c668a',
      border: 'none',
    },
    '.cm-activeLine': { backgroundColor: 'rgba(255,255,255,0.04)' },
    '.cm-activeLineGutter': { backgroundColor: 'rgba(255,255,255,0.06)', color: '#8b94ba' },
    '&.cm-focused': { outline: 'none' },
    '.cm-selectionBackground, &.cm-focused .cm-selectionBackground': {
      backgroundColor: 'rgba(59,91,219,0.35) !important',
    },
  },
  { dark: true },
);

const highlightStyle = HighlightStyle.define([
  { tag: tags.keyword, color: '#7aa2f7' },
  { tag: [tags.name, tags.deleted, tags.character, tags.macroName], color: '#e6e9f5' },
  { tag: [tags.function(tags.variableName), tags.labelName], color: '#8ecae6' },
  { tag: [tags.color, tags.constant(tags.name), tags.standard(tags.name)], color: '#ff9f68' },
  { tag: [tags.definition(tags.name), tags.separator], color: '#e6e9f5' },
  { tag: [tags.typeName, tags.className, tags.number, tags.changed, tags.annotation, tags.modifier, tags.self, tags.namespace], color: '#ffd27a' },
  { tag: [tags.operator, tags.operatorKeyword], color: '#c792ea' },
  { tag: [tags.url, tags.escape, tags.regexp, tags.link], color: '#b7f18a' },
  { tag: [tags.meta, tags.comment], color: '#6b7390', fontStyle: 'italic' },
  { tag: tags.strong, fontWeight: 'bold' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.string, color: '#b7f18a' },
  { tag: tags.bracket, color: '#9aa4c7' },
  { tag: tags.invalid, color: '#ff6b6b' },
]);

/**
 * CodeEditor
 *
 * Self-contained challenge-attempt editor. Props:
 * - language: 'C++' | 'Python' | 'Java'
 * - initialValue: starter code / last code saved on the server
 * - challengeId, studentId: identify the localStorage draft slot
 * - submissionId: sent with anti-cheat telemetry
 * - onChange(code): fired on every edit (caller still owns server autosave/debounce)
 * - onViolation(message): optional, fired when a blocked action is attempted
 * - readOnly
 */
export default function CodeEditor({
  language,
  initialValue = '',
  challengeId,
  studentId,
  submissionId,
  onChange,
  onViolation,
  readOnly = false,
  fontSize = 14,
  tabSize = 4,
  autoSaveDraft = true,
}) {
  const hostRef = useRef(null);
  const viewRef = useRef(null);
  const languageCompartment = useRef(new Compartment());
  const preferencesCompartment = useRef(new Compartment());
  const autoSaveDraftRef = useRef(autoSaveDraft);
  autoSaveDraftRef.current = autoSaveDraft;
  const draftKey = `coderoom_draft_${challengeId}_${studentId}`;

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
    if (!submissionId) return undefined;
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
      if (!autoSaveDraftRef.current) return null;
      try { return window.localStorage.getItem(draftKey); } catch { return null; }
    })();
    const startDoc = saved !== null ? saved : initialValue;
    if (startDoc !== initialValue) onChangeRef.current?.(startDoc);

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
        editorTheme,
        syntaxHighlighting(highlightStyle),
        EditorView.lineWrapping,
        EditorState.readOnly.of(readOnly),
        EditorView.domEventHandlers({
          copy: blockHandler('copy_attempt', 'Copy is disabled in this assessment.'),
          cut: blockHandler('cut_attempt', 'Cut is disabled in this assessment.'),
          paste: blockHandler('paste_attempt', 'Paste is disabled in this assessment.'),
          contextmenu: blockHandler('right_click', 'The editor context menu is disabled in this assessment.'),
        }),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return;
          const code = update.state.doc.toString();
          onChangeRef.current?.(code);
          clearTimeout(draftTimer.current);
          if (autoSaveDraftRef.current) {
            draftTimer.current = setTimeout(() => {
              try { window.localStorage.setItem(draftKey, code); } catch { /* storage unavailable */ }
            }, 300);
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent: hostRef.current });
    viewRef.current = view;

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

  return (
    <div className="editor" ref={hostRef} role="textbox" aria-label={`${language} code editor`} />
  );
}

// Clears a challenge's local draft once it has been submitted, so a later,
// unrelated attempt doesn't resurrect stale code.
export function clearDraft(challengeId, studentId) {
  try { window.localStorage.removeItem(`coderoom_draft_${challengeId}_${studentId}`); } catch { /* ignore */ }
}
