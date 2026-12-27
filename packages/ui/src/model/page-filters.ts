// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * The filters of a page (faz-30/02a): what its address chooses, and what that means for a block.
 * An address without a filter takes the default; one with an empty value (`?period=`) takes none.
 */
import {
  PAGE_PERIODS,
  can,
  filterProblem,
  filteredObject,
  localDate,
  parsePagePeriod,
  shiftDate,
  wallClock,
  type Block,
  type DateUnit,
  type Field,
  type ObjectDef,
  type PageDef,
  type PageFilter,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, t, type Lang, type MessageKey } from '../i18n.js';
import { dynamicText } from './filters.js';
import { formatValue } from './format.js';
import { tieOf, PICK, pickFilter, showsPick, tiedField, type ChartPart } from './picks.js';
import { addPeriods, periodStart } from '@specdesk/spec/browser';
import { periodRange } from './periods.js';
import { fieldOf, inZone, objectDef, type ViewOptions } from './views.js';

export interface PageFilterModel {
  name: string;
  kind: PageFilter['kind'];
  label: string;
  /** As in the address; '' when nothing is chosen. */
  value: string;
  /** The value in words; "All" when nothing is chosen. */
  text: string;
  /** Periods, or the options of the field. */
  options?: { value: string; label: string }[];
  /** The object a link is picked from, or `user`. */
  to?: string;
  /** Chosen by the address, not by the default. */
  set: boolean;
}

/** `n` units from the day `start` (UTC parts) on. */
export interface Period {
  unit: DateUnit;
  n: number;
  start: Date;
  label: string;
}

/** What the filters of a page mean for one block. */
export interface Following {
  /** Added to the block's own filter. */
  filter: string;
  /** The period of the page over the date the block itself counts by: it compares with the one before. */
  period?: Period;
  /** Labels of chosen filters that do not reach it. */
  unfollowed: string[];
}

const both = (...parts: (string | undefined)[]) => parts.filter(Boolean).join('&');
const DAY = 86_400_000;

function periodOf(value: string, model: SpecModel, o: ViewOptions): Period | undefined {
  const p = parsePagePeriod(value);
  if (!p) return undefined;
  const text = periodText(value, o.lang);
  if ('from' in p) {
    const start = new Date(`${p.from}T00:00:00Z`);
    const n = Math.round((Date.parse(`${p.to}T00:00:00Z`) - start.getTime()) / DAY) + 1;
    return { unit: 'day', n, start, label: text };
  }
  const now = wallClock(o.now ?? new Date(), inZone(model, o).timeZone);
  const start = addPeriods(periodStart(now, p.unit), p.unit, -p.back);
  return { unit: p.unit, n: 1, start, label: text };
}

/** A period in words: "This quarter", "Jan 1, 2026 – Mar 31, 2026". */
export function periodText(value: string, lang: Lang): string {
  const p = parsePagePeriod(value);
  if (!p) return value;
  if ('from' in p) {
    const day = (d: string) => formatValue({ type: 'date' } as Field, d, { lang });
    return p.from === p.to ? day(p.from) : `${day(p.from)} – ${day(p.to)}`;
  }
  return t(`period.${value}` as MessageKey, lang);
}

/** First and last day of a period, for typing other ones. */
export function periodDays(
  value: string,
  model: SpecModel,
  o: ViewOptions,
): { from: string; to: string } {
  const p = periodOf(value, model, o);
  const day = (d: Date) => d.toISOString().slice(0, 10);
  if (p) return { from: day(p.start), to: shiftDate(day(addPeriods(p.start, p.unit, p.n)), -1) };
  const today = localDate(o.now ?? new Date(), inZone(model, o).timeZone);
  return { from: `${today.slice(0, 8)}01`, to: today };
}

/** The objects a filter reads that these roles may read. */
const readableOn = (model: SpecModel, f: PageFilter, o: ViewOptions): [ObjectDef, string][] =>
  Object.entries(f.on).flatMap(([name, field]): [ObjectDef, string][] => {
    const def = model.objects.find((d) => d.name === name);
    return def && can(def, o.roles, 'read') ? [[def, field]] : [];
  });

