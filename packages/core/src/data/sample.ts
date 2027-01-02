// SPDX-License-Identifier: AGPL-3.0-or-later
import {
  brokenChecks,
  patternSample,
  readsOf,
  fillFilter,
  filterRefs,
  isPercent,
  type Field,
  type ObjectDef,
  type Operation,
  type SpecModel,
  type Transition,
} from '@specdesk/spec';
import { computeRows, computeTop } from './compute.js';
import type { Ctx, Doc, RecordService } from './records.js';
import { DataError } from './errors.js';
import { ValidationError } from './validate.js';

export interface SampleOptions {
  /** Records per object (default 5). */
  perObject?: number;
  /** Same seed → same data (default 1). */
  seed?: number;
  /** Clock for defaults and naming series (default 2027-01-15T09:00:00Z). */
  now?: Date;
  /** Use the newest records of objects that have some instead of adding more. */
  reuse?: boolean;
  /**
   * Looks lived in (demos): records are spread over the weeks before `now` and workflow records
   * over their states, through the real transitions. The function stores a record's made time
   * (`created_at` belongs to the database), before its transitions compute with it.
   */
  history?: (object: string, id: string, madeAt: Date) => Promise<void>;
  /** People that `to: user` fields pick from (default: the acting user). */
  users?: readonly string[];
  /** Who has one of these roles: makes and moves records with `history` (default: `ctx`). */
  userOf?: (roles: readonly string[]) => string | undefined;
}

/** Small deterministic random generator (mulberry32). */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WORDS = ['Alpha', 'Bravo', 'Cedar', 'Delta', 'Ember', 'Fjord', 'Grove', 'Harbor', 'Iris'];
export const SAMPLE_NOW = new Date('2027-01-15T09:00:00Z');

/**
 * Records that meet a link filter's plain `field=value` terms, so sample links pass DV013;
 * other terms (operators) are not checked here.
 */
export function matching(pool: Doc[], filter: string | undefined, userId?: string): Doc[] {
  if (filter === undefined) return pool;
  const terms = [...new URLSearchParams(filter)].filter(([k]) => /^[a-z][a-z0-9_]*$/.test(k));
  return pool.filter((d) => terms.every(([k, v]) => String(d[k]) === (v === '$user' ? userId : v)));
}

/** Fields in order, those whose link filter names another field (`{customer}`) after it. */
function fillOrder(fields: readonly Field[]): Field[] {
  const depth = (f: Field, seen: readonly string[] = []): number => {
    const own = new Set(f.fields?.map((c) => c.name));
    // A copy is there once its link is.
    const source = (n: string) => fields.find((x) => x.name === n)?.fetch?.split('.')[0] ?? n;
    const refs = [
      ...filterRefs(f.filter).map(source),
      ...(f.fields ?? []).flatMap((c) =>
        filterRefs(c.filter)
          .filter((n) => !own.has(n))
          .map(source),
      ),
    ].filter((n) => !seen.includes(n));
    return refs.reduce((max, n) => {
      const to = fields.find((x) => x.name === n);
      return to ? Math.max(max, 1 + depth(to, [...seen, f.name])) : max;
    }, 0);
  };
  return [...fields].sort((a, b) => depth(a) - depth(b));
}

/** Objects ordered so required link targets come first (optional links may point back). */
export function creationOrder(model: SpecModel): ObjectDef[] {
  const done = new Set<string>();
  const out: ObjectDef[] = [];
  const needs = (o: ObjectDef): string[] => {
    const deps: string[] = [];
    // A rule may ask for a link that is optional otherwise.
    const asked = new Set((o.checks ?? []).flatMap((c) => readsOf(c.must)));
    const walk = (fs: Field[]) => {
      for (const f of fs) {
        if (
          f.type === 'link' &&
          (f.required || asked.has(f.name)) &&
          f.to &&
          f.to !== o.name &&
          f.to !== 'user'
        )
          deps.push(f.to);
        if (f.type === 'table') walk(f.fields ?? []);
      }
    };
    walk(o.fields);
    return deps;
  };
  let progress = true;
  while (out.length < model.objects.length && progress) {
    progress = false;
    for (const o of model.objects) {
      if (done.has(o.name) || !needs(o).every((d) => done.has(d))) continue;
      done.add(o.name);
      out.push(o);
      progress = true;
    }
  }
  // Cycles of required links: add the rest in model order (their inserts may fail).
  for (const o of model.objects) if (!done.has(o.name)) out.push(o);
  return out;
}

