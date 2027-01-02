// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio object editor (Phase 7/03a): the field table read from an object file's text, and the
 * `spec_patch` ops an edit becomes. The server applies the ops (same patcher as MCP, D-091), so
 * the browser only reads YAML.
 */
import { LineCounter, isMap, isPair, isScalar, isSeq, parseDocument, type Node } from 'yaml';
import { exprTypeOf, type Field, type ObjectDef } from '@specdesk/spec/browser';
import { label as i18nLabel, type Lang } from '../i18n.js';
import type { StudioDiagnostic } from './studio.js';

export interface PatchOp {
  at: string;
  set?: unknown;
  remove?: boolean;
  /** Rename the map key at `at` in place. */
  rename?: string;
  /** Move the item at `at` by this many places. */
  move?: number;
}

/** Of a field that counts or sums linked records (D-279), beside `count`. */
const ROLLUP = ['sum', 'via', 'where'] as const;
/** Type settings the editor shows, by field type; `computed` and `fetch` apply to all but table. */
export const TYPE_SETTINGS: Record<string, readonly string[]> = {
  text: ['max_length', 'format', 'pattern', 'pattern_message', 'code', 'sample'],
  longtext: ['sample'],
  int: ['count', ...ROLLUP, 'min', 'max', 'gt', 'lt', 'sample'],
  decimal: [...ROLLUP, 'min', 'max', 'gt', 'lt', 'precision', 'scale', 'format', 'sample'],
  money: [...ROLLUP, 'min', 'max', 'gt', 'lt', 'currency', 'sample'],
  select: ['options'],
  multiselect: ['options'],
  link: ['to', 'filter', 'belongs'],
  attachment: ['accept', 'max_size', 'multiple'],
};
const COMMON_SETTINGS = ['computed', 'fetch', 'live', 'refetch', 'index', 'widget'] as const;
/** Settings of every type. */
const SHOW_SETTINGS = ['description', 'readonly', 'hidden', 'personal', 'copy'] as const;
/** Roles that may see and set a field (D-196). */
const ROLE_SETTINGS = ['read', 'write'] as const;
/** Settings written as `a|b|c` lists. */
const LIST_SETTINGS = new Set(['accept', 'read', 'write', 'sample']);
const NUMBER_SETTINGS = new Set(['max_length', 'min', 'max', 'gt', 'lt', 'precision', 'scale']);
/** Settings typed in a form of their own, by the form's name (studio-coverage.test.ts). */
export const FIELD_TEXT_FORMS: Record<string, string> = {
  computed: 'formula',
  max_size: 'size',
  pattern: 'pattern',
  naming: 'naming',
  // Only where the linked object is not known (faz-21/05).
  filter: 'condition',
  where: 'condition',
};
/** Settings that are true or false. */
export const FLAG_SETTINGS = new Set([
  'live',
  'refetch',
  'belongs',
  'multiple',
  'readonly',
  'hidden',
  'index',
  'personal',
  'copy',
]);

/** Whether the spec lets a field of this type have the column's key. */
export const hasColumn = (type: string, key: 'unique' | 'default'): boolean =>
  type !== 'table' &&
  !(key === 'unique' && type === 'multiselect') &&
  !(key === 'default' && (type === 'link' || type === 'attachment'));

/** Settings keys of a field type, in display order. */
export const settingsOf = (type: string, column = false): string[] =>
  // Components show top-level fields only.
  allSettings(type).filter(
    (k) => !(column && ['widget', 'live', 'belongs', 'count', 'sum', 'via', 'where'].includes(k)),
  );
const allSettings = (type: string): string[] =>
  type === 'table'
    ? [...SHOW_SETTINGS, ...ROLE_SETTINGS]
    : type === 'attachment'
      ? [...TYPE_SETTINGS['attachment']!, ...SHOW_SETTINGS, ...ROLE_SETTINGS]
      : [
          ...(TYPE_SETTINGS[type] ?? []),
          ...COMMON_SETTINGS.filter(
            (k) => type !== 'multiselect' || (k !== 'computed' && k !== 'index'),
          ),
          ...SHOW_SETTINGS,
          ...ROLE_SETTINGS,
        ];

/** A label as the studio edits it in one language (D-116). */
export interface LabelText {
  /** Label in the current language; '' when it has none. */
  label: string;
  /** The label is a `{en, tr}` map, so edits go to `label.<lang>`. */
  labelMap: boolean;
  /** A label is written, but not in the current language. */
  labelMissing: boolean;
  /** What people see instead: the plain string, English or another language. */
  labelFallback: string;
}

/**
 * The language of texts written as a plain string: the app's first one (D-237). Kept here and
 * not passed along, as every function that reads or writes a text would have to take it.
 */
let plain = 'en';
export function setPlainLang(lang: string | undefined): void {
  plain = lang ?? 'en';
}
/** A label by language, whichever way it is written. */
export const textMap = (l: string | Record<string, string> | undefined): Record<string, string> =>
  typeof l === 'object' ? l : l ? { [plain]: l } : {};
