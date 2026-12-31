// SPDX-License-Identifier: AGPL-3.0-or-later
/** Studio: rules between the fields of a record (`checks`, D-283), as rows and ops. */
import { isMap, isNode, isSeq, LineCounter, parseDocument, type Scalar } from 'yaml';
import { humanize } from '@specdesk/spec/browser';
import { nameFrom, plainText, textMap, type FieldRow, type PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export interface RuleRow {
  name: string;
  must: string;
  /** Its words by language. */
  message: Record<string, string>;
  /** Where the words stand; '' is the first field of the rule. */
  field: string;
  /** What the check says about it. */
  problems: StudioDiagnostic[];
  /** About other records (faz-40/01b): its keys, which the studio keeps as they are. */
  others?: { none: string; where: string; on?: string[] };
}
export const RULE_SETTINGS = ['must', 'message', 'field'] as const;

const str = (v: unknown): string => (typeof v === 'string' || typeof v === 'number' ? `${v}` : '');

export function rulesOf(text: string, diagnostics: StudioDiagnostic[] = []): RuleRow[] {
  const lines = new LineCounter();
  const map = parseDocument(text, { lineCounter: lines }).get('checks', true);
  if (!isMap(map)) return [];
  const line = (offset: number | undefined) => lines.linePos(offset ?? 0).line;
  const problems = new Map(
    map.items.map((p) => {
      const key = p.key as Scalar<string>;
      const from = line(key.range?.[0]);
      const to = line((isNode(p.value) ? p.value : key).range?.[1]);
      return [key.value, diagnostics.filter((d) => d.line >= from && d.line <= to)];
    }),
  );
  return Object.entries(map.toJSON() as Record<string, Record<string, unknown> | null>).map(
    ([name, c]) => ({
      name,
      must: str(c?.['must']),
      message: textMap(c?.['message'] as string | Record<string, string> | undefined),
      field: str(c?.['field']),
      problems: problems.get(name) ?? [],
      ...(c?.['none'] === undefined
        ? {}
        : {
            others: {
              none: str(c['none']),
              where: str(c['where']),
              ...(Array.isArray(c['on']) ? { on: c['on'].map(String) } : {}),
            },
          }),
    }),
  );
}

/** Ops for one rule; without `next` it goes, and the last one takes the key along. */
export function ruleOps(all: RuleRow[], name: string, next?: RuleRow): PatchOp[] {
  if (!next) return [{ at: all.length > 1 ? `checks.${name}` : 'checks', remove: true }];
  const set = {
    ...(next.others ?? { must: next.must.trim() }),
    message: plainText(next.message) ?? '',
    ...(next.field ? { field: next.field } : {}),
  };
  return [all.length ? { at: `checks.${name}`, set } : { at: 'checks', set: { [name]: set } }];
}

/** Another name. Nothing when it is taken or no name. */
export function ruleNameOps(all: RuleRow[], name: string, label: string): PatchOp[] {
  const next = nameFrom(label);
  return !next || all.some((c) => c.name === next) ? [] : [{ at: `checks.${name}`, rename: next }];
}

export const RULE_OPS = ['>=', '>', '<=', '<', '=', '!='] as const;
export type RuleOp = (typeof RULE_OPS)[number];
/** A rule of two sides, which the pickers show; the right one may be `today()` or `now()`. */
export interface Sides {
  left: string;
  op: RuleOp;
  right: string;
}
const WORDS = new Set(['null', 'true', 'false', 'and', 'or', 'not']);

/** The two sides of a formula; undefined for one the pickers cannot show. */
export function sidesOf(must: string): Sides | undefined {
  const m = /^\s*([a-z]\w*)\s*(>=|<=|!=|==|=|<|>)\s*([a-z]\w*|today\(\)|now\(\))\s*$/.exec(must);
  if (!m || WORDS.has(m[1]!) || WORDS.has(m[3]!)) return undefined;
  return { left: m[1]!, op: (m[2] === '==' ? '=' : m[2]) as RuleOp, right: m[3]! };
}
export const mustOf = (s: Sides): string => `${s.left} ${s.op} ${s.right}`;

type Side = Pick<FieldRow, 'name' | 'type' | 'settings'>;
/** What is compared with what: times, numbers, texts and links to the same object. */
export function familyOf(f: Side | undefined): string {
  if (!f) return '';
  if (f.type === 'date' || f.type === 'datetime') return 'time';
  if (f.type === 'int' || f.type === 'decimal' || f.type === 'money') return 'number';
  if (f.type === 'text' || f.type === 'select') return 'text';
  return f.type === 'link' ? `link ${f.settings['to'] ?? ''}` : '';
}
/** Larger and smaller make sense for times and numbers only. */
export const opsFor = (family: string): RuleOp[] =>
  family === 'time' || family === 'number' ? [...RULE_OPS] : ['=', '!='];

/** What can stand on the right of a field. */
export function rightsFor(left: string, fields: Side[]): string[] {
  const f = fields.find((x) => x.name === left);
  const family = familyOf(f);
  if (!family) return [];
  const peers = fields.filter((x) => x.name !== left && familyOf(x) === family).map((x) => x.name);
  return family === 'time' ? [...peers, f!.type === 'date' ? 'today()' : 'now()'] : peers;
}
/** Fields that can stand on the left: those with something to compare with. */
export const leftsFor = (fields: Side[]): string[] =>
  fields.map((f) => f.name).filter((n) => rightsFor(n, fields).length);

/** Another left side keeps what still fits. */
export function withLeft(s: Sides, left: string, fields: Side[]): Sides {
  const rights = rightsFor(left, fields);
  const ops = opsFor(familyOf(fields.find((f) => f.name === left)));
  return {
    left,
    op: ops.includes(s.op) ? s.op : '!=',
    right: rights.includes(s.right) ? s.right : (rights[0] ?? s.right),
  };
}

/** The first rule to propose: the later of two times is not before the earlier one. */
export function firstSides(fields: Side[]): Sides | undefined {
  for (const family of ['time', 'number']) {
    const [a, b] = fields.filter((f) => familyOf(f) === family);
    if (a && b) return { left: b.name, op: family === 'time' ? '>=' : '<=', right: a.name };
  }
  const left = leftsFor(fields)[0];
  return left ? withLeft({ left, op: '>=', right: '' }, left, fields) : undefined;
}

/** The label of a field in a language, or its name in words. */
export function fieldWords(text: string, field: string, lang: string): string {
  const label = parseDocument(text).getIn(['fields', field, 'label']) as unknown;
  const by = textMap(
    isMap(label) ? (label.toJSON() as Record<string, string>) : (label as string | undefined),
  );
  return by[lang] ?? Object.values(by)[0] ?? humanize(field);
}

/** A name nobody has yet: `ends_at_starts_at`, `ends_at_starts_at_2`. */
export function newRuleName(all: RuleRow[], must: string): string {
  const base = refsOf(must).slice(0, 2).join('_').replaceAll('.', '_') || 'rule';
  let name = base;
  for (let i = 2; all.some((c) => c.name === name); i++) name = `${base}_${i}`;
  return name;
}

/** Texts in quotes, or names that are not called. */
const TOKEN = /'[^']*'|"[^"]*"|[A-Za-z_]\w*(?:\.\w+)*(?!\w|\s*\()/g;
const isRef = (x: string) => !/^['"]/.test(x) && !WORDS.has(x);
/** The fields a formula reads, as written: `qty`, `lines.qty`. */
export const refsOf = (must: string): string[] => [
  ...new Set((must.match(TOKEN) ?? []).filter(isRef)),
];
const reads = (ref: string, field: string) => ref === field || ref.startsWith(`${field}.`);

const namesIt = (c: RuleRow, field: string) => c.others?.where.includes(`{${field}}`) === true;
/** What it asks, as a line. */
export const ruleAsks = (c: RuleRow): string =>
  c.others
    ? `none ${c.others.none} where ${c.others.where}${c.others.on ? ` on ${c.others.on.join(', ')}` : ''}`
    : c.must;

/**
 * The rules follow a field (or a column of a table) that is renamed; one that reads a field that
 * goes, goes as well. `lost` names those.
 */
export function followRules(all: RuleRow[], ops: PatchOp[]): { ops: PatchOp[]; lost: string[] } {
  const out: PatchOp[] = [];
  const lost: string[] = [];
  let rows = all;
  for (const op of ops) {
    const m = /^fields\.(\w+)(?:\.fields\.(\w+))?$/.exec(op.at);
    if (!m || (!op.rename && !op.remove)) continue;
    const field = m[2] ? `${m[1]}.${m[2]}` : m[1]!;
    const to = m[2] ? `${m[1]}.${op.rename}` : (op.rename ?? '');
    for (const c of rows) {
      const hit = refsOf(c.must).some((r) => reads(r, field)) || namesIt(c, field);
      if (!hit && c.field !== field) continue;
      const next = op.rename
        ? {
            ...c,
            must: c.must.replace(TOKEN, (x) =>
              isRef(x) && reads(x, field) ? to + x.slice(field.length) : x,
            ),
            field: c.field === field ? to : c.field,
            ...(c.others
              ? {
                  others: {
                    ...c.others,
                    where: c.others.where.replaceAll(`{${field}}`, `{${to}}`),
                  },
                }
              : {}),
          }
        : hit
          ? undefined
          : { ...c, field: '' };
      out.push(...ruleOps(rows, c.name, next));
      if (!next) lost.push(c.name);
      rows = next ? rows.map((x) => (x === c ? next : x)) : rows.filter((x) => x !== c);
    }
  }
  return { ops: out, lost };
}

/** The rules as text, for `render --text`. */
export function renderRules(rows: RuleRow[], lang: string): string {
  return rows.length
    ? [
        'rules:',
        ...rows.map(
          (c) =>
            `  ${c.name}: ${ruleAsks(c)}${c.field ? ` at ${c.field}` : ''} — ${c.message[lang] ?? Object.values(c.message)[0] ?? ''}`,
        ),
      ].join('\n')
    : '';
}

/** Fields unique together (D-306), with what the check says about their line. */
export interface UniqueRow {
  fields: string[];
  problems: StudioDiagnostic[];
}

export function uniqueOf(text: string, diagnostics: StudioDiagnostic[] = []): UniqueRow[] {
  const lines = new LineCounter();
  const list = parseDocument(text, { lineCounter: lines }).get('unique', true);
  if (!isSeq(list)) return [];
  const json = list.toJSON() as unknown[];
  const starts = list.items.map(
    (n) => lines.linePos((isNode(n) ? n.range?.[0] : undefined) ?? 0).line,
  );
  return json.map((g, i) => ({
    fields: (Array.isArray(g) ? g : [g]).map(String),
    // Lists on one line: its messages stand at the first of them.
    problems: diagnostics.filter(
      (d) => d.code === 'SD059' && d.line === starts[i] && starts.indexOf(d.line) === i,
    ),
  }));
}

export const uniqueOps = (groups: string[][]): PatchOp[] => [
  groups.length ? { at: 'unique', set: groups } : { at: 'unique', remove: true },
];

/** Fields that can stand in such a group. */
export const togetherFields = (fields: FieldRow[]): string[] =>
  fields
    .filter(
      (f) =>
        !['table', 'multiselect', 'attachment', 'longtext'].includes(f.type) &&
        !f.unique &&
        !f.settings['live'] &&
        !f.settings['count'] &&
        !f.settings['sum'],
    )
    .map((f) => f.name);

/** Two fields to begin with: what is taken and when, else the first two; none when all is there. */
export function firstTogether(fields: FieldRow[], groups: string[][]): string[] | undefined {
  const names = togetherFields(fields);
  const of = (types: string[]) =>
    names.filter((n) => types.includes(fields.find((f) => f.name === n)!.type));
  const pairs = [...of(['link']), ...names].flatMap((a) =>
    [...of(['date', 'datetime']), ...names].map((b) => [a, b]),
  );
  const key = (g: string[]) => [...g].sort().join();
  const had = new Set(groups.map(key));
  return pairs.find(([a, b]) => a !== b && !had.has(key([a!, b!])));
}

/**
 * The groups follow a field that is renamed. One that loses a field goes: without it the rest
 * would be asked for more than before.
 */
export function followUnique(text: string, ops: PatchOp[]): { ops: PatchOp[]; lost: string[] } {
  const before = uniqueOf(text).map((g) => g.fields);
  let groups = before;
  const lost: string[] = [];
  for (const op of ops) {
    const field = /^fields\.(\w+)$/.exec(op.at)?.[1];
    if (!field || (!op.rename && !op.remove)) continue;
    if (op.rename) groups = groups.map((g) => g.map((n) => (n === field ? op.rename! : n)));
    else {
      lost.push(...groups.filter((g) => g.includes(field)).map((g) => g.join(' + ')));
      groups = groups.filter((g) => !g.includes(field));
    }
  }
  return { ops: JSON.stringify(groups) === JSON.stringify(before) ? [] : uniqueOps(groups), lost };
}

/** The groups as text, for `render --text`. */
export const renderUnique = (rows: UniqueRow[]): string =>
  rows.map((g) => `unique together: ${g.fields.join(' + ')}`).join('\n');
