// SPDX-License-Identifier: AGPL-3.0-or-later
import { COMPANY_KEYS } from './company-text.js';
import type { z } from 'zod';
import type { PathSeg, SourceFile } from './source.js';
import { CUT_FORMULA } from './expr.js';
import { UNION_HINTS } from './schema.js';
import { describeValue, didYouMean, isPlainObject } from './util.js';

/** A key of the spec may be called `constructor`. */
const own = (hints: Record<string, string>, key: string): string | undefined =>
  Object.hasOwn(hints, key) ? hints[key] : undefined;

const LIMIT_HINT = "a limit is >, >=, < or <= and a number: '>1000'";
/** Shapes agents get wrong the first time (faz-17/05). */
const SHAPE_HINTS: Record<string, string> = {
  transitions: '<name>: { from: <state>, to: <state>, roles: [..] }',
  layout: '[{ section: <label>, fields: [..] }]',
  notify: '[{ to: <role>, title: "text {field}" }]',
  on: '{ <object>: <its field>, <other object>: <its field> }',
  filter: 'write it as text: status=open&customer={customer}',
};

const FORMAT_HINTS: Record<string, string> = {
  below_peers: 'how far from the median of the others, in percent: 20%',
  above_peers: 'how far from the median of the others, in percent: 20%',
  danger: LIMIT_HINT,
  warning: LIMIT_HINT,
  success: LIMIT_HINT,
};

/** Two links are the most (D-278). */
function fetchHint(value: string): string {
  const [link, ...next] = value.split('.');
  return link && next.length > 2
    ? `two links deep at most: give the target of '${link}' a field with fetch: ${next.join('.')} and fetch that`
    : 'write <link field>.<field of its target>, or <link>.<link of its target>.<field>';
}

function lastKey(path: readonly PathSeg[]): string {
  for (let i = path.length - 1; i >= 0; i--)
    if (typeof path[i] === 'string') return path[i] as string;
  return '';
}

/**
 * Parses `value` with `schema` and reports zod issues as positioned diagnostics.
 * `base` is the YAML path of `value`; `keysAt` lists allowed keys of a map at a path.
 */
export function parseWith<S extends z.ZodType>(
  src: SourceFile,
  schema: S,
  value: unknown,
  base: readonly PathSeg[],
  keysAt: (rel: readonly PathSeg[]) => readonly string[],
): z.infer<S> | undefined {
  const r = schema.safeParse(value, { reportInput: true });
  if (r.success) return r.data;
  report(src, r.error.issues, base, keysAt);
  return salvage(schema, value, r.error.issues, (p) => src.leftOut([...base, ...(p as PathSeg[])]));
}

/**
 * Best-effort value with the failing parts removed, so later checks can still run and report every
 * problem in one pass, and none that is not there: an object with one wrong title is still an
 * object (faz-38/05b). Takes away the smallest part that is wrong, then what lacks it. Never used
 * to build the canonical model.
 */
function salvage<S extends z.ZodType>(
  schema: S,
  value: unknown,
  issues: readonly z.core.$ZodIssue[],
  leftOut: (path: PropertyKey[]) => void,
): z.infer<S> | undefined {
  if (!isPlainObject(value)) return undefined;
  const copy = structuredClone(value);
  let left = issues;
  for (let round = 0; round < 8; round++) {
    const paths = left.flatMap((x) =>
      x.code === 'unrecognized_keys' ? x.keys.map((k) => [...x.path, k]) : [x.path],
    );
    const wrong = new Map<string, PropertyKey[]>();
    for (const p of paths) {
      const there = nearest(copy, p);
      if (!there.length) return undefined;
      wrong.set(JSON.stringify(there), there);
    }
    // From the back, so that the places of a list still fit; a part of what goes too is gone.
    const inner = (p: PropertyKey[]) =>
      p.some((_, n) => n > 0 && wrong.has(JSON.stringify(p.slice(0, n))));
    for (const p of [...wrong.values()].filter((x) => !inner(x)).toReversed()) {
      leftOut(p);
      remove(copy, p);
    }
    const again = schema.safeParse(copy);
    if (again.success) return again.data;
    left = again.error.issues;
  }
  return undefined;
}