/** A label as it is written: a plain string when it has the app's first language only. */
export function plainText(
  map: Record<string, string>,
): string | Record<string, string> | undefined {
  const by = Object.fromEntries(Object.entries(map).filter(([, v]) => v));
  const keys = Object.keys(by);
  return !keys.length ? undefined : keys.length === 1 && keys[0] === plain ? by[plain] : by;
}

/** A text of a notice as the studio shows it in `lang`, and with a new one in that language. */
export type NoticeText = string | Record<string, string>;
export const noticeText = (x: NoticeText, lang: Lang): string => i18nLabel(textMap(x), lang);
export const withNoticeText = (x: NoticeText, value: string, lang: Lang): NoticeText =>
  plainText({ ...textMap(x), [lang]: value }) ?? '';
/** As it is in the file. */
export const readNoticeText = (x: unknown): NoticeText =>
  x && typeof x === 'object' ? (x as Record<string, string>) : String(x ?? '');

/** A label of the served model by language: there a plain string is under `en`. */
export const servedText = (l: Record<string, string>): Record<string, string> =>
  Object.keys(l).join() === 'en' ? { [plain]: l['en']! } : l;

/** Reads a YAML label node for `lang`. */
export function labelText(lbl: unknown, lang: Lang): LabelText {
  if (isMap(lbl)) {
    const own = scalarText(lbl.get(lang, true));
    const json = lbl.toJSON() as Record<string, unknown>;
    const other = scalarText(lbl.get('en', true)) || String(Object.values(json)[0] ?? '');
    return { label: own, labelMap: true, labelMissing: !own, labelFallback: own || other };
  }
  const said = scalarText(lbl);
  if (lang === plain || !said)
    return { label: said, labelMap: false, labelMissing: false, labelFallback: said };
  return { label: '', labelMap: false, labelMissing: true, labelFallback: said };
}

/** Ops that set the label at `at` to `value` in `lang`; a plain string in another one becomes a map. */
export function labelOps(at: string, cur: LabelText, value: string, lang: Lang): PatchOp[] {
  const v = value.trim();
  if (v === cur.label) return [];
  if (cur.labelMap)
    return [v ? { at: `${at}.${lang}`, set: v } : { at: `${at}.${lang}`, remove: true }];
  if (lang === plain || !cur.labelFallback)
    return [
      !v ? { at, remove: true } : lang === plain ? { at, set: v } : { at, set: { [lang]: v } },
    ];
  return [{ at, set: v ? { [plain]: cur.labelFallback, [lang]: v } : cur.labelFallback }];
}

export interface FieldRow extends LabelText {
  name: string;
  /** Where the field is in the file: `fields.lines.fields.qty`. */
  path: string;
  /** Name with its table's: `lines.qty`. */
  ref: string;
  /** Columns of a child table. */
  children: FieldRow[];
  type: string;
  required: boolean;
  unique: boolean;
  /** Default as text; '' when none. */
  default: string;
  /** Type settings as text (options as `a|b|c`), by key; '' when unset. */
  settings: Record<string, string>;
  /** What a text that does not fit the pattern is told, in the language of the studio. */
  patternWords: LabelText;
  /** Options as written (string or `{value, label}`), so edits keep their labels. */
  optionItems: unknown[];
  renamedFrom: string;
  /** First and last line (1-based) of the field in the file. */
  line: number;
  endLine: number;
  /** Check messages that point into the field's lines. */
  problems: StudioDiagnostic[];
}

export type FieldEdit = Partial<
  Pick<FieldRow, 'type' | 'label' | 'required' | 'unique' | 'default'>
>;

/** Field types a new field can have (the spec's scalar types). */
export const FIELD_TYPES = [
  'text',
  'longtext',
  'int',
  'decimal',
  'money',
  'bool',
  'date',
  'datetime',
  'select',
  'multiselect',
  'link',
  'attachment',
  'table',
] as const;

const NAME_RE = /^[a-z][a-z0-9_]*$/;

export const optionValue = (o: unknown): string =>
  o !== null && typeof o === 'object' ? String((o as { value?: unknown }).value ?? '') : String(o);

function scalarText(n: unknown): string {
  return isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
}

/** A list as `a|b`, one value as it is. */
const listText = (v: unknown): string =>
  isSeq(v) ? (v.toJSON() as unknown[]).map(String).join('|') : scalarText(v);
/** A default that is worked out (D-382). */
export const isFormula = (text: string): boolean => text.startsWith('=');

const listOf = (text: string): string[] =>
  text
    .split('|')
    .map((x) => x.trim())
    .filter(Boolean);

/** Fields of an object file, with their lines; `error` when the text does not parse. */
export function objectFields(
  text: string,
  lang: Lang = 'en',
  diagnostics: StudioDiagnostic[] = [],
): { rows: FieldRow[]; error?: string } {
  const lc = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lc });
  if (doc.errors.length) return { rows: [], error: doc.errors[0]!.message.split('\n')[0]! };
  return { rows: fieldRows(doc.get('fields', true), lc, lang, diagnostics) };
}

