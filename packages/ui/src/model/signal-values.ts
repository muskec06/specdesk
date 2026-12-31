// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Signals on a page (D-322): which keys a block shows, and what it says of their values at a
 * moment. Loaded only by pages that have such blocks. Pure: screen, text form and preview use it.
 */
import {
  currentOnly,
  limitField,
  limitOf,
  MARK_TONES,
  markOf,
  type Block,
  type Field,
  type MarkTone,
  type Marks,
  type SignalDef,
  type SpecModel,
} from '@specdesk/spec/browser';
import { label, type Lang } from '../i18n.js';
import { t as more } from '../i18n-more.js';
import type { SignalNow } from './components.js';
import { cell, type Cell, type ChartModel } from './dashboard-models.js';
import { fixedPlaces, formatValue, recordTitle } from './format.js';
import { markBars } from './peers.js';
import type { KeptValue, Watched } from './signals.js';
import type { KeySilenceModel } from './silence.js';
import type { DataSource, SignalValue } from './source.js';
import { objectDef, type ViewOptions } from './views.js';

type SignalBlock = Extract<Block, { kind: 'signal' }>;

export interface SignalKey {
  key: string;
  label: string;
  href?: string;
  /** The limits of its record, where the block names a field for them (D-344). */
  marks?: Marks;
}
export interface SignalModel extends Cell {
  kind: 'signal';
  show: SignalBlock['show'];
  label: string;
  def: SignalDef;
  /** What it shows; undefined: whatever keys there are, at most `limit`. */
  keys?: SignalKey[];
  /** Records left out by `limit`. */
  left?: number;
  limit: number;
  marks?: Marks;
  /** What was known when the page was loaded. */
  first: KeptValue[];
  /** Filled for the text form; the screen asks by itself, and again after a change. */
  silence?: KeySilenceModel;
  /** Text form: the keys that have a value, where the one it names has none. */
  there?: string[];
}

export type AskSignals = (watch: Watched[]) => Promise<SignalValue[]>;

/** What the blocks of a page ask for within a moment is one question. */
export function askTogether(source: DataSource, ms = 20): AskSignals {
  let open: { watch: Watched[]; answer: Promise<SignalValue[]> } | undefined;
  return (watch) => {
    if (!source.signals) return Promise.resolve([]);
    if (open) open.watch.push(...watch);
    else {
      const mine = [...watch];
      const answer = new Promise((done) => setTimeout(done, ms)).then(() => {
        open = undefined;
        return source.signals!(mine);
      });
      open = { watch: mine, answer };
    }
    return open.answer;
  };
}

export const keep = (v: SignalValue, now: number): KeptValue => ({
  signal: v.signal,
  key: v.key,
  value: v.value,
  at: v.at,
  since: now - v.age,
});

export const watchOf = (m: Pick<SignalModel, 'def' | 'keys'>): Watched[] =>
  m.keys?.map((k) => ({ signal: m.def.name, key: k.key })) ?? [{ signal: m.def.name }];

export async function loadSignalBlock(
  source: DataSource,
  model: SpecModel,
  b: SignalBlock,
  o: ViewOptions,
  ask: AskSignals,
): Promise<SignalModel> {
  const def = model.app.signals!.find((s) => s.name === b.signal)!;
  const one = b.show === 'number' || b.show === 'line';
  const limit = one ? 1 : (b.limit ?? 20);
  const out: SignalModel = {
    kind: 'signal',
    ...cell(b),
    show: b.show,
    label: b.label ? label(b.label, o.lang) : label(def.label, o.lang),
    def,
    limit,
    ...(b.marks ? { marks: b.marks } : {}),
    first: [],
  };
  if (b.object !== undefined) {
    const of = objectDef(model, b.object);
    const own = MARK_TONES.some((tone) => limitField(b.marks?.[tone]));
    const filter = b.key === undefined ? currentOnly(of, b.filter ?? '') : `id=${b.key}`;
    const { rows, total } = await source.list(
      b.object,
      [filter, `sort=${of.title_field ?? 'record_name'}`, `limit=${limit}`]
        .filter(Boolean)
        .join('&'),
    );
    out.keys = rows.map((r) => ({
      key: r.id,
      label: recordTitle(of, r),
      href: `/${b.object!}/${r.id}`,
      ...(b.marks && own ? { marks: marksOfRecord(b.marks, r) } : {}),
    }));
    if (!one && total > rows.length) out.left = total - rows.length;
  } else if (b.key !== undefined) out.keys = [{ key: b.key, label: b.key }];
  // Which one it is, unless the app says it itself.
  if (one && !b.label && out.keys?.[0]) out.label += ` · ${out.keys[0].label}`;
  if (out.keys?.length !== 0) {
    const mine = out.keys && new Set(out.keys.map((k) => k.key));
    const got = (await ask(watchOf(out))).filter(
      (v) => v.signal === def.name && (!mine || mine.has(v.key)),
    );
    const now = (o.now ?? new Date()).getTime();
    out.first = got.map((v) => keep(v, now));
  }
  return out;
}

