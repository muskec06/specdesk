// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * One part of a chart chosen by a click (faz-30/03): it narrows the other blocks of the page like a
 * filter does, and stands in the address: `?_pick=order.status:open`, by month
 * `?_pick=order.order_date@month:2026-05-01`, records without a value `?_pick=order.status`.
 *
 * A chosen year, quarter or month can be opened (faz-31/06b, D-308): the charts over that date show
 * the next smaller unit in it, everything else follows it like a filter:
 * `?_in=order.order_date@month:2026-05-01`.
 */
import {
  addPeriods,
  allBlocks,
  can,
  filterProblem,
  filteredObject,
  isDatePart,
  periodStart,
  type Block,
  type DateUnit,
  type Field,
  type PageDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label } from '../i18n.js';
import {
  fmtOf,
  groupText,
  fieldAt,
  fieldOf,
  inZone,
  loadTitles,
  objectDef,
  type ViewOptions,
} from './views.js';
import { groupFilter } from './periods.js';
import type { DataSource } from './source.js';

/** The opened period in the address; no filter of a page can be called so either. */
export const OPEN = '_in';
/** What is shown in an opened period. A week would lie in two months, so it opens no further. */
const INSIDE: Partial<Record<DateUnit, DateUnit>> = {
  year: 'month',
  quarter: 'month',
  month: 'week',
};

/** The name in the address; no filter of a page can be called so. */
export const PICK = '_pick';

export type ChartBlock = Extract<Block, { kind: 'chart' }> & {
  by?: DateUnit;
  /** Shows what is in the opened period; `by` of the spec. */
  opened?: DateUnit;
};

export interface ChartPart {
  object: string;
  field: Field;
  by?: DateUnit;
  /** The group; null: the records without a value. */
  key: string | null;
}

/** The chosen part in words, and the records it stands for. */
export interface PickModel {
  /** "Status: Draft". */
  text: string;
  href: string;
}

/** What a chart groups by, as the address names it. */
export const pickBase = (b: { object: string; group: string; by?: DateUnit }): string =>
  `${b.object}.${b.group}${b.by ? `@${b.by}` : ''}`;

/** The address value of one part. */
export const pickValue = (base: string, key: string | null): string =>
  key === null ? base : `${base}:${key}`;

/** A chart with parts to choose: no list can be asked for all Mondays, or for two groups at once. */
export const hasParts = (b: Block): b is ChartBlock =>
  b.kind === 'chart' && !['heat', 'funnel', 'scatter'].includes(b.chart) && !isDatePart(b.by);
const isDay = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s));

/** The part the address chooses, when a chart of the page has such parts. */
export function pickOf(
  model: SpecModel,
  page: PageDef,
  query: string,
  o: ViewOptions,
): ChartPart | undefined {
  const value = new URLSearchParams(query).get(PICK);
  if (!value) return undefined;
  const cut = value.indexOf(':');
  const base = cut < 0 ? value : value.slice(0, cut);
  const key = cut < 0 ? null : value.slice(cut + 1);
  const b = allBlocks(page.blocks)
    .filter(hasParts)
    .find((x) => pickBase(x) === base);
  if (!b || !pickable(page, b) || !can(objectDef(model, b.object), o.roles, 'read'))
    return undefined;
  const field = fieldAt(model, objectDef(model, b.object), b.group, o.lang);
  const options = field.options?.map((x) => x.value);
  const bad =
    key !== null &&
    (b.by
      ? !isDay(key)
      : filterProblem(
          field.name,
          {
            type: field.type,
            ...(options ? { options } : {}),
            ...(field.to ? { to: field.to } : {}),
          },
          'eq',
          key,
        ) !== undefined);
  return bad ? undefined : { object: b.object, field, ...(b.by ? { by: b.by } : {}), key };
}

/** What a chart shows in a part that is opened; none: its parts stay closed. */
export const insideOf = (b: ChartBlock): DateUnit | undefined =>
  b.by && !b.group.includes('.') && !b.running && !b.before ? INSIDE[b.by] : undefined;

/** Units of a chart from its own down, as far as they open. */
const unitsOf = (by: DateUnit | undefined): DateUnit[] =>
  by && INSIDE[by] ? [by, ...unitsOf(INSIDE[by])] : [];

const opens = (b: Block, p: { object: string; field: { name: string }; by?: DateUnit }) =>
  hasParts(b) &&
  insideOf(b) !== undefined &&
  b.object === p.object &&
  b.group === p.field.name &&
  unitsOf(b.by).includes(p.by!);