/** Rows of a `fields` map; those of a child table carry its row's path and ref. */
function fieldRows(
  fields: unknown,
  lc: LineCounter,
  lang: Lang,
  diagnostics: StudioDiagnostic[],
  table?: { path: string; ref: string },
): FieldRow[] {
  if (!isMap(fields)) return [];
  const rows: FieldRow[] = [];
  for (const pair of fields.items) {
    if (!isPair(pair) || !isScalar(pair.key)) continue;
    const key = pair.key as Node;
    const value = pair.value as Node | null;
    const start = key.range?.[0] ?? 0;
    const end = value?.range?.[1] ?? key.range?.[1] ?? start;
    const line = lc.linePos(start).line;
    // The value's end offset sits after its last newline for block maps; step back one.
    const endLine = Math.max(line, lc.linePos(Math.max(start, end - 1)).line);
    const get = (k: string) => (isMap(value) ? value.get(k, true) : undefined);
    const lbl = labelText(get('label'), lang);
    const name = String(key.toJSON());
    const path = `${table ? `${table.path}.` : ''}fields.${name}`;
    const ref = table ? `${table.ref}.${name}` : name;
    // `qty: int` is short for `qty: { type: int }`.
    const type = scalarText(isMap(value) ? get('type') : value);
    const opts = get('options');
    const optionItems = isSeq(opts) ? (opts.toJSON() as unknown[]) : [];
    const settings: Record<string, string> = {};
    for (const k of settingsOf(type, Boolean(table)))
      settings[k] =
        k === 'options'
          ? optionItems.map(optionValue).join('|')
          : LIST_SETTINGS.has(k)
            ? listText(get(k))
            : scalarText(get(k));
    const patternWords = labelText(get('pattern_message'), lang);
    if ('pattern_message' in settings) settings['pattern_message'] = patternWords.labelFallback;
    rows.push({
      name,
      path,
      patternWords,
      ref,
      children:
        type === 'table' && !table
          ? fieldRows(get('fields'), lc, lang, diagnostics, { path, ref })
          : [],
      type,
      ...lbl,
      required: scalarText(get('required')) === 'true',
      unique: scalarText(get('unique')) === 'true',
      default: listText(get('default')),
      settings,
      optionItems,
      renamedFrom: scalarText(get('renamed_from')),
      line,
      endLine,
      problems: diagnostics.filter((d) => d.line >= line && d.line <= endLine),
    });
  }
  return rows;
}

/** Rows of a served object, for the fields that are not in a file of the app (packages). */
export function modelRows(def: ObjectDef, lang: Lang = 'en'): FieldRow[] {
  const row = (x: Field, table?: { path: string; ref: string }): FieldRow => {
    const path = `${table ? `${table.path}.` : ''}fields.${x.name}`;
    const ref = table ? `${table.ref}.${x.name}` : x.name;
    const text = i18nLabel(x.label, lang);
    return {
      name: x.name,
      path,
      ref,
      children: (x.fields ?? []).map((c) => row(c, { path, ref })),
      type: x.type,
      label: text,
      labelMap: true,
      labelMissing: false,
      labelFallback: text,
      required: x.required === true,
      unique: false,
      default: '',
      settings: {
        ...(x.options ? { options: x.options.map((o) => o.value).join('|') } : {}),
        ...(x.to ? { to: x.to } : {}),
      },
      patternWords: labelText(undefined, lang),
      optionItems: x.options ?? [],
      renamedFrom: '',
      line: 0,
      endLine: 0,
      problems: [],
    };
  };
  return def.fields.map((x) => row(x));
}

/** Every field with its table's columns after it. */
export const allRows = (rows: FieldRow[]): FieldRow[] =>
  rows.flatMap((r) => [r, ...allRows(r.children)]);

/** Names the field has in `saved` refs: a column's table may be renamed in the draft. */
export const wasSaved = (saved: Set<string>, row: FieldRow, table?: FieldRow): boolean =>
  table
    ? [table.name, table.renamedFrom].some((x) => saved.has(`${x}.${row.name}`))
    : saved.has(row.name);

/** Refs of all fields, and `<table>.<field>=<option>` of their options (table '' for none). */
export const savedNames = (rows: FieldRow[]): Set<string> =>
  new Set(
    allRows(rows).flatMap((r) => [
      r.ref,
      ...r.optionItems.map((o) => `${r.ref === r.name ? '.' : ''}${r.ref}=${optionValue(o)}`),
    ]),
  );

/** `<link>.<field>` a field can copy: fields of its kind behind the links beside it (D-067). */
export function fetchable(row: FieldRow, siblings: FieldRow[], objects: ObjectDef[]): string[] {
  const kind = (type: string) => (type === 'multiselect' ? type : exprTypeOf(type));
  const scope = (r: FieldRow) => r.ref.slice(0, -r.name.length);
  return siblings
    .filter((l) => l.type === 'link' && l.name !== row.name && scope(l) === scope(row))
    .flatMap((l) => {
      const fits = (object: string | undefined, path: string) =>
        (objects.find((o) => o.name === object)?.fields ?? [])
          .filter((f) => f.type !== 'table' && kind(f.type) === kind(row.type))
          .map((f) => `${path}.${f.name}`);
      const to = l.settings['to'];
      const next = objects.find((o) => o.name === to)?.fields.filter((f) => f.type === 'link');
      return [
        ...fits(to, l.name),
        ...(next ?? []).flatMap((f) => fits(f.to, `${l.name}.${f.name}`)),
      ];
    });
}