/** What a component asked for with `signals`, of the signals this user has. */
export async function loadKept(
  model: SpecModel,
  watch: readonly Watched[],
  ask: AskSignals,
  now: number,
): Promise<KeptValue[]> {
  const mine = watch.filter((w) => model.app.signals?.some((s) => s.name === w.signal));
  if (!mine.length) return [];
  return (await ask(mine))
    .filter((v) => mine.some((w) => w.signal === v.signal && (w.key ?? v.key) === v.key))
    .map((v) => keep(v, now));
}

/** Values as a component gets them, by signal and then by key. */
export function signalsNow(
  model: SpecModel,
  values: readonly KeptValue[],
  now: number,
  lang: Lang,
): SignalNow[] {
  return values
    .flatMap((v) => {
      const def = model.app.signals?.find((s) => s.name === v.signal);
      if (!def) return [];
      const age = Math.max(0, now - v.since);
      const { signal, key, value, at } = v;
      return [
        {
          signal,
          key,
          value,
          text: valueText(def, value, lang),
          at,
          age,
          stale: age > def.stale_after,
        },
      ];
    })
    .sort((a, b) =>
      a.signal === b.signal
        ? a.key.localeCompare(b.key, lang, { numeric: true })
        : a.signal < b.signal
          ? -1
          : 1,
    );
}

/** Limits with the numbers of a record; one it does not have, or that is hidden, is left out. */
const marksOfRecord = (marks: Marks, r: object): Marks =>
  Object.fromEntries(
    MARK_TONES.flatMap((tone) => {
      const text = marks[tone] && limitOf(marks[tone], (f) => (r as Record<string, unknown>)[f]);
      return text ? [[tone, text]] : [];
    }),
  );

/** A value with its unit. */
export function valueText(def: SignalDef, value: unknown, lang: Lang): string {
  // Always as many places: a number that changes does not jump to and fro.
  const text =
    def.decimals !== undefined && typeof value === 'number'
      ? fixedPlaces(value, def.decimals, lang)
      : formatValue(field(def), value, { lang });
  return def.unit ? `${text} ${def.unit}` : text;
}

/** A limit beside a value: with all its places, or 75.5 would read as 76. */
export function limitText(def: SignalDef, limit: number, lang: Lang): string {
  const plain: SignalDef = { ...def, type: 'decimal' };
  delete plain.decimals;
  return valueText(plain, limit, lang);
}

const field = (def: SignalDef): Field => ({
  name: def.name,
  type: def.type,
  label: def.label,
  required: false,
  readonly: true,
  hidden: false,
  unique: false,
  index: false,
  ...(def.options ? { options: def.options } : {}),
});

/** `12 s`, `3 min`, `2 h`, `4 d`. */
export function ageText(ms: number, lang: Lang): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const [n, unit] =
    s < 60
      ? [s, 'sec']
      : s < 3600
        ? [Math.floor(s / 60), 'min']
        : s < 86_400
          ? [Math.floor(s / 3600), 'hour']
          : [Math.floor(s / 86_400), 'day'];
  return more(`signal.${unit}` as 'signal.sec', lang, { n: n! });
}

/** What a value says now. */
export interface Reading {
  key: string;
  label: string;
  href?: string;
  /** With its unit; `—` when none ever came. */
  text: string;
  value?: string | number | boolean;
  at?: string;
  tone?: MarkTone;
  /** It is old, or was never there: how old, in words. */
  old?: string;
}

/** Of the block's keys in their order, what is known of each at `now`. */
export function readings(
  m: Pick<SignalModel, 'def' | 'keys' | 'limit' | 'marks'>,
  get: (key: string) => KeptValue | undefined,
  all: () => KeptValue[],
  now: number,
  lang: Lang,
): Reading[] {
  const keys: SignalKey[] =
    m.keys ??
    all()
      .map((v) => ({ key: v.key, label: v.key }))
      // By name, so that they keep their places.
      .sort((a, b) => a.label.localeCompare(b.label, lang, { numeric: true }))
      .slice(0, m.limit);
  return keys.map(({ marks, ...k }) => {
    const v = get(k.key);
    if (!v) return { ...k, text: '—', old: more('signal.none', lang) };
    const age = now - v.since;
    const tone = typeof v.value === 'number' ? markOf(marks ?? m.marks, v.value) : undefined;
    return {
      ...k,
      text: valueText(m.def, v.value, lang),
      value: v.value,
      at: v.at,
      ...(tone ? { tone } : {}),
      ...(age > m.def.stale_after
        ? { old: more('signal.old', lang, { age: ageText(age, lang) }) }
        : {}),
    };
  });
}

