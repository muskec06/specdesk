// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * What a hook asks the machine instead of the platform (HK003, faz-38/02, D-367): the clock, chance,
 * the network, files and settings. The same input then gives another result in a test, in a replay or
 * on another server. Hook files are read as text, never run (D-070); comments, texts and patterns are
 * blanked first, so only code counts.
 */
import type { Diagnostic } from './diagnostics.js';

/** A line that may do it all the same, with the reason its comment gives. */
export interface AllowedLine {
  file: string;
  line: number;
  what: string;
  reason: string;
}

const CLOCK = "use ctx.now (a Date) or ctx.today ('YYYY-MM-DD')";
const CHANCE =
  'the platform gives records their id and number; pass any other value in with the record';
const OUTSIDE =
  'name a webhook in app.yaml, ask in a job (hooks/_jobs.ts) and store the answer, or in the `ask` of a route';

/** `job`: refused in hooks/_jobs.ts too, which runs outside a write and may ask other programs. */
const RULES: { find: RegExp; hint: string; job?: boolean }[] = [
  { find: /\bDate\s*\.\s*now\b/g, hint: CLOCK, job: true },
  // `new Date`, `new Date()` and `Date()`; one with an argument reads that and is fine.
  { find: /\bnew\s+Date\b(?:\s*\(\s*\)|(?!\s*[(\w$.]))/g, hint: CLOCK, job: true },
  { find: /(?<!\bnew\s+)\bDate\s*\(\s*\)/g, hint: CLOCK, job: true },
  { find: /\bperformance\s*\.\s*now\b/g, hint: CLOCK, job: true },
  { find: /\bMath\s*\.\s*random\b/g, hint: CHANCE, job: true },
  {
    find: /\bcrypto\s*\.\s*(?:randomUUID|getRandomValues|randomBytes|randomInt)\b/g,
    hint: CHANCE,
    job: true,
  },
  { find: /(?<!\bfunction\s+)\bfetch\s*(?=\()/g, hint: OUTSIDE },
  {
    find: /\bprocess\s*\.\s*env\b/g,
    hint: 'keep the setting in a record, which every server reads alike',
  },
];
const MODULE = /^(?:node:)?(?:fs|child_process|net|http|https|http2|tls|dgram|dns)(?:\/.*)?$/;
const ALLOW = /\/\/\s*allow HK003\b:?(.*)$/;

/** Checks one file of hooks/. */
export function checkHookCode(
  file: string,
  text: string,
): { diagnostics: Diagnostic[]; allowed: AllowedLine[] } {
  const job = /(?:^|\/)_jobs\.ts$/.test(file);
  const { code, comments } = split(text);
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === '\n') starts.push(i + 1);
  const found: { at: number; what: string; hint: string }[] = [];
  for (const r of RULES) {
    if (job && !r.job) continue;
    for (const m of code.matchAll(r.find)) {
      // A field or method of something else with the same name, but for `globalThis.`.
      const before = code.slice(Math.max(0, m.index - 200), m.index).trimEnd();
      if (before.endsWith('.') && !/\b(?:globalThis|global)\s*\.$/.test(before)) continue;
      found.push({ at: m.index, what: m[0].replace(/\s+/g, ' ').trim(), hint: r.hint });
    }
  }
  if (!job)
    // The name of a module is a text: found where the code around it stands.
    for (const m of code.matchAll(
      /(?:\bfrom|\bimport|\b(?:import|require)\s*\()\s*(['"`])( *)\1/g,
    )) {
      const start = m.index + m[0].length - 1 - m[2]!.length;
      const name = text.slice(start, start + m[2]!.length);
      if (!MODULE.test(name)) continue;
      if (/^import\s+type\s+(?!from\b)[^'"]*$/.test(code.slice(importOf(code, m.index), m.index)))
        continue;
      found.push({ at: start, what: `'${name}'`, hint: OUTSIDE });
    }

  const diagnostics: Diagnostic[] = [];
  const allowed: AllowedLine[] = [];
  const lines = comments.split('\n');
  const codeLines = code.split('\n');
  for (const { at, what, hint } of found.sort((a, b) => a.at - b.at)) {
    let n = starts.length - 1;
    while (starts[n]! > at) n--;
    // On the line itself, or alone on the one before it.
    const own = ALLOW.exec(lines[n]!);
    const above = n > 0 && !codeLines[n - 1]!.trim() ? ALLOW.exec(lines[n - 1]!) : null;
    const allow = own ?? above;
    const reason = allow?.[1]!.trim();
    if (reason) allowed.push({ file, line: n + 1, what, reason });
    else
      diagnostics.push({
        file,
        line: n + 1,
        col: at - starts[n]! + 1,
        code: 'HK003',
        message: `${what} asks the machine, not the platform`,
        hint: allow ? 'say why after the colon: // allow HK003: <reason>' : hint,
      });
  }
  return { diagnostics, allowed };
}

/** Where the `import` before `at` begins; code without semicolons has no other sign of it. */
function importOf(code: string, at: number): number {
  for (let i = at; i > 0;) {
    i = code.lastIndexOf('import', i - 1);
    if (i < 0) break;
    if (!/[\w$.]/.test(code[i - 1] ?? '') && !/[\w$]/.test(code[i + 6] ?? '')) return i;
  }
  return at;
}

/** A `/` after one of these begins a pattern; after a value it divides. */
const BEFORE_PATTERN =
  /(?:^|[([{,;:=!&|?+\-*%<>~^}]|\b(?:return|typeof|case|in|of|void|delete|await|yield|throw|else|do))$/;

/**
 * The code without its comments, texts and patterns, and the line comments alone; both as long as the
 * text, so that a place in one is the same place in the other. Quotes stay in the code.
 */
function split(text: string): { code: string; comments: string } {
  const code = [...blank(text)];
  const comments = [...blank(text)];
  /** Depth of braces of each `${` that is open. */
  const templates: number[] = [];
  let depth = 0;
  let i = 0;
  let last = '';
  const keep = (to: number) => {
    for (; i < to; i++) {
      code[i] = text[i]!;
      if (text[i]!.trim()) last = (last + text[i]!).slice(-12);
      else if (last && !last.endsWith(' ')) last += ' ';
    }
  };
  const template = () => {
    while (i < text.length && text[i] !== '`') {
      if (text[i] === '\\') i += 2;
      else if (text[i] === '$' && text[i + 1] === '{') {
        templates.push(depth++);
        last = '';
        i++;
        return keep(i + 1);
      } else i++;
    }
    keep(Math.min(i + 1, text.length));
  };
  while (i < text.length) {
    const c = text[i]!;
    if (c === '/' && text[i + 1] === '/') {
      for (; i < text.length && text[i] !== '\n'; i++) comments[i] = text[i]!;
    } else if (c === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
    } else if (c === "'" || c === '"') {
      keep(i + 1);
      while (i < text.length && text[i] !== c && text[i] !== '\n') i += text[i] === '\\' ? 2 : 1;
      keep(Math.min(i + 1, text.length));
    } else if (c === '`') {
      keep(i + 1);
      template();
    } else if (c === '/' && BEFORE_PATTERN.test(last.trimEnd())) {
      let set = false;
      for (i++; i < text.length && text[i] !== '\n'; i++) {
        if (text[i] === '\\') i++;
        else if (text[i] === '[') set = true;
        else if (text[i] === ']') set = false;
        else if (text[i] === '/' && !set) break;
      }
      i++;
      last = 'x';
    } else {
      if (c === '{') depth++;
      if (c === '}') depth--;
      keep(i + 1);
      if (c === '}' && templates.at(-1) === depth) {
        templates.pop();
        template();
      }
    }
  }
  return { code: code.join(''), comments: comments.join('') };
}

const blank = (text: string) => text.replace(/[^\n]/g, ' ');
