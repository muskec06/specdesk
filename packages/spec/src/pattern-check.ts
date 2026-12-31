// SPDX-License-Identifier: AGPL-3.0-or-later
/** Checks of `pattern` on a text (SD060) and of an object's `unique` (SD059), faz-31/05. */
import type { ParsedField, ParsedObject } from './load-fields.js';
import { fits, parsePattern, PatternError, PATTERN_TEXT_MAX } from './pattern.js';
import type { FieldInput } from './schema.js';
import type { PathSeg, SourceFile } from './source.js';
import { didYouMean } from './util.js';

export function checkPattern(src: SourceFile, path: PathSeg[], def: FieldInput): void {
  if (def.type !== 'text') return;
  const { pattern, pattern_message: message } = def;
  const bad = (key: string, text: string, hint?: string) =>
    src.diag('SD060', [...path, key], text, { hint });
  if (pattern === undefined) {
    if (message !== undefined)
      bad('pattern_message', 'pattern_message goes with a pattern', "pattern: '[A-Z]{2}-\\d{4}'");
    return;
  }
  try {
    parsePattern(pattern);
  } catch (e) {
    if (!(e instanceof PatternError)) throw e;
    bad('pattern', `${e.message} (col ${e.col})`, e.hint);
    return;
  }
  if (message === undefined)
    bad(
      'pattern',
      'a pattern needs words for the person who types something else',
      'pattern_message: {en: "Two letters, a dash and four digits, like AB-1234", tr: ..}',
    );
  if (def.computed !== undefined)
    bad('pattern', 'nobody types this value', 'put the pattern where the value is typed');
  if (def.max_length !== undefined && def.max_length > PATTERN_TEXT_MAX)
    bad('pattern', `a text with a pattern has at most ${PATTERN_TEXT_MAX} characters`);
  for (const [key, values] of [
    ['default', def.default === undefined ? [] : [def.default]],
    ['sample', def.sample ?? []],
  ] as const)
    for (const v of values)
      if (fits(pattern, v) !== 'yes') bad(key, `${key} '${v}' does not fit the pattern ${pattern}`);
}

/** Types that have no index of their own, or none that says something. */
const NOT_TOGETHER = ['table', 'multiselect', 'attachment', 'longtext'];

export function checkUnique(o: ParsedObject): void {
  const fields = new Map<string, ParsedField>(o.fields.map((f) => [f.name, f]));
  const seen = new Set<string>();
  (o.def.unique ?? []).forEach((names, i) => {
    const bad = (at: PathSeg[], text: string, hint?: string) =>
      o.src.diag('SD059', ['unique', i, ...at], text, { hint });
    names.forEach((n, k) => {
      const f = fields.get(n);
      if (!f)
        return bad([k], `'${n}' is not a field of ${o.def.object}`, didYouMean(n, fields.keys()));
      const d = f.def as FieldInput & Record<string, unknown>;
      if (NOT_TOGETHER.includes(d.type)) bad([k], `'${n}' is a ${d.type}`);
      else if (d['live'] || d['count'] !== undefined || d['sum'] !== undefined)
        bad([k], `'${n}' changes with another record`, 'use the link itself');
      else if (d['unique'] && names.length > 1)
        bad([k], `'${n}' is unique by itself`, 'leave this list out, or unique: true at the field');
      if (names.indexOf(n) !== k) bad([k], `'${n}' is here twice`);
    });
    if (names.length < 2)
      bad([], 'one field alone', `write unique: true at ${names[0] ?? 'the field'}`);
    const key = [...names].sort().join();
    if (seen.has(key)) bad([], `${names.join(', ')} is already listed`);
    seen.add(key);
  });
}
