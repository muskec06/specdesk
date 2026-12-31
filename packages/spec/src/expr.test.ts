// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from 'vitest';
import {
  checkExpr,
  decText,
  evaluate,
  holds,
  exprRefs,
  ExprError,
  parseExpr,
  type ExprType,
  plainValue,
  toDec,
  type ExprEnv,
  type ExprScope,
} from './expr.js';

const scope: ExprScope = {
  fields: new Map([
    ['qty', 'number'],
    ['price', 'number'],
    ['name', 'string'],
    ['due', 'date'],
    ['active', 'bool'],
    ['lines', 'table'],
  ]),
  tables: new Map([
    [
      'lines',
      new Map([
        ['amount', 'number'],
        ['note', 'string'],
      ]),
    ],
  ]),
};

const env = (doc: Record<string, unknown>): ExprEnv => ({
  get: (n) => doc[n],
  rows: (t) => (doc[t] as Record<string, unknown>[]) ?? [],
  now: new Date('2027-03-04T10:00:00Z'),
});

const run = (src: string, doc: Record<string, unknown> = {}) => {
  const e = parseExpr(src);
  checkExpr(e, scope);
  return plainValue(evaluate(e, env(doc)));
};

const fail = (src: string) => {
  try {
    checkExpr(parseExpr(src), scope);
  } catch (e) {
    if (e instanceof ExprError) return `${e.code} ${e.col} ${e.message}`;
    throw e;
  }
  return 'ok';
};

describe('expression parser', () => {
  it('follows precedence and keeps positions', () => {
    const e = parseExpr('1 + 2 * 3 = 7 and not false');
    expect(e).toMatchObject({ k: 'bin', op: 'and', l: { k: 'bin', op: '=' } });
    expect(run('1 + 2 * 3 = 7 and not false')).toBe(true);
    expect(run('-(1 + 2) * 2')).toBe('-6');
    expect(exprRefs(parseExpr('sum(lines.amount) + qty'))).toEqual(['lines.amount', 'qty']);
  });

  it('reports syntax errors with a column', () => {
    expect(fail('qty x price')).toBe("EX001 5 unexpected text, got 'x'");
    expect(fail("name = 'a")).toBe('EX001 8 unclosed string');
    expect(fail('qty == 1')).toBe("EX001 5 '==' is not an operator");
    expect(fail('qty #')).toBe("EX001 5 unexpected '#'");
    expect(fail('(qty')).toBe("EX001 5 expected ')' at the end");
  });
});

describe('expression checker', () => {
  it('types expressions and rejects mismatches', () => {
    expect(checkExpr(parseExpr('if(active, due, today())'), scope)).toBe('date');
    expect(checkExpr(parseExpr('max(lines.note)'), scope)).toBe('string');
    expect(checkExpr(parseExpr('coalesce(price, 0)'), scope)).toBe('number');
    expect(fail('name * 2')).toBe("EX004 1 '*' needs number, got string");
    expect(fail('qty = name')).toBe('EX004 5 cannot compare number with string');
    expect(fail('if(qty, 1, 2)')).toBe('EX004 4 if() condition needs bool, got number');
    expect(fail('if(active, 1, name)')).toBe('EX004 15 if() branches differ: number and string');
    expect(fail('round(qty, 1.5)')).toBe('EX004 12 round() places must be a whole number');
  });

  it('knows fields, tables and functions', () => {
    expect(fail('prce')).toBe("EX002 1 unknown field 'prce'");
    expect(fail('sum(items.amount)')).toBe("EX002 5 'items' is not a table field");
    expect(fail('sum(lines.amout)')).toBe("EX002 5 'amout' is not a field of lines");
    expect(fail('lines')).toBe("EX003 1 table 'lines' needs an aggregate");
    expect(fail('sum(qty)')).toBe('EX003 5 sum() needs <table>.<field> values');
    expect(fail('count(qty)')).toBe('EX003 7 count() takes a table field');
    expect(fail('sum(sum(lines.amount))')).toBe('EX003 5 sum() inside another aggregate');
    expect(fail('round(qty)')).toBe('EX006 1 round() takes 2 arguments, got 1');
    expect(fail('coalesce(qty)')).toBe('EX006 1 coalesce() takes 2 or more arguments');
    expect(fail('today(1)')).toBe('EX006 1 today() takes 0 arguments, got 1');
    expect(fail('totl(qty)')).toBe("EX006 1 unknown function 'totl'");
  });
});

