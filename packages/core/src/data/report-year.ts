// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Measures of a report with `running` or `before: year` (D-296, D-297). The report covers this
 * year or the days its filter names, up to today; up to four queries give what is counted in
 * those days, before them in the same year, and the same a year before.
 */
import {
  addPeriods,
  changeOf,
  dayStart,
  decText,
  localDate,
  periodStart,
  roundDec,
  toDec,
  untilOf,
  wallClock,
  yearBefore,
  yearGroup,
  yearStart,
  type DateUnit,
  type ObjectDef,
  type ReportViewDef,
} from '@specdesk/spec';
import type { AggregateGroup, AggregateQuery, AggregateRow } from './aggregate.js';
import type { Condition, QueryIssue } from './query.js';

/** The days a report covers, as days of the app's calendar. */
export interface ReportSpan {
  field: string;
  from: string;
  /** The day after the last one that is counted. */
  until: string;
  /** The day after the last one of the period; later than `until` while it goes on. */
  to: string;
}

type Value = number | string | null;
/** Rows read at most per query; what lies behind them is left out whole. */
export const YEAR_ROWS = 5000;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const utc = (day: string) => new Date(`${day}T00:00:00Z`);
const nextDay = (day: string) => iso(addPeriods(utc(day), 'day', 1));

/** The span the filter names, else this year; the conditions that do not name its date. */
export function reportSpan(
  def: ObjectDef,
  view: ReportViewDef,
  where: readonly Condition[],
  now: Date,
): { span: ReportSpan; rest: Condition[] } | QueryIssue[] {
  const field = view.group_by[yearGroup(view.group_by)]!.field;
  const zone = def.timezone;
  const today = iso(wallClock(now, zone));
  /** The day a time is in, or for an end the first day that begins no earlier. */
  const day = (v: unknown, end: boolean) => {
    const x = String(v);
    if (/^\d{4}-\d\d-\d\d$/.test(x)) return x;
    const d = localDate(new Date(x), zone);
    return end && dayStart(d, zone).getTime() < Date.parse(x) ? nextDay(d) : d;
  };
  const froms: string[] = [];
  const tos: string[] = [];
  const rest: Condition[] = [];
  for (const c of where) {
    if (c.field !== field) {
      rest.push(c);
      continue;
    }
    if (c.op === 'null' && !c.value) continue;
    const one = c.op === 'days' && !c.not && c.value.length === 1 ? c.value[0]! : undefined;
    if (one?.to) {
      froms.push(day(one.from, false));
      tos.push(day(one.to, true));
    } else if (c.op === 'eq') {
      froms.push(day(c.value, false));
      tos.push(nextDay(day(c.value, false)));
    } else if (c.op === 'gte') froms.push(day(c.value, false));
    else if (c.op === 'gt') froms.push(nextDay(day(c.value, false)));
    else if (c.op === 'lt') tos.push(day(c.value, true));
    else if (c.op === 'lte') tos.push(nextDay(day(c.value, false)));
    else
      return [
        {
          target: field,
          code: 'QL003',
          message: `'${field}' takes one stretch of days in this report`,
          hint: `it compares years: use ${field}[gte]=<day>&${field}[lt]=<day>`,
        },
      ];
  }
  // The year before and the year after have to be days as well.
  const far = [...froms, ...tos].find((d) => !/^[1-9]\d{3}-/.test(d) || d >= '9998');
  if (far !== undefined)
    return [
      {
        target: field,
        code: 'QL004',
        message: `'${field}' is too far from today for a report that compares years`,
        hint: 'use years from 1000 to 9997',
      },
    ];
  const low = froms.sort().at(-1);
  const high = tos.sort()[0];
  const from = low ?? iso(yearStart(high ? addPeriods(utc(high), 'day', -1) : utc(today)));
  const end = (d: string) => iso(addPeriods(yearStart(utc(d)), 'year', 1));
  const to = high ?? end(from > today ? from : today);
  return {
    span: { field, from, to, until: iso(untilOf(utc(from), utc(to), utc(today))) },
    rest,
  };
}

const plus = (a: Value, b: Value): Value => {
  if (a === null || b === null) return a ?? b;
  if (typeof a === 'number' && typeof b === 'number') return a + b;
  const x = toDec(a)!;
  const y = toDec(b)!;
  const s = Math.max(x.s, y.s);
  return decText({ n: roundDec(x, s).n + roundDec(y, s).n, s }, s);
};

const later = (d: Date) => addPeriods(d, 'year', 1);
const id = (keys: readonly (string | null)[]) => JSON.stringify(keys);

export interface YearLevel {
  rows: AggregateRow[];
  /** Some rows were left out. */
  cut: boolean;
}

