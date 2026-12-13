// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio object editor (Phase 7/03a): the field table read from an object file's text, and the
 * `spec_patch` ops an edit becomes. The server applies the ops (same patcher as MCP, D-091), so
 * the browser only reads YAML.
 */
import { LineCounter, isMap, isPair, isScalar, parseDocument, type Node } from 'yaml';
import type { Lang } from '../i18n.js';
import type { StudioDiagnostic } from './studio.js';

export interface PatchOp {
  at: string;
  set?: unknown;
  remove?: boolean;
}

export interface FieldRow {
  name: string;
  type: string;
  /** Label in the current language (falls back to English, then to a plain string). */
  label: string;
  /** The label is a `{en, tr}` map, so edits go to `label.<lang>`. */
  labelMap: boolean;
  required: boolean;
  unique: boolean;
  /** Default as text; '' when none. */
  default: string;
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
  'link',
  'attachment',
  'table',
] as const;

const NAME_RE = /^[a-z][a-z0-9_]*$/;

function scalarText(n: unknown): string {
  return isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
}

/** Fields of an object file, with their lines; `error` when the text does not parse. */
export function objectFields(
  text: string,
  lang: Lang = 'en',
  diagnostics: StudioDiagnostic[] = [],
): { rows: FieldRow[]; error?: string } {
  const lc = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lc });
  if (doc.errors.length) return { rows: [], error: doc.errors[0]!.message.split('\n')[0]! };
  const fields = doc.get('fields', true);
  if (!isMap(fields)) return { rows: [] };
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
    const lbl = get('label');
    const labelMap = isMap(lbl);
    const label = labelMap
      ? scalarText(lbl.get(lang, true)) || scalarText(lbl.get('en', true))
      : scalarText(lbl);
    const name = String(key.toJSON());
    rows.push({
      name,
      type: scalarText(get('type')),
      label,
      labelMap,
      required: scalarText(get('required')) === 'true',
      unique: scalarText(get('unique')) === 'true',
      default: scalarText(get('default')),
      line,
      endLine,
      problems: diagnostics.filter((d) => d.line >= line && d.line <= endLine),
    });
  }
  return { rows };
}

/** A default typed for the field's type: numbers and booleans stay numbers and booleans. */
function typedDefault(type: string, text: string): unknown {
  if (type === 'bool' && (text === 'true' || text === 'false')) return text === 'true';
  if ((type === 'int' || type === 'decimal' || type === 'money') && /^-?\d+(\.\d+)?$/.test(text))
    return Number(text);
  return text;
}

/** Patch ops that turn `row` into `row + edit` (only what changed). */
export function editOps(row: FieldRow, edit: FieldEdit, lang: Lang = 'en'): PatchOp[] {
  const at = (k: string) => `fields.${row.name}.${k}`;
  const ops: PatchOp[] = [];
  if (edit.type !== undefined && edit.type !== row.type)
    ops.push({ at: at('type'), set: edit.type });
  if (edit.label !== undefined && edit.label !== row.label) {
    const label = edit.label.trim();
    if (row.labelMap) ops.push({ at: at(`label.${lang}`), set: label });
    else ops.push(label ? { at: at('label'), set: label } : { at: at('label'), remove: true });
  }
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

/** Ops for a new field, or a one-line problem with the name. */
export function addFieldOps(rows: FieldRow[], name: string, type: string): PatchOp[] | string {
  const n = name.trim();
  if (!NAME_RE.test(n)) return 'use lower-case letters, digits and _ (start with a letter)';
  if (rows.some((r) => r.name === n)) return `'${n}' already exists`;
  return [{ at: `fields.${n}`, set: { type } }];
}

export const removeFieldOps = (row: FieldRow): PatchOp[] => [
  { at: `fields.${row.name}`, remove: true },
];

/** Text form of the field table (D-044). */
export function renderObjectFields(rows: FieldRow[]): string {
  const lines = ['fields:'];
  for (const r of rows) {
    const flags = [r.required && 'required', r.unique && 'unique'].filter(Boolean).join(' ');
    lines.push(
      `  ${r.name}: ${r.type || '?'}${r.label ? ` "${r.label}"` : ''}${flags ? ` ${flags}` : ''}${
        r.default ? ` default=${r.default}` : ''
      }`,
    );
    for (const p of r.problems) lines.push(`    ! ${p.line} ${p.code} ${p.message}`);
  }
  return lines.join('\n');
}
