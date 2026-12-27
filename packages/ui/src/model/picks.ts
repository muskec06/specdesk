// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * One part of a chart chosen by a click (faz-30/03): it narrows the other blocks of the page like a
 * filter does, and stands in the address: `?_pick=order.status:open`, by month
 * `?_pick=order.order_date@month:2026-05-01`, records without a value `?_pick=order.status`.
 */
import {
  allBlocks,
  can,
  currentOnly,
  filterProblem,
  filteredObject,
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
  fieldOf,
  inZone,
  loadTitles,
  objectDef,
  type ViewOptions,
} from './views.js';
import { groupFilter } from './periods.js';
import type { DataSource } from './source.js';

/** The name in the address; no filter of a page can be called so. */
export const PICK = '_pick';

type ChartBlock = Extract<Block, { kind: 'chart' }>;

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

const isChart = (b: Block): b is ChartBlock => b.kind === 'chart';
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
    .filter(isChart)
    .find((x) => pickBase(x) === base);
  if (!b || !pickable(page, b) || !can(objectDef(model, b.object), o.roles, 'read'))
    return undefined;
  const field = fieldOf(objectDef(model, b.object), b.group, o.lang);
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
) => isChart(b) && b.object === p.object && b.group === p.field.name && b.by === p.by;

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

/** Whether a click on a part of the chart changes another block. Lists filter no field over links. */
export function pickable(page: PageDef, b: ChartBlock): boolean {
  if (b.group.includes('.')) return false;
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
  const type = fieldOf(objectDef(model, object), name, o.lang).type;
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

/** The records behind the part, with what the page's filters say (`filter`). */
export function pickHref(model: SpecModel, p: ChartPart, filter: string, o: ViewOptions): string {
  const own = pickFilter(model, p, p.object, p.field.name, o);
  const all = [filter, own].filter(Boolean).join('&');
  return `/${p.object}?${currentOnly(objectDef(model, p.object), all)}`;
}
