// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Studio: `signals` in app.yaml (faz-33/04b), read from the file text and written back as patch ops.
 */
import { isMap, isScalar, isSeq, LineCounter, parseDocument, type Node } from 'yaml';
import type { PageDef } from '@specdesk/spec/browser';
import type { Lang } from '../i18n.js';
import { labelOps, labelText, type LabelText, type PatchOp } from './object-editor.js';
import type { StudioDiagnostic } from './studio.js';

export const SIGNAL_KINDS = ['decimal', 'int', 'bool', 'select', 'text'] as const;
/** Settings that are one text in the editor; roles and samples as `a, b`. */
export const SIGNAL_SETTINGS = [
  'type',
  'unit',
  'of',
  'write',
  'read',
  'every',
  'stale_after',
  'sample',
  'description',
] as const;
export type SignalSetting = (typeof SIGNAL_SETTINGS)[number];

/** Times to choose from; one written by hand stays. */
export const EVERY_TIMES = ['250ms', '500ms', '1s', '2s', '5s', '10s', '30s', '1m', '5m', '1h'];
export const STALE_TIMES = ['5s', '10s', '30s', '1m', '5m', '15m', '1h', '6h', '1d'];

export interface SignalRow {
  name: string;
  path: string;
  /** Name for the inputs of its options. */
  ref: string;
  text: LabelText;
  /** Text by key, '' when unset. */
  settings: Record<SignalSetting, string>;
  /** Options as written. */
  optionItems: unknown[];
  /** Signals have none; the options of a field may be one. */
  default: '';
  problems: StudioDiagnostic[];
}

const text = (n: unknown): string =>
  isScalar(n) && n.value !== null && n.value !== undefined ? String(n.value) : '';
const list = (v: string): string[] => [
  ...new Set(
    v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
export const isNumber = (type: string): boolean => type === 'int' || type === 'decimal';

export function signalRows(
  source: string,
  lang: Lang = 'en',
  diagnostics: readonly StudioDiagnostic[] = [],
): SignalRow[] {
  const lc = new LineCounter();
  const all = parseDocument(source, { lineCounter: lc }).get('signals', true);
  if (!isMap(all)) return [];
  return all.items.map((p) => {
    const name = text(p.key);
    const get = (k: string) => (isMap(p.value) ? p.value.get(k, true) : undefined);
    const options = get('options');
    const start = (p.key as Node).range?.[0] ?? 0;
    const end = (p.value as Node | null)?.range?.[1] ?? start;
    const from = lc.linePos(start).line;
    const to = Math.max(from, lc.linePos(Math.max(start, end - 1)).line);
    return {
      name,
      path: `signals.${name}`,
      ref: name,
      text: labelText(get('label'), lang),
      settings: Object.fromEntries(
        SIGNAL_SETTINGS.map((k) => {
          const v = get(k);
          return [k, isSeq(v) ? v.items.map(text).join(', ') : text(v)];
        }),
      ) as Record<SignalSetting, string>,
      optionItems: isSeq(options) ? (options.toJSON() as unknown[]) : [],
      default: '',
      problems: diagnostics.filter((d) => d.line >= from && d.line <= to),
    };
  });
}

/** A sample as its type writes it; what does not fit stays a text, and the check says so. */
const sampleOf = (type: string, v: string): string | number | boolean =>
  isNumber(type) && Number.isFinite(Number(v))
    ? Number(v)
    : type === 'bool' && (v === 'true' || v === 'false')
      ? v === 'true'
      : v;

/** Ops for one setting ('' removes it). */
export function signalOps(
  row: SignalRow,
  key: 'label' | SignalSetting,
  value: string,
  lang: Lang = 'en',
): PatchOp[] {
  if (key === 'label') return labelOps(`${row.path}.label`, row.text, value, lang);
  const at = `${row.path}.${key}`;
  const many = key === 'write' || key === 'read' || key === 'sample';
  const v = many ? list(value).join(', ') : value.trim();
  if (v === row.settings[key]) return [];
  if (!v) return [{ at, remove: true }];
  if (key === 'sample') return [{ at, set: list(v).map((x) => sampleOf(row.settings.type, x)) }];
  if (many) return [{ at, set: list(v) }];
  if (key !== 'type') return [{ at, set: v }];
  // What the new type does not take would only be refused.
  const gone = [
    ...(row.settings.unit && !isNumber(v) ? ['unit'] : []),
    ...(row.optionItems.length ? ['options'] : []),
    ...(row.settings.sample && !(row.settings.type === 'int' && v === 'decimal') ? ['sample'] : []),
  ];
  return [{ at, set: v }, ...gone.map((k) => ({ at: `${row.path}.${k}`, remove: true as const }))];
}

export interface NewSignal {
  title: string;
  name: string;
  type: string;
  of: string;
  write: string[];
  read: string[];
}

/** Ops for a new signal, the first with the list itself. */
export function newSignalOps(rows: SignalRow[], s: NewSignal, lang: Lang = 'en'): PatchOp[] {
  const set = {
    type: s.type,
    // English is plain; the name says it already when it is the same.
    label: lang === 'en' ? s.title.trim() : { [lang]: s.title.trim() },
    ...(s.of ? { of: s.of } : {}),
    ...(s.of && !s.read.length ? {} : { read: s.read }),
    write: s.write,
  };
  return [
    rows.length ? { at: `signals.${s.name}`, set } : { at: 'signals', set: { [s.name]: set } },
  ];
}

export const removeSignalOps = (rows: SignalRow[], name: string): PatchOp[] => [
  { at: rows.length > 1 ? `signals.${name}` : 'signals', remove: true },
];

/** Pages with a block that shows the signal, in sections and tabs too. */
export function pagesOf(pages: readonly PageDef[] | undefined, name: string): PageDef[] {
  const shows = (x: unknown): boolean =>
    x !== null &&
    typeof x === 'object' &&
    (('kind' in x && x.kind === 'signal' && 'signal' in x && x.signal === name) ||
      Object.values(x).some(shows));
  return (pages ?? []).filter((p) => shows(p.blocks));
}

/** Text form of the editor (D-044). */
export const renderSignals = (rows: SignalRow[]): string =>
  rows
    .flatMap((r) => [
      `${r.name}: ${SIGNAL_SETTINGS.filter((k) => r.settings[k])
        .map((k) => `${k}=${r.settings[k]}`)
        .join(' ')}`,
      ...r.problems.map((p) => `  ! ${p.line} ${p.code} ${p.message}`),
    ])
    .join('\n');