describe('expression evaluator', () => {
  it('computes exact decimals', () => {
    expect(run('qty * price', { qty: '3.000', price: '0.10' })).toBe('0.3');
    expect(run('0.1 + 0.2 = 0.3')).toBe(true);
    expect(run('qty / 3', { qty: 10 })).toBe('3.333333333333333333');
    expect(run('qty / 0', { qty: 1 })).toBe(null);
    expect(run('round(qty * 1.005, 2)', { qty: 1 })).toBe('1.01');
    expect(run('round(-2.5, 0)')).toBe('-3');
    expect(decText(toDec('12.5')!, 2)).toBe('12.50');
    expect(decText(toDec('-0.001')!, 2)).toBe('0.00');
  });

  it('propagates nulls and aggregates child rows', () => {
    const doc = {
      qty: null,
      lines: [{ amount: '10.50' }, { amount: null }, { amount: '2' }],
    };
    expect(run('qty * 2', doc)).toBe(null);
    expect(run('coalesce(qty, 7)', doc)).toBe('7');
    expect(run('sum(lines.amount)', doc)).toBe('12.5');
    expect(run('avg(lines.amount)', doc)).toBe('6.25');
    expect(run('min(lines.amount)', doc)).toBe('2');
    expect(run('max(lines.amount)', doc)).toBe('10.5');
    expect(run('count(lines)', doc)).toBe('3');
    expect(run('sum(lines.amount)', { lines: [] })).toBe('0');
    expect(run('max(lines.amount)', { lines: [] })).toBe(null);
    expect(run('qty = null and qty != 1', doc)).toBe(true);
    expect(run('qty > 1', doc)).toBe(false);
  });

  it('reads parent fields inside aggregates and compares dates', () => {
    expect(run('sum(lines.amount * qty)', { qty: '2', lines: [{ amount: '3' }] })).toBe('6');
    expect(run("due < '2027-03-05' and due >= today()", { due: '2027-03-04' })).toBe(true);
    expect(run('now()')).toBe('2027-03-04T10:00:00.000Z');
    expect(run("if(active, 'yes', 'no')", { active: false })).toBe('no');
  });
});

describe('hours_between (faz-18/01)', () => {
  const s = {
    fields: new Map<string, ExprType>([
      ['a', 'datetime'],
      ['b', 'datetime'],
      ['d', 'date'],
      ['n', 'number'],
    ]),
    tables: new Map(),
  };
  const hours = (src: string, doc: Record<string, unknown>) => {
    const e = parseExpr(src);
    expect(checkExpr(e, s)).toBe('number');
    return plainValue(
      evaluate(e, { get: (n) => doc[n], rows: () => [], now: new Date('2027-03-04T12:00:00Z') }),
      2,
    );
  };

  it('counts from the first to the second, dates from midnight UTC', () => {
    const doc = { a: '2027-03-01T10:00:00.000Z', b: '2027-03-02T11:30:00.000Z', d: '2027-03-02' };
    expect(hours('hours_between(a, b)', doc)).toBe('25.50');
    expect(hours('hours_between(b, a)', doc)).toBe('-25.50');
    expect(hours('hours_between(a, d)', doc)).toBe('14.00');
    expect(hours('hours_between(d, now())', doc)).toBe('60.00');
    expect(hours('hours_between(a, b)', { ...doc, b: new Date(doc.b) })).toBe('25.50');
    expect(hours('hours_between(a, b)', { a: doc.a })).toBeNull();
  });

  it('refuses other types and counts', () => {
    const bad = (src: string) => () => checkExpr(parseExpr(src), s);
    expect(bad('hours_between(a, n)')).toThrow('hours_between() needs dates, got number');
    expect(bad('hours_between(a)')).toThrow('hours_between() takes 2 arguments, got 1');
  });
});