/** The part of `path` that is in `root`: a missing key stands for what lacks it. */
function nearest(root: unknown, path: readonly PropertyKey[]): PropertyKey[] {
  let at = root;
  const out: PropertyKey[] = [];
  for (const key of path) {
    if (at === null || typeof at !== 'object' || !Object.hasOwn(at, key)) break;
    out.push(key);
    at = (at as Record<PropertyKey, unknown>)[key];
  }
  return out;
}

function remove(root: Record<string, unknown>, path: readonly PropertyKey[]): void {
  const key = path.at(-1)!;
  const at = path
    .slice(0, -1)
    .reduce<unknown>((x, k) => (x as Record<PropertyKey, unknown> | undefined)?.[k], root);
  // A part named twice (a YAML alias) went with its first name.
  if (at === null || typeof at !== 'object') return;
  if (Array.isArray(at)) at.splice(Number(key), 1);
  else Reflect.deleteProperty(at, key);
}

/** Names agents often use for a key of another name (seen in eval runs, faz-9/08a). */
const SYNONYMS: Record<string, string> = {
  target: 'to',
  object: 'to',
  ref: 'to',
  references: 'to',
  link: 'to',
  values: 'options',
  choices: 'options',
  enum: 'options',
  formula: 'computed',
};

const MARKS_FORM =
  "measures: [{ measure: 'sum:amount', marks: { danger: '<100', warning: '<200' } }]";

function synonym(key: string, allowed: readonly string[]): string | undefined {
  // Agents list the fields of a form as they list columns (faz-19/05).
  if (key === 'fields' && allowed.includes('layout'))
    return `use layout: ${SHAPE_HINTS['layout']}, or leave it out: the form shows every field`;
  // How agents asked for the reports and tiles of phase 30 (faz-30/07).
  if (allowed.includes('measures') && allowed.includes('group_by')) {
    if (['pivot', 'across', 'cross'].includes(key))
      return 'columns: <one of the group_by>, e.g. group_by: [category, sold_on:month], columns: sold_on';
    if (
      /^(rules|thresholds?|limits?|marks|colou?rs?|conditional_format(ting)?|highlight)$/.test(key)
    )
      return `on the measure: ${MARKS_FORM}`;
  }
  if (allowed.includes('marks') && /^(rules|thresholds?|limits?|colou?rs?|highlight)$/.test(key))
    return `use ${allowed.includes('measure') ? "marks: { danger: '<100', warning: '<200' }" : "marks: { <column>: { danger: '<100' } }"}`;
  if (allowed.includes('running') && /^(compare|previous|against|versus|ytd)/.test(key))
    return 'the year so far beside the last: date: <field>, running: true, before: year';
  const s = own(SYNONYMS, key);
  return s && allowed.includes(s) ? `did you mean '${s}'?` : undefined;
}

/** Details app.yaml does not have because each organisation keeps its own (faz-25/06). */
const ORGANISATION_KEYS = new Map(
  COMPANY_KEYS.map((k) => [
    `company.${k}`,
    'an admin fills this in at /admin/organisation; leave it out, prints read it as {company.' +
      `${k}}`,
  ]),
);