/** The words all names begin with: under narrow bars they would be all there is to read. */
function shared(names: readonly string[]): number {
  const first = names[0]?.split(' ') ?? [];
  let n = 0;
  while (n < first.length - 1 && names.every((x) => x.split(' ')[n] === first[n])) n++;
  // A name that is nothing else keeps it.
  return names.length > 1 && names.every((x) => x.split(' ').length > n) ? n : 0;
}

/** Bars of what is known now; a sign stands before a number past its limit. */
export function signalChart(m: SignalModel, rows: readonly Reading[], lang: Lang): ChartModel {
  const skip = shared(rows.map((r) => r.label));
  const out: ChartModel = {
    kind: 'chart',
    span: m.span,
    spanMd: m.spanMd,
    label: m.label,
    chart: m.show === 'hbar' ? 'hbar' : 'bar',
    groupLabel: m.keys ? more('signal.of', lang) : more('signal.key', lang),
    measureLabel: m.def.unit
      ? `${label(m.def.label, lang)} (${m.def.unit})`
      : label(m.def.label, lang),
    points: rows.map((r) => ({
      key: r.key,
      label: r.label,
      ...(skip ? { axis: r.label.split(' ').slice(skip).join(' ') } : {}),
      value: typeof r.value === 'number' ? r.value : 0,
      text: r.text,
      ...(r.old ? { old: true as const } : {}),
    })),
  };
  markBars(
    out,
    m.marks ?? {},
    // What is old says nothing of what is usual now.
    rows.map((r) => (typeof r.value === 'number' && !r.old ? r.value : null)),
    (x) => valueText(m.def, x, lang),
    lang,
    { own: rows.map((r) => (r.tone ? { tone: r.tone } : undefined)) },
  );
  return out;
}

/** Which of several are old, in one line; undefined: none. */
export function oldLine(rows: readonly Reading[], lang: Lang): string | undefined {
  const old = rows.filter((r) => r.old);
  if (!old.length) return undefined;
  if (rows.length > 1 && old.length === rows.length && old.every((r) => r.old === old[0]!.old))
    return more('signal.all', lang, { age: old[0]!.old! });
  const some = old.slice(0, 5).map((r) => `${r.label} (${r.old!})`);
  if (old.length > 5) some.push(more('signal.more', lang, { n: old.length - 5 }));
  return more('signal.oldOnes', lang, { which: some.join(', ') });
}

/**
 * The samples of the signals as if they had just come: for the text form without a server, and for
 * the preview in the studio, whose signals the server does not know yet. Every key has the same one
 * each time: records by their age, texts by what they say.
 */
export function sampleSignals(
  model: SpecModel,
  list: DataSource['list'],
  now: () => Date,
): NonNullable<DataSource['signals']> {
  const ages = new Map<string, Promise<string[]>>();
  const records = (of: string): Promise<string[]> => {
    if (!ages.has(of))
      ages.set(
        of,
        list(of, 'sort=created_at,record_name&limit=50').then((x) => x.rows.map((r) => r.id)),
      );
    return ages.get(of)!;
  };
  const place = async (of: string | undefined, key: string): Promise<number> =>
    of === undefined
      ? [...key].reduce((n, c) => n + c.charCodeAt(0), 0)
      : Math.max(0, (await records(of)).indexOf(key));
  return async (watch) => {
    const at = now().toISOString();
    const all = watch.map(async ({ signal, key }) => {
      const s = model.app.signals?.find((x) => x.name === signal);
      // What a choice can be is known without samples.
      const sample =
        s?.sample ?? s?.options?.map((o) => o.value) ?? (s?.type === 'bool' ? [true, false] : []);
      if (!sample.length) return [];
      const one = (k: string, i: number): SignalValue => ({
        signal,
        key: k,
        value: sample[i % sample.length]!,
        at,
        age: 0,
        stale: false,
      });
      if (key === undefined && s!.of) return (await records(s!.of)).map(one);
      return key === undefined
        ? sample.map((_, i) => one(`${signal} ${i + 1}`, i))
        : [one(key, await place(s!.of, key))];
    });
    return (await Promise.all(all)).flat();
  };
}