/**
 * Plausible field values for any spec (D-046): `fill(fields, i, owner)` gives one record's
 * input; links pick from `made` (records created so far). Shared by sampleData and the
 * bulk seeder (D-128).
 */
export function makeFiller(
  ctx: Ctx,
  made: ReadonlyMap<string, Doc[]>,
  opts: {
    seed?: number;
    now?: Date;
    users?: readonly string[];
    /** When the record being filled was made: its dates follow (history). */
    madeAt?: () => Date | undefined;
  } = {},
): {
  fill: (fields: Field[], i: number, owner: string) => Record<string, unknown>;
  value: (f: Field, i: number, owner: string) => unknown;
  rand: () => number;
} {
  const now = opts.now ?? SAMPLE_NOW;
  const rand = rng(opts.seed ?? 1);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

  const used = new Map<Field, Set<string>>();
  /** A text that fits the field's pattern; for a unique one another each time, if there is one. */
  const shaped = (f: Field): string | undefined => {
    const seen = used.get(f) ?? new Set<string>();
    used.set(f, seen);
    let text = patternSample(f.pattern!, rand);
    for (let tries = 0; f.unique && text && seen.has(text) && tries < 200; tries++)
      text = patternSample(f.pattern!, rand);
    if (text) seen.add(text);
    return text;
  };

  /** The field's own `sample:` values in turn, kept inside its limits; unique ones numbered. */
  const sampled = (f: Field, i: number): unknown => {
    const list = f.sample!;
    const v = list[i % list.length]!;
    if (typeof v === 'number') {
      const x = Math.min(Math.max(v, f.min ?? v), f.max ?? v);
      return f.type === 'int' ? x : String(x);
    }
    const round = Math.floor(i / list.length);
    if (f.unique && round && f.pattern !== undefined) return shaped(f);
    return (f.unique && round ? `${v} ${round + 1}` : v).slice(0, f.max_length ?? undefined);
  };

  const value = (
    f: Field,
    i: number,
    owner: string,
    at: (name: string) => unknown = () => undefined,
  ): unknown => {
    if (f.sample?.length) return sampled(f, i);
    switch (f.type) {
      case 'text': {
        if (f.pattern !== undefined) return shaped(f);
        if (f.format === 'email') return `${pick(WORDS).toLowerCase()}${i + 1}@example.com`;
        if (f.format === 'phone') return `+90 555 000 ${String(1000 + i)}`;
        if (f.format === 'url') return `https://example.com/${owner}/${i + 1}`;
        const base = f.unique
          ? `${f.name.toUpperCase().slice(0, 3)}-${String(i + 1).padStart(3, '0')}`
          : `${pick(WORDS)} ${i + 1}`;
        return base.slice(0, f.max_length ?? 140);
      }
      case 'longtext':
        return `${pick(WORDS)} notes for record ${i + 1}.`;
      case 'int': {
        const lo = f.min ?? 1;
        const hi = f.max ?? Math.max(lo + 100, 100);
        return lo + Math.floor(rand() * (hi - lo + 1));
      }
      case 'decimal':
      case 'money': {
        const lo = f.min ?? 0;
        const hi = f.max ?? (isPercent(f) ? lo + 0.25 : 1000);
        const scale = f.type === 'money' ? 2 : Math.min(f.scale ?? 2, 3);
        return (lo + rand() * (hi - lo)).toFixed(scale);
      }
      case 'bool':
        // Mostly yes: flags like `active` read that way.
        return i % 4 !== 3;
      case 'date': {
        const made = opts.madeAt?.();
        if (made)
          return new Date(made.getTime() + Math.floor(4 + rand() * 21) * 86_400_000)
            .toISOString()
            .slice(0, 10);
        const d = new Date(now.getTime() + Math.floor(rand() * 60 - 30) * 86_400_000);
        return d.toISOString().slice(0, 10);
      }
      case 'datetime': {
        const made = opts.madeAt?.();
        if (made)
          return new Date(
            made.getTime() + Math.floor((1 + rand() * 11) * 86_400_000),
          ).toISOString();
        return new Date(now.getTime() + Math.floor((rand() * 40 - 12) * 86_400_000)).toISOString();
      }
      case 'select':
        return f.options?.length ? f.options[i % f.options.length]!.value : undefined;
      case 'multiselect': {
        // One or two options, a different pair from record to record.
        const n = f.options?.length ?? 0;
        const at = [i % n, ...(i % 2 ? [(i + 1 + Math.floor(i / n)) % n] : [])];
        return f.options?.filter((_, k) => at.includes(k)).map((o) => o.value);
      }
      case 'link': {
        if (f.to === 'user') return opts.users?.length ? pick(opts.users) : ctx.userId;
        const pool = matching(
          made.get(f.to ?? '') ?? [],
          f.filter && fillFilter(f.filter, at),
          ctx.userId,
        );
        return pool.length ? pick(pool).id : undefined;
      }
      default:
        return undefined;
    }
  };

  const fillOnce = (
    fields: Field[],
    i: number,
    owner: string,
    parent: Record<string, unknown> = {},
  ): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    /** A value of the record, or the one it will copy from a record made before. */
    const valueAt = (n: string): unknown => {
      const fetch = out[n] === undefined && fields.find((x) => x.name === n)?.fetch;
      if (!fetch) return out[n];
      const [link = '', ...path] = fetch.split('.');
      return path.reduce<unknown>((id, name) => {
        for (const docs of made.values()) {
          const doc = docs.find((d) => d.id === id);
          if (doc) return doc[name];
        }
        return undefined;
      }, out[link]);
    };
    const at = (n: string) => (fields.some((x) => x.name === n) ? valueAt(n) : parent[n]);
    for (const f of fillOrder(fields)) {
      if (f.computed !== undefined || f.type === 'attachment') continue;
      // A hook or a person's tool sets these; sample data has neither, so a required one gets
      // a value here (a workflow state has its default).
      const must = f.required && f.default === undefined && !(f.fetch ?? f.worked);
      if ((f.readonly || f.hidden) && !must) continue;
      if (f.type === 'table') {
        const rows = 1 + Math.floor(rand() * 3);
        out[f.name] = Array.from({ length: rows }, (_, r) =>
          fillOnce(
            f.fields ?? [],
            i * 3 + r,
            owner,
            Object.fromEntries(fields.map((x) => [x.name, valueAt(x.name)])),
          ),
        );
        continue;
      }
      // Optional fields: about two in three get a value; numbers with `sample:` always, so
      // totals are not zero.
      const picked = f.sample && f.type !== 'text' && f.type !== 'longtext';
      if (f.worked !== undefined) continue;
      if (!f.required && f.default === undefined && !picked && rand() < 0.33) continue;
      // A record's own day (default today) stays the day it was made.
      if (f.default !== undefined && (opts.madeAt?.() !== undefined || rand() < 0.5))
        if (f.type !== 'select' || rand() < 0.4) continue;
      const v = value(f, i, owner, at);
      if (v !== undefined) out[f.name] = v;
    }
    return out;
  };
  /** Another pick may leave something to choose for a link that is narrowed by it. */
  const fill = (fields: Field[], i: number, owner: string): Record<string, unknown> => {
    const lacks = (out: Record<string, unknown>) =>
      fields.some(
        (f) =>
          f.type === 'link' &&
          f.required &&
          out[f.name] === undefined &&
          filterRefs(f.filter).length,
      );
    let out = fillOnce(fields, i, owner);
    for (let tries = 0; lacks(out) && tries < 30; tries++) out = fillOnce(fields, i, owner);
    return out;
  };
  return { fill, value, rand };
}