/** A field of a linked record as the pickers offer it (D-285). */
export interface FarRow {
  /** `course.name`, `session.course.name`. */
  ref: string;
  field: Field;
  /** `Session › Course › Name`. */
  text: string;
}

/** Fields behind the links: single values, over one or two links. */
export function farRows(
  links: readonly { name: string; to: string; text: string }[],
  objects: readonly ObjectDef[],
  lang: Lang,
  depth = 2,
): FarRow[] {
  const over = (path: string, text: string, to: string | undefined, left: number): FarRow[] =>
    (objects.find((o) => o.name === to)?.fields ?? [])
      .filter((f) => !['table', 'attachment'].includes(f.type))
      .flatMap((field) => {
        const own = {
          ref: `${path}.${field.name}`,
          field,
          text: `${text} › ${i18nLabel(field.label, lang)}`,
        };
        const next = field.type === 'link' && left > 1;
        return [own, ...(next ? over(own.ref, own.text, field.to, left - 1) : [])];
      });
  return links.flatMap((l) => over(l.name, l.text, l.to, depth));
}

/** What a field of `object` can count or sum, and the links that lead here (D-279). */
export function countable(
  row: FieldRow,
  object: string,
  objects: ObjectDef[],
): { count: string[]; sum: string[]; via: string[]; counted?: ObjectDef } {
  const linksOf = (o: ObjectDef) => o.fields.filter((f) => f.type === 'link' && f.to === object);
  const near = objects.filter((o) => linksOf(o).length);
  const fits = row.type === 'decimal' ? ['decimal', 'int'] : [row.type];
  const name = (row.settings['sum'] || row.settings['count'] || '').split('.')[0];
  const counted = objects.find((o) => o.name === name);
  return {
    count: near.map((o) => o.name),
    sum: near.flatMap((o) =>
      o.fields
        .filter(
          (f) => fits.includes(f.type) && !f.rollup && !(o.name === object && f.name === row.name),
        )
        .map((f) => `${o.name}.${f.name}`),
    ),
    via: counted ? linksOf(counted).map((f) => f.name) : [],
    ...(counted ? { counted } : {}),
  };
}

/** Ops for `count` or `sum`: one goes instead of the other, and what belonged to the old one. */
export function countOps(row: FieldRow, key: 'count' | 'sum', value: string): PatchOp[] {
  const ops = settingOps(row, key, value);
  if (!ops.length) return [];
  const drop = (k: string): PatchOp[] =>
    row.settings[k] ? [{ at: `${row.path}.${k}`, remove: true }] : [];
  const other = key === 'count' ? 'sum' : 'count';
  const old = (row.settings['sum'] || row.settings['count'] || '').split('.')[0];
  const same = old === value.split('.')[0];
  return [
    ...ops,
    ...(value ? drop(other) : []),
    ...(same ? [] : [...drop('via'), ...drop('where')]),
  ];
}

/** A default typed for the field's type: numbers and booleans stay numbers and booleans. */
function typedDefault(type: string, text: string): unknown {
  if (type === 'multiselect') return listOf(text);
  if (type === 'bool' && (text === 'true' || text === 'false')) return text === 'true';
  if ((type === 'int' || type === 'decimal' || type === 'money') && /^-?\d+(\.\d+)?$/.test(text))
    return Number(text);
  return text;
}

/** Patch ops that turn `row` into `row + edit` (only what changed). */
export function editOps(row: FieldRow, edit: FieldEdit, lang: Lang = 'en'): PatchOp[] {
  const at = (k: string) => `${row.path}.${k}`;
  const ops: PatchOp[] = [];
  if (edit.type !== undefined && edit.type !== row.type) {
    ops.push({ at: at('type'), set: edit.type });
    // `percent` is of decimals, the other formats are of texts.
    if (row.settings['format']) ops.push({ at: at('format'), remove: true });
    // One option or a list of them: a default is written as its type wants it.
    if (row.default && (edit.type === 'multiselect' || row.type === 'multiselect'))
      ops.push({
        at: at('default'),
        ...(isFormula(row.default)
          ? { remove: true }
          : edit.type === 'multiselect'
            ? { set: listOf(row.default) }
            : edit.type === 'select'
              ? { set: listOf(row.default)[0] }
              : { remove: true }),
      });
  }
  if (edit.label !== undefined) ops.push(...labelOps(at('label'), row, edit.label, lang));
  for (const k of ['required', 'unique'] as const)
    if (edit[k] !== undefined && edit[k] !== row[k])
      ops.push(edit[k] ? { at: at(k), set: true } : { at: at(k), remove: true });
  if (edit.default !== undefined && edit.default !== row.default) {
    const text = edit.default.trim();
    const type = edit.type ?? row.type;
    ops.push(
      text
        ? { at: at('default'), set: typedDefault(type, text) }
        : { at: at('default'), remove: true },
    );
  }
  return ops;
}

