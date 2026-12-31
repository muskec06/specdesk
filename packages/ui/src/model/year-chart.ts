// SPDX-License-Identifier: AGPL-3.0-or-later
/** `running` and `before: year` on a line; only a page with such a chart loads this file. */
import {
  type PageDef,
  type SpecModel,
  wallClock,
  addPeriods,
  changeOf,
  periodsOf,
  runUp,
  stretchOf,
  yearBefore,
  yearStart,
} from '@specdesk/spec/browser';
import { t } from '../i18n-more.js';
import { label } from '../i18n.js';
import { COUNT_FIELD, measureOf } from './dashboard.js';
import { cell, type ChartModel, type ChartPoint } from './dashboard-models.js';
import { formatValue, measured } from './format.js';
import { measureText } from './measure-label.js';
import type { Period } from './page-filters.js';
import { dayRange } from './periods.js';
import { pickBase, pickable, showsPick, type ChartBlock, type ChartPart } from './picks.js';
import type { AggregateRow, DataSource } from './source.js';
import { fieldOf, fmtOf, groupText, objectDef, type ViewOptions } from './views.js';
import { inZone } from './form-view.js';

/** A year on a line (D-296): what each month adds up to, and the year before it. */
export async function yearChart(
  source: DataSource,
  model: SpecModel,
  b: ChartBlock,
  o: ViewOptions,
  page: PageDef,
  pick: ChartPart | undefined,
  chosen: Period | undefined,
): Promise<ChartModel> {
  const def = objectDef(model, b.object);
  const m = measureOf(b.measure);
  const fmt = fmtOf(model, o, new Map());
  const { field, ...note } = measured(m.field ? fieldOf(def, m.field, o.lang) : COUNT_FIELD, fmt);
  const group = fieldOf(def, b.group, o.lang);
  const unit = b.by!;
  const zone = inZone(model, o).timeZone;
  const s = stretchOf(wallClock(o.now ?? new Date(), zone), chosen);
  // What runs up begins with the year, whatever part of it is shown.
  const from = b.running ? yearStart(s.from) : s.from;
  const all = periodsOf(from, s.to, unit);
  const adds = m.fn === 'count' || m.fn === 'sum';
  const read = async (a: Date, z: Date, grouped = true): Promise<AggregateRow[]> =>
    a < z
      ? source.aggregate(
          b.object,
          [
            b.filter,
            dayRange(def, b.group, a, z, zone),
            grouped ? `group=${b.group}&by=${unit}` : '',
            m.param,
          ]
            .filter(Boolean)
            .join('&'),
        )
      : [];
  /** The period that is going on: a year before it counts whole on the line, and up to the same day for the change. */
  const open = all.findIndex((d) => d < s.until && addPeriods(d, unit, 1) > s.until);
  const openFrom = open < 0 || !b.before || s.until === s.to ? undefined : all[open]!;
  const [now, past, part] = await Promise.all([
    read(from, s.until),
    b.before ? read(yearBefore(from), yearBefore(s.to)) : [],
    openFrom ? read(yearBefore(openFrom < from ? from : openFrom), yearBefore(s.until), false) : [],
  ]);
  const num = (x: number | string | null | undefined) =>
    x === null || x === undefined ? (adds ? 0 : null) : Number(x);
  const at = (rows: AggregateRow[], d: Date) =>
    num(rows.find((r) => r.key === d.toISOString().slice(0, 10))?.values[0]);
  const line = (rows: AggregateRow[], shift: (d: Date) => Date) => {
    const values = all.map((d) => at(rows, shift(d)));
    return b.running ? runUp(all, values) : values;
  };
  const values = line(now, (d) => d);
  const before = line(past, yearBefore);
  const text = (v: number | null) =>
    v === null
      ? '—'
      : formatValue(field, field.type === 'int' ? v : v.toFixed(field.scale ?? 2), fmt) || '0';
  const first = s.from.getUTCFullYear();
  const oneYear = first === addPeriods(s.to, 'day', -1).getUTCFullYear();
  const points = all.flatMap((d, i): ChartPoint[] => {
    if (addPeriods(d, unit, 1) <= s.from) return [];
    const key = d.toISOString().slice(0, 10);
    const later = d >= s.until;
    const v = later ? null : values[i]!;
    const old = before[i]!;
    // What there was a year before by the same day.
    const same =
      i !== open || !openFrom
        ? old
        : b.running
          ? (d.getUTCMonth() ? (before[i - 1] ?? 0) : 0) + num(part[0]?.values[0])!
          : num(part[0]?.values[0]);
    const change = later ? undefined : changeOf(v, same);
    const name = groupText(group, key, unit, fmt, o.lang);
    return [
      {
        key,
        label: name,
        value: v ?? 0,
        text: later ? '' : text(v),
        ...(oneYear ? { axis: name.replace(String(first), '').trim() } : {}),
        ...(later ? { later: true as const } : {}),
        ...(b.before
          ? {
              before: {
                value: old ?? 0,
                text: text(old),
                ...(change === undefined ? {} : { change }),
              },
            }
          : {}),
      },
    ];
  });
  const last = addPeriods(s.until, 'day', -1).toISOString().slice(0, 10);
  const measureLabel = m.field
    ? measureText(m.fn, label(field.label, o.lang), o.lang)
    : t('dash.count', o.lang);
  return {
    kind: 'chart',
    ...cell(b),
    ...note,
    label: b.label
      ? label(b.label, o.lang)
      : `${label(def.label, o.lang)} · ${label(group.label, o.lang)}`,
    chart: b.chart,
    groupLabel: label(group.label, o.lang),
    measureLabel: b.running ? t('dash.runningOf', o.lang, { what: measureLabel }) : measureLabel,
    ...(b.before
      ? {
          lines: oneYear
            ? [String(first), String(first - 1)]
            : [t('dash.shown', o.lang), t('dash.yearBefore', o.lang)],
        }
      : {}),
    ...(s.until < s.to
      ? {
          soFar: t(b.before ? 'dash.soFarBefore' : 'dash.soFar', o.lang, {
            day: formatValue({ ...COUNT_FIELD, type: 'date' }, last, fmt),
          }),
        }
      : {}),
    href: `/${b.object}?${[b.filter, dayRange(def, b.group, s.from, s.until, zone)].filter(Boolean).join('&')}`,
    ...(pickable(page, b) ? { picks: pickBase(b) } : {}),
    ...(pick && showsPick(b, pick) ? { picked: pick.key } : {}),
    points,
  };
}