/**
 * When record `i` of `n` was made: over the eight weeks before `now`, newest last; not in even
 * steps, which would all fall on the same few weekdays and hours.
 */
export function madeAt(now: Date, i: number, n: number): Date {
  const back = n - 1 - i;
  const step = (56 * 86_400_000) / n;
  const apart = ((back * 0.618) % 1) * 0.6 * step;
  return new Date(now.getTime() - back * step - apart - 3 * 3_600_000);
}

/**
 * Moves a new record to state `i` of its workflow (states in option order, in turn) through the
 * real transitions, a few hours apart, filling what a transition requires. A step the record
 * cannot take leaves it where it is.
 */
async function advance(
  svc: RecordService,
  as: (roles: readonly string[]) => Ctx,
  o: ObjectDef,
  doc: Doc,
  i: number,
  at: Date,
  now: Date,
  value: (f: Field, i: number, owner: string) => unknown,
): Promise<Doc> {
  const wf = o.workflow;
  const states = o.fields.find((f) => f.name === wf?.field)?.options?.map((x) => x.value) ?? [];
  const goal = states[i % (states.length || 1)];
  if (!wf || goal === undefined || goal === wf.initial) return doc;
  // Shortest way from the initial state to the goal.
  const via = new Map<string, { from: string; t: Transition }>();
  const queue = [wf.initial];
  for (const from of queue)
    for (const t of wf.transitions)
      if (t.from.includes(from) && t.to !== wf.initial && !via.has(t.to)) {
        via.set(t.to, { from, t });
        queue.push(t.to);
      }
  const steps: Transition[] = [];
  for (let step = via.get(goal); step; step = via.get(step.from)) steps.unshift(step.t);
  let cur = doc;
  let time = at.getTime();
  for (const t of steps) {
    time = Math.min(time + (2 + (i % 5) * 7) * 3_600_000, now.getTime());
    const values: Record<string, unknown> = {};
    for (const n of t.require ?? []) {
      const f = o.fields.find((x) => x.name === n);
      const v = f && (cur[n] === null || cur[n] === undefined) ? value(f, i, o.name) : undefined;
      if (v !== undefined) values[n] = v;
    }
    try {
      cur = await svc.transition(as(t.roles), o.name, cur.id, t.name, cur.version, {
        now: new Date(time),
        values,
      });
    } catch (e) {
      if (e instanceof DataError || e instanceof ValidationError) return cur;
      throw e;
    }
  }
  return cur;
}