function report(
  src: SourceFile,
  issues: readonly z.core.$ZodIssue[],
  base: readonly PathSeg[],
  keysAt: (rel: readonly PathSeg[]) => readonly string[],
): void {
  // A list of the wrong kind of item says so once, not per item.
  const lists = new Set<string>();
  for (const issue of issues) {
    const rel = issue.path.filter((s): s is PathSeg => typeof s !== 'symbol');
    const path = [...base, ...rel];
    const key = lastKey(path);
    const input = (issue as { input?: unknown }).input;
    switch (issue.code) {
      case 'unrecognized_keys':
        for (const k of issue.keys) {
          src.diag('SD010', [...path, k], `unknown key '${k}'`, {
            key: true,
            hint:
              ORGANISATION_KEYS.get(`${rel.join('.')}.${k}`) ??
              (k === 'marks' && keysAt(rel).includes('measures')
                ? "it stands on a number: measures: [{ measure: 'sum:total', marks: {..} }]"
                : undefined) ??
              // `computed: add_months(day, months) - 1` cut at its comma.
              (/^[^(]*\)/.test(k) ? CUT_FORMULA : undefined) ??
              synonym(k, keysAt(rel)) ??
              didYouMean(k, keysAt(rel)) ??
              `allowed: ${keysAt(rel).join(', ')}`,
          });
        }
        break;
      case 'invalid_type':
        if (input === undefined) {
          src.diag('SD011', path.slice(0, -1), `missing required key '${key}'`, { key: true });
        } else {
          if (typeof path.at(-1) === 'number') {
            const list = `${path.slice(0, -1).join('.')} ${issue.expected} ${typeof input}`;
            if (lists.has(list)) break;
            lists.add(list);
          }
          src.diag(
            'SD012',
            path,
            `'${key}' must be ${issue.expected}, got ${describeValue(input)}`,
            {
              hint:
                key === 'columns' && issue.expected === 'string'
                  ? 'one group goes across: group_by: [category, sold_on:month], columns: sold_on'
                  : own(SHAPE_HINTS, key),
            },
          );
        }
        break;
      case 'invalid_value': {
        const allowed = issue.values.map(String);
        src.diag(
          'SD013',
          path,
          `'${String(input)}' not allowed in '${key}'; expected ${allowed.join('|')}`,
          {
            hint:
              key === 'currency'
                ? `leave it out here${/^[A-Z]{3}$/.test(String(input)) ? ` and write currency: ${String(input)} in app.yaml` : ': money is in the currency of app.yaml'}; several currencies: schema`
                : didYouMean(String(input), allowed),
          },
        );
        break;
      }
      case 'invalid_format':
        if (['object', 'app', 'to', 'roles', 'renamed_from'].includes(key)) {
          src.diag('SD014', path, `invalid name '${String(input)}'`);
        } else {
          src.diag('SD012', path, `'${key}' has invalid format '${String(input)}'`, {
            hint:
              key === 'fetch'
                ? fetchHint(String(input))
                : (own(FORMAT_HINTS, key) ?? own(UNION_HINTS, key)),
          });
        }
        break;
      case 'too_small':
      case 'too_big': {
        const op = issue.code === 'too_small' ? '>=' : '<=';
        const lim = issue.code === 'too_small' ? issue.minimum : issue.maximum;
        const what =
          issue.origin === 'string' ? 'length' : issue.origin === 'array' ? 'item count' : 'value';
        if (issue.origin === 'string' && ['object', 'app', 'to', 'renamed_from'].includes(key)) {
          src.diag('SD014', path, `invalid name '${String(input)}'`);
        } else {
          src.diag('SD015', path, `'${key}' ${what} must be ${op} ${String(lim)}`);
        }
        break;
      }
      case 'invalid_union': {
        // The map form was used and something in it is wrong: say what, not only which key.
        const inside = isPlainObject(input)
          ? issue.errors.filter(
              (e) => e.length > 0 && e.every((i) => i.path.length > 0 && i.code !== 'invalid_key'),
            )
          : [];
        if (inside.length === 1) {
          report(src, inside[0]!, path, (r) => keysAt([...rel, ...r]));
          break;
        }
        src.diag('SD012', path, `invalid value for '${key}'`, { hint: own(UNION_HINTS, key) });
        break;
      }
      default:
        src.diag('SD012', path, `invalid value for '${key}'`, {
          hint: own(UNION_HINTS, key) ?? issue.message,
        });
    }
  }
}
