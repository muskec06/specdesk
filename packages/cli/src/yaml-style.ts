// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Keeps the look of hand-written YAML when a file is changed through the yaml library (D-093,
 * D-096, D-098): untouched lines stay byte-identical and new lines follow the file's style.
 */
import { isMap, isScalar, isSeq, parseDocument, visit } from 'yaml';

/** A line without the spacing inside flow brackets, which yaml writes its own way. */
const bare = (line: string) => line.replace(/([[{])\s+/g, '$1').replace(/\s+([\]}])/g, '$1');

/**
 * Lines a patch did not change keep their original text: yaml pads every flow collection
 * (`[ read ]`), while hand-written files often do not (`[read]`).
 */
/** One-line form of a text, for matching a hand-wrapped entry with yaml's one-line output. */
const oneLine = (text: string) => bare(text.replace(/\s+/g, ' ').trim());

/** Hand-wrapped one-line collections (`key: { a: 1,\n b: 2 }`) by their one-line form. */
function wrappedEntries(before: string): Map<string, string> {
  const out = new Map<string, string>();
  const doc = parseDocument(before);
  visit(doc, {
    Pair(_, p) {
      const v = p.value;
      if (!(isMap(v) || isSeq(v)) || !v.flow || !isScalar(p.key)) return;
      const start = p.key.range?.[0];
      const end = v.range?.[1];
      if (start === undefined || end === undefined) return;
      const chunk = before.slice(before.lastIndexOf('\n', start - 1) + 1, end);
      if (chunk.includes('\n')) out.set(oneLine(chunk), chunk);
      return visit.SKIP;
    },
  });
  return out;
}

export function keepLines(before: string, after: string): string {
  const wrapped = wrappedEntries(before);
  const original = new Map<string, string>();
  for (const line of before.split('\n'))
    if (!original.has(bare(line))) original.set(bare(line), line);
  // New lines follow the file's spacing inside brackets, per bracket kind.
  const tight = (open: string, close: string) =>
    new RegExp(`\\${open}[^\\s\\${close}]`).test(before) && !new RegExp(`\\${open} `).test(before);
  const seq = tight('[', ']');
  const map = tight('{', '}');
  return after
    .split('\n')
    .map((line) => {
      const kept = original.get(bare(line)) ?? wrapped.get(oneLine(line));
      if (kept !== undefined) return kept;
      let l = line;
      if (seq) l = l.replace(/\[\s+/g, '[').replace(/\s+\]/g, ']');
      if (map) l = l.replace(/\{\s+/g, '{').replace(/\s+\}/g, '}');
      return l;
    })
    .join('\n');
}