/** US dollars for one of the currency, roughly: sample rates only. */
const IN_DOLLARS: Record<string, number> = {
  USD: 1,
  EUR: 1.1,
  GBP: 1.3,
  CHF: 1.15,
  TRY: 0.025,
  JPY: 0.0067,
  CNY: 0.14,
  CAD: 0.73,
  AUD: 0.66,
  SEK: 0.095,
  NOK: 0.094,
  DKK: 0.15,
  PLN: 0.26,
  INR: 0.012,
  BRL: 0.18,
  AED: 0.27,
  SAR: 0.27,
};
/** Months of sample rates: longer than sample and seeded records go back. */
const RATE_MONTHS = 26;

/** One rate per currency for the first of each month until `now`, so sums over records work. */
export function sampleRates(model: SpecModel, now: Date): Record<string, unknown>[] {
  const { currency = 'USD', currencies = [] } = model.app;
  const dollars = (c: string) => IN_DOLLARS[c] ?? 1;
  return Array.from({ length: RATE_MONTHS }, (_, m) =>
    currencies.map((c, i) => ({
      currency: c,
      date: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - RATE_MONTHS + 1 + m, 1))
        .toISOString()
        .slice(0, 10),
      // Drifts by 3 % at most, never the same two months in a row.
      rate: ((dollars(c) / dollars(currency)) * (1 + 0.03 * Math.sin(m * 0.9 + i))).toFixed(4),
    })),
  ).flat();
}

/**
 * Fills a tenant with plausible records for any spec, through the record service
 * (validation, naming and audit apply). For screens, demos and agents (D-046).
 */
/**
 * Generated values that meet the rules between fields: two of a kind change places, a value that
 * may be empty goes; else it is tried with other values.
 */
export function filled(
  def: ObjectDef,
  make: () => Record<string, unknown>,
  now: Date,
  /** Values of the records so far, for fields unique together; this one is added. */
  taken = new Set<string>(),
  /** Written past the service, in the state the values name. */
  bulk = false,
): Record<string, unknown> {
  let doc = meeting(def, make, now, bulk);
  if (!def.unique) return doc;
  const keys = (d: Record<string, unknown>) =>
    def.unique!.flatMap((names, i) =>
      names.every((n) => d[n] !== undefined && d[n] !== null)
        ? [JSON.stringify([i, ...names.map((n) => d[n])])]
        : [],
    );
  const free = (d: Record<string, unknown>) => !keys(d).some((k) => taken.has(k));
  for (let tries = 0; tries < 50 && !free(doc); tries++) doc = meeting(def, make, now, bulk);
  if (!free(doc))
    for (const n of def.unique.flat())
      if (!free(doc) && !def.fields.find((f) => f.name === n)?.required)
        doc = { ...doc, [n]: null };
  for (const k of keys(doc)) taken.add(k);
  return doc;
}