/** The filters a page offers these roles, as the address has them. A value that cannot be is none. */
export function pageFilters(
  model: SpecModel,
  page: PageDef,
  query: string,
  o: ViewOptions,
): PageFilterModel[] {
  const q = new URLSearchParams(query);
  return (page.filters ?? []).flatMap((f): PageFilterModel[] => {
    const first = readableOn(model, f, o)[0];
    const target = f.to && f.to !== 'user' ? model.objects.find((d) => d.name === f.to) : undefined;
    if (!first || (target && !can(target, o.roles, 'read'))) return [];
    const [def, name] = first;
    const field = name === 'id' ? undefined : fieldOf(def, name, o.lang);
    const raw = q.get(f.name);
    const wanted = raw ?? f.default ?? '';
    const options =
      f.kind === 'period'
        ? PAGE_PERIODS.map((p) => ({ value: p as string, label: periodText(p, o.lang) }))
        : f.kind === 'choice'
          ? field?.type === 'bool'
            ? [
                { value: 'true', label: t('value.yes', o.lang) },
                { value: 'false', label: t('value.no', o.lang) },
              ]
            : (field?.options ?? []).map((x) => ({ value: x.value, label: label(x.label, o.lang) }))
          : undefined;
    const fits =
      f.kind === 'period'
        ? parsePagePeriod(wanted) !== undefined
        : f.kind === 'choice'
          ? options!.some((x) => x.value === wanted)
          : !filterProblem(name, { type: 'link', to: f.to }, 'eq', wanted);
    const value = fits ? wanted : '';
    return [
      {
        name: f.name,
        kind: f.kind,
        label: label(f.label ?? field?.label ?? def.label, o.lang),
        value,
        text: !value
          ? t('filter.all', o.lang)
          : f.kind === 'period'
            ? periodText(value, o.lang)
            : (options?.find((x) => x.value === value)?.label ?? dynamicText(value, o.lang)),
        ...(options ? { options } : {}),
        ...(f.to ? { to: f.to } : {}),
        set: raw !== null,
      },
    ];
  });
}

/** The page's address with another choice; '' stands for "all". */
export function chooseFilter(page: PageDef, query: string, name: string, value: string): string {
  const q = new URLSearchParams(query);
  // What the default says anyway stays out of the address.
  const filter = page.filters?.find((f) => f.name === name);
  if (value === (filter?.default ?? '')) q.delete(name);
  else q.set(name, value);
  // A month picked in a chart is of the period before.
  if (filter?.kind === 'period' && q.get(PICK)?.includes('@')) q.delete(PICK);
  return q.toString();
}

/** The address without any choice: the defaults. */
export function resetFilters(page: PageDef, query: string): string {
  const q = new URLSearchParams(query);
  for (const f of page.filters ?? []) q.delete(f.name);
  return q.toString();
}

export interface Picked {
  pick: ChartPart;
  text: string;
}

/** What the chosen filters add to a block over `object` (`own`: the date it counts by). */
export function followFilters(
  model: SpecModel,
  page: PageDef,
  chosen: readonly PageFilterModel[],
  object: string | undefined,
  o: ViewOptions,
  own?: string,
  /** The chosen part of a chart, and what it is called. */
  picked?: Picked,
): Following {
  const out: Following = { filter: '', unfollowed: [] };
  if (picked) {
    const { pick, text } = picked;
    const field = tiedField(page, { object: pick.object, field: pick.field.name }, object);
    if (!field) out.unfollowed.push(text);
    else if (field === own && pick.by && pick.key)
      out.period = { unit: pick.by, n: 1, start: new Date(`${pick.key}T00:00:00Z`), label: text };
    else out.filter = pickFilter(model, pick, object!, field, o);
  }
  for (const c of chosen) {
    if (!c.value) continue;
    const field = tieOf(page.filters?.find((f) => f.name === c.name)?.on, object);
    if (!field) {
      out.unfollowed.push(c.label);
      continue;
    }
    const period = c.kind === 'period' ? periodOf(c.value, model, o) : undefined;
    if (!period) out.filter = both(out.filter, `${field}=${encodeURIComponent(c.value)}`);
    // A part of a chart is inside the period of the page.
    else if (field === own) out.period ??= period;
    else {
      const zone = inZone(model, o).timeZone;
      const { unit, start, n } = period;
      const range = periodRange(objectDef(model, object!), field, unit, start, zone, n);
      out.filter = both(out.filter, range);
    }
  }
  return out;
}

/** The block with the page's filters beside its own, and the period it shows instead of its own. */
export function followedBlock<B extends Block>(
  model: SpecModel,
  page: PageDef,
  chosen: readonly PageFilterModel[],
  b: B,
  o: ViewOptions,
  picked?: Picked,
): { b: B; period?: Period; unfollowed: string[] } {
  // Texts and links show no records, a form asks for a new one: nothing to narrow, nothing to say.
  if (!('object' in b) || b.object === undefined || (b.kind === 'record' && b.form))
    return { b, unfollowed: [] };
  const own =
    (b.kind === 'kpi' && (b.period || b.running)) || b.kind === 'compare'
      ? (b as { date?: string }).date
      : b.kind === 'chart' && (b.running || b.before)
        ? b.group
        : undefined;
  const { filter, period, unfollowed } = followFilters(
    model,
    page,
    chosen,
    filteredObject(b),
    o,
    own,
    picked && !showsPick(b, picked.pick) ? picked : undefined,
  );
  const next: Record<string, unknown> = { ...b };
  if (filter) {
    next['filter'] = both((b as { filter?: string }).filter, filter);
    if (b.kind === 'progress' && typeof b.goal === 'string')
      next['goalFilter'] = both(b.goalFilter, filter);
  }
  return { b: next as unknown as B, ...(period ? { period } : {}), unfollowed };
}