/** File types the studio offers by name; what is not among them is typed (faz-21/05). */
export const FILE_KINDS = {
  image: ['image/*'],
  pdf: ['.pdf'],
  word: ['.doc', '.docx'],
  excel: ['.xls', '.xlsx', '.csv'],
  video: ['video/*'],
  audio: ['audio/*'],
} as const satisfies Record<string, readonly string[]>;
export type FileKind = keyof typeof FILE_KINDS;

/** An `accept` setting as the kinds it holds and the rest as text. */
export function fileKinds(accept: string): { kinds: FileKind[]; rest: string } {
  const all = listOf(accept);
  const kinds = (Object.keys(FILE_KINDS) as FileKind[]).filter((k) =>
    FILE_KINDS[k].every((e) => all.includes(e)),
  );
  const named = kinds.flatMap((k): string[] => [...FILE_KINDS[k]]);
  return { kinds, rest: all.filter((e) => !named.includes(e)).join(', ') };
}

/** The `accept` setting for picked kinds and typed entries. */
export const acceptText = (kinds: readonly FileKind[], rest: string): string =>
  [
    ...new Set([
      ...kinds.flatMap((k): string[] => [...FILE_KINDS[k]]),
      ...rest.split(/[\s,|]+/).filter(Boolean),
    ]),
  ].join('|');

/** Ops for one type setting; lists are `a|b|c`. */
export function settingOps(row: FieldRow, key: string, text: string): PatchOp[] {
  const at = `${row.path}.${key}`;
  const v = text.trim();
  if (v === (row.settings[key] ?? '')) return [];
  if (!v)
    return [
      { at, remove: true },
      // Words for a pattern that is gone.
      ...(key === 'pattern' && row.settings['pattern_message']
        ? [{ at: `${row.path}.pattern_message`, remove: true as const }]
        : []),
      // Without a source there is nothing to follow.
      ...(key === 'fetch'
        ? ['live', 'refetch']
            .filter((k) => row.settings[k])
            .map((k) => ({ at: `${row.path}.${k}`, remove: true as const }))
        : []),
    ];
  if (LIST_SETTINGS.has(key))
    return [
      {
        at,
        set: listOf(v).map((x) => (key === 'sample' ? typedDefault(row.type, x) : x)),
      },
    ];
  if (FLAG_SETTINGS.has(key) && (v === 'true' || v === 'false')) return [{ at, set: v === 'true' }];
  if (NUMBER_SETTINGS.has(key) && /^-?\d+(\.\d+)?$/.test(v)) return [{ at, set: Number(v) }];
  return [{ at, set: v }];
}

/** An option of a select field as the studio edits it (faz-19/02). */
export interface OptionRow {
  value: string;
  label: string;
  /** What people see without a label in the language. */
  labelFallback: string;
  /** Color meaning (D-203); '' = chosen from the value and the workflow. */
  tone: string;
}

type OptionMap = { value: string; label?: string | Record<string, string>; tone?: string };
const optionMap = (o: unknown): OptionMap =>
  o !== null && typeof o === 'object' ? (o as OptionMap) : { value: String(o) };

/** What the editor of options needs of a field, or of a signal (faz-33/04b). */
export type OptionsOwner = Pick<FieldRow, 'ref' | 'path' | 'optionItems' | 'default'>;

export function optionRows(row: OptionsOwner, lang: Lang = 'en'): OptionRow[] {
  return row.optionItems.map((item) => {
    const o = optionMap(item);
    const map = textMap(o.label);
    return {
      value: optionValue(item),
      label: map[lang] ?? '',
      labelFallback: map[plain] ?? map['en'] ?? Object.values(map)[0] ?? optionValue(item),
      tone: o.tone ?? '',
    };
  });
}

/** Ops that change option `i`'s label in `lang` or its tone; what is left bare is a plain value. */
export function optionOps(
  row: OptionsOwner,
  i: number,
  edit: { label?: string; tone?: string },
  lang: Lang = 'en',
): PatchOp[] {
  const cur = optionRows(row, lang)[i]!;
  const o = optionMap(row.optionItems[i]);
  const next: OptionMap = { ...o };
  if (edit.label !== undefined && edit.label.trim() !== cur.label) {
    const map = Object.fromEntries(
      Object.entries({ ...textMap(o.label), [lang]: edit.label.trim() }).filter(([, v]) => v),
    );
    const label = typeof o.label === 'object' && Object.keys(map).length ? map : plainText(map);
    if (label) next.label = label;
    else delete next.label;
  }
  if (edit.tone !== undefined && edit.tone !== cur.tone) {
    if (edit.tone) next.tone = edit.tone;
    else delete next.tone;
  }
  if (JSON.stringify(next) === JSON.stringify(o)) return [];
  const bare = next.label === undefined && next.tone === undefined;
  return [{ at: `${row.path}.options.${i}`, set: bare ? next.value : next }];
}

/**
 * Ops that make `items` the options of a select (added, renamed, moved or removed). The default
 * follows: `renamed` to its new value, or away with the option.
 */
