// SPDX-License-Identifier: AGPL-3.0-or-later
/**
 * Rules between the fields of one record (faz-29/01, D-283): `checks` in the object file. Each
 * has a formula that must hold and the words that say so when it does not. A rule is asked when a
 * record is made and when a value it reads changes; one with an empty value is not broken.
 */
import { exprScope } from './compute.js';
import type { z } from 'zod';
import { checkExpr, exprRefs, holds, parseExpr, type Expr } from './expr.js';
import { filterRefs } from './filter.js';
import type { I18nText, ObjectDef } from './model.js';
import type { checkSchema } from './schema.js';

export interface CheckRule {
  name: string;
  must: string;
  message: I18nText;
  field: string;
}

/** No other record may be there that meets a filter (faz-40/01b); the server asks it. */
export interface GuardRule {
  name: string;
  none: string;
  /** `{customer}` stands for a value of the record that is saved. */
  where: string;
  on?: string[];
  message: I18nText;
  field: string;
}

interface Parsed {
  rule: CheckRule;
  expr: Expr;
  /** Fields of the record it reads; a table stands for its rows. */
  reads: string[];
}
const parsed = new WeakMap<ObjectDef, Parsed[]>();

/** The names a formula reads: `lines.qty` is `lines`; count(lines) as well. */
export const readsOf = (must: string): string[] => [
  ...new Set(exprRefs(parseExpr(must)).map((r) => r.split('.')[0]!)),
];

/** Whether the time decides as well: true today, broken tomorrow. */
export const timed = (must: string): boolean => {
  const at = (e: Expr): boolean =>
    e.k === 'call'
      ? e.fn === 'today' || e.fn === 'now' || e.args.some(at)
      : e.k === 'bin'
        ? at(e.l) || at(e.r)
        : e.k === 'not' || e.k === 'neg'
          ? at(e.e)
          : false;
  return at(parseExpr(must));
};

type CheckInput = z.infer<typeof checkSchema>;
const words = (m: string | I18nText): I18nText => (typeof m === 'string' ? { en: m } : { ...m });

export function canonicalChecks(
  checks: Record<string, CheckInput>,
  fields: readonly string[],
): CheckRule[] {
  return Object.entries(checks).flatMap(([name, c]) =>
    c.must === undefined
      ? []
      : [
          {
            name,
            must: c.must,
            message: words(c.message),
            field: c.field ?? readsOf(c.must).find((n) => fields.includes(n))!,
          },
        ],
  );
}

export function canonicalGuards(checks: Record<string, CheckInput>): GuardRule[] {
  return Object.entries(checks).flatMap(([name, c]) =>
    c.none === undefined || c.where === undefined
      ? []
      : [
          {
            name,
            none: c.none,
            where: c.where,
            ...(c.on ? { on: [...c.on] } : {}),
            message: words(c.message),
            field: c.field ?? filterRefs(c.where)[0]!,
          },
        ],
  );
}

/** As a line: `none loan where customer={customer}&status=lent on lend`. */
export const guardText = (g: Pick<GuardRule, 'none' | 'where' | 'on'>): string =>
  `none ${g.none} where ${g.where}${g.on ? ` on ${g.on.join(', ')}` : ''}`;

function rulesOf(def: ObjectDef): Parsed[] {
  let all = parsed.get(def);
  if (!all) {
    all = (def.checks ?? []).map((rule) => {
      const expr = parseExpr(rule.must);
      checkExpr(expr, exprScope(def));
      return { rule, expr, reads: readsOf(rule.must) };
    });
    parsed.set(def, all);
  }
  return all;
}

const same = (a: unknown, b: unknown): boolean =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/**
 * The rules a whole record breaks. With `before` only those that read a changed value: an old
 * record from before the rule, or one whose day is over, can still be worked with.
 */
export function brokenChecks(
  def: ObjectDef,
  doc: Record<string, unknown>,
  before: Record<string, unknown> | undefined,
  now: Date,
): CheckRule[] {
  return rulesOf(def)
    .filter(({ reads }) => !before || reads.some((n) => !same(doc[n], before[n])))
    .filter(
      ({ expr }) =>
        holds(expr, {
          get: (n) => doc[n],
          rows: (t) => (Array.isArray(doc[t]) ? (doc[t] as Record<string, unknown>[]) : []),
          now,
          timezone: def.timezone,
        }) === false,
    )
    .map((x) => x.rule);
}

/** Its words in a language: that one, English, else any. */
export const checkText = (c: Pick<CheckRule, 'message'>, lang = 'en'): string =>
  c.message[lang] ?? c.message['en'] ?? Object.values(c.message)[0]!;
