// SPDX-License-Identifier: AGPL-3.0-or-later
import { fillFilter, filterRefs, type Field, type ObjectDef, type SpecModel } from '@specdesk/spec';
import type { Ctx, Doc, RecordService } from './records.js';

export interface SampleOptions {
  /** Records per object (default 5). */
  perObject?: number;
  /** Same seed → same data (default 1). */
  seed?: number;
  /** Clock for defaults and naming series (default 2027-01-15T09:00:00Z). */
  now?: Date;
  /** Use the newest records of objects that have some instead of adding more. */
  reuse?: boolean;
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
    const refs = [
      ...filterRefs(f.filter),
      ...(f.fields ?? []).flatMap((c) => filterRefs(c.filter).filter((n) => !own.has(n))),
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
    const walk = (fs: Field[]) => {
      for (const f of fs) {
        if (f.type === 'link' && f.required && f.to && f.to !== o.name && f.to !== 'user')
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
  opts: { seed?: number; now?: Date } = {},
): {
  fill: (fields: Field[], i: number, owner: string) => Record<string, unknown>;
  rand: () => number;
} {
  const now = opts.now ?? SAMPLE_NOW;
  const rand = rng(opts.seed ?? 1);
  const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

  const value = (f: Field, i: number, owner: string, at: (name: string) => unknown): unknown => {
    switch (f.type) {
      case 'text': {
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
        const hi = f.max ?? 1000;
        const scale = f.type === 'money' ? 2 : Math.min(f.scale ?? 2, 3);
        return (lo + rand() * (hi - lo)).toFixed(scale);
      }
      case 'bool':
        return i % 2 === 0;
      case 'date': {
        const d = new Date(now.getTime() + Math.floor(rand() * 60 - 30) * 86_400_000);
        return d.toISOString().slice(0, 10);
      }
      case 'datetime':
        return new Date(now.getTime() - Math.floor(rand() * 30 * 86_400_000)).toISOString();
      case 'select':
        return f.options?.length ? f.options[i % f.options.length]!.value : undefined;
      case 'link': {
        if (f.to === 'user') return ctx.userId;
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

  const fill = (
    fields: Field[],
    i: number,
    owner: string,
    parent: Record<string, unknown> = {},
  ): Record<string, unknown> => {
    const out: Record<string, unknown> = {};
    const at = (n: string) => (fields.some((x) => x.name === n) ? out[n] : parent[n]);
    for (const f of fillOrder(fields)) {
      if (f.computed !== undefined || f.type === 'attachment') continue;
      // A hook or a person's tool sets these; sample data has neither, so a required one gets
      // a value here (a workflow state has its default).
      const must = f.required && f.default === undefined && f.fetch === undefined;
      if ((f.readonly || f.hidden) && !must) continue;
      if (f.type === 'table') {
        const rows = 1 + Math.floor(rand() * 3);
        out[f.name] = Array.from({ length: rows }, (_, r) =>
          fill(f.fields ?? [], i * 3 + r, owner, out),
        );
        continue;
      }
      // Optional fields: about two in three get a value.
      if (!f.required && f.default === undefined && rand() < 0.33) continue;
      if (f.default !== undefined && rand() < 0.5) continue;
      const v = value(f, i, owner, at);
      if (v !== undefined) out[f.name] = v;
    }
    return out;
  };
  return { fill, rand };
}

/**
 * Fills a tenant with plausible records for any spec, through the record service
 * (validation, naming and audit apply). For screens, demos and agents (D-046).
 */
export async function sampleData(
  svc: RecordService,
  model: SpecModel,
  ctx: Ctx,
  opts: SampleOptions = {},
): Promise<Map<string, Doc[]>> {
  const n = opts.perObject ?? 5;
  const now = opts.now ?? SAMPLE_NOW;
  const made = new Map<string, Doc[]>();
  const { fill } = makeFiller(ctx, made, { seed: opts.seed ?? 1, now });

  for (const o of creationOrder(model)) {
    const old = opts.reuse ? (await svc.list(ctx, o.name, { limit: n })).rows : [];
    if (old.length) {
      made.set(o.name, old);
      continue;
    }
    const docs: Doc[] = [];
    for (let i = 0; i < n; i++) {
      docs.push(await svc.insert(ctx, o.name, fill(o.fields, i, o.name), { now, system: true }));
    }
    made.set(o.name, docs);
  }
  return made;
}