export function optionListOps(
  row: OptionsOwner,
  items: unknown[],
  renamed?: { from: string; to: string },
): PatchOp[] | string {
  const values = items.map(optionValue);
  const twice = values.find((v, i) => values.indexOf(v) !== i);
  if (twice !== undefined) return `'${twice}' is an option already`;
  const at = `${row.path}.options`;
  const was = listOf(row.default);
  const now = was
    .map((v) => (v === renamed?.from ? renamed.to : v))
    .filter((v) => values.includes(v));
  return [
    items.length ? { at, set: items } : { at, remove: true },
    ...(isFormula(row.default) || was.join('|') === now.join('|')
      ? []
      : editOps(row as FieldRow, { default: now.join('|') })),
  ];
}

/** Ops that call option `i` `to`; its label and color stay. */
export function renameOptionOps(row: OptionsOwner, i: number, to: string): PatchOp[] | string {
  const from = optionValue(row.optionItems[i]);
  const v = to.trim();
  if (!v || v === from) return [];
  return optionListOps(
    row,
    row.optionItems.map((o, j) =>
      j !== i ? o : o !== null && typeof o === 'object' ? { ...o, value: v } : v,
    ),
    { from, to: v },
  );
}

/**
 * Ops that rename a field in place. A field already saved gets `renamed_from`, so the migration
 * renames its column and keeps the data.
 */
export function renameOps(
  rows: FieldRow[],
  row: FieldRow,
  to: string,
  saved: boolean,
): PatchOp[] | string {
  const n = to.trim();
  if (n === row.name) return [];
  if (!NAME_RE.test(n)) return 'use lower-case letters, digits and _ (start with a letter)';
  if (rows.some((r) => r.name === n)) return `'${n}' already exists`;
  const ops: PatchOp[] = [{ at: row.path, rename: n }];
  if (saved && !row.renamedFrom)
    ops.push({ at: `${row.path.slice(0, -row.name.length)}${n}.renamed_from`, set: row.name });
  return ops;
}

/** Move a field up (-1) or down (+1). */
export const moveOps = (row: FieldRow, by: number): PatchOp[] => [{ at: row.path, move: by }];

/** Object settings besides label and title field; `search` as `a|b`, `comments` '' or 'false', `repeat` '' or 'true'. */
export const OBJECT_SETTINGS = [
  'icon',
  'description',
  'naming',
  'search',
  'comments',
  'repeat',
] as const;
export type ObjectSetting = (typeof OBJECT_SETTINGS)[number];

export interface ObjectHead extends LabelText {
  titleField: string;
  settings: Record<ObjectSetting, string>;
  /** The fields that say the currency of a record's amounts and the day of its rate (D-248). */
  currency: Record<CurrencySetting, string>;
}
export const CURRENCY_SETTINGS = ['field', 'date'] as const;
export type CurrencySetting = (typeof CURRENCY_SETTINGS)[number];

/** The object's label, title field and settings. */
export function objectHead(text: string, lang: Lang = 'en'): ObjectHead {
  const doc = parseDocument(text);
  const currency = doc.get('currency', true);
  return {
    ...labelText(doc.get('label', true), lang),
    currency: Object.fromEntries(
      CURRENCY_SETTINGS.map((k) => [k, isMap(currency) ? scalarText(currency.get(k, true)) : '']),
    ) as Record<CurrencySetting, string>,
    titleField: scalarText(doc.get('title_field', true)),
    settings: Object.fromEntries(
      OBJECT_SETTINGS.map((k) => {
        const v = doc.get(k, true);
        return [k, isSeq(v) ? (v.toJSON() as unknown[]).map(String).join('|') : scalarText(v)];
      }),
    ) as Record<ObjectSetting, string>,
  };
}

/** Ops for the currency of records; without its field there is none. */
export function currencyOps(head: ObjectHead, key: CurrencySetting, value: string): PatchOp[] {
  if (value === head.currency[key]) return [];
  if (!value) return [{ at: key === 'field' ? 'currency' : 'currency.date', remove: true }];
  return head.currency.field
    ? [{ at: `currency.${key}`, set: value }]
    : [{ at: 'currency', set: { field: value } }];
}

/** Ops for a new field `currency` that holds the currency of a record. */
export function currencyFieldOps(own: string, others: readonly string[]): PatchOp[] {
  return [
    { at: 'fields.currency', set: { type: 'select', options: [own, ...others], default: own } },
    { at: 'currency', set: { field: 'currency' } },
  ];
}

/** A notice from a date of the record (D-252), as the studio edits it. */
export interface ReminderRow {
  name: string;
  date: string;
  when: 'before' | 'after';
  days: number;
  where: string;
  notify: { to: string; title: NoticeText }[];
}
export const REMINDER_SETTINGS = ['date', 'before', 'after', 'where', 'notify'] as const;

