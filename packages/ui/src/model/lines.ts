// SPDX-License-Identifier: AGPL-3.0-or-later
/** What changed in the rows of a table, in words (faz-41/02b). */
import type { Field } from '@specdesk/spec/browser';
import { label, t } from '../i18n.js';
import { formatValue, type FormatOptions } from './format.js';
import { withOld } from './old-names.js';
import type { Changes, LineChange, OldNames } from './source.js';

type Values = Record<string, unknown>;
/** Lines that are said of one table. */
const SHOWN = 10;

/** One text for each row that changed; undefined when the entry holds the numbers of rows only. */
export function lineTexts(
  table: Field | undefined,
  change: Changes[string],
  fmt: FormatOptions,
  /** The record before and after: what its amounts are in. */
  [before, after]: readonly [before?: object | undefined, after?: object | undefined] = [],
  old?: OldNames,
): string[] | undefined {
  const lines = change[2];
  if (!lines || table?.type !== 'table') return undefined;
  const { lang } = fmt;
  const name = label(table.label, lang);
  const own = old?.options;
  const cell = (f: Field, v: unknown, record: object | undefined) => {
    const labels = own?.[`${table.name}.${f.name}`];
    const said = labels ? { options: { [f.name]: labels } } : undefined;
    return formatValue(withOld(f, v, said), v, fmt, record) || '—';
  };
  const has = (r: Values | undefined, f: Field) => !!r && Object.hasOwn(r, f.name);
  const one = ({ n, was, is }: LineChange): string => {
    /** What did not change says which row it is. */
    const called = (f: Field) =>
      has(was, f) && has(is, f) && JSON.stringify(was![f.name]) === JSON.stringify(is![f.name]);
    const said = (table.fields ?? []).filter((f) => !f.hidden && (has(was, f) || has(is, f)));
    const who = said.filter(called).map((f) => cell(f, is![f.name], after));
    const changed = said
      .filter((f) => !called(f))
      .map((f) =>
        [
          label(f.label, lang),
          [
            ...(was ? [cell(f, was[f.name], before)] : []),
            ...(is ? [cell(f, is[f.name], after)] : []),
          ].join(' → '),
        ].join(' '),
      )
      .join(', ');
    const what = [...who, changed].join(' · ');
    return t(!was ? 'lines.added' : !is ? 'lines.gone' : 'lines.changed', lang, { name, n, what });
  };
  if (!lines.length) return [t('lines.moved', lang, { name })];
  const rows = lines.filter((l): l is LineChange => 'n' in l);
  const more = lines.reduce((n, l) => n + ('more' in l ? l.more : 0), 0);
  const left = more + Math.max(0, rows.length - SHOWN);
  return [
    ...rows.slice(0, SHOWN).map(one),
    ...(left ? [t('lines.more', lang, { name, n: left })] : []),
  ];
}
