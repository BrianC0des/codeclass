const HINT_RULES = [
  {
    langs: ['cpp'],
    pattern: /expected\s+['"]?;['"]?\s+before/i,
    title: 'Missing semicolon (;)',
    tip: 'Check the end of the previous line—C++ statements must end with a semicolon (;).',
  },
  {
    langs: ['cpp'],
    pattern: /['"]([^'"]+)['"]\s+was not declared in this scope/i,
    title: (m) => `Unknown name "${m[1]}"`,
    tip: 'Make sure the variable or function is declared before you use it, and check spelling/case.',
  },
  {
    langs: ['cpp'],
    pattern: /expected\s+['"]?\}['"]?\s+at end of input/i,
    title: 'Unclosed curly brace ({ })',
    tip: 'You opened a `{` block (function, if, or loop) that was never closed with `}`.',
  },
  {
    langs: ['cpp'],
    pattern: /no match for ['"]operator(?:<<|>>)['"]/i,
    title: 'Invalid cin / cout type',
    tip: 'Check that you are using `<<` with `cout` and `>>` with `cin`, and printing a valid type.',
  },
  {
    langs: ['java'],
    pattern: /class\s+(\w+)\s+is public,\s+should be declared in a file named\s+(\w+\.java)/i,
    title: (m) => `Java class name must match ${m[2]}`,
    tip: (m) => `Rename your public class to \`Main\` (or match \`${m[2]}\`) so the sandbox can compile it.`,
  },
  {
    langs: ['java'],
    pattern: /['"]?;['"]?\s+expected/i,
    title: 'Missing semicolon (;)',
    tip: 'Add a semicolon (`;`) at the end of the statement on or just before this line.',
  },
  {
    langs: ['java'],
    pattern: /cannot find symbol/i,
    title: 'Cannot find variable, method, or class',
    tip: 'Check spelling, capitalization, variable declaration, or missing `import` statements (e.g. `import java.util.Scanner;`).',
  },
  {
    langs: ['java'],
    pattern: /reached end of file while parsing/i,
    title: 'Unclosed brace or parenthesis',
    tip: 'Count your `{` and `}` braces—one block is missing its closing `}`.',
  },
  {
    langs: ['python'],
    pattern: /IndentationError:\s*(.+)/i,
    title: 'Indentation mismatch',
    tip: 'Python uses spaces to group blocks (4 spaces per level). Make sure lines in the same block align cleanly.',
  },
  {
    langs: ['python'],
    pattern: /SyntaxError:\s*(.+)/i,
    title: 'Python syntax error',
    tip: 'Look for a missing colon (`:`) after `if`/`for`/`def`, an unclosed quote, or mismatched parentheses.',
  },
  {
    langs: ['python'],
    pattern: /NameError:\s*name\s+['"]([^'"]+)['"]\s+is not defined/i,
    title: (m) => `"${m[1]}" is not defined`,
    tip: 'Define the variable or function before using it, or check for a typo.',
  },
  {
    langs: ['python'],
    pattern: /EOFError:\s*EOF when reading a line/i,
    title: 'Program expected more stdin input',
    tip: 'Your code called `input()`, but the Stdin Input box ran out of lines. Provide enough lines in Stdin.',
  },
  {
    langs: ['cpp', 'java', 'python'],
    pattern: /Segmentation fault|core dumped|MemoryError|OutOfMemoryError/i,
    title: 'Memory / out-of-bounds error',
    tip: 'Check array/list bounds, null references, or infinite recursion.',
  },
];

const LINE_PATTERNS = [
  /main\.\w+:(\d+):(?:\d+:)?\s*(?:error|fatal error)/i,
  /File\s+"[^"]+",\s+line\s+(\d+)/i,
];

/**
 * Parses raw compiler or runtime stderr into beginner-friendly hints.
 *
 * @param {string} stderr
 * @param {string} language - 'cpp' | 'java' | 'python'
 * @returns {Array<{ title: string, tip: string, line: number | null }>}
 */
export function parseCompilerHints(stderr, language = 'python') {
  if (!stderr || typeof stderr !== 'string') return [];

  let line = null;
  for (const re of LINE_PATTERNS) {
    const m = stderr.match(re);
    if (m) {
      line = Number(m[1]);
      break;
    }
  }

  const lang = String(language || '').toLowerCase();
  const hints = [];
  const seen = new Set();

  for (const rule of HINT_RULES) {
    if (!rule.langs.includes(lang)) continue;
    const match = stderr.match(rule.pattern);
    if (!match) continue;
    const title = typeof rule.title === 'function' ? rule.title(match) : rule.title;
    if (seen.has(title)) continue;
    seen.add(title);
    hints.push({
      title,
      tip: typeof rule.tip === 'function' ? rule.tip(match) : rule.tip,
      line,
    });
    if (hints.length >= 3) break;
  }

  return hints;
}
