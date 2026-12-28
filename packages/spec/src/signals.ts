// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values that come from outside and change often (D-322): `signals` in app.yaml. They have no
 * table; the newest value of each key is kept while the server runs. Here: what one may say.
 */
import type { ParsedObject } from './load.js';
import type { AppInput, SignalInput } from './schema.js';
import type { PathSeg, SourceFile } from './source.js';
import { didYouMean } from './util.js';

export const SIGNAL_TYPES = ['int', 'decimal', 'bool', 'select', 'text'] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];
export type SignalValue = string | number | boolean;

/** Characters of a text, and of a key that is not a record. */
export const SIGNAL_TEXT_MAX = 200;
const EVERY = { from: 250, to: 3_600_000, unset: 1000 };
const STALE = { to: 7 * 86_400_000, unset: 60_000 };

const UNITS = { ms: 1, s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
/** `250ms`, `2s`, `5m`, `1h` or `1d` in milliseconds. */
export function signalTime(text: string | number): number | undefined {
  const m = /^([1-9]\d{0,5})(ms|s|m|h|d)$/.exec(String(text));
  return m ? Number(m[1]) * UNITS[m[2] as keyof typeof UNITS] : undefined;
}

/** How long a value counts as fresh, and the least time between two of one key. */
export const signalTimes = (s: SignalInput): { stale_after: number; every: number } => {
  const every = s.every === undefined ? EVERY.unset : (signalTime(s.every) ?? 0);
  return {
    every,
    // A source that sends every hour is not silent after a minute.
    stale_after:
      s.stale_after === undefined
        ? Math.max(STALE.unset, 3 * every)
        : (signalTime(s.stale_after) ?? 0),
  };
};

const reads = (o: ParsedObject, role: string) => o.permissions[role]?.ops.includes('read') ?? false;

/** Who sees the values: those named, else with `of` everybody who may read the records. */
export const signalReaders = (s: SignalInput, objects: readonly ParsedObject[]): string[] => {
  const o = objects.find((x) => x.def.object === s.of);
  return s.read ?? (o ? Object.keys(o.permissions).filter((r) => reads(o, r)) : []);
};

/** Why a value is not one of this signal; undefined when it is. */
export function signalMisfit(
  s: { type: SignalType; options?: readonly (string | { value: string })[] | undefined },
  v: unknown,
): string | undefined {
  switch (s.type) {
    case 'int':
      return Number.isSafeInteger(v) ? undefined : 'must be a whole number';
    case 'decimal':
      return typeof v === 'number' && Number.isFinite(v) ? undefined : 'must be a number';
    case 'bool':
      return typeof v === 'boolean' ? undefined : 'must be true or false';
    case 'select': {
      const values = s.options?.map((o) => (typeof o === 'string' ? o : o.value)) ?? [];
      return values.includes(v as string) ? undefined : `must be one of ${values.join(', ')}`;
    }
    case 'text':
      return typeof v === 'string' && [...v].length <= SIGNAL_TEXT_MAX
        ? undefined
        : `must be a text of at most ${SIGNAL_TEXT_MAX} characters`;
  }
}

/** SG001–SG005, and FM004 for the role of a public form. */
export function checkSignals(
  app: { src: SourceFile; def: AppInput },
  objects: readonly ParsedObject[],
): void {
  const names = objects.map((o) => o.def.object);
  const roles =
    app.def.roles ?? [...new Set(objects.flatMap((o) => Object.keys(o.permissions)))].sort();
  for (const [name, s] of Object.entries(app.def.signals ?? {})) {
    const bad = (
      code: 'SG001' | 'SG002' | 'SG003' | 'SG004' | 'SG005' | 'FM004',
      path: PathSeg[],
      message: string,
      hint?: string,
    ) =>
      app.src.diag(code, ['signals', name, ...path], message, hint === undefined ? {} : { hint });

    if (names.includes(name)) bad('SG002', [], `'${name}' is an object already`);
    const o = objects.find((x) => x.def.object === s.of);
    if (s.of !== undefined && !o)
      bad(
        'SG001',
        ['of'],
        `unknown object '${s.of}'`,
        didYouMean(s.of, names) ?? `objects: ${names.join(', ')}`,
      );

    for (const k of ['read', 'write'] as const)
      s[k]?.forEach((role, i) => {
        if (!roles.includes(role))
          bad(
            'SG001',
            [k, i],
            `unknown role '${role}'`,
            didYouMean(role, roles) ?? (roles.length ? `roles: ${roles.join(', ')}` : undefined),
          );
        else if (Object.values(app.def.forms ?? {}).some((f) => f.role === role))
          bad('FM004', [k, i], `role ${role} of a public form may also ${k} signal ${name}`);
        else if (o && !reads(o, role))
          bad(
            'SG003',
            [k, i],
            `role ${role} may not read ${s.of}, so it cannot ${k} ${name} of one`,
            `add permissions ${role}: [read] in objects/${s.of}.yaml, or leave the role out`,
          );
      });
    if (!s.write?.length)
      bad('SG003', s.write ? ['write'] : [], `no role may write ${name}`, 'write: [<role>]');
    // An unknown object is said above.
    if (!signalReaders(s, objects).length && (s.of === undefined || o))
      bad('SG003', s.read ? ['read'] : [], `no role may read ${name}`, 'read: [<role>, ...]');

    for (const k of ['every', 'stale_after'] as const)
      if (s[k] !== undefined && signalTime(s[k]) === undefined)
        bad('SG004', [k], `'${k}' is not a time: ${String(s[k])}`);
    const { every, stale_after: stale } = signalTimes(s);
    if (every && (every < EVERY.from || every > EVERY.to))
      bad('SG004', ['every'], "'every' must be from 250ms to 1h");
    if (stale > STALE.to) bad('SG004', ['stale_after'], "'stale_after' must be at most 7d");
    else if (every && stale && stale <= every)
      bad(
        'SG004',
        ['stale_after'],
        "'stale_after' must be longer than 'every', or each value is stale before the next",
      );

    if (s.type === 'select' && !s.options)
      bad('SG005', ['type'], 'a select needs options', 'options: [<value>, ...]');
    if (s.type !== 'select' && s.options) bad('SG005', ['options'], `${s.type} has no options`);
    if (s.unit !== undefined && s.type !== 'int' && s.type !== 'decimal')
      bad('SG005', ['unit'], `${s.type} has no unit`);
    if (s.type !== 'select' || s.options)
      s.sample?.forEach((v, i) => {
        const why = signalMisfit(s, v);
        if (why) bad('SG005', ['sample', i], `sample ${JSON.stringify(v)} ${why}`);
      });
  }
}