export function remindersOf(text: string): ReminderRow[] {
  const map = parseDocument(text).get('reminders', true);
  if (!isMap(map)) return [];
  return Object.entries(map.toJSON() as Record<string, Record<string, unknown> | null>).map(
    ([name, r]) => ({
      name,
      date: String(r?.['date'] ?? ''),
      when: r?.['after'] === undefined ? 'before' : 'after',
      days: Number(r?.['after'] ?? r?.['before'] ?? 0),
      where: String(r?.['where'] ?? ''),
      notify: (Array.isArray(r?.['notify']) ? r['notify'] : []).map(
        (n: { to?: unknown; title?: unknown }) => ({
          to: String(n.to ?? ''),
          title: readNoticeText(n.title),
        }),
      ),
    }),
  );
}

/** Ops for one reminder; without `next` it goes, and the last one takes the key along. */
export function reminderOps(all: ReminderRow[], name: string, next?: ReminderRow): PatchOp[] {
  if (!next) return [{ at: all.length > 1 ? `reminders.${name}` : 'reminders', remove: true }];
  const set = {
    date: next.date,
    [next.when]: next.days,
    ...(next.where.trim() ? { where: next.where.trim() } : {}),
    notify: next.notify,
  };
  return [
    all.length ? { at: `reminders.${name}`, set } : { at: 'reminders', set: { [name]: set } },
  ];
}

/** How long records are kept (D-270), as the studio edits it. */
export interface KeepRow {
  count: number;
  unit: 'days' | 'months' | 'years';
  after: string;
  then: 'erase' | 'delete';
  where: string;
}
export const KEEP_SETTINGS = ['after', 'for', 'then', 'where'] as const;
export const KEEP_UNIT_NAMES = ['days', 'months', 'years'] as const;
export const KEEP_THEN = ['erase', 'delete'] as const;

export function keepOf(text: string): KeepRow | undefined {
  const map = parseDocument(text).get('keep', true);
  if (!isMap(map)) return undefined;
  const k = map.toJSON() as Record<string, unknown>;
  const [n = '', unit = ''] = String(k['for'] ?? '').split(' ');
  return {
    count: Number(n) || 1,
    unit: KEEP_UNIT_NAMES.find((u) => u.startsWith(unit.replace(/s$/, '') || '-')) ?? 'years',
    after: String(k['after'] ?? ''),
    then: k['then'] === 'erase' ? 'erase' : 'delete',
    where: String(k['where'] ?? ''),
  };
}

/** Ops for the keeping time; without `next` it goes. */
export function keepOps(next?: KeepRow): PatchOp[] {
  if (!next) return [{ at: 'keep', remove: true }];
  const where = next.where.trim();
  return [
    {
      at: 'keep',
      set: {
        after: next.after,
        for: `${next.count} ${next.count === 1 ? next.unit.slice(0, -1) : next.unit}`,
        then: next.then,
        ...(where ? { where } : {}),
      },
    },
  ];
}

/** A new reminder: a week before the first date, to the first role. */
export function newReminder(all: ReminderRow[], date: string, to: string): ReminderRow {
  let name = `${date}_soon`;
  for (let i = 2; all.some((r) => r.name === name); i++) name = `${date}_soon_${i}`;
  const title = `{record_name}: {${date}}`;
  return { name, date, when: 'before', days: 7, where: '', notify: [{ to, title }] };
}

/** Ops for one object setting; comments are on unless the spec says false. */
export function objectSettingOps(head: ObjectHead, key: ObjectSetting, value: string): PatchOp[] {
  const v = value.trim();
  if (v === head.settings[key]) return [];
  if (!v || (key === 'comments' && v === 'true'))
    return head.settings[key] ? [{ at: key, remove: true }] : [];
  if (key === 'repeat') return [{ at: key, set: true }];
  if (key === 'comments') return [{ at: key, set: false }];
  if (key === 'search')
    return [
      {
        at: key,
        set: v
          .split('|')
          .map((x) => x.trim())
          .filter(Boolean),
      },
    ];
  return [{ at: key, set: v }];
}

/** Field ops, with the object's settings that name the field following a rename or a removal. */
export function withTitle(
  head: ObjectHead,
  ops: PatchOp[] | string,
  reminders: ReminderRow[] = [],
  keep?: KeepRow,
): PatchOp[] | string {
  if (typeof ops === 'string') return ops;
  const named: [field: string, at: string, gone: string][] = [
    [head.titleField, 'title_field', 'title_field'],
    [head.currency.field, 'currency.field', 'currency'],
    ...(head.currency.field
      ? [[head.currency.date, 'currency.date', 'currency.date'] as [string, string, string]]
      : []),
    ...(keep ? [[keep.after, 'keep.after', 'keep'] as [string, string, string]] : []),
    ...reminders.map((r): [string, string, string] => [
      r.date,
      `reminders.${r.name}.date`,
      reminders.every((x) => x.date === r.date) ? 'reminders' : `reminders.${r.name}`,
    ]),
  ];
  return ops.flatMap((op) => [
    op,
    ...named.flatMap(([field, at, gone]): PatchOp[] =>
      !field || op.at !== `fields.${field}`
        ? []
        : op.remove
          ? gone === 'reminders' && at !== `reminders.${reminders[0]!.name}.date`
            ? []
            : [{ at: gone, remove: true }]
          : op.rename
            ? [{ at, set: op.rename }]
            : [],
    ),
  ]);
}

