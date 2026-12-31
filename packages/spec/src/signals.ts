// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Values that come from outside and change often (D-322): `signals` in app.yaml. They have no
 * table; the newest value of each key is kept while the server runs. Here: what one may say.
 */
import type { Diagnostic } from './diagnostics.js';
import type { ParsedObject } from './load-fields.js';
import type { SignalAlert } from './model.js';
import type { AppInput, SignalInput } from './schema.js';
import type { PathSeg, SourceFile } from './source.js';
import { limitField, parseLimit } from './marks.js';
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

/** Whether an alert of this signal waits for one value (D-345), and not for a limit. */
export const isChoice = (type: SignalType): boolean => type === 'select' || type === 'bool';

const ALERT = { from: 1000, to: 7 * 86_400_000, unset: 60_000 };

/** Alerts with their times in milliseconds; those of silence last as long as the silence. */
export const signalAlerts = (s: SignalInput): SignalAlert[] | undefined =>
  s.alerts?.map((a) => {
    const time = a.silent ?? a.for;
    return {
      ...(a.when === undefined ? {} : { when: String(a.when).trim() }),
      for: time === undefined ? ALERT.unset : (signalTime(time) ?? 0),
      ...(a.back === undefined ? {} : { back: a.back }),
      to: [...new Set([a.to].flat())],
    };
  });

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