/** Reads the report by some of its groups (places in `group_by`), one value per column. */
export function yearReader(
  def: ObjectDef,
  view: ReportViewDef,
  q: AggregateQuery,
  span: ReportSpan,
  rest: Condition[],
  aggregate: (q: AggregateQuery) => Promise<AggregateRow[]>,
  /** Compares two keys of the group at a place. */
  order: (group: number, a: string | null, b: string | null) => number,
): (keep: readonly number[]) => Promise<YearLevel> {
  const date = yearGroup(view.group_by);
  // `yearGroup` finds months and quarters only.
  const unit = view.group_by[date]!.by as DateUnit;
  const datetime = def.fields.find((f) => f.name === span.field)?.type !== 'date';
  const from = utc(span.from);
  const until = utc(span.until);
  const start = yearStart(from);
  const oneYear =
    start.getTime() === yearStart(addPeriods(until, 'day', -1)).getTime() && from < until;
  const measures = view.measures;
  const runs = measures.some((m) => m.running);
  const back = measures.some((m) => m.before);
  const adds = measures.map((m) => /^(count|sum)/.test(m.measure));
  const zero = q.measures.map((m, i): Value => (m.fn === 'count' ? 0 : adds[i] ? '0' : null));
  const bound = (d: Date) => (datetime ? dayStart(iso(d), def.timezone).toISOString() : iso(d));
  const sides = q.groups?.find((g) => g.sides)?.sides;

  return async (keep) => {
    const others = keep.filter((i) => i !== date);
    const dated = others.length < keep.length;
    const groups: AggregateGroup[] = [...others, ...(dated ? [date] : [])].map(
      (i) => q.groups![i]!,
    );
    const read = async (a: Date, z: Date, wanted: boolean): Promise<AggregateRow[]> =>
      wanted && a < z
        ? aggregate({
            where: [
              ...rest,
              { field: span.field, op: 'gte', value: bound(a) },
              { field: span.field, op: 'lt', value: bound(z) },
            ],
            ...(sides && !groups.some((g) => g.sides) ? { sides } : {}),
            groups,
            measures: q.measures,
            limit: YEAR_ROWS + 1,
          })
        : [];
    // In the days of the report, and before them in the year; then the same a year before.
    const parts = await Promise.all([
      read(from, until, true),
      read(start, from, runs),
      read(yearBefore(from), yearBefore(until), back),
      read(yearBefore(start), yearBefore(from), back && runs),
    ]);
    const own = (r: AggregateRow) => id(r.keys!.slice(0, others.length));
    // Rows come group by group, so all but the last one of a cut reading are whole.
    const whole = parts.flatMap((rows) => {
      if (rows.length <= YEAR_ROWS) return [];
      const seen = new Set(rows.map(own));
      seen.delete(own(rows.at(-1)!));
      return [seen];
    });

    interface Line {
      keys: (string | null)[];
      /** Per part: the values of a period, by its first day. */
      at: Map<string, Value[]>[];
    }
    const lines = new Map<string, Line>();
    parts.forEach((rows, p) => {
      for (const r of rows) {
        const g = own(r);
        if (whole.some((s) => !s.has(g))) continue;
        let line = lines.get(g);
        if (!line) {
          line = { keys: r.keys!.slice(0, others.length), at: parts.map(() => new Map()) };
          lines.set(g, line);
        }
        const key = dated ? r.keys![others.length]! : '';
        line.at[p]!.set(dated && p > 1 ? iso(later(utc(key))) : key, r.values);
      }
    });
    if (!keep.length && !lines.size)
      lines.set(id([]), { keys: [], at: parts.map(() => new Map()) });

    /** One value per column from those of now and of the year before. */
    const columns = (now: Value[], old: Value[]) =>
      measures.flatMap((m, i): Value[] => {
        const a = now[i]!;
        const b = old[i]!;
        const n = (v: Value) => (v === null ? null : Number(v));
        return m.before ? [a, b, changeOf(n(a), n(b)) ?? null] : [a];
      });
    const rows: AggregateRow[] = [];
    const push = (line: Line, day: string | undefined, values: Value[]) => {
      const keys = keep.map((i) => (i === date ? day! : line.keys[others.indexOf(i)]!));
      rows.push({ key: keys[0] ?? null, keys, values });
    };
    for (const line of lines.values()) {
      const [now, early, then, thenEarly] = line.at as [
        Map<string, Value[]>,
        Map<string, Value[]>,
        Map<string, Value[]>,
        Map<string, Value[]>,
      ];
      if (!dated) {
        const all = (x: Map<string, Value[]>, y: Map<string, Value[]>) =>
          measures.map((m, i): Value => {
            const v = x.get('')?.[i] ?? zero[i]!;
            // Years after each other have no sum of the year so far.
            return m.running ? (oneYear ? plus(v, y.get('')?.[i] ?? null) : null) : v;
          });
        push(line, undefined, columns(all(now, early), all(then, thenEarly)));
        continue;
      }
      // Periods with a record of their own; what runs up goes on to the end of the year.
      const hits = [...new Set(line.at.flatMap((x) => [...x.keys()]))].sort();
      const days = new Set<string>();
      for (const h of hits)
        if (!runs) days.add(h);
        else
          for (
            let d = utc(h);
            d < until && d.getUTCFullYear() === Number(h.slice(0, 4)) && !days.has(iso(d));
            d = addPeriods(d, unit, 1)
          )
            days.add(iso(d));
      const first = periodStart(from, unit);
      let year = '';
      let sum: Value[] = [];
      let sumOld: Value[] = [];
      for (const d of [...days].sort()) {
        if (d.slice(0, 4) !== year) {
          year = d.slice(0, 4);
          sum = [...zero];
          sumOld = [...zero];
        }
        const own = (x: Map<string, Value[]>, i: number) => x.get(d)?.[i] ?? null;
        measures.forEach((m, i) => {
          if (!m.running) return;
          sum[i] = plus(plus(sum[i]!, own(now, i)), own(early, i));
          sumOld[i] = plus(plus(sumOld[i]!, own(then, i)), own(thenEarly, i));
        });
        if (utc(d) < first) continue;
        push(
          line,
          d,
          columns(
            measures.map((m, i) => (m.running ? sum[i]! : (own(now, i) ?? zero[i]!))),
            measures.map((m, i) => (m.running ? sumOld[i]! : (own(then, i) ?? zero[i]!))),
          ),
        );
      }
    }
    rows.sort((a, b) => {
      for (const [j, i] of keep.entries()) {
        const c = order(i, a.keys![j]!, b.keys![j]!);
        if (c) return c;
      }
      return 0;
    });
    return { rows, cut: whole.length > 0 };
  };
}