describe('dates and days (faz-39/05)', () => {
  const s = {
    fields: new Map<string, ExprType>([
      ['due', 'date'],
      ['out', 'date'],
      ['at', 'datetime'],
      ['n', 'number'],
      ['t', 'string'],
    ]),
    tables: new Map([['lines', new Map<string, ExprType>([['due', 'date']])]]),
  };
  const doc = { due: '2027-03-10', out: '2027-02-26', n: '5' };
  const value = (src: string, type: ExprType, over: Record<string, unknown> = {}) => {
    const e = parseExpr(src);
    expect(checkExpr(e, s)).toBe(type);
    const all: Record<string, unknown> = { ...doc, ...over };
    return plainValue(
      evaluate(e, {
        get: (n) => all[n],
        rows: () => [{ due: '2027-03-01' }, { due: '2027-03-09' }],
        now: new Date('2027-03-04T22:30:00Z'),
        timezone: 'Europe/Istanbul',
      }),
    );
  };

  it('adds minutes and months, and rounds up and down', () => {
    const at = '2027-03-04T22:30:00.000Z';
    expect(value('add_minutes(at, 45)', 'datetime', { at })).toBe('2027-03-04T23:15:00.000Z');
    expect(value('add_minutes(at, -n / 2)', 'datetime', { at })).toBe('2027-03-04T22:27:30.000Z');
    // A day begins at its midnight in the app.
    expect(value('add_minutes(due, 60)', 'datetime')).toBe('2027-03-09T22:00:00.000Z');
    expect(value('add_months(out, 12)', 'date')).toBe('2028-02-26');
    expect(value('add_months(out, 1)', 'date', { out: '2027-01-31' })).toBe('2027-02-28');
    expect(value('add_months(out, -2)', 'date', { out: '2027-01-31' })).toBe('2026-11-30');
    expect(value('add_months(at, 1)', 'date', { at })).toBe('2027-04-05');
    for (const [n, up, down] of [
      ['4.1', '5', '4'],
      ['4', '4', '4'],
      ['4.000', '4', '4'],
      ['-4.1', '-4', '-5'],
      ['0.9', '1', '0'],
      ['-0.9', '0', '-1'],
    ]) {
      expect(value('ceil(n)', 'number', { n })).toBe(up);
      expect(value('floor(n)', 'number', { n })).toBe(down);
    }
    expect(value('ceil(n / 10)', 'number', { n: '41' })).toBe('5');
    for (const src of ['add_minutes(at, n)', 'add_months(due, n)', 'ceil(n)'])
      for (const over of [{ n: null }, { at: null, due: null, n: null }])
        expect(
          value(
            src,
            src.startsWith('ceil') ? 'number' : src.includes('min') ? 'datetime' : 'date',
            over,
          ),
        ).toBe(null);
    // Beyond the years a field takes there is nothing.
    expect(value('add_months(due, n)', 'date', { n: '999999999999' })).toBe(null);
    expect(value('add_minutes(due, n)', 'datetime', { n: '99999999999999' })).toBe(null);
    expect(() => checkExpr(parseExpr('add_minutes(t, 5)'), s)).toThrow(/needs a date, got string/);
    expect(() => checkExpr(parseExpr('add_months(due, t)'), s)).toThrow(/needs number, got string/);
  });

  it('adds and takes away days, over months and leap years', () => {
    expect(value('out + n', 'date')).toBe('2027-03-03');
    expect(value('n + out', 'date')).toBe('2027-03-03');
    expect(value('out - 26', 'date')).toBe('2027-01-31');
    expect(value('out + 3', 'date', { out: '2028-02-26' })).toBe('2028-02-29');
    // The day on the clock of the app, which is the fifth already.
    expect(value('today() + 1', 'date')).toBe('2027-03-06');
    expect(value('out + n * 2 - 1', 'date')).toBe('2027-03-07');
    // Part of a day is none.
    expect(value('out + n', 'date', { n: '1.9' })).toBe('2027-02-27');
    expect(value('out + n', 'date', { n: '-1.9' })).toBe('2027-02-25');
  });

  it('counts the days between two dates', () => {
    expect(value('due - out', 'number')).toBe('12');
    expect(value('out - due', 'number')).toBe('-12');
    expect(value('(due - out + 1) * 2', 'number')).toBe('26');
    expect(value('max(lines.due) - today()', 'number')).toBe('4');
    // The night the clocks change is a day like others.
    expect(value('due - out', 'number', { out: '2027-03-27', due: '2027-03-29' })).toBe('2');
  });

  it('is empty without a date or days, or past the calendar', () => {
    expect(value('out + n', 'date', { n: null })).toBeNull();
    expect(value('due - out', 'number', { out: null })).toBeNull();
    expect(value('out + n', 'date', { n: '99999999999999999999' })).toBeNull();
    expect(value('out - 800000', 'date')).toBeNull();
  });

  it('holds as a rule, and leaves an empty date open', () => {
    const rule = parseExpr('due <= today() + 60');
    expect(checkExpr(rule, s)).toBe('bool');
    const at = (due: unknown) =>
      holds(rule, { get: () => due, rows: () => [], now: new Date('2027-01-01T00:00:00Z') });
    expect([at('2027-03-02'), at('2027-03-03'), at(null)]).toEqual([true, false, undefined]);
  });

  it('looks at each term of a long sum once', () => {
    const long = parseExpr(Array.from({ length: 60 }, () => 'n').join(' + '));
    expect(checkExpr(long, s)).toBe('number');
  });

  it('knows the day of the week, the month and the year', () => {
    const on = (src: string, day: unknown) => value(src, 'number', { out: day });
    expect(
      ['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-04'].map((d) => on('weekday(out)', d)),
    ).toEqual(['5', '6', '7', '1']);
    expect(on('year(out) * 100 + month(out)', '2027-03-28')).toBe('202703');
    expect(on('weekday(out)', null)).toBeNull();
    expect(on('if(weekday(out) >= 6, 5, 0)', '2027-01-02')).toBe('5');
    expect(value('weekday(out + n)', 'number', { out: '2027-01-01', n: 2 })).toBe('7');
    // A time is of the day it has in the app: late on Friday in London is Saturday in Istanbul.
    const e = parseExpr('weekday(at)');
    expect(checkExpr(e, s)).toBe('number');
    const env = { get: () => '2027-01-01T22:30:00.000Z', rows: () => [], now: new Date() };
    expect(plainValue(evaluate(e, { ...env, timezone: 'Europe/Istanbul' }))).toBe('6');
    expect(plainValue(evaluate(e, env))).toBe('5');
    expect(() => checkExpr(parseExpr('weekday(t)'), s)).toThrow(
      'weekday() needs a date, got string',
    );
  });

  it('refuses what is no calculation', () => {
    const bad = (src: string) => () => checkExpr(parseExpr(src), s);
    expect(bad('due + out')).toThrow('date + date is not a calculation');
    expect(bad('5 - due')).toThrow('number - date is not a calculation');
    expect(bad('due * 2')).toThrow('date * number is not a calculation');
    expect(bad('due + t')).toThrow('date + string is not a calculation');
    expect(bad('due + 1.5')).toThrow('days are whole numbers');
    expect(bad('at + 1')).toThrow("'+' takes dates and numbers, got datetime");
    expect(bad('t + 1')).toThrow("'+' needs number, got string");
  });
});