/** SG001–SG006, and FM004 for the role of a public form. */
export function checkSignals(
  app: { src: SourceFile; def: AppInput },
  objects: readonly ParsedObject[],
): void {
  const names = objects.map((o) => o.def.object);
  const roles =
    app.def.roles ?? [...new Set(objects.flatMap((o) => Object.keys(o.permissions)))].sort();
  for (const [name, s] of Object.entries(app.def.signals ?? {})) {
    const bad = (
      code: 'SG001' | 'SG002' | 'SG003' | 'SG004' | 'SG005' | 'SG006' | 'FM004',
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

    const people = (o?.fields ?? [])
      .filter((f) => f.def.type === 'link' && f.def.to === 'user')
      .map((f) => f.name);
    /** `>max_temperature`: whoever is told reads the limit too. */
    const checkLimitField = (when: string, to: string | string[], path: PathSeg[]) => {
      const by = limitField(when);
      if (!by)
        return bad(
          'SG006',
          path,
          `'${when}' is not a limit`,
          "like '>80', or '>max' of its record",
        );
      const numbers = (o?.fields ?? []).filter((f) => ['int', 'decimal'].includes(f.def.type));
      const f = numbers.find((x) => x.name === by.field);
      if (!f) {
        if (s.of !== undefined && !o) return; // said above
        return bad(
          'SG006',
          path,
          o
            ? `'${by.field}' is not a number field of ${s.of}`
            : `${name} is of no object, so '${by.field}' is no limit`,
          didYouMean(
            by.field,
            numbers.map((x) => x.name),
          ) ?? (numbers.length ? `fields: ${numbers.map((x) => x.name).join(', ')}` : "like '>80'"),
        );
      }
      const hidden = [to]
        .flat()
        .find((r) => f.def.read && roles.includes(r) && !f.def.read.includes(r));
      if (hidden)
        bad('SG003', path, `role ${hidden} is told of ${name} but may not read ${by.field}`);
    };
    const seen = new Set<string>();
    s.alerts?.forEach((a, i) => {
      const at = (...path: PathSeg[]) => ['alerts', i, ...path];
      if ((a.when === undefined) === (a.silent === undefined))
        return bad(
          'SG006',
          at(),
          "an alert needs one of 'when' and 'silent'",
          "{ when: '>80', for: 1m, to: chief } or { silent: 5m, to: chief }",
        );
      if (a.when !== undefined) {
        const when = String(a.when).trim();
        if (s.type === 'text')
          bad(
            'SG006',
            at('when'),
            'a text has no limit',
            'a number has; use silent, or type: select',
          );
        else if (isChoice(s.type)) {
          const values =
            s.type === 'bool'
              ? ['true', 'false']
              : (s.options ?? []).map((x) => (typeof x === 'string' ? x : x.value));
          // Options that are missing are said below.
          if (values.length && !values.includes(when))
            bad(
              'SG006',
              at('when'),
              `'${when}' is not a value of ${name}`,
              didYouMean(when, values) ?? `one of ${values.join(', ')}`,
            );
          if (a.back !== undefined)
            bad('SG006', at('back'), `'back' is a distance; ${s.type} has none`, 'leave it out');
        } else if (!parseLimit(when)) checkLimitField(when, a.to, at('when'));
      } else
        for (const k of ['for', 'back'] as const)
          if (a[k] !== undefined)
            bad('SG006', at(k), `'${k}' goes with 'when'`, 'silent says how long itself');
      const k = a.when === undefined ? 'silent' : 'for';
      const [text, ms] = [a[k], a[k] === undefined ? ALERT.unset : signalTime(a[k])];
      if (ms === undefined) bad('SG004', at(k), `'${k}' is not a time: ${String(text)}`);
      else if (ms < ALERT.from || ms > ALERT.to)
        bad('SG004', at(k), `'${k}' of an alert must be from 1s to 7d`);
      else if (k === 'silent' && every && ms <= every)
        bad('SG004', at(k), "'silent' must be longer than 'every', or it is always silent");
      const same = `${a.when === undefined ? 'silent' : String(a.when).replaceAll(' ', '')} ${ms}`;
      if (seen.has(same))
        bad('SG006', at(), 'the same alert is there already', 'name everybody in one: to: [a, b]');
      seen.add(same);
      [a.to].flat().forEach((to, j) => {
        const path = at('to', ...(Array.isArray(a.to) ? [j] : []));
        if (people.includes(to)) return;
        if (!roles.includes(to))
          bad(
            'SG001',
            path,
            `'${to}' is not a role${o ? ` or a user link field of ${s.of}` : ''}`,
            didYouMean(to, [...roles, ...people]),
          );
        else if ((s.of === undefined || o) && !signalReaders(s, objects).includes(to))
          bad('SG003', path, `role ${to} is told of ${name} but may not read it`);
      });
    });

    if (s.type === 'select' && !s.options)
      bad('SG005', ['type'], 'a select needs options', 'options: [<value>, ...]');
    if (s.type !== 'select' && s.options) bad('SG005', ['options'], `${s.type} has no options`);
    if (s.decimals !== undefined && s.type !== 'decimal')
      bad('SG005', ['decimals'], `${s.type} has no decimals`, 'type: decimal has');
    if (s.unit !== undefined && s.type !== 'int' && s.type !== 'decimal')
      bad('SG005', ['unit'], `${s.type} has no unit`);
    if (s.type !== 'select' || s.options)
      s.sample?.forEach((v, i) => {
        const why = signalMisfit(s, v);
        if (why) bad('SG005', ['sample', i], `sample ${JSON.stringify(v)} ${why}`);
      });
  }
}

/** SG007 warnings: `back` is a distance, and many write the value where it is over. */
export function signalWarnings(src: SourceFile, signals: AppInput['signals']): Diagnostic[] {
  return Object.entries(signals ?? {}).flatMap(([name, s]) =>
    (s.alerts ?? []).flatMap((a, i): Diagnostic[] => {
      const limit = a.when === undefined ? undefined : parseLimit(String(a.when));
      const { back } = a;
      if (!limit?.n || back === undefined || 2 * back <= Math.abs(limit.n)) return [];
      const round = (n: number) => Number(n.toFixed(6));
      const over = round(limit.above ? limit.n - back : limit.n + back);
      const meant = round(Math.abs(limit.n - back));
      return [
        {
          file: src.path,
          ...src.at(['signals', name, 'alerts', i, 'back']),
          code: 'SG007',
          message: `'back' is a distance: this alert is over at ${over}`,
          hint: meant
            ? `for over at ${back} write back: ${meant}`
            : 'leave it out, or a small number',
        },
      ];
    }),
  );
}
