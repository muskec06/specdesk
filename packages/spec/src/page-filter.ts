// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Filters of a page (faz-30/02a): one choice at the top that holds for the blocks below. Shared by
 * `specdesk check` and the screens. Browser-safe.
 */
import type { Block, DateUnit, PageFilter } from './model.js';

/** Periods a page filter offers, in this order; besides them any `<day>..<day>`. */
export const PAGE_PERIODS = [
  'today',
  'yesterday',
  'this_week',
  'last_week',
  'this_month',
  'last_month',
  'this_quarter',
  'last_quarter',
  'this_year',
  'last_year',
] as const;
export type PagePeriod = (typeof PAGE_PERIODS)[number];

/** A period as chosen: a unit of the calendar, `back` of them ago, or two days, both included. */
export type ChosenPeriod = { unit: DateUnit; back: number } | { from: string; to: string };

const isDay = (s: string) => {
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

/** Reads `this_quarter` or `2026-01-01..2026-03-31`; undefined when it is neither. */
/** A chosen period is at most this long. */
const PERIOD_YEARS = 50;

export function parsePagePeriod(text: string): ChosenPeriod | undefined {
  if (text === 'today' || text === 'yesterday')
    return { unit: 'day', back: text === 'today' ? 0 : 1 };
  if ((PAGE_PERIODS as readonly string[]).includes(text)) {
    const [which, unit] = text.split('_') as [string, DateUnit];
    return { unit, back: which === 'this' ? 0 : 1 };
  }
  const m = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(text);
  if (!m || !isDay(m[1]!) || !isDay(m[2]!) || m[1]! < '1000') return undefined;
  const years = Number(m[2]!.slice(0, 4)) - Number(m[1]!.slice(0, 4));
  // A line has a point for each month: an address must not ask for a hundred thousand.
  return m[1]! <= m[2]! && years <= PERIOD_YEARS && m[2]! < '9998'
    ? { from: m[1]!, to: m[2]! }
    : undefined;
}

/** What a filter over a field of this type is; other types make none. */
export const PAGE_FILTER_KINDS: Readonly<Record<string, PageFilter['kind']>> = {
  date: 'period',
  datetime: 'period',
  select: 'choice',
  bool: 'choice',
  link: 'link',
  text: 'value',
};

/** The most values of a text field a filter offers. */
export const FILTER_VALUES = 50;

/** What says that a choice means the same in two fields. */
export interface ChoiceField {
  type: string;
  options?: string[];
  to?: string;
}

/** Why one choice cannot mean both fields; undefined when it can. */
export function unlikeFilter(a: ChoiceField, b: ChoiceField): string | undefined {
  const kind = PAGE_FILTER_KINDS[a.type];
  if (kind !== PAGE_FILTER_KINDS[b.type]) return `is ${b.type}, not ${a.type} like`;
  if (kind === 'choice') {
    const values = (x: ChoiceField) => [...(x.options ?? [x.type])].sort().join();
    if (values(a) !== values(b)) return 'has other options than';
  }
  return a.to === b.to ? undefined : `links to ${b.to}, not ${a.to} like`;
}

/** The object whose records a filter of the page narrows in this block; none: it does not follow. */
export function filteredObject(b: Block): string | undefined {
  switch (b.kind) {
    case 'kpi':
    case 'chart':
    case 'list':
    case 'timeline':
    case 'progress':
    case 'compare':
    case 'status':
    case 'image':
    case 'gallery':
      return b.object;
    case 'signal':
      return b.key === undefined ? b.object : undefined;
    case 'record':
      return b.form || b.id !== undefined ? undefined : b.object;
    default:
      return undefined;
  }
}

/** The blocks of a page with those inside sections and tabs. */
export const allBlocks = (blocks: readonly Block[]): Block[] =>
  blocks.flatMap((b) =>
    b.kind === 'section'
      ? allBlocks(b.blocks)
      : b.kind === 'tabs'
        ? b.tabs.flatMap((t) => allBlocks(t.blocks))
        : [b],
  );