function meeting(
  def: ObjectDef,
  make: () => Record<string, unknown>,
  now: Date,
  bulk: boolean,
): Record<string, unknown> {
  let doc = make();
  if (!def.checks) return doc;
  const broken = (d: Record<string, unknown>) => {
    // As it is inserted: in its first state, with nothing counted yet.
    const whole = {
      ...d,
      ...(def.workflow && !bulk ? { [def.workflow.field]: def.workflow.initial } : {}),
    };
    for (const f of def.fields) if (f.rollup) whole[f.name] = f.rollup.field ? null : 0;
    for (const f of def.fields)
      if (f.type === 'table')
        computeRows(def, f.name, (whole[f.name] as Record<string, unknown>[]) ?? [], now, whole);
    return brokenChecks(def, { ...whole, ...computeTop(def, whole, now) }, undefined, now);
  };
  let best = doc;
  for (let tries = 0; tries < 20; tries++) {
    for (const rule of broken(doc)) {
      const names = readsOf(rule.must).filter((n) => doc[n] !== undefined && doc[n] !== null);
      const type = (n: string) => def.fields.find((f) => f.name === n)?.type;
      const turns = names.flatMap((a, i) =>
        names
          .slice(i + 1)
          .filter((b) => type(a) === type(b))
          .map((b) => ({ ...doc, [a]: doc[b], [b]: doc[a] })),
      );
      const without = names
        .filter((n) => def.fields.some((f) => f.name === n && !f.required && f.type !== 'table'))
        .map((n) => ({ ...doc, [n]: null }));
      const count = broken(doc).length;
      doc = [...turns, ...without].find((d) => broken(d).length < count) ?? doc;
    }
    if (!broken(doc).length) return doc;
    if (broken(doc).length < broken(best).length) best = doc;
    doc = make();
  }
  return best;
}

export async function sampleData(
  svc: RecordService,
  model: SpecModel,
  ctx: Ctx,
  opts: SampleOptions = {},
): Promise<Map<string, Doc[]>> {
  const n = opts.perObject ?? 5;
  const now = opts.now ?? SAMPLE_NOW;
  const made = new Map<string, Doc[]>();
  let clock: Date | undefined;
  const { fill, value } = makeFiller(ctx, made, {
    madeAt: () => clock,
    seed: opts.seed ?? 1,
    now,
    ...(opts.users ? { users: opts.users } : {}),
  });

  const as = (roles: readonly string[]): Ctx => {
    const userId = opts.history && opts.userOf?.(roles);
    return userId ? { ...ctx, userId } : ctx;
  };
  const may = (o: ObjectDef, op: Operation) =>
    Object.keys(o.permissions).filter((r) => o.permissions[r]!.ops.includes(op));
  for (const o of creationOrder(model)) {
    const old = opts.reuse ? (await svc.list(ctx, o.name, { limit: n })).rows : [];
    if (old.length) {
      made.set(o.name, old);
      continue;
    }
    const docs: Doc[] = [];
    const taken = new Set<string>();
    if (o.name === model.app.rates) {
      for (const [i, rate] of sampleRates(model, now).entries())
        docs.push(
          await svc.insert(
            as(may(o, 'create')),
            o.name,
            filled(o, () => ({ ...fill(o.fields, i, o.name), ...rate }), now),
            { now, system: true },
          ),
        );
      made.set(o.name, docs);
      continue;
    }
    for (let i = 0; i < n; i++) {
      const at = opts.history ? madeAt(now, i, n) : now;
      if (opts.history) clock = at;
      const input = filled(o, () => fill(o.fields, i, o.name), at, taken);
      // Its first state is the platform's to give.
      if (o.workflow) Reflect.deleteProperty(input, o.workflow.field);
      // Two at the top of a tree, then two under each.
      for (const f of o.fields)
        if (f.tree && !f.filter && i > 1) input[f.name] = docs[Math.floor(i / 2) - 1]!.id;
      const doc = await svc
        .insert(as(may(o, 'create')), o.name, input, { now: at, system: true })
        .catch((e: unknown) => {
          // Fewer records when there are no more values to be unique together.
          if (o.unique && docs.length && e instanceof DataError && e.code === 'DA014')
            return undefined;
          // Or when a rule about other records has no room for more.
          if ((o.guards || o.checks) && docs.length && e instanceof ValidationError)
            return undefined;
          throw e;
        });
      if (!doc) break;
      if (opts.history) await opts.history(o.name, doc.id, at);
      docs.push(opts.history ? await advance(svc, as, o, doc, i, at, now, value) : doc);
    }
    made.set(o.name, docs);
  }
  return made;
}