/** The period the address opens, when a chart of the page can show what is in it. */
export function openOf(
  model: SpecModel,
  page: PageDef,
  query: string,
  o: ViewOptions,
): (ChartPart & { by: DateUnit; key: string }) | undefined {
  const m = /^([^.]+)\.([^.@]+)@([a-z]+):(.+)$/.exec(new URLSearchParams(query).get(OPEN) ?? '');
  if (!m) return undefined;
  const [, object, name, unit, key] = m as unknown as [string, string, string, DateUnit, string];
  const part = { object, field: { name }, by: unit };
  if (
    !isDay(key) ||
    !allBlocks(page.blocks).some((b) => opens(b, part)) ||
    !can(objectDef(model, object), o.roles, 'read') ||
    dayOf(periodStart(new Date(`${key}T00:00:00Z`), unit)) !== key
  )
    return undefined;
  return { ...part, field: fieldOf(objectDef(model, object), name, o.lang), key };
}
const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/** The page while a period is open: the charts that can show what is in it do so. */
export function openedPage(page: PageDef, open: ReturnType<typeof openOf>): PageDef {
  if (!open) return page;
  const one = (b: Block): Block => {
    if (b.kind === 'section') return { ...b, blocks: b.blocks.map(one) };
    if (b.kind === 'tabs')
      return { ...b, tabs: b.tabs.map((t) => ({ ...t, blocks: t.blocks.map(one) })) };
    if (!hasParts(b) || !opens(b, open)) return b;
    const shown: ChartBlock = { ...b, by: INSIDE[open.by]!, opened: b.by! };
    return shown;
  };
  return { ...page, blocks: page.blocks.map(one) };
}

/** The address value of the period around an opened one; '' when the chart shows it whole then. */
export function around(b: ChartBlock, open: { by: DateUnit; key: string }): string {
  const units = unitsOf(b.opened);
  const up = units[units.indexOf(open.by) - 1];
  if (!up) return '';
  const start = periodStart(new Date(`${open.key}T00:00:00Z`), up);
  return pickValue(pickBase({ ...b, by: up }), dayOf(start));
}

/** The days of a part of dates. */
export const daysOf = (p: ChartPart): { from: Date; to: Date } | undefined => {
  if (!p.by || p.key === null) return undefined;
  const from = new Date(`${p.key}T00:00:00Z`);
  return { from, to: addPeriods(from, p.by, 1) };
};

/** The address with another period opened and another part chosen; '' for none. */
export function chooseOpen(query: string, open: string, pick: string): string {
  const q = new URLSearchParams(choosePick(query, pick));
  if (open) q.set(OPEN, open);
  else q.delete(OPEN);
  return q.toString();
}

/** The address with another part chosen; '' for none. */
export function choosePick(query: string, value: string): string {
  const q = new URLSearchParams(query);
  if (value) q.set(PICK, value);
  else q.delete(PICK);
  return q.toString();
}

/** Whether the chart shows the parts one of which is picked: it marks it, and keeps the others. */
export const showsPick = (
  b: Block,
  p: { object: string; field: { name: string }; by?: DateUnit },
) => hasParts(b) && b.object === p.object && b.group === p.field.name && b.by === p.by;

/** The field an object is asked by; not what every JavaScript object has (`constructor`). */
export const tieOf = (
  on: Record<string, string> | undefined,
  object: string | undefined,
): string | undefined => (on && object && Object.hasOwn(on, object) ? on[object] : undefined);

/**
 * The field of `object` that a part narrows: the same one in the same object, elsewhere the one a
 * filter of the page ties to it.
 */
export function tiedField(
  page: PageDef,
  from: { object: string; field: string },
  object: string | undefined,
): string | undefined {
  if (object === undefined) return undefined;
  if (object === from.object) return from.field;
  for (const { on } of page.filters ?? []) {
    const to = tieOf(on, object);
    if (to && tieOf(on, from.object) === from.field) return to;
  }
  return undefined;
}

/**
 * Whether a click on a part of the chart does something: it changes another block, or the part can
 * be opened. Lists filter over one link at most.
 */
export function pickable(page: PageDef, b: ChartBlock): boolean {
  if (b.group.split('.').length > 2) return false;
  if (insideOf(b)) return true;
  const same = { object: b.object, field: { name: b.group }, ...(b.by ? { by: b.by } : {}) };
  return allBlocks(page.blocks).some(
    (x) =>
      !showsPick(x, same) &&
      tiedField(page, { object: b.object, field: b.group }, filteredObject(x)) !== undefined,
  );
}

/** The part as a filter over `name`, a field of `object` that means the same. */
export function pickFilter(
  model: SpecModel,
  p: ChartPart,
  object: string,
  name: string,
  o: ViewOptions,
) {
  const type = fieldAt(model, objectDef(model, object), name, o.lang).type;
  return groupFilter({ name, type }, p.by, p.key, inZone(model, o).timeZone);
}

/** The part in words, with the name of a linked record. */
export async function pickText(
  source: DataSource,
  model: SpecModel,
  p: ChartPart,
  o: ViewOptions,
): Promise<string> {
  const { to, type } = p.field;
  const titles = await loadTitles(
    source,
    model,
    new Map(type === 'link' && to && to !== 'user' && p.key ? [[to, new Set([p.key])]] : []),
  );
  const text = groupText(p.field, p.key, p.by, fmtOf(model, o, titles), o.lang);
  return `${label(p.field.label, o.lang)}: ${text}`;
}
