// SPDX-License-Identifier: AGPL-3.0-or-later
/** Two groups at once (faz-32/06a, D-320): how much of a measure is where. Loaded with the first heat map. */
import {
  isDatePart,
  parseGroupBy,
  type Block,
  type DatePart,
  type DateUnit,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, t, type Lang } from '../i18n.js';
import { t as more } from '../i18n-more.js';
import { crossColumns, groupName, partLabel } from './cross.js';
import { COUNT_FIELD, cell, measureOf, type ChartModel } from './dashboard.js';
import { formatValue, measured } from './format.js';
import { measureText } from './measure-label.js';
import { groupFilter } from './periods.js';
import type { DataSource } from './source.js';
import { fieldAt, fieldOf, fmtOf, loadTitles, objectDef, type ViewOptions } from './views.js';

type Key = string | null;

/** What stands along one side. */
export interface HeatSide {
  label: string;
  by?: DateUnit | DatePart | undefined;
  date: boolean;
  options?: readonly string[] | undefined;
  text: (key: Key) => string;
  desc?: boolean;
}
export interface HeatCell {
  row: Key;
  column: Key;
  /** null: records, but none with a value. */
  value: number | null;
}

/** "Hour (Created at)": two sides can read one date. */
export const sideLabel = (field: string, by: string | undefined, lang: Lang): string =>
  isDatePart(by) ? `${more(`part.${by}`, lang)} (${field})` : field;

/** Rows, columns and the range of the shades. */
export function heatOf(
  cells: readonly HeatCell[],
  row: HeatSide,
  column: HeatSide,
  o: {
    lang: Lang;
    text: (value: number) => string;
    /** Counts and sums: shades begin at zero. Others have no zero of their own. */
    adds: boolean;
    /** The records of a cell; none where no filter names them. */
    href?: (row: Key, column: Key) => string | undefined;
  },
): Pick<ChartModel, 'points' | 'stack' | 'heat'> {
  const side = (s: HeatSide, of: (c: HeatCell) => Key) => {
    const sizes = new Map<Key, number>();
    for (const c of cells) sizes.set(of(c), (sizes.get(of(c)) ?? 0) + Math.abs(c.value ?? 0));
    return crossColumns(
      [...sizes].map(([key, size]) => ({ key, size })),
      { by: s.by, date: s.date, desc: !!s.desc, options: s.options, text: s.text, lang: o.lang },
    );
  };
  const rows = side(row, (c) => c.row);
  const columns = side(column, (c) => c.column);
  const id = (r: Key, c: Key) => JSON.stringify([r, c]);
  const at = new Map(cells.map((c) => [id(c.row, c.column), c.value]));
  const seen = rows.keys.flatMap((r) => columns.keys.map((c) => at.get(id(r, c)) ?? null));
  const values = seen.filter((v) => v !== null);
  const from = Math.min(...(o.adds ? [0] : []), ...values);
  const to = Math.max(...(o.adds ? [0] : []), ...values);
  const short = (s: HeatSide, key: Key) =>
    key !== null && isDatePart(s.by) ? { axis: partLabel(key, s.by, o.lang, true) } : {};
  const left = [
    { n: rows.rest.length, what: row.label },
    { n: columns.rest.length, what: column.label },
  ].filter((x) => x.n);
  return {
    points: cells.length
      ? rows.keys.map((r) => ({
          key: r,
          label: row.text(r),
          ...short(row, r),
          value: 0,
          text: '',
          parts: columns.keys.map((c) => {
            const value = at.get(id(r, c)) ?? null;
            if (value === null) return undefined;
            const href = o.href?.(r, c);
            return { value, text: o.text(value), ...(href ? { href } : {}) };
          }),
        }))
      : [],
    stack: {
      label: column.label,
      parts: columns.keys.map((c) => ({
        id: c === null ? 'none' : `=${c}`,
        label: column.text(c),
        ...short(column, c),
      })),
    },
    heat: {
      from,
      to,
      ...(values.length ? { low: o.text(from), high: o.text(to) } : { low: '', high: '' }),
      ...(left.length
        ? { left: left.map((x) => more('heat.left', o.lang, { ...x })).join(' · ') }
        : {}),
    },
  };
}

/** `chart: heat` on a page. */
export async function heatChart(
  source: DataSource,
  model: SpecModel,
  b: Extract<Block, { kind: 'chart' }>,
  o: ViewOptions,
): Promise<ChartModel> {
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const { field, ...note } = measured(
    m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD,
    fmtOf(model, o, new Map()),
  );
  const across = parseGroupBy(b.stack!);
  const rows = await source.aggregate(
    b.object,
    [b.filter, `group=${b.group}`, b.by ? `by=${b.by}` : '', `_across=${b.stack!}`, m.param]
      .filter(Boolean)
      .join('&'),
  );
  const groups = [
    { name: b.group, by: b.by },
    { name: across.field, by: across.by as DateUnit | DatePart | undefined },
  ].map((g) => ({ ...g, field: fieldAt(model, def, g.name, o.lang) }));
  const links = new Map<string, Set<string>>();
  groups.forEach(({ field: f }, i) => {
    if (f.type !== 'link' || !f.to || f.to === 'user') return;
    const ids = links.get(f.to) ?? new Set<string>();
    for (const r of rows) if (r.keys?.[i]) ids.add(r.keys[i]);
    links.set(f.to, ids);
  });
  const fmt = fmtOf(model, o, await loadTitles(source, model, links));
  const [row, column] = groups.map(({ field: f, by }): HeatSide => {
    const name = label(f.label, o.lang);
    return {
      label: sideLabel(name, by, o.lang),
      by,
      date: f.type === 'date' || f.type === 'datetime',
      options: f.options?.map((x) => x.value),
      text: (key) => groupName(f, key, by, fmt, o.lang),
    };
  }) as [HeatSide, HeatSide];
  return {
    kind: 'chart',
    ...cell(b),
    ...note,
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${row.label} × ${column.label}`,
    chart: 'heat',
    groupLabel: row.label,
    measureLabel: m.field
      ? measureText(m.fn, label(field.label, o.lang), o.lang)
      : t('dash.count', o.lang),
    href: `/${b.object}${b.filter ? `?${b.filter}` : ''}`,
    ...heatOf(
      rows.map((r) => ({
        row: r.keys?.[0] ?? null,
        column: r.keys?.[1] ?? null,
        value: r.values[0] == null ? null : Number(r.values[0]),
      })),
      row,
      column,
      {
        lang: o.lang,
        // Lists filter over one link at most.
        ...(groups.some((g) => g.name.split('.').length > 2)
          ? {}
          : {
              href: (...keys) =>
                `/${b.object}?${[
                  b.filter,
                  ...groups.map((g, i) =>
                    groupFilter(g.field, g.by, keys[i] ?? null, model.app.timezone),
                  ),
                ]
                  .filter(Boolean)
                  .join('&')}`,
            }),
        adds: m.fn === 'count' || m.fn === 'sum',
        text: (v) =>
          formatValue(field, field.type === 'int' ? v : v.toFixed(field.scale ?? 2), fmt) || '0',
      },
    ),
  };
}

/** Shades of a heat map, on the screen and on paper. */
export const SHADES = 5;

/** Which shade a value has: the lowest value has the first, the highest the last. */
export function stepOf(value: number, heat: NonNullable<ChartModel['heat']>): number {
  const span = heat.to - heat.from;
  if (span <= 0) return value ? SHADES - 1 : 0;
  return Math.max(0, Math.ceil(((value - heat.from) / span) * SHADES) - 1);
}