export function headOps(
  head: ObjectHead,
  edit: Partial<Pick<ObjectHead, 'label' | 'titleField'>>,
  lang: Lang = 'en',
): PatchOp[] {
  const ops: PatchOp[] = [];
  if (edit.label !== undefined) ops.push(...labelOps('label', head, edit.label, lang));
  if (edit.titleField !== undefined && edit.titleField !== head.titleField)
    ops.push(
      edit.titleField
        ? { at: 'title_field', set: edit.titleField }
        : { at: 'title_field', remove: true },
    );
  return ops;
}

/** Ops for a new field (or a column of `table`), or a one-line problem with the name. */
/** A field about to be added: what the studio asks in one line (faz-20/05a). */
export interface NewField {
  /** As people read it; the name is made from it. */
  label: string;
  /** A field type, `text:<format>` or `link:<object>`. */
  type: string;
  /** Options as `a, b`; for a bool its default. */
  options: string;
  required: boolean;
}
export const NO_FIELD: NewField = { label: '', type: 'text', options: '', required: false };

/** `Geri dönüş (gün)` → `geri_donus_gun`: a name for the spec out of a label. */
export const nameFrom = (label: string): string =>
  label
    .toLowerCase()
    .replace(/ı/g, 'i')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');

/** The label to write for something named `nameFrom(label)`; undefined when the name says it. */
export function labelFor(label: string, lang: Lang): unknown {
  const v = label.trim();
  const said = nameFrom(v)
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  // A bare name typed as such is no label either.
  if (!v || v === nameFrom(v) || (lang === plain && v === said)) return undefined;
  return plainText({ [lang]: v });
}

/** Ops for new fields, or a one-line problem; lines without a name are left out. */
export function newFieldsOps(
  rows: FieldRow[],
  fields: NewField[],
  lang: Lang = 'en',
  table?: FieldRow,
): PatchOp[] | string {
  const ops: PatchOp[] = [];
  const taken = new Set(rows.map((r) => r.name));
  for (const f of fields) {
    if (!f.label.trim()) continue;
    const name = nameFrom(f.label);
    if (!NAME_RE.test(name)) return `'${f.label.trim()}' has to start with a letter`;
    if (taken.has(name)) return `'${name}' already exists`;
    taken.add(name);
    const [type, about] = f.type.split(':');
    const label = labelFor(f.label, lang);
    const options = f.options.split(/[,|]/).flatMap((x) => x.trim() || []);
    if (type!.endsWith('select') && !options.length) return `'${name}' needs options, like a, b`;
    ops.push({
      at: `${table ? `${table.path}.` : ''}fields.${name}`,
      set: {
        type,
        ...(label ? { label } : {}),
        ...(f.required ? { required: true } : {}),
        ...(type === 'link' && about ? { to: about } : {}),
        ...(type === 'text' && about ? { format: about } : {}),
        ...(type!.endsWith('select') ? { options: [...new Set(options)] } : {}),
        ...(type === 'bool' && f.options ? { default: f.options === 'true' } : {}),
      },
    });
  }
  return ops.length ? ops : 'name a field first';
}

/** The fields in the short form object creation takes (`name:type=a|b!`). */
export const shortFields = (ops: PatchOp[]): string =>
  ops
    .map((o) => {
      const f = o.set as { type: string; to?: string; options?: string[]; required?: boolean };
      const rest = f.to ? `>${f.to}` : f.options ? `=${f.options.join('|')}` : '';
      return `${o.at.slice('fields.'.length)}:${f.type}${rest}${f.required ? '!' : ''}`;
    })
    .join(',');

export const removeFieldOps = (row: FieldRow): PatchOp[] => [{ at: row.path, remove: true }];

/** The field's messages that none of its columns shows. */
export const ownProblems = (row: FieldRow): StudioDiagnostic[] =>
  row.problems.filter((p) => !row.children.some((c) => c.problems.includes(p)));

/** Text form of the field table (D-044). */
export function renderObjectFields(rows: FieldRow[]): string {
  return ['fields:', ...fieldLines(rows, '  ')].join('\n');
}

function fieldLines(rows: FieldRow[], pad: string): string[] {
  const lines: string[] = [];
  for (const r of rows) {
    const flags = [r.required && 'required', r.unique && 'unique'].filter(Boolean).join(' ');
    lines.push(
      `${pad}${r.name}: ${r.type || '?'}${r.label ? ` "${r.label}"` : ''}${flags ? ` ${flags}` : ''}${
        r.default ? ` default=${r.default}` : ''
      }${Object.entries(r.settings)
        .filter(([, v]) => v)
        .map(([k, v]) => ` ${k}=${v}`)
        .join('')}${r.renamedFrom ? ` (was ${r.renamedFrom})` : ''}`,
    );
    lines.push(...fieldLines(r.children, `${pad}  `));
    for (const p of ownProblems(r)) lines.push(`${pad}  ! ${p.line} ${p.code} ${p.message}`);
  }
  return lines;
}
